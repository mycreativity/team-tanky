import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { families, filterSounds, fmtTime } from '../src/admin/sounds_page.js';

const dir = new URL('../assets/audio/', import.meta.url);
const cat = JSON.parse(fs.readFileSync(new URL('catalogue.json', dir), 'utf8')).sounds;
const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', dir), 'utf8')).sounds;

test('the catalogue lists every .m4a on disk once, with a unique id and a length', () => {
  const disk = fs.readdirSync(dir).filter((f) => f.endsWith('.m4a')).sort();
  assert.deepEqual(cat.map((s) => s.file).sort(), disk);
  assert.equal(new Set(cat.map((s) => s.id)).size, cat.length);
  for (const s of cat) assert.ok(s.name && s.group && s.duration > 0, s.id);
});

test('used is true exactly for the files the manifest loads', () => {
  const loaded = new Set(manifest.flatMap((m) => m.files));
  assert.deepEqual(cat.filter((s) => s.used).map((s) => s.file).sort(), [...loaded].sort());
  for (const s of cat.filter((x) => x.used)) assert.ok(s.usedBy.length, `${s.id} says where it is used`);
});

test('unit names, not kinds, are in the readable names', () => {
  assert.match(cat.find((s) => s.id === 'shot.heavy.b1').name, /Bison/);
  assert.match(cat.find((s) => s.id === 'shot.light.b1').name, /Jackal/);
});

test('filterSounds: every word must match; mode splits used from spare', () => {
  assert.deepEqual(filterSounds(cat, 'shot jackal').map((s) => s.id), ['shot.light.b1', 'shot.light.b2', 'shot.light.b3']);
  assert.ok(filterSounds(cat, '', 'unused').every((s) => !s.used));
  assert.ok(filterSounds(cat, '', 'used').every((s) => s.used));
  assert.equal(filterSounds(cat, 'zzzz').length, 0);
});

test('fmtTime', () => { assert.equal(fmtTime(65.4), '1:05'); assert.equal(fmtTime(NaN), '-:--'); });

test('the variants of a sound are one row in /admin, and no sound is lost', () => {
  const rows = families(cat);
  assert.equal(rows.reduce((n, r) => n + r.list.length, 0), cat.length);
  assert.deepEqual(rows.find((r) => r.list.some((s) => s.id === 'shot.light.b1')).list.map((s) => s.id), ['shot.light.b1', 'shot.light.b2', 'shot.light.b3']);
});
