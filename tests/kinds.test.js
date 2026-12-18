// The "adding a kind" checklist: every kind in src/sim/kinds.js needs an entry in each place that lists kinds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KINDS, UNIT_KINDS, isVehicle, comingSoon } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { LIMITS } from '../src/sim/rules_limits.js';
import { EXPLAIN, GROUPS } from '../src/admin/groups.js';
import { UNIT_NAMES } from '../src/ui/names.js';
import { createStats } from '../src/sim/stats.js';
import { KIND_CODE, STAMP_PIVOT } from '../src/sim/drive.js';
import { KIND_NAMES } from '../src/render/wear_stamp.js';
import { ENGINE_TOP } from '../src/audio/ambience.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { BUY_KINDS } from '../src/ui/buy_panel.js';
import { UNITS, modelName, buyPicture } from '../src/render/model_files.js';

const has = (p) => fs.existsSync(new URL(`../${p}`, import.meta.url));

test('every kind has all its entries', () => {
  const codes = new Set();
  for (const kind of UNIT_KINDS) {
    const k = KINDS[kind];
    assert.ok(RULES[kind], `${kind}: RULES.${kind}`);
    for (const f of ['hp', 'speedFactor', 'bodyRadius', 'uphillK']) assert.equal(typeof RULES[kind][f], 'number', `${kind}: RULES.${kind}.${f}`);
    for (const t of ['cost', 'buildTime', 'vision']) assert.equal(typeof RULES[t][kind], 'number', `${kind}: RULES.${t}.${kind}`);
    for (const f of Object.keys(RULES[kind])) {
      assert.ok(LIMITS[`${kind}.${f}`], `${kind}: LIMITS ${kind}.${f}`);
      assert.ok(EXPLAIN[`${kind}.${f}`], `${kind}: EXPLAIN ${kind}.${f}`);
    }
    for (const t of ['cost', 'buildTime', 'vision']) assert.ok(LIMITS[`${t}.${kind}`], `${kind}: LIMITS ${t}.${kind}`);
    assert.ok(UNIT_NAMES[kind], `${kind}: UNIT_NAMES`);
    assert.ok(GROUPS[kind], `${kind}: admin GROUPS`);
    assert.ok(k.code >= 1 && k.code <= 15 && Number.isInteger(k.code), `${kind}: code 1..15`);
    assert.ok(!codes.has(k.code), `${kind}: code ${k.code} is used twice`);
    codes.add(k.code);
    assert.equal(KIND_CODE[kind], k.code, `${kind}: KIND_CODE`);
    assert.equal(KIND_NAMES[k.code], kind, `${kind}: wear_stamp KIND_NAMES[code]`);
    assert.equal(KIND_NAMES[(k.code + STAMP_PIVOT) & 15], kind, `${kind}: a pivot stamp decodes to the kind`);
    assert.ok(ENGINE_TOP[kind] > 0, `${kind}: ambience ENGINE_TOP`);
    if (k.model !== false) for (const p of [`assets/models/${modelName(UNITS, kind, 1)}.glb`, `assets/models/${modelName(UNITS, kind, 2)}.glb`, buyPicture(UNITS, kind)]) assert.ok(has(p), `${kind}: ${p}`);
    for (const s of createStats()) { assert.equal(s.boughtBy[kind], 0, `${kind}: stats.boughtBy`); assert.equal(s.lostBy[kind], 0, `${kind}: stats.lostBy`); }
    assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'buy', kind })), { type: 'buy', kind }, `${kind}: protocol buy`);
    assert.equal(BUY_KINDS.includes(kind), !comingSoon(kind), `${kind}: buy panel (a kind coming soon, the Rhino until #249, is not in it)`);
    assert.equal(isVehicle(kind), k.class === 'vehicle');
  }
  assert.equal(parseClientMessage(JSON.stringify({ type: 'buy', kind: 'toString' })), null);
});

test('stamp flags: code in bits 0-3, pivot is bit 4 (16), so codes up to 15 do not collide', () => {
  assert.equal(STAMP_PIVOT, 16);
  assert.equal((13 + STAMP_PIVOT) & 15, 13);
  assert.equal((13 + STAMP_PIVOT) & STAMP_PIVOT, STAMP_PIVOT);
  assert.equal(13 & STAMP_PIVOT, 0);
});
