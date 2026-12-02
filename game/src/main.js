// APEX DRIFT — boot, game loop, camera and effects. The simulation runs on a fixed timestep;
// rendering follows the player with lookahead and speed-based zoom. Screens: menu (track/car
// select), race, pause, results. Screenshot scenes (?shot=…) stage real race states instead.

import {
  BEST_KEY, CAMERA_LOOKAHEAD, CAMERA_WIDTH_MAX, CAMERA_WIDTH_MIN, MAX_FRAME, PARTICLE_CAP,
  SKID_CAP, STEP, clamp,
} from './config.js';
import { TRACK_DEFS, buildTrack } from './tracks.js';
import { createRace, resetRace, stepRace, PHASE_COUNTDOWN, PHASE_FINISHED, PHASE_RACING } from './race.js';
import { collideCars, rearTyres, resetToTrack, stepCar, EVENT_SCRAPE } from './physics.js';
import { driveAi } from './ai.js';
import { drawSkidMarks, drawTrack } from './render-track.js';
import { drawCar, drawParticles, drawSpeedLines } from './render-cars.js';
import { drawHud, drawMenu, drawPaused, drawResults } from './hud.js';
import { createAudio } from './audio.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, ACTION_RESET, createInput, hitTest } from './input.js';
import { stageShot } from './shots.js';

/** mulberry32: the same seed gives the same race, which makes screenshots repeatable. */
function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function loadBestLaps() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveBestLap(trackId, seconds) {
  try {
    const best = loadBestLaps();
    if (!best[trackId] || seconds < best[trackId]) {
      best[trackId] = seconds;
      localStorage.setItem(BEST_KEY, JSON.stringify(best));
    }
  } catch { /* private mode: best laps simply do not persist */ }
}

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const seed = Number(params.get('seed') || 1) | 0;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusLine = document.getElementById('status');

const game = {
  tracks: TRACK_DEFS.map(buildTrack),
  selectedTrack: 0,
  selectedCar: 0,
  screen: 'menu',
  race: null,
  random: createRandom(seed),
  skids: [],
  particles: [],
  camera: { x: 0, y: 0, width: CAMERA_WIDTH_MIN, shake: 0 },
  menuHits: [],
  resultHits: [],
  shotBrain: null,
  time: 0,
};
for (let i = 0; i < PARTICLE_CAP; i += 1) {
  game.particles.push({ active: false, kind: 'smoke', x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 1 });
}

const audio = createAudio();
const input = createInput(canvas);

function announce(message) {
  statusLine.textContent = message;
}

/** Start a fresh race on the chosen circuit with the chosen car. */
game.startRace = function startRace(trackIndex, carIndex) {
  game.selectedTrack = trackIndex;
  game.selectedCar = carIndex;
  game.random = createRandom(seed);
  game.race = createRace(game.tracks[trackIndex], carIndex, game.random);
  game.skids = [];
  for (const p of game.particles) p.active = false;
  game.screen = 'race';
  game.snapCamera();
  announce(`Race started on ${game.tracks[trackIndex].def.name}. Countdown running.`);
};

/** Snap the camera onto the player (race start, resets, screenshot staging). */
game.snapCamera = function snapCamera() {
  const player = game.race.player;
  game.camera.x = player.x;
  game.camera.y = player.y;
  game.camera.width = CAMERA_WIDTH_MIN + 14;
};

/** Frame the whole grid plus gantry for the start screenshot. */
game.frameStartGrid = function frameStartGrid() {
  const start = game.race.track.samples[0];
  game.camera.x = start.x - start.tx * 16;
  game.camera.y = start.y - start.ty * 16;
  game.camera.width = 92;
};

function spawnParticle(kind, x, y, vx, vy, life, size) {
  for (const p of game.particles) {
    if (p.active) continue;
    p.active = true;
    p.kind = kind;
    p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.life = life; p.maxLife = life; p.size = size;
    return;
  }
}

