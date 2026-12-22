// The big pieces an explosion throws (issue #355): slabs of wall, beams and lumps that tumble through the air on a trail of smoke, come down hard and stay lying
// half in the ground. They are what makes a blast heavy: the film (blast_film.js) is fire and smoke only. One instanced mesh: one draw call for all of them,
// however many explosions. Picture only: they block nothing and the sim does not know them.
//
//   const debris = createDebris({groundAt, emit}); scene.add(debris.mesh);   // emit: {trail(x, y, z, size), land(x, y, z, size)}: the smoke behind a big piece, and
//   debris.burst(x, y, z, DEBRIS.big);                                       // the dust where one comes down (the effects are combat_view.js's)
//   debris.update(dt);                                                       // every frame; `flying` while one is in the air (the page draws every frame for it)

import * as THREE from 'three';
import { applyHaze } from './stage.js';

export const PIECES_MAX = 48; // pieces in the scene at once; the oldest is thrown again
export const GRAVITY = 13; // m/s2: a little more than real, so that they are down before the card comes
export const TRAIL_FROM = 2.6; // metres: a piece this long or longer trails smoke
export const TRAIL_STEP = 0.9; // metres of flight from puff to puff
const SETTLE = 14; // per second: how fast a landed piece falls flat
const SUNK = 0.38; // the share of its thickness a landed piece lies in the ground

/**
 * What a burst throws: `count` pieces of `size` metres long, `out` and `up` metres a second, from walls `from` metres off the middle and `high` metres up. The small
 * ones fly fastest.
 */
export const DEBRIS = Object.freeze({
  small: Object.freeze({ count: 3, size: [0.9, 2], out: [5, 11], up: [6, 11], from: 0.8, high: [0, 1] }),
  big: Object.freeze({ count: 20, size: [1.4, 4.6], out: [9, 21], up: [8, 17], from: 6, high: [1, 8] }),
});

const SHAPES = [[1, 0.17, 0.74], [1.3, 0.13, 0.17], [0.62, 0.42, 0.55], [1, 0.12, 0.5]]; // length, thickness and width for each metre of size: slab, beam, lump, plate
const TINTS = ['#6f695e', '#4a4843', '#8b8272', '#37332e', '#59544c']; // concrete, roof, plaster, charred, and between

