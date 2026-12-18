// Issue #257: every unit has a strength for pushing wrecks aside (RULES[kind].push) and a weight as a wreck (RULES[kind].weight);
// src/sim/push.js. Written before the Rhino (push 24, weight 12; #180) was a kind: a Bison with the Rhino's two numbers stands in for it (asRhino),
// so what is proved there follows from the numbers alone. Since #180 the real Rhino ('breaker') has its own tests at the end.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TANK_RADIUS, buildNavGrid, speedAt } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { RULES, bodyRadiusOf, pushOf, pushesAll, weightOf } from '../src/sim/rules.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { LIMITS, describeLimit, limitError } from '../src/sim/rules_limits.js';
import { EXPLAIN } from '../src/admin/groups.js';
import { createTank } from '../src/sim/drive.js';
import { LANE_WAIT, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { driveNav, orderSalvage, reblockWrecks } from '../src/sim/salvage.js';
import { orderBuild } from '../src/sim/jobs.js';
import { helpText, pushText } from '../src/ui/help.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveBuilding, hqMatch, hqOf } from './helpers/hq.js';

const open = fixtureLevel();
// A pass 24 m wide between two walls from coast to coast, 120 m long (about 18 m of it drives): the only way from west to east.
const PASS = { x0: 180, x1: 300, z: 140 };
const pass = fixtureLevel({ cliffs: [{ x0: PASS.x0, z0: 0, x1: PASS.x1, z1: 128 }, { x0: PASS.x0, z0: 152, x1: PASS.x1, z1: 280 }] });

function setup(specs, wrecks = [], lvl = open, opts = {}) {
  const m = hqMatch(lvl, buildNavGrid(lvl), { mode: 'sandbox', seed: 1, ...opts });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, side: 0, heading: 0, ...s }));
  addWrecks(m, wrecks);
  return m;
}
function addWrecks(m, wrecks) {
  for (const [i, w] of wrecks.entries()) m.wrecks.push({ id: 900 + i, side: 1, heading: 0.4 * i, turret: 0, ...w });
  reblockWrecks(m);
}
/** Runs `fn` with fields of RULES[kind] changed. */
function with_(kind, values, fn) {
  const old = Object.fromEntries(Object.keys(values).map((k) => [k, RULES[kind][k]]));
  Object.assign(RULES[kind], values);
  try { return fn(); } finally { Object.assign(RULES[kind], old); }
}
/** A Bison with the Rhino's numbers (issue #257): push 24, weight 12. */
const asRhino = (fn) => with_('heavy', { push: 24, weight: 12 }, fn);
/** Steps until `done()` or `seconds` are over: the seconds it took, or Infinity. */
function until(m, done, seconds) {
  for (let i = 0; i < seconds * 30; i++) { if (done()) return i / 30; stepMatch(m); }
  return done() ? seconds : Infinity;
}
const places = (m) => m.wrecks.map((w) => [w.id, w.x, w.z]);
const moved = (m, before) => m.wrecks.filter((w) => { const b = before.find((k) => k[0] === w.id); return Math.hypot(w.x - b[1], w.z - b[2]) > 0.01; }).length;
/** Wrecks across the pass from wall to wall at x. */
const wall = (kind, x, zs = [133, 140, 147]) => zs.map((z) => ({ kind, x, z }));
/** Every wreck on ground of the level as built that drives, clear of every building's walls. */
function assertLieWell(m, what = '') {
  for (const w of m.wrecks) {
    assert.ok(m.nav.baseSpeed[cell(m, w)] > 0, `${what} wreck ${w.id} (${w.x.toFixed(1)}, ${w.z.toFixed(1)}) on blocked ground`);
    for (const s of m.structures) assert.ok(baseDistance(s, w.x, w.z) > bodyRadiusOf(w.kind) - 0.3, `${what} wreck ${w.id} in the ${s.kind}`);
  }
}
const cell = (m, p) => Math.round((p.z - m.nav.minZ) / m.nav.cell) * m.nav.nx + Math.round((p.x - m.nav.minX) / m.nav.cell);

