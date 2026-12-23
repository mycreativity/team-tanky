// #384: the speed records on the server: who may send one, what is stored, how long, and how /admin reads them.
import './helpers/old_opening.js';
import { hqMatch } from './helpers/hq.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { handleSpeedsRequest, KEEP_DAYS, pruneSpeeds, readSpeeds } from '../server/speed_log.js';
import { testDb } from './helpers/db.js';
import { createBot } from '../src/sim/bot.js';
import { mulberry32 } from '../src/sim/rng.js';
import { SIM_DT } from '../src/sim/drive.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { deviceName, renderSpeeds } from '../src/admin/speed_table.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const level = fixtureLevel();
const nav = buildNavGrid(level);
const TOKEN = 'secret_token_of_marten_x';
const RECORD = {
  v: 'abc1234', speed: { frames: 900, secs: 30, fps: 41.2, p50: 17, p95: 34, p99: 50.5, work: 9.5, lowFps: 22.1, under30: 4, stalls: 1, stallMax: 180 },
  boom: { frames: 200, secs: 8, fps: 25 }, slow: [{ t: 312, fps: 22.1, view: 210, units: 34, work: 31 }],
  display: { preset: 'medium', chosen: 'game', layers: { water: 'high' }, ratioStart: 2, ratioLow: 1.5, ratioEnd: 1.5, drawW: 1278, drawH: 589, hz: 60, divisor: 1, reduced: false },
  device: { app: false, system: 'iOS', version: '26.0', model: 'iPhone', browser: 'Safari 26', gpu: 'Apple GPU', cores: 6, screenW: 393, screenH: 852, winW: 852, winH: 393, dpr: 3, safe: [0, 59, 21, 59] },
};

test('one record a player a battle; only from a player who was in it; kept 180 days; read with the admin token', async (t) => {
  const db = await testDb(t);
  let clock = 0;
  const logs = [];
  const journey = createJourney({
    players: createPlayers(db), log: (l) => logs.push(l), now: () => clock, random: mulberry32(1),
    send: (c, m) => { c.got.push(structuredClone(m)); return true; },
    battles: { createMatch: () => hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', gameLog: () => {}, cap: 4 },
  });
  let id = 0;
  const page = async (token, name) => {
    const c = { got: [] };
    c.send = async (m) => { journey.take(c, JSON.stringify(m), '1.2.3.4'); await journey.settled(); };
    c.ask = async (what, args = {}) => { const n = ++id; await c.send({ type: 'ask', id: n, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === n); };
    await c.send({ type: 'hello', v: PROTOCOL_VERSION, journey: 1, token });
    await c.ask('player.create', { name });
    return c;
  };
  const a = await page(TOKEN, 'Marten');
  await a.ask('search.start', { vs: 'computer' });
  const battle = a.got.findLast((m) => m.type === 'found').battle;
  await a.ask('battle.ready', { battle });
  const send = (c, speed, of = battle) => c.ask('battle.speed', { battle: of, speed });
  assert.equal((await send(a, RECORD)).error, 'over', 'before the battle runs');
  while (journey.battles.battles[0]?.stage !== 'running') { clock += 0.25; journey.battles.tick(); await journey.settled(); }
  journey.battles.step();
  clock += SIM_DT;

  assert.equal((await send(a, RECORD)).ok, true);
  const stranger = await page('another_secret_token_xx', 'Raven');
  assert.equal((await send(stranger, RECORD)).error, 'over');
  assert.equal((await send(a, RECORD, 'no_such_battle')).error, 'over');
  assert.equal((await send(a, { speed: { frames: 3 } })).error, 'bad');
  assert.equal((await send(a, 'text')).error, 'bad');

  await a.ask('battle.giveUp', { battle }); // the record comes after the battle, and takes the place of the first
  assert.equal((await send(a, { ...RECORD, speed: { ...RECORD.speed, fps: 55.5 }, name: 'Marten', token: TOKEN })).ok, true);
  const rows = await db.query('SELECT * FROM speeds');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].battle, rows[0].level, rows[0].fps, rows[0].under30, rows[0].boom_fps], [battle, 'valley_01', 55.5, 4, 25]);
  const [{ id: playerId }] = await db.query("SELECT id FROM players WHERE name = 'Marten'");
  for (const secret of ['Marten', TOKEN, playerId]) assert.ok(!JSON.stringify(rows).includes(secret), 'no name, token or player id');

  // /admin
  const admin = 'a'.repeat(32);
  const get = (headers) => new Promise((done) => {
    let status;
    assert.equal(handleSpeedsRequest({ url: '/admin/api/speeds', method: 'GET', headers }, { writeHead: (s) => { status = s; }, end: (body) => done({ status, body: JSON.parse(body) }) }, { db, token: admin }), true);
  });
  assert.equal((await get({})).status, 401);
  const got = await get({ authorization: `Bearer ${admin}` });
  assert.equal(got.status, 200);
  assert.deepEqual([got.body.speeds.length, got.body.speeds[0].speed.fps, got.body.speeds[0].side, got.body.speeds[0].level], [1, 55.5, rows[0].side, 'valley_01']);

  await pruneSpeeds(db, () => {}, Date.now() + (KEEP_DAYS - 1) * 86400000);
  assert.equal((await readSpeeds(db)).length, 1);
  await pruneSpeeds(db, () => {}, Date.now() + (KEEP_DAYS + 1) * 86400000);
  assert.equal((await readSpeeds(db)).length, 0);

  // a write that fails is a line in the log, not an error for the player
  await db.query('DROP TABLE speeds');
  assert.equal((await send(a, RECORD)).ok, true);
  assert.ok(logs.some((l) => /battle speed not stored/.test(l)));
});

test('the table in /admin: the likely iPhone, red under 30, every text escaped', () => {
  assert.equal(deviceName(RECORD.device), 'likely iPhone 14 Pro, 15 or 16, iOS 26.0, Safari 26');
  assert.equal(deviceName({ model: 'iPhone', system: 'iOS', screenW: 1, screenH: 2, dpr: 3, browser: 'app' }), 'iPhone, iOS, app');
  const html = renderSpeeds([{ battle: 'x', side: 0, time: '2026-12-22T10:11:12.000Z', level: 'valley_01', ...RECORD, device: { ...RECORD.device, model: '<img src=x>' } }]);
  assert.ok(!html.includes('<img') && html.includes('&#60;img'));
  assert.equal(html.match(/class="num slow"/g).length, 1); // the explosion at 25; the mean of 41.2 is not
  assert.ok(html.includes('9.5 ms of it the page&#39;s own work') && html.includes('34 units, 31 ms of it the page&#39;s own work'), 'what is slow: the script or the graphics chip');
  assert.ok(!html.includes('graphics process'), 'an older page did not look at that');
  const waits = renderSpeeds([{ battle: 'x', side: 0, speed: { fps: 40, p50: 24, work: 4, card: 12.1, behind: 2.9 }, slow: [{ t: 60, fps: 26, view: 90, units: 9, work: 5, card: 0, behind: 3 }] }]);
  assert.ok(waits.includes('4 ms of it the page&#39;s own work, the graphics process 12.1 ms more, the chip done 2.9 frames later;'));
  assert.ok(waits.includes('9 units, 5 ms of it the page&#39;s own work, the graphics process 0 ms more, the chip done 3 frames later'));
  assert.match(renderSpeeds([]), /No battle measured yet/);
});
