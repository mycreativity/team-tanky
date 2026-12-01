// A small PNG decoder for the level files: 8-bit RGBA (colour type 6) and RGB (colour type 2,
// expanded to RGBA with alpha 255), not interlaced, with all five row filters. Anything else
// is refused with Error('Unsupported PNG: ...'), so a wrong file gives a clear message
// instead of half a picture.
//
// The decompression is passed in (`inflate`: zlib data in, raw bytes out, as a promise), so
// this file needs neither Node nor the browser: the browser hands in DecompressionStream
// ('deflate'), the tests Node's zlib. Chunk CRCs are not checked; the zlib stream carries its
// own checksum and the size of the inflated data is checked exactly.

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function fail(what) {
  throw new Error(`Unsupported PNG: ${what}`);
}

/**
 * Decodes a PNG file. Returns {width, height, data}: data holds width * height RGBA texels,
 * row by row from the top.
 */
export async function decodePng(bytes, inflate) {
  if (!(bytes instanceof Uint8Array)) fail('not a byte array');
  if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b)) fail('not a PNG file (bad signature)');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width = 0, height = 0, channels = 0, seenHeader = false, seenEnd = false;
  const idat = [];
  let o = 8;
  while (o < bytes.length) {
    if (o + 12 > bytes.length) fail('truncated chunk');
    const len = view.getUint32(o);
    const type = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
    if (o + 12 + len > bytes.length) fail(`truncated ${type} chunk`);
    const data = bytes.subarray(o + 8, o + 8 + len);
    if (!seenHeader && type !== 'IHDR') fail('the first chunk is not IHDR');
    if (type === 'IHDR') {
      if (len !== 13) fail('bad IHDR length');
      width = view.getUint32(o + 8); height = view.getUint32(o + 12);
      const depth = data[8], colour = data[9], compression = data[10], filter = data[11], interlace = data[12];
      if (width === 0 || height === 0) fail('zero size');
      if (depth !== 8) fail(`bit depth ${depth} (only 8)`);
      if (colour === 6) channels = 4; else if (colour === 2) channels = 3; else fail(`colour type ${colour} (only RGB and RGBA)`);
      if (compression !== 0 || filter !== 0) fail('unknown compression or filter method');
      if (interlace !== 0) fail('interlaced');
      seenHeader = true;
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      seenEnd = true;
      break;
    } else if (!(bytes[o + 4] & 0x20)) {
      fail(`unknown critical chunk ${type}`);
    }
    o += 12 + len;
  }
  if (!seenHeader) fail('no IHDR');
  if (!idat.length) fail('no image data');
  if (!seenEnd) fail('truncated (no IEND)');

  const joined = new Uint8Array(idat.reduce((s, d) => s + d.length, 0));
  let k = 0;
  for (const d of idat) { joined.set(d, k); k += d.length; }
  let raw;
  try {
    raw = await inflate(joined);
  } catch (e) {
    fail(`broken image data (${e && e.message ? e.message : e})`);
  }
  const stride = width * channels;
  if (!raw || raw.length !== height * (stride + 1)) fail(`image data is ${raw ? raw.length : 0} bytes, expected ${height * (stride + 1)}`);
  return { width, height, data: unfilter(raw, width, height, channels) };
}

function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Undoes the row filters into a new array, then expands RGB to RGBA. */
function unfilter(raw, width, height, channels) {
  const stride = width * channels, c = channels;
  const px = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const s = y * (stride + 1) + 1, r = y * stride, u = r - stride;
    const first = y === 0;
    if (f === 0) {
      px.set(raw.subarray(s, s + stride), r);
    } else if (f === 1) {
      for (let i = 0; i < stride; i++) px[r + i] = raw[s + i] + (i >= c ? px[r + i - c] : 0);
    } else if (f === 2) {
      for (let i = 0; i < stride; i++) px[r + i] = raw[s + i] + (first ? 0 : px[u + i]);
    } else if (f === 3) {
      for (let i = 0; i < stride; i++) px[r + i] = raw[s + i] + (((i >= c ? px[r + i - c] : 0) + (first ? 0 : px[u + i])) >> 1);
    } else if (f === 4) {
      for (let i = 0; i < stride; i++) {
        const a = i >= c ? px[r + i - c] : 0, b = first ? 0 : px[u + i], d = first || i < c ? 0 : px[u + i - c];
        px[r + i] = raw[s + i] + paeth(a, b, d);
      }
    } else {
      fail(`unknown filter type ${f} in row ${y}`);
    }
  }
  if (channels === 4) return px;
  const out = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < px.length; i += 3, j += 4) {
    out[j] = px[i]; out[j + 1] = px[i + 1]; out[j + 2] = px[i + 2]; out[j + 3] = 255;
  }
  return out;
}
