// Unit symbols when zoomed out (issue #260): from high up the Jackal, Bison and Lynx look alike, so a small shape just above each
// unit tells its type. Calm: no background, only the shape in a soft tint of its player's colour (sides.js) with a thin dark edge,
// slightly see-through. The shape carries the type, so it works for colour-blind players too.
//
// On by default since #364, with the switch "Unit symbols when zoomed out" (settings.js `unitSymbols`) to turn them off; off they cost
// nothing: no view is made, and draw() returns before it looks at a unit. On, they are drawn into the canvas over the finished
// frame, all in one draw call (render/symbol_view.js); here is which units get one, where, and how visible they are.
//
// The symbol shares its place with the health bar and the rank chevrons: it sits right over the bar's slot (BAR_BOX, or
// RANK_BOXES[rank - 1] with the chevrons grown over it), so the three never overlap, and it keeps that place whether or not
// the unit is damaged, so it does not jump when a unit is hit.
//
// Which units: draw(units, seen, place) is given the units the player may see; `seen(u)` is the sandbox's fog test (null
// online, where the server sends no hidden enemy), `place(u, out)` writes the bar's screen point and says whether it is on
// screen. Nothing is drawn for a unit that is dead, unseen, off screen, or of a kind without a shape.
// Per frame: setViewWidth, draw (left out when a battle shows none), and render once the frame is on the canvas.

import { KINDS, digs } from '../sim/kinds.js';
import { RULES } from '../sim/rules.js';
import { OWN, OPPONENT, isOwn } from './sides.js';
import { BAR_BOX, RANK_BOXES, barUnder, AVOID_MARGIN } from './health_bars.js';

export const SYMBOL_FADE_FROM = 80; // metres of view width: gone at and below this ...
export const SYMBOL_FADE_TO = 100; // ... fully there from this (the phone's normal view is 130 m)
export const SYMBOL_SIZE = 15; // CSS px
export const SYMBOL_GAP = 2; // CSS px between the symbol and the bar's slot (as the chevrons keep over the bar)
const MAX_OPACITY = 0.9; // slightly see-through
const MAX_SYMBOLS = Math.max(64, 2 * RULES.unitCap);
const EDGE = '#10151a', EDGE_OPACITY = 0.6, EDGE_WIDTH = 3.6, LINE_WIDTH = 1.8, FILL_OPACITY = 0.4; // in units of the box

