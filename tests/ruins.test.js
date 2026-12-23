// The buildings' ruins (#255): their models (light, low, inside their footprint, closed where the rules say they block) and how a building falls (ruin_fall.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUILDINGS, RETIRED, RUINS, hasLod3, hasRuin, modelName, ruinMaskName, ruinName } from '../src/render/model_files.js';
import { FALL, createFalls, ownRuin } from '../src/render/ruin_fall.js';
import { COLLAPSE, FX_PRESET, HALL_HAZE, K, createFx, emitCollapse, setThin, stepFx } from '../src/render/combat_fx.js';
import { mulberry32 } from '../src/sim/rng.js';
import { INTERP_DELAY } from '../src/net/interp.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';
import { nodeTriangles, readGlb, readMask } from './helpers/glb.js';

const HALF = { plant: [5, 5], turret_gun: [2, 2], turret_rocket: [2, 2], base_hq: [6, 8], ext_wheeled: [5, 4], ext_tracked: [5, 4] };
const turret = (id) => id.startsWith('turret_'); // small: the head lies on its drum, so less low than a building, and a far model with less to leave out
const standing = (id, lod) => all(modelName(BUILDINGS, id, lod === 3 && !hasLod3(BUILDINGS, id) ? 2 : lod)); // without an lod3, lod2 is the far model
const nodes = (n) => readGlb(n).json.nodes.filter((x) => x.mesh !== undefined).map((x) => x.name);
const all = (n) => nodes(n).flatMap((x) => nodeTriangles(n, x));
const top = (tris) => Math.max(...tris.flatMap((t) => t.p.map((p) => p[1])));

/** The near standing model's highest point, with each node at its own place (a turret's head sits on a pivot). */
const standingTop = (id) => { const n = modelName(BUILDINGS, id, 1); return Math.max(...readGlb(n).json.nodes.filter((x) => x.mesh !== undefined).map((x) => top(nodeTriangles(n, x.name)) + (x.translation?.[1] ?? 0))); };

test('the kit names the same ruins as the game', () => {
  const kit = readFileSync(new URL('../tools/blender/kit/model_files.py', import.meta.url), 'utf8').match(/^RUINS = \(([^)]*)\)/m)[1];
  assert.deepEqual([...kit.matchAll(/"(\w+)"/g)].map((m) => m[1]).sort(), [...RUINS, ...RETIRED[BUILDINGS]].sort()); // #295: the retired ones stay in the kit
});

/** The highest point of the triangles over each cell of CELL metres: h(x, z). */
function heights(tris) {
  const CELL = 0.2, N = 100, h = new Float32Array(N * N);
  for (const { p: [a, b, c] } of tris) {
    const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    if (Math.abs(d) < 1e-9) continue;
    const lo = (k) => Math.floor(Math.min(a[k], b[k], c[k]) / CELL), hi = (k) => Math.ceil(Math.max(a[k], b[k], c[k]) / CELL);
    for (let i = lo(0); i <= hi(0); i++) for (let j = lo(2); j <= hi(2); j++) for (const [ox, oz] of [[0, 0], [0.5, 0.5]]) {
      const x = (i + ox) * CELL, z = (j + oz) * CELL;
      const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d, v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const k = (j + N / 2) * N + i + N / 2;
      h[k] = Math.max(h[k], a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]));
    }
  }
  return (x, z) => h[(Math.floor(z / CELL) + N / 2) * N + Math.floor(x / CELL) + N / 2] ?? 0;
}

