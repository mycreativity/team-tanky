// Repair at the repair bay (t40, issue #242; src/sim/repair.js): the bay, the queue, the rate, the money, power, the refusals, the Mule
// upgrade (and the turret that needs it), the bay's ruin, a wreck in the lane, determinism and the wire.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, cellIndex } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { orderMove, stepMatch, drainEvents } from '../src/sim/match.js';
import { orderBuild } from '../src/sim/jobs.js';
import { canPlace, damageStructure } from '../src/sim/structures.js';
import { updatePower } from '../src/sim/power.js';
import { orderRepair, orderUpgradeMule, repairCostPerHp } from '../src/sim/repair.js';
import { encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';
import { beside, giveBuilding, hqMatch, hqOf } from './helpers/hq.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = ['island_03', 'valley_01'];
const levels = {};
before(async () => { for (const n of LEVELS) { try { levels[n] = await loadLevelFromDisk(ROOT, n); } catch { /* a level not in this checkout */ } } });
const secs = (n) => Math.round(n / SIM_DT);
const bay = () => RULES.structure.repairBay;

/** The first site round side `side`'s HQ where a repair bay may stand, facing `dir`. */
function baySite(m, side, dir = 0) {
  const hq = hqOf(m, side);
  for (let r = 20; r < 90; r += 4) for (let a = 0; a < 16; a++) {
    const q = { x: hq.x + Math.cos(a * Math.PI / 8) * r, z: hq.z + Math.sin(a * Math.PI / 8) * r };
    if (canPlace(m, side, 'repairBay', q.x, q.z, dir).ok) return q;
  }
  return null;
}

/** A duel on `name` with side-0 units of `kind` at `hps` hit points 25 m in front of the HQ, and (unless `withBay` is false) a finished, powered bay. */
function setup(hps = [40], { name = 'valley_01', side = 0, kind = 'salvage', withBay = true, dir = 0 } = {}) {
  const level = levels[name], m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }), hq = hqOf(m, side);
  m.tanks = [];
  hps.forEach((hp, i) => {
    const t = createTank({ id: m.nextId++, side, kind, ...beside(hq, 25, (i - (hps.length - 1) / 2) * 9), heading: hq.heading });
    t.hp = hp;
    m.tanks.push(t);
  });
  m.money[side] = 2000000;
  if (withBay) { const p = baySite(m, side, dir); m.bay = giveBuilding(m, side, 'repairBay', p.x, p.z, dir); }
  return m;
}
const run = (m, n, until = () => false) => { for (let i = 0; i < secs(n) && !until(); i++) stepMatch(m); };
const done = (m) => m.tanks.every((t) => !t.repair);

test('RULES: repair rate 8 hp/s, costShare 0.65; the bay 400 hp, 100K, 12 s; the upgrade 100K, 15 s', () => {
  assert.deepEqual(RULES.repair, { rate: 8, costShare: 0.65 });
  assert.deepEqual({ ...bay() }, { hp: 400, cost: 100000, buildTime: 12, upgradeCost: 100000, upgradeTime: 15, dragTime: 3, ruinHeight: 4.5 });
});

test('no bay, no repair: orderRepair and orderUpgradeMule refuse \'bay\'', () => {
  const m = setup([40], { withBay: false });
  const t = m.tanks[0];
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: false, reason: 'bay' });
  assert.deepEqual(orderUpgradeMule(m, 0, [t.id]), { ok: false, reason: 'bay' });
});

test('refusals: unknown units invalid, full hp, an upgraded Mule done, an empty purse', () => {
  const m = setup([RULES.salvage.hp]);
  const t = m.tanks[0];
  assert.deepEqual(orderRepair(m, 0, [99999]), { ok: false, reason: 'invalid' });
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: false, reason: 'full' });
  t.upgraded = true;
  assert.deepEqual(orderUpgradeMule(m, 0, [t.id]), { ok: false, reason: 'done' });
  t.upgraded = false; t.hp = 40; m.money[0] = 0;
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: false, reason: 'money' });
  assert.deepEqual(orderUpgradeMule(m, 0, [t.id]), { ok: false, reason: 'money' });
});

