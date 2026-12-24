// Live updates in the Android and iOS app (src/platform/live_update.js): what to do with /app/latest.json,
// the plugin calls in the right order, never a switch mid-match, iOS's second chance after a rollback (#304), and the browser left as it was.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import {
  decideUpdate, checkForUpdate, canSwitchNow, startLiveUpdates, appReload, createUpdateRetry, retryDelay, RETRIED_KEY, RETRY_MAX_MS, ownBundleId, runningBundle,
  needsRestart, STORE_TEXT, STORE_TEXT_IOS, BROKEN_TEXT, UPDATING_TEXT, NEEDED_TEXT, RESTART_TEXT, IOS_SWITCH_KEY,
} from '../src/platform/live_update.js';
import { showUpdateNotice } from '../src/platform/update_notice.js';
import { fakeDom } from './helpers/fake_dom.js';
import { buildManifest } from '../server/app_bundle.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';

const LATEST = { bundleId: 'b'.repeat(16), protocol: PROTOCOL_VERSION, minShell: 1, url: 'https://host/app/files' };
const digest = (alg, data) => webcrypto.subtle.digest(alg, data);

/** A fake LiveUpdate plugin that records every call. */
function fakeLiveUpdate({ current = null, blocked = [], versionCode = '1', downloadFails = false, readyResult = null } = {}) {
  const calls = [];
  const rec = (name, value) => async (arg) => { calls.push([name, arg]); return value; };
  return {
    calls,
    names: () => calls.map((c) => c[0]),
    getCurrentBundle: rec('getCurrentBundle', { bundleId: current }),
    getBlockedBundles: rec('getBlockedBundles', { bundleIds: blocked }),
    getVersionCode: rec('getVersionCode', { versionCode }),
    ready: rec('ready', readyResult ?? { previousBundleId: null, currentBundleId: current, rollback: false }),
    clearBlockedBundles: rec('clearBlockedBundles'),
    async downloadBundle(arg) { calls.push(['downloadBundle', arg]); if (downloadFails) throw new Error('no'); },
    setNextBundle: rec('setNextBundle'),
    reload: rec('reload'),
  };
}

/** A fake globalThis of the app with that plugin, and a fetch that serves `latest` (or fails). */
function fakeApp(LiveUpdate, { latest = LATEST, manifest = null, platform = 'android', stored = null } = {}) {
  const reloads = [], lost = [], items = new Map(stored === null ? [] : [[IOS_SWITCH_KEY, stored]]);
  const canvas = { getContext: (kind) => (kind === 'webgl2' ? { getExtension: () => ({ loseContext: () => lost.push(kind) }) } : null) };
  return {
    reloads, lost, items,
    localStorage: { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, String(v)), removeItem: (k) => items.delete(k) },
    get sessionStorage() { return this.localStorage; },
    document: { querySelectorAll: (sel) => (sel === 'canvas' ? [canvas] : []) },
    Capacitor: { isNativePlatform: () => true, getPlatform: () => platform, Plugins: { LiveUpdate } },
    location: { reload: () => reloads.push('location') },
    crypto: webcrypto,
    async fetch(url) {
      if (String(url).endsWith('capawesome-live-update-manifest.json')) {
        if (manifest === null) throw new Error('no manifest');
        return { ok: true, text: async () => manifest };
      }
      if (latest instanceof Error) throw latest;
      return { ok: true, json: async () => latest };
    },
  };
}

const READS = ['getCurrentBundle', 'getBlockedBundles', 'getVersionCode'];

test('decideUpdate: the rules in order', () => {
  const base = { current: 'a'.repeat(16), latest: LATEST, blocked: [], shell: 1, protocol: PROTOCOL_VERSION };
  assert.deepEqual(decideUpdate({ ...base, latest: null }), { action: 'none' });
  assert.deepEqual(decideUpdate({ ...base, shell: 1, latest: { ...LATEST, minShell: 2 } }), { action: 'store' });
  assert.deepEqual(decideUpdate({ ...base, shell: 1, current: LATEST.bundleId, latest: { ...LATEST, minShell: 2 } }), { action: 'store' });
  assert.deepEqual(decideUpdate({ ...base, current: LATEST.bundleId }), { action: 'none' });
  assert.deepEqual(decideUpdate({ ...base, blocked: [LATEST.bundleId] }), { action: 'none' });
  assert.deepEqual(decideUpdate({ ...base, blocked: [LATEST.bundleId], protocol: PROTOCOL_VERSION - 1 }), { action: 'broken' });
  assert.deepEqual(decideUpdate({ ...base }), { action: 'download' });
  assert.deepEqual(decideUpdate({ ...base, current: null }), { action: 'download' });
});

for (const [what, fetchJson] of [
  ['fetchJson rejects', async () => { throw new Error('offline'); }],
  ['fetchJson returns html', async () => '<html>'],
  ['JSON without bundleId', async () => ({ protocol: 1, minShell: 1, url: 'x' })],
  ['JSON null', async () => null],
]) {
  test(`checkForUpdate: ${what} → none, only the reads`, async () => {
    const LiveUpdate = fakeLiveUpdate();
    const r = await checkForUpdate({ LiveUpdate, fetchJson, protocol: PROTOCOL_VERSION, base: 'https://host' });
    assert.deepEqual(r, { action: 'none' });
    assert.deepEqual(LiveUpdate.names(), READS);
  });
}

