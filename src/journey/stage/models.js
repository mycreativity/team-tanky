// The hangar's unit models (#272): the game's own files (render/model_files.js), loaded once.
//   lod1   the match model (props_view.js loadKitModel's cache: the battle uses the very same geometry); kept
//   lod2   only its shape, for the soft shadows on the floor (shadow.js)
//   lod0   the hub model, where assets/sizes.json lists one (so a new lod0 is used as soon as it is in the list, with no change
//          here). At most LOD0_KEEP in memory: the one not seen longest is dropped, its geometry and textures freed.
// A strike (the Vulture, #437) is a flying aircraft from lod1 on; in the hall stands its lod0, the cart with its bombs. That is its one model
// here at any lod asked for, kept like a lod1. The aircraft is only for its card (loadCard).
// A model that cannot be loaded is null; nothing here throws.

import * as THREE from 'three';
import { loadKitModel, dropKitModel } from '../../render/props_view.js';
import { loadTankMasks, loadTankDigits } from '../../render/tank_view.js';
import { UNITS, modelName, maskName, DIGITS_HUB_NAME } from '../../render/model_files.js';
import { atgmPose, HANGAR_STAND } from '../../render/atgm_pose.js';
import { mastPose } from '../../render/radar_pose.js';
import { uavPose } from '../../render/uav_pose.js';
import { EARTH } from '../../render/picket_pose.js';
import { backFor } from './frames.js';
import { isStrike } from '../../sim/kinds.js';

export const LOD0_KEEP = 3;
const SIZES = 'assets/sizes.json';

let listed = null; // Promise<Set of file paths> | the list of the files there are
function files() {
  listed ??= fetch(SIZES).then((r) => r.json()).then((j) => new Set(Object.keys(j.files ?? j)), () => new Set());
  return listed;
}
/** True when the hub model of `kind` is there (assets/sizes.json lists it). */
export async function hasLod0(kind) {
  return (await files()).has(`assets/models/${modelName(UNITS, kind, 0)}.glb`);
}

const masks = new Map(); // name -> Promise<Texture|null>
function maskOf(kind, lod) {
  const name = maskName(UNITS, kind, lod);
  if (!masks.has(name)) masks.set(name, files().then((f) => (f.has(`assets/models/${name}.png`) ? loadTankMasks([name]).then((m) => m.get(name)) : null)));
  return masks.get(name);
}
let digits = null, hubDigits = null;
const plainLoad = (url) => new THREE.TextureLoader().loadAsync(url);
function digitsOf(lod) {
  if (lod === 0) return (hubDigits ??= loadTankDigits((url) => plainLoad(url.replace(/units\/_shared\/digits_lod1/, DIGITS_HUB_NAME))));
  return (digits ??= loadTankDigits(plainLoad));
}

// Kinds whose turret never turns as they stand, so the stage does not turn one: the folded Mantis's launcher rides on its trailer (#394), and the
// Heron's gun lies in its travel lock (howitzer_pose.js: `aim` is 0 below ready 0.6).
const HELD = new Set(['airdefence', 'howitzer']);

/** `g` without the faces of `_part` value `part`: a geometry of its own, for the file's is the battle's too. */
export function withoutPart(g, part) {
  const tag = g.getAttribute('_part'), index = g.getIndex(), n = index ? index.count : tag.count, at = new Map(), order = [];
  for (let i = 0; i < n; i++) {
    const v = index ? index.getX(i) : i;
    if (Math.round(tag.getX(v)) === part) continue; // a face is of one part
    if (!at.has(v)) at.set(v, at.size);
    order.push(at.get(v));
  }
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const b = new THREE.BufferAttribute(new Float32Array(at.size * a.itemSize), a.itemSize);
    for (const [from, to] of at) for (let k = 0; k < a.itemSize; k++) b.setComponent(to, k, a.getComponent(from, k));
    out.setAttribute(name, b);
  }
  out.setIndex(order);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

/**
 * A model's parts as the hangar shows the unit: as in the file, but an Armadillo (#431) without the bank of earth that lies under its hull, and the Owl's antenna (#404) is tilted back round its pin as it is at work (the file
 * has the mast up, the wings open and the antenna upright, to the front). New parts where they differ: the file's own are the battle's too.
 */
