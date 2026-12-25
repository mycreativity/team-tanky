// Issue #262: the Viper (unit id atgm, src/sim/atgm.js; wiki Spec-2026-12-17-viper-and-kestrel-design): it sets up when it stands, fires only set
// up, hides while set up, picks heavy then medium armour by itself, its missile misses when it dies, a move waits for its missile, and the missile
// row of the damage table touches no other unit.
import './helpers/old_opening.js';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES, damageFactor, sizeOf, stealthOfUnit, topSpeedOf } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS, WEAPONS, isAmbush, weaponOf } from '../src/sim/kinds.js';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack, matchBusy, hitChance, effectiveRange } from '../src/sim/combat.js';
import { seesTank, eventVisibleTo } from '../src/sim/vision.js';
import { encodeSnap, decodeTank } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf, giveBuilding } from './helpers/hq.js';
import { hiddenTag, revealedBy } from '../src/ui/health_bars.js';
import { TAG_TEXT } from '../src/ui/mule_ui.js';
import { rangeOf } from '../src/sim/radar.js';
import { AMBUSH, RESEND, TRIES, createViperBrain, viperBuy, viperSaw, viperStep } from '../src/sim/bot_viper.js';

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }); // flat: only distance counts
const nav = buildNavGrid(level);

/** A match with a Viper of side 0 at (100, 100) and the given enemies [{kind, x, z}] of side 1; the HQs far away. */
function field(enemies = [], viper = { x: 100, z: 100 }, on = { level, nav }) {
  const m = hqMatch(on.level, on.nav, { mode: 'sandbox', seed: 5, scrap: false });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  let id = 500;
  const v = createTank({ id: id++, side: 0, kind: 'atgm', x: viper.x, z: viper.z });
  m.tanks = [v, ...enemies.map((e) => createTank({ id: id++, side: 1, kind: e.kind, x: e.x, z: e.z, heading: Math.PI }))];
  return { m, v, foes: m.tanks.slice(1) };
}
const run = (m, s, until = () => false) => { for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(m); if (until()) return true; } return false; };
/** Somebody of its side sees all round for the length of test `t`: a gun fires only at what its side sees (#501). */
const spotter = (t) => { const v = RULES.vision.atgm; RULES.vision.atgm = 200; t.after(() => { RULES.vision.atgm = v; }); };
const shots = (m, id) => m.events.filter((e) => e.type === 'shot' && e.id === id);

test('the Viper is a tracked-extension unit (#327) with its own missile row and the numbers of the design page', () => {
  assert.equal(KINDS.atgm.buyAt, 'extTracked'); assert.equal(KINDS.atgm.needLevel, undefined); assert.equal(KINDS.atgm.armour, 'light');
  assert.ok(isAmbush('atgm') && !UNIT_KINDS.filter((k) => k !== 'atgm').some(isAmbush));
  const r = RULES.atgm;
  assert.deepEqual([RULES.cost.atgm, RULES.buildTime.atgm, r.hp, r.speedFactor, RULES.vision.atgm, r.range, r.damage, r.reload, r.shellSpeed, r.setupTime, r.hiddenStealth, r.revealTime],
    [120000, 5, 60, 1.1, 50, 70, 100, 10, 45, 5, 0.35, 4]);
  assert.deepEqual(RULES.damageTable.missile, { light: 0.4, medium: 0.5, heavy: 1, building: 0.3 });
  assert.ok(WEAPONS.includes('missile'));
  for (const k of UNIT_KINDS) if (k !== 'atgm') assert.notEqual(weaponOf(k), 'missile', `${k} does not fire missiles`);
  assert.equal(damageFactor('missile', 'heavy') * r.damage, 100, 'a Bison takes 100'); assert.equal(damageFactor('missile', 'medium') * r.damage, 50, 'a Jackal 50');
});

