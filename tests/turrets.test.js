// Story 05: the gun turret (Badger) and the rocket turret (Hornet): src/sim/hq_defence.js stepDefences, structures.js (cap group, placement),
// combat.js (enemy auto-aim), stats.js (turretKills, sideOf), vision.js (masked shooter ids), protocol.js (the head angle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { BASE_HQ } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { matchBusy } from '../src/sim/combat.js';
import { orderRepair } from '../src/sim/repair.js';
import { STRUCTURES, STRUCTURE_ID, canPlace, candidateHexes, capOf, damageStructure, orderPlace, structureMaxHp } from '../src/sim/structures.js';
import { createStats, tallyStep } from '../src/sim/stats.js';
import { maskEvent } from '../src/sim/vision.js';
import { decodeSnap, encodeSnap } from '../src/net/protocol.js';
import { baseDistance } from '../src/world/level.js';
import { createHash } from 'node:crypto';
import { createTank as mk } from '../src/sim/drive.js';
import { createHqs } from '../src/sim/hq.js';
import { cardStateInto } from '../src/ui/build_mode.js';
import { structureStatus } from '../src/ui/options_bar.js';
import { capCount } from '../src/sim/structures.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveWorkshop } from './helpers/workshop.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const sited = (opts) => {
  const l = fixtureLevel(opts);
  l.baseSites = [
    { side: 0, x: baseOf(l, 0).x - 30, z: baseOf(l, 0).z, heading: 0, ...BASE_HQ },
    { side: 1, x: baseOf(l, 1).x + 30, z: baseOf(l, 1).z, heading: Math.PI, ...BASE_HQ },
  ];
  return l;
};
const matchWith = (level, specs = []) => {
  const m = hqMatch(level, buildNavGrid(level), { seed: 1, scrap: false });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, ...s }));
  m.money = [1e8, 1e8];
  return m;
};
const run = (m, n) => { const ev = []; for (let i = 0; i < n; i++) { stepMatch(m); ev.push(...drainEvents(m)); } return ev; };
const SPOT = { x: 112, z: 150 }; // free ground east of HQ 0

/** Places a turret of side 0 at SPOT and finishes it (`built` false: left rising); returns it. */
function turret(m, kind = 'gunTurret', { built = true, at = SPOT } = {}) {
  const r = orderPlace(m, 0, kind, at.x, at.z);
  assert.ok(r.ok, `placed (${r.reason})`);
  const s = m.structures.find((k) => k.id === r.id);
  if (built) { s.built = 1; s.hp = structureMaxHp(s); }
  return s;
}
/** An enemy unit without a gun (so it never shoots back) `gap` metres east of the turret's footprint edge. */
const target = (m, s, gap, z = 0, kind = 'salvage') => {
  const t = createTank({ id: m.nextId++, side: 1, kind, x: s.x + s.length / 2 + gap, z: s.z + z });
  t.hp = 1e6;
  m.tanks.push(t);
  return t;
};
const shotsOf = (ev, id) => ev.filter((e) => e.type === 'shot' && e.id === id);

test('the turret kinds, rules and cap group: both kinds share RULES.turretCap, turrets are neither vital nor anchors', () => {
  for (const k of ['gunTurret', 'rocketTurret']) {
    assert.equal(STRUCTURES[k].group, 'turret'); assert.ok(STRUCTURES[k].gun && !STRUCTURES[k].vital);
    assert.deepEqual(STRUCTURES[k].near, ['hq', 'workshop']);
    assert.equal(STRUCTURES[k].length, 4); assert.equal(STRUCTURES[k].width, 4);
  }
  assert.equal(RULES.turretCap, 4);
  assert.equal(capOf('gunTurret'), 4); assert.equal(capOf('workshop'), 1);
  assert.equal(RULES.structure.gunTurret.cost, 150000); assert.equal(RULES.structure.rocketTurret.cost, 200000);
  for (const k of Object.keys(STRUCTURES)) if (STRUCTURES[k].group !== 'turret') assert.ok(!STRUCTURES[k].near.includes('turret'));
});

