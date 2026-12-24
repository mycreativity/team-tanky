// The journey's files (#267): tokens only, the images' total size, and nothing of it in the old page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const files = walk('src/journey');
const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

test('colours and fonts of the journey come from tokens', () => {
  const tokens = bare(read('src/journey/journey.css'));
  const at = tokens.indexOf(':root {'), end = tokens.indexOf('\n}', at);
  const known = new Set([...(bare(read('style.css')) + tokens.slice(at, end)).matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  for (const f of files.filter((n) => n.endsWith('.css'))) {
    const css = f.endsWith('/journey.css') ? tokens.slice(0, at) + tokens.slice(end) : bare(read(f));
    const bodies = (css.match(/\{[^{}]*\}/g) ?? []).join('\n');
    assert.deepEqual(bodies.match(/#[0-9a-f]{3,8}\b/gi) ?? [], [], `${f}: a hex colour`);
    assert.deepEqual(css.match(/\b(rgb|hsl)a?\(\s*\d[^)]*\)/g) ?? [], [], `${f}: an rgb() or hsl() with literal channels`);
    for (const m of css.matchAll(/font-family:\s*([^;}]+)/g)) assert.match(m[1], /^var\(--font-[a-z]+\)$/, `${f}: ${m[0]}`);
    const own = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)(,)?/g)) assert.ok(m[2] || known.has(m[1]) || own.has(m[1]), `${f}: no token ${m[1]}`);
    for (const m of css.matchAll(/url\("([^"]+)"\)/g)) assert.ok(fs.existsSync(path.join(root, path.dirname(f), m[1])), `${f}: no file ${m[1]}`);
  }
});

test('no rule gives a custom property twice: the second would win everywhere (#428)', () => {
  for (const f of ['style.css', ...files.filter((n) => n.endsWith('.css'))]) {
    for (const [, body] of bare(read(f)).matchAll(/\{([^{}]*)\}/g)) {
      const names = [...body.matchAll(/(?:^|;)\s*(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]);
      assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], f);
    }
  }
});

test('an iPhone does not make the text bigger by itself', () => {
  const page = bare(read('style.css')).match(/html,\s*body\s*\{([^}]*)\}/)[1];
  assert.match(page, /-webkit-text-size-adjust:\s*100%/);
  assert.match(page, /[^-]text-size-adjust:\s*100%/);
  // `none` or another size on one screen would switch it on again, or stop a reader's own zoom
  for (const f of ['style.css', ...walk('src').filter((n) => n.endsWith('.css'))]) for (const m of bare(read(f)).matchAll(/text-size-adjust:\s*([^;}]+)/g)) assert.equal(m[1].trim(), '100%', f);
});

// 4 MB until #453 and #472: the wide camos of J07 (#456), the rank road's small pictures (0.8 MB) and the 41 looks of #472. A screen loads only what is near the view.
// 5.8 MB until #484: the 18 figures of the growing rank figure with their heads and the fire (1.3 MB; a page fetches the one or two it shows), beside the small pictures of the looks (#486, 0.3 MB).
test('the images are at most 7.2 MB together', () => {
  const total = walk('assets/ui/journey').reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
  assert.ok(total <= 7.2e6, `${(total / 1e6).toFixed(2)} MB`);
});

test('the old page names the journey only behind the switch', () => {
  const html = read('index.html');
  assert.match(html, /const JOURNEY_DEFAULT = (true|false);/);
  assert.deepEqual(html.match(/(href|src)="[^"]*journey[^"]*"/g) ?? [], [], 'a preload or a tag');
  assert.deepEqual(html.match(/import\('\.\/src\/journey[^']*'\)/g), ["import('./src/journey/app.js')"]);
  for (const f of walk('src').filter((n) => n.endsWith('.js') && !n.startsWith('src/journey/'))) {
    const from = [...read(f).matchAll(/^\s*(?:import|export)[^'"\n]*['"]([^'"]*journey\/[^'"]*)['"]/gm)].map((m) => m[1]).filter((p) => !p.includes('/data/'));
    if (f !== 'src/net/journey_protocol.js') assert.deepEqual(from, [], `${f} imports it`);
  }
});

test('an older Chrome (126) does not put the words at the top of a button: its own align-items is taken away, with no weight (#494)', () => {
  assert.match(bare(read('style.css')), /(^|\})\s*:where\(button\) \{ align-items: normal; \}/m);
});
