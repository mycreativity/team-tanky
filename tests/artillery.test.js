// Story 01 / issue #231: the Scorpion (src/sim/artillery.js) supports the front: it fires by itself, only deployed, at the enemy units and
// buildings its side sees now between 40 and 150 m, values them by where they can be when its slow rockets land (a fast driver counts for
// nothing), volleys of 2 (3 with the Rocket rack), scatter that grows with distance, splash, half damage to buildings, the 6 s reveal,
// no fog leak, determinism, the wire. The bot's rules are in tests/bot.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveWorkshop } from './helpers/workshop.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, isManual } from '../src/sim/kinds.js';
import { createMatch, drainEvents, orderAttack, orderMove, stepMatch } from '../src/sim/match.js';
import * as artillery from '../src/sim/artillery.js';
import { AUTO_EVERY, autoAim, flightTime, orderDeploy, spreadAt, volleySize, waitOf } from '../src/sim/artillery.js';
import { orderPlace, orderUpgrade, structureMaxHp } from '../src/sim/structures.js';
import { eventVisibleTo, seesTank } from '../src/sim/vision.js';
import { decodeFull, encodeFull, encodeSnap, parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createSelection } from '../src/input/selection.js';
import { matchBusy } from '../src/sim/combat.js';
import { applyDiff, validateDiff, migrateDiff, STALE_ARTILLERY } from '../src/sim/rules_diff.js';

const R = RULES.artillery;
const level = fixtureLevel();
const nav = buildNavGrid(level);

/**
 * A match with only a side-0 Scorpion (id 1) at (200, 140), its spotter (a side-0 Hare, id 9, at `spot`, null: none: it fires only where its
 * side sees now) and whatever `extra` adds (side-1 units stand where they are put: nobody drives; the spotter stands about 78 m from the targets: it sees them (85 m) and they do not see it (70 m)).
 */
function setup({ seed = 1, extra = [], spot = [225, 195], grid = buildNavGrid(level) } = {}) { // a nav grid of its own: wrecks block it
  const m = createMatch(level, grid, { mode: 'duel', seed, opening: false });
  m.money = [10000000, 10000000];
  m.tanks = [createTank({ id: 1, side: 0, kind: 'artillery', x: 200, z: 140 })];
  if (spot) { const h = createTank({ id: 9, side: 0, kind: 'buggy', x: spot[0], z: spot[1] }); h.hp = 1e6; m.tanks.push(h); } // out of harm's way: the targets' guns do not matter
  for (const t of extra) { const k = createTank(t); if (t.hp) k.hp = t.hp; m.tanks.push(k); } // `hp`: a target that outlasts every volley
  m.nextId = 1000;
  return m;
}
const scorpion = (m) => m.tanks.find((t) => t.id === 1);
function run(m, seconds, events = []) {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepMatch(m); events.push(...drainEvents(m).map((e) => ({ time: m.time, ...e }))); }
  return events;
}
function until(m, pred, max = 60, events = []) {
  for (let s = 0; s < max; s += SIM_DT) { if (pred()) return s; stepMatch(m); events.push(...drainEvents(m).map((e) => ({ time: m.time, ...e }))); }
  return Infinity;
}
/** A scene with the Scorpion stood up at once (deployed, loaded, the pod at rest). */
function deployedScene(extra, opts = {}) {
  const m = setup({ ...opts, extra });
  const t = scorpion(m);
  t.deploy = 2; t.unfold = 1;
  return { m, t, unit: (id) => m.tanks.find((k) => k.id === id) };
}
const shotsOf = (events) => events.filter((e) => e.type === 'shot' && e.id === 1);
const jackal = (id, x, z, extra = {}) => ({ id, side: 1, kind: 'light', x, z, ...extra });

test('the kind: manual, bought at a level-2 Workshop, one per side, named Scorpion; the rules are the support unit\'s (issue #231)', () => {
  assert.equal(isManual('artillery'), true);
  assert.equal(isManual('heavy'), false);
  assert.equal(KINDS.artillery.buyAt, 'workshop');
  assert.equal(KINDS.artillery.needLevel, 2);
  assert.deepEqual([R.salvo, R.rackVolley, R.range, R.minRange, R.reload, R.damage, R.splash, R.deployTime, R.foldTime, R.revealTime, R.buildingShare, R.hqValue],
    [2, 3, 150, 40, 20, 60, 5, 4, 3, 6, 0.5, 400000]);
  assert.equal(KINDS.artillery.max, 1);
  assert.equal(RULES.vision.artillery, 30);
  const f = flightTime(150);
  assert.ok(f >= 3 && f <= 4, `the rockets hang ${f.toFixed(2)} s in the air at 150 m`);
  assert.ok(flightTime(40) < f);
  for (const gone of ['orderFire', 'orderAutoFire', 'dropFireOrder']) assert.equal(gone in artillery, false, `${gone} is gone`);
});

