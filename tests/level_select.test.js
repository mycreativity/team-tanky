// Level selection (src/net/levels.js, server/lobby.js, server/main.js, src/net/client.js): the
// first Play chooses the match's level; the second player, the computer opponent, a takeover
// of its side, a reconnect and every rematch play it; every welcome and full state names it,
// also to a page without a seat, and a page showing another island is moved there; once the
// lobby is cleared the next first Play chooses again. The lobby tests run on an injected clock
// with the open fixture (createMatch records the level it is asked for); the server tests on a
// real server with fixture levels under the three level names, so they stay fast.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createBot } from '../src/sim/bot.js';
import { createLobby } from '../server/lobby.js';
import { loadLevels, startServer } from '../server/main.js';
import { encodeFull, parseClientMessage } from '../src/net/protocol.js';
import { connectGame } from '../src/net/client.js';
import {
  DEFAULT_LEVEL, LEVELS, LEVEL_KEY, arrival, isLevel, levelHref, pageLevel, readLevelChoice, writeLevelChoice,
} from '../src/net/levels.js';
import { LEVEL_GRACE } from '../server/lobby.js';
import { RULES } from '../src/sim/rules.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const level = fixtureLevel({ sites: [{ kind: 'capture', x: 240, z: 141, r: 12.5 }] });
const WAIT = 15;

test('the level list: Large, Small, Tiny; Small by default; the choice remembered in try/catch', () => {
  assert.deepEqual(LEVELS.map((l) => [l.name, l.label]), [['island_01', 'Large'], ['island_02', 'Small'], ['island_03', 'Tiny']]);
  assert.equal(DEFAULT_LEVEL, 'island_02');
  assert.ok(isLevel('island_03') && !isLevel('test_patch') && !isLevel(null) && !isLevel('__proto__'));
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.equal(readLevelChoice(storage), null);
  assert.equal(writeLevelChoice(storage, 'island_03'), true);
  assert.equal(m.get(LEVEL_KEY), 'island_03');
  assert.equal(readLevelChoice(storage), 'island_03');
  assert.equal(writeLevelChoice(storage, 'vignette'), false, 'only a level of the list');
  m.set(LEVEL_KEY, 'nonsense');
  assert.equal(readLevelChoice(storage), null);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(readLevelChoice(throwing), null);
  assert.equal(writeLevelChoice(throwing, 'island_01'), false);
  assert.equal(readLevelChoice(null), null);

  // the page's level: ?level wins (any folder, also for ?sandbox); else the sandbox's default;
  // else the device's choice; else Small
  const p = (q) => new URLSearchParams(q);
  m.set(LEVEL_KEY, 'island_01');
  assert.equal(pageLevel(p('?level=vignette'), storage, 'island_01'), 'vignette');
  assert.equal(pageLevel(p('?sandbox&level=island_03'), storage, 'island_01'), 'island_03');
  assert.equal(pageLevel(p('?sandbox'), storage, 'island_01'), 'island_01');
  assert.equal(pageLevel(p(''), storage, 'island_01'), 'island_01', 'the remembered choice');
  m.delete(LEVEL_KEY);
  assert.equal(pageLevel(p('?debug'), storage, 'island_01'), 'island_02', 'Small by default');
  assert.equal(pageLevel(p(''), throwing, 'island_01'), 'island_02');

  // moving the page: the same address on the other level, ?view dropped, the rest kept
  const href = levelHref('http://host:8123/?debug&preset=low&level=island_02&view=100,200,130&bot=now', 'island_03');
  const u = new URL(href);
  assert.equal(u.searchParams.get('level'), 'island_03');
  assert.equal(u.searchParams.get('preset'), 'low');
  assert.ok(u.searchParams.has('debug') && u.searchParams.get('bot') === 'now' && !u.searchParams.has('view'));
  assert.equal(u.search, '?debug&preset=low&level=island_03&bot=now', 'a bare flag stays bare');
  assert.equal(new URL(levelHref('http://host/', 'island_01')).search, '?level=island_01');
  // idempotent, also on an address it made; pageLevel reads the level back
  for (const h of ['http://host:8123/?debug&preset=low&view=1,2,3', 'http://host/?level=island_02#moved&t=abcdefgh12', 'http://host/']) {
    const once = levelHref(h, 'island_03');
    assert.equal(levelHref(once, 'island_03'), once, `idempotent from ${h}`);
    assert.equal(pageLevel(new URL(once).searchParams, null, 'island_01'), 'island_03');
    assert.equal(levelHref(once, 'island_01'), levelHref(h, 'island_01'), 'moving on from a moved address is the same as from the first');
  }
  // the moved page's address: #moved (and the token when storage refused it); arrival() reads it
  // and gives the address without ?level and the hash
  const moved = levelHref('http://host/?debug&preset=low&level=island_02', 'island_03', { token: 'tok_abcdefgh12' });
  assert.equal(new URL(moved).hash, '#moved&t=tok_abcdefgh12');
  assert.deepEqual(arrival(moved), { moved: true, token: 'tok_abcdefgh12', cleanHref: 'http://host/?debug&preset=low' });
  assert.deepEqual(arrival(levelHref('http://host/?bot=now', 'island_01')), { moved: true, token: null, cleanHref: 'http://host/?bot=now' });
  assert.deepEqual(arrival('http://host/?level=island_03'), { moved: false, token: null, cleanHref: null }, 'a ?level of the user\'s own stays');
});

