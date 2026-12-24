// The column of strike buttons at the right edge (issues #378, #395, #437; design wiki screens J08l to J08q, J08ad to J08ag): one button per strike weapon at a fixed
// place (0 above 1 above 2), so one that comes or goes never moves another. A button shows while its side has such a unit, without words, and changes its
// state in place:
//   ready     the icon, with a number or none. A tap arms it (one at a time) and the next tap on the map is its own; a second tap puts it away.
//             Arming deselects (deselect(), #457): the next tap is the weapon's, no order to a unit. Nothing else does, and the old selection does not return.
//   empty     grey, with the price of the next: a tap buys it (the button's buy()); red with too little money, and a tap says so.
//   loading   grey, with a bar that fills. A tap says how long, or buys for a second empty unit (`more`).
//   waiting   grey with nothing under it: nothing to buy or to wait for; a tap says why.
// A weapon that is earned (the Vulture, #437) has a `level`, 0 to 100: a grey icon before a yellow level that rises from the bottom, and at 100 the whole button yellow. Below 100 the
// button waits, with its `reason`. announce() is for the moment it is full: three pulses, and a line for a while.
// What a tap says stands beside the button, a word of the family of messages (#492: a red dot, no plate, 4 s); it and the word at the foot (hints.js) never
// show together: onSaid(true | false) and hush(). The page is written to only when a value changes, a loading button once a second: the bar is
// then sent to where it will be a second later and CSS moves it there. The accessible name (aria-label) carries the number, the price or the seconds.
//
//   const strikes = createStrikeButtons(controls, { buttons: [kestrel.strike, condor.strike], deselect(), onArm(id), onRefused(id, state) });
//   strikes.update(id, state);   // every frame: null (hidden) or {count} | {price, short} | {seconds, total, more, short} | {reason} | {level, reason}, all with
//                                // `loads`, how many are loading, `place` when it has no fixed one, and `hint`, a line beside it while it stays armed. True when it came or went.
//   strikes.tap(at);             // a tap on the map: true when a button was armed and took it (`at` goes to its tap(), which returns
//                                // true to stay armed)
//   strikes.armed; strikes.disarm(); strikes.say(id, text); // say: false when that button is not on the screen
//   strikes.announce(id, text);  // it may be used from now on: it pulses and says so
//   strikes.bought(id, false);   // the buy was refused after all (online)
//
// One tap, one buy: after a buy the button takes no other until `loads` has gone up (the match has it) and AGAIN_MS have passed since the last tap on it, so a double
// tap buys once; and none in the first AGAIN_MS after it turned from ready to empty: that tap was meant to launch.

import { describe } from './help.js';
import { formatPrice } from './money_format.js';
import { WORD_MS, createMessage } from './messages.js';

const FINGER_PX = 22;
export const AGAIN_MS = 600; // a second tap this soon is a double tap
export const ANSWER_MS = 3000; // a buy the match never answered is forgotten

/**
 * What a tap at (x, y) CSS px means for an armed button: {target: id} for the enemy it is on (unit or known building, `units` as the selection's,
 * with `screenOf(u)` -> {x, y, r} | null), else {x, z} for `ground` ({x, z} or null), else null. The enemy whose disc on screen is nearest, of equals (a tap inside
 * two) the one with the nearer middle; `reach` px beside the disc still count. Without `reach` (the Condor, whose blast is sent to a place) only the disc, or a finger's 22 px
 * round its middle, and the nearest middle. Pure.
 */
export function pickDroneTap(x, y, units, side, screenOf, ground, reach = null) {
  let best = null, bestGap = Infinity, bestD = Infinity;
  for (const u of units) {
    if (u.side === side || u.side === null || u.side === undefined || !(u.hp > 0 || u.building)) continue;
    const p = screenOf(u);
    if (!p) continue;
    const d = Math.hypot(p.x - x, p.y - y), r = p.r ?? 0, gap = reach === null ? 0 : Math.max(0, d - r);
    if (reach === null ? d > Math.max(r, FINGER_PX) : gap > reach) continue;
    if (gap < bestGap || (gap === bestGap && d < bestD)) { best = u; bestGap = gap; bestD = d; }
  }
  if (reach !== null && best?.building) { // a unit beside a building goes before it: the building's disc is wide and has room for a tap of its own
    bestD = FINGER_PX;
    for (const u of units) {
      if (u.building || u.side === side || u.side === null || u.side === undefined || !(u.hp > 0)) continue;
      const p = screenOf(u), d = p ? Math.hypot(p.x - x, p.y - y) : Infinity;
      if (d <= bestD) { best = u; bestD = d; }
    }
  }
  if (best) return { target: best.id };
  return ground ? { x: ground.x, z: ground.z } : null;
}

