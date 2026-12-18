import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { STAMP_FLOATS, STAMP_SIDE1, createTank } from '../src/sim/drive.js';
import { orderMove, stepMatch, drainEvents } from '../src/sim/match.js';
import {
  MAX_MESSAGE_BYTES, MAX_IDS, parseClientMessage, encodeFull, encodeSnap, decodeSnap, decodeFull,
} from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch } from './helpers/hq.js';

const level = fixtureLevel();
const freshMatch = () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 7 });
const wire = (msg) => JSON.parse(JSON.stringify(msg)); // what the other end receives

test('malformed or unknown messages parse to null', () => {
  const bad = [
    undefined, null, 42, {}, [], // not text
    '', 'nope', '{', '[]', 'null', '42', '"play"', '{"type":5}', '{"kind":"play"}',
    '{"type":"dance"}', '{"type":"PLAY"}', '{"type":"toString"}', '{"type":"__proto__"}',
    // hello: a token must be a string of 8-64 letters, digits, '_' or '-'
    '{"type":"hello","token":123}', '{"type":"hello","token":"short"}', '{"type":"hello","token":"has/slash-in-it"}',
    `{"type":"hello","token":"${'a'.repeat(65)}"}`,
    // move
    '{"type":"move","ids":"1","x":1,"z":2}', '{"type":"move","ids":[],"x":1,"z":2}', '{"type":"move","ids":[1.5],"x":1,"z":2}',
    '{"type":"move","ids":["1"],"x":1,"z":2}', '{"type":"move","ids":[null],"x":1,"z":2}', '{"type":"move","ids":[1],"x":"1","z":2}',
    '{"type":"move","ids":[1],"x":1}', '{"type":"move","ids":[1],"x":1e400,"z":2}', '{"type":"move","ids":[1],"x":1,"z":null}',
    '{"type":"move","ids":{"0":1,"length":1},"x":1,"z":2}', '{"type":"move","ids":[1e300],"x":1,"z":2}',
    `{"type":"move","ids":[${Array.from({ length: MAX_IDS + 1 }, (_, i) => i + 1)}],"x":1,"z":2}`,
    // attack
    '{"type":"attack","ids":[1]}', '{"type":"attack","ids":[1],"target":"6"}', '{"type":"attack","ids":[1],"target":6.5}',
    '{"type":"attack","ids":"all","target":6}',
    // buy: only the two kinds
    '{"type":"buy"}', '{"type":"buy","kind":"tank"}', '{"type":"buy","kind":["light"]}', '{"type":"buy","kind":"__proto__"}',
    // too long, even when it would parse
    `{"type":"play","pad":"${'x'.repeat(MAX_MESSAGE_BYTES)}"}`,
  ];
  for (const text of bad) assert.equal(parseClientMessage(text), null, String(text));

  // The good ones, with only the known fields kept.
  assert.deepEqual(parseClientMessage('{"type":"hello"}'), { type: 'hello', token: null, v: 1 });
  assert.deepEqual(parseClientMessage('{"type":"hello","token":"abcDEF12-_x"}'), { type: 'hello', token: 'abcDEF12-_x', v: 1 });
  assert.deepEqual(parseClientMessage('{"type":"play","extra":{"a":1}}'), { type: 'play' });
  assert.deepEqual(parseClientMessage('{"type":"rematch"}'), { type: 'rematch' });
  assert.deepEqual(parseClientMessage('{"type":"move","ids":[1,2],"x":10.5,"z":-3}'), { type: 'move', ids: [1, 2], x: 10.5, z: -3 });
  assert.deepEqual(parseClientMessage('{"type":"attack","ids":[1],"target":6}'), { type: 'attack', ids: [1], target: 6 });
  assert.deepEqual(parseClientMessage('{"type":"buy","kind":"heavy","side":1}'), { type: 'buy', kind: 'heavy' });
  assert.deepEqual(parseClientMessage('{"type":"buy","kind":"light"}'), { type: 'buy', kind: 'light' });
  const proto = parseClientMessage('{"type":"play","__proto__":{"polluted":true}}');
  assert.deepEqual(proto, { type: 'play' });
  assert.equal({}.polluted, undefined);
});

