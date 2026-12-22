// Props on the exported levels (Task 8): they stand on the drawn ground, their ids ascend,
// only trees, rock piles, cliff pieces and massifs block, and fill_detail() fills the small detail by its rules
// (C1 to C4). Also the pure helpers of the props and detail views (props_layout.js) and the
// cached shadow window (shadow_window.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildLevel, propColliders, sampleHeight, sampleNormal } from '../src/world/level.js';
import {
  bakeAt, buildDetailIndex, cellsInRect, detailKeep, groupBySector, hasFarModel, isDetail, propFamily, propLit,
  LOD_DISTANCE, LOD_MIN_DISTANCE, LOD_REFERENCE_HEIGHT, screenDistanceFor, SECTOR_SIZE, SECTOR_SIZES,
  farDistanceFor, FAR_MIN_DISTANCE, FAR_REFERENCE_DISTANCE,
} from '../src/render/props_layout.js';
import { nextShadowWindow, WINDOW_SCALE } from '../src/render/shadow_window.js';
import { loadLevelFolder } from './helpers/level_folder.js';

const BLOCKING = ['pine_', 'rock_tor_', 'rock_coast_', 'cliff_', 'massif_'];
const DETAIL_KINDS = ['tuft_', 'pebbles_', 'stone_'];
const has = (kind, prefixes) => prefixes.some((p) => kind.startsWith(p));

/** Ground weight 0..1 of channel c (GROUND order) at the nearest texel to (x, z). */
function weight(level, c, x, z) {
  const g = level.ground;
  const ix = Math.min(g.nx - 1, Math.max(0, Math.round((x - level.minX) / g.cell)));
  const iz = Math.min(g.nz - 1, Math.max(0, Math.round((z - level.minZ) / g.cell)));
  return g.data[(iz * g.nx + ix) * 8 + c] / 255;
}

test('kit_showcase: every prop stands on the ground within 0.02 m', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  let worst = 0;
  for (const p of level.props) {
    const d = Math.abs(p.y - sampleHeight(level, p.x, p.z));
    worst = Math.max(worst, d);
    assert.ok(d < 0.02, `prop ${p.id} (${p.kind}) at y ${p.y}, ground ${sampleHeight(level, p.x, p.z)}`);
  }
  console.log(`# ${level.props.length} props, worst ${worst.toFixed(4)} m off the ground`);
});

test('kit_showcase: prop ids are unique and ascending', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  const seen = new Set();
  for (let i = 0; i < level.props.length; i++) {
    const id = level.props[i].id;
    assert.ok(!seen.has(id), `id ${id} twice`);
    seen.add(id);
    if (i) assert.ok(id > level.props[i - 1].id, `id ${id} after ${level.props[i - 1].id}`);
  }
});

test('kit_showcase: only trees, rock piles, cliff pieces and massifs block', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  for (const p of level.props) {
    if (p.blocks) assert.ok(has(p.kind, BLOCKING), `prop ${p.id} (${p.kind}) blocks`);
    else assert.ok(!has(p.kind, BLOCKING), `prop ${p.id} (${p.kind}) does not block`);
  }
});

test('kit_showcase: fill_detail adds tufts, pebbles and stones, marked as detail, never blocking', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  const detail = level.props.filter(isDetail);
  for (const p of detail) {
    assert.ok(has(p.kind, DETAIL_KINDS), `detail prop ${p.id} is a ${p.kind}`);
    assert.equal(p.blocks, false);
  }
  const count = (prefix) => detail.filter((p) => p.kind.startsWith(prefix)).length;
  for (const prefix of DETAIL_KINDS) assert.ok(count(prefix) >= 100, `${count(prefix)} detail ${prefix}*`);
  console.log(`# detail: ${count('tuft_')} tufts, ${count('pebbles_')} pebbles, ${count('stone_')} stones; ${level.props.length - detail.length} other props`);
});

test('kit_showcase: tufts gather at grass and earth edges and along paths (C2)', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  const tufts = level.props.filter((p) => isDetail(p) && p.kind.startsWith('tuft_'));
  const near = (p, test) => {
    for (let dz = -3; dz <= 3; dz += 0.5) for (let dx = -3; dx <= 3; dx += 0.5) if (test(p.x + dx, p.z + dz)) return true;
    return false;
  };
  const atEdge = tufts.filter((p) => near(p, (x, z) => weight(level, 0, x, z) + weight(level, 1, x, z) > 0.5)
    && near(p, (x, z) => weight(level, 2, x, z) + weight(level, 3, x, z) > 0.5));
  assert.ok(atEdge.length >= 0.4 * tufts.length, `${atEdge.length} of ${tufts.length} tufts within 3 m of a grass/earth edge`);
});

