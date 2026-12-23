// Placing a building (#235, src/ui/placing.js): the model (an outline that exists from the pick, the cheap check on
// every move and the full one when it rests, turning, a reason for every refusal), the drag (the outline stays under the
// finger, on the screen, and never moves the map), where it starts (#400: a hall against its HQ) and where the reason stands:
// beside the outline, clear of the bar with [Turn] [Cancel] [Build] and of the title (design J08b). The bar itself: tests/build_mode.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { baseOf } from '../src/sim/match.js';
import { canPlace, extensionSpot, footprint, frontDir, EXTENSIONS, STRUCTURES } from '../src/sim/structures.js';
import { createPlaceScreen, SWALLOW_MS } from '../src/ui/place_screen.js';
import { BAR, barWidth, chipAt, createPlacing, edgeLimits, orderState, outlineStart, REASONS, reasonText, TURNABLE } from '../src/ui/placing.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveBuilding, hqMatch, hqOf } from './helpers/hq.js';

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
  for (const r of ['ended', 'locked', 'cap', 'money', 'power']) assert.ok(REASONS[r], r);
  for (const [r, t] of Object.entries(REASONS)) assert.ok(t.length <= 36 && !/[.!]$/.test(t), `${r}: "${t}" is short, no full stop`);
  assert.equal(reasonText('nonsense'), REASONS.kind, 'an unknown reason still says something');
  assert.equal(reasonText(null), '');
});

test('the outline exists from the start, on whole squares, with the check done', () => {
  const { placing, base, calls } = setup();
  assert.equal(placing.active, false);
  placing.start('plant', base.x + 20, base.z, 0, 0);
  assert.equal(placing.active, true);
  assert.equal(placing.kind, 'plant');
  const fp = footprint(placing.level, 'plant', base.x + 20, base.z, 0);
  assert.deepEqual([placing.fp.x, placing.fp.z, placing.fp.dir], [fp.x, fp.z, 0]);
  assert.ok(placing.result.ok, placing.result.reason);
  assert.deepEqual(calls, [false, true], 'the cheap check and one full one, at the start');
});

test('a move inside the same squares costs nothing; a move to other squares checks once, cheaply', () => {
  const { placing, base, calls } = setup();
  placing.start('plant', base.x + 20, base.z, 0, 0);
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
  placing.start('plant', base.x + 20, base.z, 0, 0);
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
  placing.start('plant', base.x + 20, base.z, 0, 0);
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
  placing.start('plant', base.x + 20, base.z, 0, 0);
  placing.aim(base.x + 20, -50); // off the island's edge area of the fixture level
  assert.equal(placing.result.ok, false);
  assert.ok(REASONS[placing.result.reason]);
  assert.ok(placing.result.cells.length > 0);
  assert.equal(placing.text, REASONS[placing.result.reason]);
});

test('[OK] is checked in full before it is allowed; a refusal from the order is shown too', () => {
  const { placing, base, calls } = setup();
  placing.start('plant', base.x + 20, base.z, 0, 0);
  assert.equal(placing.confirmable(), true);
  assert.equal(calls.at(-1), true, 'the full check ran for the confirm');
  placing.refused('money');
  assert.equal(placing.text, REASONS.money);
  assert.equal(placing.result.ok, false);
});

test('the bar is the design\'s (J08b): 240 x 74 px, 174 without [Turn], which a turret has not; a thumb hits every button', () => {
  for (const kind of ['extWheeled', 'extTracked', 'plant']) assert.equal(barWidth(kind), 240, kind);
  for (const kind of ['gunTurret', 'rocketTurret']) assert.equal(barWidth(kind), 174, kind);
  assert.equal(BAR.h, 74);
  assert.ok(Math.min(BAR.side, BAR.build, BAR.h - 2 * BAR.pad) >= 44, 'at least 44 px each way');
});

