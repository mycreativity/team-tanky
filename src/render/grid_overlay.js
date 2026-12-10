// The debug grid overlay (?grid, or the "grid" toggle of the debug panel): a honeycomb draped
// on the ground and the places a vehicle cannot go. A design and checking aid, never part of
// the look. It lives in the terrain's fragment shader (terrain_view.js), so the lines follow
// every slope and cliff by construction: the hex is found from the world x and z of each pixel.
//
//  - lines: HEX_FLAT metres across the flats (src/world/hexgrid.js; the GLSL below repeats
//    worldToHex), a constant LINE_PX wide on screen (fwidth), coloured by the hex's blocked
//    share: green fully open, amber partly blocked, red mostly blocked (SHARE_BLOCKED). They fade
//    out when a hex is under FADE_PX pixels across, so the overview does not turn into moire; then
//    the hexes that are not open keep a stronger fill, so the overview still shows the no-go areas.
//  - red tint: every 2 m nav cell a tank cannot enter (buildNavGrid + applyObstacles: deep water,
//    slopes over MAX_SLOPE_TAN, rock, trees and rock formations), from a texture of the nav
//    grid, sampled without smoothing so the cells show as they are. Mud is a faint orange.
//  - water: the sea is drawn over the ground (water_view.js) and is no-go by definition.
//    Shallows are translucent, so the red of the ground below shows through there; the deep
//    sea hides the ground and with it the overlay. Water_view is not touched.
//
// Placement mode (story 09, setPlacement): the same honeycomb, only over the hexes of a building's placement area,
// filled green where it fits and red where not, from a small per-hex texture the page fills from canPlace; behind its
// own define (TERRAIN_PLACE), so it costs nothing when off either.
//
// Aim mode (story 01, owner 10 December 2026; setAim): while a Scorpion aims, the same honeycomb lights the hexes it may fire at
// (the side sees them right now and they lie beyond its minimum range: ui/aim.js createAimHexes, a per-hex texture over the whole
// island the page refills a few times a second), a quiet fill in the placement green with thin edges; the other hexes stay as they
// are (the fog already darkens what is not seen). Behind its own define (TERRAIN_AIM).
//
// Costs nothing when off: the GLSL is behind a define (TERRAIN_GRID), so the ground shader is
// the same one as without this file. Turning it on recompiles the ground shader once and builds
// the nav grid and its textures on first use.

import * as THREE from 'three';
import { buildNavGrid } from '../world/navgrid.js';
import { HEX_FLAT, hexSize, hexShares, navMask } from '../world/hexgrid.js';

const LINE_PX = 1.6; // line width on screen
const PLACE_LINE_PX = 1.0; // placement edges, thinner than the debug grid's
const PLACE_NEAR = 12, PLACE_FADE = 50; // metres from the ghost: full strength inside the first, the far strength from the second
const PLACE_FAR = 0.35, PLACE_IDLE = 0.6; // strength far from the ghost; with no ghost yet
const AIM_RGB = 'vec3(0.3, 0.9, 0.38)'; // the placement green (#11 kit): fits / targetable
const AIM_FILL = 0.16, AIM_LINE = 0.4; // aim mode: fill and edge strength of a lit hex (quiet: the ground stays readable)
const FADE_PX = [4, 12]; // a hex narrower than the first on screen has no lines; fully drawn from the second

