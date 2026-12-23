// Decals (level.decals, kinds from assets/decals/atlas.json): puddles, bare patches, path
// and earth edge strips, moss, pebbles, eroded banks, draped on the ground.
//
// Draping (decal_grid.js): every decal is a small grid on the height grid's nodes, raised in
// the vertex shader to the height the terrain grid draws at that point (terrainSurface, the
// same ring, cell and triangle as the terrain), so decals follow the drawn surface exactly
// at any zoom; a polygon offset keeps them on top without z-fighting. One mesh, one draw
// call, decals in DECAL_ORDER; transparent and without depth writes, so props (opaque,
// drawn first) cover them. With geometry:screen (the phone presets) only the decals in the
// view frustum are drawn: whenever the camera has moved a few metres (the props' refill step
// and margin, props_cull.js), the index runs of the decals in view are copied to the front of
// the index list in DECAL_ORDER (decal_grid.js compactRuns). The same decals are drawn in the
// same order, yet the high preset showed about 50 pixels off by one level in one channel
// (even with every culled decal over 100 m outside the view; drawing all through the same path
// was exact), so high keeps drawing all of them (its look stays pixel-identical).
//
// Colour: straight alpha from the atlas (its colour is bled under the transparent pixels, so
// mipmaps keep no fringe), lit exactly like the ground (baked sun and sky, live shadow,
// haze). Strips repeat their cell along their length with derivatives of the unwrapped
// coordinate (no mip seam where the cell wraps) and fade out over their last metre.
//
// Puddles (G4) are standing water in the ground shader (water_field.js marks the puddle
// decals' ellipses as water), so puddle decals themselves are not drawn: their painted rims
// read as stickers. Moss decals are dulled towards #5f6a35. Path edge strips fade where the
// ground under them is path, so their grass never lies on the path itself.
// With the wear map (?sandbox) a decal fades where a track or scorch lies (WEAR_GLSL
// decalFade): the ground draws those, and a bare patch or edge strip must not cover them.

import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { TERRAIN_GLSL, WEAR_GLSL } from './terrain_view.js';
import { makeAtlasTexture } from './textures.js';
import { buildDecalGrid, compactRuns, decalFamily } from './decal_grid.js';
import { refillMargin, refillStep, sphereInFrustum } from './props_cull.js';
import { inTurn } from './gpu_update.js';
import { sampleHeight } from '../world/level.js';

// Atlas mip level at most: the gutters between cells are 8 px at 2048 (ATLAS_SIZE), so 3 there;
// a smaller atlas (textures:medium, 1024) has 4 px gutters and stops one level earlier. The
// limit is in texels per pixel, so it is the same footprint on screen at every atlas size.
const MAX_LOD = 3;
const MAX_LOD_ATLAS = 2048;
const lodLimit = (atlasSize) => 2 ** MAX_LOD * Math.min(1, atlasSize / MAX_LOD_ATLAS);
const STRIP_FADE = 1.0; // metres at both ends of a strip
const MOSS_COLOR = '#5f6a35'; // G4: moss is dull olive

const VERTEX = /* glsl */ `
attribute vec4 aFrame;  // centre x, z, cos(rot), sin(rot)
attribute vec4 aSize;   // w, d, strip repeats, flags
attribute vec4 aRect;   // atlas rectangle (0..1, y from the top)
varying vec2 vLocal;
varying vec4 vSize, vRect;
`;

const VERTEX_MAIN = /* glsl */ `
  vec2 wxz = position.xz;
  vec3 transformed = vec3(wxz.x, terrainSurface(wxz), wxz.y);
  vTerrain = transformed;
  vec2 dd = wxz - aFrame.xy;
  vLocal = vec2(dd.x * aFrame.z - dd.y * aFrame.w, dd.x * aFrame.w + dd.y * aFrame.z);
  vSize = aSize;
  vRect = aRect;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uAtlasSize;
uniform float uLodLimit; // texels per pixel at most (MAX_LOD)
uniform vec3 uMoss;
varying vec2 vLocal;
varying vec4 vSize, vRect;
`;