test('protocol: Play and playBot carry a level of the list (another is dropped); the full state names the level', () => {
  assert.deepEqual(parseClientMessage('{"type":"play","level":"island_03"}'), { type: 'play', level: 'island_03' });
  assert.deepEqual(parseClientMessage('{"type":"playBot","level":"island_01"}'), { type: 'playBot', level: 'island_01' });
  assert.deepEqual(parseClientMessage('{"type":"play"}'), { type: 'play' });
  assert.deepEqual(parseClientMessage('{"type":"hello","level":"island_03"}'), { type: 'hello', token: null, level: 'island_03' });
  assert.deepEqual(parseClientMessage('{"type":"hello","token":"tok_abcdefgh12","level":"nope"}'), { type: 'hello', token: 'tok_abcdefgh12' });
  for (const bad of ['"test_patch"', '"../island_01"', '7', 'null', '{"x":1}', '"__proto__"']) {
    assert.deepEqual(parseClientMessage(`{"type":"play","level":${bad}}`), { type: 'play' }, `level ${bad}: Play without a level`);
  }
  assert.deepEqual(parseClientMessage('{"type":"rematch","level":"island_03"}'), { type: 'rematch', level: 'island_03' }, 'a rematch may name the next level');
  assert.deepEqual(parseClientMessage('{"type":"rematch","level":"vignette"}'), { type: 'rematch' }, 'another is dropped: the same level');
  const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  assert.equal(encodeFull(match, 0, 'playing', 'island_03').level, 'island_03');
  assert.equal(encodeFull(match, 0, 'playing').level, null);
});

/** A lobby on the fixture under the level names, the bot after WAIT s; `env.made` lists the level of each match made. */
function setup({ botWait = WAIT } = {}) {
  const env = { t: 0, sent: new Map(), made: [] };
  const send = (conn, msg) => { env.sent.get(conn)?.push(msg); return true; };
  env.lobby = createLobby({
    createMatch: (name) => { env.made.push(name); return createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }); },
    random: () => 0, now: () => env.t, send, botWait, createBot: (side) => createBot(side, { seed: 1 }),
    defaultLevel: 'island_02', hasLevel: isLevel,
  });
  env.join = (token = null, level) => { // level: the page's (absent: an old client, never held)
    const c = {};
    env.sent.set(c, []);
    env.lobby.open(c);
    env.lobby.message(c, level ? { type: 'hello', token, level } : { type: 'hello', token });
    return c;
  };
  env.say = (c, msg) => env.lobby.message(c, parseClientMessage(JSON.stringify(msg)));
  env.last = (c, type = 'welcome') => env.sent.get(c).filter((m) => m.type === type).at(-1);
  env.token = (c) => env.last(c).token;
  env.at = (t) => { env.t = t; env.lobby.tick(); };
  return env;
}

function end(lobby, winner = 0) {
  lobby.match.result = { winner, reason: 'eliminated' };
  lobby.step();
  assert.equal(lobby.state, 'ended');
}

