// What is made ready behind the loading screen (src/render/prewarm.js), so that nothing in a battle happens for the first time (#117, #355, #359).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { prewarmPrograms } = await import('../src/render/prewarm.js');
const { createStructureView } = await import('../src/render/structure_view.js');
const { createBaseView, baseModelNames } = await import('../src/render/base_view.js');
const { createTankView, tankModelNames, tankMaskNames, KINDS } = await import('../src/render/tank_view.js');
const { createWreckageView } = await import('../src/render/wreckage_view.js');
const { STRUCTURES } = await import('../src/sim/structures.js');

/** A renderer that writes down what it is asked: `log` [what, ...], `programs` one for each root it compiled. It draws what three.js would draw,
 *  and as three.js it compiles for the clipping planes of whatever it drew last. */
function fakeRenderer({ fails = false } = {}) {
  const log = [], programs = [];
  let target = 'the page', planes = 0;
  const some = (o) => (o.isInstancedMesh ? o.count : o.geometry.isInstancedBufferGeometry ? o.geometry.instanceCount : 1) > 0 && o.geometry.drawRange.count > 0; // three.js sends no draw for none
  return {
    log, info: { programs }, shadowMap: { enabled: true, autoUpdate: true, needsUpdate: true }, autoClear: true, clippingPlanes: [],
    getRenderTarget: () => target,
    setRenderTarget(t) { target = t; },
    compile(root, camera, lights) { log.push(['compile', root, { target, planes, camera, lights }]); const p = { getUniforms() { log.push(['check', p]); } }; programs.push(p); },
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
          if ((o.isMesh || o.isPoints) && some(o) && (!o.frustumCulled || eye.intersectsObject(o))) drawn.push(o);
        }
        for (const c of o.children) walk(c);
      };
      walk(scene);
      planes = this.clippingPlanes.length + (drawn.at(-1)?.material.clippingPlanes?.length ?? 0);
      if (!scene.children.length) return; // an empty scene: only the planes
      log.push(['draw', drawn, { target, lights, camera, clears: this.autoClear, shadows: this.shadowMap.autoUpdate || this.shadowMap.needsUpdate }]);
      if (fails) throw new Error('lost');
    },
  };
}
/** What was asked for: [{list: the meshes, target, planes, camera, lights}] in order. */
const askedOf = (renderer) => renderer.log.filter(([w]) => w === 'compile').map(([, root, how]) => { const list = []; root.traverse((o) => { if (o.material) list.push(o); }); return { root, list, ...how }; });
const box = (name) => { const m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshLambertMaterial()); m.name = name; return m; };

/** A scene with the ground in sight, a hidden effect, and a ruin (near and far model) that stands outside it. */
function battle() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 2, 1, 1000), sun = new THREE.DirectionalLight();
  camera.position.set(0, 80, 60); camera.lookAt(0, 0, 0);
  sun.castShadow = true; // its map is cached (stage.js): drawn when asked for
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
  const { scene, camera, ruin } = battle(), renderer = fakeRenderer(), pass = { root: box('contact shadows'), camera: new THREE.OrthographicCamera(), target: 'half size' };
  const done = prewarmPrograms(renderer, scene, camera, { target: 'the scene target', roots: [ruin], passes: [pass], textures: ['mask'] });
  const what = renderer.log.map(([w]) => w), checked = renderer.log.filter(([w]) => w === 'check').map(([, p]) => p), asked = askedOf(renderer), of = (root) => asked.find((a) => a.root === root);
  assert.equal(done.programs, renderer.info.programs.length);
  for (const root of [scene, ruin]) assert.deepEqual([of(root).target, of(root).lights, of(root).camera], ['the scene target', scene, camera], 'in the lights of the battle');
  assert.deepEqual([of(pass.root).target, of(pass.root).lights, of(pass.root).camera], ['half size', null, pass.camera], 'a pass over the picture as it is drawn: without them (#415)');
  assert.deepEqual(new Set(checked), new Set(renderer.info.programs), 'all of them, also those no frame has used yet');
  assert.ok(what.indexOf('check') > what.lastIndexOf('compile'), 'after the last is compiled: the driver works on all of them meanwhile');
  assert.deepEqual([what.filter((w) => w === 'texture').length, renderer.getRenderTarget()], [1, 'the page']);
});

