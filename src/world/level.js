// A level: the hand-built island as plain data, read from a level folder that a Blender
// script exports (tools/blender). Pure JavaScript: this file parses and checks the files
// and answers questions about the ground (height, normal, picking); loading the files is the
// page's job, decoding the PNGs is png.js's.
//
// Coordinates: metres, Y up. A grid node (ix, iz) sits at (minX + ix * cell, minZ + iz * cell),
// so a grid over a level of width W has nx = W / cell + 1 nodes along X (the same along Z).
//
// The level folder:
//
// level.json
//   {
//     "format": "team-tanky-level", "version": 1, "name": "...",
//     "origin": [minX, minZ], "size": [width, depth],        metres, width and depth > 0
//     "sun": [x, y, z],                                      direction towards the sun
//     "height": {"file": "height.u16", "cell": 0.5, "nx", "nz", "min", "step": 0.01},
//     "ground": {"files": ["ground_a.png", "ground_b.png"], "cell": 0.5, "nx", "nz",
//                "channels": ["grass", "grass_dry", "earth", "path", "mud", "sand", "sand_wet", "rock"]},
//     "bake":   {"file": "bake.png", "cell": 0.5, "nx", "nz", "clearStep": 0.1},
//     "shore":  {"file": "shore.png", "cell": 1, "nx", "nz", "unit": 0.5},
//     "pathDir": {"file": "path_dir.png", "cell": 1, "nx", "nz"},   optional
//     "props": "props.json", "decals": "decals.json",
//     "bases": [{"kind": "bay" | "massif", "x", "z", "startRadius"}, ...]   exactly one of each
//     "view": [x, z, width]                                  optional: the opening view (focus
//                                                            on the level, width > 0 metres)
//     "camera": "behind"                                     optional: each side looks from behind its own
//                                                            start towards the other one
//     "field": {"minX", "maxX", "minZ", "maxZ"}              optional: the drivable rectangle of a level closed
//                                                            in by slopes; such a level needs no bay and no
//                                                            massif (level_check.js)
//     "groundColors": {"sand": "#rrggbb", ...}               optional: ground channels whose flat colour
//                                                            this level sets itself (terrain_view.js
//                                                            groundColorsOf); the textures stay the same
//     "groundContrast": {"sand_wet": 0.2, ...}              optional: how strongly a channel's texture shows on this
//                                                            level, 0 (flat colour) to 2 (terrain_view.js groundContrastOf)
//     "sites": [{"kind": "build_pad" | "capture" | "resource", "x", "z", "r"}, ...]
//                                                            optional: places kept flat (slope
//                                                            at most 0.1) and free of props but
//                                                            the small "detail" ones within r
//                                                            metres (r > 0, centre on the
//                                                            level), for gameplay still being
//                                                            designed; sorted by kind, then x,
//                                                            then z (level_lib site())
//   }
// height.u16   nx * nz little-endian Uint16, row by row (iz, then ix); metres = min + value * step.
// ground_a.png nx * nz RGBA: grass, grass_dry, earth, path.
// ground_b.png nx * nz RGBA: mud, sand, sand_wet, rock. The eight weights of a texel sum to 255.
// bake.png     nx * nz RGBA: R sun visibility, G sky visibility, B height above the ground at
//              which the sun ray clears the terrain, in steps of clearStep (0 to 25.5 m; the
//              builder refuses a level whose terrain shadow runs deeper), A unused.
// shore.png    nx * nz, R: signed distance to the waterline, 128 = waterline, one unit = 0.5 m,
//              positive on land. RGB or RGBA; only R is kept.
// path_dir.png (optional) nx * nz RGBA: the direction the worn paths run, for the path
//              texture's streaks; RG a doubled-angle vector, B a weight (src/world/path_dir.js).
// props.json   {"props": [{"id", "kind", "x", "y", "z", "rot", "scale", "tint": [r, g, b],
//              "radius", "blocks"?, "colliders"?, "detail"?}]}. `blocks` is authoritative when present;
//              without it the kind decides (propBlocks). `radius` bounds the prop's footprint.
//              `colliders` (optional, 1 to 16 entries) is the footprint of a prop made of
//              several boulders: [[dx, dz, r], ...] in the prop's own frame, turned by `rot`
//              and multiplied by `scale` like the model (propColliders gives them in metres
//              in the world); a blocking prop with colliders blocks those circles instead of
//              its radius. `detail` (optional, true or false) marks the small things the
//              level script's fill_detail() adds by rule (tufts, pebbles, stones): the game
//              draws them near the camera only (src/render/detail_view.js).
// decals.json  {"decals": [{"id", "kind", "x", "z", "rot", "w", "d"}]}.
// base_sites.json (optional, not exported by Blender: tools/base_sites.mjs writes it and the
//              owner may edit it) {"bases": [{"side", "x", "z", "heading"}, x2]}: where each
//              side's base building (base_hq, BASE_HQ metres) stands, one per side (0 and 1);
//              heading in radians as a tank's (atan2(dz, dx); the building's front, its apron,
//              points that way). The level's `baseSites` are then [side 0's, side 1's] with the
//              building's size added; without the file [] (no base building: the test levels).
//              The footprint blocks driving (navgrid.js); baseDistance measures to it. Props
//              that do not block (bushes, loose boulders, tufts...) under a footprint are left
//              out of the level's props, so they never poke through the building.
// scrap.json (optional, not exported by Blender: tools/scrap_layout.mjs writes it and the owner may edit it)
//              {"items": [{"kind", "x", "z", "heading"}]}: the neutral scrap lying on the island from the
//              start (kind in SCRAP_KINDS, the same as RULES.scrap; heading in radians). The level's `scrap` is
//              that list ([] without the file); createMatch (src/sim/match.js) turns it into wrecks with side null.
// PNG rows run from the top of the image = iz 0 = minZ.
//
// Every problem gives Error('Invalid level: <what and where>'), never half a world.

