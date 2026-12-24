#!/usr/bin/env node
// What a unit or building still lacks (#254, the skill build-units): its files per level, their triangles, nodes and masks, and every
// place in the code that has to know it. A report, not a test: it is not part of npm test.
//
//   node tools/check_unit.mjs <id>            one unit or building (the folder's name: heavy, workshop, turret_gun, base_hq)
//   node tools/check_unit.mjs --all           every unit and building, then one line for each
//     --gaps         only the rows that need work
//     --json         the rows as JSON
//     --root <dir>   another checkout (a worktree) than the one this file is in
//
// Status: ok; MISSING and WRONG (there, but not right) need work: exit 1; `-` does not apply; `note` look at it (never a gap);
// `?` this script cannot tell. A row ends with where to look or to register it.
// Registrations are read from the imported modules. Only what no module exports (the Blender kit's Python, the fixed lists in tests,
// a few constants of the renderer) is looked up in the text: those rows say "(text)".

import fs from 'node:fs';
import path from 'node:path';
import { register, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAPS = new Set(['MISSING', 'WRONG']);
export const isGap = (row) => GAPS.has(row.status);

// A building's ruin (#255), all in one place: the match levels it has, its files' names, and its most triangles as a share of the standing
// model of that level. A unit has none: its wreck is its own model, burnt.
export const RUIN = { levels: [1, 3], model: (id, lod) => `${id}_ruin_lod${lod}`, file: /^_ruin_lod([13]\.glb|1_mask\.png)$/, share: { 1: 0.4, 3: 1 } };

// ---- files ----

/** {json, bin} of a GLB's bytes. */
function glbOf(data) {
  let off = 12, json = null, bin = null;
  while (off < data.length) {
    const len = data.readUInt32LE(off), type = data.readUInt32LE(off + 4), chunk = data.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  return { json, bin };
}

/** A model's summary: {tris, bytes, materials, textures, parts: Set of _PART, nodes: {name: {at, tris, attributes}}, min, max} (glTF axes, metres). */
export function modelInfo(data) {
  const { json, bin } = glbOf(data);
  const parent = new Map();
  json.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  const at = (i) => {
    const t = json.nodes[i].translation ?? [0, 0, 0], p = parent.has(i) ? at(parent.get(i)) : [0, 0, 0];
    return t.map((v, k) => v + p[k]);
  };
  const out = { tris: 0, bytes: data.length, materials: (json.materials ?? []).length, textures: (json.textures ?? []).length + (json.images ?? []).length,
    parts: new Set(), nodes: {}, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  json.nodes.forEach((n, i) => {
    const node = { at: at(i), tris: 0, attributes: null };
    for (const prim of n.mesh === undefined ? [] : json.meshes[n.mesh].primitives) {
      const pos = json.accessors[prim.attributes.POSITION];
      node.tris += (prim.indices !== undefined ? json.accessors[prim.indices].count : pos.count) / 3;
      node.attributes = Object.keys(prim.attributes);
      for (let k = 0; k < 3; k++) {
        out.min[k] = Math.min(out.min[k], pos.min[k] + node.at[k]);
        out.max[k] = Math.max(out.max[k], pos.max[k] + node.at[k]);
      }
      const acc = json.accessors[prim.attributes._PART], view = acc && json.bufferViews[acc.bufferView];
      if (view) for (let v = 0; v < acc.count; v++) out.parts.add(Math.round(bin.readFloatLE((view.byteOffset ?? 0) + (acc.byteOffset ?? 0) + v * (view.byteStride ?? 4))));
    }
    out.tris += node.tris;
    out.nodes[n.name] = node;
  });
  return out;
}

/** {width, height, alpha} of a PNG's bytes. */
export const pngInfo = (data) => ({ width: data.readUInt32BE(16), height: data.readUInt32BE(20), alpha: data[25] === 4 || data[25] === 6 });

// ---- the checkout ----

/** A checkout: its modules (null when one cannot be imported; `broken` says why), its text and where a pattern is in it. */
export async function openTree(root) {
  const abs = (rel) => path.join(root, rel), texts = new Map(), broken = [];
  const three = (name) => (name === 'three' ? 'three.module.js' : name.startsWith('three/addons/') ? `addons/${name.slice(13)}` : null); // the page's importmap: 'three' is in vendor/
  if (registerHooks) registerHooks({ resolve: (name, ctx, next) => (three(name) ? { url: pathToFileURL(abs(`vendor/${three(name)}`)).href, shortCircuit: true } : next(name, ctx)) });
  else register(pathToFileURL(abs('tests/helpers/three_loader.mjs')).href);
  const tree = { root, broken, m: {}, has: (rel) => fs.existsSync(abs(rel)), bytes: (rel) => fs.readFileSync(abs(rel)),
    list: (rel) => (fs.existsSync(abs(rel)) ? fs.readdirSync(abs(rel), { withFileTypes: true }) : []) };
  tree.text = (rel) => {
    if (!texts.has(rel)) texts.set(rel, tree.has(rel) ? fs.readFileSync(abs(rel), 'utf8') : '');
    return texts.get(rel);
  };
  /** `file:line` of the first match of `re`, or the file alone. */
  tree.at = (rel, re) => {
    const i = tree.text(rel).search(re);
    return i < 0 ? rel : `${rel}:${tree.text(rel).slice(0, i).split('\n').length}`;
  };
  const files = { kinds: 'src/sim/kinds.js', rules: 'src/sim/rules.js', limits: 'src/sim/rules_limits.js', structures: 'src/sim/structures.js', doors: 'src/sim/doors.js',
    brain: 'src/sim/bot_brain.js', groups: 'src/admin/groups.js', names: 'src/ui/names.js', help: 'src/ui/help.js', buy: 'src/ui/buy_panel.js', sides: 'src/ui/sides.js',
    bars: 'src/ui/health_bars.js', files: 'src/render/model_files.js', tank: 'src/render/tank_view.js', structureView: 'src/render/structure_view.js', base: 'src/render/base_view.js',
    wear: 'src/render/wear_stamp.js', ambience: 'src/audio/ambience.js', protocol: 'src/net/protocol.js' };
  for (const [key, rel] of Object.entries(files)) {
    try { tree.m[key] = await import(pathToFileURL(abs(rel)).href); } catch (err) { tree.m[key] = null; broken.push(`${rel}: ${err.message.split('\n')[0]}`); }
  }
  tree.json = (rel) => { try { return JSON.parse(tree.text(rel)); } catch { return null; } };
  tree.kit = tree.list('tools/blender/kit').map((e) => `tools/blender/kit/${e.name}`).filter((f) => f.endsWith('.py'));
  return tree;
}

/** The units and buildings of a checkout: [{group, id, kind}], from the tables and from the model folders (so either without the other shows). */
export function idsOf(tree) {
  const { UNITS, BUILDINGS, STRUCTURE_MODEL = {} } = tree.m.files;
  const folders = (group) => tree.list(`assets/models/${group}`).filter((e) => e.isDirectory() && !e.name.startsWith('_')).map((e) => e.name);
  const kindOf = (id) => Object.keys(STRUCTURE_MODEL).find((k) => STRUCTURE_MODEL[k] === id) ?? (id === 'base_hq' ? 'hq' : null);
  const units = new Set([...(tree.m.kinds?.UNIT_KINDS ?? []), ...folders(UNITS)]);
  const buildings = new Set(['base_hq', ...Object.values(STRUCTURE_MODEL), ...folders(BUILDINGS)]);
  return [...[...units].map((id) => ({ group: UNITS, id, kind: id })), ...[...buildings].map((id) => ({ group: BUILDINGS, id, kind: kindOf(id) }))];
}

// ---- the kit's limits (Python, so from the text) ----

/** {1: near, 2: medium or far, 3: far, 0: hub} triangle limits of a model, those the kit states; `nodes`: limits of single nodes; `at`: where. */
export function kitLimits(tree, group, id) {
  const out = { nodes: {}, at: null }, names = [`tank_${id}`, id];
  const numbers = (s) => s.split(',').map(Number).filter((n) => n > 0);
  for (const file of tree.kit) {
    const src = tree.text(file), table = src.match(/^LIMITS = \{[^}]*\}/m)?.[0];
    const alone = file.endsWith(`/${id}.py`) && src.match(/^LIMITS = \(([^)]*)\)/m); // a kit file for one unit (the Vulture, #437)
    if (alone) { numbers(alone[1]).forEach((v, i) => { out[i + 1] = v; }); out.at = tree.at(file, /^LIMITS = /m); }
    if (!table) continue;
    for (const n of names) {
      const row = table.match(new RegExp(`"${n}": \\(([^)]*)\\)`));
      if (row) { numbers(row[1]).forEach((v, i) => { out[i + 1] = v; }); out.at = tree.at(file, /^LIMITS = /m); }
    }
  }
  const b = 'tools/blender/kit/buildings.py', one = (k) => Number(tree.text(b).match(new RegExp(`^LIMITS = \\{.*"${k}": (\\d+)`, 'm'))?.[1]) || null;
  if (/^turret_(gun|rocket)$/.test(id)) { out[1] ??= one('turret'); out[2] ??= one('turret_mid'); out.at ??= tree.at(b, /^LIMITS = /m); }
  const lod3 = tree.text('tools/blender/kit/model_files.py').match(new RegExp(`^LOD3 = \\{[^}]*"${group}/${id}": *(\\d+)`, 'm'));
  if (lod3) out[3] = Number(lod3[1]);
  for (const file of tree.kit) for (const n of names) {
    const hub = tree.text(file).match(new RegExp(`^HUB_LIMITS = \\{[^}]*"${n}": *(\\d+)`, 'm'));
    if (hub) out[0] = Number(hub[1]);
  }
  return out;
}

// ---- the rows ----

const LEVEL = { 0: 'hub', 1: 'near', 2: 'medium', 3: 'far' };
/** Files of their own beside a unit's levels and mask (a regex after `<id>_`): the Kestrel's flying drone (#263, src/render/drone_view.js). */
const EXTRA_FILES = { uav: 'drone\\.glb', bomber: 'drone\\.glb' }; // and the Condor's (#375, bomber_drone_view.js)
const kb = (n) => `${Math.round(n / 1024)} KB`;

/** The nodes the renderer looks up by name in a match model of this unit or building, at level `lod`. */
export function neededNodes(tree, { group, id, kind }, lod) {
  if (group === tree.m.files.UNITS && id === 'uav') return ['hull', 'bank_l', 'bank_r', 'drone_1', 'drone_2', 'drone_3', 'drone_4']; // the Kestrel (#263): no gun; src/render/uav_view.js
  if (group === tree.m.files.UNITS && id === 'bomber') return ['hull', 'rail', 'drone', 'ram_cylinder', 'ram_rod']; // the Condor (#375): no gun; src/render/bomber_view.js
  if (group === tree.m.files.UNITS && id === 'radar') return ['hull', 'mast_1', 'mast_2', 'mast_3', 'mast_4', 'turn', 'panel', 'wing_l', 'wing_r']; // the Owl (#404): no gun; src/render/radar_view.js
  if (group === tree.m.files.UNITS) return ['hull', 'turret', 'gun', 'muzzle', ...(id === 'artillery' ? ['leg_fl', 'leg_fr', 'leg_rl', 'leg_rr'] : [])];
  if (id === 'base_hq') return ['base', 'gantry', 'radar', 'new_mule', 'launcher', 'launcher_head', 'lights', 'flag', ...(lod < 2 ? ['opening_repair', ...(tree.m.doors?.DOORS_OF.hq ?? []).map((d) => `door_${d.name}`)] : [])];
  const out = ['base'];
  if (tree.m.structures?.STRUCTURES[kind]?.gun) out.push('head');
  if (id === 'workshop') return [...out, 'lvl2', 'crane_arm', 'lights', 'lights_lvl2', 'flag', 'opening_repair', ...(lod < 3 ? (tree.m.doors?.DOORS_OF[kind] ?? []).map((d) => `door_${d.name}`) : [])];
  if (lod < 2) for (const d of tree.m.doors?.DOORS_OF[kind] ?? []) out.push(`door_${d.name}`);
  return out;
}

/** Every row of one unit or building: [{part, item, status, detail, at}]. */
export function checkOne(tree, target) {
  const { group, id, kind } = target, { m } = tree, F = m.files, unit = group === F.UNITS, rows = [];
  const add = (part, item, status, detail = '', at = '') => rows.push({ part, item, status, detail, at });
  const must = (part, item, good, at, detail = '') => add(part, item, good ? 'ok' : 'MISSING', detail, at);

  // Names
  add('names', 'id', /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(id) && (!unit || !id.includes('_')) ? 'ok' : 'WRONG', unit ? `${id}: a unit's folder is its kind` : `${id}: kind ${kind ?? 'none'}`, F.STRUCTURE_MODEL && !unit ? tree.at('src/render/model_files.js', /STRUCTURE_MODEL =/) : '');
  const dir = `assets/models/${group}/${id}`, good = new RegExp(`^${id}_(lod([0-3]\\.glb|[01]_mask\\.png)${EXTRA_FILES[id] ? `|${EXTRA_FILES[id]}` : ''})$`);
  const ruin = (name) => !unit && name.startsWith(id) && RUIN.file.test(name.slice(id.length));
  const stray = [...tree.list(dir).filter((e) => !good.test(e.name) && !ruin(e.name)).map((e) => `${dir}/${e.name}`),
    ...tree.list('assets/models').filter((e) => e.isFile() && (e.name.startsWith(`tank_${id}`) || e.name.startsWith(`${id}.`) || e.name.startsWith(`${id}_`))).map((e) => `assets/models/${e.name}`),
    ...tree.list('assets/ui').filter((e) => e.isFile() && new RegExp(`^(tank|building)_(${id}|${kind})\\.`).test(e.name)).map((e) => `assets/ui/${e.name}`),
    ...scultaStrays(tree, `tools/sculta/${group}/${id}`)];
  add('names', 'no leftovers', stray.length ? 'WRONG' : 'ok', stray.join(', '));

  // Files per level
  const limits = kitLimits(tree, group, id), models = {}, sizes = tree.json('assets/sizes.json')?.files ?? {};
  for (const lod of [0, 1, 2, 3]) {
    const file = `assets/models/${F.modelName(group, id, lod)}.glb`, what = `lod${lod} ${lod === 2 && !tree.has(`assets/models/${F.modelName(group, id, 3)}.glb`) ? 'far, until there is an lod3' : LEVEL[lod]}`;
    if (!tree.has(file)) { add('models', what, 'MISSING', lod === 3 ? 'lod2 serves as the far model' : '', file); continue; }
    const info = models[lod] = modelInfo(tree.bytes(file)), max = limits[lod];
    const over = Object.entries(limits.nodes).filter(([n, v]) => lod === 1 && info.nodes[n]?.tris > v).map(([n]) => n);
    add('models', what, !max ? '?' : info.tris > max || over.length ? 'WRONG' : 'ok', `${info.tris} of ${max ?? 'no known limit'} triangles, ${kb(info.bytes)}${over.length ? `, over in ${over}` : ''}`, max ? limits.at ?? '' : 'tools/blender/kit: no limit found (text)');
    const needs = neededNodes(tree, target, lod).filter((n) => !info.nodes[n]);
    add('models', `  nodes`, needs.length ? 'MISSING' : 'ok', needs.length ? needs.join(', ') : Object.keys(info.nodes).join(', '), needs.length ? file : '');
    const bad = [];
    if (info.materials !== 1) bad.push(`${info.materials} materials`);
    if (info.textures) bad.push(`${info.textures} textures inside`);
    for (const [n, node] of Object.entries(info.nodes)) {
      const lacks = node.attributes ? ['NORMAL', 'COLOR_0', '_PART', 'TEXCOORD_0', 'TEXCOORD_1'].filter((a) => !node.attributes.includes(a)) : [];
      if (lacks.length) bad.push(`${n} without ${lacks.join(', ')}`);
    }
    const near = models[1];
    if (near && lod !== 1) {
      for (const n of Object.keys(info.nodes)) if (near.nodes[n] && Math.hypot(...near.nodes[n].at.map((v, k) => v - info.nodes[n].at[k])) > 0.01) bad.push(`${n} pivots elsewhere than in lod1`);
      for (let k = 0; k < 3; k++) if (Math.abs(info.max[k] - info.min[k] - near.max[k] + near.min[k]) > 0.05 * (near.max[k] - near.min[k])) bad.push(`${'xyz'[k]} size ${(info.max[k] - info.min[k]).toFixed(1)} m, lod1 ${(near.max[k] - near.min[k]).toFixed(1)} m`);
    }
    add('models', '  format', bad.length ? 'WRONG' : 'ok', bad.join('; '), bad.length ? file : '');
  }
  if (models[0] && models[1]) { // lod0 was read before lod1
    const off = Object.keys(models[1].nodes).filter((n) => !models[0].nodes[n] || Math.hypot(...models[1].nodes[n].at.map((v, k) => v - models[0].nodes[n].at[k])) > 0.01);
    add('models', 'lod0 has lod1\'s nodes and pivots', off.length ? 'WRONG' : 'ok', off.join(', '));
  }
  if (F.LOD3) {
    const declared = F.hasLod3(group, id), at = tree.at('src/render/model_files.js', /export const LOD3 =/);
    must('models', 'lod3 declared, game', declared, at, declared ? '' : 'the game loads lod1 and lod2 only');
    must('models', 'lod3 declared, kit (text)', limits[3] > 0 && new RegExp(`"${group}/${id}"`).test(tree.text('tools/blender/kit/model_files.py')), tree.at('tools/blender/kit/model_files.py', /^LOD3 =/m));
  } else add('models', 'lod3 declared', '?', 'this checkout has no LOD3 table (#238)', 'src/render/model_files.js');
  if (!unit) for (const lod of RUIN.levels) {
    const file = `${dir}/${RUIN.model(id, lod)}.glb`, what = `ruin ${LEVEL[lod]}`, whole = models[lod] ?? models[lod - 1]; // without an lod3, lod2 is the far model
    if (!tree.has(file)) { add('models', what, 'MISSING', 'the burnt building stands in for it (#255)', file); continue; }
    const info = modelInfo(tree.bytes(file)), max = whole && Math.floor(RUIN.share[lod] * whole.tris), bad = [];
    if (whole && (lod === 3 ? info.tris >= max : info.tris > max)) bad.push(`more than ${lod === 3 ? 'the standing far model' : '40 % of the standing model'} (${max})`);
    if (whole && info.max[1] >= whole.max[1]) bad.push('not lower than the standing building');
    add('models', what, !whole ? '?' : bad.length ? 'WRONG' : 'ok', `${info.tris} triangles, ${info.max[1].toFixed(1)} m high${whole ? `, standing ${whole.tris} and ${whole.max[1].toFixed(1)} m` : ''}${bad.length ? `: ${bad.join('; ')}` : ''}`, bad.length ? file : '');
  }
  const big = !unit && !m.structures?.STRUCTURES[kind]?.gun;
  for (const lod of [0, 1]) {
    const file = `assets/models/${F.maskName(group, id, lod)}.png`, want = lod === 0 || big ? 1024 : 512;
    if (!tree.has(file)) { add('models', `lod${lod} mask`, 'MISSING', lod ? 'serves lod1, lod2 and lod3' : '', file); continue; }
    const p = pngInfo(tree.bytes(file));
    add('models', `lod${lod} mask`, p.width === want && p.height === want && !p.alpha ? 'ok' : 'WRONG', `${p.width} x ${p.height}${p.alpha ? ' with alpha' : ''}, want ${want} without alpha`, file);
  }
  const plain = [1, 2, 3].filter((lod) => models[lod] && !models[lod].parts.has(6)).map((lod) => `lod${lod}`); // the match levels without it
  if (models[1]) must('models', 'player\'s colour (_PART 6)', !plain.length, '', plain.length ? `not in ${plain.join(', ')}` : '');
  const pic = F.buyPicture(group, id), p = tree.has(pic) && pngInfo(tree.bytes(pic));
  if (id === 'base_hq' && !m.structures?.STRUCTURES.hq) add('models', 'buy picture', '-', 'the HQ is not placed by the player');
  else add('models', 'buy picture', !p ? 'MISSING' : p.width === 160 && p.height === 100 ? 'ok' : 'WRONG', p ? `${p.width} x ${p.height}` : '', pic);
  const own = tree.list(dir).map((e) => `${dir}/${e.name}`), stale = own.filter((f) => sizes[f] !== tree.bytes(f).length);
  add('models', 'assets/sizes.json', stale.length ? 'WRONG' : 'ok', stale.map((f) => `${path.basename(f)} ${sizes[f] ? 'changed' : 'not listed'}`).join(', '), stale.length ? 'run: node tools/write_sizes.mjs' : '');
  add('models', unit ? 'wreck, fog memory, shadow caster' : 'fog memory, shadow caster', '-', 'no files: the same models, drawn per level; look at each');

  // Code
  if (unit) unitRows(tree, id, must, add);
  else buildingRows(tree, id, kind, must, add);

  // Lists that tests spell out, and the README
  const word = new RegExp(unit ? `\\b${id}\\b` : `\\b(${[id, kind].filter(Boolean).join('|')})\\b`);
  const lists = unit ? ['tanks_kit', 'tank_view', 'names', 'stats', 'build_queue', 'buy_panel', 'lobby_bot'] : ['tanks_kit', 'buildings_paint', 'load_sizes'];
  const without = lists.filter((t) => !word.test(tree.text(`tests/${t}.test.js`)));
  add('tests, text', 'fixed lists in tests (text)', without.length ? 'MISSING' : 'ok', without.map((t) => `tests/${t}.test.js`).join(', '));
  const name = shownName(tree, unit, id, kind);
  add('tests, text', 'README names it (text)', !name ? 'MISSING' : tree.text('README.md').includes(name) ? 'ok' : 'MISSING', name ?? 'no display name', 'README.md');
  return rows;
}

const shownName = (tree, unit, id, kind) => (unit ? tree.m.names?.UNIT_NAMES[id] : tree.m.names?.STRUCTURE_NAMES[kind]) ?? (id === 'base_hq' ? 'HQ' : undefined);

/** Sculta sources under `dir` without their GLB, and GLBs without their source. */
function scultaStrays(tree, dir) {
  return tree.list(dir).filter((e) => e.isDirectory()).flatMap((level) => {
    const sub = `${dir}/${level.name}`, files = tree.list(sub).map((e) => e.name);
    return files.filter((f) => (f.endsWith('.sculta') && !files.includes(f.replace(/\.sculta$/, '.glb'))) || (f.endsWith('.glb') && !files.includes(f.replace(/\.glb$/, '.sculta')))).map((f) => `${sub}/${f} (no twin)`);
  });
}

/** Every dotted number of `o` below `prefix`. */
const leaves = (o, prefix) => Object.entries(o ?? {}).flatMap(([k, v]) => (typeof v === 'object' && v ? leaves(v, `${prefix}.${k}`) : typeof v === 'number' ? [`${prefix}.${k}`] : []));

function rulesRows(tree, paths, must) {
  const { limits, groups } = tree.m, noLimit = paths.filter((p) => !limits?.LIMITS[p]), noText = paths.filter((p) => !groups?.EXPLAIN[p]);
  must('rules', 'a limit per number', !noLimit.length, tree.at('src/sim/rules_limits.js', /export const LIMITS =/), noLimit.join(', '));
  must('rules', 'an admin text per number', !noText.length, tree.at('src/admin/groups.js', /export const EXPLAIN =/), noText.join(', '));
}

function unitRows(tree, id, must, add) {
  const { m } = tree, at = tree.at, K = m.kinds?.KINDS[id], R = m.rules?.RULES ?? {};
  must('rules', 'row in KINDS', !!K, at('src/sim/kinds.js', new RegExp(K ? `^ +${id}:` : 'export const KINDS =', 'm')));
  if (!K) { add('rules', 'the rest of the code', '?', 'no row in KINDS: nothing else is looked at'); return; }
  const same = m.kinds.UNIT_KINDS.filter((k) => m.kinds.KINDS[k].code === K.code);
  add('rules', 'track code', K.code >= 1 && K.code <= 31 && same.length === 1 ? 'ok' : 'WRONG', `${K.code}, 1 to 31, its own`);
  must('rules', `numbers in RULES.${id}`, !!R[id], at('src/sim/rules.js', new RegExp(R[id] ? `^ +${id}: \\{|^const ${id} =` : 'export const RULES =', 'm')));
  for (const t of ['cost', 'buildTime', 'vision']) must('rules', `RULES.${t}.${id}`, typeof R[t]?.[id] === 'number', at('src/sim/rules.js', new RegExp(`^  ${t}: \\{`, 'm')));
  const gone = ['wreckOwn', 'wreckEnemy', 'repairRate', 'stealth', 'size', 'push', 'weight'].filter((f) => typeof R[id]?.[f] !== 'number');
  must('rules', 'its own wreck value, repair rate, stealth, size, push strength and weight', !gone.length, at('src/sim/rules.js', /wreckOwn, wreckEnemy/), gone.join(', '));
  rulesRows(tree, [...leaves(R[id], id), ...['cost', 'buildTime', 'vision'].map((t) => `${t}.${id}`)], must);

  must('screen', 'display name', !!m.names?.UNIT_NAMES[id], at('src/ui/names.js', /UNIT_NAMES =/), m.names?.UNIT_NAMES[id] ?? '');
  must('screen', 'help text (buy button, How to play card)', !!m.help?.ROLE[id], at('src/ui/help.js', /export const ROLE =/));
  must('screen', 'health bar height', m.bars?.BAR_ABOVE[id] > 0, at('src/ui/health_bars.js', /const BAR_ABOVE =/), m.bars?.BAR_ABOVE[id] > 0 ? '' : 'falls back to the Jackal\'s');
  const camo = m.sides?.CAMO_KINDS.includes(id), kitCamo = new RegExp(`^CAMO_KINDS = \\{[^}]*"tank_${id}"`, 'm').test(tree.text('tools/blender/kit/tanks.py'));
  must('look', 'paint: camouflage or its own colours', camo || !!m.sides?.KIND_PAINT[id], at('src/ui/sides.js', /export const CAMO_KINDS/), camo ? 'camouflage' : m.sides?.KIND_PAINT[id] ? 'own colours' : 'drawn in the building paint');
  add('look', 'the kit paints it alike (text)', camo === kitCamo ? 'ok' : 'WRONG', '', at('tools/blender/kit/tanks.py', /^CAMO_KINDS =/m));
  must('look', 'mask loaded', m.tank?.tankMaskNames().includes(m.files.maskName(m.files.UNITS, id, 1)), at('src/render/tank_view.js', /const MASKED_KINDS =/));
  must('look', 'stand-in size HULL_DIMS (text)', new RegExp(`const HULL_DIMS = .*\\b${id}:`).test(tree.text('src/render/tank_view.js')), at('src/render/tank_view.js', /const HULL_DIMS =/));
  for (const t of ['GAUGE', 'BAND', 'LENGTH']) must('look', `track marks ${t}`, m.wear?.[t][id] > 0, at('src/render/wear_stamp.js', new RegExp(`export const ${t} =`)));
  if (K.gun === 'cannon') add('look', 'gun smoke (text)', new RegExp(`SHOT_SMOKE = .*'${id}'`).test(tree.text('src/render/combat_fx.js')) ? 'ok' : 'note', '', at('src/render/combat_fx.js', /export const SHOT_SMOKE/));

  soundRows(tree, K.shot, must, add);
  must('sound', 'engine top speed', m.ambience?.ENGINE_TOP[id] > 0, at('src/audio/ambience.js', /ENGINE_TOP =/));
  const loops = new Set((tree.json('assets/audio/manifest.json')?.sounds ?? []).map((s) => s.name));
  add('sound', 'engine loops', loops.has(`engine_idle_${K.engine}`) && loops.has(`engine_drive_${K.engine}`) ? 'ok' : 'note', loops.has(`engine_idle_${K.engine}`) ? K.engine : `engine '${K.engine}' has no loop: it drives without a sound`, at('src/audio/soundscape.js', /engine_idle_light/));

  const B = m.brain, buys = Object.entries(B?.BUY_KIND ?? {}).find(([, k]) => k === id)?.[0], seen = (B?.OBSERVATION ?? []).map((o) => o.name);
  // The model is not used until it is retrained (#251); until then a rule buys what it has no action for: {type: 'buy', kind: '<id>'} in one of these.
  const byRule = ['bot', 'bot_viper', 'bot_laser', 'bot_kestrel', 'bot_bomber', 'bot_radar'].find((f) => new RegExp(`type: 'buy', kind: '${id}'|return '${id}'`).test(tree.text(`src/sim/${f}.js`)));
  must('computer', 'a buy action', (!!buys && B.ACTIONS.includes(buys)) || !!byRule, at('src/sim/bot_brain.js', /export const BUY_KIND/), buys ?? (byRule ? `by a rule in ${byRule}.js (text)` : 'the computer never buys it'));
  const inputs = buys ? ['own', 'afford'].map((w) => [`${w}_${id}`, `${w}_${buys.slice(4)}`]).filter((names) => !names.some((n) => seen.includes(n))).map((n) => n[0]) : ['own', 'afford'];
  must('computer', 'model inputs: how many it has, can it pay', !inputs.length, at('src/sim/bot_brain.js', /export const OBSERVATION/), inputs.join(', '));
  schemaRow(tree, add);
  must('computer', 'a teacher rule (text)', new RegExp(`['.]${id}\\b`).test(tree.text('tools/ai/teacher.mjs')), 'tools/ai/teacher.mjs');
  const counted = new RegExp(`\\b${id}: 0`).test(tree.text('tools/balance.mjs').match(/\{ light: 0, [^}]*\}/)?.[0] ?? '');
  must('computer', 'counted in the balance run (text)', counted, at('tools/balance.mjs', /light: 0, heavy: 0/));
  add('computer', 'a case in the balance fights (text)', new RegExp(`const GAP = .*\\b${id}:`).test(tree.text('tools/balance.mjs')) ? 'ok' : 'note', '', at('tools/balance.mjs', /const GAP =/));
  const own = tree.list('tests').some((e) => e.name.includes(id) || e.name.includes((m.names?.UNIT_NAMES[id] ?? id).toLowerCase()));
  add('tests, text', 'a test file of its own', own ? 'ok' : 'note');
}