for (const id of RUINS) {
  const [hx, hz] = HALF[id];
  test(`${id}: the ruin has one node, no player's colour, at most 40 % of the near model's triangles near and clearly fewer than the far one's far`, () => {
    for (const [lod, share] of [[1, 0.4], [3, turret(id) ? 0.8 : 0.6]]) {
      const tris = all(ruinName(id, lod)), whole = standing(id, lod);
      assert.deepEqual(nodes(ruinName(id, lod)), ['base']);
      assert.ok(tris.length <= whole.length * share, `lod${lod}: ${tris.length} of ${whole.length}`);
      assert.ok(tris.every((t) => t.part !== 6 && t.part !== 0), 'no player\'s colour, no side paint');
    }
  });

  test(`${id}: the ruin is clearly lower (a building about half as high), and stands inside its footprint with loose rubble up to 1 m outside it`, () => {
    for (const lod of [1, 3]) {
      const tris = all(ruinName(id, lod));
      assert.ok(top(tris) <= standingTop(id) * (turret(id) ? 0.8 : 0.56), `${top(tris)} m`);
      for (const t of tris) for (const p of t.p) if (p[1] > 0.15) assert.ok(Math.abs(p[0]) <= hx + 1 && Math.abs(p[2]) <= hz + 1, `${p}`);
    }
  });

  if (!turret(id)) test(`${id}: what the rules block looks blocked: hardly any bare floor to drive over, and no gap to shoot through straight across at a gun's height`, () => {
    for (const lod of [1, 3]) {
      const h = heights(all(ruinName(id, lod)));
      let bare = 0, cells = 0, open = 0, lines = 0;
      for (let x = -hx + 0.1; x < hx; x += 0.2) for (let z = -hz + 0.1; z < hz; z += 0.2) { cells++; if (h(x, z) < 0.35) bare++; }
      assert.ok(bare / cells < 0.22, `lod${lod}: ${(100 * bare / cells).toFixed(0)} % bare`);
      const across = (at, reach, half) => { for (let o = -reach + 0.5; o <= reach - 0.5; o += 0.2) { lines++; let m = 0; for (let s = -half; s < half; s += 0.1) m = Math.max(m, at(s, o)); if (m < 1.8) open++; } };
      across((s, o) => h(s, o), hz, hx); across((s, o) => h(o, s), hx, hz);
      if (id !== 'repair_bay') assert.ok(open / lines < 0.03, `lod${lod}: ${open} of ${lines} lines open`); // the bay is an open frame, standing and fallen: shots pass it
    }
  });

  if (turret(id)) test(`${id}: what the rules block looks blocked: hardly any bare floor in the 4 x 4 m`, () => {
    for (const lod of [1, 3]) { // a shot passes over it at a gun's height, in the rules too: they use the ruin's height (#234)
      const h = heights(all(ruinName(id, lod))); let bare = 0, cells = 0;
      for (let x = -1.9; x < 2; x += 0.2) for (let z = -1.9; z < 2; z += 0.2) { cells++; if (h(x, z) < 0.15) bare++; }
      assert.ok(bare / cells < (lod === 1 ? 0.22 : 0.3), `lod${lod}: ${(100 * bare / cells).toFixed(0)} % bare`);
    }
  });

  test(`${id}: the ruin's mask: 512 px, opaque, no camo`, async () => {
    const m = await readMask(`${ruinMaskName(id)}.png`);
    assert.deepEqual([m.width, m.height, m.colourType], [512, 512, 2]);
    for (let i = 0; i < m.data.length; i += 4) if (m.data[i] !== 0) assert.fail('R is not 0');
  });
}

const A = STRUCTURE_ID + 9, B = STRUCTURE_ID + 8;
const gone = (id) => [{ type: 'destroyed', id }];
/** Steps `s` from t0 to t1, calling `at` [[time, f]], and returns [burst times, when the ruin first showed, when the standing model was last drawn]. */
function play(falls, s, t0, t1, at = []) {
  const bursts = []; let shown = null, last = null, sink = 0;
  for (let k = 0; t0 + k / 60 <= t1; k++) {
    const t = t0 + k / 60;
    for (const [when, f] of at) if (Math.abs(t - when) < 1 / 120) f(t);
    const r = falls.step(s, t);
    if (r.burst) bursts.push(t);
    if (r.ruin) shown ??= t;
    if (r.standing) last = t;
    assert.ok(r.ruin || r.standing, 'always something there');
    // Down all the way, in steps of at most 4 % of its height: it never vanishes from one frame to the next. Not after a burst, it just is a ruin.
    if (bursts.length) { const now = r.standing ? r.sink : 1; assert.ok(now >= sink && now - sink < 0.04, `${sink} to ${now}`); sink = now; } else assert.equal(r.sink, 0);
  }
  return [bursts, shown, last];
}

test('a building that falls in sight: one burst, the ruin in the blast and the standing model down into it, whichever of the event and the list comes first', () => {
  for (const [event, list] of [[1, 1], [1, 1.25], [1 + INTERP_DELAY + 0.1, 1]]) {
    const falls = createFalls(), s = { id: A, ruin: false };
    const [bursts, shown, last] = play(falls, s, 0, 4, [[event, (t) => falls.onEvents(gone(A), t)], [list, () => { s.ruin = true; }]]);
    assert.equal(bursts.length, 1);
    assert.ok(Math.abs(bursts[0] - Math.max(event, list)) < 0.03);
    assert.ok(Math.abs(shown - bursts[0] - FALL.show) < 0.03);
    assert.ok(Math.abs(last - bursts[0] - FALL.drop) < 0.03);
  }
});

test('a ruin found later, remembered under the fog or after a reconnect: no burst', () => {
  const first = createFalls();
  assert.deepEqual(play(first, { id: A, ruin: true }, 0, 1), [[], 0, null], 'a ruin at first sight');
  const falls = createFalls(), s = { id: A, ruin: false };
  const [bursts, shown] = play(falls, s, 0, 3, [[1, () => { s.ruin = true; }]]);
  assert.deepEqual(bursts, [], 'the list alone: its event was dropped');
  assert.ok(shown - 1 < FALL.wait + 0.03);
  const late = createFalls(), m = { id: A, ruin: false }; // heard, but remembered as standing until the player comes back
  assert.deepEqual(play(late, m, 0, 20, [[1, (t) => late.onEvents(gone(A), t)], [15, () => { m.ruin = true; }]])[0], []);
  const other = createFalls(), o = { id: A, ruin: false };
  assert.deepEqual(play(other, o, 0, 3, [[1, (t) => { other.onEvents(gone(B), t); o.ruin = true; }]])[0], [], 'another building\'s event');
  falls.reset();
  assert.equal(falls.step({ id: A, ruin: false }, 5).ruin, false, 'a new match uses the ids again');
});

