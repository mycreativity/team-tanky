// Entry point: loads a level folder (levels/<name>/, built by tools/blender) and shows it with
// a camera you can pan (drag) and zoom (pinch or wheel).
//
// URL options:
//   ?level=<name>           which level folder (default DEFAULT_LEVEL); on failure the error is shown
//   ?view=overview          start fully zoomed out
//   ?view=<x>,<z>,<width>   start at that focus and view width, in metres; without ?view the
//                           level's opening view (level.json "view"), else the bay base
//   ?debug                  open the debug panel at load (fps, draw calls, triangles, quality layers;
//                           the gear button at the top left opens and closes it at any time);
//                           also puts window.tanky = {renderer, scene, camera, level, terrain, decals, props,
//                           detail, stage, rig, water, effects, render} for the console
//   ?grid                   debug overlay: a honeycomb (10 m across the flats) draped on the ground
//                           and a red tint on everything a tank cannot enter (water, steep slopes,
//                           rock, trees); also a toggle in the ?debug panel. Never part of the look.
//   ?q=<layer>:<level>,...  quality layers, e.g. ?q=textures:low,detail:low,shadows:low,water:low,effects:off,
//                           resolution:medium (pixel ratio at most 1 / 1.5 / 2); also buttons in the debug panel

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
import { parseQuality, formatQuality, createFpsMeter, PIXEL_RATIO_CAP } from './render/quality.js';
import { createDebugPanel } from './ui/debug_panel.js';
import { createEffects } from './render/effects.js';

const DEFAULT_LEVEL = 'island_01';
const RAY_MAX = 20000; // metres

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const quality = parseQuality(params.get('q'));

document.addEventListener('gesturestart', (e) => e.preventDefault()); // no Safari page zoom
addFullscreenButton();

main().catch((err) => {
  showMessage(err.message || String(err));
  document.documentElement.dataset.state = 'error'; // tools/screenshot.sh waits for a state
});

