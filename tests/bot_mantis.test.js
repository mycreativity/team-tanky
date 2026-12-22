// The computer opponent and the Mantis (#246, #379): the hand-written rule in src/sim/bot.js (aaStep) that buys one when enough damage comes at
// its side through the air. Since the Mantis costs 150K (#379) shells count for their damage: before, four shells of a Beetle were enough.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { fireRocket } from '../src/sim/artillery.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';
import { giveWorkshop } from './helpers/workshop.js';

const level = fixtureLevel(), BOT = 1;

/** Mantises the computer buys in `seconds` while `n` shells of `damage` come down beside its HQ, one every `every` s. */
function bought({ n, damage, every = 1, seconds = 40 }) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3 });
  m.tanks = [];
  giveWorkshop(m, BOT);
  m.money = [0, 2e6];
  const hq = hqOf(m, BOT), driver = createBotDriver(createBot(BOT, { seed: 5 }));
  const gun = { id: 9999, side: 0, kind: 'artillery', x: hq.x - 60, z: hq.z, turret: 0 }; // not on the map: only its shells matter
  const rule = { ...RULES.artillery, damage, splash: 0, shellSpeed: 12 }; // slow, so that the computer, who looks once in a while, sees every one of them in the air
  let count = 0, fired = 0;
  for (let i = 0; i < Math.round(seconds / SIM_DT) && !m.result; i++) {
    if (fired < n && m.time >= fired * every) { fired++; fireRocket(m, gun, { x: hq.x - 20, z: hq.z }, rule); }
    driver.step(m); stepMatch(m);
    for (const e of drainEvents(m)) if (e.type === 'queued' && e.side === BOT && e.kind === 'airdefence') count++;
  }
  assert.equal(fired, n);
  return count;
}

test('the computer buys a Mantis against four rockets of a Scorpion, a second one against eight', () => {
  assert.equal(RULES.artillery.damage, 60);
  assert.equal(bought({ n: 0, damage: 60 }), 0);
  assert.equal(bought({ n: 3, damage: 60 }), 0);
  assert.equal(bought({ n: 4, damage: 60 }), 1);
  assert.equal(bought({ n: 8, damage: 60 }), 2, 'at most two a side');
});

test('the shells of a Beetle count for their damage (#379): four are no reason to buy one, twenty are', () => {
  assert.equal(RULES.mortar.damage, 12);
  assert.equal(bought({ n: 4, damage: 12 }), 0);
  assert.equal(bought({ n: 19, damage: 12 }), 0);
  assert.equal(bought({ n: 20, damage: 12 }), 1);
});
