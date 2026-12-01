// Entry point: loads a level folder (levels/<name>/, built by tools/blender) and shows it with
// a camera you can pan (drag) and zoom (pinch or wheel).
//
// URL options:
//   ?level=<name>           which level folder (default DEFAULT_LEVEL); on failure the error is shown
//   ?view=overview          start fully zoomed out
//   ?view=<x>,<z>,<width>   start at that focus and view width, in metres
//   ?debug                  show the debug panel (fps, draw calls, triangles, quality layers);
//                           also puts window.tanky = {renderer, scene, camera, level, terrain, render}
//                           for the console
//   ?q=<layer>:<level>,...  quality layers, e.g. ?q=shadows:low,effects:off

import { loadLevel } from './level/load_level.js';
import { raycastLevel } from './world/level.js';
import { createStage } from './render/stage.js';
import { createCameraRig } from './render/camera_rig.js';
import { createTerrainView } from './render/terrain_view.js';
import { createGestures } from './input/gestures.js';
import { parseQuality, createFpsMeter } from './render/quality.js';
import { createDebugPanel } from './ui/debug_panel.js';

const DEFAULT_LEVEL = 'test_patch'; // island_01 once it exists (Task 14)
const RAY_MAX = 20000; // metres
const WATER_LEVEL = 0.3; // metres; ground below is water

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
  const level = await loadLevel(params.get('level') || DEFAULT_LEVEL);
  const bounds = { minX: level.minX, minZ: level.minZ, maxX: level.minX + level.width, maxZ: level.minZ + level.depth };

  const stage = createStage(canvas, { sun: level.sun });
  const terrain = createTerrainView(level, stage.renderer, quality);
  stage.scene.add(terrain.group);

  let size = stage.resize();
  const rig = createCameraRig(size.width / size.height, bounds, {
    focusY: meanLandHeight(level),
    focusBounds: bounds, // the focus stays on the level
  });
  applyViewParam(rig, level, params.get('view'));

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
    terrain.update(rig.camera, rig.focus);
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

  // A lost WebGL context (tab in the background, memory pressure): three.js stops drawing
  // and, when the context comes back, sets itself up again. The textures are then remade
  // from the Level's arrays, which are the authority, and the frame is drawn again.
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    terrain.rebuildTextures();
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

  if (debug) window.tanky = { renderer: stage.renderer, scene: stage.scene, camera: rig.camera, level, terrain, render: requestRender };
  requestRender();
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
  } else { // no view, or one that is not three numbers: the default view, at the bay base
    if (view) console.warn(`?view=: "${view}" is not "overview" or x,z,width; the default view is used`);
    const start = level.bases.find((b) => b.kind === 'bay') ?? level.bases[0];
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
