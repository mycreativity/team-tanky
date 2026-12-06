import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullscreenSupported, toggleFullscreen } from '../src/ui/fullscreen.js';

const fake = () => {
  const calls = [];
  const doc = {
    fullscreenEnabled: true, fullscreenElement: null,
    documentElement: { requestFullscreen: async (o) => { calls.push(['req', o]); doc.fullscreenElement = {}; } },
    exitFullscreen: async () => { calls.push(['exit']); doc.fullscreenElement = null; },
  };
  const scr = { orientation: { lock: async (o) => { calls.push(['lock', o]); } } };
  return { doc, scr, calls };
};

test('support check, with webkit prefix', () => {
  assert.equal(fullscreenSupported({}), false);
  assert.equal(fullscreenSupported({ webkitFullscreenEnabled: true }), true);
});

test('toggle enters (hide nav, lock landscape) then exits', async () => {
  const { doc, scr, calls } = fake();
  assert.equal(await toggleFullscreen(doc, scr), true);
  assert.deepEqual(calls, [['req', { navigationUI: 'hide' }], ['lock', 'landscape']]);
  assert.equal(await toggleFullscreen(doc, scr), false);
  assert.deepEqual(calls[2], ['exit']);
});

test('errors never throw', async () => {
  const { doc, scr } = fake();
  doc.documentElement.requestFullscreen = async () => { throw new Error('no'); };
  assert.equal(await toggleFullscreen(doc, scr), false);
  const ok = fake();
  ok.scr.orientation.lock = async () => { throw new Error('no'); };
  assert.equal(await toggleFullscreen(ok.doc, ok.scr), true);
});