test('checkForUpdate: fetches <base>/app/latest.json and reads the versionCode string as a number', async () => {
  const urls = [];
  const LiveUpdate = fakeLiveUpdate({ versionCode: '1' });
  const r = await checkForUpdate({
    LiveUpdate, fetchJson: async (u) => { urls.push(u); return { ...LATEST, minShell: 2 }; }, protocol: PROTOCOL_VERSION, base: 'https://host',
  });
  assert.deepEqual(urls, ['https://host/app/latest.json']);
  assert.equal(r.action, 'store');
  assert.deepEqual(LiveUpdate.names(), READS);
});

test('checkForUpdate: a new id downloads the manifest bundle, then sets it as the next', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const r = await checkForUpdate({ LiveUpdate, fetchJson: async () => LATEST, protocol: PROTOCOL_VERSION, base: '' });
  assert.deepEqual(r, { action: 'download', bundleId: LATEST.bundleId });
  assert.deepEqual(LiveUpdate.calls.slice(3), [
    ['downloadBundle', { artifactType: 'manifest', bundleId: LATEST.bundleId, url: LATEST.url }],
    ['setNextBundle', { bundleId: LATEST.bundleId }],
  ]);
});

test('checkForUpdate: a rejected download sets nothing and answers none', async () => {
  const LiveUpdate = fakeLiveUpdate({ downloadFails: true });
  const r = await checkForUpdate({ LiveUpdate, fetchJson: async () => LATEST, protocol: PROTOCOL_VERSION, base: '' });
  assert.deepEqual(r, { action: 'none' });
  assert.ok(LiveUpdate.names().includes('downloadBundle'));
  assert.ok(!LiveUpdate.names().includes('setNextBundle'));
});

test('checkForUpdate: the own id (from the own manifest) wins over getCurrentBundle, which is still read', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: null });
  const r = await checkForUpdate({ LiveUpdate, fetchJson: async () => LATEST, protocol: PROTOCOL_VERSION, base: '', ownId: async () => LATEST.bundleId });
  assert.deepEqual(r, { action: 'none' });
  assert.deepEqual(LiveUpdate.names(), READS);
});

test('ownBundleId: first 16 hex of the SHA-256 of the manifest text, the same as the server\'s bundleId', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'own-id-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<html>é</html>');
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'main.js'), 'export {};');
  const m = await buildManifest(root);
  const urls = [];
  const id = await ownBundleId({ fetchText: async (u) => { urls.push(u); return m.text; }, digest });
  assert.equal(id, m.bundleId);
  assert.deepEqual(urls, ['./capawesome-live-update-manifest.json']);
  assert.equal(await ownBundleId({ fetchText: async () => { throw new Error('404'); }, digest }), null);
});

test('runningBundle: which files the app runs, for the speed log (#422): what the plugin says, else its own manifest, else nothing; never in a browser', async () => {
  const manifest = '[{"href":"index.html"}]', own = await ownBundleId({ fetchText: async () => manifest, digest });
  assert.equal(await runningBundle(fakeApp(fakeLiveUpdate({ current: 'a'.repeat(16) }), { manifest })), 'a'.repeat(16), 'a downloaded bundle, whose manifest can be stale');
  assert.equal(await runningBundle(fakeApp(fakeLiveUpdate(), { manifest })), own, 'the built-in bundle');
  assert.equal(await runningBundle(fakeApp(fakeLiveUpdate())), null, 'the built-in bundle, and no manifest');
  assert.equal(await runningBundle(fakeApp({ getCurrentBundle: async () => { throw new Error('no'); } }, { manifest })), own);
  assert.equal(await runningBundle({ ...fakeApp(undefined), crypto: undefined }), null, 'nor without the plugin or crypto');
  assert.equal(await runningBundle({ fetch: () => { throw new Error('asked'); } }), null);
});

test('canSwitchNow: only outside a match', () => {
  for (const s of [null, 'idle', 'full']) assert.equal(canSwitchNow(s), true, String(s));
  for (const s of ['waiting', 'playing', 'ended']) assert.equal(canSwitchNow(s), false, s);
});

test('startLiveUpdates: ready() first, then a download outside a match closes the socket and reloads', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const order = [];
  await startLiveUpdates({ g: fakeApp(LiveUpdate), getLobbyState: () => 'idle', notice: () => {}, closeSocket: () => order.push('close') });
  assert.equal(LiveUpdate.names()[0], 'ready');
  assert.deepEqual(LiveUpdate.names().slice(-3), ['downloadBundle', 'setNextBundle', 'reload']);
  assert.deepEqual(order, ['close']);
});

test('startLiveUpdates: a download while playing does not reload (it applies at the next start)', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  let closed = 0;
  await startLiveUpdates({ g: fakeApp(LiveUpdate), getLobbyState: () => 'playing', notice: () => {}, closeSocket: () => closed++ });
  assert.ok(LiveUpdate.names().includes('setNextBundle'));
  assert.ok(!LiveUpdate.names().includes('reload'));
  assert.equal(closed, 0);
});

