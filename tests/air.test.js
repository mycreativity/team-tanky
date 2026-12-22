// Issue #265: the Dragonfly trial (src/sim/air.js, src/sim/air_trial.js): fuel, the way home by itself, refuelling, the emergency landing,
// a dry one stays down (the Mule rescue went with #294), who can hit it, not for sale outside the sandbox, and the same match twice from the same orders.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { sampleHeight } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT } from '../src/sim/drive.js';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { baseOf, createMatch, drainEvents, orderAttack, orderBuild, orderBuy, orderBuyAir, orderHome, orderMove, stepMatch } from '../src/sim/match.js';
import { damageStructure, structureMaxHp } from '../src/sim/structures.js';
import { hqGap } from '../src/sim/hq.js';
import { beside } from './helpers/hq.js';
import { giveExtension } from './helpers/workshop.js';
import { blast } from '../src/sim/combat.js';
import { airCount, airborne, canHitAir, padOf, timeTo } from '../src/sim/air.js';
import { placeNear, setupTrial, unitAt } from '../src/sim/air_trial.js';
import { updatePower } from '../src/sim/power.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });

/** The trial scene on valley_01; `quiet`: side 1 keeps only its buildings (no shots at the helicopter). */
function scene({ quiet = true, trial = true } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', trial });
  const s = setupTrial(m);
  if (quiet) m.tanks = m.tanks.filter((t) => t.side === 0);
  m.money = [5e6, 5e6];
  return { m, ...s };
}
/** Steps until `done()` (at most `limit` s); the events on the way. */
function until(m, done, limit = 120) {
  const ev = [];
  for (let i = 0; i < limit / SIM_DT; i++) { if (done()) return ev; stepMatch(m); ev.push(...drainEvents(m)); }
  assert.fail(`not within ${limit} s`);
}
const steps = (m, seconds) => { const ev = []; for (let i = 0; i < Math.round(seconds / SIM_DT); i++) { stepMatch(m); ev.push(...drainEvents(m)); } return ev; };

test('a trial kind is no buy tile: the Dragonfly stays out of UNIT_KINDS', () => {
  assert.ok(KINDS.dragonfly.air && KINDS.dragonfly.trial);
  assert.ok(!UNIT_KINDS.includes('dragonfly'));
});

test('not for sale in a normal match: the Dragonfly and the Airbase are refused without trial', () => {
  const { m } = scene({ trial: false });
  assert.equal(orderBuy(m, 0, 'dragonfly').reason, 'kind');
  assert.equal(orderBuyAir(m, 0).reason, 'kind');
  const b = baseOf(level, 0);
  assert.equal(orderBuild(m, 0, 'airbase', b.x, b.z + 30, 0).reason, 'kind');
  const t = createMatch(level, buildNavGrid(level), { mode: 'duel' }); // what the server makes
  assert.equal(t.trial, false);
});

test('the sandbox sells it at a free powered Airbase, one per Airbase and two a side', () => {
  const { m, airbases } = scene();
  assert.equal(orderBuyAir(m, 0, airbases[0].id).reason, 'busy', 'the first Airbase has its helicopter');
  const money = m.money[0];
  const r = orderBuy(m, 0, 'dragonfly');
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.id, airbases[1].id);
  assert.equal(m.money[0], money - RULES.cost.dragonfly);
  assert.equal(orderBuy(m, 0, 'dragonfly').reason, 'busy');
  assert.equal(airCount(m, 0), 2);
  const ev = steps(m, RULES.buildTime.dragonfly + 0.1);
  const built = ev.find((e) => e.type === 'built' && e.kind === 'dragonfly');
  assert.ok(built);
  const h = m.tanks.find((t) => t.id === built.id), p = padOf(m, airbases[1]);
  assert.equal(h.base, airbases[1].id);
  assert.ok(Math.hypot(h.x - p.x, h.z - p.z) < 0.01 && h.mode === 'ground' && h.fuel === RULES.dragonfly.fuel);

  // A third, free and powered Airbase: still no third helicopter (KINDS.dragonfly.max a side).
  const hq = m.structures.find((x) => x.kind === 'hq' && x.side === 0);
  const third = placeNear(m, 0, 'airbase', hq.x, hq.z - 45);
  assert.ok(third);
  updatePower(m);
  assert.equal(third.powered, true);
  assert.equal(orderBuyAir(m, 0, third.id).reason, 'max');
  assert.equal(orderBuy(m, 0, 'dragonfly').reason, 'max');
});

