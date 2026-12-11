// Permanent tracks and scorch: the wear map on the GPU (research section 3). The contents,
// the stamps and the dirty tiles are wear_stamp.js (no Three.js); this file uploads them and
// makes the tread texture the terrain shader draws the ribs with (terrain_view.js WEAR_*).
//
// Upload: one RGBA8 DataTexture over the land, linear filtering, generateMipmaps = false (r160
// would otherwise re-mip the whole texture on every copy). Changed texels go up tile by tile
// with renderer.copyTextureToTexture from a small staging DataTexture (its `image` rewritten
// per rectangle; copyTextureToTexture reads a DataTexture's bytes directly, so the staging
// texture itself is never uploaded). The big texture's own `image.data` is a zero buffer only
// until its first upload (onUpdate drops it): the CPU copy lives in wear_stamp.js's tiles,
// which are allocated where something was written.
// That zero buffer is the price of uploading through three.js: r160's DataTexture path always
// follows texStorage2D with a texSubImage2D of `image.data`, so there is no allocate-only
// upload. It is made again on every context restore (restampAll), at a moment memory is
// tight, on top of the CPU tiles: 28.8 MB on island_01 at 0.25 m, 7.6 MB at 0.5 m, freed
// right after the upload. The alternative, a raw texStorage2D through renderer.properties,
// would bypass three.js's texture bookkeeping and is not worth it.
//
// Ribs: a texel is about one rib (0.25 m), so the map only says where a track is, which way
// it runs and where across its band a texel lies (B); the shader lays the tread across that
// heading at the pixel's own resolution, its row from the offset across the band (TREAD_Q:
// the band's edges at q = +-1 fall on the painting's rib ends). The tread is the `tread_dry` / `tread_wet` decals (assets/decals/atlas.json),
// one band of each cut from the atlas into a small repeating texture (TREAD_W x 2 TREAD_ROWS,
// dry above wet), so the ribs and their wet water are the board's painting. Without the
// atlas (textures:low) a plain painted rib pattern of the same layout stands in.
//
// Cost per frame: stampNew draws only the stamps added since the last call and uploads only
// the rectangles they touched, so it does not grow with the number of stamps in the log.
// restampAll (after a lost WebGL context) draws the whole log once.

import * as THREE from 'three';
import {
  WEAR_TILE, landBounds, wearLayout, createWearGrid, takeDirty, stampNewTracks,
  stampCraterNow, stampSootNow, SOOT_CELL, restampAllTracks, wearBytes, clearWear,
} from './wear_stamp.js';

const TREAD_W = 512; // texels along a tread band
const TREAD_ROWS = 64; // texels across it
// The first band of each strip, as fractions of the decal's height (measured on atlas.png:
// the ribs and the dark rims beside them), and the rib period of the painting in atlas pixels.
const TREAD_BAND = { tread_dry: [76 / 519, 188 / 519], tread_wet: [88 / 449, 206 / 449] };
const TREAD_RIB_PX = 43.5;
const ATLAS_FULL = 4096; // the atlas's own size (atlas.json pixels)
// Metres from rib to rib on the ground. Coarser than a real track's links (and than the
// decal's own proportion), so the cross-bars read at the game's default view (owner).
export const RIB_PERIOD = 0.4;
// Rows of the tread texture per band half-width: q = +-1 (the band's edges) at 0.5 -+ TREAD_Q,
// where the painting's ribs end (measured: ribs from 7 % to 93 % of each cut-out band).
export const TREAD_Q = 0.43;

/**
 * @param {object} level the Level
 * @param {{renderer: THREE.WebGLRenderer, cell: number, atlas?: object|null}} options
 *   `cell` metres per texel (wear_stamp.js WEAR_CELL), `atlas` textures.js loadDecalAtlas or null
 * @returns {{texture: THREE.DataTexture, uniforms: object, layout: object,
 *   stampNew(tracks): number, restampAll(tracks): void, stampCrater(x, z, r): void, stampSoot(x, z, r): void, clear(): void,
 *   stats(): {stamps, craters, cpuBytes, gpuBytes, uploads, cell, wantedCell, maxTextureSize, size}}}
 */
