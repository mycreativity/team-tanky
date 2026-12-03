// Entry point: loads a level folder (levels/<name>/, built by tools/blender) and shows it with
// a camera you can pan (drag) and zoom (pinch or wheel).
//
// Without ?sandbox the page is the online duel (net/online_game.js): the island loads behind a
// [Play] card, the game server (server/main.js, WebSocket /ws on the page's own host) seats the
// first two players and runs the match, and this page draws its snapshots and sends the orders.
// The camera starts at the player's own base; there is no side switch. A third visitor sees
// "Match in progress" and can look around the island.
//
// URL options:
//   ?sandbox                the match runs in this page (no server; milestone 1's single-device
//                           mode, later a test tool): both sides' tanks at their bases, and you
//                           order either side. Tap your tank to select it (again: deselect; a
//                           double-tap selects every tank of its kind on screen), tap the ground to
//                           send the selected tanks there; [All] (bottom left) selects all your
//                           tanks, the West / East switch (bottom right) picks the side you order
//                           and moves the camera to it. Without ?view the camera starts on the
//                           west side's tanks. Tapping an enemy with a selection is an attack
//                           order, which does nothing until combat exists. The match steps on a
//                           fixed-step clock (sim/drive.js createClock) in the render loop, and
//                           every frame is drawn while a tank moves (these frames count for the
//                           frame rate readout and the adaptive resolution); with every tank at
//                           rest the page draws on demand again and the match does not step.
//                           The tanks leave permanent tracks (render/wear_map.js, at the
//                           `tracks` quality layer's resolution) and throw spray while they drive
//                           (render/spray_view.js; the page keeps drawing until it has settled).
//   ?level=<name>           which level folder (default DEFAULT_LEVEL); on failure the error is shown
//   ?view=overview          start fully zoomed out
//   ?view=<x>,<z>,<width>   start at that focus and view width, in metres; without ?view the
//                           level's opening view (level.json "view"), else the bay base
//   ?debug                  open the debug panel at load (draw calls, triangles, pixel ratio, presets, quality layers;
//                           the gear button at the top left opens and closes it at any time);
//                           also puts window.tanky = {renderer, scene, camera, level, terrain, decals, props,
//                           detail, stage, rig, water, effects, render, quality, preset, resolution, ...} for the
//                           console; tanky.feedFrames(ms, n) feeds n frame times to the adaptive resolution
//                           (a test hook: the same path as real frames)
//   ?grid                   debug overlay: a honeycomb (10 m across the flats) draped on the ground
//                           and a red tint on everything a tank cannot enter (water, steep slopes,
//                           rock, trees); also a toggle in the ?debug panel. Never part of the look.
//   ?preset=low|medium|high quality preset (render/quality.js PRESETS): every layer at once. Remembered on
//                           this device (localStorage, when the browser allows it), so later visits
//                           without ?preset use it too; the preset buttons in the debug panel do the same.
//                           Without a URL or remembered choice a phone (coarse pointer and a screen whose
//                           shorter side is at most 600 CSS px, quality.js isPhone) starts at medium,
//                           anything else at high. ?preset=auto forgets the remembered choice.
//   ?q=<layer>:<level>,...  quality layers over the preset, e.g. ?q=textures:low,detail:low,shadows:low,
//                           water:low,effects:off,resolution:medium (pixel ratio at most 1 / 1.5 / 2); they win
//                           over the preset for their layer; also buttons in the debug panel
//
// Always on screen (top right): the frame rate, frame time, pixel ratio and preset, for example
// "58 fps 17.2 ms · 1.5x · medium". The frame rate is measured only while the game draws
// continuously (a finger or mouse button down, the wheel, the debug panel open); idle, it keeps
// the last measured value, or shows a dash before the first.
//
// Adaptive resolution (render/adaptive_resolution.js): from the same continuous frames, the
// pixel ratio drops in steps from the preset's cap (`resolution` layer, and never above the
// screen's own ratio) to 1 when 30 fps is missed, and rises again when there is headroom.

