// Issue #295: the HQ extensions. A wheeled ('extWheeled') and a tracked ('extTracked') annex stand flush against the HQ, the wheeled
// one on its left and the tracked one on its right seen from the HQ's front (structures.js extensionSpot). One of each a side, bought
// from the HQ menu (orderBuild at the spot), they rise by themselves, have their own hit points, fall and can be bought again. Units
// drive out of their door; each has its own queue. Destroyed: the queue is lost (no refund), a unit already driving out keeps going.
// Without power the queue pauses. The Plant and the turrets stand by the HQ: within RULES.build.hqRadius and not ahead of its front.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS } from '../src/sim/kinds.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { STRUCTURES, canPlace, damageStructure, extensionSpot, finishedOf, footprint, hqOf, orderBuild, structureMaxHp } from '../src/sim/structures.js';
import { updatePower } from '../src/sim/power.js';
import { decodeStructure, encodeFull } from '../src/net/protocol.js';

const ROOT = new URL('..', import.meta.url).pathname;
const level = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL);
const REAL_HQ_POWER = RULES.power.hq;

const fresh = (money = 5e6) => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 7 });
  m.money = [money, money];
  return m;
};
const steps = (m, seconds) => { for (let i = 0; i < Math.round(seconds / SIM_DT); i++) stepMatch(m); drainEvents(m); };
/** Buys extension `kind` for `side` at its spot and lets it rise; returns it. */
function buy(m, side, kind) {
  const at = extensionSpot(hqOf(m, side), kind);
  const r = orderBuild(m, side, kind, at.x, at.z, at.dir);
  assert.ok(r.ok, `${kind} refused: ${r.reason}`);
  steps(m, RULES.structure[kind].buildTime + 0.5);
  const s = m.structures.find((k) => k.id === r.id);
  assert.equal(s.built, 1, `${kind} risen`);
  return s;
}
/** The point `u` metres ahead of building `b`'s centre and `v` metres to its right (its local frame). */
const local = (b, x, z) => { const c = Math.cos(b.heading), n = Math.sin(b.heading); return { u: (x - b.x) * c + (z - b.z) * n, v: -(x - b.x) * n + (z - b.z) * c }; };

test('extensionSpot on the level played: the wheeled one on the HQ\'s left, the tracked one on its right, flush against it, on the grid', () => {
  const m = fresh();
  for (const side of [0, 1]) {
    const hq = hqOf(m, side);
    for (const kind of ['extWheeled', 'extTracked']) {
      const at = extensionSpot(hq, kind), fp = footprint(level, kind, at.x, at.z, at.dir);
      assert.deepEqual([fp.x, fp.z, fp.dir], [at.x, at.z, at.dir], `side ${side} ${kind}: footprint() keeps the spot`);
      assert.equal(at.dir, hq.dir, 'it faces the way the HQ faces');
      const p = local(hq, at.x, at.z);
      assert.equal(Math.sign(p.v), kind === 'extWheeled' ? -1 : 1, `side ${side} ${kind}: ${kind === 'extWheeled' ? 'left' : 'right'}`);
      assert.ok(Math.abs(Math.abs(p.v) - (hq.width / 2 + fp.width / 2)) < 1e-6, 'it touches the HQ side, no gap, no overlap');
      assert.ok(p.u - fp.length / 2 >= -hq.length / 2 - 1e-6 && p.u + fp.length / 2 <= hq.length / 2 + 1e-6, 'within the HQ\'s depth');
    }
  }
  // Seen from behind the HQ looking at the enemy (side 0 looks north, -z): left is -x.
  assert.ok(extensionSpot(hqOf(m, 0), 'extWheeled').x < hqOf(m, 0).x);
  assert.ok(extensionSpot(hqOf(m, 1), 'extWheeled').x > hqOf(m, 1).x);
});

test('an extension is bought from the HQ: one of each a side, it rises by itself with its own hit points, paid once', () => {
  const m = fresh();
  for (const kind of ['extWheeled', 'extTracked']) {
    const money = m.money[0], at = extensionSpot(hqOf(m, 0), kind);
    const r = orderBuild(m, 0, kind, at.x + 30, at.z + 30, 0); // the spot is fixed: what the page sends besides is not used
    assert.ok(r.ok);
    const s = m.structures.find((k) => k.id === r.id);
    assert.deepEqual([s.x, s.z, s.dir], [at.x, at.z, at.dir]);
    assert.equal(m.money[0], money - RULES.structure[kind].cost);
    assert.ok(s.built < 1);
    assert.equal(orderBuild(m, 0, kind, at.x, at.z, at.dir).reason, 'cap', 'one of each');
    steps(m, RULES.structure[kind].buildTime + 0.5);
    assert.equal(s.built, 1);
    assert.equal(structureMaxHp(s), RULES.structure[kind].hp);
    assert.equal(s.hp, RULES.structure[kind].hp);
    assert.ok(STRUCTURES[kind].extension && STRUCTURES[kind].needs === 'hq');
  }
  assert.ok(!('workshop' in STRUCTURES) && !('tankWorks' in STRUCTURES), 'the Workshop and the Tank Works are gone');
});

