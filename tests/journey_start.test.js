// The opening and the first start (#273): the order of the screens, the name rules and the field, the first look, the words of J00.
// No DOM. The order on a real server is in journey_first_start.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { opening, after, routeOfSetup, errorWords } from '../src/journey/screens/start/model.js';
import { createNameField, afterError, nameFromStorage, HELP, WORDS, takenWords } from '../src/journey/screens/name/model.js';
import { view as lookView, tap as lookTap, howWords, progressWords } from '../src/journey/screens/first_look/model.js';
import { updateView, offlineView, askView, needsAsk, startFraction, mb, RETRY_S } from '../src/journey/screens/loading/model.js';
import { ROOKIE, STATES } from '../src/journey/debug/states.js';
import { checkName } from '../src/net/journey_protocol.js';
import { STICKERS, CAMOS } from '../src/journey/data/looks.js';
import { checkForUpdate, downloadSize } from '../src/platform/live_update.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';

const online = (player) => ({ conn: 'online', player });

test('the order of a new device: no player is J01, then name, look, hangar', () => {
  assert.deepEqual(opening({ conn: 'connecting', player: null }), { wait: 'loading' });
  assert.deepEqual(opening(online(null)), { route: 'start' });
  assert.deepEqual(opening(online({ ...ROOKIE, setup: 'name' })), { route: 'name' });
  assert.deepEqual(after({ ...ROOKIE, setup: 'look' }), 'first_look');
  assert.deepEqual(after({ ...ROOKIE, setup: 'done' }), 'hangar');
});

test('stopped half way: the next launch goes on where it stopped, by the server\'s word', () => {
  assert.deepEqual(opening(online({ ...ROOKIE, setup: 'look' })), { route: 'first_look' });
  assert.deepEqual(opening(online({ ...ROOKIE, setup: 'name' })), { route: 'name' });
  // a player kept on the device with the first start open waits for the server, and never opens a step the server has left
  assert.deepEqual(opening({ conn: 'connecting', player: { ...ROOKIE, setup: 'look' } }), { wait: 'loading' });
  assert.equal(routeOfSetup('something new'), 'hangar', 'an unknown step never traps a player');
});

test('the second launch: a kept player goes straight to the hangar, also before the socket answers', () => {
  for (const conn of ['connecting', 'online', 'offline']) assert.deepEqual(opening({ conn, player: ROOKIE }), { route: 'hangar' });
});

test('without a connection and without a player: J00c, with its own words for maintenance', () => {
  assert.deepEqual(opening({ conn: 'offline', player: null }), { wait: 'offline' });
  assert.deepEqual(opening({ conn: 'maintenance', player: null }), { wait: 'maintenance' });
  assert.deepEqual(opening({ conn: 'old', player: null }), { wait: 'old' }, 'J00f, not J00c (#498)');
  assert.deepEqual(opening({ conn: 'old', player: { ...ROOKIE, setup: 'look' } }), { wait: 'old' });
  assert.deepEqual(opening({ conn: 'old', player: ROOKIE }), { route: 'hangar' });
  assert.equal(offlineView({ conn: 'maintenance' }).line, 'Back in a moment. We are working on the game.');
  assert.equal(offlineView({ conn: 'offline', seconds: 8 }).foot, 'It tries again by itself in 8 seconds.');
  assert.equal(offlineView({ seconds: 1 }).foot, 'It tries again by itself in 1 second.');
  assert.equal(RETRY_S, 10);
});

test('J00b: real megabytes, a question above 20 MB, and the iOS words', () => {
  const v = updateView({ done: 12.4e6, total: 30e6 });
  assert.equal(v.line, 'Downloading new assets · 12.4 of 30.0 MB');
  assert.equal(v.percent, 41);
  assert.match(v.foot, /starts by itself/);
  assert.match(updateView({ done: 1, total: 2, restart: true }).foot, /close the game and open it again/);
  assert.equal(updateView({}).fraction, 0);
  assert.equal(needsAsk(20e6), false);
  assert.equal(needsAsk(20.1e6), true);
  assert.match(askView(30e6).line, /30\.0 MB/);
  assert.equal(mb(1.25e6), '1.3');
  assert.ok(!/\d+\.\d+\.\d+/.test(JSON.stringify(v)), 'no version numbers');
});

