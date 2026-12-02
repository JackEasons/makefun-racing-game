// Race control: the grid, the lights countdown, checkpoint-gated laps, live positions and the
// finish. A lap only counts when its checkpoints were crossed in order, so cutting across the
// infield gains nothing. Positions come from total race progress (laps + distance round).

import { COUNTDOWN_SECONDS, FIELD_SIZE, RACE_LAPS, clamp } from './config.js';
import { CHECKPOINTS } from './tracks.js';
import { AI_DRIVERS, CAR_MODELS, PLAYER_IDENTITY, aiCarStats } from './cars.js';
import { createCar, placeOnGrid } from './physics.js';
import { createAiBrain } from './ai.js';

export const PHASE_GRID = 'grid';
export const PHASE_COUNTDOWN = 'countdown';
export const PHASE_RACING = 'racing';
export const PHASE_FINISHED = 'finished';

/**
 * Build a race on `track` with the player's chosen car model. The player starts P8 so there is
 * always a field to chase; AI fill P1-P7 in skill order with mixed machinery.
 */
export function createRace(track, playerModelIndex, random) {
  const cars = [];
  const entrants = [];
  for (let i = 0; i < FIELD_SIZE - 1; i += 1) {
    const driver = AI_DRIVERS[i];
    const car = createCar(aiCarStats(driver, i), false);
    car.brain = createAiBrain(driver, random);
    cars.push(car);
    entrants.push({
      car, name: driver.name, number: driver.number,
      color: driver.color, stripe: driver.stripe, shape: driver.shape, isPlayer: false,
    });
  }
  const model = CAR_MODELS[playerModelIndex];
  const playerCar = createCar(
    { topSpeed: model.topSpeed, accel: model.accel, grip: model.grip, turn: model.turn, drift: model.drift },
    true,
  );
  cars.push(playerCar);
  entrants.push({
    car: playerCar, name: PLAYER_IDENTITY.name, number: PLAYER_IDENTITY.number,
    color: model.color, stripe: model.stripe, shape: model.shape, isPlayer: true,
  });

  const race = {
    track,
    cars,
    entrants,
    player: playerCar,
    playerEntrant: entrants[entrants.length - 1],
    phase: PHASE_GRID,
    countdown: COUNTDOWN_SECONDS,
    time: 0,
    message: '',
    messageTime: 0,
    finishOrder: [],
    playerFinished: false,
    playerFinishTime: 0,
  };
  resetRace(race);
  return race;
}

/** Form the starting grid behind the line (two columns, staggered) and clear all timing. */
export function resetRace(race) {
  const track = race.track;
  const n = track.samples.length;
  const step = track.totalLength / n;
  race.phase = PHASE_COUNTDOWN;
  race.countdown = COUNTDOWN_SECONDS;
  race.time = 0;
  race.finishOrder = [];
  race.playerFinished = false;
  race.playerFinishTime = 0;
  race.message = '';
  race.messageTime = 0;
  race.entrants.forEach((entrant, gridSlot) => {
    const row = Math.floor(gridSlot / 2);
    const column = gridSlot % 2 === 0 ? -3.4 : 3.4;
    const backMetres = 12 + row * 10;
    const index = Math.round(n - backMetres / step);
    placeOnGrid(entrant.car, track, index, column);
    entrant.car.raceProgress = -backMetres;
    entrant.car.steer = 0;
    entrant.car.throttle = 0;
    entrant.car.brake = 0;
    entrant.car.handbrake = false;
    entrant.lap = 1;
    entrant.started = false;
    entrant.checkpoint = 0;
    entrant.lapStart = 0;
    entrant.lapTimes = [];
    entrant.bestLap = Infinity;
    entrant.finished = false;
    entrant.finishTime = 0;
    entrant.position = gridSlot + 1;
    entrant.wrongWay = false;
    entrant.lastS = entrant.car.progressS;
  });
}

/** Which checkpoint sector a sample index belongs to. */
function sectorOf(track, index) {
  return Math.floor(index / track.checkpointStep) % CHECKPOINTS;
}

/**
 * Advance race timing by dt: countdown, lap/checkpoint bookkeeping, positions, finish detection.
 * Physics and AI run outside; this only watches progress. Returns events for sound and banners:
 * 'go', 'lap', 'finalLap', 'finish', 'wrongWay'.
 */
