// Health bars over the tanks (style.css .health-bar): only above a tank that is damaged, thin,
// centred a little above the turret. They are DOM elements over the canvas,
// not part of the 3D scene, so they stay sharp at any pixel ratio (the adaptive resolution
// can drop the canvas to 1x on a 3x phone) and the tilt-shift never blurs them.
//
// Driven by plain data each drawn frame: update(items) with {id, x, y, fill, tone} in CSS
// pixels (healthBarInto gives fill and tone). A fixed pool of BAR_MAX elements is made once;
// an element's transform and fill are written only when they change. A bar that would lie
// under the match HUD (opts.avoid, its rect read once per resize, and again while the HUD is
// hidden) is hidden, so it never crosses the HUD's meters and labels; the bars stay under the HUD.
// An item with `wide` (the HQ's) gets a bar 2.5 times as wide (style.css .hq-bar). A building's item is buildingBar's; a hall of the HQ has no bar of its own (#385).
// Ranks (issue #169): a unit of rank 1..3 shows that many chevrons over its bar slot (style.css .health-rank: hazard yellow with
// a dark edge, 14 px wide, the same size near and far, so they read on a phone); a ranked unit at full health keeps its slot for
// the chevrons with the bar itself hidden (unitBarInto: `bar` false; data-bar="off"). Units the receiver does not see have no slot at all.

import { RULES } from '../sim/rules.js';
import { isExtension, structureMaxHp } from '../sim/structures.js';
import { TAG_TEXT, buildingTag } from './mule_ui.js';
import { POWER_MODELS } from '../render/power_look.js';
import { STRUCTURE_MODEL } from '../render/model_files.js';