test('what a battle shows later is asked for with the rest, and drawn once behind the loading screen, hidden and outside the scene too: by itself, out of sight', () => {
  const b = battle(), { scene, camera, sun, effects, ruin } = b, renderer = fakeRenderer(), target = { name: 'the scene target' };
  const draw = renderer.render; let sunDrawn = false;
  renderer.render = function (...a) { sunDrawn = sun.shadow.needsUpdate; draw.apply(this, a); };
  sun.shadow.needsUpdate = false;
  prewarmPrograms(renderer, scene, camera, { target, once: [effects, ruin] });
  const names = askedOf(renderer).filter((a) => a.target === target && a.lights === scene).flatMap((a) => a.list.map((o) => o.name));
  for (const name of ['far', 'fire', 'near', 'smoke']) assert.ok(names.includes(name), `${name}: not at its first drawing, one after another (#415)`);
  const draws = renderer.log.filter(([w]) => w === 'draw');
  assert.equal(draws.length, 1);
  const [, drawn, how] = draws[0];
  assert.deepEqual(drawn.map((o) => o.name).sort(), ['far', 'fire', 'near', 'smoke'], 'either model of the ruin, whatever the distance; not the ground');
  assert.deepEqual([how.target, how.lights, how.clears], [target, [sun], false], 'the lights are in it, or another program would be made');
  assert.deepEqual([how.shadows, sunDrawn, sun.shadow.needsUpdate], [true, true, false], 'the shadow maps are drawn with them, the cached one too (#415): the pass has its own programs');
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

test('what has nothing to show at the moment is drawn too: after a battle no explosion is left, and three.js sends no draw for none', () => {
  const { scene, camera } = battle(), renderer = fakeRenderer(), quads = box('explosions'), pieces = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), 4);
  quads.geometry = new THREE.InstancedBufferGeometry().copy(quads.geometry); quads.geometry.instanceCount = 0;
  pieces.name = 'pieces'; pieces.count = 0;
  const marks = box('marks'); marks.geometry.setDrawRange(0, 0); // nothing is selected (#418)
  const effects = new THREE.Group().add(quads, pieces, marks);
  scene.add(effects);
  prewarmPrograms(renderer, scene, camera, { once: [effects] });
  assert.deepEqual(renderer.log.filter(([w]) => w === 'draw').flatMap(([, drawn]) => drawn.map((o) => o.name)), ['explosions', 'pieces', 'marks']);
  assert.deepEqual([quads.geometry.instanceCount, pieces.count, marks.geometry.drawRange.count], [0, 0, 0], 'and none is left behind');
});

test('the ground as it is drawn from afar is drawn once too, as itself and by itself: WebKit makes the pipeline of a program at its first drawing (#418)', () => {
  const { scene, camera, sun, effects } = battle(), renderer = fakeRenderer(), ground = scene.children[0], rim = box('rim'), near = [ground.material, rim.material], seen = [];
  scene.add(rim);
  const swap = (o) => { const far = new THREE.MeshLambertMaterial(), was = o.material; return { root: o, on() { o.material = far; }, off() { o.material = was; }, far }; };
  const variants = [swap(ground), swap(rim)], draw = renderer.render;
  renderer.render = function (...a) { seen.push([ground.material, rim.material, sun.shadow.needsUpdate]); draw.apply(this, a); };
  sun.shadow.needsUpdate = false;
  prewarmPrograms(renderer, scene, camera, { target: 'the scene target', variants, once: [effects] });
  const draws = renderer.log.filter(([w]) => w === 'draw');
  assert.deepEqual(draws.map(([, drawn]) => drawn.map((o) => o.name).sort()), [['fire', 'smoke'], ['ground'], ['rim']]);
  assert.deepEqual(seen.slice(-2), [[variants[0].far, near[1], false], [near[0], variants[1].far, false]], 'each in its own look');
  assert.deepEqual(draws.map(([, , how]) => how.shadows), [true, false, false], 'the shadow maps once');
  for (const [, , how] of draws) assert.deepEqual([how.target, how.lights, how.clears], ['the scene target', [sun], false]);
  assert.deepEqual([ground.material, rim.material], near);
});