test('snap round-trips tank tuples', () => {
  const match = freshMatch();
  // Known values on two tanks, one of each side; float noise beyond the rounding is dropped.
  const a = match.tanks.find((t) => t.side === 0), b = match.tanks.find((t) => t.side === 1);
  Object.assign(a, { x: 101.234567, z: 140.987654, heading: 1.2345678, turret: -2.3456789, hp: 85, mud: 0.4567 });
  Object.assign(b, { x: 130.5, z: 120.25, heading: -3.1, turret: 3.1, hp: 260, mud: 0 });
  for (const t of match.tanks) if (t.side === 1 && t !== b) Object.assign(t, { x: 125, z: 125 }); // all in a's vision (fog of war, test below)
  assert.equal(orderMove(match, 0, [a.id], a.x + 40, a.z).ok, true);
  for (let i = 0; i < 30; i++) stepMatch(match); // a few stamps
  drainEvents(match);
  const count = match.tracks.count;
  assert.ok(count >= 2, 'the moving tank left stamps');

  const snap = decodeSnap(wire(encodeSnap(match, [{ type: 'halted', id: a.id }], 1, 0)));
  assert.equal(snap.type, 'snap');
  assert.equal(snap.tanks.length, match.tanks.length);
  for (const t of match.tanks) {
    const u = snap.tanks.find((k) => k.id === t.id);
    assert.ok(u, `tank ${t.id} in the snap`);
    assert.equal(u.side, t.side);
    assert.equal(u.kind, t.kind);
    assert.ok(Math.abs(u.x - t.x) <= 0.005 && Math.abs(u.z - t.z) <= 0.005, 'position to the centimetre');
    assert.ok(Math.abs(u.heading - t.heading) <= 0.0005 && Math.abs(u.turret - t.turret) <= 0.0005, 'angles to a milliradian');
    assert.ok(Math.abs(u.hp - t.hp) <= 0.005);
    assert.ok(Math.abs(u.mud - t.mud) <= 0.0005);
  }
  assert.ok(Math.abs(snap.t - match.time) < 1e-3);
  for (const k of ['points', 'capture', 'score']) assert.equal(k in snap, false, `snap has no ${k}`);
  assert.equal(typeof snap.time, 'number'); // the duel clock: seconds left
  assert.deepEqual(snap.events, [{ type: 'halted', id: a.id }]);

  // Routes only for the receiving side's own tanks: the moving tank has its path and dest.
  const own = match.tanks.filter((t) => t.side === 0).map((t) => t.id).sort();
  assert.deepEqual(Object.keys(snap.routes).map(Number).sort(), own);
  const ra = snap.routes[a.id];
  assert.ok(ra.dest && Math.abs(ra.dest.x - a.dest.x) < 0.05 && Math.abs(ra.dest.z - a.dest.z) < 0.05);
  assert.ok(Array.isArray(ra.path) && ra.path.length >= 1 && ra.path.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z)));
  assert.equal(ra.target, null);
  assert.equal(ra.sight, null, 'no target, no sight to tell');
  a.target = 999; a.sight = false; // whether it sees its attack target (combat.js; the ring is dashed while false)
  assert.equal(decodeSnap(wire(encodeSnap(match, [], count, 0))).routes[a.id].sight, false);
  a.target = null; a.sight = null;
  const enemyView = decodeSnap(wire(encodeSnap(match, [], count, 1)));
  assert.ok(Object.keys(enemyView.routes).every((id) => match.tanks.find((t) => t.id === Number(id)).side === 1));
  assert.deepEqual(decodeSnap(wire(encodeSnap(match, [], count, null))).routes, {});

  // Stamps from the given index on, STAMP_FLOATS numbers each.
  assert.equal(snap.stamps.from, 1);
  assert.equal(snap.stamps.stride, STAMP_FLOATS);
  assert.equal(snap.stamps.data.length, (count - 1) * STAMP_FLOATS);
  for (let i = 0; i < snap.stamps.data.length; i++) {
    const want = i % STAMP_FLOATS === 4 ? (match.tracks.data[STAMP_FLOATS + i] | 0) & ~STAMP_SIDE1 : match.tracks.data[STAMP_FLOATS + i]; // the side bit stays off the wire (#167)
    assert.ok(Math.abs(snap.stamps.data[i] - want) <= 0.005, `stamp float ${i}`);
  }
  assert.equal(decodeSnap(wire(encodeSnap(match, [], count, 0))).stamps.data.length, 0, 'nothing new');
});