test('[Deploy] unfolds in 4 s, it never fires packed or inside minRange, [Fold] folds in 3 s; a move order folds it first; no attack order takes it', () => {
  const m = setup({ extra: [{ id: 2, side: 1, kind: 'salvage', x: 220, z: 150 }, jackal(3, 280, 140)] }); // a gunless Mule 22 m away (inside minRange), a Jackal 80 m away
  const t = scorpion(m), events = [];
  run(m, 3, events);
  assert.ok(!shotsOf(events).length && t.deploy === 0, 'packed: never fires, never unfolds by itself');
  assert.ok(orderDeploy(m, 0, [1], true).ok);
  const up = until(m, () => t.deploy === 2, 10, events);
  assert.ok(Math.abs(up - R.deployTime) <= 2 * SIM_DT, `deployed in ${up} s`);
  assert.ok(!shotsOf(events).length, 'nothing while it unfolds');
  assert.ok(events.some((e) => e.type === 'deploy' && e.on === true));
  assert.equal(orderAttack(m, 0, [1], 2).ok && t.target === 2, false, 'no attack order takes it');
  assert.ok(until(m, () => m.stats[0].volleys === 1, 10) < 10, 'deployed: it fires at the Jackal 80 m away');
  assert.ok(orderMove(m, 0, [1], 150, 120).ok);
  const before = { x: t.x, z: t.z };
  const down = until(m, () => t.deploy === 0, 10, events);
  assert.ok(Math.abs(down - R.foldTime) <= 2 * SIM_DT, `folded in ${down} s`);
  assert.deepEqual({ x: t.x, z: t.z }, before, 'it did not drive while folding');
  assert.ok(events.some((e) => e.type === 'deploy' && e.on === false));
  run(m, 3);
  assert.ok(Math.hypot(t.x - before.x, t.z - before.z) > 2, 'it drives once packed');
  const m2 = deployedScene([{ id: 2, side: 1, kind: 'salvage', x: 220, z: 150 }]).m; // only the near one
  assert.equal(shotsOf(run(m2, 25)).length, 0, 'inside minRange: nothing');
  orderDeploy(m2, 0, [1], false);
  assert.equal(scorpion(m2).deploy, 3);
});

test('it fires only at what its side sees now, between minRange and range, on the island: never at the unseen, the too near, the too far (issue #231)', () => {
  const fog = deployedScene([jackal(2, 280, 40)], { spot: null }); // nobody sees it
  assert.equal(autoAim(fog.m, fog.t), null, 'in the fog');
  assert.equal(shotsOf(run(fog.m, 25)).length, 0);
  const near = deployedScene([jackal(2, 230, 140)]); // 30 m
  assert.equal(autoAim(near.m, near.t), null, 'nearer than minRange');
  const edge = deployedScene([jackal(2, 200 + R.minRange + 1, 140)]);
  assert.equal(autoAim(edge.m, edge.t)?.id, 2, 'just outside minRange');
  const far = deployedScene([jackal(2, 200 + R.range + 12, 140)], { spot: [200 + R.range + 12, 170] });
  assert.equal(autoAim(far.m, far.t), null, 'beyond 150 m, though seen');
  const ok = deployedScene([jackal(2, 200 + R.range - 3, 140)], { spot: [200 + R.range - 3, 170] });
  assert.equal(autoAim(ok.m, ok.t)?.id, 2, 'just inside 150 m');
  const off = deployedScene([jackal(2, -20, 140)]);
  off.t.x = 40; off.t.z = 140; off.m.tanks.find((k) => k.id === 9).x = 20; off.m.tanks.find((k) => k.id === 9).z = 140;
  assert.equal(autoAim(off.m, off.t), null, 'off the island');
});