test('standing, it sets up in setupTime s and fires only then; a Bison in range is shot at once it is set up', () => {
  const { m, v, foes } = field([{ kind: 'heavy', x: 160, z: 100 }]);
  foes[0].reload = 1e9; // the Bison holds its fire: this test is about the Viper
  run(m, RULES.atgm.setupTime - 0.5);
  assert.equal(v.deploy, 1); assert.ok(v.unfold > 0.85 && v.unfold < 1, `unfold ${v.unfold}`);
  assert.equal(shots(m, v.id).length, 0, 'no shot while setting up');
  run(m, 1);
  assert.equal(v.deploy, 2); assert.equal(v.unfold, 1);
  assert.equal(shots(m, v.id).length, 1, 'one missile once set up');
  const s = m.shells.find((k) => k.shooter === v.id);
  assert.ok(s.missile && s.wire && s.arc > 0, 'a missile on a wire, on a low arc (a Mantis may stop it)');
  assert.equal(v.wire, s.id);
  assert.ok(s.flight > 1 && s.flight < 1.7, `in the air ${s.flight} s (60 m at 45 m/s)`);
  const hp = foes[0].hp;
  run(m, 1.6);
  if (s.hit) assert.equal(hp - foes[0].hp, 100, 'a hit takes 100 off a Bison');
  assert.equal(v.wire, null);
});

test('by itself it fires at heavy, then medium armour; never at a light unit or a building unless ordered', () => {
  const { m, v, foes } = field([{ kind: 'buggy', x: 130, z: 100 }, { kind: 'light', x: 150, z: 108 }, { kind: 'heavy', x: 165, z: 96 }]);
  for (const f of foes) f.reload = 1e9;
  run(m, RULES.atgm.setupTime + 0.5);
  assert.equal(shots(m, v.id)[0]?.target, foes[2].id, 'the Bison first, though the Hare and the Jackal are nearer');
  const lone = field([{ kind: 'buggy', x: 130, z: 100 }]);
  lone.foes[0].reload = 1e9;
  run(lone.m, RULES.atgm.setupTime + RULES.atgm.reload + 1);
  assert.equal(shots(lone.m, lone.v.id).length, 0, 'a lone Hare does not give it away');
  assert.equal(lone.v.pick, null, 'and it does not chase it');
  assert.equal(orderAttack(lone.m, 0, [lone.v.id], lone.foes[0].id).ok, true);
  run(lone.m, 1);
  assert.equal(shots(lone.m, lone.v.id).length, 1, 'ordered, it fires at the Hare');
});

test('set up it is hidden: an enemy sees it only within hiddenStealth of its vision, and for revealTime s after a shot', (t) => {
  spotter(t);
  const R = RULES.vision.buggy, near = 0.9 * RULES.atgm.hiddenStealth * R, far = 0.5 * R;
  for (const [d, seen] of [[far, false], [near, true]]) {
    const { m, v } = field([{ kind: 'buggy', x: 100 + d, z: 100 }]);
    m.tanks[1].reload = 1e9;
    assert.equal(seesTank(m, 1, v), true, `driving or setting up it is seen at ${d} m`);
    run(m, RULES.atgm.setupTime + 0.2);
    assert.equal(v.deploy, 2);
    assert.equal(stealthOfUnit(v), RULES.atgm.hiddenStealth);
    Object.assign(m.tanks[1], { x: 100 + d, z: 100, path: null, pick: null, speed: 0 }); // (the Hare went for it while it was still seen)
    assert.equal(seesTank(m, 1, v), seen, `set up, at ${d} m: ${seen ? 'seen' : 'hidden'}`);
    if (!seen) { // nor sent to the enemy's page
      const snap = encodeSnap(m, [], 0, 1);
      assert.ok(!snap.tanks.some((a) => decodeTank(a).id === v.id), 'not on the enemy\'s wire');
    }
  }
  const { m, v, foes } = field([{ kind: 'buggy', x: 100, z: 100 + far }, { kind: 'heavy', x: 165, z: 100 }]);
  for (const f of foes) { f.reload = 1e9; f.skipPick[v.id] = Infinity; } // they hold still: only what they see counts
  run(m, RULES.atgm.setupTime + 0.2, () => shots(m, v.id).length > 0);
  Object.assign(foes[0], { x: 100, z: 100 + far, path: null, pick: null, speed: 0 });
  assert.equal(seesTank(m, 1, v), true, 'a shot reveals it');
  run(m, RULES.atgm.revealTime + 0.2);
  assert.equal(seesTank(m, 1, v), false, `hidden again ${RULES.atgm.revealTime} s later`);
});

