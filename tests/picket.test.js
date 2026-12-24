// Issue #431: the Armadillo (unit id picket; wiki Spec-2026-12-23-armadillo-design): it digs itself in, fires only from its hole, and a straight shot then does it half the damage.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES, maxOf } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS, digs } from '../src/sim/kinds.js';
import { createTank } from '../src/sim/drive.js';
import { drainEvents, orderBuild, orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { matchBusy, orderAttack } from '../src/sim/combat.js';
import { dugShare, fromAbove } from '../src/sim/dig.js';
import { checkDiff } from '../src/sim/rules_diff.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { encodeSnap, decodeSnap } from '../src/net/protocol.js';
import { EARTH, RISE, SINK, dugOf } from '../src/render/picket_pose.js';
import { DIG, createDigFx } from '../src/render/dig_fx.js';
import { createFx } from '../src/render/combat_fx.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { nodeTriangles, readGlb } from './helpers/glb.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }), nav = buildNavGrid(level), R = RULES.picket;

/** A match with an Armadillo of side 0 at (100, 100) and enemies [{kind, x, z}] of side 1 that hold their fire; the HQs far away. */
function field(enemies = [], dug = false) {
  const m = hqMatch(level, nav, { mode: 'sandbox', seed: 5, scrap: false });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const a = createTank({ id: 500, side: 0, kind: 'picket', x: 100, z: 100 });
  if (dug) { a.deploy = 2; a.unfold = 1; }
  const foes = enemies.map((e, i) => Object.assign(createTank({ id: 501 + i, side: 1, kind: e.kind, x: e.x, z: e.z, heading: Math.PI }), { reload: e.fires ? 0 : 1e9 }));
  m.tanks = [a, ...foes];
  drainEvents(m);
  return { m, a, foes };
}
function run(m, s, until = () => false) {
  const out = [], end = m.time + s;
  while (m.time < end && !until()) { stepMatch(m); out.push(...drainEvents(m).map((e) => ({ ...e, at: m.time }))); }
  return out;
}

test('the Armadillo: a light unit of the tracked extension with a weapon row of its own, at most four a side', () => {
  const K = KINDS.picket;
  assert.deepEqual([K.level, K.armour, K.weapon, K.buyAt, K.code, K.holds], ['light', 'medium', 'picket', 'extTracked', 19, true]);
  assert.deepEqual([RULES.cost.picket, RULES.buildTime.picket, R.hp, R.speedFactor, RULES.vision.picket, R.range, R.digTime, R.outTime, R.dugShare, R.max], [70000, 4, 70, 0.7, 55, 45, 4, 1.5, 0.5, 4]);
  assert.deepEqual(UNIT_KINDS.filter(digs), ['picket']);
  assert.equal(maxOf('picket'), 4);
  assert.deepEqual(checkDiff({ picket: { dugShare: 0.7, max: 6 } }, RULES).problems, []);
  assert.ok(checkDiff({ picket: { dugShare: 1.5 } }, RULES).problems.length, 'more than all of the damage is no share');
});

test('it digs itself in where it stands, in 4 s, and fires only then', () => {
  const { m, a } = field([{ kind: 'light', x: 125, z: 100 }]);
  assert.ok(matchBusy(m), 'a match in which it is about to dig is not at rest');
  const events = run(m, 8), shot = events.find((e) => e.type === 'shot' && e.id === a.id);
  assert.equal(a.deploy, 2);
  assert.ok(shot && shot.at >= R.digTime - 0.05, `first shot at ${shot?.at.toFixed(2)} s`);
  assert.equal(a.x, 100, 'it stays where it is');
});

test('a move order brings it out first, in 1.5 s, and its protection stops at once', () => {
  const { m, a } = field([], true);
  orderMove(m, 0, [a.id], 130, 100);
  stepMatch(m);
  assert.deepEqual([a.deploy, a.x, dugShare(a, false)], [3, 100, 1]);
  const from = m.time;
  run(m, 5, () => a.x !== 100);
  assert.ok(Math.abs(m.time - from - R.outTime) < 0.15, `${(m.time - from).toFixed(2)} s`);
  run(m, 40, () => a.deploy === 2);
  assert.ok(Math.hypot(a.x - 130, a.z - 100) < 4 && a.deploy === 2, 'and it digs in where it was sent');
});

