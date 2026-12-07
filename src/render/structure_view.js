// Placed buildings on the page (story 09): the structures this side knows of, the placement ghost, the hexes of
// placement mode and the selection outline. Driven by plain data each frame (online_game.js); no models yet (stories
// 06 and 05 bring them), so a building is a box of its footprint and height in its side's paint.
//   - Construction: the box rises from the ground with `built` (its height scales), with a thin scaffold frame of
//     the full size round it until it is done.
//   - Ruin: the paint darkened (x RUIN_DARK), sunk RUIN_SINK and tilted RUIN_TILT, as the HQ's ruin.
//   - Ghost: the same box in the side colour, see-through (GHOST_OPACITY), unlit; its footprint outline on the ground
//     (green, red while refused).
//   - Hexes: a flat hexagon per candidate hex, green where canPlace holds, red where not (setHexes), just above the
//     ground. shortcut: flat discs, not draped (a red hex on a slope dips into the ground); a draped, shader-drawn
//     overlay (grid_overlay.js's define) when the real buildings come.
//   - Selected: the footprint outline in white.
// shortcut: no LOD, no shadow casting into the cached sun map, no dust or rubble props yet (with the models).

import * as THREE from 'three';
import { baseGroundRange, sampleHeight } from '../world/level.js';
import { HEX_FLAT, hexSize } from '../world/hexgrid.js';
import { SIDES } from '../ui/sides.js';

export const GHOST_OPACITY = 0.5;
const RUIN_DARK = 0.25, RUIN_SINK = 0.3, RUIN_TILT = (3 * Math.PI) / 180;
const HEX_LIFT = 0.35; // metres above the ground at the hex centre
const OUTLINE_LIFT = 0.25;
const MAX_HEXES = 1200;
const GREEN = new THREE.Color('#5fd36a'), RED = new THREE.Color('#e0503c'), WHITE = new THREE.Color('#ffffff');

/** The four corners {x, z} of footprint `f` ({x, z, heading, length, width}), grown by `grow` metres. */
function corners(f, grow = 0) {
  const c = Math.cos(f.heading), s = Math.sin(f.heading), hu = f.length / 2 + grow, hv = f.width / 2 + grow;
  return [[hu, hv], [hu, -hv], [-hu, -hv], [-hu, hv]].map(([u, v]) => ({ x: f.x + u * c - v * s, z: f.z + u * s + v * c }));
}

export function createStructureView(level) {
  const group = new THREE.Group();
  group.name = 'structures';
  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const scaffoldMat = new THREE.LineBasicMaterial({ color: '#9a8f7a' });
  const items = new Map(); // id -> {mesh, scaffold, key}

  function place(obj, f, floor, sink = 0, tilt = 0) {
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

  // The ghost.
  const ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: GHOST_OPACITY, depthWrite: false });
  const ghost = new THREE.Mesh(unit, ghostMat);
  ghost.visible = false; ghost.renderOrder = 4;
  group.add(ghost);
  const ghostLine = outline(GREEN), selLine = outline(WHITE);

  // The hexes.
  const hexGeo = new THREE.CircleGeometry(hexSize(HEX_FLAT) * 0.92, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6); // pointy-top, as hexgrid.js
  const hexMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.35, depthWrite: false });
  const hexes = new THREE.InstancedMesh(hexGeo, hexMat, MAX_HEXES);
  hexes.count = 0; hexes.visible = false; hexes.frustumCulled = false; hexes.renderOrder = 3;
  group.add(hexes);
  const m4 = new THREE.Matrix4();

  return {
    group,
    /** The known structures [{id, side, kind, x, z, heading, hp, built, ruin, length, width, height}]; `selectedId` gets the outline. */
    update(list, selectedId = null) {
      const keep = new Set();
      for (const s of list) {
        keep.add(s.id);
        let it = items.get(s.id);
        if (!it) {
          const mat = new THREE.MeshLambertMaterial({ color: SIDES[s.side]?.paint ?? '#888888' });
          it = { mesh: new THREE.Mesh(unit, mat), scaffold: new THREE.LineSegments(edges, scaffoldMat), key: '', floor: baseGroundRange(level, s)[1] };
          group.add(it.mesh, it.scaffold);
          items.set(s.id, it);
        }
        const key = `${Math.round(s.built * 100)}|${s.ruin}`;
        if (key !== it.key) {
          it.key = key;
          const h = s.height * Math.max(0.05, s.ruin ? 1 : s.built);
          it.mesh.scale.set(s.length, h, s.width);
          place(it.mesh, s, it.floor, s.ruin ? RUIN_SINK : 0, s.ruin ? RUIN_TILT : 0);
          if (s.ruin) it.mesh.material.color.set(SIDES[s.side]?.paint ?? '#888888').multiplyScalar(RUIN_DARK);
          it.scaffold.visible = !s.ruin && s.built < 1;
          it.scaffold.scale.set(s.length + 0.6, s.height, s.width + 0.6);
          place(it.scaffold, s, it.floor);
        }
      }
      for (const [id, it] of items) if (!keep.has(id)) { group.remove(it.mesh, it.scaffold); it.mesh.material.dispose(); items.delete(id); }
      const sel = selectedId === null ? null : list.find((s) => s.id === selectedId);
      if (sel) drawOutline(selLine, sel, WHITE); else selLine.visible = false;
    },
    /** The ghost at footprint `f` ({x, z, heading, length, width, height}) in `side`'s colour, `bad` red; null hides it. */
    setGhost(f, side = 0, bad = false) {
      ghost.visible = !!f;
      if (!f) { ghostLine.visible = false; return; }
      ghost.scale.set(f.length, f.height, f.width);
      place(ghost, f, baseGroundRange(level, f)[1]);
      ghostMat.color.set(bad ? '#e0503c' : SIDES[side]?.mark ?? '#ffffff');
      drawOutline(ghostLine, f, bad ? RED : GREEN);
    },
    /** The placement hexes [{x, z, ok}]; an empty list hides them. */
    setHexes(list) {
      const n = Math.min(list.length, MAX_HEXES);
      for (let i = 0; i < n; i++) {
        const h = list[i];
        m4.makeTranslation(h.x, sampleHeight(level, h.x, h.z) + HEX_LIFT, h.z);
        hexes.setMatrixAt(i, m4);
        hexes.setColorAt(i, h.ok ? GREEN : RED);
      }
      hexes.count = n;
      hexes.visible = n > 0;
      hexes.instanceMatrix.needsUpdate = true;
      if (hexes.instanceColor) hexes.instanceColor.needsUpdate = true;
    },
    /** Empties everything (a new match: ids repeat). */
    reset() {
      for (const it of items.values()) { group.remove(it.mesh, it.scaffold); it.mesh.material.dispose(); }
      items.clear();
      ghost.visible = ghostLine.visible = selLine.visible = hexes.visible = false;
    },
  };
}
