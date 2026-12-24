import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodePng } from '../src/world/png.js';
import {
  LEVEL_FORMAT, LEVEL_VERSION, GROUND, GROUND_SPEED, parseLevelJson, buildLevel, propBlocks,
  baseDistance, propColliders, sampleHeight, sampleNormal, raycastLevel,
} from '../src/world/level.js';
import { TANK_RADIUS, buildNavGrid, segmentClear, speedAt, regionAt, mudAt } from '../src/world/navgrid.js';
import { inflateNode, writePng, splitIdat } from '../tools/png_node.js';
import { fixtureLevel, levelFiles } from '../tools/level_fixture.js';

// ---------------------------------------------------------------------------
// Helpers

/** Deterministic bytes. */
function bytes(n, seed) {
  const out = new Uint8Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) { s = (s * 1664525 + 1013904223) >>> 0; out[i] = s >>> 24; }
  return out;
}

/** The decoded buffers buildLevel takes, from the files of a level folder. */
async function decodedBuffers(files) {
  const d = async (b) => decodePng(b, inflateNode);
  return {
    height: files.height,
    groundA: await d(files.png.groundA), groundB: await d(files.png.groundB),
    bake: await d(files.png.bake), shore: await d(files.png.shore),
    props: files.props, decals: files.decals,
  };
}

const small = fixtureLevel({ island: [60, 40], bases: [{ kind: 'bay', x: 50, z: 60, startRadius: 6 }, { kind: 'massif', x: 90, z: 60, startRadius: 6 }], pocket: false, rise: false });
const smallFiles = levelFiles(small);
const goodMeta = smallFiles.meta;
const goodBuffers = await decodedBuffers(smallFiles);

// ---------------------------------------------------------------------------
// Fixed values and PNG

test('fixed values', () => {
  assert.equal(LEVEL_FORMAT, 'wolfram-valley-level');
  assert.equal(LEVEL_VERSION, 1);
  assert.deepEqual(GROUND, ['grass', 'grass_dry', 'earth', 'path', 'mud', 'sand', 'sand_wet', 'rock']);
  assert.deepEqual(GROUND_SPEED, { path: 9, earth: 8, grass: 7, grass_dry: 7, sand: 5, sand_wet: 5, mud: 2.5, rock: 0 });
});

test('PNG round trip, RGB and RGBA, all filters', async () => {
  const w = 13, h = 9;
  for (const channels of [4, 3]) {
    const pixels = bytes(w * h * channels, channels);
    const expected = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      for (let c = 0; c < channels; c++) expected[i * 4 + c] = pixels[i * channels + c];
      if (channels === 3) expected[i * 4 + 3] = 255;
    }
    const filters = [0, 1, 2, 3, 4, (y) => y % 5, (y) => 4 - (y % 5)];
    for (const filter of filters) {
      const { bytes: png, idat } = writePng(w, h, pixels, { channels, filter });
      if (typeof filter === 'number') for (let y = 0; y < h; y++) assert.equal(idat[y * (w * channels + 1)], filter);
      for (const file of [png, splitIdat(png, 3)]) {
        const img = await decodePng(file, inflateNode);
        assert.equal(img.width, w); assert.equal(img.height, h);
        assert.deepEqual(img.data, expected, `channels ${channels}, filter ${filter}`);
      }
    }
  }
});

