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
//             sending a few seconds after it (sim/aftermath.js; during play a late snapshot must
//             not hold the shells)
//   clock     the match time to show: t, but it stands still at the result
//   rest      true once nothing moves any more: the match is decided and no snapshot has come for
//             REST_AFTER seconds, so no shells, drones, beams or smoke of what stands in the picture
//   time      seconds left on the duel clock (the newest snapshot's), null in a sandbox
//   money     [side 0, side 1] each side's money, the newest snapshot's ([0, 0] before one)
//   rate      [side 0, side 1] the money each side earns a second, the newest snapshot's
//   build     the own side's build queues {hq, extWheeled, extTracked} (protocol.js), the newest snapshot's, or null before one
//   shells    the shells in flight at render time ({id, from, to, t0, flight}); a shell is
//             kept until render time passes its landing, even after the server dropped it
//   scorch    [{x, z, r}] the scorch marks of the destroyed units (issue #294; a unit leaves no wreck): the full state's whole
//             list, replaced by a snapshot's (sent whole when it grew) when that snapshot is due
//   ghosts    the remembered enemy units under the fog (story 14: frozen, `memory` true), the due
//             snapshot's, without any id that is among `units` (draw them, never tap or count them)
//   craters   [{x, z, r}] in the order they were made (a full state's, then the events')
//   soot      [{x, z, r}] the permanent soot marks, likewise
//   felled    [{id, t, dx, dz}] the pines felled by tanks, chains and shells (issue #33; protocol.js `felled`), from the full
//             state and the due 'felled' events; a new array whenever one is added
//   structures  the buildings this side knows of (protocol.js decodeStructure: with `powered`, a Plant `feeds`), `built` and `hp` eased
//   result    null | {winner, reason}
//   score     [side 0, side 1] the damage each side did (issue #356), as it was at the shown time `t`, so both phones show the same score at the same clock
//   stats     the match statistics ([side 0, side 1] of {destroyed, lost, shots, hits, bought},
//             src/net/protocol.js) from the last full state or the 'ended' event; null without
//   events    the match events that became due this frame (their snapshot's time passed),
//             without the effects (shot, hit, miss, destroyed) of snapshots more than
//             STALE_EFFECTS (0.5 s) behind render time: after the page was hidden while
//             snapshots kept coming (an app switch, a background tab), the first frame back
//             jumps to the newest snapshot and must not set off every shot it missed at once.
//             Their scorch, craters, result and stamps are applied all the same.
//   tracks    {count, data}: the track log up to the stamps that are due, for
//             wear_map.stampNew / restampAll (the stamps of a snapshot appear when its time is
//             drawn, so a track never runs ahead of its tank)
//   rebuild   true on the first frame after a full state: draw the wear map again from
//             `tracks` and `craters` (restampAll), and stamp the scorch again
//   restamp   with rebuild: false when every full state since the last frame only added to the track log
//             this view kept (issue #114: a reconnect or a backed-up connection, stamps.from > 0), so the
//             wear map needs only the new stamps (stampNew); true otherwise
//   newMatch  true with rebuild when that full state began a new match (rematch): its time or
//             stamp count went back, or it has no result where this view had one; clear the
//             wear map first
//   flights   the Vultures in the air (issue #437; protocol.js `flights`), the newest snapshot's; none after the result
//   aircraft  the same as they are drawn: interpolated (sim/airstrike.js flightsShown's records), until the picture is at rest
//   strike    how full the own side's meter of the Vulture is, 0 to 100, or -1 once it is sent, the newest snapshot's
//   side      the player's side from the last full state (null before one)
// Events, scorch, craters and stamps are applied when their snapshot's time is drawn, so a unit
// blows up the moment it vanishes, not 100 ms before. While no frames are drawn,
// at most MAX_PENDING snapshots wait; older ones are applied as they are pushed out (their
// events are not handed out), so a page hidden for an hour does not hoard every snapshot.

import { createSnapshotBuffer, INTERP_DELAY } from './interp.js';
import { decodeFull, decodeSnap } from './protocol.js';
import { STAMP_FLOATS } from '../sim/drive.js';
import { told } from '../sim/aftermath.js';

