// island_03 side fairness (story 17, t68): a cheap guard on the cause, not a measurement of the fairness itself.
// Since #294 both HQs stand from the start on the base sites (match.js placeStartHq) and the computer builds round them at fixed places (bot_build.js PLACES). The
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
import { pickSite } from '../src/sim/bot_build.js';
import { giveBuilding, hqOf } from './helpers/hq.js';
import { hqGap } from '../src/sim/hq.js';

/** Metres between the footprints of buildings `a` and `b` (sampled along b's outline every half metre). */
function gapOf(a, b) {
  const c = Math.cos(b.heading), s = Math.sin(b.heading), hl = b.length / 2, hw = b.width / 2;
  let best = Infinity;
  for (let u = -hl; u <= hl + 1e-9; u += 0.5) for (const v of [-hw, hw]) best = Math.min(best, hqGap(a, b.x + c * u - s * v, b.z + s * u + c * v));
  for (let v = -hw; v <= hw + 1e-9; v += 0.5) for (const u of [-hl, hl]) best = Math.min(best, hqGap(a, b.x + c * u - s * v, b.z + s * u + c * v));
  return best;
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('island_03: both sides find room for a Workshop, a Tank Works and a Plant beside the start HQ, at most 40 m apart, at the start and with the field clear', async () => {
  const level = await loadLevelFromDisk(ROOT, 'island_03');
  for (const when of ['start', 'clear']) {
    const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
    if (when === 'clear') m.tanks = []; // later in a duel: the start units moved off
    for (const s of [0, 1]) {
      const hq = hqOf(m, s); // standing from the start (#294)
      for (const kind of ['workshop', 'tankWorks', 'plant']) {
        const p = pickSite(m, s, kind, 'behind');
        assert.ok(p, `${when}: side ${s} finds a site for its ${kind}`);
        const gap = gapOf(giveBuilding(m, s, kind, p.x, p.z, p.dir), hq);
        assert.ok(gap <= 40, `${when}: side ${s}'s ${kind} stands ${gap.toFixed(1)} m from its HQ`);
      }
    }
  }
});
