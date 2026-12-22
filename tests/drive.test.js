import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TANK_RADIUS, buildNavGrid, speedAt, blockCircle, relabelRegions, nearestDrivable } from '../src/world/navgrid.js';
import {
  SIM_DT, WHEEL_ARRIVE, TRACK_SPACING, MAX_CATCHUP_STEPS, STAMP_FLOATS, STAMP_PIVOT, KIND_CODE, createTank, planRoute, stepDrive, createTrackLog, createClock,
} from '../src/sim/drive.js';
import { fixtureLevel, richLevel, findShorePointInWater } from '../tools/level_fixture.js';
import { RULES } from '../src/sim/rules.js';

// ---------------------------------------------------------------------------
// Helpers
//
// The tests of the single-tank game (src/sim/game.js, now split into drive.js and match.js),
// unchanged in meaning: one tank on its own (no other tanks, speed factor 1, so exactly the
// ground speed), driven through a small stand-in for the old game object.

/** One tank at the first base facing +X, its own track log and a clock time. */
function createGame(level, nav) {
  const c = level.bases[0];
  return {
    level, nav, time: 0,
    tank: createTank({ id: 1, side: 0, kind: 'light', x: c.x, z: c.z, heading: 0 }),
    tracks: createTrackLog(),
    get tankPrev() { return { x: this.tank.prevX, z: this.tank.prevZ, heading: this.tank.prevHeading }; },
  };
}

/** The old orderMove: planRoute for the one tank. */
function orderMove(game, x, z) {
  return planRoute(game.nav, game.tank, x, z);
}

/** The old stepGame: one stepDrive with no other tanks and the ground speed as it is. */
function stepGame(game) {
  stepDrive(game.nav, game.tank, 1, [], game.tracks);
  game.time += SIM_DT;
}

/** The old clock, stepping the stand-in. */
const createGameClock = () => createClock(stepGame);

/** Calls stepGame seconds * 30 times. */
function run(game, seconds) {
  for (let i = 0; i < Math.round(seconds * 30); i++) stepGame(game);
}

/** The default fixture: open grass, bay base at (90.4, 141), massif base at (389.6, 141). */
const flatLevel = fixtureLevel();

/** A game on the default fixture, with its own navigation grid (tests change it). */
function flat() {
  return createGame(flatLevel, buildNavGrid(flatLevel));
}

/** Two islands: a sea channel at x = 240 between the bases. */
const twoLevel = fixtureLevel({ channel: { x: 240 } });

/** The busier island in place of a generated one: hills, mud, rock, cliffs, trees, a bridge. */
const islandLevel = richLevel();
const island = { level: islandLevel, nav: buildNavGrid(islandLevel) };

// ---------------------------------------------------------------------------
// The plan's tests

test('fixed values and the starting state', () => {
  assert.equal(SIM_DT, 1 / 30);
  assert.equal(TRACK_SPACING, 0.5);
  assert.equal(MAX_CATCHUP_STEPS, 5);
  const g = flat(), c = flatLevel.bases[0];
  assert.equal(g.tank.x, c.x); assert.equal(g.tank.z, c.z);
  assert.equal(g.tank.heading, 0); assert.equal(g.tank.speed, 0); assert.equal(g.tank.mud, 0);
  assert.equal(g.tank.path, null);
  assert.equal(g.time, 0);
  assert.equal(g.tracks.count, 0);
  assert.deepEqual(g.tankPrev, { x: c.x, z: c.z, heading: 0 });
});

test('drives to the tapped point and stops there', () => {
  const g = flat(); const goal = { x: g.tank.x + 70, z: g.tank.z + 13 };
  assert.equal(orderMove(g, goal.x, goal.z).ok, true);
  run(g, 60);
  assert.ok(Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) < 0.3);
  assert.equal(g.tank.path, null); assert.equal(g.tank.speed, 0);
});

