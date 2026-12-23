// The battle uses the player's own loadout (#271): the journey's room passes each side's loadout into the match (the player's saved one,
// botLoadout for the computer's person), the seat's full state carries its own, and a hand-made buy outside it is refused 'loadout'.
import './helpers/old_opening.js'; // tanks from the start, as journey_battles.test.js
import { hqMatch } from './helpers/hq.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { testDb } from './helpers/db.js';
import { COUNTDOWN_MS, botUnits } from '../server/journey/manager.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createBot } from '../src/sim/bot.js';
import { KINDS } from '../src/sim/kinds.js';
import { LOADOUT_MAX, allows, botHeavyMax } from '../src/sim/loadout.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { mulberry32 } from '../src/sim/rng.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { PROTOCOL_VERSION, encodeFull } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const level = fixtureLevel();
const nav = buildNavGrid(level);
const tokenOf = (name) => `secret_token_of_${name.toLowerCase()}_`.padEnd(24, 'x');
const last = (c, type) => c.got.findLast((m) => m.type === type);

async function setup(t) {
  const env = { t: 0, players: createPlayers(await testDb(t)), made: [] };
  env.journey = createJourney({
    players: env.players, now: () => env.t, random: mulberry32(5),
    send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; },
    battles: {
      createMatch: (lvl, opts = {}) => { env.made.push(opts); return hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1, ...opts }); },
      createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', cap: 20,
    },
  });
  env.m = env.journey.battles;
  env.say = async (c, m) => { env.journey.take(c, JSON.stringify(m), '1.2.3.4'); await env.journey.settled(); };
  let id = 0;
  env.ask = async (c, what, args = {}) => { await env.say(c, { type: 'ask', id: ++id, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === id); };
  env.join = async (name) => {
    const c = { got: [], name };
    await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: tokenOf(name) });
    if (!c.got[0].player) await env.ask(c, 'player.create', { name });
    c.id = await env.players.idOf(tokenOf(name));
    return c;
  };
  env.pass = async (seconds) => { const end = env.t + seconds; while (env.t < end - 1e-9) { const fast = env.m.state === 'playing'; env.t += fast ? SIM_DT : Math.min(0.25, end - env.t); if (fast) env.m.step(); env.m.tick(); if (env.m.busy) await env.journey.settled(); } };
  env.solo = async (c) => { await env.ask(c, 'search.start', { vs: 'computer' }); const { battle } = last(c, 'found'); await env.ask(c, 'battle.ready', { battle }); await env.pass(COUNTDOWN_MS / 1000 + 0.1); return battle; };
  return env;
}

test('a journey battle: the player\'s saved loadout and a computer loadout fit for its rank go into the match, fixed at the start; the full carries the seat\'s own', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten');
  assert.equal((await env.ask(a, 'loadout.set', { loadout: ['light', null, 'buggy', null, null, null] })).ok, true);
  const id = await env.solo(a);
  const b = env.m.battles.find((x) => x.id === id), seat = b.seats.find((s) => s.player === a.id), bot = b.seats.find((s) => s.player === null);
  const match = b.lobby.match;
  assert.deepEqual(env.made.at(-1).loadouts, match.loadouts, 'the room made its match with the loadouts');
  assert.deepEqual(match.loadouts[seat.side], ['light', 'buggy']);
  const mine = last(a, 'full');
  assert.deepEqual(mine.loadout, ['light', 'buggy'], 'the full state names the own loadout');
  for (const f of a.got.filter((m) => m.type === 'full')) assert.deepEqual(f.loadout, ['light', 'buggy'], 'every full: its own, never the other side\'s');
  // The computer's: botLoadout for its person's rank, from what that rank has.
  const theirs = match.loadouts[bot.side], rank = bot.person.rank, has = botUnits(catalogOf(), rank);
  assert.ok(theirs.length >= 1 && theirs.length <= LOADOUT_MAX, JSON.stringify(theirs));
  for (const k of theirs) assert.ok(has.includes(k), `${k} is a unit of rank ${rank}`);
  assert.ok(theirs.filter((k) => KINDS[k].level === 'heavy').length <= Math.max(1, botHeavyMax(rank)));
  // Fixed: a change in the hangar during the battle does not reach it.
  await env.ask(a, 'loadout.set', { loadout: ['mortar', null, null, null, null, null] });
  await env.pass(1);
  assert.deepEqual(b.lobby.match.loadouts[seat.side], ['light', 'buggy']);
});

test('a saved loadout that normalises to nothing (a kind the game no longer has) never goes into battle empty: the player\'s own units instead', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten');
  const units = (await env.players.read(a.id)).units.filter((k) => KINDS[k]?.level);
  await env.players.db.query('UPDATE players SET loadout = $1 WHERE id = $2', [JSON.stringify(['gone_kind', null, null, null, null, null]), a.id]); // as an old row could hold it
  assert.deepEqual((await env.players.read(a.id)).loadout[0], 'gone_kind');
  const id = await env.solo(a);
  const b = env.m.battles.find((x) => x.id === id), side = b.seats.find((s) => s.player === a.id).side;
  const got = b.lobby.match.loadouts[side];
  assert.ok(got.length > 0, 'never empty');
  assert.deepEqual([...got], units.slice(0, LOADOUT_MAX), 'the player\'s own units');
  assert.deepEqual(last(a, 'full').loadout, [...got]);
});

test('a hand-made buy outside the loadout is refused \'loadout\' over the wire: nothing paid, nothing queued; one inside is not', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten');
  await env.ask(a, 'loadout.set', { loadout: ['light', null, null, null, null, null] });
  const id = await env.solo(a);
  const b = env.m.battles.find((x) => x.id === id), side = b.seats.find((s) => s.player === a.id).side, match = b.lobby.match;
  match.money[side] = 5e6;
  const queued = () => JSON.stringify(encodeFull(match, side).build);
  const before = queued();
  const kind = Object.keys(KINDS).find((k) => KINDS[k].level && k !== 'light');
  a.got.length = 0;
  await env.say(a, { type: 'buy', kind });
  await env.pass(0.5);
  assert.deepEqual(last(a, 'refused'), { type: 'refused', reason: 'loadout', buy: kind });
  assert.equal(match.stats[side].bought, 0, 'nothing bought');
  assert.ok(match.money[side] >= 5e6, 'nothing paid');
  assert.equal(queued(), before, 'nothing queued');
  a.got.length = 0;
  await env.say(a, { type: 'buy', kind: 'salvage' });
  await env.say(a, { type: 'buy', kind: 'light' });
  await env.pass(0.5);
  for (const r of a.got.filter((m) => m.type === 'refused')) assert.notEqual(r.reason, 'loadout', JSON.stringify(r));
});

test('protocol: a full carries `loadout` for its own seat only; a match without loadouts (the old game) or an onlooker gets none', async () => {
  const plain = hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 });
  for (const side of [0, 1, null]) assert.ok(!('loadout' in encodeFull(plain, side)), `old game, side ${side}`);
  const m = hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1, loadouts: [['buggy', 'light'], null] });
  assert.deepEqual(encodeFull(m, 0).loadout, ['buggy', 'light']);
  assert.ok(!('loadout' in encodeFull(m, 1)), 'a side without a loadout: none');
  assert.ok(!('loadout' in encodeFull(m, null)));
  assert.ok(allows(null, 'heavy'));
});