test('the numbers of the issue, for every kind and for neutral scrap', () => {
  const want = { buggy: [0, 1], light: [3, 3], mortar: [3, 3], lynx: [4, 4], artillery: [2, 6], heavy: [8, 8], salvage: [24, 4] };
  for (const [k, [push, weight]] of Object.entries(want)) assert.deepEqual([RULES[k].push, RULES[k].weight], [push, weight], k);
  for (const k of UNIT_KINDS) assert.ok(RULES[k].push >= 0 && RULES[k].weight > 0, k);
  for (const k of Object.keys(RULES.scrap)) assert.ok(weightOf(k) > 0, k);
  assert.equal(weightOf('hq'), Infinity, 'nothing pushes what is no unit and no scrap');
  assert.equal(pushOf('hq'), 0);
});

test('/admin: both numbers have limits and texts', () => {
  for (const k of UNIT_KINDS) for (const f of ['push', 'weight']) {
    assert.ok(LIMITS[`${k}.${f}`], `${k}.${f} has a limit`);
    assert.ok(EXPLAIN[`${k}.${f}`]?.length > 20, `${k}.${f} has a text`);
  }
  for (const k of Object.keys(RULES.scrap)) assert.ok(LIMITS[`scrapWeight.${k}`] && EXPLAIN[`scrapWeight.${k}`], k);
  assert.equal(limitError('heavy.push', 24), null);
  assert.ok(limitError('heavy.push', -1) && limitError('heavy.weight', 0));
  assert.equal(describeLimit('salvage.push'), 'exactly 24', 'the Mule pushes every wreck, whatever the numbers');
});

test('what a unit\'s details say: none, light, heavy or all', () => {
  const want = { buggy: 'none', light: 'light', mortar: 'light', lynx: 'light', artillery: 'light', howitzer: 'light', heavy: 'heavy', breaker: 'all', salvage: 'all' };
  for (const [k, word] of Object.entries(want)) {
    assert.equal(pushText(k), `Pushes wrecks: ${word}.`, k);
    assert.ok(helpText(`unit:${k}`).includes(`Pushes wrecks: ${word}.`), k);
  }
  asRhino(() => assert.equal(pushText('heavy'), 'Pushes wrecks: all.'));
});

test('who routes straight through wrecks follows from the numbers: the Mule, and a kind at twice the heaviest wreck', () => {
  assert.deepEqual(UNIT_KINDS.filter(pushesAll), ['salvage', 'breaker']); // the Mule and the Rhino (#180)
  asRhino(() => assert.deepEqual(UNIT_KINDS.filter(pushesAll), ['heavy', 'salvage', 'breaker']));
  with_('light', { weight: 100 }, () => assert.deepEqual(UNIT_KINDS.filter(pushesAll), ['salvage'], 'the Mule whatever the weights'));
  assert.equal(Math.max(...UNIT_KINDS.map(pushOf).filter((v, i) => UNIT_KINDS[i] !== 'salvage')), pushOf('breaker'), 'the Rhino is the strongest pusher (#180)');
});

test('a Hare moves no wreck: not one it is sent onto, not a wall of them', () => {
  for (const kind of [...UNIT_KINDS, 'heap', 'car', 'bars']) {
    const m = setup([{ kind: 'buggy', x: 200, z: 140 }], [{ kind, x: 230, z: 140, side: kind in RULES.scrap ? null : 1 }]);
    const before = places(m);
    orderMove(m, 0, [m.tanks[0].id], 230, 140);
    until(m, () => false, 12);
    orderMove(m, 0, [m.tanks[0].id], 260, 140);
    until(m, () => false, 12);
    assert.deepEqual(places(m), before, kind);
  }
  const m = setup([{ kind: 'buggy', x: 160, z: 140 }], wall('light', 240), pass);
  assert.equal(orderMove(m, 0, [m.tanks[0].id], 320, 140).ok, false, 'no way round for a Hare');
});

