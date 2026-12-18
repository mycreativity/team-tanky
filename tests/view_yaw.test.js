// Which way the camera looks (src/render/view_yaw.js, issue #226): along -Z on a level without `camera`, from behind the
// own start on one with `camera: 'behind'`; and when the online page turns it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewYaw, viewAxes, createSeatView, openingFocus, sideNames } from '../src/render/view_yaw.js';
import { loadLevelFolder } from './helpers/level_folder.js';

const behind = (a, b) => ({ camera: 'behind', bases: [{ kind: 'bay', ...a }, { kind: 'massif', ...b }] });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} is not ${b}`);

test('viewYaw: 0 for both sides of a level without `camera`', async () => {
  const { level } = await loadLevelFolder('island_03');
  for (const side of [0, 1, null]) assert.equal(viewYaw(level, side), 0);
});

test('viewYaw: from the own base to the other one, in quarter turns; no side is the west side', () => {
  const l = behind({ x: 100, z: 120 }, { x: 400, z: 150 });
  near(viewYaw(l, 0), -Math.PI / 2);
  near(viewYaw(l, null), -Math.PI / 2);
  near(viewYaw(l, undefined), -Math.PI / 2);
  near(viewYaw(l, 1), Math.PI / 2);
  const s = behind({ x: 100, z: 400 }, { x: 120, z: 100 }); // from south to north: as ever
  near(viewYaw(s, 0), 0);
  near(Math.abs(viewYaw(s, 1)), Math.PI);
  // The sides are the base kinds', not the order in the file (sim/match.js baseOf).
  const swapped = { camera: 'behind', bases: [l.bases[1], l.bases[0]] };
  near(viewYaw(swapped, 0), -Math.PI / 2);
});

test('viewAxes: forward and screen right on the ground, exact at quarter turns', () => {
  assert.deepEqual(Object.values(viewAxes(0)).map((v) => v + 0), [0, -1, 1, 0]);
  assert.deepEqual(Object.values(viewAxes(-Math.PI / 2)).map((v) => v + 0), [1, 0, 0, 1]);
  assert.deepEqual(Object.values(viewAxes(Math.PI / 2)).map((v) => v + 0), [-1, 0, 0, -1]);
});

test('createSeatView: a seat given after the welcome turns the view once; the same seat again, as at every later message, does not', () => {
  const turns = [];
  const seat = createSeatView((side) => turns.push(side));
  seat(null); seat(null); // an onlooker: the view starts as side null's
  assert.deepEqual(turns, []);
  seat(1); // the seat, at the match start
  for (let i = 0; i < 5; i++) seat(1); // a reconnect, a rematch, a full state
  assert.deepEqual(turns, [1]);
  seat(null); // left the match: the start screen's view again
  seat(0);
  assert.deepEqual(turns, [1, null, 0]);
});

test('online_game.js turns the view where the camera goes to the own base, never on a snapshot', async () => {
  const { default: fs } = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/net/online_game.js', import.meta.url), 'utf8');
  const body = (name, end) => { const i = src.indexOf(name); assert.ok(i > 0, name); return src.slice(i, src.indexOf(end, i)); };
  const own = body('function focusOwn(', '\n  }\n');
  assert.ok(own.indexOf('seatView(side)') > 0, 'focusOwn turns the view');
  assert.ok(own.indexOf('seatView(side)') < own.indexOf('holdView'), 'before ?view is kept');
  assert.ok(own.indexOf('seatView(side)') < own.indexOf('focus('), 'before the camera moves there'); // #283: no glide from a start screen any more
  // The welcome after Leave match gives no seat: focusOwn does nothing then, so the view is turned back here.
  assert.match(body('onWelcome(msg)', '\n    },'), /\n\s*if \(seated\(\) && side !== focusedSide\) focusOwn\(null\);\n\s*else seatView\(side\);/);
  assert.ok(!body('onSnap(msg)', '\n    },').includes('seatView'));
  assert.ok(!body('\n    frame(time, viewRect', '\n    },').includes('seatView'));
});

test('the opening view: ahead of the start point on a level seen from behind, the start point elsewhere', () => {
  const level = behind({ x: 100, z: 50 }, { x: 400, z: 60 });
  for (const [side, x, z] of [[0, 100 + 5, 50], [1, 400 - 5, 60]]) {
    const p = openingFocus(level, side, 100);
    near(p.x, x); near(p.z, z);
  }
  delete level.camera;
  assert.deepEqual(openingFocus(level, 0, 100), { x: 100, z: 50 });
  assert.equal(openingFocus({ bases: [] }, 0, 100), null);
});

test('valley_02 (#293): bases south and north, so side 0 looks north (-Z) and side 1 south (+Z); screen right is east for side 0', async () => {
  const { level } = await loadLevelFolder('valley_02');
  assert.equal(level.camera, 'behind');
  near(viewYaw(level, 0), 0);
  near(Math.abs(viewYaw(level, 1)), Math.PI);
  assert.deepEqual(Object.values(viewAxes(viewYaw(level, 0))).map((v) => v + 0), [0, -1, 1, 0]);
  assert.deepEqual(Object.values(viewAxes(viewYaw(level, 1))).map((v) => v + 0), [0, 1, -1, 0]);
});

test('valley_02 (#293): the opening view puts each side\'s own base just below the middle of the screen, the enemy ahead', async () => {
  const { level } = await loadLevelFolder('valley_02');
  for (const side of [0, 1]) {
    const own = level.bases.find((b) => b.kind === (side === 0 ? 'bay' : 'massif'));
    const enemy = level.bases.find((b) => b !== own);
    const { fx, fz } = viewAxes(viewYaw(level, side));
    const p = openingFocus(level, side, 200);
    const ahead = (q) => (q.x - p.x) * fx + (q.z - p.z) * fz; // metres up the screen from the focus
    assert.ok(ahead(own) < 0 && ahead(own) > -20, `side ${side}: own base ${ahead(own)} m below the focus`);
    assert.ok(ahead(enemy) > 100, `side ${side}: the enemy ${ahead(enemy)} m ahead`);
  }
});

test('sideNames: the sandbox switch names each side by where its base lies, West / East or South / North (#293)', async () => {
  assert.deepEqual(sideNames(behind({ x: 100, z: 120 }, { x: 400, z: 150 })), ['West', 'East']);
  assert.deepEqual(sideNames(behind({ x: 400, z: 120 }, { x: 100, z: 150 })), ['East', 'West']);
  assert.deepEqual(sideNames(behind({ x: 106, z: 201 }, { x: 106, z: 51 })), ['South', 'North']);
  assert.deepEqual(sideNames((await loadLevelFolder('valley_02')).level), ['South', 'North']);
  assert.deepEqual(sideNames({ bases: [] }), ['West', 'East']);
});
