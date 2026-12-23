// #448: the requests behind the numbers of /admin (the slim answers), and that no player's page loads the admin. The pages: admin_room.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { handleGamesRequest, createGameLog } from '../server/game_log.js';
import { handleSpeedsRequest } from '../server/speed_log.js';
import { listBundleFiles } from '../server/app_bundle.js';
import { testDb } from './helpers/db.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAME = {
  ended: '2026-12-07T10:00:00.000Z', level: 'l1', mode: 'online', seed: 5, duration: 300, winner: 0, reason: 'base', moneyScale: 1000,
  sides: [0, 1].map(() => ({ player: 'human', name: 'Marten', id: 'player-secret', hq: 5, hqState: 'standing', leftAt: null, bought: { light: 2 }, lost: { light: 1 }, spent: 5, extensionAt: 30 })),
};
const SPEED = { time: '2026-12-07T10:00:00.000Z', level: 'l1', battle: 'b', side: 0, v: 'v1', device: { system: 'Android', model: 'M', browser: 'app' }, speed: { fps: 40, secs: 100, lowFps: 20, under30: 5 }, slow: [{ t: 1, fps: 20, work: 5, behind: 4 }] };

test('the requests: the games slim with ?dash, the speed records of both tables with ?all, gzipped, behind the token', async (t) => {
  const db = await testDb(t);
  const log = createGameLog(db);
  for (let i = 0; i < 20; i++) log(GAME);
  for (let i = 0; i < 60; i++) {
    await db.query('INSERT INTO speeds (battle, side, at, level, fps, record) VALUES ($1, 0, now(), $2, 40, $3)', [`b${i}`, 'l1', JSON.stringify({ ...SPEED, time: undefined, level: undefined, battle: undefined, display: { preset: 'low' } })]);
  }
  await db.query('INSERT INTO hangar_speeds (at, fps, record) VALUES (now(), 30, $1)', [JSON.stringify({ v: 'v1', device: SPEED.device, speed: SPEED.speed, openMs: 5 })]);
  const token = 'a'.repeat(32);
  const server = http.createServer((req, res) => { if (!handleGamesRequest(req, res, { db, token }) && !handleSpeedsRequest(req, res, { db, token })) res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const get = (url, headers = { authorization: `Bearer ${token}`, 'accept-encoding': 'gzip' }) => new Promise((done) => {
    http.get({ host: '127.0.0.1', port: server.address().port, path: url, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks), zipped = res.headers['content-encoding'] === 'gzip';
        done({ status: res.statusCode, zipped, body: JSON.parse(zipped ? zlib.gunzipSync(raw) : raw) });
      });
    });
  });
  const slim = await get('/admin/api/games?dash');
  assert.deepEqual([slim.status, slim.zipped, slim.body.games.length], [200, true, 20]);
  assert.deepEqual(slim.body.games[0].sides[0], { player: 'human', bought: { light: 2 }, lost: { light: 1 }, spent: 5, extensionAt: 30 });
  assert.ok(!JSON.stringify(slim.body).match(/Marten|player-secret|seed/));
  assert.equal((await get('/admin/api/games')).body.games[0].seed, 5, 'without ?dash the whole record, as before');
  assert.equal((await get('/admin/api/games?dash', { authorization: `Bearer ${token}` })).zipped, false, 'not for one who does not take gzip');
  const speeds = await get('/admin/api/speeds?all');
  assert.deepEqual([speeds.body.speeds.length, speeds.body.all.length, speeds.body.allHangar.length], [50, 60, 1]);
  assert.deepEqual(Object.keys(speeds.body.all[0]).sort(), ['device', 'level', 'slow', 'speed', 'time', 'v']);
  assert.deepEqual(speeds.body.allHangar[0].speed, SPEED.speed);
  assert.equal((await get('/admin/api/speeds')).body.all, undefined);
  for (const url of ['/admin/api/games?dash', '/admin/api/speeds?all']) assert.equal((await get(url, {})).status, 401);
});

test('players load no file of the Dashboard: no static import of src/admin but overrides.js, and the app bundle leaves it out', async () => {
  const seen = new Set(), walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const [, spec] of text.matchAll(/^\s*(?:import|export)\s(?:[^'";]*?from\s*)?['"](\.[^'"]+)['"]/gm)) walk(path.posix.join(path.posix.dirname(file), spec));
  };
  walk('src/main.js');
  assert.ok(seen.size > 50, `${seen.size} files`);
  assert.deepEqual([...seen].filter((f) => f.startsWith('src/admin/')), ['src/admin/overrides.js']);
  assert.ok(!/src\/admin\//.test(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')));
  // nor by import() at run time: outside src/admin only main.js names the folder, for the /admin page and overrides.js
  const namers = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).map((f) => `src/${f}`)
    .filter((f) => f.endsWith('.js') && !f.startsWith('src/admin/') && /['"`][^'"`\n]*admin\/[^'"`\n]*\.js['"`]/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
  assert.deepEqual(namers, ['src/main.js']);
  assert.deepEqual((await listBundleFiles(ROOT)).filter((f) => f.startsWith('src/admin/')), ['src/admin/overrides.js']);
});
