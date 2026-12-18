import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleHeight } from '../src/world/level.js';
import { TANK_RADIUS, WATER_LEVEL, buildNavGrid, cellIndex, regionAt, speedAt } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES, pushOf, weightOf } from '../src/sim/rules.js';
import { createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { amongTrees, effectiveRange, fireShell, hitChance, matchBusy, orderAttack } from '../src/sim/combat.js';
import { askPlan, createPlans, endPlans, startPlans } from '../src/sim/plans.js';
import { fixtureLevel, richLevel } from '../tools/level_fixture.js';
import { driveNav } from '../src/sim/salvage.js';
import { damageStructure } from '../src/sim/structures.js';
import { hqMatch, hqOf } from './helpers/hq.js';

// ---------------------------------------------------------------------------
// Helpers

/** Open grass at 1.5 m: bay base at (90.4, 141), massif base at (389.6, 141). */
const flatLevel = fixtureLevel();

/** A bridge only 4 m wide on the drivable grid across a sea channel at x = 240, at z = 141. */
const narrowLevel = fixtureLevel({ channel: { x: 240, bridge: { z: 141, width: 6 } } });

/** richLevel's bridge: 14 m wide, across a sea channel at x = 260, at z = 100. */
const bridgeLevel = richLevel();

/** A column `h` metres high and 24 m across (radius 12) at (150, 141) on the open fixture. */
const raised = (h) => fixtureLevel({ shape: (x, z, g) => (Math.hypot(x - 150, z - 141) < 12 ? g + h : g) });

const radius = (t) => RULES[t.kind].bodyRadius;

/**
 * A sandbox match on `level` (with its own navigation grid: wrecks change it) and the tanks
 * `specs` ({side, kind, x, z, heading?, hp?}) in place of the starting ones.
 */
function matchWith(level, specs, seed = 1) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed });
  m.tanks = specs.map(({ hp, ...s }) => {
    const t = createTank({ id: m.nextId++, heading: 0, ...s });
    if (hp !== undefined) t.hp = hp;
    return t;
  });
  return m;
}

/** Steps `seconds` of match; returns the events with the step they came in ({step, ...event}). */
function run(m, seconds, from = 0) {
  const out = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepMatch(m);
    for (const e of drainEvents(m)) out.push({ step: from + i, ...e });
  }
  return out;
}

const facing = (a, b) => Math.atan2(b.z - a.z, b.x - a.x);

/** Seconds a tank may stand on blocked ground after a wreck's footprint grew under it. */
const STRANDED_LIMIT = 5;

/**
 * Checks the driving rules after every step of a fight: no two live tanks overlap, no tank
 * comes closer to a wreck than its footprint clearance (wreck radius + TANK_RADIUS), none
 * enters blocked ground from drivable ground (the grid it drives on for a unit pushing its way through wrecks, #257; it may find itself on blocked ground only on a
 * cell a wreck of that step has just blocked, and is then off it within STRANDED_LIMIT
 * seconds), none stands still with a path for over 10 s. Returns
 * check(events of the step).
 */
function watchRules(m, label) {
  const onBlocked = new Map(), still = new Map(), ownDrivable = new Map();
  const drivable = new Map(m.tanks.map((t) => [t.id, speedAt(m.nav, t.x, t.z) > 0]));
  let speedBefore = m.nav.speed.slice(); // the grid as it was before the last wreck
  return (events) => {
    const wrecked = events.some((e) => e.type === 'destroyed');
    const live = m.tanks.filter((t) => t.hp > 0);
    for (const t of live) {
      const where = `${label}: tank ${t.id} at (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`;
      const ok = speedAt(m.nav, t.x, t.z) > 0;
      if (t.overWrecks === 'push' && t.path) {
        // A unit on a route through the wrecks it pushes (#257) drives on its own grid (driveNav: pushNav, the terrain and the wrecks too heavy for it
        // blocked) and never enters ground that grid blocks; in contact with the wreck it pushes it stands inside that wreck's footprint on the shared
        // grid by design. Where its route ends, the rules below hold from where it stands: from inside a footprint it must be out in STRANDED_LIMIT s.
        const own = speedAt(driveNav(m, t), t.x, t.z) > 0;
        assert.ok(own || ownDrivable.get(t.id) === false, `${where} entered ground its own grid blocks`);
        ownDrivable.set(t.id, own);
        onBlocked.set(t.id, 0);
        drivable.set(t.id, ok);
      } else {
        ownDrivable.delete(t.id);
        if (!ok) {
          // From drivable ground only onto a cell a wreck of this step has just blocked.
          const cell = cellIndex(m.nav, t.x, t.z);
          const newly = wrecked && cell >= 0 && speedBefore[cell] > 0;
          assert.ok(drivable.get(t.id) === false || newly, `${where} entered blocked ground`);
          const n = (onBlocked.get(t.id) ?? 0) + 1;
          onBlocked.set(t.id, n);
          assert.ok(n <= STRANDED_LIMIT * 30, `${where} on blocked ground for over ${STRANDED_LIMIT} s`);
        } else onBlocked.set(t.id, 0);
        drivable.set(t.id, ok);
      }
      // A wreck the unit is strong enough for (issue #257) gives way as the hull touches it: that comes closer than the footprint's clearance, never into
      // the wreck; also when it has just jammed (push.js t.jam: it can go nowhere, a body again), which finds the unit in contact.
      for (const w of m.wrecks) assert.ok(Math.hypot(t.x - w.x, t.z - w.z) >= TANK_RADIUS + radius(w) * (pushOf(t.kind) >= weightOf(w.kind) ? 0.8 : 1) - 1e-9, `${where} inside wreck ${w.id}`);
      for (const o of live) if (o.id > t.id) assert.ok(Math.hypot(t.x - o.x, t.z - o.z) >= radius(t) + radius(o) - 1e-9, `${where} overlaps tank ${o.id}`);
      const n = t.speed === 0 && t.path ? (still.get(t.id) ?? 0) + 1 : 0;
      still.set(t.id, n);
      assert.ok(n <= 10 * 30, `${where} stands with a path for over 10 s`);
    }
    if (wrecked) speedBefore = m.nav.speed.slice();
  };
}

// ---------------------------------------------------------------------------
// Firing

test('in range and aimed, a tank fires every reload seconds', () => {
  for (const kind of ['light', 'heavy']) {
    const d = RULES[kind].range - 5;
    // The target is sturdy and faces away; it fires back, so only the shooter's shots count.
    const m = matchWith(flatLevel, [
      { side: 0, kind, x: 200, z: 141, heading: 0, hp: 1e9 },
      { side: 1, kind: 'light', x: 200 + d, z: 141, heading: 0, hp: 1e9 },
    ]);
    const [shooter, target] = m.tanks;
    const shots = run(m, 20).filter((e) => e.type === 'shot' && e.id === shooter.id);
    assert.equal(shots[0].step, 0, `${kind}: loaded and aimed, the first shot comes at once`);
    const every = Math.round(RULES[kind].reload / SIM_DT);
    // each reload is reload x (1 +- RULES.reloadJitter), so gaps differ a little (and not all the same)
    const gaps = shots.slice(1).map((s, k) => s.step - shots[k].step);
    for (const g of gaps) assert.ok(Math.abs(g - every) <= every * RULES.reloadJitter + 1, `${kind}: gap ${g} against ${every}`);
    assert.ok(new Set(gaps).size > 1, `${kind}: the gaps are jittered`);
    for (const s of shots) {
      assert.equal(s.target, target.id);
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z) && Number.isInteger(s.shell));
    }
    // The shell leaves from the muzzle: ahead along the turret, above the ground.
    const first = shots[0];
    assert.ok(Math.abs(first.x - (200 + RULES[kind].muzzleForward)) < 1e-9 && Math.abs(first.z - 141) < 1e-9);
    assert.ok(Math.abs(first.y - (sampleHeight(flatLevel, 200, 141) + RULES[kind].muzzleHeight)) < 1e-9);
  }
});

