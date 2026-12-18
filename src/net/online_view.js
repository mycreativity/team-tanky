// The online page's picture of the match, from the server's messages (src/net/protocol.js
// 'full' and 'snap'): the same plain data the sandbox reads from its own match, so the tank,
// wear and combat views and the match HUD draw both alike. Pure: no DOM, no Three.js.
//
// frame(now) gives, at the interpolation buffer's render time (src/net/interp.js, 100 ms behind
// the newest snapshot):
//   units     the live tanks, interpolated ({id, side, kind, x, z, heading, turret, hp, mud,
//             speed, prev*}); the player's own carry `path`, `dest`, `target` and `sight` from
//             the newest snapshot's routes
//   t         render time in match seconds (what the match HUD's clock and the shells read);
//             once there is a result, never past the newest snapshot's time: the server stops
//             sending at the end, and the clock must stop with it instead of running on while
//             the smoke is drawn (during play a late snapshot must not hold the shells)
//   time      seconds left on the duel clock (the newest snapshot's), null in a sandbox
//   money     [side 0, side 1] each side's money, the newest snapshot's ([0, 0] before one)
//   rate      [side 0, side 1] the money each side earns a second, the newest snapshot's
//   build     the own side's build queues {hq, workshop, tankWorks} (protocol.js), the newest snapshot's, or null before one
//   shells    the shells in flight at render time ({id, from, to, t0, flight}); a shell is
//             kept until render time passes its landing, even after the server dropped it
//   wrecks    [{id, side, kind, x, z, heading, turret}] (a destroyed tank's turret is its last
//             drawn one: the 'destroyed' event does not carry it); a snapshot's `wrecks` list (the
//             server's fog memory, story 14: sent when the side's known wrecks changed) replaces it when due; a pushed one
//             (#257) also carries sx, sz for a moment: where it is drawn while it slides to x, z
//   ghosts    the remembered enemy units under the fog (story 14: frozen, `memory` true), the due
//             snapshot's, without any id that is among `units` (draw them, never tap or count them)
//   craters   [{x, z, r}] in the order they were made (a full state's, then the events')
//   soot      [{x, z, r}] the permanent soot marks, likewise
//   felled    [{id, t, dx, dz}] the pines felled by tanks, chains and shells (issue #33; protocol.js `felled`), from the full
//             state and the due 'felled' events; a new array whenever one is added
//   structures  the buildings this side knows of (protocol.js decodeStructure: with `powered`, a Plant `feeds`), `built` and `hp` eased
//   cables    the runs of cable it knows of (protocol.js decodeCable; issue #234), the newest message's: a new array when anything in it changed
//   blackouts the Bats' rings (protocol.js decodeBlackout; issue #264), the newest message's: both sides' rings; an unseen Bat's id is 0
//   result    null | {winner, reason}
//   stats     the match statistics ([side 0, side 1] of {destroyed, lost, shots, hits, bought},
//             src/net/protocol.js) from the last full state or the 'ended' event; null without
//   events    the match events that became due this frame (their snapshot's time passed),
//             without the effects (shot, hit, miss, destroyed) of snapshots more than
//             STALE_EFFECTS (0.5 s) behind render time: after the page was hidden while
//             snapshots kept coming (an app switch, a background tab), the first frame back
//             jumps to the newest snapshot and must not set off every shot it missed at once.
//             Their wrecks, craters, result and stamps are applied all the same.
//   tracks    {count, data}: the track log up to the stamps that are due, for
//             wear_map.stampNew / restampAll (the stamps of a snapshot appear when its time is
//             drawn, so a track never runs ahead of its tank)
//   rebuild   true on the first frame after a full state: draw the wear map again from
//             `tracks` and `craters` (restampAll), and set the wrecks again
//   restamp   with rebuild: false when every full state since the last frame only added to the track log
//             this view kept (issue #114: a reconnect or a backed-up connection, stamps.from > 0), so the
//             wear map needs only the new stamps (stampNew); true otherwise
//   newMatch  true with rebuild when that full state began a new match (rematch): its time or
//             stamp count went back, or it has no result where this view had one; clear the
//             wear map first
//   side      the player's side from the last full state (null before one)
// Events, wrecks, craters and stamps are applied when their snapshot's time is drawn, so a wreck
// replaces its tank the moment the tank vanishes, not 100 ms before. While no frames are drawn,
// at most MAX_PENDING snapshots wait; older ones are applied as they are pushed out (their
// events are not handed out), so a page hidden for an hour does not hoard every snapshot.