export const GRID_PARS = /* glsl */ `
#ifdef TERRAIN_GRID
uniform sampler2D uNavMask, uHexShare;
uniform vec4 uNavGrid;   // minX, minZ, cell, 0
uniform vec2 uNavSize;   // cells along x and z
uniform vec4 uHexTable;  // q0, r0, nq, nr
#endif
#ifdef TERRAIN_PLACE
uniform sampler2D uPlaceHex; // per hex: r 255 fits, g 255 does not, a 255 in the placement area
uniform vec4 uPlaceTable;    // q0, r0, nq, nr
uniform vec3 uPlaceFocus;    // the ghost's x, z and 1 (0: no ghost yet: an even, faint overlay)
#endif
#ifdef TERRAIN_AIM
uniform sampler2D uAimHex;   // per hex: a 255 targetable
uniform vec4 uAimTable;      // q0, r0, nq, nr
#endif
#if defined(TERRAIN_GRID) || defined(TERRAIN_PLACE) || defined(TERRAIN_AIM)
uniform vec2 uHexDim;    // metres across the flats, circumradius

// the same as worldToHex in src/world/hexgrid.js
vec2 gridHex(vec2 xz) {
  vec2 f = vec2((0.57735027 * xz.x - xz.y / 3.0) / uHexDim.y, (2.0 / 3.0 * xz.y) / uHexDim.y);
  vec3 c = vec3(f.x, f.y, -f.x - f.y);
  vec3 r = floor(c + 0.5);
  vec3 d = abs(r - c);
  if (d.x > d.y && d.x > d.z) r.x = -r.y - r.z;
  else if (d.y > d.z) r.y = -r.x - r.z;
  return r.xy;
}
vec2 gridHexCenter(vec2 qr) {
  return uHexDim.y * vec2(1.7320508 * qr.x + 0.8660254 * qr.y, 1.5 * qr.y);
}
#endif
`;

