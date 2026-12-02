// Arcade car physics: velocity is split into forward and lateral parts each step, grip bleeds
// the lateral part away, and the handbrake cuts that grip so the car slides — drifting is a
// physics state, not an animation. Off-track grass drags and rumbles; barriers scrape sparks.

import { CAR_RADIUS, RUNOFF, clamp, wrapAngle } from './config.js';
import { locateOnTrack } from './tracks.js';

/** Create a car body at rest. `stats` comes from cars.js; `isPlayer` marks the human's car. */
export function createCar(stats, isPlayer) {
  return {
    x: 0, y: 0, vx: 0, vy: 0, heading: 0,
    steer: 0, throttle: 0, brake: 0, handbrake: false,
    stats, isPlayer,
    speed: 0, forwardSpeed: 0, lateralSpeed: 0,
    drifting: false, offTrack: false, scraping: 0, rumble: 0,
    trackIndex: 0, lateral: 0, progressS: 0,
    rpm: 0, gear: 1,
    skidLeft: null, skidRight: null,
  };
}

/** Place a car on the grid: sample index plus lateral offset, facing along the track. */
export function placeOnGrid(car, track, index, lateralOffset) {
  const n = track.samples.length;
  const sample = track.samples[((index % n) + n) % n];
  car.x = sample.x + sample.nx * lateralOffset;
  car.y = sample.y + sample.ny * lateralOffset;
  car.heading = Math.atan2(sample.ty, sample.tx);
  car.vx = 0; car.vy = 0;
  car.trackIndex = ((index % n) + n) % n;
  car.lateral = lateralOffset;
  car.progressS = sample.s;
  car.skidLeft = null; car.skidRight = null;
}

/**
 * Advance one car by dt. Control inputs are read from the car (steer -1..1, throttle/brake 0..1,
 * handbrake). Returns event flags: DRIFTING while sliding, SCRAPE on barrier contact.
 */
export const EVENT_DRIFT = 1;
export const EVENT_SCRAPE = 2;