async function main() {
  // The whole level is loaded and checked before anything is drawn: never half a world.
  // The painted ground and the decal atlas load alongside (textures:high); if they cannot
  // be loaded the ground falls back to flat colours, with a console note.
  const painted = quality.textures === 'high';
  const art = painted ? loadArt() : Promise.resolve({ ground: null, atlas: null });
  const level = await loadLevel(params.get('level') || DEFAULT_LEVEL);
  const models = loadKitModels(level); // a missing model warns and leaves its props out
  const { ground, atlas } = await art;
  const bounds = { minX: level.minX, minZ: level.minZ, maxX: level.minX + level.width, maxZ: level.minZ + level.depth };

  const stage = createStage(canvas, { sun: level.sun, shadows: quality.shadows, maxPixelRatio: PIXEL_RATIO_CAP[quality.resolution] });
  const terrain = createTerrainView(level, stage.renderer, quality, ground);
  stage.scene.add(terrain.group);
  const water = createWaterView(level, quality);
  stage.scene.add(water.group);
  const decals = atlas ? createDecalsView(level, atlas, quality, terrain) : null;
  if (decals) stage.scene.add(decals.group);
  // The props are in place before the first frame, so `ready` (screenshots) includes them.
  const props = await createPropsView(level, quality, {
    terrain, models: await models, onChange: stage.invalidateShadow, staticCaster: stage.staticCaster,
    shadowPass: () => stage.shadowPass,
  });
  stage.scene.add(props.group);
  const detail = createDetailView(level, quality, { models: props.models, terrain, staticCaster: stage.staticCaster });
  stage.scene.add(detail.group);

  let size = stage.resize();
  const rig = createCameraRig(size.width / size.height, bounds, {
    focusY: meanLandHeight(level),
    focusBounds: bounds, // the focus stays on the level
  });
  applyViewParam(rig, level, params.get('view'));
  // Screen effects (tilt-shift, contact shadows, veil, sun glow); effects:off draws the plain path.
  const effects = quality.effects === 'on'
    ? createEffects(stage.renderer, stage.scene, rig.camera, quality, { focusDistance: () => rig.distance() }) : null;

  const debug = params.has('debug');
  let grid = params.has('grid');
  terrain.setGrid(grid);
  let panel = null; // built on first open (the debug button, or ?debug)
  let panelOpen = false;
  const setGrid = (on) => { grid = on; terrain.setGrid(on); if (panel) panel.setGrid(on); requestRender(); };
  const meter = createFpsMeter();
  let lastFrame = 0;

  let pending = false;
  let seaTimer = 0;
  function requestRender() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(render);
  }

  function render() {
    pending = false;
    rig.update();
    terrain.update(rig.camera, rig.focus);
    props.update(rig.camera);
    detail.update(rig.camera);
    stage.setHazeDistance(rig.distance());
    stage.setShadowFocus(rig.focus, shadowRadius(rig, size));
    stage.updateMovers();
    water.update(performance.now() / 1000);
    if (effects) effects.render(); else stage.renderer.render(stage.scene, rig.camera);
    document.documentElement.dataset.state = 'ready';
    if (panelOpen) {
      const now = performance.now();
      if (lastFrame) meter.frame(now - lastFrame);
      lastFrame = now;
      const info = stage.renderer.info.render;
      panel.setStats({ fps: meter.fps, ms: meter.ms, drawCalls: info.calls, triangles: info.triangles });
      requestRender(); // keep rendering every frame while the panel is open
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
    stage.invalidateShadow(); // the cached shadow map is gone with the context
    requestRender();
  });

  const groundPoint = (x, y) => {
    const ray = rig.screenRay(x, y, size.width, size.height);
    return raycastLevel(level, ray.origin, ray.dir, RAY_MAX) || rig.focusPlanePoint(x, y, size.width, size.height);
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
    onTap() {}, // the tank drives to the tapped point from Task 15 on
    onHover() {},
  });
  bindPointerEvents(canvas, gestures);

  // The debug button (top left) opens and closes the panel; ?debug opens it at load.
  // While the panel is open every frame is drawn, so its frame rate is real; closed, the
  // game draws only when something asks for a frame again.
  const setPanel = (on) => {
    if (on && !panel) panel = createDebugPanel({ quality, grid, onGrid: setGrid, onQuality: reloadWithQuality });
    panelOpen = on;
    if (panel) panel.element.hidden = !on;
    lastFrame = 0;
    debugButton.setAttribute('aria-pressed', String(on));
    requestRender();
  };
  const debugButton = addDebugButton(() => setPanel(!panelOpen));
  // A quality layer is read once, when the scene is built, so changing one reloads the page:
  // same level and grid, the camera where it is now, the panel open. The browser revalidates
  // its cached files, so the reload costs little.
  function reloadWithQuality(name, value) {
    const next = new URLSearchParams(location.search);
    const q = formatQuality({ ...quality, [name]: value });
    if (q) next.set('q', q); else next.delete('q');
    next.set('view', `${rig.focus.x.toFixed(1)},${rig.focus.z.toFixed(1)},${rig.viewWidth.toFixed(1)}`);
    next.set('debug', '');
    location.search = next.toString().replace(/=(?=&|$)/g, '');
  }
  if (debug) setPanel(true);

  if (debug) {
    window.tanky = {
      renderer: stage.renderer, scene: stage.scene, camera: rig.camera, level, terrain, decals, props, detail, stage, rig, water,
      effects, render: requestRender, setGrid, setPanel,
    };
  }
  requestRender();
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

/** The painted ground layers and the decal atlas; {ground: null, atlas: null} when they fail to load. */
async function loadArt() {
  try {
    const [ground, atlas] = await Promise.all([loadGroundTextures(), loadDecalAtlas()]);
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

function applyViewParam(rig, level, view) {
  const parts = view ? view.split(',').map(Number) : [];
  if (view === 'overview') {
    rig.viewWidth = rig.maxViewWidth;
    // The focus starts at the centre of the level, which is what the overview fits.
  } else if (parts.length === 3 && parts.every(Number.isFinite) && parts[2] > 0) {
    [rig.focus.x, rig.focus.z, rig.viewWidth] = parts;
  } else { // no view, or one that is not three numbers: the level's opening view, else the bay base
    if (view) console.warn(`?view=: "${view}" is not "overview" or x,z,width; the default view is used`);
    if (level.view) {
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
