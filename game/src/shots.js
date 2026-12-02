// Screenshot scenes behind ?shot=cover|drift|start|results. Each stages a real race state and
// then plays the actual simulation forward — physics, AI, skids and smoke all run for real —
// so every frame is what the game genuinely looks like, and the same seed gives the same frame.

import { STEP } from './config.js';
import { PHASE_COUNTDOWN, PHASE_FINISHED, PHASE_RACING } from './race.js';
import { createAiBrain, driveAi } from './ai.js';
import { AI_DRIVERS } from './cars.js';

/** A competent autopilot brain for the player's car during staged scenes. */
function playerBrain(random) {
  return createAiBrain({ ...AI_DRIVERS[0], skill: 1.06, aggression: 0.8, steadiness: 0.98 }, random);
}

/** Run the simulation with the autopilot driving the player. */
function runAutopilot(game, seconds) {
  const brain = game.shotBrain;
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    const race = game.race;
    if (race.phase === PHASE_RACING) {
      driveAi(race.player, brain, race.track, race.cars, race.player.raceProgress, STEP, race.time);
    }
    game.stepSimulation(STEP);
    if (race.phase === PHASE_FINISHED) break;
  }
}

/** Teleport an entrant to a distance before the start line at speed, mid-race. */
function placeAtSpeed(game, entrant, metresBeforeLine, lateral, speed, lap) {
  const track = game.race.track;
  const n = track.samples.length;
  const step = track.totalLength / n;
  const index = Math.round(n - metresBeforeLine / step);
  const sample = track.samples[((index % n) + n) % n];
  const car = entrant.car;
  car.x = sample.x + sample.nx * lateral;
  car.y = sample.y + sample.ny * lateral;
  car.heading = Math.atan2(sample.ty, sample.tx);
  car.vx = sample.tx * speed;
  car.vy = sample.ty * speed;
  car.trackIndex = ((index % n) + n) % n;
  car.lateral = lateral;
  car.progressS = sample.s;
  entrant.lap = lap;
  entrant.started = true;
  entrant.checkpoint = 6;
  entrant.lastS = sample.s;
  entrant.lapStart = game.race.time - 24;
  entrant.lapTimes = [31.42];
  entrant.bestLap = 31.42;
  car.raceProgress = (lap - 1) * track.totalLength + sample.s;
}

/**
 * Cover: lap 2 on the start/finish straight — the player closing on the checkered line at full
 * speed with rivals around, full HUD up. The player is still shedding a slide from the last
 * corner, so smoke and fresh skid marks show the drift.
 */
function stageCover(game) {
  game.startRace(0, 0);
  const race = game.race;
  race.phase = PHASE_RACING;
  race.time = 58.4;
  const spots = [
    [54, -3.0, 50], [45, 3.0, 49], [37, -3.4, 48], [21, 3.2, 47],
    [13, -2.6, 46], [62, 1.4, 51], [5, 2.4, 45],
  ];
  race.entrants.forEach((entrant, i) => {
    if (entrant.isPlayer) placeAtSpeed(game, entrant, 29, 0.6, 49, 2);
    else placeAtSpeed(game, entrant, spots[i][0], spots[i][1], spots[i][2], 2);
  });
  // Residual slide: velocity angled off the nose so the tyres smoke and mark the road.
  const player = race.player;
  const slide = 0.24;
  const speed = Math.hypot(player.vx, player.vy);
  const velAngle = Math.atan2(player.vy, player.vx) + slide;
  player.vx = Math.cos(velAngle) * speed;
  player.vy = Math.sin(velAngle) * speed;
  runAutopilot(game, 0.42);
  game.snapCamera();
  game.camera.width = 106;
}

/**
 * Drift: the player handbrake-sliding through the tightest hairpin with smoke, skid marks and
 * a rival right behind. Inputs are scripted (steer in, handbrake, counter-steer) through the
 * real physics.
 */
