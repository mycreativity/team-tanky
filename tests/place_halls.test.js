// Issue #400: the player places the halls (the HQ extensions), a little away from the HQ. The rules of it on the level played: where a hall may stand and where
// not (structures.js canPlace), today's place against the HQ's wall that stays allowed (extensionSpot), that units drive out of it wherever it stands and nothing is
// shut in, that it is a part of the one base there too (issue #385), where its outline starts (extensionPlace), and what the computer does with all that.
// The outline itself: tests/placing.test.js and tests/sandbox_build.test.js; two pages and the server: tests/server_match.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL, LEVELS, RETIRED_LEVELS } from '../src/net/levels.js';
import { baseDistance, baseGroundRange } from '../src/world/level.js';
import { buildNavGrid, cellIndex, regionAt, speedAt } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { LIMITS } from '../src/sim/rules_limits.js';
import { SIM_DT, bodyRadius, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, homeRegion, orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { orderAttack } from '../src/sim/combat.js';
import { AFTERMATH, stepAftermath } from '../src/sim/aftermath.js';
import { EXTENSIONS, HALLS_FALL, SQUARE, canPlace, damageStructure, extensionPlace, extensionSpot, footprint, frontDir, hqOf, orderBuild } from '../src/sim/structures.js';
import { DOORS_OF, doorPlane } from '../src/sim/doors.js';
import { mulberry32 } from '../src/sim/rng.js';
import { pickSite } from '../src/sim/bot_build.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { beside, giveBuilding, hqMatch, killHq } from './helpers/hq.js';

const ROOT = new URL('..', import.meta.url).pathname;
const level = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL);
const grid = buildNavGrid(level);
/** A copy of a grid: the match changes its own, and a new one from the level takes longer. */
const copy = (nav) => Object.fromEntries(Object.entries(nav).map(([k, v]) => [k, ArrayBuffer.isView(v) ? v.slice() : v]));
const fresh = (seed = 7) => { const m = createMatch(level, copy(grid), { mode: 'duel', seed }); m.money = [5e7, 5e7]; return m; };
const steps = (m, seconds, until = () => false) => { for (let i = 0; i < Math.round(seconds / SIM_DT) && !until(); i++) stepMatch(m); drainEvents(m); };
const structure = (m, r) => m.structures.find((s) => s.id === r.id);
/** Building `r` (orderBuild's answer) stands at once. */
const finish = (m, r) => { const s = structure(m, r); s.built = 1; s.hp = 1; return s; };
/** The centres of the whole squares round `c` within `reach` metres, where a building of `kind` can stand facing `dir`. */
function squaresRound(lv, kind, c, dir, reach) {
  const out = [];
  for (let z = c.z - reach; z <= c.z + reach; z += SQUARE) for (let x = c.x - reach; x <= c.x + reach; x += SQUARE) { const f = footprint(lv, kind, x, z, dir); if (Math.hypot(f.x - c.x, f.z - c.z) <= reach) out.push(f); }
  return out;
}
/** The places {x, z, dir} `side` may give a hall of `kind` now, in every direction (or only `dirs`). */
const places = (m, side, kind, { dirs = [0, 1, 2, 3], connect = false } = {}) => dirs.flatMap((dir) => squaresRound(m.level, kind, hqOf(m, side), dir, RULES.build.hallRadius + 6)
  .filter((f) => canPlace(m, side, kind, f.x, f.z, dir, { connect }).ok));
/** The gap in metres between two footprints that stand on the axes. */
const gapOf = (a, b) => { const h = (f, along) => ((f.dir % 2 === 0) === along ? f.length : f.width) / 2; return Math.max(Math.abs(a.x - b.x) - h(a, true) - h(b, true), Math.abs(a.z - b.z) - h(a, false) - h(b, false)); };
/** The point `d` metres in front of the door of hall `f` ({x, z, dir, heading}). */
const doorstep = (kind, f, d = 6) => { const p = doorPlane({ ...f, kind }, 0); return { x: p.x + p.nx * d, z: p.z + p.nz * d }; };
/** Whether `f` covers the squares of the place against the HQ: as it stood there before, or turned half round. */
const isSpot = (hq, kind, f) => { const at = extensionSpot(hq, kind); return f.x === at.x && f.z === at.z && f.dir % 2 === at.dir % 2; };

