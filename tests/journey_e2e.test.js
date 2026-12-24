// The whole journey end to end (#283): two pages against a real server, each with the page's own link, store, actions, trip and result
// flow (no DOM: the screens' models decide, as their DOM layers do). First start, name, look, loadout, search, the battle, the result,
// the rewards, the hangar, and the game opened again. The battle is short: RULES.matchTime is set to a few seconds, so it ends on time,
// as a real one does, and both sides are paid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { createRulesStore } from '../server/rules_store.js';
import { testDb } from './helpers/db.js';
import { startServer } from '../server/main.js';
import { createLink } from '../src/journey/link.js';
import { createStore, followLink } from '../src/journey/store.js';
import { createActions } from '../src/journey/actions.js';
import { createTrip } from '../src/journey/trip.js';
import { createResultFlow } from '../src/journey/screens/result/flow.js';
import { opening, after } from '../src/journey/screens/start/model.js';
import { tap as hangarTap } from '../src/journey/screens/hangar/model.js';
import { tap as loadoutTap, rowOf } from '../src/journey/screens/loadout/model.js';
import { resultView, rewardsView, stepsOf } from '../src/journey/screens/result/model.js';
import { RULES } from '../src/sim/rules.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { decideUpdate, canSwitchNow } from '../src/platform/live_update.js';
import { APP_MIN_SHELL, MANIFEST_FILE } from '../server/app_bundle.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MATCH_S = 4; // the battle's clock, in place of 15 minutes
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

