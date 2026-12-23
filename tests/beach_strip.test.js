// Issue #34: narrow beach strips. The owner named one on island_03: the shore south-west of the massif base, between the
// coastal tor (rock_tor_c round (315, 218)) and the boulders in the surf (rock_coast_b round (304-337, 230-239)).
// It was closed because every cell of the sea's water body blocked, the wet beach above the sea surface (ground 0 to
// 0.3 m) included, and the tor's obstacles (collider + TANK_RADIUS) reach down to that beach. On dry ground alone (at or
// above WATER_LEVEL) the gap is 3.69 m free, less than the Bison's 3.7 m hull and the grid's 2 x TANK_RADIUS (3.8 m); with
// the wet beach it is 7.79 m free. navgrid.js now blocks the sea only below MAX_SHORE_DEPTH, so every kind drives it
// (widths from tools/blender/kit/tanks.py SPECS: Bison 3.7, Jackal 3.0, Hare 2.0 m).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { propColliders, sampleHeight } from '../src/world/level.js';
import { MAX_SHORE_DEPTH, TANK_RADIUS, WATER_LEVEL, buildNavGrid, speedAt } from '../src/world/navgrid.js';
import { createTank, createTrackLog, planRoute, stepDrive } from '../src/sim/drive.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { STRUCTURES, canPlace } from '../src/sim/structures.js';
import { pickSite } from '../src/sim/bot_build.js';
import { loadLevelFolder } from './helpers/level_folder.js';
import { hqMatch } from './helpers/hq.js';
import { lattice } from './helpers/spots.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRIP = { x0: 296, x1: 346, z0: 221, z1: 245 }; // the strip, seaward of the tor's centre line
const WEST = { x: 302, z: 224 }, EAST = { x: 338, z: 222 }; // open ground at its two ends
const PINCH = { x0: 313, x1: 317 }; // where the tor and the surf boulders come closest
const HULL_WIDTH = { heavy: 3.7, light: 3.0, buggy: 2.0 }; // metres, tanks.py SPECS

let cached = null;
async function island() {
  if (!cached) {
    const { level } = await loadLevelFolder('island_03');
    cached = { level, nav: buildNavGrid(level), before: buildNavGrid(level, { maxShoreDepth: -Infinity }) };
  }
  return cached;
}

/** The widest clearance (metres from the nearest blocking collider's edge) a path along the strip keeps, on ground >= minGround. */
function bottleneck(level, minGround) {
  const cols = level.props.filter((p) => p.blocks).flatMap((p) => propColliders(p))
    .filter((c) => c.x > STRIP.x0 - 10 && c.x < STRIP.x1 + 10 && c.z > STRIP.z0 - 10 && c.z < STRIP.z1 + 10);
  const st = 0.25, W = Math.round((STRIP.x1 - STRIP.x0) / st) + 1, H = Math.round((STRIP.z1 - STRIP.z0) / st) + 1;
  const clear = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = STRIP.x0 + i * st, z = STRIP.z0 + j * st;
    let m = Infinity;
    for (const c of cols) m = Math.min(m, Math.hypot(x - c.x, z - c.z) - c.r);
    clear[j * W + i] = sampleHeight(level, x, z) >= minGround ? m : -Infinity;
  }
  const at = (p) => Math.round((p.z - STRIP.z0) / st) * W + Math.round((p.x - STRIP.x0) / st);
  const joined = (t) => {
    const s = at(WEST), e = at(EAST);
    if (clear[s] < t || clear[e] < t) return false;
    const seen = new Uint8Array(W * H), stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const o = stack.pop();
      if (o === e) return true;
      const i = o % W;
      for (const n of [i > 0 ? o - 1 : -1, i < W - 1 ? o + 1 : -1, o - W, o + W]) {
        if (n >= 0 && n < W * H && !seen[n] && clear[n] >= t) { seen[n] = 1; stack.push(n); }
      }
    }
    return false;
  };
  let lo = 0, hi = 10;
  if (!joined(0)) return 0;
  for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (joined(m)) lo = m; else hi = m; }
  return lo;
}

test('island_03 beach strip: too narrow on dry ground alone, wide enough for every kind with the wet beach', async () => {
  const { level } = await island();
  const dry = bottleneck(level, WATER_LEVEL), shore = bottleneck(level, -MAX_SHORE_DEPTH);
  console.log(`# free width: ${(2 * dry).toFixed(2)} m on dry ground, ${(2 * shore).toFixed(2)} m with the shore`);
  assert.ok(dry < TANK_RADIUS, `dry ground alone keeps ${dry.toFixed(2)} m of clearance: the cause of #34`);
  assert.ok(shore > TANK_RADIUS + 1, `with the shore ${shore.toFixed(2)} m of clearance`);
  for (const [kind, w] of Object.entries(HULL_WIDTH)) assert.ok(2 * shore >= w + 2, `${kind} (${w} m) fits with a metre each side`);
});