export const REST_AFTER = 0.5; // seconds render time runs past the newest snapshot of a decided match before the picture is at rest (a late one must not blink the shells)
export const STALE_EFFECTS = 0.5; // seconds behind render time after which a snapshot's effects are dropped
export const MAX_PENDING = 120; // snapshots (about 4 s) waiting for a frame at most
const STRUCTURE_EASE = 0.15; // seconds: a building's drawn build progress and hit points follow the snapshots'
const LOAD_GAP = 0.3; // seconds a Condor still counts as loading once its route says it is done: the drone aboard comes a moment later, with the drawn units
/** `from` moved a share `k` of the way to `to`, and there once a thousandth is left: easing alone never arrives, and a whole building would keep its bar. */
const easeTo = (from, to, k) => (Math.abs(to - from) <= 1e-3 * Math.abs(to) ? to : from + (to - from) * k);
const EFFECTS = new Set(['shot', 'hit', 'miss', 'destroyed', 'exploded', 'droneHit', 'bombBlast']);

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
 * @param {{delay?: number, adapt?: boolean}} [opts]  `adapt`: the delay follows the line (interp.js)
 * @returns {{applyFull(msg, arrival): {newMatch: boolean}, applySnap(msg, arrival): void,
 *   clear(): void, frame(now): object, readonly log: object, readonly hasMatch: boolean}}
 */
