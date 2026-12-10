// PNG helpers for the tests and tools/level_fixture.js (Node only): an inflate for decodePng and a tiny PNG
// writer. Not a test file itself.

import zlib from 'node:zlib';

/** The inflate decodePng needs, from Node's zlib. */
export const inflateNode = (bytes) => Promise.resolve(new Uint8Array(zlib.inflateSync(bytes)));

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * Encodes 8-bit pixels as a PNG. `pixels` holds width * height * channels bytes, channels 4
 * (colour type 6, RGBA) or 3 (colour type 2, RGB). `filter` is one filter type (0-4) for
 * every row, or a function row -> filter type, so tests can use every filter.
 * Returns {bytes, idat}: the file, and the raw (filtered, not yet deflated) image data.
 */
export function writePng(width, height, pixels, { channels = 4, filter = 0 } = {}) {
  const stride = width * channels;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const f = typeof filter === 'function' ? filter(y) : filter;
    raw[y * (stride + 1)] = f;
    for (let i = 0; i < stride; i++) {
      const x = pixels[y * stride + i];
      const a = i >= channels ? pixels[y * stride + i - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + i] : 0;
      const c = y > 0 && i >= channels ? pixels[(y - 1) * stride + i - channels] : 0;
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c);
      raw[y * (stride + 1) + 1 + i] = (x - pred) & 0xff;
    }
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width); v.setUint32(4, height);
  ihdr[8] = 8; ihdr[9] = channels === 4 ? 6 : 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [signature, chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(zlib.deflateSync(raw))), chunk('IEND', new Uint8Array(0))];
  const bytes = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { bytes.set(p, o); o += p.length; }
  return { bytes, idat: raw };
}

/** Re-chunks a PNG so its image data is split over several IDAT chunks (decoders must join them). */
export function splitIdat(png, pieces) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out = [png.subarray(0, 8)];
  let o = 8;
  while (o < png.length) {
    const len = view.getUint32(o);
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    const data = png.subarray(o + 8, o + 8 + len);
    if (type === 'IDAT') {
      const step = Math.ceil(len / pieces);
      for (let s = 0; s < len; s += step) out.push(chunk('IDAT', data.subarray(s, Math.min(len, s + step))));
    } else out.push(png.subarray(o, o + 12 + len));
    o += 12 + len;
  }
  const bytes = new Uint8Array(out.reduce((s, p) => s + p.length, 0));
  let k = 0;
  for (const p of out) { bytes.set(p, k); k += p.length; }
  return bytes;
}
