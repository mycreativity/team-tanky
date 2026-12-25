// Battles of the journey on the real server (#269) with the page's own link: from the search to the result over one socket, a lost
// connection, today's lobby next to it, and the process that gets a SIGTERM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SNAP_EVERY } from '../server/lobby.js';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { IDLE_WAKE_MS, startServer } from '../server/main.js';
import { createLink } from '../src/journey/link.js';
import { connectGame } from '../src/net/client.js';
import { testDb, testSchema } from './helpers/db.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { AFTERMATH } from '../src/sim/aftermath.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const level = fixtureLevel();
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

/** connectGame; until #267 is merged with its two options, they are added here around the socket (as in journey_link.test.js). */
function connect(opts) {
  if (connectGame.toString().includes('onOther')) return connectGame(opts);
  function Shim(url) {
    const ws = new opts.WebSocket(url), send = ws.send.bind(ws);
    ws.send = (text) => { const m = JSON.parse(text); send(JSON.stringify(m.type === 'hello' ? { ...m, journey: 1 } : m)); };
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (!['welcome', 'full', 'snap', 'refused'].includes(m.type)) opts.onOther(m); });
    return ws;
  }
  return connectGame({ ...opts, WebSocket: Shim });
}

/** A page: its link, everything it heard, and next(type, pred), which waits for it. */
function page(port, storage = memory()) {
  const heard = [], ears = new Set();
  const note = (type) => (m) => { heard.push({ type, m }); for (const e of [...ears]) e(); };
  const link = createLink({ url: `ws://127.0.0.1:${port}/ws`, connect, WebSocket, storage, document: null, navigator: null, window: null });
  for (const type of ['welcome', 'search', 'found', 'countdown', 'result', 'conn', 'restart']) link.on(type, note(type));
  const battle = (level = DEFAULT_LEVEL) => link.connect({ level, onWelcome: note('room'), onFull: note('full'), onSnap: note('snap') });
  const next = (type, pred = () => true, ms = 8000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ears.delete(look); reject(new Error(`no ${type}; heard ${[...new Set(heard.map((h) => h.type))]}`)); }, ms);
    const look = () => { const i = heard.findIndex((h) => h.type === type && pred(h.m)); if (i < 0) return; ears.delete(look); clearTimeout(timer); resolve(heard.splice(i, 1)[0].m); };
    ears.add(look);
    look();
  });
  return { link, heard, next, battle, storage };
}

test('two pages: search, found, countdown, the battle, a lost connection, the result; today\'s lobby plays next to them', async (t) => {
  const server = await startServer({ port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: DEFAULT_LEVEL, seed: 1, log: () => {}, db: await testDb(t) });
  const pages = [page(server.port), page(server.port)];
  t.after(async () => { for (const p of pages) p.link.close(); await server.close(); });
  for (const [i, p] of pages.entries()) { await p.next('welcome'); await p.next('conn', (c) => c === 'online'); await p.link.ask('player.create', { name: ['Marten', 'Raven'][i] }); }

  const old = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  const oldGot = [];
  old.on('message', (d) => oldGot.push(JSON.parse(d)));
  await new Promise((r) => old.once('open', r));
  old.send(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION }));
  old.send(JSON.stringify({ type: 'playBot' }));

  for (const p of pages) assert.equal((await p.link.ask('search.start', { vs: 'any' })).ok, true);
  const [fa, fb] = await Promise.all(pages.map((p) => p.next('found')));
  assert.equal(fa.battle, fb.battle);
  for (const p of pages) p.battle();
  const secret = pages[0].storage.getItem('wolfram.token');
  await Promise.all(pages.map((p) => p.link.ask('battle.ready', { battle: fa.battle })));
  const starts = await Promise.all(pages.map(async (p) => { await p.next('countdown'); const full = await p.next('full'); return [full, Date.now()]; }));
  assert.ok(Math.abs(starts[0][1] - starts[1][1]) < 200, 'both start together');
  assert.deepEqual(starts.map(([f]) => [f.match, f.side]), [[fa.battle, fa.side], [fb.battle, fb.side]]);
  await pages[0].next('snap');
  assert.equal(pages[0].storage.getItem('wolfram.token'), secret, 'the player\'s own token stays');

  const res = await fetch(`http://127.0.0.1:${server.port}/load.json`);
  assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('cache-control')], [200, 'application/json', 'no-store']);
  const text = await res.text(), load = JSON.parse(text);
  assert.deepEqual(Object.keys(load).sort(), ['budgetMs', 'byBattles', 'cap', 'rooms', 'simDt', 'windowSeconds']);
  assert.deepEqual([load.cap, load.rooms, load.budgetMs], [null, 1, 16.67]);
  assert.ok(load.byBattles.length === 1 && load.byBattles[0].battles === 1 && load.byBattles[0].steps > 0, text);
  for (const word of ['Marten', 'Raven', fa.battle, secret]) assert.ok(!text.includes(word), 'figures only');

  pages[0].link.retry(); // the connection breaks: back on the same side without a word of ours
  assert.equal((await pages[0].next('welcome')).battle.id, fa.battle);
  const back = await pages[0].next('full');
  assert.deepEqual([back.match, back.side], [fa.battle, fa.side]);

  await pages[1].link.ask('battle.giveUp', { battle: fa.battle });
  const [ra, rb] = await Promise.all(pages.map((p) => p.next('result')));
  assert.deepEqual([ra.outcome, rb.outcome, ra.reason], ['win', 'loss', 'left']);
  await pages[0].link.ask('result.seen', { battle: ra.id });
  pages[0].link.retry();
  assert.deepEqual(await pages[0].next('welcome').then((w) => [w.battle, w.results]), [null, []]);

  assert.equal(server.lobby.state, 'playing');
  assert.ok(oldGot.some((m) => m.type === 'snap') && !oldGot.some((m) => ['found', 'result', 'search'].includes(m.type)));
  assert.equal(server.journey.battles.size.battles, 0);
  old.close();
});

