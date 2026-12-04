// The camera: perspective, 30 degrees vertical field of view, tilted 50 degrees down,
// always looking along -Z. It is fully described by a focus point on the ground plane
// y = focusY and viewWidth, the width in metres of what is in view at the focus height.
//
// Limits: viewWidth from MIN_VIEW_WIDTH (or opts.minViewWidth) to whatever shows all of
// `bounds` at the current aspect ratio, but never more than opts.maxViewWidth (a phone: 350 m,
// quality.js ZOOM_LIMITS); the focus stays inside `focusBounds` (the bounding rectangle of the
// land), or inside `bounds` when that is not given.

import * as THREE from 'three';

const VFOV = 30; // degrees
const TILT = 50 * Math.PI / 180; // downwards from horizontal
export const DEFAULT_VIEW_WIDTH = 130;
export const MIN_VIEW_WIDTH = 40;
const TAN_HALF_VFOV = Math.tan((VFOV / 2) * Math.PI / 180);
const SIN_T = Math.sin(TILT), COS_T = Math.cos(TILT);

/**
 * @param {number} aspect width / height of the viewport
 * @param {{minX, minZ, maxX, maxZ}} bounds the area the overview shows in full
 * @param {{focusY?: number, focusBounds?: {minX, minZ, maxX, maxZ}, minViewWidth?: number,
 *   maxViewWidth?: number}} [opts] height of the focus plane (default 0), the rectangle the
 *   focus stays in (default bounds), and the zoom limits in metres of view width (default
 *   MIN_VIEW_WIDTH and the width that shows all of bounds)
 */
export function createCameraRig(aspect, bounds, opts = {}) {
  const focusY = opts.focusY ?? 0;
  const fb = opts.focusBounds ?? bounds;
  const minWidth = opts.minViewWidth > 0 ? opts.minViewWidth : MIN_VIEW_WIDTH;
  const widthCap = opts.maxViewWidth > 0 ? opts.maxViewWidth : Infinity;
  const camera = new THREE.PerspectiveCamera(VFOV, aspect, 1, 1000);
  camera.rotation.set(-TILT, 0, 0, 'YXZ');
  const forward = new THREE.Vector3(0, -SIN_T, -COS_T);
  let maxViewWidth = DEFAULT_VIEW_WIDTH;

  const rig = {
    camera,
    focus: { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 }, // the overview focus
    viewWidth: DEFAULT_VIEW_WIDTH,
    get maxViewWidth() { return maxViewWidth; },

    /** Camera distance from the focus along the view axis, for the current width. */
    distance() {
      return rig.viewWidth / (2 * camera.aspect * TAN_HALF_VFOV);
    },

    setAspect(a) {
      camera.aspect = a;
      maxViewWidth = Math.min(fitWidth(), widthCap);
      rig.update();
    },

    panByPixels(dx, dy, viewportW, viewportH) {
      const mpp = rig.viewWidth / viewportW; // metres per pixel at the focus
      rig.focus.x -= dx * mpp;
      rig.focus.z -= (dy * mpp) / SIN_T; // screen height is foreshortened on the ground
      rig.update();
    },

    /**
     * Zooms by `factor` (above 1 zooms in) keeping groundPoint {x, y?, z} at the same
     * place on screen; around the focus when it is null.
     */
    zoomAt(factor, groundPoint) {
      const target = clamp(rig.viewWidth / factor, minWidth, maxViewWidth);
      const s = target / rig.viewWidth;
      if (s === 1) return;
      if (!groundPoint) {
        rig.viewWidth = target;
      } else {
        // Scaling the camera position about the point keeps that point where it is on
        // screen; then read focus and width back from the new camera position.
        rig.update();
        const p = new THREE.Vector3(groundPoint.x, groundPoint.y ?? focusY, groundPoint.z);
        const c = camera.position.clone().sub(p).multiplyScalar(s).add(p);
        const d = (c.y - focusY) / SIN_T;
        rig.focus.x = c.x + forward.x * d;
        rig.focus.z = c.z + forward.z * d;
        rig.viewWidth = clamp(d * 2 * camera.aspect * TAN_HALF_VFOV, minWidth, maxViewWidth);
      }
      rig.update();
    },

    /** World ray through a pixel of a viewport of w x h pixels. */
    screenRay(xPx, yPx, w, h) {
      camera.updateMatrixWorld();
      const ndc = new THREE.Vector3((xPx / w) * 2 - 1, 1 - (yPx / h) * 2, 0.5);
      const dir = ndc.unproject(camera).sub(camera.position).normalize();
      return { origin: camera.position.clone(), dir };
    },

    /** Where a pixel's ray meets the focus plane, or null above the horizon. */
    focusPlanePoint(xPx, yPx, w, h) {
      const { origin, dir } = rig.screenRay(xPx, yPx, w, h);
      if (dir.y >= 0) return null;
      const t = (focusY - origin.y) / dir.y;
      return { x: origin.x + dir.x * t, y: focusY, z: origin.z + dir.z * t };
    },

    /** Applies the limits and moves the camera. */
    update() {
      rig.viewWidth = clamp(rig.viewWidth, minWidth, maxViewWidth);
      rig.focus.x = clamp(rig.focus.x, fb.minX, fb.maxX);
      rig.focus.z = clamp(rig.focus.z, fb.minZ, fb.maxZ);
      placeCamera();
    },
  };

  function placeCamera() {
    const d = rig.distance();
    camera.position.set(rig.focus.x, focusY + d * SIN_T, rig.focus.z + d * COS_T);
    camera.near = Math.max(1, d * 0.2);
    camera.far = d * 8 + 500;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  /** Smallest width that shows all four corners of bounds with the focus at their centre. */
  function fitWidth() {
    const saved = { x: rig.focus.x, z: rig.focus.z, w: rig.viewWidth };
    const corners = [
      [bounds.minX, bounds.minZ], [bounds.maxX, bounds.minZ],
      [bounds.minX, bounds.maxZ], [bounds.maxX, bounds.maxZ],
    ].map(([x, z]) => new THREE.Vector3(x, focusY, z));
    const fits = (w) => {
      rig.focus.x = (bounds.minX + bounds.maxX) / 2;
      rig.focus.z = (bounds.minZ + bounds.maxZ) / 2;
      rig.viewWidth = w;
      placeCamera();
      return corners.every((v) => {
        const p = v.clone().project(camera);
        return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1;
      });
    };
    let lo = minWidth, hi = 20000;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid; else lo = mid;
    }
    rig.focus.x = saved.x; rig.focus.z = saved.z; rig.viewWidth = saved.w;
    return Math.max(minWidth, hi);
  }

  maxViewWidth = Math.min(fitWidth(), widthCap);
  rig.update();
  return rig;
}

/** Clamps v to lo..hi; NaN gives lo, so a bad input can never lock the camera. */
function clamp(v, lo, hi) {
  return v > lo ? (v > hi ? hi : v) : lo;
}
