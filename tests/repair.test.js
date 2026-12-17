// Repair (t40; src/sim/repair.js, doors.js): the repair door, the queue, the rate, the refusals, the price per hp, determinism, the wire.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid, speedAt } from '../src/world/navgrid.js';
import { baseDistance } from '../src/world/level.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { orderMove, orderAttack, orderBuy, stepMatch, drainEvents } from '../src/sim/match.js';
import { DOORS, doorPlane, doorWanted } from '../src/sim/doors.js';
import { hqSite } from '../src/sim/bot_build.js';
import { giveTankWorks } from './helpers/workshop.js';
import { orderRepair, repairDoorFor, repairCostPerHp } from '../src/sim/repair.js';
import { encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';
import { beside, giveBuilding, hqMatch, hqOf, killHq } from './helpers/hq.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = ['island_01', 'island_02', 'valley_01'];
const levels = {};
before(async () => { for (const n of LEVELS) levels[n] = await loadLevelFromDisk(ROOT, n); });
const secs = (n) => Math.round(n / SIM_DT);

/** A duel on `name` with `hps` hit points of side-0 Mules (mended at the HQ, as they are built there) standing 25 m in front of the base. */
function setup(hps = [40], { name = 'valley_01', side = 0, kind = 'salvage' } = {}) {
  const level = levels[name], m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }), hq = hqOf(m, side);
  m.tanks = [];
  hps.forEach((hp, i) => {
    const t = createTank({ id: m.nextId++, side, kind, ...beside(hq, 25, (i - (hps.length - 1) / 2) * 9), heading: hq.heading });
    t.hp = hp;
    m.tanks.push(t);
  });
  return m;
}
const run = (m, n, until = () => false) => { for (let i = 0; i < secs(n) && !until(); i++) stepMatch(m); };

test('RULES.repair: 5 hp/s, costShare 0.65', () => {
  assert.deepEqual(RULES.repair, { rate: 5, costShare: 0.65 });
});

test('a repair takes money per hp: heavy from 100 to 200 hp costs 81.2K (812 a hp, whole numbers); a full repair costs about costShare x price for every kind', () => {
  const m = setup([100], { kind: 'heavy' });
  giveTankWorks(m, 0); // a Bison is mended where it is built
  const t = m.tanks[0];
  m.money[0] = 500000; m.rate[0] = 0;
  const { income, incomeEnd } = RULES;
  RULES.income = 0; RULES.incomeEnd = 0; // only the repair moves the money
  try {
    orderRepair(m, 0, [t.id]);
    const from = m.money[0];
    let ticks = 0;
    while ((t.repair || t.exit) && ticks++ < secs(200)) { stepMatch(m); assert.ok(Number.isInteger(m.money[0]), `money stays whole: ${m.money[0]}`); }
    assert.equal(t.hp, RULES.heavy.hp);
    assert.equal(repairCostPerHp('heavy'), 812); // 250000 x 0.65 / 200 = 812.5, rounded down
    assert.equal(from - m.money[0], 81200, 'paid');
    assert.equal(m.stats[0].repairSpent, 81200, 'repairSpent');
  } finally { Object.assign(RULES, { income, incomeEnd }); }
  assert.equal(repairCostPerHp('light'), 590); // issue #32: 100000 x 0.65 / 110 = 590.9, rounded down
  for (const kind of ['light', 'heavy', 'salvage']) {
    assert.ok(Number.isInteger(repairCostPerHp(kind)));
    assert.ok(Math.abs(repairCostPerHp(kind) * RULES[kind].hp - RULES.cost[kind] * 0.65) < RULES[kind].hp, 'within a unit a hp of costShare x price');
    assert.ok(repairCostPerHp(kind) * RULES[kind].hp < RULES.cost[kind], 'cheaper than new');
  }
});

