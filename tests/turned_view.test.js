// What the page works out from the camera itself, on a view turned by a yaw (#226): a size on screen (screen_point.js) and the
// side of the screen the sun is on (effects.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/three_loader.mjs', import.meta.url);
const { createCameraRig } = await import('../src/render/camera_rig.js');
const { projectToScreen } = await import('../src/render/screen_point.js');
const { createEffects } = await import('../src/render/effects.js');

const SIZE = { width: 844, height: 390 };
const BOUNDS = { minX: 0, minZ: 0, maxX: 460, maxZ: 295 };
const rigAt = (yaw) => {
  const rig = createCameraRig(SIZE.width / SIZE.height, BOUNDS, { focusY: 3, yaw });
  rig.focus.x = 200; rig.focus.z = 150; rig.viewWidth = 100; rig.update();
  return rig;
};

test('projectToScreen: a radius is as many pixels at every yaw, measured sideways on screen', () => {
  for (const yaw of [0, -Math.PI / 2, Math.PI / 2]) {
    const p = projectToScreen(rigAt(yaw).camera, { x: 200, y: 3, z: 150 }, SIZE, 5);
    assert.ok(Math.abs(p.x - 422) < 1e-6 && Math.abs(p.y - 195) < 1e-6 && p.onScreen);
    assert.ok(Math.abs(p.r - 5 * 844 / 100) < 1e-6, `yaw ${yaw}: ${p.r} px`); // the view is 100 m wide at the focus
  }
  assert.equal(projectToScreen(rigAt(0).camera, { x: 200, y: 3, z: 150 }, SIZE).r, 0);
});

test('the effects make their screen map again when the view turns, and only then', () => {
  let map = null;
  const renderer = { // draws nothing; notes the map the composite pass is given
    info: { reset() {} }, getDrawingBufferSize: (v) => v.set(SIZE.width, SIZE.height), getPixelRatio: () => 1,
    getRenderTarget: () => null, setRenderTarget() {}, clear() {}, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {},
    render(object) { map = object.material?.uniforms?.tMap?.value.image ?? map; },
  };
  const rig = rigAt(-Math.PI / 2);
  const effects = createEffects(renderer, {}, rig.camera, {}, { focusDistance: () => rig.distance() });
  const draw = () => { effects.render(); return map; };
  const west = draw();
  assert.ok(west?.data.length > 4, 'a map');
  assert.equal(draw(), west, 'kept while the view stays');
  rig.focus.x = 250; rig.update();
  assert.equal(draw(), west, 'and while it pans');
  rig.setYaw(Math.PI / 2);
  const east = draw();
  assert.notEqual(east, west);
  assert.notDeepEqual([...east.data], [...west.data], 'the sun is on the other side of the screen');
});
