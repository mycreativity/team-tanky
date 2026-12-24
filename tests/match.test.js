import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid, cellIndex, regionAt, speedAt } from '../src/world/navgrid.js';
import { SIM_DT, STAMP_FLOATS, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { unitNumber } from '../src/sim/unit_numbers.js';
import { fixtureLevel, richLevel } from '../tools/level_fixture.js';
import { hqMatch } from './helpers/hq.js';

// ---------------------------------------------------------------------------
// Helpers

/** The default fixture: open grass, bay base at (90.4, 141), massif base at (389.6, 141). */
const flatLevel = fixtureLevel();

/** Hills, mud, rock, trees and a sea channel at x = 260 with one bridge, 14 m wide, at z = 100. */
const bridgeLevel = richLevel();
const BRIDGE = { x: 260, z: 100 };

/** A bridge only 4 m wide on the drivable grid across a sea channel at x = 240, at z = 141. */
const narrowLevel = fixtureLevel({ channel: { x: 240, bridge: { z: 141, width: 6 } } });

const radius = (t) => RULES[t.kind].bodyRadius;

/** The base of a side: the bay base for side 0, the massif base for side 1. */
function baseOf(level, side) {
  return level.bases.find((b) => b.kind === (side === 0 ? 'bay' : 'massif')) ?? level.bases[side];
}

/**
 * A sandbox match on `level` with the tanks `specs` ({side, kind, x, z, heading?}) in place of
 * the starting ones. `opts` go to createMatch: the driving tests with both sides in range of
 * each other pass {combat: false}, so nobody shoots (combat has its own tests).
 */
function matchWith(level, specs, opts = {}) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1, ...opts });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  return m;
}

/** Every pair of live tanks is at least the sum of their body radii apart. */
function assertApart(m, where = '') {
  const live = m.tanks.filter((t) => t.hp > 0);
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j], d = Math.hypot(a.x - b.x, a.z - b.z);
    assert.ok(d >= radius(a) + radius(b) - 1e-9, `${where}: tanks ${a.id} and ${b.id} ${d.toFixed(3)} m apart`);
  }
}

function run(m, seconds) {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) stepMatch(m);
}

// ---------------------------------------------------------------------------
// Start

test('duel start places RULES.duelStart per side on drivable ground near their base', () => {
  for (const level of [flatLevel, bridgeLevel]) {
    const nav = buildNavGrid(level);
    const m = createMatch(level, nav, { mode: 'duel', seed: 3 }); // the HQs at the base sites (#294): the start units in front of them
    assert.equal(m.level, level); assert.equal(m.nav, nav); assert.equal(m.mode, 'duel'); assert.equal(m.time, 0);
    assert.deepEqual(m.scorch, []); assert.deepEqual(m.shells, []); assert.deepEqual(m.craters, []);
    assert.equal(m.result, null);
    assert.deepEqual(m.events.map((e) => [e.type, e.kind, e.side]), [['placed', 'hq', 0], ['placed', 'hq', 1]], 'only the start HQs (#294)'); assert.equal(typeof m.rng, 'function'); assert.equal(m.tracks.count, 0);
    const perSide = RULES.duelStart.light + RULES.duelStart.heavy;
    assert.equal(m.tanks.length, 2 * perSide);
    const ids = new Set(m.tanks.map((t) => t.id));
    assert.equal(ids.size, 2 * perSide);
    assert.ok(m.tanks.every((t) => t.id < m.nextId));
    const centre = { x: (level.bases[0].x + level.bases[1].x) / 2, z: (level.bases[0].z + level.bases[1].z) / 2 };
    for (const side of [0, 1]) {
      const base = baseOf(level, side), mine = m.tanks.filter((t) => t.side === side);
      assert.equal(mine.filter((t) => t.kind === 'light').length, RULES.duelStart.light);
      assert.equal(mine.filter((t) => t.kind === 'heavy').length, RULES.duelStart.heavy);
      for (const t of mine) {
        const where = `${level.name} side ${side} tank ${t.id} at (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`;
        assert.ok(speedAt(nav, t.x, t.z) > 0, `${where}: not drivable`);
        assert.equal(regionAt(nav, t.x, t.z), regionAt(nav, (base.x + centre.x) / 2, (base.z + centre.z) / 2), `${where}: not in the base's region (the base point lies under the HQ since #294: the way to the centre)`);
        assert.ok(Math.hypot(t.x - base.x, t.z - base.z) <= 30, `${where}: too far from its base`);
        assert.ok((t.x - base.x) * (centre.x - base.x) + (t.z - base.z) * (centre.z - base.z) > 0, `${where}: not in front of its base`);
        const face = Math.atan2(centre.z - t.z, centre.x - t.x);
        assert.ok(Math.abs(Math.atan2(Math.sin(t.heading - face), Math.cos(t.heading - face))) < 1e-9, `${where}: not facing the centre`);
        assert.equal(t.turret, t.heading);
        assert.equal(t.hp, RULES[t.kind].hp); assert.equal(t.speed, 0); assert.equal(t.path, null);
      }
    }
    assertApart(m, level.name);
    const sandbox = createMatch(level, nav, { mode: 'sandbox', seed: 3, startHq: true });
    assert.equal(sandbox.mode, 'sandbox');
    assert.deepEqual(sandbox.tanks, m.tanks);
  }
});

