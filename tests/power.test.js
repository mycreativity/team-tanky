// Issue #234: power and cables (src/sim/power.js), the Mule's jobs that lay and mend them, and what stops without power.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, orderAttack, orderBuild, orderBuy, orderContinue, orderJoin, orderMend, orderMove, orderUpgrade, stepMatch } from '../src/sim/match.js';
import { STRUCTURES, addStructure, canPlace, damageStructure, footprint, hqOf, onWay, sightBoxes, structureMaxHp } from '../src/sim/structures.js';
import { CABLE_ID, PIECE, cableCost, cablePreview, damagePiece, joinCable, mendCost, networkOf, pieceGap, pieceLine, pieceOf, powered, startCable, updatePower, wayLength } from '../src/sim/power.js';
import { blast } from '../src/sim/combat.js';
import { eventVisibleTo, visibleTo } from '../src/sim/vision.js';
import { orderedOf, plannedOf, powerFor } from '../src/sim/jobs.js';
import { keepStepping, stillAt } from '../src/sim/stepping.js';
import { readFileSync } from 'node:fs';
import { fixtureLevel } from '../tools/level_fixture.js';
import { REAL_HQ_POWER, giveBuilding } from './helpers/hq.js';

RULES.power.hq = REAL_HQ_POWER;
const level = fixtureLevel({ pocket: false });
const b0 = baseOf(level, 0);
const at = (dx, dz = 0) => [b0.x + dx, b0.z + dz];
const steps = (m, seconds, each = () => {}) => { const ev = []; for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepMatch(m); ev.push(...drainEvents(m)); each(i); } return ev; };
const until = (m, done, limit = 60) => { const ev = []; for (let i = 0; i < limit / SIM_DT; i++) { if (done()) return ev; stepMatch(m); ev.push(...drainEvents(m)); } assert.fail(`not within ${limit} s`); };
const of = (m, kind, side = 0) => m.structures.filter((s) => s.kind === kind && s.side === side);
const mule = (m, side = 0) => m.tanks.find((t) => t.side === side && t.kind === 'salvage');
const ended = (ev) => ev.filter((e) => e.type === 'jobEnded');

/** A sandbox match, side 0 with a Mule (upgraded: it may build the turrets these tests use, issue #242) and a finished HQ, `money`; no scrap. */
function based(money = 5e6) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 3, scrap: false });
  put(m, 'hq', -16, 0);
  m.money = [money, money];
  m.tanks.forEach((t) => { t.auto = false; if (t.kind === 'salvage') t.upgraded = true; });
  return m;
}
/** A finished building, joined to nothing. */
function put(m, kind, dx, dz, side = 0) {
  const s = addStructure(m, side, kind, footprint(level, kind, ...at(dx, dz), 0), { cost: 0, buildTime: 1 });
  s.built = 1; s.hp = structureMaxHp(s);
  m.events.length = 0;
  return s;
}
/** A whole cable between two buildings, straight. */
function cable(m, a, b) {
  const c = startCable(m, a.side, a.id, [{ x: a.x, z: a.z }, { x: b.x, z: b.z }]);
  joinCable(m, c, b.id);
  m.events.length = 0;
  return c;
}
function unit(m, kind, x, z, side = 0) { const t = createTank({ id: m.nextId++, side, kind, x, z }); m.tanks.push(t); return t; }

// ---------- The network

test('a network has what its sources make; each other building uses 1; two networks joined add up', () => {
  const m = based(), hq = hqOf(m, 0), ws = put(m, 'workshop', 30, 0), plant = put(m, 'plant', 60, 0), gun = put(m, 'gunTurret', 80, 0);
  assert.deepEqual(networkOf(m, hq), { made: 2, used: 0 });
  assert.deepEqual(networkOf(m, ws), { made: 0, used: 1 }, 'alone it has none');
  assert.equal(powered(m, ws), false);
  cable(m, hq, ws); cable(m, plant, gun);
  assert.deepEqual([networkOf(m, ws), networkOf(m, gun)], [{ made: 2, used: 1 }, { made: 6, used: 1 }]);
  cable(m, ws, plant);
  assert.deepEqual(networkOf(m, gun), { made: 8, used: 2 });
  assert.ok([hq, ws, plant, gun].every((s) => powered(m, s)));
  assert.equal(plant.feeds, 2);
});

test('it is worked out again only when a building or a cable changed', () => {
  const m = based(), ws = put(m, 'workshop', 30, 0);
  cable(m, hqOf(m, 0), ws);
  const was = updatePower(m);
  steps(m, 2);
  assert.equal(m.power, was, 'the same result, not a new one');
  damagePiece(m, m.cables[0].pieces[0], 1e3);
  stepMatch(m);
  assert.notEqual(m.power, was);
});