test('a dug-in row stays in the ground for its own traffic, which finds a way round it (review of #431)', () => {
  const { m, a } = field([], true), row = [a, ...[92, 108, 116].map((z, i) => Object.assign(createTank({ id: 510 + i, side: 0, kind: 'picket', x: 100, z }), { deploy: 2, unfold: 1 }))];
  const own = [96, 104, 112].map((z, i) => createTank({ id: 520 + i, side: 0, kind: 'heavy', x: 70, z }));
  m.tanks = [...row, ...own];
  orderMove(m, 0, own.map((t) => t.id), 140, 104);
  for (let i = 0; i < 30 * 60 && (i < 5 || own.some((t) => t.path)); i++) { stepMatch(m); for (const t of row) assert.deepEqual([t.deploy, t.x, t.path], [2, 100, null], `${m.time.toFixed(1)} s`); }
  assert.deepEqual(own.map((t) => t.x > 120), [true, true, true], own.map((t) => `${t.x.toFixed(0)}, ${t.z.toFixed(0)}`).join(' | '));
});

test('dug-in ones before the door of its hall: a new unit comes out and none of them moves', () => {
  const m = hqMatch(level, nav, { mode: 'sandbox', seed: 5, scrap: false }), hq = hqOf(m, 0);
  m.money[0] = 1e7;
  let ok = false;
  for (let dir = 0; dir < 4 && !ok; dir++) for (const [dx, dz] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) if (!ok) ok = orderBuild(m, 0, 'extTracked', hq.x + dx, hq.z + dz, dir).ok;
  assert.ok(ok);
  run(m, 12);
  const hall = m.structures.find((b) => b.kind === 'extTracked'), c = Math.cos(hall.heading), s = Math.sin(hall.heading), u = hall.length / 2;
  m.tanks = [[5, -4], [5, 2], [11, -4], [11, 2]].map(([f, l], i) => Object.assign(createTank({ id: 700 + i, side: 0, kind: 'picket', x: hall.x + c * (u + f) - s * l, z: hall.z + s * (u + f) + c * l }), { deploy: 2, unfold: 1 }));
  const row = [...m.tanks];
  assert.ok(orderBuy(m, 0, 'heavy').ok);
  run(m, 40, () => m.tanks.some((t) => t.kind === 'heavy' && !t.exit));
  assert.ok(m.tanks.some((t) => t.kind === 'heavy' && !t.exit), 'it is out');
  assert.ok(row.every((t) => t.deploy === 2));
});

test('stopped half out of its hole it digs on from where it got to', () => {
  const { m, a } = field([], true);
  orderMove(m, 0, [a.id], 130, 100);
  run(m, R.outTime / 2);
  const half = a.unfold;
  assert.ok(half > 0.2 && half < 0.8, `${half}`);
  a.path = null; a.dest = null; stepMatch(m);
  assert.ok(a.deploy === 1 && a.unfold > half && a.unfold < half + 0.1);
});

test('dug in it never drives after an enemy by itself; an order on one out of reach brings it out', () => {
  const { m, a, foes } = field([{ kind: 'howitzer', x: 100 + R.range + 6, z: 100 }], true);
  run(m, 6);
  assert.deepEqual([a.x, a.deploy], [100, 2]);
  orderAttack(m, 0, [a.id], foes[0].id);
  run(m, 6);
  assert.ok(a.x > 100, 'it comes');
});

test('what flies straight does half to a dug-in one, what comes from above all of it', () => {
  const dug = { kind: 'picket', deploy: 2 };
  for (const deploy of [0, 1, 3]) assert.equal(dugShare({ kind: 'picket', deploy }, false), 1, `deploy ${deploy}`);
  assert.equal(dugShare(dug, false), 0.5);
  assert.equal(dugShare(dug, true), 1);
  assert.equal(dugShare({ kind: 'atgm', deploy: 2 }, false), 1, 'a set-up Viper is in no hole');
  assert.deepEqual([{ weapon: 'ap', arc: 0 }, { weapon: 'missile', arc: 2 }, { weapon: 'he', arc: 20 }, { weapon: 'howitzer', arc: 30 }, { weapon: 'drone', arc: 0 }].map(fromAbove), [false, false, true, true, true]);
  /** What the first hit of a `kind` at `x` takes off an Armadillo, dug in or kept on the road. */
  const hit = (kind, x, hole) => {
    const { m, a } = field([{ kind, x, z: 100, fires: true }, { kind: 'buggy', x: 118, z: 130 }], hole); // the Hare is the spotter, its gun is empty
    a.reload = 1e9; m.rng = () => 0;
    if (kind === 'atgm') Object.assign(m.tanks[1], { deploy: 2, unfold: 1 });
    for (let s = 0; s < 30 * 25 && a.hp === R.hp; s++) { if (!hole) { a.deploy = 0; a.unfold = 0; } stepMatch(m); }
    return R.hp - a.hp;
  };
  for (const [kind, x] of [['light', 125], ['heavy', 140], ['buggy', 120], ['lynx', 135], ['laser', 120], ['raider', 130], ['atgm', 150]]) {
    const [open, hole] = [hit(kind, x, false), hit(kind, x, true)];
    assert.ok(open > 0 && Math.abs(hole / open - 0.5) < 0.02, `${kind}: ${hole.toFixed(2)} of ${open.toFixed(2)}`);
  }
  for (const [kind, x] of [['mortar', 145], ['howitzer', 170]]) {
    const [open, hole] = [hit(kind, x, false), hit(kind, x, true)];
    assert.ok(open > 0 && Math.abs(hole / open - 1) < 0.02, `${kind}: ${hole.toFixed(2)} of ${open.toFixed(2)}`);
  }
});