test('startLiveUpdates: the own manifest\'s id equals latest → nothing downloaded (the built-in bundle answers null)', async () => {
  const manifest = '[{"href":"index.html"}]';
  const hex = Buffer.from(await digest('SHA-256', new TextEncoder().encode(manifest))).toString('hex').slice(0, 16);
  const LiveUpdate = fakeLiveUpdate({ current: null });
  await startLiveUpdates({ g: fakeApp(LiveUpdate, { latest: { ...LATEST, bundleId: hex }, manifest }), getLobbyState: () => null, notice: () => {} });
  assert.deepEqual(LiveUpdate.names(), ['ready', ...READS]);
});

test('startLiveUpdates: store → one notice with the store text, no download', async () => {
  const LiveUpdate = fakeLiveUpdate({ versionCode: '1' });
  const notices = [];
  await startLiveUpdates({ g: fakeApp(LiveUpdate, { latest: { ...LATEST, minShell: 2 } }), getLobbyState: () => null, notice: (t) => notices.push(t) });
  assert.deepEqual(notices, [STORE_TEXT]);
  assert.equal(STORE_TEXT, 'Update the app in the Play Store');
  assert.ok(!LiveUpdate.names().includes('downloadBundle'));
});

test('startLiveUpdates: broken → the broken notice and Play held, no download, no reload; the same on a second check', async () => {
  const LiveUpdate = fakeLiveUpdate({ blocked: [LATEST.bundleId] });
  const g = fakeApp(LiveUpdate, { latest: { ...LATEST, protocol: PROTOCOL_VERSION + 1 } });
  const notices = [];
  let held = 0;
  for (let i = 0; i < 2; i++) {
    await startLiveUpdates({ g, getLobbyState: () => null, notice: (t) => notices.push(t), holdPlay: () => held++ });
  }
  assert.deepEqual(notices, [BROKEN_TEXT, BROKEN_TEXT]);
  assert.equal(BROKEN_TEXT, 'The server has a broken update; try again later');
  assert.equal(held, 2);
  assert.ok(!LiveUpdate.names().includes('downloadBundle'));
  assert.ok(!LiveUpdate.names().includes('reload'));
  assert.deepEqual(g.reloads, []);
});

test('startLiveUpdates: a rejected ready() skips the check', async () => {
  const LiveUpdate = fakeLiveUpdate();
  LiveUpdate.ready = async () => { LiveUpdate.calls.push(['ready']); throw new Error('no'); };
  await startLiveUpdates({ g: fakeApp(LiveUpdate), getLobbyState: () => null, notice: () => {} });
  assert.deepEqual(LiveUpdate.names(), ['ready']);
});

test('outside the app: startLiveUpdates does nothing, appReload reloads the page as before', async () => {
  const reloads = [];
  const notices = [];
  const g = { location: { reload: () => reloads.push('location') } };
  await startLiveUpdates({ g, getLobbyState: () => null, notice: (t) => notices.push(t) });
  assert.deepEqual(reloads, []);
  await appReload({ g, getLobbyState: () => null, notice: (t) => notices.push(t) });
  assert.deepEqual(reloads, ['location']);
  await appReload({ g, getLobbyState: () => null, notice: (t) => notices.push(t), outdated: true });
  assert.deepEqual(reloads, ['location', 'location']);
  assert.deepEqual(notices, []);
});

test('appReload: a new bundle set → socket closed, LiveUpdate.reload(), not location.reload()', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const g = fakeApp(LiveUpdate);
  let closed = 0;
  await appReload({ g, getLobbyState: () => 'playing', notice: () => {}, closeSocket: () => closed++ });
  assert.deepEqual(LiveUpdate.names().slice(-3), ['downloadBundle', 'setNextBundle', 'reload']);
  assert.equal(LiveUpdate.names()[0], 'ready');
  assert.equal(closed, 1);
  assert.deepEqual(g.reloads, []);
});

test('appReload (redeploy): no new bundle → location.reload()', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: LATEST.bundleId });
  const g = fakeApp(LiveUpdate);
  await appReload({ g, getLobbyState: () => null, notice: () => {} });
  assert.deepEqual(g.reloads, ['location']);
  assert.ok(!LiveUpdate.names().includes('reload'));
});

test('appReload (protocol mismatch): no new bundle → a new start looks again, Play held, no reload of the same files', async () => {
  const LiveUpdate = fakeLiveUpdate({ downloadFails: true });
  const g = fakeApp(LiveUpdate, { latest: { ...LATEST, protocol: PROTOCOL_VERSION + 1 } });
  const notices = [];
  let held = 0;
  await appReload({ g, getLobbyState: () => null, notice: (t) => notices.push(t), holdPlay: () => held++, outdated: true });
  assert.deepEqual(notices, [UPDATING_TEXT, NEEDED_TEXT], 'Updating… only while it looks (#498)');
  assert.equal(UPDATING_TEXT, 'Updating…');
  assert.equal(held, 1);
  assert.deepEqual(g.reloads, []);
  assert.ok(!LiveUpdate.names().includes('reload'));
});

