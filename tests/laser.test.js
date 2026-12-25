// Issue #349: the Gecko (unit id laser, src/sim/laser.js; wiki Spec-2026-12-22-gecko-design): its beam never misses and grows on one target, starts
// again on a new one, overheats after heatTime s and cools in reload s, shows the Gecko while it fires, and goes over the wire as state.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS, isBeam } from '../src/sim/kinds.js';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack, matchBusy } from '../src/sim/combat.js';
import { coolTime, droneInReach, stepBeam } from '../src/sim/laser.js';
import { seesTank } from '../src/sim/vision.js';
import { encodeSnap, decodeSnap } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }); // flat: only distance counts
const nav = buildNavGrid(level);
const R = RULES.laser;

/** A match with a Gecko of side 0 at (100, 100) and enemies [{kind, x, z, hp?}] of side 1 that hold their fire; the HQs far away. */
function field(enemies = []) {
  const m = hqMatch(level, nav, { mode: 'sandbox', seed: 5, scrap: false });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const g = createTank({ id: 500, side: 0, kind: 'laser', x: 100, z: 100 });
  const foes = enemies.map((e, i) => Object.assign(createTank({ id: 501 + i, side: 1, kind: e.kind, x: e.x, z: e.z, heading: Math.PI }), { reload: 1e9 }, e.hp && { hp: e.hp }));
  m.tanks = [g, ...foes];
  return { m, g, foes };
}
const run = (m, s, until = () => false) => { for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(m); if (until()) return (i + 1) * SIM_DT; } return null; };
const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, `${what}: ${a}, expected ${b} +- ${d}`);

test('the Gecko: a cheap light-level unit of the tracked extension, the only one with a beam', () => {
  assert.equal(KINDS.laser.buyAt, 'extTracked'); assert.equal(KINDS.laser.level, 'light'); assert.equal(KINDS.laser.armour, 'medium');
  assert.deepEqual([RULES.cost.laser, RULES.buildTime.laser, R.hp, R.speedFactor, RULES.vision.laser, R.range], [60000, 3, 60, 1.1, 50, 30]);
  assert.deepEqual([R.beamStart, R.damage, R.rampTime, R.heatTime, R.reload, R.tick, R.revealTime], [4, 16, 4, 8, 4, 0.25, 1]);
  assert.deepEqual(RULES.damageTable.laser, { light: 1, medium: 0.52, heavy: 0.25, building: 0.25 });
  assert.deepEqual(UNIT_KINDS.filter(isBeam), ['laser']);
});

test('kill times of the design page, with the stops to cool', () => {
  for (const [kind, s] of [['buggy', 4.6], ['atgm', 5.2], ['mortar', 5.9], ['lynx', 17.9], ['light', 28.2], ['heavy', 90]]) {
    const { m, foes } = field([{ kind, x: kind === 'atgm' ? 114 : 120, z: 100 }]); // a set-up Viper is seen only close by, and what is not seen is not shot at (#501)
    near(run(m, 120, () => foes[0].hp <= 0), s, 0.5, kind);
  }
});

test('the beam never misses, draws no random number, and does the same damage to a target that drives', () => {
  const { m, foes } = field([{ kind: 'heavy', x: 110, z: 95 }]);
  m.rng = () => { throw new Error('a beam rolls no dice'); };
  orderMove(m, 1, [foes[0].id], 110, 125);
  run(m, 4);
  near(RULES.heavy.hp - foes[0].hp, (4 + 16) / 2 * 4 * 0.25, 1.2, 'four seconds of beam on a driving Bison');
  assert.equal(m.craters.length + m.shells.length, 0);
});

test('it grows to full strength in rampTime s; a new target starts again but does not cool the vehicle', () => {
  const { m, g, foes } = field([{ kind: 'heavy', x: 120, z: 100 }, { kind: 'heavy', x: 100, z: 125 }]);
  run(m, 2); near(g.beam.power, 0.5, 0.02, 'half way'); assert.equal(g.beam.target, foes[0].id);
  run(m, 2.1); assert.equal(g.beam.power, 1);
  const heat = g.heat;
  orderAttack(m, 0, [g.id], foes[1].id);
  run(m, 1.5, () => g.beam?.target === foes[1].id);
  assert.ok(g.beam.power < 0.02, `starts again (${g.beam.power})`);
  assert.ok(g.heat > heat - 0.3, 'the heat stays');
});

