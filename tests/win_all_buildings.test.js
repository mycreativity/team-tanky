// Story 11: a side wins early only when every enemy vital building (the HQ and every Workshop) is down
// (src/sim/result.js, structures.js standing), and what a side without its HQ can still do (src/sim/hq.js).
import { test, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { damageHq } from '../src/sim/hq.js';
import { orderRepair } from '../src/sim/repair.js';
import { deliveryPoint } from '../src/sim/salvage.js';
import { damageTaken, duelResult } from '../src/sim/result.js';
import { STRUCTURES, damageStructure, standing } from '../src/sim/structures.js';
import { giveWorkshop } from './helpers/workshop.js';
import { TEXTS, createMoments, workshopNews } from '../src/ui/moments.js';
import { buyStateInto, lockNote } from '../src/ui/buy_panel.js';
import { workshopLeftInto } from '../src/ui/match_hud.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });
afterEach(() => { delete STRUCTURES.testHut; });

const fresh = () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  m.money = [1000000, 1000000];
  return m;
};
const killHq = (m, side) => damageHq(m, hqOf(m, side), 1e9, null);

test('HQ down with a finished Workshop up: no win, the match goes on; the Workshop down too: the other side wins (base)', () => {
  const m = fresh();
  const ws = giveWorkshop(m, 1);
  killHq(m, 1);
  stepMatch(m);
  assert.equal(m.result, null);
  assert.equal(standing(m, 1), true);
  const t = m.time;
  stepMatch(m);
  assert.ok(m.time > t, 'the clock runs on');
  damageStructure(m, ws, 1e9, null);
  stepMatch(m);
  assert.deepEqual(m.result, { winner: 0, reason: 'base' });
  assert.equal(drainEvents(m).filter((e) => e.type === 'ended').length, 1);
});

test('a rising Workshop keeps its side in the match', () => {
  const m = fresh();
  const ws = giveWorkshop(m, 0);
  ws.built = 0.2;
  killHq(m, 0);
  assert.equal(duelResult(m), null);
});

test('no Workshop ever built: the HQ down wins at once', () => {
  const m = fresh();
  killHq(m, 0);
  stepMatch(m);
  assert.deepEqual(m.result, { winner: 1, reason: 'base' });
});

test('both sides down in the same step: a draw', () => {
  const m = fresh();
  const a = giveWorkshop(m, 0), b = giveWorkshop(m, 1);
  killHq(m, 0); killHq(m, 1);
  assert.equal(duelResult(m), null);
  damageStructure(m, a, 1e9, null); damageStructure(m, b, 1e9, null);
  assert.deepEqual(duelResult(m), { winner: null, reason: 'draw' });
});

test('a structure kind without `vital` (a turret, story 05) does not keep a side in the match', () => {
  const m = fresh();
  STRUCTURES.testHut = { length: 4, width: 4, height: 2, cap: 3, near: ['hq'], vision: false };
  m.structures.push({ id: 299999, side: 1, kind: 'testHut', ruin: false, built: 1, seen: [true, true] });
  killHq(m, 1);
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'base' });
});

test('at the clock the damage to every vital building decides (HQ and Workshops; a ruin its whole health, a rising one against its progress)', () => {
  const m = fresh();
  const a = giveWorkshop(m, 0), b = giveWorkshop(m, 1);
  m.time = RULES.matchTime;
  assert.deepEqual(duelResult(m), { winner: null, reason: 'damage' }, 'no damage: a draw on the clock');
  assert.equal(damageTaken(m, 0), 0);
  hqOf(m, 1).hp -= 100;
  a.hp -= 150;
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'damage' }, 'the Workshop damage counts');
  assert.equal(damageTaken(m, 0), 150);
  killHq(m, 0);
  damageStructure(m, b, 1e9, null);
  assert.equal(damageTaken(m, 1), 100 + RULES.structure.workshop.hp, 'a ruin counts its whole health');
  assert.equal(damageTaken(m, 0), RULES.hq.hp + 150);
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'damage' });
  b.ruin = false; b.built = 0.5; b.hp = RULES.structure.workshop.hp * (RULES.build.startShare + 0.5 * (1 - RULES.build.startShare));
  assert.equal(Math.round(damageTaken(m, 1)), 100, 'a rising Workshop at its build health has taken nothing');
});

