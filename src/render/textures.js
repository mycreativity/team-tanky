// The painted ground textures and the decal atlas (Task 10's assets), loaded for the GPU.
//
// Ground: every channel's albedo (assets/textures/<channel>.jpg) and height map
// (<channel>_height.jpg) go into one layer of a texture array, height in alpha; the `_2`
// variants follow as layers 8 and up, with a height made from their own brightness (they
// have no painted height map; the blend only needs "where are the strokes high"). One
// array, because the ground shader picks its two strongest channels per pixel and reads
// them by index. Layers are decoded at TEXTURE_SIZE (half the delivered 2048): at the
// closest zoom (40 m wide on 1600 px) a 10 m tile covers about 400 px, so 1024 is still
// above one texel per pixel at DPR 1, and the array stays at about 84 MB with mips.
//
// The CPU copies (pixels and the atlas bitmap) are kept, so a lost WebGL context can make
// the textures again (makeGroundTexture / makeAtlasTexture).

import * as THREE from 'three';
import { GROUND } from '../world/level.js';

export const TEXTURE_SIZE = 1024;
export const ATLAS_SIZE = 2048; // the delivered 4096 atlas, halved: a 1.5 m strip keeps 210 px across

/**
 * Metres covered by one tile of each channel. The textures were painted as ~8 m patches,
 * but at the default view (about 12 px per metre) that makes the grass strokes a carpet of
 * small diagonal blotches; the board's strokes are 1 to 4 m, so the tiles are larger.
 */
export const TEXTURE_METRES = { grass: 16, grass_dry: 14, earth: 12, path: 12, mud: 10, sand: 10, sand_wet: 10, rock: 9 };

/**
 * How much of each texture's own light/dark variation is kept (1 = all, around the channel's
 * flat colour). The painted detail is strong; the large-scale variation comes from the macro
 * colour instead (G1), as on the board.
 */
export const TEXTURE_CONTRAST = { grass: 0.42, grass_dry: 0.7, earth: 0.8, path: 0.8, mud: 0.65, sand: 0.8, sand_wet: 0.9, rock: 1.0 };

/** Saturation kept per channel (1 = as painted): the board is olive-ochre, not lime (G1). */
export const TEXTURE_SATURATION = { grass: 0.82, grass_dry: 0.88, earth: 1.0, path: 0.9, mud: 0.68, sand: 0.9, sand_wet: 0.85, rock: 0.9 };

/** Channels with a `_2` variant, in the order of their layers (8, 9, ...). */
const VARIANTS = ['grass', 'earth', 'path', 'mud', 'sand', 'sand_wet', 'rock'];

const SRGB_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

const FETCH_ATTEMPTS = 4;
const FETCH_TIMEOUT_MS = 120000; // generous: jarvis serves over WiFi at a few hundred KB/s
const FETCH_PARALLEL = 4; // at most this many art files in flight: a simple dev server drops connections beyond that

let inFlight = 0;
const waiting = [];
async function slot() {
  if (inFlight >= FETCH_PARALLEL) await new Promise((r) => waiting.push(r));
  inFlight++;
}
function release() {
  inFlight--;
  const next = waiting.shift();
  if (next) next();
}

/**
 * A file as a Blob. A network error or a stalled request (FETCH_TIMEOUT_MS) is tried again
 * (FETCH_ATTEMPTS in all, waiting a little longer each time); an HTTP error is final.
 */
async function fetchBlob(url) {
  await slot();
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { final: true });
        return await response.blob();
      } catch (err) {
        if (!err.final && attempt < FETCH_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, 250 * attempt));
          continue;
        }
        throw new Error(`Could not load ${url}: ${err && err.message ? err.message : err}`);
      }
    }
  } finally {
    release();
  }
}

/** A JPEG or PNG at size x size, its sRGB bytes untouched (no colour management, no premultiply). */
async function decode(url, size) {
  const bitmap = await createImageBitmap(await fetchBlob(url), {
    colorSpaceConversion: 'none', premultiplyAlpha: 'none',
    resizeWidth: size, resizeHeight: size, resizeQuality: 'high',
  });
  return bitmap;
}

function pixels(bitmap) {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

/** The 2 % and 98 % points of a list of bytes. */
export function percentiles(values) {
  const hist = new Uint32Array(256);
  for (const v of values) hist[v]++;
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc < values.length * 0.02) lo = v + 1;
    if (acc <= values.length * 0.98) hi = v + 1;
  }
  return [Math.min(lo, 255), Math.min(hi, 255)];
}

