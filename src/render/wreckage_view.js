// The wreckage of a destroyed unit (issue #296), picture only: on its 'exploded' event 3 to 5 pieces of the unit's own model (the turret with
// the gun, the hull in two to four parts) are thrown a few metres, land, lie where they fall and sink into the ground over
// RULES.wreckage.sinkTime seconds (wreckage.js wreckageSink), then go. They are a client-side effect: no navigation cell, no sight block, no
// collision, nothing in the sim. One charred material for all of them, shared geometries per kind and piece count; at most MAX_WRECKS
// wrecks lie at once (the oldest goes first). The scorch mark is not here: it is stamped into the ground (combat_view.js, wear map).
//
//   createWreckageView({partsOf, groundAt, emit}) (emit: {smoke(x, y, z, dt), ember(x, y, z, strength)}, the effects on the pieces) -> {group, spawn(e), update(dt), reset(), dispose(), readonly active, readonly count}
//   partsOf(kind): {hull, top, turretAt} geometries of the unit's model (tank_view.js wreckParts), or null: the unit leaves no pieces.

import { EARTH } from './picket_pose.js'; // the Armadillo's bank of earth (#431): no piece of a wreck
import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { RULES } from '../sim/rules.js';
import { wreckageSink, wreckageGone, pieceCount } from './wreckage.js';

const MAX_WRECKS = 10;
const SCATTER = 1.5; // pieces end up within this many body radii of the unit
const BURIED = 0.25; // the share of its height a landed piece sits sunk in the ground
const GRAVITY = 22; // m/s2: a stylised toss, quick
const CHAR = 0x5f5852; // multiplies the model's own vertex colours: its paint, charred

const GEAR = 1; // the models' _PART of the running gear (wheels and track runs); the paint and the rest of the hull are other parts

