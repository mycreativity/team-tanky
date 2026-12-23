import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOnlineView, createTrackLog, createSceneSync, MAX_PENDING } from '../src/net/online_view.js';
import { createCraterLedger } from '../src/render/combat_fx.js';
import { STAMP_FLOATS } from '../src/sim/drive.js';

// Messages in the wire format of src/net/protocol.js.
const T = (id, side, x, z, o = {}) => [id, side, o.kind ?? 'light', x, z, o.heading ?? 0, o.turret ?? 0, o.hp ?? 100, o.mud ?? 0];
const stamps = (from, n, v = 1) => ({ from, stride: STAMP_FLOATS, data: Array.from({ length: n * STAMP_FLOATS }, (_, i) => v + i) });
const full = (o = {}) => ({
  type: 'full', side: 0, state: 'playing', mode: 'duel', t: 5, time: 595,
  tanks: [T(1, 0, 10, 10), T(6, 1, 50, 50)],
  routes: { 1: { dest: { x: 20, z: 10 }, path: [{ x: 15, z: 10 }, { x: 20, z: 10 }], target: null } },
  scorch: [[30, 30, 3.5]], shells: [], craters: [[40, 40, 2.5]], soot: [],
  result: null, stamps: stamps(0, 3), ...o,
});
const snap = (t, o = {}) => ({
  type: 'snap', t, time: 600 - t, tanks: [T(1, 0, 10 + (t - 5) * 10, 10), T(6, 1, 50, 50)],
  routes: {}, shells: [],
  events: [], stamps: stamps(3, 0), ...o,
});

test('track log appends contiguous stamps, skips an overlap, refuses a gap or a wrong stride', () => {
  const log = createTrackLog();
  assert.equal(log.append(stamps(0, 2, 0)), true);
  assert.equal(log.count, 2);
  assert.equal(log.append(stamps(1, 3, 100)), true, 'overlap of one stamp');
  assert.equal(log.count, 4);
  assert.equal(log.data[2 * STAMP_FLOATS], 100 + STAMP_FLOATS, 'stamp 2 is the second of the overlapping message');
  assert.equal(log.append(stamps(9, 1)), false, 'gap');
  assert.equal(log.append({ from: 4, stride: STAMP_FLOATS + 1, data: [1, 2, 3, 4, 5, 6] }), false, 'stride');
  assert.equal(log.count, 4);
  log.append(stamps(4, 3000)); // grows past the first buffer
  assert.equal(log.count, 3004);
  assert.equal(log.data[3003 * STAMP_FLOATS], 1 + 2999 * STAMP_FLOATS);
});

test('a full state gives units with own routes, scorch, craters and the match clock for the HUD', () => {
  const v = createOnlineView();
  assert.deepEqual(v.applyFull(full(), 100), { newMatch: true });
  const f = v.frame(100.2);
  assert.deepEqual(f.units.map((u) => u.id), [1, 6]);
  const own = f.units[0];
  assert.deepEqual(own.dest, { x: 20, z: 10 });
  assert.equal(own.path.length, 2);
  assert.equal(f.units[1].path, undefined, 'the enemy has no route');
  assert.deepEqual(f.scorch, [{ x: 30, z: 30, r: 3.5 }]);
  assert.equal('wrecks' in f, false, 'no wrecks (#294)');
  assert.deepEqual(f.craters, [{ x: 40, z: 40, r: 2.5 }]);
  assert.equal(f.tracks.count, 3);
  assert.equal(f.rebuild, true);
  assert.equal(f.newMatch, true);
  assert.equal(f.side, 0);
  // The match HUD's clock reads elapsed match time (match_hud timeLeft(time)), not the
  // protocol's seconds left: `t` is match time, `time` the seconds left.
  assert.ok(f.t >= 5 && f.t < 6, `t ${f.t}`);
  assert.equal(f.time, 595);
  for (const k of ['points', 'capture', 'score']) assert.equal(k in f, false, `no ${k} in a frame`);
  const g = v.frame(100.3);
  assert.equal(g.rebuild, false, 'rebuild only once');
});

