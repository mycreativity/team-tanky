// #467: the switches of the live game: at once, for new battles, kept over a restart, and never in the way of a battle that runs.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNumbers } from '../server/admin_numbers.js';
import { NO_SWITCH, createControls } from '../server/controls.js';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { startServer } from '../server/main.js';
import { partsOf, wordsOf } from '../src/admin/audit_page.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createBot } from '../src/sim/bot.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { testDb, testSchema } from './helpers/db.js';
import { hqMatch } from './helpers/hq.js';

const START = { wait: 15, cap: null, logs: true, ...NO_SWITCH }, NOW = Date.UTC(2026, 11, 23, 12);
const place = (db, more = {}) => { const got = [], c = createControls({ db, start: START, apply: (own) => got.push(own), ...more }); return { c, got, set: (set) => db.transaction(() => c.set({ set }, { db, now: () => NOW })) }; };

test('what the owner sets is kept, only that, and counts again after a restart', async (t) => {
  const db = await testDb(t), a = place(db);
  await a.c.load();
  assert.deepEqual([a.c.values, a.got], [START, [{}]]);
  const out = await a.set({ cap: 20 });
  assert.deepEqual(out.data, { cap: { from: null, to: 20 } });
  assert.equal(a.c.values.cap, null, 'not before the line in the change log is stored');
  out.after();
  assert.equal(a.c.values.cap, 20);
  assert.deepEqual((await a.set({ cap: 20 })).error, 'nothing is changed');
  const b = place(db, { start: { ...START, wait: 30 } });
  await b.c.load();
  assert.deepEqual([b.c.values, b.got], [{ ...START, wait: 30, cap: 20 }, [{ cap: 20 }]]);
});

test('what is no value of a switch is refused, and left out when it is stored', async (t) => {
  const db = await testDb(t), { c, set } = place(db);
  for (const wrong of [null, {}, [], 'x', { wait: 4 }, { wait: 15.5 }, { wait: '20' }, { cap: 0 }, { cap: -1 }, { logs: 0 }, { speed: 3 }, { constructor: 1 }, { cap: 20, wait: 1 }]) assert.ok((await set(wrong)).error, JSON.stringify(wrong));
  await db.query("INSERT INTO settings (key, at, value) VALUES ('controls', now(), $1)", [JSON.stringify({ wait: 1, cap: 7, old: true })]);
  await c.load();
  assert.deepEqual(c.values, { ...START, cap: 7 });
});