/** Waits until `fn()` is truthy (checked every 20 ms); its value. */
async function until(what, fn, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** The router as far as the flow and the trip use it: a stack of routes; a dialog waits for `answer`. */
function fakeRouter() {
  const fns = new Set();
  const r = {
    stack: ['hangar'], dialogs: [], opened: [],
    get current() { return { route: r.stack.at(-1) }; },
    changed() { for (const fn of [...fns]) fn(); },
    onChange(fn) { fns.add(fn); return () => fns.delete(fn); },
    dialog(route, params) {
      r.stack.push(route); r.opened.push(route);
      return new Promise((resolve) => {
        r.dialogs.push({ route, params, answer(a) { r.stack.splice(r.stack.lastIndexOf(route), 1); resolve(a); r.changed(); } });
        r.changed();
      });
    },
    open(route) { r.stack.push(route); r.opened.push(route); r.changed(); return Promise.resolve(true); },
    replace(route) { r.stack[r.stack.length - 1] = route; r.opened.push(route); r.changed(); return Promise.resolve(true); },
    home() { r.stack = ['hangar']; r.changed(); return Promise.resolve(true); },
  };
  return r;
}

/** A page of the game, as app.js wires it: link, store, actions; after the first start also trip (with the battle as `host`) and the result flow. */
function page(port, storage = memory(), session = memory()) {
  const link = createLink({ url: `ws://127.0.0.1:${port}/ws`, WebSocket, storage, document: null, navigator: null, window: null });
  const store = createStore({ storage });
  followLink(store, link);
  const actions = createActions({ store, link });
  const router = fakeRouter();
  const room = { fulls: [], snaps: 0, states: [] };
  let scene = 'hangar', net = null;
  const host = { // the battle (host.js + main.js): it connects through the link once, as main.js does with host.connect
    built: false, entered: 0, parked: 0,
    preload() {}, progress: () => (host.built ? 1 : 0.5),
    start() {
      if (!host.built) {
        net = link.connect({ level: 'valley_01', onWelcome: (m) => room.states.push(m.state), onFull: (m) => room.fulls.push(m), onSnap: () => { room.snaps++; } });
        host.built = true;
      }
      return Promise.resolve();
    },
    warm() {}, enter() { scene = 'battle'; host.entered++; }, park() { scene = 'hangar'; host.parked++; },
  };
  const ui = { // the screens the trip opens: J06 waits for Cancel, which never comes here
    search: () => new Promise(() => {}), closeSearch() {}, horn() {}, versus() {}, home() { router.home(); },
    running: () => Promise.resolve(null), closeRunning() {}, giveUp: () => Promise.resolve(false), say(what) { throw new Error(`the trip said ${what}`); },
    inHangar: () => router.stack.length === 1 && router.stack[0] === 'hangar', lost() {},
  };
  const p = { link, store, actions, router, room, host, storage, get scene() { return scene; }, get net() { return net; } };
  p.go = () => { // the hangar is up (app.js makes trip and flow then)
    p.trip = createTrip({ store, link, host, ui, session, afterResultMs: () => 50, hornMs: 10 });
    p.flow = createResultFlow({ store, router, actions, storage, inBattle: () => scene === 'battle', current: () => p.trip.battle?.id ?? null, toHangar: () => p.trip.done() });
  };
  p.close = () => { p.trip?.off(); p.flow?.stop(); link.close(); };
  return p;
}

/** J00a until the server has said who this is: the first route. */
const firstRoute = (p) => until('the first screen', () => opening(p.store.get()).route);

/** J01, J02a and J02b as their screens do it (start.js, name.js, first_look.js): the route after each step. */
async function firstStart(p, name) {
  assert.equal(await firstRoute(p), 'start', 'a new device opens on J01');
  const made = await p.actions.createPlayer(); // Start the game
  assert.equal(made.ok, true, JSON.stringify(made));
  assert.equal(after(p.store.get().player), 'name');
  assert.deepEqual(await p.actions.checkName(name).then((a) => [a.ok, a.free]), [true, true]);
  assert.equal((await p.actions.setName(name)).ok, true); // Next
  assert.equal(after(p.store.get().player), 'first_look');
  const pl = p.store.get().player;
  const sticker = pl.stickers.find((s) => s !== pl.sticker);
  assert.ok(sticker, 'a new player has more than one sticker to choose from');
  assert.equal((await p.actions.setLook({ sticker })).ok, true); // a tap on a sticker: saved at once
  assert.equal((await p.actions.setupDone('look')).ok, true); // To the hangar
  assert.equal(after(p.store.get().player), 'hangar');
  assert.deepEqual([p.store.get().player.name, p.store.get().player.sticker], [name, sticker]);
  return sticker;
}

/** J04: place 1 chosen, then place 4 tapped (the two swap), then place 2 emptied. The row the server keeps. */
async function changeLoadout(p) {
  assert.deepEqual(hangarTap(p.store.get(), 'loadout'), { open: 'loadout' });
  const before = rowOf(p.store.get().player);
  let local = {};
  const step = async (what) => {
    const r = loadoutTap(p.store.get(), local, what);
    assert.ok(r, `a tap on ${JSON.stringify(what)} does something`);
    local = r.local ?? local;
    if (r.loadout) assert.equal((await p.actions.setLoadout(r.loadout)).ok, true);
  };
  await step({ place: 1 });
  await step({ place: 4 });
  await step({ place: 2 });
  await step({ button: 'remove' });
  const row = rowOf(p.store.get().player);
  assert.deepEqual(row.slice(0, 4), [before[3], null, before[2], before[0]]);
  return row.filter(Boolean);
}

test('two players: first start, name, look, loadout, search, battle, result, rewards, hangar, and the game opened again', { timeout: 60000 }, async (t) => {
  const started = Date.now();
  const matchTime = RULES.matchTime, db = await testDb(t);
  const rules = createRulesStore({ db });
  await rules.load();
  assert.ok((await rules.publish({ matchTime: MATCH_S })).version, 'a short battle');
  const server = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, level: fixtureLevel(), levelName: 'valley_01', seed: 1, log: () => {}, db });
  const pages = [page(server.port), page(server.port)];
  t.after(async () => { RULES.matchTime = matchTime; for (const p of pages) p.close(); await server.close(); });

  // first start, name, look; then the hangar and the loadout
  const names = ['Marten_e2e', 'Raven_e2e'];
  const stickers = await Promise.all(pages.map((p, i) => firstStart(p, names[i])));
  for (const p of pages) p.go();
  const loadouts = await Promise.all(pages.map(changeLoadout));

  // Into battle: J06, found, J07, the countdown, the battle on both pages
  for (const p of pages) { assert.deepEqual(hangarTap(p.store.get(), 'battle'), { battle: true }); p.trip.search(); }
  await until('both in the battle', () => pages.every((p) => p.trip.phase === 'battle' && p.scene === 'battle'));
  const battle = pages[0].trip.battle.id;
  assert.equal(pages[1].trip.battle.id, battle, 'one battle for both');
  assert.notEqual(pages[0].trip.battle.side, pages[1].trip.battle.side);
  assert.deepEqual(pages[0].trip.battle.foe.name, names[1]);
  for (const [i, p] of pages.entries()) {
    const full = await until('the battle\'s full state', () => p.room.fulls.at(-1));
    assert.equal(full.match, battle);
    assert.deepEqual([...full.loadout].sort(), [...loadouts[i]].sort(), 'the battle has the player\'s own loadout');
    assert.equal(full.looks[p.trip.battle.side].sticker, stickers[i], 'and the player\'s own look');
  }
  await until('snaps', () => pages.every((p) => p.room.snaps > 3));

  // the clock runs out: J09 over the battle, then J10 in the hangar
  const results = await Promise.all(pages.map((p) => until('the result', () => p.router.dialogs.find((d) => d.route === 'result' && d.params.id === battle))));
  const pushed = pages.map((p) => p.store.get().results.find((r) => r.id === battle));
  assert.deepEqual(pushed.map((r) => r.reason), ['time', 'time']);
  const outcomes = pushed.map((r) => r.outcome).sort();
  assert.ok(['draw,draw', 'loss,win'].includes(String(outcomes)), String(outcomes));
  for (const [i, p] of pages.entries()) {
    const r = pushed[i];
    assert.ok(resultView(r, p.store.get().player), 'J09 can be drawn');
    assert.ok(r.rewards, 'the result carries what the player earned');
    const fought = r.me.damage >= 100; // #452: under it a draw or a defeat gives only the score
    assert.equal(r.rewards.rp.result, { win: 50, draw: fought ? 30 : 0, loss: fought ? 20 : 0 }[r.outcome], `${r.outcome} with ${r.me.damage} damage`);
    await until('the player push', () => p.store.get().player.rp === r.rewards.after.rp);
    assert.deepEqual([p.store.get().player.rp, p.store.get().player.parts, p.store.get().player.rank], [r.rewards.after.rp, r.rewards.after.parts, r.rewards.after.rank]);
    assert.ok(stepsOf(r).length > 0 && rewardsView(r, p.store.get().catalog), 'J10 has something to show');
    results[i].answer('continue'); // J09's Continue
  }
  await until('J10 on both, in the hangar', () => pages.every((p) => p.router.stack.join() === 'hangar,rewards' && p.scene === 'hangar' && p.trip.phase === 'hangar'));
  assert.ok(pages.every((p) => p.host.parked >= 1), 'the battle is parked');

  // J10: one goes to the hangar, the other straight Into battle; the result is seen
  pages[0].flow.finish(battle, 'hangar');
  pages[1].flow.finish(battle, 'hangar');
  pages[1].trip.search();
  await until('the hangar', () => pages[0].router.stack.join() === 'hangar');
  assert.equal(pages[0].store.get().player.stats.battles, 1);

  // the game is closed and opened again on the same device: the hangar, with everything kept and no result again
  const kept = pages[0].store.get().player;
  for (let i = 0; ; i++) { // first the server has stored that it was seen: a welcome before that rightly brings the result again
    if ((await db.query('SELECT 1 FROM results WHERE player = $1 AND battle = $2 AND seen IS NOT NULL', [kept.id, battle])).length) break;
    assert.ok(i < 500, 'the server stores that the result was seen');
    await new Promise((r) => setTimeout(r, 20));
  }
  pages[0].close();
  const again = pages[0] = page(server.port, pages[0].storage);
  assert.equal(await firstRoute(again), 'hangar', 'a player kept on the device opens in the hangar');
  await until('the server\'s word', () => again.store.get().conn === 'online');
  const p0 = again.store.get().player;
  assert.deepEqual([p0.id, p0.name, p0.sticker, p0.rp, p0.parts, p0.loadout], [kept.id, kept.name, kept.sticker, kept.rp, kept.parts, kept.loadout]);
  assert.deepEqual(again.store.get().results, [], 'the result was seen: it does not come again');
  again.go();

  // and the next battle: a new one, for both
  again.trip.search();
  await until('both in the second battle', () => pages.every((p) => p.trip.phase === 'battle'));
  const second = again.trip.battle.id;
  assert.notEqual(second, battle);
  assert.equal(pages[1].trip.battle.id, second);
  assert.equal(pages[1].host.entered, 2, 'the same parked battle comes back for the second one');
  console.log(`# the whole journey twice into battle: ${Date.now() - started} ms`);
});

