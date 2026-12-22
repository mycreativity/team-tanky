// The column of strike buttons at the right edge (issue #378; issue #263's [Drone] before it; design wiki screens J08l to J08q): one button
// per strike weapon at a fixed place (0 above 1), so one that comes or goes never moves another. A button shows while its side has such a
// unit: ready, with its number or none, or grey with the seconds until it is. Tap it: it is armed (one at a time) and the next tap on the map
// is its own (the Drone: the ground, a watch drone flies there; an enemy, a strike drone dives on it). A second tap on it puts it away. A
// grey one arms nothing and says why in a line beside it. The page is written to only when a value changes.
//
//   const strikes = createStrikeButtons(controls, { buttons: [droneStrike((o) => play.drone(o))], onArm(id), onRefused(id) });
//   strikes.update(id, state);   // every frame: null (hidden) or {count, seconds, reason}: a reason makes it grey. True when it came or went.
//   strikes.tap(at);             // a tap on the map: true when a button was armed and took it (`at` goes to its tap(), which returns
//                                // true to stay armed)
//   strikes.armed; strikes.disarm(); strikes.say(id, text); // say: false when that button is not on the screen

import { RULES } from '../sim/rules.js';

const REASON_MS = 2000;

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

/** The Kestrel's drone from above: two arms and four rotors (design J08o). */
const DRONE_ICON = '<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" aria-hidden="true">'
  + '<path d="M6 6L16 16M16 6L6 16" stroke-width="2.4" stroke-linecap="round"/>'
  + '<g stroke-width="2"><circle cx="4" cy="4" r="3.5"/><circle cx="18" cy="4" r="3.5"/><circle cx="4" cy="18" r="3.5"/><circle cx="18" cy="18" r="3.5"/></g></svg>';

/** The [Drone] button of the column: `send` gets what the tap on the map means (pickDroneTap). */
export const droneStrike = (send) => ({
  id: 'drone', name: 'Drone', icon: DRONE_ICON, place: 0, title: 'Send a drone', armedTitle: 'Tap the ground to watch it, or an enemy to strike it',
  tap({ x, y, units, side, screenOf, ground }) {
    const pick = pickDroneTap(x, y, units, side, screenOf, ground);
    if (pick) send(pick);
  },
});

/**
 * The [Drone]'s state from the side's living Kestrels, one add(ready, make) each and then done(): null without one, {count} with a drone to
 * send, else grey. `make` is the seconds to that truck's next drone; it stands at RULES.uav.makeTime while the truck makes none (all of its
 * drones are aboard or in the air, uav.js stepRack). The same object each time: no allocation a frame.
 */
export function createDroneTally() {
  const state = { count: undefined, seconds: undefined, reason: '' };
  let trucks = 0, ready = 0, next = Infinity, said = 0, line = '';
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
      state.count = undefined; state.seconds = undefined; state.reason = '';
      if (n > 0) state.count = n;
      else if (wait === Infinity) state.reason = 'All drones are in the air';
      else {
        const s = Math.max(1, Math.ceil(wait - 1e-6));
        if (s !== said) { said = s; line = `Next drone in ${s} s`; }
        state.seconds = s; state.reason = line;
      }
      return state;
    },
  };
}

/**
 * @param {HTMLElement} parent the controls element
 * @param {{buttons: {id, name, icon, place: 0|1, title?, armedTitle?, tap?(at): boolean|void, onArm?(on): void}[],
 *   onArm?(id: string|null): void, onRefused?(id: string): void}} opts
 */
export function createStrikeButtons(parent, { buttons, onArm = () => {}, onRefused = () => {}, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t) }) {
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
  function show(s, on) {
    s.el.classList.toggle('armed', on);
    s.el.setAttribute('aria-pressed', on ? 'true' : 'false');
    s.el.title = (on ? s.def.armedTitle : s.def.title) ?? s.def.name;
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

  for (const def of buttons) {
    const el = document.createElement('button');
    el.type = 'button';
    el.id = `strike-${def.id}`;
    el.className = 'strike-button';
    el.dataset.place = String(def.place);
    el.dataset.number = 'none';
    el.hidden = true;
    el.title = def.title ?? def.name;
    el.setAttribute('aria-pressed', 'false');
    el.innerHTML = `<span class="strike-icon">${def.icon}</span><span class="strike-name">${def.name}</span><span class="strike-count"></span>`;
    const s = { def, el, number: el.querySelector('.strike-count'), shown: false, grey: false, numbered: false, count: undefined, seconds: undefined, reason: '' };
    slots.set(def.id, s);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (s.grey) { onRefused(def.id); say(def.id, s.reason); return; }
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
        if (armed === id) arm(null);
        if (said === id) hush();
        return changed;
      }
      const was = s.reason;
      s.reason = state.reason ?? '';
      if (said === id && s.reason && s.reason !== was && line.textContent === was) line.textContent = s.reason; // the line counts with its button
      const grey = !!s.reason, turned = grey !== s.grey;
      if (turned) {
        s.grey = grey;
        s.el.classList.toggle('grey', grey);
        s.el.setAttribute('aria-disabled', grey ? 'true' : 'false');
        if (grey && armed === id) arm(null);
        if (!grey && said === id) hush(); // what it said no longer holds
      }
      if (turned || changed || state.count !== s.count || state.seconds !== s.seconds) {
        s.count = state.count; s.seconds = state.seconds;
        const text = grey ? (s.seconds === undefined ? '' : `${s.seconds} s`) : (s.count === undefined ? '' : String(s.count));
        s.number.textContent = text;
        if (!!text !== s.numbered) { s.numbered = !!text; s.el.dataset.number = text ? 'shown' : 'none'; }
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
    get armed() { return armed; },
    disarm() { arm(null); },
  };
}