test('moves smoothly: no jumps, no kinks', () => {
  const g = flat(); orderMove(g, g.tank.x + 40, g.tank.z + 30);
  let px = g.tank.x, pz = g.tank.z, ph = g.tank.heading;
  for (let i = 0; i < 1800; i++) {
    stepGame(g);
    assert.ok(Math.hypot(g.tank.x - px, g.tank.z - pz) <= 9 * SIM_DT + 1e-6);
    const dh = Math.abs(Math.atan2(Math.sin(g.tank.heading - ph), Math.cos(g.tank.heading - ph)));
    assert.ok(dh <= 1.6 * SIM_DT + 1e-6);
    px = g.tank.x; pz = g.tank.z; ph = g.tank.heading;
  }
});

test('never leaves drivable ground on a real island', () => {
  const w = island; const g = createGame(w.level, w.nav);
  const b = w.level.bases[1];
  assert.equal(orderMove(g, b.x, b.z).ok, true);
  for (let i = 0; i < 30 * 900 && g.tank.path; i++) { stepGame(g); assert.ok(speedAt(g.nav, g.tank.x, g.tank.z) > 0); }
  assert.equal(g.tank.path, null);
  assert.ok(Math.hypot(g.tank.x - b.x, g.tank.z - b.z) < 0.3);
});

test('rejections and snapping', () => {
  const w = island; const g = createGame(w.level, w.nav);
  assert.deepEqual(orderMove(g, w.level.minX + 5, w.level.minZ + 5), { ok: false, reason: 'blocked' }); // far out at sea
  assert.deepEqual(orderMove(g, 1e6, 1e6), { ok: false, reason: 'blocked' });
  const x = g.tank.x; run(g, 1); assert.equal(g.tank.x, x);
  const g2 = createGame(twoLevel, buildNavGrid(twoLevel)), far = twoLevel.bases[1];
  assert.deepEqual(orderMove(g2, far.x, far.z), { ok: false, reason: 'unreachable' });
});

test('a tap just off drivable ground goes to the nearest drivable point', () => {
  const w = island; const g = createGame(w.level, w.nav);
  const shore = findShorePointInWater(w.level, w.nav, 4); // a point in the water at most 4 m from drivable land in the tank's region
  assert.ok(shore);
  assert.equal(speedAt(w.nav, shore.x, shore.z), 0);
  const r = orderMove(g, shore.x, shore.z);
  assert.equal(r.ok, true); assert.ok(speedAt(w.nav, r.dest.x, r.dest.z) > 0);
  assert.ok(Math.hypot(r.dest.x - shore.x, r.dest.z - shore.z) <= 8);
});

test('new orders while driving: no jump, arrives at the last one', () => {
  const g = flat(); const home = { x: g.tank.x, z: g.tank.z };
  orderMove(g, home.x + 70, home.z); run(g, 3);
  const x = g.tank.x, z = g.tank.z;
  for (let i = 0; i < 20; i++) orderMove(g, home.x + (i % 2) * 20, home.z + 20); // rapid taps
  assert.equal(g.tank.x, x); assert.equal(g.tank.z, z);
  orderMove(g, home.x, home.z); run(g, 60);
  assert.ok(Math.hypot(g.tank.x - home.x, g.tank.z - home.z) < 0.3);
});

test('an order to its own position changes nothing', () => {
  const g = flat(); assert.equal(orderMove(g, g.tank.x + 0.2, g.tank.z).ok, true);
  run(g, 1); assert.equal(g.tracks.count, 0);
});

test('tracks: one stamp per half metre, without a maximum', () => {
  const g = flat(); orderMove(g, g.tank.x + 70, g.tank.z); run(g, 60);
  const expected = 70 / TRACK_SPACING;
  assert.ok(g.tracks.count > expected * 0.9 && g.tracks.count < expected * 1.3);
  for (let i = 0; i < 400; i++) { orderMove(g, g.tank.x + (i % 2 ? -36 : 36), g.tank.z); run(g, 20); }
  assert.ok(g.tracks.count > 20000);
  assert.ok(g.tracks.data.length >= g.tracks.count * STAMP_FLOATS);
  for (let k = 0; k < 200; k++) assert.equal(g.tracks.data[k * STAMP_FLOATS + 4], KIND_CODE[g.tank.kind], 'driving stamps carry the kind, no pivot');
});