/** An icon of 44 x 44 units, drawn after the drone's model (#395). `ink` is the button's own colour, `gap` its ground. */
export const strikeIcon = (body) => `<svg viewBox="0 0 44 44" fill="none" stroke="currentColor" aria-hidden="true">${body}</svg>`;

/** What the page shows of `state`: 'ready' | 'empty' | 'loading' | 'waiting'. */
const lookOf = (state) => (state.seconds !== undefined ? 'loading' : state.price !== undefined ? 'empty' : state.level !== undefined ? (state.level < 100 ? 'waiting' : 'ready') : state.reason ? 'waiting' : 'ready');
/** Whole seconds left, at least 1. */
const whole = (s) => Math.max(1, Math.ceil(s - 1e-6));

/**
 * @param {HTMLElement} parent the controls element
 * @param {{buttons: {id, name, icon, place: 0|1|2, title?, armedTitle?, waits?, buys?, help?, tap?(at): boolean|void, onArm?(on): void, buy?(): boolean}[],
 *   deselect?(): void, onArm?(id: string|null): void, onRefused?(id: string, short: boolean): void, onSaid?(on: boolean): void}} opts
 *   deselect: a button was armed, any of them: the page drops what is selected
 *   waits: what the seconds are for ("Next drone"); buys: what the price is for ("Buy a new drone"); help: the key of the text a long press shows (help.js); buy(): orders one, false when that could not be sent;
 *   onRefused: a tap that did nothing, `short` for want of money
 */
