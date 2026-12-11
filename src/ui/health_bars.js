// Health bars over the tanks (style.css .health-bar): only above a tank that is damaged or
// selected, thin, centred a little above the turret. They are DOM elements over the canvas,
// not part of the 3D scene, so they stay sharp at any pixel ratio (the adaptive resolution
// can drop the canvas to 1x on a 3x phone) and the tilt-shift never blurs them.
//
// Driven by plain data each drawn frame: update(items) with {id, x, y, fill, tone} in CSS
// pixels (healthBarInto gives fill and tone). A fixed pool of BAR_MAX elements is made once;
// an element's transform and fill are written only when they change. A bar that would lie
// under the match HUD (opts.avoid, its rect read once per resize, and again while the HUD is
// hidden) is hidden, so it never crosses the HUD's meters and labels; the bars stay under the HUD.
// The two HQ bars (salvage task 7) are two more slots of the same pool, 2.5 times as wide, 7 m
// above the HQ's ground: hqBarInto decides (shown when the HQ is damaged or one of the selected
// tanks targets it, never at 0 hp); the callers hand them in as update's third argument.

import { RULES } from '../sim/rules.js';

export const BAR_MAX = 48;
const LOW = 0.5, CRITICAL = 0.25; // fill below which the bar turns amber, red
// The bar's box around its point (style.css .health-bar: left -15px, top -8px, 30 x 4 px).
export const BAR_BOX = { left: -15, top: -8, width: 30, height: 4 };
export const HQ_BOX = { left: BAR_BOX.left * 2.5, top: BAR_BOX.top, width: BAR_BOX.width * 2.5, height: BAR_BOX.height };
export const HQ_BAR_ABOVE = 7; // metres above the HQ's ground
export const AVOID_MARGIN = 4; // CSS px kept clear around the avoided rect
/** Metres above a tank's foot (tank_view.js centreOf) where its health bar sits, above the turret roof. */
export const BAR_ABOVE = { light: 3.6, heavy: 4.2, salvage: 4.2, buggy: 3.2 };

/**
 * Whether a tank {kind, hp} shows a bar, and how: null (at full health and not selected), or
 * {fill: 0..1, tone: 'ok' | 'low' | 'critical'}. `maxHp` defaults to RULES[kind].hp.
 */
export function healthBar(unit, selected, maxHp = RULES[unit?.kind]?.hp) {
  const out = { fill: 0, tone: 'ok' };
  return healthBarInto(unit, selected, out, maxHp) ? out : null;
}

/**
 * As healthBar, without allocating (the duel draws every frame): writes fill and tone into
 * `out` and returns true, or returns false when the tank shows no bar.
 */
export function healthBarInto(unit, selected, out, maxHp = RULES[unit?.kind]?.hp) {
  if (!unit || !(unit.hp > 0) || !(maxHp > 0)) return false;
  const fill = Math.min(1, unit.hp / maxHp);
  if (fill >= 1 && !selected) return false;
  out.fill = fill;
  out.tone = unit.repair && unit.repair.phase !== 'go' ? 'repair' : fill <= CRITICAL ? 'critical' : fill <= LOW ? 'low' : 'ok'; // in the repair door: the bar is its progress
  return true;
}

/**
 * An HQ's bar, without allocating: writes `visible` (damaged or `targeted`, and alive), `share`
 * (hp over RULES.hq.hp) and `low` (a quarter or less) into `out`; returns out.
 */
export function hqBarInto(hq, targeted, out) {
  const hp = hq.hp > 0 ? hq.hp : 0;
  out.share = Math.min(1, hp / RULES.hq.hp);
  out.visible = hp > 0 && (hp < RULES.hq.hp || targeted);
  out.low = out.share <= CRITICAL;
  return out;
}

/** Whether a selected tank of `units` has `hq` as its target (nothing allocated). */
export function hqTargeted(units, isSelected, hq) {
  for (const u of units) if (u.target === hq.id && isSelected(u.id)) return true;
  return false;
}

/** True when a bar at (x, y) would touch `rect` {left, top, right, bottom} grown by `margin` px. */
export function barUnder(x, y, rect, margin = AVOID_MARGIN, box = BAR_BOX) {
  if (!rect || !(rect.right > rect.left) || !(rect.bottom > rect.top)) return false;
  const l = x + box.left, t = y + box.top;
  return l < rect.right + margin && l + box.width > rect.left - margin
    && t < rect.bottom + margin && t + box.height > rect.top - margin;
}

