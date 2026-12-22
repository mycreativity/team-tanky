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
// textures:lite is medium's size with the ground shader at one fetch per tile (terrain_view.js GROUND_LITE).
// textures:medium (the phone presets) decodes at half that again (TEXTURE_SIZES, ATLAS_SIZES):
// a phone shows the default view at about 13 device pixels per metre, so a 16 m grass tile at
// 512 (32 texels per metre) still minifies, and the array is about 21 MB, the atlas 5.6 MB.
//
// Decoding is limited to DECODE_PARALLEL images at a time (fetch, decode, resize and read-back):
// a 2048 JPEG is decoded at full size before it is resized (16.8 MB each), the atlas at 4096
// (67 MB), and decoding all of them at once could take several hundred MB at the peak, which
// is what gets a Safari tab killed on a phone.
//
// The CPU copies (pixels and the atlas bitmap) are kept, so a lost WebGL context can make
// the textures again (makeGroundTexture / makeAtlasTexture).
//
// compression:astc (#135, the medium and low presets): the same ground array and atlas at the
// medium size, encoded offline to ASTC 4x4 (tools/textures/encode_astc.py, assets/compressed/),
// loaded as they are (loadGroundTexturesAstc, loadDecalAtlasAstc) where the GPU has
// WEBGL_compressed_texture_astc (astcSupported). The GPU keeps them compressed: 8 bits a texel
// instead of 32. What loadGroundTextures computes from the pixels (the layers' mean colours, the
// variants' heights) was computed by the tool; ground.json carries the means. The kept CPU copy is
// the compressed bytes. The wear map's tread bands come as tread.png (no CPU copy of the atlas).

import * as THREE from 'three';
import { GROUND } from '../world/level.js';
import { track } from '../level/loading.js';
import { parseTktx } from './astc_container.js';

export const TEXTURE_SIZE = 1024;
export const ATLAS_SIZE = 2048; // the delivered 4096 atlas, halved: a 1.5 m strip keeps 210 px across
/** Ground layer and atlas size per `textures` level (low draws flat colours and loads neither). */
export const TEXTURE_SIZES = { lite: TEXTURE_SIZE / 2, medium: TEXTURE_SIZE / 2, high: TEXTURE_SIZE };
export const ATLAS_SIZES = { lite: ATLAS_SIZE / 2, medium: ATLAS_SIZE / 2, high: ATLAS_SIZE };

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
const DECODE_PARALLEL = 2; // at most this many images decoded at a time (memory peak, see the header)

/** A counting semaphore: `await take()` before the work, `give()` after it. A freed slot goes straight to the next waiter. */
function limiter(max) {
  let busy = 0;
  const waiting = [];
  return {
    async take() {
      if (busy < max) { busy++; return; }
      await new Promise((r) => waiting.push(r)); // the slot is handed over by give()
    },
    give() {
      const next = waiting.shift();
      if (next) next(); else busy--;
    },
  };
}
const fetchSlots = limiter(FETCH_PARALLEL);
const decodeSlots = limiter(DECODE_PARALLEL);

/**
 * A file as a Blob. A network error or a stalled request (FETCH_TIMEOUT_MS) is tried again
 * (FETCH_ATTEMPTS in all, waiting a little longer each time); an HTTP error is final.
 */
async function fetchBlob(url) {
  await fetchSlots.take();
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { final: true });
        return await track(response, url).blob();
      } catch (err) {
        if (!err.final && attempt < FETCH_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, 250 * attempt));
          continue;
        }
        throw new Error(`Could not load ${url}: ${err && err.message ? err.message : err}`);
      }
    }
  } finally {
    fetchSlots.give();
  }
}

/**
 * A JPEG or PNG at size x size, its sRGB bytes untouched (no colour management, no premultiply),
 * passed through `then(bitmap)`. The fetch runs freely (FETCH_PARALLEL); the decode and `then`
 * hold one of the DECODE_PARALLEL slots.
 */
async function decoded(url, size, then = (bitmap) => bitmap) {
  const blob = await fetchBlob(url);
  await decodeSlots.take();
  try {
    return then(await createImageBitmap(blob, {
      colorSpaceConversion: 'none', premultiplyAlpha: 'none',
      resizeWidth: size, resizeHeight: size, resizeQuality: 'high',
    }));
  } finally {
    decodeSlots.give();
  }
}

