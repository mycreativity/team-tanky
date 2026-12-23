// Shader prewarm (#117): every program a match can need is compiled once the scene is built, while the loading
// screen is still up, so the first Fire, the first building placement and the first explosion do not stop a frame
// to compile (the Adreno compiler takes long over the terrain shader, #89).
//
// What three.js would otherwise compile late, and how it is compiled here:
// - every material in the scene graph, also those of objects hidden or out of view until they are needed (smoke,
//   glow, shells, spray, ground marks, the outline, the bases' doors): renderer.compile(scene), which walks all
//   objects, under the target the frame draws into (effects.js sceneTarget) and the scene's lights;
// - the terrain's variants (terrain_view.js prewarmVariants: the far program): each switched on, the terrain compiled, and
//   off again. three.js keeps every program a material has used (per material, by key), so switching later finds it compiled;
// - what is made later (a page that starts without tanks: the sandbox, the online start screen): stand-ins of every
//   tank kind, both sides and the outline (tank_view.js prewarmRoot), a felled pine (props_view.js) and the ruin of an
//   HQ (base_view.js), kept out of the scene;
// - the shadow pass's own depth programs, under a plain render target as the shadow map is: of casters with a depth
//   material of their own (the trees), and of all others (three's shared depth material, one program per side setting)
//   from materials of the same settings, kept alive here so the programs are not released;
// - materials with a clipping plane (a building that rises) and their shadows: compile() takes the number of planes of
//   the last drawing, so an empty scene is drawn with as many first (setPlanes);
// - the passes over the finished picture (effects.js).
// compile() only asks for the programs: the driver links them in the background (KHR_parallel_shader_compile), and
// three.js checks each at its first use, which holds that frame until the driver has answered (10 to 15 ms on a
// laptop, #359). So when all are asked for, each is checked here, also those that no frame has used yet. A program that
// is not asked for here is made at its first drawing, one after another: 150 to 300 ms each in WebKit the first time a
// phone sees it, where the rest takes some 20 ms each side by side (#415).
// The scene's lights are those of a battle: the number of shadows is part of every lit program (stage.js mover).
// Even then something is left for the first drawing of an object: its buffers go up, and the driver makes the pipeline
// of its program. What a shot, an explosion or the end of an HQ shows (`once`) is therefore drawn one time, by a camera
// that has all of it behind its back: no pixel changes, so nothing flashes. The shadow maps are drawn in that pass too,
// with only those objects in them: they are made then (4096 x 4096). The caller has the sun's cached map drawn again (#415).
// Each variant is drawn once the same way: the pipeline of the ground from afar took WebKit 140 ms, at the first zoom out (#418).
// A lost WebGL context takes all of this from the graphics card, so main.js does it once more when the context is back, also in the middle of a battle (#359).

import * as THREE from 'three';

const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }; // as WebGLShadowMap
const keep = []; // depth materials whose programs the shadow pass shares; never disposed
const EMPTY = new THREE.Scene();

/** From here on compile() makes programs for `n` clipping planes: three.js keeps the number of the last drawing. Every drawing starts again from its own. */
function setPlanes(renderer, camera, n) {
  const was = renderer.clippingPlanes;
  renderer.clippingPlanes = Array.from({ length: n }, () => new THREE.Plane());
  try { renderer.render(EMPTY, camera); } finally { renderer.clippingPlanes = was; }
}

const planesOf = (o) => Math.max(0, ...[o.material].flat().map((m) => m.clippingPlanes?.length ?? 0));

/** For compile() and depthProxies: these objects, wherever they stand, and nothing else. */
const only = (list) => Object.assign(new THREE.Group(), { traverse: (f) => list.forEach(f), traverseVisible() {} });

/**
 * Makes the programs ready (header). `target`: the render target the scene is drawn into (null: the canvas);
 * `variants`: [{root, on(), off()}], each compiled and drawn one time with `on` applied; `roots`: objects outside the scene (stand-ins
 * for what is made later, tank_view.js prewarmRoot) compiled with the scene's lights; `passes`: [{root, camera, target}],
 * the drawings over the finished picture; `textures`: those that go to the graphics card now instead of at first use;
 * `once`: objects in the scene or outside it that are drawn one time, hidden parts too, shadows included.
 * Returns {ms, programs} (the time it took and the renderer's program count after).
 */
