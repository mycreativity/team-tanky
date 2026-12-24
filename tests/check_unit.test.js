// The checker of the skill build-units (tools/check_unit.mjs, #254) itself: it reads a model rightly and sees a gap when there is one.
// Whether the units are complete is not tested here: that is the checker's report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkOne, format, idsOf, isGap, kitLimits, modelInfo, openTree, pngInfo } from '../tools/check_unit.mjs';

const tree = await openTree(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const lynx = { group: 'units', id: 'lynx', kind: 'lynx' }, badger = { group: 'buildings', id: 'turret_gun', kind: 'gunTurret' };

/** A GLB of two nodes, `hull` with one triangle of _PART 6 and its empty child `muzzle`. */
function glb(height = 3) {
  const bin = Buffer.alloc(48);
  [0, 0, 0, 2, 0, 0, 0, height, 0, 6, 6, 6].forEach((v, i) => bin.writeFloatLE(v, i * 4));
  const json = { nodes: [{ name: 'hull', mesh: 0, children: [1], translation: [1, 0, 0] }, { name: 'muzzle', translation: [0, 2, 0] }], materials: [{}],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, _PART: 1 } }] }], bufferViews: [{ byteOffset: 0 }, { byteOffset: 36 }],
    accessors: [{ bufferView: 0, count: 3, min: [0, 0, 0], max: [2, height, 0] }, { bufferView: 1, count: 3 }] };
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const head = (n, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.writeUInt32LE(type, 4); return b; };
  return Buffer.concat([Buffer.alloc(12), head(text.length, 0x4e4f534a), text, head(bin.length, 0x004e4942), bin]);
}

/** The status of row `item` of `target` in the checkout with `change` over it. */
const statusOf = (target, item, change = {}) => checkOne({ ...tree, ...change, m: { ...tree.m, ...change.m } }, target).find((r) => r.item.startsWith(item))?.status;

test('modelInfo: triangles, box, _PART values and node places up the parent chain', () => {
  const m = modelInfo(glb());
  assert.equal(m.tris, 1);
  assert.deepEqual([m.min, m.max], [[1, 0, 0], [3, 3, 0]]);
  assert.deepEqual([...m.parts], [6]);
  assert.deepEqual(m.nodes.muzzle.at, [1, 2, 0]);
});

test('pngInfo: the size and whether there is alpha', () => {
  const png = Buffer.alloc(33);
  png.writeUInt32BE(512, 16); png.writeUInt32BE(256, 20); png[25] = 2;
  assert.deepEqual(pngInfo(png), { width: 512, height: 256, alpha: false });
  png[25] = 6;
  assert.equal(pngInfo(png).alpha, true);
});

test('every module can be imported, and every unit, building and model folder is found', () => {
  assert.deepEqual(tree.broken, []);
  const ids = idsOf(tree).map((t) => t.id);
  for (const id of [...tree.m.kinds.UNIT_KINDS, ...Object.values(tree.m.files.STRUCTURE_MODEL), 'base_hq']) assert.ok(ids.includes(id), id);
});

test('the kit states a near and a far limit for every unit and building', () => {
  for (const t of idsOf(tree).filter((t) => tree.m.kinds.KINDS[t.kind]?.model !== false)) { const l = kitLimits(tree, t.group, t.id); assert.ok(l[1] > 0 && l[2] > 0, t.id); }
});

test('a gap shows: a missing file, a missing registration, a file over its limit', () => {
  const name = 'units/lynx/lynx_lod2.glb';
  assert.equal(statusOf(lynx, 'lod2', { has: (f) => !f.endsWith(name) && tree.has(f) }), 'MISSING');
  assert.equal(statusOf(lynx, 'display name', { m: { names: { UNIT_NAMES: {}, STRUCTURE_NAMES: {} } } }), 'MISSING');
  assert.equal(statusOf(lynx, 'track marks GAUGE', { m: { wear: { ...tree.m.wear, GAUGE: {} } } }), 'MISSING');
  assert.equal(statusOf(lynx, 'mask loaded', { m: { tank: { tankMaskNames: () => [] } } }), 'MISSING');
  assert.equal(statusOf(lynx, 'row in KINDS', { m: { kinds: { ...tree.m.kinds, KINDS: {} } } }), 'MISSING');
  assert.equal(statusOf(badger, 'weapon type', { m: { kinds: { ...tree.m.kinds, STRUCTURE_WEAPON: {} } } }), 'MISSING');
  assert.equal(statusOf(badger, 'row in STRUCTURE_MODEL', { m: { files: { ...tree.m.files, STRUCTURE_MODEL: {} } } }), 'MISSING');
  assert.equal(statusOf(lynx, 'lod1 near', { text: (f) => tree.text(f).replace('"tank_lynx": (4000, 1400)', '"tank_lynx": (40, 8)') }), 'WRONG');
});

test('a ruin: missing, too many triangles, good, and no leftover; a unit has none', () => {
  const dir = 'assets/models/buildings/turret_gun', ruin = `${dir}/turret_gun_ruin_lod1.glb`, near = `${dir}/turret_gun_lod1.glb`;
  const as = (file) => ({ has: (f) => f === ruin || tree.has(f), bytes: (f) => (f === ruin ? file : tree.bytes(f)), list: (d) => (d === dir ? [...tree.list(d).filter((e) => !/_ruin_/.test(e.name)), { name: 'turret_gun_ruin_lod1.glb', isFile: () => true, isDirectory: () => false }] : tree.list(d)) });
  assert.equal(statusOf(badger, 'ruin near', { has: (f) => f !== ruin && tree.has(f) }), 'MISSING');
  assert.equal(statusOf(badger, 'ruin near', as(tree.bytes(near))), 'WRONG'); // the standing model is no ruin
  assert.equal(statusOf(badger, 'ruin near', as(glb(1))), 'ok');
  assert.equal(statusOf(badger, 'no leftovers', as(glb(1))), 'ok');
  assert.ok(!checkOne(tree, lynx).some((r) => r.item.startsWith('ruin')));
});

test('a leftover with an old name is seen', () => {
  const list = (dir) => (dir === 'assets/models' ? [{ name: 'tank_lynx_far.glb', isFile: () => true, isDirectory: () => false }] : tree.list(dir));
  assert.equal(statusOf(lynx, 'no leftovers', { list }), 'WRONG');
});

test('format: the number to do, and only the gaps when asked', () => {
  const rows = [{ part: 'models', item: 'a', status: 'ok', detail: '', at: 'x:1' }, { part: 'models', item: 'b', status: 'MISSING', detail: 'why', at: 'y:2' }];
  assert.deepEqual(rows.map(isGap), [false, true]);
  assert.equal(format('t', rows, true), '== t\n  models\n    MISSING b: why  [y:2]\n  1 to do (1 ok)');
});