test('unsupported and broken PNGs are refused with a clear error', async () => {
  const { bytes: good } = writePng(4, 3, bytes(48, 9));
  const ihdr = (offset, value) => { const b = good.slice(); b[16 + offset] = value; return b; }; // IHDR data starts at byte 16
  const cases = {
    signature: (() => { const b = good.slice(); b[1] = 0; return b; })(),
    '16 bit': ihdr(8, 16),
    palette: ihdr(9, 3),
    grey: ihdr(9, 0),
    interlaced: ihdr(12, 1),
    truncated: good.subarray(0, good.length - 20),
    empty: new Uint8Array(0),
    'too wide for its data': (() => { const b = good.slice(); new DataView(b.buffer).setUint32(16, 5); return b; })(),
  };
  // A filter byte of 5 does not exist: rewrite the first filter byte of an uncompressed copy.
  {
    const raw = new Uint8Array(3 * 17); raw[0] = 5;
    const zlib = await import('node:zlib');
    const { bytes: base } = writePng(4, 3, new Uint8Array(48));
    const view = new DataView(base.buffer);
    const idatLen = view.getUint32(33);
    const deflated = new Uint8Array(zlib.deflateSync(raw));
    const out = new Uint8Array(base.length - idatLen + deflated.length);
    out.set(base.subarray(0, 37));
    new DataView(out.buffer).setUint32(33, deflated.length);
    out.set(deflated, 41);
    out.set(base.subarray(41 + idatLen), 41 + deflated.length);
    cases['bad filter'] = out;
  }
  for (const [what, file] of Object.entries(cases)) {
    await assert.rejects(decodePng(file, inflateNode), /^Error: Unsupported PNG: /, what);
  }
});

// ---------------------------------------------------------------------------
// The level files

test('a level round trips through its files', async () => {
  const L = fixtureLevel({
    island: [80, 50], pocket: false, rise: false,
    bases: [{ kind: 'bay', x: 60, z: 65, startRadius: 6 }, { kind: 'massif', x: 100, z: 65, startRadius: 6 }],
    hills: [{ x: 80, z: 60, h: 6, r: 12 }],
    paint: [{ ground: 'mud', x: 70, z: 70, r: 6 }, { ground: 'rock', x0: 90, z0: 50, x1: 96, z1: 54 }, { ground: 'path', x0: 40, z0: 64, x1: 120, z1: 66 }],
    props: [{ kind: 'pine_tall_a', x: 75, z: 50 }, { kind: 'bush_round_a', x: 85, z: 52, blocks: true }],
  });
  L.decals = [{ id: 'd0', kind: 'puddle_a', x: 70, z: 70, rot: 0.5, w: 4, d: 3 }];
  const files = levelFiles(L);
  const json = JSON.parse(files.json);
  assert.equal(json.height.nx, json.size[0] / 0.5 + 1);
  assert.equal(json.shore.nx, json.size[0] / 1 + 1);
  const back = buildLevel(parseLevelJson(files.json), await decodedBuffers(files));
  for (const k of ['name', 'minX', 'minZ', 'width', 'depth', 'bases', 'props', 'decals']) assert.deepEqual(back[k], L[k], k);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(back.sun[i] - L.sun[i]) < 1e-12);
  for (const k of ['height', 'ground', 'bake', 'shore']) {
    assert.equal(back[k].cell, L[k].cell, k); assert.equal(back[k].nx, L[k].nx, k); assert.equal(back[k].nz, L[k].nz, k);
  }
  assert.ok(back.height.data instanceof Float32Array);
  let worst = 0;
  for (let i = 0; i < L.height.data.length; i++) worst = Math.max(worst, Math.abs(back.height.data[i] - L.height.data[i]));
  assert.ok(worst < 0.005, `height off by ${worst}`);
  assert.deepEqual(back.ground.data, L.ground.data);
  assert.deepEqual(back.bake.data, L.bake.data);
  assert.deepEqual(back.shore.data, L.shore.data);
});

test('props.json: the blocks field is authoritative, otherwise the kind decides', () => {
  const props = { props: [
    { id: 'a', kind: 'pine_tall_a', x: 50, y: 1.5, z: 60, rot: 0, scale: 1, tint: [1, 1, 1], radius: 1.2 },
    { id: 'b', kind: 'bush_round_a', x: 52, y: 1.5, z: 60, rot: 0, scale: 1, tint: [1, 1, 1], radius: 0.9 },
    { id: 'c', kind: 'pine_tall_b', x: 54, y: 1.5, z: 60, rot: 0, scale: 1, tint: [1, 1, 1], radius: 1.2, blocks: false },
    { id: 'd', kind: 'bush_round_b', x: 56, y: 1.5, z: 60, rot: 0, scale: 1, tint: [1, 1, 1], radius: 0.9, blocks: true },
  ] };
  const L = buildLevel(parseLevelJson(JSON.stringify(goodMeta)), { ...goodBuffers, props });
  assert.deepEqual(L.props.map((p) => p.blocks), [true, false, false, true]);
});