test('a move folds it first (foldTime s), waits while its missile flies, and it drives once folded', (t) => {
  spotter(t);
  const { m, v, foes } = field([{ kind: 'heavy', x: 168, z: 100 }]);
  foes[0].reload = 1e9;
  run(m, RULES.atgm.setupTime + 1, () => shots(m, v.id).length > 0);
  assert.ok(v.wire !== null, 'a missile in the air');
  orderMove(m, 0, [v.id], 60, 140);
  stepMatch(m);
  assert.equal(v.deploy, 2, 'still set up: the move waits for the missile'); assert.equal(v.speed, 0);
  run(m, 2, () => v.wire === null);
  stepMatch(m);
  assert.equal(v.deploy, 3, 'folding once the missile has landed');
  const x = v.x, z = v.z;
  run(m, RULES.atgm.foldTime - 0.2);
  assert.equal(Math.hypot(v.x - x, v.z - z), 0, 'it does not drive while folding');
  run(m, 2);
  assert.equal(v.deploy, 0); assert.ok(Math.hypot(v.x - x, v.z - z) > 1, 'it drives once folded');
});

test('the wire: a missile in the air misses when its Viper is destroyed, and falls where it was', (t) => {
  spotter(t);
  const { m, v, foes } = field([{ kind: 'heavy', x: 168, z: 100 }]);
  foes[0].reload = 1e9;
  run(m, RULES.atgm.setupTime + 1, () => shots(m, v.id).length > 0);
  const s = m.shells.find((k) => k.shooter === v.id), hp = foes[0].hp;
  s.hit = true; // whatever it drew
  v.hp = 0.5; // the next hit kills it
  m.shells.push({ id: m.nextId++, from: { x: 100, y: 3, z: 100 }, to: { x: 100, y: 2.8, z: 100 }, t0: m.time, flight: SIM_DT, hit: true, shooter: foes[0].id, target: v.id, damage: 50, crater: 1, arc: 0, splash: 0, splashShare: 0, buildingShare: 1, weapon: 'ap', friendly: 0, side: 1 });
  run(m, 0.2);
  assert.ok(!m.tanks.some((t) => t.id === v.id), 'the Viper is destroyed');
  assert.equal(s.hit, false); assert.ok(s.cut);
  run(m, 2);
  assert.equal(foes[0].hp, hp, 'the Bison takes nothing');
  assert.ok(m.events.some((e) => e.type === 'miss' && e.shell === s.id));
});

test('the match sleeps with a Viper set up and nothing to fire at; it is busy while it sets up', () => {
  const { m, v } = field([]);
  m.mode = 'sandbox';
  stepMatch(m);
  assert.equal(matchBusy(m), true, 'setting up');
  run(m, RULES.atgm.setupTime + 0.5);
  assert.equal(v.deploy, 2);
  assert.equal(matchBusy(m), false, 'set up, still');
});

test('the same seed gives the same fight', () => {
  const fight = () => {
    const { m } = field([{ kind: 'heavy', x: 165, z: 100 }, { kind: 'heavy', x: 160, z: 110 }]);
    run(m, 40);
    return JSON.stringify(m.tanks.map((t) => [t.id, t.hp, t.x, t.z]));
  };
  assert.equal(fight(), fight());
});