// ---------------------------------------------------------------------------
// Avoidance

test('tanks never overlap', () => {
  // Eight tanks from four sides, light and heavy, both sides, all ordered to one point:
  // once each on its own (eight orders to the same point) and once as one group of side 0.
  const P = { x: 240, z: 141 };
  const at = [[200, 136], [200, 146], [280, 136], [280, 146], [235, 181], [245, 181], [235, 101], [245, 101]];
  for (const grouped of [false, true]) {
    const m = matchWith(flatLevel, at.map(([x, z], i) => ({ side: grouped ? 0 : i % 2, kind: i % 3 ? 'light' : 'heavy', x, z })), { combat: false });
    assertApart(m, 'start');
    if (grouped) assert.equal(orderMove(m, 0, m.tanks.map((t) => t.id), P.x, P.z).ok, true);
    else for (const t of m.tanks) assert.deepEqual(orderMove(m, t.side, [t.id], P.x, P.z), { ok: true, dests: { [t.id]: P } });
    for (let i = 0; i < 60 * 30; i++) {
      stepMatch(m);
      assertApart(m, `${grouped ? 'group' : 'single orders'}, step ${i}`);
    }
    for (const t of m.tanks) {
      const d = Math.hypot(t.x - P.x, t.z - P.z);
      assert.ok(t.path === null && t.speed === 0, `${grouped ? 'group' : 'single orders'}: tank ${t.id} still driving, ${d.toFixed(1)} m out`);
      assert.ok(d <= 20, `${grouped ? 'group' : 'single orders'}: tank ${t.id} stopped ${d.toFixed(1)} m from the point`);
    }
  }
});

test('group slots are distinct', () => {
  const home = baseOf(flatLevel, 0);
  // In the open, and next to the deep pocket of sea 45 m south of the bay base.
  for (const P of [{ x: 240, z: 141 }, { x: home.x, z: home.z - 27 }]) {
    const m = matchWith(flatLevel, Array.from({ length: 8 }, (_, i) => ({ side: 0, kind: i % 2 ? 'light' : 'heavy', x: 150 + (i % 4) * 8, z: 130 + Math.floor(i / 4) * 8 })));
    const r = orderMove(m, 0, m.tanks.map((t) => t.id), P.x, P.z);
    assert.equal(r.ok, true);
    const dests = Object.values(r.dests);
    assert.equal(dests.length, 8);
    const region = regionAt(m.nav, m.tanks[0].x, m.tanks[0].z);
    for (let i = 0; i < dests.length; i++) {
      assert.ok(speedAt(m.nav, dests[i].x, dests[i].z) > 0, 'slot on drivable ground');
      assert.equal(regionAt(m.nav, dests[i].x, dests[i].z), region, 'slot in the tanks\' region');
      assert.ok(Math.hypot(dests[i].x - P.x, dests[i].z - P.z) <= 25, 'slot near the point');
      let nearest = Infinity;
      for (let j = 0; j < dests.length; j++) {
        if (j === i) continue;
        const d = Math.hypot(dests[i].x - dests[j].x, dests[i].z - dests[j].z);
        assert.ok(d >= 7, `slots ${i} and ${j} ${d.toFixed(2)} m apart`);
        nearest = Math.min(nearest, d);
      }
      assert.ok(nearest <= 10, `slot ${i}: nearest other slot ${nearest.toFixed(1)} m away (about 8 m)`);
    }
    for (const t of m.tanks) assert.deepEqual(t.dest, r.dests[t.id]);
  }
});

