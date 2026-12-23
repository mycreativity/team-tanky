// The hangar's movements as functions of time (#272; times from J03d and J04h). Pure (tests/journey_stage.test.js). Milliseconds, metres, radians.

/** The drive-in: at an even speed to `brake`, standing at `still`. `from`: where it starts, in front of the turntable's middle (just outside the door). */
export const DRIVE = { brake: 1600, still: 2200, from: 26.6, curve: 12.4, dip: 0.035 };
/** The lift: down with an ease in, up with an ease out; the crane is 4.5 m high. */
export const LIFT = { down: 300, up: 450, depth: 4.7, bump: 0.02 };
export const FADE_MS = 150; // reduced motion: one unit into the other
export const GLIDE_MS = 600; // between two frames: the camera goes through the hall

const clamp = (v) => Math.min(1, Math.max(0, v));
export const ease = (t) => { const k = clamp(t); return k * k * (3 - 2 * k); };

const SPEED = DRIVE.from / (DRIVE.brake + (DRIVE.still - DRIVE.brake) / 2); // m per ms: the brake takes it evenly to 0

/**
 * The unit `ms` after it came in: {left: metres still to go along the lane, side: metres right of the lane's line, heading: radians off it,
 * speed: m/s, pitch: the nose down, done}. `turn`: the heading it ends with. It comes in straight and swings into it over the last metres.
 */
export function driveAt(ms, turn = 0, out = {}) {
  const t = Math.min(Math.max(ms, 0), DRIVE.still), b = Math.max(0, t - DRIVE.brake), span = DRIVE.still - DRIVE.brake;
  const gone = SPEED * (t - (b * b) / (2 * span));
  out.left = Math.max(0, DRIVE.from - gone);
  const s = clamp(1 - out.left / DRIVE.curve), m = DRIVE.curve * Math.tan(turn);
  out.side = m * (s * s * s - s * s);
  out.heading = Math.atan(Math.tan(turn) * (3 * s * s - 2 * s));
  out.speed = 1000 * SPEED * (1 - b / span);
  const k = b / span; // the nose goes down as the brake bites and is level again when it stands: once, no bounce
  out.pitch = DRIVE.dip * Math.sin(Math.PI * Math.pow(k, 0.7));
  out.done = ms >= DRIVE.still;
  return out;
}

/** Depth of the platform `ms` after it started down from `from` m; done at the bottom. */
export function liftDown(ms, from = 0) {
  const t = Math.sqrt(from / LIFT.depth) + ms / LIFT.down;
  return { depth: LIFT.depth * clamp(t) ** 2, done: t >= 1 };
}
/** ... after it started up from the bottom: an ease out, with a small bump as it locks at the top. */
export function liftUp(ms) {
  const t = clamp(ms / LIFT.up), top = 0.86;
  const rise = t < top ? 1 - (1 - t / top) ** 3 : 1;
  return { depth: LIFT.depth * (1 - rise) + (t > top && t < 1 ? LIFT.bump * Math.sin(Math.PI * (t - top) / (1 - top)) : 0), done: ms >= LIFT.up };
}

const RUN_TAU = 180, RUN_END = 0.004; // ms; degrees per ms
/** One step of the run-out after a drag: [degrees turned in `dt` ms, the speed left (0: stands)]. Speeds in degrees per ms. */
export function runOut(speed, dt) {
  const next = speed * Math.exp(-dt / RUN_TAU);
  return [RUN_TAU * (speed - next), Math.abs(next) < RUN_END ? 0 : next];
}

const SWAY_TAU = 900, SWAY_END = 0.02;
/** The flag's sway `ms` after something moved the air, 1 falling to 0: it comes to rest, so that the picture can stand still. */
export function swayAt(ms) { const v = Math.exp(-ms / SWAY_TAU); return v < SWAY_END ? 0 : v - SWAY_END * (ms / SWAY_TAU) / Math.log(1 / SWAY_END); }

/** The roller door (#407): up with a soft start and end, down a little slower; `ms` for the whole way. */
export const DOOR = { up: 1500, down: 1900 };
/** How far the door is open `ms` after it started from `from` towards `to` (0 shut, 1 open), and whether it is there. */
export function doorAt(ms, from, to) {
  const way = Math.abs(to - from), whole = (to > from ? DOOR.up : DOOR.down) * Math.max(way, 0.25);
  return { open: way === 0 ? to : from + (to - from) * ease(ms / whole), done: way === 0 || ms >= whole };
}