test('mud makes the tank dirty and it stays dirty', () => {
  // A band of mud from 6 to 67 m east of the base, 21 m wide; the order goes 60.6 m into it.
  const home = flatLevel.bases[0];
  const L = fixtureLevel({ paint: [{ ground: 'mud', x0: home.x + 6, z0: home.z - 10.5, x1: home.x + 67, z1: home.z + 10.5 }] });
  const g = createGame(L, buildNavGrid(L)); const far = { x: home.x + 60.6, z: home.z };
  orderMove(g, far.x, far.z); run(g, 90);
  assert.ok(g.tank.mud > 0.5 && g.tank.mud <= 1);
  assert.ok(g.tracks.data[(g.tracks.count - 20) * STAMP_FLOATS + 3] === 1);
  const mud = g.tank.mud;
  orderMove(g, home.x, home.z); run(g, 90); assert.ok(g.tank.mud >= mud);
});

test('back from the background: bounded catch-up', () => {
  const g = flat(); const clock = createGameClock();
  orderMove(g, g.tank.x + 70, g.tank.z);
  clock.advance(g, 0.11); // three steps
  const x = g.tank.x; const alpha = clock.advance(g, 600); // ten minutes away
  assert.ok(g.tank.x - x <= 9 * SIM_DT * MAX_CATCHUP_STEPS + 1e-6);
  assert.ok(alpha >= 0 && alpha <= 1);
  assert.ok(Math.abs(g.time - (3 + MAX_CATCHUP_STEPS) * SIM_DT) < 1e-9);
});

// ---------------------------------------------------------------------------
// Extra tests for the issue's acceptance criteria and the interface

test('an order to its own position while driving: no jump, it stops there', () => {
  const g = flat(); const home = { x: g.tank.x, z: g.tank.z };
  orderMove(g, home.x + 70, home.z); run(g, 4);
  assert.ok(g.tank.speed > 5);
  const here = { x: g.tank.x, z: g.tank.z };
  const r = orderMove(g, here.x, here.z);
  assert.equal(r.ok, true);
  assert.equal(g.tank.x, here.x); assert.equal(g.tank.z, here.z);
  run(g, 30);
  assert.equal(g.tank.path, null);
  assert.ok(Math.hypot(g.tank.x - here.x, g.tank.z - here.z) < 0.3);
});

test('a tap on another island is refused, also while driving, and the tank keeps its order', () => {
  const home = twoLevel.bases[0];
  const g = createGame(twoLevel, buildNavGrid(twoLevel)), near = { x: home.x + 6.06, z: home.z + 10.5 }, far = twoLevel.bases[1];
  assert.equal(orderMove(g, near.x, near.z).ok, true);
  run(g, 1);
  assert.deepEqual(orderMove(g, far.x, far.z), { ok: false, reason: 'unreachable' });
  run(g, 30);
  assert.ok(Math.hypot(g.tank.x - near.x, g.tank.z - near.z) < 0.3);
});

test('a tap in the sea within 8 m of another island is unreachable, not snapped across', () => {
  const g = createGame(twoLevel, buildNavGrid(twoLevel));
  const shore = twoLevel.bases[1]; // on the far island; walk west to its shore
  let x = shore.x; while (speedAt(g.nav, x, shore.z) > 0) x -= 0.5; // step out into the water
  assert.deepEqual(orderMove(g, x - 1, shore.z), { ok: false, reason: 'unreachable' });
});

test('tankPrev holds the pose before the last step', () => {
  const g = flat(); orderMove(g, g.tank.x + 30, g.tank.z); run(g, 2);
  const before = { x: g.tank.x, z: g.tank.z, heading: g.tank.heading };
  stepGame(g);
  assert.deepEqual(g.tankPrev, before);
  assert.notEqual(g.tank.x, before.x);
});