test('the turret turns to the target before the first shot, at the rate of its kind', () => {
  for (const kind of ['light', 'heavy']) {
    // The target straight behind the shooter: the turret turns half a circle first.
    const m = matchWith(flatLevel, [
      { side: 0, kind, x: 200, z: 141, heading: 0, hp: 1e9 },
      { side: 1, kind: 'light', x: 180, z: 141, heading: Math.PI, hp: 1e9 },
    ]);
    const [shooter] = m.tanks;
    let first = null;
    for (let i = 0; i < 10 * 30 && first === null; i++) {
      stepMatch(m);
      if (drainEvents(m).some((e) => e.type === 'shot' && e.id === shooter.id)) first = i;
    }
    const turn = Math.round((Math.PI - 0.05) / (RULES[kind].turretRate * SIM_DT));
    assert.ok(first !== null, `${kind}: it fires`);
    assert.ok(Math.abs(first - turn) <= 2, `${kind}: first shot at step ${first}, the turn takes about ${turn}`);
    assert.equal(shooter.heading, 0, `${kind}: the hull does not turn`);
    const err = Math.abs(Math.atan2(Math.sin(shooter.turret - Math.PI), Math.cos(shooter.turret - Math.PI)));
    assert.ok(err <= 0.05, `${kind}: aimed within the small angle when it fires`);
  }
});

test('out of range, no shot', (t) => {
  const keep = RULES.chaseLeash; RULES.chaseLeash = 0; t.after(() => { RULES.chaseLeash = keep; }); // no chasing: the test holds the tanks where they stand
  for (const kind of ['light', 'heavy']) {
    const m = matchWith(flatLevel, [
      { side: 0, kind, x: 150, z: 141 },
      { side: 1, kind, x: 150 + RULES[kind].range + 0.5, z: 141, heading: Math.PI },
    ]);
    const events = run(m, 10);
    assert.deepEqual(events, [], kind);
    assert.deepEqual(m.shells, []);
    assert.ok(m.tanks.every((t) => t.hp === RULES[kind].hp));
  }
  // Own tanks are never shot at.
  const m = matchWith(flatLevel, [{ side: 0, kind: 'heavy', x: 150, z: 141 }, { side: 0, kind: 'light', x: 170, z: 141 }]);
  assert.deepEqual(run(m, 5), []);
});

test('without an order, a tank fires at the nearest enemy in range', () => {
  const m = matchWith(flatLevel, [
    { side: 0, kind: 'heavy', x: 200, z: 141 },
    { side: 1, kind: 'light', x: 240, z: 141, hp: 1e9 }, // 40 m
    { side: 1, kind: 'light', x: 200, z: 166, hp: 1e9 }, // 25 m: the nearest
  ]);
  const [shooter, , near] = m.tanks;
  const shots = run(m, 5).filter((e) => e.type === 'shot' && e.id === shooter.id);
  assert.ok(shots.length >= 2);
  assert.ok(shots.every((s) => s.target === near.id));
});

test('height bonus extends range by 1% per metre up to 30%', (t) => {
  const keep = RULES.chaseLeash; RULES.chaseLeash = 0; t.after(() => { RULES.chaseLeash = keep; }); // no chasing: the test holds the tanks where they stand
  for (const { h, bonus } of [{ h: 12, bonus: 0.12 }, { h: 45, bonus: 0.3 }]) {
    const level = raised(h);
    const range = RULES.heavy.range * (1 + bonus);
    for (const { d, fires } of [{ d: range - 1, fires: true }, { d: range + 1, fires: false }]) {
      const m = matchWith(level, [
        // On the column near its east edge, so its muzzle looks over the edge: from its middle
        // the column's own top would hide a tank below (line of sight, polish task 18).
        { side: 0, kind: 'heavy', x: 158, z: 141, heading: 0 },
        { side: 1, kind: 'heavy', x: 158 + d, z: 141, heading: Math.PI, hp: 1e9 },
      ]);
      const [high, low] = m.tanks;
      const dh = sampleHeight(level, high.x, high.z) - sampleHeight(level, low.x, low.z);
      assert.ok(Math.abs(dh - h) < 1e-6);
      assert.ok(Math.abs(effectiveRange(m, high, low) - range) < 1e-9, `${h} m up: range ${effectiveRange(m, high, low)}`);
      assert.equal(effectiveRange(m, low, high), RULES.heavy.range, 'no bonus looking up');
      const shots = run(m, 3).filter((e) => e.type === 'shot');
      assert.equal(shots.some((s) => s.id === high.id), fires, `${h} m up, ${d.toFixed(1)} m away`);
      assert.ok(shots.every((s) => s.id !== low.id), 'the low tank is out of range');
    }
  }
});

test('tree cover lowers the hit rate by 40%', () => {
  // Pines 5 m around the target, a heavy 20 m away. Four pines, two pines (not among trees),
  // and four bushes (not trees).
  const ring = (kind, n) => Array.from({ length: n }, (_, k) => ({ kind, x: 240 + 5 * Math.cos((k * Math.PI) / 2), z: 141 + 5 * Math.sin((k * Math.PI) / 2) }));
  const base = 0.95 - (0.5 * 20) / RULES.heavy.range;
  const cases = [
    { props: ring('pine_dense_a', 4), cover: true },
    { props: ring('pine_tall_a', 2), cover: false },
    { props: ring('bush_round_a', 4), cover: false },
    { props: [], cover: false },
  ];
  for (const { props, cover } of cases) {
    const level = fixtureLevel({ props });
    assert.equal(amongTrees(level, 240, 141), cover);
    const m = matchWith(level, [
      { side: 0, kind: 'heavy', x: 220, z: 141, heading: 0 },
      { side: 1, kind: 'light', x: 240, z: 141 },
    ], 5);
    const [shooter, target] = m.tanks;
    const expected = base * (cover ? 1 - RULES.treeCover : 1);
    assert.ok(Math.abs(hitChance(m, shooter, target) - expected) < 1e-12);
    let hits = 0;
    for (let k = 0; k < 2000; k++) {
      const shell = fireShell(m, shooter, target);
      if (shell.hit) hits++;
    }
    const rate = hits / 2000;
    console.log(`# ${props.length} ${props[0]?.kind ?? 'props'}: hit rate ${rate.toFixed(3)}, expected ${expected.toFixed(3)}`);
    assert.ok(Math.abs(rate - expected) <= 0.03, `rate ${rate} vs ${expected}`);
  }
  // Far from any tree: the cover grid answers no.
  const level = fixtureLevel({ props: ring('pine_dense_a', 4) });
  assert.equal(amongTrees(level, 240 + 14, 141), false);
  assert.equal(amongTrees(level, -500, 9999), false);
});