// The shapes, in an 18 x 18 box, one family: every shape is a line of 1.8 with round joins and, where it is a closed
// area, a faint fill of the same tint (a filled block would weigh far more than a chevron). Each is [tag, attributes, closed (a number: how full, in place of FILL_OPACITY)].
// Fixed centre, about 9 x 9 units of ink.
const SHAPES = {
  buggy: [['path', 'd="M3.8 12 9 6.4l5.2 5.6"', false]], // Hare: a chevron, quick
  light: [['path', 'd="M9 5 13.8 13H4.2z"', true]], // Jackal: a triangle
  heavy: [['rect', 'x="4.6" y="5.2" width="8.8" height="7.6" rx="1"', true]], // Bison: a block, drawn as an outline like the others
  mortar: [['path', 'd="M4 13.2A6.2 6.2 0 0 1 12 6.8"', false], ['circle', 'cx="13" cy="12.2" r="1.9"', true]], // Beetle: a shell falling
  lynx: [['circle', 'cx="9" cy="9" r="3.1"', false], ['path', 'd="M9 3.2v2.6M9 12.2v2.6M3.2 9h2.6M12.2 9h2.6"', false]], // Lynx: a crosshair
  artillery: [['path', 'd="M5.4 13.4V7M9 13.4V4.8M12.6 13.4V7"', false]], // Scorpion: three rockets
  atgm: [['path', 'd="M3.8 9h8.6M9.6 5.4 13.6 9l-4 3.6"', false]], // Viper (#262): a missile, an arrow in flight
  superheavy: [['path', 'd="M3.8 9.4 6 6.4h6l2.2 3v4H3.8z"', true], ['path', 'd="M9 6.4V3.4"', false]], // Bear (#433): a broad hull with its gun
  // Not in the game yet (they show once the kind is in kinds.js):
  breaker: [['path', 'd="M3.6 7.6h10.8l-2.2 5.4H5.8z"', true]], // Rhino: a wide ram blade
  howitzer: [['path', 'd="M6 12.6 13.2 5.4"', false], ['path', 'd="M4.4 13.6h5.2"', false]], // Heron: a long barrel on its base
  airdefence: [['path', 'd="M9 4 14 9 9 14 4 9z"', true], ['circle', 'cx="9" cy="9" r=".6"', false]], // Mantis: a diamond sight
  uav: [['path', 'd="M6.4 6.4l5.2 5.2M11.6 6.4l-5.2 5.2"', false], ['circle', 'cx="5.2" cy="5.2" r="1.5"', false], ['circle', 'cx="12.8" cy="5.2" r="1.5"', false], ['circle', 'cx="5.2" cy="12.8" r="1.5"', false], ['circle', 'cx="12.8" cy="12.8" r="1.5"', false]], // Kestrel (#263): a four-rotor drone
  bomber: [['path', 'd="M9 3.6 14.4 11.6 9 9.8 3.6 11.6z"', true], ['path', 'd="M9 9.8v4.4"', false]], // Condor (#375): a wide swept wing
  radar: [['path', 'd="M9 8.4v5.6M5.6 4.9A4.9 4.9 0 0 0 5.6 11.2M12.4 4.9A4.9 4.9 0 0 1 12.4 11.2"', false], ['circle', 'cx="9" cy="8" r=".7"', false]], // Owl (#390): a mast that sends, the mark of an enemy's in small
  laser: [['circle', 'cx="5.4" cy="9" r="2.1"', true], ['path', 'd="M7.5 9h7M12 5.4v7.2"', false]], // Gecko (#349): a lens, its beam and where it strikes
  raider: [['path', 'd="M5.4 13.4V8.2a3.6 3.6 0 0 1 7.2 0V13"', false], ['path', 'd="M10 10.6 12.6 13.4 15.2 10.6"', false]], // Fox (#429): it goes there and comes back
  picket: [['path', 'd="M5.2 11.2a3.8 3.8 0 0 1 7.6 0z"', 1], ['path', 'd="M3.4 13.8h11.2"', false]], // Armadillo (#431): a round back in the ground, filled: dug in, it fires
};
export const SYMBOL_KINDS = Object.freeze(Object.keys(SHAPES));
// Not dug in (driving, digging, coming out) it cannot fire and has no protection: an open arc, one shape more in the same sheet, so no draw call more.
SHAPES.picketUp = [['path', 'd="M4 12.6a5 5 0 0 1 10 0"', false]];
const PAINTED = [...SYMBOL_KINDS, 'picketUp'];
/** The shape over unit `u`: its kind's, or the open arc of an Armadillo that is not dug in. */
export const shapeOf = (u) => (digs(u.kind) && u.deploy !== 2 ? 'picketUp' : u.kind);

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
const parts = (kind, pass) => SHAPES[kind].map(([tag, attrs, closed]) => `<${tag} ${attrs}${pass === 'tint' && closed ? ` fill="currentColor" fill-opacity="${closed === true ? FILL_OPACITY : closed}"` : ''}/>`).join('');
const group = (kind) => `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="${EDGE}" stroke-opacity="${EDGE_OPACITY}" stroke-width="${EDGE_WIDTH}">${parts(kind, 'edge')}</g><g stroke="currentColor" stroke-width="${LINE_WIDTH}">${parts(kind, 'tint')}</g></g>`;
const SVG_ATTRS = 'viewBox="0 0 18 18" width="15" height="15"';

/** The kind's symbol as inline <svg> markup, tinted for `side` (the help's list); '' for a kind without a shape. */
export function symbolSvg(kind, side = 0) {
  if (!SHAPES[kind]) return '';
  return `<svg class="unit-symbol-svg" data-side="${side}" ${SVG_ATTRS} aria-hidden="true">${group(kind)}</svg>`;
}