test('turning on the spot leaves one stamp per 0.2 rad', () => {
  const g = flat(); g.tank.kind = 'heavy'; // a tracked kind: wheels never turn on the spot (#350, wheels.test.js)
  orderMove(g, g.tank.x - 30, g.tank.z); // straight behind: turn half a circle first
  run(g, 1.3);

  assert.equal(g.tank.speed, 0);
  const turned = Math.abs(Math.atan2(Math.sin(g.tank.heading), Math.cos(g.tank.heading)));
  assert.ok(Math.abs(g.tracks.count - Math.floor(turned / 0.2)) <= 1, `${g.tracks.count} stamps after ${turned} rad`);
  for (let k = 0; k < g.tracks.count; k++) {
    assert.equal(g.tracks.data[k * STAMP_FLOATS + 4], KIND_CODE[g.tank.kind] + STAMP_PIVOT, 'every stamp, the first included, is a pivot');
  }
});

test('the same orders give exactly the same game', () => {
  const play = () => {
    const g = createGame(island.level, island.nav);
    const b = island.level.bases[1];
    orderMove(g, b.x, b.z); run(g, 20);
    orderMove(g, g.tank.x - 15, g.tank.z + 10); run(g, 10);
    return g;
  };
  const a = play(), b = play();
  assert.deepEqual(a.tank, b.tank);
  assert.equal(a.time, b.time);
  assert.equal(a.tracks.count, b.tracks.count);
  assert.deepEqual(a.tracks.data.subarray(0, a.tracks.count * STAMP_FLOATS), b.tracks.data.subarray(0, b.tracks.count * STAMP_FLOATS));
});

test('a tank standing in a blocked cell drives out and on to its order', () => {
  const g = flat(); const home = { x: g.tank.x, z: g.tank.z };
  blockCircle(g.nav, home.x, home.z, 1.5); relabelRegions(g.nav); // say an obstacle appeared under it
  assert.equal(speedAt(g.nav, home.x, home.z), 0);
  const r = orderMove(g, home.x + 30, home.z);
  assert.equal(r.ok, true);
  let left = false;
  for (let i = 0; i < 30 * 30 && g.tank.path; i++) {
    stepGame(g);
    if (speedAt(g.nav, g.tank.x, g.tank.z) > 0) left = true;
    else assert.equal(left, false, 'never goes back into blocked ground once out');
  }
  assert.ok(Math.hypot(g.tank.x - home.x - 30, g.tank.z - home.z) < 0.3);
});

/**
 * Steps until the tank stops (or `seconds` pass) and watches blocked ground: the tank never
 * steps from drivable into blocked ground, and while it starts a step in blocked ground it
 * moves at crawl speed at most. Returns the distance driven through blocked ground.
 */
function watchBlocked(g, seconds) {
  let blocked = 0;
  for (let i = 0; i < seconds * 30 && g.tank.path; i++) {
    const x = g.tank.x, z = g.tank.z, wasBlocked = speedAt(g.nav, x, z) === 0;
    stepGame(g);
    const d = Math.hypot(g.tank.x - x, g.tank.z - z);
    if (wasBlocked) { blocked += d; assert.ok(d <= 2.5 * SIM_DT + 1e-9, `crawls: ${d / SIM_DT} m/s`); }
    else assert.ok(speedAt(g.nav, g.tank.x, g.tank.z) > 0, 'never enters blocked ground');
  }
  return blocked;
}

// Bound on escaping: the nearest drivable cell centre lies within SNAP (8 m), and the tank
// rolls well under 1 m at crawl speed while it turns towards it, so at most 9 m in all.
const ESCAPE_BOUND = 9;