test('a hall may stand on every free spot within RULES.build.hallRadius, facing any way: only the ground, the HQ\'s walls and its own way out say no', () => {
  assert.equal(RULES.build.hallRadius, 24, 'about 12 m between the walls');
  const m = fresh();
  for (const side of [0, 1]) for (const kind of EXTENSIONS) {
    const hq = hqOf(m, side), count = [];
    for (const dir of [0, 1, 2, 3]) {
      let n = 0;
      for (const f of squaresRound(level, kind, hq, dir, 30)) {
        const at = `side ${side} ${kind} at (${f.x}, ${f.z}) facing ${dir}`, got = canPlace(m, side, kind, f.x, f.z, dir, { connect: false }), far = Math.hypot(f.x - hq.x, f.z - hq.z) > 24;
        if (far) { assert.equal(got.reason, 'far', at); continue; }
        // By hand, from the scope of the issue: against the HQ in today's place, or 4 m clear of it; flat, free ground with 2 m round it; 12 m of room for the units that come out.
        let ground = true;
        for (let z = f.z - 8; z <= f.z + 8; z += 1) for (let x = f.x - 8; x <= f.x + 8; x += 1) {
          const o = cellIndex(m.nav, x, z), cx = m.nav.minX + (o % m.nav.nx) * m.nav.cell, cz = m.nav.minZ + Math.floor(o / m.nav.nx) * m.nav.cell;
          if (baseDistance(f, cx, cz) <= 2 && !(grid.speed[o] > 0)) ground = false;
        }
        const [lo, hi] = baseGroundRange(level, f), step = doorstep(kind, f), out = speedAt(m.nav, step.x, step.z) > 0;
        const want = isSpot(hq, kind, f) || (gapOf(f, hq) >= 4 && ground && hi - lo <= RULES.build.maxTilt && out && baseDistance(hq, step.x, step.z) >= 12);
        assert.equal(got.ok, want, `${at}: ${got.reason}`);
        if (got.ok) n++;
      }
      count.push(n);
    }
    console.log(`# side ${side} ${kind}: ${count.join(' / ')} places facing 0 / 1 / 2 / 3 (the enemy is at ${hq.dir})`);
    assert.ok(Math.min(...count) >= 100, `side ${side} ${kind}: room in every direction, ${count}`);
  }
});

test('a hall is refused with its reason and nothing is paid or built: too far, too steep, too wet, against another building, on an enemy unit, before a door', () => {
  const lv = fixtureLevel({ hills: [{ x: 91, z: 168, h: 9, r: 7 }, { x: 91, z: 122, h: -1.7, r: 6 }] }), m = hqMatch(lv, buildNavGrid(lv), { mode: 'duel', seed: 1, back: 0 });
  m.tanks = []; m.money = [1e6, 1e6];
  const hq = hqOf(m, 0), no = (p, dir, reason, what) => {
    const money = m.money[0], count = m.structures.length;
    assert.deepEqual(orderBuild(m, 0, 'extWheeled', p.x, p.z, dir), { ok: false, reason }, what);
    assert.equal(m.money[0], money, `${what}: not paid`);
    assert.equal(m.structures.length, count, `${what}: nothing built`);
  };
  no(beside(hq, -26, 0), 2, 'far', '26 m behind the HQ');
  no(beside(hq, 0, 20), 3, 'steep', 'on a hillside');
  no(beside(hq, 0, -19), 0, 'water', 'in a pond');
  no(beside(hq, -1, -14), 0, 'building', 'two metres off the HQ\'s wall: neither against it nor clear of it');
  no(beside(hq, -17, 0), 0, 'door', 'its door on the HQ\'s back wall');
  m.tanks.push(createTank({ id: m.nextId++, side: 1, kind: 'light', x: hq.x - 16, z: hq.z }));
  stepMatch(m);
  no(beside(hq, -16, 0), 2, 'unit', 'on an enemy unit it sees');
  m.tanks = [];
  const plant = beside(hq, -18, 0);
  giveBuilding(m, 0, 'plant', plant.x, plant.z);
  no(beside(hq, -18, 13), 1, 'building', '3 m from a Plant');
});