export const LEVEL_FORMAT = 'team-tanky-level';
export const LEVEL_VERSION = 1;
export const GROUND = ['grass', 'grass_dry', 'earth', 'path', 'mud', 'sand', 'sand_wet', 'rock'];
export const GROUND_SPEED = { path: 9, earth: 8, grass: 7, grass_dry: 7, sand: 5, sand_wet: 5, mud: 2.5, rock: 0 };

export const HEIGHT_CELL = 0.5, HEIGHT_STEP = 0.01;
export const GROUND_CELL = 0.5;
export const BAKE_CELL = 0.5, BAKE_CLEAR_STEP = 0.1;
export const SHORE_CELL = 1, SHORE_UNIT = 0.5;
export const PATH_DIR_CELL = 1;
export const SITE_KINDS = ['build_pad', 'capture', 'resource'];
export const BASE_SITES = 'base_sites.json'; // the optional file of the base buildings
export const SCRAP_FILE = 'scrap.json'; // the optional file of the neutral scrap
export const SCRAP_KINDS = ['heap', 'car', 'bars'];
/**
 * The base building (tools/blender/kit/power_buildings.py), metres: `length` along its heading (front to
 * back), `width` across, `height` of its collider (the command block's roof; for line of sight).
 */
export const BASE_HQ = { length: 12, width: 16, height: 3.6 };

/**
 * Prop kinds that are obstacles when props.json leaves `blocks` out: trees, cliff pieces, rock
 * formations, the huts and the tower ruin block (a bridge does not: its deck is ground); bushes, loose boulders (1 to 2 m), stones, tufts, pebbles and rubble do
 * not. Decided by the kind's prefix.
 */
const BLOCKING_PREFIXES = ['pine_', 'rock_tor_', 'rock_coast_', 'cliff_', 'massif_', 'hut_', 'ruin_',
  'palm_', 'house_', 'lighthouse', 'watchtower_', 'shipwreck', 'pier_']; // island_04's (#217)

/**
 * The circles a prop covers on the ground, in world metres: [{x, z, r}]. Its colliders turned
 * by `rot` about Y (local x points to (cos rot, -sin rot), local z to (sin rot, cos rot), as
 * three.js turns the model) and scaled; a prop without colliders is one circle of `radius`.
 */