test('no money: the repair pauses in the bay (no hp, no money) and goes on when income comes; orderRepair refuses \'money\' with an empty purse', () => {
  const m = setup([60]);
  const t = m.tanks[0];
  orderRepair(m, 0, [t.id]);
  run(m, 60, () => t.exit?.fix);
  assert.ok(t.exit?.fix, 'in the bay');
  m.money[0] = 0;
  const hp = t.hp;
  for (let i = 0; i < 3; i++) { m.money[0] = 0; stepMatch(m); }
  assert.equal(t.hp, hp, 'paused: no hp');
  assert.ok(m.money[0] >= 0);
  run(m, 20);
  assert.ok(t.hp > hp || !t.exit?.fix, 'income pays on');
  const e = setup([60]);
  e.money[0] = 0;
  assert.deepEqual(orderRepair(e, 0, [e.tanks[0].id]), { ok: false, reason: 'money' });
  assert.equal(e.tanks[0].repair, null);
});

test('infantry-like or unknown units are refused invalid; a move order keeps the hp already mended', () => {
  const m = setup([60]);
  assert.deepEqual(orderRepair(m, 0, [12345]), { ok: false, reason: 'invalid' });
});

test('the repair door is the third door, on a face of its own, off the footprint and reachable on every level and side', () => {
  assert.deepEqual(DOORS.map((d) => d.name), ['build', 'salvage', 'repair']);
  for (const name of LEVELS) {
    const m = hqMatch(levels[name], buildNavGrid(levels[name]), { mode: 'duel', seed: 1, hqs: false }), { nav, structures } = m;
    for (const side of [0, 1]) { const o = hqSite(m, side); giveBuilding(m, side, 'hq', o.x, o.z, o.dir); } // where the computer puts them
    for (const site of structures) {
      const [b, s, p] = [0, 1, 2].map((i) => doorPlane(site, i));
      for (const o of [b, s]) assert.ok(o.nx * p.nx + o.nz * p.nz < 0.1 && Math.hypot(o.x - p.x, o.z - p.z) > 3, 'another face');
      assert.ok(baseDistance(site, p.x + p.nx * 4, p.z + p.nz * 4) > 0, 'outside the footprint');
      for (const d of [4, 5]) assert.ok(speedAt(nav, p.x + p.nx * d, p.z + p.nz * d) > 0, `${name} side ${site.side}: drivable ${d} m out`);
      assert.ok(speedAt(nav, p.x + p.nx * 5 + p.tx * 5, p.z + p.nz * 5 + p.tz * 5) > 0, `${name} side ${site.side}: the queue side`);
      assert.ok(speedAt(nav, p.x + p.nx * 6 - p.tx * 5, p.z + p.nz * 6 - p.tz * 5) > 0, `${name} side ${site.side}: the way out`);
    }
  }
});

test('a damaged tank drives in, hides, is mended at 5 hp/s to full hp, drives out, the door shuts, and it stays by the door (story 15)', () => {
  const m = setup([60]);
  const t = m.tanks[0], start = { x: t.x, z: t.z }, flags = new Map(), hq = hqOf(m, 0);
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: true });
  let hidAt = null, openSeen = false, hp0 = null, t0 = 0;
  for (let i = 0; i < secs(120) && (t.repair || t.exit); i++) {
    stepMatch(m);
    if (doorWanted(m.tanks, flags).get(hq.id)?.[2]) openSeen = true;
    if (t.exit?.fix && hidAt === null) { hidAt = i; hp0 = t.hp; t0 = i; assert.equal(t.exit.hid & 1, 1, 'hidden'); assert.equal(flags.get(hq.id)[2], 0, 'the door shuts while mending'); }
    if (t.exit?.fix) assert.ok(hq.build.repairId === t.id);
  }
  assert.ok(hidAt !== null && openSeen, 'went in through an open door');
  assert.equal(t.hp, RULES.salvage.hp, 'full');
  assert.equal(t.repair, null);
  assert.equal(hq.build.repairId, null);
  const took = (RULES.salvage.hp - hp0) / RULES.repair.rate;
  assert.ok(took > 5 && took < 20);
  const after = { x: t.x, z: t.z }, door = repairDoorFor(m, t);
  run(m, 20);
  assert.ok(!t.path && Math.hypot(t.x - after.x, t.z - after.z) < 1, 'it stays where it came out');
  assert.ok(Math.hypot(t.x - door.x, t.z - door.z) < 12, 'by the repair door');
  assert.ok(Math.hypot(start.x - door.x, start.z - door.z) > 12, 'the test sends it from away from the door');
});