export function createOnlineView({ delay = INTERP_DELAY, adapt = false } = {}) {
  const buffer = createSnapshotBuffer({ delay, adapt });
  const log = createTrackLog();
  const due = { count: 0, data: log.data }; // the log up to the due stamps (what frame() hands out)
  let pending = []; // {t, events, stampEnd} per snapshot, oldest first, not yet drawn
  let shells = new Map(); // id -> shell
  let scorch = [];
  let craters = [];
  let soot = [];
  let felled = []; // [{id, t, dx, dz}] the pines felled so far (issue #33): from the full state and the 'felled' events
  // The own drone orders that wait for a truck and the drones with what they were sent at (#397: {side, kind, aim}), both the newest snapshot's, so a mark goes from the one to the other without a gap.
  let orders = NO_DRONES, aimed = NO_DRONES;
  let flights = NO_DRONES, strike = 0; // the Vultures in the air and how full the own side's meter is (#437), the newest snapshot's
  let ghosts = []; // the remembered enemy units (story 14), the due snapshot's
  const ghostsShown = []; // ghosts without the live units' ids, reused every frame
  const viewOut = { units: null, t: 0.5, clock: 0.5, rest: false, time: null, money: null, rate: null, build: null, shells: null, scorch: null, ghosts: null, craters: null, soot: null, felled: null, structures: null, result: null, stats: null, score: null, events: null, tracks: null, rebuild: false, restamp: false, newMatch: false, side: null, drones: null, orders: null, aimed: null, flights: null, aircraft: null, strike: 0 }; // frame()'s result, reused (read it within the frame)
  const flyingOut = []; // the shells in flight, reused every frame
  // The Kestrels' drones in the air (issue #263): a buffer of their own, interpolated as the tanks are (a drone as a tank: its height in `hp`,
  // diving in `mud`, the hits a Condor's can still take in `aboard`), and handed out as {x, y, z, heading, side, dive, kind ('uav' | 'bomber', #375), aim ({x, z} of an own Condor's drone, else null)} in `drones`, reused every frame.
  const droneBuffer = createSnapshotBuffer({ delay, adapt, pooled: false });
  const dronesOut = [], dronePool = [];
  const asTank = (d) => ({ id: d.id, side: d.side, kind: d.kind ?? 'uav', x: d.x, z: d.z, heading: d.heading, turret: d.heading, hp: d.y, mud: d.dive, aboard: d.hits ?? 0 });
  const loadedAt = new Map(); // when a Condor was last seen loading (#375)
  const aims = new Map(); // where the own Condors' drones fly to (#375): fixed at their launch
  // The Vultures' aircraft (issue #437) in the same way, their bay in `rank`: handed out as sim/airstrike.js flightsShown's records in `aircraft`.
  const flightBuffer = createSnapshotBuffer({ delay, adapt, pooled: false });
  const aircraftOut = [], aircraftPool = [];
  const planeAsTank = (f) => ({ id: f.id, side: f.side, kind: 'airstrike', x: f.x, z: f.z, heading: f.heading, turret: f.heading, hp: f.y, mud: f.falling ? 1 : 0, aboard: f.hits, rank: f.bay });
  const pushDrones = (s, arrival) => (noteAims(s), flightBuffer.push({ t: s.t, tanks: (s.flights ?? []).map(planeAsTank) }, arrival), droneBuffer.push({ t: s.t, tanks: (s.drones ?? []).map(asTank) }, arrival));
  function noteAims(s) { if (!s.drones?.length) return; for (const d of s.drones) if (d.aim && d.kind === 'bomber') aims.set(d.id, d.aim); }
  let structures = []; // the placed buildings this side knows of (protocol.js), the newest message's; `built` and `hp` eased (easeStructures)
  const eased = new Map(); // id -> {built, hp} as last drawn, the message `src` it was made from and its drawn copy `o`
  const easedOut = []; // easeStructures' result, reused
  const easedAt = new Float64Array(1).fill(NaN); // when the buildings were last eased (NaN: not yet); an array so that writing it boxes no number
  let routes = {};
  let money = [0, 0];
  let rate = [0, 0];
  let build = null; // the own side's build queues (protocol.js), the newest snapshot's
  let time = null;
  let lastT = null; // the newest match time received
  let result = null;
  let resultT = null; // match time of the result, as far as this page knows it
  let stats = null;
  let score = NO_SCORE; // as shown
  const scores = []; // [{t, score}] of snapshots the shown time has not reached
  let side = null;
  let rebuild = false;
  let restamp = false; // a full state replaced the track log since the last frame
  let newMatch = false;
  let hasMatch = false;
  let matchId = null; // the last full state's `match` and `stamps.log`: what the track log holds (the cursor)
  let logId = null;

  function clear() {
    loadedAt.clear();
    buffer.reset();
    droneBuffer.reset(); flightBuffer.reset();
    log.reset();
    due.count = 0;
    pending = [];
    shells = new Map();
    scorch = [];
    craters = [];
    soot = [];
    felled = [];
    ghosts = []; orders = aimed = flights = NO_DRONES; strike = 0;
    structures = [];
    eased.clear(); easedAt[0] = NaN;
    routes = {};
    money = [0, 0];
    rate = [0, 0];
    build = null;
    time = null;
    lastT = null;
    result = resultT = null;
    stats = null;
    score = NO_SCORE; scores.length = 0;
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
    if (result) resultT ??= p.t;
    if (p.scorch) scorch = p.scorch; // the whole list (protocol.js): sent when it grew
    if (p.ghosts) ghosts = p.ghosts;
    due.count = Math.max(due.count, p.stampEnd);
  }

  function applyEvent(e) {
    if (e.type === 'intercept') { // a Mantis rocket arrived (issue #246): it is gone, and so is the shell it destroyed
      shells.delete(e.rocket);
      if (e.hit) shells.delete(e.shell);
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
      else { e.built = easeTo(e.built, s.built, k); e.hp = easeTo(e.hp, s.hp, k); }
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
      droneBuffer.reset(); flightBuffer.reset(); aims.clear();
      pushDrones(f, arrival); orders = f.orders; aimed = f.drones; flights = f.flights; strike = f.strike;
      if (kept) log.append(msg.stamps); else { log.reset(msg.stamps); restamp = true; }
      matchId = typeof msg.match === 'string' ? msg.match : null;
      logId = typeof msg.stamps?.log === 'string' ? msg.stamps.log : null;
      due.count = log.count;
      pending = [];
      shells = new Map(f.shells.map((s) => [s.id, s]));
      scorch = f.scorch ?? [];
      craters = f.craters.map((c) => ({ ...c }));
      soot = f.soot.map((c) => ({ ...c }));
      felled = f.felled;
      ghosts = f.ghosts;
      structures = f.structures;
      if (fresh) eased.clear(); // the ids repeat: not from the last battle's health
      routes = { ...f.routes };
      money = f.money ?? money;
      rate = f.rate ?? rate;
      build = f.build ?? null;
      time = f.time ?? null;
      lastT = f.t;
      result = f.result ?? null;
      resultT = result ? (fresh ? f.t : resultT ?? f.t) : null;
      stats = f.stats ?? null;
      score = f.score ?? NO_SCORE; scores.length = 0;
      side = f.side ?? side;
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
      pushDrones(s, arrival); orders = s.orders; aimed = s.drones; flights = s.flights; strike = s.strike;
      log.append(msg.stamps);
      for (const sh of s.shells) shells.set(sh.id, sh);
      if (s.structures) structures = s.structures; // absent: unchanged (protocol 5, issue #114)
      if (s.routes) routes = { ...s.routes }; // all of them (a snap made without a connection's `known`)
      if (s.routesChanged) for (const id of Object.keys(s.routesChanged)) routes[id] = s.routesChanged[id]; // only the changed ones are sent
      for (const id of Object.keys(routes)) if (!s.tanks.some((t) => String(t.id) === id)) delete routes[id]; // a tank that is gone: as a full state, own live tanks only
      money = s.money ?? money;
      rate = s.rate ?? rate;
      if (s.score) scores.push({ t: s.t, score: s.score });
      if ('build' in s) build = s.build;
      time = s.time ?? null;
      lastT = s.t;
      pending.push({ t: s.t, events: s.events ?? [], stampEnd: log.count, scorch: s.scorch ?? null, ghosts: s.ghosts });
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
      while (scores.length && scores[0].t <= rt) score = scores.shift().score;
      due.data = log.data;
      for (const u of units) {
        const r = routes[u.id];
        if (r) { // a Scorpion's reload and why it holds its fire (story 01, issue #231)
          u.path = r.path; u.dest = r.dest; u.target = r.target; u.sight = r.sight ?? null;
          if (r.reload !== undefined) { u.reload = r.reload; u.wait = r.wait ?? null; } else if ('reload' in u) { delete u.reload; delete u.wait; }
          if (r.busy) u.busy = true; else if ('busy' in u) delete u.busy; // a Viper that cannot fire yet (issue #390)
          if (r.rockets !== undefined) { u.rockets = r.rockets; u.rearm = r.rearm; } else if ('rockets' in u) { delete u.rockets; delete u.rearm; } // a Mantis (issue #246)
          if (r.drones !== undefined) { u.drones = r.drones; u.empty = r.empty; } else if ('drones' in u) { delete u.drones; delete u.empty; } // a Kestrel (issues #263, #396)
          if (r.load !== undefined) { u.load = r.load; if (r.load > 0) loadedAt.set(u.id, now); else if (r.drones === undefined && !(u.aboard > 0) && now - (loadedAt.get(u.id) ?? -1) < LOAD_GAP) u.load = 0.01; u.launch = r.launch ?? null; } else if ('load' in u) { delete u.load; delete u.launch; } // a Condor (issue #375) or a Kestrel, whose route holds its count too: nothing to bridge
        } else if ('path' in u) { delete u.path; delete u.dest; delete u.target; delete u.sight; delete u.busy; delete u.reload; delete u.wait; delete u.rockets; delete u.rearm; delete u.drones; delete u.empty; delete u.load; delete u.launch; } // pooled unit: no route keys from an earlier frame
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
        const o = dronePool[dronesOut.length] ??= { x: 0.5, y: 0.5, z: 0.5, heading: 0.5, side: 0, dive: 0.5, id: 0, kind: 'uav', aim: null, hits: 0 };
        o.id = d.id; o.x = d.x; o.y = d.hp; o.z = d.z; o.heading = d.heading; o.side = d.side; o.dive = d.mud; o.kind = d.kind; o.hits = d.aboard; o.aim = aims.get(d.id) ?? null;
        dronesOut.push(o);
      }
      aircraftOut.length = 0;
      if (flightBuffer.newest?.list.length || flightBuffer.size > 1) for (const f of flightBuffer.sample(now)) {
        const o = aircraftPool[aircraftOut.length] ??= { id: 0, side: 0, x: 0.5, y: 0.5, z: 0.5, heading: 0.5, hits: 0, falling: false, bay: -1 };
        o.id = f.id; o.side = f.side; o.x = f.x; o.y = f.hp; o.z = f.z; o.heading = f.heading; o.hits = f.aboard; o.falling = f.mud > 0; o.bay = f.rank;
        aircraftOut.push(o);
      }
      const view = viewOut; // one object, rewritten (every field every frame)
      view.units = units; view.t = Math.max(0, result && lastT !== null ? Math.min(rt, lastT) : rt); view.clock = result ? Math.min(view.t, resultT ?? view.t) : view.t; view.time = time;
      view.rest = !!result && (lastT === null || rt > lastT + REST_AFTER); view.money = money; view.rate = rate;
      view.build = build; view.shells = flying; view.scorch = scorch; view.ghosts = ghostsShown; view.craters = craters; view.soot = soot;
      view.felled = felled; view.structures = easeStructures(structures, now); view.result = result; view.stats = stats; view.score = score; view.events = events; view.drones = view.rest ? NO_DRONES : dronesOut; view.aircraft = view.rest ? NO_DRONES : aircraftOut; view.orders = result ? NO_DRONES : orders; view.aimed = result ? NO_DRONES : aimed; view.flights = result ? NO_DRONES : flights; view.strike = strike;
      view.tracks = due; view.rebuild = rebuild; view.restamp = rebuild && restamp; view.newMatch = newMatch; view.side = side;
      rebuild = false;
      restamp = false;
      newMatch = false;
      return view;
    },
  };
}

