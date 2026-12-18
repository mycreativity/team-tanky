// Fog memory (story 14): the last-known snapshot one side has of everything it does not own, frozen under
// the fog and replaced only when the side sees that spot again. Pure JavaScript, no DOM. The sim never
// imports or reads it: it keeps copies and never writes to the match, so the sim stays deterministic.
// The server keeps one per side (server/lobby.js, sent through protocol.js, so a reconnect gets it back);
// the sandbox keeps one for the page's side (main.js).
//
// createFogMemory(side), then update(match) once per snapshot (the server) or drawn frame (the sandbox):
//   ghosts      the enemy units last seen and not seen now, frozen copies ({..., memory: true}). One goes
//               when its spot is seen and it is not (vision.js visibleTo).
//   structures  the enemy buildings last seen (a copy each, `memory` true while not seen now): state frozen
//               (built, hp, ruin, level, upgrade, turret). Seen = centre or a corner (structures.js footprintSeen); one the side is
//               shown without seeing it (what is left once its HQ fell: structures.js `seen`) is added as it stands then.
//   cables      the enemy's pieces of cable last seen (issue #234), as runs (power.js runsOf; `a` and `b` null: what they join is not told), each piece a
//               copy with its health and whether current ran through it then. A new array when anything in it changed. Never sent while never seen.
//   wrecks      every wreck and scrap pile as last seen; a gone or moved one changes once its spot is seen.
//               An own unit's wreck is known where it fell. `wrecksChanged`: the list should be sent again (since
//               settle(): one added or gone at once, moves at most every WRECK_MOVE_S).
//   craters, soot  the marks seen ([{x, z, r}], never taken away); `fresh` the ones revealed since settle()
//               that were made in the fog, as 'crater' / 'soot' events (the visible ones came as their own events).
//   felled      the felled pines seen fall or seen down ([{id, t, dx, dz}] as match.felled, issue #33; a new array when
//               one is added, never taken away): one felled in the fog stands until its spot is seen, then it is added
//               (and in `fresh` as a 'felled' event) with its real start time, so it is drawn down, not falling again.
// settle() after the changes were handed on (a snapshot sent, a frame drawn): `fresh` and `wrecksChanged` are kept
// until then, so an extra update (the server's before a full) loses nothing for the next snapshot.
//   tracks      the side's own track log {count, data} (drive.js layout): stamps seen when made, and the ones
//               made in the fog once their spot is seen.
// Known at the start: the level's scrap (side null wrecks). Hidden stamps, craters
// and soot are looked at again every RECHECK_S of match time at most (the server pays for it per side).

import { nearSight, seesTank, visibleTo } from './vision.js';
import { stealthOf, stealthOfUnit } from './rules.js';
import { footprintSeen } from './structures.js';
import { KIND_CODE, STAMP_FLOATS, STAMP_SIDE1 } from './drive.js';
import { UNIT_KINDS } from './kinds.js';
import { pieceSeen, runsOf } from './power.js';

export const RECHECK_S = 0.5;
export const WRECK_MOVE_S = 1; // seconds of match time between two wreck lists sent for moves alone (a shove moves a pile every 0.25 s; the page's own 'wreckMoved' events move the seen ones meanwhile)
const BUCKET = 32; // metres: hidden stamps are kept in squares this wide, and a square no viewer comes near is skipped whole

const felledEntry = (f) => ({ id: f.id, t: f.t, dx: f.dx, dz: f.dz });
const KIND_BY_CODE = []; for (const [k, c] of Object.entries(KIND_CODE)) KIND_BY_CODE[c] = k; // a stamp's flags & 15 -> its kind