test('the computer buys two Vipers after it has seen two Bisons, sends each once to its ambush and its Hares after an enemy Viper', () => {
  const fresh = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }); // the earlier fights left craters in the shared one
  const { m } = field([], undefined, { level: fresh, nav: buildNavGrid(fresh) });
  const s = createViperBrain();
  assert.equal(viperBuy(s, m, 0, 1e7), null, 'nothing seen: no Viper');
  viperSaw(s, [{ id: 1, kind: 'heavy', x: 0, z: 0 }, { id: 1, kind: 'heavy', x: 5, z: 0 }]);
  assert.equal(viperBuy(s, m, 0, 1e7), null, 'one Bison seen twice is one');
  viperSaw(s, [{ id: 2, kind: 'heavy', x: 0, z: 0 }]);
  assert.equal(viperBuy(s, m, 0, 1e7), null, 'no extension yet');
  giveBuilding(m, 0, 'extWheeled', 40, 170);
  assert.equal(viperBuy(s, m, 0, 1e7), null, 'the wheeled extension does not make it (#327)');
  giveBuilding(m, 0, 'extTracked', 40, 190);
  assert.equal(m.tanks[0].path, null, 'the extension stands clear of the Viper');
  assert.deepEqual(viperBuy(s, m, 0, 1e7), { type: 'buy', kind: 'atgm', why: 'viper' });
  assert.equal(viperBuy(s, m, 0, RULES.cost.atgm - 1), null, 'not the money');
  m.tanks.push(createTank({ id: 600, side: 0, kind: 'atgm', x: 100, z: 120 }));
  assert.equal(viperBuy(s, m, 0, 1e7), null, 'two owned: no more');
  // The ambush: 50 and 65 m ahead of the muster point, either side of the axis; one order each, then left alone.
  const geo = { site: { x: 100, z: 100 }, ux: 1, uz: 0, nx: 0, nz: 1 };
  const usable = (match, t, p) => ({ x: p.x, z: p.z });
  const mine = m.tanks.filter((t) => t.side === 0);
  let orders = [];
  viperStep(s, m, { geo, mine, seenNow: [], used: new Set(), usable, orders, max: 3 });
  assert.deepEqual(orders.map((o) => [o.ids[0], o.x, o.z]), [[500, 100 + AMBUSH[0], 109], [600, 100 + AMBUSH[1], 91]]);
  orders = [];
  viperStep(s, m, { geo, mine, seenNow: [], used: new Set(), usable, orders, max: 3 });
  assert.equal(orders.length, 0, 'sent once, then left to drive');
  // One that stopped short (no route, not at its spot) is sent again RESEND s after its order, at most TRIES orders in all.
  const t0 = m.time;
  const again = (dt) => { m.time = t0 + dt; orders = []; viperStep(s, m, { geo, mine, seenNow: [], used: new Set(), usable, orders, max: 3 }); return orders.map((o) => o.ids[0]); };
  assert.deepEqual(again(RESEND - 0.5), [], 'not yet');
  assert.deepEqual(again(RESEND), [500, 600], 'again');
  mine[1].x = 100 + AMBUSH[1]; mine[1].z = 91; // the second got there
  assert.deepEqual(again(2 * RESEND), [500], 'only the one still short');
  assert.deepEqual(again(3 * RESEND), [], `no more than ${TRIES} orders to one spot`);
  mine[1].x = 100; mine[1].z = 120; m.time = t0;
  // The first dies; its replacement takes the first's spot, not the second's.
  const next = createTank({ id: 602, side: 0, kind: 'atgm', x: 100, z: 100 });
  orders = [];
  viperStep(s, m, { geo, mine: [mine[1], next], seenNow: [], used: new Set(), usable, orders, max: 3 });
  assert.deepEqual(orders.map((o) => [o.ids[0], o.x, o.z]), [[602, 100 + AMBUSH[0], 109]]);
  const hare = createTank({ id: 601, side: 0, kind: 'buggy', x: 150, z: 100 });
  orders = [];
  viperStep(s, m, { geo, mine: [mine[1], next, hare], seenNow: [{ id: 900, kind: 'atgm', x: 200, z: 100 }], used: new Set(), usable, orders, max: 3 });
  assert.deepEqual(orders, [{ type: 'attack', ids: [601], target: 900, why: 'viper-hunt' }]);
});

test('its own side sees a small "Hidden" sign over a set-up Viper; the enemy never does, nor over a Viper that drives', () => {
  const v = { kind: 'atgm', side: 0, hp: 60, deploy: 2 };
  assert.equal(hiddenTag(v, 0), 'hidden');
  assert.equal(TAG_TEXT.hidden, 'Hidden');
  assert.equal(hiddenTag(v, 1), null);
  assert.equal(hiddenTag({ ...v, deploy: 1 }, 0), null);
  assert.equal(hiddenTag({ ...v, kind: 'artillery' }, 0), null, 'the Scorpion deploys too but is not hidden');
  assert.equal(hiddenTag({ ...v, hp: 0 }, 0), null);
  assert.equal(hiddenTag(v, 0, true), null, 'not while a shot reveals it');
  assert.equal(revealedBy(v, 10, 10 + RULES.atgm.revealTime - 0.1), true, 'online: from its last shot event');
  assert.equal(revealedBy(v, 10, 10 + RULES.atgm.revealTime), false);
  assert.equal(revealedBy(v, undefined, 10), false, 'no shot yet');
});

