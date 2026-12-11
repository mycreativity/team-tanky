// The .tktx container of the ASTC textures (issue #135), written by tools/textures/encode_astc.py.
// No Three.js here, so Node tests can import it.
//
// A minimal own format instead of KTX2 (no data format descriptor, no supercompression): the
// game reads only what it wrote. Little-endian:
//   0   4 bytes  magic "TKTX"
//   4   u32      version (1)
//   8   u32      block width   (ASTC footprint, e.g. 4)
//   12  u32      block height
//   16  u32      width of mip level 0, in texels
//   20  u32      height of mip level 0
//   24  u32      layers (1 for a plain texture, more for a texture array)
//   28  u32      mip levels: the whole chain, floor(log2(max(w, h))) + 1 (level k is max(1, size >> k))
//   32  u32      flags: bit 0 = sRGB colour (alpha stays linear, as SRGB8_ALPHA8)
//   36  levels x {u32 byte offset from the start of the file, u32 byte length}
//   then the levels: per level, the ASTC blocks of every layer, layer after layer, each layer
//   ceil(w / block width) x ceil(h / block height) blocks of 16 bytes, rows from the top.

const MAGIC = 'TKTX';
const VERSION = 1;
const HEADER = 36;
const MAX_SIZE = 16384; // the largest MAX_TEXTURE_SIZE of any GPU WebGL runs on

/** The ASTC block footprints WebGL knows (WEBGL_compressed_texture_astc). */
export const ASTC_BLOCKS = Object.freeze([
  [4, 4], [5, 4], [5, 5], [6, 5], [6, 6], [8, 5], [8, 6], [8, 8],
  [10, 5], [10, 6], [10, 8], [10, 10], [12, 10], [12, 12],
]);

/** Bytes of one mip level of `layers` layers: 16 per started block. */
export function astcLevelBytes(width, height, blockX, blockY, layers = 1) {
  return Math.ceil(width / blockX) * Math.ceil(height / blockY) * 16 * layers;
}

/**
 * Reads a .tktx file (ArrayBuffer or Uint8Array). Returns {blockX, blockY, width, height, layers,
 * srgb, mipmaps: [{width, height, data: Uint8Array}]} with the level data as views of the input
 * (no copy). Throws on anything the GPU upload would choke on: another magic or version, an
 * unknown block size, a level of the wrong length, or a file that ends early.
 */
export function parseTktx(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < HEADER) throw new Error('.tktx: truncated header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== MAGIC) throw new Error('not a .tktx file');
  const u32 = (at) => view.getUint32(at, true);
  const version = u32(4);
  if (version !== VERSION) throw new Error(`.tktx version ${version} is not supported`);
  const [blockX, blockY, width, height, layers, levels, flags] = [8, 12, 16, 20, 24, 28, 32].map(u32);
  if (!ASTC_BLOCKS.some(([x, y]) => x === blockX && y === blockY)) throw new Error(`.tktx: block size ${blockX}x${blockY} is not an ASTC block`);
  if (!(width > 0 && height > 0 && layers > 0 && width <= MAX_SIZE && height <= MAX_SIZE && layers <= 2048)) {
    throw new Error(`.tktx: size ${width} x ${height} x ${layers}`);
  }
  const full = Math.floor(Math.log2(Math.max(width, height))) + 1; // the whole chain: the texture samples mip-mapped
  if (levels !== full) throw new Error(`.tktx: ${levels} mip levels, ${full} expected`);
  const table = HEADER + 8 * levels;
  if (bytes.length < table) throw new Error('.tktx: truncated level table');
  const mipmaps = [];
  for (let k = 0; k < levels; k++) {
    const w = Math.max(1, width >> k), h = Math.max(1, height >> k);
    const offset = u32(HEADER + 8 * k), length = u32(HEADER + 8 * k + 4);
    const expected = astcLevelBytes(w, h, blockX, blockY, layers);
    if (offset < table) throw new Error(`.tktx: level ${k} starts inside the header or level table`);
    if (length !== expected) throw new Error(`.tktx: level ${k} has ${length} bytes, ${expected} expected`);
    if (offset + length > bytes.length) throw new Error(`.tktx: level ${k} runs past the end (truncated file)`);
    mipmaps.push({ width: w, height: h, data: bytes.subarray(offset, offset + length) });
  }
  return { blockX, blockY, width, height, layers, srgb: (flags & 1) === 1, mipmaps };
}