test('beside the HQ, where it stood before, a hall is allowed on every level there is, for both sides: what an older app sends', async () => {
  for (const name of [...LEVELS.map((l) => l.name), ...RETIRED_LEVELS]) {
    const lv = name === DEFAULT_LEVEL ? level : await loadLevelFromDisk(ROOT, name), m = createMatch(lv, buildNavGrid(lv), { mode: 'duel', seed: 1 });
    m.money = [1e6, 1e6];
    for (const side of [0, 1]) for (const kind of EXTENSIONS) {
      const at = extensionSpot(hqOf(m, side), kind), r = orderBuild(m, side, kind, at.x, at.z, at.dir);
      assert.ok(r.ok, `${name} side ${side} ${kind}: ${r.reason}`);
      const s = structure(m, r);
      assert.deepEqual([s.x, s.z, s.dir], [at.x, at.z, at.dir]);
    }
    assert.deepEqual(m.money, [0, 1].map(() => 1e6 - RULES.structure.extWheeled.cost - RULES.structure.extTracked.cost));
  }
});

test('against the HQ a hall may be turned half round (the same squares, its door to the back), not a quarter: that would stand in the HQ', () => {
  for (const side of [0, 1]) for (const kind of EXTENSIONS) {
    const m = fresh(), at = extensionSpot(hqOf(m, side), kind), turned = (n) => canPlace(m, side, kind, at.x, at.z, (at.dir + n) % 4);
    assert.deepEqual([0, 1, 2, 3].map((n) => turned(n).reason), [null, 'building', null, 'building'], `side ${side} ${kind}`);
    const s = finish(m, orderBuild(m, side, kind, at.x, at.z, (at.dir + 2) % 4));
    drivesOut(m, s, WIDEST[kind], beside(hqOf(m, 1 - side), 24), `side ${side} ${kind}, its door to the back`);
  }
});

test('the HQ\'s own yard keeps no ground closed any more, and both places beside it are free for a Plant or a turret', () => {
  for (const side of [0, 1]) for (const kind of ['plant', 'gunTurret', 'rocketTurret']) {
    const m = fresh(), hq = hqOf(m, side), yard = beside(hq, 15, -5);
    assert.ok(canPlace(m, side, kind, yard.x, yard.z, hq.dir).ok, `side ${side}: a ${kind} before the yard`);
    for (const hall of EXTENSIONS) {
      const at = extensionSpot(hq, hall), p = beside(hq, -1, Math.sign(hall === 'extWheeled' ? -1 : 1) * (kind === 'plant' ? 17 : 14)); // as near to the wall as a Plant or a turret comes
      const r = canPlace(m, side, kind, p.x, p.z, hq.dir);
      assert.ok(r.ok, `side ${side}: a ${kind} on the place of the ${hall}: ${r.reason}`);
      assert.ok(orderBuild(m, side, kind, p.x, p.z, hq.dir).ok);
      assert.equal(canPlace(m, side, hall, at.x, at.z, at.dir).reason, 'building', 'then the hall does not fit there');
    }
  }
});

test('the second hall not in the first one\'s way out, nor the first in the second\'s; a Plant and a turret neither', () => {
  for (const side of [0, 1]) {
    const m = fresh(), hq = hqOf(m, side), behind = beside(hq, -18, 0), back = (hq.dir + 2) % 4; // the wheeled hall behind the HQ, its door away from it
    const w = finish(m, orderBuild(m, side, 'extWheeled', behind.x, behind.z, back)), money = m.money[side];
    for (const [kind, ahead, across] of [['plant', 12, 0], ['plant', 12, 8], ['plant', 7, 14], ['gunTurret', 14, 0], ['gunTurret', 10, 10], ['gunTurret', 6, -10]]) { // ahead of its front wall, and to the side of the way out
      const p = beside(w, w.length / 2 + ahead, across);
      assert.equal(canPlace(m, side, kind, p.x, p.z, hq.dir).reason, 'door', `side ${side}: a ${kind} ${ahead} m before its door, ${across} m to the side`);
    }
    // facing the first hall's flank, 4 m off it: free ground, but no room to come out
    const flank = beside(w, 0, 14), towards = (w.dir + 3) % 4;
    assert.equal(orderBuild(m, side, 'extTracked', flank.x, flank.z, towards).reason, 'door', `side ${side}: a hall that opens on the other one`);
    assert.equal(m.money[side], money);
    const free = places(m, side, 'extTracked');
    for (const f of free) {
      const a = doorstep('extWheeled', w), b = doorstep('extTracked', f);
      assert.ok(baseDistance(f, a.x, a.z) >= 12 && baseDistance(w, b.x, b.z) >= 12, `side ${side}: (${f.x}, ${f.z}) facing ${f.dir} leaves both ways out free`);
    }
    assert.ok(free.length > 100, `side ${side}: ${free.length} places left for the second`);
  }
});

