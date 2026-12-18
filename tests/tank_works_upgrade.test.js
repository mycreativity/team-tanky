// Issue #249: the Tank Works has its own upgrade to level 2, which unlocks the Rhino. Each building is upgraded on its own; the enemy sees the
// level of a Tank Works it sees.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, LEVEL_REACHABLE, comingSoon } from '../src/sim/kinds.js';
import { drainEvents, orderBuy } from '../src/sim/match.js';
import { UPGRADABLE, damageStructure, orderUpgrade, structureMaxHp, tankWorksLevel, upgradeCostAt, workshopLevel } from '../src/sim/structures.js';
import { decodeFull, encodeFull, parseClientMessage } from '../src/net/protocol.js';
import { eventVisibleTo } from '../src/sim/vision.js';
import { LIMITS } from '../src/sim/rules_limits.js';
import { EXPLAIN } from '../src/admin/groups.js';
import { optionButtons } from '../src/ui/options_bar.js';
import { helpText } from '../src/ui/help.js';
import { workshopNews } from '../src/ui/moments.js';
import { giveWorkshop, giveTankWorks } from './helpers/workshop.js';
import { stepUntil } from './helpers/queue.js';
import { hqMatch } from './helpers/hq.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });

const fresh = () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  m.money = [1e7, 1e7];
  return m;
};
const wire = (msg) => JSON.parse(JSON.stringify(msg));

test('the rules: the Tank Works upgrade costs, takes and adds what the Workshop\'s does (the proposal in #249), each number with a limit and an admin text', () => {
  const tw = RULES.structure.tankWorks, ws = RULES.structure.workshop;
  assert.deepEqual([tw.upgradeCost, tw.upgradeTime, tw.upgradeHp], [ws.upgradeCost, ws.upgradeTime, ws.upgradeHp]);
  for (const f of ['upgradeCost', 'upgradeTime', 'upgradeHp']) {
    assert.ok(LIMITS[`structure.tankWorks.${f}`], `limit ${f}`);
    assert.ok(EXPLAIN[`structure.tankWorks.${f}`], `admin text ${f}`);
  }
  assert.deepEqual(UPGRADABLE, { workshop: 3, tankWorks: 2 });
  assert.equal(LEVEL_REACHABLE.tankWorks, 2);
  assert.equal(comingSoon('breaker'), false, 'the Rhino can be built again');
  assert.equal(upgradeCostAt(1, 'tankWorks'), tw.upgradeCost);
  assert.equal(upgradeCostAt(1), ws.upgradeCost, 'the Workshop is the default');
  assert.equal(upgradeCostAt(2), ws.rackCost);
});

test('a level 1 Tank Works refuses the Rhino; its upgrade: refusals in order, the price at once, 20 s, its queue keeps building, then the Rhino, more health; no level 3', () => {
  const run = () => {
    const m = fresh();
    assert.deepEqual(orderUpgrade(m, 0, 'tankWorks'), { ok: false, reason: 'invalid' }, 'no Tank Works');
    assert.deepEqual(orderUpgrade(m, 0, 'plant'), { ok: false, reason: 'invalid' }, 'a Plant has no upgrade');
    assert.deepEqual(orderUpgrade(m, 0, 'toString'), { ok: false, reason: 'invalid' });
    const tw = giveTankWorks(m, 0);
    tw.built = 0.5;
    assert.deepEqual(orderUpgrade(m, 0, 'tankWorks'), { ok: false, reason: 'invalid' }, 'not finished');
    tw.built = 1;
    m.money[0] = RULES.structure.tankWorks.upgradeCost - 1000;
    assert.deepEqual(orderUpgrade(m, 0, 'tankWorks'), { ok: false, reason: 'money' });
    m.money[0] = 1e7;
    tw.hp -= 100; // damage taken stays taken
    assert.equal(orderBuy(m, 0, 'breaker').reason, 'locked', 'level 1: no Rhino');
    assert.ok(orderBuy(m, 0, 'lynx').ok);
    assert.ok(orderUpgrade(m, 0, 'tankWorks').ok);
    assert.equal(m.money[0], 1e7 - RULES.cost.lynx - RULES.structure.tankWorks.upgradeCost);
    assert.deepEqual(orderUpgrade(m, 0, 'tankWorks'), { ok: false, reason: 'max' }, 'running');
    assert.equal(orderBuy(m, 0, 'breaker').reason, 'locked', 'an upgrade under way counts as level 1');
    const events = [];
    const secs = stepUntil(m, () => { events.push(...drainEvents(m)); return tw.level === 2; }, 40);
    assert.ok(Math.abs(secs - RULES.structure.tankWorks.upgradeTime) < 2 * SIM_DT, `took ${secs}`);
    assert.ok(events.some((e) => e.type === 'built' && e.kind === 'lynx'), 'the Lynx was built meanwhile');
    assert.ok(events.some((e) => e.type === 'upgrading' && e.id === tw.id) && events.some((e) => e.type === 'upgraded' && e.id === tw.id && e.level === 2));
    assert.equal(tw.hp, RULES.structure.tankWorks.hp - 100 + RULES.structure.tankWorks.upgradeHp);
    assert.equal(structureMaxHp(tw), RULES.structure.tankWorks.hp + RULES.structure.tankWorks.upgradeHp);
    assert.equal(tankWorksLevel(m, 0), 2);
    assert.deepEqual(orderUpgrade(m, 0, 'tankWorks'), { ok: false, reason: 'max' }, 'level 2 is the last');
    assert.ok(orderBuy(m, 0, 'breaker').ok, 'level 2: the Rhino');
    return { money: m.money, hp: tw.hp, tanks: m.tanks.map((t) => [t.id, t.x, t.z]) };
  };
  assert.deepEqual(run(), run());
});

