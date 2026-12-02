// Circuit definitions and the maths every other system shares: each track is a closed Catmull-Rom
// spline through hand-placed control points, sampled once into centreline points with tangents,
// curvature, a racing line and a braking-aware target-speed profile. Physics asks "how far off
// the road am I?", AI asks "where is the line and how fast may I take it?", the race asks "how
// far round am I?" — all three answers come from here.

import { RUNOFF, clamp } from './config.js';

/** Samples around each circuit: fine enough that curvature and progress stay smooth. */
const SAMPLES = 720;
/** Checkpoints per lap: crossing them in order is what makes a lap count. */
export const CHECKPOINTS = 8;

/**
 * The three circuits. Control points are metres in a shared world; the start/finish line sits at
 * sample 0 and the grid forms behind it. Widths differ so each circuit drives differently.
 */
export const TRACK_DEFS = [
  {
    id: 'apex-gp',
    name: 'Apex GP',
    blurb: 'Flowing Grand Prix loop: fast esses, a hairpin that rewards braking early.',
    width: 15,
    points: [
      [0, 0], [70, -6], [130, -22], [168, -58], [172, -100], [140, -128],
      [96, -122], [70, -96], [78, -62], [108, -38], [104, -2], [66, 26],
      [18, 30], [-30, 18], [-62, -10], [-70, -52], [-52, -88], [-20, -70],
      [-16, -34], [-34, -8],
    ],
  },
  {
    id: 'harbour-street',
    name: 'Harbour Street',
    blurb: 'Tight street circuit: chicanes, walls close in, grip beats power.',
    width: 12,
    points: [
      [0, 0], [58, 2], [104, -4], [126, -26], [118, -52], [86, -60],
      [62, -44], [70, -18], [96, 6], [92, 34], [56, 44], [26, 30],
      [8, 44], [-28, 40], [-52, 18], [-46, -12], [-62, -36], [-40, -58],
      [-12, -44], [-8, -18],
    ],
  },
  {
    id: 'speedway',
    name: 'Sunset Speedway',
    blurb: 'Fast banked-feel oval: long straights, gentle arcs, slipstream battles.',
    width: 17,
    points: [
      [0, 0], [90, -4], [160, -24], [196, -62], [188, -104], [140, -128],
      [70, -124], [6, -116], [-56, -118], [-116, -100], [-140, -62],
      [-122, -24], [-70, -4], [-30, 2],
    ],
  },
];

/** Catmull-Rom interpolation between p1 and p2 with neighbours p0 and p3. */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

/** Sample a closed spline through the control points into evenly spaced centreline points. */
function sampleCentreline(points) {
  const raw = [];
  const count = points.length;
  const perSegment = Math.ceil(SAMPLES / count);
  for (let i = 0; i < count; i += 1) {
    const p0 = points[(i - 1 + count) % count];
    const p1 = points[i];
    const p2 = points[(i + 1) % count];
    const p3 = points[(i + 2) % count];
    for (let j = 0; j < perSegment; j += 1) raw.push(catmullRom(p0, p1, p2, p3, j / perSegment));
  }
  // Resample to uniform arc length so "sample index" is proportional to distance.
  const lengths = [0];
  for (let i = 1; i <= raw.length; i += 1) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = lengths[lengths.length - 1];
  const samples = [];
  let cursor = 0;
  for (let i = 0; i < SAMPLES; i += 1) {
    const target = (i / SAMPLES) * total;
    while (cursor < lengths.length - 2 && lengths[cursor + 1] < target) cursor += 1;
    const span = lengths[cursor + 1] - lengths[cursor] || 1;
    const f = (target - lengths[cursor]) / span;
    const a = raw[cursor % raw.length];
    const b = raw[(cursor + 1) % raw.length];
    samples.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f });
  }
  return { samples, totalLength: total };
}

/**
 * Build a runnable track: centreline, tangents, curvature, racing line, target speeds, corner
 * apexes, scenery anchors and world bounds. Pure and deterministic.
 */