export function createFogMemory(side) {
  const tanks = new Map(); // enemy id -> its last seen copy
  const seenNow = new Set();
  const ghosts = [];
  const structs = new Map(); // enemy building id -> its last seen copy
  const structList = [];
  const pieces = new Map(); // enemy cable -> Map(k -> its last seen piece)
  let cables = [], cablesAt = -Infinity, cablePower = null; // `cablePower`: the match's power when last looked (power.js: a new object whenever a cable or its current changed)
  const wrecks = new Map(); // id -> copy
  const wreckList = [];
  const met = new Set(); // wreck ids ever in match.wrecks (an own wreck is learnt once, where it fell)
  const liveIds = new Set();
  const liveWrecks = new Map(); // id -> the match's wreck, this update
  const craters = [], soot = [], fresh = [];
  const hiddenCraters = [], hiddenSoot = [];
  let felled = []; const hiddenFelled = []; let felledAt = 0, propById = null; // felled pines (issue #33)
  const hiddenStamps = new Map(); // square key -> {x, z (its centre), list: stamp numbers}
  const tracks = { count: 0, data: new Float32Array(STAMP_FLOATS * 1024) };
  let craterAt = 0, sootAt = 0, stampAt = 0, recheckAt = -Infinity, started = false, wrecksChanged = false, listDirty = false, movePending = false, moveSentAt = -Infinity;

  function addStamp(src, i) {
    if ((tracks.count + 1) * STAMP_FLOATS > tracks.data.length) {
      const grown = new Float32Array(tracks.data.length * 2);
      grown.set(tracks.data);
      tracks.data = grown;
    }
    tracks.data.set(src.subarray(i * STAMP_FLOATS, (i + 1) * STAMP_FLOATS), tracks.count * STAMP_FLOATS);
    tracks.count++;
  }

  function learnWreck(w) {
    const k = wrecks.get(w.id);
    if (k && k.x === w.x && k.z === w.z && k.heading === w.heading && k.turret === w.turret) return;
    wrecks.set(w.id, { id: w.id, side: w.side, kind: w.kind, x: w.x, z: w.z, heading: w.heading, turret: w.turret });
    listDirty = true;
    if (k) movePending = true; else wrecksChanged = true;
  }

  /** The marks of `list` from `at` on: seen ones known (their event told the page), the rest hidden. */
  function newMarks(list, at, known, hidden, match) {
    for (; at < list.length; at++) {
      const c = list[at];
      if (visibleTo(match, side, c.x, c.z)) known.push({ x: c.x, z: c.z, r: c.r });
      else hidden.push(c);
    }
    return at;
  }

  function revealMarks(hidden, known, type, match) {
    let k = 0;
    for (const c of hidden) {
      if (!visibleTo(match, side, c.x, c.z)) { hidden[k++] = c; continue; }
      known.push({ x: c.x, z: c.z, r: c.r });
      fresh.push({ type, x: c.x, z: c.z, r: c.r });
    }
    hidden.length = k;
  }

  /** The enemy's cables: the pieces seen now as they are, the others as they were. */
  function learnCables(match) {
    let dirty = false;
    for (const c of match.cables ?? []) {
      if (c.side === side) continue;
      let known = pieces.get(c);
      for (const p of c.pieces) {
        const was = known?.get(p.k);
        if (was && was.live === p.live && (was.hp > 0) === (p.hp > 0)) continue;
        if (!pieceSeen(match, side, p)) continue;
        if (!known) pieces.set(c, known = new Map());
        known.set(p.k, { ...p, seen: null });
        dirty = true;
      }
    }
    if (dirty) cables = [...pieces].flatMap(([c, known]) => runsOf({ ...c, a: null, b: null }, [...known.values()].sort((a, b) => a.k - b.k)));
  }

  function update(match) {
    if (!started) {
      started = true;
      for (const w of match.wrecks) if (w.side === null) learnWreck(w);
      wrecksChanged = true;
    }
    // Units: a copy of every enemy seen now; the others stay frozen until their spot is seen.
    seenNow.clear();
    for (const t of match.tanks) {
      if (t.side === side || t.hp <= 0 || !seesTank(match, side, t)) continue; // a revealed Scorpion (story 01) too
      seenNow.add(t.id);
      const g = tanks.get(t.id) ?? { memory: true };
      g.id = t.id; g.side = t.side; g.kind = t.kind; g.serial = t.serial ?? 0; g.x = t.x; g.z = t.z; g.heading = t.heading; g.turret = t.turret; g.hp = t.hp; g.mud = t.mud;
      g.tow = t.tow ? { id: t.tow.id, side: t.tow.side, kind: t.tow.kind, x: t.tow.x, z: t.tow.z, heading: t.tow.heading, lift: t.tow.lift ?? 1, turret: t.tow.turret ?? t.tow.heading } : null;
      g.auto = !!t.auto; g.exit = t.exit ? { ...t.exit } : null; g.repair = null; g.deploy = t.deploy ?? 0; g.unfold = t.unfold ?? 0;
      tanks.set(t.id, g);
    }
    ghosts.length = 0;
    for (const [id, g] of tanks) {
      if (seenNow.has(id)) continue;
      if (visibleTo(match, side, g.x, g.z, stealthOfUnit(g))) { tanks.delete(id); continue; } // its spot is seen (as close as its kind's stealth lets a viewer see it, #167) and it is not there
      ghosts.push(g);
    }
    // Buildings.
    structList.length = 0;
    liveIds.clear();
    for (const s of match.structures ?? []) {
      if (s.side === side) continue;
      liveIds.add(s.id);
      if (footprintSeen(match, side, s)) structs.set(s.id, { ...s, build: null, seen: null, memory: false });
      else if (structs.has(s.id)) structs.get(s.id).memory = true;
      else if (s.seen[side] && !s.ruin) structs.set(s.id, { ...s, build: null, seen: null, memory: true });
    }
    for (const [id, c] of structs) {
      if (!liveIds.has(id) && footprintSeen(match, side, c)) { structs.delete(id); continue; } // gone, and its spot is seen
      structList.push(c);
    }
    if (match.time >= cablesAt || match.power !== cablePower) { cablesAt = match.time + RECHECK_S; cablePower = match.power; learnCables(match); }
    // Wrecks and scrap.
    liveWrecks.clear();
    for (const w of match.wrecks) {
      liveWrecks.set(w.id, w);
      if (!met.has(w.id)) { met.add(w.id); if (w.side === side) { learnWreck(w); continue; } }
      if (visibleTo(match, side, w.x, w.z)) learnWreck(w);
    }
    for (const [id, k] of wrecks) {
      const w = liveWrecks.get(id);
      if ((!w || w.x !== k.x || w.z !== k.z) && visibleTo(match, side, k.x, k.z)) { wrecks.delete(id); wrecksChanged = listDirty = true; } // gone, or shoved off into the fog: not at its seen spot
    }
    if (movePending && match.time - moveSentAt >= WRECK_MOVE_S) wrecksChanged = true;
    if (wrecksChanged) { movePending = false; moveSentAt = match.time; }
    if (listDirty) { listDirty = false; wreckList.length = 0; for (const k of wrecks.values()) wreckList.push(k); }
    // Craters, soot, track stamps.
    craterAt = newMarks(match.craters, craterAt, craters, hiddenCraters, match);
    sootAt = newMarks(match.soot ?? [], sootAt, soot, hiddenSoot, match);
    const src = match.tracks;
    // Issue #167: an enemy stamp is seen where its maker would have been seen, at its kind's stealth (an own one at the plain radius).
    const stampSeen = (o) => {
      const flags = src.data[o + 4] | 0;
      return visibleTo(match, side, src.data[o], src.data[o + 1], ((flags & STAMP_SIDE1) ? 1 : 0) === side ? 1 : stealthOf(KIND_BY_CODE[flags & 15]));
    };
    for (; stampAt < src.count; stampAt++) {
      const o = stampAt * STAMP_FLOATS;
      if (stampSeen(o)) addStamp(src.data, stampAt);
      else {
        const i = Math.floor(src.data[o] / BUCKET), j = Math.floor(src.data[o + 1] / BUCKET), key = i * 65536 + j;
        let b = hiddenStamps.get(key);
        if (!b) { b = { x: (i + 0.5) * BUCKET, z: (j + 0.5) * BUCKET, list: [] }; hiddenStamps.set(key, b); }
        b.list.push(stampAt);
      }
    }
    // Felled pines: at their prop's spot.
    const all = match.felled ?? [];
    if (felledAt < all.length) {
      propById ??= new Map(match.level.props.map((p) => [p.id, p]));
      const seen = [];
      for (; felledAt < all.length; felledAt++) {
        const f = all[felledAt], p = propById.get(f.id);
        if (!p) continue;
        const k = { id: f.id, t: f.t, dx: f.dx, dz: f.dz, x: p.x, z: p.z };
        if (visibleTo(match, side, p.x, p.z)) seen.push(k); else hiddenFelled.push(k);
      }
      if (seen.length) felled = [...felled, ...seen.map(felledEntry)];
    }
    if (match.time >= recheckAt) {
      recheckAt = match.time + RECHECK_S;
      if (hiddenFelled.length) {
        let k = 0; const seen = [];
        for (const f of hiddenFelled) {
          if (!visibleTo(match, side, f.x, f.z)) { hiddenFelled[k++] = f; continue; }
          seen.push(felledEntry(f));
          fresh.push({ type: 'felled', id: f.id, t: f.t, dx: f.dx, dz: f.dz, x: f.x, z: f.z });
        }
        hiddenFelled.length = k;
        if (seen.length) felled = [...felled, ...seen];
      }
      revealMarks(hiddenCraters, craters, 'crater', match);
      revealMarks(hiddenSoot, soot, 'soot', match);
      let reach = 1; for (const k of UNIT_KINDS) reach = Math.max(reach, stealthOf(k)); // the bucket pre-check at the widest stealth (above 1: seen further)
      for (const [key, b] of hiddenStamps) {
        if (!nearSight(match, side, b.x, b.z, BUCKET * 0.71, reach)) continue;
        let k = 0;
        for (const i of b.list) {
          if (stampSeen(i * STAMP_FLOATS)) addStamp(src.data, i);
          else b.list[k++] = i;
        }
        b.list.length = k;
        if (!k) hiddenStamps.delete(key);
      }
    }
  }

  return {
    side, craters, soot, tracks, update,
    settle() { fresh.length = 0; wrecksChanged = false; },
    get ghosts() { return ghosts; },
    get structures() { return structList; },
    get cables() { return cables; },
    get wrecks() { return wreckList; },
    get wrecksChanged() { return wrecksChanged; },
    get fresh() { return fresh; },
    get felled() { return felled; },
  };
}
