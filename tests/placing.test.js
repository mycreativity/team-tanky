// Placing a building (#235, src/ui/placing.js): the model (an outline that exists from the pick, the cheap check on
// every move and the full one when it rests, turning, a reason for every refusal), the drag (the outline is carried
// above a thumb, kept on screen, never moves the map) and where [turn] [cancel] [OK] go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { baseOf } from '../src/sim/match.js';
import { canPlace, footprint, STRUCTURES } from '../src/sim/structures.js';
import { createPlaceScreen, hintBottom } from '../src/ui/place_screen.js';
import { createPlacing, dockAt, edgeLimits, orderState, REASONS, reasonText, DOCK, TURNABLE } from '../src/ui/placing.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch } from './helpers/hq.js';

function setup(opts = {}) {
  const level = fixtureLevel(opts.level);
  const match = hqMatch(level, buildNavGrid(level), { seed: 1, hqs: false, ...opts.match });
  const calls = [];
  const check = (kind, x, z, dir, connect) => { calls.push(connect); return canPlace(match, 0, kind, x, z, dir, { connect }); };
  const placing = createPlacing({ level, check });
  return { level, match, placing, calls, base: baseOf(level, 0) };
}

// A top-down stand-in for the camera: S px per metre, the screen centre on (cx, cz).
const W = 852, H = 393;
function envAt(cx, cz, S = 8) {
  return {
    width: W, height: H, safe: { x0: 16, y0: 56, x1: W - 16, y1: H - 16 },
    project(x, y, z, out) { out.x = (x - cx) * S + W / 2; out.y = (z - cz) * S + H / 2 - y * S * 0.3; return true; },
    ground(sx, sy) { return { x: (sx - W / 2) / S + cx, z: (sy - H / 2) / S + cz }; },
  };
}

test('every refusal canPlace gives has a short line, and so has an order refusal', () => {
  for (const r of ['kind', 'edge', 'start', 'water', 'steep', 'blocked', 'unreachable', 'unit', 'door', 'cut']) assert.ok(REASONS[r], r);
  for (const r of ['ended', 'locked', 'mule', 'cap', 'money', 'power', 'cable']) assert.ok(REASONS[r], r);
  for (const [r, t] of Object.entries(REASONS)) assert.ok(t.length <= 36 && !/[.!]$/.test(t), `${r}: "${t}" is short, no full stop`);
  assert.equal(reasonText('nonsense'), REASONS.kind, 'an unknown reason still says something');
  assert.equal(reasonText(null), '');
});

test('the outline exists from the start, on whole squares, with the check done', () => {
  const { placing, base, calls } = setup();
  assert.equal(placing.active, false);
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  assert.equal(placing.active, true);
  assert.equal(placing.kind, 'workshop');
  const fp = footprint(placing.level, 'workshop', base.x + 20, base.z, 0);
  assert.deepEqual([placing.fp.x, placing.fp.z, placing.fp.dir], [fp.x, fp.z, 0]);
  assert.ok(placing.result.ok, placing.result.reason);
  assert.deepEqual(calls, [false, true], 'the cheap check and one full one, at the start');
});

test('a move inside the same squares costs nothing; a move to other squares checks once, cheaply', () => {
  const { placing, base, calls } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const rev = placing.revision;
  assert.equal(placing.aim(placing.fp.x + 0.2, placing.fp.z - 0.3), false);
  assert.equal(placing.revision, rev);
  assert.equal(calls.length, 2);
  assert.equal(placing.aim(placing.fp.x + 4, placing.fp.z), true);
  assert.equal(calls.length, 3);
  assert.equal(calls[2], false);
  assert.equal(placing.revision, rev + 1);
});

test('the full check runs once, when the outline has rested, and again never until it moves', () => {
  const { placing, base, calls } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  placing.aim(base.x + 24, base.z);
  placing.tick(0.05);
  assert.equal(calls.length, 3, 'too early');
  placing.tick(0.5);
  assert.deepEqual(calls, [false, true, false, true]);
  assert.equal(placing.settled, true);
  const rev = placing.revision;
  for (let i = 0; i < 50; i++) placing.tick(1 + i * 0.016);
  assert.equal(calls.length, 4, 'nothing moves, nothing is checked');
  assert.equal(placing.revision, rev);
});