test('the fog: the enemy hears of a set-up Viper\'s death only where it would have seen it (the event keeps no stealth on the wire)', () => {
  const far = 0.5 * RULES.vision.buggy, near = 0.9 * RULES.atgm.hiddenStealth * RULES.vision.buggy;
  for (const [d, told] of [[far, false], [near, true]]) {
    const { m, v } = field([{ kind: 'buggy', x: 100 + d, z: 100 }]);
    m.tanks[1].reload = 1e9; m.tanks[1].skipPick[v.id] = Infinity;
    run(m, RULES.atgm.setupTime + 0.2);
    Object.assign(m.tanks[1], { x: 100 + d, z: 100, path: null, pick: null, speed: 0 });
    assert.equal(v.deploy, 2);
    v.hp = 0.5; // a shell the enemy's Hare did not fire kills it
    m.shells.push({ id: m.nextId++, from: { x: 100, y: 3, z: 100 }, to: { x: 100, y: 2.8, z: 100 }, t0: m.time, flight: SIM_DT, hit: true, shooter: -1, target: v.id, damage: 50, crater: 0, arc: 0, splash: 0, splashShare: 0, buildingShare: 1, weapon: 'ap', friendly: 0, side: 1 });
    m.events.length = 0;
    run(m, 0.2, () => m.events.some((k) => k.type === 'destroyed'));
    const e = m.events.find((k) => k.type === 'destroyed' && k.id === v.id);
    assert.ok(e, 'it is destroyed');
    assert.equal(eventVisibleTo(m, 1, e), told, `a Hare ${d} m off ${told ? 'is told' : 'hears nothing'}`);
    assert.equal(eventVisibleTo(m, 0, e), true, 'its own side always');
    assert.ok(!('stealth' in JSON.parse(JSON.stringify(e))), 'the stealth is not sent');
  }
});

test('a deployed Mantis stops a missile in the air for 1 s or longer (from beyond about 45 m), not a shorter one; a Viper\'s missile ranks after a Scorpion rocket', async (t) => {
  spotter(t);
  const { interceptable, priorityOf, MISSILE_FLIGHT } = await import('../src/sim/airdefence.js');
  assert.equal(MISSILE_FLIGHT, 1);
  assert.ok(priorityOf({ arty: true }) > priorityOf({ missile: true }) && priorityOf({ missile: true }) > priorityOf({}) && priorityOf({}) > priorityOf({ lob: true }));
  for (const [d, stopped] of [[68, true], [30, false]]) {
    const { m, v, foes } = field([{ kind: 'heavy', x: 100 + d, z: 100 }, { kind: 'airdefence', x: 100 + d + 8, z: 106 }]);
    const [bison, mantis] = foes;
    bison.reload = 1e9; bison.skipPick[v.id] = Infinity;
    Object.assign(mantis, { deploy: 2, unfold: 1 }); // set up beside the Bison
    run(m, RULES.atgm.setupTime + 1, () => shots(m, v.id).length > 0);
    const s = m.shells.find((k) => k.shooter === v.id);
    assert.ok(s, `a missile at ${d} m`);
    assert.equal(interceptable(s), s.flight >= 1, `${d} m: ${s.flight.toFixed(2)} s in the air`);
    run(m, s.flight + 0.5);
    const tried = m.events.some((e) => e.type === 'intercept' && e.shell === s.id);
    assert.equal(tried, stopped, `${d} m: the Mantis ${stopped ? 'fires at it' : 'lets it be'}`);
  }
});

