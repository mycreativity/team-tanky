// Line of sight (polish task 18; src/sim/sight.js, combat.js): a tank fires only at what it
// sees. The line from the shooter's muzzle to the target's hull must clear the terrain (sampled
// every metre), the blocking rocks and structures (collider circles with a height, or boxes) and
// the wrecks; trees do not block. Auto-fire picks only targets in sight, and an attack order
// on a target out of sight makes the tank drive until it sees it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { BASE_HQ, sampleHeight } from '../src/world/level.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { matchBusy, orderAttack } from '../src/sim/combat.js';
import { PROP_TOP, TREES_BLOCK, blockerShapes, canSee, lineClear } from '../src/sim/sight.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { modelMeshesFromGlb } from './helpers/model_sizes.js';
import { hqMatch } from './helpers/hq.js';

const Z = 141;
/** A ridge `h` metres high along z at x = 240 (Gaussian across, 6 m), on open grass at 1.5 m. */
const ridge = (h, extra = {}) => fixtureLevel({ rise: false, pocket: false, shape: (x, z, g) => g + h * Math.exp(-(((x - 240) / 6) ** 2)), ...extra });
const flat = fixtureLevel({ rise: false, pocket: false });
const tank = (kind, x, z = Z) => ({ kind, x, z });

/** A sandbox match on `level` with the tanks `specs` ({side, kind, x, z, heading?, hp?}) in place of the starting ones. */
function matchWith(level, specs) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  m.tanks = specs.map(({ hp, ...s }) => {
    const t = createTank({ id: m.nextId++, heading: 0, ...s });
    if (hp !== undefined) t.hp = hp;
    return t;
  });
  return m;
}

function run(m, seconds) {
  const out = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepMatch(m);
    for (const e of drainEvents(m)) out.push({ ...e, at: m.time });
  }
  return out;
}

test('a ridge between two tanks blocks the line; over flat ground it is clear', () => {
  const level = ridge(6);
  assert.equal(canSee(level, tank('heavy', 215), tank('heavy', 265)), false, 'the ridge hides them from each other');
  assert.equal(canSee(level, tank('heavy', 265), tank('heavy', 215)), false, 'both ways');
  assert.equal(canSee(flat, tank('heavy', 215), tank('heavy', 265)), true, 'flat ground: clear');
  // A low swell (1 m) does not hide a hull from a muzzle 2.4 m up.
  assert.equal(canSee(ridge(1), tank('heavy', 215), tank('heavy', 265)), true, 'a low swell does not hide');
});

test('a shooter on a hill sees over a crest that blocks one below', () => {
  // A 4 m crest at x 240 hides the target at x 265 from a tank at x 200 on the flat; the same
  // tank on a 10 m hill (top at x 200) sees over it.
  const crest = (x, z, g) => g + 4 * Math.exp(-(((x - 240) / 5) ** 2));
  const low = fixtureLevel({ rise: false, pocket: false, shape: crest });
  const high = fixtureLevel({ rise: false, pocket: false, shape: (x, z, g) => crest(x, z, g) + 10 * Math.exp(-(((x - 200) ** 2 + (z - Z) ** 2) / 15 ** 2)) });
  assert.ok(sampleHeight(high, 200, Z) - sampleHeight(low, 200, Z) > 9.9, 'the hill');
  assert.equal(canSee(low, tank('heavy', 200), tank('light', 265)), false, 'from below the crest hides it');
  assert.equal(canSee(high, tank('heavy', 200), tank('light', 265)), true, 'from the hill it shows');
  assert.equal(canSee(high, tank('light', 265), tank('heavy', 200)), true, 'and the tank below sees the hill top');
});

test('a rock formation blocks the line; a tree does not', () => {
  const rock = fixtureLevel({ rise: false, pocket: false, props: [{ kind: 'rock_tor_a', x: 240, z: Z }] });
  const pine = fixtureLevel({ rise: false, pocket: false, props: [{ kind: 'pine_tall_a', x: 240, z: Z }] });
  assert.equal(canSee(rock, tank('heavy', 215), tank('heavy', 265)), false, 'the tor hides them');
  assert.equal(canSee(rock, tank('heavy', 215, Z + 20), tank('heavy', 265, Z + 20)), true, 'beside the tor: clear');
  assert.equal(TREES_BLOCK, false, 'the ruling: trees give cover, not a wall');
  assert.equal(canSee(pine, tank('heavy', 215), tank('heavy', 265)), true, 'a pine does not block');
  assert.ok(blockerShapes(pine).length === 0 && blockerShapes(rock).length === 1);
  // A shell flies over a low rock: the coast rock (3.8 m) hides a hull right behind it, not one far beyond.
  const coast = fixtureLevel({ rise: false, pocket: false, props: [{ kind: 'rock_coast_b', x: 220, z: Z }] });
  assert.equal(canSee(coast, tank('heavy', 160), tank('heavy', 224)), false, 'right behind the rock: hidden');
});

