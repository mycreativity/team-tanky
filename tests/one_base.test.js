// Issue #385: the base is one whole. The HQ and its two halls (extWheeled, extTracked) are one target with one health, the HQ's: nobody aims at a hall by
// itself, a hit on one is a hit on the HQ, distance and sight count to the nearest part, and the halls blow up with the HQ, by the rules' own clock.
// `watch` looks after every step whether anything in the match or its events names a hall as a target.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES, damageFactor } from '../src/sim/rules.js';
import { UNIT_KINDS, isAmbush, isIndirect, weaponOf } from '../src/sim/kinds.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { blast, fireShell, hasGun, orderAttack } from '../src/sim/combat.js';
import { autoAim } from '../src/sim/artillery.js';
import { orderDrone } from '../src/sim/uav.js';
import { orderLaunch } from '../src/sim/bomber.js';
import { hqGap, targetOf } from '../src/sim/hq.js';
import { AFTERMATH, stepAftermath } from '../src/sim/aftermath.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { EXTENSIONS, HALLS_FALL, damageStructure, extensionSpot, isBuildingId, isExtension, orderBuild, structureMaxHp } from '../src/sim/structures.js';
import { decodeStructure, encodeFull } from '../src/net/protocol.js';
import { BIG_AT } from '../src/render/hq_climax.js';
import { numbersOf } from '../server/journey/manager.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { REAL_HQ_POWER, beside, giveBuilding, hqMatch, hqOf, killHq } from './helpers/hq.js';
import { giveExtension } from './helpers/workshop.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const level = fixtureLevel({ rise: false, pocket: false, shape: (x, z, h) => Math.max(h, 1.5) }); // flat: only distance counts
const HQ_HP = () => RULES.structure.hq.hp;
const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, `${what}: ${a}, expected ${b} +- ${d}`);

/** A match with side 1's base (its HQ and `halls`, finished) on open ground and nothing else. */
function setup({ mode = 'sandbox', seed = 1, halls = EXTENSIONS } = {}) {
  const m = hqMatch(level, buildNavGrid(level), { mode, seed });
  m.tanks = [];
  const hq = hqOf(m, 1), hall = {};
  for (const kind of halls) hall[kind] = giveExtension(m, 1, { kind });
  drainEvents(m);
  return { m, hq, hall, watched: watch(m) };
}
/** A unit of `side` that nothing kills, at `ahead`, `across` metres in base `hq`'s own frame (across > 0: the tracked hall's side), looking at the base. */
function unit(m, side, kind, hq, ahead, across, more = {}) {
  const p = beside(hq, ahead, across), t = createTank({ id: m.nextId++, side, kind, x: p.x, z: p.z, heading: Math.atan2(hq.z - p.z, hq.x - p.x) });
  Object.assign(t, { hp: 1e6 }, more);
  m.tanks.push(t);
  return t;
}
/** (x, z) in the frame of building `b`: `u` along its front, `v` to its right. */
const local = (b, x, z) => { const c = Math.cos(b.heading), n = Math.sin(b.heading); return { u: (x - b.x) * c + (z - b.z) * n, v: -(x - b.x) * n + (z - b.z) * c }; };

/**
 * What must hold after every step: {check(events)} throws when anything names a hall where a target, a shooter or a victim stands (its own 'placed', 'finished' and
 * 'destroyed' may), when a hall is a ruin while its HQ stands, or when what stands of one goes down.
 */
