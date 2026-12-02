// Drawing the circuit itself: grass with mow stripes, runoff, red-and-white kerbs, the asphalt
// ribbon, the checkered start/finish line under its lights gantry, apex cones, trees and the
// grandstand. Everything is drawn from the track samples each frame in world space — no images.

import { PALETTE, RUNOFF } from './config.js';

/** Stroke a ribbon along the centreline at a lateral offset with a given width and colour. */
function strokeRibbon(ctx, track, offset, width, style, dash) {
  const samples = track.samples;
  ctx.strokeStyle = style;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash(dash || []);
  ctx.beginPath();
  for (let i = 0; i <= samples.length; i += 1) {
    const s = samples[i % samples.length];
    const x = s.x + s.nx * offset;
    const y = s.y + s.ny * offset;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
}

/** Kerbs: alternating red/white blocks hugging both edges of the asphalt. */
function drawKerbs(ctx, track) {
  const samples = track.samples;
  const n = samples.length;
  const blockLength = 6;
  const step = track.totalLength / n;
  const perBlock = Math.max(2, Math.round(blockLength / step));
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i += perBlock) {
      const block = Math.floor(i / perBlock);
      ctx.fillStyle = block % 2 === 0 ? PALETTE.kerbRed : PALETTE.kerbWhite;
      ctx.beginPath();
      for (let k = 0; k <= perBlock; k += 1) {
        const s = samples[(i + k) % n];
        const outer = track.halfWidth + 1.1;
        const inner = track.halfWidth - 0.15;
        if (k === 0) ctx.moveTo(s.x + s.nx * side * inner, s.y + s.ny * side * inner);
        else ctx.lineTo(s.x + s.nx * side * inner, s.y + s.ny * side * inner);
        if (k === perBlock) {
          for (let m = perBlock; m >= 0; m -= 1) {
            const t = samples[(i + m) % n];
            ctx.lineTo(t.x + t.nx * side * outer, t.y + t.ny * side * outer);
          }
        }
      }
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** The checkered start/finish line: two rows of squares spanning the road at sample 0. */
function drawStartLine(ctx, track) {
  const s = track.samples[0];
  const squares = 10;
  const squareW = (track.halfWidth * 2) / squares;
  const depth = 1.6;
  for (let row = 0; row < 2; row += 1) {
    for (let col = 0; col < squares; col += 1) {
      ctx.fillStyle = (row + col) % 2 === 0 ? PALETTE.startWhite : PALETTE.startBlack;
      const lateral = -track.halfWidth + col * squareW;
      const along = -depth + row * depth;
      const x = s.x + s.nx * lateral + s.tx * along;
      const y = s.y + s.ny * lateral + s.ty * along;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(s.ty, s.tx));
      ctx.fillRect(0, 0, depth, squareW);
      ctx.restore();
    }
  }
  // Painted grid slots behind the line.
  ctx.strokeStyle = 'rgba(244,246,249,0.75)';
  ctx.lineWidth = 0.22;
  const step = track.totalLength / track.samples.length;
  for (let slot = 0; slot < 8; slot += 1) {
    const row = Math.floor(slot / 2);
    const column = slot % 2 === 0 ? -3.4 : 3.4;
    const index = Math.round(track.samples.length - (12 + row * 10) / step);
    const g = track.samples[((index % track.samples.length) + track.samples.length) % track.samples.length];
    ctx.save();
    ctx.translate(g.x + g.nx * column, g.y + g.ny * column);
    ctx.rotate(Math.atan2(g.ty, g.tx));
    ctx.strokeRect(-2.6, -1.3, 5.2, 2.6);
    ctx.restore();
  }
}

/** The start gantry: two posts and a beam over the line carrying the countdown lights. */
export function drawGantry(ctx, track, lightsLit, green) {
  const s = track.samples[0];
  const angle = Math.atan2(s.ty, s.tx);
  const span = track.halfWidth + 2.4;
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(angle);
  ctx.fillStyle = '#22262e';
  ctx.fillRect(-0.5, -span - 0.6, 1.0, 1.2);
  ctx.fillRect(-0.5, span - 0.6, 1.0, 1.2);
  ctx.fillStyle = '#31363f';
  ctx.fillRect(-0.45, -span, 0.9, span * 2);
  ctx.fillStyle = '#ffb52e';
  ctx.fillRect(-0.45, -span, 0.9, 0.5);
  ctx.fillRect(-0.45, span - 0.5, 0.9, 0.5);
  // Five lamp housings across the beam; lit reds count down, then green for GO.
  for (let i = 0; i < 5; i += 1) {
    const y = -4.8 + i * 2.4;
    ctx.fillStyle = '#14161a';
    ctx.beginPath();
    ctx.arc(0, y, 0.95, 0, Math.PI * 2);
    ctx.fill();
    const lit = green || i < lightsLit;
    if (lit) {
      ctx.fillStyle = green ? '#43d17c' : '#ff3b30';
      ctx.beginPath();
      ctx.arc(0, y, 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = green ? 'rgba(67,209,124,0.35)' : 'rgba(255,59,48,0.35)';
      ctx.beginPath();
      ctx.arc(0, y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Apex cones: orange markers on the inside of every real corner. */
function drawApexCones(ctx, track) {
  for (const apex of track.apexes) {
    const s = track.samples[apex.index];
    const side = apex.turnSign >= 0 ? 1 : -1;
    const x = s.x + s.nx * side * (track.halfWidth - 0.4);
    const y = s.y + s.ny * side * (track.halfWidth - 0.4);
    ctx.fillStyle = '#ff7a3c';
    ctx.beginPath();
    ctx.arc(x, y, 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f4f6f9';
    ctx.beginPath();
    ctx.arc(x, y, 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Trees and the grandstand: simple shapes with shadows that give the circuit depth. */
function drawScenery(ctx, track) {
  for (const tree of track.trees) {
    ctx.fillStyle = 'rgba(10,20,12,0.35)';
    ctx.beginPath();
    ctx.arc(tree.x + 0.8, tree.y + 0.8, tree.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.tree;
    ctx.beginPath();
    ctx.arc(tree.x, tree.y, tree.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.treeLight;
    ctx.beginPath();
    ctx.arc(tree.x - tree.r * 0.3, tree.y - tree.r * 0.3, tree.r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  const stand = track.stand;
  ctx.save();
  ctx.translate(stand.x, stand.y);
  ctx.rotate(stand.angle);
  ctx.fillStyle = 'rgba(10,14,20,0.3)';
  ctx.fillRect(-15, -4.2, 30, 9);
  ctx.fillStyle = PALETTE.stand;
  ctx.fillRect(-15, -4.5, 30, 8);
  for (let row = 0; row < 4; row += 1) {
    for (let seat = 0; seat < 26; seat += 1) {
      ctx.fillStyle = ['#e8b23a', '#4f8cff', '#e83e6b', '#f4f6f9'][(seat * 7 + row * 3) % 4];
      ctx.fillRect(-14 + seat * 1.08, -3.6 + row * 1.7, 0.8, 1.1);
    }
  }
  ctx.fillStyle = PALETTE.standRoof;
  ctx.fillRect(-16, -5.4, 32, 1.1);
  ctx.restore();
}

/** Persistent skid marks: dark twin streaks laid by drifting tyres. */
export function drawSkidMarks(ctx, skids) {
  ctx.strokeStyle = PALETTE.skid;
  ctx.lineWidth = 0.42;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const mark of skids) {
    ctx.moveTo(mark.x1, mark.y1);
    ctx.lineTo(mark.x2, mark.y2);
  }
  ctx.stroke();
}

/**
 * Paint the whole circuit in world space. The caller sets the camera transform first.
 * `lightsLit`/`green` drive the gantry lamps during the countdown.
 */
export function drawTrack(ctx, track, lightsLit, green) {
  // Grass with mow stripes across the visible world.
  ctx.fillStyle = PALETTE.grass;
  ctx.fillRect(track.bounds.minX, track.bounds.minY, track.bounds.maxX - track.bounds.minX, track.bounds.maxY - track.bounds.minY);
  ctx.fillStyle = PALETTE.grassDark;
  const stripe = 14;
  for (let x = track.bounds.minX; x < track.bounds.maxX; x += stripe * 2) {
    ctx.fillRect(x, track.bounds.minY, stripe, track.bounds.maxY - track.bounds.minY);
  }
  // Runoff apron, kerbs, asphalt, edge lines and a dashed centre guide.
  strokeRibbon(ctx, track, 0, (track.halfWidth + RUNOFF) * 2, PALETTE.runoff);
  drawKerbs(ctx, track);
  strokeRibbon(ctx, track, 0, track.halfWidth * 2 + 0.6, PALETTE.asphaltEdge);
  strokeRibbon(ctx, track, 0, track.halfWidth * 2, PALETTE.asphalt);
  strokeRibbon(ctx, track, track.halfWidth - 0.35, 0.3, PALETTE.line);
  strokeRibbon(ctx, track, -track.halfWidth + 0.35, 0.3, PALETTE.line);
  strokeRibbon(ctx, track, 0, 0.22, 'rgba(244,246,249,0.35)', [3.2, 3.2]);
  drawScenery(ctx, track);
  drawStartLine(ctx, track);
  drawApexCones(ctx, track);
  drawGantry(ctx, track, lightsLit, green);
}