export function stepCar(car, track, dt) {
  const stats = car.stats;
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const rx = -fy;
  const ry = fx;
  let forward = car.vx * fx + car.vy * fy;
  let lateral = car.vx * rx + car.vy * ry;

  // Steering authority grows with speed, then eases off at very high speed.
  const speedAbs = Math.abs(forward);
  const steerAuthority = clamp(speedAbs / 6, 0, 1) * (1 - clamp((speedAbs - 38) / 60, 0, 0.35));
  const turnRate = stats.turn * steerAuthority * (car.handbrake ? 1.35 : 1);
  car.heading += car.steer * turnRate * dt * (forward < -0.5 ? -1 : 1);

  // Re-split velocity against the new heading so turning builds lateral slide.
  const nfx = Math.cos(car.heading);
  const nfy = Math.sin(car.heading);
  const nrx = -nfy;
  const nry = nfx;
  forward = car.vx * nfx + car.vy * nfy;
  lateral = car.vx * nrx + car.vy * nry;

  // Engine, brake and reverse.
  if (car.throttle > 0) {
    const falloff = clamp(1 - Math.max(forward, 0) / stats.topSpeed, 0, 1);
    forward += stats.accel * car.throttle * (0.35 + 0.65 * falloff) * dt;
  }
  if (car.brake > 0) {
    if (forward > 0.6) forward -= 26 * car.brake * dt;
    else forward = Math.max(forward - 7 * car.brake * dt, -9);
  }
  // Drag and rolling resistance.
  forward -= forward * 0.22 * dt;
  if (car.throttle === 0 && car.brake === 0) forward -= Math.sign(forward) * Math.min(Math.abs(forward), 1.6 * dt);

  // Grip: lateral velocity decays fast on asphalt, slowly on grass, slowest on the handbrake.
  const onGrass = Math.abs(car.lateral) > track.halfWidth;
  const gripRate = car.handbrake
    ? stats.grip * (1.6 - stats.drift)
    : stats.grip * (onGrass ? 2.2 : 5.2);
  lateral *= Math.exp(-gripRate * dt);
  if (car.handbrake && speedAbs > 4) forward -= forward * 0.55 * dt;

  // Grass drag: running wide costs real speed.
  if (onGrass && Math.abs(forward) > 14) forward -= Math.sign(forward) * 9 * dt;
  car.offTrack = onGrass;
  car.rumble = onGrass && speedAbs > 3 ? Math.min(1, car.rumble + dt * 6) : Math.max(0, car.rumble - dt * 4);

  car.vx = nfx * forward + nrx * lateral;
  car.vy = nfy * forward + nry * lateral;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Barriers: soft walls at the runoff edge push the car back and spark on contact.
  const located = locateOnTrack(track, car.x, car.y, car.trackIndex);
  car.trackIndex = located.index;
  car.lateral = located.lateral;
  car.progressS = located.s;
  const wall = track.halfWidth + RUNOFF;
  car.scraping = Math.max(0, car.scraping - dt * 3);
  let events = 0;
  if (Math.abs(located.lateral) > wall) {
    const sample = track.samples[located.index];
    const sign = Math.sign(located.lateral);
    car.x = sample.x + sample.nx * wall * sign + sample.tx * located.along;
    car.y = sample.y + sample.ny * wall * sign + sample.ty * located.along;
    const intoWall = car.vx * sample.nx * sign + car.vy * sample.ny * sign;
    if (intoWall > 0) {
      // Kill the into-wall velocity with a small bounce; keep most tangential speed so a
      // scrape slows the car without stopping it dead.
      car.vx -= sample.nx * sign * intoWall * 1.25;
      car.vy -= sample.ny * sign * intoWall * 1.25;
      car.vx *= 0.985; car.vy *= 0.985;
    }
    car.scraping = 1;
    events |= EVENT_SCRAPE;
  }

  car.speed = Math.hypot(car.vx, car.vy);
  car.forwardSpeed = forward;
  car.lateralSpeed = lateral;
  car.drifting = Math.abs(lateral) > 3.2 && speedAbs > 8;
  if (car.drifting) events |= EVENT_DRIFT;

  // Fake gearbox for the HUD: six gears across the speed range, RPM saw-tooths within each.
  const speedKmh = Math.abs(forward) * 3.6;
  const gearTops = [38, 68, 102, 140, 182, 240];
  car.gear = 1;
  while (car.gear < 6 && speedKmh > gearTops[car.gear - 1]) car.gear += 1;
  const gearBase = car.gear === 1 ? 0 : gearTops[car.gear - 2];
  const gearSpan = gearTops[car.gear - 1] - gearBase;
  car.rpm = clamp(0.22 + ((speedKmh - gearBase) / gearSpan) * 0.78 + car.throttle * 0.05, 0, 1);
  return events;
}

/** Rear-tyre world points, where skid marks and smoke are born. */
export function rearTyres(car) {
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const rx = -fy;
  const ry = fx;
  const backX = car.x - fx * 1.45;
  const backY = car.y - fy * 1.45;
  return {
    left: { x: backX + rx * 0.82, y: backY + ry * 0.82 },
    right: { x: backX - rx * 0.82, y: backY - ry * 0.82 },
  };
}

/** Circle collision between two cars: push apart, swap a little momentum, slow the hitter. */
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distSq = dx * dx + dy * dy;
  const minDist = CAR_RADIUS * 2;
  if (distSq >= minDist * minDist || distSq === 0) return false;
  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = (minDist - dist) / 2;
  a.x -= nx * overlap; a.y -= ny * overlap;
  b.x += nx * overlap; b.y += ny * overlap;
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const impulse = -rel * 0.55;
    a.vx -= nx * impulse; a.vy -= ny * impulse;
    b.vx += nx * impulse; b.vy += ny * impulse;
    a.vx *= 0.97; a.vy *= 0.97;
    b.vx *= 0.97; b.vy *= 0.97;
  }
  return true;
}

/** Reset a car to the racing line at its current progress (the R key and AI recovery). */
export function resetToTrack(car, track) {
  const sample = track.samples[car.trackIndex];
  car.x = sample.x + sample.nx * sample.lineOffset;
  car.y = sample.y + sample.ny * sample.lineOffset;
  car.heading = Math.atan2(sample.ty, sample.tx);
  car.vx = sample.tx * 8;
  car.vy = sample.ty * 8;
  car.skidLeft = null; car.skidRight = null;
}

/** Angle from a car to a target point, wrapped: the steering error AI and autopilots use. */
export function angleTo(car, x, y) {
  return wrapAngle(Math.atan2(y - car.y, x - car.x) - car.heading);
}
