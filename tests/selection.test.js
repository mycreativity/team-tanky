import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSelection, foesOf, partDisc, ringOf } from '../src/input/selection.js';

// Tanks on a flat "screen": each unit carries its own screen position (sx, sy), so
// screenOf is trivial and the tests are about the rules, not the projection.
const unit = (id, side, kind, sx, sy, hp = 100) => ({ id, side, kind, sx, sy, hp, x: sx, z: sy });
const screenOf = (u) => ({ x: u.sx, y: u.sy });
const GROUND = { x: 500, y: 0, z: 400 };

function scene() {
  return [
    unit(1, 0, 'light', 100, 100),
    unit(2, 0, 'light', 300, 100),
    unit(3, 0, 'heavy', 500, 100),
    unit(4, 0, 'light', 700, 100), // off screen in the double-tap test
    unit(5, 1, 'light', 100, 300), // enemy
    unit(6, 0, 'light', 900, 300, 0), // dead
  ];
}

/** Selects every live own tank of `side` (the [All] button is gone, story 15): a box round everything. Returns the ids. */
const all = (sel, units, side) => sel.box({ x0: -1, y0: -1, x1: 1, y1: 1, units, side, screenOf: () => ({ x: 0, y: 0 }) })?.select ?? [];

/** A tap at (x, y) at time `now` with the usual arguments. */
function tapper(sel, units, { side = 0, visibleIds = units.map((u) => u.id), ground = GROUND } = {}) {
  return (x, y, now = 0) => sel.tap({ x, y, units, side, screenOf, visibleIds, ground, now });
}

test('tap own tank selects only it', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap = tapper(sel, scene());
  assert.deepEqual(tap(102, 98), { select: [1] });
  assert.deepEqual(sel.ids(), [1]);
  // With several selected, a tap on one of them leaves only that one.
  all(sel, scene(), 0);
  assert.deepEqual(tap(300, 100, 1000), { select: [2] });
  assert.deepEqual(sel.ids(), [2]);
});

test('tap another own tank switches', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap = tapper(sel, scene());
  tap(100, 100, 0);
  assert.deepEqual(tap(500, 100, 1000), { select: [3] });
  assert.deepEqual(sel.ids(), [3]);
});

test('tap selected tank again clears', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap = tapper(sel, scene());
  tap(100, 100, 0);
  assert.deepEqual(tap(100, 100, 1000), { select: [] }); // later than a double-tap
  assert.deepEqual(sel.ids(), []);
});

test('tap ground with a selection gives move', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap = tapper(sel, scene());
  tap(100, 100, 0);
  tap(300, 100, 1000); // switch to 2
  all(sel, scene(), 0);
  assert.deepEqual(tap(400, 250, 2000), { move: { ids: [1, 2, 3, 4], x: GROUND.x, z: GROUND.z } });
  assert.deepEqual(sel.ids(), [1, 2, 3, 4], 'the selection stays after an order');
});

test('tap ground with nothing selected gives null', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap = tapper(sel, scene());
  assert.equal(tap(400, 250), null);
  // A tap on nothing at all (above the horizon: no ground point) is null even with a selection.
  tap(100, 100, 0);
  assert.equal(tapper(sel, scene(), { ground: null })(400, 250, 1000), null);
  assert.deepEqual(sel.ids(), [1]);
});

test('tap enemy with a selection gives attack', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap = tapper(sel, scene());
  assert.equal(tap(100, 300, 0), null, 'an enemy with nothing selected: nothing happens');
  tap(300, 100, 1000);
  assert.deepEqual(tap(105, 305, 2000), { attack: { ids: [2], target: 5 } });
  assert.deepEqual(sel.ids(), [2]);
});

