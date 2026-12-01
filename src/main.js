// Entry point: builds the island from ?seed= or ?map=, and shows it with a camera you can
// pan (drag) and zoom (pinch or wheel).
//
// URL options:
//   ?seed=<text>            which island (default DEFAULT_SEED)
//   ?map=<path/to/map.json> load a map file instead; on failure the error is shown
//   ?view=overview          start fully zoomed out
//   ?view=<x>,<z>,<width>   start at that focus and view width, in metres
//   ?debug                  show the debug panel (fps, draw calls, triangles, quality layers)
//   ?q=<layer>:<level>,...  quality layers, e.g. ?q=shadows:low,effects:off

import { parseSeedParam } from './sim/rng.js';
import { generateMap } from './sim/generator.js';
import { parseMap } from './sim/hexmap.js';
import { hexCenter, HEX_SIZE } from './sim/hex.js';
import { TERRAIN } from './sim/terrain.js';
import { buildHeightfield, worldBounds, raycastHeightfield } from './world/heightfield.js';
import { buildGroundMap } from './world/groundmap.js';
import { createStage } from './render/stage.js';
import { createCameraRig } from './render/camera_rig.js';
import { createTerrainView } from './render/terrain_view.js';
import { createGestures } from './input/gestures.js';
import { parseQuality, createFpsMeter } from './render/quality.js';
import { createDebugPanel } from './ui/debug_panel.js';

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
  const map = await loadMap();
  const hf = buildHeightfield(map);
  const groundMap = buildGroundMap(map);
  const bounds = worldBounds(map);

  const stage = createStage(canvas);
  const terrain = createTerrainView(hf, groundMap, map);
  stage.scene.add(terrain.group);

  let size = stage.resize();
  const rig = createCameraRig(size.width / size.height, bounds, {
    focusY: meanLandHeight(hf),
    focusBounds: landBounds(map) ?? bounds,
  });
  applyViewParam(rig, map, params.get('view'));

  const debug = params.has('debug');
  const panel = debug ? createDebugPanel({ quality }) : null;
  const meter = createFpsMeter();
  let lastFrame = 0;

  let pending = false;
  function requestRender() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(render);
  }

  function render() {
    pending = false;
    rig.update();
    stage.setHazeDistance(rig.distance());
    stage.setShadowFocus(rig.focus, shadowRadius(rig, size));
    stage.renderer.render(stage.scene, rig.camera);
    document.documentElement.dataset.state = 'ready';
    if (panel) {
      const now = performance.now();
      if (lastFrame) meter.frame(now - lastFrame);
      lastFrame = now;
      const info = stage.renderer.info.render;
      panel.setStats({ fps: meter.fps, ms: meter.ms, drawCalls: info.calls, triangles: info.triangles });
      requestRender(); // keep rendering every frame while the panel is open
    }
  }

  function onResize() {
    size = stage.resize();
    rig.setAspect(size.width / size.height);
    requestRender();
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  const groundPoint = (x, y) => {
    const ray = rig.screenRay(x, y, size.width, size.height);
    return raycastHeightfield(hf, ray.origin, ray.dir, RAY_MAX) || rig.focusPlanePoint(x, y, size.width, size.height);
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

  requestRender();
}

async function loadMap() {
  const path = params.get('map');
  if (path === null) return generateMap(parseSeedParam(params.get('seed')));
  let response;
  try {
    response = await fetch(path);
  } catch (err) {
    throw new Error(`Could not load map ${path}: ${err.message}`);
  }
  if (!response.ok) throw new Error(`Could not load map ${path}: HTTP ${response.status} ${response.statusText}`.trim());
  return parseMap(await response.text()); // throws "Invalid map: ..." with the reason
}

/** Bounding rectangle of the land hexes (centres plus HEX_SIZE); null for a map without land. */
function landBounds(map) {
  let b = null;
  for (let row = 0; row < map.rows; row++) {
    for (let col = 0; col < map.cols; col++) {
      if (map.terrain[row * map.cols + col] === TERRAIN.SEA) continue;
      const c = hexCenter(col, row);
      if (!b) b = { minX: c.x, minZ: c.z, maxX: c.x, maxZ: c.z };
      b.minX = Math.min(b.minX, c.x); b.maxX = Math.max(b.maxX, c.x);
      b.minZ = Math.min(b.minZ, c.z); b.maxZ = Math.max(b.maxZ, c.z);
    }
  }
  if (b) { b.minX -= HEX_SIZE; b.minZ -= HEX_SIZE; b.maxX += HEX_SIZE; b.maxZ += HEX_SIZE; }
  return b;
}

/** Average height of the land, used as the camera's focus plane. */
function meanLandHeight(hf) {
  let sum = 0, n = 0;
  for (let i = 0; i < hf.data.length; i++) if (hf.data[i] > 0) { sum += hf.data[i]; n++; }
  return n ? sum / n : 0;
}

function applyViewParam(rig, map, view) {
  const parts = view ? view.split(',').map(Number) : [];
  if (view === 'overview') {
    rig.viewWidth = rig.maxViewWidth;
    // The focus starts at the centre of the bounds, which is what the overview fits.
  } else if (parts.length === 3 && parts.every(Number.isFinite) && parts[2] > 0) {
    [rig.focus.x, rig.focus.z, rig.viewWidth] = parts;
  } else { // no view, or one that is not three numbers: the default view
    const start = hexCenter(map.bases[0].col, map.bases[0].row);
    rig.focus.x = start.x;
    rig.focus.z = start.z;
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
