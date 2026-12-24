// The rank figure that grows with what the player destroys (#484): the steps and the numbers (src/journey/data/rank_looks.js), what the server keeps
// and tells (server/journey/), and the pictures on disk. The screens: tests/rank_looks_screens.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RANKS } from '../src/journey/data/ranks.js';
import { PROGRESS, progressOf, tuningOf, catalogOf } from '../src/journey/data/progress.js';
import { GROWING, LONG_AGO, STEPS, computerFigure, fierceness, figureFile, figureFor, figureOf, grows, lookCount, lookOf, ownFigure, placeOf, portraitFile, stepsOfRank, toNextLook } from '../src/journey/data/rank_looks.js';
import { createPlayers } from '../server/journey/players.js';
import { createResults, computerPerson, person } from '../server/journey/results.js';
import { createProgress } from '../server/journey/progress.js';
import { forOldApp } from '../server/journey/views.js';
import { toPlayer } from '../server/journey/ask.js';
import { figureView } from '../src/journey/screens/hangar/model.js';
import { looksOf } from '../src/journey/screens/profile/model.js';
import { newLooks, rewardsView } from '../src/journey/screens/result/model.js';
import { view as versusView } from '../src/journey/screens/versus/model.js';
import { testDb } from './helpers/db.js';

const ROOT = new URL('../', import.meta.url);

