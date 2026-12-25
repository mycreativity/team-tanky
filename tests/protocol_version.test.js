// Issue #32: the protocol version. Money went x1000 (protocol 2), so a page from before must never be seated or read a match:
// the lobby refuses it a seat, welcomes every old hello as 'full' with a token and then closes it with 1001 so it reloads
// (client.js onRestart), at most OUTDATED_CLOSES times per token in ten minutes (no reload loop).
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createLobby } from '../server/lobby.js';
import { parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch } from './helpers/hq.js';

const level = fixtureLevel();

function setup() {
  const env = { sent: new Map(), closed: [], t: 0 };
  env.lobby = createLobby({
    createMatch: () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }),
    random: () => 0, now: () => env.t, send: (conn, msg) => { env.sent.get(conn)?.push(msg); return true; }, defaultLevel: 'fixture',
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

test('PROTOCOL_VERSION is 38 (2: money x1000; 3: the Scorpion and the serial in the tank tuple; 4: story 01, fire only at seen ground; 5: issue #114, snaps send routes, structures and build queues only on a change; 6: issue #139, the lob flag in the shell tuple; 7: issue #160, auto-fire and target ids; 8: issue #169, the rank in the tank tuple; 9: issue #231, no aiming: the fire order and its events are gone; 10 to 18: base building and the journey; 19: #242, the repair bay, the upgraded Mule and the Mantis; 20: #179/#180, the Heron and the Rhino; 21: #283, the journey is the game; 22: #262, the Viper, a new kind; 23: #263, the Kestrel, a new kind; 24: #294, no Mule, wrecks, cables or repair, scorch; 25: #295, the HQ extensions, no building levels or upgrade order; 26: #349, the Gecko, a new kind; 27: #357, the game is played on valley_03; 28: kept for the Condor, #375; 29: #385, the HQ and its halls are one base; 30: #388, the game is played on valley_04); a hello without v is protocol 1', () => {
  assert.equal(PROTOCOL_VERSION, 38); // #501: the balance of all units and prices (38); // #433: the Bear and its roof gun (37); // #431: the Armadillo (36); // #437: the Vulture (35); // #356: the score and the final phase (34); // #429: the Fox (33); // #390: the Owl (32); // #375: the Condor (31); // #388: an app with an older bundle has no files of valley_04; // #385: a hall's hp is a share, 0..1 (29); // #357: an app with an older bundle has no files of valley_03; // #349: the Gecko and `beams` (26); // #295: the HQ extensions, no building levels; #294: the old economy removed (24)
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

test('an old page is welcomed as full with its token, then closed with 1001 (it reloads): never seated, never sent a match', () => {
  const env = setup();
  const old = JSON.stringify({ type: 'hello', token: 'old_page_token_1' }); // a page from before protocol 2 sends no v
  const a = env.join(old);
  assert.deepEqual(env.closed, [a], 'closed, so the old page is welcomed after a 1001 and reloads');
  assert.deepEqual(env.sent.get(a).map((m) => [m.type, m.state, m.side, m.token]), [['welcome', 'full', null, 'old_page_token_1']]);
  env.lobby.close(a);
  const b = env.join(old); // its reconnect: welcomed (the old client reloads on this welcome), and closed again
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

test('an old page with no token gets a token in its welcome and is closed, so it comes back with it and reloads', () => {
  const env = setup();
  const a = env.join('{"type":"hello"}');
  const w = env.last(a);
  assert.equal(w.state, 'full');
  assert.equal(w.side, null);
  assert.match(w.token, /\S/, 'a token to come back with');
  assert.deepEqual(env.closed, [a]);
  env.lobby.close(a);
  const b = env.join(JSON.stringify({ type: 'hello', token: w.token })); // its reconnect: the welcome makes it reload
  assert.equal(env.last(b).state, 'full');
});

test('a second tab on the same token also reloads; a page that stays old stops being closed (no loop) until ten minutes pass', () => {
  const env = setup();
  const old = JSON.stringify({ type: 'hello', token: 'old_page_token_2' });
  const cycle = () => { const x = env.join(old); env.lobby.close(x); const y = env.join(old); env.lobby.close(y); return [x, y]; };
  const tab1 = cycle();
  const tab2 = cycle(); // a second tab, after the first tab used its close
  assert.deepEqual(env.closed, [...tab1, ...tab2], 'both tabs closed, and both welcomed after the close: both reload');
  cycle(); // a stale cache: the reloaded page is still old (third reload)
  assert.equal(env.closed.length, 6);
  const stuck = env.join(old);
  assert.equal(env.closed.length, 6, 'not closed any more: no reload loop');
  assert.equal(env.last(stuck).state, 'full');
  env.lobby.close(stuck);
  env.t = 601; // ten minutes later it may try again
  env.join(old);
  assert.equal(env.closed.length, 7);
});