test('a Plant lost: the buildings built last stop first, and come back in the same order (review focus 3)', () => {
  const m = based(), hq = hqOf(m, 0), plant = put(m, 'plant', 0, 40), list = [];
  for (let i = 0; i < 5; i++) { list.push(put(m, i % 2 ? 'gunTurret' : 'rocketTurret', 30 + 12 * i, 0)); cable(m, i ? list[i - 1] : hq, list[i]); }
  cable(m, hq, plant);
  const on = () => list.map((s) => +powered(m, s)).join('');
  assert.equal(on(), '11111');
  damageStructure(m, plant, 1e4, null);
  assert.equal(on(), '11000');
  const again = put(m, 'plant', 0, -40);
  again.built = 0.5;
  cable(m, hq, again);
  assert.equal(on(), '11000', 'a rising Plant makes nothing yet');
  again.built = 1;
  assert.equal(on(), '11111');
  damageStructure(m, list[0], 1e4, null);
  assert.equal(on(), '00000', 'the first link of the chain is gone: the rest is cut off');
});

// ---------- Ordering

test('no building can be ordered without power to spare in a network; a Plant and the HQ need none', () => {
  const m = based();
  assert.ok(orderBuild(m, 0, null, 'workshop', ...at(30, 0)).ok);
  assert.ok(orderBuild(m, 0, null, 'gunTurret', ...at(30, 25)).ok);
  assert.deepEqual(orderBuild(m, 0, null, 'gunTurret', ...at(0, -45)), { ok: false, reason: 'power' }, 'the two ordered ones count');
  assert.ok(orderBuild(m, 0, null, 'plant', ...at(0, 30)).ok);
  assert.ok(orderBuild(m, 0, null, 'gunTurret', ...at(0, -45)).ok, 'a Plant that is ordered counts');
  assert.equal(powerFor(m, 0, 'gunTurret', footprint(level, 'gunTurret', ...at(60, 0), 0)).spare, 5);
});

test('a Plant far from all stands alone: it has its own network; a building beside it joins that one', () => {
  const m = based();
  assert.ok(orderBuild(m, 0, null, 'plant', ...at(90, 0)).ok);
  until(m, () => of(m, 'plant')[0]?.built === 1);
  assert.equal(m.cables.length, 0);
  assert.ok(orderBuild(m, 0, null, 'gunTurret', ...at(105, 0)).ok);
  until(m, () => of(m, 'gunTurret')[0]?.built === 1);
  steps(m, 0.1);
  assert.deepEqual(networkOf(m, of(m, 'gunTurret')[0]), { made: 6, used: 1 });
  assert.equal(m.cables[0].a, of(m, 'plant')[0].id);
});

test('the building is joined to the nearest one whose network has power to spare', () => {
  const m = based(), hq = hqOf(m, 0), a = put(m, 'gunTurret', 25, 0), b = put(m, 'gunTurret', 40, 0), plant = put(m, 'plant', 70, 0);
  cable(m, hq, a); cable(m, a, b);
  assert.ok(orderBuild(m, 0, null, 'gunTurret', ...at(50, 0)).ok);
  until(m, () => of(m, 'gunTurret').length === 3);
  assert.equal(m.cables.at(-1).a, plant.id, 'the turret beside it has none to give');
});

// ---------- Laying

test('a cable up to the free length is part of the building work: free, whole at once, when the work starts', () => {
  const m = based();
  orderBuild(m, 0, null, 'gunTurret', ...at(0, 20));
  const paid = m.money[0];
  until(m, () => of(m, 'gunTurret').length);
  const c = m.cables[0], s = of(m, 'gunTurret')[0];
  assert.ok(c.length <= RULES.power.freeCable && c.length > 3, `${c.length}`);
  assert.deepEqual([c.a, c.b, c.pieces.length], [hqOf(m, 0).id, s.id, c.count]);
  assert.equal(paid - m.money[0], RULES.structure.gunTurret.cost);
});

test('a longer one costs 0.5K a metre after 20 m; the Mule lays it at driving speed, from the connected building to the new one', () => {
  const m = based(), t = mule(m), money = m.money[0];
  orderBuild(m, 0, null, 'gunTurret', ...at(120, 0));
  stepMatch(m);
  const { cable: plan } = t.jobs[0];
  assert.ok(plan.length > 120 && plan.length < 132, `${plan.length}`);
  assert.equal(cableCost(plan.length), Math.round((plan.length - 20) * 500));
  assert.equal(money - m.money[0], RULES.structure.gunTurret.cost + cableCost(plan.length), 'both paid when it sets off');
  const laid = [];
  let from = null, to = null;
  const ev = until(m, () => {
    const c = m.cables[0];
    if (c && from === null) from = m.time;
    if (c && c.pieces.length > (laid.at(-1) ?? 0)) { laid.push(c.pieces.length); assert.ok(pieceGap(c.pieces.at(-1), t.x, t.z) <= PIECE, 'where the Mule is'); assert.equal(c.b, null); }
    if (c && c.pieces.length === c.count) to ??= m.time;
    return of(m, 'gunTurret').length;
  });
  assert.deepEqual(laid, Array.from({ length: m.cables[0].count }, (_, i) => i + 1), 'piece after piece');
  assert.ok(plan.length / (to - from) > 5, `${(plan.length / (to - from)).toFixed(1)} m/s`);
  assert.equal(m.cables[0].b, of(m, 'gunTurret')[0].id);
  assert.ok(ev.some((e) => e.type === 'cableLaid'));
  assert.ok(m.cables[0].pieces.every((p) => p.live));
});

