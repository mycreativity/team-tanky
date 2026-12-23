// Issue #396: the computer and the Kestrel (src/sim/bot_kestrel.js) without the guard: it defends its truck with orders, strikes at what is worth it, buys its racks by the
// rules of a player, and goes only by what its side sees.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { baseOf, createMatch, drainEvents, placeStartHq, stepMatch } from '../src/sim/match.js';
import { seesTank } from '../src/sim/vision.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { createKestrelBrain, kestrelSaves, kestrelStep } from '../src/sim/bot_kestrel.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });
const X = 200, Z = 150;

function field() {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 3 });
  placeStartHq(m, 0); placeStartHq(m, 1);
  m.tanks = [];
  const own = baseOf(level, 0), foe = baseOf(level, 1), l = Math.hypot(foe.x - own.x, foe.z - own.z), ux = (foe.x - own.x) / l, uz = (foe.z - own.z) / l;
  const geo = { site: { x: own.x + ux * 40, z: own.z + uz * 40, r: 12 }, own, enemy: foe, ux, uz, nx: -uz, nz: ux };
  const add = (side, kind, x, z) => { const t = createTank({ id: m.nextId++, side, kind, x, z, heading: 0 }); t.reload = 1e9; m.tanks.push(t); return t; };
  const k = add(0, 'uav', X, Z); k.deploy = 2; k.unfold = 1;
  return { m, geo, add, k };
}
const ask = (s, f, more = {}) => {
  const orders = [], mine = f.m.tanks.filter((t) => t.side === 0);
  kestrelStep(s, f.m, { side: 0, geo: f.geo, mine, fighting: [], seenNow: f.m.tanks.filter((t) => t.side === 1), used: new Set(), usable: (m, t) => ({ x: t.x, z: t.z }), orders, max: 9, spare: 1e6, ...more });
  return orders;
};
const at = (orders, why) => orders.filter((o) => o.why === why).map((o) => o.target);

test('it defends its truck: as many drones as each enemy near it needs, the nearest first, and none twice', () => {
  const f = field(), s = createKestrelBrain();
  const far = f.add(1, 'mortar', X + 50, Z), near = f.add(1, 'buggy', X + 20, Z);
  const need = (t) => Math.ceil(t.hp / RULES.uav.strikeDamage);
  assert.deepEqual(at(ask(s, f), 'kestrel-defend'), [...Array(need(near)).fill(near.id), ...Array(Math.min(need(far), 4 - need(near))).fill(far.id)]);
  assert.deepEqual(at(ask(s, f), 'kestrel-defend').filter((id) => id === near.id), [], 'they are on their way');
});

test('it strikes what it can destroy with the drones it has and what is worth them; not a Bison, not what drives off, not under two Hares or a deployed Mantis', () => {
  const strikes = (kind, more = () => {}, ready = 4) => { const f = field(); f.k.aboard = ready; const e = f.add(1, kind, X + 100, Z); more(f, e); return at(ask(createKestrelBrain(), f), 'kestrel-strike').length; };
  assert.equal(strikes('light'), Math.ceil(RULES.light.hp / 40));
  assert.equal(strikes('light', undefined, 2), 0, 'two do not destroy it');
  assert.equal(strikes('heavy'), 0);
  assert.equal(strikes('light', (f, e) => { e.speed = 8; }), 0);
  assert.equal(strikes('light', (f) => { f.add(1, 'buggy', X + 100, Z + 5); }) > 0, true, 'one Hare does not stop it');
  assert.equal(strikes('light', (f) => { f.add(1, 'buggy', X + 100, Z + 5); f.add(1, 'buggy', X + 100, Z - 5); }), 0);
  assert.equal(strikes('light', (f) => { f.add(1, 'airdefence', X + 130, Z).deploy = 2; }), 0);
});

test('it buys a rack for an empty truck once there is a fight and money, one order, only for the empty places; and saves for it while it is not behind', () => {
  const f = field(), s = createKestrelBrain(), calm = { fighters: 4, foes: 3, calm: true };
  f.k.aboard = 0;
  const loads = (more) => ask(s, f, more).filter((o) => o.type === 'load');
  assert.deepEqual(loads(), [], 'nothing seen yet');
  f.add(1, 'light', X + 100, Z);
  assert.deepEqual(loads({ spare: 99999 }), []);
  assert.deepEqual(loads(), [{ type: 'load', id: f.k.id, why: 'kestrel-load', cost: 100000 }]);
  assert.equal(kestrelSaves(f.m, 0, calm), true);
  assert.equal(kestrelSaves(f.m, 0, { ...calm, foes: 5 }), false);
  assert.equal(kestrelSaves(f.m, 0, { ...calm, calm: false }), false);
  f.k.load = 5;
  assert.deepEqual([loads(), kestrelSaves(f.m, 0, calm)], [[], false]);
});

test('one goes to watch while it has two', () => {
  for (const [n, want] of [[2, 1], [1, 0]]) { const f = field(); f.k.aboard = n; assert.equal(ask(createKestrelBrain(), f).filter((o) => o.why === 'kestrel-watch').length, want); }
});

test('a whole bot: it keeps a Hare off its Kestrel by orders alone, pays for its racks, and never strikes at what its side does not see', () => {
  const f = field(), { m, k } = f;
  m.money = [250000, 0];
  k.aboard = 0;
  const bot = createBot(0, { seed: 4 }), given = [];
  const driver = createBotDriver({ ...bot, get decisions() { return bot.decisions; }, get roles() { return bot.roles; }, side: 0, report: bot.report, think(match) {
    const orders = bot.think(match);
    for (const o of orders) if (o.type === 'drone' && o.target !== undefined) { const e = match.tanks.find((t) => t.id === o.target); assert.ok(seesTank(match, 0, e), 'a seen enemy'); given.push(o.why); }
    return orders;
  } });
  const e = f.add(1, 'light', X + 25, Z);
  const spent = m.stats[0].spent;
  for (let i = 0; i < 40 / SIM_DT && e.hp > 0; i++) { driver.step(m); stepMatch(m); drainEvents(m); if (e.hp > 0) { e.x = k.x + 25; e.z = k.z; } }
  assert.ok(m.stats[0].spent - spent >= 100000, 'it bought a rack');
  assert.ok(e.hp <= 0, 'and destroyed it');
  assert.ok(given.includes('kestrel-defend'));
});