test('J00a: the bar only goes up with the steps, and ends at 1', () => {
  assert.equal(startFraction({}), 0);
  assert.ok(startFraction({ files: 1 }) < startFraction({ files: 1, server: 1 }));
  assert.ok(Math.abs(startFraction({ files: 1, hangar: 1, server: 1, screen: 1 }) - 1) < 1e-9);
});

// --- the name ---

test('the rules of a name: 2 to 16 letters, digits or _; the helper text says so', () => {
  assert.equal(HELP, '2 to 16 letters, digits or _');
  assert.deepEqual(checkName('A'), { error: 'short' });
  assert.deepEqual(checkName('Ab'), { name: 'Ab' });
  assert.deepEqual(checkName('x'.repeat(16)), { name: 'x'.repeat(16) });
  assert.deepEqual(checkName('x'.repeat(17)), { error: 'long' });
  assert.deepEqual(checkName('Mar ten'), { error: 'chars' });
  assert.deepEqual(checkName('Mar-ten'), { error: 'chars' });
  assert.deepEqual(checkName('Mart_3'), { name: 'Mart_3' });
});

test('the server\'s errors become the design\'s words', () => {
  assert.equal(afterError('refused').message, 'This name is not allowed.');
  assert.equal(afterError('short').message, 'Too short');
  assert.equal(afterError('chars').message, 'Only letters, digits and _');
  const t = afterError('taken', { name: 'Marten', names: ['Marten_77', 'MartenTanks', 'Iron_Marten', 'extra'] });
  assert.equal(t.message, 'Marten is taken. How about one of these?');
  assert.equal(takenWords('Marten'), t.message);
  assert.deepEqual(t.names, ['Marten_77', 'MartenTanks', 'Iron_Marten']);
  assert.equal(t.canNext, false);
  for (const e of ['offline', 'timeout', 'rate', 'server']) { assert.ok(afterError(e).message.length > 5, e); assert.equal(afterError(e).canNext, false); }
  assert.equal(afterError('offline').waiting, true);
  assert.equal(afterError('rate').waiting, false);
  assert.ok(WORDS.rate);
});

function fieldWith(answers) {
  const asked = [], states = [], timers = new Map();
  let id = 0;
  const field = createNameField({
    check: (name) => { asked.push(name); return answers(name); }, onChange: (s) => states.push(s.status),
    timer: { set: (fn) => { timers.set(++id, fn); return id; }, clear: (t) => timers.delete(t) },
  });
  const fire = () => { for (const [k, fn] of [...timers]) { timers.delete(k); fn(); } };
  return { field, asked, states, fire, timers };
}

test('the field: typing asks after a pause, once, and Next works when the name is free', async () => {
  const { field, asked, fire } = fieldWith(async () => ({ ok: true, free: true }));
  for (const t of ['M', 'Ma', 'Mar', 'Mart', 'Marten']) field.input(t);
  assert.equal(asked.length, 0, 'nothing asked while typing');
  assert.equal(field.state.canNext, false);
  fire();
  assert.deepEqual(asked, ['Marten'], 'only the last text is asked');
  await new Promise((r) => setImmediate(r));
  assert.equal(field.state.status, 'free');
  assert.equal(field.state.canNext, true);
  field.input('Marten2');
  assert.equal(field.state.canNext, false, 'a new text is not free until it is checked');
});

test('the field: the form is judged at once and costs no ask', () => {
  const { field, asked, timers } = fieldWith(async () => ({ ok: true, free: true }));
  field.input('M');
  assert.equal(field.state.message, 'Too short');
  field.input('Ma rten');
  assert.equal(field.state.message, 'Only letters, digits and _');
  field.input('');
  assert.equal(field.state.status, 'idle');
  assert.equal(asked.length, 0);
  assert.equal(timers.size, 0);
});