import { isBuildingId } from '../sim/structures.js';
import { createSnapshotBuffer, INTERP_DELAY } from './interp.js';
import { decodeFull, decodeSnap } from './protocol.js';
import { STAMP_FLOATS } from '../sim/drive.js';

export const STALE_EFFECTS = 0.5; // seconds behind render time after which a snapshot's effects are dropped
export const MAX_PENDING = 60; // snapshots (about 4 s) waiting for a frame at most
const STRUCTURE_EASE = 0.15; // seconds: a building's drawn build progress and hit points follow the snapshots'
const SLIDE = 0.28; // seconds a pushed wreck is drawn sliding to a new place: the 'wreckMoved' events come every 0.25 s (salvage.js PUSH_EVERY)
const SLIDE_MAX = 4; // metres: further than a push goes in that time, so it is drawn there at once
const EFFECTS = new Set(['shot', 'hit', 'miss', 'destroyed', 'wreckMoved']);

/**
 * A growable track log {count, data: Float32Array} in the sim's layout (STAMP_FLOATS numbers
 * per stamp), filled from the protocol's {from, stride, data}.
 */
export function createTrackLog(stride = STAMP_FLOATS) {
  const log = {
    count: 0,
    data: new Float32Array(stride * 1024),
    /** Empties the log and fills it with `stamps` (a full state's, from 0). */
    reset(stamps) {
      log.count = 0;
      if (stamps) log.append(stamps);
    },
    /**
     * Appends the stamps of `stamps` the log does not have yet (an overlap is skipped). Returns
     * false and changes nothing for a wrong stride or a gap (stamps missing before `from`).
     */
    append(stamps) {
      if (!stamps || stamps.stride !== stride || !Array.isArray(stamps.data)) return false;
      const from = stamps.from ?? 0;
      if (from > log.count) return false;
      const n = Math.floor(stamps.data.length / stride);
      const skip = log.count - from;
      if (n <= skip) return true;
      const need = (from + n) * stride;
      if (need > log.data.length) {
        const grown = new Float32Array(Math.max(need, log.data.length * 2));
        grown.set(log.data.subarray(0, log.count * stride));
        log.data = grown;
      }
      log.data.set(stamps.data.slice(skip * stride, n * stride), log.count * stride);
      log.count = from + n;
      return true;
    },
  };
  return log;
}

/**
 * @param {{delay?: number}} [opts]
 * @returns {{applyFull(msg, arrival): {newMatch: boolean}, applySnap(msg, arrival): void,
 *   clear(): void, frame(now): object, readonly log: object, readonly hasMatch: boolean}}
 */
