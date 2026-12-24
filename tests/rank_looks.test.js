// The rank figure that grows with what the player destroys (#484): the steps and the numbers (src/journey/data/rank_looks.js), what the server keeps
// and tells (server/journey/), and the pictures on disk. The screens: tests/rank_looks_screens.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RANKS } from '../src/journey/data/ranks.js';
import { PROGRESS, progressOf, tuningOf, catalogOf } from '../src/journey/data/progress.js';
import { GROWING, LONG_AGO, STEPS, firstLook, fierceness, figureFile, figureFor, figureOf, grows, lookCount, lookOf, ownFigure, placeOf, portraitFile, stepsOfRank, toNextLook } from '../src/journey/data/rank_looks.js';
import { createPlayers } from '../server/journey/players.js';
import { createComputers, createResults, computerPerson, person } from '../server/journey/results.js';
import { createProgress } from '../server/journey/progress.js';
import { forOldApp } from '../server/journey/views.js';
import { toPlayer } from '../server/journey/ask.js';
import { createStore } from '../src/journey/store.js';
import { figureView } from '../src/journey/screens/hangar/model.js';
import { looksOf } from '../src/journey/screens/profile/model.js';
import { newLooks, rewardsView } from '../src/journey/screens/result/model.js';
import { view as versusView } from '../src/journey/screens/versus/model.js';
import { MIGRATIONS } from '../server/db.js';
import { testDb, testSchema } from './helpers/db.js';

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
  const { result } = await s.results.save({ player: s.id, side: 0, vs: 'person', result: end(15) }), r = wire(result), p = await s.read(), player = wire(toPlayer(p, s.clock.t));
  assert.deepEqual(newLooks(r), [2, 3]);
  assert.deepEqual(rewardsView(r).lines.at(-1), { id: 'look', label: 'Destroyed', note: '15 this battle', value: 'New look!', tone: 'new' });
  assert.deepEqual([figureView({ player, results: [r] }, s.clock.t).is.look, figureView({ player, results: [] }, s.clock.t).is.look, figureView({ player, results: [] }, s.clock.t).is.fire], [1, 3, 1]);
  assert.deepEqual([looksOf(player).count, looksOf(player).next], [15, '10 to the next']);
  const v = versusView({ battle: { id: 'b', me: wire(person(p, s.clock.t + 3600e3)), foe: wire(computerPerson({ name: 'Osprey', rank: 5, sticker: 'skull', camo: 'brush', look: { rank: 5, n: 7, at: s.clock.t } }, s.clock.t)) }, player });
  assert.deepEqual([v.me.grown.look, v.me.grown.fire], [3, 0.6]);
  assert.deepEqual([v.foe.grown.look, v.foe.grown.fire], [2, 1]);
});

test('the own fire goes by the server, not by the clock of the phone: hours wrong, or put right halfway, also from the kept player', async (t) => {
  const s = await store(t);
  await s.save(end(9));
  const p = await s.read();
  assert.deepEqual(toPlayer(p, s.clock.t + 90500).counts.look, { rank: 1, n: 9, ago: 91 });
  assert.equal(toPlayer({ ...p, counts: { ...p.counts, look: { rank: 1, n: 0, at: 0 } } }).counts.look.ago, null);
  for (const wrong of [-9 * 3600e3, 0, 50 * 3600e3]) {
    const phone = { t: s.clock.t + wrong }, kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
    const page = createStore({ storage, now: () => phone.t });
    page.setPlayer(JSON.parse(JSON.stringify(toPlayer(p, s.clock.t + 60e3))));
    assert.equal(ownFigure(page.get().player, phone.t).ago, 60);
    assert.equal(ownFigure(createStore({ storage }).get().player, phone.t + 3540e3).ago, 3600, 'an hour later, the game opened again');
    assert.equal(ownFigure(page.get().player, phone.t - 7200e3).ago, 60, 'a clock that jumps back makes no fire younger than it was');
  }
  assert.equal(ownFigure({ rank: 1, counts: { look: { rank: 1, n: 9, ago: null } } }, 5).ago, LONG_AGO);
});

// --- the computer's people: a page may never see that one of them is no person ---

test('the computer is told as a person with the same count is: the same fields and values, all looks in use, nothing for a high rank', () => {
  const now = Date.UTC(2026, 11, 24), seen = new Set();
  for (let i = 0; i < 300; i++) {
    const p = { name: `Lynx_${i}`, rank: 1 + (i % 6), sticker: 'bolt', camo: 'woodland' }, look = firstLook(p, now);
    assert.ok(look.rank === p.rank && Number.isSafeInteger(look.n) && look.n >= 0 && Number.isSafeInteger(look.at) && look.at < now);
    const bot = computerPerson({ ...p, look }, now);
    assert.deepEqual(bot, person({ ...p, counts: { look } }, now));
    assert.deepEqual(Object.keys(bot), ['name', 'rank', 'sticker', 'camo', 'figure']);
    seen.add(`${p.rank}:${bot.figure.look}`);
  }
  assert.equal(seen.size, 24);
  assert.deepEqual(computerPerson({ name: 'Lynx_1', rank: 8, look: { rank: 8, n: 500, at: now } }, now).figure, { look: 1, ago: LONG_AGO });
});

test('how long ago, as others hear it: in steps of 5 minutes, after an hour of an hour, never more than it was', () => {
  const now = 1e12, ago = (s) => figureFor({ rank: 1, counts: { look: { rank: 1, n: 3, at: now - s * 1000 } } }, now).ago;
  assert.deepEqual([0, 12, 299, 300, 1799, 3599, 3600, 7199, 90000, 1e7, -40].map(ago), [0, 0, 0, 300, 1500, 3300, 3600, 3600, 90000, LONG_AGO, 0]);
});