test('props.json: colliders are optional, checked, and turn and scale with the prop', () => {
  const base = { id: 't', kind: 'rock_tor_a', x: 50, y: 1.5, z: 60, rot: 0, scale: 1, tint: [1, 1, 1], radius: 9 };
  const read = (p) => buildLevel(parseLevelJson(JSON.stringify(goodMeta)), { ...goodBuffers, props: { props: [p] } }).props[0];
  assert.equal(read(base).colliders, undefined);
  assert.deepEqual(read({ ...base, colliders: [[1, 2, 3]] }).colliders, [[1, 2, 3]]);
  for (const colliders of [[], 'x', [[1, 2]], [[1, 2, 0]], [[1, 'a', 2]], Array(17).fill([0, 0, 1])]) {
    assert.throws(() => read({ ...base, colliders }), /^Error: Invalid level: .*colliders/, JSON.stringify(colliders));
  }
  // Local +x points to (cos rot, -sin rot), local +z to (sin rot, cos rot), as three.js turns the model.
  const q = Math.PI / 2;
  const [c] = propColliders({ ...base, rot: q, scale: 2, colliders: [[3, 0, 1]] });
  assert.ok(Math.abs(c.x - 50) < 1e-9 && Math.abs(c.z - 54) < 1e-9 && c.r === 2, JSON.stringify(c));
  const [d] = propColliders({ ...base, rot: q, scale: 1, colliders: [[0, 3, 1]] });
  assert.ok(Math.abs(d.x - 53) < 1e-9 && Math.abs(d.z - 60) < 1e-9, JSON.stringify(d));
  assert.deepEqual(propColliders(base), [{ x: 50, z: 60, r: 9 }]);
});

test('which prop kinds block', () => {
  for (const k of ['pine_tall_a', 'pine_dense_b', 'rock_tor_a', 'rock_coast_c', 'cliff_a', 'cliff_corner_a', 'massif_a', 'ruin_tower']) assert.equal(propBlocks(k), true, k);
  for (const k of ['bush_round_a', 'boulder_a', 'stone_b', 'tuft_a', 'pebbles_a', 'rubble_a', 'scrap_car', 'bridge_old', 'unknown_thing']) assert.equal(propBlocks(k), false, k);
});