test('an obstacle dropped on a moving tank: it crawls out the short way and drives on', () => {
  const g = flat(); const home = { x: g.tank.x, z: g.tank.z };
  orderMove(g, home.x + 70, home.z); run(g, 3);
  assert.ok(g.tank.speed > 5);
  blockCircle(g.nav, g.tank.x, g.tank.z, 6); relabelRegions(g.nav);
  const blocked = watchBlocked(g, 60);
  assert.ok(blocked > 0 && blocked <= ESCAPE_BOUND, `${blocked} m through blocked ground`);
  assert.equal(g.tank.path, null);
  assert.ok(Math.hypot(g.tank.x - home.x - 70, g.tank.z - home.z) < 0.3);
});

test('an obstacle over the tank and its destination: it ends at a drivable snapped destination', () => {
  const g = flat(); const home = { x: g.tank.x, z: g.tank.z }, goal = { x: home.x + 30, z: home.z };
  orderMove(g, goal.x, goal.z);
  while (Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) > 3) stepGame(g);
  blockCircle(g.nav, goal.x, goal.z, 6); relabelRegions(g.nav);
  const blocked = watchBlocked(g, 60);
  assert.ok(blocked <= ESCAPE_BOUND, `${blocked} m through blocked ground`);
  assert.equal(g.tank.path, null);
  assert.ok(speedAt(g.nav, g.tank.x, g.tank.z) > 0);
  assert.ok(speedAt(g.nav, g.tank.dest.x, g.tank.dest.z) > 0);
  assert.ok(Math.hypot(g.tank.dest.x - goal.x, g.tank.dest.z - goal.z) <= 8);
  assert.ok(Math.hypot(g.tank.x - g.tank.dest.x, g.tank.z - g.tank.dest.z) < WHEEL_ARRIVE); // wheels (#350)
});

test('an obstacle over the destination ahead: the tank never enters it and stops at its edge', () => {
  const g = flat(); const home = { x: g.tank.x, z: g.tank.z }, goal = { x: home.x + 60, z: home.z };
  orderMove(g, goal.x, goal.z); run(g, 2);
  blockCircle(g.nav, goal.x, goal.z, 5); relabelRegions(g.nav);
  assert.equal(watchBlocked(g, 60), 0);
  assert.equal(g.tank.path, null);
  assert.ok(speedAt(g.nav, g.tank.x, g.tank.z) > 0);
  assert.ok(Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) <= 8);
});

test('buried with no drivable ground within 8 m: the tank stops where it is', () => {
  const g = flat(); orderMove(g, g.tank.x + 70, g.tank.z); run(g, 3);
  const x = g.tank.x, z = g.tank.z;
  blockCircle(g.nav, x, z, 12); relabelRegions(g.nav);
  stepGame(g);
  assert.equal(g.tank.path, null); assert.equal(g.tank.speed, 0);
  assert.equal(g.tank.x, x); assert.equal(g.tank.z, z);
  assert.deepEqual(orderMove(g, x + 40, z), { ok: false, reason: 'unreachable' });
});

test('the clock survives an infinite or invalid elapsed time', () => {
  const g = flat(); const clock = createGameClock();
  orderMove(g, g.tank.x + 70, g.tank.z);
  for (const t of [Infinity, NaN, -1, 0.05]) {
    const alpha = clock.advance(g, t);
    assert.ok(alpha >= 0 && alpha <= 1, `${t}: ${alpha}`);
  }
  assert.ok(Number.isFinite(g.tank.x) && g.time > 0);
  const t0 = g.time; clock.advance(g, 0.1);
  assert.ok(g.time > t0);
});