test('the steps: Rookie to Marine, rising, and nothing for the ranks after them', () => {
  assert.deepEqual(GROWING, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(GROWING.map(stepsOfRank), [[1, 3, 5], [2, 4, 7], [5, 14, 25], [5, 14, 25], [6, 18, 32], [20, 60, 120]]);
  assert.equal(Object.keys(STEPS).length, 6);
  assert.deepEqual([0, 4, 5, 13, 14, 24, 25, 9000].map((n) => lookOf(3, n)), [1, 1, 2, 2, 3, 3, 4, 4]);
  assert.deepEqual([0, 5, 24, 25].map((n) => toNextLook(3, n)), [5, 9, 1, null]);
  for (let rank = 7; rank <= RANKS.length; rank++) assert.deepEqual([grows(rank), lookOf(rank, 5000), toNextLook(rank, 0), placeOf(rank)], [false, 1, null, null]);
});

test('the kept number: of this rank and whole, else 0', () => {
  assert.deepEqual(lookCount({ rank: 3, n: 12, at: 99 }, 3), { rank: 3, n: 12, at: 99 });
  assert.deepEqual(lookCount({ rank: 3, n: 12, at: 99 }, 4), { rank: 4, n: 0, at: 99 }, 'another rank: from the start, the fire goes on');
  for (const bad of [undefined, null, 5, 'x', [], { rank: 3 }, { rank: 3, n: -1, at: -1 }, { rank: 3, n: 1.5, at: NaN }, { rank: 3, n: '7', at: '7' }, { rank: 3, n: Infinity, at: Infinity }]) assert.deepEqual(lookCount(bad, 3), { rank: 3, n: 0, at: 0 }, JSON.stringify(bad));
});

test('the pictures: every look has its files, of the size its numbers say; an unknown look is the figure of before', () => {
  const size = (file) => { // a lossy WebP with alpha: VP8X says the size
    const b = fs.readFileSync(new URL(file, ROOT));
    assert.equal(b.toString('latin1', 12, 16), 'VP8X', file);
    return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  };
  for (const rank of GROWING) {
    const { figure, portrait } = RANKS[rank - 1];
    assert.deepEqual([figureFile(rank), figureFile(rank, 9), figureFile(rank, '2'), portraitFile(rank, 0)], [figure, figure, figure, portrait]);
    for (let look = 1; look <= 4; look++) {
      const { box: [w, h, x, y], patch, fire } = placeOf(rank, look), [fw, fh] = size(figureFile(rank, look));
      assert.ok(Math.abs(fw / fh - w / h) < 0.02, `${figureFile(rank, look)}: ${fw} x ${fh}`);
      assert.ok(x > 0 && x < w && y > 0 && y < h && Math.abs(h - y - 1) < 0.002);
      assert.equal(!!patch, look > 1, 'the figure of before has no patch');
      if (patch) { assert.ok(patch[0] - patch[2] > 0 && patch[0] + patch[2] < w && patch[1] < h); assert.ok(fire.length === 6 && fire.every((v) => v >= 0 && v <= 95)); }
      assert.ok(fs.existsSync(new URL(portraitFile(rank, look), ROOT)));
      assert.ok(fs.statSync(new URL(figureFile(rank, look), ROOT)).size < 90e3, 'a phone fetches it');
    }
  }
  assert.equal(figureFile(12, 3), RANKS[11].figure);
});

test('the fire: fierce after a battle, quickly less, then ever more slowly, never out', () => {
  const near = (ago, v) => assert.ok(Math.abs(fierceness(ago) - v) < 0.005, `${ago}: ${fierceness(ago)}`);
  near(0, 1); near(3600, 0.6); near(86400, 0.3); near(LONG_AGO, 0.15); near(9e9, 0.15);
  for (const bad of [NaN, undefined, Infinity]) near(bad, 0.15);
  near(-50, 1);
  let last = 2, fall = Infinity;
  for (let t = 0; t <= 3600; t += 300) { const v = fierceness(t); assert.ok(v < last); if (t) { assert.ok(last - v < fall); fall = last - v; } last = v; }
});

test('another player: what the wire says is only trusted in its form; an old server says nothing', () => {
  assert.deepEqual(figureOf({ rank: 3, figure: { look: 3, ago: 60 } }), { rank: 3, look: 3, ago: 60 });
  for (const figure of [undefined, null, 'x', {}, { look: 5 }, { look: 0 }, { look: 2.5 }, { look: '3' }, { look: NaN }]) assert.deepEqual(figureOf({ rank: 3, figure }), { rank: 3, look: 1, ago: LONG_AGO });
  assert.deepEqual(figureOf({ rank: 3, figure: { look: 2, ago: -5 } }).ago, 0);
  assert.equal(figureOf({ rank: 9, figure: { look: 4, ago: 0 } }).look, 1, 'a rank with one look');
  assert.deepEqual(figureOf(null), { rank: 1, look: 1, ago: LONG_AGO });
  assert.deepEqual(ownFigure({ rank: 3 }, 0), { rank: 3, look: 1, ago: LONG_AGO, n: 0 }, 'kept by an older page');
});

test('the computer looks like a person: the same fields, always the same look for a name, all looks in use, and nothing for a high rank', () => {
  const now = Date.UTC(2026, 11, 24), seen = new Set();
  for (let i = 0; i < 300; i++) {
    const p = { name: `Lynx_${i}`, rank: 1 + (i % 6), sticker: 'bolt', camo: 'woodland' }, a = computerFigure(p, now);
    assert.equal(computerFigure(p, now + 9 * 3600e3).look, a.look);
    assert.ok(a.look === 1 ? a.ago === LONG_AGO : Number.isInteger(a.ago) && a.ago >= 0 && a.ago <= LONG_AGO);
    seen.add(`${p.rank}:${a.look}`);
    const human = person({ ...p, counts: { look: { rank: p.rank, n: a.n, at: now - 5000 } } }, now), bot = computerPerson(p, now);
    assert.deepEqual([Object.keys(bot), Object.keys(bot.figure), bot.figure.look], [Object.keys(human), Object.keys(human.figure), human.figure.look]);
    const again = computerPerson(p, now, { destroyed: 3, ago: 12 });
    assert.deepEqual(again.figure, figureFor({ rank: p.rank, counts: { look: { rank: p.rank, n: a.n + 3, at: now - 12000 } } }, now), 'out of a battle: as a person who destroyed three units in it');
  }
  assert.equal(seen.size, 24);
  assert.equal(computerFigure({ name: 'Lynx_1', rank: 8 }, now).look, 1);
});

// --- the server ---

let n = 0;
const end = (destroyed, over = {}) => ({
  id: `look_${++n}`, outcome: 'loss', reason: 'buildings', seconds: 600, me: { damage: 0, destroyed, lost: 3, shots: 40, hits: 20, buildingsLost: [] },
  foe: { name: 'Kestrel_77', rank: 1, sticker: 'bolt', camo: 'woodland', damage: 100, destroyed: 9, lost: 5, shots: 9, hits: 3, buildingsLost: [] }, ...over,
});
async function store(t, progress = createProgress()) {
  const clock = { t: 1e12 }, db = await testDb(t), players = createPlayers(db, { catalog: progress.catalog });
  const results = createResults(players, { reward: progress.reward, finish: progress.finish, now: () => clock.t });
  const { id } = (await players.create({ token: 'secret_token_of_marten', name: 'Marten', setup: 'done' })).player;
  return { clock, db, players, results, id, read: () => players.read(id), set: (fn) => players.change(id, fn), save: async (result, vs = 'person') => (await results.save({ player: id, side: 0, vs, result })).result.rewards };
}

test('battle after battle: the count of the rank, the look before and after, and how far the next one is', async (t) => {
  const s = await store(t);
  assert.deepEqual((await s.read()).counts.look, { rank: 1, n: 0, at: 0 });
  await s.set((p) => { p.rp = 100; }); // a Corporal
  assert.deepEqual((await s.save(end(4))).look, { rank: 3, from: 1, to: 1, n: 4, destroyed: 4, next: 1 });
  s.clock.t += 5000;
  assert.deepEqual((await s.save(end(11))).look, { rank: 3, from: 1, to: 3, n: 15, destroyed: 11, next: 10 }, 'two looks in one battle');
  assert.deepEqual((await s.read()).counts.look, { rank: 3, n: 15, at: s.clock.t });
  assert.deepEqual((await s.save(end(0))).look, { rank: 3, from: 3, to: 3, n: 15, destroyed: 0, next: 10 }, 'never lost');
  assert.deepEqual((await s.save(end(30))).look, { rank: 3, from: 3, to: 4, n: 45, destroyed: 30, next: null });
  assert.equal((await s.read()).stats.destroyed, 45, 'the same units as the total of the profile');
});

test('the battle of a promotion counts for the old rank; the new one begins at 0, also over two ranks', async (t) => {
  const s = await store(t);
  const w = await s.save(end(3, { outcome: 'win', me: { ...end(0).me, damage: 6000, destroyed: 3 } }));
  assert.deepEqual([w.ranks, w.look], [[2, 3], { rank: 1, from: 1, to: 3, n: 3, destroyed: 3, next: 2 }]);
  assert.deepEqual((await s.read()).counts.look, { rank: 3, n: 0, at: s.clock.t });
  assert.deepEqual((await s.save(end(5))).look, { rank: 3, from: 1, to: 2, n: 5, destroyed: 5, next: 9 });
});

test('against the computer by choice nothing counts and nothing is said, but the fire burns again', async (t) => {
  const s = await store(t);
  const w = await s.save(end(9), 'computer');
  assert.equal('look' in w, false);
  assert.deepEqual((await s.read()).counts.look, { rank: 1, n: 0, at: s.clock.t });
  assert.equal((await s.save(end(1), 'stand-in')).look.to, 2, 'a stand-in counts as a person');
});

test('a rank with one look: no word about it, and it counts all the same', async (t) => {
  const s = await store(t);
  await s.set((p) => { p.rp = 2500; });
  assert.equal('look' in await s.save(end(7)), false);
  assert.deepEqual((await s.read()).counts.look, { rank: 7, n: 7, at: s.clock.t });
});

test('a player from before, and a value that is wrong in the database: from the start, without a migration', async (t) => {
  const s = await store(t);
  for (const look of [null, '"x"', '{"rank": 1, "n": -4}', '{"rank": 1, "n": "many", "at": null}', '{"rank": 9, "n": 50}']) {
    await s.db.query('UPDATE players SET counts = $2 WHERE id = $1', [s.id, `{"hqs": 2, "wonWith": {}${look ? `, "look": ${look}` : ''}}`]);
    const p = await s.read();
    assert.deepEqual([p.counts.look, p.counts.hqs], [{ rank: 1, n: 0, at: 0 }, 2], look ?? 'none');
  }
  assert.equal((await s.save(end(1))).look.to, 2);
  await assert.rejects(s.set((p) => { p.counts.look.n = -1; }), /whole number/);
});

test('a ladder that changes in /admin: another rank has its own count, and the numbers stay sound', async (t) => {
  let catalog = catalogOf(PROGRESS);
  const s = await store(t, { ...createProgress(), catalog: () => catalog });
  await s.set((p) => { p.rp = 100; });
  await s.save(end(6));
  catalog = catalogOf(progressOf(tuningOf({ points: { corporal: 200 } })), 2);
  assert.deepEqual((await s.read()).counts.look, { rank: 2, n: 0, at: s.clock.t }, 'a Gunner again: nothing of the Corporal');
  assert.deepEqual((await s.save(end(2))).look, { rank: 2, from: 1, to: 2, n: 2, destroyed: 2, next: 2 });
});

test('an app of ten ranks reads its result as before', () => {
  const look = { rank: 5, from: 1, to: 2, n: 6, destroyed: 6, next: 12 };
  const told = forOldApp({ type: 'result', id: 'x', outcome: 'win', me: {}, foe: { rank: 5 }, rewards: { rp: { result: 50, score: 1 }, ranks: [], look } });
  assert.deepEqual([told.foe.rank, told.rewards.rp.result], [3, 50]);
});

test('from the server to the screens, as it goes over the wire: the same fields on both sides', async (t) => {
  const wire = (x) => JSON.parse(JSON.stringify(x)), s = await store(t);
  await s.set((p) => { p.rp = 100; });
  const { result } = await s.results.save({ player: s.id, side: 0, vs: 'person', result: end(15) }), r = wire(result), p = await s.read(), player = wire(toPlayer(p));
  assert.deepEqual(newLooks(r), [2, 3]);
  assert.deepEqual(rewardsView(r).lines.at(-1), { id: 'look', label: 'Destroyed', note: '15 this battle', value: 'New look!', tone: 'new' });
  assert.deepEqual([figureView({ player, results: [r] }, s.clock.t).is.look, figureView({ player, results: [] }, s.clock.t).is.look, figureView({ player, results: [] }, s.clock.t).is.fire], [1, 3, 1]);
  assert.deepEqual([looksOf(player).count, looksOf(player).next], [15, '10 to the next']);
  const v = versusView({ battle: { id: 'b', me: wire(person(p, s.clock.t + 3600e3)), foe: wire(computerPerson({ name: 'Osprey', rank: 5, sticker: 'skull', camo: 'brush' }, s.clock.t)) }, player });
  assert.deepEqual([v.me.grown.look, v.me.grown.fire], [3, 0.6]);
  assert.ok(v.foe.grown.look >= 1);
});