test('each building on its own: the Tank Works\' level 2 leaves the Workshop at level 1 and the other way round; a fall loses the level', () => {
  const m = fresh();
  const ws = giveWorkshop(m, 0), tw = giveTankWorks(m, 0);
  assert.ok(orderUpgrade(m, 0, 'tankWorks').ok);
  assert.ok(orderUpgrade(m, 0).ok, 'the Workshop upgrades at the same time');
  stepUntil(m, () => tw.level === 2 && ws.level === 2, 40);
  const n = fresh();
  const ws2 = giveWorkshop(n, 0), tw2 = giveTankWorks(n, 0);
  assert.ok(orderUpgrade(n, 0, 'tankWorks').ok);
  stepUntil(n, () => tw2.level === 2, 40);
  assert.equal(workshopLevel(n, 0), 1, 'the Workshop stays at level 1');
  assert.equal(orderBuy(n, 0, 'airdefence').reason, 'locked', 'no Workshop level 2 unit');
  const o = fresh();
  const ws3 = giveWorkshop(o, 0), tw3 = giveTankWorks(o, 0);
  assert.ok(orderUpgrade(o, 0).ok);
  stepUntil(o, () => ws3.level === 2, 40);
  assert.equal(tankWorksLevel(o, 0), 1, 'the Tank Works stays at level 1');
  assert.equal(orderBuy(o, 0, 'breaker').reason, 'locked');
  damageStructure(n, tw2, 1e6, null);
  assert.equal(tw2.level, 1, 'the ruin lost the level');
  assert.equal(ws2.level, 1);
  void tw3;
});

test('protocol: the upgrade names its building (absent: the Workshop); the level of a Tank Works reaches the enemy who sees it, and its upgraded event only then', () => {
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'upgrade', kind: 'tankWorks' })), { type: 'upgrade', kind: 'tankWorks' });
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'upgrade' })), { type: 'upgrade', kind: 'workshop' });
  assert.equal(parseClientMessage(JSON.stringify({ type: 'upgrade', kind: 'plant' })), null);
  assert.equal(parseClientMessage(JSON.stringify({ type: 'upgrade', kind: 'constructor' })), null);
  const m = fresh();
  const tw = giveTankWorks(m, 0);
  orderUpgrade(m, 0, 'tankWorks');
  stepUntil(m, () => tw.level === 2, 40);
  const own = decodeFull(wire(encodeFull(m, 0))).structures.find((k) => k.id === tw.id);
  assert.equal(own.level, 2);
  const e = { type: 'upgraded', id: tw.id, side: 0, level: 2 };
  assert.equal(decodeFull(wire(encodeFull(m, 1))).structures.find((k) => k.id === tw.id), undefined, 'unseen: not sent');
  assert.equal(eventVisibleTo(m, 1, e), false, 'the enemy has not seen it');
  tw.seen[1] = true;
  const theirs = decodeFull(wire(encodeFull(m, 1))).structures.find((k) => k.id === tw.id);
  assert.equal(theirs.level, 2, 'the enemy sees its level');
  assert.equal(KINDS.breaker.needLevel, 2);
});

test('screens: [Upgrade] on a selected level 1 Tank Works (greyed while it runs, gone at level 2), its help text, its own moment; the Workshop\'s stays', () => {
  const tw = { id: 9, building: true, kind: 'tankWorks', level: 1, built: 1, upgrade: 0, ruin: false };
  const b = optionButtons([tw]).find((o) => o.id === 'upgradeWorks');
  assert.ok(b && b.price === RULES.structure.tankWorks.upgradeCost && !b.busy);
  assert.equal(optionButtons([tw]).some((o) => o.id === 'upgrade'), false, 'not the Workshop\'s button');
  assert.ok(optionButtons([{ ...tw, upgrade: 0.3 }]).find((o) => o.id === 'upgradeWorks').busy);
  assert.equal(optionButtons([{ ...tw, level: 2 }]).some((o) => o.id === 'upgradeWorks'), false);
  assert.equal(optionButtons([{ ...tw, built: 0.5 }]).some((o) => o.id === 'upgradeWorks'), false);
  assert.equal(optionButtons([{ ...tw, kind: 'workshop' }]).some((o) => o.id === 'upgradeWorks'), false);
  assert.match(helpText('option:upgradeWorks'), /Tank Works.*Rhino/);
  assert.match(helpText('structure:tankWorks'), /upgrade it for the Rhino/);
  assert.equal(workshopNews([{ type: 'upgraded', side: 0, kind: 'tankWorks', level: 2 }], 0), 'tankWorksUpgraded');
  assert.equal(workshopNews([{ type: 'upgraded', side: 0, kind: 'workshop', level: 2 }], 0), 'workshopUpgraded');
});

test('stats: the Tank Works\' upgrade is not the Workshop\'s level-2 time', () => {
  const m = fresh();
  const tw = giveTankWorks(m, 0);
  orderUpgrade(m, 0, 'tankWorks');
  stepUntil(m, () => tw.level === 2, 40);
  assert.equal(m.stats[0].workshopL2At, null);
});