test('the kinds are sold at their extension, the Dragonfly at the Airbase; no building levels', () => {
  const at = (kind) => KINDS[kind].buyAt;
  for (const k of ['light', 'buggy', 'mortar', 'artillery']) assert.equal(at(k), 'extWheeled', k);
  for (const k of ['heavy', 'lynx', 'howitzer', 'breaker', 'atgm']) assert.equal(at(k), 'extTracked', k);
  assert.equal(at('dragonfly'), 'airbase');
  for (const k of Object.keys(KINDS)) assert.equal(KINDS[k].needLevel, undefined, `${k}: no needLevel`);
  assert.equal(RULES.artillery.rackVolley, undefined, 'no Rocket rack');
  assert.equal(RULES.artillery.salvo, 2, 'the Scorpion volley stays 2');
});

test('units are built at their own extension, each with its own queue, and drive out of its door', () => {
  const m = fresh();
  assert.equal(orderBuy(m, 0, 'light').reason, 'locked', 'nothing without the extension');
  const w = buy(m, 0, 'extWheeled');
  assert.equal(orderBuy(m, 0, 'atgm').reason, 'locked', 'the wheeled extension makes no Viper (#327)');
  const t = buy(m, 0, 'extTracked');
  assert.ok(orderBuy(m, 0, 'light').ok);
  assert.ok(orderBuy(m, 0, 'heavy').ok);
  assert.deepEqual(w.build.queue, ['light']);
  assert.deepEqual(t.build.queue, ['heavy']);
  for (let i = 1; i < RULES.buildQueueMax; i++) assert.ok(orderBuy(m, 0, 'buggy').ok);
  assert.equal(orderBuy(m, 0, 'buggy').reason, 'queue', 'the wheeled queue is full');
  assert.ok(orderBuy(m, 0, 'lynx').ok, 'the tracked one has its own');
  const before = new Set(m.tanks.map((k) => k.id));
  let out = null;
  for (let i = 0; i < Math.round((RULES.buildTime.light + 1) / SIM_DT) && !out; i++) {
    stepMatch(m);
    out = m.tanks.find((k) => !before.has(k.id) && k.kind === 'light');
  }
  assert.ok(out?.exit, 'the Jackal drives out');
  assert.equal(out.exit.building, w.id);
  const p = local(w, out.x, out.z);
  assert.ok(Math.abs(p.v) < 1 && p.u > 0 && p.u <= w.length / 2, 'it starts inside, behind the front door');
  steps(m, 8);
  assert.ok(!out.exit, 'it is out');
  assert.ok(local(w, out.x, out.z).u > w.length / 2, 'in front of the extension');
});

test('extension destroyed mid-exit', () => {
  const m = fresh();
  const w = buy(m, 0, 'extWheeled');
  assert.ok(orderBuy(m, 0, 'light').ok);
  assert.ok(orderBuy(m, 0, 'buggy').ok);
  assert.ok(orderBuy(m, 0, 'buggy').ok);
  let out = null;
  while (!out) { stepMatch(m); out = m.tanks.find((k) => k.kind === 'light' && k.exit); }
  drainEvents(m);
  const money = m.money[0], queued = w.build.queue.length;
  assert.ok(queued >= 1);
  damageStructure(m, w, w.hp, null);
  assert.ok(w.ruin);
  assert.deepEqual(w.build.queue, [], 'the queue is lost');
  assert.equal(m.money[0], money, 'no refund');
  steps(m, 10);
  assert.ok(out.hp > 0 && !out.exit, 'the unit already driving out keeps going');
  assert.ok(local(w, out.x, out.z).u > w.length / 2, 'and gets out');
  assert.ok(!m.tanks.some((k) => k.kind === 'buggy'), 'nothing of the lost queue comes');
});