export function createStrikeButtons(parent, { buttons, deselect = () => {}, onArm = () => {}, onRefused = () => {}, onSaid = () => {}, now = () => performance.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t) }) {
  const slots = new Map();
  let armed = null, said = null, timer = null, hinted = null, hintText = '';
  const line = createMessage('bare');
  line.classList.add('strike-reason');
  line.hidden = true;

  function put(id, text, tone) { line.set({ text, tone }); line.dataset.place = String(slots.get(id).place); line.hidden = false; }
  function hush() {
    if (said === null) return;
    said = null;
    clearTimer(timer);
    if (hinted !== null) put(hinted, hintText, 'yellow'); else line.hidden = true;
    onSaid(false);
  }
  /** The line that stays while button `id` is armed; what a tap says goes before it. */
  function hint(id, text) {
    if (text ? hinted === id && hintText === text : hinted !== id) return;
    hinted = text ? id : null; hintText = text;
    if (said === null) { if (text) put(id, text, 'yellow'); else line.hidden = true; }
  }
  function say(id, text, tone = 'red') {
    const s = slots.get(id);
    if (!text && said === id) hush(); // an empty text takes its line away
    if (!s || !s.shown || !text) return false;
    if (said !== null) clearTimer(timer); // the same again: its time starts again, nothing blinks
    const fresh = said === null;
    said = id;
    put(id, text, tone);
    timer = setTimer(hush, WORD_MS);
    if (fresh) onSaid(true);
    return true;
  }
  const isShort = (s) => s.short && (s.more || s.look === 'empty');
  /** Why a tap does nothing now; '' when it does something. */
  const whyOf = (s) => (isShort(s) ? 'Not enough money' : s.look === 'waiting' ? s.reason : s.look === 'loading' ? `${s.def.waits} in ${s.left} s` : '');
  function name(s) {
    const { def } = s, text = armed === def.id ? def.armedTitle ?? def.name
      : s.look === 'ready' ? `${def.title ?? def.name}${s.count === undefined ? '' : `: ${s.count} ready`}`
        : s.look === 'empty' ? `${def.buys}, ${formatPrice(s.price)}${s.short ? ': not enough money' : ''}`
          : s.look === 'loading' ? `${def.waits} in ${s.left} s${s.more ? `. ${def.buys}, ${formatPrice(s.price)}` : ''}` : s.reason ? `${def.name}: ${s.reason}` : def.name;
    if (text !== s.name) { s.name = text; if (!def.help) s.el.title = text; s.el.setAttribute('aria-label', text); }
  }
  function show(s, on) {
    s.el.classList.toggle('armed', on);
    s.el.setAttribute('aria-pressed', on ? 'true' : 'false');
    name(s);
    s.def.onArm?.(on);
  }
  function arm(id) {
    if (armed === id) return;
    const was = armed;
    armed = id;
    if (was !== null) show(slots.get(was), false);
    if (id !== null) { deselect(); show(slots.get(id), true); }
    onArm(id);
  }
  /** A tap on a grey button. */
  function press(s) {
    const at = now(), soon = at - s.at < AGAIN_MS;
    if (s.ordered !== null && at - s.orderedAt > ANSWER_MS) s.ordered = null;
    if (s.def.buy && (soon || s.ordered !== null)) { s.at = at; return; } // a double tap, or the match has not answered yet
    if ((s.look === 'empty' || s.more) && !s.short) {
      hush();
      s.at = at;
      s.ordered = s.loads; s.orderedAt = at;
      if (s.def.buy() === false) s.ordered = null;
      return;
    }
    onRefused(s.def.id, isShort(s));
    say(s.def.id, whyOf(s));
  }

  for (const def of buttons) {
    const el = document.createElement('button');
    el.type = 'button';
    el.id = `strike-${def.id}`;
    el.className = 'strike-button';
    el.dataset.place = String(def.place);
    el.dataset.look = 'ready';
    el.dataset.under = 'none';
    el.hidden = true;
    el.setAttribute('aria-pressed', 'false');
    el.innerHTML = `<span class="strike-level" aria-hidden="true"><span class="strike-rise"></span></span><span class="strike-icon">${def.icon}</span><span class="strike-text" aria-hidden="true"></span><span class="strike-bar" aria-hidden="true"><span class="strike-fill"></span></span>`;
    const s = { def, el, text: el.querySelector('.strike-text'), fill: el.querySelector('.strike-fill'), rise: el.querySelector('.strike-rise'), shown: false, look: 'ready', under: 'none', said: '', name: '', count: undefined, price: undefined, level: undefined, place: def.place, short: false, more: false, reason: '',
      left: 0, loads: 0, at: -Infinity, ordered: null, orderedAt: 0 };
    slots.set(def.id, s);
    if (def.help) describe(el, def.help);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (s.look !== 'ready') { press(s); return; }
      hush();
      if (s.reason && armed !== def.id) { onRefused(def.id, false); say(def.id, s.reason); return; } // it could not be sent now
      arm(armed === def.id ? null : def.id);
    });
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    parent.append(el);
  }
  parent.append(line);

  return {
    update(id, state) {
      const s = slots.get(id);
      const on = !!state, moved = on && state.place !== undefined && state.place !== s.place, changed = on !== s.shown || moved;
      if (moved) { s.place = state.place; s.el.dataset.place = String(s.place); }
      if (on !== s.shown) { s.shown = on; s.el.hidden = !on; }
      if (!on) {
        s.ordered = null;
        if (armed === id) arm(null);
        hint(id, '');
        if (said === id) hush();
        return changed;
      }
      const look = lookOf(state), was = s.look, why = said === id && was !== 'ready' ? whyOf(s) : null, turned = look !== was;
      const { count, price, level, short = false, more = false, reason = '', loads = 0 } = state, left = look === 'loading' ? whole(state.seconds) : 0, ticked = left !== s.left;
      if (s.ordered !== null && (loads > s.ordered || look === 'ready')) s.ordered = null; // the match has it
      s.loads = loads;
      hint(id, armed === id && look === 'ready' ? state.hint ?? '' : '');
      if (!turned && !changed && !ticked && count === s.count && price === s.price && level === s.level && short === s.short && more === s.more && reason === s.reason) return false;
      if (short !== s.short) s.el.classList.toggle('short', short);
      if (level !== s.level) s.rise.style.transform = `translateY(${100 - (level ?? 0)}%)`;
      s.look = look; s.count = count; s.price = price; s.level = level; s.short = short; s.more = more; s.reason = reason; s.left = left;
      if (turned) {
        s.el.dataset.look = look;
        s.el.classList.toggle('grey', look !== 'ready');
        s.el.classList.toggle('full', look === 'ready' && level !== undefined);
        if (look !== 'ready') s.el.classList.toggle('pulse', false);
        if (look !== 'ready' && armed === id) arm(null);
        if (was === 'ready') s.at = now(); // that tap was meant to launch
      }
      const text = look === 'loading' ? '' : look === 'ready' ? (count === undefined ? '' : String(count)) : look === 'empty' ? formatPrice(price) : '', under = look === 'loading' ? 'bar' : text ? 'text' : 'none';
      if (text !== s.said) { s.said = text; s.text.textContent = text; }
      if (under !== s.under) { s.under = under; s.el.dataset.under = under; }
      if (look === 'loading' && (ticked || turned)) s.fill.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 - (left - 1) / state.total)).toFixed(3)})`; // where it is when this second is over
      name(s);
      if (said === id && why !== null && line.words.textContent === why) { // the line counts with its button, and goes when it no longer holds
        const next = whyOf(s);
        if (turned || !next) hush(); else if (next !== why) line.set({ text: next, tone: 'red' });
      }
      return changed;
    },
    tap(at) {
      if (armed === null) return false;
      const id = armed;
      if (!slots.get(id).def.tap?.(at) && armed === id) arm(null);
      return true;
    },
    say, hush,
    announce(id, text) { if (say(id, text, 'yellow')) slots.get(id).el.classList.toggle('pulse', true); },
    /** The buy of button `id` was refused after all. */
    bought(id, ok) { if (!ok) slots.get(id).ordered = null; },
    get armed() { return armed; },
    disarm() { arm(null); },
  };
}