test('a nearer enemy does not pull the beam away', () => {
  const { m, g, foes } = field([{ kind: 'heavy', x: 125, z: 100 }, { kind: 'heavy', x: 190, z: 100 }]);
  run(m, 1);
  foes[1].x = foes[1].prevX = 112; foes[1].z = foes[1].prevZ = 108;
  run(m, 1);
  assert.equal(g.beam.target, foes[0].id); near(g.beam.power, 0.5, 0.02, 'power');
});

test('out of range the beam breaks and the vehicle cools', () => {
  const { m, g, foes } = field([{ kind: 'heavy', x: 125, z: 100 }]);
  RULES.chaseLeash = 0;
  try {
    run(m, 4); const heat = g.heat;
    foes[0].x = foes[0].prevX = 200;
    run(m, 1);
    assert.equal(g.beam, null); near(heat - g.heat, 0.25, 0.02, 'cooled in 1 s');
  } finally { RULES.chaseLeash = CHASE; }
});
const CHASE = RULES.chaseLeash;

test('after heatTime s it stops, and fires only once it is completely cool', () => {
  const { m, g } = field([{ kind: 'heavy', x: 120, z: 100 }]);
  near(run(m, 10, () => g.hot), 8, 0.1, 'overheated'); assert.equal(g.beam, null);
  near(run(m, 10, () => g.beam !== null), 4, 0.1, 'fires again');
  assert.ok(g.heat < 0.02 && g.beam.power < 0.02);
});

test('damage makes it cool slower, a rank faster', () => {
  const { g } = field();
  assert.equal(coolTime(g), 4);
  g.hp = 30; assert.equal(coolTime(g), 4.5);
  g.hp = 60; g.rank = 2; near(coolTime(g), 4 * RULES.rank.reload ** 2, 1e-9, 'rank 2');
});

test('it fires while it drives, without loss', () => {
  const { m, g, foes } = field([{ kind: 'heavy', x: 118, z: 100 }]);
  orderMove(m, 0, [g.id], 118, 120);
  run(m, 3);
  assert.ok(g.speed > 1); near(RULES.heavy.hp - foes[0].hp, (4 + 13) / 2 * 3 * 0.25, 0.9, 'damage');
});

test('two Geckos that burn each other down in the same step both go', () => {
  const { m, g } = field([{ kind: 'laser', x: 120, z: 100 }]);
  run(m, 30, () => m.tanks.length < 2);
  assert.equal(m.tanks.length, 0); assert.ok(g.hp <= 0);
});

test('the enemy sees it while it fires and revealTime s after, not before', () => {
  const { m, g, foes } = field([{ kind: 'artillery', x: 129, z: 100, hp: 1 }]);
  RULES.vision.artillery = 5;
  try {
    assert.equal(seesTank(m, 1, g), false);
    run(m, 0.1); assert.equal(seesTank(m, 1, g), true);
    run(m, 1, () => foes[0].hp <= 0);
    run(m, 0.8); assert.equal(seesTank(m, 1, g), true);
    run(m, 0.4); assert.equal(seesTank(m, 1, g), false);
    g.heat = 1;
    assert.equal(encodeSnap(m, [], 0, 1).beams, undefined, 'a Gecko in the fog is not told of');
  } finally { RULES.vision.artillery = VISION; }
});
const VISION = RULES.vision.artillery;

test('beam and heat go over the wire as state, for a player who joins too', () => {
  const { m, g, foes } = field([{ kind: 'heavy', x: 120, z: 100 }]);
  run(m, 2);
  for (const side of [0, 1, null]) {
    const t = decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, [], 0, side)))).tanks.find((k) => k.id === g.id);
    assert.equal(t.beam.target, foes[0].id); near(t.beam.power, 0.5, 0.02, 'power'); near(t.heat, 0.25, 0.02, 'heat'); assert.equal(t.hot, false);
  }
});

test('one shot and one hit a beam in the statistics; its hits are marked for the page', () => {
  const { m } = field([{ kind: 'heavy', x: 120, z: 100 }]);
  run(m, 5);
  assert.equal(m.stats[0].shots, 1); assert.equal(m.stats[0].hits, 1); assert.ok(m.stats[0].damageDone > 10);
  const hits = m.events.filter((e) => e.type === 'hit');
  assert.ok(hits.length >= 15 && hits.every((e) => e.beam === true && !('shooter' in JSON.parse(JSON.stringify(e)))));
});

