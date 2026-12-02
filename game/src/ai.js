// AI drivers: each follows the racing line with a personal lookahead, brakes for the corner
// ahead using the track's speed profile, and offsets to overtake when a rival blocks the line.
// Rubber-banding keeps the field close: cars far behind the player gain a little pace, cars far
// ahead give a little back — the race stays a race for all three laps.

import { clamp } from './config.js';
import { brakingTarget, racingLinePoint } from './tracks.js';
import { angleTo, resetToTrack } from './physics.js';

/** Per-driver runtime state: mistake timer, current overtake offset, stuck recovery. */
export function createAiBrain(driver, random) {
  return {
    driver,
    random,
    mistakeTimer: 4 + random() * 10,
    mistakeOffset: 0,
    mistakeBrake: 1,
    overtakeOffset: 0,
    stuckTime: 0,
    wobblePhase: random() * Math.PI * 2,
  };
}

/**
 * Rubber-band factor from the gap to the player in metres of race progress: behind = faster,
 * ahead = slower, clamped so it never feels like teleporting.
 */
export function rubberBand(gapToPlayer) {
  return clamp(1 + gapToPlayer * 0.0011, 0.94, 1.07);
}

/**
 * Drive one AI car for this step: writes steer/throttle/brake/handbrake on the car.
 * `field` is every car (for overtaking), `playerProgress` anchors the rubber band.
 */
export function driveAi(car, brain, track, field, playerProgress, dt, time) {
  const driver = brain.driver;
  const speed = car.speed;

  // Occasional mistakes: run wide or brake late for a second or two.
  brain.mistakeTimer -= dt;
  if (brain.mistakeTimer <= 0) {
    brain.mistakeTimer = 6 + brain.random() * 14 / Math.max(driver.steadiness, 0.3);
    if (brain.random() > driver.steadiness) {
      brain.mistakeOffset = (brain.random() - 0.5) * 7;
      brain.mistakeBrake = 0.82 + brain.random() * 0.2;
    } else {
      brain.mistakeOffset = 0;
      brain.mistakeBrake = 1;
    }
  }

  // Overtaking: if a car sits ahead on our line, shift the target sideways to pass, and only
  // lift off when genuinely close behind it — never form a slow train.
  let desiredOffset = brain.mistakeOffset + Math.sin(time * 0.7 + brain.wobblePhase) * 0.7;
  let followCap = Infinity;
  for (const other of field) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const ahead = dx * Math.cos(car.heading) + dy * Math.sin(car.heading);
    const side = -dx * Math.sin(car.heading) + dy * Math.cos(car.heading);
    if (ahead > 0 && ahead < 22 && Math.abs(side) < 3.4) {
      const passSide = side > 0 ? -1 : 1;
      desiredOffset += passSide * (3.0 + driver.aggression * 2.2);
      if (ahead < 7 && Math.abs(side) < 1.8) followCap = other.speed + 1.5;
      break;
    }
  }
  brain.overtakeOffset += clamp(desiredOffset - brain.overtakeOffset, -dt * 9, dt * 9);
  const offset = clamp(brain.overtakeOffset, -track.halfWidth + 1.6, track.halfWidth - 1.6);

  // Steering: aim at a lookahead point on the (offset) racing line.
  const lookahead = 9 + speed * 0.55;
  const target = racingLinePoint(track, car.trackIndex, lookahead, offset);
  const error = angleTo(car, target.x, target.y);
  car.steer = clamp(error * 2.4, -1, 1);

  // Throttle and brake from the corner speed ahead, scaled by skill and rubber-banding. The
  // track profile already contains braking zones, so the lookahead stays short.
  const gap = playerProgress - car.raceProgress;
  const pace = driver.skill * rubberBand(gap) * brain.mistakeBrake;
  const cornerSpeed = brakingTarget(track, car.trackIndex, 13 + speed * 0.75) * pace;
  const wanted = Math.min(cornerSpeed, followCap);
  if (car.forwardSpeed > wanted + 2) {
    car.brake = clamp((car.forwardSpeed - wanted) / 8, 0.3, 1);
    car.throttle = 0;
  } else {
    car.brake = 0;
    car.throttle = 1;
  }
  // A touch of handbrake drama from aggressive drivers in the tightest bends.
  car.handbrake = driver.aggression > 0.75 && target.curvature > 0.045 && speed > 16 && Math.abs(error) > 0.5;

  // Recovery: a car wedged, spun or crawling while trying to drive gets reset to the line.
  const sample = track.samples[car.trackIndex];
  const facing = Math.cos(car.heading) * sample.tx + Math.sin(car.heading) * sample.ty;
  if ((speed < 2.5 && car.throttle > 0) || (speed < 1.2 && facing < 0.2)) brain.stuckTime += dt;
  else brain.stuckTime = Math.max(0, brain.stuckTime - dt * 2);
  if (brain.stuckTime > 1.2) {
    resetToTrack(car, track);
    brain.stuckTime = 0;
  }
}