test('among trees: exactly 3 pines within 8 m', () => {
  // Two pines 5 m off, the third at 7.9 m (in) or 8.1 m (out).
  const two = [{ kind: 'pine_dense_a', x: 245, z: 141 }, { kind: 'pine_tall_a', x: 235, z: 141 }];
  assert.equal(amongTrees(fixtureLevel({ props: [...two, { kind: 'pine_dense_a', x: 240, z: 141 + 7.9 }] }), 240, 141), true, '3 pines');
  assert.equal(amongTrees(fixtureLevel({ props: [...two, { kind: 'pine_dense_a', x: 240, z: 141 + 8.1 }] }), 240, 141), false, 'the third just out');
  assert.equal(amongTrees(fixtureLevel({ props: [...two, { kind: 'pine_dense_a', x: 240 - 7.9, z: 141 + 0.5 }] }), 240, 141), true, 'in another grid cell');
});

test('hit chance falls off with distance between 0.95 and 0.1', () => {
  const m = matchWith(flatLevel, [{ side: 0, kind: 'light', x: 100, z: 141 }, { side: 1, kind: 'light', x: 100, z: 141 }]);
  const [a, b] = m.tanks;
  for (const [d, p] of [[0, 0.95], [15, 0.95 - 0.25], [30, 0.95 - 0.5], [200, 0.1]]) {
    b.x = 100 + d;
    assert.ok(Math.abs(hitChance(m, a, b) - p) < 1e-12, `${d} m`);
  }
});

test('a moving target is harder to hit: the hit chance falls with its speed, the same per seed, never below 0.1', () => {
  const dodge = (v) => 1 - RULES.movingDodge * Math.min(1, Math.abs(v) / RULES.dodgeSpeed);
  // Hits out of 2000 shells from a heavy 20 m away at a light driving at `speed`, seed 3.
  const hits = (speed) => {
    const m = matchWith(flatLevel, [{ side: 0, kind: 'heavy', x: 220, z: 141 }, { side: 1, kind: 'light', x: 240, z: 141 }], 3);
    const [shooter, target] = m.tanks;
    target.speed = speed;
    const base = 0.95 - (0.5 * 20) / RULES.heavy.range;
    assert.ok(Math.abs(hitChance(m, shooter, target) - base * dodge(speed)) < 1e-12, `${speed} m/s`);
    let n = 0;
    for (let k = 0; k < 2000; k++) if (fireShell(m, shooter, target).hit) n++;
    return n;
  };
  const still = hits(0), full = hits(RULES.dodgeSpeed), half = hits(RULES.dodgeSpeed / 2);
  console.log(`# hits out of 2000: standing ${still}, half speed ${half}, full speed ${full}`);
  assert.ok(full < half && half < still, 'faster is harder to hit');
  assert.ok(Math.abs(full / still - (1 - RULES.movingDodge)) < 0.05, `full speed: ${RULES.movingDodge * 100} % fewer hits`);
  assert.equal(hits(RULES.dodgeSpeed), full, 'the same seed gives the same hits');
  assert.equal(hits(-RULES.dodgeSpeed), full, 'reversing counts as moving');
  assert.ok(Math.abs(dodge(2 * RULES.dodgeSpeed) - (1 - RULES.movingDodge)) < 1e-12, 'no more than movingDodge above dodgeSpeed');
  // The shooter's own speed does not count.
  const m = matchWith(flatLevel, [{ side: 0, kind: 'heavy', x: 220, z: 141 }, { side: 1, kind: 'light', x: 240, z: 141 }]);
  const before = hitChance(m, m.tanks[0], m.tanks[1]);
  m.tanks[0].speed = 5;
  assert.equal(hitChance(m, m.tanks[0], m.tanks[1]), before);
  // Far, among trees and at full speed: 0.1 * 0.6 * 0.65 would be 0.039; the floor holds it at 0.1.
  const ring = Array.from({ length: 4 }, (_, k) => ({ kind: 'pine_dense_a', x: 240 + 5 * Math.cos((k * Math.PI) / 2), z: 141 + 5 * Math.sin((k * Math.PI) / 2) }));
  const far = matchWith(fixtureLevel({ props: ring }), [{ side: 0, kind: 'light', x: 140, z: 141 }, { side: 1, kind: 'light', x: 240, z: 141 }]);
  far.tanks[1].speed = RULES.dodgeSpeed;
  assert.equal(hitChance(far, far.tanks[0], far.tanks[1]), 0.1);
});

test('damage per hit as RULES', () => {
  for (const [kind, other] of [['light', 'heavy'], ['heavy', 'light']]) {
    const m = matchWith(flatLevel, [
      { side: 0, kind, x: 200, z: 141, hp: 1e6 },
      { side: 1, kind: other, x: 220, z: 141, heading: Math.PI, hp: 1e6 },
    ]);
    const [a, b] = m.tanks;
    const events = run(m, 10);
    const hitsOn = (t) => events.filter((e) => e.type === 'hit' && e.id === t.id);
    assert.ok(hitsOn(b).length >= 3 && hitsOn(a).length >= 3);
    assert.equal(b.hp, 1e6 - hitsOn(b).length * RULES[kind].damage);
    assert.equal(a.hp, 1e6 - hitsOn(a).length * RULES[other].damage);
    for (const e of hitsOn(b)) assert.equal(e.damage, RULES[kind].damage);
    // Every shot that has landed is a hit or a miss, and every miss on land leaves a crater of
    // the shooter's gun (RULES[kind].crater: the heavy gun's is bigger).
    const landed = events.filter((e) => e.type === 'hit' || e.type === 'miss').length;
    assert.equal(landed + m.shells.length, events.filter((e) => e.type === 'shot').length);
    const misses = events.filter((e) => e.type === 'miss'), craters = events.filter((e) => e.type === 'crater');
    assert.equal(craters.length, misses.length);
    assert.equal(m.craters.length, misses.length);
    const shooterOf = new Map(events.filter((e) => e.type === 'shot').map((e) => [e.shell, e.id]));
    for (const [k, c] of craters.entries()) {
      const shooterKind = shooterOf.get(misses[k].shell) === a.id ? kind : other;
      assert.deepEqual(m.craters[k], { x: c.x, z: c.z, r: RULES[shooterKind].crater });
      assert.deepEqual([c.x, c.z], [misses[k].x, misses[k].z]);
    }
    assert.ok(misses.length > 0, 'some shots missed');
  }
  assert.ok(RULES.heavy.crater > RULES.light.crater, 'the heavy gun digs the bigger crater');
});

test('a shell flies at the shell speed and lands where it was aimed', () => {
  const m = matchWith(flatLevel, [{ side: 0, kind: 'heavy', x: 200, z: 141 }, { side: 1, kind: 'light', x: 250, z: 141, hp: 1e9 }]);
  m.rng = () => 0; // every shot hits
  stepMatch(m);
  const shot = drainEvents(m).find((e) => e.type === 'shot');
  const s = m.shells.find((k) => k.id === shot.shell);
  assert.deepEqual(Object.keys(s).slice(0, 6), ['id', 'from', 'to', 't0', 'flight', 'hit']);
  assert.equal(s.hit, true);
  assert.ok(Math.abs(s.t0 - m.time) < 1e-12, 't0 is the match time after the step that fired');
  const len = Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y, s.to.z - s.from.z);
  assert.ok(Math.abs(s.flight - len / RULES.heavy.shellSpeed) < 1e-12);
  const steps = Math.ceil(s.flight / SIM_DT - 1e-9);
  let landed = null;
  for (let i = 1; i <= steps + 1 && landed === null; i++) {
    stepMatch(m);
    const hit = drainEvents(m).find((e) => e.type === 'hit' && e.shell === s.id);
    if (hit) landed = i;
  }
  assert.equal(landed, steps, 'it lands in the step its flight ends');
  assert.ok(!m.shells.includes(s));
});