test('a volley: 2 rockets 0.4 s apart, then 20 s reload; 3 with the Rocket rack (Workshop level 3); one volley per reload at a standing target', () => {
  const { m, t } = deployedScene([jackal(2, 280, 140, { hp: 1e6 })]);
  t.reload = 0;
  const events = run(m, 3);
  const shots = shotsOf(events);
  assert.equal(shots.length, 2);
  assert.ok(Math.abs(shots[1].time - shots[0].time - R.salvoGap) < SIM_DT + 1e-9);
  assert.equal(m.stats[0].volleys, 1);
  assert.ok(t.reload > R.reload * (1 - RULES.reloadJitter) - 3 - 1e-9 && t.reload <= R.reload * (1 + RULES.reloadJitter), `reloading ${t.reload}`);
  run(m, 10);
  assert.equal(m.stats[0].volleys, 1, 'not before the reload');
  until(m, () => m.stats[0].volleys === 2, 40);
  const ws = giveWorkshop(m, 0, { level: 2 });
  assert.equal(volleySize(m, 0), 2);
  assert.ok(orderUpgrade(m, 0).ok);
  until(m, () => ws.level === 3, RULES.structure.workshop.rackTime + 5);
  assert.equal(ws.level, 3);
  assert.equal(volleySize(m, 0), 3);
  until(m, () => !t.volley && t.reload > 0, 5); // a volley under way when the rack came is over
  const volleys = m.stats[0].volleys, ev3 = [];
  until(m, () => m.stats[0].volleys === volleys + 1, 60, ev3); // the next volley, with the rack
  run(m, 2, ev3);
  assert.equal(shotsOf(ev3).length, 3, 'three rockets with the rack');
  assert.equal(structureMaxHp(ws), RULES.structure.workshop.hp + RULES.structure.workshop.upgradeHp);
});

test('scatter grows with distance: every rocket lands within spreadBase + spreadPerM x d of the aim point, and they spread', () => {
  const near = [], far = [];
  for (const [d, out] of [[60, near], [145, far]]) {
    for (let seed = 1; seed <= 12; seed++) {
      const { m } = deployedScene([jackal(2, 200 + d, 140, { hp: 1e6 })], { seed, spot: [200 + d - 55, 195] });
      for (const e of run(m, 3)) if (e.type === 'shot' && e.id === 1) out.push(Math.hypot(e.to.x - (200 + d), e.to.z - 140));
    }
    assert.ok(out.length >= 12);
    for (const r of out) assert.ok(r <= spreadAt(d) + 1e-6, `${r} within ${spreadAt(d)} at ${d} m`);
  }
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  assert.ok(mean(far) > 1.3 * mean(near), `wider far (${mean(far).toFixed(1)} m) than near (${mean(near).toFixed(1)} m)`);
});

test('splash: units round the landing point take damage falling to 0 at 5 m; buildings take half', () => {
  const { m } = deployedScene([{ id: 2, side: 1, kind: 'heavy', x: 270, z: 140 }]);
  const foe = m.tanks.find((t) => t.id === 2);
  run(m, 9);
  const lost = RULES.heavy.hp - foe.hp;
  assert.ok(lost > 0 && lost <= 2 * R.damage, `the Bison took ${lost}`);
  // a building: the same rockets on a Workshop do half
  const m2 = setup();
  const ws = giveWorkshop(m2, 1, { prefer: 'front' });
  m2.tanks[0].x = ws.x - 110; m2.tanks[0].z = ws.z; m2.tanks[0].deploy = 2; m2.tanks[0].unfold = 1;
  m2.tanks[1].x = ws.x - 70; m2.tanks[1].z = ws.z; // the spotter (out of its machine gun's reach)
  const hp0 = ws.hp;
  run(m2, 10);
  const took = hp0 - ws.hp;
  assert.ok(took > 0 && took <= R.salvo * R.damage * R.buildingShare + 1e-9, `the Workshop took ${took}`);
  assert.ok(m2.stats[0].artyDamage >= took);
});

test('fog: the enemy sees a launcher in the fog only for 6 s from each volley; the deploy event and the wire follow that; nothing leaks before', () => {
  const m = setup({ extra: [jackal(2, 290, 140)], spot: [290, 215] });
  const t = scorpion(m);
  assert.equal(seesTank(m, 1, t), false, 'the launcher stands in the fog for side 1');
  const ids = () => decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 1)))).tanks.map((u) => u.id);
  t.reload = R.deployTime + 1; // not loaded yet: no volley before the checks below
  orderDeploy(m, 0, [1], true);
  const events = run(m, R.deployTime + 0.5);
  const dep = events.find((e) => e.type === 'deploy');
  assert.equal(eventVisibleTo(m, 1, dep), false, 'no deploy news from the fog');
  assert.equal(eventVisibleTo(m, 0, dep), true);
  assert.ok(!ids().includes(1));
  const own = encodeFull(m, 0);
  assert.ok(own.routes[1] && 'reload' in own.routes[1] && 'wait' in own.routes[1], 'own routes carry the reload and the wait');
  assert.ok(!encodeFull(m, 1).routes[1], 'never the enemy\'s');
  const t0 = m.time;
  until(m, () => m.stats[0].volleys === 1, 10);
  assert.equal(seesTank(m, 1, t), true, 'revealed by the volley');
  assert.ok(ids().includes(1));
  const tuple = decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 1)))).tanks.find((u) => u.id === 1);
  assert.equal(tuple.deploy, 2);
  run(m, R.revealTime - (m.time - t0) - 0.5);
  assert.equal(seesTank(m, 1, t), true, 'still within 6 s');
  run(m, 1.5);
  assert.equal(seesTank(m, 1, t), false, 'hidden again after 6 s');
  assert.ok(!ids().includes(1));
});

