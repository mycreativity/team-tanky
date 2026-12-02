// Decals (level.decals, kinds from assets/decals/atlas.json): puddles, bare patches, path
// and earth edge strips, moss, pebbles, eroded banks, draped on the ground.
//
// Draping (decal_grid.js): every decal is a small grid on the height grid's nodes, raised in
// the vertex shader to the height the terrain grid draws at that point (terrainSurface, the
// same ring, cell and triangle as the terrain), so decals follow the drawn surface exactly
// at any zoom; a polygon offset keeps them on top without z-fighting. One mesh, one draw
// call, decals in DECAL_ORDER; transparent and without depth writes, so props (opaque,
// drawn first) cover them.
//
// Colour: straight alpha from the atlas (its colour is bled under the transparent pixels, so
// mipmaps keep no fringe), lit exactly like the ground (baked sun and sky, live shadow,
// haze). Strips repeat their cell along their length with derivatives of the unwrapped
// coordinate (no mip seam where the cell wraps) and fade out over their last metre.
//
// Puddles (G4): the water inside the painted rim (the light blue-grey pixels: blue above
// red) is replaced by a flat sky reflection: #8f9aa3 looking down from the zenith, paler
// towards grazing angles, keeping the painted strokes as small brightness changes; it is
// darkened in shadow (painterly, as on the board) and carries sun glints from a rippled
// normal, only where the sun reaches. The rim keeps its sharp painted outline.

import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { TERRAIN_GLSL } from './terrain_view.js';
import { makeAtlasTexture } from './textures.js';
import { buildDecalGrid, DECAL_PUDDLE, DECAL_STRIP } from './decal_grid.js';

const MAX_LOD = 4; // atlas mip level at most: the gutters between cells are 16 px at 4096 (8 at ATLAS_SIZE)
const STRIP_FADE = 1.0; // metres at both ends of a strip
const SKY_ZENITH = '#8f9aa3', SKY_GRAZING = '#a9b0b0';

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
uniform vec3 uSkyZenith, uSkyGrazing;
varying vec2 vLocal;
varying vec4 vSize, vRect;
`;

const ALBEDO = /* glsl */ `
  vec2 tuv = terrainUv(vTerrain.xz);
  vec3 terrainN = terrainNormal(vTerrain.xz);
  float flags = vSize.w;
  bool isStrip = mod(flags, 2.0) > 0.5, isPuddle = flags > 1.5;
  vec2 q = vec2(vLocal.x / vSize.x, vLocal.y / vSize.y) + 0.5;
  float along = q.x * vSize.z;
  // Derivatives before anything is discarded, of the unwrapped coordinate.
  vec2 gx = dFdx(vec2(along, q.y)) * vRect.zw, gy = dFdy(vec2(along, q.y)) * vRect.zw;
  float texels = max(length(gx), length(gy)) * uAtlasSize, limit = ${(2 ** MAX_LOD).toFixed(1)};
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
  float waterMask = isPuddle ? smoothstep(0.03, 0.07, decal.b - decal.r) : 0.0;
  diffuseColor = vec4(decal.rgb, decal.a);
`;

const WATER = /* glsl */ `
  if (waterMask > 0.0) {
    vec3 V = normalize(cameraPosition - vTerrain);
    float grazing = 1.0 - V.y;
    vec3 sky = mix(uSkyZenith, uSkyGrazing, smoothstep(0.2, 0.7, grazing));
    float lum = dot(decal.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 water = sky * clamp(lum / 0.45, 0.85, 1.15) * mix(0.5, 1.0, sunVis) * mix(0.75, 1.0, baked.g);
    // Glints: small ripples (a noise normal) that reflect the sun, sparse and sharp, plus a
    // faint sheen towards it; only where the sun reaches.
    vec2 rp = vTerrain.xz * 7.0;
    vec3 rn = normalize(vec3((tNoise(rp) - 0.5) * 0.9, 1.0, (tNoise(rp + 7.3) - 0.5) * 0.9));
    float glint = pow(max(dot(reflect(-V, rn), uSunDir), 0.0), 120.0) * 2.5 * smoothstep(0.55, 0.8, tNoise(rp * 0.37 + 3.1))
                + pow(max(dot(reflect(-V, vec3(0.0, 1.0, 0.0)), uSunDir), 0.0), 6.0) * 0.12;
    water += uSunColor * glint * sunVis;
    reflectedLight.directDiffuse *= 1.0 - waterMask;
    reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, water, waterMask);
  }
`;

/**
 * @param {object} level the Level (level.decals)
 * @param {{bitmap, kinds, size}} atlas textures.js loadDecalAtlas
 * @param {object} quality quality layers (decals are only made with textures:high)
 * @param {{uniforms: object}} terrain the terrain view (its height texture and grid placement)
 * @returns {{group: THREE.Group, mesh: THREE.Mesh|null, rebuildTextures(): void}}
 */
export function createDecalsView(level, atlas, quality, terrain) {
  const group = new THREE.Group();
  group.name = 'decals';
  const h = level.height;
  const grid = buildDecalGrid(level.decals, atlas.kinds, { minX: level.minX, minZ: level.minZ, cell: h.cell });
  for (const [kind, n] of grid.unknown) console.warn(`decals: kind "${kind}" is not in the atlas; ${n} decal(s) skipped`);
  if (grid.indices.length === 0) return { group, mesh: null, rebuildTextures() {} };

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(grid.positions, 3));
  geometry.setAttribute('aFrame', new THREE.BufferAttribute(grid.frame, 4));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(grid.size, 4));
  geometry.setAttribute('aRect', new THREE.BufferAttribute(grid.rect, 4));
  geometry.setIndex(new THREE.BufferAttribute(grid.indices, 1));

  const uniforms = {
    uAtlas: { value: makeAtlasTexture(atlas) },
    uAtlasSize: { value: atlas.size },
    uSkyZenith: { value: new THREE.Color(SKY_ZENITH) },
    uSkyGrazing: { value: new THREE.Color(SKY_GRAZING) },
  };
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
    shader.fragmentShader = TERRAIN_GLSL.fragmentPars + FRAGMENT_PARS + shader.fragmentShader
      .replace('#include <color_fragment>', ALBEDO)
      .replace('#include <lights_fragment_begin>', TERRAIN_GLSL.light + WATER)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '');
  };
  material.customProgramCacheKey = () => 'decals';
  applyHaze(material);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'decals';
  mesh.frustumCulled = false; // raised in the shader
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 1;
  group.add(mesh);

  function rebuildTextures() {
    uniforms.uAtlas.value.dispose();
    uniforms.uAtlas.value = makeAtlasTexture(atlas);
  }
  return { group, mesh, rebuildTextures, count: grid.drawn };
}

export { DECAL_PUDDLE, DECAL_STRIP };
