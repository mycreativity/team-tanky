// The wreckage of a destroyed unit (issue #296), picture only: on its 'exploded' event 3 to 5 pieces of the unit's own model (the turret with
// the gun, the hull in two to four parts) are thrown a few metres, land, lie where they fall and sink into the ground over
// RULES.wreckage.sinkTime seconds (wreckage.js wreckageSink), then go. They are a client-side effect: no navigation cell, no sight block, no
// collision, nothing in the sim. One charred material for all of them, shared geometries per kind and piece count; at most MAX_WRECKS
// wrecks lie at once (the oldest goes first). The scorch mark is not here: it is stamped into the ground (combat_view.js, wear map).
//
//   createWreckageView({partsOf, groundAt}) -> {group, spawn(e), update(dt), reset(), dispose(), readonly active, readonly count}
//   partsOf(kind): {hull, top, turretAt} geometries of the unit's model (tank_view.js wreckParts), or null: the unit leaves no pieces.

import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { RULES } from '../sim/rules.js';
import { wreckageSink, wreckageGone, pieceCount } from './wreckage.js';

const MAX_WRECKS = 10;
const GRAVITY = 22; // m/s2: a stylised toss, quick
const CHAR = 0x2b2623;

/** The triangles of non-indexed `geometry` whose centroid `keep(x, y, z)` accepts, as a geometry of position and normal; null when none. */
function slice(geometry, keep) {
  const src = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = src.getAttribute('position'), nor = src.getAttribute('normal');
  const p = [], n = [];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3, cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3, cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    if (!keep(cx, cy, cz)) continue;
    for (let k = 0; k < 3; k++) {
      p.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
      if (nor) n.push(nor.getX(i + k), nor.getY(i + k), nor.getZ(i + k));
    }
  }
  if (src !== geometry) src.dispose();
  if (!p.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  if (n.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); else g.computeVertexNormals();
  return g;
}

/** The geometry moved to its own centre: {geometry, at (the centre in the model's frame), height}. */
function centred(g, shift = null) {
  if (shift) g.translate(shift.x, shift.y, shift.z);
  g.computeBoundingBox();
  const c = g.boundingBox.getCenter(new THREE.Vector3());
  g.translate(-c.x, -c.y, -c.z);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return { geometry: g, at: c, height: g.boundingBox.max.y - g.boundingBox.min.y };
}

/** The pieces of a model: the turret and gun, then the hull in halves or quarters (the model's +X is its front, +Z its left); at most `n`. */
export function piecesOf(parts, n) {
  const out = [];
  if (!parts?.hull) return out;
  const hull = parts.hull;
  hull.computeBoundingBox();
  const m = hull.boundingBox.getCenter(new THREE.Vector3());
  const part = (keep) => { const g = slice(hull, keep); if (g) out.push(centred(g)); };
  const front = (x) => x >= m.x, left = (x, y, z) => z >= m.z;
  if (parts.top) {
    const t = parts.top.clone();
    out.push(centred(t, parts.turretAt ?? null));
  }
  if (n >= 5) { part((x, y, z) => front(x) && left(x, y, z)); part((x, y, z) => front(x) && !left(x, y, z)); part((x, y, z) => !front(x) && left(x, y, z)); part((x, y, z) => !front(x) && !left(x, y, z)); }
  else if (n === 4) { part((x) => front(x)); part((x, y, z) => !front(x) && left(x, y, z)); part((x, y, z) => !front(x) && !left(x, y, z)); }
  else { part((x) => front(x)); part((x) => !front(x)); }
  return out;
}