// What is on the screen at 852 x 393 while something is placed (CSS px, with a thumb's room of 8 px round it, as main.js measures it).
const ON_SCREEN = [
  { x0: 306, y0: -8, x1: W + 8, y1: 40 }, { x0: -8, y0: -8, x1: 40, y1: 40 }, { x0: 4, y0: 36, x1: 68, y1: 100 }, // the match HUD, the menu button, [Box]
  { x0: W - 248, y0: H - 82, x1: W + 8, y1: H + 8 }, { x0: 8, y0: H - 76, x1: 348, y1: H - 6, soft: true }, // the bar; the title and its line
];
const chipView = { x0: 8, y0: 8, x1: W - 8, y1: H - 8 }, CHIPS = [{ w: 96, h: 26 }, { w: 150, h: 26 }, { w: 226, h: 26 }]; // 'Too steep' to the longest reason
const meets = (p, size, b) => p.x < b.x1 && p.x + size.w > b.x0 && p.y < b.y1 && p.y + size.h > b.y0;
/** The px between the chip and the box, 0 when they touch. */
const apart = (p, size, b) => Math.max(b.x0 - (p.x + size.w), p.x - b.x1, b.y0 - (p.y + size.h), p.y - b.y1, 0);

test('the reason stands beside the outline, clear of it, of the buttons, the title and the HUD, wherever the outline is', () => {
  let n = 0;
  for (const size of CHIPS) for (const [w, h] of [[40, 34], [130, 120], [170, 200]]) for (let cx = 30; cx <= W - 30; cx += 37) for (let cy = 50; cy <= H - 30; cy += 23) {
    if (ON_SCREEN.some((r) => !r.soft && cx > r.x0 && cx < r.x1 && cy > r.y0 && cy < r.y1)) continue; // the outline is never pushed under those
    const box = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 }, p = chipAt(chipView, box, size, ON_SCREEN, { x: 0, y: 0, side: -1 }), at = `chip ${size.w} for an outline of ${w} x ${h} at (${cx}, ${cy}): ${JSON.stringify(p)}`;
    assert.ok(p.x >= 8 && p.y >= 8 && p.x + size.w <= W - 8 && p.y + size.h <= H - 8, `on the screen: ${at}`);
    assert.equal(meets(p, size, box), false, `clear of the outline: ${at}`);
    for (const r of ON_SCREEN) assert.equal(meets(p, size, r), false, `clear of what is on the screen: ${at}`);
    assert.ok(apart(p, size, box) <= 60, `beside it: ${at}`);
    n++;
  }
  assert.ok(n > 1000);
  const over = chipAt(chipView, { x0: -40, y0: -40, x1: W + 40, y1: H + 40 }, CHIPS[2], ON_SCREEN, { x: 0, y: 0, side: -1 });
  assert.ok(over.x >= 8 && over.x + 226 <= W - 8 && over.y >= 8 && over.y + 26 <= H - 8, 'an outline over the whole screen: it still stands on the screen');
});

test('the reason stays on the side of the outline it had for as long as that is free, so it does not jump about under a drag', () => {
  const size = CHIPS[1], out = { x: 0, y: 0, side: -1 }, at = (cx) => chipAt(chipView, { x0: cx - 65, y0: 130, x1: cx + 65, y1: 250 }, size, ON_SCREEN, out).side;
  assert.equal(at(400), 0, 'right of it first');
  const first = out.x;
  at(420);
  assert.equal(out.x, first + 20, 'it goes along with the outline');
  assert.equal(at(660), 1, 'no room there any more: left of it');
  assert.equal(at(500), 1, 'and there it stays');
});

test('drag: only a grab on the outline is used; beside it the map moves', () => {
  const { placing, base } = setup();
  placing.start('plant', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x, placing.fp.z);
  assert.equal(placing.down(W / 2, H / 2, env), true, 'in the middle of the outline');
  placing.up();
  assert.equal(placing.down(W / 2 + 300, H / 2, env), false, 'far beside it');
  assert.equal(placing.down(W / 2 + 14 * 8 / 2 + 60, H / 2, env), false);
  const idle = createPlacing({ level: placing.level, check: () => ({ ok: true, cells: [] }) });
  assert.equal(idle.down(W / 2, H / 2, env), false, 'not placing: never');
});