test('a page or an app of before (protocol 18, the old start screen) is told to reload, and the app downloads the bundle that opens the journey', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-e2e-app-'));
  for (const rel of ['index.html', 'style.css', 'src/net/protocol.js']) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.copyFileSync(path.join(ROOT, rel), path.join(root, rel)); }
  const server = await startServer({ port: 0, host: '127.0.0.1', root, level: fixtureLevel(), levelName: 'valley_01', seed: 1, log: () => {}, db: await testDb(t) });
  t.after(async () => { await server.close(); fs.rmSync(root, { recursive: true, force: true }); });
  const OLD = 18;
  assert.ok(PROTOCOL_VERSION > OLD);

  // the app: the server's latest bundle is another one on another protocol; the old bundle downloads it (not 'broken', not 'store')
  const latest = await (await fetch(`http://127.0.0.1:${server.port}/app/latest.json`)).json();
  assert.equal(latest.protocol, PROTOCOL_VERSION);
  assert.deepEqual(decideUpdate({ current: 'old-bundle-of-protocol-18', latest, blocked: [], shell: APP_MIN_SHELL, protocol: OLD }), { action: 'download' });
  assert.ok(canSwitchNow('idle') && canSwitchNow(null), 'the old start page switches at once; a battle first ends (canSwitchNow)');
  const files = await (await fetch(`http://127.0.0.1:${server.port}/app/files?href=${MANIFEST_FILE}`)).json();
  assert.ok(files.some((f) => f.href === 'index.html'), 'the bundle has the page');
  const page = await (await fetch(`http://127.0.0.1:${server.port}/app/files?href=index.html`)).text();
  assert.match(page, /const JOURNEY_DEFAULT = true;/, 'and the page opens the journey');

  // the page: an old hello, with or without the journey, is welcomed with the new protocol (client.js and link.js then reload)
  for (const extra of [{}, { journey: 1 }]) {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    t.after(() => ws.close());
    await new Promise((r) => ws.once('open', r));
    const welcome = new Promise((r) => ws.on('message', (d) => { const m = JSON.parse(d); if (m.type === 'welcome') r(m); }));
    ws.send(JSON.stringify({ type: 'hello', v: OLD, ...extra }));
    const m = await welcome;
    assert.equal(m.protocol, PROTOCOL_VERSION, JSON.stringify(extra));
    assert.ok(m.side === null || m.side === undefined, 'never seated');
  }
});