// Runs just before the colour is written (lit colour in outgoingLight, linear).
export const GRID_MAIN = /* glsl */ `
#ifdef TERRAIN_AIM
{
  // aim mode (story 01): the hexes a Scorpion may fire at, lit; the rest untouched
  vec2 axz = vTerrain.xz;
  vec2 aqr = gridHex(axz);
  vec2 auv = (aqr - uAimTable.xy + 0.5) / uAimTable.zw;
  if (all(greaterThanEqual(auv, vec2(0.0))) && all(lessThanEqual(auv, vec2(1.0))) && texture2D(uAimHex, auv).a > 0.5) {
    vec2 ap = axz - gridHexCenter(aqr);
    vec3 apr = vec3(abs(ap.x), abs(dot(ap, vec2(0.5, 0.8660254))), abs(dot(ap, vec2(-0.5, 0.8660254))));
    float aedge = uHexDim.x * 0.5 - max(apr.x, max(apr.y, apr.z));
    float aline = 1.0 - smoothstep(0.0, max(length(fwidth(axz)) * ${PLACE_LINE_PX.toFixed(1)}, 0.1), aedge);
    outgoingLight = mix(outgoingLight, ${AIM_RGB}, ${AIM_FILL.toFixed(2)});
    outgoingLight = mix(outgoingLight, mix(${AIM_RGB}, vec3(1.0), 0.25), ${AIM_LINE.toFixed(2)} * aline);
  }
}
#endif
#ifdef TERRAIN_PLACE
{
  // placement mode (story 09): the hexes of the area, green where the building fits, red where not, with their edges
  vec2 pxz = vTerrain.xz;
  vec2 pqr = gridHex(pxz);
  vec2 puv = (pqr - uPlaceTable.xy + 0.5) / uPlaceTable.zw;
  if (all(greaterThanEqual(puv, vec2(0.0))) && all(lessThanEqual(puv, vec2(1.0)))) {
    vec4 ph = texture2D(uPlaceHex, puv);
    if (ph.a > 0.5) {
      vec3 pc = ph.r > 0.5 ? vec3(0.3, 0.9, 0.38) : vec3(0.95, 0.25, 0.18);
      vec2 pp = pxz - gridHexCenter(pqr);
      vec3 ppr = vec3(abs(pp.x), abs(dot(pp, vec2(0.5, 0.8660254))), abs(dot(pp, vec2(-0.5, 0.8660254))));
      float pedge = uHexDim.x * 0.5 - max(ppr.x, max(ppr.y, ppr.z));
      float pline = 1.0 - smoothstep(0.0, max(length(fwidth(pxz)) * ${PLACE_LINE_PX.toFixed(1)}, 0.1), pedge);
      // full strength near the ghost, fading with the distance to it (t69); without a ghost an even, faint overlay
      float pk = uPlaceFocus.z > 0.5 ? mix(${PLACE_FAR.toFixed(2)}, 1.0, 1.0 - smoothstep(${PLACE_NEAR.toFixed(0)}.0, ${PLACE_FADE.toFixed(0)}.0, distance(pxz, uPlaceFocus.xy))) : ${PLACE_IDLE.toFixed(2)};
      outgoingLight = mix(outgoingLight, pc, (ph.r > 0.5 ? 0.2 : 0.16) * pk);
      outgoingLight = mix(outgoingLight, mix(pc, vec3(1.0), 0.25), 0.5 * pk * pline);
    }
  }
}
#endif
#ifdef TERRAIN_GRID
{
  vec2 gxz = vTerrain.xz;
  vec3 gcol = outgoingLight;
  // the exact 2 m cells
  vec2 nuv = ((gxz - uNavGrid.xy) / uNavGrid.z + 0.5) / uNavSize;
  if (all(greaterThanEqual(nuv, vec2(0.0))) && all(lessThanEqual(nuv, vec2(1.0)))) {
    vec4 nm = texture2D(uNavMask, nuv);
    gcol = mix(gcol, vec3(0.85, 0.4, 0.08), 0.28 * nm.g);
    gcol = mix(gcol, vec3(1.0, 0.1, 0.06), 0.4 * nm.r);
  }
  // the honeycomb
  vec2 qr = gridHex(gxz);
  vec4 hs = texture2D(uHexShare, (qr - uHexTable.xy + 0.5) / uHexTable.zw);
  float metresPerPx = max(length(fwidth(gxz)), 1e-5);
  float fade = smoothstep(${FADE_PX[0].toFixed(1)}, ${FADE_PX[1].toFixed(1)}, uHexDim.x / metresPerPx);
  if (hs.a > 0.5) {
    vec3 cls = hs.r < 0.002 ? vec3(0.3, 0.95, 0.4) : (hs.r >= 0.498 ? vec3(1.0, 0.2, 0.15) : vec3(1.0, 0.7, 0.1));
    vec2 p = gxz - gridHexCenter(qr);
    // distance to the nearest edge, and its width in pixels from the screen derivatives of the world
    // position along that edge's normal (fwidth of the distance itself fails where the hex changes)
    vec3 pr = vec3(abs(p.x), abs(dot(p, vec2(0.5, 0.8660254))), abs(dot(p, vec2(-0.5, 0.8660254))));
    vec2 en = pr.x >= pr.y && pr.x >= pr.z ? vec2(1.0, 0.0) : (pr.y >= pr.z ? vec2(0.5, 0.8660254) : vec2(-0.5, 0.8660254));
    float edge = uHexDim.x * 0.5 - max(pr.x, max(pr.y, pr.z));
    float px = edge / max(abs(dot(dFdx(gxz), en)) + abs(dot(dFdy(gxz), en)), 1e-5);
    float line = clamp(${(LINE_PX * 0.5).toFixed(2)} - px + 0.5, 0.0, 1.0) * fade;
    // zoomed out the lines are gone, but hexes that are not open keep a stronger fill
    gcol = mix(gcol, cls, 0.12 * fade + (hs.r < 0.002 ? 0.0 : 0.2 * (1.0 - fade)));
    gcol = mix(gcol, mix(cls, vec3(1.0), 0.2), 0.9 * line);
  }
  outgoingLight = gcol;
}
#endif
`;

function texture(data, w, h, filter) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = filter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/**
 * The uniforms the overlay's GLSL reads, with 1 x 1 stand-ins until prepare() is called.
 * prepare() builds the nav grid of the level and the textures (once); dispose() frees them.
 */
