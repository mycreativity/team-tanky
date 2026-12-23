// #448: the Dashboard's page and requests: the three parts, escaping, errors per part, the slim answers, and that no player's page loads it.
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
import { insights } from '../src/admin/insights.js';
import { renderBattles, renderSpeed, renderStandOut } from '../src/admin/dashboard_views.js';
import { createDashboardSection } from '../src/admin/dashboard_section.js';
import { testDb } from './helpers/db.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOW = Date.parse('2026-12-07T12:00:00Z');
const EVIL = '<img src=x onerror=1>';
const GAME = {
  ended: '2026-12-07T10:00:00.000Z', level: 'l1', mode: 'online', seed: 5, duration: 300, winner: 0, reason: 'base', moneyScale: 1000,
  sides: [0, 1].map(() => ({ player: 'human', name: 'Marten', id: 'player-secret', hq: 5, hqState: 'standing', leftAt: null, bought: { light: 2 }, lost: { light: 1 }, spent: 5, extensionAt: 30 })),
};
const SPEED = { time: '2026-12-07T10:00:00.000Z', level: 'l1', battle: 'b', side: 0, v: 'v1', device: { system: 'Android', model: 'M', browser: 'app' }, speed: { fps: 40, secs: 100, lowFps: 20, under30: 5 }, slow: [{ t: 1, fps: 20, work: 5, behind: 4 }] };

test('a share shows what it rests on, and under five matches it is marked; no records is no error', () => {
  const html = renderBattles(insights([GAME], { now: NOW }));
  assert.match(html, /100% <small>\(1 of 1\)<\/small> <em class="few">too few to judge<\/em>/, 'wins per side');
  assert.match(html, /Every figure in this table rests on fewer than 5 matches/, 'the unit table says it once');
  assert.match(html, /100% <small>\(2 of 2\)<\/small><\/td>/);
  assert.match(html, /50% <small>\(2 of 4\)<\/small>/, 'lost of those bought');
  assert.match(html, /\(2 sides in 1 matches\)<\/span>|\(2 sides in 1 matches\) <em class="few">/);
  const three = renderBattles(insights([GAME, GAME, GAME], { now: NOW }));
  assert.match(three, /\(6 sides in 3 matches\) <em class="few">too few to judge/, 'the extension tile rests on matches, not on sides');
  const versions = renderSpeed({ battles: [SPEED], hangar: [], latest: [], latestHangar: [] });
  assert.match(versions, /<td>v1<\/td><td>2026-12-07<\/td><td class="num">1 <em class="few">too few to judge/, 'a version with few records');
  const five = renderBattles(insights(Array.from({ length: 5 }, () => GAME), { now: NOW }));
  assert.match(five, /100% <small>\(10 of 10\)<\/small><\/td>/, 'five matches are enough');
  assert.ok(!html.includes('Marten') && !html.includes('player-secret'));
  assert.match(renderBattles(insights([], { now: NOW })), /No match with these filters/);
  const none = renderSpeed({ battles: [], hangar: [], latest: [], latestHangar: [] });
  assert.match(none, /No speed record with these filters/);
  assert.match(none, /"Who played" does not count here/);
  assert.ok(!/NaN|undefined|Infinity/.test(html + five + none));
  assert.match(renderStandOut({ lines: [], unjudged: ['x'], judged: false }, 'nothing'), /Too little to judge/);
  assert.match(renderStandOut({ lines: [], unjudged: [], judged: true }, 'nothing'), /Nothing stands out/);
});

test('every text from a record is escaped', () => {
  const g = { ...GAME, level: EVIL, mode: EVIL, reason: EVIL, sides: [{ player: 'human', bought: { [EVIL]: 1, light: 1 }, built: { [EVIL]: 1 } }] };
  const s = { ...SPEED, level: EVIL, v: EVIL, device: { model: EVIL, system: EVIL, version: EVIL, browser: EVIL, gpu: EVIL } };
  const html = renderBattles(insights([g], { now: NOW })) + renderSpeed({ battles: [s], hangar: [s], latest: [s], latestHangar: [s] })
    + renderStandOut({ lines: [EVIL], unjudged: [EVIL], judged: true }, EVIL);
  assert.ok(!html.includes('<img'), html.slice(html.indexOf('<img') - 80, html.indexOf('<img') + 40));
  assert.match(html, /&#60;img/);
});

/** The pane as far as createDashboardSection asks of it. */
function fakePane() {
  const els = {};
  const el = (id) => els[id] ??= { innerHTML: '', value: { dper: '30', dmode: 'online' }[id] ?? '' };
  return { els, innerHTML: '', querySelector: (q) => el(q.slice(1)) };
}
async function open(answers, token = 'x') {
  const pane = fakePane(), asked = [];
  const dash = createDashboardSection({
    pane, tokenKey: 'k', now: () => NOW, storage: { getItem: () => token, removeItem: () => { asked.push('forgotten'); } },
    fetchFn: async (url) => { asked.push(url); const a = answers[url.split('/').pop().split('?')[0]]; return { ok: a.status === 200, status: a.status, json: async () => a.body }; },
  });
  await dash.refresh();
  return { pane, asked, html: (id) => pane.els[id].innerHTML };
}
const GAMES = { status: 200, body: { games: [GAME, { ...GAME, level: 'l2', ended: '2026-12-01T00:00:00.000Z' }, null] } };
const SPEEDS = { status: 200, body: { speeds: [SPEED], hangar: [], all: [SPEED], allHangar: [] } };
const DOWN = { status: 500, body: null };

test('the page starts at two people, the newest level and 30 days; it asks only the slim answers', async () => {
  const p = await open({ games: GAMES, speeds: SPEEDS });
  assert.deepEqual([...new Set(p.asked)], ['/admin/api/games?dash', '/admin/api/speeds?all']);
  assert.equal(p.pane.els.dlvl.value, 'l1');
  assert.match(p.html('dstand'), /Looked at 1 match, 1 battle speed record, 0 hangar visits/);
  p.pane.els.dlvl.value = 'l2'; p.pane.els.dlvl.onchange();
  assert.match(p.html('dstand'), /Looked at 1 match, 0 battle speed records/);
  p.pane.els.dmode.value = 'computer'; p.pane.els.dmode.onchange();
  assert.match(p.html('dbattles'), /No match with these filters/);
});

test('one part that fails leaves the others standing', async () => {
  const noSpeed = await open({ games: GAMES, speeds: DOWN });
  assert.match(noSpeed.html('dbattles'), /Matches per day/);
  assert.match(noSpeed.html('dspeed'), /speed records could not be read/);
  assert.match(noSpeed.html('dstand'), /battle speed \(could not be read\)/);
  const noGames = await open({ games: DOWN, speeds: SPEEDS });
  assert.match(noGames.html('dbattles'), /game log could not be read/);
  assert.match(noGames.html('dspeed'), /Per phone/);
  assert.match(noGames.html('dstand'), /matches \(could not be read\)/);
  const bad = await open({ games: GAMES, speeds: { status: 401, body: null } });
  assert.match(bad.html('dbody'), /Wrong token/);
  assert.ok(bad.asked.includes('forgotten'));
});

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
