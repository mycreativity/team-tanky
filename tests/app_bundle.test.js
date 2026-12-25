// The live-update manifest the Android app downloads (server/app_bundle.js): which files the
// bundle holds, a stable bundleId, and the /app/* routes, through a real server.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { listBundleFiles, buildManifest, APP_MIN_SHELL, MANIFEST_FILE } from '../server/app_bundle.js';
import { startServer } from '../server/main.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** A small repository in a temp dir: bundle files, and files that must stay out of it. */
function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'app-bundle-'));
  const files = {
    'index.html': '<html></html>', 'style.css': 'body{}', 'version.txt': 'abc',
    'src/main.js': 'export {};', 'src/.hidden.js': 'x', 'vendor/three.js': 'three', 'assets/a.png': 'png',
    'levels/valley_05/level.json': '{}', 'levels/valley_04/level.json': '{}', 'levels/valley_03/level.json': '{}', 'levels/valley_02/level.json': '{}', 'levels/valley_01/level.json': '{}', 'levels/island_04/level.json': '{}', 'levels/island_03/level.json': '{}', 'levels/island_01/level.json': '{}', 'ai/rts_bot.onnx': 'onnx', 'server/main.js': 'srv',
  };
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

test('listBundleFiles: the browser files with the levels of the game (valley_04, valley_05), sorted, without version.txt, ai/, the levels that left, or dotfiles', async () => {
  const root = makeRoot();
  const list = await listBundleFiles(root);
  assert.deepEqual(list, ['assets/a.png', 'index.html', 'levels/valley_04/level.json', 'levels/valley_05/level.json', 'src/main.js', 'style.css', 'vendor/three.js']);
  const real = await listBundleFiles(ROOT);
  for (const f of ['index.html', 'style.css', 'src/main.js', 'levels/valley_04/level.json', 'assets/levels/valley_04.jpg', 'levels/valley_05/ground_far_1.tktx', 'assets/levels/valley_05_map.jpg']) assert.ok(real.includes(f), f);
  for (const f of ['src/platform/app.js', 'src/platform/live_update.js', 'src/platform/update_notice.js']) assert.ok(real.includes(f), `the app's live update ships in the bundle: ${f}`);
  assert.ok(!real.includes('version.txt'));
  assert.ok(!real.some((f) => f.startsWith('levels/island_0') || /^levels\/valley_0[123]\//.test(f) || f.startsWith('ai/') || f.split('/').some((p) => p.startsWith('.'))));
});

test('buildManifest: checksums are sha256 of the files; bundleId is stable and follows the content', async () => {
  const root = makeRoot();
  const a = await buildManifest(root);
  const b = await buildManifest(root);
  assert.equal(a.bundleId, b.bundleId);
  assert.match(a.bundleId, /^[0-9a-f]{16}$/);
  assert.equal(a.text, JSON.stringify(a.items));
  assert.equal(a.bundleId, sha256(a.text).slice(0, 16));
  const index = a.items.find((i) => i.href === 'index.html');
  assert.deepEqual(index, { href: 'index.html', checksum: sha256('<html></html>'), sizeInBytes: 13 });
  fs.writeFileSync(path.join(root, 'style.css'), 'body{!}');
  assert.notEqual((await buildManifest(root)).bundleId, a.bundleId);
  fs.writeFileSync(path.join(root, 'version.txt'), 'changed'); // not in the bundle
  fs.writeFileSync(path.join(root, 'style.css'), 'body{}');
  assert.equal((await buildManifest(root)).bundleId, a.bundleId);
});

let server, port;
before(async () => {
  const level = await loadLevelFromDisk(ROOT, 'valley_01');
  server = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, level, levelName: 'valley_01', seed: 1, log: () => {} });
  port = server.port;
});
after(() => server.close());