test('an exit 7.5 to 8 m behind a moving tank: no drop leaves it stuck', () => {
  // The reviewer's sweep: tank at full speed along +X, a circle dropped on or just ahead of it.
  const w = { level: flatLevel, nav: buildNavGrid(flatLevel) };
  let withExit = 0, farExits = 0;
  for (let c = 0; c <= 3; c += 0.5) for (let R = 7; R <= 10; R += 0.2) {
    const nav = { ...w.nav, speed: w.nav.speed.slice(), region: w.nav.region.slice() };
    const g = createGame(w.level, nav); const goal = { x: g.tank.x + 70, z: g.tank.z };
    orderMove(g, goal.x, goal.z); run(g, 3);
    blockCircle(nav, g.tank.x + c, g.tank.z, R); relabelRegions(nav);
    const exit = nearestDrivable(nav, g.tank.x, g.tank.z, 8);
    if (!exit) continue;
    withExit++;
    const d = Math.hypot(exit.x - g.tank.x, exit.z - g.tank.z);
    if (d >= 7.4) farExits++;
    const blocked = watchBlocked(g, 120);
    const where = `c=${c} R=${R.toFixed(1)} exit ${d.toFixed(2)} m`;
    assert.ok(blocked <= 9, `${where}: ${blocked} m through blocked ground`);
    assert.ok(speedAt(nav, g.tank.x, g.tank.z) > 0, `${where}: stuck in blocked ground`);
    assert.equal(g.tank.path, null, where);
    const r = orderMove(g, g.tank.x - 20, g.tank.z + 10);
    assert.equal(r.ok, true, `${where}: a new order is refused`);
  }
  assert.ok(withExit > 50 && farExits > 10, `${withExit} drops with an exit, ${farExits} with the exit 7.4 m or more away`);
  console.log(`# stranded sweep: ${withExit} drops with an exit, ${farExits} with the exit 7.4 m or more away`);
});

// ---------------------------------------------------------------------------
// The tank of the multi-tank match: its shape, its speed factor, and others in its way

test('createTank: the documented shape, at rest, with the health of its kind', () => {
  const t = createTank({ id: 7, side: 1, kind: 'heavy', x: 10, z: 20, heading: 1 });
  for (const k of ['id', 'side', 'kind', 'x', 'z', 'heading', 'turret', 'speed', 'mud', 'path', 'dest', 'stranded', 'hp', 'prevX', 'prevZ', 'prevHeading', 'prevTurret']) {
    assert.ok(k in t, `${k} missing`);
  }
  assert.equal(t.id, 7); assert.equal(t.side, 1); assert.equal(t.kind, 'heavy');
  assert.equal(t.hp, RULES.heavy.hp); assert.equal(t.speed, 0); assert.equal(t.path, null); assert.equal(t.stranded, null);
  assert.equal(t.turret, 1); assert.equal(t.prevX, 10); assert.equal(t.prevZ, 20); assert.equal(t.prevHeading, 1); assert.equal(t.prevTurret, 1);
  assert.equal(createTank({ id: 1, side: 0, kind: 'light', x: 0, z: 0, heading: 0 }).hp, RULES.light.hp);
});

test('the speed factor scales the ground speed', () => {
  const top = (factor) => {
    const g = flat(); orderMove(g, g.tank.x + 150, g.tank.z);
    let best = 0;
    for (let i = 0; i < 30 * 8; i++) { stepDrive(g.nav, g.tank, factor, [], g.tracks); best = Math.max(best, g.tank.speed); }
    return best;
  };
  const grass = speedAt(buildNavGrid(flatLevel), flatLevel.bases[0].x, flatLevel.bases[0].z);
  assert.ok(Math.abs(top(1) - grass) < 1e-6);
  assert.ok(Math.abs(top(1.3) - 1.3 * grass) < 1e-6);
  assert.ok(Math.abs(top(0.8) - 0.8 * grass) < 1e-6);
});

test('a wreck on the line: the tank drives around it, never closer than its footprint clearance', () => {
  // A wreck (a kind, no hp) keeps tanks at its radius plus TANK_RADIUS, the clearance of its
  // footprint on the grid (see reach in drive.js), not at the two body radii.
  const g = flat(); const home = { x: g.tank.x, z: g.tank.z };
  const wreck = { x: home.x + 25, z: home.z, kind: 'heavy' };
  orderMove(g, home.x + 50, home.z);
  let closest = Infinity;
  for (let i = 0; i < 30 * 60 && g.tank.path; i++) {
    stepDrive(g.nav, g.tank, 1, [wreck], g.tracks);
    closest = Math.min(closest, Math.hypot(g.tank.x - wreck.x, g.tank.z - wreck.z));
  }
  assert.equal(g.tank.path, null);
  assert.ok(Math.hypot(g.tank.x - home.x - 50, g.tank.z - home.z) < 0.3);
  assert.ok(closest >= TANK_RADIUS + RULES.heavy.bodyRadius, `closest ${closest} m`);
  assert.ok(closest < RULES.light.bodyRadius + RULES.heavy.bodyRadius, `it passes closer than two tanks would (${closest} m)`);
});