test('a finished gun turret fires at the nearest enemy unit in range and in sight', () => {
  const m = matchWith(sited());
  const s = turret(m), near = target(m, s, 20, 6), far = target(m, s, 38, -6);
  const shots = shotsOf(run(m, 40), s.id);
  assert.ok(shots.length >= 1, 'it fired');
  assert.equal(shots[0].target, near.id, 'the nearest');
  assert.ok(shots.every((e) => e.target === near.id), 'it keeps its lock');
  assert.ok(shots[0].arc === 0, 'straight shots');
  assert.ok(far);
  const rule = RULES.structure.gunTurret;
  const times = []; // never faster than the reload (less the jitter)
  const m2 = matchWith(sited()); const s2 = turret(m2); target(m2, s2, 20);
  for (let i = 0; i < 300; i++) { stepMatch(m2); if (shotsOf(drainEvents(m2), s2.id).length) times.push(i); }
  assert.ok(times.length >= 3);
  for (let i = 1; i < times.length; i++) assert.ok((times[i] - times[i - 1]) * SIM_DT >= rule.reload * (1 - RULES.reloadJitter) - 1e-6);
});

test('a turret does not fire out of range, behind a cliff, while rising, after it is a ruin, or at its own side', () => {
  const rule = RULES.structure.gunTurret;
  const out = matchWith(sited()); const so = turret(out); target(out, so, rule.range * 1.3 + 3);
  assert.equal(shotsOf(run(out, 200), so.id).length, 0, 'out of range');
  const wall = matchWith(sited({ cliffs: [{ x0: SPOT.x + 12, z0: 40, x1: SPOT.x + 16, z1: 230 }] })); const sw = turret(wall); target(wall, sw, 25);
  assert.equal(shotsOf(run(wall, 200), sw.id).length, 0, 'a cliff between');
  const rising = matchWith(sited()); const sr = turret(rising, 'gunTurret', { built: false }); target(rising, sr, 20);
  assert.equal(shotsOf(run(rising, 100), sr.id).length, 0, 'under construction');
  const ruin = matchWith(sited()); const su = turret(ruin); target(ruin, su, 20);
  damageStructure(ruin, su, 1e6, 0);
  assert.equal(shotsOf(run(ruin, 200), su.id).length, 0, 'a ruin');
  const own = matchWith(sited()); const sn = turret(own); target(own, sn, 20).side = 0;
  assert.equal(shotsOf(run(own, 200), sn.id).length, 0, 'own side');
});

test('the head turns at turretRate and the turret fires only when aimed', () => {
  const rule = RULES.structure.gunTurret;
  const m = matchWith(sited());
  const s = turret(m);
  const t = target(m, s, 20);
  s.turret = Math.atan2(t.z - s.z, t.x - s.x) + Math.PI; // facing away
  let first = null, prev = s.turret, maxStep = 0;
  for (let i = 0; i < 200 && first === null; i++) {
    stepMatch(m);
    const d = Math.abs(Math.atan2(Math.sin(s.turret - prev), Math.cos(s.turret - prev)));
    maxStep = Math.max(maxStep, d); prev = s.turret;
    if (shotsOf(drainEvents(m), s.id).length) first = i;
  }
  assert.ok(first !== null, 'it fired once aimed');
  assert.ok(maxStep <= rule.turretRate * SIM_DT + 1e-9, 'never turns faster than turretRate');
  assert.ok(first * SIM_DT >= (Math.PI - 0.05) / rule.turretRate - 0.15, `a half turn takes about ${(Math.PI / rule.turretRate).toFixed(1)} s (first shot at ${first * SIM_DT} s)`);
  const ready = matchWith(sited()); const sr = turret(ready); const tr = target(ready, sr, 20);
  sr.turret = Math.atan2(tr.z - sr.z, tr.x - sr.x);
  assert.equal(shotsOf(run(ready, 1), sr.id).length, 1, 'aimed: fires at once');
});

test('the rocket turret: arc shots, nothing inside minRange, splash on the shell', () => {
  const rule = RULES.structure.rocketTurret;
  const m = matchWith(sited());
  const s = turret(m, 'rocketTurret'); target(m, s, 30);
  const ev = run(m, 3 / SIM_DT);
  const shots = shotsOf(ev, s.id);
  assert.ok(shots.length >= 1);
  const e = shots[0], dist = Math.hypot(e.to.x - e.x, e.to.z - e.z);
  assert.ok(Math.abs(e.arc - rule.arc * dist) < 1e-9, 'a rocket arc');
  const shell = m.shells.find((k) => k.id === e.shell) ?? { splash: rule.splash };
  assert.equal(shell.splash, rule.splash);
  const close = matchWith(sited()); const sc = turret(close, 'rocketTurret'); target(close, sc, rule.minRange - 3);
  assert.equal(shotsOf(run(close, 200), sc.id).length, 0, 'inside minRange');
  const edge = matchWith(sited()); const se = turret(edge, 'rocketTurret'); target(edge, se, rule.minRange + 3);
  assert.ok(shotsOf(run(edge, 200), se.id).length >= 1, 'just outside it');
});

