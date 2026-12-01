// The ground surface: the heightfield as meshes of 64 by 64 m (32 cells), each with its
// own bounding sphere so three.js only draws the chunks in view. The colour comes from
// the ground map (flat colours per terrain for now, textures arrive in Task 12).
//
// Render-side only, to keep hex shapes out of sight: the ground map lookup is moved
// sideways by a few metres of tiling noise, borders between terrains are made crisp and
// irregular, grass varies in colour between a deeper green and a yellow olive (target
// G1), and the vertices of walls too steep to drive on are moved sideways by noise so
// cliffs do not run along straight hex edges (see wallOffsets). The world data itself is
// not changed.

import * as THREE from 'three';
import { hash2, fbm } from '../sim/rng.js';
import { bakeSunMask } from '../world/sunmask.js';
import { applyHaze, SEA_COLOR, SUN_DIR } from './stage.js';

export const CHUNK_CELLS = 32; // 64 m at HF_CELL = 2

const COLORS = {
  grassDeep: '#6f7d38',
  grassDry: '#9a9548',
  earth: '#a5814f',
  mud: '#4f3d2a',
  rock: '#8d8a84',
  sand: '#d4be8c',
};

// Noise texture: NOISE_SIZE texels square, tiling, four independent channels.
const NOISE_SIZE = 256;
const NOISE_SEED = 0x7a11;
// Lookups of the noise texture at sizes that do not divide each other, so the tiling
// does not show. Sizes are the metres one tile of the texture covers.
const WARP_TILE = 160; // features of about 40, 20 and 10 m
const DETAIL_TILE = 57; // features of about 14, 7 and 3.5 m
const BORDER_TILE = 23; // noise on the borders between terrains, features of 6, 3 and 1.5 m
const SHADING_BLUR = 2, SHADING_BLUR_PASSES = 2; // box blur radius in cells and passes: sigma about 4 m
const BUMP_TILT = 0.35; // normal tilt from the shading-only swells (about 0.2 in practice)
const SHARPEN = 3; // power on the noisy shares; higher gives harder borders
const WARP_METRES = 4.5; // how far the ground map lookup moves at most, per axis
const UNDERWATER_FULL = 1.6; // metres below the water where the seabed has the sea colour
// The waterline is drawn where the ground is SHORE_LIFT metres below the water, give or
// take SHORE_NOISE, so it does not follow the hex outline of the coast (placeholder sea).
const SHORE_LIFT = 0.2; // the coast band in heightfield.js already makes the waterline irregular
const SHORE_NOISE = 0.25;
// A strip of sand follows the waterline itself (target S1), not the hex blend: full sand
// up to BEACH_FULL metres above the water, none from BEACH_TOP. Not on rock or mud.
const BEACH_FULL = 0.3, BEACH_TOP = 0.75;
// Bare earth shows through grass in irregular patches (target G1). This also keeps
// single grass hexes from showing as green discs among forest and trail hexes, whose
// ground is partly earth. PATCH_EDGE is the noise level where a patch starts.
const PATCH_EDGE = [0.64, 0.68];
const PATCH_EARTH = 0.85; // share of the grass that turns into earth inside a patch
const SHORE_TILE = 41; // metres per tile of the noise lookup, features of 10, 5 and 2.5 m
const SEA_OPACITY = 0.6;
const SEA_MARGIN = 6000; // metres the placeholder sea reaches beyond the world
const HEIGHT_TEX_MIN = -3, HEIGHT_TEX_MAX = 1; // range of the 8-bit height texture for the sea

// Shared by the ground and the sea: how far below the water the visible waterline lies.
const SHORE_GLSL = /* glsl */ `
float shoreLift(vec2 wp) {
  float n = texture2D(uNoise, wp / ${SHORE_TILE.toFixed(1)} + 0.71).w * 0.7
          + texture2D(uNoise, wp / ${(SHORE_TILE * 2.7).toFixed(1)} + 0.13).w * 0.3;
  return ${SHORE_LIFT.toFixed(2)} + (n - 0.5) * ${(2 * SHORE_NOISE).toFixed(2)};
}
`;

// Sideways noise on walls (render only). Driveable ground (base slope up to 0.95) is
// not moved, so heights there match the heightfield exactly.
const WALL_SLOPE_FROM = 0.9, WALL_SLOPE_FULL = 1.6; // base slope where the shift starts and is full
const WALL_SHIFT = 4; // metres of noise amplitude (fbm rarely leaves 0.3..0.7: about 1.6 m in practice)
const WALL_WAVELENGTH = 18; // metres
const WALL_BLUR = 2; // box blur radius in cells on the weights, so the shift fades in smoothly

