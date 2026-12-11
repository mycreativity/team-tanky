// Issue #131: the instanced tanks' bookkeeping (src/render/tank_instances.js): soot rows, the frame's packing, the LOD choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlots, createPack, lodLevel } from '../src/render/tank_instances.js';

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

test('pack: movers first in every pool, the counts per pool, and a fresh start each frame', () => {
  const pack = createPack();
  const a = {}, b = {};
  pack.begin();
  assert.equal(pack.put(a, 8), 0);
  assert.equal(pack.put(a, 8), 1);
  pack.endMovers();
  assert.equal(pack.put(a, 8), 2);
  assert.equal(pack.put(b, 8), 0);
  assert.ok(pack.end());
  assert.deepEqual([a.n, a.movers, b.n, b.movers], [3, 2, 1, 0]);
  pack.begin();
  assert.deepEqual([a.n, a.movers, b.n, b.movers], [0, 0, 0, 0], 'a pool not used this frame draws nothing');
  pack.endMovers();
  assert.equal(pack.put(b, 8), 0);
  pack.end();
  assert.deepEqual([b.n, b.movers], [1, 0]);
});

test('pack: a full pool says so (to grow it), and gives no index past its capacity', () => {
  const pack = createPack();
  const a = {};
  pack.begin();
  assert.equal(pack.put(a, 2), 0);
  assert.equal(pack.put(a, 2), 1);
  assert.equal(pack.put(a, 2), -1);
  pack.endMovers();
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