function watch(m) {
  const stood = new Map();
  return {
    check(events) {
      const halls = new Set(m.structures.filter((s) => isExtension(s.kind)).map((s) => s.id));
      if (!halls.size) return;
      const no = (id, what) => { if (halls.has(id)) assert.fail(`${what} names a hall at ${m.time.toFixed(2)} s`); };
      for (const t of m.tanks) {
        no(t.target, `the order of a ${t.kind}`); no(t.pick?.id, `the pick of a ${t.kind}`); no(t.burst?.target, `the burst of a ${t.kind}`);
        no(t.beam?.target, `the beam of a ${t.kind}`); no(t.autoPick?.id, `the auto pick of a ${t.kind}`);
      }
      for (const s of m.structures) no(s.lock, `the lock of a ${s.kind}`);
      for (const s of m.shells) { no(s.target, 'a shell'); no(s.shooter, 'a shell\'s shooter'); }
      for (const d of m.drones ?? []) no(d.target, 'a drone');
      for (const o of m.droneOrders ?? []) no(o?.target, 'a waiting drone order');
      for (const e of events) {
        if (!['placed', 'finished', 'destroyed'].includes(e.type)) no(e.id, `a '${e.type}'`);
        no(e.target, `the target of a '${e.type}'`); no(e.by, `the 'by' of a '${e.type}'`);
      }
      for (const s of m.structures) if (isExtension(s.kind) && hqOf(m, s.side)) {
        assert.equal(s.ruin, false, `a ${s.kind} fell with its HQ standing`);
        assert.ok(s.hp >= (stood.get(s.id) ?? 0), `what stands of a ${s.kind} went down`);
        stood.set(s.id, s.hp);
      }
    },
  };
}
/** Steps `m` for `s` seconds (the rules, or the seconds after the result) under the eye of `watched`; the events, each with the time of its step. */
function run(m, s, watched = null, until = () => false) {
  const out = [];
  for (let i = 0; i < Math.round(s / SIM_DT); i++) {
    if (m.result) stepAftermath(m); else stepMatch(m);
    const events = drainEvents(m);
    watched?.check(events);
    for (const e of events) out.push({ time: m.time, ...e });
    if (until()) break;
  }
  return out;
}
const reachOf = (kind) => RULES[kind].range, minOf = (kind) => RULES[kind].minRange ?? 0;
const GUNS = UNIT_KINDS.filter(hasGun);
/** The unit that sees for an indirect gun: gunless, in front of the base's corner. */
const spotter = (m, hq, across) => unit(m, 0, 'airdefence', hq, 14, across);

test('a hall\'s id is the base\'s: every order on one goes to the HQ, and so does targetOf', () => {
  const { m, hq, hall } = setup();
  for (const kind of EXTENSIONS) assert.equal(targetOf(m, hall[kind].id), hq);
  const t = unit(m, 0, 'heavy', hq, 0, 60);
  unit(m, 0, 'uav', hq, 60, 0, { deploy: 2, unfold: 1, aboard: 2 });
  hq.seen[0] = hall.extTracked.seen[0] = true;
  assert.deepEqual(orderAttack(m, 0, [t.id], hall.extTracked.id), { ok: true });
  assert.equal(t.target, hq.id);
  assert.deepEqual(orderDrone(m, 0, { target: hall.extTracked.id }), { ok: true });
  assert.equal(m.droneOrders[0][0].target, hq.id);
  killHq(m, 1);
  assert.equal(targetOf(m, hall.extTracked.id), null, 'the halls that still stand for a moment are no target of their own');
  assert.equal(orderAttack(m, 0, [t.id], hall.extTracked.id).ok, false);
});

for (const kind of GUNS) {
  test(`a ${kind} beside a hall shoots at the base${isAmbush(kind) ? ' on an order' : ' by itself, and on an order on the hall'}: the HQ loses the health, the hall nothing`, () => {
    for (const across of [-1, 1]) for (const ordered of isAmbush(kind) ? [true] : [false, true]) {
      const { m, hq, hall, watched } = setup(), h = hall[across < 0 ? 'extWheeled' : 'extTracked'];
      const off = Math.max(minOf(kind) + 4, 0.7 * reachOf(kind));
      const t = unit(m, 0, kind, hq, -1, across * (16 + off)); // straight out from the hall's middle: the HQ lies behind it
      if (isIndirect(kind) || off > RULES.vision[kind] - 12) spotter(m, hq, across * 24);
      assert.ok(hqGap(h, t.x, t.z) < reachOf(kind) && Math.abs(hqGap(h, t.x, t.z) - off) < 1.1);
      run(m, 0.6, watched); // seen
      if (ordered) assert.equal(orderAttack(m, 0, [t.id], h.id).ok, true);
      const at = { x: t.x, z: t.z }, events = run(m, 16, watched);
      const hits = events.filter((e) => e.type === 'hit' && e.id === hq.id);
      assert.ok(hits.length > 0, `${kind} at ${across}, ordered ${ordered}: it hit the base`);
      assert.ok(hits.every((e) => e.kind === 'hq' && e.side === 1));
      assert.ok(hits.every((e) => across * local(hq, e.x, e.z).v > 8 + 6), 'where it hits is the hall\'s outer wall');
      assert.ok(hq.hp < HQ_HP());
      assert.equal(h.hp, structureMaxHp(h));
      assert.ok(Math.hypot(t.x - at.x, t.z - at.z) < 1, `${kind}: in range of the nearest part, so it stays where it is`);
    }
  });
}