test('events carry what the view draws: the shot its end and flight, the hit at the shell end', () => {
  // A moving target: the hit lands at the shell's end (the lead point), as drawn.
  const m = matchWith(flatLevel, [{ side: 0, kind: 'heavy', x: 200, z: 141 }, { side: 1, kind: 'light', x: 245, z: 141, hp: 1e9 }]);
  m.rng = () => 0;
  orderMove(m, 1, [m.tanks[1].id], 245, 180);
  const events = run(m, 8);
  const shots = events.filter((e) => e.type === 'shot');
  assert.ok(shots.length >= 2);
  for (const shot of shots) {
    assert.ok(Number.isFinite(shot.to.x) && Number.isFinite(shot.to.y) && Number.isFinite(shot.to.z) && shot.flight > 0);
    const hit = events.find((e) => e.type === 'hit' && e.shell === shot.shell);
    if (hit) assert.deepEqual([hit.x, hit.y, hit.z], [shot.to.x, shot.to.y, shot.to.z]);
  }
  // A hit on a target destroyed meanwhile strikes its wreck.
  const k = matchWith(flatLevel, [
    { side: 0, kind: 'heavy', x: 200, z: 141 }, { side: 0, kind: 'heavy', x: 200, z: 150 },
    { side: 1, kind: 'light', x: 240, z: 146, hp: 1 },
  ]);
  k.rng = () => 0;
  const kills = run(k, 2);
  const target = k.wrecks[0];
  assert.ok(target);
  const late = kills.filter((e) => e.type === 'hit' && e.damage === 0);
  assert.equal(late.length, 1, 'the second shell finds a wreck');
  assert.deepEqual([late[0].x, late[0].z], [target.x, target.z]);
  // A miss in the water ends on the water surface.
  const wet = fixtureLevel({ channel: { x: 240 } });
  const w = matchWith(wet, [{ side: 0, kind: 'heavy', x: 200, z: 141 }, { side: 1, kind: 'light', x: 226, z: 141 }]);
  w.rng = () => 0.999; // every shot misses, landing as far out as it can
  let water = 0;
  for (let i = 0; i < 40; i++) {
    const shell = fireShell(w, w.tanks[0], w.tanks[1]);
    assert.ok(shell.to.y >= 0, 'never below the surface');
    if (sampleHeight(wet, shell.to.x, shell.to.z) < WATER_LEVEL) { water++; assert.equal(shell.to.y, 0); }
  }
  assert.ok(water > 0, 'some misses fell in the water');
});

// ---------------------------------------------------------------------------
// Wrecks

/** For this test no unit is strong enough to push a wreck aside (issue #257, tests/push_strength.test.js): it is about wrecks that stay. */
function noPushing(t) {
  const keep = { heavy: RULES.heavy.push, light: RULES.light.push };
  for (const k in keep) RULES[k].push = 0;
  t.after(() => { for (const k in keep) RULES[k].push = keep[k]; });
}

test('destroyed tank becomes a wreck that blocks the nav', (t) => {
  noPushing(t);
  const m = matchWith(flatLevel, [
    { side: 0, kind: 'heavy', x: 200, z: 141 },
    { side: 1, kind: 'light', x: 230, z: 141, heading: 2, hp: RULES.heavy.damage },
  ]);
  m.rng = () => 0;
  const [a, b] = m.tanks;
  const region = regionAt(m.nav, 200, 141);
  assert.ok(speedAt(m.nav, 230, 141) > 0);
  const events = run(m, 2);
  const destroyed = events.filter((e) => e.type === 'destroyed');
  assert.equal(destroyed.length, 1);
  assert.deepEqual(m.wrecks, [{ id: b.id, side: 1, kind: 'light', x: 230, z: 141, heading: 2, turret: b.turret, seen: [true, true] }]); // the killer saw it fall (#261)
  assert.deepEqual(m.tanks, [a], 'the wreck is no tank any more');
  const e = destroyed[0];
  assert.equal(e.id, b.id); assert.equal(e.side, 1); assert.equal(e.kind, 'light'); assert.equal(e.by, a.id);
  assert.deepEqual([e.x, e.z], [230, 141]);
  // The hit comes before the destruction.
  const hit = events.findIndex((k) => k.type === 'hit' && k.id === b.id);
  assert.ok(hit >= 0 && hit < events.indexOf(e));
  // Its cells are blocked (its body radius plus the grid's TANK_RADIUS, as for props), those
  // just beyond are not; the regions are relabelled.
  const r = RULES.light.bodyRadius, R = r + TANK_RADIUS;
  assert.equal(speedAt(m.nav, 230, 141), 0);
  assert.equal(speedAt(m.nav, 230 + R - 1, 141), 0);
  assert.ok(speedAt(m.nav, 230 + R + 1.1, 141) > 0);
  assert.equal(regionAt(m.nav, 230, 141), 0);
  assert.ok(region > 0);
  assert.equal(regionAt(m.nav, 200, 141), regionAt(m.nav, 260, 141), 'open ground stays one region');
  // The shooter stops firing; no target left. Shells still in flight land and are gone.
  const later = run(m, 5);
  assert.ok(later.every((k) => k.type !== 'shot'));
  assert.deepEqual(m.shells, []);
  // An order onto the wreck snaps beside it; the wreck is a body the tanks drive around.
  const o = orderMove(m, 0, [a.id], 260, 141);
  assert.equal(o.ok, true);
  for (let i = 0; i < 30 * 30 && a.path; i++) {
    stepMatch(m);
    assert.ok(Math.hypot(a.x - 230, a.z - 141) >= TANK_RADIUS + r - 1e-9, 'never into the wreck (its footprint clearance)');
  }
  assert.equal(a.path, null);
  assert.ok(Math.hypot(a.x - 260, a.z - 141) < 0.3);
});

test('a wreck on the route makes the tanks behind it replan around it and arrive', () => {
  // On open ground: a light tank on the side-0 group's line is shot and left as a wreck there.
  const m = matchWith(flatLevel, [
    { side: 0, kind: 'heavy', x: 150, z: 137 },
    { side: 0, kind: 'light', x: 150, z: 145 },
    { side: 0, kind: 'light', x: 142, z: 141 },
    { side: 1, kind: 'light', x: 215, z: 141, hp: 1 },
  ]);
  m.rng = () => 0;
  const ours = m.tanks.slice(0, 3), ids = ours.map((t) => t.id);
  const r = orderMove(m, 0, ids, 280, 141);
  assert.equal(r.ok, true);
  const check = watchRules(m, 'open route');
  for (let i = 0; i < 90 * 30; i++) {
    stepMatch(m);
    check(drainEvents(m));
  }
  const wreck = m.wrecks[0];
  assert.ok(wreck, 'the enemy was destroyed');
  assert.ok(wreck.x > 190 && wreck.x < 260 && Math.abs(wreck.z - 141) < 10, 'on the route');
  for (const t of ours) {
    const d = Math.hypot(t.x - r.dests[t.id].x, t.z - r.dests[t.id].z);
    assert.ok(t.path === null && d < 0.3, `tank ${t.id} ${d.toFixed(1)} m from its slot`);
  }
});

/**
 * Side 0 (three tanks) ordered across a bridge whose deck is held by a side-1 tank with 1 hp;
 * side 0 destroys it there. Checks the driving rules every step (watchRules). Returns
 * {m, ours, wreck, dests, events}.
 */