test('appReload (protocol mismatch): blocked bundle → the broken text, store → the store text', async () => {
  const notices = [];
  const LiveUpdate = fakeLiveUpdate({ blocked: [LATEST.bundleId] });
  await appReload({ g: fakeApp(LiveUpdate, { latest: { ...LATEST, protocol: PROTOCOL_VERSION + 1 } }), notice: (t) => notices.push(t), outdated: true });
  const L2 = fakeLiveUpdate();
  await appReload({ g: fakeApp(L2, { latest: { ...LATEST, minShell: 9 } }), notice: (t) => notices.push(t), outdated: true });
  assert.deepEqual(notices, [UPDATING_TEXT, BROKEN_TEXT, UPDATING_TEXT, STORE_TEXT]);
});

test('appReload: a bundle set earlier (start-up, mid-match) is switched to even when the re-download is refused', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const g = fakeApp(LiveUpdate);
  await startLiveUpdates({ g, getLobbyState: () => 'playing', notice: () => {} });
  assert.ok(!LiveUpdate.names().includes('reload'));
  LiveUpdate.downloadBundle = async (arg) => { LiveUpdate.calls.push(['downloadBundle', arg]); throw new Error('exists'); };
  await appReload({ g, getLobbyState: () => 'idle', notice: () => {} });
  assert.equal(LiveUpdate.names().at(-1), 'reload');
  assert.deepEqual(g.reloads, []);
});

test('appReload waits for a start-up check still running (one check at a time, ready() first)', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  let release;
  const gate = new Promise((r) => { release = r; });
  const download = LiveUpdate.downloadBundle;
  LiveUpdate.downloadBundle = async (arg) => { await gate; return download(arg); };
  const g = fakeApp(LiveUpdate);
  const start = startLiveUpdates({ g, getLobbyState: () => 'playing', notice: () => {} });
  const again = appReload({ g, getLobbyState: () => 'playing', notice: () => {}, outdated: true });
  await new Promise((r) => setTimeout(r, 10));
  release();
  await Promise.all([start, again]);
  assert.equal(LiveUpdate.names().filter((n) => n === 'ready').length, 1);
  assert.equal(LiveUpdate.names().filter((n) => n === 'downloadBundle').length, 1);
  assert.equal(LiveUpdate.names().at(-1), 'reload');
});

test('showUpdateNotice: one line, its text replaced on a second call', () => {
  const { doc } = fakeDom();
  const a = showUpdateNotice(doc, 'Updating…');
  const b = showUpdateNotice(doc, 'The server has a broken update; try again later');
  assert.equal(a, b);
  assert.equal(doc.body.children.length, 1);
  assert.equal(a.getAttribute('role'), 'status');
  assert.equal(a.words.textContent, 'The server has a broken update; try again later');
});

test('checkForUpdate: the plugin reports latest, the own id is something else (a stale or missing manifest) → none, no download', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: LATEST.bundleId });
  const r = await checkForUpdate({ LiveUpdate, fetchJson: async () => LATEST, protocol: PROTOCOL_VERSION, base: '', ownId: async () => 'f'.repeat(16) });
  assert.deepEqual(r, { action: 'none' });
  assert.deepEqual(LiveUpdate.names(), READS);
});

test('startLiveUpdates: the plugin\'s id matches latest though the own manifest hashes otherwise → no download, no reload', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: LATEST.bundleId });
  const g = fakeApp(LiveUpdate, { manifest: '<html>index.html served for a missing file</html>' });
  await startLiveUpdates({ g, getLobbyState: () => 'idle', notice: () => {} });
  assert.deepEqual(LiveUpdate.names(), ['ready', ...READS]);
  assert.deepEqual(g.reloads, []);
});

test('checkForUpdate: after a rejected download the next check downloads again', async () => {
  const LiveUpdate = fakeLiveUpdate({ downloadFails: true });
  const args = { LiveUpdate, fetchJson: async () => LATEST, protocol: PROTOCOL_VERSION, base: '' };
  assert.deepEqual(await checkForUpdate(args), { action: 'none' });
  assert.deepEqual(await checkForUpdate(args), { action: 'none' });
  assert.equal(LiveUpdate.names().filter((n) => n === 'downloadBundle').length, 2);
  assert.ok(!LiveUpdate.names().includes('setNextBundle'));
});

test('startLiveUpdates: store with the same protocol does not hold Play', async () => {
  const LiveUpdate = fakeLiveUpdate({ versionCode: '1' });
  let held = 0;
  await startLiveUpdates({ g: fakeApp(LiveUpdate, { latest: { ...LATEST, minShell: 2 } }), getLobbyState: () => null, notice: () => {}, holdPlay: () => held++ });
  assert.equal(held, 0);
});

test('iOS: startLiveUpdates outside a match switches in-process: socket closed, the try marked, WebGL let go, then reload (#304)', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const g = fakeApp(LiveUpdate, { platform: 'ios' });
  const notices = [];
  let closed = 0;
  await startLiveUpdates({ g, getLobbyState: () => 'idle', notice: (t) => notices.push(t), closeSocket: () => closed++ });
  assert.deepEqual(LiveUpdate.names().slice(-3), ['downloadBundle', 'setNextBundle', 'reload']);
  assert.deepEqual(notices, []);
  assert.equal(closed, 1);
  assert.deepEqual(g.lost, ['webgl2']);
  assert.equal(g.items.get(IOS_SWITCH_KEY), `try:${LATEST.bundleId}`);
  assert.deepEqual(g.reloads, []);
});