test('two runs with the same seed agree (rockets draw from the match rng only; the target choice draws nothing)', () => {
  const group = [jackal(2, 270, 140), jackal(3, 272, 140), { id: 4, side: 1, kind: 'heavy', x: 300, z: 190 }];
  const { m, t } = deployedScene(group, { seed: 5 });
  const probe = createMatch(level, nav, { mode: 'duel', seed: 5, opening: false });
  for (let i = 0; i < 20; i++) autoAim(m, t);
  assert.equal(m.rng(), probe.rng(), 'autoAim took no draw');
  const once = () => {
    const s = deployedScene(group, { seed: 7 });
    const ev = run(s.m, 45);
    return JSON.stringify({ shots: shotsOf(ev).map((e) => [e.time, e.to.x, e.to.z]), hp: s.m.tanks.map((k) => [k.id, k.hp]), rng: s.m.rng() });
  };
  const a = once();
  assert.ok(JSON.parse(a).shots.length >= 2, 'it fired');
  assert.equal(a, once());
});

// The value of a target: where it can be when the rockets land (issue #231).
test('a standing pair beats a single dearer one that drives', () => {
  const heavy = { id: 4, side: 1, kind: 'heavy', x: 300, z: 190 };
  const pair = [jackal(2, 280, 140), jackal(3, 282, 140)]; // 100K + 100K x 0.6 together, 160K
  const still = deployedScene([...pair, heavy]);
  assert.equal(autoAim(still.m, still.t).id, 4, 'a standing Bison (250K) alone is worth more than the pair');
  const driving = deployedScene([...pair, heavy]);
  driving.unit(4).speed = 6; // 6 m/s x about 3 s in the air: 18 m away from where the rockets land
  const pick = autoAim(driving.m, driving.t);
  assert.ok([2, 3].includes(pick.id) && pick.score > 0, 'the pair wins once the Bison drives');
  assert.ok(Math.abs(pick.score - (R.splash > 0 ? 160000 : 0)) < 1, `the pair scores 160K (${pick.score})`);
});

/** A side-1 Hare on its way south along x = 280, already at speed, the Scorpion deployed and loaded (it fires only once the Hare is under way). */
function driverScene(drive = true) {
  const s = deployedScene([{ id: 2, side: 1, kind: 'buggy', x: 280, z: 90 }], { spot: [232, 150] });
  s.t.deploy = 0; s.t.unfold = 0; // packed meanwhile
  if (drive) assert.ok(orderMove(s.m, 1, [2], 280, 220).ok);
  run(s.m, 3);
  s.t.deploy = 2; s.t.unfold = 1; s.t.reload = 0;
  return s;
}

test('a fast driver counts for nothing: with only fast drivers in range it holds its fire and keeps the volley ready (wait "fast"); nothing in range is wait "none"', () => {
  const { m, t, unit } = driverScene();
  assert.ok(unit(2).speed > 5, `the Hare drives at ${unit(2).speed.toFixed(1)} m/s`);
  assert.equal(autoAim(m, t), null, 'a Hare at that speed is out of the blast before the rockets land');
  run(m, 1.5);
  assert.equal(t.autoPick.id, null);
  assert.equal(t.autoPick.wait, 'fast');
  assert.equal(waitOf(t), 'fast');
  assert.equal(m.stats[0].volleys, 0, 'no volley');
  assert.equal(t.reload, 0, 'the volley stays ready');
  const standing = deployedScene([jackal(2, 280, 140)]);
  assert.ok(until(standing.m, () => standing.m.stats[0].volleys === 1, 3) < 3, 'standing still: it fires at once');
  const empty = deployedScene([]);
  run(empty.m, 1);
  assert.equal(waitOf(empty.t), 'none');
  assert.equal(waitOf(setup().tanks[0]), null, 'packed: no wait');
});