test('the pieces lie end to end along the way, 10 m each, as the view cuts them', () => {
  assert.equal(PIECE, Number(readFileSync(new URL('../src/render/cable_view.js', import.meta.url), 'utf8').match(/export const PIECE = (\d+)/)[1]));
  const m = based(), c = startCable(m, 0, hqOf(m, 0).id, [{ x: 0, z: 0 }, { x: 16, z: 0 }, { x: 16, z: 18 }]);
  joinCable(m, c, hqOf(m, 0).id);
  assert.equal(c.count, 4);
  assert.deepEqual(c.pieces.map((p) => [p.x0, p.z0, p.x1, p.z1]), [[0, 0, 10, 0], [10, 0, 16, 4], [16, 4, 16, 14], [16, 14, 16, 18]]);
  assert.deepEqual(c.pieces[1].via, [{ x: 16, z: 0 }]);
  assert.deepEqual([c.pieces[1].x, c.pieces[1].z], [15, 0]);
  assert.equal(c.pieces.reduce((s, p) => s + wayLength(pieceLine(p)), 0), 34);
  assert.deepEqual(c.pieces.map((p) => p.id), [0, 1, 2, 3].map((k) => CABLE_ID + k));
  assert.equal(pieceOf(m, CABLE_ID + 2), c.pieces[2]);
  assert.equal(pieceGap(c.pieces[1], 13, 2), 2);
});

test('the way goes round a hill that cannot be driven', () => {
  const lv = fixtureLevel({ pocket: false, cliffs: [{ x0: b0.x + 50, z0: b0.z - 30, x1: b0.x + 62, z1: b0.z + 45 }] });
  const m = createMatch(lv, buildNavGrid(lv), { mode: 'sandbox', seed: 3, scrap: false });
  m.money = [5e6, 5e6];
  giveBuilding(m, 0, 'hq', ...at(-16), 0);
  for (const t of m.tanks) if (t.kind === 'salvage') t.upgraded = true; // issue #242: only an upgraded Mule builds a turret
  orderBuild(m, 0, null, 'gunTurret', ...at(100, 0));
  until(m, () => of(m, 'gunTurret').length, 90);
  const c = m.cables[0];
  assert.ok(c.points.length > 3 && c.length > 100, `${c.length.toFixed(0)} m, ${c.points.length} points`);
  assert.ok(Math.min(...c.points.map((p) => p.z)) < b0.z - 29, 'the short way round, at the north');
  assert.ok(c.pieces.every((p) => p.live));
});

test('a job that ends while the cable is laid: the building and the metres not laid come back; what lies stays, without current', () => {
  const m = based(), t = mule(m), money = m.money[0];
  orderBuild(m, 0, null, 'gunTurret', ...at(120, 0));
  until(m, () => m.cables[0]?.pieces.length === 4);
  const total = cableCost(m.cables[0].length);
  assert.ok(orderMove(m, 0, [t.id], ...at(0, 30)).ok);
  const e = ended(drainEvents(m))[0];
  assert.equal(e.refund, RULES.structure.gunTurret.cost + total - cableCost(40));
  assert.equal(money - m.money[0], cableCost(40));
  steps(m, 1);
  assert.deepEqual([m.cables.length, m.cables[0].pieces.length, m.cables[0].b], [1, 4, null]);
});

test('cut while it is laid: the Mule goes on, the building rises without power, and mending gives it', () => {
  const m = based(), t = mule(m);
  orderBuild(m, 0, null, 'gunTurret', ...at(120, 0));
  until(m, () => m.cables[0]?.pieces.length === 5);
  damagePiece(m, m.cables[0].pieces[1], 1e3);
  until(m, () => of(m, 'gunTurret')[0]?.built === 1);
  const gun = of(m, 'gunTurret')[0], c = m.cables[0];
  steps(m, 0.1);
  assert.equal(gun.powered, false);
  assert.deepEqual(c.pieces.slice(0, 4).map((p) => p.live), [true, false, false, false]);
  assert.ok(orderMend(m, 0, [t.id], c.pieces[1].id).ok);
  until(m, () => gun.powered);
  assert.ok(c.pieces.every((p) => p.live));
});

