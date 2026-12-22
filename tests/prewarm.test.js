// What is made ready behind the loading screen (src/render/prewarm.js), so that nothing in a battle happens for the first time (#117, #355, #359).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { prewarmPrograms } = await import('../src/render/prewarm.js');

/** A renderer that writes down what it is asked: `log` [what, ...], `programs` one for each root it compiled. It draws what three.js would draw. */
function fakeRenderer({ fails = false } = {}) {
  const log = [], programs = [];
  let target = 'the page';
  return {
    log, info: { programs }, shadowMap: { enabled: true, autoUpdate: true, needsUpdate: true }, autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget(t) { target = t; },
    compile(root) { log.push(['compile', root]); const p = { getUniforms() { log.push(['check', p]); } }; programs.push(p); },
    initTexture(t) { log.push(['texture', t]); },
    render(scene, camera) {
      camera.updateMatrixWorld(); scene.updateMatrixWorld();
      scene.onBeforeRender(this, scene, camera);
      const eye = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)), drawn = [], lights = [];
      const walk = (o) => {
        if (!o.visible) return;
        if (o.layers.test(camera.layers)) {
          if (o.isLOD && o.autoUpdate) o.update(camera);
          if (o.isLight) lights.push(o);
          if ((o.isMesh || o.isPoints) && (!o.frustumCulled || eye.intersectsObject(o))) drawn.push(o);
        }
        for (const c of o.children) walk(c);
      };
      walk(scene);
      log.push(['draw', drawn, { target, lights, camera, clears: this.autoClear, shadows: this.shadowMap.autoUpdate || this.shadowMap.needsUpdate }]);
      if (fails) throw new Error('lost');
    },
  };
}
const box = (name) => { const m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshLambertMaterial()); m.name = name; return m; };

/** A scene with the ground in sight, a hidden effect, and a ruin (near and far model) that stands outside it. */
function battle() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 2, 1, 1000), sun = new THREE.DirectionalLight();
  camera.position.set(0, 80, 60); camera.lookAt(0, 0, 0);
  const effects = new THREE.Group(), fire = box('fire'), smoke = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), new THREE.PointsMaterial());
  smoke.name = 'smoke'; fire.visible = smoke.visible = false; fire.frustumCulled = false;
  effects.add(fire, smoke);
  scene.add(box('ground'), sun, effects);
  const ruin = new THREE.LOD();
  ruin.addLevel(box('near'), 0); ruin.addLevel(box('far'), 50);
  let asked = 0;
  scene.onBeforeRender = () => { asked++; };
  return { scene, camera, sun, effects, ruin, get asked() { return asked; } };
}

test('every program is checked behind the loading screen, once all are compiled: three.js does that at the first use otherwise, and holds the frame for it', () => {
  const { scene, camera, ruin } = battle(), renderer = fakeRenderer(), states = [], tanks = { apply: () => states.push('on'), restore: () => states.push('off') };
  const done = prewarmPrograms(renderer, scene, camera, { roots: [ruin], lightStates: [tanks], textures: ['mask'] });
  const what = renderer.log.map(([w]) => w), checked = renderer.log.filter(([w]) => w === 'check').map(([, p]) => p);
  assert.ok(renderer.info.programs.length >= 4 && done.programs === renderer.info.programs.length, 'the scene and the ruin, in either light');
  assert.deepEqual(new Set(checked), new Set(renderer.info.programs), 'all of them, also those no frame has used yet');
  assert.ok(what.indexOf('check') > what.lastIndexOf('compile'), 'after the last is compiled: the driver works on all of them meanwhile');
  assert.deepEqual([states, what.filter((w) => w === 'texture').length, renderer.getRenderTarget()], [['on', 'off'], 1, 'the page']);
});

test('what a battle shows later is drawn once behind the loading screen, hidden and outside the scene too: by itself, out of sight, in the light of a battle', () => {
  const b = battle(), { scene, camera, sun, effects, ruin } = b, renderer = fakeRenderer(), target = { name: 'the scene target' };
  let light = 'before';
  const state = { apply() { light = 'battle'; }, restore() { light = 'before'; } };
  const draw = renderer.render; let drawnIn = '';
  renderer.render = function (...a) { drawnIn = light; draw.apply(this, a); };
  prewarmPrograms(renderer, scene, camera, { target, lightStates: [state], once: [effects, ruin] });
  const draws = renderer.log.filter(([w]) => w === 'draw');
  assert.equal(draws.length, 1);
  const [, drawn, how] = draws[0];
  assert.deepEqual(drawn.map((o) => o.name).sort(), ['far', 'fire', 'near', 'smoke'], 'either model of the ruin, whatever the distance; not the ground');
  assert.deepEqual([how.target, how.lights, how.clears, how.shadows, drawnIn], [target, [sun], false, false, 'battle'], 'the lights are in it, or another program would be made; the shadow maps are left alone');
  const at = new THREE.Vector3(), ahead = how.camera.getWorldDirection(new THREE.Vector3());
  for (const o of drawn) assert.ok(o.getWorldPosition(at).sub(how.camera.position).dot(ahead) < -100, `${o.name} is behind the camera: no pixel of the picture changes`);
  assert.equal(b.asked, 0, 'no frame of the page: what the stage does before one is not done');
});

test('after that one drawing everything is as it was, also when it fails', () => {
  for (const fails of [false, true]) {
    const { scene, camera, sun, effects, ruin } = battle(), renderer = fakeRenderer({ fails }), hook = scene.onBeforeRender;
    const all = () => { const out = []; for (const root of [scene, ruin, camera]) root.traverse((o) => out.push([o.uuid, o.visible, o.frustumCulled, o.layers.mask, o.parent?.uuid])); return out; };
    const before = all(), run = () => prewarmPrograms(renderer, scene, camera, { target: 'x', once: [effects, ruin] });
    if (fails) assert.throws(run, /lost/); else run();
    assert.deepEqual(all(), before);
    assert.deepEqual([ruin.parent, scene.onBeforeRender === hook, renderer.autoClear, renderer.shadowMap, renderer.getRenderTarget()], [null, true, true, { enabled: true, autoUpdate: true, needsUpdate: true }, 'the page']);
    assert.ok(sun.layers.isEnabled(0));
  }
});

test('the page has the explosions, the flying pieces, the smoke, the shells and the ruin of an HQ drawn that way', () => {
  const page = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(/once: \[play\?\.combat\?\.group, bases\.prewarmRoot\(\)\]\.filter\(Boolean\)/.test(page), 'main.js hands them to prewarmPrograms');
});
