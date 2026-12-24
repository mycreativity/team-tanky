// The Dragonfly trial's stand-in look (issue #265): no Blender model, no LOD; a few boxes made here. The sandbox draws it (main.js createSandbox),
// tank_view.js never sees a flying unit.
//   - A helicopter: one merged mesh of boxes in vertex colours (body in the side's tone with an accent stripe, dark glass, tail boom, fin,
//     skids, rocket pods), a rotor (a see-through disc and two blades, spinning while it is in the air or its fuel is not empty), and a
//     soft dark blob on the ground right under it: the shadow that shows where it hangs (smaller and lighter the higher it flies). Pose
//     between the sim's previous and current step by `alpha`; the nose dips with its speed. A ring under the blob while it is selected.
//     3 draw calls a helicopter (4 selected): about what a tank costs (hull, turret, blob).
//   - An Airbase: the sim's box (structure_view.js) is the pad; here a white landing ring on it, a fuel tank and a small control tower on its
//     back strip, and four lamps at the pad's corners, green while it has power, red without.
// Each update rebuilds nothing but the transforms: the meshes are made once per unit or Airbase id and dropped when it goes.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sampleHeight } from '../world/level.js';
import { RULES } from '../sim/rules.js';
import { SELECT_COLOR, colourOf } from '../ui/sides.js';
import { PAD_U, padOf } from '../sim/air.js';

const BODY = ['#56705e', '#8c5d43']; // the side's tone: west green-grey, east rust
const ROTOR_R = 5.5, ROTOR_Y = 2.7; // metres: the rotor's radius and height over the skids
const SPIN = 22; // rad/s
const PITCH = 0.18; // rad the nose dips at full speed
const LENGTH = 10; // metres nose to tail: the tap radius (lengthOf)

/** A box geometry `w` along x (the nose), `h` up, `d` across, its centre at (x, y, z), in colour `c`. */
function box(w, h, d, x, y, z, c) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  const col = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[3 * i] = col.r; a[3 * i + 1] = col.g; a[3 * i + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** The helicopter's body for `side` with its stripe in `accent`: nose along +x, skids at y 0. */
function bodyGeometry(side, accent) {
  const tone = BODY[side] ?? BODY[0], dark = '#1d2326', metal = '#3a3d3f';
  return mergeGeometries([
    box(4.4, 1.9, 2.1, 0.2, 1.35, 0, tone), // cabin
    box(1.4, 1.2, 1.9, 2.6, 1.55, 0, dark), // the glass of the nose
    box(4.6, 0.55, 0.55, -4.2, 1.75, 0, tone), // tail boom
    box(0.9, 1.6, 0.18, -6.4, 2.45, 0, tone), // fin
    box(1.0, 0.18, 1.8, -6.3, 1.85, 0, tone), // tail plane
    box(4.42, 0.32, 2.12, 0.2, 1.9, 0, accent), // its player's stripe
    box(0.9, 0.6, 0.9, -0.4, 2.45, 0, metal), // the rotor mast's housing
    box(4.2, 0.12, 0.14, 0.2, 0.06, 0.95, metal), box(4.2, 0.12, 0.14, 0.2, 0.06, -0.95, metal), // skids
    box(0.14, 0.55, 0.14, 1.2, 0.35, 0.95, metal), box(0.14, 0.55, 0.14, -0.8, 0.35, 0.95, metal), box(0.14, 0.55, 0.14, 1.2, 0.35, -0.95, metal), box(0.14, 0.55, 0.14, -0.8, 0.35, -0.95, metal),
    box(1.6, 0.4, 0.4, 0.6, 0.9, 1.45, metal), box(1.6, 0.4, 0.4, 0.6, 0.9, -1.45, metal), // rocket pods
    box(0.12, 0.12, 2.6, 0.6, 1.1, 0, metal), // the pods' pylon
  ]);
}

/** The rotor: a see-through disc and two crossed blades, about y 0. */
function rotorParts() {
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(ROTOR_R, ROTOR_R, 0.04, 32), new THREE.MeshBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0.22, depthWrite: false }));
  const blades = new THREE.Mesh(mergeGeometries([box(2 * ROTOR_R, 0.08, 0.35, 0, 0, 0, '#222222'), box(0.35, 0.08, 2 * ROTOR_R, 0, 0, 0, '#222222')]), new THREE.MeshLambertMaterial({ vertexColors: true }));
  const g = new THREE.Group();
  g.add(disc, blades);
  return g;
}

