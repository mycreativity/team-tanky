// Placed buildings on the page (story 09): the structures this side knows of, the placement ghost and the selection
// outline (the placement hexes are drawn by the ground: grid_overlay.js placement mode, terrain_view.js setPlacement).
// Driven by plain data each frame (online_game.js). No building models yet (stories 06 and 05 bring them): a building
// is a box of its footprint and height in its side's paint; a kind with a model later swaps the box's geometry.
//   - Construction: a clip plane rises from the floor to the roof with `built` (the box is cut off above it, its
//     shadow too), a scaffold of thin poles (generated here) stands round the footprint and a little dust rises at
//     its foot until it is done. While it is built it is a mover (stage.addMover: the cached sun map is not redrawn
//     every frame); at `finished` it becomes a static caster and the cached map is drawn again, once, and again once
//     at `destroyed`.
//   - Ruin: the paint darkened (x RUIN_DARK), sunk RUIN_SINK and tilted RUIN_TILT, with a few rubble props
//     (assets/models/rubble_a, rubble_b) round it; the soot mark is the soot map's.
//   - LOD at LOD_DISTANCE (300 m), as the props and the bases: beyond it only the box (no scaffold, dust or rubble).
//   - Ghost: the same box in the side colour, see-through (GHOST_OPACITY), unlit; its footprint outline on the ground
//     (green, red while refused).
//   - Selected: the footprint outline in white.
// Damage smoke comes from the combat view (health_bars.js smokePoints: 2 or 3 roof points per damaged building).

import * as THREE from 'three';
import { baseGroundRange, sampleHeight } from '../world/level.js';
import { LOD_DISTANCE } from './props_layout.js';
import { loadKitModel } from './props_view.js';
import { SIDES } from '../ui/sides.js';

export const GHOST_OPACITY = 0.5;
const RUIN_DARK = 0.25, RUIN_SINK = 0.3, RUIN_TILT = (3 * Math.PI) / 180;
const OUTLINE_LIFT = 0.25;
const POLE = 0.12, POLE_GAP = 3; // metres: scaffold pole thickness, and the most between two poles along a side
const DUST = 14, DUST_RISE = 2.5, DUST_TIME = 1.6; // dust particles per site, metres they rise, seconds they live
const RUBBLE = 5; // rubble props round a ruin
const GREEN = new THREE.Color('#5fd36a'), RED = new THREE.Color('#e0503c'), WHITE = new THREE.Color('#ffffff');

/** The four corners {x, z} of footprint `f` ({x, z, heading, length, width}), grown by `grow` metres. */
function corners(f, grow = 0) {
  const c = Math.cos(f.heading), s = Math.sin(f.heading), hu = f.length / 2 + grow, hv = f.width / 2 + grow;
  return [[hu, hv], [hu, -hv], [-hu, -hv], [-hu, hv]].map(([u, v]) => ({ x: f.x + u * c - v * s, z: f.z + u * s + v * c }));
}

/** A scaffold for a footprint `length` x `width`, `height` high, in the building's frame (x along the heading): poles and two rails. */
function scaffoldGeometry(length, width, height) {
  const parts = [], hu = length / 2 + 0.5, hv = width / 2 + 0.5;
  const pole = (x, z) => parts.push(new THREE.BoxGeometry(POLE, height, POLE).translate(x, height / 2, z));
  const rail = (y, along, x, z, len) => parts.push((along ? new THREE.BoxGeometry(len, POLE, POLE) : new THREE.BoxGeometry(POLE, POLE, len)).translate(x, y, z));
  const nu = Math.max(1, Math.ceil((2 * hu) / POLE_GAP)), nv = Math.max(1, Math.ceil((2 * hv) / POLE_GAP));
  for (let i = 0; i <= nu; i++) { const x = -hu + (2 * hu * i) / nu; pole(x, -hv); pole(x, hv); }
  for (let j = 1; j < nv; j++) { const z = -hv + (2 * hv * j) / nv; pole(-hu, z); pole(hu, z); }
  for (const y of [height * 0.45, height * 0.95]) {
    rail(y, true, 0, -hv, 2 * hu); rail(y, true, 0, hv, 2 * hu);
    rail(y, false, -hu, 0, 2 * hv); rail(y, false, hu, 0, 2 * hv);
  }
  return mergeAll(parts);
}