export function createTerrainView(hf, groundMap, map) {
  // Lighting reads a smoothed copy of the surface (see shadingHeights); the mesh itself
  // keeps the exact heights of the heightfield.
  const shading = shadingHeights(hf);
  const normals = computeNormals(hf, shading);
  const offsets = wallOffsets(hf, map.seed >>> 0);
  const t0 = performance.now();
  const sunMask = bakeSunMask({ ...hf, data: shading }, SUN_DIR);
  const sunMaskTex = new THREE.DataTexture(sunMask, hf.nx, hf.nz, THREE.RedFormat);
  sunMaskTex.magFilter = sunMaskTex.minFilter = THREE.LinearFilter;
  sunMaskTex.needsUpdate = true;
  const bakeMs = performance.now() - t0;
  const groundTex = new THREE.DataTexture(groundMap.data, groundMap.width, groundMap.height, THREE.RGBAFormat);
  groundTex.magFilter = THREE.LinearFilter;
  groundTex.minFilter = THREE.LinearFilter;
  groundTex.generateMipmaps = false;
  groundTex.needsUpdate = true;

  const uniforms = {
    uGround: { value: groundTex },
    uGroundRect: { value: new THREE.Vector4(groundMap.minX, groundMap.minZ, groundMap.width, groundMap.height) },
    uNoise: { value: createNoiseTexture() },
    uNoiseTiles: { value: new THREE.Vector3(1 / WARP_TILE, 1 / DETAIL_TILE, 1 / BORDER_TILE) },
    uWarp: { value: WARP_METRES },
    uGrassDeep: { value: new THREE.Color(COLORS.grassDeep) },
    uGrassDry: { value: new THREE.Color(COLORS.grassDry) },
    uEarth: { value: new THREE.Color(COLORS.earth) },
    uMud: { value: new THREE.Color(COLORS.mud) },
    uRock: { value: new THREE.Color(COLORS.rock) },
    uSand: { value: new THREE.Color(COLORS.sand) },
    uSea: { value: new THREE.Color(SEA_COLOR) },
    uSunMask: { value: sunMaskTex },
    // Heightfield grid for node textures: node (ix, iz) is texel (ix, iz).
    uGrid: { value: new THREE.Vector3(hf.minX, hf.minZ, hf.cell) },
    uGridSize: { value: new THREE.Vector2(hf.nx, hf.nz) },
  };

  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uGround, uNoise, uSunMask;
        uniform vec4 uGroundRect;
        uniform vec3 uGrid;
        uniform vec2 uGridSize;
        uniform vec3 uNoiseTiles;
        #define SHARPEN ${SHARPEN.toFixed(1)}
        uniform float uWarp;
        uniform vec3 uGrassDeep, uGrassDry, uEarth, uMud, uRock, uSand, uSea;
        ${SHORE_GLSL}
        float n3s(vec2 wp) { return texture2D(uNoise, wp * uNoiseTiles.z + 0.53).z; }`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= terrainSunMask;'))
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Cast shadows of the relief itself, baked at load (sunmask.js), applied to the
        // sunlight below in lights_fragment_begin.
        float terrainSunMask = texture2D(uSunMask, ((vHazeWorld.xz - uGrid.xy) / uGrid.z + 0.5) / uGridSize).r;
        {
          vec2 wp = vHazeWorld.xz;
          vec4 n1 = texture2D(uNoise, wp * uNoiseTiles.x);
          vec4 n2 = texture2D(uNoise, wp * uNoiseTiles.y + 0.37);
          vec2 warp = (n1.xy - 0.5) * 2.0 * uWarp + (n2.xy - 0.5) * 0.8 * uWarp;
          vec4 g = texture2D(uGround, (wp + warp - uGroundRect.xy + 0.5) / uGroundRect.zw);
          float grass = max(0.0, 1.0 - g.r - g.g - g.b - g.a);
          float patchNoise = n1.w * 0.7 + texture2D(uNoise, wp * uNoiseTiles.z + 0.21).w * 0.3;
          float bare = grass * smoothstep(${PATCH_EDGE[0].toFixed(3)}, ${PATCH_EDGE[1].toFixed(3)}, patchNoise) * ${PATCH_EARTH.toFixed(2)};
          g.r += bare;
          grass -= bare;
          float beach = (1.0 - smoothstep(${BEACH_FULL.toFixed(2)}, ${BEACH_TOP.toFixed(2)}, vHazeWorld.y + (n3s(wp) - 0.5) * 0.3))
            * max(0.0, 1.0 - 2.0 * (g.b + g.g));
          g *= 1.0 - beach;
          grass *= 1.0 - beach;
          g.a += beach;
          // Crisp, irregular borders instead of soft blends: each share is scaled by its
          // own noise, then sharpened. Where one terrain clearly dominates nothing changes.
          vec4 n3 = texture2D(uNoise, wp * uNoiseTiles.z + 0.53);
          vec4 jit = 0.55 + 0.9 * n3;
          vec4 sg = pow(g * jit, vec4(SHARPEN));
          float sgrass = pow(grass * (0.55 + 0.9 * n2.w), SHARPEN);
          float sum = sg.r + sg.g + sg.b + sg.a + sgrass;
          if (sum > 1e-6) { g = sg / sum; grass = sgrass / sum; }
          float dry = smoothstep(0.25, 0.75, n1.z * 0.65 + n2.z * 0.35);
          vec3 grassCol = mix(uGrassDeep, uGrassDry, dry);
          diffuseColor.rgb = grassCol * grass + uEarth * g.r + uMud * g.g + uRock * g.b + uSand * g.a;
          // Placeholder until the sea of Task 14. Wet, darker sand along the waterline
          // (target S1), then the seabed fades into the sea colour with depth, fully at
          // UNDERWATER_FULL metres; the second term makes sure the deep seabed matches
          // the plane beyond the terrain.
          float depth = -vHazeWorld.y - shoreLift(wp);
          diffuseColor.rgb *= mix(1.0, 0.55, smoothstep(-0.5, 0.0, depth) * g.a);
          float under = max(smoothstep(0.0, ${UNDERWATER_FULL.toFixed(1)}, depth), smoothstep(1.5, 2.6, -vHazeWorld.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, uSea, under);
        }`)
      // Shading-only swells: the normal tilts by noise. They help the low sun show
      // rolling ground (target R1) and keep light and shade from following straight hex
      // edges. The geometry and the shadows are not changed.
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec2 bp = vHazeWorld.xz;
        vec2 b1 = texture2D(uNoise, bp * uNoiseTiles.y + 0.37).xy - 0.5;
        vec2 b2 = texture2D(uNoise, bp * uNoiseTiles.x).zw - 0.5;
        // None under water, so the seabed shades like the flat plane beyond the terrain.
        vec2 tilt = (b1 * 0.65 + b2 * 0.35) * ${(2 * BUMP_TILT).toFixed(2)} * smoothstep(-1.5, 0.0, vHazeWorld.y);
        normal = normalize(normal + (viewMatrix * vec4(tilt.x, 0.0, tilt.y, 0.0)).xyz);
      }`);
  };
  material.customProgramCacheKey = () => 'terrain';
  applyHaze(material); // also provides vHazeWorld

  const group = new THREE.Group();
  group.name = 'terrain';
  const cxCount = Math.ceil((hf.nx - 1) / CHUNK_CELLS), czCount = Math.ceil((hf.nz - 1) / CHUNK_CELLS);
  for (let cz = 0; cz < czCount; cz++) {
    for (let cx = 0; cx < cxCount; cx++) {
      const mesh = new THREE.Mesh(buildChunk(hf, normals, offsets, cx * CHUNK_CELLS, cz * CHUNK_CELLS), material);
      // The relief shades itself through the baked sun mask, from the smoothed surface;
      // in the shadow map it would cast the small hex terrace steps as well. Objects
      // still cast into the shadow map onto the ground.
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.name = `terrain ${cx},${cz}`;
      group.add(mesh);
    }
  }
  group.add(createPlaceholderSea(hf, uniforms.uNoise));
  return { group, material, uniforms, sunMask, bakeMs };
}

/**
 * Placeholder sea until Task 14 (water_view.js). A see-through surface at y = 0 that
 * reaches far beyond the world into the haze, so the island reads as an island. It is
 * clear where the ground lies less than shoreLift() below it, which moves the waterline
 * off the hex outline of the coast. Under the terrain the seabed fades into SEA_COLOR
 * with depth; beyond the terrain a plane just below the deepest ground stands in for it.
 */
function createPlaceholderSea(hf, noiseUniform) {
  const n = hf.nx * hf.nz, heights = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const t = (hf.data[i] - HEIGHT_TEX_MIN) / (HEIGHT_TEX_MAX - HEIGHT_TEX_MIN);
    heights[i] = Math.round(255 * Math.min(1, Math.max(0, t)));
  }
  const heightTex = new THREE.DataTexture(heights, hf.nx, hf.nz, THREE.RedFormat);
  heightTex.magFilter = heightTex.minFilter = THREE.LinearFilter;
  heightTex.needsUpdate = true;

  const w = (hf.nx - 1) * hf.cell + 2 * SEA_MARGIN, d = (hf.nz - 1) * hf.cell + 2 * SEA_MARGIN;
  const cx = hf.minX + (hf.nx - 1) * hf.cell / 2, cz = hf.minZ + (hf.nz - 1) * hf.cell / 2;
  const plane = (y, material) => {
    const geometry = new THREE.PlaneGeometry(w, d);
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(cx, y, cz);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  };

  const surface = new THREE.MeshLambertMaterial({ color: SEA_COLOR, transparent: true, opacity: SEA_OPACITY, depthWrite: false });
  const seaUniforms = {
    uNoise: noiseUniform,
    uHeight: { value: heightTex },
    uHeightRect: { value: new THREE.Vector4(hf.minX, hf.minZ, (hf.nx - 1) * hf.cell, (hf.nz - 1) * hf.cell) },
    uGridSize: { value: new THREE.Vector2(hf.nx, hf.nz) },
  };
  surface.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, seaUniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uNoise, uHeight;
        uniform vec4 uHeightRect;
        uniform vec2 uGridSize;
        ${SHORE_GLSL}`)
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        {
          vec2 wp = vHazeWorld.xz;
          vec2 uv = (wp - uHeightRect.xy) / uHeightRect.zw;
          float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          vec2 tuv = (clamp(uv, 0.0, 1.0) * (uGridSize - 1.0) + 0.5) / uGridSize; // node centres
          float ground = mix(${HEIGHT_TEX_MIN.toFixed(1)}, ${HEIGHT_TEX_MAX.toFixed(1)}, texture2D(uHeight, tuv).r);
          ground = mix(${HEIGHT_TEX_MIN.toFixed(1)}, ground, inside);
          diffuseColor.a *= smoothstep(0.0, 0.25, -ground - shoreLift(wp));
        }`);
  };
  surface.customProgramCacheKey = () => 'placeholder sea';
  applyHaze(surface);

  const group = new THREE.Group();
  group.name = 'placeholder sea';
  group.add(plane(HEIGHT_TEX_MIN - 0.2, applyHaze(new THREE.MeshLambertMaterial({ color: SEA_COLOR }))));
  group.add(plane(0, surface));
  return group;
}

/**
 * Heights for lighting only: the swells and bumps of `data` on top of a blurred base
 * (SHADING_BLUR). The hex blend makes every hex a small terrace, flat near its centre and
 * steeper towards its neighbours; under the low sun those terraces showed as a lattice of
 * light and dark spots. Blurring the base over about 4 m removes the lattice and keeps
 * hills, cliffs and the detail of `data`.
 */
function shadingHeights(hf) {
  let blurred = Float32Array.from(hf.base);
  for (let pass = 0; pass < SHADING_BLUR_PASSES; pass++) blurred = boxBlur(blurred, hf.nx, hf.nz, SHADING_BLUR);
  const out = new Float32Array(hf.data.length);
  for (let i = 0; i < out.length; i++) out[i] = hf.data[i] - hf.base[i] + blurred[i];
  return out;
}

/** Normals of the whole grid from central differences, so chunk seams match. */
function computeNormals(hf, data) {
  const { nx, nz, cell } = hf;
  const out = new Float32Array(nx * nz * 3);
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const l = data[iz * nx + Math.max(ix - 1, 0)], r = data[iz * nx + Math.min(ix + 1, nx - 1)];
      const d = data[Math.max(iz - 1, 0) * nx + ix], u = data[Math.min(iz + 1, nz - 1) * nx + ix];
      const gx = (r - l) / (2 * cell), gz = (u - d) / (2 * cell);
      const len = Math.hypot(gx, 1, gz), o = (iz * nx + ix) * 3;
      out[o] = -gx / len;
      out[o + 1] = 1 / len;
      out[o + 2] = -gz / len;
    }
  }
  return out;
}

/**
 * Per grid point, a sideways shift {x, z} (interleaved) that is zero on driveable ground
 * and noise on walls. Each vertex keeps the height and normal of its own grid point, so
 * the surface is only moved, not reshaped.
 */
function wallOffsets(hf, seed) {
  const { nx, nz, base, cell } = hf;
  let w = new Float32Array(nx * nz);
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const l = base[iz * nx + Math.max(ix - 1, 0)], r = base[iz * nx + Math.min(ix + 1, nx - 1)];
      const d = base[Math.max(iz - 1, 0) * nx + ix], u = base[Math.min(iz + 1, nz - 1) * nx + ix];
      const slope = Math.hypot(r - l, u - d) / (2 * cell);
      const t = Math.min(1, Math.max(0, (slope - WALL_SLOPE_FROM) / (WALL_SLOPE_FULL - WALL_SLOPE_FROM)));
      w[iz * nx + ix] = t * t * (3 - 2 * t);
    }
  }
  for (let pass = 0; pass < 2; pass++) w = boxBlur(w, nx, nz, WALL_BLUR);
  const out = new Float32Array(nx * nz * 2);
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const o = iz * nx + ix;
      if (w[o] < 1e-3) continue;
      const x = (hf.minX + ix * cell) / WALL_WAVELENGTH, z = (hf.minZ + iz * cell) / WALL_WAVELENGTH;
      out[o * 2] = (fbm(seed + 41, x, z, 2) - 0.5) * 2 * WALL_SHIFT * w[o];
      out[o * 2 + 1] = (fbm(seed + 53, x, z, 2) - 0.5) * 2 * WALL_SHIFT * w[o];
    }
  }
  return out;
}

function boxBlur(src, nx, nz, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      let s = 0, n = 0;
      for (let k = Math.max(0, ix - r); k <= Math.min(nx - 1, ix + r); k++, n++) s += src[iz * nx + k];
      tmp[iz * nx + ix] = s / n;
    }
  }
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      let s = 0, n = 0;
      for (let k = Math.max(0, iz - r); k <= Math.min(nz - 1, iz + r); k++, n++) s += tmp[k * nx + ix];
      out[iz * nx + ix] = s / n;
    }
  }
  return out;
}

function buildChunk(hf, normals, offsets, ix0, iz0) {
  const ix1 = Math.min(ix0 + CHUNK_CELLS, hf.nx - 1), iz1 = Math.min(iz0 + CHUNK_CELLS, hf.nz - 1);
  const w = ix1 - ix0 + 1, h = iz1 - iz0 + 1;
  const pos = new Float32Array(w * h * 3), nor = new Float32Array(w * h * 3);
  let k = 0;
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++, k += 3) {
      const o = iz * hf.nx + ix;
      pos[k] = hf.minX + ix * hf.cell + offsets[o * 2];
      pos[k + 1] = hf.data[o];
      pos[k + 2] = hf.minZ + iz * hf.cell + offsets[o * 2 + 1];
      nor[k] = normals[o * 3];
      nor[k + 1] = normals[o * 3 + 1];
      nor[k + 2] = normals[o * 3 + 2];
    }
  }
  const index = new Uint16Array((w - 1) * (h - 1) * 6);
  let t = 0;
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
      // Split each quad along the diagonal that follows the surface better.
      const ha = pos[a * 3 + 1], hb = pos[b * 3 + 1], hc = pos[c * 3 + 1], hd = pos[d * 3 + 1];
      if (Math.abs(ha - hd) < Math.abs(hb - hc)) {
        index.set([a, c, d, a, d, b], t);
      } else {
        index.set([a, c, b, b, c, d], t);
      }
      t += 6;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

/** Tiling value noise, four independent channels, octaves of 4, 8 and 16 lattice cells. */
function createNoiseTexture() {
  const n = NOISE_SIZE, data = new Uint8Array(n * n * 4);
  const periods = [4, 8, 16], amps = [0.55, 0.3, 0.15];
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let c = 0; c < 4; c++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let v = 0;
        for (let o = 0; o < periods.length; o++) {
          const p = periods[o], fx = (x / n) * p, fy = (y / n) * p;
          const x0 = Math.floor(fx), y0 = Math.floor(fy);
          const tx = smooth(fx - x0), ty = smooth(fy - y0);
          const seed = NOISE_SEED + c * 977 + o * 131;
          const at = (i, j) => hash2(seed, ((i % p) + p) % p, ((j % p) + p) % p);
          const a = at(x0, y0), b = at(x0 + 1, y0), cc = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
          v += amps[o] * ((a + (b - a) * tx) * (1 - ty) + (cc + (d - cc) * tx) * ty);
        }
        data[(y * n + x) * 4 + c] = Math.round(v * 255);
      }
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