import * as THREE from 'three';
import { loadLevel } from './level/load_level.js';
import { raycastLevel } from './world/level.js';
import { WATER_LEVEL } from './world/navgrid.js';
import { createStage } from './render/stage.js';
import { createCameraRig } from './render/camera_rig.js';
import { createTerrainView } from './render/terrain_view.js';
import { createDecalsView } from './render/decals_view.js';
import { createPropsView, loadKitModels } from './render/props_view.js';
import { createDetailView } from './render/detail_view.js';
import { createWaterView, ANIM_FPS } from './render/water_view.js';
import { loadGroundTextures, loadDecalAtlas } from './render/textures.js';
import { createGestures } from './input/gestures.js';
import {
  parseQuality, formatQuality, createFpsMeter, PIXEL_RATIO_CAP, PRESETS, choosePreset, isPhone,
} from './render/quality.js';
import { createResolutionController } from './render/adaptive_resolution.js';
import { msaaSamples } from './render/effects_maps.js';
import { TEXTURE_SIZES, ATLAS_SIZES } from './render/textures.js';
import { createDebugPanel } from './ui/debug_panel.js';
import { createEffects } from './render/effects.js';
import { buildNavGrid, regionAt } from './world/navgrid.js';
import { createMatch, orderMove, stepMatch, drainEvents, groupSlots } from './sim/match.js';
import { createClock } from './sim/drive.js';
import { loadKitModel } from './render/props_view.js';
import { createTankView, tankModelNames } from './render/tank_view.js';
import { createWearMap } from './render/wear_map.js';
import { WEAR_CELL } from './render/wear_stamp.js';
import { createSprayView } from './render/spray_view.js';
import { createSelection } from './input/selection.js';
import { createHud } from './ui/hud.js';
import { createOnline } from './net/online_game.js';

const DEFAULT_LEVEL = 'island_01';
const RAY_MAX = 20000; // metres
const PRESET_KEY = 'tanky.preset'; // localStorage
const WHEEL_HOLD_MS = 250; // a wheel turn keeps the game drawing continuously this long
const HUD_INTERVAL_MS = 250; // the on-screen readout is updated at most this often
const ADAPT_WARMUP_MS = 1000; // no adaptive-resolution samples this long after the first frame (shader compiles)
const HIT_RADIUS_PX = 28; // a tap this close to a tank's projected centre hits it
const DOUBLE_TAP_MS = 350;
const SANDBOX_VIEW_WIDTH = 130; // metres; the sandbox starts on the west side's tanks at this width
const STILL_SLEEP = 10; // seconds of match time without any tank's pose changing before ?sandbox stops stepping

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const preset = resolvePreset(params);
const quality = parseQuality(params.get('q'), PRESETS[preset.name]);

document.addEventListener('gesturestart', (e) => e.preventDefault()); // no Safari page zoom
addFullscreenButton();

main().catch((err) => {
  showMessage(err.message || String(err));
  document.documentElement.dataset.state = 'error'; // tools/screenshot.sh waits for a state
});