test('choke point does not deadlock', () => {
  // Eight tanks in a block west of a bridge, ordered as one group to a point east of it:
  // over richLevel's bridge (14 m wide, two abreast) and over a bridge only 4 m wide on the
  // drivable grid, where they must cross single file.

  const cases = [
    { name: 'richLevel bridge', level: bridgeLevel, x0: 190, z0: 108.5, chokeX: BRIDGE.x, dest: { x: BRIDGE.x + 30, z: BRIDGE.z + 4 } }, // slots stay beyond heavy range + RULES.chaseLeash of the enemy HQ (x 390)
    { name: 'single-file bridge', level: narrowLevel, x0: 170, z0: 141, chokeX: 240, dest: { x: 290, z: 141 } },
  ];
  for (const c of cases) {
    const at = [];
    for (let i = 0; i < 8; i++) at.push({ side: 0, kind: i % 2 ? 'light' : 'heavy', x: c.x0 + (i % 4) * 8, z: c.z0 + Math.floor(i / 4) * 8 });
    const m = matchWith(c.level, at);
    for (const t of m.tanks) assert.ok(speedAt(m.nav, t.x, t.z) > 0);
    assertApart(m, `${c.name}: start`);
    if (c.level === narrowLevel) {
      let wide = 0;
      for (let z = 120; z <= 160; z += 0.5) if (speedAt(m.nav, c.chokeX, z) > 0) wide += 0.5;
      assert.ok(wide <= 5, `${c.name}: ${wide} m drivable across`); // two tanks (3.4 m and more each) cannot pass
    }
    const r = orderMove(m, 0, m.tanks.map((t) => t.id), c.dest.x, c.dest.z);
    assert.equal(r.ok, true);
    assert.equal(Object.keys(r.dests).length, 8);
    const still = new Map(m.tanks.map((t) => [t.id, 0])), longest = new Map(m.tanks.map((t) => [t.id, 0]));
    let crossed = 0;
    for (let i = 0; i < 120 * 30; i++) {
      const west = m.tanks.filter((t) => t.x < c.chokeX).length;
      stepMatch(m);
      crossed += west - m.tanks.filter((t) => t.x < c.chokeX).length;
      assertApart(m, `${c.name}: step ${i}`);
      for (const t of m.tanks) {
        assert.ok(speedAt(m.nav, t.x, t.z) > 0, `${c.name}: tank ${t.id} off drivable ground`);
        const n = t.speed === 0 && t.path ? still.get(t.id) + 1 : 0;
        still.set(t.id, n); longest.set(t.id, Math.max(longest.get(t.id), n));
      }
    }
    assert.equal(crossed, 8, `${c.name}: every tank crossed the bridge`);
    for (const t of m.tanks) {
      const dest = r.dests[t.id], d = Math.hypot(t.x - dest.x, t.z - dest.z);
      // The brief's bound is "arrived or within 25 m"; a queue in one direction does better:
      // every tank arrives, so a regression that makes tanks give up fails here.
      assert.ok(t.path === null && d < 0.3, `${c.name}: tank ${t.id} ${d.toFixed(1)} m from its slot`);
      assert.ok(longest.get(t.id) <= 10 * 30, `${c.name}: tank ${t.id} stood with a path for ${(longest.get(t.id) * SIM_DT).toFixed(1)} s`);
    }
    assert.deepEqual(drainEvents(m).filter((e) => e.type === 'halted'), [], `${c.name}: no tank gave up`);
    console.log(`# choke, ${c.name}: ${m.tanks.filter((t) => Math.hypot(t.x - r.dests[t.id].x, t.z - r.dests[t.id].z) < 0.3).length} of 8 on their slots; longest stand with a path ${(Math.max(...longest.values()) * SIM_DT).toFixed(1)} s`);
  }
});