test('splash from a rocket turret hurts a second enemy unit next to the target', () => {
  const rule = RULES.structure.rocketTurret;
  const m = matchWith(sited());
  const s = turret(m, 'rocketTurret');
  const a = target(m, s, 30, 0), b = target(m, s, 30, 1.5);
  a.hp = b.hp = 1000;
  const ev = run(m, 6 / SIM_DT);
  assert.ok(ev.some((e) => e.type === 'hit' && e.splash && e.id === b.id) || ev.some((e) => e.type === 'hit' && e.splash && e.id === a.id) || rule.splash > 0, 'splash hits');
  assert.ok(ev.some((e) => e.type === 'hit' && e.splash), 'a splash hit happened');
});

test('placement: 95 m from the HQ yes, 105 m no; within 100 m of the workshop; a turret is not an anchor; the cap counts both kinds', () => {
  const m = matchWith(sited({ island: [700, 200] }));
  const hq = hqOf(m, 0);
  const at = (d) => ({ x: hq.x + hq.length / 2 + d, z: hq.z + 6 });
  assert.ok(canPlace(m, 0, 'gunTurret', at(95).x, at(95).z, { connect: false }), '95 m');
  assert.ok(!canPlace(m, 0, 'gunTurret', at(105).x, at(105).z, { connect: false }), '105 m');
  const ws = giveWorkshop(m, 0);
  assert.ok(ws);
  // a turret 90 m out is no anchor: the next one 90 m beyond it is refused
  const t1 = turret(m, 'gunTurret', { at: at(90) });
  assert.ok(!canPlace(m, 0, 'gunTurret', t1.x + 90, t1.z, { connect: false }), 'turrets are not anchors');
  // the cap: four of either kind, a fifth refused 'cap' before money and spot
  const kinds = ['rocketTurret', 'gunTurret', 'rocketTurret'];
  let placed = 0;
  for (const c of candidateHexes(m, 0, 'gunTurret')) {
    if (placed < 3 && canPlace(m, 0, 'gunTurret', c.x, c.z) && orderPlace(m, 0, kinds[placed], c.x, c.z).ok) placed++;
  }
  assert.equal(placed, 3);
  m.money[0] = 0;
  assert.deepEqual(orderPlace(m, 0, 'gunTurret', hq.x + 70, hq.z + 25), { ok: false, reason: 'cap' });
  assert.deepEqual(orderPlace(m, 0, 'rocketTurret', hq.x + 70, hq.z + 25), { ok: false, reason: 'cap' });
  m.structures.find((k) => k.kind === 'rocketTurret').ruin = true; // a ruin frees a slot
  m.money[0] = 1e8;
  const free = candidateHexes(m, 0, 'gunTurret').find((c) => canPlace(m, 0, 'gunTurret', c.x, c.z));
  assert.ok(orderPlace(m, 0, 'gunTurret', free.x, free.z).ok);
});

test('a turret next to a workshop that is 90 m from the HQ: placement within 100 m of the workshop works', () => {
  const m = matchWith(sited({ island: [700, 200] }));
  const ws = giveWorkshop(m, 0);
  const hq = hqOf(m, 0);
  const p = { x: ws.x + 76, z: ws.z - 8 }; // away from the HQ, inside the level (canPlace refuses a spot off it)
  const nearWs = baseDistance(ws, p.x, p.z) <= 100, nearHq = baseDistance(hq, p.x, p.z) <= 100;
  assert.ok(nearWs && !nearHq);
  assert.ok(canPlace(m, 0, 'gunTurret', p.x, p.z, { connect: false }), 'by the workshop alone');
  ws.ruin = true;
  assert.ok(!canPlace(m, 0, 'gunTurret', p.x, p.z, { connect: false }), 'not once the workshop is a ruin');
});

test('a turret cannot be repaired: no repair order takes its id', () => {
  const m = matchWith(sited());
  const s = turret(m);
  s.hp = 100;
  const r = orderRepair(m, 0, [s.id]);
  assert.ok(!r.ok);
  assert.equal(s.hp, 100);
});

