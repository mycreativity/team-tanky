// Fog memory (story 14): src/sim/fog_memory.js, what the protocol sends through it, and the lobby keeping it.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, stepMatch } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';
import { STAMP_FLOATS } from '../src/sim/drive.js';
import { eventVisibleTo } from '../src/sim/vision.js';
import { createFogMemory, RECHECK_S, WRECK_MOVE_S } from '../src/sim/fog_memory.js';
import { encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }); // flat: only distance hides
const R = RULES.vision.light;
const wire = (m) => JSON.parse(JSON.stringify(m));

/** One light tank per side at the given spots, the HQs far off, no scrap; side 0's memory updated once. */
function setup(a, b, extra = {}) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3, scrap: false, ...extra });
  m.tanks = [m.tanks.find((t) => t.side === 0), m.tanks.find((t) => t.side === 1)];
  Object.assign(m.tanks[0], { kind: 'light', ...a });
  Object.assign(m.tanks[1], { kind: 'light', ...b });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const mem = createFogMemory(0);
  mem.update(m);
  return { m, mem, own: m.tanks[0], foe: m.tanks[1] };
}

function building(m, x, z, extra = {}) {
  const s = { id: STRUCTURE_ID + m.structures.length, side: 1, kind: 'workshop', x, z, heading: 0, length: 10, width: 8, height: 5, hp: 100, built: 1, level: 1, upgrade: 0, ruin: false, seen: [false, true], hitAt: null, ...extra };
  m.structures.push(s);
  return s;
}

test('memory set on sight, frozen when unseen, cleared when the spot is seen again', () => {
  const { m, mem, own, foe } = setup({ x: 100, z: 100 }, { x: 120, z: 100, heading: 1, turret: 2 });
  assert.equal(mem.ghosts.length, 0, 'seen now: live, no ghost');
  foe.x = 160; mem.update(m);
  assert.equal(mem.ghosts.length, 0, 'it drove off inside the vision: no ghost where it was');
  foe.x = 120; mem.update(m);
  own.x = -100; foe.x = 400; foe.heading = 3; foe.hp = 1; // the own tank left (or fell): the fog closes over it
  mem.update(m);
  assert.equal(mem.ghosts.length, 1);
  const g = mem.ghosts[0];
  assert.deepEqual([g.id, g.x, g.z, g.heading, g.turret, g.memory], [foe.id, 120, 100, 1, 2, true], 'frozen where it was last seen');
  assert.notEqual(g.hp, 1, 'its hp as seen');
  own.x = 300; // 180 m from (120, 100)
  mem.update(m);
  assert.equal(mem.ghosts.length, 1, 'its spot unseen: kept');
  own.x = 115;
  mem.update(m);
  assert.equal(mem.ghosts.length, 0, 'its spot seen and it is not there: gone, no stale ghost');
  own.x = 400 - R / 2;
  mem.update(m);
  assert.equal(mem.ghosts.length, 0, 'seen live again');
});

test('a unit never seen leaves nothing; a dead one stays as last seen until its spot is seen', () => {
  const { m, mem, own, foe } = setup({ x: 100, z: 100 }, { x: 400, z: 100 });
  mem.update(m);
  assert.equal(mem.ghosts.length, 0, 'no information from the fog');
  foe.x = 110; mem.update(m);
  own.x = -100; m.tanks.splice(1, 1); // the own tank pulled back; the enemy killed in the fog
  mem.update(m);
  assert.equal(mem.ghosts.length, 1);
  own.x = 300; mem.update(m);
  assert.equal(mem.ghosts.length, 1, 'its spot unseen: still drawn as last seen');
  own.x = 110; mem.update(m);
  assert.equal(mem.ghosts.length, 0, 'its spot seen: gone');
});

test('buildings: state frozen in the fog, ruin only after re-sight, never-seen ones unknown', () => {
  const { m, mem, own } = setup({ x: 100, z: 100 }, { x: 900, z: 900 });
  const s = building(m, 140, 100, { built: 0.4, hp: 50 });
  const hidden = building(m, 500, 500);
  mem.update(m);
  assert.deepEqual(mem.structures.map((k) => [k.id, k.built, k.memory]), [[s.id, 0.4, false]], 'the seen one live, the other unknown');
  own.x = -300; // away
  s.built = 1; s.hp = 10;
  mem.update(m);
  assert.deepEqual(mem.structures.map((k) => [k.built, k.hp, k.ruin, k.memory]), [[0.4, 50, false, true]], 'rising and damaged as last seen');
  s.hp = 0; s.ruin = true; s.seen = [true, true];
  hidden.ruin = true; hidden.seen = [true, true];
  mem.update(m);
  assert.equal(mem.structures[0].ruin, false, 'the ruin is not known yet');
  assert.equal(mem.structures.length, 1, 'a ruin made in the fog of a building never seen: unknown');
  own.x = 100;
  mem.update(m);
  assert.deepEqual(mem.structures.map((k) => [k.ruin, k.memory]), [[true, false]], 'seen again: the ruin replaces the building');
});

