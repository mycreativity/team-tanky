import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { RULES, MONEY_SCALE } from '../src/sim/rules.js';
import { snapshot, numberPaths, applyDiff, resetRules, diffOf, loadDiff, saveDiff, publishBody, OVERRIDES_KEY } from '../src/admin/overrides.js';

const fresh = () => { const defaults = snapshot(RULES); return { rules: snapshot(RULES), defaults }; };

test('applyDiff merges known numbers, also nested', () => {
  const { rules, defaults } = fresh();
  assert.equal(applyDiff(rules, defaults, { light: { hp: 150 }, treeCover: 0.5, duelStart: { heavy: 2 } }), 3);
  assert.equal(rules.light.hp, 150);
  assert.equal(rules.heavy.hp, defaults.heavy.hp);
  assert.equal(rules.duelStart.heavy, 2);
});

test('applyDiff ignores unknown paths, non-numbers, non-finite and negative-for-positive', () => {
  const { rules, defaults } = fresh();
  const bad = { nope: 1, light: { hp: '9', nope: 2, damage: -5, range: NaN, reload: Infinity }, cost: 'x', startMoney: -5 };
  assert.equal(applyDiff(rules, defaults, bad), 0); // startMoney may not go negative either
  assert.deepEqual(diffOf(rules, defaults), {});
  assert.equal(applyDiff(rules, defaults, 'junk'), 0);
  assert.equal(applyDiff(rules, defaults, null), 0);
  assert.equal(Object.hasOwn(rules, 'nope'), false);
});

test('diffOf lists only changed numbers; resetRules restores defaults and leaves the snapshot alone', () => {
  const { rules, defaults } = fresh();
  assert.deepEqual(diffOf(rules, defaults), {});
  applyDiff(rules, defaults, { light: { hp: 150 }, cost: { heavy: 200 } });
  assert.deepEqual(diffOf(rules, defaults), { light: { hp: 150 }, cost: { heavy: 200 } });
  resetRules(rules, defaults);
  assert.deepEqual(rules, defaults);
  assert.equal(defaults.light.hp, RULES.light.hp);
  assert.ok(numberPaths(defaults).length > 20);
});

test('stored diff: a bad value is ignored, empty diff clears it', () => {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  assert.deepEqual(loadDiff(storage), {});
  m.set(OVERRIDES_KEY, '{not json');
  assert.deepEqual(loadDiff(storage), {});
  m.set(OVERRIDES_KEY, '[1]');
  assert.deepEqual(loadDiff(storage), {});
  saveDiff(storage, { light: { hp: 150 } });
  assert.deepEqual(loadDiff(storage), { light: { hp: 150 } });
  saveDiff(storage, {});
  assert.equal(m.has(OVERRIDES_KEY), false);
  assert.deepEqual(loadDiff(null), {});
});

test('the server does not read the overrides helper', () => {
  const importers = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); } else if (e.name.endsWith('.js') && /(?:\bfrom|\bimport\s*\(?)\s*['"][^'"]*(?:\/admin\/|overrides\.js)/.test(readFileSync(p, 'utf8').replace(/\/\/.*$/gm, ''))) importers.push(p);
    }
  };
  walk(new URL('../server', import.meta.url).pathname);
  walk(new URL('../src/sim', import.meta.url).pathname);
  assert.deepEqual(importers, []);
});

test('issue #32: a local override saved on the old money scale loads x1000 (its income dropped); a new one is stored with its scale', () => {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  m.set(OVERRIDES_KEY, JSON.stringify({ cost: { heavy: 200 }, income: 3, light: { hp: 150 } })); // a bare diff: the old scale
  assert.deepEqual(loadDiff(storage), { cost: { heavy: 200000 }, light: { hp: 150 } }, 'D2: an old income override is dropped, the default applies');
  saveDiff(storage, { cost: { heavy: 200000 } });
  assert.deepEqual(JSON.parse(m.get(OVERRIDES_KEY)), { moneyScale: MONEY_SCALE, diff: { cost: { heavy: 200000 } } });
  assert.deepEqual(loadDiff(storage), { cost: { heavy: 200000 } }); // not scaled twice
});

test('issue #32 R1: every publish of the admin page (Publish, Revert to this, Revert to defaults) sends the money scale', () => {
  assert.deepEqual(JSON.parse(publishBody({ cost: { light: 120000 } }, 'n')), { diff: { cost: { light: 120000 } }, note: 'n', moneyScale: MONEY_SCALE });
  assert.deepEqual(JSON.parse(publishBody({}, 'Revert to defaults')), { diff: {}, note: 'Revert to defaults', moneyScale: MONEY_SCALE });
  // The three buttons share one publish(), and that is the page's only POST: its body is publishBody.
  const src = readFileSync(new URL('../src/admin/admin_page.js', import.meta.url), 'utf8');
  assert.equal((src.match(/method: 'POST'/g) ?? []).length, 1);
  assert.match(src, /method: 'POST'[^\n]*body: publishBody\(diff, text\)/);
  assert.match(src, /\$\('rev0'\)\.onclick = \(\) => publish\(/);
  assert.match(src, /'Revert to this'[\s\S]*?publish\(o\.diff/);
  assert.match(src, /\$\('pub'\)\.onclick[\s\S]*?publish\(local\(\)/);
});