test('double-tap selects all own tanks of that kind in visibleIds', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const units = scene();
  // 4 is a light tank off screen; 6 a dead light tank; 5 an enemy light tank.
  const tap = tapper(sel, units, { visibleIds: new Set([1, 2, 3, 5, 6]) });
  assert.deepEqual(tap(100, 100, 0), { select: [1] });
  assert.deepEqual(tap(101, 99, 300), { select: [1, 2] });
  assert.deepEqual(sel.ids(), [1, 2]);
  // The second tap of a double-tap on the only selected tank selects its kind, it does not clear.
  const sel2 = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap2 = tapper(sel2, units, { visibleIds: [1, 2, 3] });
  tap2(500, 100, 0);
  assert.deepEqual(tap2(500, 100, 2000), { select: [] });
  assert.deepEqual(tap2(500, 100, 2200), { select: [3] }, 'tap 1 cleared, tap 2 selects the kind on screen');
  // Too slow: an ordinary second tap (which clears).
  const sel3 = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap3 = tapper(sel3, units);
  tap3(100, 100, 0);
  assert.deepEqual(tap3(100, 100, 351), { select: [] });
  // Two quick taps on two different tanks are two single taps.
  const sel4 = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap4 = tapper(sel4, units);
  tap4(100, 100, 0);
  assert.deepEqual(tap4(300, 100, 100), { select: [2] });
});

test('tap within 28 px of a tank hits it, beyond does not', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap = tapper(sel, scene());
  assert.deepEqual(tap(100 + 27.9, 100, 0), { select: [1] });
  sel.clear();
  assert.equal(tap(100 + 28.1, 100, 1000), null);
  assert.deepEqual(tap(100, 100 - 19, 2000), { select: [1] }); // diagonal: 28 px is a circle
  assert.deepEqual(tap(100 + 20, 100 + 20, 3000), { move: { ids: [1], x: GROUND.x, z: GROUND.z } }); // 28.3 px away
  // A dead tank is never hit.
  sel.clear();
  assert.equal(tap(900, 300, 4000), null);
});

test('two overlapping own tanks: the nearer to the tap wins', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  // At far zoom two tanks a few pixels apart: both within the hit radius of any tap near them.
  const units = [unit(1, 0, 'light', 200, 200), unit(2, 0, 'heavy', 206, 202)];
  const tap = tapper(sel, units);
  assert.deepEqual(tap(198, 199, 0), { select: [1] }); // 2.2 px from 1, 8.5 px from 2
  assert.deepEqual(tap(208, 203, 1000), { select: [2] }); // 2.2 px from 2, 8.5 px from 1
  assert.deepEqual(tap(202, 200, 2000), { select: [1] }); // 2 px from 1, 4.5 px from 2
  // Nothing selected: an enemy on top of an own tank does not block selecting it.
  const sel2 = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const mixed = [unit(1, 0, 'light', 200, 200), unit(3, 1, 'light', 203, 200)];
  assert.deepEqual(tapper(sel2, mixed)(203, 200, 0), { select: [1] });
  // With a selection the nearer of the two wins, so the enemy can be attacked.
  assert.deepEqual(tapper(sel2, mixed)(203, 200, 1000), { attack: { ids: [1], target: 3 } });
});

test('all() returns every live own tank', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  assert.deepEqual(all(sel, scene(), 0), [1, 2, 3, 4]);
  assert.deepEqual(sel.ids(), [1, 2, 3, 4]);
  assert.deepEqual(all(sel, scene(), 1), [5]);
  assert.deepEqual(sel.ids(), [5]);
});

test('switching side: clear() empties the selection; a dead tank leaves it at the next tap', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const units = scene();
  all(sel, units, 0);
  sel.clear();
  assert.deepEqual(sel.ids(), []);
  all(sel, units, 0);
  units[1].hp = 0; // tank 2 destroyed
  assert.deepEqual(tapper(sel, units)(400, 250, 0), { move: { ids: [1, 3, 4], x: GROUND.x, z: GROUND.z } });
  assert.deepEqual(sel.ids(), [1, 3, 4]);
});

// Tanks with a size on screen: screenOf also gives the radius r in px.
const sized = (id, side, kind, sx, sy, r) => ({ ...unit(id, side, kind, sx, sy), r });
const screenOfSized = (u) => ({ x: u.sx, y: u.sy, r: u.r });