async function main() {
  // The whole level is loaded and checked before anything is drawn: never half a world.
  // The painted ground and the decal atlas load alongside (textures:high or medium); if they cannot
  // be loaded the ground falls back to flat colours, with a console note.
  const painted = quality.textures !== 'low';
  const art = painted ? loadArt(quality.textures) : Promise.resolve({ ground: null, atlas: null });
  const level = await loadLevel(params.get('level') || DEFAULT_LEVEL);
  const models = loadKitModels(level); // a missing model warns and leaves its props out
  const { ground, atlas } = await art;
  const bounds = { minX: level.minX, minZ: level.minZ, maxX: level.minX + level.width, maxZ: level.minZ + level.depth };

  // With effects:on the MSAA of the effects target follows the ratio (effects.js resize), so the
  // controller skips a step that would only turn it on; with effects off the canvas MSAA is fixed.
  const resolution = createResolutionController({
    devicePixelRatio: window.devicePixelRatio || 1, cap: PIXEL_RATIO_CAP[quality.resolution],
    samplesAt: quality.effects === 'on' ? msaaSamples : undefined,
  });
  const stage = createStage(canvas, {
    sun: level.sun, shadows: quality.shadows, maxPixelRatio: resolution.max, antialias: quality.effects !== 'on',
  });
  // The wear map (permanent tracks and scorch, read by the ground and the decals) at the
  // `tracks` layer's resolution, for the sandbox and the online match alike.
  const sandbox = params.has('sandbox');
  const wear = createWearMap(level, { renderer: stage.renderer, cell: WEAR_CELL[quality.tracks], atlas });
  const terrain = createTerrainView(level, stage.renderer, quality, ground, { wear });
  stage.scene.add(terrain.group);
  const water = createWaterView(level, quality);
  stage.scene.add(water.group);
  const decals = atlas ? createDecalsView(level, atlas, quality, terrain) : null;
  if (decals) stage.scene.add(decals.group);
  // The props are in place before the first frame, so `ready` (screenshots) includes them.
  // The tank models load alongside the props (a missing one is drawn as boxes).
  const tankModels = loadTankModels();
  const props = await createPropsView(level, quality, {
    terrain, models: await models, onChange: stage.invalidateShadow, staticCaster: stage.staticCaster,
    shadowPass: () => stage.shadowPass,
  });
  stage.scene.add(props.group);
  const detail = createDetailView(level, quality, { models: props.models, terrain, staticCaster: stage.staticCaster });
  stage.scene.add(detail.group);
  // The tanks are drawn from the first frame, so `ready` (screenshots) includes them.
  const play = sandbox ? createSandbox(level, stage, terrain, await tankModels, wear) : startOnline(await tankModels);
  // ---- Online play (default page, no ?sandbox): net/online_game.js, with the same interface
  // as the sandbox's `play`. It moves the camera to the own base (rig, below) and asks for
  // frames as messages come; both callbacks run only later, from network events.
  function startOnline(models) {
    return createOnline(level, stage, terrain, models, wear, {
      keepView: params.has('view'),
      requestRender: () => requestRender(),
      focus(x, z, width) { rig.focus.x = x; rig.focus.z = z; rig.viewWidth = width; rig.update(); requestRender(); },
    });
  } // ---- end of the online block

  let size = stage.resize();
  const rig = createCameraRig(size.width / size.height, bounds, {
    focusY: meanLandHeight(level),
    focusBounds: bounds, // the focus stays on the level
  });
  applyViewParam(rig, level, params.get('view'), play ? play.startView() : null);
  // Screen effects (tilt-shift, contact shadows, veil, sun glow); effects:off draws the plain path.
  const effects = quality.effects === 'on'
    ? createEffects(stage.renderer, stage.scene, rig.camera, quality, {
      focusDistance: () => rig.distance(),
      checkHide: play ? [play.tanks.group] : [], // the ?debug colour check: tank edges differ by MSAA alone
    }) : null;

  const debug = params.has('debug');
  let grid = params.has('grid');
  terrain.setGrid(grid);
  let panel = null; // built on first open (the debug button, or ?debug)
  let panelOpen = false;
  const setGrid = (on) => { grid = on; terrain.setGrid(on); if (panel) panel.setGrid(on); requestRender(); };
  const meter = createFpsMeter();
  const hud = createFpsReadout();

  // Continuous rendering: while a finger or mouse button is down, a wheel turn is recent or the
  // debug panel is open, every frame asks for the next one. Only the intervals between two
  // such frames are frame times (the meter and the adaptive resolution); idle frames are on
  // demand and the sea's run at ANIM_FPS, and their gaps say nothing about speed.
  const pointersDown = new Set();
  let wheelUntil = 0;
  // ?sandbox adds: a tank moves, or an order's ring is still fading.
  const continuous = () => panelOpen || pointersDown.size > 0 || performance.now() < wheelUntil || (play?.busy() ?? false);
  let lastFrameAt = 0; // rAF time of the previous frame, when it was drawn continuously; else 0

  let adaptFrom = Infinity; // set at the first frame: ADAPT_WARMUP_MS later
  /** One frame time from continuous rendering: the readout, then the adaptive resolution. */
  function frameTime(ms, now = Infinity) {
    meter.frame(ms);
    if (now < adaptFrom) return;
    const ratio = resolution.frame(ms);
    if (ratio !== null) setPixelRatio(ratio);
  }

  /** Draws at another pixel ratio from the next frame on: canvas and render targets follow. */
  function setPixelRatio(ratio) {
    stage.renderer.setPixelRatio(ratio); // three.js resizes the drawing buffer at the same CSS size
    if (effects) effects.resize();
    hudTime = 0;
    requestRender();
  }

  let hudTime = 0;
  function updateHud(now) {
    if (now - hudTime < HUD_INTERVAL_MS) return;
    hudTime = now;
    hud.set({ fps: meter.fps, ms: meter.ms, ratio: stage.renderer.getPixelRatio(), preset: preset.name });
  }

  let pending = false;
  let seaTimer = 0;
  function requestRender() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(render);
  }

  function render(time) {
    pending = false;
    if (adaptFrom === Infinity) adaptFrom = time + ADAPT_WARMUP_MS;
    const drawnContinuously = continuous();
    if (drawnContinuously && !lastFrameAt) resolution.reset(); // a new run: frames of an earlier pan do not count
    if (drawnContinuously && lastFrameAt) frameTime(time - lastFrameAt, time);
    lastFrameAt = drawnContinuously ? time : 0;
    rig.update();
    terrain.update(rig.camera, rig.focus);
    props.update(rig.camera);
    detail.update(rig.camera);
    stage.setHazeDistance(rig.distance());
    const viewRadius = shadowRadius(rig, size);
    stage.setShadowFocus(rig.focus, viewRadius);
    if (play) play.frame(time, { x: rig.focus.x, z: rig.focus.z, radius: viewRadius }, rig.camera);
    stage.updateMovers(); // after the tanks have moved
    water.update(performance.now() / 1000);
    if (effects) effects.render(); else stage.renderer.render(stage.scene, rig.camera);
    document.documentElement.dataset.state = 'ready';
    updateHud(performance.now());
    if (panelOpen) {
      const info = stage.renderer.info.render;
      panel.setStats({
        drawCalls: info.calls, triangles: info.triangles, ratio: stage.renderer.getPixelRatio(), maxRatio: resolution.max,
        devicePixelRatio: window.devicePixelRatio || 1, maxTextureSize: stage.renderer.capabilities.maxTextureSize,
        wearCell: wear ? wear.layout.cell : null, wearWanted: wear ? wear.layout.wanted : null,
      });
    }
    if (drawnContinuously) {
      requestRender(); // keep drawing every frame while rendering continuously
    } else if (!seaTimer && water.wantsFrames(rig.camera)) {
      // The sea moves: while it is on screen, at most ANIM_FPS frames a second when nothing else asks for one.
      seaTimer = setTimeout(() => { seaTimer = 0; requestRender(); }, 1000 / ANIM_FPS);
    }
  }

  function onResize() {
    size = stage.resize();
    rig.setAspect(size.width / size.height);
    if (effects) effects.resize(size.width, size.height);
    requestRender();
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  // A lost WebGL context (tab in the background, memory pressure): three.js stops drawing
  // and, when the context comes back, sets itself up again. The textures are then remade
  // from the Level's arrays, which are the authority, and the frame is drawn again.
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    terrain.rebuildTextures();
    if (decals) decals.rebuildTextures();
    water.rebuildTextures();
    if (play) play.restoreContext(); // the wear map draws the whole track log again
    stage.invalidateShadow(); // the cached shadow map is gone with the context
    requestRender();
  });

  /** The ground (or sea surface) under a pixel; else the focus plane's point, or null when `fallback` is false. */
  const groundPoint = (x, y, fallback = true) => {
    const ray = rig.screenRay(x, y, size.width, size.height);
    return raycastLevel(level, ray.origin, ray.dir, RAY_MAX) || (fallback ? rig.focusPlanePoint(x, y, size.width, size.height) : null);
  };

  const gestures = createGestures({
    onPan(dx, dy) {
      rig.panByPixels(dx, dy, size.width, size.height);
      requestRender();
    },
    onZoom(factor, x, y) {
      rig.zoomAt(factor, groundPoint(x, y));
      requestRender();
    },
    onTap(x, y) {
      if (!play) return;
      play.tap(x, y, performance.now(), (p, r) => projectToScreen(rig.camera, p, size, r), groundPoint(x, y, false));
      requestRender();
    },
    onHover() {},
  });
  bindPointerEvents(canvas, gestures);

  // [All] at the bottom left; ?sandbox adds the West / East switch at the bottom right (online
  // the server gives the side). Switching side clears the selection and moves the camera to
  // that side's tanks (same zoom).
  if (play) {
    const controls = createHud({
      onAll() { play.selectAll(); requestRender(); },
      onSide: sandbox ? (side) => {
        play.setSide(side);
        controls.setSide(side);
        const c = play.centroid(side);
        if (c) { rig.focus.x = c.x; rig.focus.z = c.z; rig.update(); }
        requestRender();
      } : undefined,
    });
    if (sandbox) controls.setSide(play.side);
  }
  // Continuous rendering (above) while a pointer is down or the wheel turns.
  canvas.addEventListener('pointerdown', (e) => { pointersDown.add(e.pointerId); requestRender(); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, (e) => pointersDown.delete(e.pointerId));
  }
  canvas.addEventListener('wheel', () => { wheelUntil = performance.now() + WHEEL_HOLD_MS; requestRender(); }, { passive: true });

  // The debug button (top left) opens and closes the panel; ?debug opens it at load.
  // While the panel is open every frame is drawn, so the frame rate on screen is real; closed,
  // the game draws only when something asks for a frame again.
  const setPanel = (on) => {
    if (on && !panel) {
      panel = createDebugPanel({
        quality, preset: preset.name, presetSource: preset.source, grid,
        onGrid: setGrid, onQuality: reloadWithQuality, onPreset: reloadWithPreset,
      });
    }
    panelOpen = on;
    if (panel) panel.element.hidden = !on;
    debugButton.setAttribute('aria-pressed', String(on));
    requestRender();
  };
  const debugButton = addDebugButton(() => setPanel(!panelOpen));
  // A quality layer is read once, when the scene is built, so changing one reloads the page:
  // same level and grid, the camera where it is now, the panel open. The browser revalidates
  // its cached files, so the reload costs little. ?q holds the layers that differ from the
  // active preset (compared with the preset, so a button whose level is the global default
  // but not the preset's still sticks).
  function reloadWithQuality(name, value) {
    const next = new URLSearchParams(location.search);
    const q = formatQuality({ ...quality, [name]: value }, PRESETS[preset.name]);
    if (q) next.set('q', q); else next.delete('q');
    reload(next);
  }
  // Another preset: remembered on this device and the page reloaded without ?q (a preset is a
  // whole set of levels) and without ?preset, so the remembered choice is what counts from now
  // on; only when the browser cannot store it does ?preset carry it.
  function reloadWithPreset(name) {
    const next = new URLSearchParams(location.search);
    next.delete('q');
    if (storePreset(name)) next.delete('preset'); else next.set('preset', name);
    reload(next);
  }
  function reload(next) {
    next.set('view', `${rig.focus.x.toFixed(1)},${rig.focus.z.toFixed(1)},${rig.viewWidth.toFixed(1)}`);
    next.set('debug', '');
    location.search = next.toString().replace(/=(?=&|$)/g, '');
  }
  if (debug) setPanel(true);

  if (debug) {
    window.tanky = {
      renderer: stage.renderer, scene: stage.scene, camera: rig.camera, level, terrain, decals, props, detail, stage, rig, water, wear,
      effects, render: requestRender, setGrid, setPanel, quality, preset, resolution, meter, hud, sandbox: play,
      // Test hook: n synthetic frame times through the same path as real continuous frames.
      feedFrames(ms, n = 1) { for (let i = 0; i < n; i++) frameTime(ms); return stage.renderer.getPixelRatio(); },
    };
  }
  requestRender();
}

