// The computer's base by a given plan (issue #366, createBot's `plan`): what tools/buildings.mjs uses to measure a late start and what a
// building is worth. Without a plan nothing changes (tests/bot_base.test.js, tests/kinds_determinism.test.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { RULES } from '../src/sim/rules.js';

const level = await loadLevelFromDisk(new URL('..', import.meta.url).pathname, 'valley_02');

/** The first `seconds` of a duel in which the computer of side 0 has `plan` and side 1 only stands there: when side 0 placed and bought what, [[kind, at]]. */
function opening(plan, seconds) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3 }), d = createBotDriver(createBot(0, { seed: 3, plan })), out = [];
  while (m.time < seconds) {
    d.step(m); stepMatch(m);
    for (const e of drainEvents(m)) if (e.side === 0 && (e.type === 'placed' || e.type === 'queued') && e.kind !== 'hq') out.push([e.kind, m.time]);
  }
  return out;
}
const when = (list, kind) => list.find(([k]) => k === kind)?.[1] ?? null;

test('late: the first extension that many seconds later, the money for it kept back; everything else follows from that', () => {
  const now = opening(null, 60), late = opening({ late: 25 }, 60);
  assert.ok(when(now, 'extWheeled') < 4, `without a plan at once (${when(now, 'extWheeled')})`);
  assert.ok(Math.abs(when(late, 'extWheeled') - when(now, 'extWheeled') - 25) < 1.5, `25 s later (${when(now, 'extWheeled')} and ${when(late, 'extWheeled')})`);
  assert.equal(late[0][0], 'extWheeled', 'nothing before it');
});

test('idle: it does nothing at all until then', () => {
  const list = opening({ idle: 20 }, 40);
  assert.ok(list.length > 0 && list[0][1] >= 20 && list[0][1] < 22, JSON.stringify(list[0]));
});

test('first: the extension it begins with', () => {
  assert.equal(opening({ first: 'extTracked' }, 10)[0][0], 'extTracked');
  assert.equal(opening({ first: 'extWheeled' }, 10)[0][0], 'extWheeled');
});

test('plant and turret: from a match second on whether anything asks for one or not, or never', () => {
  assert.equal(when(opening(null, 100), 'plant'), null, 'without a plan none while nothing needs it');
  const early = when(opening({ plant: 30 }, 80), 'plant');
  assert.ok(early >= 30 && early <= 30 + RULES.structure.plant.cost / RULES.income, `a Plant from 0:30, as soon as its price is there (${early})`);
  const both = opening({ turret: 40 }, 100);
  assert.ok(when(both, 'gunTurret') > when(both, 'plant') && when(both, 'plant') >= 40, 'a Badger, and before it the Plant it needs');
  const none = opening({ turret: 40, plant: 'never' }, 100);
  assert.ok(when(none, 'plant') === null && when(none, 'gunTurret') === null, 'never a Plant: no turret that needs one either');
});