test('scrap pickup and wrecks show only after re-sight; an own wreck is known where it fell', () => {
  const { m, mem, own } = setup({ x: 100, z: 100 }, { x: 900, z: 900 });
  m.wrecks.push({ id: 100000, side: null, kind: 'light', x: 300, z: 100, heading: 0, turret: 0 });
  const mem2 = createFogMemory(0);
  mem2.update(m);
  assert.deepEqual(mem2.wrecks.map((w) => w.id), [100000], 'the level scrap is known from the start');
  m.wrecks.splice(0, 1); // picked up in the fog
  mem2.settle(); mem2.update(m);
  assert.deepEqual(mem2.wrecks.map((w) => w.id), [100000], 'still there under the fog');
  assert.equal(mem2.wrecksChanged, false);
  own.x = 290;
  mem2.update(m);
  assert.deepEqual(mem2.wrecks, [], 'seen again: gone');
  assert.equal(mem2.wrecksChanged, true);
  m.wrecks.push({ id: 77, side: 1, kind: 'light', x: -200, z: 100, heading: 0, turret: 0 }); // an enemy wreck in the fog
  m.wrecks.push({ id: 78, side: 0, kind: 'light', x: -300, z: 100, heading: 0, turret: 0 }); // an own one where the unit fell
  mem.update(m);
  assert.deepEqual(mem.wrecks.map((w) => w.id), [78]);
  own.x = -190;
  mem.update(m);
  assert.deepEqual(mem.wrecks.map((w) => w.id).sort(), [77, 78]);
});

test('craters, soot and track stamps made in the fog come once seen, the seen ones at once and once', () => {
  const { m, mem, own } = setup({ x: 100, z: 100 }, { x: 900, z: 900 });
  m.craters.push({ x: 110, z: 100, r: 2 }, { x: 400, z: 100, r: 3 });
  m.soot.push({ x: 400, z: 120, r: 1 });
  const add = (x, z) => { const o = m.tracks.count * STAMP_FLOATS; m.tracks.data.set([x, z, 0, 0, 1], o); m.tracks.count++; };
  const base = mem.tracks.count;
  add(105, 100); add(400, 100);
  m.time += RECHECK_S;
  mem.update(m);
  assert.deepEqual(mem.craters.map((c) => c.x), [110]);
  assert.equal(mem.soot.length, 0);
  assert.equal(mem.fresh.length, 0, 'a seen crater came as its own event');
  assert.equal(mem.tracks.count, base + 1, 'only the seen stamp');
  own.x = 390;
  mem.settle();
  m.time += RECHECK_S;
  mem.update(m);
  assert.deepEqual(mem.craters.map((c) => c.x), [110, 400]);
  assert.deepEqual(mem.fresh.map((e) => e.type).sort(), ['crater', 'soot']);
  assert.equal(mem.tracks.count, base + 2);
  mem.settle(); m.time += RECHECK_S;
  mem.update(m);
  assert.equal(mem.fresh.length, 0, 'told once');
});

test('the enemy HQ is a building like any other: unknown until seen, then as last seen', () => {
  const { m, mem, own } = setup({ x: 100, z: 100 }, { x: 900, z: 900 });
  const hq = hqOf(m, 1), known = () => mem.structures.filter((s) => s.kind === 'hq').map((s) => [s.id, s.hp]);
  mem.update(m);
  assert.deepEqual(known(), [], 'never seen: its place is not told');
  hq.x = 130; hq.z = 100;
  mem.update(m);
  const full = hq.hp;
  own.x = -500; hq.hp = 5;
  mem.update(m);
  assert.deepEqual(known(), [[hq.id, full]]);
});