export function createWearMap(level, { renderer, cell, atlas = null }) {
  const maxTextureSize = renderer.capabilities.maxTextureSize;
  const layout = wearLayout(landBounds(level), cell, maxTextureSize);
  if (layout.cell !== layout.wanted) {
    console.info(`wear map: ${layout.wanted} m a texel does not fit MAX_TEXTURE_SIZE ${maxTextureSize}; using ${layout.cell} m (${layout.nx} x ${layout.nz})`);
  }
  const grid = createWearGrid(layout);
  const texture = new THREE.DataTexture(null, layout.nx, layout.nz, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.onUpdate = () => { texture.image.data = null; }; // the tiles are the CPU copy
  zeroFill();

  // The soot map: one byte a texel (wear_stamp.js SOOT_CELL), uploaded whole when it changed (soot is rare).
  const sootTexture = new THREE.DataTexture(grid.soot.data, grid.soot.nx, grid.soot.nz, THREE.RedFormat, THREE.UnsignedByteType);
  sootTexture.magFilter = sootTexture.minFilter = THREE.LinearFilter;
  sootTexture.wrapS = sootTexture.wrapT = THREE.ClampToEdgeWrapping;
  sootTexture.generateMipmaps = false;
  sootTexture.needsUpdate = true;
  const sootUpload = () => { if (grid.sootDirty) { grid.sootDirty = false; sootTexture.needsUpdate = true; } };

  const staging = new THREE.DataTexture(new Uint8Array(WEAR_TILE * WEAR_TILE * 4), WEAR_TILE, WEAR_TILE, THREE.RGBAFormat, THREE.UnsignedByteType);
  const at = new THREE.Vector2();
  const tread = makeTreadTexture(atlas);
  let uploads = 0; // rectangles uploaded so far

  /** Gives the big texture a zero buffer for its next (first) upload. */
  function zeroFill() {
    texture.image.data = new Uint8Array(layout.nx * layout.nz * 4);
    texture.needsUpdate = true;
  }

  /** One changed rectangle (takeDirty) through the staging texture to the GPU. */
  function uploadRect(x, z, w, h, tile, tx0, tz0) {
    const buf = staging.image.data;
    for (let r = 0; r < h; r++) {
      const src = ((tz0 + r) * WEAR_TILE + tx0) * 4, dst = r * w * 4;
      for (let b = 0; b < w * 4; b++) buf[dst + b] = tile[src + b];
    }
    staging.image.width = w;
    staging.image.height = h;
    at.set(x, z);
    renderer.copyTextureToTexture(at, staging, texture);
    uploads++;
  }
  /** Copies every changed rectangle to the GPU. */
  function upload() { takeDirty(grid, uploadRect); }

  const uniforms = {
    uWear: { value: texture },
    uWearGrid: { value: new THREE.Vector4(layout.minX, layout.minZ, layout.cell, 0) },
    uWearSize: { value: new THREE.Vector2(layout.nx, layout.nz) },
    uSoot: { value: sootTexture },
    uSootGrid: { value: new THREE.Vector4(layout.minX, layout.minZ, SOOT_CELL, 0) },
    uSootSize: { value: new THREE.Vector2(grid.soot.nx, grid.soot.nz) },
    uTread: { value: tread.texture },
    uTreadLen: { value: new THREE.Vector2(tread.lengths[0], tread.lengths[1]) },
  };

  return {
    texture, uniforms, layout,
    /** Draws the stamps added to `tracks` since the last call, and uploads them. */
    stampNew(tracks) {
      const n = stampNewTracks(grid, tracks);
      upload();
      return n;
    },
    /** Clears the map and draws the whole log and every crater again (after a lost WebGL context). */
    restampAll(tracks) {
      zeroFill();
      restampAllTracks(grid, tracks);
      upload();
      sootUpload();
    },
    /** A soot mark at (x, z), radius r metres (the ground there goes black, permanently). */
    stampSoot(x, z, r) {
      stampSootNow(grid, x, z, r);
      sootUpload();
    },
    /** A crater at (x, z), radius r metres: scorched bowl and rim (G), tracks inside wiped. */
    stampCrater(x, z, r) {
      stampCraterNow(grid, x, z, r);
      upload();
    },
    /**
     * Empties the map for a new match (a rematch): only the tiles written so far are zeroed and
     * uploaded again, and the next match's track log is drawn from its first stamp.
     */
    clear() {
      clearWear(grid);
      upload();
      sootUpload();
    },
    stats() {
      return { stamps: grid.stamped, craters: grid.craters.length, cpuBytes: wearBytes(grid), gpuBytes: layout.nx * layout.nz * 4, uploads, cell: layout.cell, wantedCell: layout.wanted, maxTextureSize, size: [layout.nx, layout.nz] };
    },
  };
}

/**
 * The tread bands: TREAD_W x 2 TREAD_ROWS, sRGB, repeating along u; rows 0 to TREAD_ROWS - 1
 * the dry band (top edge, ribs, bottom edge), then the wet one. `lengths` [dry, wet]: metres
 * of ground one repeat covers, so the ribs lie RIB_PERIOD apart.
 */
function makeTreadTexture(atlas) {
  const canvas = document.createElement('canvas');
  canvas.width = TREAD_W;
  canvas.height = 2 * TREAD_ROWS;
  const ctx = canvas.getContext('2d');
  const lengths = [];
  ['tread_dry', 'tread_wet'].forEach((kind, k) => {
    const r = atlas?.kinds?.[kind];
    if (r && atlas.tread) { // the compressed atlas (#135) has no CPU copy: its bands come cut (tools/textures/encode_astc.py)
      ctx.drawImage(atlas.tread, 0, k * TREAD_ROWS, TREAD_W, TREAD_ROWS, 0, k * TREAD_ROWS, TREAD_W, TREAD_ROWS);
      lengths.push(((r.w * ATLAS_FULL) / TREAD_RIB_PX) * RIB_PERIOD);
    } else if (r && atlas.bitmap) {
      const s = atlas.size, [b0, b1] = TREAD_BAND[kind];
      ctx.drawImage(atlas.bitmap, r.x * s, (r.y + r.h * b0) * s, r.w * s, r.h * (b1 - b0) * s, 0, k * TREAD_ROWS, TREAD_W, TREAD_ROWS);
      lengths.push(((r.w * ATLAS_FULL) / TREAD_RIB_PX) * RIB_PERIOD);
    } else {
      paintTread(ctx, k);
      lengths.push(20 * RIB_PERIOD);
    }
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  return { texture, lengths };
}

/** A plain stand-in for a tread band (no atlas): 20 dark ribs on earth brown, darker rims. */
function paintTread(ctx, k) {
  const y = k * TREAD_ROWS, wet = k === 1;
  ctx.fillStyle = wet ? '#4a3a2e' : '#7d5f45';
  ctx.fillRect(0, y, TREAD_W, TREAD_ROWS);
  ctx.fillStyle = wet ? '#2c231c' : '#4f3b2b';
  ctx.fillRect(0, y, TREAD_W, 8);
  ctx.fillRect(0, y + TREAD_ROWS - 8, TREAD_W, 8);
  const step = TREAD_W / 20;
  for (let i = 0; i < 20; i++) {
    ctx.fillStyle = wet ? '#2a211b' : '#5a4433';
    ctx.fillRect(i * step, y + 10, step * 0.55, TREAD_ROWS - 20);
    ctx.fillStyle = wet ? '#6d5a49' : '#9b7a5a';
    ctx.fillRect(i * step + step * 0.55, y + 12, step * 0.12, TREAD_ROWS - 24);
  }
}