test('own units where a hall is placed do not refuse it: they drive out from under it and stand free, and still take orders', () => {
  for (const side of [0, 1]) for (const [ahead, across, turn] of [[-18, 0, 2], [-1, side ? 12 : -12, 0], [18, 2, 0]]) {
    const m = fresh(), hq = hqOf(m, side), kind = side ? 'extTracked' : 'extWheeled', p = beside(hq, ahead, across);
    const units = [['heavy', -1, 0], ['buggy', 3, 4]].map(([k, x, z]) => { const t = createTank({ id: m.nextId++, side, kind: k, x: p.x + x, z: p.z + z }); m.tanks.push(t); return t; });
    const r = orderBuild(m, side, kind, p.x, p.z, (hq.dir + turn) % 4), s = structure(m, r);
    assert.ok(r.ok, `(${ahead}, ${across}): ${r.reason}`);
    assert.ok(units.some((t) => baseDistance(s, t.x, t.z) === 0), 'they stood under it');
    steps(m, 8);
    for (const t of units) assert.ok(t.hp > 0 && baseDistance(s, t.x, t.z) > 1 && baseDistance(hq, t.x, t.z) > 1, `(${ahead}, ${across}): the ${t.kind} stands outside`);
    const to = beside(hq, 40, 0);
    assert.ok(orderMove(m, side, units.map((t) => t.id), to.x, to.z).ok);
    steps(m, 14);
    for (const t of units) assert.ok(Math.hypot(t.x - to.x, t.z - to.z) < 12, `(${ahead}, ${across}): the ${t.kind} came where it was sent`);
  }
});

/** Lets the hall `s` drive out a unit of `kind` and returns it: out of its door, on ground that joins the side's home, and able to drive on to `to`. */
function drivesOut(m, s, kind, to, what) {
  s.build.ready.push(kind);
  let t = null;
  steps(m, 14, () => { t ??= m.tanks.find((k) => k.exit?.building === s.id); return !!t && !t.exit; });
  assert.ok(t, `${what}: a ${kind} comes`);
  assert.ok(!t.exit, `${what}: the ${kind} is out`);
  assert.ok(baseDistance(s, t.x, t.z) > bodyRadius(t) - 0.6, `${what}: clear of its hall`);
  assert.ok(speedAt(m.nav, t.x, t.z) > 0 && regionAt(m.nav, t.x, t.z) === homeRegion(m, m.nav, s.side), `${what}: on ground that joins the HQ's`);
  const r = orderMove(m, s.side, [t.id], to.x, to.z);
  assert.ok(r.ok, `${what}: the ${kind} drives on (${r.reason})`);
  return t;
}
/** The widest unit of each hall: the Scorpion's truck, and the Rhino. */
const WIDEST = { extWheeled: 'artillery', extTracked: 'breaker' };

test('units drive out of a hall in every place it may stand on the level played, and go on to the enemy; no place shuts in the HQ or a unit', () => {
  let all = 0, driven = 0;
  for (const side of [0, 1]) {
    const start = fresh(), foe = baseOf(level, 1 - side), front = beside(hqOf(start, 1 - side), 24);
    for (const kind of EXTENSIONS) {
      const free = places(start, side, kind);
      // The check that looks for ways that are cut off passes every one of them: with only the HQ there nothing can be shut in on this level.
      for (const f of free) { all++; assert.ok(canPlace(start, side, kind, f.x, f.z, f.dir).ok, `side ${side} ${kind} (${f.x}, ${f.z}) facing ${f.dir}`); }
      for (let i = side; i < free.length; i += 23) { // every 23rd is driven (all of them once, by hand: see the issue)
        const f = free[i], m = fresh(), s = finish(m, orderBuild(m, side, kind, f.x, f.z, f.dir));
        assert.deepEqual([s.x, s.z, s.dir], [f.x, f.z, f.dir]);
        drivesOut(m, s, WIDEST[kind], front, `side ${side} ${kind} at (${f.x}, ${f.z}) facing ${f.dir}`);
        assert.ok(regionAt(m.nav, front.x, front.z) === homeRegion(m, m.nav, side) && homeRegion(m, m.nav, side) > 0 && foe, 'both bases on one ground');
        driven++;
      }
    }
  }
  console.log(`# ${all} places, ${driven} driven out of`);
});

