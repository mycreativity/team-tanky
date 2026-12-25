// Fog of war (t37): what a side can see. Pure JavaScript, no DOM.
//
// A side sees the union of circles round its own live tanks (RULES.vision[kind] metres), its
// finished, non-ruined buildings whose kind gives vision (RULES.vision[kind], eye EYE_BASE; structures.js), minus what a hill hides (t47): a point is seen only when the straight line from the
// viewer's eye (EYE_TANK / EYE_BASE above the ground under it) to TARGET_H above the ground at the point stays
// above the terrain at every VISION_CELL step (sampleHeight, as sight.js does for shots). shortcut: terrain only,
// props do not hide anything, and a ridge narrower than VISION_CELL can slip between two samples.
//
// visibleTo(match, side, x, z, scale)  is the point in the side's vision? side null: always (spectator). `scale` (default 1) multiplies
//                                    every viewer's radius: a unit's stealth (issue #167)
// seesTank(match, side, tank)        an own tank always, an enemy only when visibleTo at its stealth (RULES[kind].stealth, a set-up Viper's hiddenStealth: stealthOfUnit;
//                                    within each viewer's radius x stealth), or while it is revealed: RULES[kind].revealTime s after it fires
//                                    (`revealUntil`: each shot, combat.js fireShell; each Scorpion volley, artillery.js), wherever it is.
//                                    Every place that asks whether a side sees a unit (snapshots, events, fog memory, bot, auto-fire) asks this
// muzzleSeen(match, side, id, x, z, byId)  a shot's muzzle (event or shell): an own or revealed shooter's always, else at the shooter's
//                                    stealth. `byId` (tanksById, optional) saves a search per shell when a caller asks for many
// shooterHidden(match, side, id, x, z, byId)  a unit shooter the side neither sees nor sees the muzzle of (issue #167)
// shellVisibleTo(match, side, s, byId)  whether a shell in flight is sent / drawn for the side
// eventVisibleTo / maskEvent         which events a side is told of, and what a told event still hides
// buildVisionGrid(match, side, out)  fills `out` ({cell, nx, nz, minX, minZ, data: Uint8Array})
//                                    with 255 inside the union and 0 outside, one value per cell
//                                    centre (VISION_CELL metres): the view turns it into a texture.
//                                    `edge` > 0 (metres) softens each circle's rim into a ramp
//                                    centred on its radius (127 at the radius itself).
//                                    Allocation-free when `out` is reused (createVisionGrid).
//
// Design decision (issue #167 review, replacing the owner's earlier "being shot at reveals the shooter"): a shot does not reveal a
// unit its target side cannot see; RULES[kind].revealTime is the knob that makes firing reveal. A 'shot' is still sent when either end
// is in vision, but for a hidden unit shooter (shooterHidden) maskEvent drops its tank id and the muzzle (x, y, z), and its shell is
// not sent at all (shellVisibleTo): the side sees only the impact. A building's id only once seen. The killer's
// `by` goes from a 'destroyed' when the killer is hidden. Story 14 (fog memory): a
// 'destroyed', 'exploded', 'crater' or 'soot' in the fog is not told (an own loss is).

import { RULES, stealthOf, stealthOfUnit } from './rules.js';
import { sampleHeight } from '../world/level.js';
import { STRUCTURES, STRUCTURE_ID, footprintSeen } from './structures.js';

export const VISION_CELL = 4; // metres per grid cell

export const EYE_TANK = 3; // metres above the ground: a tank's viewpoint
export const EYE_BASE = 9; // a building looks from higher
export const TARGET_H = 1.5; // metres above the ground: the point that must be in view

/** True when the line from eye height `ey` at (sx, sz) to (tx, tz) at `ty` clears the ground between. */
function clearLine(level, sx, ey, sz, tx, ty, tz) {
  const dx = tx - sx, dz = tz - sz, n = Math.ceil(Math.sqrt(dx * dx + dz * dz) / VISION_CELL);
  for (let k = 1; k < n; k++) {
    const t = k / n;
    if (ey + (ty - ey) * t <= sampleHeight(level, sx + dx * t, sz + dz * t)) return false;
  }
  return true;
}

const radiusOf = (t) => RULES.vision[t.kind] ?? RULES.vision.light;