test('drag: the outline follows the mouse by the grab offset, snapped to squares', () => {
  const { placing, base } = setup();
  placing.start('plant', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x, placing.fp.z), x0 = placing.fp.x;
  placing.down(W / 2 + 10, H / 2, env);
  placing.move(W / 2 + 10 + 80, H / 2, env);
  assert.ok(Math.abs(placing.fp.x - (x0 + 10)) <= 1.01, `10 m east: ${placing.fp.x - x0}`);
  placing.up();
});

test('drag with a finger: small or big, the outline stays under it by the point it was grabbed at (#363)', () => {
  for (const [kind, px] of [['gunTurret', 4], ['gunTurret', 12], ['hq', 8]]) { // a turret of 16 px on the screen, one of 48 px, an HQ of 100 px
    const { placing, base } = setup();
    placing.start(kind, base.x + 20, base.z, 0, 0);
    const env = envAt(placing.fp.x, placing.fp.z, px), at = () => { const p = { x: 0, y: 0 }; env.project(placing.fp.x, 0, placing.fp.z, p); return p; };
    const c = at(), grab = { x: c.x + 5, y: c.y + 6 }, from = placing.fp, rev = placing.revision;
    assert.equal(placing.down(grab.x, grab.y, env), true, kind);
    for (let i = 0; i < 20; i++) placing.move(grab.x, grab.y, env); // the finger rests
    assert.deepEqual([placing.fp, placing.revision], [from, rev], `${kind}: a finger that holds it does not move it`);
    for (const [dx, dy] of [[24, 0], [24, -40], [-30, 32]]) {
      placing.move(grab.x + dx, grab.y + dy, env);
      const p = at(), slack = 2 * px * 0.5 + 0.1; // half a square of 2 m, as it snaps
      assert.ok(Math.abs(p.x - (c.x + dx)) <= slack && Math.abs(p.y - (c.y + dy)) <= slack, `${kind}: ${(p.x - c.x).toFixed(0)}, ${(p.y - c.y).toFixed(0)} px for a finger that went ${dx}, ${dy}`);
    }
    placing.up();
  }
});

test('drag to the screen edge: the outline stops inside the safe area and nothing else moves', () => {
  const { placing, base } = setup();
  placing.start('plant', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x, placing.fp.z);
  placing.down(W / 2, H / 2, env);
  placing.move(W + 200, -300, env); // the finger left the screen at the top right
  const p = { x: 0, y: 0 };
  env.project(placing.fp.x, 0, placing.fp.z, p);
  assert.ok(p.x <= env.safe.x1 + 8 && p.y >= env.safe.y0 - 8, `centre at ${p.x.toFixed(0)}, ${p.y.toFixed(0)}`);
  placing.up();
});

test('the outline is kept in view when the camera moves away from it', () => {
  const { placing, base } = setup();
  placing.start('plant', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x + 80, placing.fp.z); // the map panned 80 m
  assert.equal(placing.keepInView(env), true);
  const p = { x: 0, y: 0 };
  env.project(placing.fp.x, 0, placing.fp.z, p);
  assert.ok(p.x >= env.safe.x0 - 8 && p.x <= env.safe.x1 + 8);
  assert.equal(placing.keepInView(env), false, 'in view: nothing to do');
});

