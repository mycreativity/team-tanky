import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/sim/rules.js';
import { numberPaths } from '../src/sim/rules_diff.js';
import { EXPLAIN, groupOf } from '../src/admin/groups.js';

const paths = numberPaths(RULES).map(([p]) => p.join('.'));

test('every RULES number has an explanation of a sentence or two', () => {
  for (const p of paths) {
    const t = EXPLAIN[p];
    assert.ok(typeof t === 'string' && t.length >= 30 && t.length <= 260, `${p}: explanation missing or of odd length`);
  }
});

test('no explanation is left for a number that is gone', () => {
  assert.deepEqual(Object.keys(EXPLAIN).filter((k) => !paths.includes(k)), []);
});

test('every number belongs to a named group', () => {
  for (const p of paths) assert.notEqual(groupOf(p.split('.')[0]), 'Other', p);
});

test('the admin page undoes style.css overscroll-behavior: none, which stopped the mouse wheel', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../src/admin/admin_page.js', import.meta.url), 'utf8'), /document\.body\.style\.cssText = 'overscroll-behavior:auto/);
});
