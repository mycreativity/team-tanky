// The profile's model (#278): the bar and the ladder at 0 points, exactly on a threshold and above the top rank; the catalog's thresholds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { view, tap } from '../src/journey/screens/profile/model.js';

const POINTS = [0, 40, 100, 350, 600, 900, 2000, 3500, 4500, 5500, 8000, 10000, 12000, 14500, 17000];
const catalog = (points = POINTS) => ({ rev: 1, ranks: points.map((p, i) => ({ id: i + 1, points: p, units: [] })) });
const st = (rp, rank, over = {}, cat = catalog()) => ({ conn: 'online', catalog: cat, player: { name: 'Marten', rp, rank, stats: { battles: 141, won: 84, destroyed: 1010, parts: 13900 } }, ...over });

test('0 points: rank 1, empty bar, 40 to Gunner', () => {
  const v = view(st(0, 1));
  assert.equal(v.rankName, 'Rookie'); assert.equal(v.bar, 0); assert.equal(v.toNext, 40); assert.equal(v.nextName, 'Gunner'); assert.equal(v.top, false);
  assert.deepEqual(v.ladder.map((r) => r.state), ['current', ...Array(14).fill('locked')]);
});

test('the design: 2 215 points at Commander, 1 285 to Lieutenant', () => {
  const v = view(st(2215, 7));
  assert.equal(v.toNext, 1285); assert.equal(v.nextName, 'Lieutenant');
  assert.ok(Math.abs(v.bar - 215 / 1500) < 1e-9);
  assert.deepEqual(v.ladder.map((r) => r.points), POINTS);
  assert.deepEqual(v.ladder.map((r) => r.state), [...Array(6).fill('passed'), 'current', ...Array(8).fill('locked')]);
  assert.deepEqual(v.numbers.map((n) => n.value), [141, 84, 1010, 13900]);
});

test('exactly on a threshold: the new rank starts with an empty bar', () => {
  const v = view(st(3500, 8));
  assert.equal(v.rankName, 'Lieutenant'); assert.equal(v.bar, 0); assert.equal(v.toNext, 1000);
  const below = view(st(3499, 7));
  assert.equal(below.toNext, 1); assert.ok(below.bar < 1);
});

test('the highest rank: full bar, nothing to go, even above the top threshold', () => {
  for (const rp of [17000, 25000]) {
    const v = view(st(rp, 15));
    assert.equal(v.top, true); assert.equal(v.bar, 1); assert.equal(v.toNext, 0); assert.equal(v.nextName, null); assert.equal(v.ladder[14].state, 'current');
  }
});

test('thresholds of the catalog (changed in /admin) show; the bar never leaves 0 to 1', () => {
  const v = view(st(150, 2, {}, catalog([0, 200, 400, 500, 700, 900, 2000, 3500, 5500, 8000, 12000, 17000])));
  assert.equal(v.ladder[1].points, 200); assert.equal(v.toNext, 250);
  const raised = view(st(150, 2, {}, catalog([0, 300, 500, 550, 700, 900, 2000, 3500, 5500, 8000, 12000, 17000]))); // the rank follows the server: rp below its own threshold
  assert.equal(raised.bar, 0); assert.equal(raised.toNext, 350);
});

test('no catalog (cold start offline): the cached player shows, thresholds unknown', () => {
  const v = view({ conn: 'offline', catalog: null, player: st(2215, 7).player });
  assert.equal(v.empty, false); assert.equal(v.known, false); assert.equal(v.toNext, null); assert.equal(v.bar, 0); assert.equal(v.offline, true);
  assert.deepEqual(v.ladder.map((r) => r.points), Array(15).fill(null));
  assert.equal(view({ conn: 'offline', catalog: null, player: st(0, 15).player }).top, true);
});

test('rp already past the next threshold: the next rank is coming up', () => {
  const v = view(st(3600, 7));
  assert.equal(v.due, true); assert.equal(v.toNext, 0); assert.equal(v.bar, 1);
  assert.equal(view(st(3499, 7)).due, false);
  assert.equal(view(st(17500, 15)).due, false);
});

test('no player: empty; Change look needs the server', () => {
  assert.equal(view({ conn: 'online', catalog: catalog(), player: null }).empty, true);
  assert.deepEqual(tap(st(0, 1), 'look'), { open: 'look' });
  assert.deepEqual(tap(st(0, 1, { conn: 'offline' }), 'look'), { say: 'offline' });
  assert.deepEqual(tap(st(0, 1, { conn: 'maintenance' }), 'look'), { say: 'maintenance' });
  assert.equal(tap(st(0, 1), 'x'), null);
});

test('toNextLine says the points to the next rank; none at the top (#342)', async () => {
  const { view } = await import('../src/journey/screens/profile/model.js');
  const catalog = { ranks: [{ id: 1, points: 0 }, { id: 2, points: 100 }, { id: 3, points: 1000 }] };
  const p = { name: 'a', rank: 2, rp: 90 };
  assert.equal(view({ player: p, catalog, conn: 'online' }).toNextLine?.startsWith('910 RP to '), true);
  const top = view({ player: { ...p, rank: 15, rp: 99999 }, catalog, conn: 'online' });
  assert.equal(top.toNextLine, null);
});