test('iOS: the switch rolled back → unblocked once, downloaded again, then the restart notice instead of a second switch (#304)', async () => {
  const id = LATEST.bundleId;
  const LiveUpdate = fakeLiveUpdate({ readyResult: { previousBundleId: id, currentBundleId: null, rollback: true } });
  const g = fakeApp(LiveUpdate, { platform: 'ios', stored: `try:${id}` });
  const notices = [];
  await startLiveUpdates({ g, getLobbyState: () => 'idle', notice: (t) => notices.push(t) });
  assert.deepEqual(LiveUpdate.names().slice(0, 2), ['ready', 'clearBlockedBundles']);
  assert.equal(g.items.get(IOS_SWITCH_KEY), `restart:${id}`);
  assert.deepEqual(LiveUpdate.names().slice(-2), ['downloadBundle', 'setNextBundle']);
  assert.ok(!LiveUpdate.names().includes('reload'));
  assert.deepEqual(notices, [RESTART_TEXT]);
  assert.equal(RESTART_TEXT, 'Update ready: close and reopen the app');
  assert.ok(needsRestart(id, g));
  assert.ok(!needsRestart(id, fakeApp(LiveUpdate, { platform: 'android', stored: `restart:${id}` })));
});

test('iOS: the bundle also rolled back at the next start → it stays blocked, nothing downloaded, no notice, no loop (#304)', async () => {
  const id = LATEST.bundleId;
  const LiveUpdate = fakeLiveUpdate({ blocked: [id], readyResult: { previousBundleId: id, currentBundleId: null, rollback: true } });
  const g = fakeApp(LiveUpdate, { platform: 'ios', stored: `restart:${id}` });
  const notices = [];
  await startLiveUpdates({ g, getLobbyState: () => 'idle', notice: (t) => notices.push(t) });
  assert.ok(!LiveUpdate.names().includes('clearBlockedBundles'));
  assert.ok(!LiveUpdate.names().includes('downloadBundle'));
  assert.ok(!g.items.has(IOS_SWITCH_KEY));
  assert.deepEqual(notices, []);
});

test('iOS: the switched-to bundle runs (ready, no rollback) → the mark is gone', async () => {
  const id = LATEST.bundleId;
  for (const stored of [`try:${id}`, `restart:${id}`]) {
    const LiveUpdate = fakeLiveUpdate({ current: id, readyResult: { previousBundleId: null, currentBundleId: id, rollback: false } });
    const g = fakeApp(LiveUpdate, { platform: 'ios', stored });
    await startLiveUpdates({ g, getLobbyState: () => 'idle' });
    assert.ok(!g.items.has(IOS_SWITCH_KEY), stored);
    assert.ok(!LiveUpdate.names().includes('clearBlockedBundles'));
  }
});

test('Android: a rollback leaves the blocked list and the storage alone', async () => {
  const id = LATEST.bundleId;
  const LiveUpdate = fakeLiveUpdate({ blocked: [id], readyResult: { previousBundleId: id, currentBundleId: null, rollback: true } });
  const g = fakeApp(LiveUpdate, { platform: 'android', stored: `try:${id}` });
  await startLiveUpdates({ g, getLobbyState: () => 'idle' });
  assert.ok(!LiveUpdate.names().includes('clearBlockedBundles'));
  assert.equal(g.items.get(IOS_SWITCH_KEY), `try:${id}`);
});

test('iOS: startLiveUpdates during a match sets the next bundle quietly, as on Android', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const notices = [];
  await startLiveUpdates({ g: fakeApp(LiveUpdate, { platform: 'ios' }), getLobbyState: () => 'playing', notice: (t) => notices.push(t), watch: manualWatch().watch });
  assert.ok(LiveUpdate.names().includes('setNextBundle'));
  assert.ok(!LiveUpdate.names().includes('reload'));
  assert.deepEqual(notices, []);
});

const flush = () => new Promise((r) => setImmediate(r));

/** A manual watch: tick() runs the registered poll once. */
function manualWatch() {
  const w = { fn: null, stopped: false, tick: () => w.fn?.() };
  w.watch = (fn) => { w.fn = fn; return () => { w.stopped = true; }; };
  return w;
}

test('iOS: an update kept during a match reloads once the match ends, not before', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const notices = [];
  let state = 'playing';
  const w = manualWatch();
  await startLiveUpdates({ g: fakeApp(LiveUpdate, { platform: 'ios' }), getLobbyState: () => state, notice: (t) => notices.push(t), watch: w.watch });
  w.tick(); await flush();
  state = 'ended'; w.tick(); await flush();
  assert.ok(!LiveUpdate.names().includes('reload'));
  state = 'idle'; w.tick();
  await new Promise((r) => setTimeout(r, 400)); // releasePage's settle
  assert.equal(LiveUpdate.names().at(-1), 'reload');
  assert.ok(w.stopped);
  assert.deepEqual(notices, []);
});

