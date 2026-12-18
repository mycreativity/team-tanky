// The repair bay online (issue #242): the lobby takes a player's upgradeMule order into the match, and says why when it cannot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createLobby } from '../server/lobby.js';
import { parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveMule, hqMatch } from './helpers/hq.js';
import { giveRepairBay } from './helpers/workshop.js';

const level = fixtureLevel();

function online() {
  const env = { t: 1000, sent: new Map() };
  env.lobby = createLobby({
    createMatch: () => { const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }); m.money = [5e6, 5e6]; return m; },
    now: () => env.t, random: () => 0, newMatchId: () => 'match_id_1',
    send: (conn, msg) => { env.sent.get(conn).push(JSON.parse(JSON.stringify(msg))); return true; },
  });
  env.join = () => {
    const c = {};
    env.sent.set(c, []);
    env.lobby.open(c);
    env.lobby.message(c, parseClientMessage(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION })));
    return c;
  };
  env.say = (c, msg) => env.lobby.message(c, parseClientMessage(JSON.stringify(msg)));
  env.last = (c, type) => env.sent.get(c).filter((m) => m.type === type).at(-1);
  env.run = (seconds) => { for (let i = 0; i < seconds / SIM_DT; i++) env.lobby.step(); };
  env.a = env.join(); env.b = env.join();
  env.say(env.a, { type: 'play' }); env.say(env.b, { type: 'play' });
  env.m = env.lobby.match;
  return env;
}

test('online: {type: upgradeMule, ids} is refused without a bay, and with one the Mule goes on its upgrade trip', () => {
  const env = online(), { m } = env;
  const mule = m.tanks.find((t) => t.side === 0 && t.kind === 'salvage') ?? giveMule(m, 0);
  env.say(env.a, { type: 'upgradeMule', ids: [mule.id] });
  env.run(0.2);
  assert.deepEqual(env.last(env.a, 'refused'), { type: 'refused', reason: 'bay', upgradeMule: true });
  assert.equal(mule.repair ?? null, null);
  giveRepairBay(m, 0);
  env.say(env.a, { type: 'upgradeMule', ids: [mule.id] });
  env.run(0.2);
  assert.equal(mule.repair?.upgrade, true, 'on its way to the bay for the upgrade');
  assert.equal(env.sent.get(env.a).filter((x) => x.type === 'refused').length, 1, 'no second refusal');
});