test('there and back across the valley takes about 40 s, a full tank about 60 s', () => {
  const { m, heli } = scene();
  const pad = { x: heli.x, z: heli.z }, b1 = baseOf(level, 1);
  orderMove(m, 0, [heli.id], b1.x, b1.z);
  const t0 = m.time;
  until(m, () => heli.mode === 'air' && !heli.goal);
  const out = m.time - t0;
  orderMove(m, 0, [heli.id], pad.x, pad.z);
  until(m, () => heli.mode === 'ground');
  const both = m.time - t0;
  console.log(`there and back ${both.toFixed(1)} s, out ${out.toFixed(1)} s`);
  assert.ok(both > 34 && both < 46, `there and back ${both.toFixed(1)} s (out ${out.toFixed(1)} s)`);
  assert.ok(RULES.dragonfly.fuel >= 55 && RULES.dragonfly.fuel <= 65);
});

test('fuel runs down in the air, rockets cost extra, and it turns home by itself with just enough left', () => {
  const { m, heli } = scene();
  const b1 = baseOf(level, 1);
  orderMove(m, 0, [heli.id], b1.x - 100, b1.z); // beyond the reach of the east's Hornet and HQ: it hovers there
  steps(m, 10);
  assert.ok(Math.abs(heli.fuel - (RULES.dragonfly.fuel - 10)) < 0.2, `burns a second a second: ${heli.fuel}`);
  const ev = until(m, () => heli.homing);
  const back = ev.find((e) => e.type === 'airReturn' && e.id === heli.id);
  assert.ok(back, 'the airReturn event');
  assert.equal(heli.low, true, 'the fuel bar turns red when it turns back');
  const pad = padOf(m, m.structures.find((s) => s.id === heli.base));
  assert.ok(heli.fuel <= timeTo(m, heli, pad.x, pad.z) + RULES.dragonfly.reserve + 0.05);
  const landed = until(m, () => heli.mode === 'ground').find((e) => e.type === 'airLanded');
  assert.ok(landed, 'it lands on its pad');
  assert.ok(heli.fuel > 0 && heli.fuel <= RULES.dragonfly.reserve + 1, `lands with the reserve: ${heli.fuel.toFixed(2)} s`);
  assert.ok(Math.hypot(heli.x - pad.x, heli.z - pad.z) < 1.5);
  // A rocket costs shotFuel.
  const { m: m2, heli: h2 } = scene({ quiet: false });
  const foe = m2.tanks.find((t) => t.side === 1 && t.kind === 'light');
  foe.hp = 1e6; foe.speed = 0; // a target that lasts and stands
  m2.tanks = m2.tanks.filter((t) => t.side === 0 || t === foe);
  foe.x = baseOf(level, 0).x + 60; foe.z = baseOf(level, 0).z; foe.prevX = foe.x; foe.prevZ = foe.z;
  assert.ok(orderAttack(m2, 0, [h2.id], foe.id).ok);
  let shots = 0;
  const f0 = h2.fuel, t0 = m2.time;
  for (let i = 0; i < 15 / SIM_DT && foe.hp > 0; i++) { stepMatch(m2); shots += drainEvents(m2).filter((e) => e.type === 'shot' && e.id === h2.id).length; }
  assert.ok(shots > 0, 'it fired');
  assert.ok(Math.abs(f0 - h2.fuel - ((m2.time - t0) + shots * RULES.dragonfly.shotFuel)) < 0.2, 'flying plus the rockets');
});