/** Lay skid marks and smoke from a car's rear tyres while it slides; sparks while it scrapes. */
function emitTyreEffects(car, dt) {
  const tyres = rearTyres(car);
  const sliding = car.drifting || (car.handbrake && car.speed > 7);
  if (sliding) {
    if (car.skidLeft) {
      game.skids.push({ x1: car.skidLeft.x, y1: car.skidLeft.y, x2: tyres.left.x, y2: tyres.left.y });
      game.skids.push({ x1: car.skidRight.x, y1: car.skidRight.y, x2: tyres.right.x, y2: tyres.right.y });
      if (game.skids.length > SKID_CAP) game.skids.splice(0, game.skids.length - SKID_CAP);
    }
    car.skidLeft = tyres.left;
    car.skidRight = tyres.right;
    if (game.random() < 0.42) {
      const side = game.random() < 0.5 ? tyres.left : tyres.right;
      spawnParticle('smoke', side.x, side.y, -car.vx * 0.12 + (game.random() - 0.5) * 2, -car.vy * 0.12 + (game.random() - 0.5) * 2, 0.55 + game.random() * 0.4, 0.65 + game.random() * 0.5);
    }
  } else {
    car.skidLeft = null;
    car.skidRight = null;
  }
  if (car.scraping > 0.4 && game.random() < 0.8) {
    spawnParticle('spark', car.x, car.y, (game.random() - 0.5) * 16, (game.random() - 0.5) * 16, 0.25 + game.random() * 0.2, 1);
  }
  void dt;
}

/**
 * One fixed simulation step: AI drives, physics moves, cars collide, race control judges.
 * With `scriptedPlayer` set, the player's inputs are left as the caller wrote them (shots).
 */
game.stepSimulation = function stepSimulation(dt, scriptedPlayer) {
  const race = game.race;
  game.time += dt;
  const racing = race.phase === PHASE_RACING;
  if (racing) {
    for (const entrant of race.entrants) {
      if (!entrant.isPlayer && !entrant.finished) {
        driveAi(entrant.car, entrant.car.brain, race.track, race.cars, race.player.raceProgress, dt, race.time);
      }
    }
    if (!scriptedPlayer && !shotName) input.applyToCar(race.player);
  } else {
    for (const car of race.cars) { car.throttle = 0; car.brake = 1; car.handbrake = false; }
  }
  let playerEvents = 0;
  for (const car of race.cars) {
    const events = stepCar(car, race.track, dt);
    if (car.isPlayer) playerEvents = events;
    emitTyreEffects(car, dt);
  }
  for (let i = 0; i < race.cars.length; i += 1) {
    for (let j = i + 1; j < race.cars.length; j += 1) {
      collideCars(race.cars[i], race.cars[j]);
    }
  }
  for (const p of game.particles) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) { p.active = false; continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.96; p.vy *= 0.96;
  }
  const raceEvents = stepRace(race, dt);
  for (const event of raceEvents) {
    if (event === 'go') { audio.countdownBeep(true); announce('Go!'); }
    else if (event.startsWith('beep')) audio.countdownBeep(false);
    else if (event === 'lap' || event === 'finalLap') {
      audio.lapChime();
      announce(`Lap ${race.playerEntrant.lap} of 3. Position ${race.playerEntrant.position}.`);
    } else if (event === 'finish') {
      audio.finishJingle();
      saveBestLap(race.track.def.id, race.playerEntrant.bestLap);
      game.screen = 'results';
      announce(`Finished in position ${race.playerEntrant.position}.`);
    } else if (event === 'wrongWay') announce('Wrong way!');
  }
  if (playerEvents & EVENT_SCRAPE) audio.scrape();
  // Camera shake from rumble strips and scrapes.
  const player = race.player;
  game.camera.shake = clamp(player.rumble * 0.5 + player.scraping * 0.7, 0, 1);
};

/** Smooth camera: follow the player with velocity lookahead, widen with speed. */
function updateCamera(dt) {
  const player = game.race.player;
  const lookX = player.x + player.vx * 0.32 + Math.cos(player.heading) * CAMERA_LOOKAHEAD * clamp(player.speed / 40, 0, 1);
  const lookY = player.y + player.vy * 0.32 + Math.sin(player.heading) * CAMERA_LOOKAHEAD * clamp(player.speed / 40, 0, 1);
  const blend = 1 - Math.exp(-dt * 4.2);
  game.camera.x += (lookX - game.camera.x) * blend;
  game.camera.y += (lookY - game.camera.y) * blend;
  const targetWidth = CAMERA_WIDTH_MIN + (CAMERA_WIDTH_MAX - CAMERA_WIDTH_MIN) * clamp(player.speed / 58, 0, 1);
  game.camera.width += (targetWidth - game.camera.width) * (1 - Math.exp(-dt * 2));
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
}

/** Countdown lamps for the gantry: reds fill, then green at GO. */
function gantryLights() {
  const race = game.race;
  if (race.phase === PHASE_COUNTDOWN) {
    const lit = race.countdown > 2.6 ? 1 : race.countdown > 1.6 ? 2 : race.countdown > 0.6 ? 3 : 0;
    return { lit, green: false };
  }
  return { lit: 0, green: race.time < 1.2 };
}