test('the building the cable comes from falls while the Mule lays it: the job ends', () => {
  const m = based(), hq = hqOf(m, 0), plant = put(m, 'plant', 60, 0);
  put(m, 'gunTurret', 20, 25); put(m, 'gunTurret', 20, -25);
  for (const s of of(m, 'gunTurret')) cable(m, hq, s);
  orderBuild(m, 0, null, 'workshop', ...at(130, 0));
  until(m, () => m.cables.at(-1).a === plant.id && m.cables.at(-1).pieces.length >= 2);
  damageStructure(m, plant, 1e4, null);
  const ev = steps(m, 0.2);
  assert.deepEqual(ended(ev).map((e) => e.reason), ['power']);
});

test('a job waits for power while a Plant rises elsewhere, and ends when none comes', () => {
  const m = based(), hq = hqOf(m, 0), t = mule(m), plant = put(m, 'plant', 20, 30);
  put(m, 'gunTurret', 20, -25); put(m, 'gunTurret', 35, -25);
  for (const s of of(m, 'gunTurret')) cable(m, hq, s);
  cable(m, hq, plant);
  plant.built = 0.5; plant.buildTime = 10;
  const other = unit(m, 'salvage', plant.x + 12, plant.z); other.auto = false;
  orderContinue(m, 0, [other.id], plant.id);
  assert.ok(orderBuild(m, 0, [t.id], 'gunTurret', ...at(40, 0)).ok);
  const ev = steps(m, 1);
  assert.deepEqual(ev.filter((e) => e.type === 'jobWaits').map((e) => e.reason), ['power']);
  until(m, () => of(m, 'gunTurret').length === 3);
  const n = based(), p2 = put(n, 'plant', 20, 30);
  p2.built = 0.5;
  put(n, 'gunTurret', 20, -25); put(n, 'gunTurret', 35, -25);
  for (const s of of(n, 'gunTurret')) cable(n, hqOf(n, 0), s);
  assert.ok(orderBuild(n, 0, null, 'gunTurret', ...at(40, 0)).ok);
  steps(n, 0.5);
  damageStructure(n, p2, 1e4, null);
  assert.deepEqual(ended(steps(n, 0.5)).map((e) => [e.reason, e.refund]), [['power', 0]]);
});

// ---------- Cut, mend, a second way

/** HQ, a Workshop at the end of a 60 m cable, and a turret. */
function remote() {
  const m = based(), hq = hqOf(m, 0), ws = put(m, 'workshop', 75, 0);
  return { m, hq, ws, c: cable(m, hq, ws) };
}

test('cutting the only cable stops what is behind it: the queue, the upgrade; mending starts it again where it stopped', () => {
  const { m, ws, c } = remote();
  assert.ok(orderBuy(m, 0, 'buggy').ok);
  assert.ok(orderUpgrade(m, 0).ok);
  steps(m, 2);
  damagePiece(m, c.pieces[3], 1e3);
  stepMatch(m);
  const left = ws.build.left, up = ws.upgrade;
  assert.ok(left < RULES.buildTime.buggy - 1.9 && up > 0.09);
  assert.ok(orderBuy(m, 0, 'buggy').ok, 'buying goes on: it waits in the queue');
  const ev = steps(m, 5);
  assert.deepEqual([ws.build.left, ws.upgrade], [left, up]);
  assert.ok(visibleTo(m, 0, ws.x + 10, ws.z), 'it still sees');
  const money = m.money[0];
  assert.ok(orderMend(m, 0, null, c.pieces[3].id).ok);
  ev.push(...until(m, () => ws.powered));
  assert.equal(money - m.money[0], mendCost(c.pieces[3]));
  assert.equal(mendCost(c.pieces[3]), 5000);
  assert.deepEqual([c.pieces[3].hp, ev.filter((e) => e.type === 'cableMended').length], [RULES.power.pieceHp, 1]);
  assert.ok(Math.abs(ws.build.left - left) < 0.1 && Math.abs(ws.upgrade - up) < 0.01);
  until(m, () => ws.build.queue.length < 2, RULES.buildTime.buggy);
});

test('a second way keeps it running; orderJoin lays it and asks for two own buildings that are not joined', () => {
  const { m, hq, ws, c } = remote(), gun = put(m, 'gunTurret', 40, 40);
  cable(m, hq, gun);
  assert.deepEqual(orderJoin(m, 0, null, hq.id, ws.id), { ok: false, reason: 'joined' });
  assert.deepEqual(orderJoin(m, 0, null, hq.id, hq.id), { ok: false, reason: 'invalid' });
  assert.deepEqual(orderJoin(m, 1, null, hq.id, ws.id), { ok: false, reason: 'invalid' });
  const money = m.money[0], r = orderJoin(m, 0, null, gun.id, ws.id);
  assert.ok(r.ok);
  assert.deepEqual(orderJoin(m, 0, null, ws.id, gun.id), { ok: false, reason: 'joined' }, 'it is ordered already');
  until(m, () => m.cables.length === 3 && m.cables[2].b !== null);
  assert.equal(money - m.money[0], cableCost(m.cables[2].length));
  steps(m, 0.1);
  assert.equal(mule(m).jobs.length, 0);
  damagePiece(m, c.pieces[3], 1e3);
  steps(m, 1);
  assert.equal(ws.powered, true);
});