/** Mean colour of RGBA sRGB bytes, in linear light (every 7th pixel). */
function linearMean(rgba) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < rgba.length; i += 28) {
    r += SRGB_TO_LINEAR[rgba[i]]; g += SRGB_TO_LINEAR[rgba[i + 1]]; b += SRGB_TO_LINEAR[rgba[i + 2]]; n++;
  }
  return [r / n, g / n, b / n];
}

/**
 * Loads the ground layers. Returns {size, layers, data: Uint8Array (layers * size * size * 4),
 * variant: layer index of each channel's variant (its own layer when it has none),
 * means: linear mean colour per layer}.
 */
export async function loadGroundTextures(base = 'assets/textures/') {
  const size = TEXTURE_SIZE;
  const files = [
    ...GROUND.map((c) => [`${c}.jpg`, `${c}_height.jpg`]),
    ...VARIANTS.map((c) => [`${c}_2.jpg`, null]),
  ];
  const decoded = await Promise.all(files.map(async ([albedo, height]) => [
    pixels(await decode(base + albedo, size)),
    height ? pixels(await decode(base + height, size)) : null,
  ]));
  const layers = files.length, texels = size * size;
  const data = new Uint8Array(layers * texels * 4);
  const means = [];
  const ranges = []; // 2..98 % range of each main layer's painted height
  decoded.forEach(([rgba, height], layer) => {
    const out = data.subarray(layer * texels * 4, (layer + 1) * texels * 4);
    out.set(rgba);
    if (height) {
      const values = new Uint8Array(texels);
      for (let i = 0; i < texels; i++) values[i] = out[i * 4 + 3] = height[i * 4];
      ranges.push(percentiles(values));
    } else {
      // No painted height: brightness, mapped onto the 2..98 % range of the channel's own
      // painted height, so the height blend treats the variant like its main layer.
      const lum = new Uint8Array(texels);
      for (let i = 0; i < texels; i++) lum[i] = (rgba[i * 4] * 54 + rgba[i * 4 + 1] * 183 + rgba[i * 4 + 2] * 19) >> 8;
      const [lo, hi] = percentiles(lum);
      const [tlo, thi] = ranges[GROUND.indexOf(VARIANTS[layer - GROUND.length])];
      const span = Math.max(1, hi - lo);
      for (let i = 0; i < texels; i++) {
        const t = Math.max(0, Math.min(1, (lum[i] - lo) / span));
        out[i * 4 + 3] = Math.round(tlo + t * (thi - tlo));
      }
    }
    means.push(linearMean(rgba));
  });
  const variant = GROUND.map((c, i) => (VARIANTS.includes(c) ? GROUND.length + VARIANTS.indexOf(c) : i));
  return { size, layers, data, variant, means };
}

/** The GPU texture array of loadGroundTextures' result (sRGB colour, linear height in alpha, mipmapped). */
export function makeGroundTexture(set) {
  const t = new THREE.DataArrayTexture(set.data, set.size, set.size, set.layers);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.colorSpace = THREE.SRGBColorSpace; // SRGB8_ALPHA8: the alpha (height) stays linear
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/**
 * Loads the decal atlas: {bitmap (ATLAS_SIZE square, straight alpha), kinds: atlas.json
 * scaled to 0..1 ({x, y, w, h, strip, aspect}, y from the top, aspect = pixel w / h)}.
 */
export async function loadDecalAtlas(base = 'assets/decals/') {
  const [bitmap, json] = await Promise.all([
    decode(base + 'atlas.png', ATLAS_SIZE),
    fetchBlob(base + 'atlas.json').then((b) => b.text()).then((t) => JSON.parse(t)),
  ]);
  const full = 4096;
  const kinds = {};
  for (const [kind, r] of Object.entries(json)) {
    kinds[kind] = { x: r.x / full, y: r.y / full, w: r.w / full, h: r.h / full, strip: !!r.strip, aspect: r.w / r.h };
  }
  return { bitmap, kinds, size: ATLAS_SIZE };
}

/** The GPU texture of the atlas (sRGB, straight alpha, top row first: v = 0 is the image's top). */
export function makeAtlasTexture(atlas) {
  const t = new THREE.Texture(atlas.bitmap);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.premultiplyAlpha = false;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Linear colour multipliers that bring a layer's mean to `target` (a THREE.Color, linear). */
export function balance(mean, target) {
  return new THREE.Vector3(target.r / mean[0], target.g / mean[1], target.b / mean[2]);
}