test('whole bases as players may build them (both halls, two Plants and four turrets anywhere they are allowed): every hall lets its units out to the enemy', () => {
  const free = [];
  for (let seed = 1; seed <= 24; seed++) {
    const side = seed % 2, m = fresh(seed), rng = mulberry32(seed * 977), hq = hqOf(m, side), front = beside(hqOf(m, 1 - side), 24), halls = [];
    for (const kind of ['extWheeled', 'extTracked', 'plant', 'gunTurret', 'plant', 'gunTurret', 'rocketTurret', 'rocketTurret']) {
      let r = null;
      for (let i = 0; i < 400 && !r?.ok; i++) {
        const a = rng() * 2 * Math.PI, d = 8 + rng() * (EXTENSIONS.includes(kind) ? 16 : 32);
        r = orderBuild(m, side, kind, hq.x + Math.cos(a) * d, hq.z + Math.sin(a) * d, Math.floor(rng() * 4));
      }
      assert.ok(r.ok, `seed ${seed}: room for the ${kind}`);
      const s = finish(m, r);
      if (EXTENSIONS.includes(kind)) halls.push(s);
    }
    for (const s of halls) drivesOut(m, s, WIDEST[s.kind], front, `seed ${seed}: ${s.kind} at (${s.x}, ${s.z}) facing ${s.dir}`);
    free.push(places(m, 1 - side, 'extWheeled', { dirs: [frontDir(level, 1 - side)] }).length);
  }
  assert.ok(free.every((n) => n > 100), 'what one side builds takes nothing from the other');
});

/** A side 0 base on the flat fixture level, facing east (+x), with walls of rock round it: `walls` as [u0, v0, u1, v1] in the HQ's own frame. */
function walled(walls) {
  const b = baseOf(fixtureLevel(), 0), c = footprint(fixtureLevel(), 'hq', b.x, b.z, 0);
  const lv = fixtureLevel({ pocket: false, cliffs: walls.map(([u0, v0, u1, v1]) => ({ x0: c.x + u0, z0: c.z + v0, x1: c.x + u1, z1: c.z + v1 })) });
  const m = hqMatch(lv, buildNavGrid(lv), { mode: 'duel', seed: 1, back: 0 });
  m.tanks = []; m.money = [1e6, 1e6];
  return m;
}
/** How many squares drive across the gap in a wall that stands `u` metres ahead of the HQ, round `v` metres to its right. */
function gapWidth(m, u, v) {
  const p = beside(hqOf(m, 0), u, v);
  let n = 0;
  for (const s of [1, -1]) for (let d = SQUARE / 2; speedAt(m.nav, p.x, p.z + s * d) > 0; d += SQUARE) n++;
  return n;
}

