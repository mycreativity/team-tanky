// The page behind an invite link (#412): server/invite_page.js, alone and in the running server.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { APP_ID, APP_KEYS, PAGE_LIMIT, createInvitePage, deviceOf, invitePage, openUrl } from '../server/invite_page.js';
import { startServer } from '../server/main.js';
import { createPlayers } from '../server/journey/players.js';
import { testDb } from './helpers/db.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = 'Mozilla/5.0 (Linux; Android 12; GM1903) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 Version/26.2 Mobile/15E148 Safari/604.1';
const LAPTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
const CODE = 'abcDEF234567', URL_ = `https://wolfram.test/i/${CODE}`;
const page = (over = {}) => invitePage({ from: { name: 'Marten', rank: 5 }, device: 'android', code: CODE, url: URL_, ...over });
const buttons = (html) => [...html.matchAll(/<a class="go( main)?" href="([^"]*)">([^<]*)</g)].map((m) => `${m[3]}${m[1] ? ' (main)' : ''}`);

test('each device gets its own buttons', () => {
  assert.deepEqual([ANDROID, IPHONE, 'Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X)', LAPTOP, undefined].map(deviceOf), ['android', 'iphone', 'iphone', 'other', 'other']);
  assert.deepEqual(buttons(page()), ['Install (main)', 'Open Wolfram Valley']);
  assert.deepEqual(buttons(page({ device: 'iphone' })), ['Open Wolfram Valley (main)']);
  assert.deepEqual(buttons(page({ device: 'other' })), []);
  assert.match(page({ device: 'iphone' }), /The iPhone app cannot be downloaded yet\./);
  assert.match(page({ device: 'other' }), /Open this link on your phone\./);
  const gone = page({ from: null, code: null });
  assert.match(gone, /This invite no longer works/);
  assert.deepEqual(buttons(gone), ['Install (main)', 'Open Wolfram Valley'], 'the app is still offered');
});

test('Install gives the app of this version: one that knows the links', () => {
  const info = JSON.parse(fs.readFileSync(path.join(ROOT, 'downloads/app.json'), 'utf8')), gradle = fs.readFileSync(path.join(ROOT, 'app/android/app/build.gradle'), 'utf8');
  assert.deepEqual([info.versionCode, info.versionName], [Number(/versionCode (\d+)/.exec(gradle)[1]), /versionName "([^"]+)"/.exec(gradle)[1]]);
  assert.equal(info.bytes, fs.statSync(path.join(ROOT, 'downloads/wolfram-valley.apk')).size);
});

test('Open Wolfram Valley carries the code; on Android without the app it leads back to the page', () => {
  assert.equal(openUrl('iphone', CODE, URL_), `wolframvalley://i/${CODE}`);
  assert.equal(openUrl('android', CODE, URL_), `intent://i/${CODE}#Intent;scheme=wolframvalley;package=${APP_ID};S.browser_fallback_url=https%3A%2F%2Fwolfram.test%2Fi%2F${CODE};end`);
  assert.equal(openUrl('iphone', null, URL_), 'wolframvalley://i');
});

test('a name puts no markup in the page; no script, and every file it names is there', () => {
  const html = page({ from: { name: '"><script>x</script>', rank: 99 } });
  assert.doesNotMatch(html, /<script/i);
  for (const from of [{ name: 'Marten', rank: 1 }, null]) for (const [, file] of page({ from }).matchAll(/(?:src="|href="|url\()\/((?:assets|downloads)\/[^")]+)/g)) assert.ok(fs.existsSync(path.join(ROOT, file)), file);
});

test('the server: the page, a wrong code, the limit, the file for app links; opening it changes nothing', async (t) => {
  const db = await testDb(t), players = createPlayers(db);
  const server = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, level: fixtureLevel(), levelName: 'valley_01', seed: 1, log: () => {}, db });
  t.after(() => server.close());
  const sender = (await players.create({ token: 'secret_token_of_marten_x', name: 'Marten', setup: 'done' })).player.id;
  await db.query('INSERT INTO invites (player, code, created) VALUES ($1, $2, now())', [sender, CODE]);
  const get = (url, { agent = ANDROID, method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    http.request({ port: server.port, host: '127.0.0.1', path: url, method, headers: { 'user-agent': agent, ...headers } }, (res) => { let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body })); }).on('error', reject).end();
  });
  const count = async () => (await db.query('SELECT (SELECT count(*) FROM friends)::int AS f, (SELECT count(*) FROM challenges)::int AS c, (SELECT count(*) FROM players)::int AS p', []))[0];
  const before = await count(), ok = await get(`/i/${CODE}`, { headers: { 'x-forwarded-proto': 'https', host: 'wolfram.test' } });
  assert.equal(ok.status, 200);
  assert.match(ok.body, /<h2>Marten<\/h2>/);
  assert.match(ok.body, /<meta property="og:title" content="Marten challenges you in Wolfram Valley">/);
  assert.ok(ok.body.includes(`content="${URL_}"`));
  assert.ok(!ok.body.includes(sender), 'no id');
  assert.match(ok.headers['content-security-policy'], /default-src 'none'/);
  assert.deepEqual(await count(), before);
  assert.equal((await get(`/i/${CODE}`, { method: 'HEAD' })).body, '');
  assert.equal((await get(`/i/${CODE}`, { method: 'POST' })).status, 405);
  for (const url of ['/i', '/i/', '/i/nope', '/i/abcDEF234568', '/i/%3Cscript%3E', "/i/'--", '/i/%', `/i/${'x'.repeat(500)}`]) {
    const r = await get(url);
    assert.equal(r.status, 404, url);
    assert.match(r.body, /This invite no longer works/, url);
  }
  assert.equal((await get('/i/a/b')).status, 404);
  const links = await get('/.well-known/assetlinks.json');
  assert.equal(links.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(links.body)[0].target, { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: APP_KEYS });
  assert.equal(JSON.parse(links.body)[1].target.package_name, 'nl.mycreativity.teamtanky', 'the app from before the new name (#475)');
  let last;
  for (let i = 0; i <= PAGE_LIMIT.burst + 20 && last?.status !== 429; i++) last = await get('/i/nope');
  assert.equal(last.status, 429);
});

test('a store that fails gives "try again", not "no longer works"', async () => {
  const handle = createInvitePage({ inviteFrom: () => Promise.reject(new Error('gone')), addressOf: () => 'a', now: () => 0 });
  const out = await new Promise((resolve) => { let status; handle({ url: `/i/${CODE}`, method: 'GET', headers: {} }, { writeHead(s) { status = s; }, end(body) { resolve([status, body]); } }); });
  assert.deepEqual(out, [503, 'Try again in a moment.\n']);
});
