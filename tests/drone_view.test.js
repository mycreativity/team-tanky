// The Kestrel's flying drones (issue #263, src/render/drone_view.js): one instanced mesh for all, posed from {x, y, z, heading, side, dive}.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { DIVE, DRONE_MODEL, createDroneView, droneMatrix } = await import('../src/render/drone_view.js');
const { sideAccent } = await import('../src/render/tank_view.js');
const { OPPONENT, OWN, setViewer } = await import('../src/ui/sides.js');

const nose = (d, t = 0) => new THREE.Vector3(1, 0, 0).transformDirection(droneMatrix(d, t, new THREE.Matrix4()));
const model = () => {
  const g = new THREE.BoxGeometry(2.4, 0.3, 2.4);
  g.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
  return new Map([[DRONE_MODEL, { parts: [{ geometry: g, matrix: new THREE.Matrix4() }] }]]);
};
const scene = () => { const s = new THREE.Scene(); return { scene: s, meshes: () => s.children.filter((o) => o.isMesh) }; };

test('the nose follows the heading as a tank (0 along +x, pi/2 towards +z) and dives 60 degrees at dive 1', () => {
  const a = nose({ x: 0, y: 0, z: 0, heading: 0 }), b = nose({ x: 0, y: 0, z: 0, heading: Math.PI / 2 });
  assert.ok(a.x > 0.99, `heading 0: ${a.toArray()}`);
  assert.ok(b.z > 0.99, `heading pi/2: ${b.toArray()}`);
  const d = nose({ x: 0, y: 0, z: 0, heading: Math.PI / 2, dive: 1 });
  assert.ok(Math.abs(Math.asin(-d.y) - DIVE) < 1e-6 && d.z > 0.4, `dive: ${d.toArray()}`);
  assert.ok(Math.abs(DIVE - Math.PI / 3) < 1e-9);
});

test('the hover bobs gently round the sim\'s height and stops in a dive', () => {
  const p = new THREE.Vector3();
  let lo = Infinity, hi = -Infinity;
  for (let t = 0; t < 6; t += 0.05) { p.setFromMatrixPosition(droneMatrix({ x: 3, y: 16, z: 4, heading: 0 }, t, new THREE.Matrix4())); lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
  assert.ok(lo > 15.6 && hi < 16.4 && hi - lo > 0.2, `${lo}..${hi}`);
  p.setFromMatrixPosition(droneMatrix({ x: 3, y: 16, z: 4, heading: 0, dive: 1 }, 1.3, new THREE.Matrix4()));
  assert.deepEqual(p.toArray(), [3, 16, 4]);
});

test('one mesh for every drone, grown when more fly, the mark in its player\'s colour (#481); dispose takes it away', () => {
  const s = scene(), view = createDroneView(s, model());
  view.update([], 0);
  assert.equal(s.meshes().length, 0, 'nothing until a drone flies');
  const list = Array.from({ length: 8 }, (_, i) => ({ x: i * 5, y: 16, z: 0, heading: i, side: i % 2, dive: 0 }));
  view.update(list, 1);
  assert.equal(s.meshes().length, 1);
  assert.ok(view.mesh.isInstancedMesh && view.mesh.count === 8 && view.animating);
  const rgb = (i, c = view.mesh.geometry.getAttribute('sideColor')) => [c.getX(i), c.getY(i), c.getZ(i)].map((v) => +v.toFixed(5)), want = (side) => sideAccent(side).toArray().map((v) => +v.toFixed(5));
  for (const i of [0, 1]) assert.deepEqual(rgb(i), want(i));
  view.update([...list, ...list, ...list], 2);
  assert.equal(s.meshes().length, 1, 'still one mesh');
  assert.equal(view.mesh.count, 24);
  view.update([], 3);
  assert.ok(!view.animating && !view.mesh.visible);
  const paint = (c) => new THREE.Color(c.hex).toArray().map((v) => +v.toFixed(5));
  try {
    for (const side of [1, 0, null]) { // the seat comes after the drones were made; a rematch; a spectator
      setViewer(side);
      view.update(list.slice(0, 2), 4);
      assert.deepEqual([rgb(side ?? 0), rgb(1 - (side ?? 0))], [paint(OWN), paint(OPPONENT)], `playing side ${side}`);
    }
  } finally { setViewer(null); }
  view.dispose();
  assert.equal(s.meshes().length, 0);
});

test('without its model it draws nothing and does not throw', (t) => {
  t.mock.method(console, 'warn', () => {});
  const s = scene(), view = createDroneView(s, new Map());
  view.update([{ x: 0, y: 16, z: 0, heading: 0, side: 0 }], 0);
  assert.equal(s.meshes().length, 0);
  view.dispose();
});
