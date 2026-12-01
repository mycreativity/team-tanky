import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { mulberry32, fbm, parseSeedParam, DEFAULT_SEED } from '../src/sim/rng.js';

test('same seed gives the same sequence', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

test('fbm stays between 0 and 1 and is smooth', () => {
  for (let i = 0; i < 500; i++) {
    const v = fbm(3, i * 0.37, i * 0.11);
    assert.ok(v >= 0 && v <= 1);
    assert.ok(Math.abs(v - fbm(3, i * 0.37 + 0.01, i * 0.11)) < 0.05);
  }
});

test('seed from the address bar is always valid', () => {
  assert.equal(parseSeedParam(null), DEFAULT_SEED);
  assert.equal(parseSeedParam(''), DEFAULT_SEED);
  assert.equal(parseSeedParam('123'), 123);
  for (const s of ['abc', '-5', '1e99', '4294967296', ' 12 ', '🙂']) {
    const v = parseSeedParam(s);
    assert.ok(Number.isInteger(v) && v >= 0 && v <= 0xffffffff);
    assert.equal(v, parseSeedParam(s));
  }
  assert.notEqual(parseSeedParam('abc'), parseSeedParam('abd'));
});

test('seed text with surrounding whitespace is stable', () => {
  // Whitespace is not trimmed: ' 12 ' is "any other text" and gets a stable hash.
  assert.equal(parseSeedParam(' 12 '), parseSeedParam(' 12 '));
  assert.equal(parseSeedParam('\t12\n'), parseSeedParam('\t12\n'));
});

test('no Math.random() or Date.now() in src/sim or src/world', () => {
  const files = [];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.js')) files.push(p);
    }
  };
  walk('src/sim');
  walk('src/world');
  assert.ok(files.length > 0);
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    assert.ok(!text.includes('Math.random('), `${f} uses Math.random(`);
    assert.ok(!text.includes('Date.now('), `${f} uses Date.now(`);
  }
});