test('after its end a battle plays on for its page at the normal pace, also when nothing else runs on the server, and then the loop rests (#355)', async (t) => {
  const server = await startServer({ port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: DEFAULT_LEVEL, seed: 1, log: () => {}, db: await testDb(t) });
  const p = page(server.port), { battles } = server.journey, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  t.after(async () => { p.link.close(); await server.close(); });
  await p.next('welcome'); await p.next('conn', (c) => c === 'online');
  await p.link.ask('player.create', { name: 'Marten' });
  p.battle();
  await p.link.ask('search.start', { vs: 'computer' });
  const { battle } = await p.next('found');
  await p.link.ask('battle.ready', { battle });
  await p.next('snap');
  const { match } = battles.battles[0].lobby;
  match.result = { winner: 0, reason: 'damage' };
  assert.equal((await p.next('result')).id, battle);
  assert.deepEqual([battles.size.battles, battles.lingering, server.lobby.state], [0, 1, 'idle']);
  p.heard.length = 0;
  const { t: from } = await p.next('snap'), at = performance.now();
  let last;
  for (let i = 0; i < 30 / SNAP_EVERY; i++) last = await p.next('snap');
  const took = (performance.now() - at) / 1000;
  assert.ok(Math.abs(last.t - from - 1) < 0.01 && took > 0.8 && took < 2, `${last.t - from} s of battle in ${took} s`);
  match.aftermath.from -= AFTERMATH.seconds; // the rest of the seconds
  while (battles.lingering) await sleep(20);
  await sleep(50);
  const still = [match.time, p.heard.length];
  await sleep(3 * IDLE_WAKE_MS);
  assert.deepEqual([match.time, p.heard.length, battles.state], [...still, 'idle']);
});

test('SIGTERM during a battle: the result is sent and stored before the process ends', async (t) => {
  const place = await testSchema(t);
  const child = spawn(process.execPath, ['server/main.js'], { cwd: ROOT, env: { ...process.env, PORT: '0', DATABASE_URL: place.url } });
  t.after(() => { child.kill('SIGKILL'); });
  let out = '';
  const port = await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { out += d; const m = /listening on port (\d+)/.exec(out); if (m) resolve(Number(m[1])); });
    child.stderr.on('data', (d) => { out += d; });
    child.once('exit', () => reject(new Error(`the server stopped: ${out}`)));
  });
  const p = page(port);
  t.after(() => p.link.close());
  await p.next('welcome');
  await p.next('conn', (c) => c === 'online');
  const { player } = await p.link.ask('player.create', { name: 'Marten' });
  await p.link.ask('search.start', { vs: 'computer' });
  const { battle, level } = await p.next('found');
  p.battle(level); // the whole game runs here, so the server chooses the valley (#500)
  await p.link.ask('battle.ready', { battle });
  await p.next('snap', () => true, 20000);
  const gone = new Promise((r) => child.once('exit', (code) => r([code, Date.now()])));
  const at = Date.now();
  child.kill('SIGTERM');
  const result = await p.next('result');
  assert.deepEqual([result.id, result.outcome, result.reason], [battle, 'draw', 'server']);
  await p.next('conn', (c) => c === 'maintenance');
  const [code, end] = await gone;
  assert.equal(code, 0);
  console.log(`# from SIGTERM to the end of the process: ${end - at} ms`);
  const db = place.open();
  assert.equal((await db.query('SELECT 1 FROM results WHERE player = $1 AND battle = $2 AND seen IS NULL', [player.id, battle])).length, 1);
  assert.equal((await db.query('SELECT 1 FROM games')).length, 0, 'a match that was cut off is no game');
});