test('no garbage and no work in a frame where nothing moves', () => {
  const { placing, base, calls } = setup();
  placing.start('plant', base.x + 20, base.z, 0, 0);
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

test('where the outline starts (#400): a hall against its HQ, as it was always built; anything else ahead of the HQ, its front to the enemy', () => {
  const { match, level } = setup({ match: { hqs: true } });
  for (const side of [0, 1]) {
    const hq = hqOf(match, side), h = hq.dir * Math.PI / 2;
    for (const kind of EXTENSIONS) {
      const at = extensionSpot(hq, kind);
      assert.deepEqual(outlineStart(match, side, kind), { x: at.x, z: at.z, dir: hq.dir, hold: true }, `side ${side} ${kind}`);
    }
    for (const kind of ['plant', 'gunTurret', 'rocketTurret']) {
      const at = outlineStart(match, side, kind);
      assert.ok(Math.abs(at.x - (hq.x + Math.cos(h) * 24)) < 1e-9 && Math.abs(at.z - (hq.z + Math.sin(h) * 24)) < 1e-9, `${kind}: 24 m ahead`);
      assert.deepEqual([at.dir, at.hold], [frontDir(level, side), false]);
    }
  }
  giveBuilding(match, 0, 'plant', extensionSpot(hqOf(match, 0), 'extWheeled').x, extensionSpot(hqOf(match, 0), 'extWheeled').z);
  const other = outlineStart(match, 0, 'extWheeled'), spot = extensionSpot(hqOf(match, 0), 'extWheeled');
  assert.ok(canPlace(match, 0, 'extWheeled', other.x, other.z, other.dir).ok && Math.hypot(other.x - spot.x, other.z - spot.z) > 4, 'its place is taken: the nearest one that fits');
  assert.equal(other.dir, hqOf(match, 0).dir, 'facing the enemy');
});

test('with no place left the outline of a hall starts against the HQ and says what is in the way', () => {
  const { match, placing } = setup({ match: { hqs: true } });
  const hq = hqOf(match, 0);
  match.nav.speed.fill(0); match.nav.baseSpeed.fill(0); // no free ground anywhere
  giveBuilding(match, 0, 'plant', extensionSpot(hq, 'extTracked').x, extensionSpot(hq, 'extTracked').z);
  const at = outlineStart(match, 0, 'extTracked'), spot = extensionSpot(hq, 'extTracked');
  assert.deepEqual([at.x, at.z, at.dir], [spot.x, spot.z, spot.dir]);
  placing.start('extTracked', at.x, at.z, at.dir, 0, at.hold);
  assert.equal(placing.result.ok, false);
  assert.equal(placing.text, REASONS.building);
});

test('a hall holds the place it starts at while the map is elsewhere: [Build] at once puts it against the HQ, not at the screen\'s edge', () => {
  const { match, placing } = setup({ match: { hqs: true } });
  const at = outlineStart(match, 0, 'extWheeled'), away = envAt(at.x + 90, at.z);
  placing.start('extWheeled', at.x, at.z, at.dir, 0, at.hold);
  const fp = placing.fp;
  for (let i = 0; i < 5; i++) assert.equal(placing.keepInView(away), false, 'out of view it stays');
  assert.equal(placing.fp, fp);
  assert.equal(placing.confirmable(), true);
  assert.deepEqual([placing.fp.x, placing.fp.z], [extensionSpot(hqOf(match, 0), 'extWheeled').x, extensionSpot(hqOf(match, 0), 'extWheeled').z]);
  assert.equal(placing.keepInView(envAt(at.x, at.z)), false, 'now the player sees it');
  assert.equal(placing.keepInView(away), true, 'and from then on it is kept in view, as any outline');
  placing.start('extWheeled', at.x, at.z, at.dir, 1, at.hold);
  placing.tapAim(at.x + 10, at.z);
  assert.equal(placing.keepInView(away), true, 'nor does it hold once the player has put it somewhere');
  placing.start('plant', at.x, at.z, at.dir, 2);
  assert.equal(placing.keepInView(away), true, 'a Plant comes into view at once, as before');
});

test("'edge': the squares really too close are the ones outside the centre limits, from the same rule as canPlace", () => {
  const { placing, level, match } = setup();
  const lim = edgeLimits(level, 'plant');
  for (const [x, z] of [[level.minX + 9, 150], [level.minX + 12.5, 150], [level.minX + 30, 150], [200, level.minZ + 10], [200, level.minZ + 40]]) {
    const r = canPlace(match, 0, 'plant', x, z, 0, { connect: false });
    const fp = footprint(level, 'plant', x, z, 0);
    const outside = fp.x < lim.x0 || fp.x > lim.x1 || fp.z < lim.z0 || fp.z > lim.z1;
    assert.equal(r.reason === 'edge', outside, `centre (${fp.x}, ${fp.z})`);
  }
  placing.start('plant', level.minX + 5, 150, 0, 0);
  assert.equal(placing.result.reason, 'edge');
  assert.ok(placing.model.limits, 'the view gets the limits');
  placing.aim(level.minX + 60, 150);
  assert.equal(placing.model.limits, null);
});

test('the outline cannot be pushed under a button that is really on the screen: [Box], the side switch, the menu button', () => {
  const { placing, base } = setup();
  placing.start('plant', base.x + 20, base.z, 0, 0);
  const env = envAt(placing.fp.x, placing.fp.z);
  env.avoid = [{ x0: 4, y0: 36, x1: 72, y1: 100 }, { x0: 4, y0: 320, x1: 190, y1: 389 }]; // [Box] under the menu button, the West / East switch
  const spot = { x: 0, y: 0 };
  for (const [fx, fy] of [[30, 60], [10, 350], [100, 360], [40, 200]]) {
    placing.down(W / 2, H / 2, env);
    placing.move(fx, fy, env);
    placing.up();
    env.project(placing.fp.x, 0, placing.fp.z, spot);
    for (const r of env.avoid) assert.ok(!(spot.x > r.x0 + 6 && spot.x < r.x1 - 6 && spot.y > r.y0 + 6 && spot.y < r.y1 - 6), `finger at (${fx}, ${fy}): outline centre (${spot.x.toFixed(0)}, ${spot.y.toFixed(0)}) is under a button`);
  }
  // an outline the camera brought under one is moved out
  env.avoid = [{ x0: spot.x - 50, y0: spot.y - 50, x1: spot.x + 50, y1: spot.y + 50 }];
  assert.equal(placing.keepInView(env), true);
  // under words (the title) it may go: a tap goes through them
  env.project(placing.fp.x, 0, placing.fp.z, spot);
  env.avoid = [{ x0: spot.x - 50, y0: spot.y - 50, x1: spot.x + 50, y1: spot.y + 50, soft: true }];
  assert.equal(placing.keepInView(env), false);
});

test('a refusal from the order goes when what it depended on changes: the reason follows the money', () => {
  const { placing, base } = setup();
  placing.start('plant', base.x + 20, base.z, 0, 0);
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

test('the server refused for money the page still thought it had: the reason stays when the page learns so too, and goes when the money is there', () => {
  const { placing, base } = setup(), short = orderState(false, true, true), enough = orderState(true, true, true);
  placing.start('plant', base.x + 20, base.z, 0, 0);
  placing.refused('money', enough); // the answer came before the snapshot with the money in it
  placing.syncRefusal(enough);
  assert.equal(placing.text, REASONS.money);
  const rev = placing.revision;
  for (let i = 0; i < 3; i++) placing.syncRefusal(short);
  assert.deepEqual([placing.text, placing.result.ok, placing.revision], [REASONS.money, false, rev], 'the snapshot says the same as the server: [Build] stays grey');
  placing.syncRefusal(enough);
  assert.deepEqual([placing.text, placing.result.ok], ['', true]);
});

/** What the page is told, as ui/build_mode.js would show it. */
/** The page's part of placing (ui/build_mode.js); `safe`: the phone's edges [right, bottom] that the bar's own edge takes in. */
function fakeMode(size = { w: 120, h: 26 }, safe = [0, 0]) {
  const seen = { kind: null, ok: null, reason: null, at: null, tone: null, order: [] };
  return { seen, barSize: () => ({ w: barWidth(seen.kind) + safe[0], h: BAR.h + safe[1] }), setPlacement(kind, ok) { seen.kind = kind; seen.ok = kind ? ok : null; seen.order.push('bar'); }, reasonSize: () => size, setReason(p, text, tone) { seen.at = p && { ...p }; seen.reason = p ? text : null; seen.tone = p ? tone : null; } };
}

test('the page while placing: the kind and whether it fits go to the bar, the reason beside the outline; all of it goes with the placing', () => {
  const { match, placing, base } = setup({ match: { hqs: true } }), mode = fakeMode(), ground = [], screen = createPlaceScreen(placing, { setPlacement: (m) => ground.push(m) }), env = envAt(base.x + 10, base.z), hq = hqOf(match, 0);
  screen.frame(0, env, mode);
  assert.deepEqual([mode.seen.order, ground], [[], []], 'nothing is placed: nothing is written');
  placing.start('plant', base.x + 20, base.z, 0, 0);
  screen.frame(0, env, mode);
  assert.deepEqual([mode.seen.kind, mode.seen.ok, mode.seen.reason], ['plant', true, null], 'it fits: no reason, and no price either (design J08b)');
  placing.tapAim(hq.x, hq.z);
  screen.frame(0.1, env, mode);
  assert.deepEqual([mode.seen.ok, mode.seen.reason, mode.seen.tone], [false, REASONS.building, 'refused']);
  assert.equal(meets(mode.seen.at, { w: 120, h: 26 }, placing.box), false, 'beside the outline');
  placing.stop();
  screen.frame(0.2, env, mode);
  assert.deepEqual([mode.seen.kind, mode.seen.reason, ground.at(-1)], [null, null, null]);
  const n = mode.seen.order.length;
  screen.frame(0.3, env, mode);
  assert.equal(mode.seen.order.length, n, 'and nothing after that');
});

test('the bar stands on the screen before the outline is kept clear of it, in the very first frame', () => {
  const { placing, base } = setup(), mode = fakeMode(), screen = createPlaceScreen(placing, null), env = envAt(base.x, base.z);
  let asked = 0;
  Object.defineProperty(env, 'avoid', { get() { asked++; assert.equal(mode.seen.kind, 'plant', 'main.js measures the bar where it stands'); return []; } });
  placing.start('plant', base.x, base.z, 0, 0);
  screen.frame(0, env, mode);
  assert.ok(asked > 0);
});

test('after [Build] or [Cancel] a tap where the bar stood is swallowed for 400 ms, and only there (the second tap of a double tap)', () => {
  assert.equal(SWALLOW_MS, 400);
  for (const [kind, w] of [['plant', 240], ['gunTurret', 174]]) {
    const { placing, base } = setup(), env = envAt(base.x + 20, base.z), s2 = createPlaceScreen(placing, null);
    s2.ended(1000);
    assert.equal(s2.swallows(W - 20, H - 20, 1100), false, 'nothing was placed');
    placing.start(kind, base.x + 20, base.z, 0, 0);
    s2.frame(0, env, fakeMode());
    s2.ended(5000);
    placing.stop();
    assert.equal(s2.swallows(W - 50, H - 37, 5200), true, 'on [Build], 200 ms later');
    assert.equal(s2.swallows(W - w + 10, H - 37, 5200), true, `on the first button of ${w} px`);
    assert.equal(s2.swallows(W - 50, H - 37, 5401), false, 'after 400 ms the tap is a tap');
    assert.equal(s2.swallows(W - w - 30, H - 37, 5100), false, 'beside the bar it is a tap');
    assert.equal(s2.swallows(W - 50, H - 100, 5100), false, 'above it too');
  }
  // a phone with a camera island and a home line: the bar keeps clear of them, so it reaches further into the screen
  const { placing, base } = setup(), screen = createPlaceScreen(placing, null);
  placing.start('gunTurret', base.x + 20, base.z, 0, 0);
  screen.frame(0, envAt(base.x + 20, base.z), fakeMode(undefined, [59, 21]));
  screen.ended(5000);
  assert.equal(screen.swallows(W - 59 - 174 + 10, H - 21 - 74 + 10, 5100), true, 'on the top left of [Cancel]');
  assert.equal(screen.swallows(W - 59 - 174 - 30, H - 50, 5100), false, 'beside it');
});

test('what a place says: nothing when it fits, a refusal of the power calmly (#294), any other in rust', () => {
  const level = fixtureLevel(), base = baseOf(level, 0);
  const placing = createPlacing({ level, check: () => ({ ok: true, reason: null, cells: [] }) });
  placing.start('plant', base.x + 20, base.z, 0, 0);
  assert.deepEqual([placing.text, 'cable' in placing.model, 'note' in placing], ['', false, false], 'the price stood on the tile (J08c)');
  placing.refused('power');
  assert.deepEqual([placing.text, placing.tone], [REASONS.power, 'calm']);
  placing.refused('unit');
  assert.deepEqual([placing.text, placing.tone], [REASONS.unit, 'refused']);
  placing.stop();
});
