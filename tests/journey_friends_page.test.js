// The page's side of friends and challenges (#399): src/journey/friends.js with the real store, and what the screens show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, followLink } from '../src/journey/store.js';
import { createFakeLink } from '../src/journey/debug/fake_link.js';
import { ROOKIE } from '../src/journey/debug/states.js';
import { createFriendsFlow, INVITE_KEY, NEWS_MS, RATE_MS, SAY, asking } from '../src/journey/friends.js';
import { view, question, agoText } from '../src/journey/screens/friends/model.js';
import { view as hangarView } from '../src/journey/screens/hangar/model.js';
import { shareLink } from '../src/platform/share.js';

const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); await new Promise((r) => { setImmediate(r); }); };
const friend = (over = {}) => ({ id: 'b', name: 'Raven', rank: 2, state: 'hangar', seen: 0, challenge: null, ...over });
const ask = (over = {}) => ({ state: 'ask', first: true, now: true, ago: 0, ...over });

function rig({ friends = [], player = ROOKIE, kept = null, answers = {}, box = new Map(kept ? [[INVITE_KEY, kept]] : []), t = 0 } = {}) {
  const env = { t, box, waits: [], toasts: [], errors: [], dialogs: [], battleFree: true, dialogFree: true };
  env.storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) };
  env.store = createStore();
  env.link = createFakeLink({ 'friends.get': () => ({ ok: true, friends }), 'challenge.answer': () => ({ ok: true, state: 'battle' }), ...answers });
  followLink(env.store, env.link, { now: () => env.t });
  env.router = { current: null, dialog(route, params) { env.dialogFree = false; env.router.current = { route }; return new Promise((r) => { env.dialogs.push({ route, params, answer(v = null) { env.dialogFree = true; env.router.current = null; r(v); } }); }); }, back() { env.dialogs.at(-1).answer(); } };
  env.flow = createFriendsFlow({ store: env.store, link: env.link, router: env.router, storage: env.storage, toast: (t) => env.toasts.push(t), onError: (e) => env.errors.push(e), now: () => env.t, wall: () => 1e12 + env.t, wait: (fn, ms) => env.waits.push({ fn, at: env.t + ms }), free: { battle: () => env.battleFree, dialog: () => env.dialogFree } });
  env.welcome = async (p = player) => { env.link.say('welcome', { state: 'hub', player: p }); await settle(); };
  env.asked = (what) => env.link.asked.filter((a) => a.do === what).map((a) => a.args);
  env.pass = async (ms) => { env.t += ms; for (const w of env.waits.filter((x) => x.at <= env.t)) { env.waits.splice(env.waits.indexOf(w), 1); w.fn(); } await settle(); };
  env.push = async (f) => { env.link.say('friend', { friend: f }); await settle(); };
  return env;
}

test('the server hears whether the app is in front: after every welcome, and at each change', async () => {
  const env = rig();
  env.flow.front(false);
  assert.deepEqual(env.asked('app.front'), [], 'not before there is a player');
  await env.welcome();
  assert.deepEqual(env.asked('app.front'), [{ front: false }]);
  env.flow.front(true); env.flow.front(true);
  assert.deepEqual(env.asked('app.front').at(-1), { front: true });
  assert.equal(env.asked('app.front').length, 2);
  env.link.say('conn', 'offline');
  await env.welcome();
  assert.equal(env.asked('app.front').length, 3, 'a new connection knows nothing');
  const young = rig({ player: null });
  await young.welcome();
  assert.equal(young.asked('app.front').length, 0);
  young.store.setPlayer(ROOKIE);
  await settle();
  assert.equal(young.asked('app.front').length, 1, 'a player made on this connection');
});