export function propColliders(p) {
  if (!p.colliders) return [{ x: p.x, z: p.z, r: p.radius }];
  const c = Math.cos(p.rot), s = Math.sin(p.rot), k = p.scale;
  return p.colliders.map(([dx, dz, r]) => ({ x: p.x + k * (c * dx + s * dz), z: p.z + k * (-s * dx + c * dz), r: k * r }));
}

const TREE_PREFIXES = ['pine_', 'palm_'];

/**
 * True for a tree kind: the pines and the palms. The one test for it, in the match (felling, blasts, cover, sight, clearing
 * for a building) and in the view, so every tree falls, burns and gives cover by the same rules.
 */
export function isTreeKind(kind) {
  return TREE_PREFIXES.some((p) => kind.startsWith(p));
}

/** True when a prop of this kind is an obstacle for the tank (see BLOCKING_PREFIXES). */
export function propBlocks(kind) {
  return BLOCKING_PREFIXES.some((p) => kind.startsWith(p));
}

function invalid(what) {
  throw new Error(`Invalid level: ${what}`);
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isName = (v) => typeof v === 'string' && v.length > 0;

function num(v, where) {
  if (!isNumber(v)) invalid(`${where} must be a number`);
  return v;
}

function positive(v, where) {
  if (num(v, where) <= 0) invalid(`${where} must be above 0`);
  return v;
}

function same(v, fixed, where) {
  if (num(v, where) !== fixed) invalid(`${where} must be ${fixed}, not ${v}`);
  return v;
}

function vector(v, n, where) {
  if (!Array.isArray(v) || v.length !== n || !v.every(isNumber)) invalid(`${where} must be ${n} numbers`);
  return v;
}

/** Checks a grid entry: cell is fixed, nx and nz must match the level size. */
function grid(meta, key, cell, extra) {
  const g = meta[key];
  if (!isObject(g)) invalid(`level.json has no "${key}"`);
  same(g.cell, cell, `${key}.cell`);
  const [w, d] = meta.size;
  for (const [axis, size] of [['nx', w], ['nz', d]]) {
    const cells = size / cell;
    if (Math.abs(cells - Math.round(cells)) > 1e-6) invalid(`size ${size} m is not a whole number of ${key} cells (${cell} m)`);
    if (g[axis] !== Math.round(cells) + 1) invalid(`${key}.${axis} must be ${Math.round(cells) + 1} (size / cell + 1), not ${g[axis]}`);
  }
  extra(g);
  return g;
}

/** Parses and checks the text of level.json. Returns the parsed object (LevelMeta). */
export function parseLevelJson(text) {
  let meta;
  try {
    meta = JSON.parse(text);
  } catch (e) {
    invalid(`level.json is not JSON (${e.message})`);
  }
  if (!isObject(meta)) invalid('level.json is not an object');
  if (meta.format !== LEVEL_FORMAT) invalid(`format must be "${LEVEL_FORMAT}", not ${JSON.stringify(meta.format)}`);
  if (meta.version !== LEVEL_VERSION) invalid(`version must be ${LEVEL_VERSION}, not ${JSON.stringify(meta.version)}`);
  if (typeof meta.name !== 'string') invalid('name must be a string');
  vector(meta.origin, 2, 'origin');
  vector(meta.size, 2, 'size');
  positive(meta.size[0], 'size[0] (width)');
  positive(meta.size[1], 'size[1] (depth)');
  vector(meta.sun, 3, 'sun');
  if (Math.hypot(...meta.sun) === 0) invalid('sun must not be zero');

  grid(meta, 'height', HEIGHT_CELL, (g) => {
    if (!isName(g.file)) invalid('height.file is missing');
    num(g.min, 'height.min');
    same(g.step, HEIGHT_STEP, 'height.step');
  });
  grid(meta, 'ground', GROUND_CELL, (g) => {
    if (!Array.isArray(g.files) || g.files.length !== 2 || !g.files.every(isName)) invalid('ground.files must name two files');
    if (!Array.isArray(g.channels) || g.channels.length !== GROUND.length || g.channels.some((c, i) => c !== GROUND[i])) {
      invalid(`ground.channels must be ${JSON.stringify(GROUND)}`);
    }
  });
  grid(meta, 'bake', BAKE_CELL, (g) => {
    if (!isName(g.file)) invalid('bake.file is missing');
    same(g.clearStep, BAKE_CLEAR_STEP, 'bake.clearStep');
  });
  grid(meta, 'shore', SHORE_CELL, (g) => {
    if (!isName(g.file)) invalid('shore.file is missing');
    same(g.unit, SHORE_UNIT, 'shore.unit');
  });
  if (meta.pathDir !== undefined) {
    grid(meta, 'pathDir', PATH_DIR_CELL, (g) => {
      if (!isName(g.file)) invalid('pathDir.file is missing');
    });
  }
  if (!isName(meta.props)) invalid('props (the props file) is missing');
  if (!isName(meta.decals)) invalid('decals (the decals file) is missing');

  if (!Array.isArray(meta.bases) || meta.bases.length !== 2) invalid('there must be exactly two bases');
  const [minX, minZ] = meta.origin, [w, d] = meta.size;
  meta.bases.forEach((b, i) => {
    if (!isObject(b)) invalid(`bases[${i}] is not an object`);
    if (b.kind !== 'bay' && b.kind !== 'massif') invalid(`bases[${i}].kind must be "bay" or "massif", not ${JSON.stringify(b.kind)}`);
    num(b.x, `bases[${i}].x`); num(b.z, `bases[${i}].z`);
    positive(b.startRadius, `bases[${i}].startRadius`);
    if (b.x < minX || b.x > minX + w || b.z < minZ || b.z > minZ + d) invalid(`bases[${i}] at (${b.x}, ${b.z}) lies outside the level`);
  });
  if (meta.bases[0].kind === meta.bases[1].kind) invalid('the bases must be one bay and one massif');
  if (meta.view !== undefined) {
    vector(meta.view, 3, 'view');
    positive(meta.view[2], 'view[2] (width)');
    if (meta.view[0] < minX || meta.view[0] > minX + w || meta.view[1] < minZ || meta.view[1] > minZ + d) {
      invalid(`view focus (${meta.view[0]}, ${meta.view[1]}) lies outside the level`);
    }
  }
  if (meta.camera !== undefined && meta.camera !== 'behind') invalid(`camera must be "behind", not ${JSON.stringify(meta.camera)}`);
  if (meta.field !== undefined) {
    const f = meta.field;
    if (!isObject(f)) invalid('field must be an object');
    for (const k of ['minX', 'maxX', 'minZ', 'maxZ']) num(f[k], `field.${k}`);
    if (!(f.minX < f.maxX && f.minZ < f.maxZ)) invalid('field must have a width and a depth above 0');
    if (f.minX < minX || f.maxX > minX + w || f.minZ < minZ || f.maxZ > minZ + d) invalid('field lies outside the level');
  }
  if (meta.groundColors !== undefined) {
    if (!isObject(meta.groundColors)) invalid('groundColors must be an object');
    for (const [k, v] of Object.entries(meta.groundColors)) {
      if (!GROUND.includes(k) || !/^#[0-9a-f]{6}$/.test(v)) invalid(`groundColors: ${k}: ${JSON.stringify(v)} is not a ground channel with a #rrggbb colour`);
    }
  }
  if (meta.groundContrast !== undefined) {
    if (!isObject(meta.groundContrast)) invalid('groundContrast must be an object');
    for (const [k, v] of Object.entries(meta.groundContrast)) {
      if (!GROUND.includes(k) || !(Number.isFinite(v) && v >= 0 && v <= 2)) invalid(`groundContrast: ${k}: ${JSON.stringify(v)} is not a ground channel with a number from 0 to 2`);
    }
  }
  if (meta.sites !== undefined) {
    if (!Array.isArray(meta.sites)) invalid('sites must be a list');
    meta.sites.forEach((s, i) => {
      if (!isObject(s)) invalid(`sites[${i}] is not an object`);
      if (!SITE_KINDS.includes(s.kind)) invalid(`sites[${i}].kind must be one of ${SITE_KINDS.map((k) => `"${k}"`).join(', ')}, not ${JSON.stringify(s.kind)}`);
      num(s.x, `sites[${i}].x`); num(s.z, `sites[${i}].z`);
      if (s.x < minX || s.x > minX + w) invalid(`sites[${i}].x ${s.x} lies outside the level (${minX} to ${minX + w})`);
      if (s.z < minZ || s.z > minZ + d) invalid(`sites[${i}].z ${s.z} lies outside the level (${minZ} to ${minZ + d})`);
      positive(s.r, `sites[${i}].r`);
    });
  }
  return meta;
}

/** Checks a decoded PNG against its grid. */
function image(img, g, where) {
  if (!img || !(img.data instanceof Uint8Array)) invalid(`${where} is missing`);
  if (img.width !== g.nx || img.height !== g.nz) invalid(`${where} is ${img.width} x ${img.height}, expected ${g.nx} x ${g.nz}`);
  if (img.data.length !== g.nx * g.nz * 4) invalid(`${where} has ${img.data.length} bytes of pixels, expected ${g.nx * g.nz * 4}`);
  return img.data;
}

function list(file, key, where) {
  const items = Array.isArray(file) ? file : isObject(file) ? file[key] : undefined;
  if (!Array.isArray(items)) invalid(`${where} must hold a list "${key}"`);
  return items;
}

function readProp(p, i) {
  const where = `props.json props[${i}]`;
  if (!isObject(p)) invalid(`${where} is not an object`);
  if (!(isName(p.id) || isNumber(p.id))) invalid(`${where}.id is missing`);
  if (!isName(p.kind)) invalid(`${where}.kind is missing`);
  for (const k of ['x', 'y', 'z', 'rot', 'scale']) num(p[k], `${where}.${k}`);
  positive(p.radius, `${where}.radius`);
  vector(p.tint, 3, `${where}.tint`);
  if (p.blocks !== undefined && typeof p.blocks !== 'boolean') invalid(`${where}.blocks must be true or false`);
  if (p.detail !== undefined && typeof p.detail !== 'boolean') invalid(`${where}.detail must be true or false`);
  const out = {
    id: p.id, kind: p.kind, x: p.x, y: p.y, z: p.z, rot: p.rot, scale: p.scale, tint: [...p.tint],
    radius: p.radius, blocks: p.blocks ?? propBlocks(p.kind),
  };
  if (p.detail === true) out.detail = true;
  if (p.colliders !== undefined) {
    if (!Array.isArray(p.colliders) || p.colliders.length < 1 || p.colliders.length > 16) {
      invalid(`${where}.colliders must be a list of 1 to 16 circles`);
    }
    out.colliders = p.colliders.map((c, k) => {
      vector(c, 3, `${where}.colliders[${k}]`);
      positive(c[2], `${where}.colliders[${k}] radius`);
      return [c[0], c[1], c[2]];
    });
  }
  return out;
}

function readDecal(d, i) {
  const where = `decals.json decals[${i}]`;
  if (!isObject(d)) invalid(`${where} is not an object`);
  if (!(isName(d.id) || isNumber(d.id))) invalid(`${where}.id is missing`);
  if (!isName(d.kind)) invalid(`${where}.kind is missing`);
  for (const k of ['x', 'z', 'rot']) num(d[k], `${where}.${k}`);
  positive(d.w, `${where}.w`); positive(d.d, `${where}.d`);
  return { id: d.id, kind: d.kind, x: d.x, z: d.z, rot: d.rot, w: d.w, d: d.d };
}

/**
 * Builds the in-memory Level from a checked LevelMeta and the file contents:
 * {height: raw bytes of height.u16, groundA, groundB, bake, shore: decoded PNGs
 * ({width, height, data} as decodePng gives), pathDir: the decoded path_dir.png (only when
 * level.json names one), props: parsed props.json, decals: parsed decals.json}.
 *
 * Level = {name, minX, minZ, width, depth, sun: [x, y, z] (unit length),
 *   height: {cell, nx, nz, data: Float32Array metres},
 *   ground: {cell, nx, nz, data: Uint8Array, 8 weights per texel in GROUND order},
 *   bake: {cell, nx, nz, data: Uint8Array RGBA},
 *   shore: {cell, nx, nz, data: Uint8Array, the R channel, one byte per texel},
 *   pathDir: {cell, nx, nz, data: Uint8Array RGBA} or null when the level has none,
 *   props: Prop[], decals: Decal[], bases: [{kind, x, z, startRadius}, ...],
 *   view: {x, z, width} or null, sites: [{kind, x, z, r}, ...] (empty when level.json has none),
 * *   baseSites: [{side, x, z, heading, length, width, height}, ...] (see base_sites.json above)}
 * files.baseSites: the parsed base_sites.json, or null / undefined when there is none.
 * files.scrap: the parsed scrap.json, or null / undefined; level.scrap: [{kind, x, z, heading}, ...].
 */
export function buildLevel(meta, files) {
  if (!isObject(files)) invalid('no level files');
  const h = meta.height, nh = h.nx * h.nz;
  const raw = files.height;
  if (!(raw instanceof Uint8Array)) invalid(`${h.file} is missing`);
  if (raw.length !== nh * 2) invalid(`${h.file} has ${raw.length} bytes, expected ${nh * 2} (${h.nx} x ${h.nz} x 2)`);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const height = new Float32Array(nh);
  for (let i = 0; i < nh; i++) height[i] = h.min + view.getUint16(2 * i, true) * h.step;

  const g = meta.ground, ng = g.nx * g.nz;
  const a = image(files.groundA, g, g.files[0]), b = image(files.groundB, g, g.files[1]);
  const ground = new Uint8Array(ng * 8);
  for (let i = 0; i < ng; i++) {
    const o = i * 8, p = i * 4;
    ground[o] = a[p]; ground[o + 1] = a[p + 1]; ground[o + 2] = a[p + 2]; ground[o + 3] = a[p + 3];
    ground[o + 4] = b[p]; ground[o + 5] = b[p + 1]; ground[o + 6] = b[p + 2]; ground[o + 7] = b[p + 3];
    const sum = a[p] + a[p + 1] + a[p + 2] + a[p + 3] + b[p] + b[p + 1] + b[p + 2] + b[p + 3];
    if (sum !== 255) invalid(`ground weights at texel (${i % g.nx}, ${Math.floor(i / g.nx)}) sum to ${sum}, not 255`);
  }

  const bake = image(files.bake, meta.bake, meta.bake.file).slice();
  const s = meta.shore, sd = image(files.shore, s, s.file);
  const shore = new Uint8Array(s.nx * s.nz);
  for (let i = 0; i < shore.length; i++) shore[i] = sd[i * 4];

  let pathDir = null;
  if (meta.pathDir) {
    const p = meta.pathDir;
    pathDir = { cell: p.cell, nx: p.nx, nz: p.nz, data: image(files.pathDir, p, p.file).slice() };
  }

  const bases = baseSites(files.baseSites, meta);
  const props = list(files.props, 'props', 'props.json').map(readProp)
    .filter((p) => p.blocks || !bases.some((b) => propColliders(p).some((c) => baseDistance(b, c.x, c.z) <= c.r)));
  const sites = (meta.sites ?? []).map((s) => ({ kind: s.kind, x: s.x, z: s.z, r: s.r }));
  const decals = list(files.decals, 'decals', 'decals.json').map(readDecal);
  const sl = Math.hypot(...meta.sun);
  return {
    name: meta.name,
    minX: meta.origin[0], minZ: meta.origin[1], width: meta.size[0], depth: meta.size[1],
    sun: meta.sun.map((c) => c / sl),
    height: { cell: h.cell, nx: h.nx, nz: h.nz, data: height },
    ground: { cell: g.cell, nx: g.nx, nz: g.nz, data: ground },
    bake: { cell: meta.bake.cell, nx: meta.bake.nx, nz: meta.bake.nz, data: bake },
    shore: { cell: s.cell, nx: s.nx, nz: s.nz, data: shore },
    pathDir,
    props, decals,
    bases: meta.bases.map((x) => ({ kind: x.kind, x: x.x, z: x.z, startRadius: x.startRadius })),
    camera: meta.camera ?? null,
    field: meta.field ? { minX: meta.field.minX, maxX: meta.field.maxX, minZ: meta.field.minZ, maxZ: meta.field.maxZ } : null,
    groundColors: meta.groundColors ?? null,
    groundContrast: meta.groundContrast ?? null,
    view: meta.view ? { x: meta.view[0], z: meta.view[1], width: meta.view[2] } : null,
    sites,
    baseSites: bases,
    scrap: scrapItems(files.scrap, meta),
  };
}

/** The level's neutral scrap from scrap.json (see the header). */
function scrapItems(file, meta) {
  if (file === null || file === undefined) return [];
  return list(file, 'items', SCRAP_FILE).map((it, i) => {
    const where = `${SCRAP_FILE} item ${i}`;
    if (!isObject(it)) invalid(`${where} is not an object`);
    if (!SCRAP_KINDS.includes(it.kind)) invalid(`${where} kind must be one of ${SCRAP_KINDS.join(', ')}`);
    num(it.x, `${where} x`); num(it.z, `${where} z`); num(it.heading, `${where} heading`);
    if (it.x < meta.origin[0] || it.x > meta.origin[0] + meta.size[0] || it.z < meta.origin[1] || it.z > meta.origin[1] + meta.size[1]) invalid(`${where} lies off the level`);
    return { kind: it.kind, x: it.x, z: it.z, heading: it.heading };
  });
}

/** The level's base buildings from base_sites.json (see the header). */
function baseSites(file, meta) {
  if (file === null || file === undefined) return [];
  const where = BASE_SITES;
  const items = list(file, 'bases', where);
  if (items.length !== 2) invalid(`${where} must hold 2 bases, not ${items.length}`);
  const out = items.map((b, i) => {
    if (!isObject(b)) invalid(`${where} base ${i} is not an object`);
    if (b.side !== 0 && b.side !== 1) invalid(`${where} base ${i} side must be 0 or 1`);
    num(b.x, `${where} base ${i} x`); num(b.z, `${where} base ${i} z`); num(b.heading, `${where} base ${i} heading`);
    if (b.x < meta.origin[0] || b.x > meta.origin[0] + meta.size[0] || b.z < meta.origin[1] || b.z > meta.origin[1] + meta.size[1]) invalid(`${where} base ${i} lies off the level`);
    return { side: b.side, x: b.x, z: b.z, heading: b.heading, ...BASE_HQ };
  });
  if (out[0].side === out[1].side) invalid(`${where} needs one base per side`);
  return out.sort((a, b) => a.side - b.side);
}

/**
 * [lowest, highest] ground (sampleHeight) under the footprint of base site `b`, sampled every
 * 1 m and at the edges. The view stands the building on the highest (its plinth reaches below).
 */
export function baseGroundRange(level, b) {
  const c = Math.cos(b.heading), s = Math.sin(b.heading), hu = b.length / 2, hv = b.width / 2;
  let lo = Infinity, hi = -Infinity;
  for (let u = -hu; u <= hu + 1e-9; u += hu / Math.ceil(hu)) {
    for (let v = -hv; v <= hv + 1e-9; v += hv / Math.ceil(hv)) {
      const h = sampleHeight(level, b.x + u * c - v * s, b.z + u * s + v * c);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
  }
  return [lo, hi];
}

/**
 * Metres from (x, z) to the footprint of base site `b` ({x, z, heading, length, width}): 0 on
 * or inside it. Local x runs along the heading (the front at +length / 2).
 */
export function baseDistance(b, x, z) {
  const c = Math.cos(b.heading), s = Math.sin(b.heading), dx = x - b.x, dz = z - b.z;
  const u = Math.abs(dx * c + dz * s) - b.length / 2, v = Math.abs(-dx * s + dz * c) - b.width / 2;
  return Math.hypot(Math.max(u, 0), Math.max(v, 0));
}

// ---------------------------------------------------------------------------
// Questions about the ground

const ranges = new WeakMap(); // height data -> {min, max}

function heightRange(h) {
  let r = ranges.get(h.data);
  if (!r) {
    r = { min: Infinity, max: -Infinity };
    for (const v of h.data) { if (v < r.min) r.min = v; if (v > r.max) r.max = v; }
    ranges.set(h.data, r);
  }
  return r;
}

/**
 * Height of the ground at (x, z), exactly as the game draws it: each grid cell is split into
 * two triangles along its (i + 1, j)-(i, j + 1) diagonal, as the terrain mesh
 * (src/render/terrain_grid.js), and the height is linear inside each triangle. So props
 * placed with it neither float nor sink, even on cliffs where bilinear interpolation would
 * differ from the drawn surface by decimetres. Outside the grid: the lowest value of the grid.
 * tools/blender/level_lib.py sample_height does the same.
 */
export function sampleHeight(level, x, z) {
  const h = level.height;
  const u = (x - level.minX) / h.cell, v = (z - level.minZ) / h.cell;
  if (!(u >= 0 && v >= 0 && u <= h.nx - 1 && v <= h.nz - 1)) return heightRange(h).min;
  const i = Math.min(h.nx - 2, Math.floor(u)), j = Math.min(h.nz - 2, Math.floor(v));
  const fu = u - i, fv = v - j, o = j * h.nx + i, d = h.data;
  const h10 = d[o + 1], h01 = d[o + h.nx];
  if (fu + fv <= 1) return d[o] + (h10 - d[o]) * fu + (h01 - d[o]) * fv;
  const h11 = d[o + h.nx + 1];
  return h11 + (h01 - h11) * (1 - fu) + (h10 - h11) * (1 - fv);
}

/** Unit normal of the ground at (x, z), {x, y, z}, from central differences one cell either side. */
export function sampleNormal(level, x, z) {
  const e = level.height.cell;
  const gx = (sampleHeight(level, x + e, z) - sampleHeight(level, x - e, z)) / (2 * e);
  const gz = (sampleHeight(level, x, z + e) - sampleHeight(level, x, z - e)) / (2 * e);
  const l = Math.hypot(gx, 1, gz);
  return { x: -gx / l, y: 1 / l, z: -gz / l };
}

const RAY_STEP = 0.25; // metres between samples along a ray (half a height cell)

/**
 * First point where the ray from `origin` along `dir` meets the ground or the water surface
 * at y = 0, whichever comes first, within maxDist metres: {x, y, z}, or null.
 * Samples every RAY_STEP metres, then refines the crossing by bisection.
 */
export function raycastLevel(level, origin, dir, maxDist) {
  const l = Math.hypot(dir.x, dir.y, dir.z);
  if (!(l > 0) || !(maxDist > 0)) return null;
  const dx = dir.x / l, dy = dir.y / l, dz = dir.z / l;
  const surface = (x, z) => Math.max(0, sampleHeight(level, x, z));
  const above = (t) => origin.y + dy * t - surface(origin.x + dx * t, origin.z + dz * t);
  // Nothing on the level stands higher than its highest node; start where the ray comes down to it.
  const top = Math.max(0, heightRange(level.height).max);
  let t0 = 0;
  if (origin.y > top) {
    if (dy >= 0) return null;
    t0 = (origin.y - top) / -dy;
  }
  const end = Number.isFinite(maxDist) ? maxDist : t0 + 1e5;
  if (t0 > end) return null;
  if (above(t0) <= 0) return point(origin, dx, dy, dz, t0, surface);
  for (let t = t0; t < end;) {
    const next = Math.min(end, t + RAY_STEP);
    if (above(next) <= 0) {
      let a = t, b = next;
      for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (above(m) <= 0) b = m; else a = m; }
      return point(origin, dx, dy, dz, b, surface);
    }
    t = next;
  }
  return null;
}

function point(o, dx, dy, dz, t, surface) {
  const x = o.x + dx * t, z = o.z + dz * t;
  return { x, y: surface(x, z), z };
}
