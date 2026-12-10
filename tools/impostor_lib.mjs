// The pure steps of the impostor atlas (issue #87; tools/impostor_atlas.mjs, tools/impostors/bake.js):
// the 4 x 4 samples of a rendered view down to one atlas pixel, the edge dilation, the byte
// encodings and a PNG writer. Plain JavaScript (no Three.js, no Node modules but zlib in writePng's
// caller), so the bake page runs the same code in the browser and the tests run it in Node; every
// step is integer- or float-exact on any machine, so the atlas rebuilds identically from the same
// renders.

import { CELL_H, CELL_W, linearToSrgbByte, octEncode, SUPERSAMPLE } from '../src/render/impostor_layout.js';

/**
 * One view, rendered at CELL_W * SUPERSAMPLE x CELL_H * SUPERSAMPLE: `color` and `normal` Float32
 * RGBA as readPixels gives them (bottom row first). color: linear albedo, alpha 1 where the tree
 * is; normal: the normal in the tree's frame (xyz) and the depth towards the camera in radii (w).
 * Returns the view at atlas size, top row first: {cover, albedo, normal, depth} (Float32Arrays;
 * cover 0..1, albedo and normal averaged over the covered samples, normal not yet unit length).
 */
export function downsampleView(color, normal) {
  const ss = SUPERSAMPLE, W = CELL_W * ss, n = CELL_W * CELL_H;
  const cover = new Float32Array(n), albedo = new Float32Array(n * 3), nrm = new Float32Array(n * 3), depth = new Float32Array(n);
  for (let y = 0; y < CELL_H; y++) {
    const row = CELL_H - 1 - y; // readPixels: bottom row first
    for (let x = 0; x < CELL_W; x++) {
      let k = 0, r = 0, g = 0, b = 0, nx = 0, ny = 0, nz = 0, d = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const i = ((row * ss + sy) * W + x * ss + sx) * 4;
          if (!(color[i + 3] > 0.5)) continue;
          k++;
          r += color[i]; g += color[i + 1]; b += color[i + 2];
          nx += normal[i]; ny += normal[i + 1]; nz += normal[i + 2]; d += normal[i + 3];
        }
      }
      const o = y * CELL_W + x;
      cover[o] = k / (ss * ss);
      if (k === 0) continue;
      albedo.set([r / k, g / k, b / k], o * 3);
      nrm.set([nx, ny, nz], o * 3);
      depth[o] = d / k;
    }
  }
  return { cover, albedo, normal: nrm, depth };
}

/**
 * Fills the albedo, normal and depth of the empty pixels of a view (cover 0) from their filled
 * neighbours, ring by ring (up to `rings`), then the rest with the mean of the filled ones, so
 * the mipmaps and the bilinear filter at the silhouette never blend in a colour that is not the
 * tree's. In place.
 */
export function dilateView(view, rings = 8) {
  const { cover, albedo, normal, depth } = view;
  const n = CELL_W * CELL_H;
  let filled = new Uint8Array(n);
  for (let i = 0; i < n; i++) filled[i] = cover[i] > 0 ? 1 : 0;
  for (let ring = 0; ring < rings; ring++) {
    const next = filled.slice();
    let any = false;
    for (let y = 0; y < CELL_H; y++) {
      for (let x = 0; x < CELL_W; x++) {
        const o = y * CELL_W + x;
        if (filled[o]) continue;
        let k = 0;
        const a = [0, 0, 0], m = [0, 0, 0];
        let d = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if ((dx === 0 && dy === 0) || xx < 0 || yy < 0 || xx >= CELL_W || yy >= CELL_H) continue;
            const q = yy * CELL_W + xx;
            if (!filled[q]) continue;
            k++;
            for (let c = 0; c < 3; c++) { a[c] += albedo[q * 3 + c]; m[c] += normal[q * 3 + c]; }
            d += depth[q];
          }
        }
        if (k === 0) continue;
        for (let c = 0; c < 3; c++) { albedo[o * 3 + c] = a[c] / k; normal[o * 3 + c] = m[c] / k; }
        depth[o] = d / k;
        next[o] = 1;
        any = true;
      }
    }
    filled = next;
    if (!any) break;
  }
  let k = 0;
  const a = [0, 0, 0], m = [0, 0, 0];
  let d = 0;
  for (let o = 0; o < n; o++) {
    if (!filled[o]) continue;
    k++;
    for (let c = 0; c < 3; c++) { a[c] += albedo[o * 3 + c]; m[c] += normal[o * 3 + c]; }
    d += depth[o];
  }
  for (let o = 0; o < n; o++) {
    if (filled[o]) continue;
    for (let c = 0; c < 3; c++) {
      albedo[o * 3 + c] = k ? a[c] / k : 0;
      normal[o * 3 + c] = k ? m[c] / k : (c === 1 ? 1 : 0);
    }
    depth[o] = k ? d / k : 0;
  }
  return view;
}

/**
 * Writes a (dilated) view into the two atlases (RGBA bytes, `width` pixels a row) at pixel
 * (x0, y0): color sRGB albedo + coverage, normal octahedral normal + depth + 255.
 */
export function writeView(view, colorBytes, normalBytes, width, x0, y0) {
  for (let y = 0; y < CELL_H; y++) {
    for (let x = 0; x < CELL_W; x++) {
      const o = y * CELL_W + x, i = ((y0 + y) * width + x0 + x) * 4;
      for (let c = 0; c < 3; c++) colorBytes[i + c] = linearToSrgbByte(view.albedo[o * 3 + c]);
      colorBytes[i + 3] = Math.round(Math.min(1, Math.max(0, view.cover[o])) * 255);
      const [u, v] = octEncode(view.normal[o * 3], view.normal[o * 3 + 1], view.normal[o * 3 + 2]);
      normalBytes[i] = Math.round(u * 255);
      normalBytes[i + 1] = Math.round(v * 255);
      normalBytes[i + 2] = Math.round(Math.min(1, Math.max(0, view.depth[o] * 0.5 + 0.5)) * 255);
      normalBytes[i + 3] = 255;
    }
  }
}

// ---------------------------------------------------------------------------
// PNG (8-bit RGBA, no filter, no colour chunks: the bytes are the data)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A PNG file (Uint8Array) of RGBA bytes; `deflate(bytes)` compresses (Node: zlib.deflateSync at a fixed level). */
export function encodePng(width, height, rgba, deflate) {
  const raw = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  }
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA, deflate, no filter method, no interlace
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflate(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
