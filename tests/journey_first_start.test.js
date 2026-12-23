// The first start on a real server (#273): the order of the screens as the page's own link, store, actions and model walk it, with a
// temporary player file. New device: J00a (connecting), J01, J02a, J02b, hangar. Second launch (the server restarted): hangar at once.
// Stopped half way: the next launch goes on where it stopped. Names: taken gives three, refused and short get their words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { testDb, testSchema } from './helpers/db.js';
import { startServer } from '../server/main.js';
import { connectGame } from '../src/net/client.js';
import { createLink } from '../src/journey/link.js';
import { createStore, followLink } from '../src/journey/store.js';
import { createActions } from '../src/journey/actions.js';
import { opening, after } from '../src/journey/screens/start/model.js';
import { createNameField } from '../src/journey/screens/name/model.js';
import { view as lookView, tap as lookTap } from '../src/journey/screens/first_look/model.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const level = fixtureLevel();
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const quiet = { document: null, navigator: null, window: null };
const until = (store, ok) => new Promise((resolve) => { if (ok(store.get())) { resolve(); return; } const off = store.on((s) => ok(s), (v) => { if (v) { off(); resolve(); } }); });
/** The server has answered the check of the name in `field`; when it never does, the test says so. */
async function answered(field) {
  for (const stop = Date.now() + 30000; field.state.status === 'checking';) { assert.ok(Date.now() < stop, 'the server never answered the name check'); await new Promise((r) => setTimeout(r, 5)); }
}

/** A launch of the page: the store, the actions and the first screen they decide on. The device's storage is what stays between launches. */
async function launch(url, deviceStorage) {
  const storage = deviceStorage;
  const link = createLink({ url, connect: connectGame, WebSocket, storage, ...quiet });
  const store = createStore({ storage });
  followLink(store, link);
  const actions = createActions({ store, link });
  const seen = [opening(store.get())];
  await until(store, (s) => s.conn !== 'connecting');
  return { link, store, actions, seen, first: opening(store.get()) };
}

test('a new device: J00a, J01, J02a, J02b, hangar; the second launch: J00a, hangar', async (t) => {
  const place = await testSchema(t);
  const serve = () => startServer({ port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: 'valley_01', seed: 1, log: () => {}, db: place.open() });
  let server = await serve();
  const device = memory(); // the token stays on the phone
  const open = [];
  t.after(async () => { for (const l of open) l.close(); await server.close(); });

  // J00a: the page is connecting; nothing is decided
  let page = await launch(`ws://127.0.0.1:${server.port}/ws`, device);
  open.push(page.link);
  assert.deepEqual(page.seen[0], { wait: 'loading' }, 'J00a while the socket is not answered');
  assert.deepEqual(page.first, { route: 'start' }, 'J01: the server has no player for this device');

  // J01: Start the game makes the player, with a call sign of the server
  const made = await page.actions.createPlayer();
  assert.equal(made.ok, true);
  const sign = page.store.get().player.name;
  assert.match(sign, /^[A-Za-z0-9_]{2,16}$/);
  assert.equal(page.store.get().player.setup, 'name');
  assert.equal(after(page.store.get().player), 'name', 'J02a');

  // J02a: the field; the call sign is free for its owner; a taken name gets three suggestions, a bad one its words
  const states = [];
  const field = createNameField({ check: (n) => page.actions.checkName(n), onChange: (s) => states.push(s) });
  field.input(sign, { now: true });
  await answered(field);
  assert.equal(field.state.status, 'free', `the call sign ${sign} is free for its owner: ${JSON.stringify(states)}`);
  field.input('Sh1t', { now: true });
  await answered(field);
  assert.equal(field.state.message, 'This name is not allowed.');
  field.input('M', { now: true });
  assert.equal(field.state.message, 'Too short');
  field.input('Mar ten', { now: true });
  assert.equal(field.state.message, 'Only letters, digits and _');

  // another player takes "Marten": J02c
  const other = await launch(`ws://127.0.0.1:${server.port}/ws`, memory());
  open.push(other.link);
  assert.equal((await other.actions.createPlayer()).ok, true);
  assert.equal((await other.actions.setName('Marten')).ok, true);
  field.input('Marten', { now: true });
  await answered(field);
  assert.equal(field.state.status, 'taken');
  assert.equal(field.state.names.length, 3);
  assert.equal(field.state.canNext, false);
  assert.equal(field.state.message, 'Marten is taken. How about one of these?');
  assert.equal((await page.actions.setName('Marten')).error, 'taken', 'Next cannot be forced');
  assert.equal(page.store.get().player.setup, 'name');

  // a suggestion is one tap away, and free
  const pick = field.state.names[0];
  field.input(pick, { now: true });
  await answered(field);
  assert.equal(field.state.canNext, true);
  const named = await page.actions.setName(pick);
  assert.equal(named.ok, true);
  assert.equal(page.store.get().player.name, pick);
  assert.equal(after(page.store.get().player), 'first_look', 'J02b');

  // J02b: six stickers and one camo; a tap shows at once and is saved; locked ones only explain
  const v = lookView(page.store.get(), { what: 'sticker' });
  assert.equal(v.tiles.filter((x) => !x.locked).length, 6);
  assert.equal(lookView(page.store.get(), { what: 'camo' }).tiles.filter((x) => !x.locked).length, 1);
  const star = v.tiles.find((x) => !x.locked && !x.selected);
  const set = page.actions.setLook(lookTap(page.store.get(), { what: 'sticker' }, star.id).look);
  assert.equal(page.store.get().player.sticker, star.id, 'at once, before the answer');
  assert.equal((await set).ok, true);
  assert.deepEqual(lookTap(page.store.get(), { what: 'sticker' }, 'dragon'), { inspect: 'dragon' });
  assert.equal((await page.actions.setLook({ sticker: 'dragon' })).error, 'locked');
  assert.equal(page.store.get().player.sticker, star.id, 'a refused look is taken back');

  // stopped half way: the app is closed on J02b, the next launch goes on there
  page.link.close();
  page = await launch(`ws://127.0.0.1:${server.port}/ws`, device);
  open.push(page.link);
  assert.deepEqual(page.first, { route: 'first_look' });
  assert.equal(page.store.get().player.sticker, star.id, 'the sticker was kept');

  // To the hangar
  assert.equal((await page.actions.setupDone('look')).ok, true);
  assert.equal(page.store.get().player.setup, 'done');
  assert.equal(after(page.store.get().player), 'hangar');

  // the second launch, after a restart of the server: straight to the hangar, also before the socket answers (the player is kept)
  page.link.close();
  await server.close();
  server = await serve();
  const second = createStore({ storage: device });
  assert.deepEqual(opening(second.get()), { route: 'hangar' }, 'J00a, hangar: nothing to wait for');
  const again = await launch(`ws://127.0.0.1:${server.port}/ws`, device);
  open.push(again.link);
  assert.deepEqual(again.first, { route: 'hangar' });
  assert.equal(again.store.get().player.name, pick);
});

