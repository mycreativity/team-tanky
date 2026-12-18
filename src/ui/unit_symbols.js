// Unit symbols when zoomed out (issue #260): from high up the Jackal, Bison and Lynx look alike, so a player who turns
// the setting "Unit symbols when zoomed out" on sees a small shape just above each unit that tells its type. Calm: no
// background, only the shape in a soft tint of the side's colour (SIDE_COLOR) with a thin dark edge, slightly see-through.
// The shape carries the type, so it works for colour-blind players too.
//
// Off by default (settings.js `unitSymbols`) and then it costs nothing: no elements are made (the pool exists only while
// the switch is on), and draw() returns before it looks at a unit. On, it works as the health bars do (health_bars.js): DOM
// elements over the canvas, a fixed pool made once, a slot's transform, shape and side written only when they change,
// nothing allocated per frame. The fade is one opacity on the container, so the pool is not touched while it moves.
//
// The symbol shares its place with the health bar and the rank chevrons: it sits right over the bar's slot (BAR_BOX, or
// RANK_BOXES[rank - 1] with the chevrons grown over it), so the three never overlap, and it keeps that place whether or not
// the unit is damaged, so it does not jump when a unit is hit.
//
// Which units: draw(units, seen, place) is given the units the player may see; `seen(u)` is the sandbox's fog test (null
// online, where the server sends no hidden enemy), `place(u, out)` writes the bar's screen point and says whether it is on
// screen. Nothing is drawn for a unit that is dead (wrecks are a different list), unseen, off screen, or of a kind
// without a shape. The Rhino (breaker) and Heron (howitzer) are kinds and show their shapes; the Mantis (airdefence) has a
// shape already and shows as soon as the kind is in sim/kinds.js.

import { KINDS } from '../sim/kinds.js';
import { RULES } from '../sim/rules.js';
import { SIDE_COLOR } from './sides.js';
import { BAR_BOX, RANK_BOXES, barUnder, AVOID_MARGIN } from './health_bars.js';

export const SYMBOL_FADE_FROM = 80; // metres of view width: gone at and below this ...
export const SYMBOL_FADE_TO = 100; // ... fully there from this (the phone's normal view is 130 m)
export const SYMBOL_SIZE = 15; // CSS px
export const SYMBOL_GAP = 2; // CSS px between the symbol and the bar's slot (as the chevrons keep over the bar)
const MAX_OPACITY = 0.9; // slightly see-through
const OPACITY_STEPS = 20;
const POOL = Math.max(64, 2 * RULES.unitCap);

// The shapes, in an 18 x 18 box, one family: every shape is a line of 1.8 with round joins and, where it is a closed
// area, a faint fill of the same tint (a filled block would weigh far more than a chevron). Each is [tag, attributes, closed].
// Fixed centre, about 9 x 9 units of ink.
const SHAPES = {
  buggy: [['path', 'd="M3.8 12 9 6.4l5.2 5.6"', false]], // Hare: a chevron, quick
  light: [['path', 'd="M9 5 13.8 13H4.2z"', true]], // Jackal: a triangle
  heavy: [['rect', 'x="4.6" y="5.2" width="8.8" height="7.6" rx="1"', true]], // Bison: a block, drawn as an outline like the others
  mortar: [['path', 'd="M4 13.2A6.2 6.2 0 0 1 12 6.8"', false], ['circle', 'cx="13" cy="12.2" r="1.9"', true]], // Beetle: a shell falling
  lynx: [['circle', 'cx="9" cy="9" r="3.1"', false], ['path', 'd="M9 3.2v2.6M9 12.2v2.6M3.2 9h2.6M12.2 9h2.6"', false]], // Lynx: a crosshair
  artillery: [['path', 'd="M5.4 13.4V7M9 13.4V4.8M12.6 13.4V7"', false]], // Scorpion: three rockets
  salvage: [['path', 'd="M9 4.6v8.8M4.6 9h8.8"', false]], // Mule: a plus
  atgm: [['path', 'd="M3.8 9h8.6M9.6 5.4 13.6 9l-4 3.6"', false]], // Viper (#262): a missile, an arrow in flight
  // Not in the game yet (they show once the kind is in kinds.js):
  breaker: [['path', 'd="M3.6 7.6h10.8l-2.2 5.4H5.8z"', true]], // Rhino: a wide ram blade
  howitzer: [['path', 'd="M6 12.6 13.2 5.4"', false], ['path', 'd="M4.4 13.6h5.2"', false]], // Heron: a long barrel on its base
  airdefence: [['path', 'd="M9 4 14 9 9 14 4 9z"', true], ['circle', 'cx="9" cy="9" r=".6"', false]], // Mantis: a diamond sight
  uav: [['path', 'd="M6.4 6.4l5.2 5.2M11.6 6.4l-5.2 5.2"', false], ['circle', 'cx="5.2" cy="5.2" r="1.5"', false], ['circle', 'cx="12.8" cy="5.2" r="1.5"', false], ['circle', 'cx="5.2" cy="12.8" r="1.5"', false], ['circle', 'cx="12.8" cy="12.8" r="1.5"', false]], // Kestrel (#263): a four-rotor drone
  jammer: [['path', 'd="M9 13.4 5 4.6M9 13.4 13 4.6"', false], ['path', 'd="M6.6 14h4.8"', false]], // Bat: two masts in a V
};
export const SYMBOL_KINDS = Object.freeze(Object.keys(SHAPES));