/**
 * Two groups of eight ordered head on through each other: side 0's block from `a` to `destA`,
 * the other's from `b` to `destB` (`sides` gives their sides). Steps 120 s and checks every
 * step that nothing overlaps, every tank stays on drivable ground and none stands with a path
 * for more than 10 s. Returns the number of tanks on their slots at the end, and of those that still have an order.
 */
function headOn(level, a, b, destA, destB, sides) {
  const at = [];
  for (let i = 0; i < 8; i++) at.push({ side: sides[0], kind: i % 2 ? 'light' : 'heavy', x: a.x + (i % 4) * 8, z: a.z + Math.floor(i / 4) * 8 });
  for (let i = 0; i < 8; i++) at.push({ side: sides[1], kind: i % 2 ? 'light' : 'heavy', x: b.x - (i % 4) * 8, z: b.z + Math.floor(i / 4) * 8 });
  const m = matchWith(level, at, { combat: false });
  assertApart(m, 'start');
  const A = orderMove(m, sides[0], m.tanks.slice(0, 8).map((t) => t.id), destA.x, destA.z);
  const B = orderMove(m, sides[1], m.tanks.slice(8).map((t) => t.id), destB.x, destB.z);
  assert.equal(A.ok && B.ok, true);
  const still = new Map();
  for (let i = 0; i < 120 * 30; i++) {
    stepMatch(m);
    assertApart(m, `step ${i}`);
    for (const t of m.tanks) {
      assert.ok(speedAt(m.nav, t.x, t.z) > 0, `tank ${t.id} off drivable ground`);
      const n = t.speed === 0 && t.path ? (still.get(t.id) ?? 0) + 1 : 0;
      still.set(t.id, n);
      assert.ok(n <= 10 * 30, `tank ${t.id} stands with a path for over 10 s`);
    }
  }
  const dests = { ...A.dests, ...B.dests };
  return { arrived: m.tanks.filter((t) => Math.hypot(t.x - dests[t.id].x, t.z - dests[t.id].z) < 0.3).length, busy: m.tanks.filter((t) => t.path).length };
}

test('two groups ordered through each other on open ground all arrive', () => {
  // Head on, tanks keep to one side, so the two blocks pass each other.
  for (const sides of [[0, 1], [0, 0]]) {
    const { arrived, busy } = headOn(flatLevel, { x: 150, z: 131 }, { x: 330, z: 141 }, { x: 300, z: 141 }, { x: 170, z: 141 }, sides);
    assert.equal(arrived, 16, `sides ${sides}: ${arrived} of 16 arrived`);
    assert.equal(busy, 0, `sides ${sides}: every tank has stopped`);
  }
});

test('two groups meeting head on at a bridge: no overlap, no endless wait (a known jam)', () => {
  // richLevel's bridge is 14 m wide: one heavy (7.2 m across) each way barely fits, so the two
  // streams jam on it. The tanks in the jam give up their orders after 8 s rather than wait
  // with a path; head-on meetings in a choke are a documented limit (combat settles them).
  // How a jam ends hangs on millimetres, and on the processor: x86 and ARM round differently. So several starts, not one that
  // happens to end well. In every one, every tank has stopped after the 120 s: stuck tanks do not ask each other to give way
  // for ever (#430).
  const STARTS = 12, runs = [];
  for (let k = 0; k < STARTS; k++) runs.push(headOn(bridgeLevel, { x: 190 + k * 0.1, z: 108.5 }, { x: 330, z: 96.5 }, { x: BRIDGE.x + 58, z: BRIDGE.z + 4 }, { x: BRIDGE.x - 60, z: BRIDGE.z + 12 }, [0, 1]));
  console.log(`# opposing groups on the bridge: ${runs.map((r) => r.arrived).join(', ')} of 16 arrived`);
  assert.deepEqual(runs.map((r) => r.busy), runs.map(() => 0), 'every tank has stopped');
});

/**
 * A tank that cannot give way: idle on the single-file deck, an enemy (which never yields) before it and a friend behind it that
 * is ordered on again and again (`yielding`: as if that order were to give way itself). run(seconds) counts how often the idle one is asked.
 */