export function buildTrack(def) {
  const { samples, totalLength } = sampleCentreline(def.points);
  const n = samples.length;
  const halfWidth = def.width / 2;
  const at = (i) => samples[((i % n) + n) % n];

  for (let i = 0; i < n; i += 1) {
    const prev = at(i - 2);
    const next = at(i + 2);
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    samples[i].tx = dx / len;
    samples[i].ty = dy / len;
    samples[i].nx = -samples[i].ty;
    samples[i].ny = samples[i].tx;
    samples[i].s = (i / n) * totalLength;
  }
  // Curvature from heading change over a short window, smoothed so single samples cannot spike.
  for (let i = 0; i < n; i += 1) {
    const a = at(i - 6);
    const b = at(i + 6);
    let turn = Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx);
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    const arc = (12 / n) * totalLength;
    samples[i].curvature = Math.abs(turn) / arc;
    samples[i].turnSign = Math.sign(turn);
  }
  // Rotate the lap so sample 0 (start/finish) sits on the straightest stretch: the grid forms
  // behind it on tarmac that does not bend away.
  let bestStart = 0;
  let bestScore = Infinity;
  for (let i = 0; i < n; i += 4) {
    let score = 0;
    for (let k = -55; k <= 15; k += 3) score += at(i + k).curvature;
    if (score < bestScore) { bestScore = score; bestStart = i; }
  }
  if (bestStart !== 0) {
    const rotated = samples.slice(bestStart).concat(samples.slice(0, bestStart));
    for (let i = 0; i < n; i += 1) {
      samples[i] = rotated[i];
      samples[i].s = (i / n) * totalLength;
    }
  }
  // Racing line: drift toward the inside of each bend, smoothed into a drivable path.
  for (let i = 0; i < n; i += 1) {
    let offset = 0;
    for (let k = -10; k <= 10; k += 1) {
      const s = at(i + k);
      offset += -s.turnSign * clamp(s.curvature * 90, 0, 1) * (halfWidth - 2.2);
    }
    samples[i].lineOffset = offset / 21;
  }
  for (let pass = 0; pass < 2; pass += 1) {
    const copy = samples.map((s) => s.lineOffset);
    for (let i = 0; i < n; i += 1) {
      samples[i].lineOffset = (copy[(i - 3 + n) % n] + copy[i] * 2 + copy[(i + 3) % n]) / 4;
    }
  }
  // Target speed from curvature, then a backward braking pass so corners are approached slowly.
  const MAX_SPEED = 62;
  for (let i = 0; i < n; i += 1) {
    const grip = 15.5;
    samples[i].targetSpeed = clamp(Math.sqrt(grip / Math.max(samples[i].curvature, 0.004)), 13, MAX_SPEED);
  }
  for (let pass = 0; pass < 3; pass += 1) {
    for (let i = n - 1; i >= 0; i -= 1) {
      const next = at(i + 1);
      const stepLength = totalLength / n;
      const reachable = Math.sqrt(next.targetSpeed * next.targetSpeed + 2 * 13 * stepLength);
      if (samples[i].targetSpeed > reachable) samples[i].targetSpeed = reachable;
    }
  }
  // Apexes: the strongest curvature peaks, well separated — one marker per real corner.
  const maxCurvature = Math.max(...samples.map((s) => s.curvature));
  const apexThreshold = Math.max(0.014, maxCurvature * 0.42);
  const apexes = [];
  for (let i = 0; i < n; i += 1) {
    const c = samples[i].curvature;
    if (c < apexThreshold) continue;
    let isPeak = true;
    for (let k = -20; k <= 20; k += 2) {
      if (at(i + k).curvature > c) { isPeak = false; break; }
    }
    if (!isPeak) continue;
    if (apexes.some((a) => Math.min(Math.abs(a.index - i), n - Math.abs(a.index - i)) < 44)) continue;
    apexes.push({ index: i, x: samples[i].x, y: samples[i].y, turnSign: samples[i].turnSign });
  }
  // Scenery: trees scattered off the road and a grandstand by the start straight.
  const trees = [];
  let seed = def.id.length * 7919 + 13;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const clearOfRoad = (x, y, r) => {
    const need = halfWidth + RUNOFF + r + 1.5;
    for (let i = 0; i < n; i += 3) {
      const s = samples[i];
      const dx = s.x - x;
      const dy = s.y - y;
      if (dx * dx + dy * dy < need * need) return false;
    }
    return true;
  };
  for (let i = 0; i < n; i += 7) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      if (rand() < 0.45) continue;
      const dist = halfWidth + RUNOFF + 5 + rand() * 26;
      const tree = { x: s.x + s.nx * side * dist + (rand() - 0.5) * 8, y: s.y + s.ny * side * dist + (rand() - 0.5) * 8, r: 2.6 + rand() * 2.4 };
      if (clearOfRoad(tree.x, tree.y, tree.r)) trees.push(tree);
    }
  }
  const start = samples[0];
  const stand = {
    x: start.x + start.nx * (halfWidth + RUNOFF + 9),
    y: start.y + start.ny * (halfWidth + RUNOFF + 9),
    angle: Math.atan2(start.ty, start.tx),
  };
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.x); minY = Math.min(minY, s.y);
    maxX = Math.max(maxX, s.x); maxY = Math.max(maxY, s.y);
  }
  return {
    def, samples, totalLength, halfWidth, apexes, trees, stand,
    bounds: { minX: minX - 40, minY: minY - 40, maxX: maxX + 40, maxY: maxY + 40 },
    checkpointStep: Math.floor(n / CHECKPOINTS),
  };
}

