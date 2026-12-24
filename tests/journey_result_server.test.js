// A result the player has not seen yet (the app was closed at the end of the battle) comes at the next start, once (#281): the server keeps
// it until `result.seen` (server/journey/results.js); the page's store and flow (src/journey/screens/result/flow.js) show it and say so.
// The journey's server with a clock of its own, as in journey_battles.test.js; the page's side is the real store, followLink, actions and flow.
import './helpers/old_opening.js';
import { hqMatch } from './helpers/hq.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { testDb } from './helpers/db.js';
import { createStore, followLink } from '../src/journey/store.js';
import { createActions } from '../src/journey/actions.js';
import { createResultFlow } from '../src/journey/screens/result/flow.js';
import { createBot } from '../src/sim/bot.js';
import { mulberry32 } from '../src/sim/rng.js';
import { SIM_DT } from '../src/sim/drive.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const level = fixtureLevel();
const nav = buildNavGrid(level);
const TOKEN = 'secret_token_of_marten_x';

async function server(t) {
  const env = { t: 0, players: createPlayers(await testDb(t)) };
  // no `reward` (#270): a Result without rewards, so J09 is all the flow shows
  env.journey = createJourney({
    players: env.players, log: () => {}, now: () => env.t, random: mulberry32(1),
    send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); for (const fn of c.on.get(m.type) ?? []) fn(m); return true; },
    battles: { createMatch: () => hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', gameLog: () => {}, cap: 4 },
  });
  env.m = env.journey.battles;
  let id = 0;
  /** A page: a connection with the link's shape (ask, on), as link.js gives it to the store. */
  env.page = () => {
    const c = { got: [], on: new Map() };
    c.link = {
      on(type, fn) { if (!c.on.has(type)) c.on.set(type, new Set()); c.on.get(type).add(fn); return () => c.on.get(type).delete(fn); },
      async ask(what, args = {}) { const n = ++id; env.journey.take(c, JSON.stringify({ type: 'ask', id: n, do: what, ...args }), '1.2.3.4'); await env.journey.settled(); return c.got.find((m) => m.type === 'answer' && m.id === n); },
    };
    c.hello = async () => { env.journey.take(c, JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: TOKEN }), '1.2.3.4'); await env.journey.settled(); };
    return c;
  };
  env.pass = async (seconds) => { const end = env.t + seconds; while (env.t < end - 1e-9) { const fast = env.m.state === 'playing'; env.t += fast ? SIM_DT : Math.min(0.25, end - env.t); if (fast) env.m.step(); env.m.tick(); if (env.m.busy) await env.journey.settled(); } };
  return env;
}

function router() {
  const listeners = new Set(), opened = [];
  let stack = ['hangar'], answer = null;
  const changed = () => { for (const fn of [...listeners]) fn(); };
  return {
    opened, answer: (a) => answer(a),
    get stack() { return stack; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dialog(route, params) { opened.push([route, params]); stack = [...stack, route]; changed(); return new Promise((r) => { answer = (a) => { stack = ['hangar']; r(a); changed(); }; }); },
    async open(route, params) { opened.push([route, params]); stack = [...stack, route]; changed(); return true; },
    async home() { stack = ['hangar']; changed(); },
  };
}
const tick = async () => { for (let i = 0; i < 20; i++) await null; };

test('the app was closed at the end of the battle: the next start shows its result once, and the welcome after that has none', async (t) => {
  const env = await server(t);
  // a battle against the computer, and the app closes before its end
  const a = env.page();
  await a.hello();
  await a.link.ask('player.create', { name: 'Marten' });
  await a.link.ask('search.start', { vs: 'computer' });
  const found = a.got.findLast((m) => m.type === 'found');
  await a.link.ask('battle.ready', { battle: found.battle });
  await env.pass(13);
  const side = a.got.findLast((m) => m.type === 'full').side;
  env.journey.close(a);
  env.m.battles.find((b) => b.id === found.battle).lobby.match.result = { winner: side, reason: 'base' };
  env.m.step();
  await env.journey.settled();

  // the next start: the welcome brings the result; the flow, made after the first screen, shows J09 by itself
  const b = env.page();
  const store = createStore({});
  followLink(store, b.link);
  await b.hello();
  assert.deepEqual(store.get().results.map((r) => [r.id, r.outcome]), [[found.battle, 'win']]);
  const r = router();
  const actions = createActions({ store, link: b.link });
  createResultFlow({ store, router: r, actions });
  await tick();
  assert.deepEqual(r.opened.map(([route, p]) => [route, p.id]), [['result', found.battle]]);
  r.answer('continue'); // J09's Continue; this server gives no rewards, so the result is all there is
  await tick();
  assert.deepEqual(store.get().results, []);

  // and the start after that, with `result.seen` in the database (a start that overtakes it is not what this is about: the page then leaves it out itself, tests/journey_result.test.js): nothing
  await env.journey.settled();
  const c = env.page();
  await c.hello();
  assert.deepEqual(c.got.find((m) => m.type === 'welcome').results, []);
});