test('kit_showcase: pebbles lie on earth and paths (C3)', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  const pebbles = level.props.filter((p) => isDetail(p) && p.kind.startsWith('pebbles_'));
  const onBare = pebbles.filter((p) => weight(level, 2, p.x, p.z) + weight(level, 3, p.x, p.z) >= 0.3);
  assert.ok(onBare.length >= 0.8 * pebbles.length, `${onBare.length} of ${pebbles.length} pebbles on earth or path`);
});

test('kit_showcase: stones lie around every rock pile on land, small bushes near trees (K4, C1)', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  const stones = level.props.filter((p) => p.kind.startsWith('stone_'));
  for (const tor of level.props.filter((p) => p.kind.startsWith('rock_tor_') && p.y > 0.3)) {
    const circles = propColliders(tor);
    const around = stones.filter((s) => circles.some((c) => Math.hypot(s.x - c.x, s.z - c.z) < c.r + 10));
    assert.ok(around.length >= 10, `${around.length} stones around tor ${tor.id}`);
  }
  const pines = level.props.filter((p) => p.kind.startsWith('pine_') && p.scale >= 0.7);
  const bushes = level.props.filter((p) => p.kind.startsWith('bush_'));
  const withBush = pines.filter((t) => bushes.some((b) => Math.hypot(b.x - t.x, b.z - t.z) < 7));
  assert.ok(withBush.length >= 0.25 * pines.length, `${withBush.length} of ${pines.length} pines with a bush within 7 m`);
});

test('kit_showcase: no 20 x 20 m area of open land is empty (C4)', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  // Occupancy on 5 m cells: a prop's centre, or any of its footprint circles.
  const C = 5, cols = Math.ceil(level.width / C), rows = Math.ceil(level.depth / C);
  const occ = new Uint8Array(cols * rows);
  const mark = (x0, z0, x1, z1) => {
    for (let r = Math.max(0, Math.floor((z0 - level.minZ) / C)); r <= Math.min(rows - 1, Math.floor((z1 - level.minZ) / C)); r++) {
      for (let c = Math.max(0, Math.floor((x0 - level.minX) / C)); c <= Math.min(cols - 1, Math.floor((x1 - level.minX) / C)); c++) occ[r * cols + c] = 1;
    }
  };
  for (const p of level.props) {
    mark(p.x, p.z, p.x, p.z);
    for (const c of propColliders(p)) if (p.colliders) mark(c.x - c.r * 0.7, c.z - c.r * 0.7, c.x + c.r * 0.7, c.z + c.r * 0.7);
  }
  const open = (x, z) => {
    if (sampleHeight(level, x, z) <= 0.45 || weight(level, 7, x, z) > 0.5) return false;
    const n = sampleNormal(level, x, z);
    return Math.hypot(n.x, n.z) / n.y < 0.9;
  };
  const empty = [];
  for (let iz = 0; iz + 4 <= rows; iz++) {
    for (let ix = 0; ix + 4 <= cols; ix++) {
      let busy = false;
      for (let r = iz; r < iz + 4 && !busy; r++) for (let c = ix; c < ix + 4; c++) if (occ[r * cols + c]) { busy = true; break; }
      if (busy) continue;
      const x0 = level.minX + ix * C, z0 = level.minZ + iz * C;
      let allOpen = true;
      for (let dz = 0; dz <= 20 && allOpen; dz += 2.5) for (let dx = 0; dx <= 20; dx += 2.5) if (!open(x0 + dx, z0 + dz)) { allOpen = false; break; }
      if (allOpen) empty.push(`(${x0}, ${z0})`);
    }
  }
  assert.deepEqual(empty, [], `empty 20 x 20 m areas of open land at ${empty.slice(0, 10).join(' ')}`);
});

test('a prop marked "detail" must say true or false', async () => {
  const { meta, files } = await loadLevelFolder('test_patch');
  const p = files.props.props[0];
  const read = (extra) => buildLevel(meta, { ...files, props: { props: [{ ...p, ...extra }] } }).props[0];
  assert.equal(read({ detail: true }).detail, true);
  assert.equal(read({ detail: false }).detail, undefined);
  assert.equal(read({}).detail, undefined);
  assert.throws(() => read({ detail: 'yes' }), /props\[0\]\.detail must be true or false/);
});