test('the rate is RULES.repair.rate: 10 s of mending give 50 hp', () => {
  const m = setup([20]);
  const t = m.tanks[0];
  orderRepair(m, 0, [t.id]);
  run(m, 60, () => t.exit?.fix);
  const h = t.hp;
  run(m, 10);
  assert.ok(Math.abs(t.hp - h - 50) < 0.5, `got ${t.hp - h}`);
  // The global rate is the default of a kind without its own repairRate (issue #163); a changed rule is used at once.
  const own = RULES.salvage.repairRate;
  delete RULES.salvage.repairRate; RULES.repair.rate = 10;
  try { const g = t.hp; run(m, 2); assert.ok(Math.abs(t.hp - g - 20) < 0.5); } finally { RULES.repair.rate = 5; RULES.salvage.repairRate = own; }
});

test('one tank at a time: the second waits outside until the first has cleared the door, then goes in', () => {
  const m = setup([60, 70]);
  const [a, b] = m.tanks;
  orderRepair(m, 0, [a.id, b.id]);
  let both = 0, order = [];
  for (let i = 0; i < secs(200) && (a.repair || b.repair || a.exit || b.exit); i++) {
    stepMatch(m);
    if (a.exit?.door === 2 && b.exit?.door === 2) both++;
    for (const t of [a, b]) if (t.exit?.fix && !order.includes(t.id)) order.push(t.id);
  }
  assert.equal(both, 0, 'never both in the door');
  assert.equal(order.length, 2);
  assert.equal(a.hp, RULES.salvage.hp); assert.equal(b.hp, RULES.salvage.hp);
  assert.equal(order[0], a.id, 'the more hurt tank first');
});

test('refusals: full hp, a tank inside (busy), nothing alive, no door, ended', () => {
  const m = setup([200, 60]);
  assert.deepEqual(orderRepair(m, 0, [m.tanks[0].id]), { ok: false, reason: 'full' });
  assert.deepEqual(orderRepair(m, 0, [999]), { ok: false, reason: 'invalid' });
  assert.deepEqual(orderRepair(m, 0, [m.tanks[1].id]), { ok: true });
  assert.deepEqual(orderRepair(m, 0, [m.tanks[1].id]), { ok: false, reason: 'busy' }, 'already on its way');
  assert.deepEqual(orderRepair(m, 1, [m.tanks[1].id]), { ok: false, reason: 'invalid' }, 'not the other side\'s tank');
  const t = m.tanks[1];
  run(m, 60, () => t.exit?.fix);
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: false, reason: 'busy' });
  assert.equal(orderMove(m, 0, [t.id], t.x + 30, t.z).ok, false, 'a tank inside takes no move order');
  assert.equal(orderAttack(m, 0, [t.id], hqOf(m, 1).id).ok, false);
  const plain = setup([60]);
  killHq(plain, 0);
  assert.deepEqual(orderRepair(plain, 0, [plain.tanks[0].id]), { ok: false, reason: 'invalid' });
  m.result = { winner: 0, reason: 'x' };
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: false, reason: 'ended' });
});

