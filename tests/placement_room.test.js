// t69 (story 18): more room to place a building: a looser tilt, and the pines under a footprint are felled
// (deterministically: a pure function of the level and the footprint), a wood and a rock still refuse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockBases, buildNavGrid, relabelRegions } from '../src/world/navgrid.js';
import { BASE_HQ } from '../src/world/level.js';
import { hexCenter, worldToHex } from '../src/world/hexgrid.js';
import { RULES } from '../src/sim/rules.js';
import { baseOf, createMatch } from '../src/sim/match.js';
import { canPlace, footprint, orderPlace, propsUnder, syncPlacementGrid } from '../src/sim/structures.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const SPOT = { x: 112, z: 150 }; // free ground 50 m east of HQ 0
const hex = (x, z) => { const { q, r } = worldToHex(x, z); return hexCenter(q, r); };

function sited(opts) {
  const l = fixtureLevel(opts);
  l.baseSites = [
    { side: 0, x: baseOf(l, 0).x - 30, z: baseOf(l, 0).z, heading: 0, ...BASE_HQ },
    { side: 1, x: baseOf(l, 1).x + 30, z: baseOf(l, 1).z, heading: Math.PI, ...BASE_HQ },
  ];
  return l;
}
const matchOn = (level) => { const m = createMatch(level, buildNavGrid(level), { opening: false, seed: 1, scrap: false }); m.money = [10000, 10000]; return m; };
const pine = (x, z) => ({ kind: 'pine_tall_a', x, z });
const home = hex(SPOT.x, SPOT.z);

test('the rules: a looser tilt and a smaller gap than before (t69)', () => {
  assert.ok(RULES.build.maxTilt >= 2 && RULES.build.minGap <= 2 && RULES.build.fellMax >= 3);
});

test('a ridge of 2 m under the workshop is allowed, one of 5 m refused', () => {
  for (const [k, want] of [[0.3, true], [0.7, false]]) { // a ridge across the footprint, k metres of rise per metre
    const m = matchOn(sited({ shape: (x, z, h) => h + k * Math.max(0, 9 - Math.abs(x - home.x)) }));
    const fp = footprint(m.level, 'workshop', home.x, home.z);
    if (want) assert.ok(canPlace(m, 0, 'workshop', fp.x, fp.z), '2 m of tilt');
    else assert.equal(canPlace(m, 0, 'workshop', fp.x, fp.z), false, 'steep');
  }
});

test('one pine under the footprint is felled, its cells come back, and the nav equals a grid built without it', () => {
  const level = sited({ props: [pine(home.x + 9, home.z + 3), pine(home.x - 5, home.z + 8)] });
  const m = matchOn(level);
  assert.ok(propsUnder(level, footprint(level, 'workshop', home.x, home.z)).trees.length >= 1);
  assert.ok(canPlace(m, 0, 'workshop', home.x, home.z));
  const before = Float32Array.from(m.nav.baseSpeed);
  const r = orderPlace(m, 0, 'workshop', home.x, home.z);
  assert.ok(r.ok);
  const gone = [...m.nav.felled];
  assert.ok(gone.length >= 1);
  const rest = { ...level, props: level.props.filter((p) => !m.nav.felled.has(p.id)) };
  const want = buildNavGrid(rest);
  blockBases(want, m.structures); relabelRegions(want);
  assert.deepEqual(m.nav.baseSpeed, want.speed, 'nav.baseSpeed = the grid without the felled trees, with the building');
  assert.deepEqual(m.nav.speed, want.speed);
  assert.ok(m.nav.baseSpeed.some((v, i) => v > 0 && before[i] === 0), 'some cell came back');
  // the page derives the same from the structures alone
  const pageNav = buildNavGrid(level);
  syncPlacementGrid(pageNav, pageNav.baseSpeed.slice(), m.structures, [], level);
  assert.deepEqual([...pageNav.felled], gone);
  assert.deepEqual(pageNav.baseSpeed, m.nav.baseSpeed);
});

test('felling is deterministic: two matches, the same placement, the same felled set and grid', () => {
  const level = sited({ props: [pine(home.x + 9, home.z + 3), pine(home.x - 5, home.z + 8), pine(home.x + 1, home.z - 9)] });
  const run = () => { const m = matchOn(level); orderPlace(m, 0, 'workshop', home.x, home.z); return m; };
  const a = run(), b = run();
  assert.deepEqual([...a.nav.felled], [...b.nav.felled]);
  assert.deepEqual(a.nav.baseSpeed, b.nav.baseSpeed);
});

test('a wood (more than fellMax pines) refuses, as does a rock; a pine just outside the margin is left standing', () => {
  const wood = [0, 1, 2, 3, 4, 5].map((i) => pine(home.x + 6 + (i % 3) * 2, home.z + (i < 3 ? 6 : -6)));
  assert.equal(canPlace(matchOn(sited({ props: wood })), 0, 'workshop', home.x, home.z), false);
  const rock = [{ kind: 'rock_tor_a', x: home.x + 10, z: home.z + 2 }];
  assert.equal(canPlace(matchOn(sited({ props: rock })), 0, 'workshop', home.x, home.z), false);
  const far = sited({ props: [pine(home.x + 40, home.z)] });
  assert.equal(propsUnder(far, footprint(far, 'workshop', home.x, home.z)).trees.length, 0);
  assert.equal(canPlace(matchOn(far), 0, 'workshop', home.x, home.z), true);
});

test('fellMax 0 turns the felling off: one pine in the way refuses', () => {
  const m = matchOn(sited({ props: [pine(home.x + 9, home.z + 3)] }));
  const was = RULES.build.fellMax;
  RULES.build.fellMax = 0;
  try { assert.equal(canPlace(m, 0, 'workshop', home.x, home.z), false); } finally { RULES.build.fellMax = was; }
});
