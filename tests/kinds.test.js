// The "adding a kind" checklist: every kind in src/sim/kinds.js needs an entry in each place that lists kinds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KINDS, UNIT_KINDS, isVehicle } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { LIMITS } from '../src/sim/rules_limits.js';
import { EXPLAIN, GROUPS } from '../src/admin/groups.js';
import { UNIT_NAMES } from '../src/ui/names.js';
import { createStats } from '../src/sim/stats.js';
import { KIND_CODE, STAMP_PIVOT, STAMP_SIDE1, stampCode, stampFlags } from '../src/sim/drive.js';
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
    assert.ok(k.code >= 1 && k.code <= 31 && Number.isInteger(k.code), `${kind}: code 1..31`);
    assert.ok(!codes.has(k.code), `${kind}: code ${k.code} is used twice`);
    codes.add(k.code);
    assert.equal(KIND_CODE[kind], k.code, `${kind}: KIND_CODE`);
    assert.equal(KIND_NAMES[k.code], kind, `${kind}: wear_stamp KIND_NAMES[code]`);
    assert.equal(KIND_NAMES[stampCode(stampFlags(k.code) + STAMP_PIVOT)], kind, `${kind}: a pivot stamp decodes to the kind`);
    assert.ok(ENGINE_TOP[kind] > 0, `${kind}: ambience ENGINE_TOP`);
    if (k.model !== false) for (const p of [`assets/models/${modelName(UNITS, kind, 1)}.glb`, `assets/models/${modelName(UNITS, kind, 2)}.glb`, buyPicture(UNITS, kind)]) assert.ok(has(p), `${kind}: ${p}`);
    for (const s of createStats()) { assert.equal(s.boughtBy[kind], 0, `${kind}: stats.boughtBy`); assert.equal(s.lostBy[kind], 0, `${kind}: stats.lostBy`); }
    assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'buy', kind })), { type: 'buy', kind }, `${kind}: protocol buy`);
    assert.ok(BUY_KINDS.includes(kind), `${kind}: buy panel (every kind is sold since #295)`);
    assert.equal(isVehicle(kind), k.class === 'vehicle');
  }
  assert.equal(parseClientMessage(JSON.stringify({ type: 'buy', kind: 'toString' })), null);
});

test('stamp flags: the code in bits 0-3 and its fifth bit in 64, beside the pivot (16) and the side (32); a stamp of before decodes as it did', () => {
  assert.deepEqual([STAMP_PIVOT, STAMP_SIDE1], [16, 32]);
  for (let code = 0; code < 32; code++) for (const extra of [0, STAMP_PIVOT, STAMP_SIDE1, STAMP_PIVOT + STAMP_SIDE1]) {
    const flags = stampFlags(code) + extra;
    assert.equal(stampCode(flags), code, `code ${code}, flags ${flags}`);
    assert.equal(flags & (STAMP_PIVOT | STAMP_SIDE1), extra);
    if (code < 16) assert.deepEqual([flags, stampCode(flags)], [code + extra, flags & 15], 'as before #375');
  }
  assert.deepEqual([16, 80, 96, 112].map((f) => stampCode(f)), [0, 16, 16, 16]);
  assert.equal(stampFlags(KIND_CODE.bomber), 64);
});