/** Seconds a `kind` takes through the pass, from 15 m before the middle to 15 m past it, and the match. */
function through(kind, wrecks) {
  const m = setup([{ kind, x: 200, z: 140 }], wrecks, pass), t = m.tanks[0];
  const r = orderMove(m, 0, [t.id], 290, 140);
  const from = until(m, () => t.x >= 225, 60);
  let slowest = Infinity;
  const time = until(m, () => { slowest = Math.min(slowest, t.speed); return t.x >= 255; }, 90);
  return { ok: r.ok, time: from === Infinity ? Infinity : time, slowest, m, t };
}

test('a Bison pushes a Jackal\'s wreck with hardly any delay and a Bison\'s at about half its speed', () => {
  const { time: free, slowest: top } = through('heavy', []);
  const light = through('heavy', wall('light', 240)), heavy = through('heavy', wall('heavy', 240));
  assert.ok(light.ok && heavy.ok);
  assert.ok(light.time / free < 1.15, `Jackals' wrecks: ${light.time.toFixed(1)} s, free ${free.toFixed(1)} s`);
  assert.ok(light.slowest / top > 0.9, `Jackals' wrecks: ${light.slowest.toFixed(1)} of ${top.toFixed(1)} m/s`);
  assert.ok(heavy.slowest / top > 0.45 && heavy.slowest / top < 0.6, `Bisons' wrecks: ${heavy.slowest.toFixed(1)} of ${top.toFixed(1)} m/s`);
  assert.ok(heavy.time > light.time, `Bisons' wrecks: ${heavy.time.toFixed(1)} s, free ${free.toFixed(1)} s`);
  for (const { m } of [light, heavy]) assertLieWell(m);
});

test('strength less than the weight: the wreck stays and blocks, as before', () => {
  const m = setup([{ kind: 'light', x: 160, z: 140 }], wall('heavy', 240), pass), before = places(m);
  assert.equal(orderMove(m, 0, [m.tanks[0].id], 320, 140).ok, false);
  until(m, () => false, 5);
  assert.deepEqual(places(m), before);
});

test('a light wreck in a wall of heavy ones: a Jackal goes through where the light one lay and leaves the heavy ones', () => {
  const m = setup([{ kind: 'light', x: 160, z: 140 }], [{ kind: 'heavy', x: 240, z: 131 }, { kind: 'light', x: 240, z: 140 }, { kind: 'heavy', x: 240, z: 149 }], pass);
  const before = places(m), t = m.tanks[0];
  assert.ok(orderMove(m, 0, [t.id], 320, 140).ok);
  assert.ok(until(m, () => t.x > 315, 60) < 60, `it stands at (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`);
  assert.deepEqual(places(m).filter(([id]) => id !== 901), before.filter(([id]) => id !== 901));
});

test('the others plan round a wreck and leave it where there is room; sent onto one, they push it', () => {
  const m = setup([{ kind: 'heavy', x: 200, z: 140 }], [{ kind: 'light', x: 240, z: 140 }]), t = m.tanks[0], w = m.wrecks[0];
  orderMove(m, 0, [t.id], 280, 140);
  assert.ok(t.path.length > 1, 'a route round it');
  assert.ok(until(m, () => !t.path, 30) < 30);
  assert.ok(Math.hypot(w.x - 240, w.z - 140) < 3, 'hardly touched');
  const at = { x: w.x, z: w.z };
  assert.ok(orderMove(m, 0, [t.id], w.x, w.z).ok);
  assert.ok(until(m, () => !t.path, 30) < 30);
  assert.ok(Math.hypot(t.x - at.x, t.z - at.z) < 1, 'it stands where the wreck lay');
  assert.ok(Math.hypot(w.x - at.x, w.z - at.z) > 4, 'the wreck lies beside it');
});