export function standing(kind, parts) {
  if (kind === 'picket') return parts.map((p) => (p.name === 'hull' ? { ...p, geometry: withoutPart(p.geometry, EARTH) } : p));
  const pin = kind === 'radar' && parts.find((p) => p.name === 'panel')?.matrix;
  if (!pin) return parts;
  const tilt = pin.clone().multiply(new THREE.Matrix4().makeRotationZ(mastPose(1).tilt)).multiply(pin.clone().invert());
  return parts.map((p) => (/^(panel|wing_[lr])$/.test(p.name) ? { ...p, matrix: tilt.clone().multiply(p.matrix) } : p));
}

/**
 * Where the parts stand that the battle moves before a standing unit is ready: part -> matrix in the model's frame; the rest stand as the file holds
 * them. The Kestrel opens its rack by itself where it stands (sim/uav.js): both banks out, the four drones in them (uav_pose.js: unfold 1).
 */
function readyPose(kind, parts) {
  const posed = new Map();
  if (kind !== 'uav') return posed;
  const open = uavPose({ unfold: 1 });
  for (const bank of parts.filter((p) => p.name === 'bank_l' || p.name === 'bank_r')) {
    const to = bank.matrix.clone().multiply(new THREE.Matrix4().makeRotationX(open[bank.name]));
    const move = to.clone().multiply(bank.matrix.clone().invert());
    posed.set(bank, to);
    for (const p of parts) if (p.above.includes(bank.name)) posed.set(p, move.clone().multiply(p.matrix));
  }
  return posed;
}

/**
 * {kind, lod, name, hull, hullMatrix, turret, gun, turretAt, gunAt, stand, legs: [{geometry, matrix}], riders: likewise, foot, mask, digits, back, xz, height}
 * or null. Every part of the file is drawn (#440): the hull, the turret with its gun, `riders` on the turret (in its frame) and `legs` on the hull.
 * Geometry in the model's frame: x forward, y up; `foot` its lowest point.
 */
async function build(kind, lod) {
  const model = await loadKitModel(modelName(UNITS, kind, lod));
  if (!model) return null;
  const parts = standing(kind, model.parts);
  const find = (n) => parts.find((p) => p.name === n);
  const held = HELD.has(kind);
  const hull = find('hull') ?? find('body'), turret = held ? undefined : find('turret'), gun = held ? undefined : find('gun');
  if (!hull) return null;
  const at = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);
  const turretAt = turret ? at(turret) : new THREE.Vector3();
  const gunAt = gun ? at(gun).sub(turretAt) : new THREE.Vector3();
  const posed = readyPose(kind, parts), matrixOf = (p) => posed.get(p) ?? p.matrix;
  const legs = [], riders = [];
  const offTurret = new THREE.Matrix4().makeTranslation(-turretAt.x, -turretAt.y, -turretAt.z);
  const viper = kind === 'atgm' ? ['arm', 'radar'] : []; // posed below
  for (const p of parts) {
    if (p === hull || p === turret || p === gun || viper.includes(p.name)) continue;
    if (turret && p.above.includes('turret')) riders.push({ geometry: p.geometry, matrix: offTurret.clone().multiply(matrixOf(p)) });
    else legs.push({ geometry: p.geometry, matrix: matrixOf(p) });
  }
  let stand = null; // {yaw, tilt} of a turret that stands raised: the Viper's launcher box (#326), with its arm and radar as it holds them
  if (kind === 'atgm' && turret) {
    const p = atgmPose({ unfold: HANGAR_STAND.unfold });
    turretAt.x += p.turret.dx; turretAt.y += p.turret.dy;
    stand = { yaw: HANGAR_STAND.yaw, tilt: p.turret.z };
    for (const name of viper) { const part = find(name); if (part) legs.push({ geometry: part.geometry, matrix: part.matrix.clone().multiply(new THREE.Matrix4().makeRotationZ(p[name].z)) }); }
  }
  const [mask, dig] = await Promise.all([maskOf(kind, lod), digitsOf(lod)]);
  // the turning circle, gun straight ahead, and the foot
  const xz = [];
  let foot = Infinity, top = -Infinity;
  const v = new THREE.Vector3();
  for (const p of parts) {
    if (p.name === 'muzzle') continue;
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrixOf(p));
      xz.push(v.x, v.z);
      foot = Math.min(foot, v.y); top = Math.max(top, v.y);
    }
  }
  return { kind, lod, name: model.name, hull: hull.geometry, hullMatrix: hull.matrix, turret: turret?.geometry ?? null, gun: gun?.geometry ?? null, turretAt, gunAt, stand, legs, riders, foot, mask, digits: dig, back: backFor(xz), xz, height: top - foot };
}