/** The vision radius of placed building `s` for `side`, 0 when it gives none (not its side's, unfinished, a ruin, a kind without vision). */
const structureEye = (s, side) => (s.side !== side || s.ruin || s.built < 1 || !STRUCTURES[s.kind]?.vision ? 0 : RULES.vision[s.kind] ?? 0);

/** The circles {x, z, r} of `side`: its live tanks, then its buildings that see. Calls `f(x, z, r, eye)` for each. */
function eachSource(match, side, f) {
  for (const t of match.tanks) if (t.side === side && t.hp > 0) f(t.x, t.z, radiusOf(t), EYE_TANK);
  for (const s of match.structures ?? []) { const r = structureEye(s, side); if (r > 0) f(s.x, s.z, r, EYE_BASE); }
  if (match.drones?.length) for (const d of match.drones) if (d.side === side && d.kind !== 'bomber') f(d.x, d.z, RULES.uav.droneSight, d.y - (match.level ? sampleHeight(match.level, d.x, d.z) : 0)); // a Kestrel's drone in the air (issue #263) looks from its height
}

/** True when some viewer of `side` has (x, z) within its radius x `scale` plus `pad` metres (no hill test): a cheap pre-check before visibleTo. */
export function nearSight(match, side, x, z, pad, scale = 1) {
  let near = false;
  eachSource(match, side, (sx, sz, r) => { if (!near && (sx - x) ** 2 + (sz - z) ** 2 <= (r * scale + pad) ** 2) near = true; });
  return near;
}

export function visibleTo(match, side, x, z, scale = 1) {
  if (side !== 0 && side !== 1) return true;
  const level = match.level;
  const ty = level ? sampleHeight(level, x, z) + TARGET_H : 0;
  // no closure: this runs per tank and event on the server
  for (let k = 0; k < match.tanks.length; k++) {
    const t = match.tanks[k];
    if (t.side !== side || t.hp <= 0) continue;
    const r = radiusOf(t) * scale;
    if ((t.x - x) ** 2 + (t.z - z) ** 2 > r * r) continue;
    if (!level || clearLine(level, t.x, t.mode === 'air' && typeof t.y === 'number' ? t.y : sampleHeight(level, t.x, t.z) + EYE_TANK, t.z, x, ty, z)) return true; // a flying one looks from its height (issue #265)
  }
  const drones = match.drones; // a Kestrel's drones in the air (issue #263, uav.js) see droneSight round them, from their height; a Condor's (#375) sees nothing
  if (drones?.length) for (let k = 0; k < drones.length; k++) {
    const d = drones[k], r = RULES.uav.droneSight * scale;
    if (d.side !== side || d.kind === 'bomber' || (d.x - x) ** 2 + (d.z - z) ** 2 > r * r) continue;
    if (!level || clearLine(level, d.x, d.y, d.z, x, ty, z)) return true;
  }
  const list = match.structures;
  if (list) for (let k = 0; k < list.length; k++) {
    const s = list[k], r = structureEye(s, side) * scale;
    if (r <= 0 || (s.x - x) ** 2 + (s.z - z) ** 2 > r * r) continue;
    if (!level || clearLine(level, s.x, sampleHeight(level, s.x, s.z) + EYE_BASE, s.z, x, ty, z)) return true;
  }
  return false;
}

/** Whether `side` sees the muzzle (x, z) of a shot by `id`: at the shooter's stealth when it is an enemy unit (#167), else plain visibleTo. */
/** The live tanks of `match` by id: build it once for many shells (muzzleSeen, shellVisibleTo). */
export const tanksById = (match) => new Map(match.tanks.map((t) => [t.id, t]));

const isTankId = (id) => id < STRUCTURE_ID;
const tankOf = (match, id, byId) => (byId ? byId.get(id) : match.tanks.find((k) => k.id === id));

export function muzzleSeen(match, side, id, x, z, byId = null) {
  const t = isTankId(id) ? tankOf(match, id, byId) : null;
  if (t && (t.side === side || t.revealUntil > match.time)) return true; // its own, or revealed by firing (#167)
  return visibleTo(match, side, x, z, t ? stealthOfUnit(t) : 1);
}

export function shooterHidden(match, side, id, x, z, byId = null) {
  if ((side !== 0 && side !== 1) || !isTankId(id) || muzzleSeen(match, side, id, x, z, byId)) return false;
  const t = tankOf(match, id, byId);
  return !t || !seesTank(match, side, t);
}

