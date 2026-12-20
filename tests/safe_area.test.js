// The interface uses the whole screen (#323): one place decides the unsafe edges, the --safe-* tokens of style.css, and they are 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('..', import.meta.url);
test('no rule keeps room for rounded corners by itself', () => {
  const sheets = ['style.css', ...readdirSync(new URL('src', root), { recursive: true }).filter((f) => f.endsWith('.css')).map((f) => `src/${f}`)];
  assert.ok(sheets.length > 10);
  for (const f of sheets) assert.doesNotMatch(readFileSync(new URL(f, root), 'utf8'), /env\(safe-area/, f);
  const css = readFileSync(new URL('style.css', root), 'utf8');
  for (const side of 'tlrb') assert.match(css, new RegExp(`--safe-${side}: 0px;`));
});
