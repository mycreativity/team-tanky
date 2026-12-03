// Health bars over the tanks (style.css .health-bar): only above a tank that is damaged or
// selected, thin, centred a little above the turret. They are DOM elements over the canvas,
// not part of the 3D scene, so they stay sharp at any pixel ratio (the adaptive resolution
// can drop the canvas to 1x on a 3x phone) and the tilt-shift never blurs them.
//
// Driven by plain data each drawn frame: update(items) with {id, x, y, fill, tone} in CSS
// pixels (healthBar gives fill and tone). A fixed pool of BAR_MAX elements is made once;
// an element's transform and fill are written only when they change.

import { RULES } from '../sim/rules.js';

export const BAR_MAX = 24;
const LOW = 0.5, CRITICAL = 0.25; // fill below which the bar turns amber, red

/**
 * Whether a tank {kind, hp} shows a bar, and how: null (at full health and not selected), or
 * {fill: 0..1, tone: 'ok' | 'low' | 'critical'}. `maxHp` defaults to RULES[kind].hp.
 */
export function healthBar(unit, selected, maxHp = RULES[unit?.kind]?.hp) {
  if (!unit || !(unit.hp > 0) || !(maxHp > 0)) return null;
  const fill = Math.min(1, unit.hp / maxHp);
  if (fill >= 1 && !selected) return null;
  return { fill, tone: fill <= CRITICAL ? 'critical' : fill <= LOW ? 'low' : 'ok' };
}

/** @returns {{element: HTMLElement, update(items: Array<{x, y, fill, tone}>, count?: number): void}} */
export function createHealthBars(parent = document.body) {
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
  return {
    element,
    /** Shows the first `count` of `items` (all of them by default) and hides the rest. */
    update(items, count = items.length) {
      const n = Math.min(count, BAR_MAX);
      for (let i = 0; i < BAR_MAX; i++) {
        const b = bars[i];
        if (i >= n) { if (b.shown) { b.bar.hidden = true; b.shown = false; } continue; }
        const it = items[i];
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