export function createWreckageView({ partsOf, groundAt }) {
  const group = new THREE.Group();
  group.name = 'wreckage';
  const material = applyHaze(new THREE.MeshStandardMaterial({ color: CHAR, roughness: 0.95, metalness: 0.1, side: THREE.DoubleSide }));
  // A stand-in far below the ground that keeps the program in the scene, so the prewarm compiles it and the first kill does not hitch.
  const standIn = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), material);
  standIn.position.y = -1000; standIn.frustumCulled = false;
  group.add(standIn);
  const cache = new Map(); // `${kind}:${n}` -> pieces
  const wrecks = []; // {age, meshes: [{mesh, vx, vy, vz, wx, wy, wz, flying, height, restX, restZ}]}

  function piecesFor(kind, n) {
    const key = `${kind}:${n}`;
    if (!cache.has(key)) cache.set(key, piecesOf(partsOf(kind), n));
    return cache.get(key);
  }
  function drop(w) { for (const p of w.meshes) group.remove(p.mesh); }

  function spawn(e) {
    const pieces = piecesFor(e.kind, pieceCount(RULES.wreckage?.pieces));
    if (!pieces.length) return;
    if (wrecks.length >= MAX_WRECKS) drop(wrecks.shift());
    const h = e.heading ?? 0, c = Math.cos(h), s = Math.sin(h), ground = groundAt(e.x, e.z);
    const w = { age: 0, meshes: [] };
    for (const piece of pieces) {
      const mesh = new THREE.Mesh(piece.geometry, material);
      mesh.frustumCulled = true; mesh.matrixAutoUpdate = true;
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = -h;
      // From where the piece sat on the unit (the model's +X is the unit's heading), thrown outwards.
      const ox = piece.at.x * c - piece.at.z * s, oz = piece.at.x * s + piece.at.z * c; // the sim's heading is atan2(dz, dx): the model's +X maps to (cos h, sin h), +Z to (-sin h, cos h)
      mesh.position.set(e.x + ox, ground + piece.at.y, e.z + oz);
      const away = Math.atan2(oz || (Math.random() - 0.5), ox || (Math.random() - 0.5)) + (Math.random() - 0.5) * 0.9, speed = 2.5 + Math.random() * 5;
      group.add(mesh);
      w.meshes.push({
        mesh, vx: Math.cos(away) * speed, vz: Math.sin(away) * speed, vy: 6 + Math.random() * 6,
        wx: (Math.random() - 0.5) * 7, wy: (Math.random() - 0.5) * 5, wz: (Math.random() - 0.5) * 7,
        flying: true, height: Math.max(piece.height, 0.4), half: piece.height / 2,
        restX: 0, restZ: 0,
      });
    }
    wrecks.push(w);
  }

  const sinkTime = () => RULES.wreckage?.sinkTime ?? 30;
  function update(dt) {
    if (!wrecks.length || !(dt > 0)) return;
    const st = sinkTime();
    for (let i = wrecks.length - 1; i >= 0; i--) {
      const w = wrecks[i];
      w.age += dt;
      if (wreckageGone(w.age, st)) { drop(w); wrecks.splice(i, 1); continue; }
      const sink = wreckageSink(w.age, st);
      for (const p of w.meshes) {
        const m = p.mesh, g = groundAt(m.position.x, m.position.z);
        if (p.flying) {
          p.vy -= GRAVITY * dt;
          m.position.x += p.vx * dt; m.position.z += p.vz * dt; m.position.y += p.vy * dt;
          m.rotation.x += p.wx * dt; m.rotation.y += p.wy * dt; m.rotation.z += p.wz * dt;
          if (m.position.y - p.half * 0.5 <= g && p.vy < 0) { // lands: lies flat-ish, tilted a little, on its side or upside down
            p.flying = false;
            p.restX = Math.round(m.rotation.x / Math.PI) * Math.PI + (Math.random() - 0.5) * 0.35;
            p.restZ = Math.round(m.rotation.z / Math.PI) * Math.PI + (Math.random() - 0.5) * 0.35;
          }
        } else {
          const k = Math.min(1, dt * 9);
          m.rotation.x += (p.restX - m.rotation.x) * k; m.rotation.z += (p.restZ - m.rotation.z) * k;
          m.position.y = g + p.half * 0.45 - sink * (p.half * 0.45 + p.height * 0.6 + 0.3); // down to wholly under the ground
        }
      }
    }
  }

  return {
    group,
    spawn,
    update,
    reset() { for (const w of wrecks) drop(w); wrecks.length = 0; },
    dispose() { this.reset(); standIn.geometry.dispose(); material.dispose(); for (const list of cache.values()) for (const p of list) p.geometry.dispose(); cache.clear(); },
    /** True while pieces lie (the page keeps drawing: they sink). */
    get active() { return wrecks.length > 0; },
    get count() { return wrecks.reduce((n, w) => n + w.meshes.length, 0); },
  };
}