test('turning: a quarter turn, the squares follow, a turret does not turn', () => {
  const { placing, base } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const a = placing.fp;
  assert.equal(placing.turn(), true);
  assert.equal(placing.dir, 1);
  assert.equal(placing.fp.dir, 1);
  assert.notEqual(placing.fp.x, undefined);
  assert.ok(Math.abs(placing.fp.heading - Math.PI / 2) < 1e-9);
  for (let i = 0; i < 3; i++) placing.turn();
  assert.equal(placing.dir, 0);
  assert.deepEqual([placing.fp.x, placing.fp.z], [a.x, a.z], 'four turns come back to the same squares');
  placing.start('gunTurret', base.x + 20, base.z, 0, 0);
  assert.equal(TURNABLE('gunTurret'), false);
  assert.equal(placing.turn(), false);
  assert.equal(TURNABLE('hq'), true);
});

test('a blocked spot shows its squares and its reason; the outline can still be put there', () => {
  const { placing, base } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  placing.aim(base.x + 20, -50); // off the island's edge area of the fixture level
  assert.equal(placing.result.ok, false);
  assert.ok(REASONS[placing.result.reason]);
  assert.ok(placing.result.cells.length > 0);
  assert.equal(placing.text, REASONS[placing.result.reason]);
});

test('[OK] is checked in full before it is allowed; a refusal from the order is shown too', () => {
  const { placing, base, calls } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  assert.equal(placing.confirmable(), true);
  assert.equal(calls.at(-1), true, 'the full check ran for the confirm');
  placing.refused('money');
  assert.equal(placing.text, REASONS.money);
  assert.equal(placing.result.ok, false);
});

test('the dock of three buttons never touches the outline and stays on screen', () => {
  const box = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
  const view = { width: W, height: H, safe: { x0: 8, y0: 52, x1: W - 8, y1: H - 8 } };
  const hits = (a, b) => a.x < b.x1 && a.x + DOCK.w > b.x0 && a.y < b.y1 && a.y + DOCK.h > b.y0;
  const seen = [];
  for (const b of [box(380, 150, 470, 240), box(0, 100, 60, 190), box(792, 100, 852, 190), box(380, 0, 470, 60), box(380, 340, 470, 393), box(0, 0, 50, 50), box(802, 343, 852, 393), box(300, 120, 560, 330)]) {
    const p = dockAt(view, b, null);
    seen.push(p);
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + DOCK.w <= W && p.y + DOCK.h <= H, `on screen ${JSON.stringify(p)}`);
    assert.equal(hits(p, b), false, `clear of ${JSON.stringify(b)} at ${JSON.stringify(p)}`);
  }
  assert.ok(DOCK.button >= 44, 'a thumb target');
  // while the outline does not come near it the dock stays where it was
  const keep = dockAt(view, box(100, 100, 200, 200), null);
  assert.deepEqual(dockAt(view, box(90, 95, 190, 195), keep), keep);
  // an outline that covers the whole screen: the dock still stays on screen (it cannot avoid it)
  const all = dockAt(view, box(0, 0, W, H), null);
  assert.ok(all.x >= 0 && all.x + DOCK.w <= W && all.y >= 0 && all.y + DOCK.h <= H);
});

test('drag: only a grab on the outline is used; beside it the map moves', () => {
  const { placing, base } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x, placing.fp.z);
  assert.equal(placing.down(W / 2, H / 2, 'mouse', env, 0), true, 'in the middle of the outline');
  placing.up();
  assert.equal(placing.down(W / 2 + 300, H / 2, 'mouse', env, 0), false, 'far beside it');
  assert.equal(placing.down(W / 2 + 14 * 8 / 2 + 60, H / 2, 'touch', env, 0), false);
  const idle = createPlacing({ level: placing.level, check: () => ({ ok: true, cells: [] }) });
  assert.equal(idle.down(W / 2, H / 2, 'mouse', env, 0), false, 'not placing: never');
});