test('on its powered pad it fills up in about 15 s; without power it waits', () => {
  const { m, heli } = scene();
  heli.fuel = 0.5; heli.low = true;
  const base = m.structures.find((s) => s.id === heli.base), hq = m.structures.find((s) => s.kind === 'hq' && s.side === 0);
  const t0 = m.time;
  const ev = until(m, () => heli.fuel >= RULES.dragonfly.fuel, 30);
  assert.ok(ev.some((e) => e.type === 'airRefuelled'));
  assert.equal(heli.low, false, 'full again: the fuel bar is amber');
  assert.ok(Math.abs(m.time - t0 - RULES.dragonfly.refuelTime * (1 - 0.5 / 60)) < 0.2, `${(m.time - t0).toFixed(2)} s`);
  // No power (#294: a side sum; the Plant down and an HQ that makes none): no fuel.
  heli.fuel = 10;
  const was = RULES.power.hq;
  try {
    RULES.power.hq = 0;
    const plant = m.structures.find((s) => s.kind === 'plant' && s.side === 0);
    damageStructure(m, plant, plant.hp + 1, null);
    steps(m, 1);
    assert.equal(base.powered, false);
    assert.ok(hq.built >= 1, 'the HQ stands');
    steps(m, 5);
    assert.equal(heli.fuel, 10);
  } finally { RULES.power.hq = was; }
});

test('a dry helicopter on its own powered pad is refilled by its Airbase and may fly again (#295: no Mule)', () => {
  const { m, heli } = scene();
  heli.fuel = 0; heli.dry = true; heli.low = true; // as if it had come down dry on its own pad
  assert.equal(heli.mode, 'ground');
  const ev = until(m, () => heli.fuel >= RULES.dragonfly.fuel, 30);
  assert.ok(ev.some((e) => e.type === 'airRefuelled'));
  assert.equal(heli.dry, false, 'full again: no longer dry');
  const b1 = baseOf(level, 1);
  assert.equal(orderMove(m, 0, [heli.id], (heli.x + b1.x) / 2, (heli.z + b1.z) / 2).ok, true);
  steps(m, 1);
  assert.equal(heli.mode, 'air', 'it takes off');
});

test('Airbase gone and dry: an emergency landing, defenceless, and it stays down (no Mule rescue since #294)', () => {
  const { m, heli, airbases } = scene();
  for (const s of airbases) damageStructure(m, s, s.hp + 1, null);
  const b1 = baseOf(level, 1);
  orderMove(m, 0, [heli.id], (heli.x + b1.x) / 2, (heli.z + b1.z) / 2);
  const ev = until(m, () => heli.mode === 'ground' && heli.dry, 90);
  assert.ok(!ev.some((e) => e.type === 'airReturn'), 'no home to go back to');
  const down = ev.find((e) => e.type === 'airDown');
  assert.ok(down && heli.fuel === 0);
  assert.ok(Math.abs(heli.y - sampleHeight(level, heli.x, heli.z)) < 1e-6, 'on the ground');
  assert.equal(airborne(heli), false, 'on the ground: every gun hits it, mortars too');
  assert.equal(orderMove(m, 0, [heli.id], b1.x, b1.z).ok, false, 'dry: it cannot take off');
  steps(m, 3);
  assert.equal(heli.mode, 'ground');
  // Defenceless: a target in range draws no shot.
  const foe = unitAt(m, 1, 'light', heli.x + 20, heli.z, 0);
  const shots = steps(m, 3).filter((e) => e.type === 'shot' && e.id === heli.id);
  assert.equal(shots.length, 0);
  m.tanks = m.tanks.filter((t) => t !== foe);
  steps(m, 20);
  assert.ok(heli.dry && heli.fuel === 0 && heli.mode === 'ground', 'nobody fills it: it stays down');
});

