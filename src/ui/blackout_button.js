// The [Blackout] button (issue #264; wiki Spec-2026-12-17-viper-and-kestrel-design, "The Bat", "Orders on a phone: two taps each"): at the right
// edge, under the [Drone] button, while the side owns a Bat. Ready, it reads "Blackout" and how many Bats can fire; while every Bat recharges or
// charges it is greyed and shows the seconds until the first is ready again. Tap it, then tap the ground: the Bat that fires (pickBat: a selected
// one first, else the nearest that can) charges a blackout there. While it is armed the page shows the reach of the Bats that can fire
// (render/blackout_view.js). A second tap on the button puts it away.
//
//   const button = createBlackoutButton(parent, { onArm(on) });   // parent: the controls element
//   button.update(batState(units, side));                         // every frame
//   button.armed; button.disarm();

import { RULES } from '../sim/rules.js';

/** Whether own unit `u` (a Bat: sim tank or decoded unit with its own route's `recharge` and `charging`) can set off a blackout now. */
export const batReady = (u) => u.hp > 0 && !(u.recharge > 0) && !u.charging;

/**
 * The side's Bats as the button needs them: {count, ready, wait (s until the first is ready, 0 when one is), bats (the ready ones, [{id, x, z}],
 * reused `out`)}. `units` sim tanks or decoded units (with `drawn` or plain x, z).
 */
export function batState(units, side, out = { count: 0, ready: 0, wait: 0, bats: [] }) {
  out.count = 0; out.ready = 0; out.wait = Infinity; out.bats.length = 0;
  for (const u of units) {
    if (u.side !== side || u.kind !== 'jammer' || !(u.hp > 0)) continue;
    out.count++;
    if (batReady(u)) { out.ready++; out.bats.push({ id: u.id, x: u.drawn?.x ?? u.x, z: u.drawn?.z ?? u.z }); out.wait = 0; } else if (!u.charging) out.wait = Math.min(out.wait, u.recharge);
  }
  if (!Number.isFinite(out.wait)) out.wait = 0; // all charging
  return out;
}

/**
 * Which Bat sets off a blackout at (x, z): of `bats` (the ready ones, batState), a selected one (`selected` a Set of ids) within reach first, else the
 * nearest within reach, else the nearest (the sim refuses it: 'reach', and the page says so). Null without any. Pure.
 */
export function pickBat(bats, x, z, selected = null) {
  const reach = RULES.jammer.reach;
  let best = null, bestD = Infinity, sel = null, selD = Infinity;
  for (const b of bats) {
    const d = Math.hypot(b.x - x, b.z - z);
    if (d < bestD) { best = b; bestD = d; }
    if (selected?.has(b.id) && d <= reach && d < selD) { sel = b; selD = d; }
  }
  return sel ?? best;
}

export function createBlackoutButton(parent, { onArm = () => {} } = {}) {
  const el = document.createElement('button');
  el.type = 'button';
  el.id = 'blackout-button';
  el.className = 'blackout-button';
  el.hidden = true;
  el.setAttribute('aria-pressed', 'false');
  el.innerHTML = '<span class="blackout-icon" aria-hidden="true"></span><span class="blackout-label">Blackout</span><span class="blackout-count"></span>';
  const count = el.querySelector('.blackout-count');
  parent.append(el);
  let armed = false, shown = '';
  const set = (on) => {
    if (armed === on) return;
    armed = on;
    el.classList.toggle('armed', on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.title = on ? 'Tap the ground within a Bat\'s reach' : 'Set off a blackout';
    onArm(on);
  };
  el.addEventListener('click', (e) => { e.stopPropagation(); if (!el.classList.contains('waiting')) set(!armed); });
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  return {
    element: el,
    /** `state` from batState. */
    update(state) {
      const key = state.count === 0 ? '' : state.ready > 0 ? `r${state.ready}` : `w${Math.ceil(state.wait)}`;
      if (key === shown) return;
      shown = key;
      el.hidden = state.count === 0;
      el.classList.toggle('waiting', state.count > 0 && state.ready === 0);
      count.textContent = state.ready > 0 ? String(state.ready) : state.wait > 0 ? `${Math.ceil(state.wait)} s` : '...';
      if (state.ready === 0) set(false);
    },
    get armed() { return armed; },
    disarm() { set(false); },
  };
}
