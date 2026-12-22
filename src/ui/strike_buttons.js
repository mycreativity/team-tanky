// The column of strike buttons at the right edge (issues #378, #395; design wiki screens J08l to J08q): one button per strike weapon at a fixed
// place (0 above 1), so one that comes or goes never moves another. A button shows while its side has such a unit, without words, and changes its
// state in place:
//   ready     the icon, with a number or none. A tap arms it (one at a time) and the next tap on the map is its own; a second tap puts it away.
//   empty     grey, with the price of the next: a tap buys it (the button's buy()); red with too little money, and a tap says so.
//   loading   grey, with a bar that fills. A tap says how long, or buys for a second empty unit (`more`).
//   waiting   grey with nothing under it: nothing to buy or to wait for; a tap says why.
// What a tap says stands in a line beside the button. The page is written to only when a value changes, a loading button once a second: the bar is
// then sent to where it will be a second later and CSS moves it there. The accessible name (aria-label) carries the number, the price or the seconds.
//
//   const strikes = createStrikeButtons(controls, { buttons: [droneStrike((o) => play.drone(o))], onArm(id), onRefused(id, state) });
//   strikes.update(id, state);   // every frame: null (hidden) or {count} | {price, short} | {seconds, total, more, short} | {reason}, all with
//                                // `loads`, how many are loading. True when it came or went.
//   strikes.tap(at);             // a tap on the map: true when a button was armed and took it (`at` goes to its tap(), which returns
//                                // true to stay armed)
//   strikes.armed; strikes.disarm(); strikes.say(id, text); // say: false when that button is not on the screen
//   strikes.bought(id, false);   // the buy was refused after all (online)
//
// One tap, one buy: after a buy the button takes no other until `loads` has gone up (the match has it) and AGAIN_MS have passed since the last tap on it, so a double
// tap buys once; and none in the first AGAIN_MS after it turned from ready to empty: that tap was meant to launch.

import { RULES } from '../sim/rules.js';
import { formatPrice } from './money_format.js';

const REASON_MS = 2000;
export const AGAIN_MS = 600; // a second tap this soon is a double tap
export const ANSWER_MS = 3000; // a buy the match never answered is forgotten

/**
 * What a tap at (x, y) CSS px means for an armed [Drone]: {target: id} for the enemy (unit or known building, `units` as the selection's,
 * with `screenOf(u)` -> {x, y, r} | null) nearest under it, else {x, z} for `ground` ({x, z} or null), else null. Pure.
 */
export function pickDroneTap(x, y, units, side, screenOf, ground) {
  let best = null, bestD = Infinity;
  for (const u of units) {
    if (u.side === side || u.side === null || u.side === undefined || !(u.hp > 0 || u.building)) continue;
    const p = screenOf(u);
    if (!p) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= Math.max(p.r ?? 0, 22) && d < bestD) { best = u; bestD = d; }
  }
  if (best) return { target: best.id };
  return ground ? { x: ground.x, z: ground.z } : null;
}

/** An icon of 44 x 44 units, drawn after the drone's model (#395). `ink` is the button's own colour, `gap` its ground. */
export const strikeIcon = (body) => `<svg viewBox="0 0 44 44" fill="none" stroke="currentColor" aria-hidden="true">${body}</svg>`;
const ROTORS = [[10, 10, 35], [34, 10, -35], [10, 34, -35], [34, 34, 35]]; // x, y, the turn of its blade
/** The Kestrel's drone from above: a slim body, four arms, four rotors with a blade. */
const DRONE_ICON = strikeIcon(`<path d="M10 10L34 34M34 10L10 34" stroke-width="3"/>${ROTORS.map(([x, y, turn]) => `<circle class="gap" cx="${x}" cy="${y}" r="8.6"/><circle class="ink" cx="${x}" cy="${y}" r="8.6" fill-opacity=".22" stroke-width="1.5"/>`
  + `<path d="M${x - 7.4} ${y}h14.8" transform="rotate(${turn} ${x} ${y})" stroke-width="2.2" stroke-linecap="round"/><circle class="ink" cx="${x}" cy="${y}" r="2.1" stroke="none"/>`).join('')}`
  + '<path class="ink edge" d="M19.4 8.5h5.2l3.4 6v15l-2.4 6h-7.2l-2.4-6v-15z" stroke-width="1.4"/><circle class="gap" cx="22" cy="13.6" r="2"/><path class="edge" d="M18.6 19h6.8M18.6 28.5h6.8" stroke-width="1.3"/><path class="gap" d="M20 21.8h4v4h-4z" fill-opacity=".55"/>');