export function stepRace(race, dt) {
  const events = [];
  if (race.messageTime > 0) race.messageTime -= dt;
  if (race.phase === PHASE_COUNTDOWN) {
    const before = Math.ceil(race.countdown - 0.6);
    race.countdown -= dt;
    const after = Math.ceil(race.countdown - 0.6);
    if (after < before && after >= 1) events.push(`beep${after}`);
    if (race.countdown <= 0.6) {
      race.phase = PHASE_RACING;
      race.time = 0;
      for (const entrant of race.entrants) entrant.lapStart = 0;
      race.message = 'GO!';
      race.messageTime = 1.1;
      events.push('go');
    }
    return events;
  }
  if (race.phase !== PHASE_RACING) return events;
  race.time += dt;

  const track = race.track;
  for (const entrant of race.entrants) {
    const car = entrant.car;
    // Unwrapped progress: laps completed plus distance into the current lap.
    const lapBase = (entrant.lap - 1) * track.totalLength;
    let s = car.progressS;
    if (s < track.totalLength * 0.25 && entrant.lastS > track.totalLength * 0.75) {
      entrant.started = true;
      // Crossed the line: the lap counts only with every checkpoint visited.
      if (entrant.checkpoint >= CHECKPOINTS - 1 && !entrant.finished) {
        const lapTime = race.time - entrant.lapStart;
        entrant.lapTimes.push(lapTime);
        if (lapTime < entrant.bestLap) entrant.bestLap = lapTime;
        entrant.lapStart = race.time;
        if (entrant.lap >= RACE_LAPS) {
          entrant.finished = true;
          entrant.finishTime = race.time;
          car.raceProgress = RACE_LAPS * track.totalLength;
          race.finishOrder.push(entrant);
          if (entrant.isPlayer) {
            race.playerFinished = true;
            race.playerFinishTime = race.time;
            race.phase = PHASE_FINISHED;
            events.push('finish');
          }
        } else {
          entrant.lap += 1;
          entrant.checkpoint = 0;
          if (entrant.isPlayer) {
            events.push('lap');
            if (entrant.lap === RACE_LAPS) { race.message = 'FINAL LAP'; race.messageTime = 1.6; events.push('finalLap'); }
            else { race.message = `LAP ${entrant.lap}`; race.messageTime = 1.2; }
          }
        }
      } else if (!entrant.finished) {
        // Crossed without the checkpoints (a cut): the lap does not count, checkpoints reset.
        entrant.checkpoint = 0;
        if (entrant.isPlayer) { race.message = 'LAP NOT COUNTED — MISSED CHECKPOINT'; race.messageTime = 1.8; }
      }
    }
    entrant.lastS = s;
    const sector = sectorOf(track, car.trackIndex);
    if (sector === entrant.checkpoint + 1) entrant.checkpoint = sector;
    else if (sector === 0 && entrant.checkpoint === 0) entrant.checkpoint = 0;
    // Before the first line crossing, progress is negative (grid distance behind the line),
    // so positions and gaps are correct from lights-out.
    if (!entrant.finished) car.raceProgress = entrant.started ? lapBase + s : s - track.totalLength;

    // Wrong-way: facing against the track direction at speed.
    const sample = track.samples[car.trackIndex];
    const facing = Math.cos(car.heading) * sample.tx + Math.sin(car.heading) * sample.ty;
    const wasWrong = entrant.wrongWay;
    entrant.wrongWay = facing < -0.35 && car.speed > 5;
    if (entrant.isPlayer && entrant.wrongWay && !wasWrong) events.push('wrongWay');
  }

  // Live positions: finished cars keep their finish order, the rest sort by progress.
  const running = race.entrants.filter((e) => !e.finished).sort((a, b) => b.car.raceProgress - a.car.raceProgress);
  race.finishOrder.forEach((entrant, i) => { entrant.position = i + 1; });
  running.forEach((entrant, i) => { entrant.position = race.finishOrder.length + i + 1; });
  return events;
}

/** Final classification once the player finishes: finishers by time, the rest by progress. */
export function finalStandings(race) {
  const finished = [...race.finishOrder];
  const rest = race.entrants
    .filter((e) => !e.finished)
    .sort((a, b) => b.car.raceProgress - a.car.raceProgress);
  // Estimate remaining time for unfinished cars from their pace so the table shows gaps.
  // Gaps are kept monotonic down the order so the table never contradicts itself.
  const leader = finished[0] || rest[0];
  let previousGap = 0;
  return [...finished, ...rest].map((entrant, i) => {
    let gap = 0;
    if (i > 0) {
      if (entrant.finished && leader.finished) gap = entrant.finishTime - leader.finishTime;
      else {
        const metresBehind = leader.car.raceProgress - entrant.car.raceProgress;
        const pace = Math.max(entrant.car.speed, 18);
        gap = clamp(metresBehind / pace, 0.1, 999);
      }
      gap = Math.max(gap, previousGap + 0.4);
    }
    previousGap = gap;
    return { entrant, position: i + 1, gap };
  });
}

/** Gap in metres from the player to the car ahead and behind (for the HUD tower). */
export function playerGaps(race) {
  const sorted = [...race.entrants].sort((a, b) => a.position - b.position);
  const me = race.playerEntrant;
  const ahead = sorted.find((e) => e.position === me.position - 1) || null;
  const behind = sorted.find((e) => e.position === me.position + 1) || null;
  return {
    ahead: ahead ? Math.max(0, ahead.car.raceProgress - me.car.raceProgress) : null,
    behind: behind ? Math.max(0, me.car.raceProgress - behind.car.raceProgress) : null,
    aheadName: ahead ? ahead.name : '',
    behindName: behind ? behind.name : '',
  };
}