test('a Hare driving past draws no volley; the same Hare standing still does', () => {
  const passing = driverScene(true);
  run(passing.m, 4);
  assert.equal(passing.m.stats[0].volleys, 0, 'passing');
  const standing = driverScene(false);
  run(standing.m, 4); // the pod swings round first
  assert.ok(standing.m.stats[0].volleys >= 1, 'standing');
});

test('buildings are targets, at their cost times buildingShare, the HQ at hqValue: a turret is fired at; a turret next to nothing loses from three standing Jackals', () => {
  const { m, t } = deployedScene([]);
  const placed = orderPlace(m, 1, 'gunTurret', 330, 150);
  assert.ok(placed.ok, `placed (${placed.reason})`);
  const turret = m.structures.find((k) => k.id === placed.id);
  turret.built = 1; turret.hp = structureMaxHp(turret);
  m.tanks.find((k) => k.id === 9).x = 280; m.tanks.find((k) => k.id === 9).z = 150;
  t.x = 215; t.z = 150;
  const aim = autoAim(m, t);
  assert.equal(aim?.id, turret.id, 'a lone turret is fired at');
  assert.ok(Math.abs(aim.score - RULES.structure.gunTurret.cost * R.buildingShare) < 1, `worth its cost x buildingShare (${aim.score})`);
  for (const [id, dz] of [[2, 0], [3, 2], [4, -2]]) { m.tanks.push(createTank({ id, side: 1, kind: 'light', x: 285, z: 190 + dz })); }
  const group = autoAim(m, t);
  assert.ok([2, 3, 4].includes(group.id), 'three standing Jackals beat the turret');
  assert.ok(group.score > aim.score);
  const hq = deployedScene([]);
  hq.m.tanks.find((k) => k.id === 9).x = hq.m.hqs[1].x - 60;
  hq.t.x = hq.m.hqs[1].x - 120; hq.t.z = hq.m.hqs[1].z;
  const hqAim = autoAim(hq.m, hq.t);
  assert.equal(hqAim?.id, hq.m.hqs[1].id, 'the HQ is fired at');
  assert.ok(Math.abs(hqAim.score - R.hqValue * R.buildingShare) < 1);
  assert.ok(hqAim.score < 3 * RULES.cost.light, 'the HQ does not outweigh a group of units');
});

test('a tie goes to the nearest point, then the lowest id; ties and picks draw nothing', () => {
  const tie = deployedScene([jackal(6, 262, 140), jackal(7, 252, 140)]);
  assert.equal(autoAim(tie.m, tie.t).id, 7, 'equal value: the nearer one');
  const same = deployedScene([jackal(8, 250, 140), jackal(7, 250, 140)]);
  assert.equal(autoAim(same.m, same.t).id, 7, 'equal value and distance: the lower id');
});

test('the auto pick: at most every AUTO_EVERY s, the pod pre-aims while it reloads, once loaded the pick holds until the volley unless its value falls to 0', () => {
  const { m, t, unit } = deployedScene([jackal(2, 270, 130)]);
  t.reload = 6;
  run(m, 0.1);
  const pick = t.autoPick;
  assert.equal(pick.id, 2);
  assert.ok(pick.next > m.time && pick.next - m.time <= AUTO_EVERY + 1e-9, 'the next pick within AUTO_EVERY s');
  run(m, 0.1);
  assert.equal(t.autoPick, pick, 'not picked again before AUTO_EVERY');
  run(m, 3);
  const want = Math.atan2(unit(2).z - t.z, unit(2).x - t.x), off = Math.atan2(Math.sin(t.turret - want), Math.cos(t.turret - want));
  assert.ok(t.reload > 0 && Math.abs(off) <= 0.05, 'the pod pre-aimed while reloading');
  // loaded: the pick made then is kept while it turns, though a richer target shows up
  t.reload = 0; t.turret = want + Math.PI;
  run(m, SIM_DT);
  assert.equal(t.autoPick.id, 2);
  m.tanks.push(createTank({ id: 4, side: 1, kind: 'heavy', x: 300, z: 190 }));
  assert.equal(autoAim(m, t).id, 4, 'the Bison is worth more now');
  until(m, () => !!t.volley, 5);
  assert.deepEqual({ x: t.volley.x, z: t.volley.z }, { x: unit(2).x, z: unit(2).z }, 'the volley at the pick kept since it was loaded');
  until(m, () => !t.volley, 5);
  run(m, AUTO_EVERY + SIM_DT);
  assert.equal(t.autoPick.id, 4, 'the next volley picks again');
  // a loaded pick is dropped as soon as its value falls to 0 (the target starts to drive away fast)
  const s = deployedScene([{ id: 2, side: 1, kind: 'buggy', x: 280, z: 90 }], { spot: [232, 150] });
  s.t.reload = 0; s.t.turret = Math.atan2(90 - 140, 80) + Math.PI; // the pod must swing round: no volley yet
  run(s.m, 2 * SIM_DT);
  assert.equal(s.t.autoPick.id, 2);
  assert.ok(orderMove(s.m, 1, [2], 280, 220).ok); // it sets off
  run(s.m, 1.5);
  assert.equal(s.t.autoPick.id, null, 'dropped as soon as it can no longer be hit');
  assert.equal(s.m.stats[0].volleys, 0);
});