test('the Scorpion\'s volleys: the base is one target worth one HQ, aimed at the part its side sees', () => {
  const { m, hq, hall, watched } = setup();
  unit(m, 0, 'artillery', hq, -1, 16 + 60, { deploy: 2, unfold: 1 });
  spotter(m, hq, 30);
  const events = run(m, 45, watched);
  assert.ok(m.stats[0].volleys >= 2);
  const hits = events.filter((e) => e.type === 'hit' && e.id === hq.id);
  assert.ok(hits.length > 0 && hits.every((e) => e.kind === 'hq' && e.splash));
  assert.ok(hq.hp < HQ_HP());
  assert.equal(hall.extTracked.hp, structureMaxHp(hall.extTracked));
  const worth = (halls) => {
    const { m: k, hq: base } = setup({ halls }), t = unit(k, 0, 'artillery', base, 60, 0, { deploy: 2, unfold: 1 });
    spotter(k, base, 0);
    run(k, 0.6);
    const aim = autoAim(k, t);
    return [aim.id === base.id, aim.score];
  };
  assert.deepEqual(worth(EXTENSIONS), worth([]), 'two halls make the base worth no more than its HQ');
});

test('a drone sent at a hall dives on the part nearest to its truck and takes the HQ\'s health', () => {
  for (const across of [-1, 1]) {
    const { m, hq, hall, watched } = setup(), h = hall[across < 0 ? 'extWheeled' : 'extTracked'];
    unit(m, 0, 'uav', hq, -1, across * 80, { deploy: 2, unfold: 1, aboard: 1 });
    hq.seen[0] = h.seen[0] = true;
    assert.equal(orderDrone(m, 0, { target: h.id }).ok, true);
    const hit = run(m, 20, watched).find((e) => e.type === 'hit');
    assert.ok(hit, 'it struck');
    assert.deepEqual([hit.id, hit.kind], [hq.id, 'hq']);
    near(hit.damage, RULES.uav.strikeDamage * damageFactor('drone', 'building'), 1e-6, 'its damage');
    near(local(hq, hit.x, hit.z).v, across * 12, 1.1, 'on the hall');
    near(hq.hp, HQ_HP() - hit.damage, 1e-6, 'off the HQ');
  }
});

test('a turret and the HQ\'s launcher lock on units only', () => {
  const { m, hq, hall, watched } = setup(), p = beside(hq, 0, 16 + 25), badger = giveBuilding(m, 0, 'gunTurret', p.x, p.z);
  hq.seen[0] = hall.extTracked.seen[0] = true;
  run(m, 6, watched);
  assert.ok(hqGap(hall.extTracked, badger.x, badger.z) < RULES.structure.gunTurret.range, 'the hall stands in the Badger\'s range');
  assert.deepEqual([badger.lock ?? null, hq.hp], [null, HQ_HP()], 'and it does not fire at it');
  const own = unit(m, 1, 'heavy', hq, 12, 16 + 10), foe = unit(m, 0, 'heavy', hq, -12, 16 + 20);
  run(m, 6, watched);
  assert.deepEqual([badger.lock, hq.lock], [own.id, foe.id]);
});

test('one health: a shell on a hall takes it off the HQ once, and it counts on the clock and in the numbers', () => {
  const { m, hq, hall } = setup({ mode: 'duel' }), h = hall.extTracked;
  const t = unit(m, 0, 'heavy', hq, -1, 16 + 20);
  hq.seen[0] = h.seen[0] = true;
  const damage = RULES.heavy.damage * damageFactor(weaponOf('heavy'), 'building');
  const shell = fireShell(m, t, hq);
  assert.equal(shell.target, hq.id);
  assert.ok(local(hq, shell.to.x, shell.to.z).v > 15.9, 'it flies to the hall\'s outer wall');
  t.kind = 'airdefence'; // it fires no more
  const hit = run(m, 2).filter((e) => e.type === 'hit' && e.side === 1); // (the HQ's launcher hits it back)
  assert.equal(hit.length, 1);
  assert.deepEqual([hit[0].id, hit[0].side, hit[0].kind], [hq.id, 1, 'hq']);
  near(hit[0].x, shell.to.x, 1e-9, 'where the shell came down');
  near(HQ_HP() - hq.hp, damage, 1e-6, 'off the HQ');
  assert.ok(hq.hitAt !== null);
  near(m.vitalDamage[1], damage, 1e-6, 'on the clock');
  near(m.stats[0].damageDone, damage, 1e-6, 'in the numbers');
  assert.equal(m.stats[0].hits, 1);
  assert.equal(h.hp, structureMaxHp(h));
  const other = fireShell(m, t, h, RULES.heavy); // whoever still says "this hall" gets the base, at that part
  assert.equal(other.target, hq.id);
  assert.ok(local(hq, other.to.x, other.to.z).v > 15.9);
});