function wreckOnBridge(level, deck, from, to, enemyKind = 'light') {
  const m = matchWith(level, [
    { side: 0, kind: 'heavy', x: from.x, z: from.z - 4 },
    { side: 0, kind: 'light', x: from.x, z: from.z + 4 },
    { side: 0, kind: 'heavy', x: from.x - 8, z: from.z },
    { side: 1, kind: enemyKind, x: deck.x, z: deck.z, heading: Math.PI, hp: 1 },
  ]);
  m.rng = () => 0;
  const ours = m.tanks.slice(0, 3);
  const r = orderMove(m, 0, ours.map((t) => t.id), to.x, to.z);
  assert.equal(r.ok, true);
  assert.equal(Object.keys(r.dests).length, 3);
  const events = [], check = watchRules(m, `bridge at x ${deck.x}`);
  for (let i = 0; i < 120 * 30; i++) {
    stepMatch(m);
    const now = drainEvents(m);
    check(now);
    events.push(...now);
  }
  const wreck = m.wrecks[0];
  assert.ok(wreck, 'the enemy on the deck was destroyed');
  assert.ok(Math.hypot(wreck.x - deck.x, wreck.z - deck.z) < 1e-9, 'the wreck stands on the deck');
  return { m, ours, wreck, dests: r.dests, events };
}

test('a wreck closing a bridge', (t) => {
  noPushing(t);
  const keep = RULES.chaseLeash; RULES.chaseLeash = 0; t.after(() => { RULES.chaseLeash = keep; }); // no chasing: the test holds the tanks where they stand
  // The single-file bridge: the wreck closes it. The tanks behind stop (their routes are cut
  // off: they give up, 'halted'), and a new order across is unreachable.
  const { m, ours, events } = wreckOnBridge(narrowLevel, { x: 240, z: 141 }, { x: 175, z: 141 }, { x: 310, z: 141 });
  assert.notEqual(regionAt(m.nav, 225, 141), regionAt(m.nav, 255, 141), 'the bridge is closed');
  for (const t of ours) {
    assert.equal(t.path, null, `tank ${t.id} stopped`);
    assert.ok(t.x < 240, `tank ${t.id} stayed west of the wreck`);
  }
  const halted = new Set(events.filter((e) => e.type === 'halted').map((e) => e.id));
  assert.ok(ours.every((t) => halted.has(t.id)), 'every tank under way gave up its order');
  assert.deepEqual(orderMove(m, 0, ours.map((t) => t.id), 310, 141), { ok: false, reason: 'unreachable' });
  assert.deepEqual(orderMove(m, 0, [ours[0].id], 310, 141), { ok: false, reason: 'unreachable' });
});

test('a wreck on the 14 m bridge: the tanks cross, or the grid says closed', (t) => {
  noPushing(t);
  const keep = RULES.chaseLeash; RULES.chaseLeash = 0; t.after(() => { RULES.chaseLeash = keep; }); // no chasing: the test holds the tanks where they stand
  // The grid and the bodies agree: either every tank gets across past the wreck, or the
  // wreck's footprint closes the bridge on the grid and an order across is unreachable.
  // Never the old failure: the grid open beside a wreck the bodies cannot pass.
  for (const kind of ['light', 'heavy']) for (const dz of [0, 3]) {
    const { m, ours, dests, events } = wreckOnBridge(bridgeLevel, { x: 260, z: 100 + dz }, { x: 205, z: 100 }, { x: 318, z: 104 }, kind);
    const arrived = ours.filter((t) => Math.hypot(t.x - dests[t.id].x, t.z - dests[t.id].z) < 0.3).length;
    const closed = regionAt(m.nav, 240, 100) !== regionAt(m.nav, 280, 100);
    const label = `${kind} wreck at z ${100 + dz}`;
    console.log(`# ${label} on the 14 m bridge: ${arrived} of 3 arrived, closed ${closed}, ${events.filter((e) => e.type === 'halted').length} halted`);
    for (const t of ours) assert.equal(t.path, null, `${label}: tank ${t.id} stopped`);
    if (closed) {
      assert.deepEqual(orderMove(m, 0, ours.map((t) => t.id), 318, 104), { ok: false, reason: 'unreachable' }, label);
      assert.ok(ours.every((t) => t.x < 260), `${label}: nobody crossed a closed bridge`);
    } else assert.equal(arrived, 3, `${label}: the grid says open, so every tank gets across`);
  }
});

// ---------------------------------------------------------------------------
// Attack orders

test('an ordered target is chased into range', () => {
  // A light tank 150 m from an enemy light tank; the enemy drives off, the attacker follows.
  const m = matchWith(flatLevel, [
    { side: 0, kind: 'light', x: 120, z: 141, hp: 1e9 },
    { side: 1, kind: 'light', x: 270, z: 141, heading: 0, hp: 1e9 },
  ]);
  const [a, b] = m.tanks;
  assert.deepEqual(orderAttack(m, 0, [a.id], b.id), { ok: true });
  assert.equal(a.target, b.id);
  stepMatch(m);
  assert.ok(a.path, 'out of range: it drives');
  orderMove(m, 1, [b.id], 330, 160);
  let inRange = null, shot = null;
  for (let i = 0; i < 60 * 30; i++) {
    stepMatch(m);
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (inRange === null && d <= RULES.light.range) inRange = i;
    if (drainEvents(m).some((e) => e.type === 'shot' && e.id === a.id && e.target === b.id)) shot ??= i;
  }
  assert.ok(inRange !== null, 'it got into range');
  assert.ok(shot !== null && shot >= inRange, 'and fired at its target');
  assert.equal(a.path, null, 'then it stands and fires');
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) <= RULES.light.range);
  assert.equal(a.target, b.id, 'the order holds while the target lives');
});

test('a group attack: every tank gets into range of the one target and fires at it', () => {
  // A block of tanks and one sturdy enemy that stands still, far off: three light and two
  // heavy tanks straight ahead of the target, and six light and two heavy at an angle.
  const cases = [
    { block: [[110, 133, 'light'], [110, 141, 'light'], [110, 149, 'light'], [100, 137, 'heavy'], [100, 145, 'heavy']], at: { x: 260, z: 141 } },
    { block: [[100, 125, 'light'], [108, 125, 'light'], [116, 125, 'light'], [124, 125, 'light'], [100, 133, 'light'], [108, 133, 'light'], [116, 133, 'heavy'], [124, 133, 'heavy']], at: { x: 250, z: 210 } },
  ];
  for (const { block, at } of cases) {
    const m = matchWith(flatLevel, [
      ...block.map(([x, z, kind]) => ({ side: 0, kind, x, z, hp: 1e9 })),
      { side: 1, kind: 'heavy', x: at.x, z: at.z, heading: Math.PI, hp: 1e9 },
    ]);
    const ours = m.tanks.slice(0, block.length), target = m.tanks[block.length];
    assert.deepEqual(orderAttack(m, 0, ours.map((t) => t.id), target.id), { ok: true });
    const events = run(m, 50);
    assert.deepEqual(events.filter((e) => e.type === 'halted'), [], `${block.length} tanks: nobody gave up`);
    for (const t of ours) {
      const d = Math.hypot(t.x - target.x, t.z - target.z), where = `${block.length} tanks: tank ${t.id} (${t.kind})`;
      assert.equal(t.target, target.id, `${where} keeps its order`);
      assert.ok(d <= RULES[t.kind].range, `${where} ${d.toFixed(1)} m from the target`);
      assert.ok(events.some((e) => e.type === 'shot' && e.id === t.id && e.target === target.id), `${where} fired at it`);
      assert.equal(t.path, null, `${where} stands`);
    }
  }
});