test('two Mules on one cut: it is mended and paid once', () => {
  const { m, c } = remote();
  damagePiece(m, c.pieces[2], 1e3);
  const a = mule(m), b = unit(m, 'salvage', b0.x + 40, b0.z + 6), money = m.money[0];
  b.auto = false;
  assert.ok(orderMend(m, 0, [a.id], c.pieces[2].id).ok && orderMend(m, 0, [b.id], c.pieces[2].id).ok);
  until(m, () => !a.jobs.length && !b.jobs.length);
  assert.equal(money - m.money[0], 5000);
  assert.deepEqual(orderMend(m, 0, null, c.pieces[2].id), { ok: false, reason: 'invalid' });
});

test('a turret without power does not fire, and fires again with it', () => {
  const m = based(), hq = hqOf(m, 0), gun = put(m, 'gunTurret', 60, 0), c = cable(m, hq, gun), foe = unit(m, 'heavy', gun.x + 30, gun.z + 4, 1);
  foe.hp = 1e6; foe.reload = 1e6;
  assert.ok(steps(m, 4).some((e) => e.type === 'shot' && e.id === gun.id));
  damagePiece(m, c.pieces[0], 1e3);
  steps(m, 1);
  assert.ok(!steps(m, 4).some((e) => e.type === 'shot' && e.id === gun.id));
  mendAll(m);
  assert.ok(steps(m, 4).some((e) => e.type === 'shot' && e.id === gun.id));
});
function mendAll(m) { for (const c of m.cables) for (const p of c.pieces) p.hp = RULES.power.pieceHp; m.cableRev++; }

// ---------- Damage

test('an enemy blast beside a cable hurts it, an own one does not', () => {
  const { m, c } = remote(), p = c.pieces[3];
  blast(m, p.x, p.z + 1, 4, 100, 1, 0, 1, null, []);
  assert.equal(p.hp, RULES.power.pieceHp, 'its own side');
  blast(m, p.x, p.z + 1, 4, 100, 1, 1, 1, null, []);
  assert.equal(p.hp, RULES.power.pieceHp - 75);
  assert.equal(c.pieces[2].hp, RULES.power.pieceHp, '5 m off');
  blast(m, p.x, p.z + 1, 4, 100, 1, 1, 1, null, []);
  assert.deepEqual([p.hp, drainEvents(m).filter((e) => e.type === 'cableCut').length], [0, 1]);
});

test('units shoot a piece only on an order, and only one their side has seen', () => {
  const { m, c } = remote(), p = c.pieces[3], t = unit(m, 'light', p.x, p.z + 25, 1);
  m.structures.forEach((s) => { s.hp = 1e6; });
  assert.deepEqual(orderAttack(m, 1, [t.id], p.id), { ok: false, reason: 'invalid' }, 'not seen yet');
  const ev = steps(m, 5);
  assert.ok(c.pieces.every((k) => k.hp === RULES.power.pieceHp), 'never by itself');
  assert.ok(p.seen[1]);
  t.pick = null;
  assert.ok(orderAttack(m, 1, [t.id], p.id).ok);
  ev.push(...until(m, () => p.hp === 0, 40));
  assert.ok(ev.some((e) => e.type === 'hit' && e.id === p.id && e.side === 0));
  assert.deepEqual(orderAttack(m, 0, [mule(m).id], p.id), { ok: false, reason: 'invalid' });
  steps(m, 0.2);
  assert.equal(t.target, null, 'cut: the order is over');
});

test('units drive over cables as if there were none', () => {
  const drive = (withCable) => {
    const { m, c } = remote();
    if (!withCable) { c.pieces.length = 0; m.cables.length = 0; m.cableRev++; }
    const t = unit(m, 'light', b0.x + 40, b0.z - 40);
    orderMove(m, 0, [t.id], b0.x + 40, b0.z + 40);
    const way = [];
    steps(m, 12, (i) => { if (i % 15 === 0) way.push([t.x, t.z, t.speed]); });
    return way;
  };
  assert.deepEqual(drive(true), drive(false));
});

// ---------- The rest of the rules

