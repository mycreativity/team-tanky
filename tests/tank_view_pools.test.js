// Issue #131: the tank view draws tanks and wrecks through instanced pools. The draw objects do not grow with the
// number of tanks; the casters hold the movers (on screen or not) and reach only the movers' shadow map, never the
// main pass or the sun's cached map; the pools hold only what is in the render camera's frustum, at that camera's LOD;
// wrecks carry the burnt look per instance, and soot rows are handed back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { createTankView } = await import('../src/render/tank_view.js');

function setup(shadows = 'high', withHook = false, opts = {}) {
  const level = fixtureLevel();
  const moverCam = new THREE.OrthographicCamera(), sunCam = new THREE.OrthographicCamera();
  const movers = new Set();
  const stage = {
    shadows, mover: { shadow: { camera: moverCam } }, sun: { shadow: { camera: sunCam } },
    addMover(o) { movers.add(o); return () => movers.delete(o); }, invalidateShadow() {}, staticCaster() {},
  };
  const hooks = [];
  if (withHook) stage.onRender = (fn) => { hooks.push(fn); return () => hooks.splice(hooks.indexOf(fn), 1); };
  const render = (camera) => { camera.updateMatrixWorld(); for (const fn of hooks) fn(camera); }; // as stage.js: at the start of a render
  const view = createTankView(stage, level, null, opts);
  const x0 = level.minX + 60, z0 = level.minZ + 60;
  const units = (n) => Array.from({ length: n }, (_, i) => {
    const x = x0 + (i % 10) * 9, z = z0 + Math.floor(i / 10) * 9;
    return { id: i + 1, side: i % 2, kind: i % 3 === 2 ? 'heavy' : 'light', hp: 100, serial: 10 + i, x, z, prevX: x, prevZ: z, heading: 0, prevHeading: 0, turret: 0, prevTurret: 0 };
  });
  const drawn = () => view.group.children.filter((o) => o.isInstancedMesh && o.visible && !o.name.endsWith('caster'));
  const casters = () => view.group.children.filter((o) => o.isInstancedMesh && o.visible && o.name.endsWith('caster'));
  return { view, units, drawn, casters, render, moverCam, sunCam, movers, x0, z0 };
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

test('the outline with an HQ placed (#232): a frame after a render looks for what hides each unit, one standing in the HQ too', () => {
  const hq = { id: 200000, side: 0, kind: 'hq', x: 0, z: 0, heading: 0, length: 12, width: 16, height: 3.6, built: 1, ruin: false };
  const { view, units, render, x0, z0 } = setup('high', true, { buildings: () => [hq] });
  hq.x = x0; hq.z = z0; // the first unit stands in it
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.5, 2000);
  camera.position.set(x0 + 40, 120, z0 + 140);
  camera.lookAt(x0 + 40, 0, z0 + 20);
  const list = units(8);
  view.update(list, 1);
  render(camera);
  for (let i = 0; i < 4; i++) view.update(list, 1); // each unit has its turn once in four frames
  view.dispose();
});

test('shadows: the casters hold the movers and draw only into the movers map; the pools never cast', () => {
  const { view, units, drawn, casters, moverCam, sunCam, movers, x0, z0 } = setup('high');
  const list = units(40);
  view.update(list, 1, { x: x0, z: z0, radius: 5 }); // only the tanks near the corner are in view
  assert.ok(movers.size > 0 && movers.size < list.length);
  for (const m of drawn()) assert.equal(m.castShadow, false, `${m.name} does not cast`);
  let moverDraws = 0;
  for (const m of casters()) {
    assert.ok(m.castShadow);
    const g = m.geometry;
    m.onBeforeShadow(null, m, null, sunCam, g);
    assert.equal(g.drawRange.count, 0, `${m.name}: nothing into the sun's cached map`);
    m.onAfterShadow(null, m, null, sunCam, g);
    assert.equal(g.drawRange.count, Infinity);
    m.onBeforeRender(null, null, null, g);
    assert.equal(g.drawRange.count, 0, `${m.name}: nothing in the main pass`);
    m.onAfterRender(null, null, null, g);
    assert.equal(g.drawRange.count, Infinity);
    m.onBeforeShadow(null, m, null, moverCam, g);
    assert.equal(g.drawRange.count, Infinity, 'all of its movers into the movers map');
    m.onAfterShadow(null, m, null, moverCam, g);
    moverDraws += m.count;
  }
  assert.equal(moverDraws, movers.size * 2, 'every mover: hull and top');
  view.dispose();
});

test('culling: the pools hold only the tanks in the render camera\'s frustum; the casters keep the movers off screen', () => {
  const { view, units, drawn, casters, render, movers, x0, z0 } = setup('high', true);
  const list = units(40);
  view.update(list, 1, { x: x0 + 40, z: z0 + 20, radius: 400 }); // every tank is a mover
  assert.equal(movers.size, 40);
  const cam = new THREE.PerspectiveCamera(20, 1, 1, 3000);
  cam.position.set(x0, 60, z0 + 0.01); cam.lookAt(x0, 0, z0); // straight down on the first tank, a narrow view
  render(cam);
  const shown = drawn().reduce((n, m) => n + m.count, 0) / 2;
  assert.ok(shown >= 1 && shown < 40, `${shown} of 40 tanks on screen`);
  assert.equal(casters().reduce((n, m) => n + m.count, 0), 80, 'the off-screen movers still cast');
  cam.position.set(x0 + 40, 400, z0 + 300); cam.fov = 60; cam.updateProjectionMatrix(); cam.lookAt(x0 + 40, 0, z0 + 20);
  render(cam);
  assert.equal(drawn().reduce((n, m) => n + m.count, 0), 80, 'all of them in view');
  view.dispose();
});