test('broken level files give a clear error', () => {
  const bad = (change) => { const m = structuredClone(goodMeta); change(m); return JSON.stringify(m); };
  const texts = {
    'not JSON': 'nope',
    empty: '{}',
    'an array': '[]',
    format: bad((m) => { m.format = 'other'; }),
    version: bad((m) => { m.version = 2; }),
    'one base': bad((m) => { m.bases = [m.bases[0]]; }),
    'two bays': bad((m) => { m.bases[1].kind = 'bay'; }),
    'base outside': bad((m) => { m.bases[1].x = 1e4; }),
    'base without start radius': bad((m) => { delete m.bases[0].startRadius; }),
    'height cell': bad((m) => { m.height.cell = 1; }),
    'height step': bad((m) => { m.height.step = 0.02; }),
    'height nx': bad((m) => { m.height.nx += 1; }),
    'no height file': bad((m) => { delete m.height.file; }),
    'no height min': bad((m) => { delete m.height.min; }),
    'one ground file': bad((m) => { m.ground.files = ['ground_a.png']; }),
    'ground channels': bad((m) => { m.ground.channels = [...m.ground.channels].reverse(); }),
    'ground cell': bad((m) => { m.ground.cell = 0.25; }),
    'bake cell': bad((m) => { m.bake.cell = 1; }),
    'bake clear step': bad((m) => { m.bake.clearStep = 0.2; }),
    'shore cell': bad((m) => { m.shore.cell = 0.5; }),
    'shore unit': bad((m) => { m.shore.unit = 1; }),
    'no props file': bad((m) => { delete m.props; }),
    'no decals file': bad((m) => { m.decals = ''; }),
    'zero width': bad((m) => { m.size[0] = 0; }),
    'negative depth': bad((m) => { m.size[1] = -10; }),
    'no size': bad((m) => { delete m.size; }),
    'no origin': bad((m) => { delete m.origin; }),
    'no sun': bad((m) => { delete m.sun; }),
    'view not three numbers': bad((m) => { m.view = [1, 2]; }),
    'view zero width': bad((m) => { m.view = [m.bases[0].x, m.bases[0].z, 0]; }),
    'view outside': bad((m) => { m.view = [1e4, m.bases[0].z, 130]; }),
    'ground colours no object': bad((m) => { m.groundColors = '#cfa566'; }),
    'ground colour of no channel': bad((m) => { m.groundColors = { snow: '#ffffff' }; }),
    'ground colour no #rrggbb': bad((m) => { m.groundColors = { sand: 'ochre' }; }),
    'ground contrast no object': bad((m) => { m.groundContrast = 0.5; }),
    'ground contrast of no channel': bad((m) => { m.groundContrast = { snow: 0.5 }; }),
    'ground contrast no number': bad((m) => { m.groundContrast = { sand: '0.5' }; }),
    'ground contrast above 2': bad((m) => { m.groundContrast = { sand: 2.5 }; }),
  };
  for (const [what, text] of Object.entries(texts)) assert.throws(() => parseLevelJson(text), /^Error: Invalid level: /, what);
  // The brief's own list.
  for (const text of ['nope', '{}', JSON.stringify({ ...goodMeta, version: 2 }), JSON.stringify({ ...goodMeta, bases: [goodMeta.bases[0]] }),
    JSON.stringify({ ...goodMeta, height: { ...goodMeta.height, cell: 1 } })]) {
    assert.throws(() => parseLevelJson(text), /^Error: Invalid level: /);
  }

  const meta = parseLevelJson(JSON.stringify(goodMeta));
  const g = goodBuffers;
  const smaller = (img) => ({ width: img.width - 1, height: img.height, data: img.data.subarray(0, (img.width - 1) * img.height * 4) });
  const buffers = {
    'short height': { ...g, height: new Uint8Array(10) },
    'long height': { ...g, height: new Uint8Array(g.height.length + 2) },
    'no height': { ...g, height: undefined },
    'ground A size': { ...g, groundA: smaller(g.groundA) },
    'ground B size': { ...g, groundB: smaller(g.groundB) },
    'bake size': { ...g, bake: smaller(g.bake) },
    'shore size': { ...g, shore: smaller(g.shore) },
    'ground data short': { ...g, groundA: { ...g.groundA, data: g.groundA.data.subarray(4) } },
    'ground weights': { ...g, groundB: { ...g.groundB, data: (() => { const d = g.groundB.data.slice(); d[0] = 9; return d; })() } },
    'props not a list': { ...g, props: { props: 3 } },
    'prop without kind': { ...g, props: { props: [{ id: 'a', x: 1, y: 0, z: 1, rot: 0, scale: 1, tint: [1, 1, 1], radius: 1 }] } },
    'prop with NaN': { ...g, props: { props: [{ id: 'a', kind: 'pine_a', x: 1, y: 0, z: null, rot: 0, scale: 1, tint: [1, 1, 1], radius: 1 }] } },
    'decals not a list': { ...g, decals: {} },
    'decal without size': { ...g, decals: { decals: [{ id: 'd', kind: 'puddle_a', x: 1, z: 1, rot: 0 }] } },
  };
  for (const [what, b] of Object.entries(buffers)) assert.throws(() => buildLevel(meta, b), /^Error: Invalid level: /, what);
  assert.throws(() => buildLevel(parseLevelJson(JSON.stringify(goodMeta)), { ...goodBuffers, height: new Uint8Array(10) }), /^Error: Invalid level: /);
  assert.doesNotThrow(() => buildLevel(meta, g));
});

// level.json "sites": the marked places for gameplay still being designed (build pads, the
// capture point, resource sites), optional, each {kind, x, z, r}.

/** goodMeta with `sites` set (or removed when undefined), as level.json text. */
function withSites(sites) {
  const m = structuredClone(goodMeta);
  if (sites === undefined) delete m.sites; else m.sites = sites;
  return JSON.stringify(m);
}