test('choosing and joining: the first Play names the level, everyone is told, the second player\'s choice is ignored', () => {
  const env = setup();
  const a = env.join(), b = env.join(), v = env.join();
  assert.equal(env.last(b).level, null, 'nobody has tapped Play: no level yet');
  env.say(a, { type: 'play', level: 'island_03' });
  assert.equal(env.lobby.level, 'island_03');
  assert.deepEqual([env.last(a).state, env.last(a).level], ['waiting', 'island_03']);
  assert.deepEqual([env.last(b).state, env.last(b).level], ['idle', 'island_03'], 'a page without a seat learns the level before its Play');
  env.say(b, { type: 'play', level: 'island_01' });
  assert.equal(env.lobby.state, 'playing');
  assert.deepEqual(env.made, ['island_03'], 'the match is on the first player\'s level');
  for (const c of [a, b]) {
    assert.equal(env.last(c).level, 'island_03');
    assert.equal(env.last(c, 'full').level, 'island_03', 'the full state names it too');
  }
  assert.deepEqual([env.last(v).state, env.last(v).level], ['full', 'island_03'], 'a third visitor too');
});

test('no level or an unknown one: the default level', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  assert.equal(env.lobby.level, 'island_02');
  env.lobby.message(b, { type: 'play' });
  assert.deepEqual(env.made, ['island_02']);
  const e2 = setup();
  const c = e2.join();
  e2.lobby.message(c, { type: 'play', level: 'vignette' }); // past the parser only in a test: the lobby checks too
  assert.equal(e2.lobby.level, 'island_02');
});

test('the computer opponent plays the chosen level: after the wait and with playBot', () => {
  const env = setup();
  const a = env.join();
  env.say(a, { type: 'play', level: 'island_01' });
  env.at(WAIT);
  assert.equal(env.lobby.state, 'playing');
  assert.notEqual(env.lobby.botSide, null);
  assert.deepEqual(env.made, ['island_01']);
  assert.equal(env.last(a, 'full').level, 'island_01');
  const e2 = setup();
  const c = e2.join();
  e2.say(c, { type: 'playBot', level: 'island_03' });
  assert.equal(e2.lobby.state, 'playing');
  assert.deepEqual(e2.made, ['island_03']);
});

test('takeover: a visitor of a bot match is told its level; its Play takes the bot\'s side on that level whatever it asks', () => {
  const env = setup();
  const a = env.join();
  env.say(a, { type: 'play', level: 'island_03' });
  env.at(WAIT);
  const b = env.join();
  assert.deepEqual([env.last(b).state, env.last(b).level], ['idle', 'island_03'], 'Play is open, on the match\'s level');
  const match = env.lobby.match;
  env.say(b, { type: 'play', level: 'island_01' });
  assert.equal(env.lobby.botSide, null, 'the bot has gone');
  assert.ok(env.lobby.match === match, 'the same match plays on');
  assert.equal(env.lobby.level, 'island_03');
  assert.deepEqual([env.last(b).side, env.last(b).level, env.last(b, 'full').level], [1, 'island_03', 'island_03']);
  assert.deepEqual(env.made, ['island_03']);
});

test('rematch keeps the level (two players and the bot); a reconnect is told it', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.say(a, { type: 'play', level: 'island_01' });
  env.say(b, { type: 'play', level: 'island_03' });
  end(env.lobby);
  env.say(a, { type: 'rematch' });
  env.say(b, { type: 'rematch' });
  assert.equal(env.lobby.state, 'playing');
  assert.deepEqual(env.made, ['island_01', 'island_01']);
  assert.equal(env.last(b, 'full').level, 'island_01');
  // a dropped phone comes back with its token: welcome and full name the level
  const tokenB = env.token(b);
  env.lobby.close(b);
  const b2 = env.join(tokenB);
  assert.deepEqual([env.last(b2).side, env.last(b2).state, env.last(b2).level], [1, 'playing', 'island_01']);
  assert.equal(env.last(b2, 'full').level, 'island_01');

  const e2 = setup();
  const c = e2.join();
  e2.say(c, { type: 'playBot', level: 'island_03' });
  end(e2.lobby);
  e2.say(c, { type: 'rematch' });
  assert.equal(e2.lobby.state, 'playing');
  assert.deepEqual(e2.made, ['island_03', 'island_03'], 'the bot\'s rematch too');
});