test('drag: the outline follows the mouse by the grab offset, snapped to squares', () => {
  const { placing, base } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x, placing.fp.z), x0 = placing.fp.x;
  placing.down(W / 2 + 10, H / 2, 'mouse', env, 0);
  placing.move(W / 2 + 10 + 80, H / 2, env, 0.1);
  assert.ok(Math.abs(placing.fp.x - (x0 + 10)) <= 1.01, `10 m east: ${placing.fp.x - x0}`);
  placing.up();
});

test('drag with a thumb: a small outline is carried above the finger, a big one stays where it is held', () => {
  const small = setup();
  small.placing.start('gunTurret', small.base.x + 20, small.base.z, 0, 0);
  const env = envAt(small.placing.fp.x, small.placing.fp.z, 4); // a turret 16 px
  small.placing.down(W / 2, H / 2, 'touch', env, 0);
  const z0 = small.placing.fp.z;
  for (let t = 0.02; t <= 0.4; t += 0.02) small.placing.move(W / 2, H / 2, env, t); // the finger does not move
  assert.ok(small.placing.fp.z < z0 - 4, `lifted by more than a thumb's radius (${((z0 - small.placing.fp.z) * 4).toFixed(0)} px)`);
  small.placing.up();
  const big = setup();
  big.placing.start('hq', big.base.x + 20, big.base.z, 0, 0);
  const env2 = envAt(big.placing.fp.x, big.placing.fp.z, 8);
  big.placing.down(W / 2, H / 2, 'touch', env2, 0);
  const z1 = big.placing.fp.z;
  for (let t = 0.02; t <= 0.4; t += 0.02) big.placing.move(W / 2, H / 2, env2, t);
  assert.ok(Math.abs(big.placing.fp.z - z1) <= 1.01, 'not lifted');
});

test('drag to the screen edge: the outline stops inside the safe area and nothing else moves', () => {
  const { placing, base } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x, placing.fp.z);
  placing.down(W / 2, H / 2, 'mouse', env, 0);
  placing.move(W + 200, -300, env, 0.1); // the finger left the screen at the top right
  const p = { x: 0, y: 0 };
  env.project(placing.fp.x, 0, placing.fp.z, p);
  assert.ok(p.x <= env.safe.x1 + 8 && p.y >= env.safe.y0 - 8, `centre at ${p.x.toFixed(0)}, ${p.y.toFixed(0)}`);
  placing.up();
});

test('the outline is kept in view when the camera moves away from it', () => {
  const { placing, base } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x + 80, placing.fp.z); // the map panned 80 m
  assert.equal(placing.keepInView(env), true);
  const p = { x: 0, y: 0 };
  env.project(placing.fp.x, 0, placing.fp.z, p);
  assert.ok(p.x >= env.safe.x0 - 8 && p.x <= env.safe.x1 + 8);
  assert.equal(placing.keepInView(env), false, 'in view: nothing to do');
});

test('no garbage and no work in a frame where nothing moves', () => {
  const { placing, base, calls } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x, placing.fp.z);
  placing.tick(1); placing.keepInView(env);
  const n = calls.length, fp = placing.fp, res = placing.result, rev = placing.revision;
  for (let i = 0; i < 100; i++) { placing.tick(2 + i * 0.016); placing.keepInView(env); }
  assert.equal(calls.length, n);
  assert.equal(placing.fp, fp);
  assert.equal(placing.result, res);
  assert.equal(placing.revision, rev);
});

test('the check on a move is cheap enough for every move of a finger (measured on the fixture level)', () => {
  const { match, level, base } = setup();
  const N = 400;
  for (const kind of Object.keys(STRUCTURES)) {
    const t0 = performance.now();
    for (let i = 0; i < N; i++) canPlace(match, 0, kind, base.x + (i % 20) * 2, base.z + ((i / 20) | 0) * 2, i % 4, { connect: false });
    const ms = (performance.now() - t0) / N;
    assert.ok(ms < 2, `${kind}: ${ms.toFixed(3)} ms`);
  }
  assert.ok(level);
});

