// The Heron (issue #179, kind `howitzer`) and the Rhino (issue #180, kind `breaker`): the rules of the wiki page
// Spec-2026-12-17-heron-and-rhino-design. Setup as tests/mortar.test.js: both HQs moved off the island, so only the units see.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, isIndirect, levelOf, weaponOf } from '../src/sim/kinds.js';
import { RULES, damageFactor } from '../src/sim/rules.js';
import { UNIT_NAMES } from '../src/ui/names.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { drainEvents, orderAttack, orderBuy, stepMatch } from '../src/sim/match.js';
import { fireShell, hitChance } from '../src/sim/combat.js';
import { canHitAir } from '../src/sim/air.js';
import { topSpeedOf } from '../src/sim/rules.js';
import { giveBuilding, hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel();
const nav = buildNavGrid(level);

function setup({ seed = 1, tanks = [] } = {}) {
  const m = hqMatch(level, nav, { mode: 'duel', seed });
  m.money = [10000000, 10000000];
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000; // no HQ vision, no HQ in range
  m.tanks = tanks.map((t) => createTank(t));
  for (const t of m.tanks) if (t.id === 2 && tanks.find((k) => k.id === 2)?.quiet) t.reload = 1e9; // a target that never fires
  m.nextId = 1000;
  return m;
}
function run(m, seconds, events = []) {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepMatch(m); events.push(...drainEvents(m)); }
  return events;
}
const shotsOf = (events, id) => events.filter((e) => e.type === 'shot' && e.id === id);
const HERON = { id: 1, side: 0, kind: 'howitzer', x: 100, z: 140 };

test('the Heron and the Rhino: the kinds and numbers of the spec', () => {
  assert.deepEqual([UNIT_NAMES.howitzer, UNIT_NAMES.breaker], ['Heron', 'Rhino']);
  assert.deepEqual([KINDS.howitzer.buyAt, KINDS.howitzer.needLevel, KINDS.howitzer.max, levelOf('howitzer')], ['extTracked', undefined, 2, 'medium']);
  assert.deepEqual([KINDS.breaker.buyAt, KINDS.breaker.needLevel, KINDS.breaker.max, levelOf('breaker')], ['extTracked', undefined, 2, 'heavy']);
  assert.equal(isIndirect('howitzer'), true);
  assert.equal(isIndirect('breaker'), false);
  assert.deepEqual([weaponOf('howitzer'), weaponOf('breaker')], ['howitzer', 'demo']); // #345: the Heron's own row (was 'he')
  assert.notEqual(KINDS.howitzer.code, KINDS.breaker.code);
  for (const k of Object.keys(KINDS)) if (k !== 'howitzer' && k !== 'breaker') assert.ok(![KINDS.howitzer.code, KINDS.breaker.code].includes(KINDS[k].code), `track code of ${k} reused`);
  const h = RULES.howitzer;
  assert.deepEqual([RULES.cost.howitzer, RULES.buildTime.howitzer, h.hp, h.range, h.minRange, h.damage, h.reload, h.splash, h.splashShare, RULES.vision.howitzer, h.turretRate, h.speedFactor, h.moveFire, h.revealTime],
    [200000, 8, 160, 95, 30, 45, 5, 4, 0.5, 45, 0.6, 0.75, 0.5, 6]); // damage 60 -> 45 with #170; hp 200 -> 160 with #345 (the spec's 160)
  assert.deepEqual(RULES.damageTable.howitzer, { light: 0.5, medium: 1, heavy: 1, building: 1.5 }); // #345: it loses in the open, breaks buildings as HE
  const r = RULES.breaker;
  assert.deepEqual([RULES.cost.breaker, RULES.buildTime.breaker, r.hp, r.range, r.damage, r.reload, r.splash, r.splashShare, RULES.vision.breaker, r.speedFactor],
    [300000, 13, 450, 28, 60, 3.5, 2, 0.3, 45, 0.75]); // hp 600 -> 450 with #345
  assert.deepEqual([r.size, r.accuracyFalloff], [1.3, 0.8]); // #345: it loses to Hares, Jackals, Lynxes and Bisons without escort (tools/duel_matrix.mjs)
  assert.deepEqual(RULES.damageTable.demo, { light: 0.25, medium: 0.8, heavy: 1, building: 2.5 }); // light 0.5 -> 0.25 with #345
  assert.ok(r.speedFactor < RULES.heavy.speedFactor && h.speedFactor < RULES.heavy.speedFactor, 'both slower than the Bison');
});

