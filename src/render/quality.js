// Quality layers: every effect that costs real frame time can be switched with ?q=layer:level,...
// Presets (high, medium, low) set every layer at once; ?q= then overrides single layers.
// No Three.js here, so Node tests can import it.

export const QUALITY_LAYERS = [
  { name: 'shadows', levels: ['off', 'low', 'high'], default: 'high' },
  { name: 'detail', levels: ['off', 'low', 'high'], default: 'high' },
  { name: 'effects', levels: ['off', 'on'], default: 'on' },
  { name: 'textures', levels: ['low', 'lite', 'medium', 'high'], default: 'high' },
  { name: 'water', levels: ['low', 'high'], default: 'high' },
  { name: 'resolution', levels: ['low', 'medium', 'high'], default: 'high' },
  { name: 'tracks', levels: ['low', 'high'], default: 'high' },
  { name: 'geometry', levels: ['screen', 'full'], default: 'full' },
  { name: 'trees', levels: ['impostors', 'models'], default: 'models' },
  { name: 'farProps', levels: ['screen', 'fixed'], default: 'fixed' },
  { name: 'ground', levels: ['light', 'full'], default: 'full' },
  { name: 'shadowMap', levels: ['screen', 'fixed'], default: 'fixed' },
  { name: 'shadowTaps', levels: ['screen', 'full'], default: 'full' },
  { name: 'compression', levels: ['astc', 'off'], default: 'off' },
  { name: 'groundFar', levels: ['baked', 'shader'], default: 'shader' },
  { name: 'groundShadow', levels: ['mask', 'taps'], default: 'taps' },
  { name: 'propDiscard', levels: ['band', 'always'], default: 'always' },
];

/** Largest device pixel ratio drawn per `resolution` level (a phone's 3 becomes at most this). */
export const PIXEL_RATIO_CAP = { low: 1, medium: 1.5, high: 2 };
/**
 * Where a battle starts per preset, at most the cap (#444). medium: the iPhone 16 dropped to 26 to 29 frames a second at 2 before the
 * adaptive resolution lowered it, at every start of the app; at 1.5 its slowest second was 36 (speed log, 22 and 23 December 2026).
 * The cap stays 2: the hangar draws at it, and the battle's switches by size on the screen are taken from it.
 */
export const PIXEL_RATIO_START = { low: 1.5, medium: 1.5, high: 2 };