test('full carries wrecks, craters, shells, stamps, and result', () => {
  const match = freshMatch();
  for (let i = 0; i < 10; i++) stepMatch(match);
  match.wrecks.push({ id: 99, side: 1, kind: 'heavy', x: 200.123, z: 130.456, heading: 0.5, turret: 1.5 });
  match.craters.push({ x: 210.5, z: 133.25, r: 1.2 });
  match.shells.push({ id: 100, from: { x: 1, y: 2, z: 3 }, to: { x: 4, y: 5, z: 6 }, t0: 0.3, flight: 0.5, hit: true, shooter: 1, target: 6, damage: 15 });
  match.result = { winner: 0, reason: 'base' };
  const full = decodeFull(wire(encodeFull(match, null)));
  assert.equal(full.type, 'full');
  assert.equal(full.mode, 'duel');
  assert.equal(full.tanks.length, match.tanks.length);
  assert.deepEqual(full.wrecks, [{ id: 99, side: 1, kind: 'heavy', x: 200.12, z: 130.46, heading: 0.5, turret: 1.5 }]);
  assert.deepEqual(full.craters, [{ x: 210.5, z: 133.25, r: 1.2 }]);
  assert.deepEqual(full.shells, [{ id: 100, from: { x: 1, y: 2, z: 3 }, to: { x: 4, y: 5, z: 6 }, t0: 0.3, flight: 0.5, arc: 0, splash: 0, lob: false, aa: false }]);
  for (const k of ['points', 'capture', 'score']) assert.equal(k in full, false, `full has no ${k}`);
  const snap = decodeSnap(wire(encodeSnap(match, [], 0, 0)));
  assert.deepEqual(full.result, { winner: 0, reason: 'base' });
  assert.equal(full.stamps.from, 0);
  assert.equal(full.stamps.data.length, match.tracks.count * STAMP_FLOATS);
  assert.ok(Object.keys(wire(encodeFull(match, 0)).routes).length > 0);
});

// side null: these read the wire format; what a player is told under the fog is tests/fog_memory.test.js
test('full carries soot tuples and decodeFull returns objects; the soot event is rounded', () => {
  const match = freshMatch();
  match.soot.push({ x: 100.12345, z: 50.5, r: 3.7 }, { x: 1, z: 2, r: 14 });
  const full = decodeFull(wire(encodeFull(match, null)));
  assert.deepEqual(full.soot, [{ x: 100.123, z: 50.5, r: 3.7 }, { x: 1, z: 2, r: 14 }]);
  const e = wire(encodeSnap(match, [{ type: 'soot', x: 100.12345, z: 50.5, r: 3.7 }], 0, null)).events[0];
  assert.deepEqual(e, { type: 'soot', x: 100.123, z: 50.5, r: 3.7 });
  assert.deepEqual(full.soot[0], { x: e.x, z: e.z, r: e.r }, 'event and full state agree by position');
});

test('a crater reads the same in its event and in a later full state (the page matches them by position)', () => {
  const match = freshMatch();
  const crater = { type: 'crater', x: 210.0049, z: 133.0031, r: 1.2 };
  match.craters.push({ x: crater.x, z: crater.z, r: crater.r });
  const snap = wire(encodeSnap(match, [crater], 0, null));
  const full = decodeFull(wire(encodeFull(match, null)));
  const e = snap.events[0];
  assert.deepEqual(full.craters, [{ x: e.x, z: e.z, r: e.r }]);
});