function stuckOnDeck() {
  const m = matchWith(narrowLevel, [
    { side: 0, kind: 'heavy', x: 240, z: 141 },
    { side: 1, kind: 'heavy', x: 247.6, z: 141 },
    { side: 0, kind: 'heavy', x: 232.4, z: 141 },
  ], { combat: false });
  const [idle, , mover] = m.tanks, rests = [];
  let gaveUp = null;
  const run = (seconds, yielding) => {
    let asked = 0;
    for (let i = 0; i < seconds * 30; i++) {
      if (!mover.path) orderMove(m, 0, [mover.id], 295, 141);
      mover.yielding = yielding;
      const had = !!idle.path;
      stepMatch(m);
      if (!had && idle.path) { asked++; if (gaveUp !== null) rests.push(m.time - gaveUp); }
      if (had && !idle.path) gaveUp = m.time;
    }
    return asked;
  };
  return { m, idle, rests, run };
}

test('a tank that failed to give way is asked again by one with an order of its own, never by one that gives way itself (#430)', () => {
  const { idle, rests, run } = stuckOnDeck();
  assert.ok(run(10, true) === 1, 'the first time anyone may ask');
  run(10, true);
  assert.ok(!idle.path && idle.yieldSpot, 'it gave up');
  assert.equal(run(60, true), 0, 'one that gives way itself does not ask again');
  assert.ok(run(60, false) >= 3, "a player's order does, again and again: nothing stands in its way for good");
  assert.ok(rests.slice(1).every((r) => r >= 2.9 && r < 6), `each time after a short rest: ${rests.map((r) => r.toFixed(1))}`);
});

test('once the tank has moved, one that gives way may ask it again; a shuffle on the spot is no move (#430)', () => {
  const { m, idle, run } = stuckOnDeck();
  const shift = (dx) => { for (const t of m.tanks) { t.x += dx; t.path = t.dest = null; t.speed = 0; t.held = 0; } };
  run(20, true);
  assert.ok(!idle.path && idle.yieldSpot);
  shift(-3); // a few metres: the same spot
  assert.equal(run(20, true), 0);
  shift(12); // 9 m past where it failed
  assert.equal(run(6, true), 1);
});

test('an idle friendly tank in the way does not stop a moving one', () => {
  const m = matchWith(flatLevel, [
    { side: 0, kind: 'heavy', x: 240, z: 141 }, // idle, right on the mover's line
    { side: 0, kind: 'light', x: 210, z: 141 },
  ]);
  const [idle, mover] = m.tanks, goal = { x: 270, z: 141 };
  assert.equal(orderMove(m, 0, [mover.id], goal.x, goal.z).ok, true);
  for (let i = 0; i < 30 * 30 && mover.path; i++) { stepMatch(m); assertApart(m, `step ${i}`); }
  assert.equal(mover.path, null);
  assert.ok(Math.hypot(mover.x - goal.x, mover.z - goal.z) < 0.3, 'the mover arrives');
  assert.equal(idle.path, null);
});

test('an idle friendly tank on a single-file bridge gives way and the mover arrives', () => {
  for (const kinds of [['heavy', 'light'], ['light', 'heavy']]) {
    const m = matchWith(narrowLevel, [
      { side: 0, kind: kinds[0], x: 240, z: 141 }, // idle, mid-deck
      { side: 0, kind: kinds[1], x: 195, z: 141 },
    ]);
    const [idle, mover] = m.tanks, goal = { x: 295, z: 141 };
    assert.equal(orderMove(m, 0, [mover.id], goal.x, goal.z).ok, true);
    for (let i = 0; i < 60 * 30 && (mover.path || idle.path); i++) {
      stepMatch(m);
      assertApart(m, `${kinds}: step ${i}`);
      for (const t of m.tanks) assert.ok(speedAt(m.nav, t.x, t.z) > 0, `${kinds}: tank ${t.id} off drivable ground`);
    }
    assert.equal(mover.path, null);
    assert.ok(Math.hypot(mover.x - goal.x, mover.z - goal.z) < 0.3, `${kinds}: the mover arrives`);
    assert.ok(idle.x > 256, `${kinds}: the idle tank went on ahead to the far bank, not back through the mover`);
    assert.deepEqual(drainEvents(m), [], `${kinds}: nobody gave up`);
  }
});