test('an ordered target is preferred over a nearer enemy; the order ends when the target dies', () => {
  const m = matchWith(flatLevel, [
    { side: 0, kind: 'heavy', x: 200, z: 141 },
    { side: 1, kind: 'light', x: 215, z: 141, hp: 1e9 }, // nearer
    { side: 1, kind: 'light', x: 245, z: 141, hp: RULES.heavy.damage }, // ordered, dies at the first hit
  ]);
  m.rng = () => 0;
  const [a, near, far] = m.tanks;
  assert.deepEqual(orderAttack(m, 0, [a.id], far.id), { ok: true });
  const events = run(m, 1.5);
  const shots = events.filter((e) => e.type === 'shot' && e.id === a.id);
  assert.equal(shots[0].target, far.id);
  assert.ok(m.wrecks.some((w) => w.id === far.id));
  assert.equal(a.target, null, 'target gone: the order is over');
  assert.equal(a.attackAngle, null);
  assert.equal(a.path, null);
  const after = run(m, 6, 45).filter((e) => e.type === 'shot' && e.id === a.id);
  assert.ok(after.length >= 1 && after.every((s) => s.target === near.id), 'then it fires at what is in range');
  assert.ok(near.hp < 1e9);
});

test('a move order ends an attack order; an attack order in range stops a moving tank', () => {
  const m = matchWith(flatLevel, [
    { side: 0, kind: 'light', x: 120, z: 141, hp: 1e9 },
    { side: 1, kind: 'light', x: 300, z: 141, hp: 1e9 },
    { side: 1, kind: 'heavy', x: 140, z: 155, hp: 1e9 },
  ]);
  const [a, far, near] = m.tanks;
  orderAttack(m, 0, [a.id], far.id);
  stepMatch(m);
  assert.ok(a.path);
  assert.equal(orderMove(m, 0, [a.id], 120, 170).ok, true);
  assert.equal(a.target, null);
  run(m, 1);
  assert.ok(a.path && Math.abs(a.dest.x - 120) < 1e-9 && Math.abs(a.dest.z - 170) < 1e-9, 'it drives to the move order');
  // Now order an attack on the heavy, within range: the tank brakes to a stop and fires.
  assert.ok(Math.hypot(a.x - near.x, a.z - near.z) <= RULES.light.range);
  orderAttack(m, 0, [a.id], near.id);
  const events = run(m, 4);
  assert.equal(a.path, null);
  assert.equal(a.speed, 0);
  assert.ok(events.some((e) => e.type === 'shot' && e.id === a.id && e.target === near.id));
});

test('orderAttack refuses bad orders without a change', () => {
  const m = hqMatch(flatLevel, buildNavGrid(flatLevel), { mode: 'duel', seed: 1 });
  const mine = m.tanks.filter((t) => t.side === 0), theirs = m.tanks.filter((t) => t.side === 1);
  const bad = { ok: false, reason: 'invalid' };
  assert.deepEqual(orderAttack(m, 0, [theirs[0].id], mine[0].id), bad, 'the other side\'s tanks');
  assert.deepEqual(orderAttack(m, 0, [9999, -1, '1', null, undefined, 1.5], theirs[0].id), bad);
  assert.deepEqual(orderAttack(m, 0, [], theirs[0].id), bad);
  assert.deepEqual(orderAttack(m, 0, 'all', theirs[0].id), bad);
  assert.deepEqual(orderAttack(m, 0, null, theirs[0].id), bad);
  assert.deepEqual(orderAttack(m, 0, [mine[0].id], mine[1].id), bad, 'an own tank as target');
  assert.deepEqual(orderAttack(m, 0, [mine[0].id], 9999), bad, 'an unknown target');
  assert.deepEqual(orderAttack(m, 0, [mine[0].id], String(theirs[0].id)), bad);
  assert.deepEqual(orderAttack(m, 0, [mine[0].id], undefined), bad);
  theirs[1].hp = 0;
  assert.deepEqual(orderAttack(m, 0, [mine[0].id], theirs[1].id), bad, 'a dead target');
  mine[1].hp = 0;
  assert.deepEqual(orderAttack(m, 0, [mine[1].id], theirs[0].id), bad, 'a dead attacker');
  assert.deepEqual(orderAttack(m, 7, [mine[0].id], theirs[0].id), bad, 'no such side');
  assert.ok(m.tanks.every((t) => t.target === null && t.path === null));
  const r = orderAttack(m, 0, [theirs[0].id, mine[0].id, 9999, mine[1].id, mine[0].id], theirs[0].id);
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(m.tanks.filter((t) => t.target !== null).map((t) => t.id), [mine[0].id]);
});

test('a chase that cannot get through gives up its order', () => {
  // The target across the channel with no bridge: the attacker cannot reach it.
  const level = fixtureLevel({ channel: { x: 240 } });
  const m = matchWith(level, [{ side: 0, kind: 'light', x: 180, z: 141 }, { side: 1, kind: 'light', x: 320, z: 141 }]);
  const [a, b] = m.tanks;
  assert.deepEqual(orderAttack(m, 0, [a.id], b.id), { ok: true });
  assert.deepEqual(m.events, [], 'the order itself plans nothing and gives up nothing');
  const events = run(m, 2);
  assert.deepEqual(events.filter((e) => e.id === a.id), [{ step: 0, type: 'halted', id: a.id }]);
  assert.equal(a.target, null); assert.equal(a.attackAngle, null); assert.equal(a.path, null);
});

test('an unreachable target across water: the attacker fires from the near bank or gives up, never waits forever', () => {
  // A water band 28 m wide (x 228 to 256); a light attacker west of it, a sturdy light target
  // across it, scanned in 0.05 m steps across the light's 30 m range from the near bank (the
  // edge where a chase's end lies just inside or just outside the range), on two lines.
  const level = fixtureLevel({ shape: (x, z, h) => (x > 228 && x < 256 ? -3 : h) });
  let fires = 0, gives = 0;
  for (const tz of [141, 150]) for (let k = 0; k <= 160; k++) {
    const tx = 255 + k * 0.05;
    const m = matchWith(level, [{ side: 0, kind: 'light', x: 180, z: 141, hp: 1e9 }, { side: 1, kind: 'light', x: tx, z: tz, hp: 1e9 }]);
    const [a, b] = m.tanks;
    assert.deepEqual(orderAttack(m, 0, [a.id], b.id), { ok: true });
    let fired = false, gaveUp = false;
    for (let i = 0; i < 40 * 30 && !fired && !gaveUp; i++) {
      stepMatch(m);
      for (const e of drainEvents(m)) {
        if (e.type === 'shot' && e.id === a.id && e.target === b.id) fired = true;
        if (e.type === 'halted' && e.id === a.id) gaveUp = true;
      }
    }
    const where = `target at (${tx.toFixed(2)}, ${tz}): attacker at (${a.x.toFixed(2)}, ${a.z.toFixed(2)})`;
    assert.ok(fired || gaveUp, `${where}: neither fired nor gave up in 40 s`);
    if (fired) fires++;
    else { gives++; assert.equal(a.target, null, `${where}: gave up its order`); }
  }
  assert.ok(fires > 0 && gives > 0, `both outcomes seen (${fires} fired, ${gives} gave up)`);
});

