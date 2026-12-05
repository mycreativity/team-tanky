import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { STAMP_FLOATS } from '../src/sim/drive.js';
import { createMatch, orderMove, stepMatch, drainEvents } from '../src/sim/match.js';
import {
  MAX_MESSAGE_BYTES, MAX_IDS, parseClientMessage, encodeFull, encodeSnap, decodeSnap, decodeFull,
} from '../src/net/protocol.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const level = fixtureLevel();
const freshMatch = () => createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 7 });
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
  assert.deepEqual(parseClientMessage('{"type":"hello"}'), { type: 'hello', token: null });
  assert.deepEqual(parseClientMessage('{"type":"hello","token":"abcDEF12-_x"}'), { type: 'hello', token: 'abcDEF12-_x' });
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
  Object.assign(b, { x: 300.5, z: 120.25, heading: -3.1, turret: 3.1, hp: 260, mud: 0 });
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
  assert.deepEqual(snap.capture, match.capture.map(() => ({ owner: null, progress: 0 })));
  assert.deepEqual(snap.score, [0, 0]);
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
    assert.ok(Math.abs(snap.stamps.data[i] - match.tracks.data[STAMP_FLOATS + i]) <= 0.005, `stamp float ${i}`);
  }
  assert.equal(decodeSnap(wire(encodeSnap(match, [], count, 0))).stamps.data.length, 0, 'nothing new');
});

test('full carries wrecks, craters, shells, stamps, the points, their bars, the score and result', () => {
  const match = freshMatch();
  for (let i = 0; i < 10; i++) stepMatch(match);
  match.wrecks.push({ id: 99, side: 1, kind: 'heavy', x: 200.123, z: 130.456, heading: 0.5, turret: 1.5 });
  match.craters.push({ x: 210.5, z: 133.25, r: 1.2 });
  match.shells.push({ id: 100, from: { x: 1, y: 2, z: 3 }, to: { x: 4, y: 5, z: 6 }, t0: 0.3, flight: 0.5, hit: true, shooter: 1, target: 6, damage: 15 });
  match.points = [{ x: 240, z: 141, r: 12.5, size: 'big' }, { x: 240.004, z: 81, r: 8, size: 'small' }, { x: 240, z: 201, r: 8, size: 'small' }];
  match.capture = [{ owner: 0, progress: 0.4567 }, { owner: null, progress: -0.25 }, { owner: 1, progress: -1 }];
  match.score = [12.3456, 0];
  match.result = { winner: 0, reason: 'eliminated' };
  const full = decodeFull(wire(encodeFull(match, 0)));
  assert.equal(full.type, 'full');
  assert.equal(full.mode, 'duel');
  assert.equal(full.tanks.length, match.tanks.length);
  assert.deepEqual(full.wrecks, [{ id: 99, side: 1, kind: 'heavy', x: 200.12, z: 130.46, heading: 0.5, turret: 1.5 }]);
  assert.deepEqual(full.craters, [{ x: 210.5, z: 133.25, r: 1.2 }]);
  assert.deepEqual(full.shells, [{ id: 100, from: { x: 1, y: 2, z: 3 }, to: { x: 4, y: 5, z: 6 }, t0: 0.3, flight: 0.5 }]);
  assert.deepEqual(full.points, [{ x: 240, z: 141, r: 12.5, size: 'big' }, { x: 240, z: 81, r: 8, size: 'small' }, { x: 240, z: 201, r: 8, size: 'small' }]);
  assert.deepEqual(full.capture, [{ owner: 0, progress: 0.457 }, { owner: null, progress: -0.25 }, { owner: 1, progress: -1 }]);
  assert.deepEqual(full.score, [12.346, 0]);
  const snap = decodeSnap(wire(encodeSnap(match, [], 0, 0)));
  assert.deepEqual(snap.capture, full.capture, 'the snap carries the three bars');
  assert.deepEqual(snap.score, full.score);
  assert.equal(snap.points, undefined, 'positions only in the full state');
  assert.deepEqual(full.result, { winner: 0, reason: 'eliminated' });
  assert.equal(full.stamps.from, 0);
  assert.equal(full.stamps.data.length, match.tracks.count * STAMP_FLOATS);
  assert.ok(Object.keys(full.routes).length > 0);
});

test('a crater reads the same in its event and in a later full state (the page matches them by position)', () => {
  const match = freshMatch();
  const crater = { type: 'crater', x: 210.0049, z: 133.0031, r: 1.2 };
  match.craters.push({ x: crater.x, z: crater.z, r: crater.r });
  const snap = wire(encodeSnap(match, [crater], 0, 0));
  const full = decodeFull(wire(encodeFull(match, 0)));
  const e = snap.events[0];
  assert.deepEqual(full.craters, [{ x: e.x, z: e.z, r: e.r }]);
});

test('the statistics ride in every full state and with the result in the snap that ends the match', () => {
  const match = freshMatch();
  match.stats[0] = { destroyed: 2, lost: 1, shots: 14, hits: 9, points: 31.03333333 };
  match.stats[1] = { destroyed: 1, lost: 2, shots: 11, hits: 4, points: 0, bought: 3 };
  const want = [{ destroyed: 2, lost: 1, shots: 14, hits: 9, points: 31.033, bought: 0 }, { destroyed: 1, lost: 2, shots: 11, hits: 4, points: 0, bought: 3 }];
  // the same numbers for both players
  assert.deepEqual(decodeFull(wire(encodeFull(match, 0))).stats, want);
  assert.deepEqual(decodeFull(wire(encodeFull(match, 1))).stats, want);
  // the ending snap's 'ended' event carries them; other events and snaps stay as they were
  const snap = decodeSnap(wire(encodeSnap(match, [{ type: 'captured', side: 0, point: 2 }, { type: 'ended', winner: 0, reason: 'eliminated' }], 0, 1)));
  assert.deepEqual(snap.events[0], { type: 'captured', side: 0, point: 2 });
  assert.deepEqual(snap.events[1], { type: 'ended', winner: 0, reason: 'eliminated', stats: want });
  assert.equal(snap.stats, undefined, 'not in every snap');
  // a match object without statistics (an older server's) encodes null
  delete match.stats;
  assert.equal(decodeFull(wire(encodeFull(match, 0))).stats, null);
});

test('both sides\' money and rates ride in every full state and snap', () => {
  const match = freshMatch();
  match.money = [123.456789, 47.1];
  match.rate = [14, 5];
  for (const side of [0, 1]) {
    const full = decodeFull(wire(encodeFull(match, side)));
    assert.deepEqual(full.money, [123.46, 47.1]);
    assert.deepEqual(full.rate, [14, 5]);
    const snap = decodeSnap(wire(encodeSnap(match, [], 0, side)));
    assert.deepEqual(snap.money, [123.46, 47.1]);
    assert.deepEqual(snap.rate, [14, 5]);
  }
});