test('snap stamps and events wait until their time is drawn', () => {
  const v = createOnlineView();
  v.applyFull(full(), 100);
  v.frame(100);
  v.applySnap(snap(5.1, {
    stamps: stamps(3, 2, 50),
    events: [{ type: 'destroyed', id: 6, side: 1, kind: 'light', x: 50, z: 50, heading: 0.5, by: 1 }, { type: 'exploded', id: 6, side: 1, kind: 'light', x: 50, z: 50, heading: 0.5 }, { type: 'crater', x: 1, z: 2, r: 3 }],
    tanks: [T(1, 0, 11, 10)], scorch: [[30, 30, 3.5], [50, 50, 3.3]],
  }), 100.1);
  const early = v.frame(100.15); // render time 5.05: before the snap
  assert.equal(early.tracks.count, 3);
  assert.equal(early.events.length, 0);
  assert.equal(early.scorch.length, 1, 'a snap\'s scorch waits for its time');
  assert.ok(early.units.some((u) => u.id === 6), 'tank 6 still drawn');
  const late = v.frame(100.21); // render time 5.11: past it
  assert.equal(late.tracks.count, 5);
  assert.equal(late.tracks.data[3 * STAMP_FLOATS], 50);
  assert.deepEqual(late.events.map((e) => e.type), ['destroyed', 'exploded', 'crater']);
  assert.deepEqual(late.scorch, [{ x: 30, z: 30, r: 3.5 }, { x: 50, z: 50, r: 3.3 }], 'the snap\'s whole list');
  assert.deepEqual(late.craters.at(-1), { x: 1, z: 2, r: 3 });
  assert.ok(!late.units.some((u) => u.id === 6), 'tank 6 gone as it blows up');
  assert.equal(v.frame(100.3).events.length, 0, 'events once');
  // a snap's routes replace the older ones (tank 1 arrived: no route any more)
  const own = late.units.find((u) => u.id === 1);
  assert.equal(own.path, undefined);
  assert.equal(own.dest, undefined);
});

test('the ended event sets the result; shells fly until render time passes their landing', () => {
  const v = createOnlineView();
  v.applyFull(full(), 100);
  const shell = [9, 10, 2, 10, 50, 1, 50, 5.05, 0.5]; // t0 5.05, lands at 5.55
  v.applySnap(snap(5.1, { shells: [shell] }), 100.1);
  v.applySnap(snap(5.2, { shells: [], events: [{ type: 'ended', winner: 1, reason: 'eliminated' }] }), 100.2);
  assert.equal(v.frame(100.16).shells.length, 1, 'render time 5.06: in flight');
  const f = v.frame(100.31);
  assert.deepEqual(f.result, { winner: 1, reason: 'eliminated' });
  assert.equal(f.shells.length, 1, 'kept though the newest snap dropped it');
  assert.equal(f.shells[0].from.x, 10);
  assert.equal(v.frame(100.8).shells.length, 0, 'landed');
});

test('a rematch full is a new match; a reconnect full is not; clear() empties', () => {
  const v = createOnlineView();
  v.applyFull(full(), 100);
  v.applySnap(snap(5.1, { stamps: stamps(3, 2) }), 100.1);
  v.frame(100.3);
  // reconnect in the same match: later time, more stamps
  assert.deepEqual(v.applyFull(full({ t: 8, stamps: stamps(0, 9) }), 103), { newMatch: false });
  const r = v.frame(103.1);
  assert.equal(r.rebuild, true);
  assert.equal(r.newMatch, false);
  assert.equal(r.tracks.count, 9);
  // rematch: time back to 0, no stamps, no scorch
  assert.deepEqual(v.applyFull(full({ t: 0, scorch: [], craters: [], stamps: stamps(0, 0) }), 110), { newMatch: true });
  const m = v.frame(110.1);
  assert.equal(m.newMatch, true);
  assert.equal(m.tracks.count, 0);
  assert.deepEqual(m.scorch, []);
  // a full at the same time but with fewer stamps than the log is a new match too
  v.applySnap(snap(0.1, { stamps: stamps(0, 4) }), 110.1);
  v.frame(110.3);
  assert.deepEqual(v.applyFull(full({ t: 0.1, scorch: [], craters: [], stamps: stamps(0, 1) }), 111), { newMatch: true });
  v.clear();
  const c = v.frame(111);
  assert.deepEqual(c.units, []);
  assert.deepEqual(c.scorch, []);
  assert.equal(c.rebuild, true);
  assert.equal(c.tracks.count, 0);
  assert.equal(v.hasMatch, false);
  v.applySnap(snap(5.3), 111.1);
  assert.deepEqual(v.frame(111.5).units, [], 'snaps before a full state are ignored');
});