const kept = new Map(); // `${kind}/${lod}` -> Promise<model|null>
const seen = new Map(); // kind -> time its lod0 was last asked for
/** The model of `kind` at `lod` (1 or 0); lod0 only when there is one (else null at once). */
export function loadUnit(kind, lod = 1) {
  if (isStrike(kind)) return keep(`${kind}/cart`, () => build(kind, 0));
  const key = `${kind}/${lod}`;
  if (lod === 0) {
    seen.set(kind, performance.now());
    if (!kept.has(key)) {
      // none, or a file that did not load: it takes no place (and a later ask tries again)
      const p = hasLod0(kind).then((yes) => (yes ? build(kind, 0) : null)).then((m) => { if (!m && kept.get(key) === p) kept.delete(key); return m; });
      kept.set(key, p);
      trimLod0(kind);
    }
    return kept.get(key);
  }
  return keep(key, () => build(kind, lod));
}
/** The model kept under `key`; one that did not load is not kept: a later show tries again. */
function keep(key, make) {
  if (!kept.has(key)) {
    const p = make().catch(() => null).then((m) => { if (!m && kept.get(key) === p) kept.delete(key); return m; });
    kept.set(key, p);
  }
  return kept.get(key);
}
/** The model of `kind` for its card: the match model, of a strike the aircraft. */
export const loadCard = (kind) => (isStrike(kind) ? keep(`${kind}/1`, () => build(kind, 1)) : loadUnit(kind, 1));
/** The lod0 models in memory now (loaded or on their way). */
export const lod0InMemory = () => [...kept.keys()].filter((k) => k.endsWith('/0')).map((k) => k.split('/')[0]);

let inUse = () => new Set();
/** `fn()` -> the kinds whose lod0 is on screen and may not be dropped. */
export function keepLod0(fn) { inUse = fn; }

/** Drops the lod0 not seen longest until at most LOD0_KEEP are left; `except` is the one just asked for. */
function trimLod0(except) {
  const loaded = lod0InMemory();
  if (loaded.length <= LOD0_KEEP) return;
  const busy = inUse();
  const old = loaded.filter((k) => k !== except && !busy.has(k)).sort((a, b) => (seen.get(a) ?? 0) - (seen.get(b) ?? 0));
  for (const k of old.slice(0, loaded.length - LOD0_KEEP)) dropLod0(k);
}
/** Frees one kind's lod0: its geometry, its mask on the GPU, and the file's cache entry. */
export function dropLod0(kind) {
  const key = `${kind}/0`;
  const p = kept.get(key);
  kept.delete(key);
  seen.delete(kind);
  p?.then((m) => {
    if (!m) return;
    dropKitModel(m.name);
    m.hull.dispose(); // an Armadillo's is its own (standing)
    const name = maskName(UNITS, kind, 0);
    masks.get(name)?.then((t) => t?.dispose());
    masks.delete(name);
  });
}
/** Around a battle: every lod0 goes (the battle keeps the lod1 it shares). A strike's cart leaves only the GPU, which gets it again with the next frame: a parked one still stands there. */
export function dropAllLod0() {
  for (const k of lod0InMemory()) dropLod0(k);
  for (const [key, p] of kept) if (key.endsWith('/cart')) p.then((m) => { if (m) for (const x of [m.hull, m.mask, ...m.legs.map((l) => l.geometry)]) x?.dispose(); });
}

/** The shape of a unit for the floor's soft shadows: its lod2 (a strike's cart: its lod0) in one position-only geometry in the model's frame, or null. */
const shapes = new Map();
export function shapeOf(kind) {
  if (!shapes.has(kind)) {
    const p = loadKitModel(modelName(UNITS, kind, isStrike(kind) ? 0 : 2)).then((m) => {
      if (!m) { if (shapes.get(kind) === p) shapes.delete(kind); return null; } // not kept: a later ask tries again
      const all = [];
      const v = new THREE.Vector3(), parts = standing(kind, m.parts), posed = readyPose(kind, parts);
      for (const p of parts) {
        const pos = p.geometry.getAttribute('position'), index = p.geometry.getIndex();
        const n = index ? index.count : pos.count;
        for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(posed.get(p) ?? p.matrix); all.push(v.x, v.y, v.z); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
      return g;
    });
    shapes.set(kind, p);
  }
  return shapes.get(kind);
}
