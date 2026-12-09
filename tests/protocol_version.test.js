// Issue #32: the protocol version. Money went x1000 (protocol 2), so a page from before must never be seated or read a match:
// the lobby refuses it a seat, closes the first hello of an old page with 1001 so it reloads (client.js onRestart), and welcomes
// it as 'full' after that (no reload loop).
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createLobby } from '../server/lobby.js';
import { parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const level = fixtureLevel();

function setup() {
  const env = { sent: new Map(), closed: [] };
  env.lobby = createLobby({
    createMatch: () => createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, seed: 1 }),
    random: () => 0, now: () => 0, send: (conn, msg) => { env.sent.get(conn)?.push(msg); return true; }, defaultLevel: 'fixture',
    closeConn: (conn) => env.closed.push(conn),
  });
  env.join = (text) => {
    const c = {};
    env.sent.set(c, []);
    env.lobby.open(c);
    env.lobby.message(c, parseClientMessage(text));
    return c;
  };
  env.last = (c, type = 'welcome') => env.sent.get(c).filter((m) => m.type === type).at(-1);
  return env;
}

test('PROTOCOL_VERSION is 2 (money x1000); a hello without v is protocol 1', () => {
  assert.equal(PROTOCOL_VERSION, 2);
  assert.equal(parseClientMessage('{"type":"hello"}').v, 1);
  assert.equal(parseClientMessage('{"type":"hello","v":2}').v, 2);
  assert.equal(parseClientMessage('{"type":"hello","v":"2"}').v, 1);
});

test('a current page is welcomed with the protocol and seated', () => {
  const env = setup();
  const a = env.join(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION }));
  assert.equal(env.last(a).protocol, PROTOCOL_VERSION);
  assert.equal(env.last(a).state, 'idle');
  env.lobby.message(a, parseClientMessage('{"type":"play"}'));
  assert.equal(env.last(a).side, 0);
  assert.equal(env.closed.length, 0);
});

test('an old page is closed once with 1001 (it reloads), then welcomed as full: never seated, never sent a match', () => {
  const env = setup();
  const old = JSON.stringify({ type: 'hello', token: 'old_page_token_1' }); // a page from before protocol 2 sends no v
  const a = env.join(old);
  assert.deepEqual(env.closed, [a], 'closed, so the old page is welcomed after a 1001 and reloads');
  assert.equal(env.sent.get(a).length, 0, 'nothing sent before the close');
  env.lobby.close(a);
  const b = env.join(old); // its reconnect (still old: a stale cache)
  assert.equal(env.closed.length, 1, 'not closed a second time: no reload loop');
  assert.equal(env.last(b).state, 'full');
  assert.equal(env.last(b).side, null);
  env.lobby.message(b, parseClientMessage('{"type":"play"}'));
  env.lobby.message(b, parseClientMessage('{"type":"playBot"}'));
  assert.equal(env.lobby.state, 'idle', 'its Play is ignored');
  // A current player starts a match: the old page gets no full state and no snaps.
  const c = env.join(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION }));
  env.lobby.message(c, parseClientMessage('{"type":"playBot"}'));
  assert.equal(env.lobby.state, 'playing');
  for (let i = 0; i < 4; i++) env.lobby.step();
  assert.ok(env.sent.get(c).some((m) => m.type === 'full'));
  assert.ok(!env.sent.get(b).some((m) => m.type === 'full' || m.type === 'snap'), 'the old page never reads new money');
  assert.equal(env.last(b).state, 'full');
});

test('an old page with no token is welcomed as full at once (nothing to remember it by)', () => {
  const env = setup();
  const a = env.join('{"type":"hello"}');
  assert.equal(env.closed.length, 0);
  assert.equal(env.last(a).state, 'full');
  assert.equal(env.last(a).side, null);
});