test('the hint line is for the first drag or tap of a placing only', () => {
  const { placing, base } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  assert.equal(placing.touched, false);
  placing.aim(base.x + 30, base.z); // the page's own moves (keep in view, the start) are not the player's
  assert.equal(placing.touched, false);
  placing.tapAim(base.x + 24, base.z);
  assert.equal(placing.touched, true);
  placing.start('workshop', base.x + 20, base.z, 0, 1);
  assert.equal(placing.touched, false, 'a new placing shows it again');
  const env = envAt(placing.fp.x, placing.fp.z);
  placing.down(W / 2, H / 2, 'mouse', env, 0);
  assert.equal(placing.touched, true);
});

test("'edge': the squares really too close are the ones outside the centre limits, from the same rule as canPlace", () => {
  const { placing, level, match } = setup();
  const lim = edgeLimits(level, 'workshop');
  for (const [x, z] of [[level.minX + 9, 150], [level.minX + 12.5, 150], [level.minX + 30, 150], [200, level.minZ + 10], [200, level.minZ + 40]]) {
    const r = canPlace(match, 0, 'workshop', x, z, 0, { connect: false });
    const fp = footprint(level, 'workshop', x, z, 0);
    const outside = fp.x < lim.x0 || fp.x > lim.x1 || fp.z < lim.z0 || fp.z > lim.z1;
    assert.equal(r.reason === 'edge', outside, `centre (${fp.x}, ${fp.z})`);
  }
  placing.start('workshop', level.minX + 9, 150, 0, 0);
  assert.equal(placing.result.reason, 'edge');
  assert.ok(placing.model.limits, 'the view gets the limits');
  placing.aim(level.minX + 60, 150);
  assert.equal(placing.model.limits, null);
});

test('the hint line goes to the bottom where the outline covers less of it', () => {
  const env = { width: W, height: H };
  assert.equal(hintBottom(env, { x0: 300, y0: 40, x1: 560, y1: 200 }), true);
  assert.equal(hintBottom(env, { x0: 300, y0: 150, x1: 560, y1: 300 }), false, 'clear of the top: stays there');
  assert.equal(hintBottom(env, { x0: 100, y0: 0, x1: 760, y1: H }), false, 'under both alike: stays at the top');
  assert.equal(hintBottom(env, { x0: 290, y0: 56, x1: 600, y1: 270 }), true, 'a 50 m outline: the bottom is freer');
});

test('the outline cannot be pushed under a button that is really on the screen: [Box], the side switch, the menu button', () => {
  const { placing, base } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x, placing.fp.z);
  env.avoid = [{ x0: 4, y0: 36, x1: 72, y1: 100 }, { x0: 4, y0: 320, x1: 190, y1: 389 }]; // [Box] under the menu button, the West / East switch
  const spot = { x: 0, y: 0 };
  for (const [fx, fy] of [[30, 60], [10, 350], [100, 360], [40, 200]]) {
    placing.down(W / 2, H / 2, 'mouse', env, 0);
    placing.move(fx, fy, env, 0.1);
    placing.up();
    env.project(placing.fp.x, 0, placing.fp.z, spot);
    for (const r of env.avoid) assert.ok(!(spot.x > r.x0 + 6 && spot.x < r.x1 - 6 && spot.y > r.y0 + 6 && spot.y < r.y1 - 6), `finger at (${fx}, ${fy}): outline centre (${spot.x.toFixed(0)}, ${spot.y.toFixed(0)}) is under a button`);
  }
  // an outline the camera brought under one is moved out
  env.avoid = [{ x0: spot.x - 50, y0: spot.y - 50, x1: spot.x + 50, y1: spot.y + 50 }];
  assert.equal(placing.keepInView(env), true);
});