/**
 * The presets, lowest first (the order of the debug panel's buttons). Reasons and measurements
 * are in the phone-performance report and wiki Cost-Log; in short:
 * - high (a MacBook or laptop): exactly the layer defaults, the look as designed.
 * - medium (a recent phone, the iPhone 16): the painted ground at half size (textures:medium;
 *   at a phone's pixels per metre no visible change, a quarter of the texture memory, which is
 *   what Safari kills a tab for), half the small detail props (they are a few pixels on a
 *   phone, and half the triangles of the frame), the rest as high; the pixel ratio of a battle starts
 *   at 1.5 (PIXEL_RATIO_START) and the adaptive resolution takes it down to 1 when 30 fps is missed.
 * - low (an old phone, the OnePlus 7): as medium, without the detail props, with the 2048
 *   shadow map (a quarter of the memory; only trees and rock piles cast, so a map redraw is
 *   cheaper too), and the pixel ratio starts at 1.5. Effects, painted ground and the sea stay:
 *   they are the look. The next levers, in order, are effects:off and textures:low.
 * - geometry:screen on medium and low (mobile-geometry task): the props are grouped in 512 m
 *   sectors instead of 128 m (fewer draw calls); only the decals in view are drawn; and beyond
 *   the screen distance, where a prop has no more pixels on the phone than on the laptop at the
 *   300 m switch (props_layout.js screenDistanceFor: about 130 m on an iPhone in landscape at
 *   medium, about 100 m at low), the trees use their mid models (the near tree without its
 *   clumps' undersides, about 70 % of the triangles) and the small contact blobs 4 x 4 quads
 *   instead of 8 x 8. The pines, the big rocks and the buildings take their mid models at 0.45 of
 *   that distance already, and the blobs their 4 x 4 quads (props_layout.js midShareOf, #357). The near-to-far switch stays at 300 m as on the laptop: earlier far
 *   switches showed on the phone (darker, blobbier pines; rocks without their forms). high
 *   keeps geometry:full, the look as designed.
 *   Units and buildings with a third level (model_files.js LOD3, #238) use their medium model from the same
 *   switches by size on screen (props_layout.js lod3DistancesFor): the pixels per metre a phone has at 80 m (medium)
 *   and 140 m (far); on medium and low the far one never later than the widest view's distance, on high it may lie
 *   beyond it. Models with two levels keep 300 m. None has three yet, so nothing changes.
 * - trees:impostors and farProps:screen on medium and low (#210, owner's decision of 15 December 2026,
 *   after the iPhone 16 measurement #209: the main scene pass was 80 % of the GPU frame and the props its
 *   largest part). farProps:screen moves the props' near-to-far switch from the fixed 300 m to where a prop
 *   has the pixels it has on the laptop at 450 m (props_layout.js farDistanceFor: about 200 m on an iPhone in
 *   landscape at medium), and the far pines become impostors where they have no more pixels than their atlas
 *   cell (impostor_layout.js impostorDistanceFor, about 220 m there; never before the far models have faded
 *   in). This overrides #87 (impostors off on every preset) for the phone presets. Rocks have no impostors;
 *   they follow the earlier far switch. ?q=farProps:fixed,trees:models gives the phone the look before #210.
 *   high keeps trees:models and farProps:fixed, the look as designed; ?q=trees:impostors still turns the
 *   impostors on there (never before 320 m, where a laptop pine fits its atlas cell).
 * - ground:light on low (#89): the ground shader with only its strongest channel painted (one
 *   fetch, no _2 variant; the second channel blends in as its flat colour) and plain wear (soot,
 *   crater colours, tracks pressed into the ground's colour; no tread painting, relief, crater
 *   shadow, wet ruts or glints). The full shader was too large for Adreno 5xx/6xx: on a
 *   OnePlus 7 (Adreno 640) a low frame took about 130 ms, 7 fps, and fewer pixels hardly helped.
 * - shadowMap:fixed on every preset, shadowTaps:full on high (#116): the look as it is. medium and low read fewer
 *   taps since #497 (Galaxy A52s, a fight of 20 against 20 on medium: 27 to 31 fps, and 33 together with
 *   groundShadow:mask). The two trade-offs: shadowMap:screen sizes the sun's shadow map by the
 *   drawing buffer (shadow_window.js shadowMapSizeFor: 2304 instead of 4096 on a phone at pixel
 *   ratio 2, 42 MB instead of 134 MB; edges as wide in metres, a little blockier), and
 *   shadowTaps:screen reads 9 shadow texels instead of 17 per map where a texel is under 2.5
 *   screen pixels (shadowTapsFor: every phone; a laptop keeps 17).
 * - compression:astc on medium and low (#135): the painted ground and the decal atlas at the medium
 *   size come as ASTC 4x4 (assets/compressed/, tools/textures/encode_astc.py) where the GPU has
 *   WEBGL_compressed_texture_astc, else as today's JPG/PNG. The GPU keeps them compressed: a
 *   quarter of the texture memory and of the bandwidth the ground shader reads (#89: textures were
 *   the OnePlus 7's bottleneck), and a smaller download. It only applies to the medium size
 *   (textures:medium and lite); textures:high always loads the JPG/PNG, so high stays as designed.
 * - groundFar:baked on medium and low (#213): zoomed out, where the finest ground pixel in view is coarser than the
 *   12.5 cm texels of the level's far bake (on low a little sooner: ground_far.js FAR_SWITCH), the ground reads its
 *   albedo in one fetch instead of blending two channels over the 15-layer array (#89: the texture fetches were the
 *   OnePlus 7's bottleneck). The bake is the painted albedo of the whole island composited offline
 *   (levels/<name>/ground_far.tktx, tools/textures/bake_ground_far.mjs) and loads after the first frame. Light, the
 *   visibility bake, live shadows, wear, standing water, grid and haze are as close in.
 *   On low it replaces ground:light there, so weak GPUs get the full painted look back zoomed out. A level without a
 *   bake, a GPU without ASTC or a failed load keeps the shader at every zoom (a console note). high keeps
 *   groundFar:shader, the look as designed; ?q=groundFar:shader gives the phone the ground before #213.
 * - groundShadow:mask on medium and low (#214, on since #497), taps on high. With the mask the shadows that trees, rocks and buildings throw on the ground are
 *   filtered once, when the sun's cached map is drawn, into one texture over the level (ground_shadow.js), and a
 *   ground or decal pixel reads them with one fetch instead of 17 depth comparisons. The tanks' shadows and the
 *   shadows on props and tanks are filtered per pixel as before. On an M3 Pro it saves
 *   0.07 to 0.3 ms of the ground's own cost, lost in the noise of a whole frame; on a Galaxy A52s
 *   a full fight goes from 27 to 31 fps (#497).
 * - propDiscard:always on every preset (#212): the props as before. The opt-in ?q=propDiscard:band draws a tree
 *   or rock fully inside one level of detail with a fragment shader without `discard` (props_view.js: a second
 *   material without the LOD_DITHER define), so a phone GPU could reject its hidden pixels early; only the
 *   instances inside a cross-fade band (and the refill margin round it) keep the dithering shader, from a second
 *   small mesh per model part. The picture is the same. Measured on an M3 Pro it is no faster (130 and 350 m view
 *   width) to 4-5 % slower (180 m: a third more prop draw calls), so it stays off until a phone shows a gain.
 *   The impostors keep their shader either way (it discards for the quad's alpha anyway).
 * Water stays high everywhere: water:low measured no faster.
 * Tracks (the wear map, wear_stamp.js WEAR_CELL): 0.25 m a texel on high and medium (a track
 * reads as two ribbed bands close up), 0.5 m on low (a quarter of the memory; the bands stay
 * apart, their edges softer).
 */