test('a fifth one is refused', () => {
  const m = hqMatch(level, nav, { mode: 'sandbox', seed: 5 });
  m.money[0] = 1e7;
  m.tanks = Array.from({ length: R.max }, (_, i) => createTank({ id: 600 + i, side: 0, kind: 'picket', x: 60 + 8 * i, z: 60 }));
  assert.equal(orderBuy(m, 0, 'picket').ok, false);
});

test('its hole crosses the wire, and stays in the fog as it was last seen', () => {
  const { m, a, foes } = field([{ kind: 'buggy', x: 110, z: 100 }], true), memory = createFogMemory(1);
  m.tanks.push(createTank({ id: 510, side: 1, kind: 'buggy', x: 300, z: 300 }));
  const seen = (side) => decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, [], 0, side)))).tanks.find((t) => t.id === a.id);
  for (const side of [0, 1]) assert.deepEqual([seen(side).kind, seen(side).deploy, seen(side).unfold], ['picket', 2, 1]);
  memory.update(m);
  foes[0].x = foes[0].prevX = 300; // nobody of side 1 looks at the hole any more
  memory.update(m);
  assert.deepEqual([memory.ghosts.find((g) => g.id === a.id)?.deploy, memory.ghosts.find((g) => g.id === a.id)?.unfold], [2, 1]);
});

test('the bank of earth: page and model script agree, and it is all under the ground while the unit drives', () => {
  const script = readFileSync(new URL('../tools/blender/kit/picket.py', import.meta.url), 'utf8');
  for (const [name, v] of Object.entries({ EARTH, SINK, RISE })) assert.match(script, new RegExp(`${name}(?:, \\w+)* = .*${v}`), name);
  assert.deepEqual([dugOf(0), dugOf(0.5), dugOf(1), dugOf(undefined)], [0, 0.5, 1, 0]);
});

test('its models: the nodes, at most the triangles of the spec, the bank only where the battle draws it near or far', () => {
  for (const [lod, most, bank] of [[0, 16000, false], [1, 3500, true], [2, 1400, true], [3, 700, true]]) {
    const name = `units/picket/picket_lod${lod}`, nodes = readGlb(name).json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name);
    assert.deepEqual(nodes.sort(), ['gun', 'hull', 'turret'], `lod${lod}`);
    const tris = nodes.flatMap((n) => nodeTriangles(name, n)), tags = new Set(tris.map((t) => t.part));
    assert.ok(tris.length > 300 && tris.length <= most, `lod${lod}: ${tris.length} triangles`);
    assert.equal(tags.has(EARTH), bank, `lod${lod} bank`);
  }
});

test('the dust of its digging: only while the earth moves, only in sight', () => {
  const fx = createFx({ smoke: 1 }), born = [];
  const view = createDigFx({ fx, groundAt: () => 1, rand: () => 0 });
  const unit = (deploy, o) => ({ id: 1, kind: 'picket', hp: 70, x: 10, z: 10, deploy, ...o });
  assert.deepEqual([0, 1, 2, 3].map((d) => view.busy([unit(d)])), [false, true, false, true]);
  assert.equal(view.busy([unit(1, { ghost: true })]), false);
  assert.equal(view.busy(null), false);
  assert.ok(DIG.dust > 0);
  view.update([unit(1)], 0.1, (x, y, z) => { born.push([x, y, z]); return false; });
  assert.deepEqual(born, [[10, 1, 10]], 'asked for its place, and nothing made off the screen');
});