test('an HQ burns for `hold` seconds before it comes down, and falls in sight for a player who sees it for the first time', () => {
  const times = { ...FALL, hold: 1.8, patient: true };
  for (const known of [true, false]) {
    const falls = createFalls(times), s = { id: A, ruin: false }, ages = [];
    if (known) falls.step(s, 0);
    s.ruin = true;
    const [bursts, shown, last] = play({ step: (x, t) => { const r = falls.step(x, t); ages.push(r.age); return r; } }, s, 1, 6, [[1, (t) => falls.onEvents(gone(A), t)]]);
    assert.deepEqual(bursts, [1], known ? 'seen standing' : 'a ruin at first sight');
    assert.ok(Math.abs(shown - 1 - times.hold - times.show) < 0.03 && Math.abs(last - 1 - times.hold - times.drop) < 0.03);
    assert.ok(ages[0] === 0 && Math.abs(ages[60] - 1) < 1e-6 && ages.at(-1) === -1, 'its age while it falls');
  }
  const dropped = createFalls(times); // no event: the ruin, only a moment later
  const [bursts, shown] = play(dropped, { id: A, ruin: true }, 0, 1);
  assert.deepEqual(bursts, []);
  assert.ok(shown > 0 && shown < FALL.wait + 0.03);
});

test('a building without a ruin model, or whose model is not here yet, keeps the burnt one', () => {
  assert.deepEqual(['plant', 'ext_wheeled', 'ext_tracked', 'base_hq', 'turret_gun', 'house', 'workshop'].map((id) => ownRuin(id)), [true, true, true, true, true, false, false]);
  assert.equal(ownRuin('plant', false), false);
  assert.equal(hasRuin('house'), false);
});

test('emitCollapse: dust over the whole footprint and up the building when the ruin appears, inside its lanes on every preset', () => {
  for (const preset of Object.values(FX_PRESET)) {
    const fx = createFx({ scale: preset.scale });
    setThin(fx, 1);
    let s = 5; const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const b = { x: 100, z: 50, heading: 0.6, length: 14, width: 12, height: 12 };
    const born = emitCollapse(fx, b, 2, rand);
    assert.ok(born <= COLLAPSE.reduce((n, c) => n + c[1] * 1.7, 0) && born >= 40 * preset.scale);
    for (let t = 0; t < FALL.show; t += 1 / 60) stepFx(fx, 1 / 60, rand);
    const puffs = [...fx.matte.kind.keys()].filter((i) => fx.matte.kind[i] >= 0);
    assert.ok(puffs.length >= born * 0.9, 'nothing is gone yet');
    if (preset.scale < 1) continue;
    const c = Math.cos(b.heading), n = Math.sin(b.heading); let bare = 0, cells = 0;
    for (let u = -6.5; u <= 6.5; u += 1) for (let v = -5.5; v <= 5.5; v += 1) {
      cells++;
      if (!puffs.some((i) => fx.matte.size[i] > 2 && Math.hypot(fx.matte.x[i] - (b.x + u * c - v * n), fx.matte.z[i] - (b.z + u * n + v * c)) < fx.matte.size[i] / 2)) bare++;
    }
    assert.ok(bare / cells < 0.05, `${bare} of ${cells} m2 without dust`);
  }
});

test('a hall that goes up in the smoke of its HQ raises less haze on a phone, and all of it on a laptop (#385)', () => {
  const count = (preset, kind) => {
    const fx = createFx({ scale: FX_PRESET[preset].scale }), rand = mulberry32(3);
    setThin(fx, 1);
    emitCollapse(fx, { kind, x: 100, z: 50, heading: 0.6, length: 10, width: 8, height: 5.6 }, 2, rand);
    const of = (k) => [...fx.matte.kind].filter((n) => n === K[k]).length;
    return { haze: of('haze'), dust: of('dust'), dirt: of('dirt') };
  };
  for (const preset of ['medium', 'low']) {
    const plant = count(preset, 'plant'), hall = count(preset, 'extTracked');
    assert.ok(Math.abs(hall.haze - HALL_HAZE * plant.haze) <= 1 && hall.haze >= 4, `${preset}: ${hall.haze} of ${plant.haze}`);
    assert.deepEqual([hall.dust, hall.dirt], [plant.dust, plant.dirt], 'what rolls out over the ground and the clods stay');
  }
  assert.deepEqual(count('high', 'extWheeled'), count('high', 'plant'));
});