export function createOnlineView({ delay = INTERP_DELAY } = {}) {
  const buffer = createSnapshotBuffer({ delay });
  const log = createTrackLog();
  const due = { count: 0, data: log.data }; // the log up to the due stamps (what frame() hands out)
  let pending = []; // {t, events, stampEnd} per snapshot, oldest first, not yet drawn
  let shells = new Map(); // id -> shell
  let wrecks = [];
  let craters = [];
  let soot = [];
  let felled = []; // [{id, t, dx, dz}] the pines felled so far (issue #33): from the full state and the 'felled' events
  let ghosts = []; // the remembered enemy units (story 14), the due snapshot's
  const ghostsShown = []; // ghosts without the live units' ids, reused every frame
  const viewOut = { units: null, t: 0.5, time: null, money: null, rate: null, build: null, shells: null, wrecks: null, ghosts: null, craters: null, soot: null, felled: null, structures: null, cables: null, planned: null, result: null, stats: null, events: null, tracks: null, rebuild: false, restamp: false, newMatch: false, side: null, drones: null }; // frame()'s result, reused (read it within the frame)
  const flyingOut = []; // the shells in flight, reused every frame
  // The Kestrels' drones in the air (issue #263): a buffer of their own, interpolated as the tanks are (a drone as a tank: its height in `hp`,
  // diving in `mud`), and handed out as {x, y, z, heading, side, dive} in `drones`, reused every frame.
  const droneBuffer = createSnapshotBuffer({ pooled: false });
  const dronesOut = [], dronePool = [];
  const asTank = (d) => ({ id: d.id, side: d.side, kind: 'drone', x: d.x, z: d.z, heading: d.heading, turret: d.heading, hp: d.y, mud: d.dive ? 1 : 0 });
  const pushDrones = (s, arrival) => droneBuffer.push({ t: s.t, tanks: (s.drones ?? []).map(asTank) }, arrival);
  let structures = []; // the placed buildings this side knows of (protocol.js), the newest message's; `built` and `hp` eased (easeStructures)
  let cables = []; // the cables this side knows of (protocol.js), the newest message's
  let blackouts = []; // the Bats' rings (protocol.js decodeBlackout, issue #264), the newest message's
  const slides = new Map(); // wreck id -> {x, z: its place, fx, fz: where it was drawn when that changed, t0: when} (slideWrecks)
  const eased = new Map(); // id -> {built, hp} as last drawn, the message `src` it was made from and its drawn copy `o`
  const easedOut = []; // easeStructures' result, reused
  const easedAt = new Float64Array(1).fill(NaN); // when the buildings were last eased (NaN: not yet); an array so that writing it boxes no number
  let routes = {};
  let money = [0, 0];
  let rate = [0, 0];
  let planned = []; // the own ordered, not yet begun buildings [kind, x, z, dir, from] (protocol.js `planned`), the newest message's
  let build = null; // the own side's build queues (protocol.js), the newest snapshot's
  let time = null;
  let lastT = null; // the newest match time received
  let result = null;
  let stats = null;
  let side = null;
  let rebuild = false;
  let restamp = false; // a full state replaced the track log since the last frame
  let newMatch = false;
  let hasMatch = false;
  let matchId = null; // the last full state's `match` and `stamps.log`: what the track log holds (the cursor)
  let logId = null;
  const lastTurret = new Map(); // id -> {turret}: the angle the tank was last drawn with (a wreck's turret). Its own record, not the unit (units are pooled and rewritten every frame, interp.js); the record is rewritten in place, so no number is boxed per frame

  function clear() {
    buffer.reset();
    droneBuffer.reset();
    log.reset();
    due.count = 0;
    pending = [];
    shells = new Map();
    wrecks = []; slides.clear();
    craters = [];
    soot = [];
    felled = [];
    ghosts = [];
    structures = [];
    cables = [];
    blackouts = [];
    eased.clear(); easedAt[0] = NaN;
    routes = {};
    money = [0, 0];
    rate = [0, 0];
    build = null;
    planned = [];
    time = null;
    lastT = null;
    result = null;
    stats = null;
    lastTurret.clear();
    hasMatch = false;
    matchId = null; logId = null;
    rebuild = true;
    restamp = true;
    newMatch = true;
  }

  /** Applies a due snapshot's events and stamps; its events go to `out` (effects only when `effects`). */
  function release(p, out, effects) {
    for (const e of p.events) {
      applyEvent(e);
      if (out && (effects || !EFFECTS.has(e.type))) out.push(e);
    }
    if (p.wrecks) wrecks = p.wrecks.map((w) => ({ ...w })); // copies: a wreckMoved event moves them
    if (p.ghosts) ghosts = p.ghosts;
    due.count = Math.max(due.count, p.stampEnd);
  }

  function applyEvent(e) {
    if (e.type === 'destroyed') {
      if (isBuildingId(e.id)) return; // a building's ruin comes with the structures list
      if (wrecks.some((w) => w.id === e.id)) return;
      const last = lastTurret.get(e.id);
      wrecks.push({ id: e.id, side: e.side, kind: e.kind, x: e.x, z: e.z, heading: e.heading, turret: last ? last.turret : e.heading });
    } else if (e.type === 'towed') {
      const i = wrecks.findIndex((w) => w.id === e.wreck); // picked up: drawn behind its salvage tank now
      if (i >= 0) wrecks.splice(i, 1);
      slides.delete(e.wreck);
    } else if (e.type === 'intercept') { // a Mantis rocket arrived (issue #246): it is gone, and so is the shell it destroyed
      shells.delete(e.rocket);
      if (e.hit) shells.delete(e.shell);
    } else if (e.type === 'wreckMoved') {
      const w = wrecks.find((k) => k.id === e.wreck); // pushed aside (salvage.js, push.js)
      if (w) { w.x = e.x; w.z = e.z; }
    } else if (e.type === 'dropped') {
      if (wrecks.some((w) => w.id === e.wreck)) return;
      wrecks.push({ id: e.wreck, side: e.wreckSide, kind: e.kind, x: e.x, z: e.z, heading: e.heading, turret: e.turret });
    } else if (e.type === 'crater') {
      craters.push({ x: e.x, z: e.z, r: e.r });
    } else if (e.type === 'soot') {
      soot.push({ x: e.x, z: e.z, r: e.r });
    } else if (e.type === 'felled') {
      if (!felled.some((f) => f.id === e.id)) felled = [...felled, { id: e.id, t: e.t, dx: e.dx, dz: e.dz }]; // a new list: the view sees the change
    } else if (e.type === 'ended') {
      result = { winner: e.winner ?? null, reason: e.reason };
      if (e.stats) stats = e.stats;
    }
  }

  /** The wrecks, a pushed one with `sx`, `sz`: where to draw it on its way to its place (x, z) (issue #257). */
  function slideWrecks(now) {
    for (let i = 0; i < wrecks.length; i++) {
      const w = wrecks[i];
      let r = slides.get(w.id);
      if (!r) { slides.set(w.id, { x: w.x, z: w.z, fx: w.x, fz: w.z, t0: -1 }); continue; }
      if (r.x !== w.x || r.z !== w.z) { // from where it is drawn now
        const k = r.t0 < 0 ? 1 : Math.min(1, Math.max(0, (now - r.t0) / SLIDE));
        r.fx += (r.x - r.fx) * k; r.fz += (r.z - r.fz) * k;
        r.x = w.x; r.z = w.z; r.t0 = Math.hypot(w.x - r.fx, w.z - r.fz) > SLIDE_MAX ? -1 : now;
      }
      if (r.t0 >= 0) {
        const k = Math.max(0, (now - r.t0) / SLIDE);
        if (k < 1) { w.sx = r.fx + (r.x - r.fx) * k; w.sz = r.fz + (r.z - r.fz) * k; continue; }
        r.t0 = -1;
      }
      r.fx = r.x; r.fz = r.z;
      if (w.sx !== undefined) { w.sx = w.x; w.sz = w.z; }
    }
    return wrecks;
  }

  /** The buildings with `built` and `hp` moved towards the newest message's by STRUCTURE_EASE s (a snapshot comes 4 times a second); a ruin snaps. */
  function easeStructures(list, now) {
    const k = Number.isNaN(easedAt[0]) ? 1 : 1 - Math.exp(-Math.max(0, now - easedAt[0]) / STRUCTURE_EASE);
    easedAt[0] = now;
    const out = easedOut;
    out.length = 0;
    for (const s of list) {
      let e = eased.get(s.id);
      if (!e) { e = { built: s.built, hp: s.hp, src: null, o: null }; eased.set(s.id, e); }
      else if (s.ruin) { e.built = s.built; e.hp = s.hp; }
      else { e.built += (s.built - e.built) * k; e.hp += (s.hp - e.hp) * k; }
      const built = s.built >= 1 ? 1 : Math.min(e.built, s.built);
      // One drawn object per building while the message it came from stays the newest: only `built` and `hp` move (issue #118).
      if (e.src !== s) { e.src = s; e.o = { ...s, built, hp: e.hp }; }
      else { e.o.built = built; e.o.hp = e.hp; }
      out.push(e.o);
    }
    if (eased.size > list.length) { const ids = new Set(list.map((s) => s.id)); for (const id of eased.keys()) if (!ids.has(id)) eased.delete(id); }
    return out;
  }

  return {
    get log() { return log; },
    get hasMatch() { return hasMatch; },
    /**
     * The track stamps this view holds, for the hello of a reconnect (protocol.js `resume`): {match, log, count}, or null
     * (no match, or its full state named no match or log).
     */
    get cursor() { return hasMatch && matchId !== null && logId !== null ? { match: matchId, log: logId, count: log.count } : null; },

    /**
     * A full state arrived at `arrival` seconds. Returns {newMatch}: it began a new match. One whose stamps start after 0
     * (issue #114) adds to the log this view kept. When they do not follow on from it (another match or log, or stamps missing
     * in between) nothing is applied and {newMatch: false, lost: true} is returned: the view has no cursor any more, so the
     * caller reconnects and is sent every stamp.
     */
    applyFull(msg, arrival) {
      const from = msg.stamps?.from ?? 0;
      const kept = from > 0;
      if (kept && !(hasMatch && matchId !== null && msg.match === matchId && msg.stamps.log === logId && from <= log.count && msg.stamps.stride === STAMP_FLOATS)) {
        matchId = null; logId = null;
        return { newMatch: false, lost: true };
      }
      const f = decodeFull(msg);
      // A new match: time or stamps went back, or the result went away (a result is never undone
      // within a match; a reconnect into a rematch that began while this page was away can have a
      // later time and more stamps than the match it last saw).
      const fresh = !hasMatch || lastT === null || f.t < lastT
        || from + (msg.stamps?.data?.length ?? 0) / STAMP_FLOATS < log.count
        || (result !== null && !f.result);
      buffer.reset();
      buffer.push(f, arrival);
      droneBuffer.reset();
      pushDrones(f, arrival);
      if (kept) log.append(msg.stamps); else { log.reset(msg.stamps); restamp = true; }
      matchId = typeof msg.match === 'string' ? msg.match : null;
      logId = typeof msg.stamps?.log === 'string' ? msg.stamps.log : null;
      due.count = log.count;
      pending = [];
      shells = new Map(f.shells.map((s) => [s.id, s]));
      wrecks = f.wrecks.map((w) => ({ ...w })); slides.clear();
      craters = f.craters.map((c) => ({ ...c }));
      soot = f.soot.map((c) => ({ ...c }));
      felled = f.felled;
      ghosts = f.ghosts;
      structures = f.structures;
      cables = f.cables;
      blackouts = f.blackouts ?? [];
      routes = { ...f.routes };
      money = f.money ?? money;
      rate = f.rate ?? rate;
      build = f.build ?? null;
      planned = f.planned ?? [];
      time = f.time ?? null;
      lastT = f.t;
      result = f.result ?? null;
      stats = f.stats ?? null;
      side = f.side ?? side;
      if (fresh) lastTurret.clear();
      hasMatch = true;
      rebuild = true;
      newMatch = newMatch || fresh;
      return { newMatch: fresh };
    },

    /** A snapshot arrived at `arrival` seconds. Ignored before the first full state. */
    applySnap(msg, arrival) {
      if (!hasMatch) return;
      const s = decodeSnap(msg);
      if (!buffer.push(s, arrival)) return;
      pushDrones(s, arrival);
      log.append(msg.stamps);
      for (const sh of s.shells) shells.set(sh.id, sh);
      if (s.structures) structures = s.structures; // absent: unchanged (protocol 5, issue #114)
      if (s.cables) cables = s.cables; // the same
      if (s.blackouts) blackouts = s.blackouts; // the same (the Bat, issue #264)
      if (s.routes) routes = { ...s.routes }; // all of them (a snap made without a connection's `known`)
      if (s.routesChanged) for (const id of Object.keys(s.routesChanged)) routes[id] = s.routesChanged[id]; // only the changed ones are sent
      for (const id of Object.keys(routes)) if (!s.tanks.some((t) => String(t.id) === id)) delete routes[id]; // a tank that is gone: as a full state, own live tanks only
      money = s.money ?? money;
      rate = s.rate ?? rate;
      if ('build' in s) build = s.build;
      if (s.planned) planned = s.planned; // absent: unchanged
      time = s.time ?? null;
      lastT = s.t;
      pending.push({ t: s.t, events: s.events ?? [], stampEnd: log.count, wrecks: s.wrecks ?? null, ghosts: s.ghosts });
      if (pending.length > MAX_PENDING) release(pending.shift(), null, false); // no frames for a while
    },

    /** Empties everything (the lobby went back to idle: the match is gone). */
    clear,

    /** The picture at wall time `now` seconds (see the header). */
    frame(now) {
      const units = buffer.sample(now);
      const rt = buffer.renderTime(now) ?? lastT ?? 0;
      const events = pending.length && pending[0].t <= rt ? [] : NO_EVENTS; // nothing due (most frames): no array
      while (pending.length && pending[0].t <= rt) {
        const p = pending.shift();
        release(p, events, p.t >= rt - STALE_EFFECTS);
      }
      due.data = log.data;
      for (const u of units) {
        const r = routes[u.id];
        if (r) { // a Scorpion's reload and why it holds its fire (story 01, issue #231)
          u.path = r.path; u.dest = r.dest; u.target = r.target; u.sight = r.sight ?? null;
          if (r.jobs) u.jobs = r.jobs; else if ('jobs' in u) delete u.jobs; // a Mule's jobs (issue #236)
          if (r.reload !== undefined) { u.reload = r.reload; u.wait = r.wait ?? null; } else if ('reload' in u) { delete u.reload; delete u.wait; }
          if (r.rockets !== undefined) { u.rockets = r.rockets; u.rearm = r.rearm; } else if ('rockets' in u) { delete u.rockets; delete u.rearm; } // a Mantis (issue #246)
          if (r.drones !== undefined) { u.drones = r.drones; u.make = r.make; } else if ('drones' in u) { delete u.drones; delete u.make; } // a Kestrel (issue #263)
          if (r.recharge !== undefined) { u.recharge = r.recharge; u.charging = r.charging; } else if ('recharge' in u) { delete u.recharge; delete u.charging; } // a Bat (issue #264)
        } else if ('path' in u) { delete u.path; delete u.dest; delete u.target; delete u.sight; delete u.reload; delete u.wait; delete u.jobs; delete u.rockets; delete u.rearm; delete u.drones; delete u.make; delete u.recharge; delete u.charging; } // pooled unit: no route keys from an earlier frame
        const lt = lastTurret.get(u.id);
        if (lt) lt.turret = u.turret; else lastTurret.set(u.id, { turret: u.turret });
      }
      ghostsShown.length = 0;
      for (const g of ghosts) { let live = false; for (const u of units) if (u.id === g.id) { live = true; break; } if (!live) ghostsShown.push(g); } // a few ghosts: no Set (clearing one allocates)
      const flying = flyingOut;
      flying.length = 0;
      if (shells.size) for (const [id, sh] of shells) { // (a Map's iterator allocates: not asked when nothing flies)
        if (rt > sh.t0 + sh.flight) shells.delete(id);
        else if (rt >= sh.t0) flying.push(sh);
      }
      dronesOut.length = 0;
      if (droneBuffer.newest?.list.length || droneBuffer.size > 1) for (const d of droneBuffer.sample(now)) {
        const o = dronePool[dronesOut.length] ??= { x: 0.5, y: 0.5, z: 0.5, heading: 0.5, side: 0, dive: 0.5 };
        o.x = d.x; o.y = d.hp; o.z = d.z; o.heading = d.heading; o.side = d.side; o.dive = d.mud;
        dronesOut.push(o);
      }
      const view = viewOut; // one object, rewritten (every field every frame)
      view.units = units; view.t = Math.max(0, result && lastT !== null ? Math.min(rt, lastT) : rt); view.time = time; view.money = money; view.rate = rate;
      view.build = build; view.shells = flying; view.wrecks = slideWrecks(now); view.ghosts = ghostsShown; view.craters = craters; view.soot = soot;
      view.felled = felled; view.structures = easeStructures(structures, now); view.cables = cables; view.blackouts = blackouts; view.planned = planned; view.result = result; view.stats = stats; view.events = events; view.drones = result ? NO_DRONES : dronesOut;
      view.tracks = due; view.rebuild = rebuild; view.restamp = rebuild && restamp; view.newMatch = newMatch; view.side = side;
      rebuild = false;
      restamp = false;
      newMatch = false;
      return view;
    },
  };
}