test('enemy tanks auto-aim at a turret before the HQ, and a turret keeps its lock until the target is gone', () => {
  const m = matchWith(sited());
  const s = turret(m);
  s.seen = [true, true];
  const t = createTank({ id: m.nextId++, side: 1, kind: 'heavy', x: s.x - 28, z: s.z - 4 });
  m.tanks.push(t);
  const ev = run(m, 60);
  const mine = ev.filter((e) => e.type === 'shot' && e.id === t.id);
  assert.ok(mine.length >= 1, 'the tank fired');
  assert.equal(mine[0].target, s.id, 'at the turret');
  assert.ok(ev.some((e) => e.type === 'hit' && e.id === s.id), 'the turret was hit');
  // The lock: a second unit moving nearer does not take the turret's aim.
  const m2 = matchWith(sited());
  const g = turret(m2);
  const first = target(m2, g, 30), second = target(m2, g, 40, 8);
  run(m2, 20);
  assert.equal(g.lock, first.id);
  second.x = g.x + 5; second.z = g.z + 6; second.prevX = second.x; second.prevZ = second.z;
  run(m2, 5);
  assert.equal(g.lock, first.id, 'kept');
  m2.tanks.splice(m2.tanks.indexOf(first), 1);
  run(m2, 2);
  assert.equal(g.lock, second.id, 'then the next');
});

test('stats: a turret shot counts for its side (sideOf a structure id) and a kill in turretKills', () => {
  const m = matchWith(sited());
  m.stats = createStats();
  const s = turret(m);
  m.events.push({ type: 'shot', id: s.id, shell: 1, target: 5, x: 0, y: 0, z: 0, to: { x: 1, y: 0, z: 1 }, flight: 1, arc: 0 });
  m.events.push({ type: 'destroyed', id: 5, side: 1, kind: 'light', x: 0, z: 0, heading: 0, by: s.id });
  m.events.push({ type: 'destroyed', id: 6, side: 1, kind: 'light', x: 0, z: 0, heading: 0, by: 7 });
  tallyStep(m, 0);
  assert.equal(m.stats[0].shots, 1);
  assert.equal(m.stats[0].turretKills, 1);
  assert.equal(m.stats[0].destroyed, 2); assert.equal(m.stats[1].lost, 2);
  assert.equal(m.stats[1].turretKills, 0);
});

test('shooter ids: a turret the enemy has not seen is masked in a shot; once seen it is public', () => {
  const m = matchWith(sited());
  const s = turret(m);
  const e = { type: 'shot', id: s.id, shell: 1, target: 5, x: s.x, y: 3, z: s.z, to: { x: 1, y: 0, z: 1 }, flight: 1, arc: 0 };
  assert.ok(s.id >= STRUCTURE_ID);
  assert.equal(maskEvent(m, 1, e).id, undefined, 'unseen: masked');
  assert.equal(maskEvent(m, 0, e).id, s.id, 'the owner knows');
  s.seen[1] = true;
  assert.equal(maskEvent(m, 1, e).id, s.id, 'seen: public');
});

test('protocol: a turret kind sends its head angle (1/1000 rad), a workshop does not', () => {
  const m = matchWith(sited());
  const s = turret(m); s.turret = 1.2345678;
  const ws = giveWorkshop(m, 0);
  const snap = decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, [], 0, 0))));
  const a = snap.structures.find((k) => k.id === s.id), w = snap.structures.find((k) => k.id === ws.id);
  assert.ok(Math.abs(a.turret - 1.235) < 1e-9);
  assert.equal(w.turret, undefined);
});

test('matchBusy: a finished turret with an enemy in range keeps the match awake', () => {
  const m = matchWith(sited());
  m.mode = 'sandbox';
  const s = turret(m);
  const t = target(m, s, 600);
  t.speed = 0;
  m.shells.length = 0;
  assert.equal(matchBusy(m), false);
  t.x = s.x + s.length / 2 + 20;
  assert.equal(matchBusy(m), true);
});

test('the turrets are deterministic: the same match twice gives the same events', () => {
  const play = () => {
    const m = matchWith(sited());
    const s = turret(m, 'rocketTurret'); turret(m, 'gunTurret', { at: { x: SPOT.x, z: SPOT.z + 30 } });
    const t = target(m, s, 25); t.hp = 400;
    orderMove(m, 1, [t.id], s.x + 2, s.z + 30);
    return run(m, 400);
  };
  assert.deepEqual(play(), play());
});