const NO_SCORE = [0, 0];
const NO_DRONES = Object.freeze([]);
const NO_EVENTS = Object.freeze([]);

/**
 * Hands a frame (createOnlineView().frame) to the views that draw the match: the wear map
 * (`wear`: stampNew, restampAll, clear), the combat view (`combat`: onEvents, syncCraters,
 * reset, syncScorch; createCombatView), the tank view (`tanks`: onHits) and,
 * when given, the sound (`audio`: onEvents, src/audio/engine.js; the same event lists, with
 * `kindOf(id)`, a shooter's kind, for the light or the heavy gun's sound) and `onEvents(events)`
 * (the interface cues, src/audio/cues.js: the same lists, without what happened after the result).
 * - `kinds`, a Map, is filled first of all: id -> kind of every unit and building the page has been shown in this match, also of those that are gone since. What is
 *   not in it nobody told the page of: a shooter out of sight.
 * - A new match clears the wear map (tracks and craters), resets the combat view (smoke,
 *   shells and its crater ledger) before the new state is drawn.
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
 * - Scorch (issue #294): syncScorch(the list) after every full state and whenever the list grows; the combat view's ledger stamps
 *   each mark once (its 'exploded' event stamps it too).
 */
export function createSceneSync({ wear, combat, tanks, audio = null, kindOf = () => 'light', kinds = null, onEvents = null }) {
  let craterCount = -1;
  let sootCount = -1;
  let scorchCount = -1;
  return {
    apply(f) {
      if (kinds) { // before the events: the shot of a unit nobody had seen comes in the message that shows it
        if (f.newMatch) kinds.clear(); // ids repeat in a rematch
        for (const u of f.units) kinds.set(u.id, u.kind);
        for (const s of f.structures) kinds.set(s.id, s.kind); // a turret's shot
      }
      if (f.rebuild) {
        if (f.newMatch) {
          wear.clear();
          combat.reset();
        }
        if (f.restamp === false) wear.stampNew(f.tracks); else wear.restampAll(f.tracks);
      } else {
        wear.stampNew(f.tracks);
      }
      if (f.events.length) { combat.onEvents(f.events, f.clock); tanks.onHits?.(f.events); if (audio) audio.onEvents(f.events, kindOf); if (onEvents) onEvents(told(f.events)); }
      if (f.rebuild || f.craters.length !== craterCount) { craterCount = f.craters.length; combat.syncCraters(f.craters); }
      if (f.rebuild || f.soot.length !== sootCount) { sootCount = f.soot.length; combat.syncSoot(f.soot); }
      if (f.rebuild || f.scorch.length !== scorchCount) { scorchCount = f.scorch.length; combat.syncScorch(f.scorch); }
    },
  };
}
