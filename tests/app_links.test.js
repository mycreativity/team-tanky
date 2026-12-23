// The link that opens the app (#412): src/platform/app_links.js, and that the shells listen to the same links as the page and the game use.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { codeOf, followLinks } from '../src/platform/app_links.js';
import { inviteUrl } from '../src/platform/share.js';
import { APP_SERVER } from '../src/platform/app.js';
import { openUrl, APP_ID, APP_SCHEME } from '../server/invite_page.js';

const read = (file) => fs.readFileSync(new URL(`../app/${file}`, import.meta.url), 'utf8');
const shell = (App) => ({ Capacitor: { isNativePlatform: () => true, Plugins: { App } } });

test('the code of a link, and of nothing else', () => {
  assert.equal(codeOf(inviteUrl('abcDEF234567', shell())), 'abcDEF234567');
  assert.equal(codeOf(openUrl('iphone', 'abcDEF234567')), 'abcDEF234567');
  assert.equal(codeOf(`${APP_SERVER}/i/abcDEF234567?x=1`), 'abcDEF234567');
  assert.equal(codeOf('teamtanky://i/abcDEF234567'), 'abcDEF234567', 'the app from before the new name (#475)');
  for (const url of [null, '', 'wolframvalley://i', 'wolframvalley://i/a', 'https://elsewhere.test/i/abcDEF234567', `${APP_SERVER}/x/abcDEF234567`, `${APP_SERVER}.evil.test/i/abcDEF234567`, 'wolframvalley://i/abcDEF%22'])
    assert.equal(codeOf(url), null, String(url));
});

test('every link the app is opened with is given on; an older shell and a page outside the app do nothing', () => {
  const got = [];
  let say;
  followLinks((c) => got.push(c), shell({ addListener: (name, fn) => { assert.equal(name, 'appUrlOpen'); say = fn; return Promise.resolve({}); } }));
  say({ url: 'wolframvalley://i/abcDEF234567' }); say({ url: 'wolframvalley://i' }); say({ url: 'wolframvalley://i/abcDEF234567' });
  assert.deepEqual(got, ['abcDEF234567', 'abcDEF234567'], 'the same link again is a new challenge');
  followLinks(() => assert.fail(), shell());
  followLinks(() => assert.fail(), {});
});

test('the shells: the same scheme, host and id, and one version for both', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml'), gradle = read('android/app/build.gradle'), xcode = read('ios/App/App.xcodeproj/project.pbxproj');
  assert.ok(manifest.includes(`android:scheme="${APP_SCHEME}"`));
  assert.ok(manifest.includes(`android:host="${new URL(APP_SERVER).host}"`));
  assert.match(manifest, /android:pathPrefix="\/i\/"/);
  assert.ok(gradle.includes(`applicationId "${APP_ID}"`));
  assert.ok(read('ios/App/App/Info.plist').includes(`<string>${APP_SCHEME}</string>`));
  const code = /versionCode (\d+)/.exec(gradle)[1], name = /versionName "([^"]+)"/.exec(gradle)[1];
  assert.deepEqual([...new Set([...xcode.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => m[1]))], [code]);
  assert.deepEqual([...new Set([...xcode.matchAll(/MARKETING_VERSION = ([\d.]+);/g)].map((m) => m[1]))], [name]);
});