test('one health: a blast over the HQ and a hall counts once, by the nearest part; one that comes with a hit on the base does not count twice', () => {
  const { m, hq, hall } = setup({ mode: 'duel' }), h = hall.extTracked;
  // In front of the hall (its front lies 2 m behind the HQ's), 1 m from it and further from the HQ.
  const p = beside(hq, 5, 12), full = 100;
  near(hqGap(h, p.x, p.z), 1, 1e-6, 'to the hall');
  near(hqGap(hq, p.x, p.z), 4, 1e-6, 'to the HQ');
  const done = blast(m, p.x, p.z, 10, full, 1, 0, 999, null, []);
  near(done, full * (1 - 1 / 10), 1e-6, 'the damage done');
  near(HQ_HP() - hq.hp, done, 1e-6, 'off the HQ');
  near(m.vitalDamage[1], done, 1e-6, 'on the clock');
  near(m.stats[0].damageDone, done, 1e-6, 'in the numbers');
  assert.equal(h.hp, structureMaxHp(h));
  const hits = drainEvents(m).filter((e) => e.type === 'hit');
  assert.deepEqual(hits.map((e) => [e.id, e.kind]), [[hq.id, 'hq']]);
  near(hqGap(h, hits[0].x, hits[0].z), 0, 1e-6, 'the spark is on the nearest part');
  assert.equal(blast(m, p.x, p.z, 10, full, 1, 0, 999, hq.id, []), 0, 'the base took the direct hit already');
  assert.equal(blast(m, p.x, p.z, 10, full, 1, 1, 999, null, []), 0, 'its own side\'s blast');
});

test('damage laid on a hall itself is the HQ\'s; with the HQ gone it is nobody\'s', () => {
  const { m, hq, hall } = setup();
  damageStructure(m, hall.extWheeled, 40, null);
  near(hq.hp, HQ_HP() - 40, 1e-6, 'the HQ');
  assert.equal(hall.extWheeled.hp, structureMaxHp(hall.extWheeled));
  killHq(m, 1);
  damageStructure(m, hall.extWheeled, 40, null);
  assert.equal(hall.extWheeled.ruin, false);
  const p = beside(hq, 5, 12);
  assert.equal(blast(m, p.x, p.z, 10, 100, 1, 0, 999, null, []), 0);
});

test('from the flank a unit attacks at its range to the hall and does not drive round it', () => {
  for (const kind of ['light', 'heavy', 'lynx', 'breaker', 'laser', 'mortar']) for (const across of [-1, 1]) {
    const { m, hq, hall, watched } = setup(), h = hall[across < 0 ? 'extWheeled' : 'extTracked'];
    const t = unit(m, 0, kind, hq, -1, across * (16 + 74));
    if (isIndirect(kind)) spotter(m, hq, across * 24);
    hq.seen[0] = h.seen[0] = true;
    assert.equal(orderAttack(m, 0, [t.id], hq.id).ok, true);
    let aside = 0;
    run(m, 30, watched, () => { aside = Math.max(aside, Math.abs(local(hq, t.x, t.z).u + 1)); return hq.hp < HQ_HP(); });
    run(m, 4, watched);
    assert.ok(hq.hp < HQ_HP(), `${kind} at ${across}: it reached the base`);
    const gap = hqGap(h, t.x, t.z);
    assert.ok(gap <= reachOf(kind) && gap > 0.6 * reachOf(kind), `${kind}: ${gap.toFixed(1)} m from the hall, its range is ${reachOf(kind)}`);
    assert.ok(aside < 6, `${kind}: it drove ${aside.toFixed(1)} m aside`);
    assert.ok(hqGap(hq, t.x, t.z) >= gap + 7.9, 'the hall is what it attacks');
  }
});

test('a group on the flank stands spread in range of the hall, none of them round the front', () => {
  const { m, hq, hall, watched } = setup(), h = hall.extTracked;
  const tanks = [0, 1, 2, 3, 4].map((i) => unit(m, 0, i % 2 ? 'heavy' : 'light', hq, -17 + i * 8, 16 + 66 + (i % 2) * 6));
  hq.seen[0] = h.seen[0] = true;
  assert.equal(orderAttack(m, 0, tanks.map((t) => t.id), h.id).ok, true);
  const events = run(m, 40, watched), shot = new Set(events.filter((e) => e.type === 'shot').map((e) => e.id));
  for (const t of tanks) {
    assert.ok(shot.has(t.id), `${t.id} fires`);
    assert.ok(Math.min(hqGap(h, t.x, t.z), hqGap(hq, t.x, t.z)) <= reachOf(t.kind));
    assert.ok(local(hq, t.x, t.z).v > 16, 'still on the flank');
  }
});