test('a big tank on screen is hit on its body, far beyond 28 px from its centre', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const units = [sized(1, 0, 'heavy', 200, 200, 80)];
  const tap = (x, y, now) => sel.tap({ x, y, units, side: 0, screenOf: screenOfSized, visibleIds: [1], ground: GROUND, now });
  assert.deepEqual(tap(270, 200, 0), { select: [1] }, '70 px from the centre, inside its 80 px radius');
  assert.deepEqual(tap(200 + 80 + 27, 200, 1000), { select: [] }, '27 px beyond its edge still hits (and clears)');
  sel.clear();
  assert.equal(tap(200 + 80 + 29, 200, 2000), null, '29 px beyond its edge misses');
});

test('a small tank beside a big one wins when the tap is nearer its centre', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  // The small tank sits on the big one's disc; both discs contain the tap.
  const units = [sized(1, 0, 'heavy', 200, 200, 80), sized(2, 0, 'light', 260, 200, 10)];
  const tap = (x, y, now) => sel.tap({ x, y, units, side: 0, screenOf: screenOfSized, visibleIds: [1, 2], ground: GROUND, now });
  assert.deepEqual(tap(255, 200, 0), { select: [2] });
  assert.deepEqual(tap(230, 200, 1000), { select: [1] }, 'nearer the big one: it wins');
  // Outside the small disc but inside the big one: the big one (distance 0 to its disc) wins.
  sel.clear();
  assert.deepEqual(tap(260, 220, 2000), { select: [1] });
});

test('the second tap of a double-tap goes to the first tank, not to an enemy overlapping it', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const units = [unit(1, 0, 'light', 200, 200), unit(2, 0, 'light', 400, 200), unit(5, 1, 'light', 212, 200)];
  const tap = (x, y, now) => sel.tap({ x, y, units, side: 0, screenOf, visibleIds: [1, 2, 5], ground: GROUND, now });
  assert.deepEqual(tap(203, 200, 0), { select: [1] });
  // The enemy's centre is nearer this tap (2 px against 10 px), but it is the double-tap's second tap.
  assert.deepEqual(tap(210, 200, 200), { select: [1, 2] });
  // Later, the same tap is an attack on the enemy.
  assert.deepEqual(tap(210, 200, 2000), { attack: { ids: [1, 2], target: 5 } });
});

test('has(id) agrees with ids() without copying them', () => {
  const sel = createSelection();
  const units = scene();
  all(sel, units, 0);
  for (const u of units) assert.equal(sel.has(u.id), sel.ids().includes(u.id), `tank ${u.id}`);
  sel.clear();
  assert.equal(sel.has(1), false);
});

test('count and idAt read the selection without a copy', () => {
  const units = scene();
  const sel = createSelection();
  assert.equal(sel.count(), 0);
  all(sel, units, 0);
  assert.equal(sel.count(), sel.ids().length);
  assert.equal(sel.idAt(0), sel.ids()[0]);
  sel.clear();
  assert.equal(sel.count(), 0);
});

test('box select: own live tanks whose centre is inside, any drag direction; else keeps the selection', () => {
  const sel = createSelection();
  const units = [
    { id: 1, side: 0, kind: 'light', hp: 5 }, { id: 2, side: 0, kind: 'heavy', hp: 5 },
    { id: 3, side: 1, kind: 'light', hp: 5 }, { id: 4, side: 0, kind: 'light', hp: 0 },
    { id: 5, side: 0, kind: 'light', hp: 5 },
  ];
  const at = { 1: { x: 10, y: 10 }, 2: { x: 30, y: 20 }, 3: { x: 20, y: 20 }, 4: { x: 15, y: 15 }, 5: { x: 200, y: 200 } };
  const screenOf = (u) => at[u.id];
  assert.deepEqual(sel.box({ x0: 0, y0: 0, x1: 50, y1: 50, units, side: 0, screenOf }), { select: [1, 2] });
  assert.deepEqual(sel.box({ x0: 50, y0: 50, x1: 0, y1: 0, units, side: 0, screenOf }), { select: [1, 2] }, 'dragged up and left');
  assert.deepEqual(sel.box({ x0: 40, y0: 0, x1: 0, y1: 12, units, side: 0, screenOf }), { select: [1] });
  assert.equal(sel.box({ x0: 100, y0: 100, x1: 150, y1: 150, units, side: 0, screenOf }), null);
  assert.deepEqual(sel.ids(), [1], 'an empty box keeps the selection');
});