test('the page keeps stepping while a Gecko is warm', () => {
  const { m, g } = field();
  assert.equal(matchBusy(m), false);
  g.heat = 0.5; assert.equal(matchBusy(m), true);
  run(m, 2.1); assert.equal(g.heat, 0); assert.equal(matchBusy(m), false);
});

test('the picture of the beam: from the lens to the target, dark red to nearly white; an overheated Gecko gives steam alone', async () => {
  const { beamLook, beamsInto } = await import('../src/render/beam_look.js');
  const cold = { ...beamLook(0) }, hot = { ...beamLook(1) };
  assert.ok(cold.r < 0.6 && cold.g < 0.1 && hot.g > 0.9 && hot.halfPx > cold.halfPx && hot.alpha > cold.alpha);
  const u = { id: 1, kind: 'laser', hp: 60, x: 0, z: 0, turret: 0, hot: false, beam: { target: 2, power: 0.5 } }, t = { id: 2, kind: 'buggy', hp: 50, x: 20, z: 0 };
  const [b] = beamsInto([u, t], [], () => 3, []);
  near(b.x, RULES.laser.muzzleForward, 1e-9); near(b.y, 3 + RULES.laser.muzzleHeight, 1e-9); assert.ok(b.tx > 17 && b.tx < 20 && b.power === 0.5);
  assert.equal(beamsInto([u], [], () => 0, []).length, 0, 'a target this page does not see draws no beam');
  assert.equal(beamsInto([{ ...u, beam: null, hot: true }], [], () => 0, [])[0].power, -1);
  assert.equal(beamsInto([{ ...u, hp: 0 }, t], [], () => 0, []).length, 0);
});

test('the picture of a beam on a base (#385): it ends on the part the wings point at, a hall or the HQ', async () => {
  const { beamsInto } = await import('../src/render/beam_look.js');
  const hq = { id: 200001, side: 1, kind: 'hq', x: 40, z: 0, heading: Math.PI, length: 12, width: 16, height: 9, ruin: false };
  const hall = { id: 200002, side: 1, kind: 'extWheeled', x: 41, z: 12, heading: Math.PI, length: 10, width: 8, height: 5.6, ruin: false };
  const own = { ...hall, id: 200003, side: 0, z: -12 };
  const u = (at) => ({ id: 1, side: 0, kind: 'laser', hp: 60, x: 0, z: 12, turret: Math.atan2(at.z - 12, at.x), hot: false, beam: { target: hq.id, power: 0.5 } });
  const end = (at, list) => { const [b] = beamsInto([u(at)], list, () => 0, []); return b; };
  assert.ok(Math.abs(end(hall, [hq, hall, own]).tz - 12) < 1, 'on the hall straight ahead');
  assert.ok(Math.abs(end(hq, [hq, hall, own]).tz) < 8.1, 'on the HQ when it points there');
  assert.ok(Math.abs(end(hall, [hq, { ...hall, ruin: true }, own]).tz) < 8.1, 'no hall stands, and one of its own side is none');
});

test('it burns down an enemy drone in reach by itself, in droneTime s of beam; not an own one, not when too hot, not off an ordered target in reach', () => {
  const drone = (m, side = 1) => { const d = { id: 900, side, truck: 1, mode: 'watch', target: null, phase: 'hover', x: 110, y: 18, z: 100, downed: false }; m.drones = [d]; return d; };
  const step = (m, g, target) => { const due = []; stepBeam(m, g, target ?? droneInReach(m, g), due, !target); return due; };
  { const { m, g } = field(); drone(m);
    let n = 0; while (m.drones.length && n < 60) { assert.equal(step(m, g).length, 0, 'no damage lands'); n++; }
    near(n * SIM_DT, R.droneTime, SIM_DT + 1e-6, 'seconds of beam');
    assert.deepEqual(m.events.filter((e) => e.type === 'droneDown').map((e) => [e.id, e.by]), [[900, g.id]]);
    assert.equal(g.beam, null); assert.ok(g.heat > 0, 'it heats up'); }
  { const { m, g } = field(); drone(m, 0); assert.equal(droneInReach(m, g), null, 'its own'); }
  { const { m, g } = field(); const d = drone(m); g.hot = true; assert.equal(droneInReach(m, g), null, 'too hot'); g.hot = false; d.x = 100 + R.droneReach + 1; assert.equal(droneInReach(m, g), null, 'out of reach'); }
});

