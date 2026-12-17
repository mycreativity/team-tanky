// island_04's props (tools/blender/kit/desert.py, #217): files, metadata and the tables that repeat them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fixtureLevel } from '../tools/level_fixture.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { orderMove, stepMatch } from '../src/sim/match.js';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { amongTrees } from '../src/sim/combat.js';
import { detonate, snapshot } from '../src/sim/destruction.js';
import { blockerShapes } from '../src/sim/sight.js';
import { propsUnder } from '../src/sim/structures.js';
import { isTreeKind, propBlocks } from '../src/world/level.js';
import { hasFarModel } from '../src/render/props_layout.js';
import { hqMatch } from './helpers/hq.js';

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const KINDS = ['palm_a', 'palm_b', 'palm_c', 'house_adobe_a', 'house_adobe_b', 'house_adobe_ruin', 'lighthouse', 'watchtower_ruin',
  'shipwreck', 'pier_old'];
const lib = readFileSync(path('tools/blender/level_lib.py'), 'utf8');

for (const kind of KINDS) {
  test(`desert kit: ${kind} blocks, has its models, and level_lib's colliders are its metadata's`, () => {
    const meta = JSON.parse(readFileSync(path(`assets/models/${kind}.json`), 'utf8'));
    assert.equal(propBlocks(kind), true);
    assert.equal(hasFarModel(kind), true);
    for (const f of [kind, `${kind}_far`]) assert.equal(readFileSync(path(`assets/models/${f}.glb`)).readUInt32LE(0), 0x46546c67);
    const row = lib.match(new RegExp(`"${kind}": \\[([^\\]]*)\\]`));
    if (kind.startsWith('palm_')) { assert.equal(row, null, 'a palm is one circle, its trunk'); assert.deepEqual(meta.colliders, [[0, 0, 0.5]]); return; }
    const circles = [...row[1].matchAll(/\(([^)]*)\)/g)].map((m) => m[1].split(',').map(Number));
    assert.deepEqual(circles, meta.colliders);
  });
}

test('palms are trees by the pines\' rules: the same wood of palms and of pines falls, shatters, hides and clears alike', () => {
  for (const kind of ['palm_a', 'palm_b', 'palm_c', 'pine_dense_a']) assert.ok(isTreeKind(kind), kind);
  for (const kind of ['bush_a', 'house_adobe_a', 'rock_tor_a']) assert.ok(!isTreeKind(kind), kind);
  const run = (kind) => {
    const at = [[236, 139], [244, 141], [240, 147], [262, 141], [266, 141], [290, 120]];
    const level = fixtureLevel({
      cliffs: [{ x0: 260, x1: 264, z0: 0, z1: 136 }, { x0: 260, x1: 264, z0: 146, z1: 400 }], // a gap closed by the palm at (262, 141)
      props: at.map(([x, z]) => ({ kind, x, z, radius: 0.5 })),
    });
    const m = hqMatch(level, buildNavGrid(level), { combat: false, scrap: false, seed: 3 });
    const cover = amongTrees(level, 240, 142), sight = blockerShapes(level).length;
    const cleared = propsUnder(level, { x: 290, z: 120, length: 6, width: 6, heading: 0 }).trees.length;
    const bison = createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: 252, z: 141, heading: 0 });
    m.tanks.push(bison);
    orderMove(m, 0, [bison.id], 280, 141);
    for (let i = 0; i < 12 / SIM_DT; i++) stepMatch(m);
    detonate(m, 240, 142, 'large');
    for (let i = 0; i < 3 / SIM_DT; i++) stepMatch(m);
    return { cover, sight, cleared, felled: m.felled, x: bison.x, state: JSON.parse(JSON.stringify(snapshot(m))) };
  };
  const pine = run('pine_dense_a'), palm = run('palm_a');
  assert.deepEqual(palm, pine);
  assert.ok(palm.cover && palm.sight === 0 && palm.cleared === 1, 'cover, no wall, cleared by a building');
  assert.ok(palm.felled.length >= 1, 'the Bison knocked one over');
});