/** Ten Bison wrecks, side by side in three rows across the pass. */
const TEN = [...wall('heavy', 232, [133, 140, 147]), ...wall('heavy', 240, [132, 137.3, 142.7, 148]), ...wall('heavy', 248, [133, 140, 147])];

test('a Rhino (push 24: a Bison with its numbers) drives through 10 Bison wrecks in at most 1.3 times the time of open ground, and Jackals follow through the lane', () => {
  asRhino(() => {
    const run = (wrecks) => {
      const m = setup([{ kind: 'heavy', x: 190, z: 140 }, { kind: 'light', x: 150, z: 136 }, { kind: 'light', x: 150, z: 146 }], wrecks, pass), t = m.tanks[0];
      if (wrecks.length) assert.equal(orderMove(m, 0, [m.tanks[1].id], 330, 140).ok, false, 'no way for a Jackal before');
      assert.ok(orderMove(m, 0, [t.id], 290, 140).ok);
      return { m, t, time: until(m, () => t.x >= 270, 90) };
    };
    const free = run([]), full = run(TEN);
    assert.ok(full.time <= 1.3 * free.time, `${full.time.toFixed(1)} s, open ${free.time.toFixed(1)} s`);
    const { m } = full, [, a, b] = m.tanks;
    until(m, () => false, 0.5); // the grid is marked again four times a second
    assertLieWell(m);
    const before = places(m);
    for (const k of [a, b]) assert.ok(orderMove(m, 0, [k.id], 330, k.z).ok, 'the lane is open');
    assert.ok(until(m, () => a.x > 310 && b.x > 310, 60) < 60, `followers at ${a.x.toFixed(0)} and ${b.x.toFixed(0)}`);
    assert.ok(moved(m, before) <= 2, 'they drive through the lane rather than make one');
  });
});

test('in front of an HQ: a Rhino through 10 Bison wrecks; none ends in the HQ, and it is as quick', () => {
  asRhino(() => {
    const run = (n) => {
      const m = setup([{ kind: 'heavy', x: 300, z: 141 }], [], open), hq = hqOf(m, 1), f = hq.x - hq.length / 2;
      addWrecks(m, Array.from({ length: n }, (_, i) => ({ kind: 'heavy', x: f - 12 - 8 * (i % 4), z: hq.z - 9 + 8 * Math.floor(i / 4) + 2 * (i % 2) })));
      const t = m.tanks[0], goal = f - 7;
      orderMove(m, 0, [t.id], goal, hq.z);
      return { m, t, time: until(m, () => Math.hypot(t.x - goal, t.z - hq.z) < 1.5, 60) };
    };
    const free = run(0), full = run(10);
    assert.ok(full.time <= 1.3 * free.time, `${full.time.toFixed(1)} s, open ${free.time.toFixed(1)} s`);
    until(full.m, () => false, 1);
    assertLieWell(full.m);
  });
});

test('an attack order takes a Rhino through wrecks too, and a Bison where there is no way round', () => {
  const go = () => {
    const m = setup([{ kind: 'heavy', x: 160, z: 140 }, { kind: 'light', side: 1, x: 340, z: 140 }], wall('heavy', 240), pass), [t, foe] = m.tanks;
    foe.hp = 1e6; // it only has to get there
    assert.ok(orderAttack(m, 0, [t.id], foe.id).ok);
    return until(m, () => t.x > 262, 90);
  };
  assert.ok(go() < 90, 'a Bison');
  asRhino(() => assert.ok(go() < 90, 'a Rhino'));
});