test('a refusal from the order goes when what it depended on changes: the reason follows the money', () => {
  const { placing, base } = setup();
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const short = orderState(false, true, true, true), enough = orderState(true, true, true, true);
  placing.refused('money', short);
  assert.equal(placing.text, REASONS.money);
  assert.equal(placing.result.ok, false);
  placing.syncRefusal(short);
  assert.equal(placing.text, REASONS.money, 'still short: it stays');
  placing.syncRefusal(enough);
  assert.equal(placing.text, '', 'the money is back: the line and the dimmed [OK] go');
  assert.equal(placing.result.ok, true);
  const rev = placing.revision;
  placing.syncRefusal(enough);
  assert.equal(placing.revision, rev, 'nothing to do the next frame');
  placing.refused('cap', short); // and it never hides a real refusal of the squares
  placing.aim(base.x + 22, base.z);
  assert.notEqual(placing.text, REASONS.cap, 'a move gives the squares\' own answer back');
});

test('after [OK] or [cancel] a tap on the dock\'s place is swallowed for 400 ms, and only there (the second tap of a double tap)', () => {
  const placing = createPlacing({ level: fixtureLevel(), check: () => ({ ok: true, cells: [] }) });
  const base = baseOf(placing.level, 0), env = envAt(base.x + 20, base.z), at = { x: 0, y: 0 };
  const s2 = createPlaceScreen(placing, null);
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  const seen = [];
  s2.frame(0, env, { setPlacement: (p) => { if (p) { at.x = p.x; at.y = p.y; seen.push(p); } }, setHintSpot() {} });
  assert.ok(seen.length);
  s2.ended(5000);
  assert.equal(s2.swallows(at.x + 20, at.y + 20, 5200), true, 'on the dock, 200 ms later');
  assert.equal(s2.swallows(at.x + 20, at.y + 20, 5401), false, 'after 400 ms the tap is a tap');
  assert.equal(s2.swallows(at.x + 400, at.y + 20, 5100), false, 'beside the dock it is a tap');
});

// Issue #234: the cable a building gets, shown with the outline.
test('the cable: a straight one while the outline moves, its way and price when it rests; no power is a calm refusal, not a red square', () => {
  const level = fixtureLevel(), base = baseOf(level, 0), asked = [];
  let power = true;
  const cable = (kind, fp, whole) => { asked.push(whole); return { ok: power, reason: power ? null : 'power', points: [{ x: 0, z: 0 }, { x: 1, z: 0 }], length: 45, cost: power && whole ? 12500 : 0, whole }; };
  const placing = createPlacing({ level, check: () => ({ ok: true, reason: null, cells: [] }), cable, cost: () => 100000 });
  placing.start('workshop', base.x + 20, base.z, 0, 0);
  assert.deepEqual([placing.model.cable.whole, placing.note, placing.text, placing.tone], [true, '100K + 12.5K cable', '', 'price']);
  placing.aim(base.x + 30, base.z);
  assert.deepEqual([placing.model.cable.whole, placing.note], [false, '100K'], 'on the move: no price of the cable yet');
  const n = asked.length;
  placing.tick(0); placing.tick(0.05);
  assert.equal(asked.length, n, 'nothing is worked out per frame');
  placing.tick(1);
  assert.deepEqual([asked.at(-1), placing.note], [true, '100K + 12.5K cable']);
  power = false;
  placing.recheck(); placing.tick(2);
  assert.deepEqual([placing.result.ok, placing.text, placing.tone, placing.model.cells.length, placing.confirmable()], [false, REASONS.power, 'calm', 0, false]);
  power = true;
  placing.recheck(); placing.tick(3);
  assert.equal(placing.confirmable(), true, 'a Plant came: it goes');
  placing.stop();
  assert.equal(placing.model.cable, null);
});

test('the cable: where the place itself is refused, that is the reason, and no way is looked for', () => {
  const level = fixtureLevel(), asked = [];
  const placing = createPlacing({ level, check: () => ({ ok: false, reason: 'steep', cells: [{ x: 1, z: 1 }] }), cable: (k, fp, whole) => { asked.push(whole); return { ok: false, reason: 'power', points: null, length: 0, cost: 0, whole }; } });
  placing.start('workshop', 100, 100, 0, 0);
  assert.deepEqual([placing.text, placing.tone, asked.includes(true)], [REASONS.steep, 'refused', false]);
});
