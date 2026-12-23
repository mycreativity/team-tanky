// The camera: perspective, 30 degrees vertical field of view, tilted 50 degrees down, looking
// along its yaw (view_yaw.js: 0 is along -Z; a level with "camera": "behind" is seen from behind
// the own start). It is fully described by a focus point {x, z}, the focus height, viewWidth,
// the width in metres of what is in view at the focus height, and the yaw, which only
// setYaw() changes (the played side does, never a gesture).
//
// Behind the result of a battle (#454, result_camera.js) a card covers the screen from the left up to `covered`: the focus may then go
// further to that side, as long as the field's edge stays under the card. Beyond the edge lies a strip of bare ground and then nothing.
//
// Limits: viewWidth from MIN_VIEW_WIDTH (or opts.minViewWidth) to whatever shows all of
// `bounds` at the current aspect ratio, but never more than opts.maxViewWidth (a phone: 350 m,
// quality.js ZOOM_LIMITS); the focus stays inside `focusBounds` (the bounding rectangle of the
// land), or inside `bounds` when that is not given; with opts.overhang its range also shrinks as the view widens, on all four
// sides (camera_math.js focusRange), so panning stops where the screen's edge is just past the field's. The limits are on viewWidth as set by
// panning, zooming and ?view=; the clearance below never changes it.
//
// Focus height and clearance (with opts.ground, camera_ground.js): from FOLLOW_NONE (130 m,
// the opening views) up, the focus height is opts.focusY (the island's mean land height) and
// the camera sits exactly where it always did. Closer in, the focus height eases over to the
// ground under the focus, averaged over half the view width, fully so from FOLLOW_FULL
// (60 m): the closest zoom shows 30 or 40 m of the ground you look at, on the 26 m Tableland as
// on the beach. Both depend only on where the camera is, not on time, so panning across a
// cliff edge moves the camera smoothly and a reload at the same ?view= looks the same.
// Then, whatever the focus height, the camera keeps clear of the terrain, the sea, a tank's
// height above the ground and the props' tops (tree crowns, rocks, the tower): it backs away
// from the focus along its own view axis until every one of those that could come into view
// within `clearance(d)` of it is at least that far below it. The screen centre stays on the
// focus, the picture just shows more; viewWidth (and so the zoom limits and ?view=) stays as
// it was, and the camera comes back down once it is over lower ground. clearance(d) is the
// near plane (0.2 of the distance) plus a margin: nothing the camera sees is ever cut by
// the near plane, let alone the camera inside it.

import * as THREE from 'three';
import { coveredRoom, focusBlend, focusRange, cameraClearance, clearanceDisc, nearPlane, solveDistance } from './camera_math.js';
import { viewAxes } from './view_yaw.js';

const VFOV = 30; // degrees
const TILT = 50 * Math.PI / 180; // downwards from horizontal
export const DEFAULT_VIEW_WIDTH = 130;
export const MIN_VIEW_WIDTH = 40;
export { FOLLOW_FULL, FOLLOW_NONE, NEAR_SHARE, CLEARANCE_MARGIN } from './camera_math.js';
const TAN_HALF_VFOV = Math.tan((VFOV / 2) * Math.PI / 180);
const SIN_T = Math.sin(TILT), COS_T = Math.cos(TILT);
const CLEARANCE_STEPS = 6; // rounds of backing away (each one can only move the camera further)

/**
 * @param {number} aspect width / height of the viewport
 * @param {{minX, minZ, maxX, maxZ}} bounds the area the overview shows in full
 * @param {{focusY?: number, focusBounds?: {minX, minZ, maxX, maxZ}, minViewWidth?: number,
 *   maxViewWidth?: number, overhang?: {side: number, ahead: number, behind: number}, yaw?: number, ground?: {height(x, z, r): number, ceiling(x, z, r): number, top: number}}} [opts]
 *   height of the focus plane at wide zoom (default 0), the rectangle the focus stays in
 *   (default bounds), the zoom limits in metres of view width (default MIN_VIEW_WIDTH and the
 *   width that shows all of bounds), how far past focusBounds
 *   the view may reach on each side (metres, on the screen's middle row and column; default: no limit), the yaw at the start (default 0), and the level's ground (camera_ground.js; without it the
 *   focus plane is always focusY and nothing keeps the camera clear of the ground)
 */