test('a hurt unit drives onto the bay, is mended at the rate to full hp, pays per hp, rolls off and parks off the lane, on every facing', () => {
  for (const dir of [0, 1, 2, 3]) {
    const m = setup([40], { dir });
    const t = m.tanks[0], s = m.bay;
    const { income, incomeEnd } = RULES;
    RULES.income = 0; RULES.incomeEnd = 0; // only the repair moves the money
    try {
      assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: true });
      const from = m.money[0], phases = new Set();
      let onBay = null;
      for (let i = 0; i < secs(150) && t.repair; i++) {
        stepMatch(m); phases.add(t.repair?.phase);
        if (t.repair?.phase === 'fix' && onBay === null) onBay = t.hp;
        assert.ok(Number.isInteger(m.money[0]));
      }
      assert.equal(t.repair, null, `dir ${dir}: the trip ends`);
      assert.ok(['go', 'in', 'fix', 'out'].every((p) => phases.has(p)), `dir ${dir}: every phase (${[...phases]})`);
      assert.equal(t.hp, RULES.salvage.hp, 'full');
      assert.equal(from - m.money[0], repairCostPerHp('salvage') * (RULES.salvage.hp - 40), 'paid per hp');
      assert.equal(m.stats[0].repairSpent, from - m.money[0]);
      assert.ok(baseDistance(s, t.x, t.z) > 0, `dir ${dir}: parked off the bay`);
    } finally { Object.assign(RULES, { income, incomeEnd }); }
  }
});

test('the rate: 5 s on a powered bay mend 5 x repairRate hp', () => {
  const m = setup([20], { kind: 'heavy' });
  const t = m.tanks[0];
  orderRepair(m, 0, [t.id]);
  run(m, 120, () => t.repair?.phase === 'fix');
  assert.equal(t.repair?.phase, 'fix');
  const hp = t.hp;
  run(m, 5);
  assert.ok(Math.abs(t.hp - hp - 5 * RULES.heavy.repairRate) < 0.5, `${(t.hp - hp).toFixed(2)} hp in 5 s`);
});

test('without power the arms stop: no hp, no money; with power back it goes on', () => {
  const m = setup([20], { kind: 'heavy' });
  const t = m.tanks[0];
  orderRepair(m, 0, [t.id]);
  run(m, 120, () => t.repair?.phase === 'fix');
  const { hq } = RULES.power;
  RULES.power.hq = 0; // the HQ feeds nothing: the bay is off
  try {
    m.power = null; updatePower(m); // worked out again (it is cached until something changes)
    stepMatch(m);
    const hp = t.hp, money = m.money[0];
    run(m, 3);
    assert.equal(m.bay.powered, false);
    assert.equal(t.hp, hp, 'no hp without power');
    assert.ok(m.money[0] >= money, 'nothing paid');
    assert.equal(t.repair?.phase, 'fix', 'it waits on the bay');
  } finally { RULES.power.hq = hq; m.power = null; updatePower(m); }
  const hp = t.hp;
  run(m, 2);
  assert.ok(t.hp > hp, 'power back: it goes on');
});

test('no money: it waits on the bay (no hp) and goes on when money comes', () => {
  const m = setup([20], { kind: 'heavy' });
  const t = m.tanks[0];
  orderRepair(m, 0, [t.id]);
  run(m, 120, () => t.repair?.phase === 'fix');
  const hp = t.hp;
  for (let i = 0; i < 30; i++) { m.money[0] = 0; stepMatch(m); }
  assert.ok(t.hp - hp < 0.01, 'paused');
  assert.equal(t.repair?.phase, 'fix');
  m.money[0] = 1000000;
  run(m, 2);
  assert.ok(t.hp > hp + 1, 'money: it goes on');
});

test('the queue: one unit on the bay at a time, the most hurt first, every one mended in turn', () => {
  const m = setup([80, 30, 55]);
  const [a, b, c] = m.tanks;
  assert.deepEqual(orderRepair(m, 0, [a.id, b.id, c.id]), { ok: true });
  assert.ok(b.repair.seq < c.repair.seq && c.repair.seq < a.repair.seq, 'the most hurt first');
  const order = [];
  for (let i = 0; i < secs(300) && !done(m); i++) {
    stepMatch(m);
    assert.ok(m.tanks.filter((t) => t.repair?.phase === 'fix' || t.repair?.phase === 'in').length <= 1, 'one at a time');
    for (const t of m.tanks) if (t.repair?.phase === 'fix' && order.at(-1) !== t.id) order.push(t.id);
  }
  assert.ok(done(m), 'all done');
  assert.deepEqual(order, [b.id, c.id, a.id]);
  assert.ok(m.tanks.every((t) => t.hp === RULES.salvage.hp));
  for (const t of m.tanks) for (const o of m.tanks) if (o !== t) assert.ok(Math.hypot(o.x - t.x, o.z - t.z) >= 2 * RULES.salvage.bodyRadius - 0.3, 'parked apart');
});

