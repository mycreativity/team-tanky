// island_04's props (tools/blender/kit/desert.py, #217): files, metadata and the tables that repeat them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { propBlocks } from '../src/world/level.js';
import { hasFarModel } from '../src/render/props_layout.js';

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const KINDS = ['palm_a', 'palm_b', 'palm_c', 'house_adobe_a', 'house_adobe_b', 'house_adobe_ruin', 'lighthouse', 'watchtower_ruin',
  'shipwreck', 'pier_old', 'rock_desert_a', 'rock_desert_b'];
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
