// The hangar's unit models (#272): the game's own files (render/model_files.js), loaded once.
//   lod1   the match model (props_view.js loadKitModel's cache: the battle uses the very same geometry); kept
//   lod2   only its shape, for the soft shadows on the floor (shadow.js)
//   lod0   the hub model, where assets/sizes.json lists one (so a new lod0 is used as soon as it is in the list, with no change
//          here). At most LOD0_KEEP in memory: the one not seen longest is dropped, its geometry and textures freed.
// A model that cannot be loaded is null; nothing here throws.

import * as THREE from 'three';
import { loadKitModel, dropKitModel } from '../../render/props_view.js';
import { loadTankMasks, loadTankDigits } from '../../render/tank_view.js';
import { UNITS, modelName, maskName, DIGITS_HUB_NAME } from '../../render/model_files.js';
import { backFor } from './frames.js';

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

/**
 * The hub models' number plates stand upside down (heavy_lod0: the number read upside down where the design's pictures read it upright):
 * the plates' u 0..2 and v 0..1 turned round, once per geometry (the kit's cache keeps it).
 */
function readPlates(g) {
  const uv = g.getAttribute('uv1');
  if (!uv || g.userData.platesRead) return;
  for (let i = 0; i < uv.count; i++) { const u = uv.getX(i); if (u >= 0 && u <= 2) uv.setXY(i, 2 - u, 1 - uv.getY(i)); }
  uv.needsUpdate = true;
  g.userData.platesRead = true;
}

/**
 * {kind, lod, parts: {hull, turret, gun, legs: [{geometry, at}]}, turretAt, gunAt, foot, mask, digits, back} or null.
 * Geometry in the model's frame: x forward, y up; `foot` its lowest point.
 */
async function build(kind, lod) {
  const model = await loadKitModel(modelName(UNITS, kind, lod));
  if (!model) return null;
  const find = (n) => model.parts.find((p) => p.name === n);
  const hull = find('hull'), turret = find('turret'), gun = find('gun');
  if (!hull) return null;
  if (lod === 0) for (const p of model.parts) readPlates(p.geometry);
  const at = (p) => new THREE.Vector3().setFromMatrixPosition(p.matrix);
  const turretAt = turret ? at(turret) : new THREE.Vector3();
  const gunAt = gun ? at(gun).sub(turretAt) : new THREE.Vector3();
  const legs = model.parts.filter((p) => p.name.startsWith('leg_')).map((p) => ({ geometry: p.geometry, matrix: p.matrix }));
  const [mask, dig] = await Promise.all([maskOf(kind, lod), digitsOf(lod)]);
  // the turning circle, gun straight ahead, and the foot
  const xz = [];
  let foot = Infinity;
  const v = new THREE.Vector3();
  for (const p of model.parts) {
    if (p.name === 'muzzle') continue;
    const pos = p.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(p.matrix);
      xz.push(v.x, v.z);
      foot = Math.min(foot, v.y);
    }
  }
  return { kind, lod, name: model.name, hull: hull.geometry, hullMatrix: hull.matrix, turret: turret?.geometry ?? null, gun: gun?.geometry ?? null, turretAt, gunAt, legs, foot, mask, digits: dig, back: backFor(xz), xz };
}

const kept = new Map(); // `${kind}/${lod}` -> Promise<model|null>
const seen = new Map(); // kind -> time its lod0 was last asked for
/** The model of `kind` at `lod` (1 or 0); lod0 only when there is one (else null at once). */
export function loadUnit(kind, lod = 1) {
  const key = `${kind}/${lod}`;
  if (lod === 0) {
    seen.set(kind, performance.now());
    if (!kept.has(key)) {
      kept.set(key, hasLod0(kind).then((yes) => { if (yes) return build(kind, 0); kept.delete(key); return null; })); // no lod0: takes no place
      trimLod0(kind);
    }
  } else if (!kept.has(key)) kept.set(key, build(kind, lod));
  return kept.get(key);
}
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
    const name = maskName(UNITS, kind, 0);
    masks.get(name)?.then((t) => t?.dispose());
    masks.delete(name);
  });
}
/** Around a battle: every lod0 goes (the battle keeps the lod1 it shares). */
export function dropAllLod0() { for (const k of lod0InMemory()) dropLod0(k); }

/** The shape of a unit for the floor's soft shadows: its lod2 in one position-only geometry in the model's frame, or null. */
const shapes = new Map();
export function shapeOf(kind) {
  if (!shapes.has(kind)) {
    shapes.set(kind, loadKitModel(modelName(UNITS, kind, 2)).then((m) => {
      if (!m) return null;
      const all = [];
      const v = new THREE.Vector3();
      for (const p of m.parts) {
        const pos = p.geometry.getAttribute('position'), index = p.geometry.getIndex();
        const n = index ? index.count : pos.count;
        for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(p.matrix); all.push(v.x, v.y, v.z); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
      return g;
    }));
  }
  return shapes.get(kind);
}
