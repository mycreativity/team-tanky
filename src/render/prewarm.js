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
// - the movers' shadow map (stage.js): while no tank is in the scene (the online start screen) its light casts no
//   shadow, and the first tank turns it on, which changes every lit program's key. Both states are compiled;
// - what is made later (a page that starts without tanks: the sandbox, the online start screen): stand-ins of every
//   tank kind, both sides and the outline (tank_view.js prewarmRoot), a felled pine (props_view.js) and the ruin of an
//   HQ (base_view.js), kept out of the scene;
// - the shadow pass's own depth programs for casters without a depth material of their own (three's shared depth
//   material, one program per side setting): compiled from materials of the same settings, kept alive here so the
//   programs are not released, under a plain render target as the shadow map is.
// compile() only asks for the programs: the driver links them in the background (KHR_parallel_shader_compile), and
// three.js checks each at its first use, which holds that frame until the driver has answered (10 to 15 ms on a
// laptop, #359). So when all are asked for, each is checked here, also those that no frame has used yet.
// Even then something is left for the first drawing of an object: its buffers go up, and the driver makes the pipeline
// of its program. What a shot, an explosion or the end of an HQ shows (`once`) is therefore drawn one time, by a camera
// that has all of it behind its back: no pixel changes, so nothing flashes. The shadow maps are drawn in that pass too,
// with only those objects in them: they are made then (4096 x 4096), and the pass's programs for materials with a
// clipping plane (a building that rises) come only that way. The caller has the sun's cached map drawn again (#415).
// compile() knows no clipping planes, so an object whose material has one belongs in `once`, not in `roots`.
// A lost WebGL context takes all of this from the graphics card, so main.js does it once more when the context is back, also in the middle of a battle (#359).

import * as THREE from 'three';

const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }; // as WebGLShadowMap
const keep = []; // depth materials whose programs the shadow pass shares; never disposed
const clipped = new Map(); // key -> the material of clipProxies, never disposed either

/**
 * Makes the programs ready (header). `target`: the render target the scene is drawn into (null: the canvas);
 * `variants`: [{root, on(), off()}], each compiled with `on` applied; `roots`: objects outside the scene (stand-ins
 * for what is made later, tank_view.js prewarmRoot) compiled with the scene's lights; `lightStates`: [{apply(), restore()}],
 * further light states the whole scene is compiled under, the last one that of a battle; `textures`: those that go to the
 * graphics card now instead of at first use; `once`: objects in the scene or outside it that are drawn one time, hidden
 * parts too, shadows included. Returns {ms, programs} (the time it took and the renderer's program count after).
 */
export function prewarmPrograms(renderer, scene, camera, { target = null, variants = [], roots = [], lightStates = [], textures = [], once = [] } = {}) {
  const t0 = performance.now();
  const previous = renderer.getRenderTarget();
  const depthTarget = new THREE.WebGLRenderTarget(1, 1);
  const depthRoot = depthProxies([scene, ...once], roots);
  try {
    for (const state of [null, ...lightStates]) {
      state?.apply();
      try {
        renderer.setRenderTarget(target);
        renderer.compile(scene, camera);
        for (const r of roots) renderer.compile(r, camera, scene);
        for (const v of variants) {
          v.on();
          try { renderer.compile(v.root, camera, scene); } finally { v.off(); }
        }
        if (depthRoot && renderer.shadowMap.enabled) {
          renderer.setRenderTarget(depthTarget);
          renderer.compile(depthRoot, camera, scene);
        }
      } finally {
        state?.restore(); // also when a compile throws: the light state and the defines are as they were
      }
    }
  } finally {
    renderer.setRenderTarget(previous);
    depthTarget.dispose();
  }
  for (const t of textures) renderer.initTexture(t);
  for (const p of renderer.info.programs ?? []) p.getUniforms(); // three.js: checks the program if nothing has yet
  if (once.length) {
    const states = [null, ...lightStates];
    states.forEach((state, i) => {
      const cut = renderer.shadowMap.enabled ? clipProxies(once, i) : null, last = i === states.length - 1;
      if (!cut && !last) return;
      state?.apply();
      try {
        // The shadow pass reads the light counts of the drawing before it, so those are set to this state first.
        renderer.setRenderTarget(target);
        renderer.compile(new THREE.Group(), camera, scene); // nothing to compile, the scene's lights are set up
        renderer.setRenderTarget(previous);
        if (cut) drawOnce(renderer, scene, camera, target, [cut]); // a light state at a time: a material keeps its first program
        if (last) drawOnce(renderer, scene, camera, target, once);
      } finally {
        renderer.setRenderTarget(previous);
        state?.restore();
      }
    });
  }
  return { ms: performance.now() - t0, programs: renderer.info.programs?.length ?? 0 };
}

