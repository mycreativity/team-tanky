// The .tktx container of the ASTC textures (issue #135): src/render/astc_container.js reads what
// tools/textures/encode_astc.py writes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTktx, astcLevelBytes, ASTC_BLOCKS } from '../src/render/astc_container.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A container as the encoder writes it; `levels` [{width, height}] with filler bytes of the right length. */
function build({ magic = 'TKTX', version = 1, bx = 4, by = 4, width = 8, height = 8, layers = 2, levels = null, flags = 1, cut = 0, lengths = null } = {}) {
  const lv = levels ?? (() => { const out = []; for (let w = width, h = height; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) { out.push({ width: w, height: h }); if (w === 1 && h === 1) break; } return out; })();
  const sizes = lengths ?? lv.map((l) => astcLevelBytes(l.width, l.height, bx, by, layers));
  const head = 36 + 8 * lv.length;
  const total = head + sizes.reduce((a, b) => a + b, 0);
  const buf = new ArrayBuffer(total);
  const v = new DataView(buf);
  for (let i = 0; i < 4; i++) v.setUint8(i, magic.charCodeAt(i));
  [version, bx, by, width, height, layers, lv.length, flags].forEach((x, i) => v.setUint32(4 + i * 4, x, true));
  let offset = head;
  sizes.forEach((n, i) => {
    v.setUint32(36 + i * 8, offset, true);
    v.setUint32(40 + i * 8, n, true);
    new Uint8Array(buf, offset, n).fill(i + 1);
    offset += n;
  });
  return cut ? buf.slice(0, total - cut) : buf;
}

test('astcLevelBytes: 16 bytes per started block, per layer', () => {
  assert.equal(astcLevelBytes(512, 512, 4, 4, 1), 128 * 128 * 16);
  assert.equal(astcLevelBytes(512, 512, 6, 6, 15), 86 * 86 * 16 * 15); // 512 / 6 = 85.3: a started block counts
  assert.equal(astcLevelBytes(1, 1, 8, 8, 3), 16 * 3);
});

test('parseTktx reads the header and every mip level, halving down to 1 x 1', () => {
  const t = parseTktx(build({ width: 8, height: 8, layers: 2 }));
  assert.deepEqual([t.blockX, t.blockY, t.width, t.height, t.layers, t.srgb], [4, 4, 8, 8, 2, true]);
  assert.deepEqual(t.mipmaps.map((m) => [m.width, m.height, m.data.length]), [[8, 8, 4 * 16 * 2], [4, 4, 32], [2, 2, 32], [1, 1, 32]]);
  assert.equal(t.mipmaps[1].data[0], 2); // each level's own bytes, not a copy of the first
  assert.equal(parseTktx(build({ flags: 0 })).srgb, false);
});

test('parseTktx accepts a Uint8Array view at an offset', () => {
  const buf = build();
  const padded = new Uint8Array(buf.byteLength + 3);
  padded.set(new Uint8Array(buf), 3);
  assert.equal(parseTktx(padded.subarray(3)).mipmaps.length, 4);
});

test('parseTktx refuses what it cannot upload', () => {
  assert.throws(() => parseTktx(build({ magic: 'KTX2' })), /not a \.tktx/);
  assert.throws(() => parseTktx(build({ version: 2 })), /version 2/);
  assert.throws(() => parseTktx(build({ bx: 7, by: 7 })), /block size 7x7/);
  assert.throws(() => parseTktx(build({ cut: 5 })), /truncated|past the end/);
  assert.throws(() => parseTktx(new ArrayBuffer(10)), /truncated/);
  assert.throws(() => parseTktx(build({ lengths: [128, 32, 32, 31] })), /level 3/);
  assert.throws(() => parseTktx(build({ width: 0 })), /size/);
});

test('parseTktx wants the whole mip chain, a size WebGL can take, and level data after the table (review)', () => {
  assert.throws(() => parseTktx(build({ levels: [{ width: 8, height: 8 }, { width: 4, height: 4 }], lengths: [128, 32] })), /2 mip levels, 4 expected/);
  assert.doesNotThrow(() => parseTktx(build({ width: 8, height: 2, layers: 1 }))); // 8x2, 4x1, 2x1, 1x1
  assert.equal(parseTktx(build({ width: 8, height: 2, layers: 1 })).mipmaps.length, 4);
  assert.throws(() => parseTktx(build({ width: 32768, height: 1, layers: 1, levels: [{ width: 32768, height: 1 }], lengths: [16] })), /size 32768/);
  // a level whose offset points into the header or the level table
  const buf = build({ width: 4, height: 4, layers: 1 });
  new DataView(buf).setUint32(36, 8, true);
  assert.throws(() => parseTktx(buf), /level 0 starts inside the header/);
});