const DEFAULTS = Object.fromEntries(QUALITY_LAYERS.map((l) => [l.name, l.default]));
export const PRESETS = Object.freeze({
  low: Object.freeze({
    ...DEFAULTS, shadows: 'low', detail: 'off', textures: 'medium', resolution: 'medium', tracks: 'low', geometry: 'screen', ground: 'light', compression: 'astc', trees: 'impostors', farProps: 'screen', groundFar: 'baked', groundShadow: 'mask', shadowTaps: 'screen',
  }),
  medium: Object.freeze({ ...DEFAULTS, detail: 'low', textures: 'medium', geometry: 'screen', compression: 'astc', trees: 'impostors', farProps: 'screen', groundFar: 'baked', groundShadow: 'mask', shadowTaps: 'screen' }),
  high: Object.freeze({ ...DEFAULTS }),
});
/**
 * Real tank shadows on the phone presets (#133, tank_view.js, tank_instances.js createCasterSelect): above `threshold` live
 * tanks in view only the `nearest` nearest to the camera focus cast into the movers' shadow map; the others keep their
 * contact blob. After #131 the casters cost the same few draw calls at any count, so what the cap saves is the shadow
 * pass's triangles (about 8 % of a 40-tank frame) and the movers' map fill, which is what a weak GPU feels. A held slot
 * may add a quarter of `nearest`, which keeps the total below the threshold. high (the laptop): no cap.
 * low (OnePlus 7, Adreno 640): 16 / 12; medium (a recent phone): 24 / 16.
 */
export const TANK_SHADOW_CAP = Object.freeze({
  low: Object.freeze({ threshold: 16, nearest: 12 }),
  medium: Object.freeze({ threshold: 24, nearest: 16 }),
  high: null,
});
export const PRESET_NAMES = Object.keys(PRESETS);

/**
 * The ?q= text for `quality`: only the layers that differ from `base` (the active preset's
 * levels; default high), in layer order. Comparing with the preset, not the layer defaults,
 * keeps a level that equals the default but not the preset in the text.
 */
export function formatQuality(quality, base = PRESETS.high) {
  return QUALITY_LAYERS.filter((l) => quality[l.name] && quality[l.name] !== base[l.name])
    .map((l) => `${l.name}:${quality[l.name]}`).join(',');
}