test('events from the fog are not told: destructions, pickups, craters, building news', () => {
  const { m } = setup({ x: 100, z: 100 }, { x: 900, z: 900 });
  const s = building(m, 600, 600);
  const far = { x: 600, z: 100 };
  assert.equal(eventVisibleTo(m, 0, { type: 'destroyed', id: 5, side: 1, kind: 'light', ...far }), false);
  assert.equal(eventVisibleTo(m, 0, { type: 'destroyed', id: 5, side: 0, kind: 'light', ...far }), true, 'an own loss always');
  assert.equal(eventVisibleTo(m, 0, { type: 'destroyed', id: hqOf(m, 1).id, side: 1, kind: 'hq', ...far }), false, 'an HQ too');
  assert.equal(eventVisibleTo(m, 0, { type: 'destroyed', id: 5, side: 1, kind: 'light', x: 110, z: 100 }), true);
  assert.equal(eventVisibleTo(m, 0, { type: 'crater', ...far, r: 2 }), false);
  assert.equal(eventVisibleTo(m, 0, { type: 'dropped', ...far }), false);
  assert.equal(eventVisibleTo(m, 0, { type: 'towed', id: m.tanks[1].id, side: 1, wreck: 1 }), false);
  s.seen = [true, true];
  assert.equal(eventVisibleTo(m, 0, { type: 'finished', id: s.id, side: 1 }), false, 'seen once is not seen now');
  assert.equal(eventVisibleTo(null, null, { type: 'crater', ...far }), true, 'a spectator: all');
});

test('protocol: a player gets the memory, a reconnect gets it back, a spectator gets everything live', () => {
  const { m, mem, own, foe } = setup({ x: 100, z: 100 }, { x: 120, z: 100 });
  const s = building(m, 140, 100);
  m.wrecks.push({ id: 66, side: 1, kind: 'light', x: 500, z: 500, heading: 0, turret: 0 });
  mem.update(m);
  foe.x = 600; own.x = -100; s.hp = 1; hqOf(m, 1).hp = 3;
  mem.update(m);
  const before = JSON.stringify(wire({ tanks: m.tanks, structures: m.structures, wrecks: m.wrecks}));
  const f = decodeFull(wire(encodeFull(m, 0, 'playing', null, mem)));
  assert.deepEqual(f.ghosts.map((g) => [g.id, g.x, g.memory]), [[foe.id, 120, true]]);
  assert.ok(foe.serial > 0);
  assert.equal(f.ghosts[0].serial, foe.serial, 'a remembered enemy keeps its number (Task 9)');
  assert.deepEqual(f.tanks.map((t) => t.id), [own.id], 'the hidden enemy is not sent live');
  assert.deepEqual(f.structures.filter((k) => k.side === 1).map((k) => [k.id, k.hp, k.memory]), [[s.id, 100, true]], 'the building as remembered, no HQ: it was never seen');
  assert.deepEqual(f.wrecks, [], 'a wreck never seen is not sent');
  assert.equal(f.stamps.data.length, mem.tracks.count * STAMP_FLOATS, 'stamps from the side\'s own log');
  mem.settle();
  const snap = decodeSnap(wire(encodeSnap(m, [], 0, 0, mem)));
  assert.equal(snap.ghosts.length, 1);
  assert.equal(snap.wrecks, undefined, 'wrecks only when they changed');
  const all = decodeFull(wire(encodeFull(m, null, null, null, mem)));
  assert.equal(all.ghosts.length, 0, 'a spectator has no memory');
  assert.deepEqual(all.tanks.map((t) => t.id).sort(), [own.id, foe.id].sort());
  assert.equal(all.structures.find((k) => k.id === s.id).hp, 1);
  assert.equal(all.wrecks.length, 1);
  assert.equal(JSON.stringify(wire({ tanks: m.tanks, structures: m.structures, wrecks: m.wrecks})), before, 'the memory never writes to the match');
});

test('determinism: a match stepped with a memory updating beside it is the same as one without', () => {
  const run = (withMemory) => {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 9 });
    const mems = withMemory ? [createFogMemory(0), createFogMemory(1)] : [];
    for (let i = 0; i < 600; i++) { stepMatch(m); if (i % 2) for (const k of mems) k.update(m); }
    return JSON.stringify({ t: m.tanks.map((t) => [t.id, t.x, t.z, t.hp]), w: m.wrecks, c: m.craters, n: m.tracks.count });
  };
  assert.equal(run(true), run(false));
});

test('a wreck shoved from a seen spot into the fog leaves no ghost in sight; moves are sent at most every WRECK_MOVE_S', () => {
  const { m, mem, own } = setup({ x: 100, z: 100 }, { x: 900, z: 900 });
  const w = { id: 55, side: 1, kind: 'light', x: 120, z: 100, heading: 0, turret: 0 };
  m.wrecks.push(w);
  mem.update(m); mem.settle();
  w.x = 125; mem.update(m);
  assert.equal(mem.wrecks[0].x, 125, 'the known list follows at once (a full sends it)');
  assert.equal(mem.wrecksChanged, false, 'a move right after the last list waits');
  m.time += 0.25; w.x = 130; mem.update(m);
  assert.equal(mem.wrecksChanged, false, 'the next move waits');
  m.time += WRECK_MOVE_S; mem.update(m);
  assert.equal(mem.wrecksChanged, true, 'and goes out after WRECK_MOVE_S, at its last spot');
  assert.equal(mem.wrecks[0].x, 130);
  mem.settle();
  w.x = 400; // shoved off into the fog (no update while it went)
  mem.update(m);
  assert.deepEqual(mem.wrecks, [], 'not at its seen spot any more: gone from sight');
  assert.equal(mem.wrecksChanged, true);
  own.x = 390; mem.update(m);
  assert.deepEqual(mem.wrecks.map((k) => k.x), [400], 'seen where it is now');
});