test('propLit: lit at the foot in open sun, shaded trunk and lit crown at a hill shadow edge', () => {
  assert.equal(propLit(0, 1, 0), 1, 'open sun, foot');
  assert.equal(propLit(0, 1, 12), 1, 'open sun, crown');
  // In a hill's shadow the sun clears the terrain 6 m up: the foot is as dark as the ground,
  // the trunk stays dark to about 5 m, the crown above 7 m is in the sun.
  assert.equal(propLit(6, 0, 0), 0);
  assert.equal(propLit(6, 0, 5), 0);
  assert.ok(propLit(6, 0, 6) > 0.45 && propLit(6, 0, 6) < 0.55);
  assert.equal(propLit(6, 0, 7), 1);
  // In the penumbra the foot keeps the ground's soft visibility.
  assert.equal(propLit(0.3, 0.6, 0), 0.6);
});

test('bakeAt: bilinear R, G and B (metres) under a point', () => {
  const data = new Uint8Array(3 * 3 * 4);
  const set = (i, j, r, g, b) => data.set([r, g, b, 255], (j * 3 + i) * 4);
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) set(i, j, 255, 255, 0);
  set(1, 1, 0, 128, 60);
  const level = { minX: 10, minZ: 20, bake: { cell: 0.5, nx: 3, nz: 3, data } };
  assert.deepEqual(bakeAt(level, 10.5, 20.5), { sun: 0, sky: 128 / 255, clear: 6 });
  const half = bakeAt(level, 10.25, 20.5);
  assert.ok(Math.abs(half.sun - 0.5) < 1e-9 && Math.abs(half.clear - 3) < 1e-9);
  assert.deepEqual(bakeAt(level, -100, -100), { sun: 1, sky: 1, clear: 0 }, 'outside: nearest edge texel');
});

test('groupBySector, buildDetailIndex and cellsInRect split props by place', () => {
  const level = { minX: -50, minZ: 0, width: 300, depth: 200 };
  const props = [
    { id: 1, kind: 'pine_tall_a', x: -40, z: 10 }, { id: 2, kind: 'pine_tall_a', x: 70, z: 10 },
    { id: 3, kind: 'bush_a', x: 80, z: 130 }, { id: 4, kind: 'pine_tall_a', x: 77.9, z: 127.9 },
  ];
  const sectors = groupBySector(level, props);
  assert.deepEqual(sectors.map((s) => s.key), ['0,0', '1,1']);
  assert.equal(sectors[0].kinds.get('pine_tall_a').length, 3, 'x 77.9 and z 127.9 is still in the first sector');
  assert.equal(sectors[1].minX, -50 + SECTOR_SIZE);
  assert.deepEqual([...sectors[1].kinds.keys()], ['bush_a']);
  const index = buildDetailIndex(level, props, 32);
  assert.equal(index.cols, 10);
  assert.equal(index.cells.get(0)[0].id, 1);
  const cells = cellsInRect(index, { minX: 60, minZ: 0, maxX: 90, maxZ: 40 });
  assert.deepEqual(cells, [3, 4, 13, 14]);
  assert.ok(cells.some((k) => index.cells.get(k)?.some((p) => p.id === 2)));
});

test('screenDistanceFor: none with full; with screen where a prop has the MacBook pixels at the 300 m switch', () => {
  for (const h of [0, 585, 780, 1800, 3000, NaN]) assert.equal(screenDistanceFor('full', h), Infinity, `full at ${h} px`);
  assert.equal(LOD_DISTANCE, 300);
  assert.equal(LOD_REFERENCE_HEIGHT, 1800);
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  // iPhone 16 in landscape at medium (390 CSS px x pixel-ratio cap 2), OnePlus 7 at low (cap 1.5)
  assert.ok(near(screenDistanceFor('screen', 390 * 2), 130));
  assert.ok(near(screenDistanceFor('screen', 390 * 1.5), 97.5));
  // portrait: the canvas is taller, a prop covers more pixels, so it switches further out
  assert.ok(near(screenDistanceFor('screen', 844 * 2), 300 * 1688 / 1800));
  // never beyond the designed switch, never under the floor; a bad height falls back to 300 m
  assert.equal(screenDistanceFor('screen', 1800), LOD_DISTANCE);
  assert.equal(screenDistanceFor('screen', 2880), LOD_DISTANCE);
  assert.equal(screenDistanceFor('screen', 100), LOD_MIN_DISTANCE);
  assert.equal(screenDistanceFor('screen', 0), LOD_DISTANCE);
  assert.equal(screenDistanceFor('screen', NaN), LOD_DISTANCE);
  // the pixels per metre at the switch are the MacBook's at 300 m
  const ppm = (heightPx, d) => heightPx / (2 * d * Math.tan(15 * Math.PI / 180));
  assert.ok(Math.abs(ppm(780, screenDistanceFor('screen', 780)) - ppm(1800, 300)) < 1e-9);
});