test('Android: an update kept during a match reloads once the match ends, not before', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  let state = 'playing', closed = 0;
  const w = manualWatch();
  await startLiveUpdates({ g: fakeApp(LiveUpdate, { platform: 'android' }), getLobbyState: () => state, notice: () => {}, closeSocket: () => closed++, watch: w.watch });
  w.tick(); await flush();
  assert.ok(!LiveUpdate.names().includes('reload'));
  assert.equal(closed, 0);
  state = 'full'; w.tick(); await flush();
  assert.equal(LiveUpdate.names().at(-1), 'reload');
  assert.equal(closed, 1);
});

test('store wording: the iOS app says to install a new build, Android keeps the Play Store text', async () => {
  assert.equal(STORE_TEXT_IOS, 'Install a new build of the app');
  for (const [platform, text] of [['ios', STORE_TEXT_IOS], ['android', STORE_TEXT]]) {
    const notices = [];
    await startLiveUpdates({ g: fakeApp(fakeLiveUpdate({ versionCode: '1' }), { platform, latest: { ...LATEST, minShell: 2 } }), getLobbyState: () => null, notice: (t) => notices.push(t) });
    assert.deepEqual(notices, [text], platform);
  }
});

test('iOS: appReload on a protocol mismatch checks and switches in-process, no location.reload()', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const g = fakeApp(LiveUpdate, { platform: 'ios', latest: { ...LATEST, protocol: PROTOCOL_VERSION + 1 } });
  const notices = [];
  let held = 0, closed = 0;
  await appReload({ g, notice: (t) => notices.push(t), holdPlay: () => held++, closeSocket: () => closed++, outdated: true });
  assert.equal(LiveUpdate.names().at(-1), 'reload');
  assert.deepEqual(notices, [UPDATING_TEXT]);
  assert.equal(held, 0);
  assert.equal(closed, 1);
  assert.deepEqual(g.reloads, []);
});

test('iOS: appReload on a protocol mismatch for a bundle whose switch rolled back → the restart notice and Play held', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const g = fakeApp(LiveUpdate, { platform: 'ios', stored: `restart:${LATEST.bundleId}`, latest: { ...LATEST, protocol: PROTOCOL_VERSION + 1 } });
  const notices = [];
  let held = 0;
  await appReload({ g, notice: (t) => notices.push(t), holdPlay: () => held++, outdated: true });
  assert.ok(LiveUpdate.names().includes('setNextBundle'));
  assert.ok(!LiveUpdate.names().includes('reload'));
  assert.deepEqual(notices, [UPDATING_TEXT, RESTART_TEXT]);
  assert.equal(held, 1);
  assert.deepEqual(g.reloads, []);
});

test('iOS: a redeploy during play checks nothing; the page it reloads skips its check once, the next start checks again', async () => {
  const L1 = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const g = fakeApp(L1, { platform: 'ios' });
  await appReload({ g, notice: () => {} });
  assert.deepEqual(L1.names(), []);
  assert.deepEqual(g.reloads, ['location']);
  const L2 = fakeLiveUpdate({ current: 'a'.repeat(16) }); // the reloaded page
  g.Capacitor.Plugins.LiveUpdate = L2;
  let decided = 0;
  await startLiveUpdates({ g, update: { decided: () => decided++ } });
  assert.deepEqual(L2.names(), ['ready']);
  assert.equal(decided, 1);
  const L3 = fakeLiveUpdate({ current: 'a'.repeat(16) });
  g.Capacitor.Plugins.LiveUpdate = L3;
  await startLiveUpdates({ g });
  assert.equal(L3.names().at(-1), 'reload');
});

test('iOS: a redeploy still switches to the bundle the start-up check found during a match', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const g = fakeApp(LiveUpdate, { platform: 'ios' });
  const start = startLiveUpdates({ g, getLobbyState: () => 'playing', watch: () => () => {} });
  await appReload({ g, notice: () => {} }); // while that check still runs
  await start;
  assert.equal(LiveUpdate.names().filter((n) => n === 'downloadBundle').length, 1);
  assert.equal(LiveUpdate.names().at(-1), 'reload');
  assert.deepEqual(g.reloads, []);
});

test('iOS: the start-up check and a protocol mismatch at the same time reload once', async () => {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const g = fakeApp(LiveUpdate, { platform: 'ios', latest: { ...LATEST, protocol: PROTOCOL_VERSION + 1 } });
  await Promise.all([startLiveUpdates({ g }), appReload({ g, outdated: true })]);
  assert.equal(LiveUpdate.names().filter((n) => n === 'reload').length, 1);
});

test('Android (getPlatform android): startLiveUpdates and appReload still switch in-process', async () => {
  const L1 = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const notices = [];
  await startLiveUpdates({ g: fakeApp(L1, { platform: 'android' }), getLobbyState: () => 'idle', notice: (t) => notices.push(t) });
  assert.equal(L1.names().at(-1), 'reload');
  const L2 = fakeLiveUpdate({ current: 'a'.repeat(16) });
  const g = fakeApp(L2, { platform: 'android' });
  await appReload({ g, notice: (t) => notices.push(t) });
  assert.equal(L2.names().at(-1), 'reload');
  assert.deepEqual(g.reloads, []);
  assert.deepEqual(notices, []);
});