/** The triangles of `geometry` whose centroid and part `keep(x, y, z, part)` accepts, as a geometry with its position, normal and vertex colour (the unit's own paint); null when none. */
function slice(geometry, keep) {
  const src = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = src.getAttribute('position'), nor = src.getAttribute('normal'), col = src.getAttribute('color'), part = src.getAttribute('_PART') ?? src.getAttribute('_part');
  const p = [], n = [], c = [];
  const cn = col ? col.itemSize : 0;
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3, cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3, cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    if (!keep(cx, cy, cz, part ? part.getX(i) : 0)) continue;
    for (let k = 0; k < 3; k++) {
      p.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
      if (nor) n.push(nor.getX(i + k), nor.getY(i + k), nor.getZ(i + k));
      if (col) c.push(col.getX(i + k), col.getY(i + k), col.getZ(i + k));
    }
  }
  if (src !== geometry) src.dispose();
  if (!p.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  if (n.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); else g.computeVertexNormals();
  if (c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(c, cn));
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

/**
 * The pieces of a model, at their real size and with their own paint: the turret with its gun, the running gear of the left and of the right
 * (wheels or track run), the hull body in one piece or front and rear. At most `n` (3: turret, left run, body; 4: and the right run; 5: the body
 * in two). The model's +X is its front, +Z its left.
 */
export function piecesOf(parts, n) {
  const out = [];
  if (!parts?.hull) return out;
  const hull = parts.hull;
  hull.computeBoundingBox();
  const m = hull.boundingBox.getCenter(new THREE.Vector3());
  const add = (keep) => { const g = slice(hull, keep); if (g) out.push(centred(g)); };
  const gear = (x, y, z, q) => q === GEAR, body = (x, y, z, q) => q !== GEAR && q !== EARTH;
  if (parts.top) out.push(centred(parts.top.clone(), parts.turretAt ?? null));
  add((x, y, z, q) => gear(x, y, z, q) && z >= m.z);
  if (n >= 4) add((x, y, z, q) => gear(x, y, z, q) && z < m.z);
  if (n >= 5) { add((x, y, z, q) => body(x, y, z, q) && x >= m.x); add((x, y, z, q) => body(x, y, z, q) && x < m.x); }
  else add(body);
  if (out.length < Math.min(n, 3)) { out.length = 0; add((x) => x >= m.x); add((x) => x < m.x); } // a model without that part numbering: front and rear halves
  return out;
}

export function createWreckageView({ partsOf, groundAt, emit = null }) {
  const group = new THREE.Group();
  group.name = 'wreckage';
  const material = applyHaze(new THREE.MeshStandardMaterial({ color: CHAR, vertexColors: true, roughness: 0.92, metalness: 0.15, side: THREE.DoubleSide }));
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
    const reach = SCATTER * (RULES[e.kind]?.bodyRadius ?? 3); // the pieces end up within this far of the unit
    const w = { age: 0, meshes: [] };
    for (const piece of pieces) {
      const mesh = new THREE.Mesh(piece.geometry, material);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = -h;
      // From where the piece sat on the unit (the model's +X is the unit's heading), thrown outwards a short way.
      const ox = piece.at.x * c - piece.at.z * s, oz = piece.at.x * s + piece.at.z * c; // the model's +X maps to (cos h, sin h), +Z to (-sin h, cos h)
      mesh.position.set(e.x + ox, ground + piece.at.y, e.z + oz);
      const away = Math.atan2(oz || (Math.random() - 0.5), ox || (Math.random() - 0.5)) + (Math.random() - 0.5) * 1.1;
      const vy = 4 + Math.random() * 3, flight = (2 * vy) / GRAVITY, dist = Math.max(0, reach * (0.35 + Math.random() * 0.65) - Math.hypot(ox, oz)), speed = dist / flight;
      group.add(mesh);
      w.meshes.push({
        mesh, vx: Math.cos(away) * speed, vz: Math.sin(away) * speed, vy,
        wx: (Math.random() - 0.5) * 4, wy: (Math.random() - 0.5) * 3, wz: (Math.random() - 0.5) * 4,
        flying: true, height: Math.max(piece.height, 0.3), half: piece.height / 2, restX: 0, restZ: 0, embers: Math.random() * 0.4, burn: 5 + Math.random() * 4,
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
          if (m.position.y - p.half * 0.5 <= g && p.vy < 0) { // lands: tilted, on its side or upside down
            p.flying = false;
            p.restX = Math.round(m.rotation.x / (Math.PI / 2)) * (Math.PI / 2) * 0.35 + (Math.random() - 0.5) * 0.5; // never fully flat, never fully on its side
            p.restZ = Math.round(m.rotation.z / (Math.PI / 2)) * (Math.PI / 2) * 0.35 + (Math.random() - 0.5) * 0.5;
          }
        } else {
          const k = Math.min(1, dt * 9);
          m.rotation.x += (p.restX - m.rotation.x) * k; m.rotation.z += (p.restZ - m.rotation.z) * k;
          // half buried where it lies, then on down until wholly under the ground
          m.position.y = g + p.half * 0.55 - BURIED * p.height - sink * (p.half * 0.55 + (1 - BURIED) * p.height + 0.2);
        }
        if (emit && w.age < p.burn) { // embers and smoke on it for its first seconds, thinning out
          const fade = 1 - w.age / p.burn;
          emit.smoke(m.position.x, m.position.y + p.half * 0.5, m.position.z, dt * fade);
          p.embers -= dt;
          if (p.embers <= 0) { p.embers = 0.25 + Math.random() * 0.5 / Math.max(fade, 0.15); emit.ember(m.position.x, m.position.y + p.half * 0.5, m.position.z, fade); }
        }
      }
    }
  }

  const standIns = new Map(); // n -> the stand-ins of every kind's pieces (prewarm)

  return {
    group,
    /**
     * Cuts the pieces of every kind in `kinds` now (#415), and returns them as meshes outside the scene, for prewarm.js to
     * draw once: the first of a kind that is destroyed finds them cut and on the graphics card.
     */
    prewarm(kinds) {
      const n = pieceCount(RULES.wreckage?.pieces);
      let root = standIns.get(n);
      if (!root) {
        standIns.set(n, root = new THREE.Group());
        for (const kind of kinds) for (const piece of piecesFor(kind, n)) root.add(new THREE.Mesh(piece.geometry, material));
      }
      return root;
    },
    spawn,
    update,
    reset() { for (const w of wrecks) drop(w); wrecks.length = 0; },
    dispose() { this.reset(); standIn.geometry.dispose(); material.dispose(); for (const list of cache.values()) for (const p of list) p.geometry.dispose(); cache.clear(); },
    /** True while pieces lie (the page keeps drawing: they sink). */
    get active() { return wrecks.length > 0; },
    get count() { return wrecks.reduce((n, w) => n + w.meshes.length, 0); },
  };
}
