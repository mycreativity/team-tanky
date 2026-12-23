// #460: what the control room counts: battles for good, days, links and challenges; and that counting never costs the game anything.
import './helpers/old_opening.js';
import { hqMatch } from './helpers/hq.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIGRATIONS } from '../server/db.js';
import { createGameLog } from '../server/game_log.js';
import { createInvitePage } from '../server/invite_page.js';
import { createJourney } from '../server/journey/index.js';
import { COUNTDOWN_MS } from '../server/journey/manager.js';
import { createPlayers } from '../server/journey/players.js';
import { createResults } from '../server/journey/results.js';
import { createTally, dayOf } from '../server/tally.js';
import { createBot } from '../src/sim/bot.js';
import { SIM_DT } from '../src/sim/drive.js';
import { mulberry32 } from '../src/sim/rng.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { cable, testDb, testSchema } from './helpers/db.js';

const START = Date.UTC(2026, 11, 22, 20, 0, 0), HOUR = 3600e3;
const token = (name) => `secret_token_of_${name.toLowerCase()}_`.padEnd(24, 'x');
const make = async (players, name) => (await players.create({ token: token(name), name, setup: 'done' })).player.id;
const days = (db) => db.query('SELECT p.name, d.day::text, d.what, d.n FROM player_days d JOIN players p ON p.id = d.player ORDER BY 2, 1, 3');
const counts = (db) => db.query('SELECT day::text, what, n FROM day_counts ORDER BY 1, 2');
const result = (id, more = {}) => ({ id, outcome: 'win', reason: 'buildings', seconds: 100.4, me: {}, foe: { name: 'Raven' }, ...more });

test('a day is a day in the Netherlands', () => {
  assert.equal(dayOf(Date.UTC(2026, 11, 23, 22, 59)), '2026-12-23');
  assert.equal(dayOf(Date.UTC(2026, 11, 23, 23, 0)), '2026-12-24');
  assert.equal(dayOf(Date.UTC(2026, 6, 1, 22, 0)), '2026-07-02');
});

test('visits: back within half an hour is the same one, the next day is not; several flushes add up', async (t) => {
  const db = await testDb(t), id = await make(createPlayers(db), 'Marten');
  let at = START;
  const tally = createTally(db, { now: () => at });
  t.after(() => tally.close());
  tally.visit(id); at += 20 * 60e3; tally.visit(id); at += 20 * 60e3; tally.visit(id);
  await tally.flush();
  at += HOUR; tally.visit(id);
  await tally.flush();
  at = START + 2.99 * HOUR; tally.visit(id); at = START + 3.01 * HOUR; tally.visit(id); // over midnight
  tally.count('link.opened'); tally.count('link.opened');
  await tally.flush();
  assert.deepEqual(await days(db), [{ name: 'Marten', day: '2026-12-22', what: 'visit', n: 3 }, { name: 'Marten', day: '2026-12-23', what: 'visit', n: 1 }]);
  assert.deepEqual(await counts(db), [{ day: '2026-12-23', what: 'link.opened', n: 2 }]);
});

test('the database is away: counts wait, too many are dropped, nothing is thrown, and no name or id is in the log', async (t) => {
  const schema = await testSchema(t), direct = schema.open();
  const id = await make(createPlayers(direct), 'Marten');
  const wire = await cable(t, schema.url), logs = [];
  const { openDb } = await import('../server/db.js');
  const db = openDb(wire.url);
  t.after(() => db.close());
  await db.ready();
  const tally = createTally(db, { now: () => START, log: (l) => logs.push(l), max: 2 });
  await wire.cut();
  tally.note(id, 'shared'); tally.note(id, 'visit'); tally.note(id, 'challenge');
  await tally.flush();
  assert.match(logs.join('\n'), /not stored yet/);
  assert.match(logs.join('\n'), /1 counts dropped/);
  assert.ok(!logs.join('\n').includes(id));
  await wire.mend();
  await tally.close();
  assert.deepEqual((await days(direct)).map((d) => d.what), ['shared', 'visit']);
});