// ---- the retry (#112), with a clock of our own
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); };
function clock() {
  const due = new Map();
  let t = 0, n = 0;
  return {
    setTimeout: (fn, ms) => { due.set(++n, { fn, at: t + ms }); return n; }, clearTimeout: (id) => due.delete(id),
    get waiting() { return due.size; },
    async pass(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...due].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        due.delete(next[0]); t = next[1].at; next[1].fn(); await settle();
      }
      t = end;
    },
  };
}
const NEWER = { ...LATEST, protocol: PROTOCOL_VERSION + 1 };
function waitingApp({ plugin = {}, app = {}, ...opts } = {}) {
  const LiveUpdate = fakeLiveUpdate({ current: 'a'.repeat(16), ...plugin }), c = clock(), server = { latest: new Error('away'), looks: 0, files: [] };
  const g = fakeApp(LiveUpdate, app), own = g.fetch;
  g.fetch = async (url) => {
    if (String(url).endsWith('/app/files')) return { ok: server.files !== null, json: async () => server.files };
    if (!String(url).endsWith('/app/latest.json')) return own(url);
    server.looks++;
    if (server.latest instanceof Error) throw server.latest;
    return { ok: true, json: async () => server.latest };
  };
  const ears = new Set(), doc = { visibilityState: 'visible', addEventListener: (type, fn) => ears.add(fn), removeEventListener: (type, fn) => ears.delete(fn) };
  const p = { LiveUpdate, c, server, g, ears, old: true, busy: false, notices: [], closed: 0, downloads: () => LiveUpdate.names().filter((n) => n === 'downloadBundle').length, switched: () => LiveUpdate.names().filter((n) => n === 'reload').length };
  p.show = (on) => { doc.visibilityState = on ? 'visible' : 'hidden'; for (const fn of [...ears]) fn(); };
  p.retry = createUpdateRetry({ g, doc, waiting: () => p.old, busy: () => p.busy, notice: (t) => p.notices.push(t), closeSocket: () => p.closed++, random: () => 0.5, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout, ...opts });
  return p;
}

test('the wait: 30 s, doubling to 5 minutes, and spread so that not every app comes at once (#112)', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 50].map((n) => retryDelay(n, () => 0.5)), [30000, 60000, 120000, 240000, 300000, 300000]);
  assert.deepEqual([retryDelay(0, () => 0), retryDelay(0, () => 0.999)].map(Math.round), [15000, 44970]);
  assert.equal(RETRY_MAX_MS, 300000);
});

test('the retry looks again with longer waits, says nothing meanwhile, and switches when there is a version (#112)', async () => {
  const p = waitingApp();
  p.retry.start(); p.retry.start();
  assert.equal(p.c.waiting, 1, 'one timer, however often it is started');
  await p.c.pass(29999); assert.equal(p.server.looks, 0);
  await p.c.pass(1); assert.equal(p.server.looks, 1);
  await p.c.pass(59999); assert.equal(p.server.looks, 1);
  await p.c.pass(1); assert.equal(p.server.looks, 2);
  p.server.latest = NEWER;
  await p.c.pass(120000);
  assert.deepEqual([p.downloads(), p.switched(), p.closed, p.notices.length, p.g.reloads.length, p.c.waiting, p.ears.size], [1, 1, 1, 0, 0, 0, 0]);
});

test('the retry: a download that fails is tried again, and the same files are never loaded again (#112)', async () => {
  const p = waitingApp({ plugin: { downloadFails: true } });
  p.server.latest = NEWER;
  p.retry.start();
  await p.c.pass(90000);
  assert.deepEqual([p.downloads(), p.switched()], [2, 0]);
  const same = waitingApp({ plugin: { current: NEWER.bundleId } });
  same.server.latest = NEWER;
  same.retry.start();
  await same.c.pass(3600000);
  assert.ok(same.server.looks > 5);
  assert.deepEqual([same.downloads(), same.switched(), same.g.reloads], [0, 0, []]);
});

test('the retry switches to one bundle once: when it did not help, no reload loop (#112)', async () => {
  const p = waitingApp({ app: { stored: null } });
  p.server.latest = NEWER;
  p.g.sessionStorage.setItem(RETRIED_KEY, NEWER.bundleId); // the page before this one went there
  p.retry.start();
  await p.c.pass(3600000);
  assert.deepEqual([p.switched(), p.g.reloads, p.c.waiting], [0, [], 0]);
});

test('the retry stops when it is solved, also while it looks (#112)', async () => {
  const p = waitingApp();
  p.retry.start(); p.retry.stop();
  assert.deepEqual([p.c.waiting, p.ears.size], [0, 0]);
  p.retry.start(); p.old = false;
  await p.c.pass(3600000);
  assert.deepEqual([p.server.looks, p.c.waiting], [0, 0]);
  p.old = true; p.server.latest = NEWER;
  p.LiveUpdate.downloadBundle = async () => { p.old = false; };
  p.retry.start();
  await p.c.pass(30000);
  assert.deepEqual([p.switched(), p.c.waiting], [0, 0], 'the server came back on this version during the download');
});