// Issue #341: a minimum range, a flight shape that depends on the distance, and a missile that a fast target dodges.
test('#341 it holds its fire at a target inside minRange, by itself and on an order; just beyond it fires', () => {
  const min = RULES.atgm.minRange;
  assert.equal(min, 15);
  const near = field([{ kind: 'heavy', x: 100 + min - 3, z: 100 }, { kind: 'light', x: 100, z: 100 + min - 3 }]);
  near.foes.forEach((f) => { f.reload = 1e9; });
  run(near.m, RULES.atgm.setupTime + 3);
  assert.equal(near.v.deploy, 2);
  assert.equal(shots(near.m, near.v.id).length, 0, 'a Bison inside minRange is not shot at by itself');
  assert.equal(orderAttack(near.m, 0, [near.v.id], near.foes[1].id).ok, true);
  run(near.m, 4);
  assert.equal(shots(near.m, near.v.id).length, 0, 'nor a Hare on an attack order');
  const far = field([{ kind: 'heavy', x: 100 + min + 3, z: 100 }, { kind: 'light', x: 100, z: 100 + min + 3 }]);
  far.foes.forEach((f) => { f.reload = 1e9; });
  run(far.m, RULES.atgm.setupTime + 2);
  assert.equal(shots(far.m, far.v.id).length, 1, 'a Bison just beyond minRange is');
  const hare = field([{ kind: 'light', x: 100, z: 100 + min + 3 }]);
  hare.foes[0].reload = 1e9;
  orderAttack(hare.m, 0, [hare.v.id], hare.foes[0].id);
  run(hare.m, RULES.atgm.setupTime + 3);
  assert.equal(shots(hare.m, hare.v.id).length, 1, 'and a Hare on an order');
});

test('#341 the missile flies straight at minRange and peaks at arc x distance at full range, a share of that between', (t) => {
  spotter(t);
  const r = RULES.atgm, mid = (r.minRange + r.range) / 2;
  const fire = (d) => { // the missile of a set-up Viper at a Bison exactly d m from its centre (a miss lands off the target, so only the arc is checked, never its end)
    const { m, v } = field([{ kind: 'heavy', x: 100 + d, z: 100 }]);
    m.tanks[1].reload = 1e9;
    let sh = null;
    run(m, r.setupTime + 3, () => (sh = m.shells.find((k) => k.shooter === v.id) ?? null) !== null);
    return sh && { arc: sh.arc, flat: Math.hypot(sh.to.x - sh.from.x, sh.to.z - sh.from.z) };
  };
  const exact = fire(r.minRange), quarter = fire(r.minRange + (r.range - r.minRange) / 4), half = fire(mid), full = fire(r.range);
  for (const s of [exact, quarter, half, full]) assert.ok(s, 'a missile at each distance');
  assert.equal(exact.arc, 0, 'a target at exactly minRange: straight');
  assert.ok(Math.abs(quarter.arc - r.arc * quarter.flat * 0.25) < 1e-9, `a quarter of the way: ${quarter.arc}`);
  assert.ok(Math.abs(half.arc - r.arc * half.flat * 0.5) < 1e-9, `halfway: ${half.arc}`);
  assert.ok(Math.abs(full.arc - r.arc * full.flat) < 1e-9, `at exactly range: arc x distance: ${full.arc}`);
  assert.ok(full.arc > 5 && full.arc < 6, `about 5.6 m high at 70 m: ${full.arc}`);
});

test('#341 matchBusy: a set-up Viper with an enemy inside minRange is not busy, one beyond it is', () => {
  const inside = field([{ kind: 'airdefence', x: 100 + RULES.atgm.minRange - 3, z: 100 }]), beyond = field([{ kind: 'airdefence', x: 100 + RULES.atgm.minRange + 3, z: 100 }]);
  for (const f of [inside, beyond]) { f.v.deploy = 2; f.v.unfold = 1; } // the enemy has no gun: only the Viper's own reach counts
  assert.equal(matchBusy(inside.m), false);
  assert.equal(matchBusy(beyond.m), true);
});

test('#341 a published rules diff: atgm.minRange at or above range is refused, a valid minRange and dodge apply', async () => {
  const { checkDiff, applyDiff } = await import('../src/sim/rules_diff.js');
  const defaults = structuredClone(RULES);
  assert.ok(checkDiff({ atgm: { minRange: 70 } }, defaults).problems.length > 0, 'minRange = range');
  assert.ok(checkDiff({ atgm: { minRange: 90 } }, defaults).problems.length > 0, 'minRange > range');
  assert.ok(checkDiff({ atgm: { range: 10 } }, defaults).problems.length > 0, 'range lowered under minRange');
  const ok = checkDiff({ atgm: { minRange: 20, dodge: 0.5 } }, defaults);
  assert.deepEqual(ok.problems, []);
  const copy = structuredClone(defaults);
  assert.equal(applyDiff(copy, defaults, ok.diff), 2);
  assert.deepEqual([copy.atgm.minRange, copy.atgm.dodge], [20, 0.5]);
});