test('ASTC_BLOCKS lists the WebGL block sizes', () => {
  assert.ok(ASTC_BLOCKS.some(([x, y]) => x === 4 && y === 4));
  assert.ok(ASTC_BLOCKS.some(([x, y]) => x === 12 && y === 12));
  assert.ok(!ASTC_BLOCKS.some(([x, y]) => x === 7));
});

test('the committed ground and atlas parse with the sizes ground.json and textures.js expect', async () => {
  const { register } = await import('node:module');
  register('./helpers/three_loader.mjs', import.meta.url);
  const { TEXTURE_SIZES, ATLAS_SIZES } = await import('../src/render/textures.js');
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/compressed/ground.json'), 'utf8'));
  const ground = parseTktx(fs.readFileSync(path.join(ROOT, 'assets/compressed/ground.tktx')));
  assert.equal(ground.width, TEXTURE_SIZES.medium);
  assert.equal(ground.width, meta.size);
  assert.equal(ground.layers, meta.layers);
  assert.equal(meta.means.length, meta.layers);
  assert.deepEqual([ground.blockX, ground.blockY], meta.block);
  assert.equal(ground.mipmaps.length, Math.log2(ground.width) + 1);
  assert.ok(ground.srgb);
  const atlas = parseTktx(fs.readFileSync(path.join(ROOT, 'assets/compressed/atlas.tktx')));
  assert.equal(atlas.width, ATLAS_SIZES.medium);
  assert.equal(atlas.layers, 1);
  assert.equal(atlas.mipmaps.length, Math.log2(atlas.width) + 1);
});

test('astcSupported: the extension on a probe context, which is let go; no WebGL 2 or a throw means no', async () => {
  const { register } = await import('node:module');
  register('./helpers/three_loader.mjs', import.meta.url);
  const { astcSupported } = await import('../src/render/textures.js');
  let lost = 0;
  const gl = (has) => ({ getExtension: (n) => (n === 'WEBGL_lose_context' ? { loseContext: () => lost++ } : n === 'WEBGL_compressed_texture_astc' && has ? {} : null) });
  assert.equal(astcSupported(() => gl(true)), true);
  assert.equal(astcSupported(() => gl(false)), false);
  assert.equal(lost, 2);
  assert.equal(astcSupported(() => null), false);
  assert.equal(astcSupported(() => { throw new Error('no canvas'); }), false);
});

test('textureBytes: RGBA8 with every mip level, or the compressed bytes', async () => {
  const { textureBytes } = await import('../src/render/textures.js');
  assert.equal(textureBytes({ size: 2, layers: 3 }), (4 + 1) * 4 * 3);
  assert.equal(textureBytes({ size: 4 }), (16 + 4 + 1) * 4);
  assert.equal(textureBytes({ compressed: { mipmaps: [{ data: new Uint8Array(32) }, { data: new Uint8Array(16) }] } }), 48);
});

test('verifyUpload (review): the renderer itself must have ASTC, and the upload must leave no GL error', async () => {
  const { verifyUpload } = await import('../src/render/textures.js');
  const fake = ({ has = true, errors = [] } = {}) => {
    const queue = [...errors];
    const inited = [];
    return {
      inited,
      extensions: { has: (n) => n === 'WEBGL_compressed_texture_astc' && has },
      initTexture: (t) => inited.push(t),
      getContext: () => ({ NO_ERROR: 0, getError: () => queue.shift() ?? 0 }),
    };
  };
  const ok = fake();
  assert.equal(verifyUpload(ok, ['a', 'b']), null);
  assert.deepEqual(ok.inited, ['a', 'b']);
  assert.match(verifyUpload(fake({ has: false }), ['a']), /no WEBGL_compressed_texture_astc/);
  // an error left over from before the upload is cleared first, not blamed on the upload
  assert.equal(verifyUpload(fake({ errors: [1282] }), ['a']), null);
  const failing = fake();
  failing.initTexture = () => { failing.getContext = () => ({ NO_ERROR: 0, getError: (() => { let n = 0; return () => (n++ === 0 ? 1281 : 0); })() }); };
  assert.match(verifyUpload(failing, ['a']), /GL error 0x501/);
  const throwing = fake();
  throwing.initTexture = () => { throw new Error('out of memory'); };
  assert.match(verifyUpload(throwing, ['a']), /out of memory/);
});
