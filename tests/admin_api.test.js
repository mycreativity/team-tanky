// #461: the numbers of the control room, against a small made-up database worked out by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAdminApi } from '../server/admin_api.js';
import { askOf, createNumbers, histogram } from '../server/admin_numbers.js';
import { createPlayers } from '../server/journey/players.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { startServer } from '../server/main.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { testDb } from './helpers/db.js';

const TODAY = Date.UTC(2026, 11, 23, 17, 0, 0); // a Wednesday
const at = (daysAgo, hour = 12) => new Date(Date.UTC(2026, 11, 23 - daysAgo, hour, 0, 0));
const ask = (text = '') => askOf(new URLSearchParams(text));

/**
 * Ann (joined 40 days ago): 12 battles, the last today. Bob (20 days ago, by Ann's link): 3 battles, lost all, left the last, 16 days ago.
 * Cas (5 days ago): 1 battle on the day, one 2 days ago. Dee (today): nothing yet. Eve (30 days ago): 10 battles, the last 9 days ago.
 */
async function world(t) {
  const db = await testDb(t), players = createPlayers(db), id = {};
  const points = catalogOf().ranks.map((r) => r.points);
  const join = async (name, daysAgo, { rp = 0, battles = 0, won = 0, by = null } = {}) => {
    id[name] = (await players.create({ token: `secret_token_of_${name}_`.padEnd(24, 'x'), name, setup: 'done' })).player.id;
    await db.query('UPDATE players SET created = $2, rp = $3, battles = $4, won = $5, invited_by = $6 WHERE id = $1', [id[name], at(daysAgo, 8), rp, battles, won, by && id[by]]);
  };
  await join('Ann', 40, { rp: points[2], battles: 12, won: 9 }); await join('Bob', 20, { battles: 3, by: 'Ann' }); await join('Cas', 5, { battles: 2, won: 1 }); await join('Dee', 0); await join('Eve', 30, { rp: points[1], battles: 10, won: 5 });
  let n = 0;
  /** One battle: sides [name or null, name or null], who won (0, 1, null). */
  const fight = async (daysAgo, sides, winner, { how = 'buildings', secs = 480, hour = 12, direct = false, waited = null, level = 'valley_04', slow = null } = {}) => {
    const battle = `battle_${++n}`, mode = sides.includes(null) ? 'auto-bot' : 'online', when = at(daysAgo, hour);
    await db.query('INSERT INTO games (ended, record, battle, release, rules) VALUES ($1, $2, $3, $4, 3)', [when, JSON.stringify({ level, mode, duration: secs, winner, reason: how, sides: sides.map((s, i) => ({ player: s ? 'human' : 'bot', bought: { light: 2, heavy: i }, extensionAt: 20 + i * 10 })) }), battle, daysAgo > 3 ? 'aaaaaaa' : 'bbbbbbb']);
    for (const [side, name] of sides.entries()) if (name) {
      await db.query('INSERT INTO plays (player, battle, at, side, vs, outcome, reason, seconds, waited, direct, rp, points) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 5)',
        [id[name], battle, when, side, mode === 'online' ? 'person' : 'stand-in', winner === null ? 'draw' : winner === side ? 'win' : 'loss', how, secs, waited, direct, name === 'Ann' ? points[2] : 0]);
      if (slow) await db.query("INSERT INTO speeds (battle, side, at, level, fps, under30, record) VALUES ($1, $2, $3, $4, 50, $5, $6)", [battle, side, when, level, slow, JSON.stringify({ speed: { fps: 50, secs: 100, under30: slow }, device: { system: name === 'Ann' ? 'iOS' : 'Android', model: 'X' } })]);
    }
    return battle;
  };
  for (const d of [19, 18]) await fight(d, ['Ann', 'Bob'], 0, { slow: 1 });
  await fight(16, ['Ann', 'Bob'], 0, { how: 'left', secs: 90, slow: 7, waited: 40 });
  for (let i = 0; i < 9; i++) await fight(17 - i, ['Eve', null], 1, { hour: 20 });
  await fight(9, ['Eve', null], 0, { hour: 19, how: 'time', secs: 600 });
  await fight(5, ['Cas', null], 0, { hour: 10 });
  await fight(2, ['Cas', 'Ann'], 1, { hour: 19, secs: 300, direct: true });
  await fight(0, ['Ann', null], null, { hour: 14, how: 'time', secs: 600, level: 'valley_03' });
  await db.query('INSERT INTO friends (player, friend, since) VALUES ($1, $2, $3), ($2, $1, $3)', [id.Ann, id.Bob, at(20)]);
  for (const [name, d, what, k] of [['Ann', 21, 'shared', 4], ['Bob', 20, 'accepted', 1], ['Ann', 2, 'challenge', 3], ['Ann', 45, 'shared', 9]]) await db.query('INSERT INTO player_days VALUES ($1, $2, $3, $4)', [id[name], at(d).toISOString().slice(0, 10), what, k]);
  await db.query("INSERT INTO day_counts VALUES ('2026-12-03', 'link.opened', 2)");
  return { db, id, points, fight, numbers: createNumbers(db, { catalog: () => catalogOf(), now: () => TODAY, release: 'bbbbbbb' }) };
}