test('a hall that would shut in the HQ, a unit or the way out of the other hall is refused (\'cut\'), and nothing is paid', () => {
  const no = (m, kind, p, dir, what) => {
    const money = m.money[0];
    assert.equal(canPlace(m, 0, kind, p.x, p.z, dir, { connect: false }).reason, null, `${what}: the ground itself is free`);
    assert.deepEqual(orderBuild(m, 0, kind, p.x, p.z, dir), { ok: false, reason: 'cut' }, what);
    assert.equal(m.money[0], money);
  };
  // The HQ in a yard of rock with one way out, 12 m wide, straight ahead: a hall in it (8 m, and the two metres round it where no unit drives) closes it.
  const yard = [[-24, -34, 24, -28], [-24, 28, 24, 34], [-24, -34, -18, 34], [16, -34, 22, -8.5], [16, 8.5, 22, 34]];
  let m = walled(yard);
  assert.equal(gapWidth(m, 19, 0), 6, 'six squares');
  no(m, 'extWheeled', beside(hqOf(m, 0), 19, 0), 0, 'the HQ shut in');
  // Nor does its outline start there: with a turret on its place against the HQ that way out is the nearest ground it fits on.
  const hq = hqOf(m, 0), spot = extensionSpot(hq, 'extWheeled'), turret = beside(hq, -1, -14), wayOut = beside(hq, 15, 0), away = (p) => Math.hypot(p.x - spot.x, p.z - spot.z);
  assert.ok(orderBuild(m, 0, 'gunTurret', turret.x, turret.z, 0).ok);
  no(m, 'extWheeled', wayOut, 0, 'the HQ shut in, from nearer by');
  const start = extensionPlace(m, 0, 'extWheeled');
  assert.ok(away(start) > away(wayOut), 'past the nearer one');
  assert.ok(canPlace(m, 0, 'extWheeled', start.x, start.z, start.dir).ok, 'where [Build] at once builds it');
  // A corner of rock with one way in, beside the HQ: empty it may be closed, with a unit in it not.
  const corner = [[-24, 14, 12, 18], [12, 14, 16, 60], [-24, 52, 16, 56], [-28, 14, -24, 23.5], [-28, 40.5, -24, 60]];
  m = walled(corner);
  RULES.build.hallRadius = 60; // the rule can be tuned (/admin): here the hall has to reach the corner
  try {
    const gate = beside(hqOf(m, 0), -27, 32), pen = beside(hqOf(m, 0), -6, 34);
    assert.equal(gapWidth(m, -27, 32), 6);
    assert.ok(canPlace(m, 0, 'extWheeled', gate.x, gate.z, 2).ok, 'nothing is shut in');
    for (const side of [0, 1]) {
      const t = createTank({ id: m.nextId++, side, kind: 'light', x: pen.x, z: pen.z });
      m.tanks = [t];
      no(m, 'extWheeled', gate, 2, side === 0 ? 'an own unit shut in' : 'an enemy unit shut in');
    }
    m.tanks = [];
    // The first hall beside the HQ, a lane of rock before its door: the second one at the end of the lane.
    const lane = [[-6, -26.5, 40, -20.5], [7, -3.5, 40, 2.5]];
    m = walled(lane);
    const at = extensionSpot(hqOf(m, 0), 'extWheeled');
    assert.ok(orderBuild(m, 0, 'extWheeled', at.x, at.z, at.dir).ok);
    assert.equal(gapWidth(m, 33, -12), 6);
    no(m, 'extTracked', beside(hqOf(m, 0), 33, -12), 0, 'the way out of the first hall shut in');
  } finally { RULES.build.hallRadius = 24; }
});

test('a hall that stands free is a part of the base: a shot at it takes health from the HQ, the nearest part is what counts, and nobody aims at it by itself', () => {
  for (const [ahead, across, turn] of [[-1, -20, 0], [18, 0, 0], [-18, 4, 2], [2, 21, 1]]) {
    const lv = fixtureLevel({ rise: false, pocket: false, shape: (x, z, h) => Math.max(h, 1.5) }), m = hqMatch(lv, buildNavGrid(lv), { mode: 'sandbox', seed: 1 });
    m.tanks = []; m.money = [1e6, 1e6];
    const hq = hqOf(m, 1), p = beside(hq, ahead, across), r = orderBuild(m, 1, 'extWheeled', p.x, p.z, (hq.dir + turn) % 4);
    assert.ok(r.ok, `(${ahead}, ${across}): ${r.reason}`);
    const hall = finish(m, r), d = Math.hypot(hall.x - hq.x, hall.z - hq.z), out = { x: (hall.x - hq.x) / d, z: (hall.z - hq.z) / d }, far = RULES.heavy.range + 2; // behind the hall as seen from the HQ, in range of the hall alone
    const t = createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: hall.x + out.x * far, z: hall.z + out.z * far, heading: Math.atan2(-out.z, -out.x) });
    t.hp = 1e6; m.tanks.push(t);
    for (let i = 0; i < Math.round(0.6 / SIM_DT); i++) stepMatch(m);
    assert.ok(baseDistance(hq, t.x, t.z) > RULES.heavy.range && baseDistance(hall, t.x, t.z) < RULES.heavy.range, `(${ahead}, ${across}): only the hall is in range`);
    assert.deepEqual(orderAttack(m, 0, [t.id], hall.id), { ok: true });
    assert.equal(t.target, hq.id, 'the order on a hall is one on the HQ');
    drainEvents(m);
    const at = { x: t.x, z: t.z }, was = hq.hp, hits = [];
    for (let i = 0; i < Math.round(9 / SIM_DT); i++) { stepMatch(m); hits.push(...drainEvents(m).filter((e) => e.type === 'hit')); }
    assert.ok(hits.length > 1 && hits.every((e) => e.id === hq.id), `(${ahead}, ${across}): ${hits.length} hits, all the HQ's`);
    assert.ok(hq.hp < was && Math.abs(was - hq.hp - hits.reduce((n, e) => n + e.damage, 0)) < 1e-6, 'the health goes off the HQ');
    assert.equal(hall.hp, 1, 'the hall itself has none to lose');
    assert.ok(Math.hypot(t.x - at.x, t.z - at.z) < 1, 'it fires from where it stands: the hall is near enough');
  }
});