/** The [Drone] button of the column: `send` gets what the tap on the map means (pickDroneTap). */
export const droneStrike = (send) => ({
  id: 'drone', name: 'Drone', icon: DRONE_ICON, place: 0, title: 'Send a drone', waits: 'Next drone', armedTitle: 'Tap the ground to watch it, or an enemy to strike it',
  tap({ x, y, units, side, screenOf, ground }) {
    const pick = pickDroneTap(x, y, units, side, screenOf, ground);
    if (pick) send(pick);
  },
});

/**
 * The [Drone]'s state from the side's living Kestrels, one add(ready, make) each and then done(): null without one, {count} with a drone to
 * send, else grey, with the bar of the next one. `make` is the seconds to that truck's next drone; it stands at RULES.uav.makeTime while the truck
 * makes none (all of its drones are aboard or in the air, uav.js stepRack). The same object each time: no allocation a frame.
 */
export function createDroneTally() {
  const state = { count: undefined, seconds: undefined, total: undefined, reason: '' };
  let trucks = 0, ready = 0, next = Infinity;
  return {
    add(n, make) {
      trucks++;
      ready += n;
      if (make < RULES.uav.makeTime) next = Math.min(next, make);
    },
    done() {
      const any = trucks > 0, n = ready, wait = next;
      trucks = 0; ready = 0; next = Infinity;
      if (!any) return null;
      state.count = undefined; state.seconds = undefined; state.total = undefined; state.reason = '';
      if (n > 0) state.count = n;
      else if (wait === Infinity) state.reason = 'All drones are in the air';
      else { state.seconds = wait; state.total = RULES.uav.makeTime; }
      return state;
    },
  };
}

/** What the page shows of `state`: 'ready' | 'empty' | 'loading' | 'waiting'. */
const lookOf = (state) => (state.seconds !== undefined ? 'loading' : state.price !== undefined ? 'empty' : state.reason ? 'waiting' : 'ready');
/** Whole seconds left, at least 1. */
const whole = (s) => Math.max(1, Math.ceil(s - 1e-6));

/**
 * @param {HTMLElement} parent the controls element
 * @param {{buttons: {id, name, icon, place: 0|1, title?, armedTitle?, waits?, buys?, tap?(at): boolean|void, onArm?(on): void, buy?(): boolean}[],
 *   onArm?(id: string|null): void, onRefused?(id: string, short: boolean): void}} opts
 *   waits: what the seconds are for ("Next drone"); buys: what the price is for ("Buy a new drone"); buy(): orders one, false when that could not be sent;
 *   onRefused: a tap that did nothing, `short` for want of money
 */