// Salvage step 1 task 5: enemy buildings and gunless units (the Mule and its wrecks went in #294).
const hq = (side, sx, sy, hp = 500) => ({ id: 200000 + side, side, kind: 'hq', building: true, sx, sy, hp, x: sx, z: sy });
const scorpion = (id, side, sx, sy) => unit(id, side, 'artillery', sx, sy);

function tapW(sel, units, x, y, now = 0, side = 0) {
  return sel.tap({ x, y, units, side, screenOf, visibleIds: units.map((u) => u.id), ground: GROUND, now });
}

test('tap on an enemy HQ with a selection is an attack on it', () => {
  const sel = createSelection();
  const units = [unit(1, 0, 'light', 100, 100), hq(1, 800, 100)];
  all(sel, units, 0);
  assert.deepEqual(tapW(sel, units, 800, 100), { attack: { ids: [1], target: 200001 } });
  const units1 = [unit(1, 1, 'light', 100, 100), hq(0, 800, 100)];
  const sel1 = createSelection();
  all(sel1, units1, 1);
  assert.deepEqual(tapW(sel1, units1, 800, 100, 0, 1), { attack: { ids: [1], target: 200000 } });
});

test('the enemy base is one target (#385): a tap on a hall attacks its HQ; no hall is a target of its own, and a ruin is none', () => {
  const at = (id, side, kind, sx, sy, more) => ({ id, side, kind, sx, sy, x: sx, z: sy, hp: 1, ruin: false, ...more });
  const list = [at(200000, 0, 'hq', 100, 500), at(200001, 1, 'hq', 800, 100), at(200002, 1, 'extTracked', 800, 160), at(200003, 1, 'extWheeled', 800, 40, { ruin: true }),
    at(200004, 1, 'plant', 900, 300), at(200005, 0, 'extWheeled', 100, 560)];
  const foes = foesOf(list, 0);
  assert.deepEqual(foes.map((b) => [b.id, b.building, b.parts.map((p) => p.id)]), [[200001, true, [200001, 200002]], [200004, true, [200004]]]);
  assert.deepEqual(foesOf(list, 1).map((b) => [b.id, b.parts.length]), [[200000, 2]], 'the other way round');
  const units = [unit(1, 0, 'light', 100, 100), ...foes], sel = createSelection();
  all(sel, units, 0);
  const discOf = (p) => ({ x: p.sx, y: p.sy, r: 20 });
  const tap = (x, y) => sel.tap({ x, y, units, side: 0, screenOf: (u) => (u.building ? partDisc(u, x, y, discOf) : screenOf(u)), visibleIds: [1], ground: GROUND, now: 0 });
  assert.deepEqual(tap(805, 175), { attack: { ids: [1], target: 200001 } }, 'on the hall');
  assert.deepEqual(tap(800, 95), { attack: { ids: [1], target: 200001 } }, 'on the HQ');
  assert.deepEqual(tap(900, 300), { attack: { ids: [1], target: 200004 } }, 'the Plant is a building of its own');
  assert.ok(tap(800, 250).move, 'beside the base: the ground');
  assert.equal(partDisc(foes[0], 0, 0, () => null), null, 'behind the camera');
});

