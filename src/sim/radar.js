// The Owl (issue #390; wiki Spec-2026-12-22-radar-design): a turning radar beam. Pure functions of the match's time, so the server, the
// drawing of the panel (src/render/radar_pose.js) and the small map all have the same beam and nothing about it goes over the wire.
//
// An angle is a heading as everywhere in the sim: 0 along +x, growing towards +z, so (cos a, sin a) in (x, z).
//
// The rules (issue #401; the numbers are RULES.radar). An Owl works while it stands with its mast up (stepMast). While one works its side has circles (radarsOf):
// its own, and round the deployed Mantises and the nearest set-up Vipers that stand inside its own. There is one beam, round the Owl, and it serves all circles: when it
// comes past an enemy ground unit that is in any of them, the side gets a contact (stepRadar), so a unit that goes from one circle into another keeps its moment in the turn. A contact is the place in whole metres and nothing else, no kind, no id, no health. None of a unit
// the side sees (the page has it), of a set-up Viper (hidden: vision.js), of one in a door, of buildings and drones. match.radar[side] = {contacts: [{x, z, at}], last: Map of
// unit id -> time of its last contact, foeOwl: {x, z, at} | null}, the contacts at most a turn old: what an order on a contact is checked against, never sent whole. `foeOwl` is the last
// 'radarSeen' this side was told, for the computer (bot_radar.js), which hears no events.
// An order on a contact (orderContact) makes each selected Viper that can turn its launcher to that place and fire one missile at it (`t.mark`, combat.js fireAtPlace). Nothing
// about it may tell what stands there: not the answer, not the shot, not how it lands (combat.js landAtPlace), not the kill. One thing does since #356: the score, which goes up by the
// damage at once (the owner's choice), so the side knows that it struck something, and for how much.
// Events, `side` (the Owl's) not enumerable, so it is never sent: {type: 'contact', x, z} for its own side; {type: 'radarSeen', x, z} for the other side only, the place of a
// working Owl, once a turn. Neither goes to an onlooker, nor after the result (protocol.js encodeSnap). No match.rng draw.

import { RULES } from './rules.js';
import { isAir } from './air.js';
import { isAmbush, isAntiAir, isRadar } from './kinds.js';
import { launcherBusy } from './atgm.js';
import { hqGap } from './hq.js';
import { isBuildingId } from './structures.js';
import { SIM_DT } from './drive.js';
import { seesTank } from './vision.js';

const TAU = Math.PI * 2;
const EPS = 1e-9;

/** The direction the beam points in at match time `time` (s), one turn every `turn` seconds: radians in [0, 2 pi). */
export function beamAngle(time, turn) {
  const k = time / turn, a = (k - Math.floor(k)) * TAU;
  return a < TAU ? a : 0; // a hair below a whole turn may round up to one
}

/** The angle from the beam to a place `dx`, `dz` from the radar, in (-pi, pi]: above 0 the beam has still to reach it. */
function ahead(dx, dz, time, turn) {
  let d = Math.atan2(dz, dx) - beamAngle(time, turn);
  while (d > Math.PI) d -= TAU;
  while (d <= -Math.PI) d += TAU;
  return d;
}

/**
 * True when the beam passed `unit` {x, z, prevX, prevZ} in the step from `time - dt` to `time`, as seen from `radar` {x, z}. The end of one step
 * and the start of the next are the same moment and place, to the last bit (so the times are taken as whole steps), and the place itself counts
 * with the step that reaches it: no unit is counted twice or missed between two steps. The other half of the circle, where the angle wraps, is no pass.
 */
export function beamPassed(radar, unit, time, dt, turn) {
  const n = Math.round(time / dt);
  const before = ahead(unit.prevX - radar.x, unit.prevZ - radar.z, (n - 1) * dt, turn);
  const after = ahead(unit.x - radar.x, unit.z - radar.z, n * dt, turn);
  return before > 0 && after <= 0 && before < Math.PI / 2 && after > -Math.PI / 2;
}

// ---- The mast

/** Whether `t` stands: no route, at rest, not in or out of a door. */
const stands = (t) => !t.path && t.speed === 0 && !(t.exit && !t.exit.arrived);

function keepStill(t) {
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret; t.speed = 0;
  return true;
}

/**
 * One step of an Owl's mast, before the tanks drive (match.js): `deploy` (0 down, 1 coming up, 2 up, 3 going down) and `unfold` 0..1, as a Condor's rail
 * (bomber.js stepRail), so they ride on the tank tuple as they are. Up by itself in openTime s where it stands, down in foldTime s before a route; true when it must not drive this step.
 */
