// The power cables (#240, src/render/cable_view.js): one mesh for all, pieces of 10 m that are live, dead or cut, draped over the ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/three_loader.mjs', import.meta.url);
const { createCableView, buildCables, resample, pieceCount, cableLength, STATES, CABLE, CLAMP, PIECE, PULSE } = await import('../src/render/cable_view.js');

const flat = () => 0;
const line = (id, length, states) => ({ id, points: [{ x: 0, z: 0 }, { x: length, z: 0 }], states });
const mesh = (view) => view.group.children[0];
const statesOf = (view) => { const a = mesh(view).geometry.getAttribute('aCable'); return Array.from({ length: a.count }, (_, i) => a.getW(i)); };

test('a polyline is resampled along its length with its corners kept', () => {
  const r = resample([{ x: 0, z: 0 }, { x: 2.5, z: 0 }, { x: 2.5, z: 0 }, { x: 2.5, z: 4 }], 1);
  assert.ok(r.some((p) => p.x === 2.5 && p.z === 0));
  assert.equal(r.at(-1).s, 6.5);
  for (let i = 1; i < r.length; i++) assert.ok(r[i].s > r[i - 1].s && r[i].s - r[i - 1].s <= 1 + 1e-9);
});

test('pieces of 10 m, the last one shorter', () => {
  assert.deepEqual([4, 10, 10.5, 30].map(pieceCount), [1, 1, 2, 3]);
  const b = buildCables([line(1, 25)], flat);
  assert.equal(b.ranges.get(1).length, 3);
  const lengths = new Set();
  for (let i = 0; i < b.cable.length; i += 4) { lengths.add(b.cable[i + 2]); assert.ok(b.cable[i + 1] >= -1e-6 && b.cable[i + 1] <= b.cable[i + 2] + 1e-6); }
  assert.deepEqual([...lengths].sort((x, y) => x - y), [5, PIECE]);
});

test('the cable lies on the ground it crosses, on slopes and over a hump', () => {
  const hill = (x, z) => 3 * Math.sin(x / 6) + 0.2 * z;
  const b = buildCables([{ id: 1, points: [{ x: 0, z: 0 }, { x: 30, z: 12 }, { x: 31, z: 40 }] }], hill);
  for (let i = 0; i < b.position.length; i += 3) {
    const over = b.position[i + 1] - hill(b.position[i], b.position[i + 2]);
    assert.ok(over > -CABLE.foot - 1e-6 && over < CLAMP.top + 0.15, `${over} over the ground`);
  }
});

test('every triangle faces up or outwards (none is seen from behind)', () => {
  const b = buildCables([{ id: 1, points: [{ x: 0, z: 0 }, { x: 12, z: 5 }, { x: 3, z: 20 }] }], flat), p = b.position;
  for (let i = 0; i < b.index.length; i += 3) {
    const [a, c, d] = [0, 1, 2].map((k) => b.index[i + k] * 3), u = [0, 1, 2].map((k) => p[c + k] - p[a + k]), v = [0, 1, 2].map((k) => p[d + k] - p[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const vn = [0, 1, 2].map((k) => b.normal[a + k] + b.normal[c + k] + b.normal[d + k]);
    assert.ok(n[0] * vn[0] + n[1] * vn[1] + n[2] * vn[2] > 0, `triangle ${i / 3}`);
  }
});

test('all cables are one mesh, light for many metres', () => {
  const view = createCableView(flat);
  view.set([line(1, 100), line(2, 60), { id: 3, points: [{ x: 5, z: 5 }, { x: 5, z: 45 }] }]);
  assert.equal(view.group.children.length, 1);
  assert.ok(view.triangles / 200 <= 10, `${view.triangles / 200} triangles a metre`);
  view.set([]);
  assert.equal(view.group.children.length, 0);
});

test('a piece changes its state without a new mesh, and only that piece', () => {
  const view = createCableView(flat);
  view.set([line('a', 30, ['dead', 'dead', 'dead']), line('b', 10)]);
  const before = mesh(view), geometry = before.geometry;
  assert.equal(view.animating, false);
  view.setState('a', 1, 'live');
  assert.equal(mesh(view), before);
  assert.equal(before.geometry, geometry);
  assert.equal(view.animating, true);
  const a = geometry.getAttribute('aCable');
  for (let i = 0; i < a.count; i++) {
    const live = a.getW(i) % 4 === STATES.indexOf('live');
    if (live) assert.ok(a.getX(i) >= 10 && a.getX(i) <= 20);
  }
  assert.equal(statesOf(view).filter((s) => s >= 4).length % 8, 0); // the clamps stayed clamps
  view.setState('a', 1, 'cut');
  assert.equal(view.animating, false);
  assert.ok(statesOf(view).some((s) => s % 4 === STATES.indexOf('cut')));
  view.setStates('a', 'live');
  assert.equal(statesOf(view).filter((s) => s % 4 === 2).length, statesOf(view).length - buildCables([line('b', 10)], flat).position.length / 3);
  view.setState('nobody', 0, 'live');
  view.setState('a', 9, 'live');
});

test('the light moves only while something is live; an unknown state is dead', () => {
  const view = createCableView(flat);
  view.set([line(1, 20, ['nonsense'])]);
  assert.ok(statesOf(view).every((s) => s % 4 === 1));
  const shader = { uniforms: {}, vertexShader: '#include <begin_vertex>\n#include <project_vertex>', fragmentShader: '#include <color_fragment>\n#include <emissivemap_fragment>\n#include <fog_fragment>' };
  mesh(view).material.onBeforeCompile(shader);
  const time = shader.uniforms.uCableTime;
  view.update(1);
  assert.equal(time.value, 0);
  view.setState(1, 0, 'live');
  view.update(1);
  assert.equal(time.value, 1);
  assert.ok(PULSE.length < PULSE.gap);
});

test('a cable without length draws nothing', () => {
  const view = createCableView(flat);
  view.set([{ id: 1, points: [{ x: 3, z: 3 }] }, { id: 2, points: [] }, { id: 3, points: [{ x: 1, z: 1 }, { x: 1, z: 1 }] }]);
  assert.equal(view.group.children.length, 0);
  view.setState(1, 0, 'live');
  assert.equal(cableLength([{ x: 0, z: 0 }, { x: 3, z: 4 }]), 5);
});