export function createStrikeButtons(parent, { buttons, onArm = () => {}, onRefused = () => {}, now = () => performance.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t) }) {
  const slots = new Map();
  let armed = null, said = null, timer = null;
  const line = document.createElement('div');
  line.className = 'strike-reason';
  line.hidden = true;

  function hush() {
    if (said === null) return;
    said = null;
    line.hidden = true;
    clearTimer(timer);
  }
  function say(id, text) {
    const s = slots.get(id);
    if (!text && said === id) hush(); // an empty text takes its line away
    if (!s || !s.shown || !text) return false;
    hush();
    said = id;
    line.textContent = text;
    line.dataset.place = String(s.def.place);
    line.hidden = false;
    timer = setTimer(hush, REASON_MS);
    return true;
  }
  const isShort = (s) => s.short && (s.more || s.look === 'empty');
  /** Why a tap does nothing now; '' when it does something. */
  const whyOf = (s) => (s.look === 'waiting' ? s.reason : isShort(s) ? 'Not enough money' : s.look === 'loading' ? `${s.def.waits} in ${s.left} s` : '');
  function name(s) {
    const { def } = s, text = armed === def.id ? def.armedTitle ?? def.name
      : s.look === 'ready' ? `${def.title ?? def.name}${s.count === undefined ? '' : `: ${s.count} ready`}`
        : s.look === 'empty' ? `${def.buys}, ${formatPrice(s.price)}${s.short ? ': not enough money' : ''}`
          : s.look === 'loading' ? `${def.waits} in ${s.left} s${s.more ? `. ${def.buys}, ${formatPrice(s.price)}` : ''}` : `${def.name}: ${s.reason}`;
    if (text !== s.name) { s.name = text; s.el.title = text; s.el.setAttribute('aria-label', text); }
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
    if (id !== null) show(slots.get(id), true);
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
    el.innerHTML = `<span class="strike-icon">${def.icon}</span><span class="strike-text" aria-hidden="true"></span><span class="strike-bar" aria-hidden="true"><span class="strike-fill"></span></span>`;
    const s = { def, el, text: el.querySelector('.strike-text'), fill: el.querySelector('.strike-fill'), shown: false, look: 'ready', under: 'none', said: '', name: '', count: undefined, price: undefined, short: false, more: false, reason: '',
      left: 0, loads: 0, at: -Infinity, ordered: null, orderedAt: 0 };
    slots.set(def.id, s);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (s.look !== 'ready') { press(s); return; }
      hush();
      arm(armed === def.id ? null : def.id);
    });
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    parent.append(el);
  }
  parent.append(line);

  return {
    update(id, state) {
      const s = slots.get(id);
      const on = !!state, changed = on !== s.shown;
      if (changed) { s.shown = on; s.el.hidden = !on; }
      if (!on) {
        s.ordered = null;
        if (armed === id) arm(null);
        if (said === id) hush();
        return changed;
      }
      const look = lookOf(state), was = s.look, why = said === id && was !== 'ready' ? whyOf(s) : null, turned = look !== was;
      const { count, price, short = false, more = false, reason = '', loads = 0 } = state, left = look === 'loading' ? whole(state.seconds) : 0, ticked = left !== s.left;
      if (s.ordered !== null && (loads > s.ordered || look === 'ready')) s.ordered = null; // the match has it
      s.loads = loads;
      if (!turned && !changed && !ticked && count === s.count && price === s.price && short === s.short && more === s.more && reason === s.reason) return false;
      if (short !== s.short) s.el.classList.toggle('short', short);
      s.look = look; s.count = count; s.price = price; s.short = short; s.more = more; s.reason = reason; s.left = left;
      if (turned) {
        s.el.dataset.look = look;
        s.el.classList.toggle('grey', look !== 'ready');
        if (look !== 'ready' && armed === id) arm(null);
        if (was === 'ready') s.at = now(); // that tap was meant to launch
      }
      const text = look === 'ready' ? (count === undefined ? '' : String(count)) : look === 'empty' ? formatPrice(price) : '', under = look === 'loading' ? 'bar' : text ? 'text' : 'none';
      if (text !== s.said) { s.said = text; s.text.textContent = text; }
      if (under !== s.under) { s.under = under; s.el.dataset.under = under; }
      if (look === 'loading' && (ticked || turned)) s.fill.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 - (left - 1) / state.total)).toFixed(3)})`; // where it is when this second is over
      name(s);
      if (said === id && why !== null && line.textContent === why) { // the line counts with its button, and goes when it no longer holds
        const next = whyOf(s);
        if (turned || !next) hush(); else if (next !== why) line.textContent = next;
      }
      return changed;
    },
    tap(at) {
      if (armed === null) return false;
      const id = armed;
      if (!slots.get(id).def.tap?.(at) && armed === id) arm(null);
      return true;
    },
    say,
    /** The buy of button `id` was refused after all. */
    bought(id, ok) { if (!ok) slots.get(id).ordered = null; },
    get armed() { return armed; },
    disarm() { arm(null); },
  };
}
