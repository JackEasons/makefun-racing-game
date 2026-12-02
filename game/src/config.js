// APEX DRIFT tuning: every number the game balances on lives here, so physics, AI and rendering
// never disagree. World units are metres; speeds are metres per second (HUD converts to km/h).

/** Fixed simulation step (60 Hz) and the longest frame the loop will simulate. */
export const STEP = 1 / 60;
export const MAX_FRAME = 0.12;

/** Race shape: three laps, eight cars, a lights countdown before anyone may move. */
export const RACE_LAPS = 3;
export const FIELD_SIZE = 8;
export const COUNTDOWN_SECONDS = 3.6;

/** Car body size in metres; collision uses a circle a little inside the drawn body. */
export const CAR_LENGTH = 4.5;
export const CAR_WIDTH = 2.0;
export const CAR_RADIUS = 1.7;

/** How far past the asphalt edge the barriers sit (grass and kerb in between). */
export const RUNOFF = 5.5;

/** Camera: metres of world across the screen at rest, widening with speed for a sense of pace. */
export const CAMERA_WIDTH_MIN = 78;
export const CAMERA_WIDTH_MAX = 118;
export const CAMERA_LOOKAHEAD = 14;

/** Skid marks persist for the whole race; the store is capped so a long race stays cheap. */
export const SKID_CAP = 2600;
export const PARTICLE_CAP = 420;

/** Speed lines and shake fade in above this speed (m/s). */
export const SPEEDLINE_SPEED = 34;

/** Colours: night-asphalt circuit under floodlights, so cars and kerbs read at a glance. */
export const PALETTE = {
  grass: '#2e6b34',
  grassDark: '#26592c',
  runoff: '#8a8f96',
  asphalt: '#3a3f47',
  asphaltEdge: '#2f333b',
  kerbRed: '#d93b3b',
  kerbWhite: '#eef1f5',
  line: '#eef1f5',
  startBlack: '#14161a',
  startWhite: '#f4f6f9',
  tree: '#1f4d26',
  treeLight: '#3f8a4a',
  stand: '#565d6a',
  standRoof: '#e8b23a',
  hudPanel: 'rgba(12,14,20,0.82)',
  hudEdge: 'rgba(255,255,255,0.22)',
  text: '#f2f5f9',
  muted: '#a7b0bf',
  accent: '#ffb52e',
  good: '#43d17c',
  bad: '#ff5a5a',
  smoke: 'rgba(220,226,235,0.55)',
  spark: '#ffd76a',
  skid: 'rgba(18,19,23,0.55)',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best lap per track is kept between visits (this browser only). */
export const BEST_KEY = 'apex-drift.best';

/** Format seconds as m:ss.mmm for lap boards. */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--.---';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const whole = Math.floor(rest);
  const millis = Math.floor((rest - whole) * 1000);
  return `${minutes}:${String(whole).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/** Format seconds as m:ss for the running race clock. */
export function formatClock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const minutes = Math.floor(seconds / 60);
  const whole = Math.floor(seconds - minutes * 60);
  return `${minutes}:${String(whole).padStart(2, '0')}`;
}

/** Clamp helper shared by physics, AI and camera. */
export function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

/** Wrap an angle to [-PI, PI]. */
export function wrapAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}