export function createCameraRig(aspect, bounds, opts = {}) {
  const baseY = opts.focusY ?? 0;
  const ground = opts.ground ?? null;
  const fb = opts.focusBounds ?? bounds;
  const minWidth = opts.minViewWidth > 0 ? opts.minViewWidth : MIN_VIEW_WIDTH;
  const overhang = opts.overhang ?? null;
  const widthCap = opts.maxViewWidth > 0 ? opts.maxViewWidth : Infinity;
  const camera = new THREE.PerspectiveCamera(VFOV, aspect, 1, 1000);
  let yaw = opts.yaw ?? 0;
  let axes = viewAxes(yaw); // forward (fx, fz) and screen right (rx, rz) on the ground
  camera.rotation.set(-TILT, yaw, 0, 'YXZ');
  let maxViewWidth = DEFAULT_VIEW_WIDTH;
  let capLifted = false; // liftWidthCap
  let focusY = baseY; // the focus height of the current placement
  let liftedDistance = 0; // the camera's real distance from the focus (at least viewDistance())

  /** How far ahead of and behind the focus the ground shows on the screen's middle column, with the camera at distance d. */
  function groundReach(d) {
    const up = d * SIN_T, back = d * COS_T, half = (VFOV / 2) * Math.PI / 180;
    return { ahead: up / Math.tan(TILT - half) - back, behind: back - up / Math.tan(TILT + half) };
  }
  /** The widest view at the current aspect and yaw. */
  function widest() {
    if (capLifted) return fitWidth();
    return Math.max(minWidth, Math.min(fitWidth(), widthCap));
  }
  /** Metres of view width per metre of distance at the current aspect. */
  const widthPerDistance = () => 2 * camera.aspect * TAN_HALF_VFOV;
  /** The focus height for a focus at (x, z) and a view width w. */
  function focusHeightAt(x, z, w) {
    const t = ground ? focusBlend(w) : 0;
    return t > 0 ? baseY + t * (ground.height(x, z, w / 2) - baseY) : baseY;
  }

  const rig = {
    camera,
    focus: { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 }, // the overview focus
    viewWidth: DEFAULT_VIEW_WIDTH,
    /** The share of the screen's width, from the left, that a card covers: 0 in a battle. */
    covered: 0,
    get maxViewWidth() { return maxViewWidth; },
    /** The way the camera looks, radians (view_yaw.js): camera.rotation.y. */
    get yaw() { return yaw; },
    /** The focus height of the current placement (after update()). */
    get focusY() { return focusY; },

    /** The camera's distance from the focus along the view axis (backed away for clearance if need be). */
    distance() {
      return Math.max(rig.viewDistance(), liftedDistance);
    },

    /** The distance viewWidth alone asks for, without the clearance. */
    viewDistance() {
      return rig.viewWidth / widthPerDistance();
    },

    setAspect(a) {
      camera.aspect = a;
      maxViewWidth = widest();
      rig.update();
    },

    /** Turns the view about its focus to `y` (view_yaw.js viewYaw); the focus and the width stay, within their limits. */
    setYaw(y) {
      yaw = y;
      axes = viewAxes(y);
      camera.rotation.set(-TILT, y, 0, 'YXZ');
      maxViewWidth = widest();
      rig.update();
    },

    /**
     * Lifts opts.maxViewWidth while `on`, so the whole of `bounds` fits: wider than a player may zoom. Only
     * tools/level_pictures.mjs uses it (the level's card picture); the game never lifts the limit. Off again, the
     * view is clamped back at the next update().
     */
    liftWidthCap(on) {
      if (capLifted === !!on) return;
      capLifted = !!on;
      maxViewWidth = widest();
    },

    panByPixels(dx, dy, viewportW, viewportH) {
      const mpp = rig.distance() * widthPerDistance() / viewportW; // metres per pixel at the focus
      const right = dx * mpp, down = (dy * mpp) / SIN_T; // screen height is foreshortened on the ground
      rig.focus.x -= axes.rx * right - axes.fx * down;
      rig.focus.z -= axes.rz * right - axes.fz * down;
      rig.update();
    },

    /**
     * Zooms by `factor` (above 1 zooms in) keeping groundPoint {x, y?, z} at the same
     * place on screen; around the focus when it is null. It starts from what is on screen:
     * while the camera is backed away for clearance that is more than viewWidth, so zooming
     * out widens the view at once. Zooming in where the clearance does not let the camera
     * come any closer does nothing (rather than sliding the view towards the point).
     */
    zoomAt(factor, groundPoint) {
      rig.update();
      const before = { x: rig.focus.x, z: rig.focus.z, w: rig.viewWidth, d: rig.distance() };
      const shown = before.d * widthPerDistance(); // the width on screen at the focus height
      const target = clamp(shown / factor, minWidth, maxViewWidth);
      const s = target / shown;
      if (s === 1) return;
      if (!groundPoint) {
        rig.viewWidth = target;
      } else {
        // Scaling the camera position about the point keeps that point where it is on
        // screen; then find the focus and width that put the camera there. The focus
        // height depends on both, so the distance along the view axis is solved for.
        const cam = camera.position;
        const p = { x: groundPoint.x, y: groundPoint.y ?? focusY, z: groundPoint.z };
        const c = { x: p.x + (cam.x - p.x) * s, y: p.y + (cam.y - p.y) * s, z: p.z + (cam.z - p.z) * s };
        const k = widthPerDistance();
        const d = ground
          ? solveDistance((dd) => focusHeightAt(c.x + axes.fx * (dd * COS_T), c.z + axes.fz * (dd * COS_T), dd * k) + dd * SIN_T - c.y, (c.y - Math.min(baseY, 0)) / SIN_T + 1)
          : (c.y - baseY) / SIN_T;
        rig.focus.x = c.x + axes.fx * (d * COS_T);
        rig.focus.z = c.z + axes.fz * (d * COS_T);
        rig.viewWidth = clamp(d * k, minWidth, maxViewWidth);
      }
      rig.update();
      if (s < 1 && rig.distance() >= before.d) { // blocked by the clearance: stay where it was
        rig.focus.x = before.x; rig.focus.z = before.z; rig.viewWidth = before.w;
        rig.update();
      }
    },

    /** Moves the camera off its place, `x` to the right and `y` up the screen in shares of the view's width, until the next update() (ground that shakes, hq_climax.js). */
    nudge(x, y) {
      const e = camera.matrixWorld.elements, r = x * rig.viewWidth, u = y * rig.viewWidth;
      camera.position.set(camera.position.x + e[0] * r + e[4] * u, camera.position.y + e[1] * r + e[5] * u, camera.position.z + e[2] * r + e[6] * u);
      camera.updateMatrixWorld();
    },

    /** World ray through a pixel of a viewport of w x h pixels. */
    screenRay(xPx, yPx, w, h) {
      camera.updateMatrixWorld();
      const ndc = new THREE.Vector3((xPx / w) * 2 - 1, 1 - (yPx / h) * 2, 0.5);
      const dir = ndc.unproject(camera).sub(camera.position).normalize();
      return { origin: camera.position.clone(), dir };
    },

    /** Where a pixel's ray meets the focus plane (at the current focus height), or null above the horizon. */
    focusPlanePoint(xPx, yPx, w, h) {
      const { origin, dir } = rig.screenRay(xPx, yPx, w, h);
      if (dir.y >= 0) return null;
      const t = (focusY - origin.y) / dir.y;
      return { x: origin.x + dir.x * t, y: focusY, z: origin.z + dir.z * t };
    },

    /**
     * Where the ground at (x, z) comes on the screen when the view is sent to `to` ({x, z, width}), within the limits: {u, v}, shares of its width and
     * height from the top left. The camera does not move, and the clearance is not counted.
     */
    landsAt(x, z, to) {
      const width = clamp(to.width, minWidth, maxViewWidth), f = within(to.x, to.z, width), d = width / widthPerDistance();
      const dx = x - f.x, dz = z - f.z, right = dx * axes.rx + dz * axes.rz, ahead = dx * axes.fx + dz * axes.fz;
      const up = ground ? ground.height(x, z, 0) - focusHeightAt(f.x, f.z, width) : 0, depth = d + ahead * COS_T - up * SIN_T;
      return { u: 0.5 + right / (depth * widthPerDistance()), v: 0.5 - (ahead * SIN_T + up * COS_T) / (depth * 2 * TAN_HALF_VFOV) };
    },

    /** Applies the limits and moves the camera. */
    update() {
      rig.viewWidth = clamp(rig.viewWidth, minWidth, maxViewWidth);
      const at = within(rig.focus.x, rig.focus.z, rig.viewWidth);
      rig.focus.x = at.x; rig.focus.z = at.z;
      focusY = focusHeightAt(rig.focus.x, rig.focus.z, rig.viewWidth);
      liftedDistance = clearDistance(rig.viewDistance());
      placeCamera(liftedDistance, focusY);
    },
  };

  /** The focus nearest to (x, z) that the limits allow for a view `width` metres across: {x, z}. */
  function within(x, z, width) {
    let xs = [fb.minX, fb.maxX], zs = [fb.minZ, fb.maxZ];
    const d = width / widthPerDistance(), reached = groundReach(d);
    if (overhang) {
      const half = width / 2 - overhang.side, ahead = reached.ahead - overhang.ahead, behind = reached.behind - overhang.behind;
      // Towards the lower and the higher end of each axis: half the width across the screen, the reach along the view.
      const reach = (f) => (Math.abs(f) < 0.5 ? [half, half] : f > 0 ? [behind, ahead] : [ahead, behind]);
      xs = focusRange(...xs, ...reach(axes.fx));
      zs = focusRange(...zs, ...reach(axes.fz));
    }
    if (rig.covered > 0) {
      const room = coveredRoom(rig.covered, width, 1 - (reached.behind * COS_T) / d, 1 + (reached.ahead * COS_T) / d);
      const wider = ([from, to], lo, hi, r) => (Math.abs(r) < 0.5 ? [from, to] : r > 0 ? [Math.min(from, lo + room), to] : [from, Math.max(to, hi - room)]);
      xs = wider(xs, fb.minX, fb.maxX, axes.rx);
      zs = wider(zs, fb.minZ, fb.maxZ, axes.rz);
    }
    return { x: clamp(x, ...xs), z: clamp(z, ...zs) };
  }

  /**
   * The distance along the view axis at which the camera keeps clear (see the header): at
   * least d. Each round checks the ground around where the camera would be and backs away
   * as far as that asks; further back, the next round checks again around the new place.
   */
  function clearDistance(d) {
    if (!ground) return d;
    const disc = clearanceDisc(camera.aspect, TAN_HALF_VFOV, SIN_T, COS_T);
    let dist = d;
    for (let i = 0; i < CLEARANCE_STEPS; i++) {
      const c = cameraClearance(dist);
      if (focusY + dist * SIN_T - c >= ground.top) break; // above everything on the level (any wide view)
      const back = dist * COS_T, ahead = disc.ahead * c; // the camera behind the focus, the disc ahead of the camera
      const top = ground.ceiling(rig.focus.x - axes.fx * back + axes.fx * ahead, rig.focus.z - axes.fz * back + axes.fz * ahead, disc.radius * c);
      if (focusY + dist * SIN_T - c >= top) break;
      // Back away to where top + clearance(dist) <= focusY + dist * SIN_T (clearance grows with dist).
      dist = Math.max(dist, requiredDistance(top));
    }
    return dist;
  }

  /** The smallest distance whose camera height clears `top` by cameraClearance of that distance. */
  function requiredDistance(top) {
    // Clearance grows by NEAR_SHARE per metre of distance, height by SIN_T: the difference only grows.
    return solveDistance((dd) => focusY + dd * SIN_T - cameraClearance(dd) - top, 1e5);
  }

  function placeCamera(d, y) {
    camera.position.set(rig.focus.x - axes.fx * (d * COS_T), y + d * SIN_T, rig.focus.z - axes.fz * (d * COS_T));
    camera.near = nearPlane(d);
    camera.far = d * 8 + 500;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  /** Smallest width that shows all four corners of bounds with the focus at their centre (on the plane at focusY). */
  function fitWidth() {
    const saved = { x: rig.focus.x, z: rig.focus.z, w: rig.viewWidth };
    const corners = [
      [bounds.minX, bounds.minZ], [bounds.maxX, bounds.minZ],
      [bounds.minX, bounds.maxZ], [bounds.maxX, bounds.maxZ],
    ].map(([x, z]) => new THREE.Vector3(x, baseY, z));
    const fits = (w) => {
      rig.focus.x = (bounds.minX + bounds.maxX) / 2;
      rig.focus.z = (bounds.minZ + bounds.maxZ) / 2;
      rig.viewWidth = w;
      placeCamera(rig.viewDistance(), baseY);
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

  maxViewWidth = widest();
  rig.update();
  return rig;
}

/** Clamps v to lo..hi; NaN gives lo, so a bad input can never lock the camera. */
function clamp(v, lo, hi) {
  return v > lo ? (v > hi ? hi : v) : lo;
}
