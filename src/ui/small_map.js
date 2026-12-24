// The small map (issue #390, #402; design screens J08ab, J08s, J08u): there while an own Owl lives, on the left edge under [Box]. It shows the whole field with the own base at
// the bottom for both players: the known buildings, the own units, the enemies in sight and, from the model of ui/owl.js (`map`), the radar's circles, its beam and what it
// found. An enemy in sight and a contact are the same dot. While the mast is down it says "Setting up". A tap glides the camera there and never gives an order.
//
// Cheap on a phone: the ground is a small picture drawn once (assets/levels/<level>_map.jpg, tools/level_pictures.mjs --map); the rest is a canvas of its own that is drawn at
// most 10 times a second and not at all when nothing on it changed. Without the picture (a level that left the choice) the ground is the plain glass.
// The pure part (mapFrame, drawMap, mapKey) has Node tests (tests/small_map.test.js).

import { RULES } from '../sim/rules.js';
import { beamAngle } from '../sim/radar.js';
import { isExtension } from '../sim/structures.js';
import { viewAxes, viewYaw } from '../render/view_yaw.js';
import { levelMapPicture } from '../net/levels.js';
import { colourOf } from './sides.js';

export const REDRAW_MS = 100;
const MAX_RATIO = 2; // canvas pixels to a CSS px: more is not to be seen in dots of 5 px
// style.css --on-glass, the dark rim round every dot, the beam. Everything in CSS px, the same on every screen: only the field gets smaller.
const BONE = '#f1ece2', RIM = '#101112', BEAM = '#a9dbfa';
const OWN_R = 2, FOE_R = 2.5, HQ_PX = 9, BUILDING_PX = 5;
const TRAIL = [[36, 0.16], [18, 0.22]]; // degrees behind the beam and how bright: the light it leaves

/** The level's field in metres: {minX, maxX, minZ, maxZ}. */
export const fieldOf = (level) => level.field ?? { minX: level.origin?.[0] ?? 0, maxX: (level.origin?.[0] ?? 0) + level.size[0], minZ: level.origin?.[1] ?? 0, maxZ: (level.origin?.[1] ?? 0) + level.size[1] };

/** Width over height of the map of a view turned by `yaw`. */
export function mapShape(level, yaw) {
  const f = fieldOf(level), { rx } = viewAxes(yaw), w = f.maxX - f.minX, d = f.maxZ - f.minZ;
  return Math.abs(rx) > 0.5 ? w / d : d / w;
}

/** The map of `w` x `h` px as the camera with `yaw` looks (up the map is away from it): toMap(x, z) -> {x, y} px, toWorld(px, py) -> {x, z}, `k` px a metre. */
export function mapFrame(level, yaw, w, h) {
  const f = fieldOf(level), { fx, fz, rx, rz } = viewAxes(yaw), cx = (f.minX + f.maxX) / 2, cz = (f.minZ + f.maxZ) / 2;
  const k = w / (Math.abs(rx) * (f.maxX - f.minX) + Math.abs(rz) * (f.maxZ - f.minZ));
  return {
    w, h, k,
    toMap: (x, z) => ({ x: w / 2 + ((x - cx) * rx + (z - cz) * rz) * k, y: h / 2 - ((x - cx) * fx + (z - cz) * fz) * k }),
    toWorld(px, py) { const u = (px - w / 2) / k, v = (h / 2 - py) / k; return { x: cx + u * rx + v * fx, z: cz + u * rz + v * fz }; },
  };
}

/**
 * What the map draws, as numbers in half px, into `out`: the same list means the same picture. `state`: {side, owl (ui/owl.js `map`), units, seen?(unit), structures, corners}
 * (corners: the four places on the ground in the corners of the screen, or null).
 */
export function mapKey(frame, state, out) {
  let n = 0;
  const at = (p) => { const m = frame.toMap(p.x, p.z); out[n++] = Math.round(m.x * 2); out[n++] = Math.round(m.y * 2); };
  const { owl } = state;
  out[n++] = owl.working ? Math.round(beamAngle(owl.t, RULES.radar.turn) * 100) : -1;
  for (const r of owl.radars) { at(r); out[n++] = r.r; }
  for (const c of owl.contacts) { at(c); out[n++] = Math.round(c.alpha * 40); }
  for (const c of owl.masts) { at(c); out[n++] = -Math.round(c.alpha * 40); }
  for (const u of state.units) if (shows(state, u)) { at(u); out[n++] = u.side; }
  for (const b of state.structures) if (stands(b)) { at(b); out[n++] = b.side + (b.kind === 'hq' ? 2 : 0); }
  if (state.corners) for (const c of state.corners) at(c);
  out.length = n;
  return out;
}
const shows = (state, u) => u.hp > 0 && (u.side === state.side || !state.seen || state.seen(u));
const stands = (b) => !b.ruin && !isExtension(b.kind); // the halls are one base with their HQ (#385)