test('a name from today\'s game that is free is taken as it is; the server stores it as the player\'s name', async (t) => {
  const server = await startServer({ port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: 'valley_01', seed: 1, log: () => {}, db: await testDb(t) });
  const page = await launch(`ws://127.0.0.1:${server.port}/ws`, memory());
  t.after(async () => { page.link.close(); await server.close(); });
  assert.equal((await page.actions.createPlayer()).ok, true);
  assert.equal((await page.actions.checkName('Wren_9')).free, true);
  assert.equal((await page.actions.setName('Wren_9')).ok, true);
  assert.equal(page.store.get().player.name, 'Wren_9');
});

test('without the server: J00c, and the opening goes on by itself when it is back', async (t) => {
  const place = await testSchema(t);
  const serve = (port = 0) => startServer({ port, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: 'valley_01', seed: 1, log: () => {}, db: place.open() });
  let server = await serve();
  const port = server.port;
  await server.close(); // nothing listens on this port now
  const device = memory();
  const link = createLink({ url: `ws://127.0.0.1:${port}/ws`, connect: connectGame, WebSocket, storage: device, ...quiet, graceMs: 50, firstMs: 500 });
  const store = createStore({ storage: device });
  followLink(store, link);
  t.after(async () => { link.close(); await server.close().catch(() => {}); });
  await until(store, (s) => s.conn === 'offline');
  assert.deepEqual(opening(store.get()), { wait: 'offline' }, 'J00c');
  server = await serve(port);
  await until(store, (s) => s.conn === 'online');
  assert.deepEqual(opening(store.get()), { route: 'start' }, 'on by itself');
});

test('a reset player store: the name screen\'s Next answers no-player, and a player with that name is made', async (t) => {
  const server = await startServer({ port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: 'valley_01', seed: 1, log: () => {}, db: await testDb(t) });
  const page = await launch(`ws://127.0.0.1:${server.port}/ws`, memory());
  t.after(async () => { page.link.close(); await server.close(); });
  assert.equal((await page.actions.setName('Marten')).error, 'no-player');
  const made = await page.actions.createPlayer('Marten');
  assert.equal(made.ok, true);
  assert.deepEqual([page.store.get().player.name, page.store.get().player.setup], ['Marten', 'look']);
  assert.equal(after(page.store.get().player), 'first_look');
});
