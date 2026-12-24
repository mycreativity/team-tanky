// What one record of a battle's speed (#384) may hold: the one list that the page's record and the server's check share.
// Pure. A field that is not listed, or whose value is not what is listed, is not kept. No name, token or id has a place here.
import { QUALITY_LAYERS } from '../render/quality.js';
import { UNIT_KINDS } from '../sim/kinds.js';

export const MAX_BYTES = 4096; // of a record as JSON
export const MAX_TEXT = 64;

const num = (min, max) => (v) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);
const int = (min, max) => (v) => (Number.isSafeInteger(v) && v >= min && v <= max ? v : undefined);
const text = (v) => (typeof v === 'string' && v !== '' ? v.slice(0, MAX_TEXT) : undefined);
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const object = (fields) => (v) => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out = {};
  for (const [key, check] of Object.entries(fields)) {
    const got = Object.hasOwn(v, key) ? check(v[key]) : undefined;
    if (got !== undefined) out[key] = got;
  }
  return Object.keys(out).length ? out : undefined;
};
const oneOf = (values) => (v) => (values.includes(v) ? v : undefined);
const list = (max, check) => (v) => (Array.isArray(v) ? v.slice(0, max).map(check).filter((x) => x !== undefined) : undefined);

export { object as fields, list as listOf, oneOf, int as whole }; // crash_record.js

const FPS = num(0, 1000), MS = num(0, 10000), PIXELS = int(0, 20000), RATIO = num(0, 10), COUNT = int(0, 1e7), BEHIND = num(0, 99);
/** Frame rate and frame times of a stretch of the battle: `secs` drawn, `p95` ms that 95 % of the frames stay within, `work` the mean ms a frame of the page's own script, `card` the ms the graphics process went on after it, `behind` how many frames later the chip had finished (card_probe.js). */
const stretch = object({ frames: COUNT, secs: num(0, 86400), fps: FPS, p50: MS, p95: MS, p99: MS, work: MS, card: MS, behind: BEHIND, lowFps: FPS, under30: COUNT, stalls: COUNT, stallMax: MS });

const RECORD_LAYERS = object(Object.fromEntries(QUALITY_LAYERS.map((l) => [l.name, text])));
export const RECORD_DEVICE = object({
  app: bool, system: text, version: text, browser: text, model: text, gpu: text, cores: int(1, 1024), memory: num(0, 4096),
  screenW: PIXELS, screenH: PIXELS, winW: PIXELS, winH: PIXELS, dpr: RATIO, safe: list(4, num(0, 1000)),
});

export const RECORD = {
  v: text, // the version of the game
  start: object({ prepare: num(0, 60000), secs: num(0, 60), fps: FPS, stalls: COUNT, stallMax: MS }), // the battle's first seconds, not in `speed`; `prepare`: ms the page last stood still to make everything ready (render/prewarm.js)
  speed: stretch,
  boom: stretch, // the seconds in which an HQ blows up
  slow: list(5, object({ t: num(0, 86400), fps: FPS, view: num(0, 100000), units: int(0, 10000), work: MS, card: MS, behind: BEHIND })),
  display: object({
    preset: text, chosen: text, layers: RECORD_LAYERS,
    ratioStart: RATIO, ratioLow: RATIO, ratioEnd: RATIO, drawW: PIXELS, drawH: PIXELS, hz: num(0, 1000), divisor: int(1, 16), reduced: bool,
  }),
  device: RECORD_DEVICE,
};

export const HANGAR_STRETCHES = ['arrive', 'turn', 'rest']; // what moved: a unit driving in or on the lift, or the door; a finger and its run-out; else
export const HANGAR_SCREENS = ['hub', 'unit', 'full', 'look', 'first', 'dim']; // the camera's frames (journey/stage/camera.js)

/** A visit to the hangar (#445, hangar_speed.js). `open`: the first seconds after the hall opened, `openMs` how long that took; `speed`: all the frames but those. */
export const HANGAR_RECORD = {
  v: text, openMs: num(0, 600000), open: stretch, ...Object.fromEntries(HANGAR_STRETCHES.map((k) => [k, stretch])), speed: stretch,
  slow: list(5, object({ t: num(0, 86400), fps: FPS, stretch: oneOf(HANGAR_STRETCHES), screen: oneOf(HANGAR_SCREENS), kind: oneOf(UNIT_KINDS), parked: int(0, 10), work: MS, card: MS, behind: BEHIND })),
  display: object({ preset: text, chosen: text, layers: RECORD_LAYERS, ratioStart: RATIO, ratio: RATIO, drawW: PIXELS, drawH: PIXELS, reduced: bool }),
  device: RECORD_DEVICE,
};

const check = object(RECORD), checkHangar = object(HANGAR_RECORD);

/** `value` when it is small enough to be a record. */
function small(value) {
  try { return new TextEncoder().encode(JSON.stringify(value) ?? '').length <= MAX_BYTES ? value : undefined; } catch { return undefined; }
}

/** The known fields of `value`, within their limits; null when it is too large or holds no frame rate. */
export function cleanRecord(value) {
  const out = check(small(value));
  return out?.speed?.fps !== undefined ? out : null;
}

/** As cleanRecord, of a visit to the hangar. */
export function cleanHangarRecord(value) {
  const out = checkHangar(small(value));
  return out?.speed?.fps !== undefined || out?.open?.fps !== undefined ? out : null;
}