test('once the lobby is cleared (both gone 120 s) the level is open again and the next first Play chooses', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.say(a, { type: 'play', level: 'island_03' });
  env.say(b, { type: 'play' });
  end(env.lobby);
  env.lobby.close(a);
  env.lobby.close(b);
  env.at(RULES.abandonTime + 1);
  assert.equal(env.lobby.state, 'idle');
  assert.equal(env.lobby.level, null);
  const c = env.join(), d = env.join();
  assert.equal(env.last(c).level, null, 'a newcomer may choose');
  env.say(c, { type: 'play', level: 'island_01' });
  assert.equal(env.last(d).level, 'island_01');
  env.say(d, { type: 'play', level: 'island_02' });
  assert.deepEqual(env.made, ['island_03', 'island_01']);

  // the waiting player gone 120 s clears it too (nobody else came)
  const e2 = setup({ botWait: null });
  const w = e2.join();
  e2.say(w, { type: 'play', level: 'island_01' });
  e2.lobby.close(w);
  e2.at(RULES.abandonTime + 1);
  assert.equal(e2.lobby.level, null);
});

test('rematch on the same level: the first ask names it (no level: the same), the other joins', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.say(a, { type: 'play', level: 'island_03' });
  env.say(b, { type: 'play' });
  end(env.lobby);
  assert.equal(env.last(b).nextLevel, null, 'nobody asked yet');
  env.say(b, { type: 'rematch', level: 'island_03' });
  assert.deepEqual([env.last(a).state, env.last(a).nextLevel, env.last(a).level], ['ended', 'island_03', 'island_03']);
  env.say(a, { type: 'rematch' });
  assert.equal(env.lobby.state, 'playing');
  assert.deepEqual(env.made, ['island_03', 'island_03']);
  assert.equal(env.lobby.nextLevel, null);
  // with no level at all: the same level again
  end(env.lobby);
  env.say(a, { type: 'rematch' });
  env.say(b, { type: 'rematch' });
  assert.deepEqual(env.made, ['island_03', 'island_03', 'island_03']);
});

test("rematch with a new level: the first to ask decides, the other's ask joins it; welcome and full name the new level", () => {
  const env = setup();
  const a = env.join(), b = env.join(), v = env.join();
  env.say(a, { type: 'play', level: 'island_02' });
  env.say(b, { type: 'play' });
  end(env.lobby);
  env.say(b, { type: 'rematch', level: 'island_03' }); // B (side 1) asks first, for Tiny
  assert.equal(env.lobby.level, 'island_02', 'the ended match is still on its level ...');
  assert.equal(env.lobby.nextLevel, 'island_03', '... the next one will be on Tiny');
  assert.deepEqual([env.last(a).rematch, env.last(a).nextLevel, env.last(a).level], [[false, true], 'island_03', 'island_02'],
    "A's end screen shows B's choice; its page stays on the old island until the rematch starts");
  env.say(a, { type: 'rematch', level: 'island_01' }); // A's choice is ignored: it joins
  assert.equal(env.lobby.state, 'playing');
  assert.deepEqual(env.made, ['island_02', 'island_03']);
  for (const c of [a, b]) {
    assert.deepEqual([env.last(c).state, env.last(c).level], ['playing', 'island_03']);
    assert.equal(env.last(c, 'full').level, 'island_03', 'so a page on the old island moves');
  }
  assert.equal(env.last(v).level, 'island_03', 'a visitor too');
  // a phone that reloads onto the new island comes back seated in the new match
  const tokenA = env.token(a);
  env.lobby.close(a);
  const a2 = env.join(tokenA);
  assert.deepEqual([env.last(a2).side, env.last(a2).state, env.last(a2).level, env.last(a2, 'full').level], [0, 'playing', 'island_03', 'island_03']);
});

test('against the computer: Rematch with another level starts the next match on it at once', () => {
  const env = setup();
  const a = env.join();
  env.say(a, { type: 'play', level: 'island_02' });
  env.at(WAIT);
  assert.notEqual(env.lobby.botSide, null);
  end(env.lobby);
  env.say(a, { type: 'rematch', level: 'island_01' });
  assert.equal(env.lobby.state, 'playing');
  assert.notEqual(env.lobby.botSide, null, 'still against the computer');
  assert.deepEqual(env.made, ['island_02', 'island_01']);
  assert.deepEqual([env.last(a).level, env.last(a, 'full').level], ['island_01', 'island_01']);
  end(env.lobby);
  env.say(a, { type: 'rematch' });
  assert.deepEqual(env.made, ['island_02', 'island_01', 'island_01'], 'no level: the same again');
});

