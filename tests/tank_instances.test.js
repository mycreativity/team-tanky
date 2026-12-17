// Issue #131: the instanced tanks' bookkeeping (src/render/tank_instances.js): soot rows, the frame's packing, the LOD choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlots, createPack, lodLevel, lodLevels } from '../src/render/tank_instances.js';

test('slots: handed out from 0, a freed slot is reused before a new one, the lowest free first', () => {
  const s = createSlots();
  assert.deepEqual([s.alloc(), s.alloc(), s.alloc(), s.alloc()], [0, 1, 2, 3]);
  assert.equal(s.capacity, 4);
  s.free(2); s.free(0);
  assert.equal(s.used, 2);
  assert.equal(s.alloc(), 0, 'the lowest free slot first');
  assert.equal(s.alloc(), 2);
  assert.equal(s.alloc(), 4, 'none free: a new one');
  assert.equal(s.capacity, 5);
  assert.equal(s.used, 5);
});

test('slots: freeing twice, or a slot never handed out, changes nothing', () => {
  const s = createSlots();
  s.alloc(); s.alloc();
  s.free(1); s.free(1); s.free(7); s.free(-1);
  assert.equal(s.used, 1);
  assert.equal(s.alloc(), 1);
  assert.equal(s.alloc(), 2);
});

test('slots: many tanks come and go; no slot is ever held twice', () => {
  const s = createSlots(), held = new Set();
  let seed = 3;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2000; i++) {
    if (held.size && rand() < 0.45) {
      const list = [...held], k = list[Math.floor(rand() * list.length)];
      held.delete(k); s.free(k);
    } else {
      const k = s.alloc();
      assert.ok(!held.has(k), `slot ${k} handed out twice`);
      held.add(k);
    }
    assert.equal(s.used, held.size);
  }
  assert.ok(s.capacity <= held.size + 2000);
  assert.ok(Math.max(...held) < s.capacity);
});

test('pack: the counts per pool, and a fresh start each frame', () => {
  const pack = createPack();
  const a = {}, b = {};
  pack.begin();
  assert.equal(pack.put(a, 8), 0);
  assert.equal(pack.put(a, 8), 1);
  assert.equal(pack.put(b, 8), 0);
  assert.ok(pack.end());
  assert.deepEqual([a.n, b.n], [2, 1]);
  pack.begin();
  assert.deepEqual([a.n, b.n], [0, 0], 'a pool not used this frame draws nothing');
  assert.equal(pack.put(b, 8), 0);
  pack.end();
  assert.equal(b.n, 1);
});

test('pack: a full pool says so (to grow it), and gives no index past its capacity', () => {
  const pack = createPack();
  const a = {};
  pack.begin();
  assert.equal(pack.put(a, 2), 0);
  assert.equal(pack.put(a, 2), 1);
  assert.equal(pack.put(a, 2), -1);
  assert.equal(pack.end(), false);
  assert.ok(pack.overflow.has(a));
  pack.begin();
  assert.equal(pack.overflow.size, 0);
});

test("lodLevel: three's LOD choice: far from the switch on, kept until 5 % nearer; 0 far only, Infinity near only", () => {
  assert.equal(lodLevel(299, 0, 300), 0);
  assert.equal(lodLevel(300, 0, 300), 1);
  assert.equal(lodLevel(290, 1, 300), 1, 'the far model stays inside the hysteresis');
  assert.equal(lodLevel(284, 1, 300), 0);
  assert.equal(lodLevel(290, 0, 300), 0, 'the near model stays until the switch itself');
  assert.equal(lodLevel(0, 0, 0), 1);
  assert.equal(lodLevel(1e6, 1, Infinity), 0);
});

test('lodLevels (#238): the level of a model with edges [medium, far]; each edge has its own 5 % band', () => {
  const E = [130, 300];
  assert.equal(lodLevels(100, 0, E), 0);
  assert.equal(lodLevels(130, 0, E), 1, 'medium from the first edge on');
  assert.equal(lodLevels(125, 1, E), 1, 'medium stays inside its band');
  assert.equal(lodLevels(123, 1, E), 0, 'near again 5 % under the edge');
  assert.equal(lodLevels(299, 1, E), 1);
  assert.equal(lodLevels(300, 1, E), 2, 'far from the second edge on');
  assert.equal(lodLevels(290, 2, E), 2, 'far stays inside its band');
  assert.equal(lodLevels(284, 2, E), 1, 'back to medium, not to near');
  assert.equal(lodLevels(100, 2, E), 0, 'a jump over both bands (the camera cut) lands on near');
  assert.equal(lodLevels(1000, 0, E), 2, 'and the other way on far');
});

test('lodLevels: one edge is lodLevel; debug edges 0 (the last level only) and Infinity (the first only)', () => {
  for (const [d, cur] of [[299, 0], [300, 0], [290, 1], [284, 1], [290, 0]]) assert.equal(lodLevels(d, cur, [300]), lodLevel(d, cur, 300));
  assert.equal(lodLevels(5, 0, [0, 0]), 2);
  assert.equal(lodLevels(1e6, 2, [Infinity, Infinity]), 0);
  assert.equal(lodLevels(5, 1, []), 0, 'no edge: one level');
});

test('lodLevels: a model at the border does not flicker while the camera drifts across it', () => {
  const E = [130, 300];
  let cur = 0, changes = 0;
  for (let i = 0; i < 400; i++) {
    const d = 130 + 3 * Math.sin(i / 7); // 3 m wobble around the edge, within the band (6.5 m)
    const next = lodLevels(d, cur, E);
    if (next !== cur) changes++;
    cur = next;
  }
  assert.ok(changes <= 1, `${changes} switches`);
});