/**
 * @param {HTMLElement} [parent]
 * @param {{avoid?: HTMLElement}} [opts] avoid: no bar is shown over this element (the match HUD)
 * @returns {{element: HTMLElement, update(items: Array<{x, y, fill, tone}>, count?: number,
 *   hqItems?: Array<{x, y, fill, tone}>, hqCount?: number): void}} (the HQ items as the tanks')
 */
export function createHealthBars(parent = document.body, { avoid = null } = {}) {
  const element = document.createElement('div');
  element.id = 'health-bars';
  element.setAttribute('aria-hidden', 'true');
  const bars = [];
  for (let i = 0; i < BAR_MAX + 2; i++) {
    const bar = document.createElement('div');
    bar.className = i < BAR_MAX ? 'health-bar' : 'health-bar hq-bar';
    bar.hidden = true;
    const fill = document.createElement('div');
    fill.className = 'health-fill';
    const prog = document.createElement('div'); // a building's construction progress (story 09): a thin grey line under the bar
    prog.className = 'health-progress';
    prog.hidden = true;
    bar.appendChild(fill); bar.appendChild(prog);
    element.appendChild(bar);
    bars.push({ bar, fill, prog, x: NaN, y: NaN, f: -1, p: -1, tone: '', shown: false });
  }
  parent.appendChild(element);
  // Read once per resize, not every frame; read again while it is empty (the HUD hidden: the
  // online lobby hides it until a match is on), so a HUD shown later is still avoided.
  let avoidRect = null;
  const forget = () => { avoidRect = null; };
  addEventListener('resize', forget);
  addEventListener('orientationchange', forget);
  return {
    element,
    /** Shows the first `count` of `items` (all of them by default) and hides the rest. */
    update(items, count = items.length, hqItems = null, hqCount = 0) {
      const n = Math.min(count, BAR_MAX);
      if (avoid && !(avoidRect?.right > avoidRect?.left)) avoidRect = avoid.getBoundingClientRect();
      for (let i = 0; i < BAR_MAX + 2; i++) {
        const b = bars[i];
        const wide = i >= BAR_MAX;
        const it = wide ? (i - BAR_MAX < hqCount ? hqItems[i - BAR_MAX] : null) : i < n ? items[i] : null;
        if (!it || barUnder(it.x, it.y, avoidRect, AVOID_MARGIN, wide ? HQ_BOX : BAR_BOX)) { if (b.shown) { b.bar.hidden = true; b.shown = false; } continue; }
        if (!b.shown) { b.bar.hidden = false; b.shown = true; }
        const x = Math.round(it.x * 2) / 2, y = Math.round(it.y * 2) / 2;
        if (x !== b.x || y !== b.y) { b.x = x; b.y = y; b.bar.style.transform = `translate(${x}px, ${y}px)`; }
        const f = Math.round(it.fill * 100);
        if (f !== b.f) { b.f = f; b.fill.style.transform = `scaleX(${f / 100})`; }
        const p = it.progress == null ? -1 : Math.round(it.progress * 100);
        if (p !== b.p) { b.p = p; b.prog.hidden = p < 0; if (p >= 0) b.prog.style.transform = `scaleX(${p / 100})`; }
        if (it.tone !== b.tone) { b.tone = it.tone; b.bar.dataset.tone = it.tone; }
      }
    },
  };
}

/**
 * Damage smoke points for the combat view (render/combat_view.js smokeHurt; the page's online_game.js adds them to the units): 2 or 3 points on the roof of every damaged,
 * standing building of `list`, each {x, z, lift, heading, hp, maxHp} (maxHp from `maxOf(kind)`).
 */
export function smokePoints(list, maxOf, out = []) {
  out.length = 0;
  for (const s of list) {
    const max = maxOf(s.kind, s); // the structure too: a level-2 Workshop has more (story 06)
    if (s.ruin || (s.built ?? 1) < 1 || !(max > 0) || s.hp >= max) continue; // no smoke while it is built (its hit points are still rising)
    const c = Math.cos(s.heading), n = Math.sin(s.heading), lift = s.height;
    const pts = s.length * s.width > 80 ? [[-0.25, 0.2], [0.2, -0.25], [0.05, 0.3]] : [[-0.2, 0.15], [0.2, -0.15]];
    for (const [u, v] of pts) out.push({ x: s.x + u * s.length * c - v * s.width * n, z: s.z + u * s.length * n + v * s.width * c, lift, heading: s.heading, hp: s.hp, maxHp: max });
  }
  return out;
}