/** Whether a kind of the game has a symbol (its shape is drawn and the kind exists in kinds.js). */
export const hasSymbol = (kind) => Object.hasOwn(SHAPES, kind) && Object.hasOwn(KINDS, kind);

/** 0 at SYMBOL_FADE_FROM and below, 1 from SYMBOL_FADE_TO, smooth in between (NaN: 0). */
export function symbolAlpha(viewWidth) {
  const k = (viewWidth - SYMBOL_FADE_FROM) / (SYMBOL_FADE_TO - SYMBOL_FADE_FROM);
  if (!(k > 0)) return 0;
  return k >= 1 ? 1 : k * k * (3 - 2 * k);
}

/** The symbol's rectangle {left, top, width, height} in CSS px for a bar point (x, y) and a rank 0..3, written into `out`. */
export function symbolBoxInto(x, y, rank, out) {
  const slot = rank > 0 ? RANK_BOXES[Math.min(3, rank) - 1] : BAR_BOX;
  out.left = x - SYMBOL_SIZE / 2;
  out.width = SYMBOL_SIZE;
  out.height = SYMBOL_SIZE;
  out.top = y + slot.top - SYMBOL_GAP - SYMBOL_SIZE;
  return out;
}

// Presentation attributes, not CSS classes: the rules of a style sheet do not reach the shapes of a <symbol> that a <use> draws.
const parts = (kind, pass) => SHAPES[kind].map(([tag, attrs, closed]) => `<${tag} ${attrs}${pass === 'tint' && closed ? ' fill="currentColor" fill-opacity=".4"' : ''}/>`).join('');
const group = (kind) => `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#10151a" stroke-opacity=".6" stroke-width="3.6">${parts(kind, 'edge')}</g><g stroke="currentColor" stroke-width="1.8">${parts(kind, 'tint')}</g></g>`;
const SVG_ATTRS = 'viewBox="0 0 18 18" width="15" height="15"';

