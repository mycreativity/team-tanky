import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, followLink, isPlayer } from '../src/journey/store.js';
import { createActions } from '../src/journey/actions.js';
import { createFakeLink } from '../src/journey/debug/fake_link.js';
import { ROOKIE, COMMANDER, STATES } from '../src/journey/debug/states.js';
import { RANKS, rankInfo } from '../src/journey/data/ranks.js';
import { createPlayers } from '../server/journey/players.js';
import { testDb } from './helpers/db.js';
import { toPlayer } from '../server/journey/ask.js';
import { existsSync } from 'node:fs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
function setup(answers) {
  const errors = [], storage = memory(), store = createStore({ storage }), link = createFakeLink(answers);
  followLink(store, link, { now: () => 1000 });
  link.say('welcome', { state: 'hub', player: ROOKIE, catalog: { rev: 1 }, battle: null, results: [] });
  return { store, link, errors, storage, actions: createActions({ store, link, onError: (e, what) => errors.push([e, what]) }) };
}
const other = [null, 'buggy', null, null, null, null];

test('a loadout shows at once; the answer takes its place', async () => {
  let answer;
  const { store, actions } = setup({ 'loadout.set': () => new Promise((r) => { answer = r; }) });
  const done = actions.setLoadout(other);
  assert.deepEqual(store.get().player.loadout, other);
  answer({ ok: true, player: { ...ROOKIE, rev: 2, loadout: other } });
  assert.equal((await done).ok, true);
  assert.equal(store.get().player.rev, 2);
});

test('an error puts the old state back and says so', async () => {
  const { store, actions, errors } = setup({ 'loadout.set': () => ({ ok: false, error: 'not-owned' }) });
  await actions.setLoadout(other);
  assert.deepEqual(store.get().player.loadout, ROOKIE.loadout);
  assert.deepEqual(errors, [['not-owned', 'loadout.set']]);
});

test('two changes at once: the first answer does not undo the second', async () => {
  const open = [];
  const { store, actions } = setup({ 'loadout.set': () => new Promise((r) => open.push(r)) });
  const second = ['light', null, null, null, null, null];
  const a = actions.setLoadout(other), b = actions.setLoadout(second);
  open[0]({ ok: true, player: { ...ROOKIE, rev: 2, loadout: other } }); await a;
  assert.deepEqual(store.get().player.loadout, second);
  open[1]({ ok: false, error: 'timeout' }); await b;
  assert.deepEqual(store.get().player.loadout, other);
});

test('an older player is ignored; another player replaces everything', async () => {
  const { store, link } = setup();
  link.say('player', { player: { ...ROOKIE, rev: 5, parts: 50 } });
  link.say('player', { player: { ...ROOKIE, rev: 4, parts: 10 } });
  assert.equal(store.get().player.parts, 50);
  link.say('player', { player: { ...COMMANDER, id: 'p2', rev: 1 } });
  assert.equal(store.get().player.parts, 1240);
});

test('offline: nothing is sent and nothing changes', async () => {
  const { store, link, actions, errors } = setup();
  link.say('conn', 'offline');
  assert.deepEqual(await actions.setLoadout(other), { ok: false, error: 'offline' });
  assert.deepEqual(await actions.buyLook('patchwork'), { ok: false, error: 'offline' });
  assert.deepEqual(store.get().player.loadout, ROOKIE.loadout);
  assert.equal(link.asked.length, 0);
  assert.equal(errors.length, 1);
});

test('buying a camo waits: busy while it runs, a second tap sends nothing, and the price goes along (#487)', async () => {
  let answer;
  const { store, link, actions } = setup({ 'look.buy': () => new Promise((r) => { answer = r; }) });
  const first = actions.buyLook('patchwork');
  assert.equal(store.get().busy, 'buy:patchwork');
  assert.equal((await actions.buyLook('patchwork')).error, 'busy');
  answer({ ok: true, player: { ...ROOKIE, rev: 2, camos: ['woodland', 'patchwork'] } }); await first;
  assert.equal(store.get().busy, null);
  assert.deepEqual(store.get().player.camos, ['woodland', 'patchwork']);
  assert.equal(link.asked.length, 1);
  assert.equal(JSON.stringify(link.asked[0]).includes('"price":300'), true, 'the server refuses another price than the one shown');
  assert.equal(actions.buy, undefined, 'units are not for sale');
});