test('the field: the last answer wins, even when an older one comes in later', async () => {
  const pending = {};
  const { field, fire } = fieldWith((name) => new Promise((r) => { pending[name] = r; }));
  field.input('Mart'); fire();
  field.input('Marten'); fire();
  pending.Marten({ ok: true, free: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(field.state.status, 'free');
  pending.Mart({ ok: false, error: 'taken', names: ['a1', 'b2', 'c3'] }); // late
  await new Promise((r) => setImmediate(r));
  assert.equal(field.state.status, 'free', 'the late answer about "Mart" is dropped');
  assert.equal(field.name, 'Marten');
});

test('the field: taken gives three names; refused, rate and offline get words; offline is asked again', async () => {
  let answer = { ok: false, error: 'taken', names: ['Marten_77', 'MartenTanks', 'Iron_Marten'] };
  const { field, asked } = fieldWith(async () => answer);
  field.input('Marten', { now: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(field.state.status, 'taken');
  assert.deepEqual(field.state.names, ['Marten_77', 'MartenTanks', 'Iron_Marten']);
  assert.equal(field.state.canNext, false);
  answer = { ok: false, error: 'refused' };
  field.input('Shit', { now: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(field.state.message, 'This name is not allowed.');
  answer = { ok: false, error: 'rate' };
  field.input('Marten', { now: true });
  await new Promise((r) => setImmediate(r));
  assert.match(field.state.message, /Too many tries/);
  answer = { ok: false, error: 'offline' };
  field.input('Marten', { now: true });
  await new Promise((r) => setImmediate(r));
  assert.match(field.state.message, /No connection/);
  const before = asked.length;
  answer = { ok: true, free: true };
  field.recheck();
  await new Promise((r) => setImmediate(r));
  assert.equal(asked.length, before + 1);
  assert.equal(field.state.status, 'free');
});

test('the field: an answer to Next is about the name that was sent, and never cancels a newer check', async () => {
  const { field, fire } = fieldWith(async () => ({ ok: true, free: true }));
  field.input('Marten', { now: true });
  await new Promise((r) => setImmediate(r));
  field.input('Marten2'); // typed on while Next was on its way
  field.apply('taken', { names: ['a1', 'b2', 'c3'] }, 'Marten');
  assert.equal(field.state.status, 'checking', 'the old answer is dropped');
  fire();
  await new Promise((r) => setImmediate(r));
  assert.equal(field.state.status, 'free', 'the newer check still lands');
  field.apply('taken', { names: ['a1', 'b2', 'c3'] }, 'Marten2');
  assert.equal(field.state.message, 'Marten2 is taken. How about one of these?');
});

test('errors of the first-start screens: maintenance and offline have their own words', () => {
  assert.equal(errorWords('maintenance'), 'Back in a moment. We are working on the game.');
  assert.equal(errorWords('offline'), 'No connection. Nothing changed.');
  assert.equal(errorWords('old'), 'Update the game first.');
  assert.equal(errorWords('rate'), 'Too many tries. Wait a minute.');
  assert.equal(errorWords('whatever'), 'That did not work. Try again.');
});

test('the field: a name from today\'s game is filled in, in the new form; a pre-journey name with a space or - gets _', () => {
  const store = (v) => ({ getItem: () => v });
  assert.equal(nameFromStorage(store(JSON.stringify({ name: 'Wren 9', avatar: 3 }))), 'Wren_9');
  assert.equal(nameFromStorage(store(JSON.stringify({ name: 'Kestrel-77', avatar: 3 }))), 'Kestrel_77');
  assert.equal(nameFromStorage(store(JSON.stringify({ name: 'Marten', avatar: 3 }))), 'Marten');
  assert.equal(nameFromStorage(store(null)), null);
  assert.equal(nameFromStorage(store('{broken')), null);
  assert.equal(nameFromStorage(null), null);
});

// --- the first look ---

test('J02b: six stickers and one camo are open, the rest says how to get it', () => {
  const s = { conn: 'online', player: ROOKIE };
  const v = lookView(s, { what: 'sticker' });
  assert.equal(v.tiles.length, STICKERS.length);
  assert.equal(v.tiles.filter((t) => !t.locked).length, 1, 'the made-up rookie owns only the anchor');
  const start = { ...ROOKIE, stickers: STICKERS.filter((x) => x.get.start).map((x) => x.id) };
  assert.equal(start.stickers.length, 6);
  assert.deepEqual(lookView({ conn: 'online', player: start }, {}).count, { have: 6, total: STICKERS.length });
  assert.equal(lookView({ conn: 'online', player: start }, { what: 'camo' }).count.have, 1);
  assert.equal(lookView(s, { what: 'camo' }).tiles.length, CAMOS.length);
  assert.equal(v.head.name, 'Anchor');
  assert.equal(v.head.line, 'Yours from the start');
});

test('J02b: a tap on an own look sets it at once; a locked one only shows how to get it', () => {
  const player = { ...ROOKIE, stickers: ['anchor', 'star'] };
  const s = { conn: 'online', player };
  assert.deepEqual(lookTap(s, { what: 'sticker' }, 'star'), { look: { sticker: 'star' }, inspect: null });
  assert.deepEqual(lookTap(s, { what: 'camo' }, 'woodland'), { look: { camo: 'woodland' }, inspect: null });
  assert.deepEqual(lookTap(s, { what: 'sticker' }, 'wolf'), { inspect: 'wolf' });
  assert.equal(lookTap(s, { what: 'sticker' }, 'nonsense'), null);
  const v = lookView(s, { what: 'sticker', inspect: 'wolf' });
  assert.equal(v.head.name, 'Wolf');
  assert.equal(v.head.line, 'On your Tour of Duty at 820 RP');
  assert.equal(v.head.locked, true);
  assert.equal(lookView(s, { what: 'sticker', inspect: 'star' }).head.name, 'Anchor', 'an own look is not inspected: the chosen one shows');
});

test('every look says how to get it, in words, for every rule', () => {
  for (const l of [...STICKERS, ...CAMOS]) {
    const words = howWords(l);
    assert.ok(words && !/undefined|NaN/.test(words), l.id);
  }
  assert.equal(howWords(STICKERS.find((l) => l.id === 'paw')), 'Win 10 battles');
  assert.equal(progressWords(STICKERS.find((l) => l.id === 'paw'), { rank: 1, stats: { won: 4 } }), '4 of 10');
  assert.equal(progressWords(STICKERS[0], ROOKIE), null);
});

test('every code of this part has a made-up state', () => {
  for (const code of ['J00a', 'J00b', 'J00c', 'J01', 'J02a', 'J02b', 'J02c']) assert.ok(STATES[code], code);
});

// --- J00b in the live update of the app ---

const LATEST = { bundleId: 'b'.repeat(16), protocol: PROTOCOL_VERSION, minShell: 1, url: 'https://host/app/files' };
const item = (href, checksum, sizeInBytes) => ({ href, checksum, sizeInBytes });
const OLD = [item('a.js', '1', 5e6), item('b.js', '2', 5e6), item('c.png', '3', 30e6)];
const NEW = [item('a.js', '1', 5e6), item('b.js', '9', 8e6), item('c.png', '3', 30e6), item('d.js', '4', 2e6)];

function plugin({ fail = false, events = [] } = {}) {
  const calls = [];
  return {
    calls,
    async getCurrentBundle() { return { bundleId: 'a'.repeat(16) }; }, async getBlockedBundles() { return { bundleIds: [] }; }, async getVersionCode() { return { versionCode: '1' }; },
    async addListener(name, fn) { calls.push(['addListener', name]); this.fn = fn; return { remove: async () => { calls.push(['remove']); } }; },
    async downloadBundle() { calls.push(['downloadBundle']); for (const e of events) this.fn(e); if (fail) throw new Error('no'); },
    async setNextBundle() { calls.push(['setNextBundle']); },
  };
}
const opts = (LiveUpdate, update, manifest = NEW) => ({
  LiveUpdate, update, protocol: PROTOCOL_VERSION, base: 'https://host',
  fetchJson: async (url) => (url.endsWith('latest.json') ? LATEST : manifest), fetchText: async () => JSON.stringify(OLD),
});

test('J00b: the size is what the new manifest has that the running one has not', async () => {
  assert.equal(await downloadSize({ fetchJson: async () => NEW, fetchText: async () => JSON.stringify(OLD), url: 'u' }), 10e6, 'b.js changed and d.js is new');
  assert.equal(await downloadSize({ fetchJson: async () => NEW, fetchText: async () => { throw new Error('no'); }, url: 'u' }), 45e6, 'the running manifest is unknown: all of it');
  assert.equal(await downloadSize({ fetchJson: async () => { throw new Error('no'); }, fetchText: async () => '[]', url: 'u' }), null, 'unknown: the page asks anyway');
});

test('J00b: a small download shows its progress and ends; nothing is asked', async () => {
  const log = [];
  const LiveUpdate = plugin({ events: [{ downloadedBytes: 4e6, totalBytes: 10e6 }] });
  const update = { askAbove: 20e6, decided: () => log.push('decided'), confirm: async () => { log.push('asked'); return true; }, begin: (b) => log.push(['begin', b.total]), progress: (p) => log.push(['progress', p.done, p.total]), end: (h) => log.push(['end', h]) };
  const r = await checkForUpdate(opts(LiveUpdate, update));
  assert.equal(r.action, 'download');
  assert.deepEqual(log, ['decided', ['begin', 10e6], ['progress', 4e6, 10e6], ['progress', 10e6, 10e6], ['end', 'done']]);
  assert.deepEqual(LiveUpdate.calls.map((c) => c[0]), ['addListener', 'downloadBundle', 'remove', 'setNextBundle']);
});

test('J00b: above 20 MB it asks first; not now downloads nothing; a failed download ends as failed', async () => {
  const big = [item('a.js', '1', 5e6), item('x.bin', '7', 25e6)];
  const log = [];
  let yes = false;
  const update = { askAbove: 20e6, decided() {}, confirm: async (bytes) => { log.push(['asked', bytes]); return yes; }, begin() {}, progress() {}, end: (h) => log.push(['end', h]) };
  const declined = plugin();
  assert.equal((await checkForUpdate(opts(declined, update, big))).action, 'none');
  assert.deepEqual(log, [['asked', 25e6], ['end', 'declined']]);
  assert.ok(!declined.calls.some((c) => c[0] === 'downloadBundle'), 'not now: nothing downloaded');
  yes = true; log.length = 0;
  const failing = plugin({ fail: true });
  assert.equal((await checkForUpdate(opts(failing, update, big))).action, 'none');
  assert.deepEqual(log, [['asked', 25e6], ['end', 'failed']]);
  assert.ok(failing.calls.some((c) => c[0] === 'remove'), 'the listener is taken off after a failure too');
});

test('J00b: an unknown size asks too', async () => {
  const asked = [];
  const update = { askAbove: 20e6, decided() {}, confirm: async (b) => { asked.push(b); return false; }, end() {} };
  const o = opts(plugin(), update);
  o.fetchJson = async (url) => (url.endsWith('latest.json') ? LATEST : 'not a manifest');
  assert.equal((await checkForUpdate(o)).action, 'none');
  assert.deepEqual(asked, [null]);
  assert.match(askView(null).line, /big download/);
});

test('without an `update` the download goes as it always did', async () => {
  const LiveUpdate = plugin();
  const r = await checkForUpdate({ LiveUpdate, protocol: PROTOCOL_VERSION, base: 'https://host', fetchJson: async () => LATEST });
  assert.equal(r.action, 'download');
  assert.deepEqual(LiveUpdate.calls.map((c) => c[0]), ['downloadBundle', 'setNextBundle']);
});