test('camera and field: absent gives null, valid ones load as given, broken ones are refused', () => {
  const load = (change) => {
    const m = structuredClone(goodMeta);
    change(m);
    return buildLevel(parseLevelJson(JSON.stringify(m)), goodBuffers);
  };
  const [x, z] = goodMeta.origin, [w, d] = goodMeta.size;
  const field = { minX: x + 5, maxX: x + w - 5, minZ: z + 5, maxZ: z + d - 5 };
  const set = load((m) => { m.camera = 'behind'; m.field = field; }), plain = load(() => {});
  assert.equal(set.camera, 'behind');
  assert.deepEqual(set.field, field);
  assert.equal(plain.camera, null);
  assert.equal(plain.field, null);
  assert.throws(() => load((m) => { m.camera = 'above'; }), /camera/);
  assert.throws(() => load((m) => { m.field = { ...field, maxX: field.minX }; }), /field/);
  assert.throws(() => load((m) => { m.field = { ...field, maxZ: z + d + 1 }; }), /field/);
  assert.throws(() => load((m) => { m.field = { minX: 1 }; }), /field/);
});

test('zoom: absent gives null, {min, max} loads as given, a broken one is refused (#293)', () => {
  const load = (change) => {
    const m = structuredClone(goodMeta);
    change(m);
    return buildLevel(parseLevelJson(JSON.stringify(m)), goodBuffers);
  };
  assert.equal(load(() => {}).zoom, null);
  assert.deepEqual(load((m) => { m.zoom = { min: 50, max: 250 }; }).zoom, { min: 50, max: 250 });
  assert.throws(() => load((m) => { m.zoom = { min: 250, max: 50 }; }), /zoom/);
  assert.throws(() => load((m) => { m.zoom = { min: 0, max: 50 }; }), /zoom/);
  assert.throws(() => load((m) => { m.zoom = [50, 250]; }), /zoom/);
});

test('sites: absent field gives an empty list', () => {
  const level = buildLevel(parseLevelJson(withSites(undefined)), goodBuffers);
  assert.deepEqual(level.sites, []);
});

test('sites: a valid list loads as given', () => {
  const [a, b] = goodMeta.bases;
  const sites = [
    { kind: 'build_pad', x: a.x + 10, z: a.z, r: 8 },
    { kind: 'capture', x: (a.x + b.x) / 2, z: a.z, r: 12.5 },
    { kind: 'resource', x: b.x - 10, z: b.z + 5, r: 6 },
  ];
  const level = buildLevel(parseLevelJson(withSites(sites)), goodBuffers);
  assert.deepEqual(level.sites, sites);
});

test('sites: rejects kind "tower"', () => {
  const s = { kind: 'tower', x: goodMeta.bases[0].x, z: goodMeta.bases[0].z, r: 8 };
  assert.throws(() => parseLevelJson(withSites([s])), /^Error: Invalid level: sites\[0\]\.kind/);
});

test('sites: rejects r of 0', () => {
  const s = { kind: 'capture', x: goodMeta.bases[0].x, z: goodMeta.bases[0].z, r: 0 };
  assert.throws(() => parseLevelJson(withSites([s])), /^Error: Invalid level: sites\[0\]\.r/);
});

test('sites: rejects a site outside the level', () => {
  const s = { kind: 'resource', x: goodMeta.origin[0] + goodMeta.size[0] + 50, z: goodMeta.bases[0].z, r: 6 };
  assert.throws(() => parseLevelJson(withSites([s])), /^Error: Invalid level: sites\[0\]\.x/);
  const t = { kind: 'resource', x: goodMeta.bases[0].x, z: Number.NaN, r: 6 };
  assert.throws(() => parseLevelJson(withSites([t])), /^Error: Invalid level: sites\[0\]\.z/);
});

// ---------------------------------------------------------------------------
// Height, picking and navigation