test('slots are dealt again on arrival: a tank parked on its group slot in the way swaps slots with the held tank (issue #56)', () => {
  // On the single-file deck a heavy stands parked on its slot, 10 m short of the light's slot
  // beyond it. With the same group order they swap: the heavy drives on to the far slot and
  // the light takes the near one. From different orders the parked tank stays and the light
  // stops close by (gives up its order), as before. A parked tank facing back turns on the spot
  // first; the mover waits for it without giving up its order.
  const cases = [[true, 'heavy', 'light', 0], [true, 'heavy', 'light', Math.PI], [true, 'heavy', 'heavy', Math.PI], [true, 'light', 'heavy', Math.PI], [false, 'heavy', 'light', 0]];
  for (const [same, pk, mk, heading] of cases) {
    const m = matchWith(narrowLevel, [{ side: 0, kind: pk, x: 240, z: 141, heading }, { side: 0, kind: mk, x: 195, z: 141 }]);
    const [parked, mover] = m.tanks, far = { x: 250, z: 141 };
    assert.equal(orderMove(m, 0, [mover.id], far.x, far.z).ok, true);
    parked.dest = { x: 240, z: 141 };
    parked.groupSlot = { group: 5, x: 240, z: 141, swaps: 0 };
    mover.groupSlot = { group: same ? 5 : 6, x: mover.dest.x, z: mover.dest.z, swaps: 0 };
    const events = [];
    for (let i = 0; i < 30 * 30; i++) { stepMatch(m); assertApart(m, `step ${i}`); events.push(...drainEvents(m)); }
    if (same) {
      assert.deepEqual(events, [], `${pk} parked, ${mk} moving, heading ${heading}: nobody gave up`);
      assert.ok(Math.hypot(parked.x - far.x, parked.z - far.z) < 0.3, 'the parked heavy drove on to the far slot');
      assert.ok(Math.hypot(mover.x - 240, mover.z - 141) < 0.3, 'the light took the slot the heavy left');
      assert.equal(parked.groupSlot.swaps, 1); assert.equal(mover.groupSlot.swaps, 1);
      assert.equal(parked.groupSlot.group, 5); assert.equal(mover.groupSlot.group, 5);
    } else {
      assert.deepEqual(events, [{ type: 'halted', id: mover.id }]);
      assert.equal(parked.x, 240, 'a tank of another order stays on its slot');
      assert.equal(mover.dest, null);
    }
  }
});

/** A heavy parked on its group slot mid-deck and a light from the same group order held behind it (issue #56). */
function swapCase(swaps = 0) {
  const m = matchWith(narrowLevel, [{ side: 0, kind: 'heavy', x: 240, z: 141 }, { side: 0, kind: 'light', x: 195, z: 141 }]);
  const [parked, mover] = m.tanks;
  assert.equal(orderMove(m, 0, [mover.id], 250, 141).ok, true);
  parked.dest = { x: 240, z: 141 };
  parked.groupSlot = { group: 5, x: 240, z: 141, swaps: 0, partner: null, swapTry: null };
  mover.groupSlot = { group: 5, x: mover.dest.x, z: mover.dest.z, swaps, partner: null, swapTry: null };
  return { m, parked, mover };
}

test('a tank swaps slots at most MAX_SWAPS (3) times an order: a 4th swap is refused (issue #56)', () => {
  for (const swaps of [2, 3]) {
    const { m, parked, mover } = swapCase(swaps);
    const events = [];
    for (let i = 0; i < 30 * 30; i++) { stepMatch(m); events.push(...drainEvents(m)); }
    if (swaps === 2) {
      assert.deepEqual(events, [], 'the third swap goes ahead');
      assert.equal(mover.groupSlot.swaps, 3);
      assert.ok(Math.hypot(mover.x - 240, mover.z - 141) < 0.3);
    } else {
      assert.deepEqual(events, [{ type: 'halted', id: mover.id }], 'no fourth swap: the mover stops close by');
      assert.equal(parked.x, 240); assert.equal(parked.path, null);
      assert.equal(mover.groupSlot.swaps, 3);
    }
  }
});