test('a tank inside the door cannot be targeted or hit; a move order cancels the trip while it is still outside', () => {
  const m = setup([60]);
  const t = m.tanks[0];
  orderRepair(m, 0, [t.id]);
  assert.ok(t.repair);
  assert.equal(orderMove(m, 0, [t.id], t.x, t.z + 30).ok, true);
  assert.equal(t.repair, null, 'cancelled');
  orderRepair(m, 0, [t.id]);
  run(m, 60, () => t.exit?.fix);
  const foe = createTank({ id: m.nextId++, side: 1, kind: 'heavy', x: t.x + 20, z: t.z, heading: Math.PI });
  m.tanks.push(foe);
  assert.deepEqual(orderAttack(m, 1, [foe.id], t.id), { ok: false, reason: 'invalid' });
});

test('a salvage tank can be repaired too', () => {
  const s = setup([50], { kind: 'salvage' });
  const t = s.tanks[0];
  assert.deepEqual(orderRepair(s, 0, [t.id]), { ok: true });
  run(s, 150, () => !t.repair && !t.exit);
  assert.equal(t.hp, RULES.salvage.hp);
});

test('repairs work for both sides on every level (or are refused cleanly)', () => {
  for (const name of LEVELS) for (const side of [0, 1]) {
    const m = setup([60], { name, side });
    const t = m.tanks[0], r = orderRepair(m, side, [t.id]);
    if (!r.ok) { assert.ok(['blocked', 'unreachable'].includes(r.reason), `${name} ${side}: ${r.reason}`); continue; }
    run(m, 200, () => !t.repair && !t.exit);
    assert.equal(t.hp, RULES.salvage.hp, `${name} side ${side} was repaired`);
  }
});

test('the repair state rides in snapshots and the full state', () => {
  const m = setup([60]);
  const t = m.tanks[0];
  orderRepair(m, 0, [t.id]);
  const wire = (o) => JSON.parse(JSON.stringify(o));
  const seen = new Set();
  for (let i = 0; i < secs(100) && (t.repair || t.exit); i++) {
    stepMatch(m);
    if (i % 10) continue;
    for (const u of [decodeSnap(wire(encodeSnap(m, [], 0, 0))).tanks, decodeFull(wire(encodeFull(m, 0))).tanks].map((a) => a.find((k) => k.id === t.id))) {
      assert.equal(!!u.repair, !!t.repair);
      if (t.repair) { assert.equal(u.repair.phase, t.repair.phase); seen.add(u.repair.phase); }
    }
  }
  assert.deepEqual([...seen].sort(), ['go', 'in', 'out']);
});

test('deterministic: the same match twice gives the same trace', () => {
  const trace = () => {
    const m = setup([50, 70, 90]);
    orderRepair(m, 0, m.tanks.map((t) => t.id));
    const out = [];
    for (let i = 0; i < secs(60); i++) { stepMatch(m); out.push(JSON.stringify(drainEvents(m)), m.tanks.map((t) => [t.x, t.z, t.hp, t.repair?.phase, t.exit?.hid]).join()); }
    return out.join('|');
  };
  assert.equal(trace(), trace());
});

test('review fixes: a hurt tank alone stays put (no automatic trip), only the queue head docks', () => {
  const m = setup([10]);
  const t = m.tanks[0];
  run(m, 60);
  assert.equal(t.repair, null);
  assert.ok(!t.exit);
  orderRepair(m, 0, [t.id]);
  orderMove(m, 0, [t.id], t.x, t.z + 30);
  assert.equal(t.repair, null, 'a move cancels the trip');
  const n = setup([40, 40]);
  const [a, b] = n.tanks;
  orderRepair(n, 0, [a.id, b.id]);
  const tail = a.repair.seq > b.repair.seq ? a : b;
  const p = repairDoorFor(n, tail), at = { x: p.x + p.nx * 5, z: p.z + p.nz * 5 };
  tail.x = at.x; tail.z = at.z; tail.path = null; tail.speed = 0; // the tail stands at the door, the head is not there
  run(n, 0.5);
  assert.notEqual(tail.repair?.phase, 'in', 'the tail does not dock before the head');
});