export function shellVisibleTo(match, side, s, byId = null) {
  if (shooterHidden(match, side, s.shooter, s.from.x, s.from.z, byId)) return false; // only its impact shows (#167)
  return muzzleSeen(match, side, s.shooter, s.from.x, s.from.z, byId) || visibleTo(match, side, s.to.x, s.to.z);
}

export function seesTank(match, side, tank) {
  return side !== 0 && side !== 1 || tank.side === side || tank.revealUntil > match.time || visibleTo(match, side, tank.x, tank.z, stealthOfUnit(tank));
}

/** A grid for the level of `match`, ready for buildVisionGrid. */
export function createVisionGrid(level) {
  const nx = Math.ceil(level.width / VISION_CELL), nz = Math.ceil(level.depth / VISION_CELL);
  return { cell: VISION_CELL, nx, nz, minX: level.minX, minZ: level.minZ, data: new Uint8Array(nx * nz) };
}

// Horizon slopes of one viewer, a (2K+1)^2 square of cells round its own cell: grown on demand, reused.
let slopes = new Float32Array(0);

/**
 * Cell by cell, nearest first, each cell's ray is checked against the highest slope met so far on
 * the way to the cell one step nearer along it (cell centres' ground), so the cost is one ground
 * sample per cell rather than one per step of every ray. Close to visibleTo's exact rays, not the
 * same at the rim of a shadow (a cell's ground is taken at its centre).
 */
export function buildVisionGrid(match, side, out, edge = 0) {
  const { cell, nx, nz, minX, minZ, data } = out;
  if (side !== 0 && side !== 1) { data.fill(255); return out; }
  data.fill(0);
  const level = match.level;
  eachSource(match, side, (sx, sz, r, eye) => {
    const reach = r + edge / 2, K = Math.ceil(reach / cell) + 1, W = 2 * K + 1;
    const vi = Math.floor((sx - minX) / cell), vj = Math.floor((sz - minZ) / cell);
    const ey = level ? sampleHeight(level, sx, sz) + eye : 0;
    if (level && slopes.length < W * W) slopes = new Float32Array(W * W);
    const lit = (i, j, di, dj, d2, dist) => {
      if (d2 > reach * reach || i < 0 || j < 0 || i >= nx || j >= nz) return;
      const v = edge > 0 ? Math.max(0, Math.min(1, (r - dist) / edge + 0.5)) * 255 : d2 <= r * r ? 255 : 0;
      if (v > data[j * nx + i]) data[j * nx + i] = v;
    };
    if (!level) { // no ground: plain circles
      for (let dj = -K; dj <= K; dj++) for (let di = -K; di <= K; di++) {
        const dx = minX + (vi + di + 0.5) * cell - sx, dz = minZ + (vj + dj + 0.5) * cell - sz, d2 = dx * dx + dz * dz;
        lit(vi + di, vj + dj, di, dj, d2, Math.sqrt(d2));
      }
      return;
    }
    slopes[K * W + K] = -Infinity;
    lit(vi, vj, 0, 0, 0, 0);
    for (let k = 1; k <= K; k++) {
      for (let dj = -k; dj <= k; dj++) {
        const step = Math.abs(dj) === k ? 1 : 2 * k;
        for (let di = -k; di <= k; di += step) {
          const dx = minX + (vi + di + 0.5) * cell - sx, dz = minZ + (vj + dj + 0.5) * cell - sz;
          const d2 = dx * dx + dz * dz, dist = Math.sqrt(d2);
          const dd = Math.sqrt(di * di + dj * dj), pi = Math.round(di * (1 - 1 / dd)), pj = Math.round(dj * (1 - 1 / dd));
          const m = slopes[(pj + K) * W + pi + K];
          const g = sampleHeight(level, sx + dx, sz + dz);
          slopes[(dj + K) * W + di + K] = Math.max(m, (g - ey) / dist);
          if ((g + TARGET_H - ey) / dist > m) lit(vi + di, vj + dj, di, dj, d2, dist);
        }
      }
    }
  });
  return out;
}

/**
 * Whether `side` may be told of event `e` (match.events, see protocol.js): events that show where
 * an enemy tank is (shots, hits, misses, tank-bound events) only when that spot is in vision, either
 * end of a shot counting (the muzzle flash, or the shell that lands on something the side sees).
 * Craters, soot, felled pines and destructions only where the side sees (story 14; an own loss always). Side null: everything.
 */