test('a swap that cannot be planned changes neither tank and is tried again a second later at the earliest (issue #56)', () => {
  // The deck beyond the parked heavy closes once the mover is held (as a wreck would): the heavy finds
  // no route to the mover's slot, so the swap fails each time it is tried.
  const { m, parked, mover } = swapCase();
  const tries = [];
  let checked = false, closed = false;
  for (let i = 0; i < 25 * 30; i++) {
    if (!closed && mover.held > 0.5) {
      closed = true;
      for (let x = 243; x <= 262; x += 0.5) for (let z = 135; z <= 147; z += 0.5) {
        const c = cellIndex(m.nav, x, z);
        if (c >= 0) m.nav.speed[c] = 0;
      }
    }
    const path = mover.path, dest = mover.dest, fells = mover.pathFells;
    stepMatch(m);
    const at = mover.groupSlot.swapTry;
    if (at !== null && at !== tries[tries.length - 1]) {
      tries.push(at);
      assert.equal(parked.path, null, 'the parked tank keeps no route');
      assert.deepEqual(parked.dest, { x: 240, z: 141 }, 'the parked tank keeps its slot');
      assert.equal(parked.pathFells, false);
      if (mover.path) { assert.equal(mover.path, path); assert.equal(mover.dest, dest); assert.equal(mover.pathFells, fells); checked = true; }
    }
  }
  assert.ok(checked && tries.length >= 3, `${tries.length} tries`);
  for (let k = 1; k < tries.length; k++) assert.ok(tries[k] - tries[k - 1] >= 1 - 1e-9, `tries ${tries[k - 1].toFixed(2)} and ${tries[k].toFixed(2)} s`);
  assert.equal(parked.x, 240);
  assert.equal(mover.groupSlot.swaps, 0);
});

test('a group order tags its tanks with one group number and their slots; a one-tank order clears the tag', () => {
  const m = matchWith(flatLevel, [{ side: 0, kind: 'heavy', x: 200, z: 141 }, { side: 0, kind: 'light', x: 200, z: 160 }, { side: 0, kind: 'light', x: 200, z: 120 }]);
  const ids = m.tanks.map((t) => t.id);
  const a = orderMove(m, 0, ids, 260, 141), b = orderMove(m, 0, ids.slice(0, 2), 260, 120);
  assert.ok(a.ok && b.ok);
  const [t1, t2, t3] = m.tanks;
  assert.equal(t1.groupSlot.group, t2.groupSlot.group);
  assert.notEqual(t1.groupSlot.group, t3.groupSlot.group, 'a new group order, a new number');
  for (const t of m.tanks) assert.deepEqual({ x: t.groupSlot.x, z: t.groupSlot.z }, t.dest);
  assert.equal(orderMove(m, 0, [t1.id], 230, 141).ok, true);
  assert.equal(t1.groupSlot, null);
});

test('a tank that gives up its order is halted: an event, no path, no destination', () => {
  // An idle enemy tank on the single-file deck does not give way.
  const m = matchWith(narrowLevel, [{ side: 1, kind: 'heavy', x: 240, z: 141 }, { side: 0, kind: 'light', x: 195, z: 141 }], { combat: false });
  const [enemy, mover] = m.tanks;
  assert.equal(orderMove(m, 0, [mover.id], 295, 141).ok, true);
  const events = [];
  for (let i = 0; i < 30 * 30; i++) { stepMatch(m); events.push(...drainEvents(m)); }
  assert.deepEqual(events, [{ type: 'halted', id: mover.id }]);
  assert.equal(mover.path, null); assert.equal(mover.dest, null); assert.equal(mover.speed, 0);
  assert.equal(enemy.path, null); assert.equal(enemy.x, 240);
  assert.ok(mover.x < enemy.x - RULES.light.bodyRadius - RULES.heavy.bodyRadius + 1e-9);
});

// ---------------------------------------------------------------------------
// Orders and events