/**
 * Parses "shadows:low,effects:off" over `base` (a preset's levels; default high). Unknown
 * layers or levels are ignored with a console note.
 */
export function parseQuality(text, base = PRESETS.high) {
  const result = {};
  for (const l of QUALITY_LAYERS) result[l.name] = base[l.name] ?? l.default;
  if (!text) return result;
  for (const item of String(text).split(',')) {
    if (item === '') continue;
    const [name, level] = item.split(':');
    const layer = QUALITY_LAYERS.find((l) => l.name === name);
    if (!layer) { console.warn(`?q=: unknown layer "${name}" ignored`); continue; }
    if (!layer.levels.includes(level)) { console.warn(`?q=: unknown level "${level}" for layer "${name}" ignored`); continue; }
    result[name] = level;
  }
  return result;
}

/** A screen's shorter side, in CSS pixels, at most this with a coarse pointer: a phone. */
export const PHONE_MAX_SHORT_SIDE = 600;

/**
 * Phone test for the first visit: the primary pointer is coarse (a finger, `(pointer: coarse)`)
 * and the screen's shorter side is at most PHONE_MAX_SHORT_SIDE CSS pixels. `screen` is used,
 * not the window, so a small browser window on a laptop is no phone, and the shorter side, so
 * the orientation does not matter. Phones are 360 to 440 wide; the smallest iPad is 744.
 */
export function isPhone({ coarsePointer, screenWidth, screenHeight }) {
  return !!coarsePointer && Math.min(screenWidth, screenHeight) <= PHONE_MAX_SHORT_SIDE;
}

/**
 * Zoom limits in metres of view width (camera_rig.js), by device, not by preset (a laptop with
 * ?preset=medium keeps the laptop's). A phone (isPhone) zooms in to 30 m and out to at most
 * 350 m (owner decision, mobile-geometry task: on a 6" screen a wider view shows the woods as
 * specks, and it is the view that costs the most); anything else from 40 m to the whole level. On a level with a `field`
 * every device zooms from 50 m to 200 m (owner, 17 December 2026, #229); a level with its own "zoom" in level.json
 * (valley_02, #293) zooms as that says, on every device.
 */
export const ZOOM_LIMITS = Object.freeze({
  phone: Object.freeze({ min: 30, max: 350 }),
  field: Object.freeze({ min: 50, max: 200 }),
  desktop: Object.freeze({ min: 40, max: Infinity }),
});

/** The zoom limits {min, max} for a phone or not (ZOOM_LIMITS), on `level`. */
export function zoomLimits(phone, level = null) {
  if (level?.zoom) return level.zoom; // the level's own (level.json "zoom", valley_02: #293)
  if (level?.field) return ZOOM_LIMITS.field;
  return phone ? ZOOM_LIMITS.phone : ZOOM_LIMITS.desktop;
}

/** A preset's own name (not an inherited key such as "constructor" or "__proto__"). */
export function isPreset(name) {
  return typeof name === 'string' && Object.hasOwn(PRESETS, name);
}

/**
 * A GPU too weak for the medium and high ground (#89), by its WebGL renderer name
 * (WEBGL_debug_renderer_info, also inside ANGLE's "ANGLE (Qualcomm, Adreno (TM) 640, ...)"):
 * Qualcomm Adreno up to the 6xx series (OnePlus 7: Adreno 640 at 7 fps on medium; Galaxy Tab S3:
 * Adreno 530), Arm Mali-T and Mali-G with a two-digit number (G52, G57, G76, G78; the G710 and
 * later are newer), and PowerVR. Apple GPUs, Adreno 7xx and later, and desktop GPUs are not.
 */
export function isWeakGpu(name) {
  if (typeof name !== 'string') return false;
  if (isMidGpu(name)) return false;
  const adreno = /Adreno\D*(\d{3})(?!\d)/i.exec(name); // a letter may follow: 619L
  if (adreno) return Number(adreno[1]) < 700;
  return /Mali-T\d|Mali-G\d{2}\b|PowerVR/i.test(name);
}

