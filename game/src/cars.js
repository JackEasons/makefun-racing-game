// The three drivable cars and the seven AI rivals. Cars differ where it matters on track — top
// speed, acceleration and grip — and rivals differ in skill and aggression, so the field has
// personalities: a metronome, a late braker, a drifter who makes mistakes.

/**
 * Player-selectable cars. Stats feed physics directly:
 * topSpeed (m/s), accel (m/s^2 at full throttle), grip (lateral grip strength),
 * turn (steering authority), drift (how willingly the rear steps out on the handbrake).
 */
export const CAR_MODELS = [
  {
    id: 'falcon-gt',
    name: 'Falcon GT',
    blurb: 'Balanced grand tourer. Forgiving, quick everywhere.',
    shape: 'gt',
    topSpeed: 58, accel: 13.5, grip: 8.6, turn: 2.5, drift: 0.55,
    color: '#ffb52e', stripe: '#1c1e24',
  },
  {
    id: 'viper-r',
    name: 'Viper R',
    blurb: 'Top-speed monster. Fastest on straights, nervous in bends.',
    shape: 'formula',
    topSpeed: 64, accel: 15.5, grip: 7.2, turn: 2.9, drift: 0.8,
    color: '#e83e6b', stripe: '#f4f6f9',
  },
  {
    id: 'badger-4wd',
    name: 'Badger 4WD',
    blurb: 'Grip machine. Slowest outright, glued through corners.',
    shape: 'hatch',
    topSpeed: 53, accel: 12.0, grip: 10.2, turn: 2.3, drift: 0.4,
    color: '#2fb7a5', stripe: '#14312d',
  },
];

/**
 * AI rivals: name, number, livery, silhouette and driving character.
 * skill scales their pace (1 = reference), aggression sets overtaking boldness,
 * steadiness sets how rarely they run wide or brake late.
 */
export const AI_DRIVERS = [
  { name: 'M. Voss', number: 7, color: '#4f8cff', stripe: '#f4f6f9', shape: 'formula', skill: 1.0, aggression: 0.8, steadiness: 0.92 },
  { name: 'K. Tanaka', number: 22, color: '#f4f6f9', stripe: '#d93b3b', shape: 'gt', skill: 0.985, aggression: 0.6, steadiness: 0.97 },
  { name: 'R. Duarte', number: 3, color: '#7ac74f', stripe: '#1c1e24', shape: 'hatch', skill: 0.97, aggression: 0.9, steadiness: 0.8 },
  { name: 'A. Lindqvist', number: 44, color: '#ffd23e', stripe: '#27509e', shape: 'gt', skill: 0.96, aggression: 0.5, steadiness: 0.95 },
  { name: 'J. Okafor', number: 18, color: '#9b6bff', stripe: '#f4f6f9', shape: 'formula', skill: 0.95, aggression: 0.75, steadiness: 0.85 },
  { name: 'S. Petrov', number: 99, color: '#ff7a3c', stripe: '#1c1e24', shape: 'hatch', skill: 0.935, aggression: 0.65, steadiness: 0.82 },
  { name: 'L. Moreau', number: 11, color: '#37c8d9', stripe: '#f4f6f9', shape: 'gt', skill: 0.92, aggression: 0.55, steadiness: 0.9 },
];

/** The player's racing identity in the field (number and name shown on results). */
export const PLAYER_IDENTITY = { name: 'YOU', number: 1 };

/** AI cars borrow the three models' physics, tuned per driver so the field spreads naturally. */
export function aiCarStats(driver, modelIndex) {
  const base = CAR_MODELS[modelIndex % CAR_MODELS.length];
  return {
    topSpeed: base.topSpeed * (0.94 + driver.skill * 0.08),
    accel: base.accel * (0.9 + driver.skill * 0.14),
    grip: base.grip * (0.92 + driver.skill * 0.1),
    turn: base.turn,
    drift: base.drift,
  };
}

/** Star ratings (1-5) for the car-select screen, derived from the real stats. */
export function carRatings(model) {
  return {
    speed: Math.round(1 + ((model.topSpeed - 50) / 16) * 4),
    accel: Math.round(1 + ((model.accel - 11) / 5.5) * 4),
    grip: Math.round(1 + ((model.grip - 6.5) / 4.5) * 4),
  };
}
