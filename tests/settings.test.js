import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSettings, SETTING_DEFAULTS, SETTINGS_KEY, QUALITY_CHOICES, qualityPressed } from '../src/ui/settings.js';

const memory = (initial) => {
  const data = new Map(initial ? [[SETTINGS_KEY, initial]] : []);
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, String(v)); } };
};
const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };

test('defaults on a first visit, and the contract keys', () => {
  const s = createSettings(memory());
  assert.deepEqual(SETTING_DEFAULTS, { sound: 0.8, ambience: 0.6, haptics: true, showFps: false, hints: true, battleLog: true, foeEmotes: true, voice: true, unitSymbols: true, rangeCircles: true, aiDifficulty: 'normal' });
  for (const [k, v] of Object.entries(SETTING_DEFAULTS)) assert.equal(s.getSetting(k), v);
  assert.equal(SETTINGS_KEY, 'wolfram.settings');
});

test('a write is stored as one JSON object and read back by a new store', () => {
  const storage = memory();
  const s = createSettings(storage);
  assert.equal(s.setSetting('sound', 0.25), true);
  s.setSetting('showFps', true);
  assert.deepEqual(JSON.parse(storage.data.get('wolfram.settings')), { sound: 0.25, showFps: true });
  const again = createSettings(storage);
  assert.equal(again.getSetting('sound'), 0.25);
  assert.equal(again.getSetting('showFps'), true);
  assert.equal(again.getSetting('ambience'), 0.6);
});

test('a change listener hears key, value and the old value; unsubscribing stops it; no event without a change', () => {
  const s = createSettings(memory());
  const seen = [];
  const off = s.onSettingChange((key, value, old) => seen.push([key, value, old]));
  s.setSetting('haptics', false);
  s.setSetting('haptics', false);
  assert.deepEqual(seen, [['haptics', false, true]]);
  off();
  s.setSetting('haptics', true);
  assert.equal(seen.length, 1);
});

test('broken storage: defaults, writes held in memory, no error', () => {
  const s = createSettings(broken);
  assert.equal(s.getSetting('sound'), 0.8);
  assert.equal(s.setSetting('sound', 0.1), true);
  assert.equal(s.getSetting('sound'), 0.1);
  assert.equal(createSettings(null).getSetting('hints'), true);
});

test('garbage in storage falls back to the defaults, per key', () => {
  assert.equal(createSettings(memory('{not json')).getSetting('sound'), 0.8);
  assert.equal(createSettings(memory('[1]')).getSetting('sound'), 0.8);
  const s = createSettings(memory(JSON.stringify({ sound: 7, ambience: 'loud', haptics: 'yes', showFps: true, other: 1 })));
  assert.equal(s.getSetting('sound'), 0.8);
  assert.equal(s.getSetting('ambience'), 0.6);
  assert.equal(s.getSetting('haptics'), true);
  assert.equal(s.getSetting('showFps'), true);
});

test('an unknown key is ignored; a wrong type is refused; a slider is clamped to 0..1', () => {
  const storage = memory();
  const s = createSettings(storage);
  let heard = 0;
  s.onSettingChange(() => heard++);
  assert.equal(s.getSetting('nope'), undefined);
  assert.equal(s.setSetting('nope', 1), false);
  assert.equal(s.setSetting('haptics', 'yes'), false);
  assert.equal(s.setSetting('sound', NaN), false);
  assert.equal(heard, 0);
  assert.equal(storage.data.size, 0);
  s.setSetting('sound', 3);
  assert.equal(s.getSetting('sound'), 1);
  s.setSetting('ambience', -1);
  assert.equal(s.getSetting('ambience'), 0);
});

test('a throwing listener does not stop the others or the write', () => {
  const s = createSettings(memory());
  let ok = 0;
  s.onSettingChange(() => { throw new Error('x'); });
  s.onSettingChange(() => ok++);
  s.setSetting('hints', false);
  assert.equal(ok, 1);
  assert.equal(s.getSetting('hints'), false);
});

test('the sheet\'s quality choice: Auto while the device picked the preset, else the preset', () => {
  assert.deepEqual(QUALITY_CHOICES, ['auto', 'high', 'medium', 'low']);
  assert.equal(qualityPressed({ name: 'medium', source: 'auto' }), 'auto');
  assert.equal(qualityPressed({ name: 'low', source: 'stored' }), 'low');
  assert.equal(qualityPressed({ name: 'high', source: 'url' }), 'high');
});

test('inherited names are not keys: toString, constructor, __proto__ are unknown', () => {
  const storage = memory();
  const s = createSettings(storage);
  for (const key of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.equal(s.getSetting(key), undefined, key);
    assert.equal(s.setSetting(key, 1), false, key);
  }
  assert.equal(storage.data.size, 0);
});

test('storage that throws on only one side: reads fall back, a failed write still applies, notifies and is not stored', () => {
  const readOnlyFails = { getItem() { throw new Error('denied'); }, setItem() {} };
  assert.equal(createSettings(readOnlyFails).getSetting('sound'), 0.8);
  const writeFails = { getItem: () => JSON.stringify({ sound: 0.3 }), setItem() { throw new Error('quota'); } };
  const s = createSettings(writeFails);
  assert.equal(s.getSetting('sound'), 0.3, 'what could be read is kept');
  const heard = [];
  s.onSettingChange((k, v, old) => heard.push([k, v, old]));
  assert.equal(s.setSetting('sound', 0.9), true);
  assert.equal(s.getSetting('sound'), 0.9);
  assert.deepEqual(heard, [['sound', 0.9, 0.3]]);
});

test('#280 (J08h): the Developer row only with ?debug or wolfram.dev, whatever the host', async () => {
  const { developerVisible } = await import('../src/ui/settings_sheet.js');
  const none = { storage: { getItem: () => null } };
  assert.equal(developerVisible(new URLSearchParams(''), none), false, 'also on localhost: the app would show it to everybody');
  assert.equal(developerVisible(new URLSearchParams('debug'), none), true);
  assert.equal(developerVisible(new URLSearchParams(''), { storage: { getItem: () => '1' } }), true);
  assert.equal(developerVisible(new URLSearchParams(''), { storage: { getItem() { throw new Error('denied'); } } }), false);
});

test('aiDifficulty (#302): easy, normal or hard, remembered; anything else is refused; it equals the protocol list', async () => {
  const { AI_DIFFICULTIES } = await import('../src/ui/settings.js');
  const { DIFFICULTIES } = await import('../src/net/protocol.js');
  assert.deepEqual([...AI_DIFFICULTIES], DIFFICULTIES);
  const storage = memory();
  const s = createSettings(storage);
  assert.equal(s.getSetting('aiDifficulty'), 'normal');
  assert.equal(s.setSetting('aiDifficulty', 'hard'), true);
  assert.equal(s.setSetting('aiDifficulty', 'brutal'), false);
  assert.equal(s.setSetting('aiDifficulty', 3), false);
  assert.equal(createSettings(storage).getSetting('aiDifficulty'), 'hard', 'after a reload');
});