test('a challenge asks once for each yes; its answer goes to the server', async () => {
  const env = rig();
  await env.welcome();
  await env.push(friend({ challenge: ask() }));
  assert.deepEqual([env.dialogs.length, env.dialogs[0].route], [1, 'challenge']);
  await env.push(friend({ challenge: ask(), state: 'battle' }));
  assert.equal(env.dialogs.length, 1);
  env.dialogs[0].answer(true);
  await settle();
  assert.deepEqual(env.asked('challenge.answer'), [{ friend: 'b', yes: true }]);
  assert.deepEqual(env.toasts, [], 'a battle says enough');
  const put = rig();
  await put.welcome();
  await put.push(friend({ challenge: ask() }));
  put.dialogs[0].answer();
  await settle();
  put.t += 60000;
  await put.push(friend({ challenge: ask({ ago: 60 }) }));
  assert.equal(put.dialogs.length, 1, 'put away: not again for the same yes');
  assert.equal(asking(put.store.get().friends), 1, 'it stays on the people button');
  assert.equal(hangarView(put.store.get()).asking, 1);
  await put.push(friend({ challenge: ask({ first: false }) }));
  assert.equal(put.dialogs.length, 2, 'ready again: asked again');
  assert.equal(put.asked('challenge.answer').length, 0);
});

test('"Not now", and challenged again within seconds: the question comes again', async () => {
  const env = rig();
  await env.welcome();
  await env.push(friend({ challenge: ask() }));
  env.dialogs[0].answer(false);
  await settle();
  await env.push(friend({ challenge: null }));
  env.t += 2000;
  await env.push(friend({ challenge: ask() }));
  assert.equal(env.dialogs.length, 2);
});

test('never over a battle or another dialog; it waits', async () => {
  const env = rig();
  env.battleFree = false;
  await env.welcome();
  await env.push(friend({ challenge: ask() }));
  env.link.say('friend.news', { what: 'no', name: 'Heron' });
  assert.deepEqual([env.dialogs.length, env.toasts.length], [0, 0]);
  env.battleFree = true; env.dialogFree = false;
  env.flow.check();
  assert.equal(env.dialogs.length, 0);
  env.dialogFree = true;
  env.flow.check();
  assert.equal(env.dialogs.length, 1);
  assert.deepEqual(env.toasts, [SAY.no('Heron')]);
});

test('taken back while it is open: the question goes, without an answer', async () => {
  const env = rig();
  await env.welcome();
  await env.push(friend({ challenge: ask() }));
  await env.push(friend());
  assert.equal(env.router.current, null);
  assert.equal(env.asked('challenge.answer').length, 0);
  env.link.say('friend', { gone: 'b' });
  assert.deepEqual(env.store.get().friends, []);
});

test('a link waits for a name and a look, and for a connection; then it is used once', async () => {
  let state = 'offline';
  const env = rig({ player: { ...ROOKIE, setup: 'look' }, answers: { 'invite.open': () => (state === 'offline' ? { ok: false, error: 'offline' } : { ok: true, fresh: true, state: 'asked', friend: { id: 'm', name: 'Marten', rank: 1 } }) } });
  assert.equal(env.flow.open('<bad>'), false);
  assert.equal(env.flow.open('abcdefghijkl'), true);
  await env.welcome();
  assert.equal(env.asked('invite.open').length, 0);
  env.store.setPlayer({ ...ROOKIE, rev: 2 });
  await settle();
  assert.equal(env.asked('invite.open').length, 1);
  assert.equal(env.storage.getItem(INVITE_KEY), 'abcdefghijkl', 'the answer never came');
  state = 'online';
  env.link.say('conn', 'connecting');
  await env.welcome({ ...ROOKIE, rev: 2 });
  assert.deepEqual(env.toasts, ['You and Marten are friends. Marten has been challenged.']);
  assert.equal(env.storage.getItem(INVITE_KEY), null);
  await env.welcome({ ...ROOKIE, rev: 2 });
  assert.equal(env.asked('invite.open').length, 2);
  const later = rig({ kept: 'abcdefghijkl', answers: { 'invite.open': () => ({ ok: false, error: 'no-invite' }) } }); // the app was closed in between
  await later.welcome();
  assert.deepEqual(later.toasts, ['This invite no longer works.']);
});

