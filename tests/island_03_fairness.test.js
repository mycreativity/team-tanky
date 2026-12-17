// island_03 side fairness (story 17, t68): a cheap guard on the cause, not a measurement of the fairness itself.
// Since the base building (issue #237) each side places its HQ itself and the computer builds round it at fixed places (bot_build.js PLACES). The
// ground of island_03 is not the same to the metre for both sides, so the twins of before are gone there: what holds is that both sides find room
// for the whole base, close together. The level played now is valley_01: tests/valley_01.test.js holds its four buildings to twin places. Before:
// Since story 11 a side's Workshop is half its life (the clock counts the damage to every vital building, a base win needs the
// Workshop down too), and the computer builds its Workshop on the placeable hex furthest from the enemy HQ (bot_build.js
// pickSite 'behind'). On the old level the bay base's stood 67 m from its HQ off the enemy's way in, the massif base's 37 m
// from its HQ on it, and side 0 won about 70 % of bot duels. levels/island_03/build.py now gives the bay base the twin of
// the massif base's room (BAY_ROOM) and a tor where the massif's twin lay (BAY_TOR). Twin Workshop sites are needed for a fair
// level but not enough on their own: the same twin rooms with another scrap layout gave the massif base 62 % (story doc).
// The fairness is measured by bot duels, too slow here (about 2 s each, 1000 a side to tell 50 % from 45 %): the numbers are in
// wiki Stories-Units-Buildings-17-Island-Fairness, and tests/bot.test.js checks each side wins at least a third
// of its 48 duels.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { hqSite, pickSite } from '../src/sim/bot_build.js';
import { giveBuilding } from './helpers/hq.js';
import { gapOf } from '../src/sim/power.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('island_03: both sides find room for an HQ, a Workshop, a Tank Works and a Plant, at most 40 m apart, at the start and with the field clear', async () => {
  const level = await loadLevelFromDisk(ROOT, 'island_03');
  for (const when of ['start', 'clear']) {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
    if (when === 'clear') { m.tanks = []; m.wrecks = []; } // later in a duel: the start units moved off, the scrap salvaged
    for (const s of [0, 1]) {
      const o = hqSite(m, s), hq = giveBuilding(m, s, 'hq', o.x, o.z, o.dir);
      for (const kind of ['workshop', 'tankWorks', 'plant']) {
        const p = pickSite(m, s, kind, 'behind');
        assert.ok(p, `${when}: side ${s} finds a site for its ${kind}`);
        const gap = gapOf(giveBuilding(m, s, kind, p.x, p.z, p.dir), hq);
        assert.ok(gap <= 40, `${when}: side ${s}'s ${kind} stands ${gap.toFixed(1)} m from its HQ`);
      }
    }
  }
});