test('what is asked: only what is known', () => {
  assert.deepEqual([ask().days, ask('days=7').days, ask('days=8').days, ask("vs=x';--").vs, ask('level=../x').level, ask('size=500').size, ask('sort=token').sort, ask('player=a%27b').player], [30, 7, 30, null, null, 10, 'last', null]);
});

test('a histogram', () => assert.deepEqual(histogram([1, 1, 2, 3, 4, 31], [1, 2, 4]).map((b) => b.n), [2, 1, 2, 1]));

test('overview, growth, new, leaving, friends', async (t) => {
  const { numbers, id } = await world(t);
  const o = await numbers.overview(ask());
  assert.deepEqual([o.now.active, o.before.active, o.now.joined, o.now.battles.n, o.now.battles.hq, o.now.battles.time, o.now.battles.left], [4, 0, 3, 16, 13, 2, 1]);
  assert.deepEqual(o.now.slow, { n: 18, of: 600 });
  assert.equal(o.now.battles.length, 480);
  // joined 7 to 36 days ago: Bob (back a day later) and Eve (first battle on day 13)
  assert.deepEqual(o.now.back, { n: 1, of: 2 });
  assert.deepEqual(o.days.find((d) => d.day === '2026-12-18'), { day: '2026-12-18', all: 1, fresh: 1 });
  assert.equal((await numbers.overview(ask('vs=person'))).now.battles.n, 4);
  assert.deepEqual(o.changes.map((c) => [c.kind, c.id]), [['release', 'bbbbbbb'], ['release', 'aaaaaaa']]);

  const g = await numbers['players/growth'](ask());
  assert.deepEqual(g.steps, { named: 3, looked: 3, played: 2, second: 2, later: 2 });
  assert.equal(g.total, 5);
  assert.deepEqual(g.ladder, [{ rank: 1, n: 2 }, { rank: 2, n: 1 }, { rank: 3, n: 1 }]);
  assert.deepEqual([g.much.players, g.much.battles, g.much.half], [4, 20, 1], 'Eve played half of all');
  const week = g.weeks.find((w) => w.week === '2026-11-30'); // Bob joined on Thursday the 3rd
  assert.deepEqual(week, { week: '2026-11-30', players: 1, back: { 0: 1, 1: 1 } });
  assert.equal((await numbers['players/growth'](ask('phone=iPhone'))).total, 1);

  const f = await numbers['players/new'](ask());
  assert.deepEqual(f.all, { of: 3, played: 2, later: 2 });
  assert.deepEqual(f.first.sort((a, b) => (a.first < b.first ? -1 : 1)), [{ first: 'loss', of: 1, n: 1 }, { first: 'win', of: 1, n: 1 }]);
  assert.deepEqual(f.newest.map((p) => [p.name, p.first, p.battles, p.inviter, p.phone]), [['Dee', null, 0, null, null], ['Cas', 'win', 2, null, null], ['Bob', 'loss', 3, 'Ann', 'Android']]);
  assert.deepEqual(f.invited.find((x) => x.invited), { invited: true, players: 1, of: 1, n: 1 });

  const l = await numbers['players/leaving'](ask());
  assert.deepEqual(l.now, { all: 5, week: 2, quiet: 1, gone: 1, never: 1 });
  assert.deepEqual(l.weeks.find((w) => w.week === '2026-11-30'), { week: '2026-11-30', of: 3, n: 0, known: true });
  assert.deepEqual(l.weeks.find((w) => w.week === '2026-12-07'), { week: '2026-12-07', of: 3, n: 1, known: false });
  assert.deepEqual(l.stops.filter((s) => [1, 3, 5].includes(s.battles)), [{ battles: 1, n: 4, of: 4 }, { battles: 3, n: 3, of: 3 }, { battles: 5, n: 2, of: 3 }]);
  assert.deepEqual(l.before.find((d) => d.last), { last: true, of: 1, left: 1, lost: 1, waits: 1, waited: 1, slow: 7, secs: 100 });
  assert.deepEqual(l.regulars.map((r) => [r.name, r.battles, r.days, r.quiet, r.total]), [['Eve', 10, 9, 9, 1]]);
  assert.deepEqual(l.ranks, [{ rank: 1, n: 1 }]);
  assert.equal(l.returned, 1, 'Ann: 16 to 2 days ago');

  const r = await numbers['players/friends'](ask());
  assert.deepEqual([r.shared, r.opened, r.accepted, r.fresh, r.challenges.n, r.direct, r.battles, r.together], [{ n: 4, players: 1 }, 2, { n: 1, players: 1 }, 1, 3, 1, 16, 0]);
  assert.deepEqual(r.many, [{ k: 0, n: 3 }, { k: 1, n: 2 }]);
  assert.deepEqual(r.inviters, [{ id: id.Ann, name: 'Ann', rank: 3, shared: 4, friends: 1, fresh: 1, total: 1 }]);
  assert.deepEqual(r.signed.map((s) => [s.yes, s.players]), [[false, 5]]);
});