/** The enemy Owl's mast in a box of 18 x 16 px with its foot at (9, 13). */
function mastPath(ctx) {
  ctx.beginPath();
  ctx.moveTo(6, 13); ctx.lineTo(9, 6); ctx.lineTo(12, 13);
  const r = 5.6, a = Math.asin(3.4 / r), mid = 4.4 + r * Math.cos(a); // the arc through (4.4, 2.6) and (4.4, 9.4)
  ctx.moveTo(4.4, 9.4); ctx.arc(mid, 6, r, Math.PI - a, Math.PI + a);
  ctx.moveTo(18 - 4.4, 2.6); ctx.arc(18 - mid, 6, r, -a, a);
}

/** Draws `state` (mapKey) on `ctx`, whose unit is a CSS px; the ground is under it, on another canvas. */
export function drawMap(ctx, frame, state) {
  const { owl, side } = state, you = colourOf(side).mark, foe = colourOf(1 - side).mark, { toMap, k } = frame;
  const dot = (p, r, colour, alpha = 1) => {
    const m = toMap(p.x, p.z);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = RIM; ctx.beginPath(); ctx.arc(m.x, m.y, r + 1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, Math.PI * 2); ctx.fill();
  };
  const square = (b, px) => {
    const m = toMap(b.x, b.z);
    ctx.fillStyle = RIM; ctx.fillRect(m.x - px / 2 - 1, m.y - px / 2 - 1, px + 2, px + 2);
    ctx.fillStyle = b.side === side ? you : foe; ctx.fillRect(m.x - px / 2, m.y - px / 2, px, px);
  };
  ctx.clearRect(0, 0, frame.w, frame.h);
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  for (const r of owl.radars) { // the Owl's own circle is the clearest, those that help are thin
    const m = toMap(r.x, r.z);
    ctx.beginPath(); ctx.arc(m.x, m.y, r.r * k, 0, Math.PI * 2);
    if (r.own) { ctx.globalAlpha = 0.1; ctx.fillStyle = you; ctx.fill(); }
    ctx.globalAlpha = r.own ? 1 : 0.4; ctx.strokeStyle = you; ctx.lineWidth = r.own ? 1.25 : 0.75; ctx.stroke();
  }
  if (owl.working) { // one beam, from the Owl, for every circle: with the same time as the panel on the model
    const o = owl.radars[0], a = beamAngle(owl.t, RULES.radar.turn), m = toMap(o.x, o.z), to = toMap(o.x + Math.cos(a) * o.r, o.z + Math.sin(a) * o.r);
    const on = Math.atan2(to.y - m.y, to.x - m.x);
    ctx.fillStyle = you;
    for (const [deg, alpha] of TRAIL) { ctx.globalAlpha = alpha; ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.arc(m.x, m.y, o.r * k, on - (deg * Math.PI) / 180, on); ctx.closePath(); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.strokeStyle = BEAM; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(to.x, to.y); ctx.stroke();
  }
  if (state.corners) { // what the camera shows
    ctx.globalAlpha = 0.75; ctx.strokeStyle = BONE; ctx.lineWidth = 1;
    ctx.beginPath();
    state.corners.forEach((c, i) => { const m = toMap(c.x, c.z); if (i) ctx.lineTo(m.x, m.y); else ctx.moveTo(m.x, m.y); });
    ctx.closePath(); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const b of state.structures) if (stands(b) && b.kind !== 'hq') square(b, BUILDING_PX);
  for (const b of state.structures) if (stands(b) && b.kind === 'hq') square(b, HQ_PX);
  for (const u of state.units) if (u.side === side && shows(state, u)) dot(u, OWN_R, you);
  for (const u of state.units) if (u.side !== side && shows(state, u)) dot(u, FOE_R, foe);
  for (const c of owl.contacts) dot(c, FOE_R, foe, c.alpha);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const p of owl.masts) {
    const m = toMap(p.x, p.z);
    ctx.save();
    ctx.translate(m.x - 9, m.y - 13);
    ctx.globalAlpha = p.alpha;
    for (const [colour, px] of [[RIM, 3.75], [foe, 1.75]]) {
      ctx.strokeStyle = ctx.fillStyle = colour; ctx.lineWidth = px;
      mastPath(ctx); ctx.stroke();
      ctx.beginPath(); ctx.arc(9, 6, px, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/**
 * The map on the page. `name` the level's folder (its picture), `onTap(x, z)` the place of a tap.
 * @param {{level: object, name: string | null, onTap(x: number, z: number): void, parent?: HTMLElement}} opts
 */
export function createSmallMap({ level, name, onTap, parent = document.body }) {
  const doc = parent.ownerDocument ?? document;
  const element = doc.createElement('button');
  element.type = 'button';
  element.id = 'small-map';
  element.setAttribute('aria-label', 'Map');
  element.hidden = true;
  const ground = doc.createElement('canvas'), canvas = doc.createElement('canvas'), tag = doc.createElement('span');
  tag.textContent = 'Setting up';
  tag.hidden = true;
  element.append(ground, canvas, tag);
  parent.appendChild(element);
  const ctx = canvas.getContext('2d');
  let frame = null, picture = null, asked = false, side = null, last = -Infinity, stale = true;
  let key = [], shown = [];

  function drawGround() {
    if (!frame || !picture) return;
    const g = ground.getContext('2d'), f = fieldOf(level), r = ground.width / frame.w;
    const o = frame.toMap(f.minX, f.minZ), u = frame.toMap(f.maxX, f.minZ), v = frame.toMap(f.minX, f.maxZ), w = picture.naturalWidth, h = picture.naturalHeight;
    g.setTransform(((u.x - o.x) / w) * r, ((u.y - o.y) / w) * r, ((v.x - o.x) / h) * r, ((v.y - o.y) / h) * r, o.x * r, o.y * r); // the picture lies along the level's x and z
    g.drawImage(picture, 0, 0);
  }
  /** The map's size as style.css gives it, for the side it is looked at from. */
  function layout() {
    stale = false;
    const yaw = viewYaw(level, side);
    element.style.setProperty('--map-shape', String(mapShape(level, yaw)));
    const w = element.offsetWidth, h = element.offsetHeight, r = Math.min(MAX_RATIO, globalThis.devicePixelRatio || 1);
    if (!(w > 0) || !(h > 0)) { stale = true; return; }
    frame = mapFrame(level, yaw, w, h);
    for (const c of [ground, canvas]) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    shown.length = 0;
    drawGround();
  }
  function load() {
    asked = true;
    if (!name) return;
    const img = new Image();
    img.onload = () => { picture = img; drawGround(); };
    img.src = levelMapPicture(name); // none for this level: the plain glass stays
  }
  const again = () => { stale = true; };
  globalThis.addEventListener?.('resize', again);
  globalThis.addEventListener?.('orientationchange', again);
  element.addEventListener('click', (e) => {
    if (!frame || !e.detail) return; // a key press has no place
    const box = element.getBoundingClientRect(), p = frame.toWorld(e.clientX - box.left, e.clientY - box.top);
    onTap(p.x, p.z);
  });

  return {
    element,
    /** Every drawn frame, at `now` ms: `state` as mapKey's, without `corners`; `corners()` gives those when the map is really looked at. True when the map came or went. */
    update(state, now, corners = null) {
      const on = !!state.owl.shown;
      if (on !== !element.hidden) {
        element.hidden = !on;
        if (on && !asked) load();
        last = -Infinity;
        if (!on) return true;
      } else if (!on) return false;
      const came = last === -Infinity;
      if (now - last < REDRAW_MS) return false;
      last = now;
      if (state.side !== side) { side = state.side; stale = true; }
      if (stale) layout();
      if (!frame) return came;
      if (tag.hidden !== state.owl.working) tag.hidden = state.owl.working;
      state.corners = corners?.() ?? null;
      mapKey(frame, state, key);
      if (key.length === shown.length && key.every((v, i) => v === shown[i])) return came;
      [key, shown] = [shown, key];
      drawMap(ctx, frame, state);
      return came;
    },
  };
}