test('bought only at the tracked extension (#295: no levels, the Rhino at once); a third one of either is refused', () => {
  const m = setup();
  assert.equal(orderBuy(m, 0, 'howitzer').reason, 'locked', 'no tracked extension');
  giveBuilding(m, 0, 'extWheeled', 60, 100);
  assert.equal(orderBuy(m, 0, 'howitzer').reason, 'locked', 'not at the wheeled extension');
  const tw = giveBuilding(m, 0, 'extTracked', 60, 180);
  assert.ok(orderBuy(m, 0, 'howitzer').ok);
  assert.ok(orderBuy(m, 0, 'howitzer').ok);
  assert.equal(orderBuy(m, 0, 'howitzer').reason, 'max', 'a third Heron');
  tw.build.queue.length = 0; tw.build.ready.length = 0;
  m.tanks.push(createTank({ id: 50, side: 0, kind: 'breaker', x: 200, z: 60 }));
  assert.ok(orderBuy(m, 0, 'breaker').ok);
  assert.equal(orderBuy(m, 0, 'breaker').reason, 'max', 'one alive and one queued: a third Rhino');
  assert.equal(orderBuy(m, 1, 'breaker').reason, 'locked', 'the other side has no tracked extension');
});

test('the Heron fires at what its side sees from 30 to 95 m, also over cover, never closer', () => {
  const foe = { id: 2, side: 1, kind: 'light', x: 170, z: 140, quiet: true }; // a Jackal that never fires (the Mule of before is gone, #294)
  const spotter = { id: 9, side: 0, kind: 'buggy', x: 175, z: 150 };
  const m = setup({ tanks: [HERON, foe, spotter] });
  const shots = shotsOf(run(m, 12), 1);
  assert.ok(shots.length >= 1, 'it fires at 70 m at what the Hare sees');
  assert.equal(shots[0].lob, true);
  assert.equal(shots[0].target, 2);
  assert.ok(shots[0].arc > 0 && shots[0].arc < 0.3 * 70, 'a low arc, flatter than the Beetle\'s');
  const blind = setup({ tanks: [HERON, foe] }); // 70 m, beyond its own 45 m sight, no spotter
  assert.equal(shotsOf(run(blind, 12), 1).length, 0, 'nothing its side does not see');
  const far = setup({ tanks: [HERON, { ...foe, x: 100 + RULES.howitzer.range + 10 }, { ...spotter, x: 190 }] });
  assert.equal(shotsOf(run(far, 12), 1).length, 0, 'nothing beyond 95 m');
  const close = setup({ tanks: [HERON, { id: 2, side: 1, kind: 'light', x: 100 + RULES.howitzer.minRange - 4, z: 140, quiet: true }] });
  assert.equal(shotsOf(run(close, 10), 1).length, 0, 'not by itself inside 30 m');
  assert.ok(orderAttack(close, 0, [1], 2).ok);
  assert.equal(shotsOf(run(close, 10), 1).length, 0, 'not on an order either');
});

test('the Heron never leaves its place by itself: it drives only on an order (#365)', () => {
  const spotted = (kind, dx) => { // an enemy that never fires, `dx` m away, seen by a Hare that is out of the way
    const m = setup({ tanks: [{ ...HERON, kind }, { id: 2, side: 1, kind: 'light', x: 100 + dx, z: 140, quiet: true }, { id: 9, side: 0, kind: 'buggy', x: 100 + dx, z: 190 }] });
    m.tanks[2].reload = 1e9;
    return m;
  };
  const moved = (m) => Math.hypot(m.tanks[0].x - 100, m.tanks[0].z - 140);
  const farthest = (m, seconds) => { let d = 0; for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepMatch(m); drainEvents(m); d = Math.max(d, moved(m)); } return d; };
  for (const dx of [100, 110, 124]) assert.equal(farthest(spotted('howitzer', dx), 30), 0, `an enemy at ${dx} m, just out of its reach`);
  const near = spotted('howitzer', 90);
  assert.ok(shotsOf(run(near, 10), 1).length >= 1 && moved(near) === 0, 'at 90 m it fires, from its place');
  const sent = spotted('howitzer', 124);
  assert.ok(orderAttack(sent, 0, [1], 2).ok);
  assert.ok(shotsOf(run(sent, 30), 1).length >= 1 && moved(sent) > 20, 'an attack order takes it there');
  assert.ok(farthest(spotted('mortar', RULES.mortar.range + 10), 30) > 3, 'the Beetle still drives after an enemy just out of its reach');
});