export function createGridOverlay(level) {
  const blank = texture(new Uint8Array(4), 1, 1, THREE.NearestFilter);
  const uniforms = {
    uNavMask: { value: blank },
    uHexShare: { value: blank },
    uNavGrid: { value: new THREE.Vector4(0, 0, 1, 0) },
    uNavSize: { value: new THREE.Vector2(1, 1) },
    uHexTable: { value: new THREE.Vector4(0, 0, 1, 1) },
    uHexDim: { value: new THREE.Vector2(HEX_FLAT, hexSize(HEX_FLAT)) },
    uPlaceHex: { value: blank },
    uPlaceTable: { value: new THREE.Vector4(0, 0, 1, 1) },
    uPlaceFocus: { value: new THREE.Vector3(0, 0, 0) },
    uAimHex: { value: blank },
    uAimTable: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  let place = null; // the placement texture
  let aim = null, aimBytes = null; // the aim texture and the table bytes it shows (ui/aim.js createAimHexes)
  let made = null;

  function build() {
    const nav = buildNavGrid(level);
    const shares = hexShares(nav, HEX_FLAT);
    const bytes = new Uint8Array(shares.nq * shares.nr * 4);
    for (let k = 0; k < shares.count.length; k++) {
      bytes[k * 4] = Math.round(shares.blocked[k] * 255);
      bytes[k * 4 + 3] = shares.count[k] ? 255 : 0;
    }
    made = {
      mask: texture(navMask(nav), nav.nx, nav.nz, THREE.NearestFilter),
      share: texture(bytes, shares.nq, shares.nr, THREE.NearestFilter),
    };
    uniforms.uNavMask.value = made.mask;
    uniforms.uHexShare.value = made.share;
    uniforms.uNavGrid.value.set(nav.minX, nav.minZ, nav.cell, 0);
    uniforms.uNavSize.value.set(nav.nx, nav.nz);
    uniforms.uHexTable.value.set(shares.q0, shares.r0, shares.nq, shares.nr);
  }

  return {
    uniforms,
    prepare() { if (!made) build(); },
    /**
     * The placement hexes [{q, r, ok}] (story 09) into a small per-hex texture; null or [] frees it. The caller
     * switches the TERRAIN_PLACE define (terrain_view.js setPlacement).
     */
    setPlacement(list) {
      if (place) { place.dispose(); place = null; uniforms.uPlaceHex.value = blank; }
      if (!list?.length) return;
      let q0 = Infinity, q1 = -Infinity, r0 = Infinity, r1 = -Infinity;
      for (const h of list) { q0 = Math.min(q0, h.q); q1 = Math.max(q1, h.q); r0 = Math.min(r0, h.r); r1 = Math.max(r1, h.r); }
      const nq = q1 - q0 + 1, nr = r1 - r0 + 1, bytes = new Uint8Array(nq * nr * 4);
      for (const h of list) { const k = ((h.r - r0) * nq + (h.q - q0)) * 4; bytes[k] = h.ok ? 255 : 0; bytes[k + 1] = h.ok ? 0 : 255; bytes[k + 3] = 255; }
      place = texture(bytes, nq, nr, THREE.NearestFilter);
      uniforms.uPlaceHex.value = place;
      uniforms.uPlaceTable.value.set(q0, r0, nq, nr);
    },
    /**
     * Aim mode (story 01): `table` {q0, r0, nq, nr, bytes} (ui/aim.js createAimHexes, alpha 255 lit) is shown; the texture wraps
     * its bytes and is made once per table; null hides it. refreshAim() after the table was refilled. The caller switches TERRAIN_AIM.
     */
    setAim(table) {
      if (!table) { uniforms.uAimHex.value = blank; return; }
      if (aimBytes !== table.bytes) {
        aim?.dispose();
        aim = texture(table.bytes, table.nq, table.nr, THREE.NearestFilter);
        aimBytes = table.bytes;
      }
      uniforms.uAimHex.value = aim;
      uniforms.uAimTable.value.set(table.q0, table.r0, table.nq, table.nr);
    },
    refreshAim() { if (aim) aim.needsUpdate = true; },
    /** The ghost's ground point the overlay is strongest at; null (no ghost) gives an even faint overlay. */
    setPlacementFocus(x, z) { uniforms.uPlaceFocus.value.set(x ?? 0, z ?? 0, x === null || x === undefined ? 0 : 1); },
    /** After a lost WebGL context: the textures are made again from the nav data. */
    rebuild() { if (made) { made.mask.dispose(); made.share.dispose(); made = null; build(); } },
  };
}