export function eventVisibleTo(match, side, e) {
  if (side !== 0 && side !== 1) return true;
  switch (e.type) {
    case 'shot': return muzzleSeen(match, side, e.id, e.x, e.z) || (e.to ? visibleTo(match, side, e.to.x, e.to.z) : false);
    case 'hit': {
      if (e.unseen?.side === side) return visibleTo(match, side, e.x, e.z); // its missile at a contact struck what it does not see: told as the miss it could have been (combat.js landAtPlace)
      if (e.blindDead?.side === side) return visibleTo(match, side, e.x, e.z, e.blindDead.stealth); // a later shell at a unit it killed that way: as if that unit lived on unseen
      if (e.id >= STRUCTURE_ID && match.structures?.find((k) => k.id === e.id)?.side === side) return true; // its owner always knows (a scaffold or a blind kind sees nothing)
      const t = e.id < STRUCTURE_ID ? match.tanks.find((k) => k.id === e.id) : null; // a hit on a stealthy unit shows only where it would be seen (#167)
      return visibleTo(match, side, e.x, e.z, t && t.side !== side ? stealthOfUnit(t) : 1);
    }
    case 'miss': return visibleTo(match, side, e.x, e.z);
    case 'deploy': { // the Scorpion unfolds or folds (artillery.js): its side, or where the side sees it (a revealed one too)
      if (e.side === side) return true;
      const t = match.tanks.find((k) => k.id === e.id);
      return !!t && seesTank(match, side, t);
    }
    case 'intercept': { // a Mantis rocket arrives (airdefence.js): its side, a side that sees the Mantis, or the point in the air
      if (e.side === side) return true;
      const t = match.tanks.find((k) => k.id === e.id);
      return (!!t && seesTank(match, side, t)) || visibleTo(match, side, e.x, e.z);
    }
    // The Kestrel's drones (issue #263, uav.js): a launch, a landing, a dropped order are news for its own side only; a drone lost or shot down
    // where the side sees the point; a Hare's burst at a drone where either end is seen.
    // The Condor's (issue #375, bomber.js): its launch, a launch that fell through and a loaded drone are its own side's news; a hit on its drone or its fall is told to a side that was shown it then (`seenBy`); its explosion as `seenBy` says.
    case 'launchDropped': case 'bombLoaded': return e.side === side;
    case 'bombBlast': return e.seenBy?.[side] ?? visibleTo(match, side, e.x, e.z);
    case 'droneHit': return e.side === side || (e.seenBy?.[side] ?? visibleTo(match, side, e.x, e.z));
    case 'droneLaunch': case 'droneHome': case 'droneDropped': return e.side === side;
    case 'droneLost': case 'droneDown': return e.side === side || (e.seenBy?.[side] ?? visibleTo(match, side, e.x, e.z)); // a Condor's drone down: as its hits
    case 'droneShot': return e.side === side || visibleTo(match, side, e.x, e.z) || visibleTo(match, side, e.to.x, e.to.z);
    // The Vulture's (issue #437, airstrike.js): that one was sent is its own side's news; the aircraft and its bombs are seen by both, also over the fog.
    case 'strikeSent': return e.side === side;
    case 'strikeHit': case 'strikeDown': case 'strikeBomb': return true;
    case 'contact': return e.side === side; // the Owl's (issue #390, radar.js): what its beam found, for its own side only
    case 'radarSeen': return e.side !== side; // ... and what its beam gives away, for the other side only
    case 'rank': return e.side === side; // issue #169: a rank-up is news for its own side; the enemy sees the rank on a seen unit's tuple
    case 'halted': case 'built': {
      if (e.side === side) return true;
      const t = match.tanks.find((k) => k.id === e.id);
      return t ? visibleTo(match, side, t.x, t.z, stealthOfUnit(t)) : e.side === undefined; // a tank gone since: unknown, hide it unless sideless
    }
    case 'placed': case 'finished': case 'upgrading': case 'upgraded': { // a placed building: its side, or a side that sees it now (story 14: no news from the fog)
      if (e.side === side) return true;
      const s = match.structures?.find((k) => k.id === e.id);
      return !!s && footprintSeen(match, side, s);
    }
    case 'destroyed': case 'exploded': { // story 14: an own loss always, an enemy's only where the side sees
      if (e.side === side) return true;
      const s = e.id >= STRUCTURE_ID ? match.structures?.find((k) => k.id === e.id) : null;
      return s ? footprintSeen(match, side, s) : unitDeathSeen(match, side, e); // a unit where it would be seen (#167; a set-up Viper: its own stealth at its death, combat.js, #262)
    }
    case 'crater': case 'soot': return visibleTo(match, side, e.x, e.z); // made in the fog: the fog memory tells of it once seen
    case 'felled': return visibleTo(match, side, e.x, e.z); // a pine felled in the fog (issue #33) would show where a Bison or its shell is: told once its spot is seen (fog memory)
    case 'lead': return true; // issue #356: who is ahead on the score both sides are told anyway
    default: return true; // queued, ended. A new event type must get its own case above (story 01's 'deploy' has one)
  }
}