test('a player who is gone keeps nobody else from being counted, and takes its days and battles along', async (t) => {
  const db = await testDb(t), players = createPlayers(db), a = await make(players, 'Marten'), b = await make(players, 'Raven');
  const tally = createTally(db, { now: () => START }), results = createResults(players);
  await results.save({ player: a, side: 0, vs: 'person', result: result('b1') });
  await db.query('UPDATE players SET invited_by = $1 WHERE id = $2', [a, b]);
  tally.visit(a); await tally.flush();
  tally.note(a, 'shared'); tally.visit(b);
  await db.query('DELETE FROM players WHERE id = $1', [a]);
  await tally.close();
  assert.deepEqual((await days(db)).map((d) => d.name), ['Raven']);
  assert.equal((await db.query('SELECT 1 FROM plays')).length, 0);
  assert.equal((await db.query('SELECT invited_by FROM players'))[0].invited_by, null);
});

test('a battle is kept once, also when it is reported twice; when it cannot be kept the result is stored all the same', async (t) => {
  const db = await testDb(t), players = createPlayers(db), id = await make(players, 'Marten'), logs = [];
  const results = createResults(players, { now: () => START, log: (l) => logs.push(l), reward: (p) => { p.parts += 5; p.rp += 7; return { parts: 5 }; } });
  const row = { player: id, side: 1, vs: 'stand-in', result: result('b1', { outcome: 'loss', reason: 'left' }), play: { waited: 17, direct: false } };
  await results.save(row); await results.save(row);
  assert.deepEqual(await db.query('SELECT battle, side, vs, outcome, reason, seconds, waited, direct, rp, points FROM plays'),
    [{ battle: 'b1', side: 1, vs: 'stand-in', outcome: 'loss', reason: 'left', seconds: 100, waited: 17, direct: false, rp: 7, points: 7 }]);
  await db.query('DROP TABLE plays');
  await results.save({ ...row, result: result('b2') });
  assert.deepEqual((await results.unseen(id)).map((r) => r.id).sort(), ['b1', 'b2']);
  assert.equal((await players.read(id)).parts, 10);
  assert.equal(logs.length, 1);
  assert.ok(!logs[0].includes(id));
});

test('the new schema takes over the results that are still there', async (t) => {
  const schema = await testSchema(t), n = MIGRATIONS.findIndex((m) => m.includes('CREATE TABLE plays'));
  const old = schema.open({ migrations: MIGRATIONS.slice(0, n) });
  const id = 'marten_of_before';
  await old.query("INSERT INTO players (id, name, name_key, setup, loadout, sticker, camo, created, changed) VALUES ($1, 'Marten', 'marten', 'done', '[\"light\",null,null,null,null,null]', 'anchor', 'woodland', now(), now())", [id]); // as it was then: the store of now writes the columns of now
  for (const [battle, r, w] of [['b1', result('b1'), { before: { rp: 10 }, after: { rp: 33 } }], ['b2', { id: 'b2' }]]) await old.query("INSERT INTO results (battle, player, at, vs, foe, result, rewards) VALUES ($1, $2, now(), 'person', 'Raven', $3, $4)", [battle, id, JSON.stringify(r), w ? JSON.stringify(w) : null]);
  await old.close();
  assert.deepEqual(await schema.open().query('SELECT battle, outcome, reason, seconds, side, rp, points FROM plays ORDER BY battle'),
    [{ battle: 'b1', outcome: 'win', reason: 'buildings', seconds: 100, side: null, rp: 33, points: 23 }, { battle: 'b2', outcome: 'draw', reason: null, seconds: 0, side: null, rp: null, points: null }]);
});

test('the page behind a link counts who opens it, not the preview of a chat', async () => {
  let n = 0;
  const page = createInvitePage({ inviteFrom: async (c) => (c === 'abcdefghij' ? { name: 'Marten', rank: 2 } : null), addressOf: () => '1.2.3.4', now: () => 0, opened: () => { n++; } });
  const get = async (agent, code = 'abcdefghij', method = 'GET') => { page({ url: `/i/${code}`, method, headers: { host: 'x', 'user-agent': agent } }, { writeHead() {}, end() {} }); await new Promise((r) => { setImmediate(r); }); };
  await get('WhatsApp/2.23'); await get('facebookexternalhit/1.1'); await get('Mozilla/5.0 (iPhone)', 'jihgfedcba'); await get('Mozilla/5.0 (iPhone)', undefined, 'HEAD');
  assert.equal(n, 0);
  await get('Mozilla/5.0 (iPhone)');
  assert.equal(n, 1);
});