const DISCARD = 'if (decal.a < 0.004) discard;';
const ALBEDO = /* glsl */ `
  vec2 tuv = terrainUv(vTerrain.xz);
  vec3 terrainN = terrainNormal(vTerrain.xz);
  float flags = vSize.w;
  bool isStrip = mod(flags, 2.0) > 0.5, isMoss = mod(flags, 8.0) > 3.5, isPathEdge = flags > 7.5;
  vec2 q = vec2(vLocal.x / vSize.x, vLocal.y / vSize.y) + 0.5;
  float along = q.x * vSize.z;
  // Derivatives before anything is discarded, of the unwrapped coordinate.
  vec2 gx = dFdx(vec2(along, q.y)) * vRect.zw, gy = dFdy(vec2(along, q.y)) * vRect.zw;
  float texels = max(length(gx), length(gy)) * uAtlasSize, limit = uLodLimit;
  if (texels > limit) { gx *= limit / texels; gy *= limit / texels; }
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) discard;
  vec2 cellUv = vec2(isStrip ? fract(along) : q.x, q.y);
  vec2 inset = vec2(min(texels, limit) * 0.5 / uAtlasSize);
  vec2 auv = clamp(vRect.xy + cellUv * vRect.zw, vRect.xy + inset, vRect.xy + vRect.zw - inset);
  vec4 decal = textureGrad(uAtlas, auv, gx, gy);
  if (isStrip) {
    // Ragged ends and a ragged earth side (the image bottom), so a strip never shows its
    // rectangle: the painted earth melts into the ground's own earth.
    float end = min(q.x, 1.0 - q.x) * vSize.x;
    decal.a *= smoothstep(0.0, min(${STRIP_FADE.toFixed(2)}, 0.25 * vSize.x) * (0.5 + tNoise(vec2(q.y * 5.0, 1.7))), end);
    float cut = 0.4 + 0.35 * tNoise(vec2(q.x * vSize.x * 1.3, 4.1));
    decal.a *= 1.0 - smoothstep(cut, cut + 0.12, q.y);
  }
  if (decal.a < 0.004) discard;
  if (isPathEdge) decal.a *= 1.0 - smoothstep(0.35, 0.75, texture2D(uGroundA, tuv).a); // not on the path
  if (isMoss) {
    const vec3 lw = vec3(0.2126, 0.7152, 0.0722);
    decal.rgb = mix(decal.rgb, uMoss * dot(decal.rgb, lw) / dot(uMoss, lw), 0.65);
  }
  diffuseColor = vec4(decal.rgb, decal.a);
`;


/**
 * @param {object} level the Level (level.decals)
 * @param {{bitmap, kinds, size}} atlas textures.js loadDecalAtlas
 * @param {object} quality quality layers (decals are made with textures:medium and high)
 * @param {{uniforms: object}} terrain the terrain view (its height texture and grid placement)
 * @returns {{group: THREE.Group, mesh: THREE.Mesh|null, rebuildTextures(): void}}
 */