test('a group ordered from the flank keeps its distance and its spread, as one from the front does', () => {
  for (const flank of [true, false]) {
    const { m, hq, watched } = setup(), range = reachOf('buggy'), far = range + 40;
    const tanks = [-2, -1, 0, 1, 2].map((i) => (flank ? unit(m, 0, 'buggy', hq, i * 8, 16 + far) : unit(m, 0, 'buggy', hq, 6 + far, i * 8)));
    hq.seen[0] = true;
    for (const s of m.structures) if (isExtension(s.kind)) s.seen[0] = true;
    assert.equal(orderAttack(m, 0, tanks.map((t) => t.id), hq.id).ok, true);
    run(m, 8, watched);
    const off = (t) => Math.min(...m.structures.filter((s) => s.side === 1).map((s) => hqGap(s, t.x, t.z)));
    tanks.forEach((t, i) => {
      assert.ok(off(t) > 0.7 * range && off(t) <= range, `flank ${flank}: ${off(t).toFixed(1)} m from the base, its range is ${range}`);
      for (const o of tanks.slice(i + 1)) assert.ok(Math.hypot(t.x - o.x, t.z - o.z) > 6.5, `flank ${flank}: two stand ${Math.hypot(t.x - o.x, t.z - o.z).toFixed(1)} m apart`);
    });
  }
});

test('with the halls in between the HQ\'s launcher still fires at who stands on its flank', () => {
  for (const across of [-1, 1]) {
    const { m, hq, watched } = setup();
    const foe = unit(m, 0, 'airdefence', hq, -1, across * (16 + 14));
    assert.ok(hqGap(hq, foe.x, foe.z) < RULES.hq.defence.range);
    const shots = run(m, 6, watched).filter((e) => e.type === 'shot' && e.id === hq.id);
    assert.ok(shots.length >= 2 && shots.every((e) => e.target === foe.id), `at ${across}: ${shots.length} rockets`);
  }
});

test('whoever sees a part knows the base, with the health it has now; a hall never seen is not shown', () => {
  const { m, hq, hall } = setup(), mem = createFogMemory(0);
  unit(m, 0, 'artillery', hq, -1, 16 + 26); // it sees 30 m: the hall's outer wall, not the HQ
  run(m, 0.6);
  assert.equal(hall.extTracked.seen[0], true);
  assert.equal(hq.seen[0], true, 'the base can be attacked');
  assert.equal(hall.extWheeled.seen[0], false);
  mem.update(m);
  const shown = () => { mem.update(m); return encodeFull(m, 0, null, null, mem).structures.map(decodeStructure).filter((s) => s.side === 1); };
  assert.deepEqual(shown().map((s) => s.kind).sort(), ['extTracked', 'hq']);
  damageStructure(m, hq, 100, null);
  const seen = shown().find((s) => s.kind === 'hq');
  assert.equal(seen.hp, HQ_HP() - 100, 'the health of the base, seen on its hall');
  assert.notEqual(seen.memory, true);
  assert.deepEqual(encodeFull(m, 0).structures.map(decodeStructure).filter((s) => s.side === 1).map((s) => s.kind).sort(), ['extTracked', 'hq']);
});

test('a hall a side never saw is not shot at, and does not stand in the way: the shot goes to the HQ behind it', () => {
  const { m, hq, hall, watched } = setup(), h = hall.extTracked, off = 56;
  assert.ok(off > RULES.vision.atgm + 4 && off + 8 < RULES.atgm.range, 'a Viper strikes further than it sees');
  const t = unit(m, 0, 'atgm', hq, -1, 16 + off), at = { x: t.x, z: t.z };
  hq.seen[0] = true; // known from before
  assert.equal(orderAttack(m, 0, [t.id], hq.id).ok, true);
  const hits = run(m, 16, watched).filter((e) => e.type === 'hit' && e.id === hq.id);
  assert.equal(h.seen[0], false, 'nobody of its side ever saw the hall');
  assert.ok(hits.length > 0, 'it hits the HQ, over the hall');
  for (const e of hits) near(local(hq, e.x, e.z).v, 8, 1.5, 'the wall it strikes is the HQ\'s own');
  assert.ok(Math.hypot(t.x - at.x, t.z - at.z) < 1, 'from where it stands');
});

