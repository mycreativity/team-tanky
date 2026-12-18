// The kit models' shapes at scale 1, read from the GLB files without Three.js: every mesh's
// corner positions (the transforms of its node and of the nodes above it applied) and triangle index, as
// src/render/props_view.js hands them to camera_ground.js radialProfile in the page. Not a
// test file itself.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { radialProfile } from '../../src/render/camera_ground.js';

const MODELS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'models');
const meshCache = new Map(), profileCache = new Map();

const COMPONENTS = { SCALAR: 1, VEC3: 3 };
const TYPED = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

/** One accessor's values as a plain array (tightly packed or strided). */
function readAccessor(json, bin, index) {
  const a = json.accessors[index], view = json.bufferViews[a.bufferView];
  const n = COMPONENTS[a.type], T = TYPED[a.componentType];
  const size = T.BYTES_PER_ELEMENT;
  const stride = view.byteStride ?? n * size;
  const start = bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const dv = new DataView(bin.buffer, 0);
  const out = new Array(a.count * n);
  const get = { 5121: 'getUint8', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = dv[get](start + i * stride + k * size, true);
  return out;
}

/** `p` [x, y, z] turned by the quaternion `q` [x, y, z, w]. */
function turned([x, y, z], [a, b, c, w]) {
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx];
}

/** [{positions, index}] of assets/models/<kind>.glb, or null when there is no such model. */
export function modelMeshesFromGlb(kind) {
  if (meshCache.has(kind)) return meshCache.get(kind);
  const file = path.join(MODELS, `${kind}.glb`);
  let parts = null;
  if (fs.existsSync(file)) {
    const b = fs.readFileSync(file);
    const jsonLen = b.readUInt32LE(12);
    const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
    const binStart = 20 + jsonLen + 8;
    const bin = new Uint8Array(b.buffer, b.byteOffset + binStart, b.readUInt32LE(20 + jsonLen));
    parts = [];
    const above = new Map(json.nodes?.flatMap((n) => (n.children ?? []).map((c) => [json.nodes[c], n])));
    for (const node of json.nodes ?? []) {
      if (node.mesh === undefined) continue;
      const chain = [];
      for (let n = node; n; n = above.get(n)) chain.push(n);
      if (chain.some((n) => n.matrix)) throw new Error(`${kind}: a node with a matrix; the test reader handles translation, rotation and scale`);
      for (const prim of json.meshes[node.mesh].primitives) {
        const raw = readAccessor(json, bin, prim.attributes.POSITION);
        const positions = new Float32Array(raw.length);
        for (let i = 0; i < raw.length; i += 3) {
          let p = [raw[i], raw[i + 1], raw[i + 2]];
          for (const { translation: t = [0, 0, 0], rotation: q = [0, 0, 0, 1], scale: k = [1, 1, 1] } of chain) p = turned(p.map((v, j) => v * k[j]), q).map((v, j) => v + t[j]);
          positions.set(p, i);
        }
        parts.push({ positions, index: prim.indices === undefined ? null : readAccessor(json, bin, prim.indices) });
      }
    }
  }
  meshCache.set(kind, parts);
  return parts;
}

/** The kind's radialProfile (camera_ground.js), or null without a model. */
export function modelProfileFromGlb(kind) {
  if (!profileCache.has(kind)) {
    const parts = modelMeshesFromGlb(kind);
    profileCache.set(kind, parts ? radialProfile(parts) : null);
  }
  return profileCache.get(kind);
}