test('the server goes down in a battle: the battle ends as a draw (reason server), J09 shows, and the strip says the game is being worked on (#283)', { timeout: 60000 }, async (t) => {
  const matchTime = RULES.matchTime;
  RULES.matchTime = 120; // it must not end by itself
  const server = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, level: fixtureLevel(), levelName: 'valley_01', seed: 1, log: () => {}, db: await testDb(t) });
  const p = page(server.port);
  let closed = false;
  t.after(async () => { RULES.matchTime = matchTime; p.close(); if (!closed) await server.close(); });
  await firstStart(p, 'Stopped_e2e');
  p.go();
  p.trip.search({ vs: 'computer' }); // Fight the AI: found at once
  await until('in the battle', () => p.trip.phase === 'battle' && p.scene === 'battle', 30000);
  const battle = p.trip.battle.id;
  await until('snaps', () => p.room.snaps > 3);
  await server.close(); // as on SIGTERM (a redeploy): the result before the sockets close, then 1001
  closed = true;
  await until('J09', () => p.router.dialogs.find((d) => d.route === 'result' && d.params.id === battle)); // over the battle in the page (afterResultMs is 3 s there; 50 ms here)
  const r = p.store.get().results.find((x) => x.id === battle);
  assert.deepEqual([r.outcome, r.reason], ['draw', 'server']);
  await until('maintenance', () => p.store.get().conn === 'maintenance');
  assert.notEqual(p.trip.phase, 'battle', 'not J08j: the battle is over, not lost');
});