test('LOD: chosen with the camera of the render itself, from the first frame on', () => {
  const { view, units, drawn, render, x0, z0 } = setup('off', true);
  view.update(units(4), 1);
  const cam = new THREE.PerspectiveCamera(30, 1, 1, 5000);
  cam.position.set(x0, 700, z0 + 600); cam.lookAt(x0, 0, z0);
  render(cam); // the first render: far away
  assert.ok(drawn().length && drawn().every((m) => m.name.includes(' far ')), 'far models at once');
  cam.position.set(x0, 30, z0 + 25); cam.lookAt(x0, 0, z0);
  render(cam);
  assert.ok(drawn().length && drawn().every((m) => m.name.includes(' near ')), 'near models when close');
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

// #238: a kind that declares an lod3 shows near, medium and far; a kind without one is as before (near and far).
test('LOD with an lod3: near, medium and far at their distances, each switch with a band; a kind without one has no medium level', () => {
  const lod3 = { units: ['light'], buildings: [] };
  const { view, units, drawn, render, x0, z0 } = setup('off', true, { lod3 });
  view.setLodDistance(300); // the two-level kinds' switch
  view.setLod3Distances(130, 220);
  const list = units(4).map((u, i) => ({ ...u, kind: i < 2 ? 'light' : 'heavy' })); // two with three levels, two with two
  view.update(list, 1);
  const cam = new THREE.PerspectiveCamera(30, 1, 1, 5000);
  const levelsAt = (d) => { // the camera d metres from the first unit, straight above it, and the pools drawn by kind
    cam.position.set(x0, d + 1.5, z0 + 0.01); cam.lookAt(x0, 1.5, z0); // 1.5: the ground there
    render(cam);
    const by = {};
    for (const m of drawn()) if (m.count) { const [, kind, , level] = m.name.split(' '); (by[kind] ??= new Set()).add(level); }
    return Object.fromEntries(Object.entries(by).map(([k, v]) => [k, [...v].sort().join()]));
  };
  const first = (d) => levelsAt(d).light;
  assert.equal(first(700), 'far', 'the first frame far away: far');
  assert.equal(first(50), 'near');
  assert.equal(first(129), 'near', 'just under the first switch');
  assert.equal(first(131), 'mid');
  assert.equal(first(125), 'mid', 'the medium level stays inside its 5 % band');
  assert.equal(first(120), 'near', 'and goes back to near beyond it');
  assert.equal(first(219), 'mid');
  assert.equal(first(225), 'far');
  assert.equal(first(215), 'far', 'far stays inside its band');
  assert.equal(first(200), 'mid', 'and returns to medium, not to near');
  assert.equal(levelsAt(250).heavy, 'near', 'a kind without an lod3 keeps its own switch (300 m): no medium level, not the lod3 far one');
  assert.equal(levelsAt(310).heavy, 'far');
  // the debug switches: far only (0), near only (Infinity)
  view.setLodDistance(0); assert.equal(first(50), 'far');
  view.setLodDistance(Infinity); assert.equal(first(2000), 'near');
  view.dispose();
});

test('draw objects with an lod3: one more pool per part, only for the kind that has one; none without', () => {
  const count = (opts) => { const { view } = setup('off', false, opts); const n = view.group.children.filter((o) => o.isInstancedMesh).length; view.dispose(); return n; };
  const none = { units: [], buildings: [] }, base = count({ lod3: none }), withLod3 = count({ lod3: { units: ['light'], buildings: [] } });
  assert.ok(withLod3 > base, `${withLod3} against ${base}`);
  assert.equal(count({ lod3: none }), base, 'declared nowhere: as without');
});

test('#257: a pushed wreck is drawn where it slides (sx, sz), not yet at its place', () => {
  const { view, drawn, x0, z0 } = setup('off');
  const w = { id: 5, side: 1, kind: 'heavy', x: x0, z: z0, heading: 1, turret: 2 };
  const at = () => { const m = new THREE.Matrix4(); drawn().find((k) => k.name.startsWith('wrecks')).getMatrixAt(0, m); return m.elements[12]; };
  view.setWrecks([w]);
  const first = at();
  view.setWrecks([{ ...w, x: x0 + 2, sx: x0 + 1, sz: z0 }]);
  assert.ok(Math.abs(at() - first - 1) < 0.05, `${at() - first} m on`);
  view.setWrecks([{ ...w, x: x0 + 2, sx: x0 + 2, sz: z0 }]);
  assert.ok(Math.abs(at() - first - 2) < 0.05);
  view.dispose();
});