test('midShareOf (#357): on a phone the houses, pines and big rocks leave their near model sooner, the palms where they did', async () => {
  const { midShareOf, MID_EARLY, MID_KINDS } = await import('../src/render/props_layout.js');
  assert.ok(MID_EARLY >= 0.45 && MID_EARLY < 1, `${MID_EARLY}: nearer than 0.45 nobody compared the models`);
  for (const kind of MID_KINDS) assert.equal(midShareOf(kind), kind.startsWith('palm_') ? 1 : MID_EARLY, kind);
  // high has no mid models: its distance is Infinity, and so is any share of it
  assert.equal(screenDistanceFor('full', 1800) * MID_EARLY, Infinity);
});

test('props view (#357): the shader and the draw lists switch a kind at the same distance; the blobs go with the buildings, the bushes and stones keep the screen distance', () => {
  const src = fs.readFileSync(new URL('../src/render/props_view.js', import.meta.url), 'utf8');
  assert.match(src, /const midSwitch = \(share\) => Math\.min\(screenDistance \* share, lodDistance\)/);
  assert.match(src, /if \(role === 'nearS'\) return \[-Infinity, midSwitch\(share\), MID_BAND\]/); // the lists (refill)
  assert.match(src, /if \(role === 'mid'\) return \[midSwitch\(share\), lodDistance, LOD_BAND\]/);
  assert.match(src, /lodRange\(lod\.role, lod\.share\)/);
  assert.match(src, /role === 'nearS' \|\| role === 'mid' \? midSwitch\(m\.userData\.share\)/); // the uniform (applyLod)
  assert.match(src, /const smallSwitch = \(\) => Math\.min\(screenDistance, lodDistance\)/);
  assert.match(src, /split: \(\) => screenDistance \* MID_EARLY/);
  // the big blobs keep the fine grid on rock slopes, not under a house: it stands on levelled ground
  assert.match(src, /\['house_', \{ circle: 1\.15, strength: 0\.45, flat: true \}\]/);
  assert.match(src, /b\[2\] > BLOB_COARSE_MAX_RADIUS && !flat\[i\]/);
});

test('sector size per geometry level: 128 m full (high unchanged), larger with screen', () => {
  assert.equal(SECTOR_SIZES.full, SECTOR_SIZE);
  assert.equal(SECTOR_SIZE, 128);
  assert.equal(SECTOR_SIZES.screen, 512);
  const level = { minX: 0, minZ: 0, width: 1100, depth: 580 };
  const props = [];
  for (let x = 5; x < 1100; x += 50) for (let z = 5; z < 580; z += 50) props.push({ id: props.length + 1, kind: 'pine_tall_a', x, z });
  assert.equal(groupBySector(level, props).length, 9 * 5);
  const big = groupBySector(level, props, SECTOR_SIZES.screen);
  assert.equal(big.length, 3 * 2);
  assert.equal(big[1].minX, 512);
  assert.equal(big.reduce((n, s) => n + s.kinds.get('pine_tall_a').length, 0), props.length);
});

test('detailKeep keeps a fixed subset of about the asked density', () => {
  let kept = 0;
  for (let id = 1; id <= 10000; id++) if (detailKeep({ id }, 0.5)) kept++;
  assert.ok(kept > 4700 && kept < 5300, `${kept} of 10000 kept`);
  for (let id = 1; id <= 50; id++) assert.equal(detailKeep({ id }, 0.5), detailKeep({ id }, 0.5));
  for (let id = 1; id <= 50; id++) if (detailKeep({ id }, 0.3)) assert.ok(detailKeep({ id }, 0.5), 'low is a subset');
});