test('who hits it: no mortar, Scorpion or splash in the air; guns and the Hornet do', () => {
  assert.equal(canHitAir('mortar'), false);
  assert.equal(canHitAir('artillery'), false);
  for (const k of ['light', 'heavy', 'buggy', 'lynx', 'dragonfly', 'rocketTurret', 'gunTurret']) assert.equal(canHitAir(k), true, k);
  const { m, heli } = scene();
  orderMove(m, 0, [heli.id], heli.x + 40, heli.z);
  until(m, () => heli.mode === 'air' && !heli.goal && heli.y - 10 > 0);
  const beetle = unitAt(m, 1, 'mortar', heli.x + 35, heli.z, Math.PI), jackal = unitAt(m, 1, 'light', heli.x - 20, heli.z, 0);
  assert.equal(orderAttack(m, 1, [beetle.id], heli.id).ok, false, 'a mortar takes no order on it');
  assert.equal(orderAttack(m, 1, [jackal.id], heli.id).ok, true);
  const hp = heli.hp;
  blast(m, heli.x, heli.z, 5, 100, 1, 1, null, null, []);
  assert.equal(heli.hp, hp, 'a blast on the ground misses it');
  const ev = steps(m, 4);
  assert.ok(!ev.some((e) => e.type === 'shot' && e.id === beetle.id && e.target === heli.id), 'the Beetle never aims at it');
  const hits = ev.filter((e) => e.type === 'shot' && e.id === jackal.id);
  assert.ok(hits.length > 0, 'the Jackal fires at it');
  assert.ok(hits.every((e) => e.to.y > 5 || e.to.y < heli.y), 'aimed at its height (or a miss on the ground)');
});

test('at a base it stands off from the nearest part: over the flank from the hall there, not from the HQ behind it (#385)', () => {
  const { m, heli, hq: [, hq] } = scene(), hall = giveExtension(m, 1, { kind: 'extTracked' }), at = beside(hq, 0, 90);
  m.structures = m.structures.filter((s) => s === hq || s === hall || s.side === 0); // nothing else that shoots at it
  Object.assign(heli, { x: at.x, z: at.z, prevX: at.x, prevZ: at.z, mode: 'air', hp: 1e6 });
  heli.y = heli.prevY = sampleHeight(level, at.x, at.z) + RULES.dragonfly.flyHeight;
  hq.seen[0] = hall.seen[0] = true;
  assert.ok(orderAttack(m, 0, [heli.id], hall.id).ok);
  const hits = until(m, () => hq.hp < structureMaxHp(hq) - 1, 20).filter((e) => e.type === 'hit');
  steps(m, 6); // it fires on its way in: measure where it comes to a stand
  const off = hqGap(hall, heli.x, heli.z), R = RULES.dragonfly;
  assert.ok(off <= R.range && off > R.range * R.hoverShare - 2, `${off.toFixed(1)} m from the hall: its range is ${R.range}, it hovers at ${R.range * R.hoverShare}`);
  assert.ok(hits.every((e) => e.id === hq.id && hqGap(hall, e.x, e.z) < 1), 'its rockets strike the hall and the HQ loses the health');
});

test('two helicopters keep clear of each other', () => {
  const { m, heli, airbases } = scene();
  orderBuyAir(m, 0, airbases[1].id);
  steps(m, RULES.buildTime.dragonfly + 0.1);
  const two = m.tanks.filter((t) => t.kind === 'dragonfly');
  assert.equal(two.length, 2);
  orderMove(m, 0, two.map((t) => t.id), 200, 150);
  let least = Infinity;
  for (let i = 0; i < 25 / SIM_DT; i++) { stepMatch(m); drainEvents(m); if (two.every(airborne)) least = Math.min(least, Math.hypot(two[0].x - two[1].x, two[0].z - two[1].z)); }
  assert.ok(least > RULES.dragonfly.separation * 0.6, `closest ${least.toFixed(1)} m`);
  assert.equal(orderHome(m, 0, [heli.id]).ok, true);
});

test('deterministic: the same orders give the same flight, fight and fuel', () => {
  const run = () => {
    const { m, heli } = scene({ quiet: false });
    const b1 = baseOf(level, 1);
    orderMove(m, 0, [heli.id], b1.x - 60, b1.z);
    const out = [];
    for (let i = 0; i < 40 / SIM_DT; i++) {
      stepMatch(m); drainEvents(m);
      if (i % 30 === 0) out.push(m.tanks.map((t) => `${t.id}:${t.x.toFixed(4)},${t.z.toFixed(4)},${t.hp.toFixed(3)},${t.fuel?.toFixed(4) ?? ''}`).join(' '));
    }
    return out.join('\n');
  };
  assert.equal(run(), run());
});