test('after a lost WebGL context the page makes everything ready once more, when its textures are made again; a page behind the hangar when it takes the renderer back', () => {
  const page = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8'), between = (a, b) => { const i = page.indexOf(a); assert.ok(i >= 0, a); return page.slice(i, page.indexOf(b, i)); };
  const inOrder = (text, ...parts) => parts.reduce((at, part) => { const i = text.indexOf(part, at); assert.ok(i >= 0, `${part}, in its place`); return i + part.length; }, 0);
  inOrder(between("addEventListener('webglcontextrestored', () => {", '\n  });'), 'terrain.rebuildTextures()', 'play.restoreContext()', 'if (host?.parked) unready = true;', 'else prepare();', 'requestRender()');
  inOrder(between('\n    enter() {', '\n    },'), 'stage.claim()', 'play.tanks.claim()', 'if (unready) prepare();');
  inOrder(between('const prepare = () => {', '\n  };'), 'unready = false', 'prewarmPrograms(');
  assert.ok(/\n  prepare\(\);\n  firstFrameOk = true;/.test(page), 'and behind the loading screen, before the first frame');
});

test('a caster with instance colours has a stand-in with them in the shadow pass: they are another program (#415)', () => {
  const { scene, camera } = battle(), renderer = fakeRenderer();
  const trees = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), 2), rocks = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), 2);
  rocks.setColorAt(0, new THREE.Color(1, 0, 0));
  trees.castShadow = rocks.castShadow = true;
  scene.add(trees, rocks);
  prewarmPrograms(renderer, scene, camera);
  const proxies = renderer.log.filter(([w, root]) => w === 'compile' && root !== scene).flatMap(([, root]) => root.children).filter((o) => o.isInstancedMesh);
  assert.deepEqual(proxies.map((o) => !!o.instanceColor).sort(), [false, true]);
});

test('a caster with a depth material of its own (a tree) is asked for with that one, on the side the shadow pass draws (#415)', () => {
  const { scene, camera } = battle(), renderer = fakeRenderer(), tree = box('tree');
  tree.castShadow = true;
  tree.customDepthMaterial = new THREE.MeshDepthMaterial();
  scene.add(tree);
  prewarmPrograms(renderer, scene, camera, { target: 'the scene target' });
  const casters = askedOf(renderer).filter((a) => a.target !== 'the scene target').flatMap((a) => a.list);
  assert.deepEqual(casters.map((o) => [o.geometry, o.material, o.material.side]), [[tree.geometry, tree.customDepthMaterial, THREE.BackSide]]);
});

test('a building that rises is asked for as it is cut by its plane, each kind of shadow too; nothing else is (#415)', () => {
  const { scene, camera, ruin } = battle(), renderer = fakeRenderer(), material = new THREE.MeshLambertMaterial({ clippingPlanes: [new THREE.Plane()], clipShadows: true });
  const plain = new THREE.BoxGeometry(), mapped = new THREE.BoxGeometry();
  mapped.setAttribute('uv1', mapped.getAttribute('uv').clone());
  const cut = [plain, plain, mapped].map((g) => { const m = new THREE.Mesh(g, material); m.castShadow = true; ruin.add(m); return m; });
  const last = new THREE.Scene().add(new THREE.Mesh(plain, material));
  renderer.render(last, new THREE.PerspectiveCamera()); // the context was lost in a battle: the last frame ended with a building that rose
  const asked = (prewarmPrograms(renderer, scene, camera, { target: 'the scene target', once: [ruin] }), askedOf(renderer)), under = (n, lit) => asked.filter((a) => a.planes === n && (a.target === 'the scene target') === lit);
  assert.deepEqual(under(1, true).flatMap((a) => a.list), cut);
  assert.deepEqual(under(1, false).flatMap((a) => a.list.map((o) => [o.geometry, o.material.type, o.material.side])), [plain, mapped].map((g) => [g, 'MeshDepthMaterial', THREE.BackSide]), 'one for each kind');
  assert.ok(under(0, true).some((a) => a.root === scene));
  assert.ok(!under(0, true).some((a) => a.list.some((o) => cut.includes(o))), 'whole things without a plane');
  assert.deepEqual([asked.every((a) => a.planes < 2), renderer.clippingPlanes], [true, []]);
});

test('every lit program is made once: the lights are the same from the first frame, also before anything moves (#415)', () => {
  const stage = readFileSync(new URL('../src/render/stage.js', import.meta.url), 'utf8');
  assert.deepEqual(stage.match(/mover\.castShadow = [^;]*;/g), ["mover.castShadow = shadows !== 'off';"], 'the number of shadows is part of the program');
});