test('matchBusy (the sandbox sleeps when nothing changes): a resting Scorpion is still; its unfold, fold, volley and reload are busy only while they run', () => {
  const m = setup();
  m.mode = 'sandbox';
  const t = scorpion(m);
  until(m, () => !matchBusy(m), 10);
  assert.equal(matchBusy(m), false, 'packed, at rest: still');
  orderDeploy(m, 0, [1], true);
  assert.equal(matchBusy(m), true, 'a deploy wanted');
  stepMatch(m);
  assert.equal(matchBusy(m), true, 'unfolding');
  until(m, () => t.deploy === 2, 10);
  assert.equal(matchBusy(m), false, 'deployed, loaded, nothing in range: still (the pod holds where it is)');
  m.tanks.push(createTank({ id: 2, side: 1, kind: 'heavy', x: 270, z: 150 }));
  t.reload = 5; run(m, AUTO_EVERY + SIM_DT);
  assert.equal(t.autoPick?.id, 2);
  t.reload = 0;
  assert.equal(matchBusy(m), true, 'an auto-fire target keeps the page awake');
  m.tanks.pop();
  until(m, () => !matchBusy(m), 40);
  assert.equal(matchBusy(m), false, 'gone: still again');
  orderDeploy(m, 0, [1], false);
  stepMatch(m);
  assert.equal(matchBusy(m), true, 'folding');
  assert.ok(until(m, () => !matchBusy(m), 10) < 10, 'packed and the pod back at rest: still');
  assert.equal(t.deploy, 0);
});

test('the wire: protocol 9, the deploy order parses, the fire order is gone, the own route carries reload and wait and nothing of it goes to the enemy', () => {
  assert.equal(PROTOCOL_VERSION, 9);
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'deploy', ids: [3], on: false })), { type: 'deploy', ids: [3], on: false });
  assert.equal(parseClientMessage(JSON.stringify({ type: 'fire', ids: [1], x: 10.5, z: 20 })), null);
  assert.equal(parseClientMessage(JSON.stringify({ type: 'fire', ids: [1], target: 7 })), null);
  assert.equal(parseClientMessage(JSON.stringify({ type: 'deploy', ids: [1], on: 'yes' })), null);
  const { m, t, unit } = driverScene();
  run(m, 1);
  assert.equal(encodeFull(m, 0).routes[1].wait, 'fast');
  assert.ok(!('fire' in encodeFull(m, 0).routes[1]));
  m.tanks = m.tanks.filter((k) => k.id !== 2);
  m.tanks.push(createTank({ id: 3, side: 1, kind: 'light', x: 280, z: 140 }));
  until(m, () => !!t.volley, 5);
  assert.equal(encodeFull(m, 0).routes[1].wait, null);
  t.revealUntil = m.time + 5; // even while the enemy sees the launcher
  const enemy = [JSON.stringify(encodeFull(m, 1)), JSON.stringify(encodeSnap(m, [], 0, 1))];
  for (const text of enemy) {
    assert.ok(!/"wait"/.test(text), 'no wait field for the enemy');
    assert.ok(!JSON.parse(text).routes?.[1] && !JSON.parse(text).routesChanged?.[1], 'no route of the enemy\'s Scorpion');
  }
  assert.ok(decodeFull(JSON.parse(enemy[0])).tanks.some((k) => k.id === 1), 'the enemy does see the launcher itself');
});