test('a reconnect full from a rematch begun while away (later time, more stamps, no result) is a new match', () => {
  // Match 1 ends by elimination at t=60; this phone is away while the rematch starts and comes
  // back 90 s into match 2: its time and stamp count are past match 1's, only the result went.
  const v = createOnlineView();
  v.applyFull(full({ t: 50, stamps: stamps(0, 100) }), 100);
  v.applySnap(snap(60, {
    stamps: stamps(100, 0),
    events: [
      { type: 'destroyed', id: 6, side: 1, kind: 'light', x: 50, z: 50, heading: 0 },
      { type: 'crater', x: 50, z: 50, r: 2 },
      { type: 'ended', winner: 0, reason: 'eliminated' },
    ],
  }), 110);
  assert.deepEqual(v.frame(111).result, { winner: 0, reason: 'eliminated' });
  // a reconnect within the ended match keeps it
  assert.deepEqual(v.applyFull(full({ t: 60, stamps: stamps(0, 100), result: { winner: 0, reason: 'eliminated' } }), 120), { newMatch: false });
  v.frame(120.1);
  assert.deepEqual(v.applyFull(full({ t: 90, wrecks: [], craters: [], stamps: stamps(0, 300), result: null }), 200), { newMatch: true });
  const f = v.frame(200.1);
  assert.equal(f.newMatch, true);
  assert.equal(f.rebuild, true);
  assert.equal(f.result, null);
  assert.equal(f.tracks.count, 300);
});

test('back after snapshots kept coming with no frames: state applied, only the last 0.5 s of effects handed out', () => {
  const v = createOnlineView();
  v.applyFull(full(), 100); // t 5 arrives at 100: the clock offset is 95
  v.frame(100);
  // 30 s of on-time snapshots (15 a second) while the page draws nothing (an app switch)
  const n = 450;
  for (let k = 1; k <= n; k++) {
    const t = 5 + k / 15;
    const events = [{ type: 'shot', id: 1, shell: k, target: 6, x: 0, y: 0, z: 0, to: { x: 1, y: 0, z: 1 }, flight: 0.5 }];
    if (k === 75) {
      events.push({ type: 'destroyed', id: 6, side: 1, kind: 'light', x: 50, z: 50, heading: 0, by: 1 }, { type: 'exploded', id: 6, side: 1, kind: 'light', x: 50, z: 50, heading: 0 }, { type: 'crater', x: 7, z: 8, r: 2 });
    }
    if (k === n - 20) events.push({ type: 'ended', winner: 0, reason: 'eliminated' });
    v.applySnap(snap(t, { tanks: [T(1, 0, 10, 10)], stamps: stamps(3 + k - 1, 1), events, ...(k === 75 && { scorch: [[30, 30, 3.5], [50, 50, 3.3]] }) }), 95 + t);
  }
  const f = v.frame(130.05); // render time 34.95; the newest snapshot is t 35
  const shots = f.events.filter((e) => e.type === 'shot').map((e) => e.shell);
  assert.ok(shots.length > 0 && shots.length <= 8, `only the recent shots (${shots.length})`);
  for (const k of shots) assert.ok(5 + k / 15 >= 34.95 - 0.5 - 1e-9, `shot of snapshot ${k} is recent`);
  assert.ok(!f.events.some((e) => e.type === 'destroyed' || e.type === 'exploded'), 'no blast for a tank destroyed 25 s ago');
  assert.ok(f.events.some((e) => e.type === 'ended'), 'a stale ended still goes out (not an effect)');
  assert.deepEqual(f.scorch.at(-1), { x: 50, z: 50, r: 3.3 }, 'its scorch is there');
  assert.deepEqual(f.craters.at(-1), { x: 7, z: 8, r: 2 }, 'the crater is there');
  assert.deepEqual(f.result, { winner: 0, reason: 'eliminated' });
  assert.equal(f.tracks.count, 3 + n - 1, 'every stamp up to render time');
  // snapshot 75 was pushed out of the pending cap long before the frame: applied, events not handed out
  assert.ok(n - 75 > MAX_PENDING);
  assert.ok(!f.events.some((e) => e.type === 'crater' && e.x === 7), 'events of snapshots pushed out of the pending cap are not handed out');
});

