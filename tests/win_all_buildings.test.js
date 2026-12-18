// Story 11: a side wins early only when every enemy vital building (the HQ and every Workshop) is down
// (src/sim/result.js, structures.js standing), and what a side without its HQ can still do (src/sim/hq.js).
import { test, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { drainEvents, orderBuy, stepMatch } from '../src/sim/match.js';
import { orderRepair } from '../src/sim/repair.js';
import { orderSalvage } from '../src/sim/salvage.js';
import { damageTaken, duelResult } from '../src/sim/result.js';
import { STRUCTURES, damageStructure, standing } from '../src/sim/structures.js';
import { giveWorkshop } from './helpers/workshop.js';
import { TEXTS, createMoments, workshopNews } from '../src/ui/moments.js';
import { buyStateInto, lockNote } from '../src/ui/buy_panel.js';
import { workshopLeftInto } from '../src/ui/match_hud.js';
import { giveBuilding, giveHq, hqMatch, hqOf, killHq } from './helpers/hq.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });
afterEach(() => { delete STRUCTURES.testHut; });

const fresh = () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  m.money = [1000000, 1000000];
  return m;
};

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
  STRUCTURES.testHut = { length: 4, width: 4, height: 2, cap: 3, vision: false };
  m.structures.push({ id: 250000, side: 1, kind: 'testHut', ruin: false, built: 1, seen: [true, true] });
  killHq(m, 1);
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'base' });
});

test('at the clock the damage to every vital building decides (HQs and Workshops), also what buildings took that fell since and one that still rose', () => {
  const m = fresh();
  const a = giveWorkshop(m, 0), b = giveWorkshop(m, 1);
  m.time = RULES.matchTime;
  assert.deepEqual(duelResult(m), { winner: null, reason: 'damage' }, 'no damage: a draw on the clock');
  assert.equal(damageTaken(m, 0), 0);
  damageStructure(m, hqOf(m, 1), 100, null);
  damageStructure(m, a, 150, null);
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'damage' }, 'the Workshop damage counts');
  assert.equal(damageTaken(m, 0), 150);
  killHq(m, 0);
  damageStructure(m, b, 1e9, null);
  assert.equal(damageTaken(m, 1), 100 + RULES.structure.workshop.hp, 'a fallen one took its whole health, no more');
  assert.equal(damageTaken(m, 0), RULES.structure.hq.hp + 150);
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'damage' });
  const c = giveBuilding(m, 1, 'workshop', b.x, b.z, b.dir);
  c.built = 0.5; c.hp = 400;
  damageStructure(m, c, 50, null);
  assert.equal(damageTaken(m, 1), 100 + RULES.structure.workshop.hp + 50, 'a rising one counts as well');
});

test('without an HQ: its queue refunded but for the unit in progress, the Mule locked, the Jackal still bought, no HQ repair, the enemy sees the Workshop', () => {
  const m = fresh();
  const ws = giveWorkshop(m, 1);
  ws.seen[0] = false;
  for (const k of ['salvage', 'salvage']) assert.equal(orderBuy(m, 1, k).ok, true, k);
  const hq = hqOf(m, 1), mule = createTank({ id: m.nextId++, side: 1, kind: 'salvage', x: hq.x - 25, z: hq.z, heading: 0 });
  mule.hp = 10;
  m.tanks.push(mule);
  stepMatch(m);
  const before = m.money[1];
  killHq(m, 1);
  assert.equal(m.money[1] - before, RULES.cost.salvage, 'the Mule in progress is lost, the rest refunded');
  assert.deepEqual(hq.build.queue, []);
  assert.deepEqual(orderBuy(m, 1, 'salvage'), { ok: false, reason: 'locked' });
  assert.equal(orderBuy(m, 1, 'light').ok, true, 'the Workshop still builds');
  assert.deepEqual(orderRepair(m, 1, [mule.id]), { ok: false, reason: 'bay' }); // no repair bay (#242): repairs happen only there
  for (let i = 0; i < 1 / SIM_DT; i++) stepMatch(m);
  assert.equal(m.result, null);
  assert.equal(ws.seen[0], true, 'the enemy is shown the Workshop');
});

test('without an HQ a Mule keeps its load, waits and delivers it at the next one; a salvage order is refused', () => {
  const m = fresh();
  giveWorkshop(m, 0);
  const at = killHq(m, 0);
  const mule = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: at.x + 30, z: at.z, heading: 0 });
  mule.auto = true;
  mule.tow = { id: 999, kind: 'light', side: 1, x: at.x + 25, z: at.z, heading: 0, prevX: at.x + 25, prevZ: at.z, prevHeading: 0 };
  m.tanks.push(mule);
  m.wrecks.push({ id: 998, side: 1, kind: 'light', x: at.x + 50, z: at.z, heading: 0, turret: 0 });
  const free = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: at.x + 30, z: at.z + 12, heading: 0 });
  m.tanks.push(free);
  assert.deepEqual(orderSalvage(m, 0, [free.id], 998), { ok: false, reason: 'locked' });
  drainEvents(m);
  const paid = () => { let n = 0; for (let i = 0; i < 60 / SIM_DT && !n; i++) { stepMatch(m); n = drainEvents(m).filter((e) => e.type === 'salvaged' && e.side === 0).length; } return n; };
  for (let i = 0; i < 5 / SIM_DT; i++) stepMatch(m);
  assert.equal(mule.tow?.id, 999, 'it keeps the wreck');
  assert.equal(drainEvents(m).some((e) => e.type === 'salvaged'), false);
  giveHq(m, 0, { back: 40 });
  assert.equal(paid(), 1, 'the new HQ takes it in');
});

test('the page: an HQ falling raises the HQ lines (yours, the enemy\'s); HQ kinds show "Needs HQ" with your HQ down', () => {
  const fell = [{ type: 'destroyed', id: 200001, side: 1, kind: 'hq', x: 0, z: 0, heading: 0, by: 3 }];
  assert.equal(workshopNews(fell, 0), 'hqLostFoe');
  assert.equal(workshopNews(fell, 1), 'hqLostOwn');
  assert.equal(TEXTS.lines.hqLostFoe, 'Enemy HQ destroyed: destroy the rest of the base to win');
  assert.equal(TEXTS.lines.hqLostOwn, 'Your HQ is destroyed: defend what is left');
  const out = {};
  assert.equal(buyStateInto(5e6, 0, 'salvage', out, 0, { hq: 0, workshop: 1 }).state, 'locked');
  assert.equal(lockNote('salvage', { hq: 0, workshop: 1 }), 'Needs HQ');
  assert.equal(buyStateInto(5e6, 0, 'light', out, 0, { hq: 0, workshop: 1 }).state, 'ready', 'the Workshop still sells');
  assert.equal(lockNote('salvage', { hq: 1, workshop: 1 }), '');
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
  STRUCTURES.testHut = { length: 4, width: 4, height: 2, cap: 3, vision: false };
  const out = [7, 7];
  assert.deepEqual(workshopLeftInto(out, [1500, 0], [ws, hut]), [null, 0.5]);
  assert.deepEqual(workshopLeftInto(out, [0, 1500], [ws, hut]), [null, null], 'a non-vital building is no Workshop; an HQ up shows the HQ');
  ws.ruin = true;
  assert.deepEqual(workshopLeftInto(out, [1500, 0], [ws]), [null, null]);
});
