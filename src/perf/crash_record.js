// What a report of a crash (#464) may hold: the one list that the page's report and the server's check share, as speed_record.js is for speed.
// Pure. HARD RULE of the owner: no personal information. No name, no id, no text of an error (it can hold what somebody typed): only its
// kind and the places in our own files.
import { MAX_TEXT, RECORD_DEVICE, fields, listOf, oneOf, whole } from './speed_record.js';

export const KINDS = ['script', 'picture', 'closed', 'file']; // an error in our script, the graphics chip dropped the picture, the phone closed the app, a file did not load
export const WHERE = ['start', 'hangar', 'battle'];
export const STEPS = ['open', 'hangar', 'battle', 'away', 'back', 'script', 'picture', 'file'];
export const ERRORS = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError', 'AbortError', 'NotAllowedError', 'NotSupportedError', 'InvalidStateError', 'QuotaExceededError', 'NetworkError', 'SecurityError', 'OperationError'];
export const MAX_STEPS = 12;

const like = (re) => (v) => (typeof v === 'string' && v.length <= 120 && re.test(v) ? v : undefined);
const PLACE = like(/^(src|vendor)\/[\w/.-]+\.js:\d{1,6}$/);
const check = fields({
  v: like(new RegExp(`^(app )?[\\w.-]{1,${MAX_TEXT - 4}}$`)), // the version of the game (page_facts.js)
  kind: oneOf(KINDS), where: oneOf(WHERE),
  first: (v) => (v === true ? true : undefined), // the first of its session
  back: (v) => (v === true ? true : undefined), // the picture came back by itself
  error: oneOf(ERRORS), places: listOf(4, PLACE), file: like(/^(assets|src|vendor|levels)\/[\w/.-]+$/),
  t: whole(0, 86400), units: whole(0, 10000), preset: oneOf(['low', 'medium', 'high']),
  steps: listOf(MAX_STEPS, fields({ s: whole(0, 86400), what: oneOf(STEPS) })), // s: seconds before the crash
  device: RECORD_DEVICE,
});

/** The known fields of `value`, within their limits; null when it does not say what happened where. */
export function cleanCrash(value) {
  const out = check(value);
  return out?.kind && out.where ? out : null;
}

/** What makes two crashes the same one. */
export const causeOf = (r) => [r.kind, r.kind === 'script' ? r.error ?? 'Error' : r.where, r.kind === 'script' ? r.places?.[0] ?? r.where : r.kind === 'file' ? r.file ?? '' : ''].filter(Boolean).join('|');

/** The places in our own files in the stack of an error, the nearest first. */
export function placesOf(stack) {
  const out = [];
  for (const [, place] of String(stack ?? '').slice(0, 8000).matchAll(/\/((?:src|vendor)\/[\w/.-]+\.js)(?:\?[^:\s)]*)?:(\d+)(?=[:)\s]|$)/g).map((m) => [0, `${m[1]}:${m[2]}`])) { if (out.at(-1) !== place) out.push(place); if (out.length === 4) break; }
  return out;
}