/** 200 of them, 1 to 6 in rank, as a server of before left them: without a look. `roll`: 0.3 meets one of the same rank who stays as he is. */
async function crowd(t) {
  const clock = { t: 1e12 }, db = await testDb(t), players = createPlayers(db), dice = { list: [] };
  const open = () => createComputers(players, { random: () => dice.list.shift() ?? 0.3, now: () => clock.t });
  const all = Array.from({ length: 200 }, (_, i) => ({ name: `Puma_${i}`, rank: 1 + (i % 6) }));
  await db.query("INSERT INTO computers (name_key, name, rank, sticker, camo) SELECT lower(x->>'name'), x->>'name', (x->>'rank')::int, 'bolt', 'woodland' FROM jsonb_array_elements($1) x", [JSON.stringify(all)]);
  const c = { clock, db, dice, all, computers: open(), restart: async () => { await c.computers.keep(); c.computers = open(); },
    meet: (p) => c.computers.pick({ rank: p.rank, not: all.filter((x) => x.name !== p.name).map((x) => x.name) }) };
  return c;
}

test('200 stand-ins met again after a minute, ten minutes, a rematch, a restart and a day: never a lower look in a rank, never a fire older than the last battle', async (t) => {
  const c = await crowd(t), looks = new Set();
  for (const [i, who] of c.all.entries()) {
    let p = await c.meet(who), last = computerPerson(p, c.clock.t).figure, n = p.look.n;
    assert.equal(p.name, who.name);
    for (const [k, [what, seconds]] of [['a minute', 60], ['ten minutes', 600], ['a rematch', 4], ['a restart', 1500], ['a day', 86400]].entries()) {
      c.clock.t += 400000; // the battle
      const destroyed = (i + k) % 4, before = JSON.stringify(p);
      const after = c.computers.fought(p, destroyed);
      assert.equal(JSON.stringify(p), before, 'what was said of him stays as it was');
      c.clock.t += seconds * 1000;
      if (what === 'a restart') await c.restart();
      p = what === 'a rematch' ? after : await c.meet(who);
      n += destroyed;
      const { figure } = computerPerson(p, c.clock.t), why = `${who.name}, ${what}`;
      assert.deepEqual([p.name, p.rank, p.look], [who.name, who.rank, { rank: who.rank, n, at: c.clock.t - seconds * 1000 }], why);
      assert.ok(figure.look >= last.look, why);
      if (figure.look > 1) assert.ok(figure.ago <= seconds && seconds - figure.ago < 3600, `${why}: ${figure.ago}`);
      last = figure;
      looks.add(figure.look);
    }
  }
  assert.equal(looks.size, 4);
});

test('the first meeting is kept at once; a rank up starts at 0 and keeps the time; a store that fails holds nothing up and loses nothing', async (t) => {
  const c = await crowd(t), [who] = c.all, first = await c.meet(who);
  c.clock.t += 7200e3;
  await c.restart();
  assert.deepEqual((await c.meet(who)).look, first.look, 'begun once');
  await c.db.query('ALTER TABLE computers RENAME TO away');
  const after = c.computers.fought(first, 2);
  assert.deepEqual(after.look, { rank: 1, n: first.look.n + 2, at: c.clock.t });
  await c.computers.keep();
  await c.db.query('ALTER TABLE away RENAME TO computers');
  assert.deepEqual((await c.meet(who)).look, after.look, 'known here, though not stored');
  const other = await c.meet(c.all[1]);
  c.computers.fought(other, 1); // takes the one that waited along
  await c.restart();
  assert.deepEqual((await c.meet(who)).look, after.look, 'stored after all');
  c.dice.list = [0.3, 0, 0]; // the same rank, him, a rank up
  const up = await c.meet(who);
  assert.deepEqual([up.rank, up.look], [2, { rank: 2, n: 0, at: after.look.at }]);
  assert.equal(computerPerson(up, c.clock.t).figure.look, 1);
  await c.restart();
  assert.deepEqual((await c.db.query('SELECT rank, look FROM computers WHERE name = $1', [who.name]))[0], { rank: 2, look: up.look });
});

test('schema 13 and back: the people stay, and begin anew on the way forward', async (t) => {
  const place = await testSchema(t), at = MIGRATIONS.findIndex((m) => m === 'ALTER TABLE computers ADD COLUMN look jsonb;');
  assert.equal(at, 12, 'schema 13, as the undo script says');
  const old = place.open({ migrations: MIGRATIONS.slice(0, at) });
  await old.query("INSERT INTO computers VALUES ('kiwi', 'Kiwi', 3, 'bolt', 'woodland')");
  const db = place.open({ migrations: MIGRATIONS.slice(0, at + 1) });
  assert.deepEqual(await db.query('SELECT * FROM computers'), [{ name_key: 'kiwi', name: 'Kiwi', rank: 3, sticker: 'bolt', camo: 'woodland', look: null }]);
  await db.transaction(() => db.query(fs.readFileSync(new URL('../tools/db/undo_computer_looks.sql', import.meta.url), 'utf8')));
  const back = place.open({ migrations: MIGRATIONS.slice(0, at) });
  assert.deepEqual(await back.query('SELECT * FROM computers'), [{ name_key: 'kiwi', name: 'Kiwi', rank: 3, sticker: 'bolt', camo: 'woodland' }]);
  assert.equal((await place.open({ migrations: MIGRATIONS.slice(0, at + 1) }).query('SELECT look FROM computers'))[0].look, null);
});