test('maintenance says nothing about the player', async () => {
  const { store, link } = setup();
  link.say('welcome', { state: 'maintenance', player: null });
  assert.equal(store.get().conn, 'maintenance');
  assert.equal(store.get().player.name, 'Marten');
});

test('search, found, countdown, result', async () => {
  const { store, link } = setup();
  link.say('search', { state: 'searching', elapsed: 3 });
  assert.deepEqual(store.get().search, { state: 'searching', elapsed: 3, at: 1000 });
  link.say('found', { battle: 'b1', level: 'valley_01', side: 1, me: {}, foe: { name: 'Kestrel_77' } });
  assert.equal(store.get().search, null);
  assert.equal(store.get().battle.phase, 'found');
  assert.equal(store.get().battle.id, 'b1');
  link.say('countdown', { battle: 'b0', ms: 3000 });
  assert.equal(store.get().battle.phase, 'found', 'a countdown of another battle');
  link.say('countdown', { battle: 'b1', ms: 3000 });
  assert.equal(store.get().battle.endsAt, 4000);
  link.say('result', { id: 'b1', outcome: 'win' });
  assert.equal(store.get().battle, null);
  assert.deepEqual(store.get().results.map((r) => r.id), ['b1']);
});

test('listeners hear only their own change, and stop', async () => {
  const { store } = setup();
  const heard = [];
  const off = store.on((s) => s.player?.parts, (v) => heard.push(v));
  store.set({ busy: 'x' });
  store.setPlayer({ ...ROOKIE, rev: 2, parts: 7 });
  off();
  store.setPlayer({ ...ROOKIE, rev: 3, parts: 8 });
  assert.deepEqual(heard, [7]);
});

test('the last player is kept on the device, without the open changes', async () => {
  const { storage, actions } = setup({ 'loadout.set': () => new Promise(() => {}) });
  actions.setLoadout(other);
  const next = createStore({ storage });
  assert.deepEqual(next.get().player.loadout, ROOKIE.loadout);
  assert.equal(next.get().conn, 'connecting');
  storage.setItem('wolfram.player', '{broken');
  assert.equal(createStore({ storage }).get().player, null);
});

test('a kept player that misses a field a screen reads is dropped', async (t) => {
  const players = createPlayers(await testDb(t));
  const real = JSON.parse(JSON.stringify(toPlayer((await players.create({ token: 'a_token_for_this_test', name: 'Marten', setup: 'look' })).player)));
  const kept = (p) => { const storage = memory(); storage.setItem('wolfram.player', JSON.stringify(p)); return createStore({ storage }).get().player; };
  for (const p of [real, ROOKIE, COMMANDER]) { assert.ok(isPlayer(p)); assert.deepEqual(kept(p), JSON.parse(JSON.stringify(p))); }
  // One kept by the app of before #452 has no loopAt, which no screen reads, and no counts (#472), which count as 0; one of before #503 has no emotes, which are none until the welcome.
  for (const field of Object.keys(real).filter((f) => !['loopAt', 'counts', 'emotes'].includes(f))) { const { [field]: gone, ...rest } = real; assert.equal(kept(rest), null, `without ${field}`); }
  for (const wrong of [{ loadout: ['light'] }, { news: {} }, { stats: { battles: 1 } }, { rank: '5' }, { units: null }]) assert.equal(kept({ ...real, ...wrong }), null, JSON.stringify(wrong));
  for (const p of [null, 5, 'x', []]) assert.equal(kept(p), null);
});

test('fifteen ranks, each with a figure and a portrait on disk', async () => {
  assert.equal(RANKS.length, 15);
  assert.equal(rankInfo(7).name, 'Commander');
  assert.equal(rankInfo(99).name, 'General');
  for (const r of RANKS) for (const f of [r.figure, r.portrait]) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
});

test('every made-up state has a player with six places', async () => {
  for (const [code, s] of Object.entries(STATES)) if (!s.loading && s.state.player !== null) assert.equal(s.state.player.loadout.length, 6, code); // J00 are no screen; J01 is a device without a player
});

test('a catalog push older than the one held is kept out (#270)', async () => {
  const { store, link } = setup({});
  link.say('catalog', { catalog: { rev: 3 } });
  link.say('catalog', { catalog: { rev: 2 } });
  assert.equal(store.get().catalog.rev, 3);
  link.say('catalog', { catalog: { rev: 4 } });
  assert.equal(store.get().catalog.rev, 4);
});