test('the events of a cable: its owner always hears, the enemy only where it sees; who it joins only the owner', () => {
  const { m, c } = remote();
  const cut = { type: 'cableCut', id: c.pieces[2].id, cable: c.id, side: 0, x: c.pieces[2].x, z: c.pieces[2].z };
  assert.deepEqual([0, 1].map((s) => eventVisibleTo(m, s, cut)), [true, false]);
  assert.deepEqual([0, 1].map((s) => eventVisibleTo(m, s, { type: 'cableLaid', id: 1, side: 0, a: 1, b: 2, x: 0, z: 0 })), [true, false]);
  unit(m, 'light', c.pieces[2].x, c.pieces[2].z + 20, 1);
  assert.deepEqual([eventVisibleTo(m, 1, cut), eventVisibleTo(m, 1, { type: 'cableLaid', id: 1, side: 0, a: 1, b: 2, x: cut.x, z: cut.z })], [true, false]);
});

test('a ruin with a model of its own stops the sight at its own height, other ruins at the whole one', () => {
  const m = based(), ws = put(m, 'workshop', 40, 0), tw = put(m, 'tankWorks', 70, 0), plant = put(m, 'plant', 100, 0);
  const gun = put(m, 'gunTurret', 40, 40), rocket = put(m, 'rocketTurret', 70, 40), up = [STRUCTURES.gunTurret.height, STRUCTURES.rocketTurret.height];
  const tops = () => sightBoxes(m).map((b) => +b.top.toFixed(2)), floor = tops()[0] - 3.6;
  assert.deepEqual(tops().map((y) => +(y - floor).toFixed(1)), [3.6, 5, 12.8, 9.8, ...up]);
  for (const s of [ws, tw, plant, gun, rocket]) damageStructure(m, s, 1e5, null);
  assert.deepEqual(tops().map((y) => +(y - floor).toFixed(1)), [3.6, 2.4, 5.3, 5.3, 2.1, 2.5]);
  for (const k of ['hq', 'workshop']) assert.ok(RULES.structure[k].ruinHeight <= STRUCTURES[k].height, `the ${k}'s ruin blocks no more than it did`);
  const was = RULES.structure.hq.ruinHeight;
  try {
    RULES.structure.hq.ruinHeight = 1; // as /admin may set it: the HQ's ruin follows its rule
    damageStructure(m, m.structures[0], 1e5, null);
    assert.equal(+(tops()[0] - floor).toFixed(1), 1);
  } finally { RULES.structure.hq.ruinHeight = was; }
});

test('the sandbox sleeps with a queue that has no power, and wakes for a mend', () => {
  const { m, c } = remote();
  orderBuy(m, 0, 'buggy');
  damagePiece(m, c.pieces[3], 1e3);
  const still = stillAt(m);
  for (let i = 0; i < 20 / SIM_DT && keepStepping(m, still); i++) stepMatch(m);
  assert.equal(keepStepping(m, still), false);
  assert.ok(orderMend(m, 0, null, c.pieces[3].id).ok);
  for (let i = 0; i < 60 / SIM_DT && keepStepping(m, stillAt(m)); i++) stepMatch(m);
  assert.equal(m.structures.find((s) => s.kind === 'workshop').build.queue.length, 0, 'the Hare was built');
});

test('the preview of a cable while placing is the cable the Mule lays, with its price; a short one is free', () => {
  for (const [dx, dz] of [[40, 20], [12, 0]]) {
    const m = based(), fp = { kind: 'workshop', ...footprint(level, 'workshop', ...at(dx, dz), 0) }, before = m.money[0];
    const p = cablePreview(m, 0, 'workshop', fp, plannedOf(m, 0), true);
    assert.ok(p.ok && p.whole);
    assert.equal(orderBuild(m, 0, null, 'workshop', ...at(dx, dz)).ok, true);
    until(m, () => of(m, 'workshop').length, 90);
    const c = m.cables[0];
    assert.deepEqual([c.points, c.length], [p.points, p.length]);
    assert.ok(Math.abs(before - m.money[0] - RULES.structure.workshop.cost - p.cost) < 1 && (dx === 12 ? p.cost === 0 : p.cost > 0), `${p.cost}`);
  }
});

test('the preview: straight while it moves, refused without power (the line stays), from an ordered building too, none for a Plant far away', () => {
  const m = based(), hq = hqOf(m, 0), fp = (kind, dx, dz) => ({ kind, ...footprint(level, kind, ...at(dx, dz), 0) });
  const quick = cablePreview(m, 0, 'workshop', fp('workshop', 40, 20), [], false);
  assert.deepEqual([quick.ok, quick.whole, quick.points.length], [true, false, 2]);
  const first = fp('gunTurret', 10, 24), second = fp('gunTurret', 30, 24);
  const beside = cablePreview(m, 0, 'gunTurret', second, [first], true);
  assert.ok(beside.ok && beside.length < 20, 'from the ordered one, not from the HQ');
  const none = cablePreview(m, 0, 'gunTurret', fp('gunTurret', 50, 24), [first, second], true);
  assert.deepEqual([none.ok, none.reason, none.cost, none.points.length], [false, 'power', 0, 2], 'the HQ feeds two');
  assert.deepEqual([cablePreview(m, 0, 'plant', fp('plant', 60, 0), [], true).points, cablePreview(m, 0, 'plant', fp('plant', 4, 0), [], true).cost], [null, 0]);
  assert.ok(cablePreview(m, 0, 'plant', fp('plant', 4, 0), [], true).points, 'a near one is joined');
  damageStructure(m, hq, 1e5, null);
  assert.deepEqual([cablePreview(m, 0, 'workshop', second, [], true).points, cablePreview(m, 0, 'workshop', second, [], true).reason], [null, 'power']);
});