/**
 * Whether `side` sees the death of a unit, `e` the 'destroyed' / 'exploded' event or the scorch mark of match.scorch (both carry side, kind, x, z and the
 * non-enumerable `stealth`): its own always, one that had just fired wherever it was (stealth null), else where it would be seen. One rule for the event
 * and for the mark (issue #296), so a page that drew the explosion keeps its scorch mark when it reconnects.
 */
export function unitDeathSeen(match, side, e) {
  if (e.side === side) return true;
  if (e.stealth === null) return true; // it had just fired: seen wherever it was (seesTank's reveal)
  return visibleTo(match, side, e.x, e.z, e.stealth ?? stealthOf(e.kind));
}

/** Is the tank `id` one `side` cannot see? Unknown ids count as hidden. */
function hiddenTank(match, side, id) {
  const t = match.tanks.find((k) => k.id === id);
  return !t || !seesTank(match, side, t);
}

/** `e` as `side` may read it: the same event, or a copy without a hidden shooter's or killer's tank id. */
export function maskEvent(match, side, e) {
  if (side !== 0 && side !== 1) return e;
  if (e.type === 'hit' && e.unseen?.side === side) return e.unseen.as; // a missile at a contact (issue #390)
  if (e.type === 'shot' && e.id >= STRUCTURE_ID) { // a building (a turret, the HQ's launcher): public once this side has seen it
    if (match.structures?.find((k) => k.id === e.id)?.seen[side]) return e;
    const { id, ...rest } = e; return rest;
  }
  // A hidden unit shooter (#167): its shot without id, muzzle, flight, arc and lob, its hit without the shell's way (dx, dz): bearing x flight
  // time x shell speed would give the muzzle away. Only the impact shows.
  if (e.type === 'shot' && shooterHidden(match, side, e.id, e.x, e.z)) { const { id, x, y, z, flight, arc, lob, roof, ...rest } = e; return rest; }
  if (e.type === 'hit' && 'shooter' in e) { // combat.js: a non-enumerable field, so the copy drops it
    const shooter = e.shooter, rest = { ...e };
    const t = isTankId(shooter) ? match.tanks.find((k) => k.id === shooter) : null;
    if (isTankId(shooter) && (!t || !(t.side === side || seesTank(match, side, t)))) { delete rest.dx; delete rest.dz; }
    return rest;
  }
  // A Hare's burst at a drone (issue #263): a hidden Hare's id and muzzle are dropped; a drone shot down names its shooter only when seen.
  if (e.type === 'droneShot' && e.side !== side && hiddenTank(match, side, e.id)) { const { id, x, y, z, ...rest } = e; return rest; }
  if ((e.type === 'droneDown' || e.type === 'droneHit' || e.type === 'strikeHit' || e.type === 'strikeDown') && 'by' in e && e.by < STRUCTURE_ID && hiddenTank(match, side, e.by) && !match.tanks.some((k) => k.id === e.by && k.side === side)) { const { by, ...rest } = e; return rest; }
  if (e.type === 'destroyed' && e.by >= STRUCTURE_ID) { // a building's kill: its id only once seen
    if (match.structures?.find((k) => k.id === e.by)?.seen[side]) return e;
    const { by, ...rest } = e; return rest;
  }
  if (e.type === 'destroyed' && e.bySide === side) return e; // a Condor's blast (#375): its own side, also when the truck is gone
  if (e.type === 'destroyed' && 'by' in e && hiddenTank(match, side, e.by)) { const { by, ...rest } = e; return rest; }
  return e;
}