const blobTexture = (() => {
  let tex = null;
  return () => {
    if (tex) return tex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d'), grad = x.createRadialGradient(32, 32, 4, 32, 32, 31);
    grad.addColorStop(0, 'rgba(0,0,0,0.85)'); grad.addColorStop(0.6, 'rgba(0,0,0,0.55)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = grad; x.fillRect(0, 0, 64, 64);
    tex = new THREE.CanvasTexture(c);
    return tex;
  };
})();

/**
 * @param {object} stage the stage (scene, renderer)
 * @param {object} level the level (heights)
 * @returns {{group: THREE.Group, update(units, alpha, dt, selected, airbases, match), centreOf(id), lengthOf(id), animating: boolean}}
 */
export function createAirView(stage, level) {
  const group = new THREE.Group();
  group.name = 'air';
  const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const ringMat = new THREE.MeshBasicMaterial({ color: SELECT_COLOR, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
  const bodies = new Map(); // side and stripe -> geometry: baked colours, so one for each that is met
  const bodyOf = (side) => {
    const { hex } = colourOf(side), key = `${side} ${hex}`;
    if (!bodies.has(key)) bodies.set(key, bodyGeometry(side, hex));
    return bodies.get(key);
  };
  const items = new Map(); // unit id -> {root, tilt, rotor, blob, ring, pos}
  const bases = new Map(); // airbase id -> {root, lamps}
  let animating = false;

  function make(u) {
    const root = new THREE.Group(), tilt = new THREE.Group(), body = new THREE.Mesh(bodyOf(u.side), bodyMat);
    body.castShadow = false;
    const rotor = rotorParts();
    rotor.position.set(-0.4, ROTOR_Y, 0);
    tilt.add(body, rotor);
    root.add(tilt);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), blobMat.clone());
    const ring = new THREE.Mesh(new THREE.RingGeometry(4.6, 5.2, 40).rotateX(-Math.PI / 2), ringMat);
    ring.visible = false;
    group.add(root, blob, ring);
    const it = { root, tilt, body, rotor, blob, ring, pos: { x: u.x, y: 0, z: u.z }, spin: 0 };
    items.set(u.id, it);
    return it;
  }

  function makeBase(s) {
    const root = new THREE.Group();
    const geo = mergeGeometries([
      box(2.2, 2.0, 2.0, -5, 1.0, 2.8, '#8f9488'), box(2.4, 0.9, 2.2, -5, 2.45, 2.8, '#2a3236'), box(2.5, 0.15, 2.4, -5, 2.95, 2.8, '#6b6f66'), // tower: base, glass, roof
      box(0.12, 1.4, 0.12, -5, 3.7, 2.8, '#3a3d3f'), // its mast
    ]);
    const tower = new THREE.Mesh(geo, bodyMat);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 3.6, 16).rotateX(Math.PI / 2).translate(-5, 1.25, -2.6), new THREE.MeshLambertMaterial({ color: 0xb9b28f }));
    const pad = new THREE.Mesh(new THREE.RingGeometry(3.9, 4.4, 40).rotateX(-Math.PI / 2).translate(PAD_U, 0.03, 0), new THREE.MeshBasicMaterial({ color: 0xe8e6dc }));
    const bar = (w, d, x, z) => new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0.03, z), pad.material);
    const lamps = [];
    for (const [x, z] of [[PAD_U + 4.6, 4.6], [PAD_U + 4.6, -4.6], [PAD_U - 4.6, 4.6], [PAD_U - 4.6, -4.6]]) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6).translate(x, 0.3, z), new THREE.MeshBasicMaterial({ color: 0x46d36b }));
      lamps.push(l);
    }
    root.add(tower, tank, pad, bar(0.5, 3.2, PAD_U - 1, 0), bar(0.5, 3.2, PAD_U + 1, 0), bar(2, 0.5, PAD_U, 0), ...lamps); // the ring with an H
    group.add(root);
    const it = { root, lamps, powered: null };
    bases.set(s.id, it);
    return it;
  }

  const seen = new Set();
  return {
    group,
    get animating() { return animating; },
    /**
     * Draws the flying `units` (live, kinds.js `air`) at `alpha` of a step past the previous one, `dt` seconds since the last frame,
     * `selected(id)` true for a selected one; `airbases` the Airbases the page knows of (structures), `match` for their pads.
     */
    update(units, alpha, dt, selected, airbases, match) {
      seen.clear();
      animating = false;
      for (const u of units) {
        if (!(u.hp > 0)) continue;
        seen.add(u.id);
        const it = items.get(u.id) ?? make(u);
        const x = u.prevX + (u.x - u.prevX) * alpha, z = u.prevZ + (u.z - u.prevZ) * alpha;
        const ground = sampleHeight(level, x, z);
        const y = (u.prevY ?? u.y ?? ground) + ((u.y ?? ground) - (u.prevY ?? u.y ?? ground)) * alpha;
        const dh = Math.atan2(Math.sin(u.heading - u.prevHeading), Math.cos(u.heading - u.prevHeading)), h = u.prevHeading + dh * alpha;
        it.pos.x = x; it.pos.y = y; it.pos.z = z;
        it.root.position.set(x, y, z);
        it.root.rotation.y = -h;
        it.body.geometry = bodyOf(u.side);
        it.tilt.rotation.z = -PITCH * Math.min(1, Math.abs(u.speed ?? 0) / RULES[u.kind].flySpeed);
        const flying = u.mode === 'air';
        if (flying) { it.spin += SPIN * dt; animating = true; } else if (it.spin % (Math.PI / 2) > 0.01) { it.spin += Math.min(SPIN * dt * 0.3, Math.PI / 2 - (it.spin % (Math.PI / 2))); animating = true; }
        it.rotor.rotation.y = it.spin;
        it.rotor.children[0].visible = flying; // the blur disc only while it turns fast
        const lift = Math.max(0, y - ground), size = 6 - Math.min(2.5, lift * 0.12);
        it.blob.position.set(x, ground + 0.15, z);
        it.blob.scale.set(size * 1.4, 1, size);
        it.blob.rotation.y = -h;
        it.blob.material.opacity = Math.max(0.35, 0.8 - lift * 0.02);
        it.ring.visible = selected(u.id);
        it.ring.position.set(x, ground + 0.2, z);
      }
      for (const [id, it] of items) if (!seen.has(id)) { group.remove(it.root, it.blob, it.ring); it.blob.geometry.dispose(); it.ring.geometry.dispose(); items.delete(id); }
      seen.clear();
      for (const s of airbases) {
        if (s.kind !== 'airbase' || s.ruin || !(s.built >= 1)) continue;
        seen.add(s.id);
        const it = bases.get(s.id) ?? makeBase(s);
        const p = padOf(match, s);
        it.root.position.set(s.x, p.y, s.z);
        it.root.rotation.y = -s.heading;
        const on = s.powered !== false;
        if (on !== it.powered) { it.powered = on; for (const l of it.lamps) l.material.color.set(on ? 0x46d36b : 0xe5392b); }
      }
      for (const [id, it] of bases) if (!seen.has(id)) { group.remove(it.root); bases.delete(id); }
    },
    /** The drawn foot (skids) of flying unit `id` {x, y, z}, or null when it is not one of these. */
    centreOf(id) { return items.get(id)?.pos ?? null; },
    lengthOf(id) { return items.has(id) ? LENGTH : null; },
    reset() { for (const [, it] of items) group.remove(it.root, it.blob, it.ring); items.clear(); for (const [, it] of bases) group.remove(it.root); bases.clear(); },
  };
}
