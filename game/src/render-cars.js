// Drawing the cars and their effects: three silhouettes (formula, GT, hatch) told apart by
// shape, livery and number, with brake-light glow, drift smoke, scrape sparks and speed lines.
// Cars are drawn in world space; speed lines are a screen-space overlay.

import { CAR_LENGTH, CAR_WIDTH, PALETTE, SPEEDLINE_SPEED, clamp } from './config.js';

/** Rounded-rectangle path helper (canvas roundRect is not everywhere yet). */
function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Wheels with a hint of steering angle on the fronts. */
function drawWheels(ctx, car, frontX, rearX, trackHalf) {
  ctx.fillStyle = '#101216';
  const wheelW = 0.95;
  const wheelH = 0.42;
  for (const [wx, wy, steered] of [
    [frontX, -trackHalf, true], [frontX, trackHalf, true],
    [rearX, -trackHalf, false], [rearX, trackHalf, false],
  ]) {
    ctx.save();
    ctx.translate(wx, wy);
    if (steered) ctx.rotate(car.steer * 0.42);
    roundedRect(ctx, -wheelW / 2, -wheelH / 2, wheelW, wheelH, 0.16);
    ctx.fill();
    ctx.restore();
  }
}

/** Number roundel on the body so rivals are identifiable at speed. */
function drawNumber(ctx, number, x, y, size) {
  ctx.fillStyle = '#f4f6f9';
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#14161a';
  ctx.font = `700 ${size * 1.25}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), x, y + size * 0.06);
}

/** Formula silhouette: narrow nose, open wheels, big rear wing. */
function drawFormulaCar(ctx, car, entrant) {
  const L = CAR_LENGTH;
  drawWheels(ctx, car, L * 0.32, -L * 0.34, 0.95);
  ctx.fillStyle = entrant.color;
  ctx.beginPath();
  ctx.moveTo(L * 0.52, 0);
  ctx.lineTo(L * 0.18, -0.42);
  ctx.lineTo(-L * 0.1, -0.5);
  ctx.lineTo(-L * 0.42, -0.42);
  ctx.lineTo(-L * 0.42, 0.42);
  ctx.lineTo(-L * 0.1, 0.5);
  ctx.lineTo(L * 0.18, 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = entrant.stripe;
  ctx.fillRect(L * 0.05, -0.14, L * 0.42, 0.28);
  ctx.fillStyle = '#14161a';
  roundedRect(ctx, -L * 0.12, -0.34, L * 0.26, 0.68, 0.3);
  ctx.fill();
  ctx.fillStyle = entrant.color;
  ctx.fillRect(-L * 0.52, -1.05, 0.34, 2.1);
  ctx.fillRect(L * 0.44, -0.95, 0.3, 1.9);
  drawNumber(ctx, entrant.number, -L * 0.24, 0, 0.42);
}

/** GT silhouette: wide coupe body, roof, rear spoiler. */
function drawGtCar(ctx, car, entrant) {
  const L = CAR_LENGTH;
  const W = CAR_WIDTH;
  drawWheels(ctx, car, L * 0.3, -L * 0.3, W / 2 - 0.05);
  ctx.fillStyle = entrant.color;
  roundedRect(ctx, -L / 2, -W / 2, L, W, 0.55);
  ctx.fill();
  ctx.fillStyle = entrant.stripe;
  ctx.fillRect(-L / 2 + 0.15, -0.3, L - 0.3, 0.6);
  ctx.fillStyle = '#14161a';
  roundedRect(ctx, -L * 0.22, -W * 0.34, L * 0.42, W * 0.68, 0.4);
  ctx.fill();
  ctx.fillStyle = 'rgba(180,220,255,0.5)';
  roundedRect(ctx, L * 0.1, -W * 0.3, L * 0.12, W * 0.6, 0.2);
  ctx.fill();
  ctx.fillStyle = '#14161a';
  ctx.fillRect(-L / 2 - 0.12, -W * 0.46, 0.3, W * 0.92);
  drawNumber(ctx, entrant.number, L * 0.34, 0, 0.44);
}

/** Hatch silhouette: short, tall, chunky — the grip car's rally look. */
function drawHatchCar(ctx, car, entrant) {
  const L = CAR_LENGTH * 0.88;
  const W = CAR_WIDTH * 1.05;
  drawWheels(ctx, car, L * 0.3, -L * 0.3, W / 2 - 0.02);
  ctx.fillStyle = entrant.color;
  roundedRect(ctx, -L / 2, -W / 2, L, W, 0.7);
  ctx.fill();
  ctx.fillStyle = entrant.stripe;
  ctx.fillRect(-L / 2 + 0.12, -W / 2 + 0.12, L * 0.3, W - 0.24);
  ctx.fillStyle = '#14161a';
  roundedRect(ctx, -L * 0.3, -W * 0.36, L * 0.5, W * 0.72, 0.35);
  ctx.fill();
  ctx.fillStyle = 'rgba(180,220,255,0.5)';
  roundedRect(ctx, L * 0.14, -W * 0.32, L * 0.1, W * 0.64, 0.18);
  ctx.fill();
  ctx.fillStyle = entrant.color;
  ctx.fillRect(-L / 2 - 0.1, -W * 0.4, 0.26, W * 0.8);
  drawNumber(ctx, entrant.number, -L * 0.02, 0, 0.46);
}

const DRAWERS = { formula: drawFormulaCar, gt: drawGtCar, hatch: drawHatchCar };

/**
 * Draw one car: shadow, body by silhouette, brake lights, and a marker chevron over the player.
 * The car is drawn nose-up along +X in its local frame.
 */
export function drawCar(ctx, car, entrant, isPlayer) {
  ctx.save();
  ctx.translate(car.x + 0.35, car.y + 0.45);
  ctx.rotate(car.heading);
  ctx.fillStyle = 'rgba(8,12,16,0.35)';
  roundedRect(ctx, -CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 0.6);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.heading);
  DRAWERS[entrant.shape](ctx, car, entrant);
  if (car.brake > 0.05) {
    ctx.fillStyle = 'rgba(255,59,48,0.9)';
    ctx.fillRect(-CAR_LENGTH / 2 - 0.05, -CAR_WIDTH * 0.36, 0.22, 0.34);
    ctx.fillRect(-CAR_LENGTH / 2 - 0.05, CAR_WIDTH * 0.36 - 0.34, 0.22, 0.34);
    ctx.fillStyle = 'rgba(255,59,48,0.3)';
    ctx.beginPath();
    ctx.arc(-CAR_LENGTH / 2, 0, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  if (isPlayer) {
    ctx.fillStyle = PALETTE.accent;
    ctx.beginPath();
    const bob = Math.sin(performance.now() / 280) * 0.18;
    ctx.moveTo(car.x, car.y - 3.4 + bob);
    ctx.lineTo(car.x - 0.7, car.y - 4.5 + bob);
    ctx.lineTo(car.x + 0.7, car.y - 4.5 + bob);
    ctx.closePath();
    ctx.fill();
  }
}

/** Drift smoke and scrape sparks: pooled particles in world space. */
export function drawParticles(ctx, particles) {
  for (const p of particles) {
    if (!p.active) continue;
    const lifeFrac = p.life / p.maxLife;
    if (p.kind === 'smoke') {
      ctx.fillStyle = `rgba(222,228,238,${0.38 * lifeFrac})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.7 - lifeFrac * 0.7), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = `rgba(255,215,106,${lifeFrac})`;
      ctx.lineWidth = 0.16;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      ctx.stroke();
    }
  }
}

/**
 * Speed lines: radial streaks at the screen edges that fade in with velocity, so pace reads in
 * a still frame. Drawn in screen space around the player (screen centre-ish).
 */
export function drawSpeedLines(ctx, width, height, speed, time) {
  const strength = clamp((speed - SPEEDLINE_SPEED) / 26, 0, 1);
  if (strength <= 0) return;
  ctx.strokeStyle = `rgba(244,246,249,${0.34 * strength})`;
  ctx.lineWidth = 2;
  const cx = width / 2;
  const cy = height / 2;
  for (let i = 0; i < 26; i += 1) {
    const angle = (i / 26) * Math.PI * 2 + Math.sin(time * 3 + i * 1.7) * 0.06;
    const inner = Math.min(width, height) * (0.42 + ((i * 37) % 10) / 60);
    const outer = inner + 46 + ((i * 53) % 40) * strength;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner * 0.72);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer * 0.72);
    ctx.stroke();
  }
}