const NO_WRECKS = [];
const NO_DRONES = Object.freeze([]);
const NO_EVENTS = Object.freeze([]);

/**
 * Hands a frame (createOnlineView().frame) to the views that draw the match: the wear map
 * (`wear`: stampNew, restampAll, clear), the combat view (`combat`: onEvents, syncCraters,
 * reset; createCombatView), the tank view's wrecks (`tanks`: setWrecks) and,
 * when given, the sound (`audio`: onEvents, src/audio/engine.js; the same event lists, with
 * `kindOf(id)`, a shooter's kind, for the light or the heavy gun's sound) and `onEvents(events)`
 * (the interface cues, src/audio/cues.js: the same lists).
 * - A new match clears the wear map (tracks and craters), resets the combat view (smoke,
 *   shells and its crater ledger) and empties the wrecks (ids repeat across matches)
 *   before the new state is drawn.
 * - A reconnect into the same match keeps the wear map's craters: restampAll replays the full
 *   state's track log with them in place, and syncCraters adds those made while away. When the
 *   full state only added to the kept log (the frame's `restamp` false, issue #114) the map is not
 *   drawn again: stampNew draws the stamps made while away, the craters follow the same way.
 * - Craters reach the ground through the combat view only: its 'crater' events, and
 *   syncCraters(the list) after every full state and whenever the list grows (a snapshot
 *   pushed out of the pending queue hands out no events, but its craters are in the list).
 *   The combat view's ledger stamps each crater once.
 * - Soot: syncSoot(the list) after every full state and whenever the list grows, as the craters; the
 *   combat view's ledger stamps each mark once.
 * - Wrecks: setWrecks every frame (it returns at once when the ids are unchanged).
 */
export function createSceneSync({ wear, combat, tanks, audio = null, kindOf = () => 'light', onEvents = null }) {
  let craterCount = -1;
  let sootCount = -1;
  return {
    apply(f) {
      if (f.rebuild) {
        if (f.newMatch) {
          wear.clear();
          combat.reset();
          tanks.setWrecks(NO_WRECKS);
        }
        if (f.restamp === false) wear.stampNew(f.tracks); else wear.restampAll(f.tracks);
      } else {
        wear.stampNew(f.tracks);
      }
      if (f.events.length) { combat.onEvents(f.events); tanks.onHits?.(f.events); if (audio) audio.onEvents(f.events, kindOf); if (onEvents) onEvents(f.events); }
      if (f.rebuild || f.craters.length !== craterCount) { craterCount = f.craters.length; combat.syncCraters(f.craters); }
      if (f.rebuild || f.soot.length !== sootCount) { sootCount = f.soot.length; combat.syncSoot(f.soot); }
      tanks.setWrecks(f.wrecks); // returns at once when the ids are the same (a pick-up and a new wreck can keep the count)
    },
  };
}