/** Sample at a fractional index (wraps), for smooth lookups. */
export function sampleAt(track, index) {
  const n = track.samples.length;
  const wrapped = ((index % n) + n) % n;
  const lo = Math.floor(wrapped);
  const hi = (lo + 1) % n;
  const f = wrapped - lo;
  const a = track.samples[lo];
  const b = track.samples[hi];
  return {
    x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f,
    tx: a.tx + (b.tx - a.tx) * f, ty: a.ty + (b.ty - a.ty) * f,
    nx: a.nx + (b.nx - a.nx) * f, ny: a.ny + (b.ny - a.ny) * f,
    lineOffset: a.lineOffset + (b.lineOffset - a.lineOffset) * f,
    targetSpeed: a.targetSpeed + (b.targetSpeed - a.targetSpeed) * f,
    curvature: a.curvature + (b.curvature - a.curvature) * f,
  };
}

/**
 * Locate a world point on the track: nearest sample index (searched near `hint`), signed lateral
 * offset (positive = left of travel) and distance along the lap. Cars keep a hint so this stays
 * cheap and cannot snap across the infield.
 */
export function locateOnTrack(track, x, y, hint) {
  const n = track.samples.length;
  let best = hint | 0;
  let bestDist = Infinity;
  for (let k = -40; k <= 40; k += 1) {
    const i = (((hint | 0) + k) % n + n) % n;
    const s = track.samples[i];
    const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
    if (d < bestDist) { bestDist = d; best = i; }
  }
  const s = track.samples[best];
  const dx = x - s.x;
  const dy = y - s.y;
  const lateral = dx * s.nx + dy * s.ny;
  const along = dx * s.tx + dy * s.ty;
  return { index: best, lateral, along, s: s.s + along };
}

/** World point on the racing line `ahead` metres past sample `index`, shifted by `extraOffset`. */
export function racingLinePoint(track, index, aheadMetres, extraOffset) {
  const n = track.samples.length;
  const step = track.totalLength / n;
  const sample = sampleAt(track, index + aheadMetres / step);
  const offset = sample.lineOffset + (extraOffset || 0);
  return {
    x: sample.x + sample.nx * offset,
    y: sample.y + sample.ny * offset,
    targetSpeed: sample.targetSpeed,
    curvature: sample.curvature,
  };
}

/** Lowest target speed in the next `metres`: what the AI brakes for. */
export function brakingTarget(track, index, metres) {
  const n = track.samples.length;
  const step = track.totalLength / n;
  const count = Math.max(1, Math.round(metres / step));
  let lowest = Infinity;
  for (let k = 0; k <= count; k += 3) {
    lowest = Math.min(lowest, track.samples[(((index | 0) + k) % n + n) % n].targetSpeed);
  }
  return lowest;
}