test('a chase held up too long gives up the attack order; a tank with an attack order does not give way', () => {
  // The single-file bridge, its deck held by a sturdy enemy heavy that never gives way; the
  // attacker's target waits beyond it, out of range.
  const m = matchWith(narrowLevel, [
    { side: 0, kind: 'light', x: 195, z: 141, hp: 1e9 },
    { side: 1, kind: 'heavy', x: 240, z: 141, hp: 1e9 },
    { side: 1, kind: 'light', x: 300, z: 141, hp: 1e9 },
  ]);
  const [a, , target] = m.tanks;
  assert.deepEqual(orderAttack(m, 0, [a.id], target.id), { ok: true });
  const events = run(m, 30);
  const halted = events.filter((e) => e.type === 'halted' && e.id === a.id);
  assert.equal(halted.length, 1, 'it gave up once, and did not plan the chase again');
  assert.equal(a.target, null); assert.equal(a.path, null);
  assert.ok(a.x < 240);

  // A side-0 heavy on the deck attacking an enemy in range is busy: a friendly mover behind
  // it waits and gives up rather than move it.
  const n = matchWith(narrowLevel, [
    { side: 0, kind: 'heavy', x: 240, z: 141, hp: 1e9 },
    { side: 0, kind: 'light', x: 195, z: 141, hp: 1e9 },
    { side: 1, kind: 'light', x: 280, z: 160, hp: 1e9 },
  ]);
  const [busy, mover, enemy] = n.tanks;
  assert.deepEqual(orderAttack(n, 0, [busy.id], enemy.id), { ok: true });
  assert.equal(orderMove(n, 0, [mover.id], 300, 141).ok, true);
  const later = run(n, 30);
  assert.equal(busy.x, 240, 'the attacking tank stayed put');
  assert.equal(busy.target, enemy.id);
  assert.ok(later.some((e) => e.type === 'halted' && e.id === mover.id), 'the mover gave up');
  assert.ok(later.some((e) => e.type === 'shot' && e.id === busy.id && e.target === enemy.id));
});

test('a tank that gives up its route with the target in range keeps the attack order', () => {
  // The heavy attacker is ordered at a target 70 m off; an idle friendly heavy on the
  // single-file deck blocks it 50 m from the target, in range, so it gives up its route there.
  const m = matchWith(narrowLevel, [
    { side: 0, kind: 'heavy', x: 205, z: 141, hp: 1e9 },
    { side: 0, kind: 'heavy', x: 240, z: 141, hp: 1e9 },
    { side: 1, kind: 'light', x: 286, z: 141, hp: 1e9 },
  ]);
  const [a, blocker, target] = m.tanks;
  orderAttack(m, 0, [blocker.id], target.id); // busy: it does not give way
  orderAttack(m, 0, [a.id], target.id);
  const events = run(m, 25);
  const d = Math.hypot(a.x - target.x, a.z - target.z);
  assert.ok(d <= effectiveRange(m, a, target), `in range (${d.toFixed(1)} m)`);
  assert.equal(a.target, target.id, 'the order holds');
  assert.ok(events.filter((e) => e.type === 'shot' && e.id === a.id).every((e) => e.target === target.id));
});

test('route searches: one a step over all tanks, served in turn', () => {
  // The queue on its own: two tanks asking every step take turns, a head that stops asking
  // leaves, ids of dead tanks are dropped.
  const fake = { tanks: [{ id: 1, hp: 1 }, { id: 2, hp: 1 }, { id: 3, hp: 1 }], plans: createPlans() };
  const served = [];
  for (let step = 0; step < 6; step++) {
    startPlans(fake);
    for (const t of [fake.tanks[0], fake.tanks[1]]) if (askPlan(fake, t)) served.push(`${step}:${t.id}`);
    endPlans(fake);
  }
  assert.deepEqual(served, ['0:1', '1:2', '2:1', '3:2', '4:1', '5:2']);
  assert.deepEqual(fake.plans.queue, [1], 'tank 1 waits for step 6');
  startPlans(fake);
  assert.equal(askPlan(fake, fake.tanks[2]), false, 'tank 3 asks first but 1 is next');
  assert.equal(askPlan(fake, fake.tanks[0]), true);
  endPlans(fake);
  assert.deepEqual(fake.plans.queue, [3]);
  startPlans(fake); askPlan(fake, fake.tanks[1]); endPlans(fake); // 3 does not ask: it leaves, 2 waits
  assert.deepEqual(fake.plans.queue, [2]);
  fake.tanks[1].hp = 0;
  startPlans(fake);
  assert.deepEqual(fake.plans.queue, [], 'a dead tank leaves the queue');

  // In a match: a group attack of eight starts one chase per step, and the attack orders of
  // side 1 (higher ids) are not starved by side 0's.
  const m = matchWith(flatLevel, [
    ...Array.from({ length: 6 }, (_, i) => ({ side: 0, kind: 'light', x: 100 + (i % 3) * 8, z: 125 + Math.floor(i / 3) * 8, hp: 1e9 })),
    ...Array.from({ length: 6 }, (_, i) => ({ side: 1, kind: 'light', x: 380 - (i % 3) * 8, z: 125 + Math.floor(i / 3) * 8, hp: 1e9 })),
  ]);
  const zero = m.tanks.filter((t) => t.side === 0), one = m.tanks.filter((t) => t.side === 1);
  orderAttack(m, 0, zero.map((t) => t.id), one[0].id);
  orderAttack(m, 1, one.map((t) => t.id), zero[0].id);
  assert.ok(m.tanks.every((t) => t.chase === null), 'the orders plan nothing themselves');
  const order = [];
  for (let i = 0; i < 12; i++) {
    const before = m.tanks.filter((t) => t.chase !== null).length;
    stepMatch(m);
    const planned = m.tanks.filter((t) => t.chase !== null);
    assert.ok(planned.length - before <= 1, `step ${i}: ${planned.length - before} chases planned`);
    for (const t of planned) if (!order.includes(t.id)) order.push(t.id);
  }
  assert.equal(order.length, 12, 'all twelve planned within twelve steps');
});

test('matchBusy with combat off ignores attack orders', () => {
  const m = hqMatch(flatLevel, buildNavGrid(flatLevel), { mode: 'sandbox', seed: 1, combat: false });
  m.tanks = [createTank({ id: 1, side: 0, kind: 'heavy', x: 200, z: 141 }), createTank({ id: 2, side: 1, kind: 'heavy', x: 220, z: 141 })];
  m.tanks[0].target = 2;
  assert.equal(matchBusy(m), false);
});

test('a crowd fight with combat on keeps the driving rules', () => {
  // Two groups of eight with real hp ordered through each other, on open ground and over the
  // 14 m bridge: wrecks appear inside moving crowds. Every step: no overlap, no tank within a
  // wreck's clearance, never into blocked ground (only a growing footprint may catch one, and
  // it is out within STRANDED_LIMIT s), never 10 s still with a path.
  const cases = [
    { level: flatLevel, a: { x: 150, z: 131 }, b: { x: 330, z: 141 }, destA: { x: 300, z: 141 }, destB: { x: 170, z: 141 } },
    { level: bridgeLevel, a: { x: 190, z: 108.5 }, b: { x: 330, z: 96.5 }, destA: { x: 318, z: 104 }, destB: { x: 200, z: 112 } },
  ];
  for (const [k, c] of cases.entries()) for (const seed of [1, 2]) {
    const at = [];
    for (let i = 0; i < 8; i++) at.push({ side: 0, kind: i % 2 ? 'light' : 'heavy', x: c.a.x + (i % 4) * 8, z: c.a.z + Math.floor(i / 4) * 8 });
    for (let i = 0; i < 8; i++) at.push({ side: 1, kind: i % 2 ? 'light' : 'heavy', x: c.b.x - (i % 4) * 8, z: c.b.z + Math.floor(i / 4) * 8 });
    const m = matchWith(c.level, at, seed);
    const ids = (side) => m.tanks.filter((t) => t.side === side).map((t) => t.id);
    assert.equal(orderMove(m, 0, ids(0), c.destA.x, c.destA.z).ok, true);
    assert.equal(orderMove(m, 1, ids(1), c.destB.x, c.destB.z).ok, true);
    const check = watchRules(m, `crowd ${k} seed ${seed}`);
    let shots = 0;
    for (let i = 0; i < 120 * 30; i++) {
      stepMatch(m);
      const events = drainEvents(m);
      shots += events.filter((e) => e.type === 'shot').length;
      check(events);
    }
    assert.ok(m.wrecks.length >= 2 && shots > 20, `crowd ${k} seed ${seed}: they fought (${shots} shots, ${m.wrecks.length} wrecks)`);
    console.log(`# crowd ${k} seed ${seed}: ${shots} shots, ${m.wrecks.length} wrecks, ${m.tanks.length} left`);
  }
});