/**
 * A GPU that plays medium at 30 fps in a full fight, but only with the light ground (#497, the owner's wish: not low), by its WebGL renderer
 * name. Measured ones only: the Galaxy A52s (Adreno 642L), 27 fps with the full ground and 57 with the light one.
 */
export const isMidGpu = (name) => typeof name === 'string' && /Adreno\D*642L/i.test(name);

/**
 * Which preset to use: the URL's (?preset=), else the one stored on this device, else low on a
 * weak GPU (isWeakGpu, any screen size: tablets too), medium on a phone and high on anything else.
 * `url` "auto" skips the stored choice. Returns {name, source} with source 'url', 'stored' or 'auto'.
 */
export function choosePreset({ url, stored, phone, weakGpu = false }) {
  if (url && url !== 'auto') {
    if (isPreset(url)) return { name: url, source: 'url' };
    console.warn(`?preset=: unknown preset "${url}" ignored`);
  }
  if (url !== 'auto' && isPreset(stored)) return { name: stored, source: 'stored' };
  return { name: weakGpu ? 'low' : phone ? 'medium' : 'high', source: 'auto' };
}

const WINDOW = 60;
const STALL_MS = 250;

/** Mean frame time over the last 60 frames; one frame above 250 ms (tab switch, load) is ignored. */
export function createFpsMeter() {
  const times = [];
  const meter = {
    ms: 0,
    fps: 0,
    frame(ms) {
      if (!(ms >= 0) || ms > STALL_MS) return;
      times.push(ms);
      if (times.length > WINDOW) times.shift();
      let sum = 0;
      for (const t of times) sum += t;
      meter.ms = sum / times.length;
      meter.fps = meter.ms > 0 ? 1000 / meter.ms : 0;
    },
  };
  return meter;
}

const AUTO_STALL_MS = 500; // a frame gap above this is a pause (hidden tab, load), not slowness
const AUTO_DROP_WORST = 3; // the slowest frames of a window left out, as in adaptive_resolution: one hitch is no verdict
export const AUTO_EXPIRY_MS = 7 * 24 * 3600 * 1000; // a remembered step is forgotten after a week: auto measures again

/** The textures level one notch lighter than `level` (high and medium -> lite -> low), or null at the bottom. */
export function lighterTextures(level) {
  return level === 'high' || level === 'medium' ? 'lite' : level === 'lite' ? 'low' : null;
}

/** The remembered step from its stored JSON {level, at}: 'lite' or 'low' when under a week old, else null. */
export function parseAutoStep(raw, nowMs) {
  try {
    const { level, at } = JSON.parse(raw);
    return (level === 'lite' || level === 'low') && nowMs - at >= 0 && nowMs - at < AUTO_EXPIRY_MS ? level : null;
  } catch {
    return null;
  }
}

/** True when the ?q= text sets the textures layer: the owner's pin, so auto must not touch it. */
export function pinsTextures(qText) {
  return /(^|,)textures:/.test(qText ?? '');
}

/**
 * Automatic downgrade for weak GPUs (preset from 'auto' only; the caller checks). Feed it every
 * continuously drawn frame time (idle gaps never reach it: render-on-demand frames are not fed, and
 * a gap above AUTO_STALL_MS is skipped). After `windowMs` of drawn frames, leaving out the slowest
 * three, with a mean rate below `threshold` fps, and at least `cooldownMs` after the last step,
 * frame() returns true: step down. The window restarts after every verdict (and on reset()).
 */
export function createAutoDowngrade({ threshold = 24, windowMs = 4000, cooldownMs = 10000 } = {}) {
  let times = [], sum = 0, lastStep = -Infinity;
  return {
    reset() { times = []; sum = 0; },
    frame(ms, now) {
      if (!(ms >= 0) || ms > AUTO_STALL_MS) return false;
      times.push(ms); sum += ms;
      if (sum < windowMs) return false;
      const kept = times.sort((a, b) => a - b).slice(0, Math.max(1, times.length - AUTO_DROP_WORST));
      const slow = kept.length * 1000 / kept.reduce((a, b) => a + b, 0) < threshold;
      times = []; sum = 0;
      if (!slow || now - lastStep < cooldownMs) return false;
      lastStep = now;
      return true;
    },
  };
}
