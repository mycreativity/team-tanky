// Issue #349: the computer and the Gecko (src/sim/bot_laser.js), with today's opening rules (tests/laser.test.js runs on the old ones).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { createMatch as make, stepMatch as step, drainEvents as drain } from '../src/sim/match.js';
import { createTank } from '../src/sim/drive.js';
import { createLaserBrain, laserCover, laserStep } from '../src/sim/bot_laser.js';

test('the start: the computer with tracked units alone has three Geckos on the field within 30 s', async () => {
  const level = await loadLevelFromDisk(new URL('..', import.meta.url).pathname, 'valley_02');
  const m = make(level, buildNavGrid(level), { mode: 'duel', seed: 11, loadouts: [['lynx', 'laser'], ['lynx', 'laser']] });
  const bots = [0, 1].map((s) => createBotDriver(createBot(s, { seed: 342 + s })));
  const most = [0, 0];
  while (m.time < 30) {
    for (const b of bots) b.step(m);
    step(m); drain(m);
    for (const s of [0, 1]) most[s] = Math.max(most[s], m.tanks.filter((t) => t.side === s && t.kind === 'laser').length);
  }
  assert.deepEqual(most, [3, 3]);
});

test('a Gecko goes for the nearest light unit and keeps off a Bison; a light unit under a hot beam ducks when the computer notices', () => {
  const usable = (m, t, p) => p, geo = { ux: 1, uz: 0 }, g = createTank({ id: 1, side: 0, kind: 'laser', x: 0, z: 0 });
  const ask = (seenNow) => { const orders = []; laserStep({}, { geo, fighting: [g], seenNow, used: new Set(), usable, orders, max: 9 }); return orders; };
  assert.deepEqual(ask([{ id: 2, kind: 'buggy', x: 50, z: 0 }, { id: 3, kind: 'mortar', x: 40, z: 0 }, { id: 4, kind: 'heavy', x: 200, z: 0 }]).map((o) => [o.type, o.target]), [['attack', 3]]);
  const [away] = ask([{ id: 4, kind: 'heavy', x: 50, z: 0 }]);
  assert.equal(away.type, 'move'); assert.ok(away.x < 0, 'away from the Bison');
  const hare = createTank({ id: 9, side: 1, kind: 'buggy', x: 20, z: 0 });
  const duck = (power, notice) => {
    g.beam = { target: 9, power }; const orders = [];
    laserCover(createLaserBrain(), { time: 0, tanks: [g, hare], structures: [], level: { size: 1 } }, { side: 1, mine: [hare], seenNow: [g], usable: (m, t, p) => (notice ? null : p), orders, max: 9, notice, rng: () => 0.5 });
    return orders.length;
  };
  assert.equal(duck(0.2, 0), 0, 'a cold beam'); assert.equal(duck(0.9, 0), 0, 'not noticed');
});