test('#341 speed spoils the missile by its own dodge; other weapons keep movingDodge', () => {
  const { m, v, foes } = field([{ kind: 'light', x: 140, z: 100 }, { kind: 'light', x: 140, z: 100 }]);
  const [stand, fast] = foes;
  fast.speed = RULES.dodgeSpeed * 1.3; // top speed: past dodgeSpeed the share clamps at 1
  const p0 = hitChance(m, v, stand), p1 = hitChance(m, v, fast);
  const base = RULES.atgm.accuracy - RULES.atgm.accuracyFalloff * 40 / effectiveRange(m, v, stand);
  assert.ok(Math.abs(p0 - base * sizeOf('light')) < 1e-9, `standing ${p0}`);
  assert.ok(Math.abs(p1 - p0 * (1 - RULES.atgm.dodge)) < 1e-9, `fast ${p1}`);
  const lynx = createTank({ id: 900, side: 0, kind: 'light', x: 100, z: 100 });
  assert.ok(Math.abs(hitChance(m, lynx, fast) / hitChance(m, lynx, stand) - (1 - RULES.movingDodge)) < 1e-9, 'a Hare\'s gun still uses movingDodge');
});

test('#387 a guided missile hits most of the time, also a target at full speed; a Hare gets away from about half of them', () => {
  const at = (kind, moving) => {
    const { m, v, foes } = field([{ kind, x: 150, z: 100 }]);
    if (moving) foes[0].speed = topSpeedOf(kind);
    return hitChance(m, v, foes[0]);
  };
  const p = Object.fromEntries(['heavy', 'breaker', 'howitzer', 'laser', 'lynx', 'light', 'buggy'].map((k) => [k, at(k, true)]));
  assert.ok(p.heavy >= 0.85 && p.breaker >= 0.85, `heavy armour, what it is for: Bison ${p.heavy}, Rhino ${p.breaker}`);
  for (const k of ['howitzer', 'laser', 'lynx', 'light']) assert.ok(p[k] >= 0.6 && p[k] < at(k, false), `${k}: ${p[k]}, less than standing still`);
  assert.ok(p.buggy > 0.4 && p.buggy < 0.55, `the Hare: ${p.buggy}`);
  assert.ok(RULES.atgm.dodge < RULES.movingDodge, 'speed helps less against a missile that follows than against a shell');
});

// ---- With an Owl (issue #390, #401; src/sim/radar.js rangeOf)

/** Forty seconds of three Vipers and their escort against tanks on a level with heights; every shot in it. */
function viperFight() {
  const on = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) + 4 * Math.sin(x / 25) ** 2 }), m = hqMatch(on, buildNavGrid(on), { mode: 'sandbox', seed: 11 });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const units = [['atgm', 0, 100, 90], ['atgm', 0, 92, 110], ['atgm', 0, 104, 130], ['light', 0, 118, 100], ['airdefence', 1, 190, 110], ['heavy', 1, 188, 90], ['heavy', 1, 180, 120], ['light', 1, 175, 105], ['buggy', 1, 170, 130], ['atgm', 1, 195, 135]];
  m.tanks = units.map(([kind, side, x, z], i) => createTank({ id: 500 + i, side, kind, x, z, heading: side ? Math.PI : 0 })); m.nextId = 900;
  m.events.length = 0;
  orderMove(m, 1, [505, 506], 130, 105); run(m, 12); orderAttack(m, 0, [500, 501], 507); run(m, 28);
  const fired = m.events.filter((e) => e.type === 'shot' && !e.aa);
  return { n: fired.length, missiles: fired.filter((e) => [500, 501, 502, 509].includes(e.id)).length, digest: createHash('sha256').update(JSON.stringify(fired, (_, x) => (typeof x === 'number' ? Number(x.toFixed(4)) : x))).digest('hex').slice(0, 16) }; // to a tenth of a millimetre: the last digits differ between ARM and x86 (CI)
}

test('without an Owl a Viper fires as it did before there was one: the same shots in a whole fight', () => {
  assert.deepEqual(viperFight(), { n: 42, missiles: 8, digest: 'f46ada10d96ee5d1' }); // recorded with the balance of #501; a change of the balance numbers changes it: record it again
});