/** The kind's symbol as inline <svg> markup, tinted for `side` (the help's list); '' for a kind without a shape. */
export function symbolSvg(kind, side = 0) {
  if (!SHAPES[kind]) return '';
  return `<svg class="unit-symbol-svg" data-side="${side}" ${SVG_ATTRS} aria-hidden="true">${group(kind)}</svg>`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ID = (kind) => `us-${kind}`;

/**
 * @param {HTMLElement} parent where the layer goes while it is on
 * @param {{avoid?: HTMLElement}} [opts] avoid: no symbol over this element (the match HUD), as the bars
 */
export function createUnitSymbols(parent = document.body, { avoid = null } = {}) {
  let element = null; // the container while on, else null
  let slots = null; // the pool, made with the container
  let enabled = false, alpha = 0, wrote = -1, shown = 0;
  let avoidRect = null;
  const forget = () => { avoidRect = null; };
  addEventListener('resize', forget);
  addEventListener('orientationchange', forget);
  const _box = { left: 0, top: 0, width: 0, height: 0 };
  const _at = { x: 0, y: 0 };

  function build() {
    element = document.createElement('div');
    element.id = 'unit-symbols';
    element.setAttribute('aria-hidden', 'true');
    element.hidden = true;
    element.style.setProperty?.('--sym-0', SIDE_COLOR[0]);
    element.style.setProperty?.('--sym-1', SIDE_COLOR[1]);
    const defs = document.createElementNS(SVG_NS, 'svg'); // the shapes once; a slot only points at one
    defs.setAttribute('width', '0');
    defs.setAttribute('height', '0');
    defs.innerHTML = SYMBOL_KINDS.map((k) => `<symbol id="${ID(k)}" viewBox="0 0 18 18">${group(k)}</symbol>`).join('');
    element.appendChild(defs);
    slots = [];
    for (let i = 0; i < POOL; i++) {
      const box = document.createElement('div');
      box.className = 'unit-symbol';
      box.hidden = true;
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', String(SYMBOL_SIZE));
      svg.setAttribute('height', String(SYMBOL_SIZE));
      svg.setAttribute('viewBox', '0 0 18 18');
      const use = document.createElementNS(SVG_NS, 'use');
      svg.appendChild(use);
      box.appendChild(svg);
      element.appendChild(box);
      slots.push({ box, use, x: NaN, y: NaN, kind: '', side: -1, shown: false });
    }
    parent.appendChild(element);
    wrote = -1;
    writeAlpha();
  }

  function writeAlpha() {
    if (!element) return;
    const step = Math.round(alpha * OPACITY_STEPS);
    if (step === wrote) return;
    wrote = step;
    element.hidden = step === 0;
    element.style.opacity = String(Math.round(step * MAX_OPACITY / OPACITY_STEPS * 100) / 100);
  }

  const api = {
    /** The container while on (null while off). */
    get element() { return element; },
    get enabled() { return enabled; },
    /** True when a frame has something to do: on, and wide enough to show. */
    get live() { return enabled && alpha > 0; },
    /** Turns the layer on (makes the pool) or off (removes it). */
    setEnabled(on) {
      on = !!on;
      if (on === enabled) return;
      enabled = on;
      if (on) build();
      else { element.remove(); element = slots = null; shown = 0; }
    },
    /** The view width in metres across at the screen's centre, once per frame; the fade follows it. */
    setViewWidth(w) {
      if (!enabled) return; // off: not even the fade is worked out
      alpha = symbolAlpha(w);
      writeAlpha();
    },
    /** Shows a symbol over each of `units` that the player sees (see the header); hides the rest. */
    draw(units, seen, place) {
      if (!enabled || !(alpha > 0)) return;
      if (avoid && !(avoidRect?.right > avoidRect?.left)) avoidRect = avoid.getBoundingClientRect();
      let n = 0;
      for (let i = 0; i < units.length && n < POOL; i++) {
        const u = units[i];
        if (!(u.hp > 0) || !hasSymbol(u.kind)) continue;
        if (seen && !seen(u)) continue;
        if (!place(u, _at)) continue;
        const rank = u.rank > 0 ? Math.min(3, u.rank | 0) : 0;
        symbolBoxInto(_at.x, _at.y, rank, _box);
        if (avoidRect && barUnder(0, 0, avoidRect, AVOID_MARGIN, _box)) continue;
        const s = slots[n++];
        if (!s.shown) { s.box.hidden = false; s.shown = true; }
        const x = Math.round(_box.left * 2) / 2, y = Math.round(_box.top * 2) / 2;
        if (x !== s.x || y !== s.y) { s.x = x; s.y = y; s.box.style.transform = `translate(${x}px, ${y}px)`; }
        if (u.kind !== s.kind) { s.kind = u.kind; s.use.setAttribute('href', `#${ID(u.kind)}`); }
        const side = u.side === 1 ? 1 : 0;
        if (side !== s.side) { s.side = side; s.box.dataset.side = String(side); }
      }
      for (let i = n; i < shown; i++) { const s = slots[i]; if (s.shown) { s.box.hidden = true; s.shown = false; } }
      shown = n;
    },
  };
  return api;
}

/**
 * The legend of the help (how_to_play.js, Tanks tab): a list {kind, name} of the kinds that have a symbol, in kinds.js order,
 * and `listInto(parent, nameOf)` builds it as DOM.
 */
export function legendInto(parent, nameOf) {
  const list = document.createElement('ul');
  list.className = 'unit-symbol-legend';
  for (const kind of Object.keys(KINDS)) {
    if (!hasSymbol(kind)) continue;
    const li = document.createElement('li');
    const art = document.createElement('span');
    art.className = 'unit-symbol-art';
    art.innerHTML = symbolSvg(kind, 0); // static markup from this file
    const name = document.createElement('span');
    name.textContent = nameOf(kind);
    li.append(art, name);
    list.append(li);
  }
  parent.append(list);
  return list;
}