test('a tap with a Scorpion selected: the ground is a move order (deployed too), an enemy is no order for it', () => {
  const units = [{ id: 1, side: 0, hp: 90, kind: 'artillery', deploy: 2, x: 0, z: 0 }, { id: 2, side: 1, hp: 90, kind: 'light', x: 5, z: 5 }];
  const sel = createSelection();
  const screenOf = (u) => (u.id === 1 ? { x: 10, y: 10, r: 20 } : { x: 300, y: 300, r: 20 });
  assert.deepEqual(sel.tap({ x: 10, y: 10, units, side: 0, screenOf, visibleIds: [1, 2], ground: { x: 0, z: 0 }, now: 0 }), { select: [1] });
  assert.deepEqual(sel.tap({ x: 600, y: 100, units, side: 0, screenOf, visibleIds: [1, 2], ground: { x: 40, z: 50 }, now: 1000 }), { move: { ids: [1], x: 40, z: 50 } }, 'the ground: a move, no fire point');
  assert.equal(sel.tap({ x: 300, y: 300, units, side: 0, screenOf, visibleIds: [1, 2], ground: { x: 5, z: 5 }, now: 3000 }), null, 'an enemy: nothing for a Scorpion');
  units[0].deploy = 0;
  assert.deepEqual(sel.tap({ x: 700, y: 100, units, side: 0, screenOf, visibleIds: [1, 2], ground: { x: 40, z: 50 }, now: 5000 }), { move: { ids: [1], x: 40, z: 50 } }, 'packed: a move as well');
});

test('published overrides for the old numbers do not break the load and do not bring the old numbers back (issue #231)', () => {
  const defaults = JSON.parse(JSON.stringify(RULES));
  const old = { artillery: { range: 1000, minRange: 100, reload: 30, shellSpeed: 100, hqValue: 1000000, damage: 70 }, light: { hp: 100 } };
  const migrated = migrateDiff(old, 1000);
  assert.deepEqual(migrated, { artillery: { damage: 70 }, light: { hp: 100 } }, 'a copy of the old default is dropped, a real change stays');
  assert.equal(validateDiff(migrated, defaults).error, undefined);
  const live = JSON.parse(JSON.stringify(RULES));
  applyDiff(live, defaults, migrated);
  assert.deepEqual([live.artillery.range, live.artillery.minRange, live.artillery.reload], [150, 40, 20], 'the new defaults apply');
  assert.equal(live.artillery.damage, 70);
  assert.deepEqual(migrateDiff({ artillery: { range: 1000 } }, 1000), {}, 'nothing left of it');
  assert.deepEqual(migrateDiff({ artillery: { range: 200, reload: 10 } }, 1000), { artillery: { range: 200, reload: 10 } }, 'a deliberate value still loads');
  assert.equal(STALE_ARTILLERY.range, 1000);
  assert.equal(validateDiff({ artillery: { range: 1000 } }, defaults).error, undefined, 'a diff with 1000 is still valid to check; the load drops it');
});

test('one Scorpion a side (owner, 9 December 2026): a second is refused \'max\' while one is queued, waiting or alive; the buy button says "Max 1"', async () => {
  const { orderBuy, ownedCount } = await import('../src/sim/match.js');
  const { buyStateInto, lockNote, ownedOf } = await import('../src/ui/buy_panel.js');
  const m = createMatch(level, nav, { mode: 'duel', seed: 3, opening: false });
  m.tanks = [];
  m.money = [10000000, 10000000];
  giveWorkshop(m, 0, { level: 2 });
  assert.ok(orderBuy(m, 0, 'artillery').ok);
  assert.equal(ownedCount(m, 0, 'artillery'), 1);
  assert.deepEqual(orderBuy(m, 0, 'artillery'), { ok: false, reason: 'max' }, 'one queued');
  const money = m.money[0];
  run(m, RULES.buildTime.artillery + 1);
  assert.equal(m.money[0] >= money, true, 'nothing paid for the refusal');
  assert.equal(ownedCount(m, 0, 'artillery'), 1, 'built: waiting or out');
  assert.deepEqual(orderBuy(m, 0, 'artillery'), { ok: false, reason: 'max' });
  const ws = m.structures.find((k) => k.kind === 'workshop');
  ws.build.queue.length = 0; ws.build.ready.length = 0; // as if it drove out
  m.tanks = []; // it did: only the one below is alive
  const t = createTank({ id: 50, side: 0, kind: 'artillery', x: 100, z: 140 });
  m.tanks.push(t);
  assert.deepEqual(orderBuy(m, 0, 'artillery'), { ok: false, reason: 'max' }, 'one alive');
  t.hp = 0;
  assert.ok(orderBuy(m, 0, 'artillery').ok, 'lost: the next one may be bought');
  // the page
  const units = [{ id: 5, side: 0, kind: 'artillery', hp: 90 }];
  assert.equal(ownedOf('artillery', units, 0), 1);
  assert.equal(ownedOf('artillery', [], 0, null, { queue: ['artillery'], ready: 0 }), 1, 'queued at the Workshop');
  assert.equal(buyStateInto(5000000, 2, 'artillery', {}, 0, 2, true, 1).state, 'locked');
  assert.equal(lockNote('artillery', 2, true, 1), 'Max 1');
  assert.equal(lockNote('artillery', 1, true, 1), 'Needs Workshop upgrade', 'the Workshop first');
  assert.equal(buyStateInto(5000000, 2, 'artillery', {}, 0, 2, true, 0).state, 'ready');
});