/** A broken slab a metre long, thick and wide: six uneven corners, flat faces (20 triangles). */
function shard() {
  const rim = [[-0.5, -0.32], [-0.12, -0.5], [0.42, -0.41], [0.5, 0.18], [0.1, 0.5], [-0.41, 0.36]];
  const p = [], tri = (a, b, c) => p.push(...a, ...b, ...c);
  const top = rim.map(([x, z], i) => [x * (i % 2 ? 0.86 : 0.97), 0.5, z * (i % 2 ? 0.95 : 0.84)]), low = rim.map(([x, z]) => [x, -0.5, z]);
  for (let i = 1; i < 5; i++) { tri(top[0], top[i + 1], top[i]); tri(low[0], low[i], low[i + 1]); }
  for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; tri(low[i], top[i], top[j]); tri(low[i], top[j], low[j]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals(); // no index: a normal per face
  return g;
}

const between = ([a, b], r) => a + (b - a) * r;

export function createDebris({ groundAt, emit = null, rand = Math.random, max = PIECES_MAX }) {
  const mesh = new THREE.InstancedMesh(shard(), applyHaze(new THREE.MeshLambertMaterial({ color: 0xffffff })), max);
  mesh.name = 'debris';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const tints = TINTS.map((c) => new THREE.Color(c)), gone = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < max; i++) { mesh.setMatrixAt(i, gone); mesh.setColorAt(i, tints[0]); } // the colours from the start: the shader compiled ahead has them (prewarm.js)
  mesh.visible = false;
  const pieces = Array.from({ length: max }, () => ({
    live: false, flying: false, settled: true, size: 0, half: 0, trail: 0,
    at: new THREE.Vector3(), v: new THREE.Vector3(), scale: new THREE.Vector3(), turn: new THREE.Quaternion(), axis: new THREE.Vector3(), spin: 0, rest: new THREE.Quaternion(),
  }));
  let next = 0, flying = 0;
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');

  function land(p, ground) {
    p.flying = false; p.settled = false;
    p.at.y = ground + p.half * (1 - 2 * SUNK);
    _e.setFromQuaternion(p.turn, 'YXZ'); // it falls flat the way it was turned, never quite level
    p.rest.setFromEuler(_e.set((rand() - 0.5) * 0.5, _e.y, (rand() - 0.5) * 0.5));
    emit?.land(p.at.x, ground, p.at.z, p.size);
  }

  return {
    mesh,
    /** An explosion at (x, y, z) throws pieces: `what` one of DEBRIS, `scale` times as large and as far. */
    burst(x, y, z, what, scale = 1) {
      const speed = Math.sqrt(scale), first = rand() * Math.PI * 2;
      for (let k = 0; k < what.count; k++) {
        const i = next, p = pieces[i], shape = SHAPES[k % SHAPES.length], small = rand();
        next = (next + 1) % max;
        const a = first + ((k + 0.7 * rand()) / what.count) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); // all round, no two the same way
        const quick = 0.65 + 0.35 * small, out = between(what.out, rand()) * quick * speed;
        p.live = true; p.flying = true; p.settled = false; p.trail = 0;
        p.size = between(what.size, (1 - small) ** 2.4) * scale; // few big ones, many small
        p.scale.set(shape[0], shape[1], shape[2]).multiplyScalar(p.size);
        p.half = p.scale.y / 2;
        p.at.set(x + c * what.from * scale, y + between(what.high, rand()) * scale, z + s * what.from * scale);
        p.v.set(c * out, between(what.up, rand()) * quick * speed, s * out);
        p.axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
        if (!(p.axis.lengthSq() > 0.5)) p.axis.set(0, 0, 1);
        p.spin = (3 + 7 * rand()) / Math.sqrt(p.size); // a big one turns slowly
        p.turn.setFromAxisAngle(p.axis, rand() * Math.PI * 2);
        mesh.setColorAt(i, tints[Math.floor(rand() * tints.length) % tints.length]);
      }
      mesh.instanceColor.needsUpdate = true;
      flying = 1; // counted again by update()
      mesh.visible = true;
    },
    /** One drawn frame of `dt` seconds. */
    update(dt) {
      if (!flying || !(dt > 0)) return;
      flying = 0;
      for (let i = 0; i < max; i++) {
        const p = pieces[i];
        if (!p.live || p.settled) continue;
        flying++;
        if (p.flying) {
          p.v.y -= GRAVITY * dt;
          p.at.addScaledVector(p.v, dt);
          p.turn.premultiply(_q.setFromAxisAngle(p.axis, p.spin * dt));
          const ground = groundAt(p.at.x, p.at.z);
          if (p.v.y < 0 && p.at.y - p.half <= ground) land(p, ground);
          else if (p.size >= TRAIL_FROM && emit) {
            p.trail += p.v.length() * dt;
            if (p.trail >= TRAIL_STEP) { p.trail %= TRAIL_STEP; emit.trail(p.at.x, p.at.y, p.at.z, p.size); }
          }
        } else {
          p.turn.slerp(p.rest, Math.min(1, SETTLE * dt));
          if (p.turn.angleTo(p.rest) < 0.01) { p.turn.copy(p.rest); p.settled = true; }
        }
        mesh.setMatrixAt(i, _m.compose(p.at, p.turn, p.scale));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    /** True while a piece is in the air or falls flat. */
    get flying() { return flying > 0; },
    /** The pieces in the scene: [{x, y, z, size, flying}] (tests, ?debug). */
    get pieces() { return pieces.filter((p) => p.live).map((p) => ({ x: p.at.x, y: p.at.y, z: p.at.z, size: p.size, flying: p.flying })); },
    reset() {
      for (let i = 0; i < max; i++) { pieces[i].live = pieces[i].flying = false; pieces[i].settled = true; mesh.setMatrixAt(i, gone); }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = false; next = 0; flying = 0;
    },
    dispose() { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); },
  };
}
