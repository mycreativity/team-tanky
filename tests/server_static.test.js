// serveStatic on the real repository files, through a real HTTP server. Requests go through
// http.request with the raw path, so paths like /../ reach the server as written (fetch and
// URL would normalise them first and the traversal checks would pass without being tried).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '../server/static.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let server, port;

before(async () => {
  server = http.createServer((req, res) => { serveStatic(req, res, ROOT); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(() => new Promise((resolve) => server.close(resolve)));

/** GET (or `method`) the raw `rawPath`; resolves {status, headers, body: Buffer}. */
function get(rawPath, headers = {}, method = 'GET') {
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

const disk = (rel) => fs.readFileSync(path.join(ROOT, rel));

// a sound the manifest ships (its files change with the owner's picks, tools/audio/sounds.mjs)
const SHIPPED_SOUND = JSON.parse(fs.readFileSync(new URL('../assets/audio/manifest.json', import.meta.url), 'utf8')).sounds[0].files[0];

test('MIME types for .js, .json, .glb, .u16, .m4a', async () => {
  const cases = [
    ['/src/sim/match.js', 'text/javascript'],
    ['/levels/island_01/level.json', 'application/json'],
    ['/assets/models/tuft_c.glb', 'model/gltf-binary'],
    ['/levels/island_01/height.u16', 'application/octet-stream'],
    ['/style.css', 'text/css'],
    ['/levels/island_01/bake.png', 'image/png'],
    [`/assets/audio/${SHIPPED_SOUND}`, 'audio/mp4'],
    ['/assets/audio/manifest.json', 'application/json'],
    ['/assets/fonts/Chivo-VF.woff2', 'font/woff2'], // the interface's fonts (polish 11)
    ['/assets/ui/host.svg', 'image/svg+xml'],
    ['/', 'text/html'],
    ['/index.html', 'text/html'],
    ['/assets/manifest.webmanifest', 'application/manifest+json'],
    ['/assets/icons/icon-192.png', 'image/png'],
  ];
  for (const [p, type] of cases) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers['content-type'].split(';')[0], type, p);
  }
  // The body is the file, byte for byte (no Accept-Encoding: never compressed).
  const r = await get('/levels/island_01/height.u16');
  assert.equal(r.headers['content-encoding'], undefined);
  assert.ok(r.body.equals(disk('levels/island_01/height.u16')));
  assert.equal(Number(r.headers['content-length']), r.body.length);
  const jpg = fs.readdirSync(path.join(ROOT, 'assets/textures')).find((f) => f.endsWith('.jpg'));
  if (jpg) assert.equal((await get(`/assets/textures/${jpg}`)).headers['content-type'], 'image/jpeg');
});

test('gzip when accepted', async () => {
  for (const p of ['/src/sim/match.js', '/levels/island_01/level.json', '/levels/island_01/height.u16', '/assets/models/rock_tor_c.glb', '/style.css']) {
    const r = await get(p, { 'accept-encoding': 'gzip, deflate, br' });
    assert.equal(r.status, 200, p);
    assert.equal(r.headers['content-encoding'], 'gzip', p);
    assert.match(r.headers.vary, /accept-encoding/i, p);
    assert.ok(zlib.gunzipSync(r.body).equals(disk(p.slice(1))), `${p} unzips to the file`);
    assert.equal(Number(r.headers['content-length']), r.body.length, p);
    // The second time comes from the cache and is the same.
    const again = await get(p, { 'accept-encoding': 'gzip' });
    assert.ok(again.body.equals(r.body), `${p} cached`);
    // gzip and the plain file have different ETags (a strong ETag names one byte sequence).
    const plain = await get(p);
    assert.notEqual(plain.headers.etag, r.headers.etag, p);
  }
  // Not for PNG (already compressed), nor when the client refuses gzip.
  assert.equal((await get('/levels/island_01/bake.png', { 'accept-encoding': 'gzip' })).headers['content-encoding'], undefined);
  assert.equal((await get('/src/sim/match.js', { 'accept-encoding': 'gzip;q=0' })).headers['content-encoding'], undefined);
  assert.equal((await get('/src/sim/match.js', { 'accept-encoding': 'identity' })).headers['content-encoding'], undefined);
});

test('304 on matching ETag', async () => {
  const first = await get('/src/sim/match.js');
  const etag = first.headers.etag;
  assert.match(etag, /^"[^"]+"$/, 'a strong ETag');
  const again = await get('/src/sim/match.js', { 'if-none-match': etag });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);
  assert.equal(again.headers.etag, etag);
  assert.equal(again.headers['cache-control'], 'no-cache');
  // A list with the tag in it, and the gzip variant's own tag.
  assert.equal((await get('/src/sim/match.js', { 'if-none-match': `"nope", ${etag}` })).status, 304);
  const gz = await get('/src/sim/match.js', { 'accept-encoding': 'gzip' });
  assert.equal((await get('/src/sim/match.js', { 'accept-encoding': 'gzip', 'if-none-match': gz.headers.etag })).status, 304);
  // Another tag: the whole file again.
  const other = await get('/src/sim/match.js', { 'if-none-match': '"something-else"' });
  assert.equal(other.status, 200);
  assert.ok(other.body.equals(disk('src/sim/match.js')));
  // The tag depends on the content, not on when the file was written (a fresh clone on every deploy).
  assert.equal((await get('/src/sim/match.js')).headers.etag, etag);
  // HEAD: the headers without the body.
  const head = await get('/src/sim/match.js', {}, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);
  assert.equal(head.headers.etag, etag);
});

test('no-cache header', async () => {
  for (const p of ['/', '/src/main.js', '/levels/island_01/level.json', '/assets/models/tuft_c.glb', '/nothing-here.js']) {
    const r = await get(p);
    if (r.status === 200) assert.equal(r.headers['cache-control'], 'no-cache', p);
  }
  assert.equal((await get('/src/main.js')).headers['cache-control'], 'no-cache');
});

test('traversal and server/ paths give 404', async () => {
  const refused = [
    '/server/main.js', '/server/static.js', '/tests/protocol.test.js', '/package.json', '/package-lock.json',
    '/Dockerfile', '/README.md', '/node_modules/ws/package.json', '/.git/config', '/.gitignore', '/.dockerignore',
    '/../package.json', '/src/../server/main.js', '/src/../../etc/passwd', '/%2e%2e/package.json',
    '/src/%2e%2e/server/main.js', '/src/..%2fserver/main.js', '/src/..%2f..%2fetc%2fpasswd', '/src%2f..%2fserver%2fmain.js',
    '/levels/../server/main.js', '/levels/island_01/.hidden', '/src/.%2e/server/main.js', '/src/%00main.js',
    '/src', '/src/', '/levels/island_01', '/src/sim', '/nothing-here.js', '/%E0%A4%A', '//etc/passwd',
    '/src/sim\\..\\..\\server\\main.js',
  ];
  for (const p of refused) {
    const r = await get(p);
    assert.equal(r.status, 404, p);
    assert.ok(!r.body.includes('createServer'), `${p} leaks no server code`);
  }
  // Other methods are not served.
  assert.equal((await get('/index.html', {}, 'POST')).status, 405);
  // A query string is ignored.
  assert.equal((await get('/src/sim/match.js?v=3')).status, 200);
});

test('src/sim/bot.js is served (the ?admin test match loads it)', async () => {
  const { allowedPath } = await import('../server/static.js');
  assert.deepEqual(allowedPath('/src/sim/bot.js'), ['src', 'sim', 'bot.js']);
  assert.deepEqual(allowedPath('/src/sim/match.js'), ['src', 'sim', 'match.js']);
});

test('/admin serves the app (index.html), /admin/ redirects to it, nothing else under /admin is a file', async () => {
  const page = await get('/admin');
  assert.equal(page.status, 200);
  assert.ok(page.body.equals(disk('index.html')));
  const slash = await get('/admin/?x=1');
  assert.deepEqual([slash.status, slash.headers.location], [301, '/admin?x=1']);
  for (const p of ['/admin/x', '/admin/api/rules', '/admin.html', '/admin/index.html']) assert.equal((await get(p)).status, 404, p);
});

test('ai/: only the bot\'s model and schema are served (story 12), not the training or Unity sources', async () => {
  const { allowedPath } = await import('../server/static.js');
  assert.deepEqual(allowedPath('/ai/rts_bot.onnx?v=abc'), ['ai', 'rts_bot.onnx']);
  assert.deepEqual(allowedPath('/ai/ai_schema.json'), ['ai', 'ai_schema.json']);
  for (const p of ['/ai/train_and_export.py', '/ai/requirements.txt', '/ai/unity/UnityBotController.cs', '/ai/web/aiWorker.js', '/ai/']) assert.equal(allowedPath(p), null, p);
});

test('the Android app download (#119): APK type, attachment, never gzipped, ETag; app.json beside it', async () => {
  const apk = await get('/downloads/wolfram-valley.apk', { 'Accept-Encoding': 'gzip' });
  assert.equal(apk.status, 200);
  assert.equal(apk.headers['content-type'], 'application/vnd.android.package-archive');
  assert.equal(apk.headers['content-disposition'], 'attachment; filename="wolfram-valley.apk"');
  assert.equal(apk.headers['content-encoding'], undefined);
  assert.equal(apk.headers['content-length'], String(fs.statSync(path.join(ROOT, 'downloads/wolfram-valley.apk')).size));
  assert.equal(apk.body.subarray(0, 2).toString('latin1'), 'PK'); // a zip
  // above 8 MB the tag is weak and built from size and mtime: the 43 MB file is never read whole into memory
  const st = fs.statSync(path.join(ROOT, 'downloads/wolfram-valley.apk'));
  assert.equal(apk.headers.etag, `W/"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`);
  const again = await get('/downloads/wolfram-valley.apk', { 'If-None-Match': apk.headers.etag });
  assert.equal(again.status, 304);
  const head = await get('/downloads/wolfram-valley.apk', {}, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers['content-disposition'], 'attachment; filename="wolfram-valley.apk"');

  const info = await get('/downloads/app.json');
  assert.equal(info.status, 200);
  assert.equal(info.headers['content-type'], 'application/json');
  assert.equal(info.headers['content-disposition'], undefined);
  const meta = JSON.parse(info.body);
  assert.equal(meta.bytes, apk.body.length);
  assert.equal(typeof meta.versionName, 'string');
  assert.equal((await get('/downloads/')).status, 404);
  assert.equal((await get('/downloads/other.apk')).status, 404);
});