test('without an HQ: its queue refunded but for the unit in progress, HQ kinds locked, the Bison still bought, no HQ repair, the enemy sees the Workshop', () => {
  const m = fresh();
  const ws = giveWorkshop(m, 1);
  ws.seen[0] = false;
  for (const k of ['light', 'light', 'salvage']) assert.equal(orderBuy(m, 1, k).ok, true, k);
  const jackal = createTank({ id: m.nextId++, side: 1, kind: 'light', x: hqOf(m, 1).x - 25, z: hqOf(m, 1).z, heading: 0 });
  jackal.hp = 10;
  m.tanks.push(jackal);
  stepMatch(m);
  const before = m.money[1];
  killHq(m, 1);
  assert.equal(m.money[1] - before, RULES.cost.light + RULES.cost.salvage, 'the light in progress is lost, the rest refunded');
  assert.deepEqual(m.build[1].queue, []);
  assert.equal(ws.seen[0], true, 'the enemy is shown the Workshop');
  assert.deepEqual(orderBuy(m, 1, 'light'), { ok: false, reason: 'locked' });
  assert.equal(orderBuy(m, 1, 'heavy').ok, true, 'the Workshop still builds');
  assert.deepEqual(orderRepair(m, 1, [jackal.id]), { ok: false, reason: 'invalid' });
  stepMatch(m);
  assert.equal(m.result, null);
});

test('without an HQ a Mule drops its load at the ruin and is paid (no salvage door)', () => {
  const m = fresh();
  giveWorkshop(m, 0);
  killHq(m, 0);
  const p = deliveryPoint(m, 0);
  const mule = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: p.x, z: p.z, heading: 0 });
  mule.tow = { id: 999, kind: 'light', side: 1, x: p.x - 5, z: p.z, heading: 0, prevX: p.x - 5, prevZ: p.z, prevHeading: 0 };
  m.tanks.push(mule);
  drainEvents(m);
  stepMatch(m);
  assert.ok(drainEvents(m).some((e) => e.type === 'salvaged' && e.side === 0));
  assert.equal(mule.tow, null);
});

test('the page: an HQ falling raises the HQ lines (yours, the enemy\'s); HQ kinds show "Needs HQ" with your HQ down', () => {
  const fell = [{ type: 'destroyed', id: -2, side: 1, kind: 'hq', x: 0, z: 0, heading: 0, by: 3 }];
  assert.equal(workshopNews(fell, 0), 'hqLostFoe');
  assert.equal(workshopNews(fell, 1), 'hqLostOwn');
  assert.equal(TEXTS.lines.hqLostFoe, 'Enemy HQ destroyed: destroy the Workshop to win');
  assert.equal(TEXTS.lines.hqLostOwn, 'Your HQ is destroyed: defend the Workshop');
  const out = {};
  assert.equal(buyStateInto(5e6, 0, 'light', out, 0, 1, false).state, 'locked');
  assert.equal(lockNote('light', 1, false), 'Needs HQ');
  assert.equal(buyStateInto(5e6, 0, 'heavy', out, 0, 1, false).state, 'ready', 'the Workshop still sells');
  assert.equal(lockNote('light', 1, true), '');
});

test('the moments: the HQ-lost line wins over the "under attack" line of the killing shot', () => {
  const mo = createMoments();
  mo.update(100, 1, null);
  const s = mo.update(100.1, 1, null, true, null, 'hqLostOwn');
  assert.equal(s.line, 'hqLostOwn');
});

test('the HUD: a side whose HQ is down shows its standing Workshop\'s health; with the HQ up (or no Workshop left) the HQ', () => {
  const ws = { side: 1, kind: 'workshop', hp: 450, level: 1, built: 1, ruin: false };
  const hut = { side: 0, kind: 'testHut', hp: 10, level: 1, built: 1, ruin: false };
  STRUCTURES.testHut = { length: 4, width: 4, height: 2, cap: 3, near: ['hq'], vision: false };
  const out = [7, 7];
  assert.deepEqual(workshopLeftInto(out, [1500, 0], [ws, hut]), [null, 0.5]);
  assert.deepEqual(workshopLeftInto(out, [0, 1500], [ws, hut]), [null, null], 'a non-vital building is no Workshop; an HQ up shows the HQ');
  ws.ruin = true;
  assert.deepEqual(workshopLeftInto(out, [1500, 0], [ws]), [null, null]);
});