test('the Heron fires while it drives, hitting half as often at top speed; it has no deploy', () => {
  const m = setup({ tanks: [HERON, { id: 2, side: 1, kind: 'heavy', x: 160, z: 140 }] });
  const [a, b] = m.tanks;
  a.speed = 0;
  const still = hitChance(m, a, b);
  a.speed = topSpeedOf('howitzer');
  assert.ok(Math.abs(hitChance(m, a, b) - still / 2) < 1e-9, `${hitChance(m, a, b)} against ${still}`);
  assert.equal(KINDS.howitzer.manual, undefined, 'no deploy order: it is not the Scorpion');
});

test('a Heron shell at a building always hits, with the damage of the table', () => {
  const m = setup({ tanks: [HERON] });
  const badger = giveBuilding(m, 1, 'gunTurret', 170, 140);
  const hp0 = badger.hp;
  m.rng = () => 0.999; // a miss for any shot that draws
  fireShell(m, m.tanks[0], badger);
  run(m, 3);
  assert.ok(hp0 - badger.hp >= RULES.howitzer.damage * damageFactor('howitzer', 'building') - 1e-9, `${hp0 - badger.hp}`);
});

test('the Rhino breaks a Badger in three shells and a base in fourteen (ten until the HQ had 2000 health, #385); it does a quarter to a light unit (#345)', () => {
  const shellsToKill = (b) => {
    const m = setup({ tanks: [{ id: 1, side: 0, kind: 'breaker', x: 100, z: 140 }] });
    const s = b(m);
    let n = 0;
    while (s.hp > 0 && n < 50) { fireShell(m, m.tanks[0], s); n++; run(m, 1); }
    return n;
  };
  assert.equal(shellsToKill((m) => giveBuilding(m, 1, 'gunTurret', 115, 140)), 3);
  assert.equal(shellsToKill((m) => { const hq = hqOf(m, 1); hq.x = 125; hq.z = 140; return hq; }), 14);
  const m = setup({ tanks: [{ id: 1, side: 0, kind: 'breaker', x: 100, z: 140 }, { id: 2, side: 1, kind: 'buggy', x: 112, z: 140 }] });
  m.rng = () => 0; // a hit
  const t = m.tanks[1], hp0 = t.hp;
  fireShell(m, m.tanks[0], t);
  run(m, 1);
  assert.ok(Math.abs(hp0 - t.hp - RULES.breaker.damage * RULES.damageTable.demo.light) < 1e-9, `${hp0 - t.hp}`);
});

test('the Rhino cannot hit a flying unit; it fells pines', () => {
  assert.equal(canHitAir('breaker'), false);
  assert.equal(canHitAir('heavy'), true);
  assert.equal(canHitAir('howitzer'), false, 'an indirect gun cannot either');
  assert.equal(KINDS.breaker.fells, true);
});

test('fog: a Heron fires at an enemy building only while its side sees it, never at one seen once and now out of sight', () => {
  const m = setup({ tanks: [{ ...HERON }, { id: 2, side: 0, kind: 'buggy', x: 150, z: 140 }] });
  const ws = giveBuilding(m, 1, 'extWheeled', 175, 140);
  const seen = run(m, 20);
  assert.ok(ws.seen[0], 'the spotter saw it');
  assert.ok(shotsOf(seen, 1).length > 0, 'with the spotter beside it the Heron shells it');
  const spotter = m.tanks.find((t) => t.id === 2);
  spotter.x = spotter.z = -500; // gone from there: nothing of side 0 sees the extension now (the Heron sees 45 m, it stands 75 m off)
  run(m, 8); // a shell still in the air lands
  const hp = ws.hp;
  const after = run(m, 30);
  assert.ok(ws.seen[0], 'the side still remembers the extension');
  assert.equal(shotsOf(after, 1).length, 0, 'no shot at a building out of sight');
  assert.equal(ws.hp, hp);
});