/**
 * The preset for this page load (quality.js choosePreset): ?preset=, else the one remembered on
 * this device, else by device. A preset from the URL is remembered; ?preset=auto forgets.
 */
function resolvePreset(params) {
  const url = params.get('preset');
  if (url === 'auto') storePreset(null);
  const phone = isPhone({
    coarsePointer: window.matchMedia?.('(pointer: coarse)').matches, screenWidth: screen.width, screenHeight: screen.height,
  });
  const choice = choosePreset({ url, stored: readStoredPreset(), phone });
  if (choice.source === 'url') storePreset(choice.name);
  return choice;
}

/** The remembered preset name, or null (none, or no storage: private mode, blocked). */
function readStoredPreset() {
  try {
    return localStorage.getItem(PRESET_KEY);
  } catch {
    return null;
  }
}

/** Remembers `name` on this device (null forgets). Returns false when the browser does not allow it. */
function storePreset(name) {
  try {
    if (name) localStorage.setItem(PRESET_KEY, name); else localStorage.removeItem(PRESET_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * The small readout at the top right: "58 fps 17.2 ms · 1.5x · medium". It catches no taps.
 * Before the first continuously drawn frames the frame rate is a dash.
 */
function createFpsReadout() {
  const el = document.createElement('div');
  el.id = 'hud';
  el.setAttribute('aria-hidden', 'true');
  document.body.appendChild(el);
  return {
    element: el,
    set({ fps, ms, ratio, preset }) {
      const rate = ms > 0 ? `${fps.toFixed(0)} fps ${ms.toFixed(1)} ms` : '\u2013 fps';
      el.textContent = `${rate} \u00b7 ${+ratio.toFixed(2)}x \u00b7 ${preset}`;
    },
  };
}

/** The round button at the top left that opens and closes the debug panel. */
function addDebugButton(onClick) {
  const button = document.createElement('button');
  button.id = 'debug-button';
  button.type = 'button';
  button.title = 'Debug panel';
  button.setAttribute('aria-label', 'Debug panel');
  button.setAttribute('aria-pressed', 'false');
  button.textContent = '\u2699'; // gear
  button.addEventListener('click', onClick);
  document.body.appendChild(button);
  return button;
}

/**
 * The painted ground layers and the decal atlas at the sizes of `level` (textures:high or
 * medium); {ground: null, atlas: null} when they fail to load.
 */
async function loadArt(level) {
  try {
    const [ground, atlas] = await Promise.all([
      loadGroundTextures(undefined, TEXTURE_SIZES[level]), loadDecalAtlas(undefined, ATLAS_SIZES[level]),
    ]);
    return { ground, atlas };
  } catch (err) {
    console.warn(`Painted ground not available, flat colours are used: ${err.message || err}`);
    return { ground: null, atlas: null };
  }
}

/** Average height of the land (above the water), used as the camera's focus plane. */
function meanLandHeight(level) {
  let sum = 0, n = 0;
  for (const v of level.height.data) if (v > WATER_LEVEL) { sum += v; n++; }
  return n ? sum / n : 0;
}

/** `fallback` {x, z, width}: the view without a valid ?view, before the level's own (the sandbox's tanks). */
function applyViewParam(rig, level, view, fallback = null) {
  const parts = view ? view.split(',').map(Number) : [];
  if (view === 'overview') {
    rig.viewWidth = rig.maxViewWidth;
    // The focus starts at the centre of the level, which is what the overview fits.
  } else if (parts.length === 3 && parts.every(Number.isFinite) && parts[2] > 0) {
    [rig.focus.x, rig.focus.z, rig.viewWidth] = parts;
  } else { // no view, or one that is not three numbers: the level's opening view, else the bay base
    if (view) console.warn(`?view=: "${view}" is not "overview" or x,z,width; the default view is used`);
    if (fallback) {
      rig.focus.x = fallback.x;
      rig.focus.z = fallback.z;
      rig.viewWidth = fallback.width;
    } else if (level.view) {
      rig.focus.x = level.view.x;
      rig.focus.z = level.view.z;
      rig.viewWidth = level.view.width;
    } else {
      const start = level.bases.find((b) => b.kind === 'bay') ?? level.bases[0];
      rig.focus.x = start.x;
      rig.focus.z = start.z;
    }
  }
  rig.update();
}

/** Every tank model (tank_view.js tankModelNames): Map(name -> model|null); a missing one warns and is drawn as boxes. */
async function loadTankModels() {
  const names = tankModelNames();
  const models = await Promise.all(names.map(loadKitModel));
  return new Map(names.map((n, i) => [n, models[i]]));
}

/**
 * ?sandbox: a match on `level` run in this page, its tanks drawn, and the player's selection
 * and orders (see the header). frame(time, view) once per drawn frame steps the match on its
 * fixed-step clock while a tank moves and draws the tanks; busy() says whether the page must
 * keep drawing.
 */
function createSandbox(level, stage, terrain, models, wear) {
  const nav = buildNavGrid(level);
  const match = createMatch(level, nav, { mode: 'sandbox' });
  const tanks = createTankView(stage, level, models, { terrain });
  stage.scene.add(tanks.group);
  const spray = createSprayView(level, nav);
  stage.scene.add(spray.points);
  const selection = createSelection({ hitRadiusPx: HIT_RADIUS_PX, doubleTapMs: DOUBLE_TAP_MS });
  const clock = createClock(stepMatch);
  let side = 0;
  let awake = false; // the match steps: a tank moves
  let lastAt = 0; // rAF time of the previous stepped frame; 0 while asleep, so waking starts without a jump
  let alpha = 1;
  let stillSince = 0; // match time since which no tank's pose has changed (the safety net below)

  // A tank moves while it has a route or speed, and for one step more after it stopped
  // (its previous pose still differs), so the last frame shows it where it came to rest.
  // Safety net: when no pose has changed for STILL_SLEEP seconds of match time the match
  // sleeps even if routes remain, so a liveness bug in the rules cannot keep a phone drawing
  // at full rate. It is longer than the rules' own waits (a tank held up gives up its order
  // after 2.5 s near its destination and 8 s anywhere, drive.js), which must run out first.
  const changed = (t) => t.x !== t.prevX || t.z !== t.prevZ || t.heading !== t.prevHeading || t.turret !== t.prevTurret;
  const moving = () => {
    if (match.tanks.some((t) => t.hp > 0 && changed(t))) { stillSince = match.time; return true; }
    if (match.time - stillSince > STILL_SLEEP) return false;
    return match.tanks.some((t) => t.hp > 0 && (t.path || t.speed !== 0));
  };
  const live = (s) => match.tanks.filter((t) => t.side === s && t.hp > 0);
  const showSelection = () => tanks.setSelection(selection.ids());
  tanks.update(match.tanks, 1);

  const wake = () => { awake = true; stillSince = match.time; };

  const play = {
    match, nav, tanks, selection, wear, spray,
    /** The match events drained in the last frame (oldest first), and an optional listener for them. */
    events: [],
    onEvents: null,
    get side() { return side; },
    get awake() { return awake; },
    /** Mean position of the side's live tanks, or null. */
    centroid(s) {
      const ts = live(s);
      if (!ts.length) return null;
      return { x: ts.reduce((a, t) => a + t.x, 0) / ts.length, z: ts.reduce((a, t) => a + t.z, 0) / ts.length };
    },
    /** The opening view: the west side's tanks. */
    startView() {
      const c = play.centroid(0);
      return c ? { ...c, width: SANDBOX_VIEW_WIDTH } : null;
    },
    /** True while the page must keep drawing: a tank moves, an order's ring fades or spray is in the air. */
    busy() { return awake || tanks.animating || spray.active; },
    /**
     * One drawn frame at rAF `time`: step the match (when awake), draw the new track stamps
     * into the wear map, throw and move the spray, and draw the tanks; `view` {x, z, radius}.
     */
    frame(time, view, camera) {
      let dt = 0;
      if (awake || spray.active) {
        dt = lastAt ? (time - lastAt) / 1000 : 0;
        lastAt = time;
      }
      if (awake) alpha = clock.advance(match, dt);
      wear.stampNew(match.tracks);
      spray.update(awake ? match.tanks : [], dt, stage.renderer.getDrawingBufferSize(_size).y, camera);
      // The events of this frame's steps ('halted': the route and destination ring go with the
      // path, showRoutes), kept for the caller in play.events and passed to play.onEvents.
      play.events = drainEvents(match);
      if (play.events.length && play.onEvents) play.onEvents(play.events);
      const ids = new Set(selection.ids());
      tanks.showRoutes(match.tanks.filter((t) => ids.has(t.id)));
      tanks.update(match.tanks, alpha, view);
      if (awake && !moving()) awake = false;
      if (!awake && !spray.active) lastAt = 0;
    },
    /** After a lost WebGL context: the wear map draws the whole track log again. */
    restoreContext() { wear.restampAll(match.tracks); },
    /**
     * A tap at (x, y) CSS px at `now` ms. `project(p, radius) -> {x, y, r, onScreen} | null`
     * puts a world point on the screen (r: `radius` metres in px there); `ground` is the point
     * under the tap, or null.
     */
    tap(x, y, now, project, ground) {
      const units = match.tanks;
      const screen = new Map();
      for (const u of units) {
        const p = tanks.centreOf(u.id);
        // The hull's middle, and half its length as the tank's radius on screen.
        screen.set(u.id, p ? project({ x: p.x, y: p.y + 1.3, z: p.z }, tanks.lengthOf(u.id) / 2) : null);
      }
      const visibleIds = units.filter((u) => screen.get(u.id)?.onScreen).map((u) => u.id);
      const r = selection.tap({ x, y, units, side, screenOf: (u) => screen.get(u.id), visibleIds, ground, now });
      if (!r) return;
      if (r.select) showSelection();
      if (r.move) {
        const result = orderMove(match, side, r.move.ids, r.move.x, r.move.z);
        tanks.showOrder({ x: r.move.x, z: r.move.z, ok: result.ok });
        if (result.ok) wake();
      }
      // Attack orders come with combat (orderAttack, a later task); until then the tap gets its
      // feedback, a short ring on the target, and changes nothing.
      if (r.attack) tanks.showTarget(r.attack.target);
    },
    selectAll() {
      selection.all(match.tanks, side);
      showSelection();
    },
    setSide(s) {
      side = s;
      selection.clear();
      showSelection();
    },
    /** Debug (?debug, tanky.sandbox): moves the side's live tanks to a block around (x, z), at rest. */
    place(s, x, z, facing = 0) {
      const ts = live(s);
      const slots = groupSlots(nav, regionAt(nav, x, z), x, z, ts.length, facing, 8.2);
      if (!slots.ok) return slots;
      ts.forEach((t, i) => {
        const p = slots.points[Math.min(i, slots.points.length - 1)];
        Object.assign(t, { x: p.x, z: p.z, prevX: p.x, prevZ: p.z, heading: facing, prevHeading: facing, turret: facing, prevTurret: facing, speed: 0, path: null, dest: null });
      });
      return { ok: true, n: ts.length };
    },
    /** Debug: orders the side's live tanks to (x, z) as a tap would. */
    order(s, x, z) {
      const result = orderMove(match, s, live(s).map((t) => t.id), x, z);
      if (result.ok) wake();
      return result;
    },
  };
  return play;
}

const _size = new THREE.Vector2();

/**
 * A world point {x, y, z} on a w x h viewport (CSS px): {x, y, r, onScreen}, or null behind the
 * camera. `radius` (metres, optional): r is how many px that is at the point, measured
 * sideways on screen (world +x: the camera looks along -z), else 0.
 */
const _proj = new THREE.Vector3();
function projectToScreen(camera, p, size, radius = 0) {
  _proj.set(p.x, p.y, p.z).project(camera);
  if (_proj.z > 1 || _proj.z < -1) return null;
  const x = ((_proj.x + 1) / 2) * size.width, y = ((1 - _proj.y) / 2) * size.height;
  let r = 0;
  if (radius > 0) {
    _proj.set(p.x + radius, p.y, p.z).project(camera);
    r = Math.hypot(((_proj.x + 1) / 2) * size.width - x, ((1 - _proj.y) / 2) * size.height - y);
  }
  return { x, y, r, onScreen: x >= 0 && x <= size.width && y >= 0 && y <= size.height };
}

/** Furthest distance from the focus to where a screen corner meets the focus plane. */
function shadowRadius(rig, size) {
  let r = 0;
  for (const [x, y] of [[0, 0], [size.width, 0], [0, size.height], [size.width, size.height]]) {
    const p = rig.focusPlanePoint(x, y, size.width, size.height);
    if (!p) return Infinity;
    r = Math.max(r, Math.hypot(p.x - rig.focus.x, p.z - rig.focus.z));
  }
  return r;
}

function bindPointerEvents(el, gestures) {
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    gestures.pointerDown(e.pointerId, e.clientX, e.clientY, e.timeStamp);
  });
  el.addEventListener('pointermove', (e) => gestures.pointerMove(e.pointerId, e.clientX, e.clientY, e.timeStamp));
  el.addEventListener('pointerup', (e) => gestures.pointerUp(e.pointerId, e.clientX, e.clientY, e.timeStamp));
  el.addEventListener('pointercancel', (e) => gestures.pointerCancel(e.pointerId));
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1; // lines or pages to pixels
    gestures.wheel(e.deltaY * scale, e.clientX, e.clientY);
  }, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

function addFullscreenButton() {
  if (!document.fullscreenEnabled) return;
  const button = document.createElement('button');
  button.id = 'fullscreen';
  button.type = 'button';
  button.title = 'Fullscreen';
  button.setAttribute('aria-label', 'Fullscreen');
  button.textContent = '⛶';
  button.addEventListener('click', async () => {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    await document.documentElement.requestFullscreen();
    try { await screen.orientation.lock('landscape'); } catch { /* not supported everywhere */ }
  });
  document.body.appendChild(button);
}

function showMessage(text) {
  const el = document.getElementById('message');
  el.textContent = text;
  el.hidden = false;
}