test('the statistics ride in every full state and with the result in the snap that ends the match', () => {
  const match = freshMatch();
  match.stats[0] = { destroyed: 2, lost: 1, shots: 14, hits: 9 };
  match.stats[1] = { destroyed: 1, lost: 2, shots: 11, hits: 4, bought: 3 };
  const want = [{ destroyed: 2, lost: 1, shots: 14, hits: 9, bought: 0, salvaged: 0 }, { destroyed: 1, lost: 2, shots: 11, hits: 4, bought: 3, salvaged: 0 }];
  // during the match a player gets its own entry only (fog of war), without destroyed and hits (they would count kills and
  // hits in the fog, story 01's Scorpion), a spectator both in full
  const own = ({ destroyed, hits, ...rest }) => rest;
  assert.deepEqual(decodeFull(wire(encodeFull(match, 0))).stats, [own(want[0]), null]);
  assert.deepEqual(decodeFull(wire(encodeFull(match, 1))).stats, [null, own(want[1])]);
  assert.deepEqual(decodeFull(wire(encodeFull(match, null))).stats, want);
  assert.deepEqual(Object.keys(decodeFull(wire(encodeFull(match, 0))).stats[0]).sort(), ['bought', 'lost', 'salvaged', 'shots']);
  // with the result: the same numbers for both players, and the ending snap's 'ended' event carries them
  match.result = { winner: 0, reason: 'base' };
  assert.deepEqual(decodeFull(wire(encodeFull(match, 0))).stats, want);
  assert.deepEqual(decodeFull(wire(encodeFull(match, 1))).stats, want);
  const snap = decodeSnap(wire(encodeSnap(match, [{ type: 'halted', id: 5 }, { type: 'ended', winner: 0, reason: 'base' }], 0, 1)));
  assert.deepEqual(snap.events[0], { type: 'halted', id: 5 });
  assert.deepEqual(snap.events[1], { type: 'ended', winner: 0, reason: 'base', stats: want });
  assert.equal(snap.stats, undefined, 'not in every snap');
  // a match object without statistics (an older server's) encodes null
  delete match.stats;
  assert.equal(decodeFull(wire(encodeFull(match, 0))).stats, null);
});

test('money and rates: a player gets its own side\'s in every full state and snap, a spectator both', () => {
  const match = freshMatch();
  match.money = [123.456789, 47.1];
  match.rate = [14, 5];
  const money = [123.46, 47.1], rate = [14, 5];
  for (const side of [0, 1]) {
    const own = (arr) => arr.map((v, i) => (i === side ? v : null));
    const full = decodeFull(wire(encodeFull(match, side)));
    assert.deepEqual(full.money, own(money));
    assert.deepEqual(full.rate, own(rate));
    const snap = decodeSnap(wire(encodeSnap(match, [], 0, side)));
    assert.deepEqual(snap.money, own(money));
    assert.deepEqual(snap.rate, own(rate));
  }
  assert.deepEqual(decodeFull(wire(encodeFull(match, null))).money, money);
});

test('tank tuple carries tow and auto; decodeFull restores them; full wrecks exclude the towed one', () => {
  const m = freshMatch();
  m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: 100, z: 141, heading: 0 }));
  const s = m.tanks.at(-1);
  s.auto = true;
  s.tow = { id: 900, side: 1, kind: 'heavy', x: 90.123, z: 141.456, heading: 0.789, turret: 0.789 };
  m.wrecks.push({ id: 901, side: 1, kind: 'light', x: 200, z: 141, heading: 0, turret: 0 });
  const full = decodeFull(wire(encodeFull(m, 0)));
  const t = full.tanks.find((k) => k.id === s.id);
  assert.deepEqual(t.tow, { id: 900, side: 1, kind: 'heavy', x: 90.12, z: 141.46, heading: 0.789, lift: 1, turret: 0.789 }, 'the tow pose round-trips');
  assert.equal(encodeFull(m, 0).tanks.find((k) => k[0] === s.id)[9].length, 8, 'tow tuple has 8 entries (pose, lift, turret)');
  assert.equal(t.auto, true);
  assert.equal(full.tanks.find((k) => k.id !== s.id).tow, null);
  assert.equal(full.tanks.find((k) => k.id !== s.id).auto, false);
  assert.deepEqual(full.wrecks.map((w) => w.id), [901]);
  assert.equal(full.stats[0].salvaged, 0);
  const snap = decodeSnap(wire(encodeSnap(m, [], 0, 0)));
  assert.deepEqual(snap.tanks.find((k) => k.id === s.id).tow, { id: 900, side: 1, kind: 'heavy', x: 90.12, z: 141.46, heading: 0.789, lift: 1, turret: 0.789 });
});