test('the level-change hold: a bot rematch on a new island waits (no bot, no clock, no snaps) until the page is back on it, or 8 s', () => {
  for (const back of ['hello', 'grace']) {
    const env = setup();
    const a = env.join(null, 'island_02');
    env.say(a, { type: 'playBot', level: 'island_02' });
    assert.equal(env.lobby.held, false, 'the page shows the match\'s level: no hold');
    end(env.lobby);
    env.say(a, { type: 'rematch', level: 'island_03' });
    assert.equal(env.lobby.state, 'playing');
    assert.equal(env.lobby.held, true, 'held: the page still shows island_02');
    const match = env.lobby.match;
    const snapsBefore = env.sent.get(a).filter((m) => m.type === 'snap').length;
    env.say(a, { type: 'move', ids: [1], x: 200, z: 141 }); // an order sent from the old page: dropped
    for (let i = 0; i < 60; i++) { env.t += 1 / 30 * (back === 'grace' ? 0.5 : 1); env.lobby.step(); }
    assert.equal(match.time, 0, `${back}: no clock while held`);
    assert.equal(env.lobby.bot.stats.thinks, 0, `${back}: the computer does not think`);
    assert.equal(env.sent.get(a).filter((m) => m.type === 'snap').length, snapsBefore, `${back}: no snaps`);
    if (back === 'hello') {
      const token = env.token(a);
      env.lobby.close(a); // the page reloads ...
      env.lobby.step();
      assert.equal(match.time, 0);
      const a2 = env.join(token, 'island_03'); // ... and is back on island_03
      assert.equal(env.last(a2).side, 0);
      env.lobby.step();
      assert.ok(match.time > 0, 'released at once');
    } else {
      env.t += LEVEL_GRACE; // the page never came back on the new island
      env.lobby.step();
      assert.ok(match.time > 0, 'released after LEVEL_GRACE seconds');
    }
    assert.equal(env.lobby.held, false);
    for (let i = 0; i < 100; i++) env.lobby.step();
    assert.ok(env.lobby.bot.stats.thinks > 0, `${back}: the computer plays once released`);
  }
});

test('the hold is the same against a person (the pause tells nothing); both pages must be back; not held on the same level or for an old client', () => {
  const env = setup();
  const a = env.join(null, 'island_02'), b = env.join(null, 'island_02');
  env.say(a, { type: 'play', level: 'island_02' });
  env.say(b, { type: 'play' });
  assert.equal(env.lobby.held, false);
  end(env.lobby);
  env.say(a, { type: 'rematch' }); // the same level
  env.say(b, { type: 'rematch' });
  assert.equal(env.lobby.held, false, 'the same level: no hold');
  end(env.lobby);
  env.say(b, { type: 'rematch', level: 'island_01' });
  env.say(a, { type: 'rematch' });
  assert.equal(env.lobby.held, true);
  const match = env.lobby.match;
  const ta = env.token(a), tb = env.token(b);
  env.lobby.close(a);
  env.join(ta, 'island_01');
  env.lobby.step();
  assert.equal(match.time, 0, 'one page back is not enough');
  env.lobby.close(b);
  env.join(tb, 'island_01');
  env.lobby.step();
  assert.ok(match.time > 0, 'both back: released');

  // a first player whose page moves to the island it chose is held for too, with the computer
  const e2 = setup();
  const c = e2.join(null, 'island_02');
  e2.say(c, { type: 'play', level: 'island_03' });
  e2.at(WAIT);
  assert.equal(e2.lobby.state, 'playing');
  assert.equal(e2.lobby.held, true, 'its page is still on island_02');

  // old clients (no level in hello): never held
  const e3 = setup();
  const d = e3.join(), f = e3.join();
  e3.say(d, { type: 'play', level: 'island_03' });
  e3.say(f, { type: 'play' });
  assert.equal(e3.lobby.held, false);
});