test('the page draws once what a battle shows later: every building as it rises, the HQ and its ruin, the pieces of every kind, the drones (#415)', () => {
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8'), page = read('main.js');
  assert.ok(page.includes('once: [...(battle?.once ?? []), ...bases.prewarmOnce()]'), 'main.js hands them to prewarmPrograms');
  assert.ok(['bases.prewarmTextures()', 'battle?.textures', 'play?.combat?.prewarmTextures'].every((t) => page.includes(`...(${t}`) || page.includes(`...${t}`)), 'with the textures they need');
  assert.ok(/\n  const files = Promise\.all\(\[play\?\.structView\?\.ready, looks\]\)[^\n]*\n  const inTime = await Promise\.race\(\[files, [^\n]*setTimeout\(r, 4000\)[^\n]*\n  prepare\(\);\n  firstFrameOk = true;/.test(page),
    "once the buildings' models and the stickers are there, and after 4 seconds without them");
  assert.ok(/textures: \[[^\n]*, stickers\]\.filter\(Boolean\)/.test(page), 'the stickers with the textures');
  assert.ok(page.includes('this.enter(); rig.update(); lookAround(); draw(); speed?.readDevice(); }'), 'and the first frame of the battle itself, as it will be, under the loading screen');
  assert.ok(/prewarm = prewarmPrograms\([\s\S]{0,1600}\} finally \{\n\s*stage\.invalidateShadow\(\);/.test(page), 'and the cached sun map is drawn again after it, also when it failed halfway');
  for (const f of ['main.js', 'net/online_game.js']) {
    const text = read(f), at = text.indexOf('\n    prewarm() {'), body = text.slice(at, text.indexOf('\n    },', at));
    assert.ok(at > 0, f);
    for (const part of ['combat.group', 'combat.prewarmPieces(tanks.kinds)', '...drones.prewarm()', 'condorMarks.group', 'structView.prewarm()', '...tanks.prewarmOnce()', 'tanks.prewarmTextures()', 'structView.prewarmTextures()']) assert.ok(body.includes(part), `${f}: ${part}`);
  }
});

test('files that came too late are made ready under the next loading screen, never as a battle begins: they can come while it counts down (#415)', () => {
  const page = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8'), at = page.indexOf('\n    enter() {'), enter = page.slice(at, page.indexOf('\n    },', at));
  assert.ok(page.includes('\n  if (!inTime) files.then(() => { late = true; });'));
  assert.ok(page.includes('\n    warm() { unready ||= late; late = false; this.enter(); '), 'enter() then prepares, still behind J07');
  assert.ok(enter.includes('if (unready) prepare();') && !enter.includes('late'), 'the battle itself only after a lost context');
});

const level = fixtureLevel();
const world = () => { const seen = { movers: 0, casters: 0, hidden: 0 }; return { seen, stage: { shadows: 'high', addMover: () => { seen.movers++; return () => {}; }, staticCaster() { seen.casters++; }, dropCaster() {}, invalidateShadow() {}, setPropHidden() { seen.hidden++; } } }; };
const part = (name) => ({ name, geometry: new THREE.BoxGeometry(), matrix: new THREE.Matrix4() });

test('every kind of building has a stand-in made as a rising one is, and nothing of it is in the world (#415)', async () => {
  const { seen, stage } = world(), drawn = new Map(); // model name -> its geometry
  const loadModel = async (name) => { const p = part('base'); drawn.set(name, p.geometry); return { parts: [p] }; };
  const view = createStructureView(level, stage, null, { loadModel, loadMasks: async (names) => new Map(names.map((n) => [n, new THREE.Texture()])) });
  const [early] = view.prewarm(); // after 4 seconds without the models (main.js)
  await view.ready;
  const own = view.group.children.length, [root] = view.prewarm(), lods = root.children.filter((o) => o.isLOD);
  assert.deepEqual(lods.map((o) => o.name), Object.keys(STRUCTURES), 'every kind there is');
  for (const lod of lods) {
    const meshes = []; lod.traverse((o) => { if (o.isMesh) meshes.push(o); });
    assert.ok(meshes.length, `${lod.name}: its scaffold at least`);
    if (lod.name !== 'hq') assert.ok(meshes.some((m) => m.material.clippingPlanes?.length), `${lod.name}: the material that is cut off while it rises`);
  }
  assert.equal(root.children.filter((o) => o.isPoints).length, lods.length, 'the dust');
  for (const [name, g] of drawn) if (!name.includes('_ruin')) assert.ok(root.getObjectsByProperty('geometry', g).length, `${name} is drawn`);
  assert.deepEqual([root.parent, view.group.children.length, seen], [null, own, { movers: 0, casters: 0, hidden: 0 }], 'not in the scene, no mover, no caster, no prop hidden');
  assert.equal(view.prewarm()[0], root, 'kept: three.js releases a program with its last material');
  assert.notEqual(root, early, 'but not the boxes from before the models were there');
});

test('the HQ as it stands is drawn once beside its ruin, outside the scene and the world (#415)', () => {
  const { seen, stage } = world(), models = new Map();
  for (const name of baseModelNames()) models.set(name, { parts: [part('base')] });
  const view = createBaseView(stage, level, models), once = view.prewarmOnce();
  assert.equal(once.length, 2, 'the ruin and the standing HQ');
  for (const [name, model] of models) assert.ok(once.some((o) => o.getObjectsByProperty('geometry', model.parts[0].geometry).length), `${name} is drawn`);
  assert.deepEqual([once.map((o) => o.parent), view.group.children.length, seen], [[null, null], 0, { movers: 0, casters: 0, hidden: 0 }]);
});

test("the mask of every unit that has one goes to the graphics card while the page loads (#415)", () => {
  const models = new Map(tankModelNames().map((n) => [n, { parts: ['hull', 'turret', 'gun'].map(part) }]));
  for (const n of tankMaskNames()) models.set(n, new THREE.Texture());
  const view = createTankView({ shadows: 'off' }, level, models), textures = view.prewarmTextures();
  for (const n of tankMaskNames()) assert.ok(textures.includes(models.get(n)), n);
  assert.deepEqual(view.kinds, KINDS);
});

test('the first unit finds its programs drawn: its own at every distance, its shadow, its outline, the dark spot under it, and the marks of a selection (#418)', () => {
  const view = createTankView({ shadows: 'high', mover: { shadow: { camera: null } }, addMover: () => () => {}, onRender: () => () => {} }, level, null, { terrain: { uniforms: {} }, outline: true });
  const pools = view.group.children.filter((o) => o.isInstancedMesh && o.name.startsWith('tank')), once = new Set(view.prewarmOnce());
  const kindsOf = (list) => new Set(list.map((o) => `${o.material.type} ${o.name.endsWith('caster') ? 'shadow' : ''} ${Object.keys(o.geometry.attributes).sort()}`));
  assert.ok(pools.length > 40);
  assert.deepEqual(kindsOf([...once].filter((o) => pools.includes(o))), kindsOf(pools), 'one of every sort of drawing');
  assert.ok(once.size < pools.length / 4, 'not all of them: a program has one pipeline whatever the unit');
  for (const o of view.group.children) if (!pools.includes(o)) assert.ok(once.has(o), `${o.name || o.type}: the marks, the spots`);
  assert.ok([...once].every((o) => o.parent === view.group));
  view.dispose();
});

test('the green lamps and the symbols over the units are drawn once too (#418)', () => {
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const { stage } = world(), view = createStructureView(level, { ...stage, renderer: {} }, null, {});
  assert.ok(view.prewarm().some((o) => o.name === 'signal lamps'));
  assert.ok(/\n        play\?\.symbols\?\.prewarm\(\);/.test(read('main.js')), 'the symbols have a scene of their own: main.js asks for them');
});

test('the pieces of every kind are cut while the page loads, and those are the ones that fly (#415)', () => {
  let cut = 0;
  const partsOf = () => { cut++; return { hull: new THREE.BoxGeometry(4, 1, 2), top: new THREE.BoxGeometry(), turretAt: new THREE.Vector3() }; };
  const view = createWreckageView({ partsOf, groundAt: () => 0 }), root = view.prewarm(KINDS), ready = new Set(root.children.map((m) => m.geometry));
  assert.equal(cut, KINDS.length, 'every kind there is');
  assert.ok(root.children.length >= 2 * KINDS.length && !root.parent);
  for (const kind of KINDS) view.spawn({ kind, x: 0, z: 0 });
  assert.equal(cut, KINDS.length, 'none is cut in the battle');
  const flying = view.group.children.slice(1);
  assert.ok(flying.length && flying.every((m) => ready.has(m.geometry) && m.material === root.children[0].material));
  assert.equal(view.prewarm(KINDS), root);
});