test('parseClientMessage accepts salvage and auto, rejects on:"yes", wreck:0 and ids over MAX_IDS', () => {
  assert.deepEqual(parseClientMessage('{"type":"salvage","ids":[3,4],"wreck":9,"x":1}'), { type: 'salvage', ids: [3, 4], wreck: 9 });
  assert.deepEqual(parseClientMessage('{"type":"auto","ids":[3],"on":true}'), { type: 'auto', ids: [3], on: true });
  assert.deepEqual(parseClientMessage('{"type":"auto","ids":[3],"on":false}'), { type: 'auto', ids: [3], on: false });
  assert.deepEqual(parseClientMessage('{"type":"buy","kind":"salvage"}'), { type: 'buy', kind: 'salvage' });
  const many = Array.from({ length: MAX_IDS + 1 }, (_, i) => i + 1);
  for (const bad of [
    '{"type":"auto","ids":[3],"on":"yes"}', '{"type":"auto","ids":[3],"on":1}', '{"type":"auto","ids":[3]}',
    '{"type":"salvage","ids":[3],"wreck":0}', '{"type":"salvage","ids":[3],"wreck":-4}', '{"type":"salvage","ids":[3],"wreck":1.5}', '{"type":"salvage","ids":[3]}',
    `{"type":"salvage","ids":[${many}],"wreck":4}`, `{"type":"auto","ids":[${many}],"on":true}`,
  ]) assert.equal(parseClientMessage(bad), null, bad);
});

test('the removed toggle message is ignored and the tank tuple has repair at index 12', () => {
  assert.equal(parseClientMessage({ type: 'auto' + 'Repair', ids: [1], on: true }), null);
  const level = fixtureLevel();
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel' });
  m.tanks = [createTank({ id: 1, side: 0, kind: 'light', x: 0, z: 0, heading: 0 })];
  m.tanks[0].repair = { phase: 'in', k: 0 };
  const tuple = encodeFull(m, null).tanks[0];
  assert.equal(tuple.length, 18); // story 01 appended deploy and unfold (0 and 0 for every kind but the Scorpion), Task 9 the serial, #169 the rank, #242 upgraded
  assert.deepEqual(tuple[12], [1, 0, 0, 0, 0]); // #242: phase, k, then the bay's id, the upgrade's share and the upgrade flag
  assert.deepEqual(tuple.slice(13), [0, 0, 0, 0, 0]);
});

test('the tank tuple has the serial (Task 9) at 15 and ends with the rank (#169); snap and full decode them, the old fields keep their indices', () => {
  const level = fixtureLevel();
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel' });
  m.tanks = [createTank({ id: 4, side: 1, kind: 'heavy', x: 10, z: 20, heading: 0.5, serial: 12 })];
  m.tanks[0].rank = 2;
  const tuple = wire(encodeFull(m, null)).tanks[0];
  assert.equal(tuple.length, 18);
  assert.equal(tuple[16], 2);
  assert.equal(decodeSnap(wire(encodeSnap(m, [], 0, null))).tanks[0].rank, 2);
  assert.deepEqual(tuple.slice(0, 3), [4, 1, 'heavy']);
  assert.deepEqual([tuple[3], tuple[4], tuple[5]], [10, 20, 0.5]);
  assert.equal(tuple[15], 12);
  assert.equal(decodeFull(wire(encodeFull(m, null))).tanks[0].serial, 12);
  assert.equal(decodeSnap(wire(encodeSnap(m, [], 0, null))).tanks[0].serial, 12);
  const old = tuple.slice(0, 15); // a tuple without it (never on the wire: the protocol version differs) decodes to 0
  assert.equal(decodeSnap({ tanks: [old], shells: [] }).tanks[0].serial, 0);
});