/** The RGBA bytes of an image at size x size; the bitmap is closed after the read-back. */
function decodedPixels(url, size) {
  return decoded(url, size, (bitmap) => {
    const data = pixels(bitmap);
    bitmap.close();
    return data;
  });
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
 * Loads the ground layers at `size` x `size` (TEXTURE_SIZES). Returns {size, layers, data: Uint8Array (layers * size * size * 4),
 * variant: layer index of each channel's variant (its own layer when it has none),
 * means: linear mean colour per layer}.
 */
export async function loadGroundTextures(base = 'assets/textures/', size = TEXTURE_SIZE) {
  const files = [
    ...GROUND.map((c) => [`${c}.jpg`, `${c}_height.jpg`]),
    ...VARIANTS.map((c) => [`${c}_2.jpg`, null]),
  ];
  const images = await Promise.all(files.map(async ([albedo, height]) => Promise.all([
    decodedPixels(base + albedo, size),
    height ? decodedPixels(base + height, size) : null,
  ])));
  const layers = files.length, texels = size * size;
  const data = new Uint8Array(layers * texels * 4);
  const means = [];
  const ranges = []; // 2..98 % range of each main layer's painted height
  images.forEach(([rgba, height], layer) => {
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

/** Where the compressed textures are (tools/textures/encode_astc.py). */
export const COMPRESSED_BASE = 'assets/compressed/';

/**
 * A first guess whether this browser's WebGL 2 has ASTC (WEBGL_compressed_texture_astc), on a small
 * canvas of its own with the renderer's context attributes (stage.js; `attributes`), because the
 * art starts loading before the renderer exists; that context is let go at once. It only picks
 * which files to fetch: verifyUpload decides on the renderer itself. `make` is for tests.
 */
export function astcSupported(make = () => document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance', stencil: true })) {
  let gl = null;
  try {
    gl = make();
    return !!gl?.getExtension('WEBGL_compressed_texture_astc');
  } catch {
    return false;
  } finally {
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/**
 * Uploads compressed `textures` on `renderer` once (initTexture) and checks it took: the renderer's
 * own context must have WEBGL_compressed_texture_astc (three.js r160 would otherwise upload with a
 * null format and throw nothing: a black ground), and the upload must leave no GL error (a driver
 * that refuses the format or runs out of memory). Errors left over from before are cleared first.
 * Returns null when all is well, else the reason.
 */
export function verifyUpload(renderer, textures) {
  if (!renderer.extensions.has('WEBGL_compressed_texture_astc')) return 'the renderer has no WEBGL_compressed_texture_astc';
  const before = renderer.getContext();
  for (let i = 0; i < 16 && before.getError() !== before.NO_ERROR; i++) { /* clear */ }
  try {
    for (const t of textures) renderer.initTexture(t);
  } catch (err) {
    return `upload failed: ${err.message || err}`;
  }
  const gl = renderer.getContext();
  const error = gl.getError();
  return error === gl.NO_ERROR ? null : `upload failed: GL error 0x${error.toString(16)}`;
}

/**
 * The ground layers as ASTC (assets/compressed/ground.tktx and ground.json): {size, layers,
 * compressed: parseTktx's result, variant, means}, the same shape as loadGroundTextures' result
 * with `compressed` in place of `data`.
 */
export async function loadGroundTexturesAstc(base = COMPRESSED_BASE) {
  const [bytes, meta] = await Promise.all([
    fetchBlob(base + 'ground.tktx').then((b) => b.arrayBuffer()),
    fetchBlob(base + 'ground.json').then((b) => b.text()).then((t) => JSON.parse(t)),
  ]);
  const compressed = parseTktx(bytes);
  if (compressed.layers !== meta.layers || compressed.width !== meta.size || meta.means.length !== meta.layers) {
    throw new Error(`${base}ground.tktx does not match ground.json`);
  }
  return { size: meta.size, layers: meta.layers, compressed, variant: meta.variant, means: meta.means };
}

/** The three.js format of an ASTC block size (RGBA_ASTC_4x4_Format and so on). */
function astcFormat({ blockX, blockY }) {
  const format = THREE[`RGBA_ASTC_${blockX}x${blockY}_Format`];
  if (format === undefined) throw new Error(`no three.js format for ASTC ${blockX}x${blockY}`);
  return format;
}

/** GPU memory of a loaded ground set or atlas, in bytes (every mip level). */
export function textureBytes(set) {
  if (set.compressed) return set.compressed.mipmaps.reduce((n, m) => n + m.data.length, 0);
  const layers = set.layers ?? 1;
  let n = 0;
  for (let s = set.size; ; s = Math.max(1, s >> 1)) { n += s * s * 4 * layers; if (s === 1) break; }
  return n;
}

/** The GPU texture array of loadGroundTextures' result (sRGB colour, linear height in alpha, mipmapped). */
export function makeGroundTexture(set) {
  if (set.compressed) {
    const c = set.compressed;
    const t = new THREE.CompressedArrayTexture(c.mipmaps, c.width, c.height, c.layers, astcFormat(c));
    t.colorSpace = c.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; // SRGB8_ALPHA8_ASTC: the alpha (height) stays linear
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = false; // the mip levels are in the file
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }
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
 * Loads the decal atlas: {bitmap (`size` square, straight alpha), kinds: atlas.json
 * scaled to 0..1 ({x, y, w, h, strip, aspect}, y from the top, aspect = pixel w / h)}.
 */
export async function loadDecalAtlas(base = 'assets/decals/', size = ATLAS_SIZE) {
  const [bitmap, json] = await Promise.all([
    decoded(base + 'atlas.png', size),
    fetchBlob(base + 'atlas.json').then((b) => b.text()).then((t) => JSON.parse(t)),
  ]);
  const full = 4096;
  const kinds = {};
  for (const [kind, r] of Object.entries(json)) {
    kinds[kind] = { x: r.x / full, y: r.y / full, w: r.w / full, h: r.h / full, strip: !!r.strip, aspect: r.w / r.h };
  }
  return { bitmap, kinds, size };
}

/**
 * The decal atlas as ASTC (assets/compressed/atlas.tktx, atlas.json, tread.png): {compressed,
 * kinds, size, tread}, the shape of loadDecalAtlas' result with `compressed` in place of `bitmap`
 * and `tread` (wear_map.js: the two tread bands, 512 x 128) for the CPU.
 */
export async function loadDecalAtlasAstc(base = COMPRESSED_BASE, decals = 'assets/decals/') {
  const [bytes, json, tread] = await Promise.all([
    fetchBlob(base + 'atlas.tktx').then((b) => b.arrayBuffer()),
    fetchBlob(decals + 'atlas.json').then((b) => b.text()).then((t) => JSON.parse(t)),
    fetchBlob(base + 'tread.png').then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })),
  ]);
  const compressed = parseTktx(bytes);
  if (compressed.layers !== 1 || compressed.width !== compressed.height) throw new Error(`${base}atlas.tktx is not a square atlas`);
  const full = 4096;
  const kinds = {};
  for (const [kind, r] of Object.entries(json)) {
    kinds[kind] = { x: r.x / full, y: r.y / full, w: r.w / full, h: r.h / full, strip: !!r.strip, aspect: r.w / r.h };
  }
  return { compressed, kinds, size: compressed.width, tread };
}

/** The GPU texture of the atlas (sRGB, straight alpha, top row first: v = 0 is the image's top). */
export function makeAtlasTexture(atlas) {
  if (atlas.compressed) {
    const c = atlas.compressed;
    const t = new THREE.CompressedTexture(c.mipmaps, c.width, c.height, astcFormat(c));
    t.colorSpace = c.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.flipY = false; // the file's rows are top first, as the bitmap's
    t.premultiplyAlpha = false;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = false;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }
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

/** Where the film of the explosions is (tools/textures/blast_film.py). */
export const EFFECTS_BASE = 'assets/effects/';

/**
 * The film of the explosions (blast_film.js): {meta: explosion.json, and `compressed` (ASTC) or, on a GPU without it, `bitmap`}. `astc`: the
 * renderer has WEBGL_compressed_texture_astc.
 */
export async function loadBlastFilm(astc, base = EFFECTS_BASE) {
  const [meta, sheet] = await Promise.all([
    fetchBlob(base + 'explosion.json').then((b) => b.text()).then((t) => JSON.parse(t)),
    astc
      ? fetchBlob(base + 'explosion.tktx').then((b) => b.arrayBuffer()).then((b) => ({ compressed: parseTktx(b) }))
      : fetchBlob(base + 'explosion.png').then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })).then((bitmap) => ({ bitmap })),
  ]);
  return { meta, ...sheet };
}

/** The GPU texture of loadBlastFilm's result: amounts, not colours (linear), top row first, mipmapped. */
export function makeBlastFilmTexture(film) {
  const c = film.compressed;
  const t = c ? new THREE.CompressedTexture(c.mipmaps, c.width, c.height, astcFormat(c)) : new THREE.Texture(film.bitmap);
  t.colorSpace = THREE.NoColorSpace;
  t.flipY = false;
  t.premultiplyAlpha = false;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = !c;
  t.needsUpdate = true;
  return t;
}

/** The GPU texture of a far bake (ground_far.js loadGroundFar's result): sRGB ASTC, every mip level from the file, clamped at the level's edge
 * or `mirrored` there (a level with a `field`: terrain_view.js mirrorOutside). */
export function makeGroundFarTexture(far, mirrored = false) {
  const c = far.compressed;
  const t = new THREE.CompressedTexture(c.mipmaps, c.width, c.height, astcFormat(c));
  t.colorSpace = c.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.flipY = false; // the file's first row is the level's minZ edge, as the shader's v
  t.wrapS = t.wrapT = mirrored ? THREE.MirroredRepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = false;
  t.anisotropy = 4; // as the ground layers: the LOD follows a pixel's narrow side, as the bake's levels do
  t.needsUpdate = true;
  return t;
}

/** Linear colour multipliers that bring a layer's mean to `target` (a THREE.Color, linear). */
export function balance(mean, target) {
  return new THREE.Vector3(target.r / mean[0], target.g / mean[1], target.b / mean[2]);
}