/** Merges plain BufferGeometries (position, normal, index) into one. */
function mergeAll(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.getAttribute('position').count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of list) {
    pos.set(g.getAttribute('position').array, ov * 3); nor.set(g.getAttribute('normal').array, ov * 3);
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k++) idx[oi + k] = ix[k] + ov;
    ov += g.getAttribute('position').count; oi += ix.length;
    g.dispose();
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('normal', new THREE.BufferAttribute(nor, 3)).setIndex(new THREE.BufferAttribute(idx, 1));
}

export function createStructureView(level, stage = null) {
  const group = new THREE.Group();
  group.name = 'structures';
  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const scaffoldMat = new THREE.MeshLambertMaterial({ color: '#9a8f7a' });
  const rubbleMat = new THREE.MeshLambertMaterial({ color: '#3a3633' });
  const dustMat = new THREE.PointsMaterial({ color: '#b9a888', size: 0.9, transparent: true, opacity: 0.45, depthWrite: false });
  const rubble = [null, null];
  ['rubble_a', 'rubble_b'].forEach((n, i) => loadKitModel(n).then((m) => { rubble[i] = m?.parts[0]?.geometry ?? null; }).catch(() => {}));
  const items = new Map(); // id -> {lod, mesh, far, scaffold, dust, rubble, plane, floor, key, done, ruin, unmove}
  let dustTime = 0;
  if (stage?.renderer) stage.renderer.localClippingEnabled = true;
  const shadows = stage && stage.shadows !== 'off';

  function frame(obj, f, floor, sink = 0, tilt = 0) {
    obj.position.set(f.x, floor - sink, f.z);
    obj.rotation.set(0, -f.heading, tilt);
  }

  function outline(colour) {
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)), new THREE.LineBasicMaterial({ color: colour, depthTest: false }));
    line.renderOrder = 5; line.visible = false; line.frustumCulled = false;
    group.add(line);
    return line;
  }
  function drawOutline(line, f, colour) {
    const p = line.geometry.getAttribute('position');
    corners(f, 0.4).forEach((c, i) => p.setXYZ(i, c.x, sampleHeight(level, c.x, c.z) + OUTLINE_LIFT, c.z));
    p.needsUpdate = true;
    line.material.color.copy(colour);
    line.visible = true;
  }

  function make(s) {
    const floor = baseGroundRange(level, s)[1];
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), floor + s.height); // keeps what lies below the rising cut
    const mat = new THREE.MeshLambertMaterial({ color: SIDES[s.side]?.paint ?? '#888888', clippingPlanes: [plane], clipShadows: true });
    const mesh = new THREE.Mesh(unit, mat), far = new THREE.Mesh(unit, mat);
    for (const m of [mesh, far]) { m.scale.set(s.length, s.height, s.width); m.castShadow = shadows; m.receiveShadow = true; }
    const scaffold = new THREE.Mesh(scaffoldGeometry(s.length, s.width, s.height), scaffoldMat);
    scaffold.castShadow = shadows;
    const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3)), dustMat);
    dust.frustumCulled = false;
    const near = new THREE.Group(), farNode = new THREE.Group();
    near.add(mesh, scaffold); farNode.add(far);
    const lod = new THREE.LOD();
    lod.addLevel(near, 0); lod.addLevel(farNode, LOD_DISTANCE);
    frame(lod, s, floor);
    group.add(lod, dust);
    const it = { lod, mesh, far, scaffold, dust, rubble: null, plane, floor, key: '', done: false, ruin: false, unmove: null, seed: s.id * 7919 };
    if (stage) it.unmove = stage.addMover(lod);
    return it;
  }

  /** The building is done (or a ruin): no longer a mover; a static caster drawn once into the cached sun map. */
  function settle(it) {
    if (!stage) return;
    if (it.unmove) { it.unmove(); it.unmove = null; }
    for (const m of [it.mesh, it.far]) { m.onBeforeShadow = () => {}; m.onAfterShadow = () => {}; stage.staticCaster(m); }
    stage.invalidateShadow();
  }

  function addRubble(it, s) {
    const g = new THREE.Group();
    for (let k = 0; k < RUBBLE; k++) {
      const geo = rubble[k % 2];
      if (!geo) continue;
      const h = ((it.seed * (k + 1) * 2654435761) >>> 0) / 4294967296, a = h * Math.PI * 2;
      const r = Math.hypot(s.length, s.width) / 2 * (0.7 + 0.4 * ((h * 7) % 1));
      const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
      const m = new THREE.Mesh(geo, rubbleMat);
      m.position.set(x, sampleHeight(level, x, z), z);
      m.rotation.y = a * 3;
      m.scale.setScalar(1.2 + h);
      g.add(m);
    }
    group.add(g); // on the ground, not tilted with the ruin
    it.rubble = g;
  }

  function drop(it) {
    if (it.unmove) it.unmove();
    if (it.done && stage) { stage.dropCaster(it.mesh); stage.dropCaster(it.far); }
    group.remove(it.lod, it.dust);
    if (it.rubble) group.remove(it.rubble);
    it.mesh.material.dispose(); it.scaffold.geometry.dispose(); it.dust.geometry.dispose();
  }

  // The ghost.
  const ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: GHOST_OPACITY, depthWrite: false });
  const ghost = new THREE.Mesh(unit, ghostMat);
  ghost.visible = false; ghost.renderOrder = 4;
  group.add(ghost);
  const ghostLine = outline(GREEN), selLine = outline(WHITE);

  return {
    group,
    /** True while some building is being built (dust moves): the page keeps drawing. */
    get animating() { for (const it of items.values()) if (!it.done && !it.ruin) return true; return false; },
    /** The known structures [{id, side, kind, x, z, heading, hp, built, ruin, length, width, height}]; `selectedId` gets the outline; `dt` seconds for the dust. */
    update(list, selectedId = null, dt = 0) {
      dustTime += dt;
      const keep = new Set();
      for (const s of list) {
        keep.add(s.id);
        let it = items.get(s.id);
        if (!it) { it = make(s); items.set(s.id, it); }
        const done = s.built >= 1;
        it.plane.constant = it.floor + s.height * (s.ruin || done ? 1.01 : Math.max(0.02, s.built)) + (s.ruin ? 1 : 0);
        const key = `${done}|${s.ruin}`;
        if (key !== it.key) {
          it.key = key;
          it.scaffold.visible = !s.ruin && !done;
          if (s.ruin) {
            frame(it.lod, s, it.floor, RUIN_SINK, RUIN_TILT);
            it.mesh.material.color.set(SIDES[s.side]?.paint ?? '#888888').multiplyScalar(RUIN_DARK);
            addRubble(it, s);
          }
          if ((done || s.ruin) && !it.done) { it.done = true; settle(it); } else if (s.ruin && it.done && !it.ruin && stage) stage.invalidateShadow();
          it.ruin = s.ruin;
        }
        // Dust at the foot while it is built.
        it.dust.visible = !s.ruin && !done;
        if (it.dust.visible) {
          const p = it.dust.geometry.getAttribute('position'), cs = corners(s, 0.6);
          for (let k = 0; k < DUST; k++) {
            const ph = ((dustTime / DUST_TIME) + k / DUST) % 1, c0 = cs[k % 4], c1 = cs[(k + 1) % 4], u = ((k * 0.618) % 1);
            const x = c0.x + (c1.x - c0.x) * u, z = c0.z + (c1.z - c0.z) * u;
            p.setXYZ(k, x + Math.sin(k + dustTime) * 0.4, sampleHeight(level, x, z) + 0.2 + ph * DUST_RISE, z);
          }
          p.needsUpdate = true;
        }
      }
      for (const [id, it] of items) if (!keep.has(id)) { drop(it); items.delete(id); }
      const sel = selectedId === null ? null : list.find((s) => s.id === selectedId);
      if (sel) drawOutline(selLine, sel, WHITE); else selLine.visible = false;
    },
    /** The ghost at footprint `f` ({x, z, heading, length, width, height}) in `side`'s colour, `bad` red; null hides it. */
    setGhost(f, side = 0, bad = false) {
      ghost.visible = !!f;
      if (!f) { ghostLine.visible = false; return; }
      ghost.scale.set(f.length, f.height, f.width);
      frame(ghost, f, baseGroundRange(level, f)[1]);
      ghostMat.color.set(bad ? '#e0503c' : SIDES[side]?.mark ?? '#ffffff');
      drawOutline(ghostLine, f, bad ? RED : GREEN);
    },
    /** Empties everything (a new match: ids repeat). */
    reset() {
      for (const it of items.values()) drop(it);
      items.clear();
      ghost.visible = ghostLine.visible = selLine.visible = false;
    },
  };
}