// Fakes with the contracts of wear_map.js (clear empties tracks and craters; restampAll keeps
// the craters it has), combat_view.js (onEvents stamps a 'crater' event, syncCraters the
// missing ones of a list, both through one ledger that reset() empties) and tank_view.js.
function fakeViews() {
  const log = [];
  const wear = {
    craters: [], restamps: 0, clears: 0,
    clear() { wear.craters = []; wear.soot = []; wear.scorch = []; wear.clears++; },
    restampAll() { wear.restamps++; },
    stampNew() {},
    stampCrater(x, z, r) { wear.craters.push({ x, z, r }); },
    soot: [],
    stampSoot(x, z, r) { wear.soot.push({ x, z, r }); },
  };
  const ledger = createCraterLedger();
  const stamp = (c) => { if (ledger.add(c.x, c.z)) wear.stampCrater(c.x, c.z, c.r); };
  const sootLedger = createCraterLedger();
  const stampSoot = (c) => { if (sootLedger.add(c.x, c.z)) wear.stampSoot(c.x, c.z, c.r); };
  const scorchLedger = createCraterLedger();
  const stampScorch = (c) => { if (scorchLedger.add(c.x, c.z)) wear.scorch.push({ x: c.x, z: c.z, r: c.r }); };
  wear.scorch = [];
  const combat = {
    resets: 0, effects: [], scorchCalls: 0,
    syncSoot(list) { for (const c of list) stampSoot(c); },
    syncScorch(list) { combat.scorchCalls++; for (const c of list) stampScorch(c); },
    onEvents(events) { for (const e of events) { if (e.type === 'crater') stamp(e); else if (e.type === 'soot') stampSoot(e); else combat.effects.push(e.type); } },
    syncCraters(list) { for (const c of list) stamp(c); },
    reset() { ledger.clear(); sootLedger.clear(); scorchLedger.clear(); combat.resets++; },
  };
  const tanks = { hits: 0, onHits() { tanks.hits++; log.push('hits'); } };
  return { wear, combat, tanks, log };
}

test('scene sync: craters and scorch once from events and lists, kept on a reconnect, cleared on a rematch', () => {
  const v = createOnlineView();
  const { wear, combat, tanks, log } = fakeViews();
  const sync = createSceneSync({ wear, combat, tanks });
  // First full state: a new match with one crater and one scorch mark.
  v.applyFull(full(), 100);
  sync.apply(v.frame(100.1));
  assert.equal(wear.clears, 1);
  assert.equal(combat.resets, 1);
  assert.deepEqual(wear.craters, [{ x: 40, z: 40, r: 2.5 }]);
  assert.deepEqual(wear.scorch, [{ x: 30, z: 30, r: 3.5 }]);
  const calls = combat.scorchCalls;
  sync.apply(v.frame(100.15));
  assert.equal(combat.scorchCalls, calls, 'syncScorch only on a rebuild or when the list grows');
  // A snap with a destruction and a crater: the event stamps it, the grown list does not again.
  v.applySnap(snap(5.1, {
    events: [{ type: 'destroyed', id: 6, side: 1, kind: 'light', x: 50, z: 50, heading: 0.5, by: 1 }, { type: 'crater', x: 1, z: 2, r: 3 }],
    tanks: [T(1, 0, 11, 10)], scorch: [[30, 30, 3.5], [50, 50, 3.3]],
  }), 100.1);
  sync.apply(v.frame(100.21));
  assert.deepEqual(wear.craters.map((c) => c.x), [40, 1]);
  assert.deepEqual(wear.scorch.map((c) => c.x), [30, 50], 'the grown list adds the new mark once');
  assert.deepEqual(combat.effects, ['destroyed']);
  // A reconnect into the same match: the wear map is not cleared, the crater made while away is
  // added once, the old ones are not stamped again.
  v.applyFull(full({ t: 8, stamps: stamps(0, 9), craters: [[40, 40, 2.5], [1, 2, 3], [70, 70, 2.5]],
    scorch: [[30, 30, 3.5], [50, 50, 3.3], [60, 60, 3.3]] }), 103);
  const r = v.frame(103.1);
  sync.apply(r);
  assert.equal(r.newMatch, false);
  assert.equal(wear.clears, 1, 'no clear on a reconnect');
  assert.equal(combat.resets, 1, 'smoke kept on a reconnect');
  assert.deepEqual(wear.craters.map((c) => c.x), [40, 1, 70]);
  assert.deepEqual(wear.scorch.map((c) => c.x), [30, 50, 60], 'the mark made while away, once');
  // A rematch: wear map cleared, combat view reset (its ledgers too).
  v.applyFull(full({ t: 0, scorch: [], craters: [], stamps: stamps(0, 0) }), 110);
  sync.apply(v.frame(110.1));
  assert.equal(wear.clears, 2);
  assert.equal(combat.resets, 2);
  assert.deepEqual(wear.craters, []);
  assert.deepEqual(wear.scorch, []);
  // A crater at a place used in the old match is stamped again in the new one (ledger reset).
  v.applySnap(snap(0.1, { events: [{ type: 'crater', x: 40, z: 40, r: 2.5 }], tanks: [T(1, 0, 10, 10)] }), 110.1);
  sync.apply(v.frame(110.3));
  assert.deepEqual(wear.craters, [{ x: 40, z: 40, r: 2.5 }]);
  assert.ok(log.length >= 2, 'the tank view heard the hits');
});

