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
//               (built, hp, ruin, turret). Seen = centre or a corner (structures.js footprintSeen; an HQ also by any of its halls, issue #385:
//               the health of the base is seen on every part of it); one the side is
//               shown without seeing it (what is left once its HQ fell: structures.js `seen`) is added as it stands then.
//   craters, soot  the marks seen ([{x, z, r}], never taken away); `fresh` the ones revealed since settle()
//               that were made in the fog, as 'crater' / 'soot' events (the visible ones came as their own events).
//   felled      the felled pines seen fall or seen down ([{id, t, dx, dz}] as match.felled, issue #33; a new array when
//               one is added, never taken away): one felled in the fog stands until its spot is seen, then it is added
//               (and in `fresh` as a 'felled' event) with its real start time, so it is drawn down, not falling again.
// settle() after the changes were handed on (a snapshot sent, a frame drawn): `fresh` is kept
// until then, so an extra update (the server's before a full) loses nothing for the next snapshot.
//   tracks      the side's own track log {count, data} (drive.js layout): stamps seen when made, and the ones
//               made in the fog once their spot is seen.
//   scorch      the marks of destroyed units (match.scorch, issue #294, #296) this side knows: those of a death it saw (vision.js unitDeathSeen, the
//               rule of the 'exploded' event: an own loss always) and, later, those whose spot it sees now. Never taken away; a new array
//               each time one is added (so `scorch.length` tells the protocol when to send the list). Not in `fresh`: the list itself is sent. Hidden stamps, craters
// and soot are looked at again every RECHECK_S of match time at most (the server pays for it per side).

import { nearSight, seesTank, unitDeathSeen, visibleTo } from './vision.js';
import { stealthOf, stealthOfUnit, tubesOf } from './rules.js';
import { footprintSeen } from './structures.js';
import { KIND_CODE, STAMP_FLOATS, STAMP_SIDE1, stampCode } from './drive.js';
import { UNIT_KINDS, hasTubes, isBomber } from './kinds.js';

export const RECHECK_S = 0.5;
const BUCKET = 32; // metres: hidden stamps are kept in squares this wide, and a square no viewer comes near is skipped whole

const felledEntry = (f) => ({ id: f.id, t: f.t, dx: f.dx, dz: f.dz });
const KIND_BY_CODE = []; for (const [k, c] of Object.entries(KIND_CODE)) KIND_BY_CODE[c] = k; // a stamp's stampCode -> its kind

export function createFogMemory(side) {
  const tanks = new Map(); // enemy id -> its last seen copy
  const seenNow = new Set();
  const ghosts = [];
  const structs = new Map(); // enemy building id -> its last seen copy
  const structList = [];
  const liveIds = new Set();
  const craters = [], soot = [], fresh = [];
  const hiddenCraters = [], hiddenSoot = [];
  let scorch = []; const hiddenScorch = []; let scorchAt = 0;
  let felled = []; const hiddenFelled = []; let felledAt = 0, propById = null; // felled pines (issue #33)
  const hiddenStamps = new Map(); // square key -> {x, z (its centre), list: stamp numbers}
  const tracks = { count: 0, data: new Float32Array(STAMP_FLOATS * 1024) };
  let craterAt = 0, sootAt = 0, stampAt = 0, recheckAt = -Infinity;

  // A unit this side killed at a radar contact without seeing it (issue #390, combat.js landAtPlace): its mark waits for the next turn of the beam and has a size that tells no kind.
  const blindTo = (c) => c.blind?.side === side;
  const markOf = (c) => ({ x: c.x, z: c.z, r: blindTo(c) ? c.blind.r : c.r });

  function addStamp(src, i) {
    if ((tracks.count + 1) * STAMP_FLOATS > tracks.data.length) {
      const grown = new Float32Array(tracks.data.length * 2);
      grown.set(tracks.data);
      tracks.data = grown;
    }
    tracks.data.set(src.subarray(i * STAMP_FLOATS, (i + 1) * STAMP_FLOATS), tracks.count * STAMP_FLOATS);
    tracks.count++;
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

  function update(match) {
    // Units: a copy of every enemy seen now; the others stay frozen until their spot is seen.
    seenNow.clear();
    for (const t of match.tanks) {
      if (t.side === side || t.hp <= 0 || !seesTank(match, side, t)) continue; // a revealed Scorpion (story 01) too
      seenNow.add(t.id);
      const g = tanks.get(t.id) ?? { memory: true };
      g.id = t.id; g.side = t.side; g.kind = t.kind; g.serial = t.serial ?? 0; g.x = t.x; g.z = t.z; g.heading = t.heading; g.turret = t.turret; g.hp = t.hp; g.mud = t.mud;
      g.exit = t.exit ? { ...t.exit } : null; g.deploy = t.deploy ?? 0; g.unfold = t.unfold ?? 0;
      if (isBomber(t.kind)) g.aboard = t.aboard; // a Condor: loaded or empty as last seen (#375)
      if (hasTubes(t.kind)) g.aboard = tubesOf(t); // a Fox: its launcher full or empty as last seen (#429)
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
    // Craters, soot, track stamps.
    craterAt = newMarks(match.craters, craterAt, craters, hiddenCraters, match);
    sootAt = newMarks(match.soot ?? [], sootAt, soot, hiddenSoot, match);
    if (scorchAt < (match.scorch ?? []).length) { // a death seen as the 'exploded' event is (unitDeathSeen); the rest wait for their spot to be seen
      const seen = [];
      for (; scorchAt < (match.scorch ?? []).length; scorchAt++) {
        const c = match.scorch[scorchAt];
        if (unitDeathSeen(match, side, c)) seen.push(markOf(c)); else hiddenScorch.push(c);
      }
      if (seen.length) scorch = [...scorch, ...seen];
    }
    const src = match.tracks;
    // Issue #167: an enemy stamp is seen where its maker would have been seen, at its kind's stealth (an own one at the plain radius).
    const stampSeen = (o) => {
      const flags = src.data[o + 4] | 0;
      return visibleTo(match, side, src.data[o], src.data[o + 1], ((flags & STAMP_SIDE1) ? 1 : 0) === side ? 1 : stealthOf(KIND_BY_CODE[stampCode(flags)]));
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
      if (hiddenScorch.length) {
        let k = 0; const seen = [];
        for (const c of hiddenScorch) {
          if (blindTo(c) && match.time < c.blind.until || !visibleTo(match, side, c.x, c.z)) { hiddenScorch[k++] = c; continue; }
          seen.push(markOf(c));
        }
        hiddenScorch.length = k;
        if (seen.length) scorch = [...scorch, ...seen];
      }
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
    settle() { fresh.length = 0; },
    get ghosts() { return ghosts; },
    get structures() { return structList; },
    get fresh() { return fresh; },
    get felled() { return felled; },
    get scorch() { return scorch; },
  };
}
