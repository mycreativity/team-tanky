// Health bars over the tanks (style.css .health-bar): only above a tank that is damaged or
// selected, thin, centred a little above the turret. They are DOM elements over the canvas,
// not part of the 3D scene, so they stay sharp at any pixel ratio (the adaptive resolution
// can drop the canvas to 1x on a 3x phone) and the tilt-shift never blurs them.
//
// Driven by plain data each drawn frame: update(items) with {id, x, y, fill, tone} in CSS
// pixels (healthBarInto gives fill and tone). A fixed pool of BAR_MAX elements is made once;
// an element's transform and fill are written only when they change. A bar that would lie
// under the match HUD (opts.avoid, its rect read once per resize, and again while the HUD is
// hidden) is hidden, so it never crosses the points row's labels; the bars stay under the HUD.

import { RULES } from '../sim/rules.js';

export const BAR_MAX = 24;
const LOW = 0.5, CRITICAL = 0.25; // fill below which the bar turns amber, red
// The bar's box around its point (style.css .health-bar: left -15px, top -8px, 30 x 4 px).
export const BAR_BOX = { left: -15, top: -8, width: 30, height: 4 };
export const AVOID_MARGIN = 4; // CSS px kept clear around the avoided rect
/** Metres above a tank's foot (tank_view.js centreOf) where its health bar sits, above the turret roof. */
export const BAR_ABOVE = { light: 3.6, heavy: 4.2, salvage: 4.2 };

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
  out.tone = fill <= CRITICAL ? 'critical' : fill <= LOW ? 'low' : 'ok';
  return true;
}

/** True when a bar at (x, y) would touch `rect` {left, top, right, bottom} grown by `margin` px. */
export function barUnder(x, y, rect, margin = AVOID_MARGIN) {
  if (!rect || !(rect.right > rect.left) || !(rect.bottom > rect.top)) return false;
  const l = x + BAR_BOX.left, t = y + BAR_BOX.top;
  return l < rect.right + margin && l + BAR_BOX.width > rect.left - margin
    && t < rect.bottom + margin && t + BAR_BOX.height > rect.top - margin;
}

/**
 * @param {HTMLElement} [parent]
 * @param {{avoid?: HTMLElement}} [opts] avoid: no bar is shown over this element (the match HUD)
 * @returns {{element: HTMLElement, update(items: Array<{x, y, fill, tone}>, count?: number): void}}
 */
export function createHealthBars(parent = document.body, { avoid = null } = {}) {
  const element = document.createElement('div');
  element.id = 'health-bars';
  element.setAttribute('aria-hidden', 'true');
  const bars = [];
  for (let i = 0; i < BAR_MAX; i++) {
    const bar = document.createElement('div');
    bar.className = 'health-bar';
    bar.hidden = true;
    const fill = document.createElement('div');
    fill.className = 'health-fill';
    bar.appendChild(fill);
    element.appendChild(bar);
    bars.push({ bar, fill, x: NaN, y: NaN, f: -1, tone: '', shown: false });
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
    update(items, count = items.length) {
      const n = Math.min(count, BAR_MAX);
      if (avoid && !(avoidRect?.right > avoidRect?.left)) avoidRect = avoid.getBoundingClientRect();
      for (let i = 0; i < BAR_MAX; i++) {
        const b = bars[i];
        const it = i < n ? items[i] : null;
        if (!it || barUnder(it.x, it.y, avoidRect)) { if (b.shown) { b.bar.hidden = true; b.shown = false; } continue; }
        if (!b.shown) { b.bar.hidden = false; b.shown = true; }
        const x = Math.round(it.x * 2) / 2, y = Math.round(it.y * 2) / 2;
        if (x !== b.x || y !== b.y) { b.x = x; b.y = y; b.bar.style.transform = `translate(${x}px, ${y}px)`; }
        const f = Math.round(it.fill * 100);
        if (f !== b.f) { b.f = f; b.fill.style.transform = `scaleX(${f / 100})`; }
        if (it.tone !== b.tone) { b.tone = it.tone; b.bar.dataset.tone = it.tone; }
      }
    },
  };
}