test('height sampling and picking', () => {
  const h = 8;
  const L = fixtureLevel({ hills: [{ x: 240, z: 140, h, r: 20 }] });
  assert.ok(Math.abs(sampleHeight(L, 240, 140) - (1.5 + h)) < 0.01);
  assert.ok(Math.abs(sampleHeight(L, 150, 200) - 1.5) < 0.01);
  assert.ok(Math.abs(sampleHeight(L, 1e5, 0) - (-6)) < 0.01, 'outside: the lowest value of the grid');
  // bilinear between nodes
  const a = sampleHeight(L, 230, 140), b = sampleHeight(L, 230.5, 140), mid = sampleHeight(L, 230.25, 140);
  assert.ok(Math.abs(mid - (a + b) / 2) < 1e-5);
  // normals
  const up = sampleNormal(L, 150, 200);
  assert.ok(Math.abs(up.x) < 1e-6 && Math.abs(up.y - 1) < 1e-6 && Math.abs(up.z) < 1e-6);
  const side = sampleNormal(L, 255, 140); // east flank: the normal leans east
  assert.ok(side.x > 0.2 && Math.abs(Math.hypot(side.x, side.y, side.z) - 1) < 1e-9);
  // picking
  const hit = raycastLevel(L, { x: 240, y: 100, z: 140 }, { x: 0, y: -1, z: 0 }, 500);
  assert.ok(hit && Math.abs(hit.y - (1.5 + h)) < 0.05 && Math.abs(hit.x - 240) < 1e-9);
  const slant = raycastLevel(L, { x: 200, y: 60, z: 180 }, { x: 0.3, y: -1, z: -0.2 }, 500);
  assert.ok(slant && Math.abs(slant.y - sampleHeight(L, slant.x, slant.z)) < 0.05);
  assert.equal(raycastLevel(L, { x: 240, y: 100, z: 140 }, { x: 0, y: 1, z: 0 }, 500), null);
  const sea = raycastLevel(L, { x: 10, y: 50, z: 10 }, { x: 0.1, y: -1, z: 0.1 }, 500);
  assert.ok(sea && Math.abs(sea.y) < 1e-9, 'over the sea the ray stops at the water');
  assert.ok(Math.abs(sea.x - 15) < 1e-6 && Math.abs(sea.z - 15) < 1e-6);
  assert.equal(raycastLevel(L, { x: 240, y: 100, z: 140 }, { x: 0, y: -1, z: 0 }, 50), null, 'too short');
});

test('navigation follows the ground', () => {
  // Strips across the island, each 16 m deep, west of a 1 in 3 hill, a rock patch and a cliff.
  const strips = ['path', 'earth', 'grass', 'grass_dry', 'sand', 'sand_wet', 'mud'];
  const paint = strips.map((ground, i) => ({ ground, x0: 140, x1: 200, z0: 60 + i * 16, z1: 76 + i * 16 }));
  paint.push({ ground: 'rock', x0: 220, z0: 60, x1: 240, z1: 80 });
  const L = fixtureLevel({ paint, hills: [{ x: 300, z: 100, h: 8, r: 20 }], cliffs: [{ x0: 250, z0: 170, x1: 290, z1: 200 }] });
  const nav = buildNavGrid(L);
  const at = (i) => speedAt(nav, 170, 68 + i * 16);
  for (let i = 0; i < strips.length; i++) assert.equal(at(i), GROUND_SPEED[strips[i]], strips[i]);
  assert.ok(at(0) > at(1) && at(1) > at(2) && at(2) > at(4) && at(4) > at(6) && at(6) > 0, 'path > earth > grass > sand > mud');
  assert.equal(mudAt(nav, 170, 68 + 6 * 16), 255);
  assert.equal(mudAt(nav, 170, 68), 0);
  // rock, water, cliff
  for (let x = 222; x <= 238; x += 2) for (let z = 62; z <= 78; z += 2) assert.equal(speedAt(nav, x, z), 0, `rock ${x},${z}`);
  assert.equal(speedAt(nav, 90, 95), 0, 'the deep pocket');
  assert.equal(speedAt(nav, 10, 10), 0, 'the sea');
  assert.equal(segmentClear(nav, { x: 270, z: 160 }, { x: 270, z: 185 }), false, 'up the cliff');
  assert.equal(segmentClear(nav, { x: 240, z: 185 }, { x: 270, z: 185 }), false, 'up the cliff from the side');
  assert.ok(speedAt(nav, 270, 185) > 0, 'the top of the block is flat');
  assert.notEqual(regionAt(nav, 270, 185), regionAt(nav, 270, 150), 'and cut off');
  // The hill really is 1 in 3 at its steepest, and stays open.
  let steepest = 0;
  for (let d = 0; d <= 40; d += 0.5) steepest = Math.max(steepest, Math.abs(sampleHeight(L, 300 + d + 0.25, 100) - sampleHeight(L, 300 + d - 0.25, 100)) / 0.5);
  assert.ok(steepest > 0.33 && steepest < 0.36, `steepest ${steepest}`);
  for (let x = 260; x <= 340; x += 2) for (let z = 60; z <= 140; z += 2) assert.ok(speedAt(nav, x, z) > 0, `hill ${x},${z}`);
  assert.ok(segmentClear(nav, { x: 260, z: 100 }, { x: 340, z: 100 }));
});