test('a move order ends the trip: the unit keeps the hp it paid for; a hurt unit never goes by itself', () => {
  const m = setup([20], { kind: 'heavy' });
  const t = m.tanks[0];
  run(m, 10);
  assert.equal(t.repair, null, 'no trip by itself');
  orderRepair(m, 0, [t.id]);
  run(m, 120, () => t.repair?.phase === 'fix');
  run(m, 3);
  const hp = t.hp, money = m.money[0];
  orderMove(m, 0, [t.id], t.x + 30, t.z);
  assert.equal(t.repair, null);
  assert.equal(m.bay.bay.id, null, 'the bay is free');
  run(m, 2);
  assert.ok(t.hp === hp && m.money[0] >= money, 'it keeps what it paid for, no refund, no more mending');
});

test('the Mule upgrade: mended first, then upgradeTime s of work paid at the start; only then may it build a turret', () => {
  const m = setup([40]);
  const t = m.tanks[0];
  const site = baySite(m, 0, 0);
  assert.deepEqual(orderBuild(m, 0, [t.id], 'gunTurret', site.x, site.z, 0), { ok: false, reason: 'upgrade' }, 'a plain Mule builds no turret');
  assert.deepEqual(orderUpgradeMule(m, 0, [t.id]), { ok: true });
  m.rate[0] = 0; const { income, incomeEnd } = RULES; RULES.income = 0; RULES.incomeEnd = 0; // only the bay moves the money
  let paidAt = null, money = null, events = [];
  for (let i = 0; i < secs(200) && t.repair; i++) {
    const before = m.money[0];
    stepMatch(m);
    events.push(...drainEvents(m));
    if (paidAt === null && events.some((e) => e.type === 'muleUpgrading')) { paidAt = m.time; money = before - m.money[0]; assert.equal(t.hp, RULES.salvage.hp, 'mended before'); }
  }
  Object.assign(RULES, { income, incomeEnd });
  assert.ok(paidAt !== null, 'the work started');
  assert.ok(money >= bay().upgradeCost, 'paid at the start');
  const up = events.find((e) => e.type === 'muleUpgraded');
  assert.ok(up && up.id === t.id && t.upgraded, 'upgraded');
  assert.equal(orderBuild(m, 0, [t.id], 'gunTurret', site.x, site.z, 0).reason === 'upgrade', false, 'an upgraded Mule may build a turret');
});

test('a Mule just mended (rolling off or parking) takes the upgrade order: back in line, then upgraded', () => {
  for (const phase of ['out', 'park']) {
    const m = setup([40]), t = m.tanks[0];
    assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: true });
    run(m, 200, () => t.repair?.phase === phase);
    assert.equal(t.repair?.phase, phase, `${phase} reached`);
    assert.deepEqual(orderUpgradeMule(m, 0, [t.id]), { ok: true }, `${phase}: not busy`);
    run(m, 200, () => t.upgraded);
    assert.equal(t.upgraded, true, `${phase}: upgraded`);
  }
});

test('an upgrade cut short refunds the work not done (rounded down); a finished upgrade is kept for good', () => {
  const m = setup([RULES.salvage.hp]);
  const t = m.tanks[0];
  orderUpgradeMule(m, 0, [t.id]);
  run(m, 120, () => m.bay.bay.up);
  assert.ok(m.bay.bay.up, 'the work runs');
  run(m, bay().upgradeTime / 3);
  const left = m.bay.bay.up.left, money = m.money[0];
  orderMove(m, 0, [t.id], t.x + 30, t.z);
  assert.equal(m.money[0] - money, Math.floor(bay().upgradeCost * left / bay().upgradeTime), 'the rest back');
  assert.ok(!t.upgraded);
});