test('no database at the start: the game starts, and the switches are read as soon as it is there', async () => {
  let up = false;
  const db = { query: async () => { if (!up) throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' }); return [{ value: { cap: 3 } }]; } }, { c } = place(db, { again: 5 });
  await c.load();
  assert.deepEqual(c.values, START);
  up = true;
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(c.values.cap, 3);
  c.close();
});

test('in the game: the limit holds who searches, not who plays; without it they go on; the computer comes sooner', async (t) => {
  const db = await testDb(t), level = fixtureLevel(), nav = buildNavGrid(level), env = { t: 0 };
  const journey = createJourney({ players: createPlayers(db), log: () => {}, now: () => env.t, random: () => 0, send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; },
    battles: { createMatch: () => hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01' } });
  let n = 0;
  const say = async (c, m) => { journey.take(c, JSON.stringify(m), c.address); await journey.settled(); }, ask = (c, what, args = {}) => say(c, { type: 'ask', id: ++n, do: what, ...args });
  const join = async (name) => { const c = { got: [], address: `10.0.0.${++n}` }; await say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: `secret_token_of_${name}`.padEnd(24, 'x') }); await ask(c, 'player.create', { name }); await ask(c, 'setup.done', { what: 'look' }); await ask(c, 'app.front', { front: true }); return c; };
  const pass = async (s) => { for (const end = env.t + s; env.t < end;) { env.t += 0.25; journey.battles.tick(); await journey.settled(); } }, found = (c) => c.got.some((m) => m.type === 'found');
  const [a, b, c, d, e] = [await join('Anna'), await join('Bobby'), await join('Carla'), await join('Dirk'), await join('Eddy')];
  await ask(a, 'search.start', { vs: 'any' }); await ask(b, 'search.start', { vs: 'any' }); await pass(1);
  assert.ok(found(a) && found(b));
  journey.battles.tune({ most: 1 });
  assert.equal(journey.battles.load().cap, 1);
  await ask(c, 'search.start', { vs: 'any' }); await ask(d, 'search.start', { vs: 'any' }); await pass(3);
  assert.ok(!found(c) && !found(d), 'they wait');
  assert.equal(journey.live().battles, 1, 'the battle that was there goes on');
  journey.battles.tune({ most: Infinity }); await pass(1);
  assert.ok(found(c) && found(d));
  journey.battles.tune({ wait: [5, 15] });
  await ask(e, 'search.start', { vs: 'any' }); await pass(4);
  assert.ok(!found(e));
  await pass(5);
  assert.ok(found(e), 'the computer after 5 seconds, not 15');
  // three battles, all left by everybody, and a limit below that: they are played to their end all the same
  for (const x of [a, b, c, d, e]) { const { battle } = x.got.find((m) => m.type === 'found'); await ask(x, 'battle.ready', { battle }); }
  await pass(12);
  assert.ok(journey.battles.battles.length === 3 && journey.battles.battles.every((x) => x.stage === 'running'));
  const f = await join('Fien');
  for (const x of [a, b, c, d, e]) journey.close(x);
  await pass(125);
  journey.battles.tune({ most: 1 });
  await ask(f, 'search.start', { vs: 'computer' }); await pass(1);
  assert.equal(journey.live().battles, 3);
  assert.ok(!found(f));
});

test('the whole server: a switch works at once, is in the change log, and is still so after a restart', async (t) => {
  const place_ = await testSchema(t), token = 'secret-token-of-at-least-32-characters-long';
  const start = async () => { const s = await startServer({ port: 0, host: '127.0.0.1', root: new URL('..', import.meta.url).pathname, levels: new Map([['valley_01', fixtureLevel()]]), levelName: 'valley_01', seed: 1, log: () => {}, db: place_.open(), adminToken: token });
    const on = async (part, body) => { const r = await fetch(`http://127.0.0.1:${s.port}/admin/api/${part}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}` }, ...(body && { body: JSON.stringify(body) }) }); return { status: r.status, ...await r.json() }; };
    return { s, on }; };
  const one = await start();
  assert.deepEqual((await one.on('now')).controls, START);
  assert.equal((await one.on('act', { do: 'control', set: { cap: 5 } })).status, 400, 'no reason');
  for (const set of [{ cap: 5 }, { logs: false }]) assert.equal((await one.on('act', { do: 'control', reason: 'the server is slow', set })).status, 200);
  const now = await one.on('now');
  assert.deepEqual([now.controls, now.cap], [{ ...START, cap: 5, logs: false }, 5]);
  const lines = (await one.on('changes/all?tab=controls')).lines;
  assert.deepEqual(lines.map((l) => [l.kind, wordsOf(l)[0], partsOf(l)]), [['control', 'Logs and crash reports: off', [['Logs and crash reports', 'on', 'off']]], ['control', 'Most battles at once: 5', [['Most battles at once', 'no limit', '5']]]]);
  await one.s.close();
  const two = await start();
  t.after(() => two.s.close());
  const again = await two.on('now');
  assert.deepEqual([again.controls, again.cap], [{ ...START, cap: 5, logs: false }, 5]);
});

test('the versions of this week: a player counts once, with the newest battle; the app and the website of one release together', async (t) => {
  const db = await testDb(t), players = createPlayers(db), ids = [];
  for (const name of ['Anna', 'Bobby', 'Carla', 'Dirk']) ids.push((await players.create({ token: `secret_token_of_${name}`.padEnd(24, 'x'), name, setup: 'look' })).player.id);
  await db.query("INSERT INTO releases (id, at, app) VALUES ('aaaaaaa', $1, 'app-a'), ('bbbbbbb', $2, 'app-b')", [new Date(NOW - 9e8), new Date(NOW - 4e8)]);
  const fought = async (i, battle, daysAgo, v) => { const at = new Date(NOW - daysAgo * 86400000); await db.query("INSERT INTO plays (player, battle, at, side, vs, outcome, reason, seconds, direct) VALUES ($1, $2, $3, 0, 'person', 'win', 'base', 100, false)", [ids[i], battle, at]); await db.query("INSERT INTO speeds (battle, side, at, level, fps, record) VALUES ($1, 0, $2, 'x', 50, $3)", [battle, at, JSON.stringify({ v })]); };
  await fought(0, 'b1', 3, 'aaaaaaa'); await fought(0, 'b2', 1, 'bbbbbbb'); await fought(1, 'b3', 1, 'app-b'); await fought(2, 'b4', 1, 'strange'); await fought(3, 'b5', 8, 'aaaaaaa');
  assert.deepEqual((await createNumbers(db, { catalog: () => catalogOf(), now: () => NOW })['controls/all']()).versions, [{ id: 'bbbbbbb', at: new Date(NOW - 4e8), n: 2 }, { id: null, at: null, n: 1 }]);
});
