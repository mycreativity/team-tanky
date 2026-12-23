// Polish task 12: the app identity. The manifest, the icons and the links in index.html fit
// together, and the server serves them with the right content types.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '../server/static.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel));
const manifest = JSON.parse(read('assets/manifest.webmanifest'));
const html = read('index.html').toString('utf8');

let server, port;
before(async () => {
  server = http.createServer((req, res) => { serveStatic(req, res, ROOT); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(() => new Promise((resolve) => server.close(resolve)));
const get = (p) => fetch(`http://127.0.0.1:${port}${p}`);

/** Width and height from a PNG's IHDR chunk. */
function pngSize(buf) {
  assert.equal(buf.subarray(1, 4).toString(), 'PNG');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test('the manifest names the game and opens it as a landscape app', () => {
  assert.equal(manifest.name, 'Wolfram Valley');
  assert.equal(manifest.short_name, 'Wolfram Valley');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'fullscreen');
  assert.equal(manifest.orientation, 'landscape');
  assert.equal(manifest.theme_color, '#101112'); // --glass-solid in wiki Art-Brand
  assert.equal(manifest.background_color, '#101112');
});

test('every manifest icon exists at its declared size and type; 192, 512 and a maskable one are there', () => {
  const have = new Set();
  for (const icon of manifest.icons) {
    const file = path.join(ROOT, 'assets', icon.src);
    assert.ok(fs.existsSync(file), icon.src);
    if (icon.type === 'image/png') {
      const [w, h] = pngSize(fs.readFileSync(file));
      assert.equal(`${w}x${h}`, icon.sizes, icon.src);
    } else assert.fail(`${icon.src}: only PNG icons are listed (the SVG has a blur filter some installers ignore)`);
    have.add(`${icon.sizes} ${icon.purpose}`);
  }
  for (const k of ['192x192 any', '512x512 any', '512x512 maskable']) assert.ok(have.has(k), k);
});

test('the other icons have their sizes: favicon 32, apple-touch-icon 180 (opaque)', () => {
  assert.deepEqual(pngSize(read('assets/icons/favicon-32.png')), [32, 32]);
  const apple = read('assets/icons/apple-touch-icon.png');
  assert.deepEqual(pngSize(apple), [180, 180]);
  assert.equal(apple[25], 2, 'colour type 2 (RGB, no alpha): the background is opaque'); // IHDR colour type
});

test('index.html links the icons and the manifest and carries the brand name', () => {
  assert.match(html, /<title>Wolfram Valley<\/title>/);
  assert.match(html, /apple-mobile-web-app-title" content="Wolfram Valley"/);
  assert.match(html, /<meta name="theme-color" content="#101112"/);
  assert.match(html, /<meta name="description" content="[^"]{20,}"/);
  assert.match(html, /rel="manifest" href="\.\/assets\/manifest\.webmanifest"/);
  assert.match(html, /rel="apple-touch-icon" href="\.\/assets\/icons\/apple-touch-icon\.png"/);
  assert.match(html, /rel="icon" href="\.\/assets\/icons\/icon\.svg" type="image\/svg\+xml"/);
  assert.match(html, /rel="icon" href="\.\/assets\/icons\/favicon-32\.png" type="image\/png" sizes="32x32"/);
  for (const [, href] of html.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="\.\/([^"]+)"/g)) assert.ok(fs.existsSync(path.join(ROOT, href)), href);
});

test('the server serves the manifest and the icons with the right content types', async () => {
  const cases = [
    ['/assets/manifest.webmanifest', 'application/manifest+json'],
    ['/assets/icons/icon.svg', 'image/svg+xml'],
    ['/assets/icons/favicon-32.png', 'image/png'],
    ['/assets/icons/apple-touch-icon.png', 'image/png'],
    ['/assets/icons/icon-192.png', 'image/png'],
    ['/assets/icons/icon-512.png', 'image/png'],
    ['/assets/icons/icon-maskable-512.png', 'image/png'],
  ];
  for (const [p, type] of cases) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers.get('content-type'), type, p);
  }
  assert.deepEqual(await (await get('/assets/manifest.webmanifest')).json(), manifest);
});

test('#477: what a device kept under the old name moves once; what it already has under the new name wins', () => {
  const code = /<script>\n([\s\S]*?)<\/script>/.exec(html)[1];
  const page = (kept) => { // Object.keys of a real Storage gives its keys
    const s = Object.create({ getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }, setItem(k, v) { this[k] = String(v); } });
    return Object.assign(s, kept);
  };
  const s = page({ 'tanky.token': 'secret', 'tanky.settings': '{"sound":0.2}', 'wolfram.settings': '{"sound":1}', other: 'x' });
  vm.runInNewContext(code, { localStorage: s });
  assert.equal(s['wolfram.token'], 'secret');
  assert.equal(s['wolfram.settings'], '{"sound":1}');
  assert.equal(s['tanky.token'], 'secret', 'the old one stays');
  delete s['wolfram.token']; // signed out
  vm.runInNewContext(code, { localStorage: s });
  assert.equal(s['wolfram.token'], undefined, 'it does not come back');
  assert.doesNotThrow(() => vm.runInNewContext(code, {}), 'no storage');
});