test('scene sync: the audio gets the same event lists as the combat view, with the kind lookup, and is optional', () => {
  const v = createOnlineView();
  const { wear, combat, tanks } = fakeViews();
  const heard = [], lookups = [];
  const kindOf = (id) => (id === 1 ? 'heavy' : 'light');
  const sync = createSceneSync({ wear, combat, tanks, kindOf, audio: { onEvents(events, k) { heard.push(events); lookups.push(k); } } });
  v.applyFull(full(), 100);
  sync.apply(v.frame(100.1));
  assert.equal(heard.length, 0, 'no events, no call');
  v.applySnap(snap(5.1, { events: [{ type: 'crater', x: 1, z: 2, r: 3 }], tanks: [T(1, 0, 11, 10)] }), 100.1);
  const f = v.frame(100.21);
  sync.apply(f);
  assert.equal(heard.length, 1);
  assert.equal(heard[0], f.events, 'the same list, not a copy');
  assert.equal(lookups[0], kindOf, "the shooter's kind lookup goes with it (light or heavy gun)");
  // without audio (tests, a page without sound) nothing breaks
  const quiet = createSceneSync(fakeViews());
  quiet.apply(f);
});

test('the clock stops with the last snapshot: after the end it does not run on while frames are drawn', () => {
  const v = createOnlineView();
  v.applyFull(full(), 100);
  v.applySnap(snap(5.1), 100.1);
  v.applySnap(snap(5.2, { events: [{ type: 'ended', winner: 0, reason: 'eliminated' }] }), 100.2);
  const f = v.frame(100.4);
  assert.deepEqual(f.result, { winner: 0, reason: 'eliminated' });
  assert.equal(f.t, 5.2, 'at the last snapshot');
  assert.equal(v.frame(126).t, 5.2, '26 s later (wreck smoke still drawn): the same');
  // During play render time stays behind the newest snapshot, so nothing changes there.
  const w = createOnlineView();
  w.applyFull(full(), 100);
  w.applySnap(snap(5.1), 100.1);
  const g = w.frame(100.15);
  assert.ok(g.t > 5 && g.t < 5.1, `t ${g.t}`);
  // A late snapshot during play (jitter): render time runs past the newest one and t follows,
  // so the shells keep flying.
  const late = w.frame(100.3);
  assert.ok(late.t > 5.1, `t ${late.t} runs on past the newest snapshot while playing`);
});

test('#355: the battle plays on after the result: time, shells and drones go on with the snapshots, the clock stands still, and it comes to rest after the last one', () => {
  const v = createOnlineView(), drone = [50, 0, 100, 10, 100, 0.5, 0], shell = [9, 10, 2, 10, 50, 1, 50, 5.3, 3];
  v.applyFull(full(), 100);
  for (const t of [5.1, 5.2, 5.3, 5.4, 5.5, 5.6]) v.applySnap(snap(t, { shells: t >= 5.3 ? [shell] : [], drones: [drone], events: t === 5.2 ? [{ type: 'ended', winner: 0, reason: 'base' }] : [] }), 95 + t);
  const before = v.frame(100.25);
  assert.deepEqual([before.result, before.rest, before.clock === before.t], [null, false, true]);
  const f = v.frame(100.55); // 5.45 is drawn
  assert.deepEqual(f.result, { winner: 0, reason: 'base' });
  assert.ok(Math.abs(f.t - 5.45) < 1e-6 && f.clock === 5.2, `t ${f.t}, clock ${f.clock}`);
  assert.deepEqual([f.shells.length, f.drones.length, f.rest], [1, 1, false]);
  const late = v.frame(100.95); // a snapshot that comes late does not blink the shells
  assert.deepEqual([late.t, late.shells.length, late.drones.length, late.rest], [5.6, 1, 1, false]);
  const still = v.frame(101.3);
  assert.deepEqual([still.t, still.clock, still.drones.length, still.rest], [5.6, 5.2, 0, true]);
  // a reconnect in those seconds: the same match, so the clock it knows
  v.applyFull(full({ t: 6, result: { winner: 0, reason: 'base' }, state: 'ended' }), 101.4);
  assert.deepEqual([v.frame(101.5).clock, v.frame(101.5).rest], [5.2, false]);
  const w = createOnlineView(); // a page that opens in them: the moment it is told
  w.applyFull(full({ t: 6, result: { winner: 0, reason: 'base' }, state: 'ended' }), 50);
  w.applySnap(snap(6.5), 50.5);
  assert.equal(w.frame(50.6).clock, 6);
  w.applyFull(full({ t: 1 }), 60); // the next match
  assert.deepEqual([w.frame(60.1).clock > 0.9 && w.frame(60.1).clock < 1.2, w.frame(60.1).rest], [true, false]);
});

