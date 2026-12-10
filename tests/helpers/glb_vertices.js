// Every vertex of one node's mesh in a kit model (assets/models/<name>.glb): its position (glTF axes,
// the node's own frame) and its _PART, read without Three.js. Not a test file itself.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MODELS = fileURLToPath(new URL('../../assets/models/', import.meta.url));

/** [[x, y, z, part]] of every vertex of node `nodeName`'s mesh in assets/models/<name>.glb. */
export function nodeVerticesFromGlb(name, nodeName) {
  const data = readFileSync(`${MODELS}${name}.glb`);
  let off = 12, json = null, bin = null;
  while (off < data.length) {
    const len = data.readUInt32LE(off), type = data.readUInt32LE(off + 4);
    const chunk = data.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  const node = json.nodes.find((n) => n.name === nodeName);
  if (!node || node.mesh === undefined) throw new Error(`${name}: no mesh node ${nodeName}`);
  const out = [];
  for (const prim of json.meshes[node.mesh].primitives) {
    const read = (index, k) => {
      const acc = json.accessors[index], view = json.bufferViews[acc.bufferView];
      const at = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0), stride = view.byteStride ?? 4 * k;
      return (i, c) => bin.readFloatLE(at + i * stride + 4 * c);
    };
    const pos = read(prim.attributes.POSITION, 3), part = read(prim.attributes._PART, 1);
    for (let i = 0; i < json.accessors[prim.attributes.POSITION].count; i++) out.push([pos(i, 0), pos(i, 1), pos(i, 2), part(i, 0)]);
  }
  return out;
}