test('island_03 beach strip: closed by the old sea rule, open now, and its pinch is beach above the sea surface', async () => {
  const { level, nav, before } = await island();
  for (const z of [226, 228]) {
    assert.equal(speedAt(before, 316, z), 0, `(316, ${z}) was blocked`);
    assert.ok(speedAt(nav, 316, z) > 0, `(316, ${z}) drives`);
    assert.ok(sampleHeight(level, 316, z) >= 0, `(316, ${z}) is above the sea surface`);
  }
  assert.equal(nav.region[0] === 0, true, 'the open sea still blocks');
});

test('island_03 beach strip: every kind drives along it both ways, on drivable ground', async () => {
  const { nav } = await island();
  for (const kind of Object.keys(HULL_WIDTH)) {
    const tank = createTank({ id: 1, side: 1, kind, x: WEST.x, z: WEST.z, heading: 0 });
    const tracks = createTrackLog();
    for (const goal of [EAST, WEST]) {
      assert.equal(planRoute(nav, tank, goal.x, goal.z).ok, true, `${kind}: a route to (${goal.x}, ${goal.z})`);
      let onStrip = false;
      for (let steps = 0; steps < 30 * 60 && tank.path; steps++) {
        stepDrive(nav, tank, 1, [], tracks);
        assert.ok(speedAt(nav, tank.x, tank.z) > 0, `${kind}: off drivable ground at (${tank.x.toFixed(1)}, ${tank.z.toFixed(1)})`);
        if (tank.x >= PINCH.x0 && tank.x <= PINCH.x1 && tank.z >= 225) onStrip = true;
      }
      assert.equal(tank.path, null, `${kind}: arrives at (${goal.x}, ${goal.z})`);
      assert.ok(onStrip, `${kind}: drove the strip seaward of the tor, not round it`);
    }
  }
});

test('island_03: the page and the server build byte-equal grids, the same on every build', async () => {
  const page = buildNavGrid((await loadLevelFolder('island_03')).level);
  const server = buildNavGrid(await loadLevelFromDisk(ROOT, 'island_03'));
  const again = buildNavGrid(await loadLevelFromDisk(ROOT, 'island_03'));
  const hash = (n) => crypto.createHash('sha256').update(Buffer.from(n.speed.buffer)).update(Buffer.from(n.region.buffer)).update(Buffer.from(n.mud.buffer)).update(Buffer.from(n.dry.buffer)).update(Buffer.from(n.sea.buffer)).digest('hex');
  assert.equal(hash(page), hash(server));
  assert.equal(hash(server), hash(again));
});

test('island_03: no building on the beach: the placement spots of every structure kind per side are exactly those of the grid before #34', async () => {
  const { level, nav, before } = await island();
  /** The spots of a lattice of `step` metres over the whole level where the ground carries each kind, per side. A refusal for its doors alone counts as a spot: they may open onto the beach, which drives now. */
  const spots = (grid, step, connect, strict) => {
    const m = hqMatch(level, { ...grid, speed: Float32Array.from(grid.speed), baseSpeed: Float32Array.from(grid.baseSpeed), region: Int32Array.from(grid.region) }, { mode: 'duel', seed: 1 });
    const out = {};
    for (const kind of Object.keys(STRUCTURES)) for (const side of [0, 1]) {
      out[`${kind}/${side}`] = lattice(level, step).filter((p) => [null, 'door'].includes(canPlace(m, side, kind, p.x, p.z, 0, { connect, strict }).reason)).map((p) => `${p.x},${p.z}`).join(' ');
    }
    out.bot = [0, 1].map((side) => JSON.stringify(pickSite(m, side, 'plant', 'behind'))).join(' '); // the computer's extensions stand against the HQ (#295); the Plant is sited
    return out;
  };
  for (const [step, connect, strict] of [[6, false, false], [6, false, true], [40, true, false]]) {
    const now = spots(nav, step, connect, strict), was = spots(before, step, connect, strict);
    for (const k of Object.keys(was)) assert.equal(now[k], was[k], `${k} (strict ${strict}): the same spots as before the shore opened`);
    for (const kind of Object.keys(STRUCTURES)) if ((step < 40 && !strict) || !STRUCTURES[kind].near) assert.ok(was[`${kind}/0`].length > 0, `there are spots for the ${kind}`); // #295, #400: the Plant, the turrets and the extensions keep to a small ring round the HQ, which a 40 m lattice or the strict gap may leave empty
  }
});