test('a destroyed extension can be bought again; its ruin is no longer sent', () => {
  const m = fresh();
  const w = buy(m, 0, 'extWheeled');
  damageStructure(m, w, w.hp, null);
  assert.equal(orderBuy(m, 0, 'light').reason, 'locked');
  const w2 = buy(m, 0, 'extWheeled');
  assert.notEqual(w2.id, w.id);
  assert.ok(w.replaced, 'the old ruin is replaced');
  assert.ok(orderBuy(m, 0, 'light').ok);
  assert.equal(finishedOf(m, 0, 'extWheeled'), w2);
  const sent = encodeFull(m, 0).structures.map(decodeStructure);
  assert.ok(!sent.some((s) => s.id === w.id), 'the replaced ruin is not sent');
  assert.ok(sent.some((s) => s.id === w2.id));
});

test('without power an extension\'s queue pauses; with power back it goes on', () => {
  const m = fresh();
  try {
    RULES.power.hq = 1;
    const w = buy(m, 0, 'extWheeled'), t = buy(m, 0, 'extTracked');
    updatePower(m);
    assert.equal(w.powered, true, 'the first finished gets the power');
    assert.equal(t.powered, false, 'the most recent one stops');
    assert.ok(orderBuy(m, 0, 'heavy').ok, 'it may still queue');
    const left = t.build.left;
    steps(m, 3);
    assert.equal(t.build.left, left, 'paused');
    RULES.power.hq = 2;
    m.power = undefined; // the rules changed under a running match: work the power out again
    steps(m, 1);
    assert.ok(t.build.left < left, 'goes on');
  } finally {
    RULES.power.hq = REAL_HQ_POWER;
  }
});

test('the HQ makes 2, a Plant 4, each extension and turret uses 1', () => {
  assert.deepEqual(RULES.power, { hq: 2, plant: 4, use: 1 });
  assert.equal(RULES.turretCap, 4);
  assert.equal(RULES.build.hqRadius, 40);
});

test('the Plant and the turrets stand by the HQ: not beyond hqRadius, not ahead of its front, not on an extension\'s place', () => {
  const m = fresh(), hq = hqOf(m, 0);
  const at = (u, v) => { const c = Math.cos(hq.heading), n = Math.sin(hq.heading); return { x: hq.x + c * u - n * v, z: hq.z + n * u + c * v }; };
  for (const kind of ['plant', 'gunTurret', 'rocketTurret']) {
    const far = at(-10, 46);
    assert.equal(canPlace(m, 0, kind, far.x, far.z, hq.dir).reason, 'far', `${kind} beyond hqRadius`);
  }
  const wing = extensionSpot(hq, 'extWheeled');
  assert.equal(canPlace(m, 0, 'gunTurret', wing.x, wing.z, hq.dir).ok, false, 'the extension\'s place is kept free');
  const r = orderBuild(m, 0, 'gunTurret', at(-30, 0).x, at(-30, 0).z, hq.dir);
  assert.equal(r.reason === 'far', false, 'behind the HQ within reach is not refused for reach');
});

test('a turret or Plant may stand in front of the HQ, within reach (issue #309)', () => {
  const m = fresh();
  for (const side of [0, 1]) {
    const hq = hqOf(m, side), c = Math.cos(hq.heading), n = Math.sin(hq.heading);
    for (const kind of ['gunTurret', 'rocketTurret', 'plant']) {
      const x = hq.x + c * 22, z = hq.z + n * 22;
      assert.equal(canPlace(m, side, kind, x, z, hq.dir).reason === 'far', false, `side ${side} ${kind} ahead within reach`);
    }
  }
});

test('the level played has room by each HQ for both extensions, a Plant and four turrets under the rules', () => {
  const m = fresh(5e7);
  for (const side of [0, 1]) {
    buy(m, side, 'extWheeled'); buy(m, side, 'extTracked');
    const hq = hqOf(m, side);
    const want = ['plant', 'gunTurret', 'rocketTurret', 'gunTurret', 'rocketTurret'];
    for (const kind of want) {
      let done = null;
      for (let d = 10; d <= RULES.build.hqRadius && !done; d += 2) {
        for (let a = 0; a < 64 && !done; a++) {
          const x = Math.round((hq.x + Math.cos(a / 64 * 2 * Math.PI) * d) / 2) * 2, z = Math.round((hq.z + Math.sin(a / 64 * 2 * Math.PI) * d) / 2) * 2;
          if (canPlace(m, side, kind, x, z, hq.dir).ok) done = orderBuild(m, side, kind, x, z, hq.dir);
        }
      }
      assert.ok(done?.ok, `side ${side}: room for ${kind}`);
    }
    const turrets = m.structures.filter((s) => s.side === side && STRUCTURES[s.kind]?.group === 'turret' && !s.ruin).length;
    assert.equal(turrets, RULES.turretCap);
  }
});