test('looks, all players, one player', async (t) => {
  const { numbers, id, db, points } = await world(t);
  await db.query("UPDATE players SET camo = 'desert' WHERE id = $1", [id.Ann]);
  const looks = await numbers['players/looks'](ask());
  assert.equal(looks.players, 5);
  assert.deepEqual(looks.looks.filter((l) => l.what === 'camo' && l.n), [{ what: 'camo', id: 'woodland', n: 4, of: 5 }, { what: 'camo', id: 'desert', n: 1, of: 1 }].map((l) => ({ ...l, of: looks.looks.find((x) => x.what === 'camo' && x.id === l.id).of })));
  assert.equal(looks.looks.find((l) => l.id === 'woodland').of, 5);
  assert.equal((await numbers['players/looks'](ask('show=active'))).players, 4);
  assert.equal((await numbers['players/looks'](ask('rank=3'))).players, 1);

  const names = async (text) => (await numbers['players/all'](ask(text))).rows.map((p) => p.name);
  assert.deepEqual(await names(''), ['Ann', 'Cas', 'Eve', 'Bob', 'Dee']);
  assert.deepEqual(await names('sort=name&up=1'), ['Ann', 'Bob', 'Cas', 'Dee', 'Eve']);
  assert.deepEqual([await names('find=e'), await names('find=%25'), await names('show=quiet'), await names('show=gone'), await names('show=invited'), await names('phone=Android'), await names('rank=2')], [['Eve', 'Dee'], [], ['Eve'], ['Bob'], ['Bob'], ['Bob'], ['Eve']]);
  const page = await numbers['players/all'](ask('size=2&page=1'));
  assert.deepEqual([page.all, page.total, page.rows.map((p) => p.name)], [5, 5, ['Eve', 'Bob']]);
  assert.equal(page.rows[0].look, 'quiet');

  const one = await numbers['players/one'](ask(`player=${id.Ann}`));
  assert.deepEqual([one.player.name, one.player.rank, one.player.friends, one.player.signed, one.own.n, one.own.won, one.usual.n], ['Ann', 3, 1, false, 5, 4, 15]);
  assert.deepEqual([one.speed.n, one.speed.fps, one.speed.phone], [3, 50, 'iPhone']);
  assert.deepEqual(one.units, [{ id: 'light', n: 5, of: 5 }, { id: 'heavy', n: 1, of: 5 }]);
  assert.deepEqual(one.last.slice(0, 2).map((b) => [b.outcome, b.foe, b.points]), [['draw', null, 5], ['win', 'Cas', 5]]);
  assert.deepEqual(one.line.at(-1), { day: '2026-12-23', rp: points[2] });
  assert.equal(await numbers['players/one'](ask('player=nobody')), null);
});

test('battles: charts, the list behind a chart, one battle', async (t) => {
  const { numbers, id } = await world(t);
  const c = await numbers['battles/charts'](ask());
  assert.deepEqual([c.now.n, c.now.extension, c.last3.n], [16, 25, 2]);
  assert.deepEqual(c.levels, [{ level: 'valley_04', n: 15, one: 5, two: 10 }, { level: 'valley_03', n: 1, one: 0, two: 0 }]);
  assert.deepEqual(c.vs.sort((a, b) => a.n - b.n), [{ vs: 'person', n: 4 }, { vs: 'stand-in', n: 12 }]);
  assert.deepEqual(c.waited, { n: 2, s: 40 });
  assert.deepEqual(c.lengths, [{ minute: 1, how: 'left', n: 1 }, { minute: 5, how: 'hq', n: 1 }, { minute: 8, how: 'hq', n: 12 }, { minute: 10, how: 'time', n: 2 }]);
  assert.deepEqual(c.hours.find((h) => h.weekday === 3 && h.hour === 15), { weekday: 3, hour: 15, n: 1 }, 'Dutch time');
  const list = async (text) => numbers['battles/list'](ask(text));
  assert.deepEqual([(await list('minute=8')).total, (await list('how=left')).total, (await list('vs=person')).total, (await list('level=valley_03')).total, (await list(`player=${id.Bob}`)).total, (await list('weekday=3&hour=15')).total], [12, 1, 4, 1, 3, 1]);
  const [last] = (await list('vs=person')).rows;
  assert.deepEqual([last.names[0].name, last.names[1].name, last.winner, last.how, last.seconds], ['Cas', 'Ann', 1, 'hq', 300]);
  const one = await numbers['battles/one']({ ...ask(), game: last.id });
  assert.deepEqual([one.release, one.rules, one.record.level, one.speeds], ['bbbbbbb', 3, 'valley_04', []]);
  assert.equal((await numbers['battles/one']({ ...ask(), battle: 'battle_1' })).speeds.length, 2);
});