test('the halls go up with the HQ wherever they stand: at the same moments as beside it, and nothing of them stays', () => {
  for (const side of [0, 1]) {
    const m = fresh(3), rng = mulberry32(11 + side), halls = [];
    for (const kind of EXTENSIONS) { const free = places(m, side, kind, { connect: true }).filter((f) => !isSpot(hqOf(m, side), kind, f)), f = free[Math.floor(rng() * free.length)]; halls.push(finish(m, orderBuild(m, side, kind, f.x, f.z, f.dir))); }
    stepMatch(m); drainEvents(m);
    const at = m.time, hq = killHq(m, side), fell = [];
    for (let i = 0; i < Math.round(AFTERMATH.seconds / SIM_DT); i++) {
      if (m.result) stepAftermath(m); else stepMatch(m);
      for (const e of drainEvents(m)) if (e.type === 'destroyed' && halls.some((s) => s.id === e.id)) fell.push([e.id, m.time - at, e.x, e.z]);
    }
    assert.ok(hq.ruin && halls.every((s) => s.ruin), `side ${side}: all of it is gone`);
    assert.deepEqual(fell.map((f) => f[0]).sort(), halls.map((s) => s.id).sort());
    fell.forEach(([id, t, x, z], i) => {
      assert.ok(Math.abs(t - HALLS_FALL[i]) < 0.1, `side ${side}: hall ${i} after ${t.toFixed(2)} s`);
      const s = halls.find((k) => k.id === id);
      assert.deepEqual([x, z], [s.x, s.z], 'where it stood');
    });
    assert.deepEqual(m.result, { winner: 1 - side, reason: 'base' });
  }
});

test('the outline starts beside the HQ; with something there, on the nearest place where the hall fits, facing the enemy', () => {
  for (const side of [0, 1]) for (const kind of EXTENSIONS) {
    const m = fresh(), hq = hqOf(m, side), at = extensionSpot(hq, kind);
    assert.deepEqual(extensionPlace(m, side, kind), at, `side ${side} ${kind}: today's place`);
    const p = beside(hq, -1, kind === 'extWheeled' ? -14 : 14);
    assert.ok(orderBuild(m, side, 'gunTurret', p.x, p.z, hq.dir).ok);
    const got = extensionPlace(m, side, kind), d = (f) => Math.hypot(f.x - at.x, f.z - at.z);
    assert.ok(canPlace(m, side, kind, got.x, got.z, got.dir).ok, `side ${side} ${kind}: it fits at (${got.x}, ${got.z})`);
    assert.equal(got.dir, frontDir(level, side), 'its door to the enemy');
    const nearest = Math.min(...places(m, side, kind, { dirs: [got.dir], connect: true }).map(d));
    assert.ok(Math.abs(d(got) - nearest) < 1e-9, `side ${side} ${kind}: ${d(got).toFixed(1)} m off, the nearest is ${nearest.toFixed(1)} m`);
    assert.ok(orderBuild(m, side, kind, got.x, got.z, got.dir).ok, 'and [Build] at once builds it there');
  }
});

