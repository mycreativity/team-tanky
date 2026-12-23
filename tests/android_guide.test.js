// The Android install guide (#119): who sees it, and the remembered "Play in the browser" choice.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowAndroidGuide, isAndroidBrowser, androidChoice, rememberBrowserChoice, forgetChoice, ANDROID_CHOICE_KEY, formatSize, versionLine } from '../src/platform/android_guide.js';

const PIXEL = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

test('an Android browser sees the guide first', () => {
  assert.equal(shouldShowAndroidGuide({ userAgent: PIXEL, isApp: false, storage: memory() }), true);
});

test('iPhone and laptop never see it', () => {
  assert.equal(shouldShowAndroidGuide({ userAgent: IPHONE, isApp: false, storage: memory() }), false);
  assert.equal(shouldShowAndroidGuide({ userAgent: MAC, isApp: false, storage: memory() }), false);
  assert.equal(isAndroidBrowser(IPHONE), false);
  assert.equal(isAndroidBrowser(PIXEL), true);
  assert.equal(isAndroidBrowser(undefined), false);
});

test('inside the app it never shows, even with an Android user agent', () => {
  assert.equal(shouldShowAndroidGuide({ userAgent: PIXEL, isApp: true, storage: memory() }), false);
});

test('Play in the browser is remembered and the guide stays away', () => {
  const storage = memory();
  assert.equal(androidChoice(storage), null);
  rememberBrowserChoice(storage);
  assert.equal(storage.getItem('wolfram.androidChoice'), 'browser');
  assert.equal(ANDROID_CHOICE_KEY, 'wolfram.androidChoice');
  assert.equal(androidChoice(storage), 'browser');
  assert.equal(shouldShowAndroidGuide({ userAgent: PIXEL, isApp: false, storage }), false);
  forgetChoice(storage);
  assert.equal(shouldShowAndroidGuide({ userAgent: PIXEL, isApp: false, storage }), true);
});

test('another stored value is no choice', () => {
  assert.equal(androidChoice(memory({ 'wolfram.androidChoice': 'app' })), null);
});

test('missing or throwing storage means no choice and no crash', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(shouldShowAndroidGuide({ userAgent: PIXEL, isApp: false, storage: broken }), true);
  assert.equal(shouldShowAndroidGuide({ userAgent: PIXEL, isApp: false, storage: undefined }), true);
  assert.doesNotThrow(() => rememberBrowserChoice(broken));
  assert.doesNotThrow(() => forgetChoice(broken));
  assert.doesNotThrow(() => rememberBrowserChoice(undefined));
});

test('size and version line', () => {
  assert.equal(formatSize(43_495_349), '43 MB');
  assert.equal(formatSize(900_000), '1 MB');
  assert.equal(versionLine({ versionName: '1.0', bytes: 43_495_349 }), 'Version 1.0 · 43 MB');
  assert.equal(versionLine({ versionName: '1.0' }), 'Version 1.0');
  assert.equal(versionLine(null), '');
});