// ---------------------------------------------------------------------------
// The match as a whole

test('same seed, same orders gives the same match', () => {
  const play = (seed) => {
    const level = bridgeLevel;
    const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed });
    const ids = (side) => m.tanks.filter((t) => t.side === side).map((t) => t.id);
    orderMove(m, 0, ids(0), 200, 120); orderMove(m, 1, ids(1), 215, 135);
    const events = run(m, 30);
    const enemy = m.tanks.find((t) => t.side === 1);
    if (enemy) orderAttack(m, 0, ids(0), enemy.id);
    events.push(...run(m, 40, 900));
    damageStructure(m, hqOf(m, 1), 900, null); m.time = RULES.matchTime - SIM_DT; // the clock decides: the side whose buildings took more damage loses
    events.push(...run(m, 0.1, 2000));
    return { m, events };
  };
  const a = play(42), b = play(42);
  const shots = a.events.filter((e) => e.type === 'shot').length;
  assert.ok(shots > 10, `the sides fought (${shots} shots)`);
  assert.ok(a.events.some((e) => e.type === 'miss') && a.events.some((e) => e.type === 'hit'));
  // The clock decides the duel at the end (the base-kill rules, result.js); the steps after
  // the result are no-ops, so the twins are compared up to and including the result.
  console.log(`# seeded duel: ${shots} shots, ${a.m.wrecks.length} wrecks, ${a.m.craters.length} craters, result ${JSON.stringify(a.m.result)} at ${a.m.time.toFixed(1)} s`);
  assert.deepEqual(a.m.result, { winner: 0, reason: 'damage' });
  assert.deepEqual(a.m.result, b.m.result);
  assert.deepEqual(a.events, b.events);
  assert.deepEqual(a.m.tanks, b.m.tanks);
  assert.deepEqual(a.m.wrecks, b.m.wrecks);
  assert.deepEqual(a.m.shells, b.m.shells);
  assert.deepEqual(a.m.craters, b.m.craters);
  assert.equal(a.m.time, b.m.time);
  assert.deepEqual(a.m.nav.speed, b.m.nav.speed);
  assert.deepEqual(a.m.nav.region, b.m.nav.region);
  assert.equal(a.m.rng(), b.m.rng());
  // Another seed gives another fight.
  assert.notDeepEqual(play(43).events, a.events);
});

test('matchBusy: moving, turning, shells in flight, targets and enemies in range', () => {
  // The start (a sandbox: a duel is busy until its result, its clock runs; result.test.js):
  // bases far apart, nobody moving.
  const start = hqMatch(flatLevel, buildNavGrid(flatLevel), { mode: 'sandbox', seed: 1 });
  assert.equal(matchBusy(start), false);
  orderMove(start, 0, [start.tanks[0].id], 150, 141);
  assert.equal(matchBusy(start), true, 'a tank with a path');

  // Enemies in range, before any step (a match that was never stepped still wakes).
  const m = matchWith(flatLevel, [{ side: 0, kind: 'heavy', x: 200, z: 141 }, { side: 1, kind: 'light', x: 230, z: 161, hp: 1 }]);
  assert.equal(matchBusy(m), true, 'an enemy in range');
  m.rng = () => 0;
  let wasShell = false, wasTurning = false, quiet = null;
  for (let i = 0; i < 20 * 30 && quiet === null; i++) {
    stepMatch(m);
    if (m.shells.length) { wasShell = true; assert.equal(matchBusy(m), true, 'a shell in flight'); }
    const [a] = m.tanks;
    if (m.wrecks.length && a.turret !== a.heading) { wasTurning = true; assert.equal(matchBusy(m), true, 'a turret turning back'); }
    if (!matchBusy(m)) quiet = i;
  }
  assert.ok(wasShell && m.wrecks.length === 1);
  assert.ok(quiet !== null, 'busy ends once the enemy is gone, its shells have landed and the turret is back');
  assert.ok(wasTurning, 'the turret turned back after the kill');
  assert.equal(m.tanks[0].turret, m.tanks[0].heading);

  // A turret off its hull with nothing to aim at turns back: busy until it is home.
  const t = matchWith(flatLevel, [{ side: 0, kind: 'light', x: 200, z: 141 }]);
  t.tanks[0].turret = 1;
  assert.equal(matchBusy(t), true);
  run(t, 2);
  assert.equal(t.tanks[0].turret, t.tanks[0].heading);
  assert.equal(matchBusy(t), false);

  // A tank with an attack order is busy even when its target is out of range.
  const o = matchWith(flatLevel, [{ side: 0, kind: 'light', x: 120, z: 141 }, { side: 1, kind: 'light', x: 300, z: 141 }]);
  assert.equal(matchBusy(o), false);
  orderAttack(o, 0, [o.tanks[0].id], o.tanks[1].id);
  assert.equal(matchBusy(o), true);
});

test('createMatch combat: false leaves combat out (driving tests)', () => {
  const m = hqMatch(flatLevel, buildNavGrid(flatLevel), { mode: 'sandbox', seed: 1, combat: false });
  m.tanks = [createTank({ id: 1, side: 0, kind: 'heavy', x: 200, z: 141 }), createTank({ id: 2, side: 1, kind: 'heavy', x: 220, z: 141 })];
  assert.deepEqual(run(m, 5), []);
  assert.deepEqual(m.shells, []);
});

// ---- Soot (src/sim/hq.js addSoot): one permanent mark per explosion
test('a destroyed tank adds one soot mark at its place with r = soot.factor * bodyRadius and a soot event', () => {
  const m = matchWith(fixtureLevel(), [{ side: 0, kind: 'heavy', x: 100, z: 100 }, { side: 1, kind: 'light', x: 140, z: 100 }]);
  m.tanks[0].hp = 1;
  m.shells.push({ id: 900, from: { x: 140, y: 5, z: 100 }, to: { x: 100, y: 1, z: 100 }, t0: 0, flight: 0, hit: true, shooter: m.tanks[1].id, target: m.tanks[0].id, damage: 50 });
  stepMatch(m);
  const ev = drainEvents(m);
  assert.deepEqual(m.soot, [{ x: 100, z: 100, r: RULES.soot.factor * RULES.heavy.bodyRadius }]);
  assert.deepEqual(ev.filter((e) => e.type === 'soot'), [{ type: 'soot', x: 100, z: 100, r: RULES.soot.factor * RULES.heavy.bodyRadius }]);
});

test('RULES.soot has factor 1.3, hq 14 and structure 8', () => {
  assert.deepEqual(RULES.soot, { factor: 1.3, hq: 14, structure: 8 });
});