test('what came of a tap is said; an old server without friends leaves the list unknown', async () => {
  for (const [state, text] of [['asked', 'Raven has been challenged.'], ['busy', 'Raven is in a battle. You will hear when Raven is free.'], ['told', 'Raven will hear that you are ready.']]) {
    const env = rig({ answers: { 'challenge.send': () => ({ ok: true, state }) } });
    await env.welcome();
    await env.flow.challenge(friend());
    assert.deepEqual(env.toasts, [text]);
  }
  const old = rig({ answers: { 'friends.get': () => ({ ok: false, error: 'unknown-ask' }), 'challenge.send': () => ({ ok: false, error: 'rate' }) } });
  await old.welcome();
  assert.equal(old.store.get().friends, null);
  await old.flow.challenge(friend());
  assert.deepEqual(old.errors, ['rate']);
});

test('the list: who is ready first, then who is there, in a battle, and the rest by last seen', () => {
  const f = (id, over) => friend({ id, name: id, at: 0, ...over });
  const v = view({ conn: 'online', friends: [f('old', { state: 'away', seen: 9e5 }), f('new', { state: 'away', seen: 7200 }), f('busy', { state: 'battle' }), f('here'), f('ready', { challenge: ask() }), f('wait', { challenge: ask({ state: 'waiting' }) })] }, 0);
  assert.deepEqual(v.rows.map((r) => r.id), ['ready', 'here', 'wait', 'busy', 'new', 'old']);
  assert.deepEqual(v.rows.map((r) => r.action), ['play', 'challenge', null, 'challenge', 'challenge', 'challenge']);
  assert.deepEqual([v.rows[0].line, v.rows[4].line, v.rows[5].line], ['Ready to play now', 'Last seen 2 hours ago', 'Last seen 10 days ago']);
  assert.equal(view({ conn: 'online', friends: null }, 0).known, false);
  assert.equal(view({ conn: 'online', friends: [] }, 0).empty, true);
  assert.deepEqual([0, 60, 3599, 3600, 86400].map(agoText), ['just now', '1 minute ago', '59 minutes ago', '1 hour ago', '1 day ago']);
});

test('the question: who began, and since when the other one is ready', () => {
  const wall = new Date(2026, 11, 22, 20, 30).getTime();
  assert.deepEqual([question(friend({ at: 0, challenge: ask() }), { now: 0, wall })].map((q) => [q.title, q.line]), [['You are challenged', 'Gunner · ready to play now']]);
  const q = question(friend({ at: 0, challenge: ask({ first: false, now: false, ago: 900 }) }), { now: 60000, wall });
  assert.deepEqual([q.title, q.line], ['Ready to play', 'Gunner · was ready at 20:14']);
});

test('sharing: the sheet, closed without a word, else a copy', async () => {
  const g = (navigator) => ({ location: { origin: 'http://x' }, navigator });
  let got;
  assert.equal(await shareLink('abc', g({ share: async (o) => { got = o; } })), 'shared');
  assert.deepEqual([got.url, got.text], ['http://x/i/abc', 'Play Wolfram Valley with me']);
  assert.equal(await shareLink('abc', g({ share: () => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })) })), 'closed');
  assert.equal(await shareLink('abc', g({ clipboard: { writeText: async (t) => { got = t; } } })), 'copied');
  assert.equal(got, 'http://x/i/abc');
  assert.equal(await shareLink('abc', g({})), 'failed');
});

test('the news of one battle is told once, also when it comes again after a new connection', async () => {
  const env = rig();
  await env.welcome();
  for (const battle of ['x', 'x', 'y']) env.link.say('friend.news', { what: 'fell', name: 'Raven', battle });
  await env.pass(NEWS_MS);
  assert.deepEqual(env.toasts, [SAY.fell(), SAY.fell()]);
});

test('news of a battle long: each is said, one after the other', async () => {
  const env = rig();
  await env.welcome();
  env.battleFree = false;
  for (const name of ['Heron', 'Osprey']) env.link.say('friend.news', { what: 'no', name });
  assert.deepEqual(env.toasts, []);
  env.battleFree = true;
  env.flow.check(); env.flow.check();
  assert.deepEqual(env.toasts, [SAY.no('Heron')]);
  await env.pass(NEWS_MS);
  assert.deepEqual(env.toasts, [SAY.no('Heron'), SAY.no('Osprey')]);
});