test('families and far models of the kit kinds', () => {
  assert.equal(propFamily('pine_dense_b'), 'foliage');
  assert.equal(propFamily('bush_c'), 'foliage');
  assert.equal(propFamily('rock_tor_a'), 'rock');
  assert.equal(propFamily('stone_a'), 'rock');
  assert.equal(propFamily('cliff_corner_a'), 'rock');
  assert.equal(propFamily('massif_small'), 'rock');
  assert.ok(hasFarModel('pine_tall_a') && hasFarModel('stone_b') && hasFarModel('rock_coast_a') && hasFarModel('cliff_top_a'));
  assert.ok(!hasFarModel('tuft_a') && !hasFarModel('rubble_b') && !hasFarModel('pebbles_a'));
  // the wrecks of the old salvage game, now loose props (#357): rust takes the planks' light, and there is no far file
  assert.equal(propFamily('scrap_car'), 'wood');
  assert.ok(!hasFarModel('scrap_car'));
});

test('nextShadowWindow: redrawn only after a quarter of the window, a 20 % zoom or a change', () => {
  const w = nextShadowWindow(null, { x: 100, z: 50 }, 100);
  assert.ok(w.redraw);
  assert.equal(w.radius, Math.ceil((100 * WINDOW_SCALE) / 16) * 16);
  const r = w.radius;
  assert.equal(nextShadowWindow(w, { x: 100 + 0.49 * r, z: 50 }, 100).redraw, false, 'small pan');
  assert.equal(nextShadowWindow(w, { x: 100, z: 50 }, 119).redraw, false, 'small zoom out');
  assert.equal(nextShadowWindow(w, { x: 100, z: 50 }, 84).redraw, false, 'small zoom in');
  const kept = nextShadowWindow(w, { x: 110, z: 50 }, 100, true);
  assert.ok(kept.redraw && kept.x === 100 && kept.radius === r, 'a change redraws the same window');
  const moved = nextShadowWindow(w, { x: 100 + 0.51 * r, z: 50 }, 100);
  assert.ok(moved.redraw && moved.x === 100 + 0.51 * r, 'a quarter of the width: a new window at the focus');
  assert.ok(nextShadowWindow(w, { x: 100, z: 50 }, 121).redraw, 'zoom out by more than 20 %');
  assert.ok(nextShadowWindow(w, { x: 100, z: 50 }, 82).redraw, 'zoom in by more than 20 %');
  // The screen never leaves the window between redraws.
  for (const [dx, vr] of [[0.5, 1.2], [-0.5, 1.2], [0.5, 1 / 1.2]]) {
    const n = nextShadowWindow(w, { x: 100 + dx * r, z: 50 }, 100 * vr);
    if (!n.redraw) assert.ok(Math.abs(dx * r) + 100 * vr <= n.radius + 1e-9);
  }
});

test('tankLodDistanceFor (#117): 300 m by default; ?tanklod=screen by the drawing height, as the trees mid switch', async () => {
  const { tankLodDistanceFor, LOD_DISTANCE: D } = await import('../src/render/props_layout.js');
  for (const h of [0, 585, 780, 1800, NaN]) assert.equal(tankLodDistanceFor(null, h), D);
  assert.equal(tankLodDistanceFor('fixed', 780), D);
  assert.ok(Math.abs(tankLodDistanceFor('screen', 780) - 130) < 1e-9);
  assert.equal(tankLodDistanceFor('screen', 1800), D);
  assert.equal(tankLodDistanceFor('screen', 3000), D, 'never beyond 300 m');
  assert.equal(tankLodDistanceFor('screen', 100), 60, 'the floor');
});

test('farDistanceFor (#210): fixed keeps 300 m; screen by drawing height, past the mid switch, floored and capped', () => {
  assert.equal(farDistanceFor('fixed', 786), LOD_DISTANCE);
  assert.equal(farDistanceFor('screen', 0), LOD_DISTANCE);
  assert.equal(farDistanceFor('screen', LOD_REFERENCE_HEIGHT), LOD_DISTANCE); // the laptop: capped at 300 m
  const phone = farDistanceFor('screen', 393 * 2); // an iPhone 16 in landscape at medium (pixel ratio cap 2)
  assert.ok(Math.abs(phone - FAR_REFERENCE_DISTANCE * 786 / LOD_REFERENCE_HEIGHT) < 1e-9);
  assert.ok(phone > 190 && phone < 200, `about 196 m, got ${phone}`);
  assert.ok(phone > screenDistanceFor('screen', 786)); // the mid models keep a band before the far ones
  assert.equal(farDistanceFor('screen', 100), FAR_MIN_DISTANCE);
});