test('#355: what happens after the result is drawn and heard, and no news to the interface cues', () => {
  const v = createOnlineView(), { wear, combat, tanks } = fakeViews(), heard = [], cued = [];
  const sync = createSceneSync({ wear, combat, tanks, audio: { onEvents: (e) => heard.push(...e) }, onEvents: (e) => cued.push(...e) });
  const lost = { type: 'destroyed', id: 6, x: 50, y: 0, z: 50 }, after = { type: 'destroyed', id: 7, x: 60, y: 0, z: 50, after: true };
  v.applyFull(full(), 100);
  v.applySnap(snap(5.1, { events: [lost, { type: 'ended', winner: 0, reason: 'base' }, after] }), 100.1);
  sync.apply(v.frame(100.21));
  assert.deepEqual(heard.map((e) => e.id), [6, undefined, 7]);
  assert.deepEqual(cued.map((e) => e.id), [6, undefined]);
});

test('scene sync: onEvents (the interface cues) gets the same event list, only when there are events', () => {
  const v = createOnlineView();
  const { wear, combat, tanks } = fakeViews();
  const got = [];
  const sync = createSceneSync({ wear, combat, tanks, onEvents: (events) => got.push(events) });
  v.applyFull(full(), 100);
  sync.apply(v.frame(100.1));
  assert.equal(got.length, 0);
  v.applySnap(snap(5.1, { events: [{ type: 'halted', id: 1 }], tanks: [T(1, 0, 11, 10)] }), 100.1);
  const f = v.frame(100.21);
  sync.apply(f);
  assert.equal(got.length, 1);
  assert.equal(got[0], f.events);
});

test('the statistics come with the result: from the ending snap, or from a full state after a reconnect', () => {
  const S = [{ destroyed: 3, lost: 0, shots: 12, hits: 7 }, { destroyed: 0, lost: 3, shots: 13, hits: 6 }];
  const v = createOnlineView();
  v.applyFull(full({ stats: [{ destroyed: 0, lost: 0, shots: 1, hits: 0 }, { destroyed: 0, lost: 0, shots: 0, hits: 0 }] }), 100);
  v.applySnap(snap(5.2, { events: [{ type: 'ended', winner: 0, reason: 'eliminated', stats: S }] }), 100.2);
  const f = v.frame(100.31);
  assert.deepEqual(f.result, { winner: 0, reason: 'eliminated' });
  assert.deepEqual(f.stats, S);
  // a page that reconnects at the end sees the same numbers in the full state
  const w = createOnlineView();
  w.applyFull(full({ t: 36.6, result: { winner: 0, reason: 'eliminated' }, stats: S }), 200);
  assert.deepEqual(w.frame(200.1).stats, S);
  // an older server without statistics: null, and nothing breaks
  const o = createOnlineView();
  o.applyFull(full(), 300);
  o.applySnap(snap(5.2, { events: [{ type: 'ended', winner: 1, reason: 'eliminated' }] }), 300.2);
  const g = o.frame(300.31);
  assert.deepEqual(g.result, { winner: 1, reason: 'eliminated' });
  assert.equal(g.stats, null);
  o.clear();
  assert.equal(o.frame(301).stats, null, 'cleared with the match');
});

