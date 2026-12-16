// World points on the screen, for the unit marks, taps and the selection box (main.js).

import * as THREE from 'three';

const _p = new THREE.Vector3();

/** projectToScreen without allocating: writes {x, y, onScreen} of world point `p` into `out`; false behind the camera. */
export function projectInto(camera, p, size, out) {
  _p.set(p.x, p.y, p.z).project(camera);
  if (_p.z > 1 || _p.z < -1) return false;
  out.x = ((_p.x + 1) / 2) * size.width;
  out.y = ((1 - _p.y) / 2) * size.height;
  out.onScreen = out.x >= 0 && out.x <= size.width && out.y >= 0 && out.y <= size.height;
  return true;
}

/**
 * A world point {x, y, z} on a w x h viewport (CSS px): {x, y, r, onScreen}, or null behind the
 * camera. `radius` (metres, optional): r is how many px that is at the point, measured
 * sideways on screen (along the camera's right, whichever way it looks), else 0.
 */
export function projectToScreen(camera, p, size, radius = 0) {
  _p.set(p.x, p.y, p.z).project(camera);
  if (_p.z > 1 || _p.z < -1) return null;
  const x = ((_p.x + 1) / 2) * size.width, y = ((1 - _p.y) / 2) * size.height;
  let r = 0;
  if (radius > 0) {
    const e = camera.matrixWorld.elements; // its first column is the camera's right, level with the ground
    _p.set(p.x + radius * e[0], p.y + radius * e[1], p.z + radius * e[2]).project(camera);
    r = Math.hypot(((_p.x + 1) / 2) * size.width - x, ((1 - _p.y) / 2) * size.height - y);
  }
  return { x, y, r, onScreen: x >= 0 && x <= size.width && y >= 0 && y <= size.height };
}