test('every extension on both sides of the level played and island_03 lets its largest unit out onto drivable ground', async () => {
  const { speedAt } = await import('../src/world/navgrid.js');
  for (const name of [DEFAULT_LEVEL, 'island_03']) {
    const lv = await loadLevelFromDisk(ROOT, name);
    for (const [kind, unit] of [['extWheeled', 'artillery'], ['extWheeled', 'bomber'], ['extTracked', 'breaker'], ['extTracked', 'heavy']]) {
      const m = createMatch(lv, buildNavGrid(lv), { mode: 'duel', seed: 3 });
      m.money = [5e6, 5e6];
      for (const side of [0, 1]) {
        const at = extensionSpot(hqOf(m, side), kind);
        assert.ok(orderBuild(m, side, kind, at.x, at.z, at.dir).ok);
      }
      steps(m, RULES.structure[kind].buildTime + 0.5);
      for (const side of [0, 1]) assert.ok(orderBuy(m, side, unit).ok, `${name} side ${side} buys ${unit}`);
      steps(m, RULES.buildTime[unit] + 15);
      for (const side of [0, 1]) {
        const t = m.tanks.find((k) => k.side === side && k.kind === unit);
        const b = finishedOf(m, side, kind);
        assert.ok(t && !t.exit, `${name} side ${side} ${unit} is out of the ${kind}`);
        assert.ok(local(b, t.x, t.z).u > b.length / 2, `${name} side ${side} ${unit}: in front of its door`);
        assert.ok(speedAt(m.nav, t.x, t.z) > 0, `${name} side ${side} ${unit}: on drivable ground`);
      }
    }
  }
});

/** A tank of `side` of `kind` at (x, z), in the match. */
const tankAt = (m, side, kind, x, z) => { const t = createTank({ id: m.nextId++, side, kind, x, z }); m.tanks.push(t); return t; };
/** Whether (x, z) lies on building `b`'s footprint. */
const onFootprint = (b, x, z) => { const p = local(b, x, z); return Math.abs(p.u) < b.length / 2 && Math.abs(p.v) < b.width / 2; };

test('an own unit on an extension\'s spot is nudged out when it is bought, and again when it is bought again', () => {
  const m = fresh();
  for (const round of ['first', 'again']) {
    if (round === 'again') { const old = finishedOf(m, 0, 'extTracked'); damageStructure(m, old, old.hp, null); steps(m, 1); }
    const at = extensionSpot(hqOf(m, 0), 'extTracked');
    const t = tankAt(m, 0, 'heavy', at.x, at.z);
    stepMatch(m);
    const r = orderBuild(m, 0, 'extTracked', at.x, at.z, at.dir);
    assert.ok(r.ok, `${round}: an own unit never refuses the spot (${r.reason})`);
    const b = m.structures.find((k) => k.id === r.id);
    steps(m, 3);
    assert.ok(t.hp > 0 && !onFootprint(b, t.x, t.z), `${round}: the Bison left the footprint (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`);
    assert.ok(m.nav.speed[Math.round((t.z - m.nav.minZ) / m.nav.cell) * m.nav.nx + Math.round((t.x - m.nav.minX) / m.nav.cell)] > 0, `${round}: on drivable ground`);
    steps(m, RULES.structure.extTracked.buildTime);
    m.tanks.splice(m.tanks.indexOf(t), 1);
  }
});

test('a seen enemy unit on an extension\'s spot refuses the order with \'unit\'; nothing is built or paid; once it is gone the order goes through', () => {
  const m = fresh();
  const at = extensionSpot(hqOf(m, 0), 'extWheeled');
  const foe = tankAt(m, 1, 'light', at.x, at.z);
  stepMatch(m); // the side's sight takes it in
  const money = m.money[0], count = m.structures.length;
  assert.deepEqual(orderBuild(m, 0, 'extWheeled', at.x, at.z, at.dir), { ok: false, reason: 'unit' });
  assert.equal(m.money[0], money, 'not paid');
  assert.equal(m.structures.length, count, 'nothing built');
  m.tanks.splice(m.tanks.indexOf(foe), 1);
  assert.ok(orderBuild(m, 0, 'extWheeled', at.x, at.z, at.dir).ok);
});