/** Paint one frame: world (track, skids, cars, particles), then screen-space HUD or menus. */
game.render = function render() {
  const cssW = window.innerWidth;
  const cssH = window.innerHeight;
  const dpr = canvas.width / cssW;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (game.screen === 'menu') {
    game.menuHits = drawMenu(ctx, game.tracks, game.selectedTrack, game.selectedCar, loadBestLaps(), cssW, cssH);
    return;
  }
  const race = game.race;
  const viewW = game.camera.width;
  const viewH = viewW * (cssH / cssW);
  const shakeX = game.camera.shake * Math.sin(game.time * 47) * 0.35;
  const shakeY = game.camera.shake * Math.cos(game.time * 53) * 0.35;
  const scale = cssW / viewW;
  ctx.save();
  ctx.translate(cssW / 2, cssH / 2);
  ctx.scale(scale, scale);
  ctx.translate(-game.camera.x + shakeX, -game.camera.y + shakeY);
  const lights = gantryLights();
  drawTrack(ctx, race.track, lights.lit, lights.green);
  drawSkidMarks(ctx, game.skids);
  const sorted = [...race.entrants].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const entrant of sorted) drawCar(ctx, entrant.car, entrant, entrant.isPlayer);
  drawParticles(ctx, game.particles);
  ctx.restore();
  void viewH;
  if (race.phase === PHASE_RACING || race.phase === PHASE_COUNTDOWN) {
    drawSpeedLines(ctx, cssW, cssH, race.player.speed, game.time);
  }
  if (game.screen === 'results') {
    game.resultHits = drawResults(ctx, race, cssW, cssH);
  } else {
    drawHud(ctx, race, cssW, cssH, audio.muted);
    if (game.screen === 'paused') drawPaused(ctx, cssW, cssH);
  }
};

/** Menu and results clicks. */
function handleClicks() {
  const click = input.takeClick();
  if (!click) return;
  audio.unlock();
  if (game.screen === 'menu') {
    for (const box of game.menuHits) {
      if (!hitTest(box, click.x, click.y)) continue;
      audio.click();
      if (box.id.startsWith('track-')) game.selectedTrack = Number(box.id.slice(6));
      else if (box.id.startsWith('car-')) game.selectedCar = Number(box.id.slice(4));
      else if (box.id === 'start') game.startRace(game.selectedTrack, game.selectedCar);
      return;
    }
  } else if (game.screen === 'results') {
    for (const box of game.resultHits) {
      if (!hitTest(box, click.x, click.y)) continue;
      audio.click();
      if (box.id === 'again') game.startRace(game.selectedTrack, game.selectedCar);
      else if (box.id === 'menu') game.screen = 'menu';
      return;
    }
  } else if (game.screen === 'paused') {
    game.screen = 'race';
  }
}

function handleActions() {
  const actions = input.takeActions();
  if (actions & ACTION_MUTE) {
    const muted = audio.toggleMute();
    announce(muted ? 'Sound off.' : 'Sound on.');
  }
  if (game.screen === 'race' || game.screen === 'paused') {
    if (actions & ACTION_PAUSE) {
      game.screen = game.screen === 'paused' ? 'race' : 'paused';
      announce(game.screen === 'paused' ? 'Paused.' : 'Racing.');
    }
    if ((actions & ACTION_RESET) && game.race.phase === PHASE_RACING) {
      resetToTrack(game.race.player, game.race.track);
      game.snapCamera();
      announce('Back on track.');
    }
  }
  if ((actions & ACTION_CONFIRM) && game.screen === 'menu') {
    audio.unlock();
    game.startRace(game.selectedTrack, game.selectedCar);
  }
}

let accumulator = 0;
let lastFrame = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  accumulator += Math.min((now - lastFrame) / 1000, MAX_FRAME);
  lastFrame = now;
  handleClicks();
  handleActions();
  if (game.screen === 'race' && game.race) {
    while (accumulator >= STEP) {
      game.stepSimulation(STEP);
      accumulator -= STEP;
      if (game.screen !== 'race') { accumulator = 0; break; }
    }
    updateCamera(STEP * 2);
  } else {
    accumulator = 0;
  }
  if (game.race) {
    audio.updateEngine(game.race.player.rpm, game.race.player.throttle, game.race.player.drifting, game.screen === 'race' && game.race.phase === PHASE_RACING);
  }
  game.render();
}

window.addEventListener('resize', resizeCanvas);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.screen === 'race') game.screen = 'paused';
});
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
window.addEventListener('keydown', () => audio.unlock(), { once: true });

resizeCanvas();
if (shotName) {
  stageShot(shotName, game);
} else {
  announce('APEX DRIFT. Choose a circuit and a car, then start the race.');
  requestAnimationFrame(frame);
}