/** Place an entrant at a sample index on the racing line at speed, mid-race on lap 2. */
function placeAtIndex(game, entrant, index, lateralExtra, speed) {
  const track = game.race.track;
  const n = track.samples.length;
  const sample = track.samples[((index % n) + n) % n];
  const car = entrant.car;
  car.x = sample.x + sample.nx * (sample.lineOffset + lateralExtra);
  car.y = sample.y + sample.ny * (sample.lineOffset + lateralExtra);
  car.heading = Math.atan2(sample.ty, sample.tx);
  car.vx = sample.tx * speed;
  car.vy = sample.ty * speed;
  car.trackIndex = ((index % n) + n) % n;
  car.lateral = sample.lineOffset + lateralExtra;
  car.progressS = sample.s;
  entrant.lap = 2;
  entrant.started = true;
  entrant.checkpoint = Math.floor(car.trackIndex / track.checkpointStep) % 8;
  entrant.lastS = sample.s;
  entrant.lapStart = game.race.time - 18;
  entrant.lapTimes = [33.08];
  entrant.bestLap = 33.08;
  car.raceProgress = track.totalLength + sample.s;
}

function stageDrift(game) {
  game.startRace(0, 1);
  const race = game.race;
  const track = race.track;
  race.phase = PHASE_RACING;
  race.time = 96.2;
  // The sharpest apex on the circuit is the hairpin.
  let apex = track.apexes[0];
  for (const a of track.apexes) {
    if (track.samples[a.index].curvature > track.samples[apex.index].curvature) apex = a;
  }
  const n = track.samples.length;
  const step = track.totalLength / n;
  const metresToSamples = (m) => Math.round(m / step);
  const player = race.player;
  // Player approaches on the racing line; two rivals chase, the rest of the field is spread
  // around the lap so gaps and positions read sensibly.
  placeAtIndex(game, race.playerEntrant, apex.index - metresToSamples(64), 0, 30);
  const others = race.entrants.filter((e) => !e.isPlayer);
  placeAtIndex(game, others[0], apex.index - metresToSamples(76), 1.8, 29);
  placeAtIndex(game, others[1], apex.index - metresToSamples(88), -1.6, 28);
  placeAtIndex(game, others[2], apex.index + metresToSamples(46), 0, 24);
  placeAtIndex(game, others[3], apex.index - metresToSamples(150), 0, 30);
  placeAtIndex(game, others[4], apex.index + metresToSamples(120), 0, 28);
  placeAtIndex(game, others[5], apex.index - metresToSamples(220), 0, 30);
  placeAtIndex(game, others[6], apex.index + metresToSamples(210), 0, 29);
  // Autopilot drives the approach; near the apex the handbrake comes on and the slide builds,
  // then the autopilot catches it. Capture mid-slide, just past the apex.
  const turn = apex.turnSign >= 0 ? 1 : -1;
  const brain = game.shotBrain;
  let captured = false;
  for (let i = 0; i < Math.round(4 / STEP) && !captured; i += 1) {
    driveAi(player, brain, track, race.cars, player.raceProgress, STEP, race.time);
    const toApex = ((apex.index - player.trackIndex) % n + n) % n;
    const pastApex = ((player.trackIndex - apex.index) % n + n) % n;
    if (toApex < metresToSamples(26)) {
      player.handbrake = true;
      player.steer = Math.max(-1, Math.min(1, player.steer * 1.2 + turn * 0.38));
      player.throttle = 0.75;
      player.brake = 0;
    } else if (pastApex < metresToSamples(16)) {
      player.handbrake = true;
      player.throttle = 0.9;
    }
    game.stepSimulation(STEP, true);
    if (pastApex > metresToSamples(1) && pastApex < metresToSamples(12) && player.drifting) captured = true;
  }
  game.snapCamera();
  game.camera.width = 88;
}

/** Start: the full grid under the gantry with three reds lit, a breath before GO. */
function stageStart(game) {
  game.startRace(0, 0);
  const race = game.race;
  race.phase = PHASE_COUNTDOWN;
  race.countdown = 1.1;
  game.frameStartGrid();
}

/** Results: a whole race run by the autopilot to the flag, then the podium screen. */
function stageResults(game) {
  game.startRace(0, 1);
  runAutopilot(game, 240);
  game.screen = 'results';
}

/** Stage the named scene on the game and mark the frame ready for capture. */
export function stageShot(name, game) {
  game.shotBrain = playerBrain(game.random);
  if (name === 'drift') stageDrift(game);
  else if (name === 'start') stageStart(game);
  else if (name === 'results') stageResults(game);
  else stageCover(game);
  game.render();
  window.__shotReady = true;
}