/** A shape's outline on a 2D canvas, from the attributes above. */
function outline([tag, attrs]) {
  const a = Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[1] === 'd' ? m[2] : Number(m[2])]));
  if (tag === 'path') return new Path2D(a.d);
  const p = new Path2D();
  if (tag === 'circle') p.arc(a.cx, a.cy, a.r, 0, 2 * Math.PI); else p.rect(a.x, a.y, a.width, a.height); // the round joins round a block's corners
  return p;
}
/** Draws `kind`'s shape into the unit square of `ctx`: the line and its fill white, the edge black (render/symbol_view.js gives them their colours). */
function paintShape(ctx, kind) {
  ctx.scale(1 / 18, 1 / 18);
  ctx.lineCap = ctx.lineJoin = 'round';
  const shapes = SHAPES[kind].map((s) => ({ path: outline(s), closed: s[2] }));
  ctx.strokeStyle = `rgba(0, 0, 0, ${EDGE_OPACITY})`; ctx.lineWidth = EDGE_WIDTH;
  for (const { path } of shapes) ctx.stroke(path);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = LINE_WIDTH;
  for (const { path, closed } of shapes) { if (closed) { ctx.fillStyle = `rgba(255, 255, 255, ${closed === true ? FILL_OPACITY : closed})`; ctx.fill(path); } ctx.stroke(path); }
}
/** What render/symbol_view.js createSymbolView needs: the shapes in PAINTED order, their size and their colours. */
export const symbolLook = () => ({ paint: PAINTED.map((kind) => (ctx) => paintShape(ctx, kind)), size: SYMBOL_SIZE, colours: [OWN.mark, OPPONENT.mark], edge: EDGE, max: MAX_SYMBOLS });
const SHAPE_AT = Object.fromEntries(PAINTED.map((kind, i) => [kind, i]));

/**
 * @param {(look: object) => {put: Function, draw: Function, measure: Function, dispose: Function}} makeView render/symbol_view.js, asked for when the symbols go on
 * @param {{avoid?: HTMLElement}} [opts] avoid: no symbol over this element (the match HUD), as the bars
 */
export function createUnitSymbols(makeView, { avoid = null } = {}) {
  let view = null; // while on, else null
  let alpha = 0, shown = 0;
  let avoidRect = null;
  const forget = () => { avoidRect = null; };
  addEventListener('resize', forget);
  addEventListener('orientationchange', forget);
  const _box = { left: 0, top: 0, width: 0, height: 0 };
  const _at = { x: 0, y: 0 };

  return {
    get enabled() { return view !== null; },
    /** True when a frame has something to do: on, and wide enough to show. */
    get live() { return view !== null && alpha > 0; },
    /** How many symbols this frame shows. */
    get shown() { return shown; },
    /** Turns the symbols on or off. */
    setEnabled(on) {
      if (!!on === (view !== null)) return;
      if (on) view = makeView(symbolLook());
      else { view.dispose(); view = null; shown = 0; }
    },
    /** A new frame: the view width in metres across at the screen's centre, which the fade follows. Nothing is shown until draw(). */
    setViewWidth(w) {
      if (!view) return; // off: not even the fade is worked out
      alpha = symbolAlpha(w);
      shown = 0;
    },
    /** A symbol over each of `units` that the player sees (see the header). */
    draw(units, seen, place) {
      shown = 0;
      if (!view || !(alpha > 0)) return;
      view.measure();
      if (avoid && !(avoidRect?.right > avoidRect?.left)) avoidRect = avoid.getBoundingClientRect();
      for (let i = 0; i < units.length && shown < MAX_SYMBOLS; i++) {
        const u = units[i];
        if (!(u.hp > 0) || !hasSymbol(u.kind)) continue;
        if (seen && !seen(u)) continue;
        if (!place(u, _at)) continue;
        const rank = u.rank > 0 ? Math.min(3, u.rank | 0) : 0;
        symbolBoxInto(_at.x, _at.y, rank, _box);
        if (avoidRect && barUnder(0, 0, avoidRect, AVOID_MARGIN, _box)) continue;
        view.put(shown++, _box.left, _box.top, SHAPE_AT[shapeOf(u)], isOwn(u.side) ? 0 : 1);
      }
    },
    /** For prewarm.js (#418): one symbol nobody can see, drawn while the page loads; WebKit prepares a program at its first drawing. */
    prewarm() {
      if (!view) return;
      view.put(0, 0, 0, 0, 0);
      view.draw(1, 0);
    },
    /** Puts this frame's symbols on the canvas, over the finished frame. */
    render() { if (shown) view.draw(shown, alpha * MAX_OPACITY); },
  };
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