test('the same orders give the same match, step for step', () => {
  const run = () => {
    const m = based();
    orderBuild(m, 0, null, 'plant', ...at(0, 45)); orderBuild(m, 0, null, 'workshop', ...at(90, 20)); orderBuild(m, 0, null, 'gunTurret', ...at(60, -40));
    steps(m, 90, (i) => { if (i === 1500 && m.cables.at(-1)?.pieces[0]) damagePiece(m, m.cables.at(-1).pieces[0], 1e3); });
    return JSON.stringify([m.cables, m.structures, m.tanks, m.money]);
  };
  assert.equal(run(), run());
});

// ---------- Through the fog (review of #234)

/** An enemy building side 0 has never seen. */
function hide(m, kind, dx, dz) { const s = put(m, kind, dx, dz, 1); s.seen = [false, true]; return s; }
/** `run` with every unit and building of side 0 blind, so that only running into a building shows it. */
function blind(run, metres = 0.1) {
  const was = { ...RULES.vision };
  for (const k of Object.keys(was)) if (typeof was[k] === 'number') RULES.vision[k] = metres;
  try { return run(); } finally { Object.assign(RULES.vision, was); }
}

test('a hidden enemy building, whole or a ruin, changes nothing in the preview, the order, the way or the price', () => blind(() => {
  const ask = (hidden) => {
    const m = based(), fp = footprint(level, 'workshop', ...at(110, 0), 0), far = put(m, 'gunTurret', 110, 40);
    if (hidden) { hide(m, 'workshop', 50, 0); const ruin = hide(m, 'workshop', 60, 26); damageStructure(m, ruin, 1e5, null); m.events.length = 0; }
    const place = canPlace(m, 0, 'workshop', fp.x, fp.z, 0), power = powerFor(m, 0, 'workshop', fp).spare, preview = cablePreview(m, 0, 'workshop', fp, orderedOf(m, 0), true);
    const build = orderBuild(m, 0, null, 'workshop', fp.x, fp.z), t = mule(m), money = m.money[0];
    until(m, () => t.jobs[0].cable);
    const way = { points: t.jobs[0].cable.points, cost: t.jobs[0].cable.cost, paid: money - m.money[0] };
    assert.ok(orderMove(m, 0, [t.id], t.x, t.z + 5).ok);
    const before = m.money[0], join = orderJoin(m, 0, null, hqOf(m, 0).id, far.id);
    until(m, () => t.jobs[0].cable);
    return { place, power, preview, build, way, join, joined: t.jobs[0].cable.points, joinPaid: before - m.money[0] };
  };
  const free = ask(false), hidden = ask(true);
  assert.deepEqual(hidden, free);
  assert.ok(free.preview.cost > 0 && free.joinPaid > 0);
  assert.deepEqual(free.way.points, free.preview.points);
}));

test('hidden buildings that close a place in say nothing either: the order and the price are the same, the Mule finds no way and the job ends', () => blind(() => {
  const ring = [[-14, 0], [14, 0], [0, -14], [0, 14], [-14, -14], [14, -14], [-14, 14], [14, 14]];
  const ask = (hidden) => {
    const m = based(), far = put(m, 'gunTurret', 90, 0), t = mule(m), money = m.money[0];
    if (hidden) for (const [dx, dz] of ring) hide(m, 'workshop', 90 + dx, dz);
    const join = orderJoin(m, 0, null, hqOf(m, 0).id, far.id);
    until(m, () => t.jobs[0].cable);
    return { m, t, money, told: { join, paid: money - m.money[0], points: t.jobs[0].cable.points } };
  };
  const free = ask(false), { m, t, money, told } = ask(true);
  assert.deepEqual(told, free.told);
  const end = ended(until(m, () => !t.jobs.length))[0], c = m.cables[0];
  assert.equal(end.reason, 'unreachable');
  assert.ok(c.pieces.length > 0 && c.b === null);
  assert.equal(money - m.money[0], Math.min(told.paid, cableCost(c.pieces.length * PIECE)), 'what lies is paid, at most the price agreed');
}));

