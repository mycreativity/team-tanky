// Issue #437: the computer and the Vulture (src/sim/bot_airstrike.js): when and where it sends one, what it never does, and its way out of an enemy's.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, orderMove, placeStartHq, stepMatch } from '../src/sim/match.js';
import { hqOf } from '../src/sim/structures.js';
import { orderAirstrike, stripOf } from '../src/sim/airstrike.js';
import { STILL, bomberSaw, createBomberBrain } from '../src/sim/bot_bomber.js';
import { SAFE, createStrikeBrain, strikeDodge, strikeSaves, strikeStep } from '../src/sim/bot_airstrike.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_04'); });
const X = 105, Z = 126, A = RULES.airstrike;
const usable = (m, t, p) => p;

/** `n` enemy Jackals 9 m apart in a line along x through (X, Z), seen for STILL s by an own Hare; side 0 has a Vulture ready. */
function field({ n = 4, loadout = ['light', 'airstrike'] } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 3, loadouts: [loadout, null] });
  placeStartHq(m, 0); placeStartHq(m, 1);
  m.tanks = []; m.strikeAt = [0, 0];
  const add = (side, kind, x, z) => { const t = createTank({ id: m.nextId++, side, kind, x, z, heading: 0 }); t.reload = 1e9; m.tanks.push(t); return t; };
  for (let i = 0; i < n; i++) add(1, 'light', X - 13 + 9 * i, Z);
  add(0, 'buggy', X, Z + 40);
  stepMatch(m); m.events.length = 0;
  const condor = createBomberBrain(), foes = m.tanks.filter((t) => t.side === 1);
  bomberSaw(condor, foes, 0); m.time = STILL + 0.1; bomberSaw(condor, foes, m.time);
  const ask = (more = {}) => { const orders = []; const cost = strikeStep(createStrikeBrain(), m, { side: 0, still: condor.still, known: [], orders, max: 9, spare: 1e6, difficulty: 'normal', ...more }); assert.equal(cost, orders.length * A.cost); return orders; };
  return { m, add, ask };
}

test('it lays the strip along three or more units that stood still in a line, with money for its next unit left; not for two, not while loading, not without one in the loadout', () => {
  const { m, ask } = field();
  const [o] = ask();
  assert.equal(o.type, 'strike');
  assert.ok(Math.abs(Math.sin(o.heading)) < 0.05, `along the line: ${o.heading}`);
  const s = stripOf(level, o.x, o.z, o.heading);
  for (const t of m.tanks.filter((k) => k.side === 1)) assert.ok(Math.min(...s.bombs.map((b) => Math.hypot(b.x - t.x, b.z - t.z))) < 6);
  assert.equal(orderAirstrike(m, 0, o).ok, true, 'the rules accept it');
  assert.deepEqual(ask(), [], 'loading');
  assert.deepEqual(field().ask({ spare: A.cost + RULES.cost.light - 1 }), []);
  assert.deepEqual(field({ n: 2 }).ask(), []);
  assert.deepEqual(field({ loadout: ['light'] }).ask(), []);
});

test('never with an own unit within SAFE m of the strip, never at the HQ, and on normal not under a Mantis it has seen; easy does not look', () => {
  const a = field();
  a.add(0, 'light', X, Z + A.blastRadius + SAFE - 2);
  assert.deepEqual(a.ask(), []);
  const b = field({ n: 0 }), hq = hqOf(b.m, 1), condor = createBomberBrain();
  for (const i of [0, 1, 2]) b.add(1, 'light', hq.x - 9 + 9 * i, hq.z);
  hq.seen[0] = true;
  bomberSaw(condor, b.m.tanks.filter((t) => t.side === 1), 0);
  assert.deepEqual(b.ask({ still: condor.still }), []);
  const c = field(), known = [{ id: 9, kind: 'airdefence', x: X, z: Z + 20 }];
  assert.deepEqual(c.ask({ known }), []);
  assert.equal(c.ask({ known, difficulty: 'easy' }).length, 1);
});

test('it saves for a flight only with a target, an escort and calm', () => {
  const { m } = field(), s = createStrikeBrain(), ok = { fighters: 6, foes: 2, calm: true };
  m.money[0] = 150000;
  assert.equal(strikeSaves(s, m, 0, ok), false);
  s.wanted = m.time;
  assert.equal(strikeSaves(s, m, 0, ok), true);
  assert.equal(strikeSaves(s, m, 0, { ...ok, fighters: 3 }), false);
  assert.equal(strikeSaves(s, m, 0, { ...ok, calm: false }), false);
});

test('its units drive out of the line of an enemy aircraft; on hard none is hit, a deployed Mantis stays', () => {
  const lost = {};
  for (const difficulty of ['easy', 'hard']) {
    const { m, add } = field({ n: 4 }), s = createStrikeBrain();
    const g = add(1, 'airdefence', X - 32, Z + 3); g.deploy = 2; g.unfold = 1; g.rockets = 0; g.rearm = 99;
    assert.equal(orderAirstrike(m, 0, { x: X - 36, z: Z, heading: 0 }).ok, true);
    for (let i = 0; i < 14 / SIM_DT; i++) {
      if (i % 25 === 0) { // as the bot thinks: at most three orders every half second
        const orders = [];
        strikeDodge(s, m, { side: 1, mine: m.tanks.filter((t) => t.side === 1 && t.hp > 0), usable, orders, max: 3, difficulty });
        for (const o of orders) { assert.equal(o.ids.includes(g.id), false); orderMove(m, 1, o.ids, o.x, o.z); }
      }
      stepMatch(m); m.events.length = 0;
    }
    lost[difficulty] = 4 - m.tanks.filter((t) => t.side === 1 && t.kind === 'light' && t.hp === RULES.light.hp).length;
  }
  assert.equal(lost.hard, 0);
  assert.ok(lost.easy >= lost.hard);
});
