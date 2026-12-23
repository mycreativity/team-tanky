// Notices what goes wrong on a phone (#464): an error in our script, a lost picture, a file that does not load, and an app that the phone closed.
//
// HARD RULE of the owner: this never touches the game. Nothing runs in a frame. In a battle an error only leaves a few numbers in memory,
// nothing is sent or stored; reports go when the player is in the hangar. An app that the phone closed cannot tell: the note that it is
// open is written in the hangar and before a battle, taken away when the page goes or is hidden, and found again at the next start.
// After a battle was hidden and shown again there is no note (it would be written in the battle), so such an end is not counted.
import { MAX_STEPS, ERRORS, placesOf } from './crash_record.js';

const KEY = 'wolfram.open';
const MAX = 5; // reports a session
const WAIT_MS = 4000; // in the hangar, before a report goes: more may come

/**
 * `send(report)` when free() says that no battle is on or near; `look()` {t, units} of the battle on screen, asked only at an error;
 * `about()` {v, preset, device}. `app`: only there the note is kept (in a browser another tab would find it).
 */
export function createCrashWatch({ win = globalThis, doc = globalThis.document, canvas = null, storage = null, app = false, send, free, look = () => null, about, now = () => performance.now(), later = (fn, ms) => setTimeout(fn, ms) }) {
  const steps = [], seen = new Set(), waiting = [];
  let where = 'start', battle = null, said = 0, timer = null, before = null, lost = null;

  const step = (what) => { steps.push({ at: now(), what }); if (steps.length > MAX_STEPS) steps.shift(); };
  const mark = (on) => { if (!app) return; try { if (on) storage?.setItem(KEY, JSON.stringify({ where, battle, ...facts() })); else storage?.removeItem(KEY); } catch { /* full or private: not noted */ } };
  const facts = () => { try { return about(); } catch { return {}; } };

  /** Keeps what is known now; the report is made of it when it goes. */
  function keep(kind, key, more) {
    step(kind);
    if (said >= MAX || seen.has(key)) return null;
    seen.add(key); said++;
    const crash = { kind, where, battle, at: now(), first: said === 1, look: where === 'battle' ? look() : null, steps: steps.slice(), ...more };
    waiting.push(crash);
    soon();
    return crash;
  }
  /** Tries again until it may go, but never sets a timer in a battle. */
  function soon() { if (timer === null && where !== 'battle') timer = later(() => { timer = null; flush(); if (waiting.length) soon(); }, WAIT_MS); }
  function flush() {
    if (!waiting.length || !free()) return;
    for (const c of waiting.splice(0)) {
      const { at, look: l, steps: was, battle: id, stack, first, back, made, ...rest } = c;
      send(made ?? { ...rest, ...facts(), ...(first && { first }), ...(back && { back }), ...(l && { t: Math.round(l.t), units: l.units }), ...(stack && { places: placesOf(stack) }), steps: was.map((s) => ({ s: Math.round((at - s.at) / 1000), what: s.what })) }, id);
    }
  }

  const script = (err) => { // the stack is a text that is there already: it is read when the report goes
    const name = ERRORS.includes(err?.name) ? err.name : 'Error', stack = typeof err?.stack === 'string' ? err.stack : '';
    if (name === 'AbortError') return;
    keep('script', `${name}${stack.slice(-300)}`, { error: name, stack });
  };
  win.addEventListener('error', (e) => {
    if (e.error) { script(e.error); return; }
    const el = e.target, url = el?.src || el?.href; // a file: only with the network there, and only ours
    if (el === win || typeof url !== 'string' || win.navigator?.onLine === false) return;
    const file = /\/((?:assets|src|vendor|levels)\/[\w/.-]+)(?:\?|$)/.exec(url)?.[1];
    if (file) keep('file', file, { file });
  }, true);
  win.addEventListener('unhandledrejection', (e) => { if (e.reason instanceof Error) script(e.reason); });
  canvas?.addEventListener('webglcontextlost', () => { if (doc.visibilityState !== 'hidden') lost = keep('picture', `picture${where}`, {}); });
  canvas?.addEventListener('webglcontextrestored', () => { if (lost) lost.back = true; lost = null; });
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'hidden') { step('away'); mark(false); } else { step('back'); if (where !== 'battle') mark(true); }
  });
  win.addEventListener('pagehide', () => mark(false));

  step('open');
  if (app) {
    try { before = JSON.parse(storage?.getItem(KEY) ?? 'null'); } catch { before = null; }
    if (before && typeof before === 'object') { const { battle: id = null, where: at, ...rest } = before; waiting.push({ battle: id, made: { ...rest, kind: 'closed', where: at, first: true } }); }
  }
  mark(true);

  return {
    /** The hangar is on screen: what waited goes now. */
    hangar() { if (where !== 'hangar') step('hangar'); where = 'hangar'; battle = null; mark(true); if (waiting.length) soon(); },
    /** A battle comes: called under its loading screen, before anything moves. */
    battle(id) { if (where !== 'battle' || battle !== id) step('battle'); where = 'battle'; battle = id; mark(true); },
    flush,
  };
}