function buildingRows(tree, id, kind, must, add) {
  const { m } = tree, at = tree.at, S = m.structures?.STRUCTURES[kind], R = m.rules?.RULES ?? {}, hq = id === 'base_hq', old = hq && !S; // `old`: the HQ is not yet a structure (#232)
  if (!old) must('rules', 'row in STRUCTURE_MODEL', !!kind && (hq || !!m.files.STRUCTURE_MODEL[kind]), at('src/render/model_files.js', /export const STRUCTURE_MODEL/));
  if (!kind) { add('rules', 'the rest of the code', '?', 'no structure kind: nothing else is looked at'); return; }
  if (!old) {
    must('rules', 'row in STRUCTURES', !!S, at('src/sim/structures.js', new RegExp(S ? `^ +${kind}:` : 'export const STRUCTURES =', 'm')), S ? `${S.length} x ${S.width} m, ${S.height} high` : '');
  }
  const own = hq ? R.hq : R.structure?.[kind], base = hq ? 'hq' : `structure.${kind}`, see = R.vision?.[kind] !== undefined || !hq ? kind : 'base';
  const need = old ? ['hp'] : ['hp', 'cost', 'buildTime'], gone = need.filter((f) => typeof own?.[f] !== 'number');
  must('rules', `${need.join(', ')} in RULES.${base}`, !gone.length, at('src/sim/rules.js', hq ? /^  hq: \{/m : /^  structure: \{/m), gone.join(', '));
  must('rules', `RULES.vision.${see}`, typeof R.vision?.[see] === 'number', at('src/sim/rules.js', /^  vision: \{/m));
  rulesRows(tree, [...leaves(own, base), `vision.${see}`], must);
  if (!hq) {
    const g = m.groups?.groupOf('structure', kind);
    add('rules', 'admin group', g === 'Workshop' && kind !== 'workshop' ? 'WRONG' : 'ok', g, at('src/admin/groups.js', /export const groupOf/));
  }
  if (!old) {
    must('screen', 'display name', !!m.names?.STRUCTURE_NAMES[kind], at('src/ui/names.js', /STRUCTURE_NAMES =/), m.names?.STRUCTURE_NAMES[kind] ?? '');
    must('screen', 'help text (build card)', !!m.help?.STRUCTURE_ROLE[kind], at('src/ui/help.js', /export const STRUCTURE_ROLE =/));
  }
  const mask = m.files.maskName(m.files.BUILDINGS, id, 1), masks = [...(m.structureView?.structureMaskNames() ?? []), ...(m.base?.baseMaskNames() ?? [])];
  must('look', 'mask loaded', masks.includes(mask), hq ? at('src/render/base_view.js', /export function baseMaskNames/) : at('src/render/structure_view.js', /export function structureMaskNames/));
  if (S?.gun || hq) {
    must('look', 'weapon type', !!m.kinds?.STRUCTURE_WEAPON[kind], at('src/sim/kinds.js', /export const STRUCTURE_WEAPON/));
    if (!hq) soundRows(tree, m.kinds?.STRUCTURE_SHOTS[kind]?.shot ?? undefined, must, add);
  } else add('sound', 'shot', '-', 'it does not fire');
  if (!hq) {
    const word = id === 'workshop' ? 'place_workshop' : Object.entries(m.brain?.TURRET_OF ?? {}).find(([, k]) => k === kind)?.[0];
    const rule = new RegExp(`'${kind}'`).test(tree.text('src/sim/bot.js') + tree.text('src/sim/bot_build.js'));
    must('computer', 'the computer places it', (!!word && m.brain.ACTIONS.includes(word)) || rule, at('src/sim/bot_brain.js', /export const ACTIONS/), word ?? (rule ? 'by a rule in bot.js (text)' : ''));
    schemaRow(tree, add);
  }
}

function soundRows(tree, shot, must, add) {
  if (shot === null) { add('sound', 'shot', '-', 'it does not fire'); return; }
  const name = `shot_${shot}`, made = (tree.json('assets/audio/manifest.json')?.sounds ?? []).find((s) => s.name === name);
  must('sound', 'shot', !!made && made.files.every((f) => tree.has(`assets/audio/${f}`)), 'tools/audio/sounds.json', name);
  must('sound', 'a readable title (text)', new RegExp(`\\b${name}:`).test(tree.text('tools/audio/catalogue.mjs')), tree.at('tools/audio/catalogue.mjs', /export const TITLES/), name);
}

function schemaRow(tree, add) {
  const now = tree.m.brain?.schemaJson();
  if (now) add('computer', 'ai/ai_schema.json is up to date', tree.text('ai/ai_schema.json').trim() === now.trim() ? 'ok' : 'WRONG', `version ${tree.m.brain.SCHEMA_VERSION}`, 'run: node tools/ai/schema.mjs, then retrain (README)');
}

// ---- the report ----

/** The rows as text: a heading per part, a line per row; `gapsOnly` leaves out what is fine. */
export function format(title, rows, gapsOnly = false) {
  const out = [`== ${title}`];
  let part = '';
  for (const r of rows) {
    if (gapsOnly && !isGap(r)) continue;
    if (r.part !== part) out.push(`  ${part = r.part}`);
    out.push(`    ${r.status.padEnd(8)}${r.item}${r.detail ? `: ${r.detail}` : ''}${r.at && r.status !== 'ok' ? `  [${r.at}]` : ''}`);
  }
  const n = rows.filter(isGap).length;
  out.push(`  ${n ? `${n} to do` : 'complete'} (${rows.filter((r) => r.status === 'ok').length} ok)`);
  return out.join('\n');
}

async function main(argv) {
  const args = argv.slice(), take = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
  const r = args.indexOf('--root'), root = r < 0 ? HERE : path.resolve(args.splice(r, 2)[1]);
  const all = take('--all'), gapsOnly = take('--gaps'), json = take('--json');
  if (all === (args.length === 1)) { console.error('usage: node tools/check_unit.mjs <id> | --all [--gaps] [--json] [--root <dir>]'); return 2; }
  const tree = await openTree(root), known = idsOf(tree), targets = all ? known : known.filter((t) => t.id === args[0] || t.kind === args[0]);
  if (!targets.length) { console.error(`${args[0]}: no row in KINDS or STRUCTURE_MODEL and no model folder. A new one: start with .claude/skills/build-units/reference.md, and run this again once it has one of the two. Known: ${known.map((t) => t.id).join(', ')}`); return 1; }
  const results = targets.map((t) => ({ ...t, name: shownName(tree, t.group === tree.m.files.UNITS, t.id, t.kind) ?? 'no display name', rows: checkOne(tree, t) }));
  if (json) console.log(JSON.stringify({ broken: tree.broken, results }, null, 1));
  else {
    for (const b of tree.broken) console.log(`cannot import ${b}`);
    for (const t of results) console.log(`${format(`${t.id} (${t.name}, ${t.group})`, t.rows, gapsOnly)}\n`);
    if (all) for (const t of results) console.log(`${t.id.padEnd(14)}${t.name.padEnd(18)}${String(t.rows.filter(isGap).length).padStart(3)} to do`);
  }
  return tree.broken.length || results.some((t) => t.rows.some(isGap)) ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