test('others may hold the tank itself: it is skipped', () => {
  const a = flat(), b = flat();
  orderMove(a, a.tank.x + 40, a.tank.z); orderMove(b, b.tank.x + 40, b.tank.z);
  for (let i = 0; i < 30 * 20; i++) { stepDrive(a.nav, a.tank, 1, [a.tank], a.tracks); stepDrive(b.nav, b.tank, 1, [], b.tracks); }
  assert.deepEqual(a.tank, b.tank);
});

test('stranded beside a wreck: the exit is a cell no body covers, and the tank gets out', () => {
  const g = flat(); const home = { x: g.tank.x, z: g.tank.z };
  blockCircle(g.nav, home.x, home.z, 3); relabelRegions(g.nav);
  const usual = nearestDrivable(g.nav, home.x, home.z, 8); // the exit with nothing in the way
  const away = Math.hypot(usual.x - home.x, usual.z - home.z);
  // A wreck 2 m beyond that exit covers it (the tank's body would overlap the wreck there).
  const wreck = { x: usual.x + ((usual.x - home.x) / away) * 2, z: usual.z + ((usual.z - home.z) / away) * 2, r: 1.5 };
  const R = RULES.light.bodyRadius + wreck.r;
  assert.ok(Math.hypot(usual.x - wreck.x, usual.z - wreck.z) < R);
  assert.ok(Math.hypot(home.x - wreck.x, home.z - wreck.z) >= R, 'no overlap at the start');
  const goal = { x: home.x + 30, z: home.z + 20 };
  assert.equal(orderMove(g, goal.x, goal.z).ok, true);
  let halted = false, exitAt = null;
  for (let i = 0; i < 30 * 40 && g.tank.path; i++) {
    halted ||= stepDrive(g.nav, g.tank, 1, [wreck], g.tracks);
    if (g.tank.stranded && !exitAt) exitAt = { ...g.tank.stranded };
    assert.ok(Math.hypot(g.tank.x - wreck.x, g.tank.z - wreck.z) >= R - 1e-9, 'never overlaps the wreck');
  }
  assert.ok(exitAt && Math.hypot(exitAt.x - wreck.x, exitAt.z - wreck.z) >= R, 'the exit is clear of the wreck');
  assert.equal(halted, false);
  assert.equal(g.tank.stranded, null);
  assert.ok(Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) < 0.3, 'it drives out and on to its order');
});

test('giving up an order: stepDrive returns true and the tank forgets its destination', () => {
  const g = flat(); orderMove(g, g.tank.x + 70, g.tank.z); run(g, 3);
  blockCircle(g.nav, g.tank.x, g.tank.z, 12); relabelRegions(g.nav); // buried, no exit within 8 m
  assert.equal(stepDrive(g.nav, g.tank, 1, [], g.tracks), true);
  assert.equal(g.tank.path, null); assert.equal(g.tank.dest, null); assert.equal(g.tank.stranded, null);
  // Arriving is not giving up: the destination stays.
  const h = flat(); const goal = { x: h.tank.x + 20, z: h.tank.z };
  orderMove(h, goal.x, goal.z);
  let gaveUp = false;
  for (let i = 0; i < 30 * 20; i++) gaveUp ||= stepDrive(h.nav, h.tank, 1, [], h.tracks);
  assert.equal(gaveUp, false); assert.equal(h.tank.path, null); assert.deepEqual(h.tank.dest, goal);
});