test('two friends from the link to the battle: visits, links, who came by whom, the wait, and the battle in both tables with its release and rules', async (t) => {
  const db = await testDb(t), level = fixtureLevel(), nav = buildNavGrid(level);
  let clock = 0;
  const wall = () => START + clock * 1000, tally = createTally(db, { now: wall }), players = createPlayers(db, { now: wall });
  const version = { version: 'boot.12', diff: {} };
  const journey = createJourney({
    players, tally, log: () => {}, now: () => clock, wall, random: mulberry32(1), send: (c, m) => { c.got.push(structuredClone(m)); return true; },
    battles: { createMatch: () => hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', cap: 4,
      gameLog: createGameLog(db, () => {}, { release: 'abc1234' }), rules: { current: () => version, use() {} } },
  });
  let id = 0;
  const join = async (name) => {
    const c = { got: [] };
    c.say = async (m) => { journey.take(c, JSON.stringify(m), '1.2.3.4'); await journey.settled(); };
    c.ask = async (what, args = {}) => { const n = ++id; await c.say({ type: 'ask', id: n, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === n); };
    await c.say({ type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: token(name) });
    await c.ask('player.create', { name }); await c.ask('setup.done', { what: 'look' });
    await c.say({ type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: token(name) });
    await c.ask('app.front', { front: true });
    c.id = await players.idOf(token(name));
    return c;
  };
  const pass = async (s) => { const end = clock + s; while (clock < end) { clock += journey.battles.state === 'playing' ? SIM_DT : 0.25; if (journey.battles.state === 'playing') journey.battles.step(); journey.battles.tick(); await journey.settled(); } };
  const a = await join('Marten'), b = await join('Raven');
  assert.equal((await a.ask('invite.shared')).ok, true);
  for (let i = 0; i < 11; i++) await b.ask('invite.shared'); // more than are counted: it costs no allowance of the links below
  assert.equal((await b.ask('invite.shared')).error, 'rate');
  const { code } = await a.ask('invite.link');
  assert.equal((await b.ask('invite.open', { code })).fresh, true);
  assert.equal((await db.query('SELECT invited_by FROM players WHERE id = $1', [b.id]))[0].invited_by, a.id);
  await a.ask('challenge.send', { friend: b.id });
  await b.ask('challenge.answer', { friend: a.id, yes: true });
  const fight = async () => {
    const { battle } = a.got.findLast((m) => m.type === 'found');
    for (const c of [a, b]) await c.ask('battle.ready', { battle });
    await pass(COUNTDOWN_MS / 1000 + 0.5);
    await b.say({ type: 'leave' });
    await pass(0.5);
    return battle;
  };
  const first = await fight();
  a.got.length = b.got.length = 0;
  await a.ask('search.start', { vs: 'any' });
  clock += 6;
  await b.ask('search.start', { vs: 'any' });
  await pass(0.5);
  const second = await fight();
  await tally.close();
  await db.settled();
  const plays = await db.query('SELECT battle, player, outcome, reason, waited, direct FROM plays ORDER BY at, outcome');
  assert.deepEqual(plays.map((p) => [p.battle === first ? 1 : 2, p.player === a.id ? 'a' : 'b', p.outcome, p.reason, p.direct]), [
    [1, 'b', 'loss', 'left', true], [1, 'a', 'win', 'left', true], [2, 'b', 'loss', 'left', false], [2, 'a', 'win', 'left', false]]);
  assert.equal(plays[0].waited, null, 'friends do not search');
  assert.ok(plays[3].waited >= 6 && plays[3].waited < 9 && plays[2].waited < 3, `${plays[3].waited} ${plays[2].waited}`);
  assert.deepEqual(await db.query('SELECT battle, release, rules, record ? \'battle\' AS twice FROM games ORDER BY id'), [first, second].map((battle) => ({ battle, release: 'abc1234', rules: 12, twice: false })));
  assert.deepEqual((await days(db)).map((d) => `${d.name} ${d.what} ${d.n}`), ['Marten challenge 1', 'Marten shared 1', 'Marten visit 1', 'Raven accepted 1', 'Raven shared 10', 'Raven visit 1']);
});