test('a question put away does not come back when the app starts again; a new yes does', async () => {
  const one = rig({ friends: [friend({ challenge: ask() })] });
  await one.welcome();
  one.dialogs[0].answer();
  await settle();
  const two = rig({ box: one.box, t: 600000, friends: [friend({ challenge: ask({ now: false, ago: 600 }) })] });
  await two.welcome();
  assert.deepEqual([two.dialogs.length, asking(two.store.get().friends)], [0, 1]);
  await two.push(friend({ challenge: ask({ first: false }) }));
  assert.equal(two.dialogs.length, 1);
});

test('a link that brings the app to the front: the server first hears that the player is there', async () => {
  const env = rig({ answers: { 'invite.open': () => ({ ok: true, state: 'asked', fresh: true, friend: { name: 'Raven' } }) } });
  await env.welcome();
  env.flow.front(false);
  env.flow.open('abcDEF234567');
  await settle();
  assert.equal(env.asked('invite.open').length, 0);
  env.flow.front(true);
  await settle();
  assert.deepEqual(env.link.asked.map((a) => a.do).slice(-2), ['app.front', 'invite.open']);
});

test('too many links: said once, and tried again by itself later', async () => {
  let rate = true;
  const env = rig({ kept: 'abcDEF234567', answers: { 'invite.open': () => (rate ? { ok: false, error: 'rate' } : { ok: true, state: 'asked', fresh: true, friend: { name: 'Raven' } }) } });
  await env.welcome();
  for (let i = 0; i < 5; i++) { env.flow.check(); await settle(); }
  assert.deepEqual([env.asked('invite.open').length, env.errors], [1, ['rate']]);
  rate = false;
  await env.pass(RATE_MS);
  assert.deepEqual([env.asked('invite.open').length, env.flow.pending], [2, null]);
});

test('a question over a search: what came of it is there to wait for; a battle found meanwhile puts it off', async () => {
  const env = rig();
  await env.welcome();
  await env.push(friend({ challenge: ask() }));
  const { asked } = env.flow;
  env.dialogs[0].answer(true);
  assert.equal((await asked).state, 'battle');
  assert.equal(env.flow.asked, null);
  const late = rig();
  await late.welcome();
  await late.push(friend({ challenge: ask() }));
  late.router.back = () => late.dialogs.at(-1).answer(null);
  late.flow.hide();
  late.battleFree = false;
  await settle();
  assert.deepEqual([late.dialogs.length, late.asked('challenge.answer').length], [1, 0]);
  late.battleFree = true;
  late.flow.check();
  assert.equal(late.dialogs.length, 2, 'again after the battle');
});

test('the link was sent (#434): the hangar with a word, once the app is back on the screen; elsewhere only the word', async () => {
  const env = rig();
  let home = 0;
  env.router.home = () => { home++; env.router.current = { route: 'hangar' }; };
  await env.welcome();
  env.router.current = { route: 'friends' };
  env.flow.shared();
  assert.deepEqual([home, env.toasts], [1, ['Invite sent. You will be notified when your friend is in.']]);
  env.router.current = { route: 'friends' };
  env.flow.front(false); // in the chat app
  env.flow.shared();
  assert.deepEqual([home, env.toasts.length], [2, 1]);
  env.flow.front(true);
  env.flow.front(false); env.flow.front(true);
  assert.equal(env.toasts.length, 2, 'said once');
  env.router.current = { route: 'challenge' };
  env.flow.shared();
  assert.deepEqual([home, env.toasts.length], [2, 3]);
});

test('busy (#112): from the question until the battle of the yes is found, so no update reloads the app in between', async () => {
  let reply;
  const env = rig({ friends: [friend({ challenge: ask() })], answers: { 'challenge.answer': () => new Promise((r) => { reply = r; }) } });
  assert.equal(env.flow.busy, false);
  await env.welcome();
  assert.equal(env.flow.busy, true, 'the question is open');
  env.dialogs[0].answer(true); await settle();
  assert.equal(env.flow.busy, true, 'the yes is on its way');
  reply({ ok: true, state: 'battle' }); await settle();
  assert.equal(env.flow.busy, true, 'the battle comes');
  env.t += 5000;
  assert.equal(env.flow.busy, false, 'it did not come');
});