test('a rising hall is part of the base already: its walls are shot at, its progress goes on, no hit sets it back', () => {
  const { m, hq, watched } = setup({ mode: 'duel', halls: [] });
  m.money = [1e7, 1e7];
  const at = extensionSpot(hq, 'extTracked'), r = orderBuild(m, 1, 'extTracked', at.x, at.z, at.dir), h = m.structures.find((s) => s.id === r.id);
  assert.ok(r.ok);
  near(h.hp / structureMaxHp(h), RULES.build.startShare, 1e-9, 'what stands of it at the start');
  const t = unit(m, 0, 'heavy', hq, -1, 16 + 30);
  const events = run(m, RULES.structure.extTracked.buildTime + 0.5, watched);
  assert.ok(events.some((e) => e.type === 'hit' && e.id === hq.id && local(hq, e.x, e.z).v > 15.9), 'shot at while it rose');
  assert.equal(h.built, 1);
  assert.equal(h.hp, structureMaxHp(h));
  assert.ok(t.hp > 0);
});

// ---- the fall ----
/** Side 1's HQ falls (unless it did already); steps on for `s` seconds: all `events`, those of `down` a building's fall, each with its time; `at` when the HQ fell. */
function fall(m, s, watched) {
  const hq = hqOf(m, 1), at = m.time;
  const events = [...drainEvents(m), ...(hq ? (damageStructure(m, hq, 1e9, null), []) : []), ...run(m, s, watched)];
  const down = events.filter((e) => e.type === 'destroyed' && isBuildingId(e.id));
  return { events, down, at };
}
const halls = (down) => down.filter((e) => isExtension(e.kind));

test('the halls go up after the HQ\'s big blast: half a second, and six tenths later the other; which one is first is the seed\'s', () => {
  assert.deepEqual([...HALLS_FALL].map((s) => Math.round((s - BIG_AT) * 10) / 10), [0.5, 1.1]);
  const first = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const { m, hq, watched } = setup({ mode: 'duel', seed });
    const { down, at } = fall(m, 5, watched);
    assert.deepEqual(m.result, { winner: 0, reason: 'base' });
    assert.equal(down[0].id, hq.id);
    const two = halls(down);
    assert.equal(two.length, 2);
    near(two[0].time - at, HALLS_FALL[0], 2.1 * SIM_DT, 'the first');
    near(two[1].time - at, HALLS_FALL[1], 2.1 * SIM_DT, 'the second');
    assert.ok(two.every((e) => e.by === null && e.after === true), 'by nobody, after the result');
    assert.ok(m.structures.filter((s) => s.side === 1).every((s) => s.ruin && s.hp === 0));
    first.add(two[0].kind);
  }
  assert.deepEqual([...first].sort(), [...EXTENSIONS].sort(), 'either may be first');
});

test('one hall goes at the first moment, a rising one too, and a base without halls is the HQ alone', () => {
  for (const kind of EXTENSIONS) {
    const { m, watched } = setup({ mode: 'duel', halls: [kind] });
    const { down, at } = fall(m, 5, watched);
    assert.deepEqual(halls(down).map((e) => e.kind), [kind]);
    near(halls(down)[0].time - at, HALLS_FALL[0], 2.1 * SIM_DT, kind);
  }
  const { m, hq } = setup({ mode: 'duel', halls: ['extWheeled'] });
  m.money = [1e7, 1e7];
  const at = extensionSpot(hq, 'extTracked');
  assert.ok(orderBuild(m, 1, 'extTracked', at.x, at.z, at.dir).ok);
  run(m, 1);
  const rising = m.structures.at(-1), { down, events } = fall(m, 5);
  assert.equal(halls(down).length, 2);
  assert.ok(rising.ruin && rising.built < 1, 'it never finished');
  assert.ok(!events.some((e) => e.type === 'finished'));
  const alone = setup({ mode: 'duel', halls: [] });
  assert.deepEqual(fall(alone.m, 5).down.map((e) => e.kind), ['hq']);
});

test('decided on the clock the loser\'s halls go with its HQ, the winner\'s base stands', () => {
  const { m, watched } = setup({ mode: 'duel' });
  for (const kind of EXTENSIONS) giveExtension(m, 0, { kind });
  m.stats[0].damageDone += 100;
  m.time = RULES.matchTime;
  stepMatch(m);
  assert.deepEqual(m.result, { winner: 0, reason: 'damage' });
  const from = m.time;
  drainEvents(m);
  const down = run(m, AFTERMATH.seconds, watched).filter((e) => e.type === 'destroyed');
  assert.deepEqual(down.map((e) => e.side), [1, 1, 1]);
  near(down[1].time - down[0].time, HALLS_FALL[0], 2.1 * SIM_DT, 'after the HQ');
  assert.ok(down[2].time - from < AFTERMATH.seconds, 'both within the seconds the battle plays on');
  assert.ok(m.structures.every((s) => s.ruin === (s.side === 1)));
});