test('the last free place is found, and with none left there is no place', () => {
  const m = fresh(), hq = hqOf(m, 0), dir = frontDir(level, 0), kind = 'extTracked';
  const free = () => places(m, 0, kind, { dirs: [dir], connect: true });
  let left = free();
  const last = left.reduce((a, b) => (b.x + b.z / 100 < a.x + a.z / 100 ? b : a)); // one at the edge, far from today's place
  for (let i = 0; left.length > 1 && i < 200; i++) { // turrets on the others, never where the last one would be refused
    let done = false;
    for (const f of left.filter((k) => k !== last).sort((a, b) => Math.hypot(b.x - last.x, b.z - last.z) - Math.hypot(a.x - last.x, a.z - last.z))) {
      if (Math.hypot(f.x - last.x, f.z - last.z) < 1) continue;
      for (const [du, dv] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4], [4, 4], [-4, -4], [4, -4], [-4, 4]]) {
        const s = giveBuilding(m, 0, 'gunTurret', f.x + du, f.z + dv, dir);
        if (canPlace(m, 0, kind, last.x, last.z, dir).ok) { done = true; break; }
        m.structures.splice(m.structures.indexOf(s), 1);
        m.nav.speed.set(grid.speed); m.nav.baseSpeed.set(grid.baseSpeed); m.nav.region.set(grid.region);
        m.structures.push(...m.structures.splice(0)); // a new list for what is worked out per list
        for (const k of m.structures) for (const speed of [m.nav.speed, m.nav.baseSpeed]) for (let z = k.z - 12; z <= k.z + 12; z += 2) for (let x = k.x - 12; x <= k.x + 12; x += 2) { const o = cellIndex(m.nav, x, z); if (o >= 0 && baseDistance(k, m.nav.minX + (o % m.nav.nx) * 2, m.nav.minZ + Math.floor(o / m.nav.nx) * 2) <= 1.9) speed[o] = 0; }
      }
      if (done) break;
    }
    if (!done) break;
    left = free();
  }
  assert.ok(hq && left.length >= 1);
  const got = extensionPlace(m, 0, kind);
  assert.ok(left.some((f) => f.x === got.x && f.z === got.z), 'one of the places that are left');
  assert.ok(orderBuild(m, 0, kind, got.x, got.z, got.dir).ok, 'and a hall can be built on it');
  const none = fresh();
  RULES.build.hallRadius = LIMITS['build.hallRadius'].min; // as low as /admin lets it go: only the place beside the HQ is near enough
  try {
    const p = beside(hqOf(none, 0), -1, 14);
    assert.ok(orderBuild(none, 0, 'gunTurret', p.x, p.z, dir).ok);
    assert.equal(extensionPlace(none, 0, kind), null, 'no place at all');
    assert.equal(extensionPlace(none, 0, 'extWheeled').dir, dir, 'the other hall still has its own');
  } finally { RULES.build.hallRadius = 24; }
});

test('the computer keeps its halls beside its HQ and leaves both places free for them; with something of a player\'s on one it takes the nearest', () => {
  for (const side of [0, 1]) {
    let m = fresh();
    for (const kind of EXTENSIONS) assert.deepEqual(pickSite(m, side, kind), { type: 'place', kind, ...extensionSpot(hqOf(m, side), kind) });
    for (const [kind, prefer] of [['plant', 'behind'], ['gunTurret', 'front'], ['gunTurret', 'front'], ['rocketTurret', 'front'], ['plant', 'behind']]) {
      const o = pickSite(m, side, kind, prefer);
      assert.ok(o && orderBuild(m, side, kind, o.x, o.z, o.dir).ok, `side ${side}: a place for its ${kind}`);
    }
    for (const kind of EXTENSIONS) { const o = pickSite(m, side, kind); assert.ok(isSpot(hqOf(m, side), kind, o) && orderBuild(m, side, kind, o.x, o.z, o.dir).ok, `side ${side}: its ${kind} still fits beside the HQ`); }
    // It takes over the seat of a player who left (server/lobby.js): his turret stands on the place.
    m = fresh();
    const p = beside(hqOf(m, side), -1, -14);
    assert.ok(orderBuild(m, side, 'gunTurret', p.x, p.z, hqOf(m, side).dir).ok);
    const o = pickSite(m, side, 'extWheeled');
    assert.deepEqual([o.x, o.z, o.dir], Object.values(extensionPlace(m, side, 'extWheeled')), `side ${side}: the nearest place`);
    assert.ok(orderBuild(m, side, 'extWheeled', o.x, o.z, o.dir).ok);
  }
});

test('nobody places a hall once the match is decided, one that stands is the cap, and a hall that rises is counted', () => {
  const m = fresh(), hq = hqOf(m, 0), p = beside(hq, -18, 0), dir = (hq.dir + 2) % 4;
  assert.ok(orderBuild(m, 0, 'extWheeled', p.x, p.z, dir).ok);
  assert.equal(orderBuild(m, 0, 'extWheeled', p.x, p.z, dir).reason, 'cap');
  assert.equal(orderBuy(m, 0, 'light').reason, 'locked', 'it rises first');
  steps(m, RULES.structure.extWheeled.buildTime + 0.5);
  assert.ok(orderBuy(m, 0, 'light').ok);
  damageStructure(m, hqOf(m, 1), 1e9, null);
  stepMatch(m);
  assert.ok(m.result);
  assert.equal(orderBuild(m, 0, 'extTracked', hq.x, hq.z, dir).reason, 'ended');
  assert.ok(DOORS_OF.hq.length === 1, 'the HQ keeps its yard door: only placing leaves it out');
});