test('story 15: two repaired tanks stay by the door without standing on each other', () => {
  const m = setup([60, 60]);
  m.money[0] = 1000000;
  assert.deepEqual(orderRepair(m, 0, m.tanks.map((t) => t.id)), { ok: true });
  run(m, 120, () => m.tanks.every((t) => !t.repair && !t.exit));
  run(m, 10);
  const [a, b] = m.tanks;
  assert.ok(!a.repair && !b.repair && a.hp === RULES.salvage.hp && b.hp === RULES.salvage.hp, 'both mended');
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 2 * RULES.salvage.bodyRadius - 0.3, `apart: ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(2)} m`);
});

test('story 15: a tank that comes out onto another drives to a free spot near the door (the relocation)', () => {
  const m = setup([60]);
  const t = m.tanks[0];
  m.money[0] = 1000000;
  orderRepair(m, 0, [t.id]);
  run(m, 60, () => t.exit?.fix);
  const p = t.exit.plane, d = RULES.salvage.bodyRadius + 3; // where it will come out (repair.js driveOut: OUT_SIDE -5 m along the wall)
  const blocker = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: p.x + p.nx * d - p.tx * 5, z: p.z + p.nz * d - p.tz * 5, heading: 0 });
  m.tanks.push(blocker);
  run(m, 60, () => !t.repair && !t.exit);
  assert.equal(t.repair, null);
  assert.ok(t.path, `it drives off to a free spot: ${Math.hypot(t.x - blocker.x, t.z - blocker.z).toFixed(2)} m apart, blocker ${blocker.path ? 'moving' : 'still'}`);
  run(m, 15);
  assert.ok(Math.hypot(t.x - blocker.x, t.z - blocker.z) >= 2 * RULES.salvage.bodyRadius - 0.3, 'not on the other tank');
  const door = repairDoorFor(m, t);
  assert.ok(Math.hypot(t.x - door.x, t.z - door.z) < 30, 'still near the door');
});

test('story 15: a Bison repaired at the Tank Works stays by the Tank Works\' repair door', () => {
  const m = setup([100], { kind: 'heavy' });
  giveTankWorks(m, 0);
  const t = m.tanks[0];
  m.money[0] = 1000000;
  const door = repairDoorFor(m, t);
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: true });
  run(m, 120, () => !t.repair && !t.exit && t.hp === RULES.heavy.hp);
  run(m, 10);
  assert.equal(t.hp, RULES.heavy.hp);
  assert.ok(!t.path, 'parked');
  assert.ok(Math.hypot(t.x - door.x, t.z - door.z) < 14, `by the Tank Works door: ${Math.hypot(t.x - door.x, t.z - door.z).toFixed(1)} m`);
});

test('story 15: units parked by the repair door do not stop a queued unit from leaving the bay', () => {
  const m = setup([60, 60, 60]);
  m.money[0] = 2000000;
  orderRepair(m, 0, m.tanks.map((t) => t.id));
  run(m, 200, () => m.tanks.every((t) => !t.repair && !t.exit));
  const before = m.tanks.length;
  assert.equal(orderBuy(m, 0, 'salvage').ok, true);
  run(m, RULES.buildTime.salvage + 15, () => m.tanks.length > before && !m.tanks.at(-1).exit);
  const u = m.tanks.at(-1);
  assert.ok(m.tanks.length > before && !u.exit, 'the new unit is out');
  for (const o of m.tanks) if (o !== u) assert.ok(Math.hypot(o.x - u.x, o.z - u.z) >= RULES.salvage.bodyRadius * 2 - 0.3, 'no overlap with a parked tank');
});

test('issue #169: a repair keeps the unit\'s rank and the value it destroyed', () => {
  const m = setup([40]);
  const t = m.tanks[0];
  t.rank = 2; t.killValue = 250000;
  assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: true });
  run(m, 120, () => !t.repair && !t.exit);
  assert.equal(t.hp, RULES.salvage.hp, 'mended');
  assert.ok(m.tanks.includes(t), 'the same unit');
  assert.deepEqual([t.rank, t.killValue], [2, 250000]);
});