test('the bay falls: the trips end where the units stand, a running upgrade refunds, the ruin blocks and is no bay', () => {
  const m = setup([RULES.salvage.hp, 30]);
  const [a, b] = m.tanks, s = m.bay;
  orderUpgradeMule(m, 0, [a.id]);
  orderRepair(m, 0, [b.id]);
  run(m, 120, () => s.bay.up);
  run(m, 1);
  const left = s.bay.up.left, money = m.money[0];
  damageStructure(m, s, 1e6, null);
  run(m, 0.2);
  assert.ok(s.ruin);
  assert.equal(a.repair, null); assert.equal(b.repair, null);
  assert.ok(m.money[0] - money >= Math.floor(bay().upgradeCost * (left - 0.3) / bay().upgradeTime), 'the upgrade refunded');
  assert.equal(m.nav.speed[cellIndex(m.nav, s.x, s.z)], 0, 'the ruin blocks');
  assert.deepEqual(orderRepair(m, 0, [b.id]), { ok: false, reason: 'bay' });
  assert.equal(canPlace(m, 0, 'repairBay', s.x, s.z, s.dir).ok, false, 'nothing is built on the ruin');
});

test('a wreck in the lane is dragged aside after dragTime s', () => {
  const m = setup([30, 30]);
  const [a] = m.tanks, s = m.bay;
  orderRepair(m, 0, [a.id]);
  run(m, 120, () => a.repair?.phase === 'fix');
  m.tanks.splice(m.tanks.indexOf(a), 1); // destroyed on the bay: its wreck stays in the lane (combat.js)
  const w = { id: a.id, side: 0, kind: a.kind, x: a.x, z: a.z, heading: a.heading, turret: a.turret };
  m.wrecks.push(w);
  assert.ok(baseDistance(s, w.x, w.z) <= 0, 'a wreck on the bay');
  run(m, bay().dragTime + 1);
  assert.ok(baseDistance(s, w.x, w.z) > 0, 'dragged off the bay');
});

test('the repair state and the upgrade ride in snapshots and the full state', () => {
  const m = setup([40]);
  const t = m.tanks[0];
  orderUpgradeMule(m, 0, [t.id]);
  run(m, 120, () => t.repair?.phase === 'fix');
  const wire = (msg) => JSON.parse(JSON.stringify(msg));
  const snap = decodeSnap(wire(encodeSnap(m, [], 1, 0))), full = decodeFull(wire(encodeFull(m, 0)));
  for (const got of [snap.tanks.find((k) => k.id === t.id), full.tanks.find((k) => k.id === t.id)]) {
    assert.equal(got.repair?.phase, 'fix');
    assert.equal(got.repair?.building, m.bay.id);
    assert.equal(got.repair?.upgrade, true);
  }
  run(m, 100, () => !t.repair);
  assert.ok(t.upgraded);
  assert.equal(decodeSnap(wire(encodeSnap(m, [], 2, 0))).tanks.find((k) => k.id === t.id).upgraded, true);
});

test('deterministic: the same trips twice give the same trace', () => {
  const trace = () => {
    const m = setup([30, 60, 45]);
    orderRepair(m, 0, m.tanks.map((t) => t.id));
    orderUpgradeMule(m, 0, [m.tanks[0].id]);
    const out = [];
    for (let i = 0; i < secs(120); i++) { stepMatch(m); if (i % 30 === 0) out.push(m.tanks.map((t) => [t.x.toFixed(4), t.z.toFixed(4), t.hp.toFixed(4), t.repair?.phase]).flat().join(','), m.money[0]); }
    return out.join('|');
  };
  assert.equal(trace(), trace());
});

test('issue #169: a repair keeps the unit\'s rank and the value it destroyed', () => {
  const m = setup([40]);
  const t = m.tanks[0];
  t.rank = 2; t.killValue = 250000;
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: true });
  run(m, 120, () => !t.repair);
  assert.equal(t.hp, RULES.salvage.hp, 'mended');
  assert.deepEqual([t.rank, t.killValue], [2, 250000]);
});

test('repairs work for both sides on the levels played', () => {
  for (const name of LEVELS) {
    if (!levels[name]) continue;
    for (const side of [0, 1]) {
      const m = setup([30], { name, side });
      const t = m.tanks[0];
      assert.deepEqual(orderRepair(m, side, [t.id]), { ok: true }, `${name} side ${side}`);
      run(m, 150, () => !t.repair);
      assert.equal(t.hp, RULES.salvage.hp, `${name} side ${side}: mended`);
    }
  }
});