test('blockers: boxes with a height (the hook for buildings), and wrecks', () => {
  // A 16 x 12 m building, 7 m high, turned 30 degrees, between the tanks (level.sightShapes).
  const level = fixtureLevel({ rise: false, pocket: false });
  level.sightShapes = [{ x: 240, z: Z, hw: 8, hd: 6, rot: Math.PI / 6, top: sampleHeight(level, 240, Z) + 7 }];
  assert.equal(canSee(level, tank('heavy', 215), tank('heavy', 265)), false, 'the building hides them');
  assert.equal(canSee(level, tank('heavy', 215, Z + 14), tank('heavy', 265, Z + 14)), true, 'beside it: clear');
  // Over it from high up: a line 12 m up crosses it clear.
  const g = sampleHeight(level, 200, Z);
  assert.equal(lineClear(level, { x: 200, y: g + 12, z: Z }, { x: 280, y: g + 12, z: Z }), true, 'over the roof');
  // A wreck hides a hull right behind it from a muzzle at its height, not one far beyond.
  const wreck = [{ x: 240, z: Z, kind: 'heavy' }];
  assert.equal(canSee(flat, tank('light', 220), tank('light', 243), wreck), false, 'right behind the wreck: hidden');
  // Far beyond it, seen over it from a muzzle above its top (the light's, 2.25 m; since the task 16
  // models the heavy's muzzle is 1.8 m, level with a wreck's top, so a wreck blocks its line).
  assert.equal(canSee(flat, tank('light', 200), tank('heavy', 300), wreck), true, 'far beyond it, seen over it');
  assert.equal(canSee(flat, tank('heavy', 200), tank('heavy', 300), wreck), false, 'not from a heavy\'s lower muzzle');
});

test('a base building blocks the line: its footprint along its heading, up to its roof', () => {
  // A base (BASE_HQ 12 m long, 16 m wide, 3.6 m high) turned to face +z: its length runs along z.
  const level = fixtureLevel({ rise: false, pocket: false });
  level.baseSites = [{ side: 0, x: 240, z: Z, heading: Math.PI / 2, ...BASE_HQ }];
  assert.equal(blockerShapes(level).length, 1, 'one box');
  for (const kind of ['light', 'heavy']) {
    assert.equal(canSee(level, tank(kind, 215), tank(kind, 265)), false, `${kind}: the building hides the tanks`);
    assert.equal(canSee(level, tank(kind, 215, Z + 5), tank(kind, 265, Z + 5)), false, `${kind}: 5 m off its centre along its length: still hidden`);
    assert.equal(canSee(level, tank(kind, 215, Z + 7), tank(kind, 265, Z + 7)), true, `${kind}: past its end (6 m): clear`);
  }
  // From high up a line clears its roof.
  const g = sampleHeight(level, 240, Z);
  assert.equal(lineClear(level, { x: 200, y: g + 4, z: Z }, { x: 280, y: g + 4, z: Z }), true, 'over the roof');
});

test('PROP_TOP is the height of every blocking model above its origin', () => {
  for (const [kind, top] of Object.entries(PROP_TOP)) {
    const parts = modelMeshesFromGlb(kind);
    assert.ok(parts, `${kind}.glb exists`);
    let max = -Infinity;
    for (const p of parts) for (let i = 1; i < p.positions.length; i += 3) max = Math.max(max, p.positions[i]);
    assert.ok(Math.abs(max - top) < 0.01, `${kind}: ${top} m, the model ${max.toFixed(2)} m`);
  }
});

test('auto-fire ignores a target out of sight', () => {
  for (const [level, fires] of [[ridge(6), false], [flat, true]]) {
    const m = matchWith(level, [
      { side: 0, kind: 'heavy', x: 215, z: Z, heading: 0 },
      { side: 1, kind: 'heavy', x: 265, z: Z, heading: Math.PI },
    ]);
    const shots = run(m, 4).filter((e) => e.type === 'shot');
    assert.equal(shots.length > 0, fires, fires ? 'over flat ground they fight' : 'behind the ridge nobody fires');
    // Both in range: only in sight wakes the page.
    m.shells.length = 0;
    for (const t of m.tanks) { t.turret = t.heading; t.reload = 0; }
    assert.equal(matchBusy(m), fires, 'matchBusy counts only enemies in sight');
  }
});

test('an attack order on a target out of sight: the tank turns its turret, drives until it sees it, then fires', () => {
  const level = ridge(6);
  const m = matchWith(level, [
    { side: 0, kind: 'heavy', x: 212, z: Z, heading: 0 },
    { side: 1, kind: 'light', x: 262, z: Z, heading: Math.PI, hp: 1e9 },
  ]);
  const [me, foe] = m.tanks;
  assert.ok(Math.hypot(foe.x - me.x, foe.z - me.z) < RULES.heavy.range, 'in range');
  assert.equal(canSee(level, me, foe), false, 'but hidden');
  assert.equal(orderAttack(m, 0, [me.id], foe.id).ok, true);
  let firstShot = null, sawAt = null, drove = 0, blindShots = 0;
  for (let i = 0; i < 30 * 40 && firstShot === null; i++) {
    const x = me.x;
    stepMatch(m);
    drove += Math.abs(me.x - x);
    if (me.sight && sawAt === null) sawAt = m.time;
    for (const e of drainEvents(m)) {
      if (e.type !== 'shot' || e.id !== me.id) continue;
      firstShot ??= m.time;
      if (!canSee(level, me, foe)) blindShots++;
    }
    if (i === 15) {
      assert.equal(me.sight, false, 'the ring shows no sight');
      assert.ok(me.path, 'it drives towards the target');
    }
  }
  assert.ok(firstShot !== null, 'it fires once it sees the target');
  assert.ok(sawAt !== null && sawAt <= firstShot + 1e-9, `it saw the target (at ${sawAt?.toFixed(1)} s) before it fired (${firstShot?.toFixed(1)} s)`);
  assert.ok(drove > 3, `it drove ${drove.toFixed(1)} m to see`);
  assert.equal(blindShots, 0, 'never a shot without sight');
  assert.equal(me.target, foe.id, 'the order holds');
  console.log(`# hidden target: drove ${drove.toFixed(1)} m, saw it after ${sawAt.toFixed(1)} s, first shot at ${firstShot.toFixed(1)} s`);
});
