// Kit model triangles and the paint masks, read without Three.js: a node's triangles with their
// positions (glTF axes, the node's own frame), _PART and texture coordinates, the mask PNG of a
// kind and nearest-texel sampling, the closest point on a triangle. Not a test file itself.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../../src/world/png.js';
import { inflateNode } from '../../tools/png_node.js';

const MODELS = fileURLToPath(new URL('../../assets/models/', import.meta.url));

/** {json, bin} of assets/models/<name>.glb. */
export function readGlb(name) {
  const data = readFileSync(`${MODELS}${name}.glb`);
  let off = 12, json = null, bin = null;
  while (off < data.length) {
    const len = data.readUInt32LE(off), type = data.readUInt32LE(off + 4);
    const chunk = data.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  return { json, bin };
}

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function accessor(json, bin, index) {
  const acc = json.accessors[index], view = json.bufferViews[acc.bufferView];
  const k = COMPONENTS[acc.type];
  const size = acc.componentType === 5126 || acc.componentType === 5125 ? 4 : acc.componentType === 5123 ? 2 : 1;
  const at = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0), stride = view.byteStride ?? size * k;
  const one = acc.componentType === 5126 ? (o) => bin.readFloatLE(o) : acc.componentType === 5125 ? (o) => bin.readUInt32LE(o)
    : acc.componentType === 5123 ? (o) => bin.readUInt16LE(o) : (o) => bin.readUInt8(o);
  return (i) => Array.from({ length: k }, (_, c) => one(at + i * stride + size * c));
}

/**
 * The triangles of node `nodeName`'s mesh in assets/models/<name>.glb: [{p: [a, b, c] ([x, y, z]
 * each), part, uv0: [a, b, c] ([u, v] each) or null, uv1: likewise or null}].
 */
export function nodeTriangles(name, nodeName) {
  const { json, bin } = readGlb(name);
  const node = json.nodes.find((n) => n.name === nodeName);
  if (!node || node.mesh === undefined) throw new Error(`${name}: no mesh node ${nodeName}`);
  const out = [];
  for (const prim of json.meshes[node.mesh].primitives) {
    const a = prim.attributes;
    const pos = accessor(json, bin, a.POSITION), part = accessor(json, bin, a._PART);
    const uv0 = a.TEXCOORD_0 !== undefined ? accessor(json, bin, a.TEXCOORD_0) : null;
    const uv1 = a.TEXCOORD_1 !== undefined ? accessor(json, bin, a.TEXCOORD_1) : null;
    const count = prim.indices !== undefined ? json.accessors[prim.indices].count : json.accessors[a.POSITION].count;
    const index = prim.indices !== undefined ? accessor(json, bin, prim.indices) : (i) => [i];
    for (let t = 0; t < count; t += 3) {
      const ids = [0, 1, 2].map((k) => index(t + k)[0]);
      out.push({
        p: ids.map(pos), part: Math.round(part(ids[0])[0]),
        uv0: uv0 ? ids.map(uv0) : null, uv1: uv1 ? ids.map(uv1) : null,
      });
    }
  }
  return out;
}

/** The PNG at assets/models/<file>: {width, height, data (RGBA rows from the top), colourType}. */
export async function readMask(file) {
  const bytes = new Uint8Array(readFileSync(`${MODELS}${file}`));
  const img = await decodePng(bytes, inflateNode);
  return { ...img, colourType: bytes[25] };
}

/** The RGBA texel under glTF texture coordinate (u, v) (v = 0 at the image's top row), nearest. */
export function sampleMask(mask, u, v) {
  const x = Math.min(mask.width - 1, Math.max(0, Math.floor(u * mask.width)));
  const y = Math.min(mask.height - 1, Math.max(0, Math.floor(v * mask.height)));
  const o = 4 * (y * mask.width + x);
  return [mask.data[o], mask.data[o + 1], mask.data[o + 2], mask.data[o + 3]];
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The point of triangle [a, b, c] closest to p: {bary: [wa, wb, wc], dist} (Ericson's method). */
export function closestOnTriangle(p, [a, b, c]) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  let w;
  if (d1 <= 0 && d2 <= 0) w = [1, 0, 0];
  else {
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
    const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) w = [0, 1, 0];
    else if (d6 >= 0 && d5 <= d6) w = [0, 0, 1];
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) { const t = d1 / (d1 - d3); w = [1 - t, t, 0]; }
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) { const t = d2 / (d2 - d6); w = [1 - t, 0, t]; }
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const t = (d4 - d3) / ((d4 - d3) + (d5 - d6)); w = [0, 1 - t, t]; }
    else { const s = 1 / (va + vb + vc); w = [1 - (vb + vc) * s, vb * s, vc * s]; }
  }
  const q = [0, 1, 2].map((k) => w[0] * a[k] + w[1] * b[k] + w[2] * c[k]);
  const d = sub(p, q);
  return { bary: w, dist: Math.sqrt(dot(d, d)) };
}

/** Corner values [a, b, c] ([u, v] each) mixed by barycentric weights. */
export function mix(vals, w) {
  return [0, 1].map((k) => w[0] * vals[0][k] + w[1] * vals[1][k] + w[2] * vals[2][k]);
}