export function prewarmPrograms(renderer, scene, camera, { target = null, variants = [], roots = [], passes = [], textures = [], once = [] } = {}) {
  const t0 = performance.now();
  const previous = renderer.getRenderTarget();
  const depthTarget = new THREE.WebGLRenderTarget(1, 1);
  const byPlanes = new Map([[0, []]]); // the meshes of `once` by their number of clipping planes
  for (const root of once) root.traverse((o) => { if (o.material) { const n = planesOf(o); byPlanes.set(n, [...(byPlanes.get(n) ?? []), o]); } });
  const ask = (at, root, eye = camera, lights = scene) => { renderer.setRenderTarget(at); renderer.compile(root, eye, lights); };
  const askShadow = (casting, standIns = []) => {
    const root = renderer.shadowMap.enabled ? depthProxies(casting, standIns) : null;
    if (root) ask(depthTarget, root);
  };
  try {
    for (const [n, list] of byPlanes) {
      renderer.setRenderTarget(depthTarget);
      setPlanes(renderer, camera, n);
      if (n === 0) {
        for (const p of passes) ask(p.target, p.root, p.camera, null);
        ask(target, scene);
        for (const r of roots) ask(target, r);
        for (const v of variants) {
          v.on();
          try { ask(target, v.root); } finally { v.off(); }
        }
        askShadow([scene, ...once], roots);
      }
      if (list.length) ask(target, only(list));
      if (n > 0) askShadow([only(list.filter((o) => [o.material].flat().some((m) => m.clipShadows)))]);
    }
  } finally {
    renderer.setRenderTarget(previous);
    depthTarget.dispose();
  }
  for (const t of textures) renderer.initTexture(t);
  for (const p of renderer.info.programs ?? []) p.getUniforms(); // three.js: checks the program if nothing has yet
  if (once.length) drawOnce(renderer, scene, camera, target, once, true);
  for (const v of variants) {
    v.on();
    try { drawOnce(renderer, scene, camera, target, [v.root], false); } finally { v.off(); }
  }
  return { ms: performance.now() - t0, programs: renderer.info.programs?.length ?? 0 };
}

const ALONE = 31; // the layer on which nothing stands but what drawOnce draws

/** Draws `roots` and nothing else into `target`, under the scene's lights, with all of it behind the camera (header); `shadows`: into the shadow maps too. */
function drawOnce(renderer, scene, camera, target, roots, shadows) {
  const undo = [], set = (o, key, value) => { const was = o[key]; undo.push(() => { o[key] = was; }); o[key] = value; };
  const eye = camera.clone();
  eye.layers.set(ALONE);
  eye.position.set(0, 1e5, 0);
  eye.rotation.set(Math.PI / 2, 0, 0); // it looks up
  set(renderer, 'autoClear', false);
  set(renderer.shadowMap, 'autoUpdate', shadows); // the shadow pass too: its maps are made now, and what `roots` cast makes the pass's programs (#415)
  set(renderer.shadowMap, 'needsUpdate', shadows);
  set(scene, 'onBeforeRender', () => {}); // no frame of the page
  const previous = renderer.getRenderTarget();
  try {
    scene.traverse((o) => {
      if (!o.isLight) return;
      set(o.layers, 'mask', o.layers.mask | 1 << ALONE); // without its lights the scene has other programs
      if (shadows && o.castShadow && o.shadow) set(o.shadow, 'needsUpdate', true); // the cached map too (stage.js): it holds only `roots` afterwards, so the caller has it drawn again
    });
    for (const root of roots) {
      if (!root.parent) { scene.add(root); undo.push(() => scene.remove(root)); }
      root.traverse((o) => {
        set(o, 'visible', true);
        if (!o.isMesh && !o.isPoints && !o.isLine) return; // an LOD is not on the layer, so it does not choose: every model of it is drawn
        set(o, 'frustumCulled', false);
        set(o.layers, 'mask', 1 << ALONE);
        if (o.count === 0) set(o, 'count', 1); // none of it at the moment, as after a battle: three.js would send no draw
        if (o.geometry.instanceCount === 0) set(o.geometry, 'instanceCount', 1);
        if (o.geometry.drawRange.count === 0) set(o.geometry.drawRange, 'count', 3);
      });
    }
    renderer.setRenderTarget(target);
    renderer.render(scene, eye);
  } finally {
    renderer.setRenderTarget(previous);
    while (undo.length) undo.pop()();
  }
}

/** A group of stand-ins for the shadow pass: per (its own depth material, mesh type, instance colours, depth side, attributes) of the casters. */
function depthProxies(casting, standIns) {
  const seen = new Map();
  [...casting, ...standIns].forEach((root, i) => root.traverse((o) => { // every mesh of `standIns` as a caster: tanks cast once they move
    if (!o.isMesh || (!o.castShadow && i < casting.length) || Array.isArray(o.material) || !o.material) return;
    const side = o.material.shadowSide ?? SHADOW_SIDE[o.material.side];
    const g = o.geometry.attributes;
    const key = `${o.customDepthMaterial?.uuid ?? ''}${o.isInstancedMesh ? 'i' : 'm'}${o.instanceColor ? 't' : ''}${side}${g.uv ? 'u' : ''}${g.uv1 ? 'v' : ''}${g.color ? 'c' : ''}`;
    if (!seen.has(key)) seen.set(key, { o, side });
  }));
  if (!seen.size) return null;
  const root = new THREE.Group();
  for (const { o, side } of seen.values()) {
    let mat = o.customDepthMaterial ?? keep.find((m) => m.side === side);
    if (!mat) { mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side }); keep.push(mat); }
    mat.side = side; // one of its own too: the shadow pass sets it before it draws
    const proxy = o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, mat, 1) : new THREE.Mesh(o.geometry, mat);
    if (o.instanceColor) proxy.instanceColor = o.instanceColor; // instance colours are another program
    root.add(proxy);
  }
  return root;
}