test('two Geckos take different drones; a volley of four strikes gets past one Gecko and not past two', async () => {
  const { m, g } = field(); const g2 = createTank({ id: 499, side: 0, kind: 'laser', x: 100, z: 104 }); m.tanks.push(g2);
  m.drones = [{ id: 900, side: 1, x: 110, y: 18, z: 100 }, { id: 901, side: 1, x: 114, y: 18, z: 100 }];
  g.beam = { target: 900, power: 0 };
  assert.equal(droneInReach(m, g).id, 900); assert.equal(droneInReach(m, g2).id, 901);
  m.drones.pop(); assert.equal(droneInReach(m, g2).id, 900, 'the only one: together');
  const { DRONE_CASES, droneFight } = await import('../tools/balance.mjs');
  const arena = { level: fixtureLevel(), x: 240, z: 141 }, killed = (n) => droneFight(arena, DRONE_CASES.find((c) => c.name.includes(n)), 1).destroyed;
  assert.deepEqual([killed('1 Gecko,'), killed('2 Geckos,')], [true, false]);
});

test('online: a page is told of a beam on a drone and draws it to that drone, and draws none once the drone is down', async () => {
  const { encodeFull } = await import('../src/net/protocol.js');
  const { createOnlineView } = await import('../src/net/online_view.js');
  const { beamsInto } = await import('../src/render/beam_look.js');
  const { m, g } = field();
  m.drones = [{ id: 900, side: 1, truck: 1, mode: 'watch', target: null, phase: 'hover', x: 110, y: 18, z: 100, heading: 0, downed: false }];
  const v = createOnlineView(), wire = (x) => JSON.parse(JSON.stringify(x));
  v.applyFull(wire(encodeFull(m, 0)), 100);
  const beams = (now) => { const f = v.frame(now); return beamsInto(f.units, f.structures, () => 0, [], f.drones); };
  let now = 100;
  const run = (steps) => { for (let i = 0; i < steps; i++) { stepBeam(m, g, droneInReach(m, g), [], true); m.time += SIM_DT; now += SIM_DT; v.applySnap(wire(encodeSnap(m, [], 0, 0)), now); } };
  run(10);
  const [b] = beams(now);
  assert.deepEqual([b.id, b.tx, b.ty, b.tz], [g.id, 110, 18, 100]);
  run(60);
  assert.equal(m.drones.length, 0);
  assert.equal(beams(now + 1).length, 0);
});

// Issue #373: what drives into the beam catches it.

/** The Gecko ordered onto a Jackal at (125, 100), with `others` [{kind, x, z, side?, ...fields}] put on the field after 2 s of beam. */
function onLine(others, { order = true, target = 'light' } = {}) {
  const { m, g, foes: [prey] } = field([{ kind: target, x: 125, z: 100, hp: 5000 }]);
  if (order) orderAttack(m, 0, [g.id], prey.id);
  run(m, 2);
  assert.equal(g.beam.target, prey.id); near(g.beam.power, 0.5, 0.04, 'half way');
  const put = others.map(({ side = 1, kind, x, z, ...rest }, i) => Object.assign(createTank({ id: 600 + i, side, kind, x, z, heading: Math.PI / 2 }), { reload: 1e9, hp: 5000 }, rest));
  m.tanks.push(...put);
  return { m, g, prey, put };
}

test('an enemy that drives into the beam catches it: it takes the damage, what is behind it takes none, and the beam starts again at its weakest', () => {
  const { m, g, prey, put: [bison] } = onLine([{ kind: 'heavy', x: 112, z: 90 }]);
  run(m, 0.5); assert.equal(g.beam.target, prey.id, 'still beside the line');
  const hp = prey.hp, heat = g.heat;
  bison.z = bison.prevZ = 100; run(m, 1);
  assert.equal(g.beam.target, bison.id); near(g.beam.power, 0.25, 0.02, 'from the weakest'); assert.ok(g.heat > heat, 'it stays as hot as it was');
  assert.ok(prey.hp > hp - 0.8, `nothing after the damage that was due (${hp - prey.hp})`); near(5000 - bison.hp, (4 + 7) / 2 * 0.25, 0.4, 'a second of a cold beam on heavy armour');
  bison.z = bison.prevZ = 110; run(m, 0.5);
  assert.equal(g.beam.target, prey.id, 'the ordered target again as soon as the line is free'); near(g.beam.power, 0.125, 0.02, 'from the weakest again');
});