test('a planned building place stays free: no wreck is pushed onto it and the building starts', () => {
  for (const rhino of [false, true]) (rhino ? asRhino : (f) => f())(() => {
    const m = setup([{ kind: 'salvage', x: 130, z: 200 }, { kind: 'heavy', x: 150, z: 146 }], [], open), [mule, t] = m.tanks;
    m.money[0] = 1e6;
    const r = orderBuild(m, 0, [mule.id], 'workshop', 190, 162, 0);
    assert.ok(r.ok, JSON.stringify(r));
    const job = mule.jobs[0];
    addWrecks(m, [0, 1, 2, 3].map((i) => ({ kind: 'light', x: 172 + 9 * i, z: 146.5 })));
    for (const w of m.wrecks) assert.ok(baseDistance(job, w.x, w.z) >= bodyRadiusOf(w.kind) + TANK_RADIUS + RULES.build.minGap, 'the test starts with a free place');
    const before = places(m);
    for (const w of [...m.wrecks]) { orderMove(m, 0, [t.id], w.x, w.z); until(m, () => !t.path, 20); for (const k of m.wrecks) assert.ok(mule.jobs[0] !== job || job.structure !== null || baseDistance(job, k.x, k.z) >= bodyRadiusOf(k.kind) + TANK_RADIUS + RULES.build.minGap - 1e-6, 'on the plan'); }
    assert.ok(moved(m, before) >= 3, 'the wrecks were pushed');
    assert.ok(until(m, () => m.structures.some((s) => s.kind === 'workshop'), 60) < 60, 'the Workshop starts');
  });
});

test('no wreck goes into a building or a ruin, and none onto a standing unit', () => {
  for (const ruin of [false, true]) {
    const m = setup([{ kind: 'heavy', x: 170, z: 140 }, { kind: 'buggy', x: 206, z: 147 }], [], open), t = m.tanks[0], hare = m.tanks[1];
    const s = giveBuilding(m, 0, 'workshop', 200, 124, 1); s.ruin = ruin;
    addWrecks(m, [0, 1, 2, 3].map((i) => ({ kind: 'light', x: 190 + 6.5 * i, z: s.z + s.length / 2 + 6 })));
    const z = m.wrecks[0].z;
    for (let x = 185; x < 225; x += 8) { orderMove(m, 0, [t.id], x, z); until(m, () => !t.path, 15); }
    assertLieWell(m, ruin ? 'ruin' : 'building');
    for (const w of m.wrecks) assert.ok(Math.hypot(w.x - hare.x, w.z - hare.z) > 3.5, 'on the Hare');
  }
});

test('a Mule shoves no wreck into a building either', () => {
  const m = setup([{ kind: 'salvage', x: 200, z: 140 }], [], open);
  const b = giveBuilding(m, 0, 'plant', 240, 140), edge = [...Array(60)].map((_, i) => 240 - i).find((x) => baseDistance(b, x, 140) > bodyRadiusOf('light') + 0.2);
  m.tanks[0].x = edge - 12; addWrecks(m, [{ kind: 'light', x: edge, z: 140 }]);
  orderMove(m, 0, [m.tanks[0].id], edge, 140);
  const was = m.wrecks[0].x;
  for (let i = 0; i < 20 * 30; i++) {
    stepMatch(m);
    assert.ok(baseDistance(b, m.wrecks[0].x, m.wrecks[0].z) >= bodyRadiusOf('light') - 1e-9, `wreck at (${m.wrecks[0].x.toFixed(1)}, ${m.wrecks[0].z.toFixed(1)}) in the Plant`);
  }
  assert.ok(Math.hypot(m.wrecks[0].x - was, m.wrecks[0].z - 140) > 0.1, 'it was shoved');
});

test('a wreck closes a single-file bridge: a Bison pushes it over the bridge and gets across, and a Jackal after it', () => {
  const m = setup([{ kind: 'heavy', x: 175, z: 137 }, { kind: 'light', x: 175, z: 145 }], [{ kind: 'light', x: 240, z: 141 }], fixtureLevel({ channel: { x: 240, bridge: { z: 141, width: 6 } } }));
  const [a, b] = m.tanks, r = orderMove(m, 0, [a.id, b.id], 310, 141);
  assert.equal(r.ok, true);
  until(m, () => !a.path && !b.path, 120);
  assertLieWell(m, 'bridge:');
  for (const t of [a, b]) assert.ok(t.x > 300, `${t.kind} at (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`);
});

