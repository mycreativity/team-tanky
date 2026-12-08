// Placed buildings on the page (story 09): the structures this side knows of, the placement ghost and the selection
// outline (the placement hexes are drawn by the ground: grid_overlay.js placement mode, terrain_view.js setPlacement).
// Driven by plain data each frame (online_game.js). A kind with a model (MODELS: the Workshop, story 06,
// tools/blender/kit/buildings.py) is drawn with it in the tank material (side paint, uChar for the ruin); any other kind,
// and a model kind until its model has arrived, is a box of its footprint and height in its side's paint (the item is
// made again when the model arrives).
//   - Workshop (workshopLook): node `lvl2` (the annex, rocket rack, crane mast) shows at level 2 and while upgrading,
//     cut by its own clip plane rising with `upgrade`; `crane_arm` shows with it and swings (peak ARM_RATE rad/s) while
//     upgrading; a second scaffold stands over the yard strip with dust at its foot while upgrading; the cached sun map
//     is drawn again once at level 2 (lvl2 then casts). The roller doors `door_build` and `door_repair` roll up
//     (scale along y from their top edge) in RULES.doorTime from update's `doors` (Map id -> [build, repair] flags, as
//     doors.js doorWanted byBuilding). Doors, arm and the upgrade scaffold cast no shadow.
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
import { lightUniforms } from './props_view.js';
import { bakeAt } from './props_layout.js';
import { createTankMaterial } from './tank_view.js';
import { RULES } from '../sim/rules.js';
import { workshopLook } from './workshop_look.js';
import { SIDES } from '../ui/sides.js';

export const GHOST_OPACITY = 0.5;
const RUIN_DARK = 0.25, RUIN_SINK = 0.3, RUIN_TILT = (3 * Math.PI) / 180;
const OUTLINE_LIFT = 0.25;
const POLE = 0.12, POLE_GAP = 3; // metres: scaffold pole thickness, and the most between two poles along a side
const DUST = 14, DUST_RISE = 2.5, DUST_TIME = 1.6; // dust particles per site, metres they rise, seconds they live
const RUBBLE = 5; // rubble props round a ruin
const MODELS = ['workshop']; // kinds with a model `<kind>.glb` and `<kind>_far.glb`
const DOOR_PARTS = ['door_build', 'door_repair'], DOOR_OPEN_SCALE = 0.1; // doors.js WORKSHOP_DOORS order; what is left of a door rolled up
const ARM_SWING = 0.6, ARM_RATE = 0.5; // radians the crane arm swings either way while upgrading, and its peak rate
const YARD = { v: 4, length: 14, width: 4, height: 6 }; // buildings.py: the yard strip (v +2..+6) the annex rises on; its scaffold
const GREEN = new THREE.Color('#5fd36a'), RED = new THREE.Color('#e0503c'), WHITE = new THREE.Color('#ffffff');

/** The four corners {x, z} of footprint `f` ({x, z, heading, length, width}), grown by `grow` metres. */
function corners(f, grow = 0) {
  const c = Math.cos(f.heading), s = Math.sin(f.heading), hu = f.length / 2 + grow, hv = f.width / 2 + grow;
  return [[hu, hv], [hu, -hv], [-hu, -hv], [-hu, hv]].map(([u, v]) => ({ x: f.x + u * c - v * s, z: f.z + u * s + v * c }));
}