test('after the result a player gets everything live: no ghosts, live buildings, wrecks and HQ', () => {
  const { m, mem, own, foe } = setup({ x: 100, z: 100 }, { x: 120, z: 100 });
  const s = building(m, 140, 100);
  mem.update(m);
  foe.x = 600; own.x = -100; s.hp = 1; hqOf(m, 1).hp = 3;
  m.wrecks.push({ id: 66, side: 1, kind: 'light', x: 500, z: 500, heading: 0, turret: 0 });
  mem.update(m); mem.settle();
  m.result = { winner: 0, reason: 'base' };
  const f = decodeFull(wire(encodeFull(m, 0, 'ended', null, mem)));
  assert.equal(f.ghosts.length, 0);
  assert.deepEqual(f.tanks.map((t) => t.id), [own.id], 'units: what the side sees now, as before');
  const live = (id) => f.structures.find((k) => k.id === id);
  assert.equal(live(s.id).hp, 1);
  assert.equal(live(s.id).memory, undefined);
  assert.deepEqual(f.wrecks.map((w) => w[0] ?? w.id), [66]);
  assert.equal(live(hqOf(m, 1).id).hp, 3, 'the HQ never seen before too');
  assert.equal(f.stamps.data.length, m.tracks.count * STAMP_FLOATS, 'the match\'s own log');
  const snap = decodeSnap(wire(encodeSnap(m, [], mem.tracks.count, 0, mem)));
  assert.equal(snap.ghosts.length, 0);
  assert.deepEqual(snap.wrecks.map((w) => w.id), [66], 'the snap that ends the match carries the live wrecks');
  assert.equal(snap.stamps.from, mem.tracks.count, 'its stamps still follow on from the side\'s own log');
});

test('felled pines (issue #33): one seen falling is known at once, one felled in the fog only once its spot is seen, told once', () => {
  const lv = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5), props: [{ kind: 'pine_dense_a', x: 112, z: 100 }, { kind: 'pine_dense_a', x: 400, z: 100 }] });
  const m = hqMatch(lv, buildNavGrid(lv), { mode: 'duel', seed: 3, scrap: false });
  m.tanks = [m.tanks.find((t) => t.side === 0), m.tanks.find((t) => t.side === 1)];
  Object.assign(m.tanks[0], { kind: 'light', x: 100, z: 100 });
  Object.assign(m.tanks[1], { kind: 'light', x: 900, z: 900 });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const mem = createFogMemory(0);
  mem.update(m);
  const [near, far] = lv.props;
  m.felled.push({ id: near.id, t: 1, dx: 1, dz: 0 }, { id: far.id, t: 1, dx: 0, dz: 1 });
  assert.equal(eventVisibleTo(m, 0, { type: 'felled', id: near.id, x: near.x, z: near.z }), true);
  assert.equal(eventVisibleTo(m, 0, { type: 'felled', id: far.id, x: far.x, z: far.z }), false, 'a fall in the fog is not told');
  m.time += RECHECK_S;
  mem.update(m);
  assert.deepEqual(mem.felled, [{ id: near.id, t: 1, dx: 1, dz: 0 }]);
  assert.equal(mem.fresh.length, 0, 'the seen one came as its own event');
  const before = mem.felled;
  m.tanks[0].x = 390;
  mem.settle(); m.time += RECHECK_S;
  mem.update(m);
  assert.notEqual(mem.felled, before, 'a new list: the view sees the change');
  assert.deepEqual(mem.felled.map((f) => f.id), [near.id, far.id]);
  assert.deepEqual(mem.fresh, [{ type: 'felled', id: far.id, t: 1, dx: 0, dz: 1, x: far.x, z: far.z }], 'with its real start time');
  mem.settle(); m.time += RECHECK_S;
  mem.update(m);
  assert.equal(mem.fresh.length, 0, 'told once');
  assert.deepEqual(wire(encodeFull(m, 0, null, null, mem)).felled.map((r) => r[0]), [near.id, far.id]);
});