for (const sighted of [false, true]) test(`a Mule that ${sighted ? 'sees' : 'runs into'} a hidden building while laying: the rest alone goes another way, at the price paid`, () => {
  const run = () => {
    const m = based(), t = mule(m), foe = hide(m, 'workshop', 60, 0), money = m.money[0];
    assert.ok(orderBuild(m, 0, null, 'workshop', ...at(130, 0)).ok);
    until(m, () => m.cables.length);
    const c = m.cables[0], first = c.points, price = t.jobs[0].cable.cost;
    assert.equal(onWay(m, first, [foe]).length, 1);
    if (!sighted) assert.equal(foe.seen[0], false);
    startCable(m, 1, foe.id, [{ x: 0, z: 0 }, { x: 25, z: 0 }]); // the numbers after this cable's are taken
    until(m, () => c.points !== first);
    const there = c.pieces.map((p) => ({ ...p }));
    assert.equal(foe.seen[0], true);
    assert.equal(onWay(m, c.points, [foe]).length, 0, 'round it');
    until(m, () => c.b !== null);
    assert.ok(c.length > wayLength(first));
    assert.deepEqual(c.pieces.slice(0, there.length).map((p) => [p.id, p.x0, p.z0, p.x1, p.z1]), there.map((p) => [p.id, p.x0, p.z0, p.x1, p.z1]), 'what lay stays');
    for (let k = 1; k < c.pieces.length; k++) assert.ok(Math.hypot(c.pieces[k].x0 - c.pieces[k - 1].x1, c.pieces[k].z0 - c.pieces[k - 1].z1) < 1e-6, 'without a gap');
    const ids = m.cables.flatMap((k) => Array.from({ length: k.count }, (_, i) => (k.pieces[i]?.id ?? k.first + i)));
    assert.equal(new Set(ids).size, ids.length, 'every piece a number of its own');
    for (const p of c.pieces) assert.equal(pieceOf(m, p.id), p);
    assert.equal(money - m.money[0], RULES.structure.workshop.cost + price, 'nothing more is paid');
    until(m, () => !t.jobs.length);
    assert.ok(powered(m, of(m, 'workshop')[0]));
  };
  blind(run, sighted ? 25 : undefined);
});

test('a job given up after its cable went round a building: the price of what lies is kept, the rest of what was paid comes back', () => blind(() => {
  const m = based(), t = mule(m), money = m.money[0];
  hide(m, 'workshop', 60, 0);
  orderBuild(m, 0, null, 'workshop', ...at(130, 0));
  until(m, () => m.cables.length);
  const c = m.cables[0], first = c.points;
  until(m, () => c.points !== first && c.pieces.length >= 8);
  assert.ok(orderMove(m, 0, [t.id], t.x, t.z + 5).ok);
  assert.equal(money - m.money[0], cableCost(c.pieces.length * PIECE));
}));

test('a free cable meets a hidden building when it is laid: it goes round, without a price', () => blind(() => {
  const m = based(), t = mule(m), money = m.money[0], hq = hqOf(m, 0), foe = hide(m, 'gunTurret', 2, 0);
  assert.ok(orderBuild(m, 0, null, 'gunTurret', ...at(12, 0)).ok);
  until(m, () => !t.jobs.length);
  const c = m.cables[0];
  assert.deepEqual([c.a, c.b, foe.seen[0]], [hq.id, of(m, 'gunTurret')[0].id, true]);
  assert.equal(onWay(m, c.points.slice(1, -1), [foe]).length, 0);
  assert.equal(money - m.money[0], RULES.structure.gunTurret.cost);
}));

test('a Plant keeps off the enemy\'s start as the HQ does', () => {
  const m = based(), b1 = baseOf(level, 1), away = RULES.build.enemyStart;
  for (const kind of ['hq', 'plant']) assert.equal(canPlace(m, 0, kind, b1.x - away, b1.z).reason, 'start');
  assert.notEqual(canPlace(m, 0, 'plant', b1.x - away - 8, b1.z).reason, 'start');
  assert.notEqual(canPlace(m, 0, 'gunTurret', b1.x - 40, b1.z).reason, 'start', 'a turret may');
  assert.deepEqual(orderBuild(m, 0, null, 'plant', b1.x - 40, b1.z), { ok: false, reason: 'start' });
});

test('a mend that waits for money ends at once when another Mule has done it', () => {
  const { m, c } = remote(), t = mule(m);
  damagePiece(m, c.pieces[3], 1e3);
  m.money[0] = -1e6; // no income fills that in this test
  assert.ok(orderMend(m, 0, [t.id], c.pieces[3].id).ok);
  steps(m, 1);
  assert.deepEqual([t.jobs.length, t.jobs[0].wait], [1, 'money']);
  c.pieces[3].hp = RULES.power.pieceHp; m.cableRev++;
  stepMatch(m);
  assert.deepEqual([t.jobs.length, m.money[0] < 0], [0, true]);
});