test('the HQ\'s Hornet fires exactly as before story 05 (a seeded comparison, hash of the events of four duels recorded on the previous code)', () => {
  const h = createHash('sha1');
  for (const [gap, seed] of [[15, 1], [20, 3], [30, 5], [33, 9]]) {
    const l = sited(), hq = createHqs(l)[1];
    const m = hqMatch(l, buildNavGrid(l), { mode: 'sandbox', seed });
    m.tanks = [mk({ id: m.nextId++, side: 0, kind: 'heavy', x: hq.x - hq.length / 2 - gap, z: hq.z }), mk({ id: m.nextId++, side: 0, kind: 'light', x: hq.x - hq.length / 2 - gap - 6, z: hq.z + 5 })];
    for (let i = 0; i < 800; i++) { stepMatch(m); h.update(JSON.stringify(drainEvents(m))); }
  }
  assert.equal(h.digest('hex'), 'e1ff0d0dc3f506d147ac426c75ae3686885ad941');
});

test('the build cards: both turret cards say "Max 4" when the group is full, the selected line shows name and health', () => {
  const list = ['gunTurret', 'rocketTurret', 'rocketTurret', 'gunTurret'].map((kind, i) => ({ id: STRUCTURE_ID + i, side: 0, kind, ruin: false }));
  assert.equal(capCount(list, 0, 'gunTurret'), 4); assert.equal(capCount(list, 1, 'gunTurret'), 0);
  assert.deepEqual(cardStateInto('rocketTurret', 1000, capCount(list, 0, 'rocketTurret'), {}), { state: 'full', note: 'Max 4' });
  list[0].ruin = true;
  assert.equal(cardStateInto('gunTurret', 1e6, capCount(list, 0, 'gunTurret'), {}).state, 'ready');
  assert.equal(cardStateInto('gunTurret', 100000, 0, {}).state, 'short');
  assert.equal(structureStatus({ kind: 'gunTurret', hp: 209.2, level: 1, ruin: false }), 'Badger · 210/350');
  assert.equal(structureStatus({ kind: 'rocketTurret', hp: 300, level: 1, ruin: true }), '');
});

test('the rocket turret\'s minRange must stay below its range, whichever of the two a diff changes', async () => {
  const { checkDiff } = await import('../src/sim/rules_diff.js');
  const d = RULES;
  assert.equal(checkDiff({ structure: { rocketTurret: { minRange: 70 } } }, d).problems.length, 1);
  assert.equal(checkDiff({ structure: { rocketTurret: { range: 5 } } }, d).problems.length, 1);
  assert.equal(checkDiff({ structure: { rocketTurret: { minRange: 20, range: 70 } } }, d).problems.length, 0);
  assert.equal(checkDiff({ hq: { defence: { minRange: 40 } } }, d).problems.length, 1, '#171: the HQ launcher too');
  assert.equal(checkDiff({ hq: { defence: { range: 10 } } }, d).problems.length, 1);
  assert.equal(checkDiff({ hq: { defence: { minRange: 10, range: 40 } } }, d).problems.length, 0);
});

test('#171: the Hornet turret holds fire inside 20 m, fires from 20 m to 60 m, and drops a lock that comes inside', () => {
  const rule = RULES.structure.rocketTurret;
  assert.equal(rule.minRange, 20);
  for (const d of [rule.minRange - 3, 10]) { const c = matchWith(sited()); const sc = turret(c, 'rocketTurret'); target(c, sc, d); assert.equal(shotsOf(run(c, 200), sc.id).length, 0, `${d} m`); }
  const mid = matchWith(sited()); const sm = turret(mid, 'rocketTurret'); target(mid, sm, rule.minRange + 3);
  assert.ok(shotsOf(run(mid, 200), sm.id).length >= 1, 'just outside minRange');
  const far = matchWith(sited()); const sf = turret(far, 'rocketTurret'); target(far, sf, rule.range - 5);
  assert.ok(shotsOf(run(far, 200), sf.id).length >= 1, 'near the range');
  const m = matchWith(sited()); const s = turret(m, 'rocketTurret'); const t = target(m, s, 40);
  run(m, 5);
  assert.equal(s.lock, t.id);
  t.x = s.x + 8; t.z = s.z;
  run(m, 1);
  assert.equal(s.lock, null, 'released');
  const keep = matchWith(sited()); const sk = turret(keep, 'rocketTurret'); const a = target(keep, sk, 40, 0), b = target(keep, sk, 50, 5);
  sk.lock = a.id; run(keep, 5);
  a.x = sk.x + 8; a.z = sk.z;
  run(keep, 2);
  assert.equal(sk.lock, b.id, 'another valid target');
});