/** The centre {x, z} of point (u, v) of footprint `f` in the world. */
function at(f, u, v) {
  const c = Math.cos(f.heading), s = Math.sin(f.heading);
  return { x: f.x + u * c - v * s, z: f.z + u * s + v * c };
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
  const models = {}; // kind -> {near, far} once both have loaded
  for (const k of MODELS) Promise.all([loadKitModel(k), loadKitModel(`${k}_far`)]).then(([near, far]) => { if (near && far) models[k] = { near, far }; }).catch(() => {});
  const shared = lightUniforms(level);
  const items = new Map(); // id -> {lod, casters, materials, scaffold, dust, rubble, plane, floor, key, done, ruin, unmove, model, ws}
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

  /** The Workshop's parts from its models (node names as buildings.py), in materials `base` and `l2` (lvl2). */
  function modelParts(model, base, l2) {
    const byName = {}, group = new THREE.Group();
    for (const part of model.parts) {
      const m = new THREE.Mesh(part.geometry, part.name === 'lvl2' ? l2 : base);
      part.matrix.decompose(m.position, m.quaternion, m.scale);
      m.userData.q0 = m.quaternion.clone();
      m.castShadow = shadows && (part.name === 'base' || part.name === 'lvl2');
      m.receiveShadow = true;
      byName[part.name] = m;
      group.add(m);
    }
    return { group, byName };
  }

  function make(s) {
    const floor = baseGroundRange(level, s)[1];
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), floor + s.height); // keeps what lies below the rising cut
    const model = models[s.kind];
    let near, farNode, mesh, far, casters, materials, ws = null;
    if (model) {
      const plane2 = new THREE.Plane(new THREE.Vector3(0, -1, 0), floor); // lvl2's own rising cut
      const bake = bakeAt(level, s.x, s.z);
      materials = [createTankMaterial(shared, s.side), createTankMaterial(shared, s.side)];
      materials.forEach((m, i) => { m.userData.own.uBake.value.set(floor, bake.clear, bake.sun, bake.sky); m.clippingPlanes = i ? [plane, plane2] : [plane]; m.clipShadows = true; });
      const n = modelParts(model.near, materials[0], materials[1]), f = modelParts(model.far, materials[0], materials[1]);
      near = n.group; farNode = f.group;
      casters = [n.byName.base, f.byName.base].filter(Boolean);
      const yard = new THREE.Mesh(scaffoldGeometry(YARD.length, YARD.width, YARD.height).translate(0, 0, YARD.v), scaffoldMat);
      yard.visible = false;
      near.add(yard);
      ws = { plane2, lvl2: [n.byName.lvl2, f.byName.lvl2].filter(Boolean), arm: n.byName.crane_arm ?? null, yard, look: '',
        doors: DOOR_PARTS.map((name) => ({ mesh: n.byName[name] ?? null, open: 0 })), swingT: 0 };
    } else {
      const mat = new THREE.MeshLambertMaterial({ color: SIDES[s.side]?.paint ?? '#888888', clippingPlanes: [plane], clipShadows: true });
      mesh = new THREE.Mesh(unit, mat); far = new THREE.Mesh(unit, mat);
      for (const m of [mesh, far]) { m.scale.set(s.length, s.height, s.width); m.castShadow = shadows; m.receiveShadow = true; }
      near = new THREE.Group(); farNode = new THREE.Group();
      near.add(mesh); farNode.add(far);
      casters = [mesh, far]; materials = [mat];
    }
    const scaffold = new THREE.Mesh(scaffoldGeometry(s.length, s.width, s.height), scaffoldMat);
    scaffold.castShadow = shadows;
    const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3)), dustMat);
    dust.frustumCulled = false;
    near.add(scaffold);
    const lod = new THREE.LOD();
    lod.addLevel(near, 0); lod.addLevel(farNode, LOD_DISTANCE);
    frame(lod, s, floor);
    group.add(lod, dust);
    const it = { lod, casters, materials, scaffold, dust, rubble: null, plane, floor, key: '', done: false, ruin: false, unmove: null, seed: s.id * 7919, model: !!model, ws };
    if (stage) it.unmove = stage.addMover(lod);
    return it;
  }

  /** The building is done (or a ruin): no longer a mover; a static caster drawn once into the cached sun map. */
  function settle(it) {
    if (!stage) return;
    if (it.unmove) { it.unmove(); it.unmove = null; }
    for (const m of it.casters) { m.onBeforeShadow = () => {}; m.onAfterShadow = () => {}; stage.staticCaster(m); }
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
    if (it.done && stage) for (const m of it.casters) stage.dropCaster(m);
    group.remove(it.lod, it.dust);
    if (it.rubble) group.remove(it.rubble);
    for (const m of it.materials) m.dispose();
    it.scaffold.geometry.dispose(); it.dust.geometry.dispose();
    if (it.ws) it.ws.yard.geometry.dispose();
  }

  /** A Workshop's level-2 parts, crane arm, yard scaffold and roller doors for structure `s` (workshopLook). */
  function workshop(it, s, dt, want) {
    const w = it.ws, look = workshopLook(s);
    w.plane2.constant = it.floor + (look.cut >= 1 ? 100 : s.height * 1.6 * look.cut); // the annex and mast reach above the roof
    const key = `${look.lvl2}|${look.cut >= 1}|${look.scaffold}`;
    if (key !== w.look) {
      const was = w.look;
      w.look = key;
      for (const m of w.lvl2) { m.visible = look.lvl2; m.castShadow = shadows && look.cut >= 1; }
      if (w.arm) w.arm.visible = look.arm;
      w.yard.visible = look.scaffold;
      if (look.cut >= 1 && it.done && stage) {
        for (const m of w.lvl2) if (!it.casters.includes(m)) { it.casters.push(m); m.onBeforeShadow = () => {}; m.onAfterShadow = () => {}; stage.staticCaster(m); }
        if (was) stage.invalidateShadow(); // upgraded: the cached sun map is drawn again, once
      }
    }
    if (w.arm) {
      if (look.swing) w.swingT += dt; else w.swingT = 0;
      const yaw = ARM_SWING * Math.sin((w.swingT * ARM_RATE) / ARM_SWING); // peak rate ARM_RATE
      w.arm.quaternion.setFromAxisAngle(_up, yaw).multiply(w.arm.userData.q0);
    }
    w.doors.forEach((d, i) => {
      if (!d.mesh) return;
      d.want = s.ruin ? 0 : (want?.[i] ? 1 : 0);
      if (d.open === d.want) return;
      const step = Math.min(dt, 0.1) / Math.max(0.05, RULES.doorTime);
      d.open = Math.abs(d.want - d.open) <= step ? d.want : d.open + Math.sign(d.want - d.open) * step;
      d.mesh.scale.y = 1 - (1 - DOOR_OPEN_SCALE) * d.open;
    });
  }
  const _up = new THREE.Vector3(0, 1, 0);

  // The ghost.
  const ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: GHOST_OPACITY, depthWrite: false });
  const ghost = new THREE.Mesh(unit, ghostMat);
  ghost.visible = false; ghost.renderOrder = 4;
  group.add(ghost);
  const ghostLine = outline(GREEN), selLine = outline(WHITE);

  return {
    group,
    /** True while some building is being built (dust moves): the page keeps drawing. */
    get animating() {
      for (const it of items.values()) {
        if (!it.done && !it.ruin) return true;
        if (it.ws && (it.ws.yard.visible || it.ws.doors.some((d) => d.open !== d.want && d.want !== undefined))) return true;
      }
      return false;
    },
    /** The known structures [{id, side, kind, x, z, heading, hp, built, ruin, level, upgrade, length, width, height}]; `selectedId` gets the outline; `dt` seconds for the dust; `doors` Map id -> [build, repair] wanted (a Workshop's roller doors). */
    update(list, selectedId = null, dt = 0, doors = null) {
      dustTime += dt;
      const keep = new Set();
      for (const s of list) {
        keep.add(s.id);
        let it = items.get(s.id);
        if (it && !it.model && models[s.kind]) { drop(it); items.delete(s.id); it = null; } // its model has arrived
        if (!it) { it = make(s); items.set(s.id, it); }
        const done = s.built >= 1;
        it.plane.constant = it.floor + s.height * (s.ruin || done ? 1.01 : Math.max(0.02, s.built)) + (s.ruin ? 1 : 0);
        const key = `${done}|${s.ruin}`;
        if (key !== it.key) {
          it.key = key;
          it.scaffold.visible = !s.ruin && !done;
          if (s.ruin) {
            frame(it.lod, s, it.floor, RUIN_SINK, RUIN_TILT);
            if (it.model) for (const m of it.materials) m.userData.own.uChar.value = 1;
            else it.materials[0].color.set(SIDES[s.side]?.paint ?? '#888888').multiplyScalar(RUIN_DARK);
            addRubble(it, s);
          }
          if ((done || s.ruin) && !it.done) { it.done = true; settle(it); } else if (s.ruin && it.done && !it.ruin && stage) stage.invalidateShadow();
          it.ruin = s.ruin;
        }
        if (it.ws) workshop(it, s, dt, doors?.get(s.id));
        // Dust at the foot while it is built (or round the yard while a Workshop is upgraded).
        const yardDust = !!it.ws?.yard.visible;
        it.dust.visible = (!s.ruin && !done) || yardDust;
        if (it.dust.visible) {
          const yc = yardDust ? at(s, 0, YARD.v) : null;
          const p = it.dust.geometry.getAttribute('position'), cs = yardDust ? corners({ x: yc.x, z: yc.z, heading: s.heading, length: YARD.length, width: YARD.width }, 0.6) : corners(s, 0.6);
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

