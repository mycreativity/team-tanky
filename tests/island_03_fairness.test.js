// island_03 side fairness (story 17, t68): a cheap guard on the cause, not a measurement of the fairness itself.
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
import { createMatch, islandCentre } from '../src/sim/match.js';
import { pickSite } from '../src/sim/bot_build.js';
import { HEX_FLAT } from '../src/world/hexgrid.js';
import { hqOf } from './helpers/hq.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The hex grid is anchored at the world origin, not at the island centre: a hex's twin lies up to a hex row (HEX_FLAT
// * sqrt(3) / 2, 8.7 m) off the nearest hex centre; on island_03 the pair is 2.9 m apart.
const TWIN_GAP = HEX_FLAT * Math.sqrt(3) / 2 / 2;

test('island_03: the computer builds both Workshops on twin hexes behind their HQs, at the start and with the field clear', { skip: '#237: the computer now chooses its HQ site as well; its sites are measured again there' }, async () => {
  const level = await loadLevelFromDisk(ROOT, 'island_03');
  const c = islandCentre(level);
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  for (const when of ['start', 'clear']) {
    if (when === 'clear') { m.tanks = []; m.wrecks = []; } // later in a duel: the start tanks moved off, the scrap salvaged
    const [a, b] = [0, 1].map((s) => pickSite(m, s, 'workshop', 'behind'));
    assert.ok(a && b, `${when}: both sides find a site`);
    const gap = Math.hypot(2 * c.x - a.x - b.x, 2 * c.z - a.z - b.z);
    assert.ok(gap <= TWIN_GAP, `${when}: side 1's Workshop (${b.x.toFixed(1)}, ${b.z.toFixed(1)}) is ${gap.toFixed(1)} m from the twin of side 0's (${a.x.toFixed(1)}, ${a.z.toFixed(1)})`);
    for (const [s, w] of [[0, a], [1, b]]) {
      const own = hqOf(m, s), foe = hqOf(m, 1 - s);
      assert.ok(Math.hypot(w.x - foe.x, w.z - foe.z) > Math.hypot(own.x - foe.x, own.z - foe.z), `${when}: side ${s}'s Workshop stands behind its HQ`);
    }
  }
});