test('nextLevel: an invalid level reaching the lobby is the same level; kept for an asker who reconnects; cleared after the abandon', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.say(a, { type: 'play', level: 'island_02' });
  env.say(b, { type: 'play' });
  end(env.lobby);
  env.lobby.message(a, { type: 'rematch', level: 'vignette' }); // past the parser only in a test
  assert.equal(env.lobby.nextLevel, 'island_02', 'an unknown level: the same level');
  const e2 = setup();
  const c = e2.join(), d = e2.join();
  e2.say(c, { type: 'play', level: 'island_02' });
  e2.say(d, { type: 'play' });
  end(e2.lobby);
  e2.say(c, { type: 'rematch', level: 'island_03' });
  const tokenC = e2.token(c);
  e2.lobby.close(c); // the asker leaves the end screen ...
  e2.at(60);
  assert.equal(e2.lobby.nextLevel, 'island_03', '... its ask stands while it may come back');
  const c2 = e2.join(tokenC);
  assert.deepEqual([e2.last(c2).state, e2.last(c2).nextLevel, e2.last(c2).rematch], ['ended', 'island_03', [true, false]]);
  e2.lobby.close(c2);
  e2.lobby.close(d);
  e2.at(60 + RULES.abandonTime + 1); // both gone: the lobby is cleared
  assert.equal(e2.lobby.state, 'idle');
  assert.equal(e2.lobby.nextLevel, null);
  assert.equal(e2.lobby.level, null);
});

// ---- on a real server ----

const levels = new Map(LEVELS.map((l) => [l.name, fixtureLevel({ sites: [{ kind: 'capture', x: 240, z: 141, r: 12.5 }] })]));

async function withServer(opts, fn) {
  const server = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, levels, seed: 1, log: () => {}, botWait: null, random: () => 0, ...opts });
  try {
    await fn(server);
  } finally {
    await server.close();
  }
}

/** A page's connection (src/net/client.js) on level `pageLevel`, with ws for the WebSocket. */
function page(port, pageLevelName) {
  const p = { msgs: [], moved: [], storage: new Map() };
  const storage = { getItem: (k) => p.storage.get(k) ?? null, setItem: (k, v) => p.storage.set(k, v) };
  p.client = connectGame({
    url: `ws://127.0.0.1:${port}/ws`, WebSocket, storage, level: pageLevelName,
    document: null, window: null, navigator: {}, wakeLock: { set() {}, refresh() {} },
    onWelcome: (m) => p.msgs.push(m), onFull: (m) => p.msgs.push(m), onSnap: (m) => p.msgs.push(m),
    onLevel: (name) => p.moved.push(name),
  });
  p.welcome = () => p.msgs.filter((m) => m.type === 'welcome').at(-1);
  return p;
}