test('a slope steeper than the limit is blocked, a gentler one is open', () => {
  // Ramps along x inside the plateau, rising 0.85 and 1.05 m per metre to 10 m.
  const ramp = (x0, tan, z0, z1) => (x, z, h) => (z >= z0 && z <= z1 && x >= x0 ? h + Math.min(10, (x - x0) * tan) : h);
  const gentle = ramp(200, 0.85, 60, 100), steep = ramp(200, 1.05, 160, 200);
  const L = fixtureLevel({ shape: (x, z, h) => steep(x, z, gentle(x, z, h)) });
  const nav = buildNavGrid(L);
  assert.ok(segmentClear(nav, { x: 195, z: 80 }, { x: 215, z: 80 }), '0.85 is open');
  assert.equal(segmentClear(nav, { x: 195, z: 180 }, { x: 215, z: 180 }), false, '1.05 is blocked');
});

test('trees and rock formations block, bushes and stones do not', () => {
  const kinds = ['pine_tall_a', 'pine_dense_a', 'rock_tor_a', 'rock_coast_a', 'bush_round_a', 'boulder_a', 'stone_a', 'tuft_a', 'pebbles_a', 'rubble_a'];
  const props = kinds.map((kind, i) => ({ kind, x: 130 + (i % 5) * 40, z: i < 5 ? 100 : 180 }));
  const L = fixtureLevel({ props });
  const nav = buildNavGrid(L);
  for (const p of L.props) {
    const inner = p.radius + TANK_RADIUS - Math.SQRT2, outer = p.radius + TANK_RADIUS + Math.SQRT2;
    if (p.blocks) {
      for (let a = 0; a < 2 * Math.PI; a += 0.3) {
        assert.equal(speedAt(nav, p.x + Math.cos(a) * inner, p.z + Math.sin(a) * inner), 0, `${p.kind} inside`);
        assert.ok(speedAt(nav, p.x + Math.cos(a) * outer, p.z + Math.sin(a) * outer) > 0, `${p.kind} outside`);
      }
    } else {
      assert.ok(speedAt(nav, p.x, p.z) > 0, `${p.kind} does not block`);
    }
  }
  assert.deepEqual(L.props.map((p) => p.blocks), [true, true, true, true, false, false, false, false, false, false]);
});

test('baseDistance: 0 inside the footprint, metres to its edge outside, turned by the heading', () => {
  const b = { x: 10, z: 20, heading: 0, length: 12, width: 16 }; // 12 m along x, 16 m along z
  assert.equal(baseDistance(b, 10, 20), 0);
  assert.equal(baseDistance(b, 15.9, 27.9), 0);
  assert.ok(Math.abs(baseDistance(b, 10 + 6 + 2, 20) - 2) < 1e-9);
  assert.ok(Math.abs(baseDistance(b, 10, 20 + 8 + 3) - 3) < 1e-9);
  const t = { ...b, heading: Math.PI / 2 }; // now 12 m along z, 16 m along x
  assert.ok(Math.abs(baseDistance(t, 10 + 8 + 1, 20) - 1) < 1e-9);
  assert.equal(baseDistance(t, 10, 20 + 5.9), 0);
});