export function stepMast(match, t) {
  const rule = RULES[t.kind];
  if (t.path && (t.deploy === 1 || t.deploy === 2)) t.deploy = 3;
  else if ((t.deploy === 0 || t.deploy === 3) && stands(t)) t.deploy = 1;
  if (t.deploy === 1) {
    t.unfold = rule.openTime > 0 ? Math.min(1, t.unfold + SIM_DT / rule.openTime) : 1;
    if (t.unfold >= 1 - EPS) { t.unfold = 1; t.deploy = 2; }
  } else if (t.deploy === 3) {
    t.unfold = rule.foldTime > 0 ? Math.max(0, t.unfold - SIM_DT / rule.foldTime) : 0;
    if (t.unfold <= EPS) { t.unfold = 0; t.deploy = 0; return keepStill(t); } // down: it drives from the next step
  }
  return t.deploy === 0 ? false : keepStill(t);
}

/** Whether an Owl still changes something by itself (combat.js matchBusy): its mast moves or is about to, or its beam turns with the match's time. */
export const radarBusy = (match, t) => t.deploy !== 0 || stands(t);

// ---- Circles and contacts

/** Whether `t` is out on the field: alive and not in or out of a door. */
const outside = (t) => t.hp > 0 && !(t.exit && !t.exit.arrived);
const within = (a, b, r) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 <= r * r;

/** The Owl of `side` that works (it stands, its mast is up), or null. */
export function workingOwl(match, side) {
  for (const t of match.tanks) if (isRadar(t.kind) && t.side === side && t.deploy === 2 && outside(t)) return t;
  return null;
}

/** The radar circles of `side`, [{id, x, z, r, own}] (`own`: the Owl's), the Owl's first; none without a working Owl. Reads only `match.tanks`, so a page can ask it of the units it draws. */
export function radarsOf(match, side) {
  const owl = workingOwl(match, side);
  if (!owl) return [];
  const out = [{ id: owl.id, x: owl.x, z: owl.z, r: RULES.radar.radius, own: true }], vipers = [];
  for (const t of match.tanks) {
    if (t.side !== side || t.deploy !== 2 || !(isAntiAir(t.kind) || isAmbush(t.kind)) || !outside(t) || !within(t, owl, RULES.radar.radius)) continue;
    if (isAmbush(t.kind)) vipers.push(t);
    else out.push({ id: t.id, x: t.x, z: t.z, r: RULES[t.kind].radius, own: false });
  }
  const far = (t) => (t.x - owl.x) ** 2 + (t.z - owl.z) ** 2;
  vipers.sort((a, b) => far(a) - far(b) || a.id - b.id);
  for (const t of vipers.slice(0, RULES.radar.helpers)) out.push({ id: t.id, x: t.x, z: t.z, r: RULES[t.kind].range, own: false });
  return out;
}

/** Whether `p` lies in one of the circles `radars`, `slack` metres wider. */
const covered = (radars, p, slack = 0) => radars.some((r) => within(r, p, r.r + slack));

const whole = (v) => Math.round(v) + 0; // never -0
const news = (match, type, side, x, z) => match.events.push(Object.defineProperty({ type, x, z }, 'side', { value: side }));

/** The beam of each side's Owl in one step, after the tanks drove (match.js stepField; see the header). */
export function stepRadar(match) {
  if (match.result) return;
  const { turn } = RULES.radar, now = match.time + SIM_DT;
  match.radar ??= [0, 1].map(() => ({ contacts: [], last: new Map(), foeOwl: null }));
  for (const side of [0, 1]) {
    const mem = match.radar[side];
    if (mem.contacts.length) mem.contacts = mem.contacts.filter((c) => now - c.at <= turn + EPS);
    const radars = radarsOf(match, side);
    if (!radars.length) continue;
    for (const [id, at] of mem.last) if (now - at > turn) mem.last.delete(id);
    const owl = radars[0], found = [];
    if (beamPassed(owl, { x: owl.x + 1, z: owl.z, prevX: owl.x + 1, prevZ: owl.z }, now, SIM_DT, turn)) { news(match, 'radarSeen', side, whole(owl.x), whole(owl.z)); match.radar[1 - side].foeOwl = { x: whole(owl.x), z: whole(owl.z), at: now }; }
    for (const t of match.tanks) {
      if (t.side === side || isAir(t.kind) || !outside(t)) continue;
      if (!covered(radars, t) || !beamPassed(owl, t, now, SIM_DT, turn)) continue;
      if (now - (mem.last.get(t.id) ?? -Infinity) < turn / 2 - EPS) continue; // it drives round the Owl as fast as the beam (within some 6 m, unseen behind a rise)
      if (isAmbush(t.kind) && t.deploy === 2 && !(t.revealUntil > match.time)) continue; // hidden as it is for the eye
      if (seesTank(match, side, t)) continue;
      mem.last.set(t.id, now);
      found.push({ x: whole(t.x), z: whole(t.z), at: now });
    }
    found.sort((a, b) => a.x - b.x || a.z - b.z); // not in the order of the match's units
    for (const c of found) { mem.contacts.push(c); news(match, 'contact', side, c.x, c.z); }
  }
}