// The bot's Scorpion (issue #231): fire_volley means "use the Scorpion"; the code then places it behind the front.
test('the bot drives the Scorpion behind its front to a spot ~110 m from the seen enemy group, deploys there, never ahead of its front; it moves along when the fight is elsewhere', async () => {
  const { createBot, createBotDriver } = await import('../src/sim/bot.js');
  const { ACTION } = await import('../src/sim/bot_brain.js');
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3, opening: false });
  m.money = [0, 0];
  const hq0 = m.hqs[0], hq1 = m.hqs[1];
  const at = (x, z) => ({ x, z });
  m.tanks = [
    createTank({ id: 5, side: 0, kind: 'artillery', x: hq0.x + 20, z: hq0.z + 10 }),
    createTank({ id: 6, side: 0, kind: 'heavy', x: 215, z: 141 }), createTank({ id: 7, side: 0, kind: 'heavy', x: 215, z: 150 }), // its front, x = 215
    createTank({ id: 8, side: 0, kind: 'buggy', x: 262, z: 200 }), // sees the enemy pair (85 m)
    createTank({ id: 20, side: 1, kind: 'salvage', x: 270, z: 141 }), createTank({ id: 21, side: 1, kind: 'salvage', x: 272, z: 141 }), // a standing pair, gunless
  ];
  m.nextId = 1000;
  for (const t of m.tanks.filter((k) => k.id >= 6 && k.id <= 8 || k.id >= 20)) t.hp = 1e6; // the front holds, and the pair outlasts the volleys
  const bot = createBot(0, { seed: 4, policy: ({ mask }) => (mask[ACTION.fire_volley] ? ACTION.fire_volley : ACTION.wait) });
  const driver = createBotDriver(bot);
  const s = m.tanks[0];
  const tick = (seconds, each = () => {}) => { for (let i = 0; i < Math.round(seconds / SIM_DT) && !m.result; i++) { driver.step(m); stepMatch(m); drainEvents(m); each(); } };
  tick(1);
  assert.equal(s.deploy, 0);
  let front = null; // its foremost fighting unit when it started to unfold
  tick(40, () => { if (front === null && s.deploy === 1) front = Math.max(...m.tanks.filter((k) => k.side === 0 && k.kind === 'heavy').map((k) => k.x)); });
  assert.equal(s.deploy, 2, 'deployed');
  const target = m.tanks.find((k) => k.id === 20);
  const d = Math.hypot(s.x - target.x, s.z - target.z);
  assert.ok(d >= R.minRange && d <= R.range, `the pair is in its range (${d.toFixed(0)} m)`);
  assert.ok(d >= 80 && d <= 140, `about the standoff (${d.toFixed(0)} m)`);
  assert.ok(s.x <= front, `not ahead of its front (${s.x.toFixed(0)} <= ${front.toFixed(0)})`);
  assert.ok(m.tanks.filter((k) => k.id >= 20).every((k) => k.hp > 0) && m.stats[0].volleys >= 1);
  assert.ok(m.stats[0].volleys >= 1, 'it fires');
  // The fight moves elsewhere: the pair is gone and another stands at the far end; after the idle time it folds and moves along, once.
  m.tanks = m.tanks.filter((k) => k.id !== 20 && k.id !== 21);
  const far = createTank({ id: 30, side: 1, kind: 'salvage', x: 330, z: 190 }); far.hp = 1e6; m.tanks.push(far);
  m.tanks.find((k) => k.id === 8).x = 330 - 55; m.tanks.find((k) => k.id === 8).z = 190 + 55;
  const folds = [];
  let n = 0;
  tick(90, () => { // the own front has moved up with the fight (the test holds the heavies there)
    if (n++ % 30 === 0) for (const k of m.tanks.filter((u) => u.id === 6 || u.id === 7)) { k.x = 300; k.z = k.id === 6 ? 160 : 170; k.path = null; k.speed = 0; }
    if (s.deploy === 3 && !folds.includes(m.time | 0)) folds.push(m.time | 0);
  });
  assert.ok(Math.hypot(s.x - far.x, s.z - far.z) <= R.range, 'it moved along: the new target is in range');
  assert.ok(folds.length >= 1 && folds.length <= 4, `it folded to move, not back and forth (${folds.length} s with a fold)`);
});