/** A set-up Viper at (100, 100), a Bison 85 m off, an Owl of its side at `owl` (null: none) and, when `seen`, a Mantis beside the Bison that sees it. */
function reach85({ owl = { x: 100, z: 110 }, seen = true, foe = 'heavy', at = 185 } = {}) {
  const { m, v, foes } = field([{ kind: foe, x: at, z: 100 }]);
  v.deploy = 2; v.unfold = 1; foes[0].reload = 1e9;
  const add = (kind, x, z) => { const t = createTank({ id: 600 + m.tanks.length, side: 0, kind, x, z }); m.tanks.push(t); return t; };
  const o = owl && add('radar', owl.x, owl.z); if (o) { o.deploy = 2; o.unfold = 1; }
  if (seen) add('airdefence', at, 130);
  return { m, v, foe: foes[0], owl: o };
}
const firesAt = ({ m, v }, s = 2) => { m.events.length = 0; run(m, s); return shots(m, v.id).map((e) => e.target); };

test('with a working Owl a set-up Viper fires at 85 m by itself, at what its side sees inside the Owl\'s own circle', () => {
  const a = reach85(); assert.equal(rangeOf(a.m, a.v, a.foe), 100); assert.deepEqual(firesAt(a), [a.foe.id]);
  const hidden = reach85({ seen: false }); assert.equal(rangeOf(hidden.m, hidden.v, hidden.foe), 70); assert.deepEqual(firesAt(hidden), [], 'its side does not see it, though the Viper has a clear line');
  const out = reach85({ owl: { x: 60, z: 100 } }); assert.deepEqual(firesAt(out), [], 'outside the Owl\'s own circle (the Viper\'s own small radar does not count)');
  const far = reach85({ at: 202 }); assert.deepEqual(firesAt(far), [], '102 m');
  const none = reach85({ owl: null }); assert.deepEqual(firesAt(none), []);
  const near = reach85({ at: 165, seen: false }); assert.deepEqual(firesAt(near), [], 'nor at 65 m, inside its own reach: a clear line is not enough (#501)');
  const spotted = reach85({ at: 165, owl: null }); assert.deepEqual(firesAt(spotted), [spotted.foe.id], '65 m, seen by the Mantis');
});

test('not once the Owl folds or dies, nor while the Viper itself is not set up; an ordered target and a building at 85 m too', () => {
  const folds = reach85(); orderMove(folds.m, 0, [folds.owl.id], 100, 140); assert.deepEqual(firesAt(folds), []);
  const dies = reach85(); dies.owl.hp = 0; assert.deepEqual(firesAt(dies), []);
  const up = reach85(); up.v.deploy = 1; assert.equal(rangeOf(up.m, up.v, up.foe), 70);
  const hare = reach85({ foe: 'buggy' }); assert.deepEqual(firesAt(hare), [], 'by itself still no light unit');
  assert.ok(orderAttack(hare.m, 0, [hare.v.id], hare.foe.id).ok); assert.deepEqual(firesAt(hare), [hare.foe.id]); assert.equal(hare.v.x, 100, 'it need not drive closer');
  const b = reach85({ foe: 'buggy', at: 150 }), t = giveBuilding(b.m, 1, 'gunTurret', 186, 100); t.seen[0] = true; b.foe.hp = 0;
  assert.ok(orderAttack(b.m, 0, [b.v.id], t.id).ok); assert.deepEqual(firesAt(b), [t.id]);
});

test('an Owl makes no shot more accurate: the chance falls on from 70 to 100 m as it does up to 70', () => {
  const p = (d, owl) => { const { m, v, foe } = reach85({ owl, at: 100 + d }); return hitChance(m, v, foe); };
  const o = { x: 100, z: 110 };
  assert.equal(p(60, o), p(60, null));
  assert.ok(Math.abs((p(70, o) - p(80, o)) - (p(60, o) - p(70, o))) < 1e-9 && p(80, o) > p(99, o));
});

test('a page may sleep while a Viper has nothing in reach, not while an Owl gives it the reach (matchBusy)', () => {
  const none = reach85({ owl: null }); for (const t of none.m.tanks) if (t.kind === 'airdefence') t.turret = t.heading + Math.PI;
  assert.equal(effectiveRange(none.m, none.v, none.foe), 70);
  const a = reach85(); assert.equal(effectiveRange(a.m, a.v, a.foe), 100); assert.ok(matchBusy(a.m));
});