async function until(cond, what, ms = 5000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('server: all levels at hand, a match on the chosen one; a page on the wrong level is moved to the right one', async () => {
  await withServer({}, async (server) => {
    assert.deepEqual([...server.levels.keys()], ['island_01', 'island_02', 'island_03']);
    const a = page(server.port, 'island_02');
    const b = page(server.port, 'island_02');
    await until(() => a.welcome() && b.welcome(), 'both welcomed');
    assert.equal(a.welcome().level, null);
    // A (its page on Small) chose Tiny under [Play]
    assert.equal(a.client.send({ type: 'play', level: 'island_03' }), true);
    await until(() => a.moved.length && b.moved.length, 'both pages moved');
    assert.deepEqual(a.moved, ['island_03'], 'the chooser\'s page moves to the island it chose');
    assert.deepEqual(b.moved, ['island_03'], 'the joiner\'s page moves before its Play');
    assert.equal(server.lobby.level, 'island_03');
    const tokenA = a.storage.get('tanky.token'), tokenB = b.storage.get('tanky.token');
    assert.ok(tokenA && tokenB, 'the tokens are kept for the reload');
    a.client.close();
    b.client.close();
    // the reloaded pages, on Tiny, with their tokens
    const a2 = page(server.port, 'island_03');
    a2.storage.set('tanky.token', tokenA);
    const b2 = page(server.port, 'island_03');
    b2.storage.set('tanky.token', tokenB);
    await until(() => a2.welcome() && b2.welcome(), 'both welcomed again');
    assert.deepEqual([a2.welcome().side, a2.welcome().state, a2.welcome().level], [0, 'waiting', 'island_03'], 'A is still seated');
    assert.deepEqual([b2.welcome().side, b2.welcome().state], [null, 'idle']);
    b2.client.send({ type: 'play', level: 'island_01' }); // B's remembered choice: ignored
    await until(() => b2.msgs.some((m) => m.type === 'full') && a2.msgs.some((m) => m.type === 'full'), 'both fulls');
    assert.ok(server.lobby.match.level === levels.get('island_03'), 'the server\'s match runs on island_03');
    assert.equal(b2.msgs.find((m) => m.type === 'full').level, 'island_03');
    await until(() => b2.msgs.some((m) => m.type === 'snap'), 'snaps');
    assert.deepEqual([a2.moved, b2.moved], [[], []], 'nobody moved again');
    // a page that comes in on the wrong level is moved, and gets no match state
    const c = page(server.port, 'island_01');
    await until(() => c.moved.length, 'the visitor moved');
    assert.deepEqual(c.moved, ['island_03']);
    assert.equal(c.msgs.length, 0, 'no welcome, full or snap reaches a page on the wrong island');
    // rematch keeps the level on the server
    server.lobby.match.result = { winner: 0, reason: 'eliminated' };
    await until(() => server.lobby.state === 'ended', 'ended');
    const ended = server.lobby.match;
    a2.client.send({ type: 'rematch' });
    b2.client.send({ type: 'rematch' });
    await until(() => server.lobby.match !== ended && server.lobby.state === 'playing', 'the rematch');
    assert.ok(server.lobby.match.level === levels.get('island_03'), 'the rematch is on island_03 again');
    for (const p of [a2, b2, c]) p.client.close();
  });
});

test('server: LEVEL is only the default: a Play naming no level plays it; an unknown default is refused at start', async () => {
  await withServer({ levelName: 'island_01' }, async (server) => {
    const a = page(server.port, 'island_01');
    await until(() => a.welcome(), 'welcome');
    a.client.send({ type: 'play' });
    await until(() => a.welcome().state === 'waiting', 'waiting');
    assert.equal(a.welcome().level, 'island_01');
    a.client.close();
  });
  await assert.rejects(startServer({ port: 0, host: '127.0.0.1', root: ROOT, levels, levelName: 'vignette', log: () => {} }), /default level vignette/);
  // a missing level folder stops the start, naming the folder
  await assert.rejects(loadLevels(ROOT, ['island_01', 'island_09']), /level folder levels\/island_09 .*could not be loaded, so the server does not start/);
});

test('server: a rematch on another level moves both pages there; reloaded with their tokens they play on it', async () => {
  await withServer({}, async (server) => {
    const a = page(server.port, 'island_02'), b = page(server.port, 'island_02');
    await until(() => a.welcome() && b.welcome(), 'welcomed');
    a.client.send({ type: 'play', level: 'island_02' });
    await until(() => a.welcome().state === 'waiting', 'waiting');
    b.client.send({ type: 'play' });
    await until(() => server.lobby.state === 'playing', 'playing');
    server.lobby.match.result = { winner: 1, reason: 'eliminated' };
    await until(() => a.welcome()?.state === 'ended' && b.welcome()?.state === 'ended', 'ended');
    a.client.send({ type: 'rematch', level: 'island_03' });
    await until(() => b.welcome().nextLevel === 'island_03', "B sees A's choice");
    assert.deepEqual([a.moved, b.moved], [[], []], 'nobody moves before the rematch starts');
    b.client.send({ type: 'rematch', level: 'island_02' });
    await until(() => a.moved.length && b.moved.length, 'both moved');
    assert.deepEqual([a.moved, b.moved], [['island_03'], ['island_03']]);
    assert.ok(server.lobby.match.level === levels.get('island_03'), 'the rematch runs on island_03');
    const tokens = [a, b].map((p) => p.storage.get('tanky.token'));
    a.client.close(); b.client.close();
    const pages = tokens.map((t) => { const p = page(server.port, 'island_03'); p.storage.set('tanky.token', t); return p; });
    await until(() => pages.every((p) => p.msgs.some((m) => m.type === 'full')), 'fulls on the new island');
    assert.deepEqual(pages.map((p) => [p.welcome().side, p.welcome().state, p.welcome().level]), [[0, 'playing', 'island_03'], [1, 'playing', 'island_03']]);
    assert.deepEqual(pages.map((p) => p.moved), [[], []]);
    for (const p of pages) p.client.close();
  });
});