test('the ring of an attack on a building goes round all of it: the whole base (#385)', () => {
  const near = (r, x, z, radius) => { for (const [k, v] of Object.entries({ x, z, r: radius })) assert.ok(Math.abs(r[k] - v) < 1e-9, `${k}: ${r[k]}, expected ${v}`); };
  for (const [heading, right] of [[0, [0, 1]], [Math.PI / 2, [-1, 0]]]) { // `right`: where the HQ's right flank is
    const box = (id, kind, across, length, width) => ({ id, side: 1, kind, x: 50 + right[0] * across, z: 20 + right[1] * across, heading, length, width, hp: 1, ruin: false });
    const hq = box(200000, 'hq', 0, 12, 16), wheeled = box(200001, 'extWheeled', -12, 10, 8), tracked = box(200002, 'extTracked', 12, 10, 8);
    near(ringOf(foesOf([hq], 0)[0]), 50, 20, 11);
    near(ringOf(foesOf([hq, wheeled, tracked], 0)[0]), 50, 20, Math.hypot(5, 16) + 1);
    near(ringOf(foesOf([hq, tracked], 0)[0]), 50 + right[0] * 4, 20 + right[1] * 4, Math.hypot(12, 24) / 2 + 1);
  }
  // whatever way a part faces and wherever it stands: every corner lies inside the ring, the outermost one the margin away from it
  const hq = { id: 200000, side: 1, kind: 'hq', x: 50, z: 20, heading: 0.7, length: 12, width: 16, hp: 1, ruin: false };
  const parts = [hq, { ...hq, id: 200001, kind: 'extWheeled', x: 71, z: 31, heading: 0.7 + Math.PI / 2, length: 10, width: 8 }, { ...hq, id: 200002, kind: 'extTracked', x: 38, z: 44, heading: 0.7 - Math.PI / 2, length: 10, width: 8 }];
  const ring = ringOf(foesOf(parts, 0)[0], 2);
  const far = parts.flatMap((p) => [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([l, w]) => {
    const u = l * p.length / 2, v = w * p.width / 2;
    return Math.hypot(p.x + u * Math.cos(p.heading) - v * Math.sin(p.heading) - ring.x, p.z + u * Math.sin(p.heading) + v * Math.cos(p.heading) - ring.z);
  }));
  assert.ok(Math.abs(Math.max(...far) - (ring.r - 2)) < 1e-9, `the outermost corner is ${Math.max(...far)} m from the middle, the ring ${ring.r}`);
});

test('a Scorpion among the selected is left out of an attack order', () => {
  const sel = createSelection();
  const units = [unit(1, 0, 'light', 100, 100), scorpion(2, 0, 200, 100), unit(5, 1, 'light', 600, 300), hq(1, 800, 100)];
  all(sel, units, 0);
  assert.deepEqual(tapW(sel, units, 600, 300), { attack: { ids: [1], target: 5 } });
  assert.deepEqual(tapW(sel, units, 800, 100), { attack: { ids: [1], target: 200001 } });
});

test('only Scorpions selected: an attack tap returns null and does not throw', () => {
  const sel = createSelection();
  const units = [scorpion(2, 0, 200, 100), unit(5, 1, 'light', 600, 300), hq(1, 800, 100)];
  all(sel, units, 0);
  assert.equal(tapW(sel, units, 600, 300), null);
  assert.equal(tapW(sel, units, 800, 100), null);
});

test('story 15: a double tap on the ground clears the selection; far apart, slow, or after a unit tap it does not', () => {
  const sel = createSelection({ hitRadiusPx: 28, doubleTapMs: 350 });
  const tap = tapper(sel, scene());
  all(sel, scene(), 0);
  assert.ok(tap(400, 250, 0).move, 'the first tap is still a move');
  assert.deepEqual(tap(410, 255, 200), { select: [] }, 'the second, close and quick, deselects');
  assert.deepEqual(sel.ids(), []);
  assert.equal(tap(400, 250, 300), null, 'a third tap with nothing selected: nothing');
  all(sel, scene(), 0);
  tap(400, 250, 1000);
  assert.ok(tap(400, 250, 1400).move, 'too slow: a second move');
  assert.ok(tap(600, 250, 1500).move, 'too far apart: a second move');
  all(sel, scene(), 0);
  tap(400, 250, 3000);
  tap(102, 98, 3100);
  assert.deepEqual(sel.ids(), [1]);
  assert.ok(tap(400, 250, 3200).move, 'a unit tap in between starts over');
  sel.clear();
  tap(102, 98, 4000);
  assert.deepEqual(tap(102, 98, 4100), { select: [1, 2, 4] }, 'a double tap on a unit still selects its kind on screen');
});