test('money and rates: from the full state, then the newest snapshot; a reconnect\'s full state restores them; a bought tank appears', () => {
  const v = createOnlineView({ delay: 0.1 });
  v.applyFull(full({ money: [300, 300], rate: [5, 5] }), 100);
  let f = v.frame(100);
  assert.deepEqual(f.money, [300, 300]);
  assert.deepEqual(f.rate, [5, 5]);
  v.applySnap(snap(5.1, { money: [55.17, 312.5], rate: [14, 5], tanks: [T(1, 0, 10, 10), T(6, 1, 50, 50), T(9, 0, 12, 30)], events: [{ type: 'bought', side: 0, kind: 'light', id: 9 }] }), 100.1);
  f = v.frame(100.3);
  assert.deepEqual(f.money, [55.17, 312.5]);
  assert.deepEqual(f.rate, [14, 5]);
  assert.ok(f.units.some((u) => u.id === 9 && u.side === 0), 'the bought tank is drawn');
  assert.ok(f.events.some((e) => e.type === 'bought' && e.id === 9));
  v.applyFull(full({ t: 6, money: [80, 330], rate: [7, 7] }), 101); // a reconnect
  f = v.frame(101.2);
  assert.deepEqual(f.money, [80, 330]);
  assert.deepEqual(f.rate, [7, 7]);
  v.clear();
  assert.deepEqual(v.frame(102).money, [0, 0]);
});

test('a full state calls syncSoot with every mark; a second identical full state stamps no duplicate (ledger)', () => {
  const v = createOnlineView();
  const { wear, combat, tanks } = fakeViews();
  const sync = createSceneSync({ wear, combat, tanks });
  const marks = [[10, 20, 3.7], [30, 40, 14]];
  v.applyFull(full({ soot: marks }), 100);
  sync.apply(v.frame(100.1));
  assert.deepEqual(wear.soot, [{ x: 10, z: 20, r: 3.7 }, { x: 30, z: 40, r: 14 }]);
  v.applyFull(full({ soot: marks }), 101);
  sync.apply(v.frame(101.1));
  assert.equal(wear.soot.length, 2, 'no duplicate soot');
  v.applyFull(full({ soot: [...marks, [50, 60, 3.7]] }), 102);
  sync.apply(v.frame(102.1));
  assert.equal(wear.soot.length, 3, 'only the new mark is added');
});

test('a soot event stamps once, and a full state afterwards does not stamp it again', () => {
  const v = createOnlineView();
  const { wear, combat, tanks } = fakeViews();
  const sync = createSceneSync({ wear, combat, tanks });
  v.applyFull(full(), 100);
  sync.apply(v.frame(100.1));
  v.applySnap(snap(5.1, { events: [{ type: 'soot', x: 7, z: 8, r: 3.7 }], tanks: [T(1, 0, 11, 10)] }), 100.1);
  sync.apply(v.frame(100.21));
  assert.deepEqual(wear.soot, [{ x: 7, z: 8, r: 3.7 }]);
  v.applyFull(full({ t: 8, stamps: stamps(0, 9), soot: [[7, 8, 3.7]] }), 103);
  sync.apply(v.frame(103.1));
  assert.equal(wear.soot.length, 1);
});

const HQ = (hp, ruin = 0, side = 1) => [200000 + side, side, 'hq', 90, 90, 0, hp, 1, ruin, 1, 0]; // a structure tuple (protocol.js)

test('a destroyed HQ is a ruin among the buildings, never a tank wreck, also from a full state; a rematch forgets it', () => {
  const v = createOnlineView();
  const { wear, combat, tanks } = fakeViews();
  const sync = createSceneSync({ wear, combat, tanks });
  const shown = (f) => f.structures.map((s) => [s.side, s.hp, s.ruin]);
  v.applyFull(full({ structures: [HQ(1500)] }), 100);
  let f = v.frame(100.1);
  sync.apply(f);
  assert.deepEqual(shown(f), [[1, 1500, false]]);
  v.applySnap(snap(5.1, { structures: [HQ(0, 1)], events: [{ type: 'destroyed', id: 200001, side: 1, kind: 'hq', x: 90, z: 90, heading: 0, by: 1 }], tanks: [T(1, 0, 11, 10)] }), 100.1);
  f = v.frame(100.21);
  sync.apply(f);
  assert.deepEqual(shown(f), [[1, 0, true]]);
  assert.deepEqual(f.scorch, [{ x: 30, z: 30, r: 3.5 }], 'no scorch for the HQ (a building keeps its soot)');
  v.applyFull(full({ t: 8, stamps: stamps(0, 9), structures: [HQ(0, 1)] }), 103);
  assert.deepEqual(shown(v.frame(103.1)), [[1, 0, true]], 'a reconnect restores the ruin');
  v.applyFull(full({ t: 0, stamps: stamps(0, 0) }), 110);
  assert.deepEqual(shown(v.frame(110.1)), []);
});

