// Issue #131: the tank view draws tanks and wrecks through instanced pools. The draw objects do not grow with the
// number of tanks, the movers come first and only they reach the movers' shadow map, the sun's cached map gets no
// tank, wrecks carry the burnt look per instance, and soot rows are handed back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { createTankView } = await import('../src/render/tank_view.js');

function setup(shadows = 'high') {
  const level = fixtureLevel();
  const moverCam = new THREE.OrthographicCamera(), sunCam = new THREE.OrthographicCamera();
  const movers = new Set();
  const stage = {
    shadows, mover: { shadow: { camera: moverCam } }, sun: { shadow: { camera: sunCam } },
    addMover(o) { movers.add(o); return () => movers.delete(o); }, invalidateShadow() {}, staticCaster() {},
  };
  const view = createTankView(stage, level, null);
  const x0 = level.minX + 60, z0 = level.minZ + 60;
  const units = (n) => Array.from({ length: n }, (_, i) => {
    const x = x0 + (i % 10) * 9, z = z0 + Math.floor(i / 10) * 9;
    return { id: i + 1, side: i % 2, kind: i % 3 === 2 ? 'heavy' : 'light', hp: 100, serial: 10 + i, x, z, prevX: x, prevZ: z, heading: 0, prevHeading: 0, turret: 0, prevTurret: 0 };
  });
  const drawn = () => view.group.children.filter((o) => o.isInstancedMesh && o.visible);
  return { view, units, drawn, moverCam, sunCam, movers, x0, z0 };
}

test('pools: the same draw objects for 10 and 60 tanks; every part of every tank drawn once', () => {
  const { view, units, drawn } = setup('off');
  view.update(units(10), 1);
  const at10 = drawn().map((m) => m.name).sort();
  assert.equal(drawn().reduce((n, m) => n + m.count, 0), 20, 'hull and top of 10 tanks');
  view.update(units(60), 1);
  assert.deepEqual(drawn().map((m) => m.name).sort(), at10);
  assert.equal(drawn().reduce((n, m) => n + m.count, 0), 120);
  assert.ok(at10.length <= 8, `${at10.length} pools: two kinds, two sides, hull and top`);
  view.update([], 1);
  assert.equal(drawn().length, 0, 'no tanks: every pool hidden');
  view.dispose();
});

test('shadows: movers first in each pool; the movers map draws only those, the sun map none', () => {
  const { view, units, drawn, moverCam, sunCam, movers, x0, z0 } = setup('high');
  const list = units(40);
  view.update(list, 1, { x: x0, z: z0, radius: 5 }); // only the tanks near the corner are in view
  const inView = list.filter((u) => Math.hypot(u.x - x0, u.z - z0) <= 5 + 3.5 + 12);
  assert.ok(inView.length > 0 && inView.length < list.length);
  assert.ok(movers.size > 0);
  let moverDraws = 0;
  for (const m of drawn()) {
    assert.ok(m.castShadow);
    const g = m.geometry, count = m.count;
    m.onBeforeShadow(null, m, null, sunCam, g);
    assert.equal(g.drawRange.count, 0, `${m.name}: nothing into the sun's cached map`);
    m.onAfterShadow(null, m, null, sunCam, g);
    assert.equal(g.drawRange.count, Infinity);
    assert.equal(m.count, count);
    m.onBeforeShadow(null, m, null, moverCam, g);
    if (g.drawRange.count !== 0) { assert.ok(m.count <= count); moverDraws += m.count; }
    m.onAfterShadow(null, m, null, moverCam, g);
    assert.equal(m.count, count);
    assert.equal(g.drawRange.count, Infinity);
  }
  // each mover tank has a hull and a top in the movers' pass (the tank kept as a mover when none is in view aside)
  assert.equal(moverDraws, movers.size * 2);
  view.dispose();
});

test('wrecks: burnt, no logo and no number per instance; scrap the same; removed again', () => {
  const { view, drawn, x0, z0 } = setup('off');
  view.setWrecks([{ id: 5, side: 1, kind: 'heavy', x: x0, z: z0, heading: 1, turret: 2 }, { id: 6, side: null, kind: 'heap', x: x0 + 10, z: z0, heading: 0 }]);
  const wrecks = drawn().filter((m) => m.name.startsWith('wrecks'));
  assert.equal(wrecks.reduce((n, m) => n + m.count, 0), 3, 'the heavy wreck: hull and top; the heap: one mesh');
  for (const m of wrecks) {
    const look = m.geometry.attributes.aTankLook.array, plate = m.geometry.attributes.aTankPlate.array;
    assert.ok(look[1] > 0.5, 'char');
    assert.equal(plate[0], -1, 'no number');
    assert.equal(plate[1], 0, 'no logo');
    assert.equal(plate[2], -1, 'no soot row');
  }
  view.setWrecks([]);
  assert.equal(drawn().length, 0);
  view.dispose();
});

test('soot rows: a live tank has its own (read only once it has soot), a tank that leaves hands it back', () => {
  const { view, units, drawn } = setup('off');
  const list = units(3);
  view.update(list, 1);
  const rows = () => drawn().flatMap((m) => Array.from({ length: m.count }, (_, i) => m.geometry.attributes.aTankPlate.array[i * 4 + 2]));
  assert.deepEqual([...new Set(rows())], [-1], 'clean tanks: no soot lookups');
  for (const u of list) view.scorch(u.id, u.x, 1, u.z, 1, 0, () => 0.5);
  view.update(list, 1);
  assert.deepEqual([...new Set(rows())].sort(), [0, 1, 2]);
  view.update([list[0], list[2]], 1); // tank 2 is gone
  const fresh = { ...list[1], id: 9 };
  view.update([list[0], list[2], fresh], 1);
  view.scorch(9, fresh.x, 1, fresh.z, 1, 0, () => 0.5);
  view.update([list[0], list[2], fresh], 1);
  assert.deepEqual([...new Set(rows())].sort(), [0, 1, 2], 'the new tank takes the freed row');
  view.clearSoot(9);
  view.update([list[0], list[2], fresh], 1);
  assert.deepEqual([...new Set(rows())].sort(), [-1, 0, 2], 'repaired: clean again');
  view.dispose();
});