test('over HTTP: who may read, what is refused, nothing secret in any answer, one question at a time', async (t) => {
  const { db, id } = await world(t);
  await db.query("UPDATE players SET account = 'google:12345' WHERE id = $1", [id.Ann]);
  const hashes = (await db.query('SELECT hash FROM tokens')).map((r) => r.hash);
  let running = 0, most = 0;
  const slow = { query: async (...a) => { most = Math.max(most, ++running); try { return await db.query(...a); } finally { running--; } } };
  const token = 'x'.repeat(32), logs = [];
  const make = (more) => createAdminApi({ db: slow, token, catalog: () => catalogOf(), live: () => ({ online: 2 }), now: () => TODAY, log: (l) => logs.push(l), ...more });
  const get = (api, url, { method = 'GET', auth = `Bearer ${token}` } = {}) => new Promise((resolve) => {
    let status;
    const res = { writeHead: (s) => { status = s; res.headersSent = true; }, end: (body) => resolve([status, body]) };
    if (!api({ url, method, headers: { authorization: auth } }, res)) resolve(null);
  });
  const api = make();
  assert.equal((await get(api, '/admin/api/overview', { auth: 'Bearer wrong' }))[0], 401);
  assert.equal((await get(api, '/admin/api/now', { auth: '' }))[0], 401);
  assert.equal((await get(api, '/admin/api/overview', { method: 'POST' }))[0], 405);
  assert.equal((await get(make({ token: null }), '/admin/api/overview'))[0], 503);
  assert.equal((await get(make({ db: null }), '/admin/api/players/all'))[0], 503);
  for (const url of ['/admin/api/rules', '/admin/api/constructor', '/admin', '/admin/api/players/']) assert.equal(await get(api, url), null, url);
  assert.equal((await get(api, '/admin/api/players/one?player=nobody'))[0], 404);
  const urls = ['overview', 'players/growth', 'players/new', 'players/leaving', 'players/friends', 'players/looks', 'players/all', `players/one?player=${id.Ann}`, 'battles/charts', 'battles/list', 'battles/one?battle=battle_1', 'now'].map((u) => `/admin/api/${u}`);
  for (const [i, [status, body]] of (await Promise.all(urls.map((u) => get(api, u)))).entries()) {
    assert.equal(status, 200, `${urls[i]}: ${logs}`);
    for (const secret of ['google:12345', 'secret_token', ...hashes]) assert.ok(!body.includes(secret), `${urls[i]} tells ${secret}`);
  }
  assert.equal(most, 1);
  const broken = make({ db: { query: async () => { throw new Error('secret detail'); } } });
  assert.deepEqual(await get(broken, '/admin/api/overview'), [500, '{"error":"these numbers could not be read"}']);
});

test('an empty game: every part answers', async (t) => {
  const numbers = createNumbers(await testDb(t), { catalog: () => catalogOf(), now: () => TODAY });
  for (const [part, read] of Object.entries(numbers)) for (const days of [1, 365]) await assert.doesNotReject(read({ ...ask(`days=${days}`), player: 'x', game: 1, battle: null }), part);
});

test('the whole server answers it, next to the addresses there were', async (t) => {
  const token = 'secret-token-of-at-least-32-characters-long';
  const server = await startServer({ port: 0, host: '127.0.0.1', root: new URL('..', import.meta.url).pathname, levels: new Map([['valley_01', fixtureLevel()]]), levelName: 'valley_01', seed: 1, log: () => {}, db: await testDb(t), adminToken: token });
  t.after(() => server.close());
  const get = async (part) => { const r = await fetch(`http://127.0.0.1:${server.port}/admin/api/${part}`, { headers: { authorization: `Bearer ${token}` } }); return [r.status, await r.json()]; };
  const [status, live] = await get('now');
  assert.equal(status, 200);
  assert.deepEqual([live.online, live.playing, live.searching, live.battles, live.longest], [0, 0, 0, 0, 0]);
  assert.ok('cap' in live && live.release);
  assert.equal((await get('overview'))[0], 200);
  assert.deepEqual((await get('games'))[1], { games: [] });
  assert.equal((await get('rules'))[1].enabled, true);
});