test('lodLevelsAt: the level of detail a tree, rock and unit shows at a camera distance (#211)', async () => {
  const { lodLevelsAt } = await import('../src/render/props_layout.js');
  // laptop (high): fixed far switch at LOD_DISTANCE, no mid models, no impostors
  assert.deepEqual(lodLevelsAt(100), { trees: 'near', rocks: 'near', units: 'near' });
  assert.deepEqual(lodLevelsAt(LOD_DISTANCE), { trees: 'far', rocks: 'far', units: 'far' });
  // phone (medium, #210): mid 131 m, far 196 m, impostors 217 m, tanks at 300 m
  const phone = { mid: 131, far: 196, imp: 217, tank: LOD_DISTANCE };
  assert.deepEqual(lodLevelsAt(100, phone), { trees: 'near', rocks: 'near', units: 'near' });
  assert.deepEqual(lodLevelsAt(150, phone), { trees: 'mid', rocks: 'mid', units: 'near' });
  assert.deepEqual(lodLevelsAt(200, phone), { trees: 'far', rocks: 'far', units: 'near' });
  assert.deepEqual(lodLevelsAt(350, phone), { trees: 'imp', rocks: 'far', units: 'far' });
});

test('lod3DistancesFor (#238): by size on screen, from the phone at 80 m and 140 m; the far switch capped at the widest view on medium and low', async () => {
  const { lod3DistancesFor, viewDistanceFor, lodLevelsAt, PHONE_DRAW_HEIGHT, LOD3_PHONE_MID, LOD3_PHONE_FAR } = await import('../src/render/props_layout.js');
  const near = (a, b, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
  // the phone, 852 x 393 at the medium preset's pixel ratio 2: 80 and 140 m
  const phone = lod3DistancesFor('screen', 393 * 2, 852 / 393);
  assert.equal(PHONE_DRAW_HEIGHT, 786);
  assert.deepEqual(phone, { mid: LOD3_PHONE_MID, far: LOD3_PHONE_FAR });
  // the valley's views on that phone (#229: 50 to 200 m wide): 43, 78, 112 and 172 m from the focus
  const aspect = 852 / 393;
  const d = [50, 90, 130, 200].map((w) => viewDistanceFor(w, aspect));
  near(d[0], 43, 0.6); near(d[3], 172, 0.6);
  const level = (dist, sw) => lodLevelsAt(dist, { lod3: sw }).units3;
  assert.deepEqual(d.map((x) => level(x, phone)), ['near', 'near', 'mid', 'far']);
  // low (pixel ratio 1.5): the same pixels per metre, so nearer
  const low = lod3DistancesFor('screen', 393 * 1.5, aspect);
  near(low.mid, 60); near(low.far, 105);
  // a laptop (1600 x 900, ratio 2): the same pixels per metre, further out; on medium the far switch stops at the 200 m view, on high it may lie beyond
  const lapMedium = lod3DistancesFor('screen', 1800, 16 / 9), lapHigh = lod3DistancesFor('full', 1800, 16 / 9);
  near(lapMedium.far, viewDistanceFor(200, 16 / 9));
  assert.ok(lapMedium.mid < lapMedium.far && lapMedium.mid > LOD3_PHONE_MID);
  near(lapHigh.mid, 80 * 1800 / 786, 0.01); near(lapHigh.far, 140 * 1800 / 786, 0.01);
  assert.ok(lapHigh.far > viewDistanceFor(200, 16 / 9), 'high: the far model may stay out of use');
  for (const w of [50, 90, 130, 200]) assert.ok(level(viewDistanceFor(w, 16 / 9), lapMedium) !== undefined);
  assert.equal(level(viewDistanceFor(200, 16 / 9) + 0.1, lapMedium), 'far', 'medium on a laptop: the widest view shows the far model');
  assert.equal(level(viewDistanceFor(50, 16 / 9), lapMedium), 'near');
  // the readout: without lod3 the result is as before (units near or far only), with it units3 as well
  assert.deepEqual(lodLevelsAt(100), { trees: 'near', rocks: 'near', units: 'near' });
  assert.deepEqual(lodLevelsAt(100, { lod3: phone }), { trees: 'near', rocks: 'near', units: 'near', units3: 'mid' });
});