test('without an order the beam stays on what drove into it', () => {
  const { m, g, put: [bison] } = onLine([{ kind: 'heavy', x: 112, z: 100 }], { order: false });
  run(m, 1); assert.equal(g.beam.target, bison.id);
  bison.x = bison.prevX = 110; bison.z = bison.prevZ = 118; run(m, 1);
  assert.equal(g.beam.target, bison.id);
});

test('an own unit in the line changes nothing: Geckos in a group are not in each other\'s way', () => {
  const { m, g, prey, put: [own] } = onLine([{ kind: 'heavy', side: 0, x: 112, z: 100 }]);
  run(m, 1); assert.equal(g.beam.target, prey.id); near(g.beam.power, 0.75, 0.04, 'it goes on growing'); assert.equal(own.hp, 5000);
});

test('only what stands between the two stops the beam, and only what the Gecko sees and can hit', () => {
  const free = (o, what) => { const { m, g, prey } = onLine([o]); run(m, 0.5); assert.equal(g.beam.target, prey.id, what); near(g.beam.power, 0.625, 0.04, what); };
  free({ kind: 'heavy', x: 134, z: 100 }, 'behind the target');
  free({ kind: 'heavy', x: 92, z: 100 }, 'behind the Gecko');
  free({ kind: 'heavy', x: 112, z: 100 + RULES.heavy.bodyRadius }, 'beside the line');
  free({ kind: 'light', x: 112, z: 100, exit: { arrived: false, x: 112, z: 100 } }, 'still in the door');
  const seen = RULES.vision.laser;
  RULES.vision.laser = 30; // a set-up Viper is seen within 10.5 m of it, the target within 30
  try { free({ kind: 'atgm', x: 113, z: 100, deploy: 2, unfold: 1 }, 'a hidden Viper: the beam would give it away'); } finally { RULES.vision.laser = seen; }
});

test('of two in the line the nearest catches it', () => {
  const { m, g, put } = onLine([{ kind: 'light', x: 118, z: 100 }, { kind: 'buggy', x: 110, z: 100 }]);
  run(m, 0.3); assert.equal(g.beam.target, put[1].id);
});

test('a unit at the edge of the line does not make the beam jump to and fro', () => {
  const { m, g, put: [bison] } = onLine([{ kind: 'heavy', x: 112, z: 100 }]);
  run(m, 0.2); assert.equal(g.beam.target, bison.id);
  const shots = m.stats[0].shots;
  for (let i = 0; i < 40; i++) { bison.z = bison.prevZ = 100 + RULES.heavy.bodyRadius * (0.6 + 0.3 * (i % 2)); stepMatch(m); }
  assert.equal(m.stats[0].shots, shots); assert.ok(g.beam.power > 0.3);
});

test('a unit in front of a building the Gecko was ordered onto catches the beam', () => {
  const { m, g, foes: [hare] } = field([{ kind: 'buggy', x: 100, z: 160, hp: 5000 }]);
  const hq = hqOf(m, 1); hq.x = 122; hq.z = 100; hq.seen[0] = true;
  orderAttack(m, 0, [g.id], hq.id);
  run(m, 1); assert.equal(g.beam.target, hq.id);
  hare.x = hare.prevX = 107; hare.z = hare.prevZ = 100; run(m, 0.5);
  assert.equal(g.beam.target, hare.id);
});

test('a beam on a drone passes over what stands below it, and both pages are told of the unit that caught a beam', () => {
  { const { m, g } = field([{ kind: 'heavy', x: 108, z: 100, hp: 5000 }]);
    m.drones = [{ id: 900, side: 1, truck: 1, mode: 'watch', target: null, phase: 'hover', t0: 0, flight: 1e9, until: 1e9, centre: { x: 116, z: 100 }, r: 0, x: 116, y: 18, z: 100, heading: 0, downed: false }];
    const due = []; stepBeam(m, g, droneInReach(m, g), due, true); assert.equal(g.beam.target, 900); }
  const { m, g, put: [bison] } = onLine([{ kind: 'heavy', x: 112, z: 100 }]);
  run(m, 0.5);
  for (const side of [0, 1]) assert.equal(decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, [], 0, side)))).tanks.find((t) => t.id === g.id).beam.target, bison.id);
});