test('a wreck a Mule has claimed is still fetched after a Bison has pushed it', () => {
  const m = setup([{ kind: 'salvage', x: 110, z: 140 }, { kind: 'heavy', x: 230, z: 120 }], [{ kind: 'light', x: 230, z: 140 }]), [mule, t] = m.tanks, w = m.wrecks[0];
  assert.ok(orderSalvage(m, 0, [mule.id], w.id).ok);
  orderMove(m, 0, [t.id], w.x, w.z);
  const ev = [];
  for (let i = 0; i < 30 * 60; i++) { stepMatch(m); ev.push(...drainEvents(m)); }
  assert.ok(ev.some((e) => e.type === 'wreckMoved' && e.wreck === w.id), 'it was pushed');
  assert.ok(ev.some((e) => e.type === 'towed' && e.wreck === w.id), 'and fetched');
});

test('a wreck that cannot go anywhere stops a Bison; it gives up its order and nothing overlaps', () => {
  // A dead end: the wreck lies against the far wall of a pocket no wider than itself.
  const pocket = fixtureLevel({ cliffs: [{ x0: 200, z0: 100, x1: 240, z1: 134 }, { x0: 200, z0: 146, x1: 240, z1: 180 }, { x0: 234, z0: 130, x1: 240, z1: 150 }] });
  const m = setup([{ kind: 'heavy', x: 190, z: 140 }], [{ kind: 'heavy', x: 226, z: 140 }], pocket), t = m.tanks[0], w = m.wrecks[0];
  orderMove(m, 0, [t.id], w.x, w.z);
  assert.ok(until(m, () => !t.path, 40) < 40, 'the order ends');
  assertLieWell(m);
  assert.ok(Math.hypot(t.x - w.x, t.z - w.z) > 4, 'they do not lie in each other');
  assert.ok(orderMove(m, 0, [t.id], 160, 140).ok && until(m, () => t.x < 165, 40) < 40, 'and it drives away again');
});

test('the same orders give the same match, and wreckMoved tells where every pushed wreck lies', () => {
  const play = () => asRhino(() => {
    const m = setup([{ kind: 'heavy', x: 190, z: 140 }, { kind: 'light', x: 170, z: 140 }], TEN, pass), told = new Map(places(m).map(([id, x, z]) => [id, { x, z }]));
    orderMove(m, 0, m.tanks.map((t) => t.id), 290, 140);
    let n = 0;
    for (let i = 0; i < 30 * 40; i++) { stepMatch(m); for (const e of drainEvents(m)) if (e.type === 'wreckMoved') { told.set(e.wreck, { x: e.x, z: e.z }); n++; } }
    assert.ok(n > 10, 'told');
    for (const w of m.wrecks) assert.deepEqual(told.get(w.id), { x: w.x, z: w.z }, `wreck ${w.id}: the page knows its last place`);
    return JSON.stringify([m.wrecks, m.tanks.map((t) => [t.x, t.z, t.heading])]);
  });
  assert.equal(play(), play());
});

test('a group through wrecks: the units too weak to push wait and go by themselves once the strong one has opened the lane', () => {
  const play = () => {
    const m = setup([{ kind: 'heavy', x: 200, z: 140 }, { kind: 'light', x: 190, z: 135 }, { kind: 'light', x: 190, z: 145 }], wall('heavy', 240), pass);
    const [bison, a, b] = m.tanks, r = orderMove(m, 0, m.tanks.map((t) => t.id), 290, 140);
    assert.equal(r.ok, true);
    assert.deepEqual(Object.keys(r.dests).map(Number), [bison.id], 'only the Bison has a route now');
    assert.deepEqual(r.waiting, [a.id, b.id], 'the Jackals wait for the lane');
    const t = until(m, () => [bison, a, b].every((k) => k.x > 270 && !k.path), 90);
    assert.ok(t < 90, `all three across (${[bison, a, b].map((k) => k.x.toFixed(0))})`);
    assert.ok(drainEvents(m).every((e) => e.type !== 'halted'), 'nobody gave up');
    return m.tanks.map((k) => [k.x, k.z]);
  };
  assert.deepEqual(play(), play(), 'the same every time');
});