/**
 * three.js keeps one depth material per material with a clipping plane, and picks its program at the first mesh that
 * material casts with: a later mesh with other attributes may make another one, whenever it happens to be drawn first
 * (the HQ, #415). So each kind of caster in `roots` gets a material of its own here, with it as the only mesh, and one per
 * light state (`state`). null: none.
 */
function clipProxies(roots, state) {
  const found = new Map();
  for (const root of roots) root.traverse((o) => {
    const m = o.material;
    if (!o.isMesh || !o.castShadow || !m?.clipShadows || !m.clippingPlanes?.length) return;
    const g = o.geometry.attributes;
    const key = `${state}${m.side}${g.uv ? 'u' : ''}${g.uv1 ? 'v' : ''}${g.color ? 'c' : ''}`;
    if (!found.has(key)) found.set(key, o);
  });
  if (!found.size) return null;
  const group = new THREE.Group();
  for (const [key, o] of found) {
    if (!clipped.has(key)) clipped.set(key, new THREE.MeshBasicMaterial({ side: o.material.side, clipShadows: true, colorWrite: false, depthWrite: false }));
    const material = clipped.get(key);
    material.clippingPlanes = o.material.clippingPlanes;
    const proxy = new THREE.Mesh(o.geometry, material);
    proxy.castShadow = true;
    group.add(proxy);
  }
  return group;
}

const ALONE = 31; // the layer on which nothing stands but what drawOnce draws

/** Draws `roots` and nothing else into `target`, under the scene's lights, with all of it behind the camera (header). */
function drawOnce(renderer, scene, camera, target, roots) {
  const undo = [], set = (o, key, value) => { const was = o[key]; undo.push(() => { o[key] = was; }); o[key] = value; };
  const eye = camera.clone();
  eye.layers.set(ALONE);
  eye.position.set(0, 1e5, 0);
  eye.rotation.set(Math.PI / 2, 0, 0); // it looks up
  set(renderer, 'autoClear', false);
  set(renderer.shadowMap, 'autoUpdate', true); // the shadow pass too: its maps are made now, and what `roots` cast makes the pass's programs (#415)
  set(renderer.shadowMap, 'needsUpdate', true);
  set(scene, 'onBeforeRender', () => {}); // no frame of the page
  const previous = renderer.getRenderTarget();
  try {
    scene.traverse((o) => {
      if (!o.isLight) return;
      set(o.layers, 'mask', o.layers.mask | 1 << ALONE); // without its lights the scene has other programs
      if (o.castShadow && o.shadow) set(o.shadow, 'needsUpdate', true); // the cached map too (stage.js): it holds only `roots` afterwards, so the caller has it drawn again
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
      });
    }
    renderer.setRenderTarget(target);
    renderer.render(scene, eye);
  } finally {
    renderer.setRenderTarget(previous);
    while (undo.length) undo.pop()();
  }
}

/** A group of stand-ins for the shadow pass: per (mesh type, instance colours, depth side, attributes) of the casters without a customDepthMaterial. */
function depthProxies(casting, standIns) {
  const seen = new Map();
  [...casting, ...standIns].forEach((root, i) => root.traverse((o) => { // every mesh of `standIns` as a caster: tanks cast once they move
    if (!o.isMesh || (!o.castShadow && i < casting.length) || o.customDepthMaterial || Array.isArray(o.material) || !o.material) return;
    const side = o.material.shadowSide ?? SHADOW_SIDE[o.material.side];
    const g = o.geometry.attributes;
    const key = `${o.isInstancedMesh ? 'i' : 'm'}${o.instanceColor ? 't' : ''}${side}${g.uv ? 'u' : ''}${g.uv1 ? 'v' : ''}${g.color ? 'c' : ''}`;
    if (!seen.has(key)) seen.set(key, { o, side });
  }));
  if (!seen.size) return null;
  const root = new THREE.Group();
  for (const { o, side } of seen.values()) {
    let mat = keep.find((m) => m.side === side);
    if (!mat) { mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side }); keep.push(mat); }
    const proxy = o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, mat, 1) : new THREE.Mesh(o.geometry, mat);
    if (o.instanceColor) proxy.instanceColor = o.instanceColor; // instance colours are another program
    root.add(proxy);
  }
  return root;
}