test('a building\'s build progress and hit points ease towards the newest message\'s; a ruin snaps', () => {
  const v = createOnlineView();
  const S = (built, hp, ruin = 0) => [[200000, 0, 'depot', 10, 10, 0, hp, built, ruin, 1, 0]];
  v.applyFull(full({ structures: S(0.2, 100) }), 100);
  assert.equal(v.frame(100).structures[0].built, 0.2, 'the first sight is as sent');
  v.applySnap(snap(5.25, { structures: S(0.4, 200) }), 100.25);
  const a = v.frame(100.05).structures[0];
  assert.ok(a.built > 0.2 && a.built < 0.4, `built ${a.built} on its way`);
  assert.ok(a.hp > 100 && a.hp < 200, `hp ${a.hp} on its way`);
  assert.ok(Math.abs(v.frame(102).structures[0].built - 0.4) < 1e-3, 'there in the end');
  v.applySnap(snap(5.5, { structures: S(1, 0, 1) }), 102.25);
  const r = v.frame(102.26).structures[0];
  assert.equal(r.hp, 0); assert.equal(r.built, 1); assert.equal(r.ruin, true);
});

test('a building that is whole again is drawn whole, to the last hit point, and a new battle starts with its own health (#385)', () => {
  for (const max of [2000, 500, 350]) {
    const v = createOnlineView();
    const S = (hp) => [[200000, 0, 'hq', 10, 10, 0, hp, 1, 0, 1, 0]];
    v.applyFull(full({ structures: S(0.3 * max) }), 100);
    v.frame(100);
    v.applySnap(snap(5.25, { structures: S(max) }), 100.25);
    let hp = 0;
    for (let i = 1; i <= 300; i++) hp = v.frame(100.25 + i / 60).structures[0].hp;
    assert.equal(hp, max, 'not a rounding error below it: its bar would stay');
    v.applySnap(snap(5.5, { structures: S(0.4 * max) }), 106);
    for (let i = 1; i <= 60; i++) v.frame(106 + i / 60);
    v.applyFull(full({ t: 0, stamps: stamps(0, 0), structures: S(max) }), 110); // the ids of the last battle again
    assert.equal(v.frame(110).structures[0].hp, max, 'nothing left of the battle before');
  }
});

test('felled pines (issue #33): from the full state, then from the due felled events; an older full without them reads none; a new match clears them', () => {
  const v = createOnlineView();
  v.applyFull(full({ felled: [['p7', 2.5, 1, 0]] }), 100);
  assert.deepEqual(v.frame(100.2).felled, [{ id: 'p7', t: 2.5, dx: 1, dz: 0 }]);
  v.applySnap(snap(5.2, { events: [{ type: 'felled', id: 'p9', t: 5.2, dx: 0, dz: -1, x: 1, z: 2 }] }), 100.25);
  let f;
  for (let w = 100.3; w < 101.5; w += 0.1) f = v.frame(w);
  assert.deepEqual(f.felled.map((e) => e.id), ['p7', 'p9']);
  assert.deepEqual(f.felled[1], { id: 'p9', t: 5.2, dx: 0, dz: -1 });
  const before = f.felled;
  v.applySnap(snap(5.4, { events: [{ type: 'felled', id: 'p9', t: 5.2, dx: 0, dz: -1, x: 1, z: 2 }] }), 100.45);
  for (let w = 101.5; w < 102; w += 0.1) f = v.frame(w);
  assert.equal(f.felled, before, 'a repeat changes nothing');
  v.applyFull(full({ t: 1, stamps: stamps(0, 0) }), 103); // a new match, from a server without the field
  assert.deepEqual(v.frame(103.2).felled, []);
});

test('issue #263: drones ease between snapshots, height too, and leave when a snapshot no longer has them (out of sight)', () => {
  const v = createOnlineView();
  const D = (x, y, dive = 0) => [50, 0, x, y, 100, 0.5, dive]; // [id, side, x, y, z, heading, dive]
  v.applyFull(full({ drones: [D(100, 10)] }), 100);
  v.frame(100);
  v.applySnap(snap(5.1, { drones: [D(102, 12, 1)] }), 100.1);
  const mid = v.frame(100.15); // render time 5.05: half way
  assert.equal(mid.drones.length, 1);
  const d = mid.drones[0];
  assert.ok(Math.abs(d.x - 101) < 0.2 && Math.abs(d.y - 11) < 0.2, `eased: x ${d.x}, y ${d.y}`);
  assert.ok(d.dive > 0 && d.dive < 1, 'the dive share eases too');
  assert.equal(d.side, 0);
  v.applySnap(snap(5.2, { drones: [] }), 100.2);
  assert.equal(v.frame(100.35).drones.length, 0, 'gone once its last snapshot is drawn');
});