test('a unit waiting for a lane stops waiting at a new order, and gives up when the lane never opens', () => {
  const m = setup([{ kind: 'heavy', x: 200, z: 140 }, { kind: 'light', x: 190, z: 135 }, { kind: 'light', x: 190, z: 145 }], wall('heavy', 240), pass);
  const [bison, a, b] = m.tanks;
  orderMove(m, 0, m.tanks.map((t) => t.id), 290, 140);
  assert.ok(a.lane && b.lane);
  assert.equal(orderMove(m, 0, [a.id], 170, 135).ok, true);
  assert.equal(a.lane, null, 'a new order ends the wait');
  m.tanks.splice(m.tanks.indexOf(bison), 1); // nobody opens the lane
  const events = [];
  for (let i = 0; i < (LANE_WAIT + 3) * 30; i++) { stepMatch(m); events.push(...drainEvents(m)); }
  assert.equal(b.lane, null);
  assert.ok(b.x < 230 && !b.path, 'it stays on its side');
  assert.ok(events.some((e) => e.type === 'halted' && e.id === b.id), 'and says it gave up');
});

test('a unit pushing a wreck along a single-file bridge never enters ground its own grid blocks; on the shared grid it stands in the wreck\'s footprint', () => {
  // The shared grid (match.nav) blocks a wreck's footprint, its radius plus TANK_RADIUS, by whole cells: a unit in contact with the wreck it pushes
  // stands inside it by design. It drives on its push grid (driveNav: pushNav), which blocks the terrain and the wrecks too heavy for it.
  let inside = 0;
  for (const kind of ['light', 'heavy']) for (const dz of [0, 0.4, 0.9]) {
    const m = setup([{ kind, x: 190, z: 141 + dz }], [{ kind: 'light', x: 236, z: 141 }], fixtureLevel({ channel: { x: 240, bridge: { z: 141, width: 6 } } })), t = m.tanks[0];
    assert.equal(orderMove(m, 0, [t.id], 300, 141).ok, true);
    for (let i = 0; i < 60 * 30; i++) {
      stepMatch(m);
      if (t.path) assert.ok(speedAt(driveNav(m, t), t.x, t.z) > 0, `${kind} ${dz}: at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) on ground its own grid blocks`);
      if (t.overWrecks === 'push' && speedAt(m.nav, t.x, t.z) <= 0) inside++;
    }
    assert.ok(speedAt(m.nav, t.x, t.z) > 0, `${kind} ${dz}: it ends on open ground`);
  }
  assert.ok(inside > 0, 'it did stand in the footprint on the shared grid');
});

test('the real Rhino (#180): it drives through 10 Bison wrecks in a pass in at most 1.3 times the time of open ground; a Heron cannot', () => {
  const run = (kind, wrecks) => {
    const m = setup([{ kind, x: 190, z: 140 }], wrecks, pass), t = m.tanks[0];
    const ok = orderMove(m, 0, [t.id], 290, 140).ok;
    return { ok, time: ok ? until(m, () => t.x >= 270, 120) : Infinity };
  };
  const free = run('breaker', []), full = run('breaker', TEN);
  assert.ok(full.time <= 1.3 * free.time, `${full.time.toFixed(1)} s, open ${free.time.toFixed(1)} s`);
  const heron = run('howitzer', TEN);
  assert.ok(!heron.ok || heron.time === Infinity, 'a Heron (push 6) does not get through a wall of Bison wrecks');
});