// ---- What a Viper gains

/** The working Owl that gives `t` a longer reach (a set-up Viper), or null: ask once for many targets (rangeOf). */
export const owlFor = (match, t) => (isAmbush(t.kind) && t.deploy === 2 ? workingOwl(match, t.side) : null);

/**
 * The range of `shooter` at `target` on level ground: RULES[kind].range, and radarRange for a set-up Viper at a target inside its side's working Owl's own circle (a building:
 * the part of it nearest the Owl) that its side sees now. Only what may be fired at: the hit chance and the missile's arc keep counting with `range` (combat.js fireShell).
 */
export function rangeOf(match, shooter, target, owl = owlFor(match, shooter)) {
  const rule = RULES[shooter.kind];
  if (!owl) return rule.range;
  const fixed = isBuildingId(target.id), r = RULES.radar.radius;
  if (fixed ? hqGap(target, owl.x, owl.z) > r : !within(target, owl, r)) return rule.range;
  return fixed || seesTank(match, shooter.side, target) ? Math.max(rule.range, rule.radarRange) : rule.range;
}

// ---- A missile at a contact

const ROUNDING = 1; // metres: a contact is a rounded place, so one at the rim of a circle may lie a little outside it

/** Whether the Viper `v` is set up and `c` lies inside its limits: null when it can reach it, else 'setup' | 'near' | 'far'. */
function outOfReach(v, c) {
  if (v.path || v.deploy !== 2 || !outside(v)) return 'setup';
  const rule = RULES[v.kind], d = Math.hypot(c.x - v.x, c.z - v.z);
  return d < rule.minRange ? 'near' : d > Math.max(rule.range, rule.radarRange) ? 'far' : null;
}

/**
 * The `contacts` ({x, z}) that at least one of `vipers` can be ordered to fire at (loaded or not), `radars` the side's circles (radarsOf). Pure, and the same limits as
 * orderContact: what a page shows for the selected Vipers is what the server takes.
 */
export const inReach = (contacts, vipers, radars) => contacts.filter((c) => covered(radars, c, ROUNDING) && vipers.some((v) => isAmbush(v.kind) && outOfReach(v, c) === null));

/**
 * Orders the Vipers `ids` of `side` to fire a missile at the contact within contactReach m of (x, z), at most a turn old and inside a working radar circle. Each
 * that can does (`t.mark`: combat.js fires once its launcher points there, at most contactWait s). {ok: true}, or {ok: false, reason}: 'ended' | 'invalid' (no Viper of the side,
 * no place) | 'old' (no such contact) | when none of them can the reason of the nearest: 'setup' | 'near' | 'far' | 'reload'. The unit behind it never counts.
 */
export function orderContact(match, side, ids, x, z) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Array.isArray(ids) || !Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, reason: 'invalid' };
  const vipers = match.tanks.filter((t) => t.side === side && t.hp > 0 && isAmbush(t.kind) && ids.includes(t.id));
  if (!vipers.length) return { ok: false, reason: 'invalid' };
  const { turn, contactReach } = RULES.radar, radars = radarsOf(match, side);
  let c = null, cd = contactReach + EPS;
  for (const k of match.radar?.[side]?.contacts ?? []) {
    const d = Math.hypot(k.x - x, k.z - z);
    if (d <= cd && match.time - k.at <= turn + EPS && covered(radars, k, ROUNDING)) { c = k; cd = d; }
  }
  if (!c) return { ok: false, reason: 'old' };
  let nearest = null, nd = Infinity, any = false;
  for (const v of vipers) {
    const reason = outOfReach(v, c) ?? (launcherBusy(match, v) ? 'reload' : null), d = Math.hypot(c.x - v.x, c.z - v.z);
    if (reason) { if (d < nd) { nearest = reason; nd = d; } continue; }
    any = true;
    v.target = null; v.attackAngle = null; v.chase = null; v.sight = null;
    v.mark = { x: c.x, z: c.z, until: match.time + RULES[v.kind].contactWait };
  }
  return any ? { ok: true } : { ok: false, reason: nearest };
}

/** The place the Viper `t` still is to fire at, or null: the order ends after its wait, when it is not set up any more and when the Owl stops working. */
export function markOf(match, t) {
  if (t.mark && (match.time >= t.mark.until - EPS || t.deploy !== 2 || !workingOwl(match, t.side))) t.mark = null;
  return t.mark ?? null;
}