test('nothing of the fall is in the numbers: no building lost or destroyed, no kill, no damage; also in the sandbox, where the numbers run on', () => {
  for (const mode of ['duel', 'sandbox']) {
    const { m, hq } = setup({ mode }), t = unit(m, 0, 'heavy', hq, -1, 16 + 30, { kind: 'airdefence' });
    damageStructure(m, hq, HQ_HP(), t.id);
    stepMatch(m);
    const was = structuredClone([m.stats, m.vitalDamage, m.result]), worth = t.killValue;
    const down = run(m, 5).filter((e) => e.type === 'destroyed');
    assert.equal(halls(down).length, 2, mode);
    assert.deepEqual([m.stats, m.vitalDamage, m.result], was, mode);
    assert.equal(m.stats[1].structuresLost, 0);
    assert.equal(m.stats[0].structuresDestroyed, 0);
    assert.equal(t.killValue, worth, 'nobody is paid for a hall');
    assert.deepEqual([numbersOf(m, 1).buildingsLost, numbersOf(m, 0).buildingsLost], [['hq'], []], 'the figures of the result name the HQ alone');
  }
});

test('production stops with the HQ, not before: the queues of the halls are lost, a unit that drives out goes on', () => {
  const { m, hq, hall } = setup({ mode: 'sandbox' });
  m.money = [1e7, 1e7];
  for (const kind of ['light', 'light', 'buggy']) assert.ok(orderBuy(m, 1, kind).ok);
  damageStructure(m, hall.extWheeled, HQ_HP() - 1, null);
  run(m, RULES.buildTime.light + 0.2);
  const out = m.tanks.find((t) => t.side === 1 && t.exit);
  assert.ok(out, 'a hall shot at goes on building');
  damageStructure(m, hq, 1e9, null);
  assert.deepEqual([hall.extWheeled.build.queue, hall.extWheeled.build.ready], [[], []]);
  run(m, 10);
  assert.ok(!out.exit && out.hp > 0, 'it got out');
  assert.equal(m.tanks.filter((t) => t.side === 1).length, 1, 'nothing more came');
  assert.equal(orderBuy(m, 1, 'light').reason, 'locked');
});

test('nobody builds a hall again: one that stands is the cap, and without an HQ there is none to build it on', () => {
  const { m, hq, hall } = setup({ mode: 'sandbox' });
  m.money = [1e7, 1e7];
  const at = extensionSpot(hq, 'extWheeled'), again = () => orderBuild(m, 1, 'extWheeled', at.x, at.z, at.dir).reason;
  assert.equal(again(), 'cap');
  killHq(m, 1);
  run(m, 4);
  assert.ok(hall.extWheeled.ruin);
  assert.equal(again(), 'locked');
});

// ---- whole duels ----
let valley;
before(async () => { valley = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL); });

/** Computer `bot`, that throws when it orders anything on a hall. */
function namesNoHall(bot) {
  const { think } = bot;
  bot.think = (m) => {
    const orders = think(m);
    for (const o of orders) assert.ok(!m.structures.some((s) => s.id === o.target && isExtension(s.kind)), `the computer's '${o.why}' names a hall`);
    return orders;
  };
  return bot;
}
/** What computer `bot` orders in its next `n` thinks; nothing is carried out. */
function thinks(m, bot, n) {
  const out = [];
  for (let i = 0; i < 3000 && n > 0; i++) { const was = bot.decisions, o = bot.think(m); if (bot.decisions !== was) { out.push(...o); n--; } m.time += SIM_DT; }
  return out;
}

test('the computer strikes the base as one, whatever part of it it knows, and answers a hit on a hall as one on its HQ', () => {
  const { m, hq, hall } = setup({ mode: 'duel' });
  m.money = [0, 0];
  for (let i = 0; i < 7; i++) unit(m, 0, 'light', hq, 180, -30 + 10 * i);
  hq.seen[0] = hall.extWheeled.seen[0] = true; // as a unit on the flank of the wheeled hall saw it
  m.time = 300;
  const goals = thinks(m, namesNoHall(createBot(0, { seed: 3 })), 12).filter((o) => o.type === 'attack').map((o) => o.target);
  assert.ok(goals.length > 0 && goals.every((id) => id === hq.id), `its goals: ${goals}`);

  const own = createBot(1, { seed: 3 }), guard = [0, 1, 2].map((i) => unit(m, 1, 'light', hq, 60, -10 + 10 * i).id);
  const raider = unit(m, 0, 'light', hq, -1, -(16 + 50)); // out of everybody's range, in sight of the hall
  stepMatch(m); drainEvents(m);
  assert.ok(!thinks(m, own, 3).some((o) => o.why === 'defend'), 'nothing hit yet');
  damageStructure(m, hall.extWheeled, 20, raider.id);
  const answer = thinks(m, own, 4).find((o) => o.why === 'defend');
  assert.equal(answer?.target, raider.id);
  assert.deepEqual([...answer.ids].sort((a, b) => a - b), guard);
});