test('orders for the other side\'s or unknown ids are ignored', () => {
  const m = hqMatch(flatLevel, buildNavGrid(flatLevel), { mode: 'duel', seed: 1 });
  const mine = m.tanks.filter((t) => t.side === 0), theirs = m.tanks.filter((t) => t.side === 1);
  const P = { x: 240, z: 141 };
  assert.equal(orderMove(m, 0, [theirs[0].id], P.x, P.z).ok, false);
  assert.equal(orderMove(m, 0, [9999, -1, '1', null, undefined, 1.5], P.x, P.z).ok, false);
  assert.equal(orderMove(m, 0, [], P.x, P.z).ok, false);
  assert.equal(orderMove(m, 0, 'all', P.x, P.z).ok, false);
  assert.deepEqual(orderMove(m, 0, [mine[0].id], NaN, P.z), { ok: false, reason: 'blocked' });
  assert.deepEqual(orderMove(m, 0, [theirs[0].id], P.x, P.z), { ok: false, reason: 'no tanks' });
  mine[1].hp = 0; // a dead tank takes no orders
  assert.equal(orderMove(m, 0, [mine[1].id], P.x, P.z).ok, false);
  assert.ok(m.tanks.every((t) => t.path === null), 'no tank got a route');
  const r = orderMove(m, 0, [theirs[1].id, mine[0].id, 9999, mine[1].id, mine[0].id], P.x, P.z);
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.dests), [String(mine[0].id)]);
  assert.ok(theirs.every((t) => t.path === null));
  assert.equal(mine[1].path, null);
});

test('drainEvents returns the events and empties the list', () => {
  const m = hqMatch(flatLevel, buildNavGrid(flatLevel), { mode: 'sandbox', seed: 1 });
  m.events.push({ type: 'test', n: 1 }, { type: 'test', n: 2 });
  assert.deepEqual(drainEvents(m), [{ type: 'test', n: 1 }, { type: 'test', n: 2 }]);
  assert.deepEqual(m.events, []);
  assert.deepEqual(drainEvents(m), []);
});

test('the same seed and orders give exactly the same match', () => {
  const play = () => {
    const level = bridgeLevel;
    const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 42 });
    const ids = (side) => m.tanks.filter((t) => t.side === side).map((t) => t.id);
    orderMove(m, 0, ids(0), BRIDGE.x - 30, BRIDGE.z); orderMove(m, 1, ids(1), BRIDGE.x + 30, BRIDGE.z);
    run(m, 15);
    orderMove(m, 0, ids(0).slice(0, 2), BRIDGE.x + 30, BRIDGE.z);
    run(m, 15);
    return m;
  };
  const a = play(), b = play();
  assert.deepEqual(a.tanks, b.tanks);
  assert.equal(a.time, b.time);
  assert.equal(a.tracks.count, b.tracks.count);
  assert.deepEqual(a.tracks.data.subarray(0, a.tracks.count * STAMP_FLOATS), b.tracks.data.subarray(0, b.tracks.count * STAMP_FLOATS));
  assert.ok(a.tracks.count > 0, 'every tank stamps into the one track log');
  assert.equal(a.rng(), b.rng());
});

// ---------------------------------------------------------------------------
// Unit numbers (Task 9): tank.serial, the shown plate number 1..999 (offset per match by unitNumber), never reused
// within a side in a match

test('serials: a new match numbers its start block 1..n per side (offset per match: unitNumber), unique within the side', () => {
  const m = hqMatch(flatLevel, buildNavGrid(flatLevel), { mode: 'sandbox', seed: 1 });
  for (const side of [0, 1]) {
    const serials = m.tanks.filter((t) => t.side === side).map((t) => t.serial);
    assert.ok(serials.length > 0);
    assert.deepEqual([...serials].sort((a, b) => a - b), serials.map((_, i) => unitNumber(1, side, i + 1)).sort((a, b) => a - b));
  }
  assert.deepEqual(m.serials, [0, 1].map((s) => m.tanks.filter((t) => t.side === s).length));
});

test('serials: createTank takes the serial; without one it is 0 (no number)', () => {
  assert.equal(createTank({ id: 1, side: 0, kind: 'light', x: 0, z: 0, serial: 7 }).serial, 7);
  assert.equal(createTank({ id: 1, side: 0, kind: 'light', x: 0, z: 0 }).serial, 0);
});
