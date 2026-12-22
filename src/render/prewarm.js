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
// Nothing is drawn, so nothing flashes. compile() only builds the programs; with KHR_parallel_shader_compile the
// driver links them in the background and three.js checks them at first use.

import * as THREE from 'three';

const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }; // as WebGLShadowMap
const keep = []; // depth materials whose programs the shadow pass shares; never disposed

/**
 * Compiles the programs (header). `target`: the render target the scene is drawn into (null: the canvas);
 * `variants`: [{root, on(), off()}], each compiled with `on` applied; `roots`: objects outside the scene (stand-ins
 * for what is made later, tank_view.js prewarmRoot) compiled with the scene's lights; `lightStates`: [{apply(), restore()}],
 * further light states the whole scene is compiled under; `textures`: those that go to the graphics card now instead of at
 * first use. Returns {ms, programs} (the time it took and the renderer's program count after).
 */
export function prewarmPrograms(renderer, scene, camera, { target = null, variants = [], roots = [], lightStates = [], textures = [] } = {}) {
  const t0 = performance.now();
  const previous = renderer.getRenderTarget();
  const depthTarget = new THREE.WebGLRenderTarget(1, 1);
  const depthRoot = depthProxies([scene, ...roots]);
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
  return { ms: performance.now() - t0, programs: renderer.info.programs?.length ?? 0 };
}

/** A group of stand-ins for the shadow pass: per (mesh type, depth side) of the casters without a customDepthMaterial. */
function depthProxies(roots) {
  const seen = new Map();
  roots.forEach((root, i) => root.traverse((o) => { // the stand-ins (i > 0) as casters: tanks cast once they move
    if (!o.isMesh || (!o.castShadow && i === 0) || o.customDepthMaterial || Array.isArray(o.material) || !o.material) return;
    const side = o.material.shadowSide ?? SHADOW_SIDE[o.material.side];
    const g = o.geometry.attributes;
    const key = `${o.isInstancedMesh ? 'i' : 'm'}${side}${g.uv ? 'u' : ''}${g.uv1 ? 'v' : ''}${g.color ? 'c' : ''}`;
    if (!seen.has(key)) seen.set(key, { o, side });
  }));
  if (!seen.size) return null;
  const root = new THREE.Group();
  for (const { o, side } of seen.values()) {
    let mat = keep.find((m) => m.side === side);
    if (!mat) { mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side }); keep.push(mat); }
    const proxy = o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, mat, 1) : new THREE.Mesh(o.geometry, mat);
    root.add(proxy);
  }
  return root;
}