/** A duel of the computer against itself on the level played, watched after every step, with or without the seconds after it. */
function duel(seed, after) {
  const real = RULES.power.hq;
  RULES.power.hq = REAL_HQ_POWER; // the helper raises it for its staged tests
  try {
    const m = createMatch(valley, buildNavGrid(valley), { mode: 'duel', seed }), eye = watch(m);
    const drivers = [0, 1].map((s) => createBotDriver(namesNoHall(createBot(s, { seed: seed * 31 + s }))));
    const seen = { hits: 0, halls: 0, down: [] };
    const step = (go) => {
      go();
      const events = drainEvents(m);
      eye.check(events);
      for (const e of events) {
        if (e.type === 'hit' && e.kind === 'hq') { seen.hits++; if (Math.abs(local(hqOf(m, e.side) ?? m.structures.find((s) => s.kind === 'hq' && s.side === e.side), e.x, e.z).v) > 8.4) seen.halls++; }
        if (e.type === 'destroyed' && isExtension(e.kind)) seen.down.push(e.kind);
      }
    };
    while (!m.result && m.time < RULES.matchTime + 1) { for (const d of drivers) d.step(m); step(() => stepMatch(m)); }
    const decided = structuredClone({ result: m.result, stats: m.stats, vital: m.vitalDamage, time: m.time });
    if (after) for (let i = 0; i < Math.round(AFTERMATH.seconds / SIM_DT); i++) step(() => stepAftermath(m));
    return { m, seen, decided };
  } finally { RULES.power.hq = real; }
}

test('two duels of the computer: it attacks the base as one, its halls are hit, none falls before the HQ, and the seconds after it change nothing', () => {
  let onHalls = 0;
  for (const seed of [5, 11]) {
    const a = duel(seed, true), b = duel(seed, true), c = duel(seed, false);
    assert.ok(a.m.result, `seed ${seed}: decided`);
    assert.ok(a.seen.hits > 0, 'the base was hit');
    onHalls += a.seen.halls;
    assert.deepEqual(a.decided, c.decided, 'the same battle with and without the seconds after it');
    assert.deepEqual({ result: a.m.result, stats: a.m.stats, vital: a.m.vitalDamage }, { result: c.m.result, stats: c.m.stats, vital: c.m.vitalDamage }, 'nothing of them counts');
    assert.deepEqual(a.seen, b.seen, 'the same seed, the same fall');
    if (a.m.result.winner !== null) {
      const lost = a.m.structures.filter((s) => s.side === 1 - a.m.result.winner && (s.kind === 'hq' || isExtension(s.kind)));
      assert.ok(lost.length >= 2 && lost.every((s) => s.ruin), 'the whole base of the loser is a ruin');
    }
  }
  assert.ok(onHalls > 0, 'halls were hit');
});

test('a Condor\'s drone (#375) takes the base its hqDamage once: between the HQ and a hall, beside a hall out of reach of the HQ itself, and sent at a hall\'s id', () => {
  const B = RULES.bomber, boom = (m, p) => blast(m, p.x, p.z, B.blastRadius, B.bombDamage, 1, 0, 999, null, [], 1, 'bomb', B.splashFriendly, B.hqDamage);
  for (const out of [false, true]) {
    const { m, hq, hall } = setup(), h = hall.extTracked;
    let p = { x: (hq.x + h.x) / 2, z: (hq.z + h.z) / 2 };
    if (out) for (let across = 0; hqGap(hq, p.x, p.z) <= B.blastRadius; across++) p = beside(hq, 0, across);
    assert.ok(hqGap(h, p.x, p.z) < B.blastRadius);
    boom(m, p);
    assert.equal(HQ_HP() - hq.hp, B.hqDamage, out ? 'beside a hall' : 'between the two');
  }
  const { m, hq, hall, watched } = setup(), h = hall.extTracked;
  const truck = unit(m, 0, 'bomber', hq, 0, B.reachMin + 25, { deploy: 2, unfold: 1, aboard: 1 }); // past its nearest reach, also of a hall in front
  hq.seen[0] = h.seen[0] = true;
  assert.deepEqual(orderLaunch(m, 0, { target: h.id, ids: [truck.id] }).ok, true);
  for (let i = 0; i < (B.openTime + (B.reachMin + 45) / B.flySpeed) / SIM_DT; i++) stepMatch(m);
  assert.equal(truck.aboard, 0);
  assert.equal(HQ_HP() - hq.hp, B.hqDamage);
});
