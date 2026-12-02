// Everything drawn over the road: the race HUD (speed, gear, lap, position, minimap, gaps),
// the track/car select menus, countdown banner and the results podium. HUD panels hug the
// screen edges so the road stays clear; menus are mouse-clickable via returned hit boxes.

import { FONT, PALETTE, RACE_LAPS, clamp, formatClock, formatTime } from './config.js';
import { CAR_MODELS, carRatings } from './cars.js';
import { TRACK_DEFS } from './tracks.js';
import { finalStandings, playerGaps } from './race.js';

/** Screen-space text with a cached font string per size/weight. */
const fontCache = new Map();
function text(ctx, value, x, y, size, color, align, weight) {
  const key = `${weight || 600}-${size}`;
  if (!fontCache.has(key)) fontCache.set(key, `${weight || 600} ${size}px ${FONT}`);
  ctx.font = fontCache.get(key);
  ctx.fillStyle = color;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(value, x, y);
}

/** Translucent HUD panel with a hairline edge. */
function panel(ctx, x, y, w, h) {
  ctx.fillStyle = PALETTE.hudPanel;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = PALETTE.hudEdge;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Minimap: the whole circuit outline with every car as a dot — the track at a glance. */
export function drawMinimap(ctx, track, entrants, x, y, w, h) {
  panel(ctx, x, y, w, h);
  const b = track.bounds;
  const scale = Math.min((w - 18) / (b.maxX - b.minX), (h - 18) / (b.maxY - b.minY));
  const ox = x + w / 2 - ((b.minX + b.maxX) / 2) * scale;
  const oy = y + h / 2 - ((b.minY + b.maxY) / 2) * scale;
  const px = (wx) => ox + wx * scale;
  const py = (wy) => oy + wy * scale;
  ctx.strokeStyle = '#dfe6ef';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  track.samples.forEach((s, i) => { if (i === 0) ctx.moveTo(px(s.x), py(s.y)); else ctx.lineTo(px(s.x), py(s.y)); });
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#3a3f47';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  // Start tick.
  const s0 = track.samples[0];
  ctx.fillStyle = '#f4f6f9';
  ctx.fillRect(px(s0.x) - 2, py(s0.y) - 2, 4, 4);
  for (const entrant of entrants) {
    ctx.fillStyle = entrant.color;
    ctx.beginPath();
    ctx.arc(px(entrant.car.x), py(entrant.car.y), entrant.isPlayer ? 4.4 : 3.2, 0, Math.PI * 2);
    ctx.fill();
    if (entrant.isPlayer) {
      ctx.strokeStyle = '#14161a';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }
  text(ctx, track.def.name.toUpperCase(), x + 10, y + 16, 10, PALETTE.muted, 'left', 700);
}

/** Speedometer block: big km/h, gear, RPM bar, drift flag. */
function drawSpeedometer(ctx, car, x, y, w) {
  panel(ctx, x, y, w, 104);
  const kmh = Math.round(Math.abs(car.forwardSpeed) * 3.6);
  text(ctx, String(kmh), x + w - 16, y + 58, 52, PALETTE.text, 'right', 800);
  text(ctx, 'km/h', x + w - 16, y + 78, 13, PALETTE.muted, 'right', 700);
  text(ctx, `GEAR ${car.gear}`, x + 14, y + 30, 15, PALETTE.accent, 'left', 800);
  // RPM bar with a redline zone.
  const barX = x + 14;
  const barY = y + 84;
  const barW = w - 28;
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(barX, barY, barW, 9);
  const rpmW = barW * clamp(car.rpm, 0, 1);
  ctx.fillStyle = car.rpm > 0.86 ? PALETTE.bad : PALETTE.accent;
  ctx.fillRect(barX, barY, rpmW, 9);
  ctx.fillStyle = 'rgba(255,90,90,0.5)';
  ctx.fillRect(barX + barW * 0.86, barY, barW * 0.14, 9);
  if (car.drifting) text(ctx, 'DRIFT!', x + 14, y + 56, 17, '#7dd7ff', 'left', 800);
  else if (car.offTrack) text(ctx, 'OFF TRACK', x + 14, y + 56, 13, PALETTE.bad, 'left', 800);
}

/** Lap/position tower: LAP x/3, big position, race clock, last/best lap, gaps. */
function drawRaceTower(ctx, race, x, y, w) {
  panel(ctx, x, y, w, 150);
  const me = race.playerEntrant;
  text(ctx, `LAP ${Math.min(me.lap, RACE_LAPS)}/${RACE_LAPS}`, x + 14, y + 32, 24, PALETTE.text, 'left', 800);
  text(ctx, `P${me.position}`, x + w - 14, y + 40, 38, PALETTE.accent, 'right', 800);
  text(ctx, `of ${race.entrants.length}`, x + w - 14, y + 58, 11, PALETTE.muted, 'right', 700);
  text(ctx, `TIME ${formatClock(race.time)}`, x + 14, y + 60, 14, PALETTE.muted, 'left', 700);
  const last = me.lapTimes[me.lapTimes.length - 1];
  text(ctx, `LAST ${formatTime(last)}`, x + 14, y + 84, 13, PALETTE.text, 'left', 600);
  text(ctx, `BEST ${formatTime(me.bestLap)}`, x + 14, y + 104, 13, PALETTE.good, 'left', 600);
  const gaps = playerGaps(race);
  const aheadText = gaps.ahead === null ? 'LEADER' : `▲ ${gaps.aheadName} +${gaps.ahead.toFixed(0)}m`;
  const behindText = gaps.behind === null ? 'LAST' : `▼ ${gaps.behindName} -${gaps.behind.toFixed(0)}m`;
  text(ctx, aheadText, x + 14, y + 126, 12, PALETTE.muted, 'left', 600);
  text(ctx, behindText, x + 14, y + 142, 12, PALETTE.muted, 'left', 600);
}

/** Centre banner: countdown numerals, GO, final lap, wrong way. */
function drawBanner(ctx, race, width, height) {
  const cx = width / 2;
  if (race.phase === 'countdown') {
    const lit = race.countdown > 2.6 ? 1 : race.countdown > 1.6 ? 2 : race.countdown > 0.6 ? 3 : 0;
    text(ctx, 'READY…', cx, height * 0.3, 30, PALETTE.text, 'center', 800);
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = i < lit ? '#ff3b30' : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(cx - 44 + i * 44, height * 0.3 + 34, 15, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (race.messageTime > 0 && race.message) {
    const big = race.message === 'GO!' || race.message === 'FINAL LAP';
    text(ctx, race.message, cx, height * 0.34, big ? 54 : 26, race.message === 'GO!' ? PALETTE.good : PALETTE.accent, 'center', 800);
  }
  if (race.playerEntrant.wrongWay) {
    text(ctx, '⚠ WRONG WAY', cx, height * 0.44, 34, PALETTE.bad, 'center', 800);
  }
}

/** The full in-race HUD. */
export function drawHud(ctx, race, width, height, muted) {
  drawRaceTower(ctx, race, 14, 14, 216);
  drawMinimap(ctx, race.track, race.entrants, width - 206, 14, 192, 150);
  drawSpeedometer(ctx, race.player, width - 226, height - 118, 212);
  panel(ctx, 14, height - 62, 330, 48);
  text(ctx, 'WASD / ←↑→↓ drive · SPACE drift · R reset · P pause · M ' + (muted ? 'unmute' : 'mute'), 26, height - 32, 12.5, PALETTE.muted, 'left', 600);
  drawBanner(ctx, race, width, height);
}

/** Star row for car stats on the select screen. */
function drawStars(ctx, x, y, value) {
  for (let i = 0; i < 5; i += 1) {
    ctx.fillStyle = i < value ? PALETTE.accent : 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.arc(x + i * 16, y, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Mini track outline used on the select cards. */
function drawTrackThumb(ctx, track, x, y, w, h) {
  const b = track.bounds;
  const scale = Math.min(w / (b.maxX - b.minX), h / (b.maxY - b.minY));
  const ox = x + w / 2 - ((b.minX + b.maxX) / 2) * scale;
  const oy = y + h / 2 - ((b.minY + b.maxY) / 2) * scale;
  ctx.strokeStyle = '#dfe6ef';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  track.samples.forEach((s, i) => {
    const px = ox + s.x * scale;
    const py = oy + s.y * scale;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#3a3f47';
  ctx.lineWidth = 2;
  ctx.stroke();
}

/**
 * Title / select screen: pick a circuit and a car, then START RACE. Returns clickable regions
 * ({id, x, y, w, h}) the input layer hit-tests. `tracks` are built track objects.
 */
export function drawMenu(ctx, tracks, selectedTrack, selectedCar, bestLaps, width, height) {
  ctx.fillStyle = '#10141c';
  ctx.fillRect(0, 0, width, height);
  // Checkered header strip.
  const sq = 16;
  for (let x = 0; x < width; x += sq) {
    for (let row = 0; row < 2; row += 1) {
      ctx.fillStyle = ((x / sq) + row) % 2 === 0 ? '#f4f6f9' : '#14161a';
      ctx.fillRect(x, row * sq, sq, sq);
    }
  }
  text(ctx, 'APEX DRIFT', width / 2, 92, 52, PALETTE.text, 'center', 800);
  text(ctx, 'Top-down circuit racing · 3 laps · 8 cars · drift to win', width / 2, 118, 15, PALETTE.muted, 'center', 600);

  const hits = [];
  text(ctx, '1 · CHOOSE YOUR CIRCUIT', width / 2, 152, 15, PALETTE.accent, 'center', 800);
  const cardW = Math.min(300, (width - 80) / 3);
  const cardH = 168;
  const startX = (width - (cardW * 3 + 24)) / 2;
  TRACK_DEFS.forEach((def, i) => {
    const x = startX + i * (cardW + 12);
    const y = 164;
    ctx.fillStyle = i === selectedTrack ? 'rgba(255,181,46,0.16)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 12);
    ctx.fill();
    ctx.strokeStyle = i === selectedTrack ? PALETTE.accent : 'rgba(255,255,255,0.2)';
    ctx.lineWidth = i === selectedTrack ? 2.5 : 1;
    ctx.stroke();
    drawTrackThumb(ctx, tracks[i], x + 12, y + 10, cardW - 24, 84);
    text(ctx, def.name, x + cardW / 2, y + 118, 17, PALETTE.text, 'center', 800);
    text(ctx, `${(tracks[i].totalLength / 1000).toFixed(2)} km · best ${formatTime(bestLaps[def.id])}`, x + cardW / 2, y + 138, 12, PALETTE.muted, 'center', 600);
    hits.push({ id: `track-${i}`, x, y, w: cardW, h: cardH });
  });

  text(ctx, '2 · CHOOSE YOUR CAR', width / 2, 368, 15, PALETTE.accent, 'center', 800);
  CAR_MODELS.forEach((model, i) => {
    const x = startX + i * (cardW + 12);
    const y = 380;
    const h = 150;
    ctx.fillStyle = i === selectedCar ? 'rgba(255,181,46,0.16)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, h, 12);
    ctx.fill();
    ctx.strokeStyle = i === selectedCar ? PALETTE.accent : 'rgba(255,255,255,0.2)';
    ctx.lineWidth = i === selectedCar ? 2.5 : 1;
    ctx.stroke();
    ctx.fillStyle = model.color;
    ctx.beginPath();
    ctx.roundRect(x + cardW / 2 - 42, y + 14, 84, 30, 9);
    ctx.fill();
    ctx.fillStyle = model.stripe;
    ctx.fillRect(x + cardW / 2 - 42, y + 25, 84, 8);
    text(ctx, model.name, x + cardW / 2, y + 68, 17, PALETTE.text, 'center', 800);
    const ratings = carRatings(model);
    text(ctx, 'SPEED', x + 26, y + 92, 11, PALETTE.muted, 'left', 700);
    drawStars(ctx, x + 92, y + 88, ratings.speed);
    text(ctx, 'ACCEL', x + 26, y + 112, 11, PALETTE.muted, 'left', 700);
    drawStars(ctx, x + 92, y + 108, ratings.accel);
    text(ctx, 'GRIP', x + 26, y + 132, 11, PALETTE.muted, 'left', 700);
    drawStars(ctx, x + 92, y + 128, ratings.grip);
    hits.push({ id: `car-${i}`, x, y, w: cardW, h });
  });

  const btnW = 300;
  const btnH = 56;
  const btnX = (width - btnW) / 2;
  const btnY = height - 92;
  ctx.fillStyle = PALETTE.accent;
  ctx.beginPath();
  ctx.roundRect(btnX, btnY, btnW, btnH, 12);
  ctx.fill();
  text(ctx, '🏁 START RACE', width / 2, btnY + 37, 22, '#14161a', 'center', 800);
  hits.push({ id: 'start', x: btnX, y: btnY, w: btnW, h: btnH });
  text(ctx, 'Drive: WASD / arrows · Handbrake drift: SPACE · Reset: R · Pause: P · Sound: M', width / 2, height - 14, 12.5, PALETTE.muted, 'center', 600);
  return hits;
}

/** Results: podium for the top three plus the full classification with gaps and best laps. */
export function drawResults(ctx, race, width, height) {
  ctx.fillStyle = 'rgba(10,12,18,0.72)';
  ctx.fillRect(0, 0, width, height);
  const standings = finalStandings(race);
  const me = race.playerEntrant;
  text(ctx, '🏆 RACE RESULTS', width / 2, 64, 38, PALETTE.text, 'center', 800);
  text(ctx, `${race.track.def.name} · You finished P${me.position} · Best lap ${formatTime(me.bestLap)}`, width / 2, 92, 15, PALETTE.muted, 'center', 600);

  // Podium blocks: P2 left, P1 centre (tallest), P3 right.
  const podiumY = 300;
  const blocks = [
    { entry: standings[1], x: width / 2 - 230, h: 84, label: '2' },
    { entry: standings[0], x: width / 2 - 75, h: 124, label: '1' },
    { entry: standings[2], x: width / 2 + 80, h: 58, label: '3' },
  ];
  for (const block of blocks) {
    if (!block.entry) continue;
    const e = block.entry.entrant;
    ctx.fillStyle = e.color;
    ctx.beginPath();
    ctx.roundRect(block.x + 18, podiumY - block.h - 46, 114, 34, 8);
    ctx.fill();
    ctx.fillStyle = e.stripe;
    ctx.fillRect(block.x + 18, podiumY - block.h - 32, 114, 7);
    text(ctx, `#${e.number} ${e.name}`, block.x + 75, podiumY - block.h - 56, 14, PALETTE.text, 'center', 800);
    ctx.fillStyle = block.label === '1' ? '#e8b23a' : '#565d6a';
    ctx.fillRect(block.x, podiumY - block.h, 150, block.h);
    text(ctx, block.label, block.x + 75, podiumY - block.h / 2 + 16, 40, '#14161a', 'center', 800);
  }

  // Classification table.
  const tableX = width / 2 - 300;
  const tableY = 330;
  panel(ctx, tableX, tableY, 600, 8 * 30 + 44);
  text(ctx, 'POS', tableX + 18, tableY + 26, 12, PALETTE.muted, 'left', 700);
  text(ctx, 'DRIVER', tableX + 70, tableY + 26, 12, PALETTE.muted, 'left', 700);
  text(ctx, 'GAP', tableX + 400, tableY + 26, 12, PALETTE.muted, 'right', 700);
  text(ctx, 'BEST LAP', tableX + 580, tableY + 26, 12, PALETTE.muted, 'right', 700);
  standings.forEach((row, i) => {
    const y = tableY + 52 + i * 30;
    const e = row.entrant;
    if (e.isPlayer) {
      ctx.fillStyle = 'rgba(255,181,46,0.18)';
      ctx.fillRect(tableX + 8, y - 18, 584, 26);
    }
    text(ctx, `P${row.position}`, tableX + 18, y, 15, e.isPlayer ? PALETTE.accent : PALETTE.text, 'left', 800);
    ctx.fillStyle = e.color;
    ctx.fillRect(tableX + 70, y - 12, 20, 12);
    text(ctx, `#${e.number} ${e.name}`, tableX + 100, y, 15, PALETTE.text, 'left', 600);
    text(ctx, i === 0 ? formatTime(e.finishTime || race.playerFinishTime) : `+${row.gap.toFixed(1)}s`, tableX + 400, y, 14, PALETTE.muted, 'right', 600);
    text(ctx, formatTime(e.bestLap), tableX + 580, y, 14, PALETTE.good, 'right', 600);
  });

  const hits = [];
  const btnY = tableY + 8 * 30 + 60;
  ctx.fillStyle = PALETTE.accent;
  ctx.beginPath();
  ctx.roundRect(width / 2 - 240, btnY, 220, 48, 10);
  ctx.fill();
  text(ctx, '↻ RACE AGAIN', width / 2 - 130, btnY + 32, 17, '#14161a', 'center', 800);
  hits.push({ id: 'again', x: width / 2 - 240, y: btnY, w: 220, h: 48 });
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.roundRect(width / 2 + 20, btnY, 220, 48, 10);
  ctx.fill();
  text(ctx, 'CHANGE TRACK / CAR', width / 2 + 130, btnY + 32, 15, PALETTE.text, 'center', 800);
  hits.push({ id: 'menu', x: width / 2 + 20, y: btnY, w: 220, h: 48 });
  return hits;
}

/** Pause overlay. */
export function drawPaused(ctx, width, height) {
  ctx.fillStyle = 'rgba(10,12,18,0.6)';
  ctx.fillRect(0, 0, width, height);
  text(ctx, '⏸ PAUSED', width / 2, height / 2 - 10, 40, PALETTE.text, 'center', 800);
  text(ctx, 'P or click to resume · R resets your car to the track', width / 2, height / 2 + 26, 15, PALETTE.muted, 'center', 600);
}