export const BAR_MAX = 64; // tanks and damaged buildings
const LOW = 0.5, CRITICAL = 0.25; // fill below which the tone says 'low', 'critical'
// The fill's colour (#173): white at 100 %, dark yellow at 50 %, red at 0 %, linear in between (RGB).
const WHITE = [255, 255, 255], YELLOW = [201, 160, 0], RED = [229, 57, 43];
const COLOURS = Array.from({ length: 101 }, (_, i) => {
  const f = i / 100, [a, b, t] = f >= 0.5 ? [YELLOW, WHITE, (f - 0.5) * 2] : [RED, YELLOW, f * 2];
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(',')})`;
});
/** The bar's CSS colour for a fill 0..1 (a shared string, nothing allocated per call). */
export function barColour(fill) { return COLOURS[Math.round(Math.max(0, Math.min(1, fill)) * 100)]; }
// The bar's box around its point (style.css .health-bar: left -15px, top -8px, 30 x 4 px).
export const BAR_BOX = { left: -15, top: -8, width: 30, height: 4 };
// A ranked unit's box grows up over its chevrons (style.css .health-rank: 6 px a rank, 2 px above the bar), so they never cross the HUD either.
export const RANK_BOXES = [1, 2, 3].map((r) => ({ ...BAR_BOX, top: BAR_BOX.top - 2 - 6 * r, height: BAR_BOX.height + 2 + 6 * r }));
export const HQ_BOX = { left: BAR_BOX.left * 2.5, top: BAR_BOX.top, width: BAR_BOX.width * 2.5, height: BAR_BOX.height };
export const TAG_BOX = { left: -33, top: BAR_BOX.top, width: 66, height: 27 }; // with its sign under it (HIDDEN, NO POWER)
export const AVOID_MARGIN = 4; // CSS px kept clear around the avoided rect
/** Metres above a tank's foot (tank_view.js centreOf) where its health bar sits, above the turret roof. */
export const BAR_ABOVE = { light: 3.6, heavy: 4.2, buggy: 3.2, mortar: 4.2, lynx: 3.7, artillery: 4.3, howitzer: 4.8, breaker: 4.7, airdefence: 4.6, dragonfly: 3.4, atgm: 4.0,
  uav: 4.4, // the Kestrel (#263): over its closed banks (3.6 m)
  laser: 3.1, // the Gecko (#349): over its wings (2.07 m)
  bomber: 4.1, // the Condor (#375, its size #469): over the nose of the drone on its raised rail (3.75 m, over the truck's middle): a loaded one that stands raises it
  radar: 4.5, // the Owl (#404): over its antenna with the mast up (4.17 m)
  superheavy: 4.6, // the Bear (#433): over its roof gun (3.7 m)
  picket: 3.0, // the Armadillo (#431): over its turret (1.93 m), driving
  raider: 2.9, // the Fox (#429): over its launcher (1.85 m)
}; // the Viper (#262): over its raised launcher (3.65 m)
// The Dragonfly trial (issue #265): an item with `fuel` (0..1) shows a thin fuel bar under its health bar, amber, red at or below FUEL_LOW or while `fuelLow` (it turned back for fuel, or is down dry), always (its slot
// stays even at full health). style.css .health-fuel.
export const FUEL_LOW = 0.2;
// The Bison clears its model top (3.89 m) by 0.31 m; the Beetle (3.92 m), Lynx (3.36 m) and Scorpion (3.97 m) get the same, rounded to 0.1 m (#256, tests/health_bar_heights.test.js); so do the Heron (4.48 m, its turret roof) and the Rhino (4.38 m).

/**
 * Whether a tank {kind, hp} shows a bar, and how: null (at full health), or
 * {fill: 0..1, tone: 'ok' | 'low' | 'critical'}. `maxHp` defaults to RULES[kind].hp.
 */
export function healthBar(unit, maxHp = RULES[unit?.kind]?.hp) {
  const out = { fill: 0, tone: 'ok' };
  return healthBarInto(unit, out, maxHp) ? out : null;
}

/**
 * As healthBar, without allocating (the duel draws every frame): writes fill and tone into
 * `out` and returns true, or returns false when the tank shows no bar.
 */
export function healthBarInto(unit, out, maxHp = RULES[unit?.kind]?.hp) {
  if (!unit || !(unit.hp > 0) || !(maxHp > 0)) return false;
  const fill = Math.min(1, unit.hp / maxHp);
  if (fill >= 1) return false;
  out.fill = fill;
  out.tone = fill <= CRITICAL ? 'critical' : fill <= LOW ? 'low' : 'ok';
  return true;
}

/**
 * A unit's slot (issue #169): as healthBarInto, plus `rank` (0..3) and `bar` (false: full health, only the chevrons show).
 * Returns false when it shows neither a bar nor a rank.
 */
export function unitBarInto(unit, out, maxHp = RULES[unit?.kind]?.hp) {
  const bar = healthBarInto(unit, out, maxHp);
  out.rank = unit && unit.hp > 0 ? Math.min(3, unit.rank | 0) : 0;
  out.bar = bar;
  if (!bar) { out.fill = 1; out.tone = 'ok'; }
  return bar || out.rank > 0;
}

const _look = { fill: 1, tone: 'ok', bar: true, wide: false, progress: null, tag: null };
/**
 * What building `s` shows over it for the player of `side`, or null (nothing: whole, with power): {fill, tone, bar, wide, progress (0..1 while it rises, else null),
 * tag}, the same object each call. The HQ's bar is the base's (issue #385): a hall has no health of its own, so it shows how far it has risen (data-bar="rise") and
 * "No power" with `bar` false, never a health bar.
 */
export function buildingBar(s, side) {
  const hall = isExtension(s.kind), max = structureMaxHp(s) || s.hp, tag = buildingTag(s, side);
  if (s.ruin || !(max > 0) || ((hall ? s.built >= 1 : s.hp >= max) && !tag)) return null;
  const fill = hall ? 1 : Math.max(0, Math.min(1, s.hp / max));
  _look.fill = fill; _look.tone = fill < 0.3 ? 'critical' : 'ok'; _look.bar = !hall; _look.wide = s.kind === 'hq';
  _look.progress = s.built < 1 ? s.built : null; _look.tag = tag;
  return _look;
}

/**
 * The Viper (issue #262): its own side sees a small "Hidden" sign over a unit that is set up and hidden (deploy 2 with RULES[kind].hiddenStealth),
 * also at full health (the slot shows only the sign then), but not while a shot reveals it (`revealed`: the sandbox reads revealUntil; online
 * the page goes by the unit's last shot event, revealedBy). 'hidden' (a TAG_TEXT key) or null; never for the enemy's.
 */
export function hiddenTag(unit, side, revealed = false) {
  return unit && unit.hp > 0 && unit.side === side && unit.deploy === 2 && !revealed && RULES[unit.kind]?.hiddenStealth !== undefined ? 'hidden' : null;
}

/** Online (issue #262): whether `unit` is still revealed at match time `t` by its last shot (`shotAt`: match time of its last 'shot' event, or undefined). */
export function revealedBy(unit, shotAt, t) {
  return shotAt !== undefined && t < shotAt + (RULES[unit.kind]?.revealTime ?? 0);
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
 * @param {{avoid?: HTMLElement, line?: () => ({left, right, top, bottom} | null)}} [opts] avoid: no bar is shown over this element (the match HUD); line: nor under
 *   the line of the battle, nor a sign (#492; match_hud.js lineBox)
 * @returns {{element: HTMLElement, update(items: Array<{x, y, fill, tone, wide?}>, count?: number): void}}
 */
export function createHealthBars(parent = document.body, { avoid = null, line = () => null } = {}) {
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
    const prog = document.createElement('div'); // a building's construction progress (story 09): a thin grey line under the bar
    prog.className = 'health-progress';
    prog.hidden = true;
    const rank = document.createElement('div'); // issue #169: the unit's chevrons, over the bar
    rank.className = 'health-rank';
    rank.appendChild(document.createElement('i'));
    const fuel = document.createElement('div'); // issue #265: a helicopter's fuel, a thin bar under the health bar
    fuel.className = 'health-fuel';
    fuel.hidden = true;
    fuel.appendChild(document.createElement('i'));
    const tag = document.createElement('div'); // issue #236: "No power" under a building's bar (mule_ui.js buildingTag), "Hidden" under a set-up Viper's
    tag.className = 'health-tag';
    tag.hidden = true;
    bar.appendChild(fill); bar.appendChild(prog); bar.appendChild(fuel); bar.appendChild(rank); bar.appendChild(tag);
    element.appendChild(bar);
    bars.push({ bar, fill, prog, fuel, fu: -1, rank, tag, tagText: '', x: NaN, y: NaN, f: -1, p: -1, tone: '', col: '', shown: false, r: '', look: '', wide: false });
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
      const over = n ? line() : null;
      for (let i = 0; i < BAR_MAX; i++) {
        const b = bars[i];
        const it = i < n ? items[i] : null;
        const box = !it ? null : it.wide ? HQ_BOX : it.rank > 0 ? RANK_BOXES[Math.min(3, it.rank) - 1] : BAR_BOX;
        if (!it || barUnder(it.x, it.y, avoidRect, AVOID_MARGIN, box) || (over && (barUnder(it.x, it.y, over, 0, box) || (it.tag && barUnder(it.x, it.y, over, 0, TAG_BOX))))) { if (b.shown) { b.bar.hidden = true; b.shown = false; } continue; }
        if (!b.shown) { b.bar.hidden = false; b.shown = true; }
        const wide = it.wide === true;
        if (wide !== b.wide) { b.wide = wide; b.bar.classList.toggle('hq-bar', wide); }
        const x = Math.round(it.x * 2) / 2, y = Math.round(it.y * 2) / 2;
        if (x !== b.x || y !== b.y) { b.x = x; b.y = y; b.bar.style.transform = `translate(${x}px, ${y}px)`; }
        const f = Math.round(it.fill * 100);
        if (f !== b.f) { b.f = f; b.fill.style.transform = `scaleX(${f / 100})`; }
        const p = it.progress == null ? -1 : Math.round(it.progress * 100);
        if (p !== b.p) { b.p = p; b.prog.hidden = p < 0; if (p >= 0) b.prog.style.transform = `scaleX(${p / 100})`; }
        const share = it.fuel == null ? -1 : Math.round(it.fuel * 100);
        const fu = share < 0 ? -1 : share + (it.fuelLow || share <= FUEL_LOW * 100 ? 1000 : 0); // + 1000: red
        if (fu !== b.fu) { b.fu = fu; b.fuel.hidden = fu < 0; if (fu >= 0) { b.fuel.firstChild.style.transform = `scaleX(${share / 100})`; b.fuel.dataset.low = String(fu >= 1000); } }
        if (it.tone !== b.tone) { b.tone = it.tone; b.bar.dataset.tone = it.tone; }
        const col = barColour(it.fill);
        if (col !== b.col) { b.col = col; b.fill.style.background = col; }
        const tg = it.tag ? TAG_TEXT[it.tag] ?? '' : '';
        if (tg !== b.tagText) { b.tagText = tg; b.tag.hidden = !tg; b.tag.textContent = tg; b.tag.dataset.tag = it.tag ?? ''; }
        const r = it.rank > 0 ? String(it.rank) : ''; // issue #169 (unitBarInto); a building's item has none
        if (r !== b.r) { b.r = r; if (r) b.bar.dataset.rank = r; else delete b.bar.dataset.rank; }
        const look = it.bar !== false ? '' : it.progress == null ? 'off' : 'rise'; // 'off': a ranked unit at full health, only its chevrons; 'rise': a hall of the HQ, only how far it has risen (#385)
        if (look !== b.look) { b.look = look; if (look) b.bar.dataset.bar = look; else delete b.bar.dataset.bar; }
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
    const max = maxOf(s.kind, s); // the structure too (its kind's hp)
    if (s.ruin || (s.built ?? 1) < 1 || !(max > 0) || s.hp >= max) continue; // no smoke while it is built (its hit points are still rising)
    const c = Math.cos(s.heading), n = Math.sin(s.heading), lift = POWER_MODELS[STRUCTURE_MODEL[s.kind]]?.roof ?? s.height; // not the top of a stack
    const pts = s.length * s.width > 80 ? [[-0.25, 0.2], [0.2, -0.25], [0.05, 0.3]] : [[-0.2, 0.15], [0.2, -0.15]];
    for (const [u, v] of pts) out.push({ x: s.x + u * s.length * c - v * s.width * n, z: s.z + u * s.length * n + v * s.width * c, lift, heading: s.heading, hp: s.hp, maxHp: max });
  }
  return out;
}