test('the retry does nothing in a battle and while the page is hidden (#112)', async () => {
  const p = waitingApp();
  p.busy = true;
  p.retry.start();
  await p.c.pass(600000);
  assert.equal(p.server.looks, 0);
  p.busy = false;
  await p.c.pass(30000);
  assert.equal(p.server.looks, 1, 'the wait did not grow in the battle');
  p.show(false);
  assert.equal(p.c.waiting, 0, 'no timer');
  await p.c.pass(3600000);
  assert.equal(p.server.looks, 1);
  p.show(true);
  p.server.latest = NEWER;
  p.LiveUpdate.downloadBundle = async () => { p.LiveUpdate.calls.push(['downloadBundle']); p.busy = true; }; // a battle begins during the download
  await p.c.pass(60000);
  assert.deepEqual([p.downloads(), p.switched()], [1, 0]);
  p.busy = false;
  await p.c.pass(120000);
  assert.deepEqual([p.downloads(), p.switched()], [1, 1], 'what was downloaded is kept');
});

test('the retry and another look share one download (#112)', async () => {
  const p = waitingApp();
  let release;
  p.server.latest = NEWER;
  p.LiveUpdate.downloadBundle = (arg) => { p.LiveUpdate.calls.push(['downloadBundle', arg]); return new Promise((r) => { release = r; }); };
  p.retry.start();
  await p.c.pass(30000);
  const other = appReload({ g: p.g, outdated: true });
  await settle();
  release();
  assert.equal(await other, 'switch');
  await settle();
  assert.deepEqual([p.downloads(), p.switched()], [1, 1]);
});

test('the retry never asks: a big download only when the player said yes to it before (#112)', async () => {
  const no = waitingApp({ askAbove: -1 });
  no.server.latest = NEWER;
  no.retry.start();
  await no.c.pass(3600000);
  assert.deepEqual([no.downloads(), no.server.looks, no.c.waiting], [0, 1, 0]);
  const unknown = waitingApp({ askAbove: 1e6 });
  Object.assign(unknown.server, { latest: NEWER, files: null });
  unknown.retry.start();
  await unknown.c.pass(30000);
  assert.deepEqual([unknown.downloads(), unknown.c.waiting], [0, 1], 'its size could not be read: later again');
  unknown.server.files = [{ href: 'x', checksum: '1', sizeInBytes: 5 }];
  await unknown.c.pass(60000);
  assert.equal(unknown.switched(), 1);
  const yes = waitingApp({ askAbove: -1, agreed: (id) => id === NEWER.bundleId });
  yes.server.latest = NEWER;
  yes.retry.start();
  await yes.c.pass(30000);
  assert.deepEqual([yes.downloads(), yes.switched()], [1, 1]);
});

test('the retry: a newer app is needed, or the bundle is broken: it says so and stops (#112)', async () => {
  for (const [latest, plugin, text] of [[{ ...NEWER, minShell: 9 }, {}, STORE_TEXT], [NEWER, { blocked: [NEWER.bundleId] }, BROKEN_TEXT]]) {
    const p = waitingApp({ plugin });
    p.server.latest = latest;
    p.retry.start();
    await p.c.pass(3600000);
    assert.deepEqual([p.notices, p.server.looks, p.c.waiting], [[text], 1, 0]);
  }
});

test('the retry in the browser does nothing', async () => {
  const c = clock(), g = { fetch: () => assert.fail('no look'), location: { reload: () => assert.fail('no reload') } };
  createUpdateRetry({ g, doc: null, waiting: () => true, setTimeout: c.setTimeout, clearTimeout: c.clearTimeout }).start();
  await c.pass(3600000);
  assert.equal(c.waiting, 0);
});

test('appReload waits for a search, an accepted challenge or a battle, with a new bundle and without one (#112)', async () => {
  for (const current of ['a'.repeat(16), LATEST.bundleId]) {
    const LiveUpdate = fakeLiveUpdate({ current }), g = fakeApp(LiveUpdate);
    let busy = true, look = null;
    const done = appReload({ g, busy: () => busy, watch: (fn) => { look = fn; return () => { look = null; }; } });
    await settle();
    look();
    assert.deepEqual([LiveUpdate.names().includes('reload'), g.reloads], [false, []]);
    busy = false; look();
    await done;
    assert.equal(LiveUpdate.names().includes('reload') || g.reloads.length === 1, true);
    assert.equal(look, null, 'it stops looking');
  }
});

test('appReload says what it did; a download put off is not looked for again', async () => {
  const run = (latest, plugin = {}, opts = {}) => appReload({ g: fakeApp(fakeLiveUpdate({ current: 'a'.repeat(16), ...plugin }), { latest }), outdated: true, ...opts });
  assert.equal(await run(NEWER), 'switch');
  assert.equal(await run(new Error('away')), 'none');
  assert.equal(await run(NEWER, { downloadFails: true }), 'none');
  assert.equal(await run({ ...NEWER, minShell: 9 }), 'store');
  assert.equal(await run(NEWER, { blocked: [NEWER.bundleId] }), 'broken');
  assert.equal(await run(NEWER, {}, { update: { askAbove: -1, confirm: async () => false } }), 'declined');
});

test('a version code that is missing is logged and counts as new enough (#112)', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const LiveUpdate = fakeLiveUpdate();
  LiveUpdate.getVersionCode = async () => ({});
  assert.equal((await checkForUpdate({ LiveUpdate, fetchJson: async () => LATEST, protocol: PROTOCOL_VERSION, base: '' })).action, 'download');
  assert.match(String(warn.mock.calls[0].arguments[0]), /version code/);
});
