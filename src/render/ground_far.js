// The far bake of the ground (groundFar:baked, issue #213) apart from the GPU: whether a page wants it, its
// download, and when the terrain draws from it. No Three.js here, so Node tests can import it; the texture is
// textures.js makeGroundFarTexture, the material terrain_view.js (ALBEDO_FAR).

import { parseTktx } from './astc_container.js';

/** The far bake's files in a level's folder: `${GROUND_FAR_FILE}.tktx` and its sidecar `.json`. */
export const GROUND_FAR_FILE = 'ground_far';
/**
 * The files' name for the view of `side`: a level with a turned camera (level.json "camera", #221) has one bake per yaw,
 * side 0's `ground_far`, side 1's `ground_far_1` (the layers' strokes and rock's side projection are drawn turned,
 * so each yaw has its own); every other level has one, and ignores the side.
 */
export const groundFarFile = (side = 0) => (side === 1 ? `${GROUND_FAR_FILE}_1` : GROUND_FAR_FILE);
/** The whole download gets this long, once: it is an extra, and the shader draws every zoom without it. */
export const GROUND_FAR_TIMEOUT_MS = 60000;

/** Whether these quality layers use the far bake: it stands in for the painted ground, so not with textures:low. */
export function wantsGroundFar(quality) {
  return quality.groundFar === 'baked' && quality.textures !== 'low';
}

/**
 * When the far bake is drawn, in bake texels per finest ground pixel in view (terrain_view.js finestPixel): from `on`
 * up, until it drops below `off`. Per `ground` level:
 * - full (medium): only where the bake holds all the screen can show (`off` leaves room for finestPixel's 7 %).
 * - light (low): sooner, magnified up to 1.35 times. There it still looks like the full shader (rock a little soft), which
 *   ground:light, with one paint channel and visibly repeating tiles, does not. Not sooner still: at 0.65 the bake's
 *   rock faces are clearly softer than ground:light's and the switch shows more (judged on screenshots, #213).
 */
export const FAR_SWITCH = Object.freeze({
  full: Object.freeze({ on: 1.15, off: 1.07 }),
  light: Object.freeze({ on: 0.8, off: 0.74 }),
  // A level with a `field` (the valley, #228): its bake has 8 cm texels, so 0.7 is a finest pixel of 5.6 cm, which a phone's
  // 115 m view has (130 m at 0.78); the bake is then magnified up to 1.43 times where it takes over. Side by side with the shader
  // at 100 to 130 m the difference is 0.2 to 0.3 of 255 on average, only the finest grain is softer (README).
  field: Object.freeze({ on: 0.7, off: 0.65 }),
});

/** The switch with its hysteresis, {on, off} of FAR_SWITCH: update(texels) every frame, then `inUse`. */
export function createFarSwitch({ on, off }) {
  const s = {
    inUse: false,
    texels: 0,
    update(texels) {
      s.texels = texels;
      s.inUse = s.inUse ? texels > off : texels >= on;
      return s.inUse;
    },
    /**
     * False when drawing `scale` times as many pixels a side would end (or nearly end) the bake's use. The adaptive
     * resolution asks before it raises the pixel ratio (mayRaise): the bake is the faster side, so a raise that brought
     * the shader back would be undone at once, and the two would take turns.
     */
    keepsAt(scale) { return !s.inUse || s.texels / scale >= on; },
  };
  return s;
}

/**
 * The level's far bake for the view of `side` (see groundFarFile; tools/textures/bake_ground_far.mjs): ground_far.json ({width, height, minX, minZ, texel,
 * block, inputs}) and ground_far.tktx, the island's painted albedo top-down, sRGB ASTC with every mip level.
 * Resolves {compressed: parseTktx's result, meta}; null when the level has none (the sidecar answers 404); throws on
 * anything else. One attempt, `timeoutMs` for both files together, outside the art's fetch slots (textures.js) and the
 * loading bar: main.js starts it after the first frame and nothing waits for it.
 */
/**
 * When the page may ask for its distant ground (#419): one that failed to download is not asked for again in every frame, but
 * when the next match starts, or when the view turns to the other side, which has a file of its own.
 */
export function createFarTries() {
  let failed = false, was = false;
  return {
    failed() { failed = true; },
    /** Once a frame, with whether a match is being played: whether the page may ask now. */
    may(playing) {
      if (playing && !was) failed = false;
      was = playing;
      return !failed;
    },
    /** The view turns: whether one had failed, so that the page asks at once. */
    again() { const had = failed; failed = false; return had; },
  };
}

/**
 * Why a bake's sidecar does not fit the level (a different origin, size or texel: the level changed after the bake), or
 * null. The runtime draws the shader instead of a bake that would sit shifted or stretched on the ground.
 */
export function bakeMisfit(meta, level) {
  const near = (a, b) => Math.abs(a - b) < 1e-3;
  if (!(meta.texel > 0) || !(meta.width > 0) || !(meta.height > 0)) return 'its sidecar has no size or texel';
  if (!near(meta.minX, level.minX) || !near(meta.minZ, level.minZ)) return `its origin (${meta.minX}, ${meta.minZ}) is not the level's (${level.minX}, ${level.minZ})`;
  const w = meta.width * meta.texel, d = meta.height * (meta.texelZ ?? meta.texel);
  if (!near(w, level.width) || !near(d, level.depth)) return `it covers ${w} x ${d} m, the level is ${level.width} x ${level.depth} m`;
  return null;
}

export async function loadGroundFar(levelName, { side = 0, level = null, maxTexture = Infinity, base = 'levels/', fetchFn = globalThis.fetch.bind(globalThis), timeoutMs = GROUND_FAR_TIMEOUT_MS } = {}) {
  const path = `${base}${levelName}/${groundFarFile(side)}`;
  const opts = { signal: AbortSignal.timeout(timeoutMs), priority: 'low' };
  const head = await fetchFn(`${path}.json`, opts);
  if (head.status === 404) return null;
  if (!head.ok) throw new Error(`${path}.json: HTTP ${head.status}`);
  const meta = await head.json();
  const misfit = level ? bakeMisfit(meta, level) : null;
  if (misfit) throw new Error(`${path} does not fit ${levelName}: ${misfit}`); // before the 7 MB download
  if (Math.max(meta.width, meta.height) > maxTexture) throw new Error(`${path} needs a ${Math.max(meta.width, meta.height)} texel texture, this GPU's largest is ${maxTexture}`); // before the 7 MB download
  const file = await fetchFn(`${path}.tktx`, opts);
  if (!file.ok) throw new Error(`${path}.tktx: HTTP ${file.status}`);
  const compressed = parseTktx(await file.arrayBuffer());
  if ((meta.side ?? 0) !== side || compressed.width !== meta.width || compressed.height !== meta.height || compressed.layers !== 1 || !(meta.texel > 0)) {
    throw new Error(`${path}.tktx does not match its sidecar`);
  }
  return { compressed, meta };
}
