// Issue #133: which live tanks keep a real shadow on the phone presets (tank_instances.js createCasterSelect), with its hysteresis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCasterSelect, COUNT_MARGIN } from '../src/render/tank_instances.js';
import { TANK_SHADOW_CAP, PRESETS } from '../src/render/quality.js';

const CAP = { threshold: 20, nearest: 12 };
const items = (ds) => ds.map((d, i) => ({ id: i + 1, d, cast: true }));
const casting = (list) => new Set(list.filter((i) => i.cast).map((i) => i.id));

test('no cap, or up to the threshold: every tank casts', () => {
  const a = items(Array.from({ length: 50 }, (_, i) => i));
  assert.equal(createCasterSelect(null).select(a), 50);
  const b = items(Array.from({ length: 20 }, (_, i) => i));
  assert.equal(createCasterSelect(CAP).select(b), 20);
  assert.ok(b.every((i) => i.cast));
});

test('above the threshold the nearest cast; the rest do not', () => {
  const sel = createCasterSelect(CAP);
  const list = items(Array.from({ length: 40 }, (_, i) => 100 - i)); // id 40 nearest
  assert.equal(sel.select(list), 12);
  assert.deepEqual([...casting(list)].sort((x, y) => x - y), Array.from({ length: 12 }, (_, i) => 29 + i));
  assert.ok(sel.capped);
});

test('hysteresis on the cut-off: a casting tank just past it keeps its slot, one clearly past it loses it', () => {
  const sel = createCasterSelect(CAP);
  const ds = Array.from({ length: 30 }, (_, i) => 10 + i * 5); // 10, 15 ... : id 12 is the 12th nearest at 65 m
  const list = items(ds);
  sel.select(list);
  assert.ok(list[11].cast && !list[12].cast);
  list[11].d = 68; list[12].d = 62; // the 12th swaps with the 13th: id 13 is now the nearer, id 12 just past the cut-off
  sel.select(list);
  assert.ok(list[12].cast, 'the new nearest casts');
  assert.ok(list[11].cast, 'the old one keeps its slot while within the hold reach');
  list[11].d = 400; // clearly farther
  sel.select(list);
  assert.ok(!list[11].cast, 'dropped once clearly past the cut-off');
});

test('held slots are bounded: the total stays under the threshold', () => {
  const sel = createCasterSelect(CAP);
  const list = items(Array.from({ length: 30 }, () => 50));
  sel.select(list);
  for (const i of list) i.d = 50 + (i.id % 7); // reshuffle within the hold reach
  const n = sel.select(list);
  assert.ok(n <= sel.maxCasting && sel.maxCasting < CAP.threshold, `${n} <= ${sel.maxCasting} < ${CAP.threshold}`);
});

test('the cap lifts only a little below the threshold, not at the threshold', () => {
  const sel = createCasterSelect(CAP);
  const many = (n) => items(Array.from({ length: n }, (_, i) => i));
  sel.select(many(21));
  assert.ok(sel.capped);
  assert.equal(sel.select(many(20)), 12, 'still capped at the threshold');
  assert.equal(sel.select(many(CAP.threshold - COUNT_MARGIN)), CAP.threshold - COUNT_MARGIN, 'all cast again');
  assert.ok(!sel.capped);
  sel.select(many(20));
  assert.ok(!sel.capped, 'and not capped again until above the threshold');
});

test('presets: the phones have a cap that leaves headroom, the laptop none', () => {
  assert.equal(TANK_SHADOW_CAP.high, null);
  assert.deepEqual(Object.keys(TANK_SHADOW_CAP).sort(), Object.keys(PRESETS).sort());
  for (const name of ['low', 'medium']) {
    const c = TANK_SHADOW_CAP[name], sel = createCasterSelect(c);
    assert.ok(c.nearest < c.threshold && sel.maxCasting < c.threshold, name);
  }
});