function request(rawPath, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('/app/latest.json: bundleId, protocol, minShell and the files url, open to any origin', async () => {
  const r = await request('/app/latest.json', { headers: { Host: 'wolfram.example', 'X-Forwarded-Proto': 'https' } });
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /^application\/json/);
  assert.equal(r.headers['access-control-allow-origin'], '*');
  assert.equal(r.headers['cache-control'], 'no-cache');
  const j = JSON.parse(r.body);
  assert.match(j.bundleId, /^[0-9a-f]{16}$/);
  assert.equal(j.protocol, PROTOCOL_VERSION);
  assert.equal(j.minShell, APP_MIN_SHELL);
  assert.equal(j.url, 'https://wolfram.example/app/files');
  const plain = JSON.parse((await request('/app/latest.json', { headers: { Host: 'h:1' } })).body);
  assert.equal(plain.url, 'http://h:1/app/files');
});

test('/app/files: a bundle file with its X-Checksum, the manifest itself, and 404 for anything else', async () => {
  const r = await request('/app/files?href=index.html');
  assert.equal(r.status, 200);
  assert.equal(r.headers['access-control-allow-origin'], '*');
  assert.deepEqual(r.body, fs.readFileSync(path.join(ROOT, 'index.html')));
  assert.equal(r.headers['x-checksum'], sha256(r.body));
  const nested = await request(`/app/files?href=${encodeURIComponent('levels/valley_04/level.json')}`);
  assert.equal(nested.status, 200);
  assert.equal(nested.headers['x-checksum'], sha256(fs.readFileSync(path.join(ROOT, 'levels/valley_04/level.json'))));

  const m = await request(`/app/files?href=${MANIFEST_FILE}`);
  assert.equal(m.status, 200);
  assert.equal(m.headers['x-checksum'], sha256(m.body));
  const items = JSON.parse(m.body);
  const latest = JSON.parse((await request('/app/latest.json')).body);
  assert.equal(sha256(m.body).length, 64);
  assert.equal(latest.bundleId, sha256(m.body.toString()).slice(0, 16));
  assert.ok(items.some((i) => i.href === 'index.html'));

  for (const href of ['../server/main.js', 'version.txt', 'levels/island_01/level.json', 'levels/island_03/level.json', 'levels/valley_01/level.json', 'nope.js', '']) {
    assert.equal((await request(`/app/files?href=${encodeURIComponent(href)}`)).status, 404, href);
  }
  assert.equal((await request('/app/files')).status, 404);
  assert.equal((await request('/app/other')).status, 404);
});

test('/app/*: other methods answer 405', async () => {
  const r = await request('/app/latest.json', { method: 'POST' });
  assert.equal(r.status, 405);
  assert.equal(r.headers['access-control-allow-origin'], '*');
});

test('the browser paths are unchanged', async () => {
  const idx = await request('/');
  assert.equal(idx.status, 200);
  assert.match(idx.headers['content-type'], /^text\/html/);
  assert.equal((await request('/src/main.js')).status, 200);
  assert.equal((await request('/application.js')).status, 404);
});

test('/app/files: a download the client aborts closes the file', async () => {
  const big = (await buildManifest(ROOT)).items.find((i) => i.sizeInBytes > 1 << 20);
  assert.ok(big, 'a bundle file over 1 MB');
  const opened = [];
  const real = fs.createReadStream;
  fs.createReadStream = (...args) => { const s = real(...args); opened.push(s); return s; };
  try {
    await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: `/app/files?href=${encodeURIComponent(big.href)}` }, (res) => {
        res.once('data', () => { req.destroy(); resolve(); });
      });
      req.on('error', () => {});
      req.on('close', resolve);
      req.end();
    });
    for (let i = 0; i < 100 && !opened.every((s) => s.destroyed); i++) await new Promise((r) => setTimeout(r, 20));
  } finally {
    fs.createReadStream = real;
  }
  assert.equal(opened.length, 1);
  assert.ok(opened[0].destroyed, 'the read stream was closed');
  assert.equal((await request('/app/latest.json')).status, 200);
});
