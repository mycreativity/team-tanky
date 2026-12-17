// Player names and avatars (issue #109): the rules of a name, the protocol's hello and profile messages, the lobby relaying both
// seats' profiles in every welcome (the computer's too, like a person's), and the device's store.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createBot } from '../src/sim/bot.js';
import { createLobby } from '../server/lobby.js';
import { parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { AVATAR_COUNT, avatarUrl, cleanName, cleanProfile, randomProfile } from '../src/net/profile.js';
import { createProfileStore } from '../src/ui/profile_store.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import fs from 'node:fs';
import { hqMatch } from './helpers/hq.js';

test('a name is 2 to 16 letters, digits, _ or -, with single spaces; trimmed', () => {
  assert.equal(cleanName('  Kestrel   77 '), 'Kestrel 77');
  assert.equal(cleanName('Kestrel_77'), 'Kestrel_77');
  for (const bad of ['', 'K', 'x'.repeat(17), 'a<b>', 'émile', 'tab\there'.replace('\t', '\u0000'), 42, null]) assert.equal(cleanName(bad), null, String(bad));
  assert.deepEqual(cleanProfile({ name: 'Marten', avatar: 3, extra: 1 }), { name: 'Marten', avatar: 3 });
  for (const avatar of [0, AVATAR_COUNT + 1, 1.5, '3']) assert.equal(cleanProfile({ name: 'Marten', avatar }), null);
});

test('a random profile is valid and every avatar has its picture', () => {
  for (let i = 0; i < 200; i++) assert.ok(cleanProfile(randomProfile()));
  for (let a = 1; a <= AVATAR_COUNT; a++) assert.ok(fs.existsSync(new URL(`../${avatarUrl(a).slice(2)}`, import.meta.url)), avatarUrl(a));
});

test('the protocol: hello keeps a valid profile and drops a bad one; profile needs a valid one', () => {
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'hello', v: 3, profile: { name: 'Marten', avatar: 2 } })).profile, { name: 'Marten', avatar: 2 });
  const bad = parseClientMessage(JSON.stringify({ type: 'hello', profile: { name: '<script>', avatar: 2 } }));
  assert.equal(bad.type, 'hello');
  assert.ok(!('profile' in bad), 'a bad profile is dropped, the hello stands');
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'profile', profile: { name: 'Raven_12', avatar: 18 } })), { type: 'profile', profile: { name: 'Raven_12', avatar: 18 } });
  assert.equal(parseClientMessage(JSON.stringify({ type: 'profile', profile: { name: 'Raven_12', avatar: 19 } })), null);
});

const level = fixtureLevel();
function setup() {
  const env = { t: 0, sent: new Map() };
  env.lobby = createLobby({
    createMatch: () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }),
    random: () => 0, profileRandom: () => 0.5, now: () => env.t, send: (c, m) => { env.sent.get(c)?.push(m); return true; },
    botWait: 15, createBot: (side) => createBot(side, { seed: 1 }), defaultLevel: 'fixture', hasLevel: (n) => n === 'fixture',
  });
  env.join = (profile) => {
    const c = {};
    env.sent.set(c, []);
    env.lobby.open(c);
    env.lobby.message(c, parseClientMessage(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, ...(profile ? { profile } : {}) })));
    return c;
  };
  env.last = (c) => env.sent.get(c).filter((m) => m.type === 'welcome').at(-1);
  return env;
}

test('the lobby relays both seats\' names and avatars to everybody, and a change at once', () => {
  const env = setup();
  const a = env.join({ name: 'Marten', avatar: 3 });
  assert.ok(!('players' in env.last(a)), 'no seat taken: nothing to show');
  env.lobby.message(a, { type: 'play' });
  assert.deepEqual(env.last(a).players, [{ name: 'Marten', avatar: 3 }, null], 'waiting: the other seat is empty');
  const b = env.join({ name: 'Kestrel_77', avatar: 11 });
  env.lobby.message(b, { type: 'play' });
  const want = [{ name: 'Marten', avatar: 3 }, { name: 'Kestrel_77', avatar: 11 }];
  assert.deepEqual(env.last(a).players, want);
  assert.deepEqual(env.last(b).players, want);
  const watcher = env.join(null);
  assert.deepEqual(env.last(watcher).players, want, 'a third visitor sees who plays');
  env.lobby.message(b, parseClientMessage(JSON.stringify({ type: 'profile', profile: { name: 'Kestrel_78', avatar: 12 } })));
  assert.deepEqual(env.last(a).players[1], { name: 'Kestrel_78', avatar: 12 }, 'the other side sees the new name at once');
});

test('against the computer: its seat has a name and an avatar like a person\'s; a page that sent none gets one too', () => {
  const env = setup();
  const a = env.join(null); // an old page: no profile
  env.lobby.message(a, { type: 'playBot' });
  const [mine, bot] = env.last(a).players;
  assert.ok(cleanProfile(mine), 'the player without a profile still has a name');
  assert.ok(cleanProfile(bot), 'the computer has a name');
  assert.ok(!('bot' in bot), 'nothing says it is the computer');
});

test('the device keeps its profile; a first visit gets a random one; an invalid change is refused', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const first = createProfileStore({ storage, random: () => 0 });
  assert.ok(cleanProfile(first.get()));
  assert.deepEqual(createProfileStore({ storage }).get(), first.get(), 'the same on the next visit');
  assert.equal(first.set({ name: '!', avatar: 1 }), null);
  assert.deepEqual(first.set({ name: 'Wren 9', avatar: 5 }), { name: 'Wren 9', avatar: 5 });
  assert.deepEqual(createProfileStore({ storage }).get(), { name: 'Wren 9', avatar: 5 });
});