export function createDecalsView(level, atlas, quality, terrain) {
  const group = new THREE.Group();
  group.name = 'decals';
  const h = level.height;
  const drawn = level.decals.filter((d) => decalFamily(d.kind) !== 'puddle'); // puddles are ground water
  const grid = buildDecalGrid(drawn, atlas.kinds, { minX: level.minX, minZ: level.minZ, cell: h.cell });
  for (const [kind, n] of grid.unknown) console.warn(`decals: kind "${kind}" is not in the atlas; ${n} decal(s) skipped`);
  if (grid.indices.length === 0) return { group, mesh: null, rebuildTextures() {} };

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(grid.positions, 3));
  geometry.setAttribute('aFrame', new THREE.BufferAttribute(grid.frame, 4));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(grid.size, 4));
  geometry.setAttribute('aRect', new THREE.BufferAttribute(grid.rect, 4));
  const runs = grid.indices.slice(); // the drawn runs, in front
  const indexes = quality.geometry === 'screen' ? inTurn(() => new THREE.BufferAttribute(runs, 1)) : null; // other decals in sight: gpu_update.js
  geometry.setIndex(indexes?.now ?? new THREE.BufferAttribute(runs, 1));

  const uniforms = {
    uAtlas: { value: makeAtlasTexture(atlas) },
    uAtlasSize: { value: atlas.size },
    uLodLimit: { value: lodLimit(atlas.size) },
    uMoss: { value: new THREE.Color(MOSS_COLOR) },
  };
  // With the wear map (?sandbox) a decal gives way to the tracks and scorch over it, so they
  // are never hidden under a bare patch or an edge strip (the ground draws them, WEAR_GLSL).
  const wear = !!terrain.wear;
  const mask = !!terrain.groundShadow; // groundShadow:mask (#214): the same shadow as the ground under them
  const material = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false });
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -4;
  material.onBeforeCompile = (shader) => {
    // The terrain's uniform objects themselves: grid placement and textures stay in step.
    Object.assign(shader.uniforms, terrain.uniforms, uniforms);
    shader.vertexShader = TERRAIN_GLSL.vertexPars + VERTEX + shader.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', VERTEX_MAIN);
    shader.fragmentShader = TERRAIN_GLSL.fragmentPars + (mask ? TERRAIN_GLSL.maskPars : '') + (wear ? WEAR_GLSL.pars : '') + FRAGMENT_PARS + shader.fragmentShader
      .replace('#include <color_fragment>', wear ? ALBEDO.replace(DISCARD, WEAR_GLSL.decalFade + DISCARD) : ALBEDO)
      .replace('#include <lights_fragment_begin>', mask ? TERRAIN_GLSL.lightMask : TERRAIN_GLSL.light)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '');
  };
  material.customProgramCacheKey = () => (wear ? 'decals wear' : 'decals') + (mask ? ' mask' : '');
  applyHaze(material);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'decals';
  mesh.frustumCulled = false; // raised in the shader
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 1;
  group.add(mesh);

  // Culling (geometry:screen): a sphere per decal (its circle on the ground at the height grid's
  // height, widened for a 45 degree slope across it and the drawn surface's offset from the
  // height grid).
  const nd = grid.starts.length - 1;
  const spheres = new Float32Array(nd * 4);
  let minY = Infinity;
  for (let i = 0; i < nd; i++) {
    const x = grid.circles[i * 3], z = grid.circles[i * 3 + 1], r = grid.circles[i * 3 + 2];
    const y = sampleHeight(level, x, z);
    minY = Math.min(minY, y);
    spheres.set([x, y, z, r * 1.5 + 2], i * 4);
  }
  const frustum = new THREE.Frustum(), planes = new Float64Array(24), pm = new THREE.Matrix4();
  const last = new THREE.Vector3(Infinity, Infinity, Infinity);
  let lastProj = '';
  if (indexes) mesh.onBeforeRender = (renderer, scene, camera) => { // three.js reads the geometry's index after this
    const c = camera.position;
    const height = Math.max(1, c.y - minY);
    const proj = `${camera.projectionMatrix.elements[0]},${camera.projectionMatrix.elements[5]}`;
    if (proj === lastProj && last.distanceTo(c) <= refillStep(height)) return;
    lastProj = proj;
    last.copy(c);
    frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    frustum.planes.forEach((pl, i) => { planes[i * 4] = pl.normal.x; planes[i * 4 + 1] = pl.normal.y; planes[i * 4 + 2] = pl.normal.z; planes[i * 4 + 3] = pl.constant; });
    const margin = refillMargin(height);
    const n = compactRuns(grid.starts, (i) => sphereInFrustum(planes, spheres[i * 4], spheres[i * 4 + 1], spheres[i * 4 + 2], spheres[i * 4 + 3], margin), grid.indices, runs);
    geometry.setDrawRange(0, n);
    geometry.setIndex(indexes.changed());
    geometry.index.clearUpdateRanges();
    geometry.index.addUpdateRange(0, n);
  };

  function rebuildTextures() {
    uniforms.uAtlas.value.dispose();
    uniforms.uAtlas.value = makeAtlasTexture(atlas);
  }
  return { group, mesh, rebuildTextures, count: grid.drawn };
}

