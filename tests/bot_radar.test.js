// Issue #403: the computer and the Owl (src/sim/bot_radar.js): when it buys one, where it stands and when it leaves, what its Vipers, its scout and its Kestrel do with
// a contact, the hunt for an enemy one, and the proof that it knows no more of a contact than a player.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { baseOf, createMatch, drainEvents, placeStartHq, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { createKestrelBrain, kestrelStep } from '../src/sim/bot_kestrel.js';
import { VIPERS, createViperBrain, viperBuy } from '../src/sim/bot_viper.js';
import { AGAIN, AHEAD, CALM, FIGHTERS, LOOK, WAIT, createRadarBrain, radarBuy, radarLook, radarSaves, radarSaw, radarStep, servesOwl, shortOf } from '../src/sim/bot_radar.js';
import { seesTank } from '../src/sim/vision.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TURN = RULES.radar.turn, up = { deploy: 2, unfold: 1 };
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL); });
const usable = (m, t, p) => p;

/** A match with both HQs and no units; `geo` side 0's frame, `along(a, b)` a metres from its base towards the enemy, b beside the road. */
function field(mode = 'sandbox') {
  const m = createMatch(level, buildNavGrid(level), { mode, seed: 3 });
  if (mode === 'sandbox') { placeStartHq(m, 0); placeStartHq(m, 1); }
  m.tanks = [];
  const own = baseOf(level, 0), foe = baseOf(level, 1), l = Math.hypot(foe.x - own.x, foe.z - own.z), ux = (foe.x - own.x) / l, uz = (foe.z - own.z) / l;
  const geo = { site: { x: own.x + ux * 40, z: own.z + uz * 40, r: 12 }, own, enemy: foe, ux, uz, nx: -uz, nz: ux };
  const along = (a, b = 0) => ({ x: own.x + ux * a + geo.nx * b, z: own.z + uz * a + geo.nz * b });
  const add = (side, kind, p, o = {}) => { const t = Object.assign(createTank({ id: m.nextId++, side, kind, x: p.x, z: p.z, heading: 0 }), o); m.tanks.push(t); return t; };
  const maker = (side, kind) => m.structures.push({ id: 200900 + m.structures.length, side, kind, x: 0, z: 0, hp: 800, built: 1, ruin: false, powered: true, seen: [side === 0, side === 1], build: { queue: [], left: 0, ready: [] } });
  return { m, geo, along, add, maker };
}
const seen = (m) => m.tanks.filter((t) => t.side === 1).map((t) => ({ id: t.id, kind: t.kind, x: t.x, z: t.z }));
const ask = (s, f, more = {}) => {
  const orders = [], mine = f.m.tanks.filter((t) => t.side === 0), used = new Set();
  radarSaw(s, f.m, 0);
  radarStep(s, f.m, { side: 0, geo: f.geo, mine, fighting: mine, seenNow: [], foeHq: f.geo.enemy, striking: false, used, usable, orders, max: 9, difficulty: 'normal', ...more });
  return Object.assign(orders, { used });
};
/** What the radar of side 0 told: contacts now, and the enemy Owl's marker. */
const told = (m, contacts, foeOwl = null) => { m.radar = [{ contacts: contacts.map((c) => ({ ...c, at: m.time })), last: new Map(), foeOwl: foeOwl && { ...foeOwl, at: m.time } }, { contacts: [], last: new Map(), foeOwl: null }]; };

test('it buys one Owl at five fighting units, with its wheeled extension and a loadout for it; after a loss not at once', () => {
  const f = field(), { m, add, along, maker } = f, s = createRadarBrain(), buy = (spare = 1e6, n = FIGHTERS) => { radarSaw(s, m, 0); return radarBuy(s, m, 0, spare, n); };
  assert.equal(FIGHTERS, 5);
  assert.equal(buy(), null, 'no extension');
  maker(0, 'extWheeled');
  assert.equal(buy(1e6, 4), null); assert.equal(buy(RULES.cost.radar - 1), null);
  assert.deepEqual(buy(RULES.cost.radar), { type: 'buy', kind: 'radar', why: 'owl' });
  const calm = { fighters: 5, foes: 5, calm: true }, saves = (o = {}, d = 'normal') => radarSaves(s, m, 0, { ...calm, ...o }, d);
  assert.deepEqual([saves(), saves({ foes: 6 }), saves({ calm: false }), saves({ fighters: 4, foes: 0 })], [true, false, false, false], 'it saves for it, not while it is behind');
  const owl = add(0, 'radar', along(20));
  assert.equal(buy(), null, 'one a side'); assert.equal(saves(), false);
  maker(0, 'extTracked');
  assert.deepEqual([saves(), saves({}, 'easy')], [true, false], 'then for the Vipers that go with it, but on easy they do not fire at contacts');
  assert.ok(servesOwl(m, 0, 'hard') && !servesOwl(m, 0, 'easy') && !servesOwl(m, 1, 'hard'));
  const v = createViperBrain();
  assert.equal(viperBuy(v, m, 0, 1e6, false), null); assert.equal(viperBuy(v, m, 0, 1e6, true).kind, 'atgm');
  for (let i = 0; i < VIPERS; i++) add(0, 'atgm', along(30, 10 * i));
  assert.equal(saves(), false); assert.equal(viperBuy(v, m, 0, 1e6, true), null);
  m.time = 100; owl.hp = 0; m.tanks.shift();
  assert.equal(buy(), null); m.time = 100 + AGAIN - 1; assert.equal(buy(), null); m.time = 100 + AGAIN; assert.ok(buy());
  m.loadouts = [['light', 'atgm'], null];
  assert.equal(buy(), null);
});

test('the Owl stands near its HQ behind the muster and is left alone there; an enemy close by or a hit sends it away, quiet brings it back', () => {
  const f = field(), { m, add, along, geo } = f, s = createRadarBrain(), owl = add(0, 'radar', along(5));
  const [go] = ask(s, f);
  const a = (go.x - geo.own.x) * geo.ux + (go.z - geo.own.z) * geo.uz;
  assert.ok(go.type === 'move' && Math.abs(a - AHEAD) < 0.1 && a < 40, `${a} m in front of its HQ`);
  const there = () => { Object.assign(owl, { x: go.x, z: go.z }, up); };
  there(); m.time = 20;
  for (let i = 0; i < 5; i++) { m.time += 5; const o = ask(s, f); assert.equal(o.length, 0); assert.ok(o.used.has(owl.id), 'no other rule moves it'); }
  const foe = add(1, 'light', { x: owl.x + geo.ux * 40, z: owl.z + geo.uz * 40 });
  const [flee] = ask(s, f, { seenNow: seen(m) });
  assert.equal(flee.why, 'owl-flee');
  assert.ok(Math.hypot(flee.x - foe.x, flee.z - foe.z) > Math.hypot(owl.x - foe.x, owl.z - foe.z) + 20, 'away from it, past its own HQ');
  Object.assign(owl, { x: flee.x, z: flee.z }); m.tanks.pop();
  m.time += CALM - 1; assert.equal(ask(s, f).length, 0, 'not yet');
  m.time += 2; assert.deepEqual(ask(s, f).map((o) => [o.why, o.x, o.z]), [['owl-place', go.x, go.z]]);
  there(); m.time += 20; ask(s, f); owl.hp -= 20;
  const [aside] = ask(s, f);
  assert.equal(aside.why, 'owl-flee', 'hit by what it does not see: a missile at its marker');
  assert.ok(Math.hypot(aside.x - owl.x, aside.z - owl.z) > 20);
});

test('a set-up, loaded Viper fires at a contact that stands: found at the same place a turn before; not on easy, not twice, never near an own unit', () => {
  const start = () => { const f = field(), s = createRadarBrain(); f.add(0, 'radar', f.along(24, 16), up); const v = f.add(0, 'atgm', f.along(40, 22), { ...up, reload: 0 }); s.id = f.m.tanks[0].id; s.hp = 70; s.spot = { x: f.m.tanks[0].x, z: f.m.tanks[0].z }; return { ...f, f, s, v }; };
  const shots = (o) => o.filter((k) => k.type === 'attackContact').map((k) => [k.ids[0], k.x, k.z]);
  const P = (f) => { const p = f.along(100, 10); return { x: Math.round(p.x), z: Math.round(p.z) }; };
  const twice = (c, move = 0, more = {}) => { const p = P(c); c.m.time = 50; told(c.m, [p]); ask(c.s, c.f, more); c.m.time += TURN; told(c.m, [{ x: p.x + move, z: p.z }]); return shots(ask(c.s, c.f, more)); };
  let c = start(), p = P(c);
  told(c.m, [p]); assert.deepEqual(shots(ask(c.s, c.f)), [], 'once: it may be driving');
  c = start(); assert.deepEqual(twice(c), [[c.v.id, p.x, p.z]]);
  c.m.time += TURN; told(c.m, [p]); assert.deepEqual(shots(ask(c.s, c.f)), [], 'the missile has only just landed');
  c.m.time += WAIT; told(c.m, [p]); ask(c.s, c.f); c.m.time += TURN; told(c.m, [p]); assert.equal(shots(ask(c.s, c.f)).length, 1, 'something still stands there');
  c = start(); assert.deepEqual(twice(c, 6), [], 'it drives');
  c = start(); assert.deepEqual(twice(c, 0, { difficulty: 'easy' }), []);
  c = start(); c.v.reload = 3; assert.deepEqual(twice(c), [], 'it reloads');
  c = start(); Object.assign(c.v, { deploy: 1, unfold: 0.5 }); assert.deepEqual(twice(c), [], 'not set up yet');
  c = start(); c.m.tanks[0].deploy = 3; assert.deepEqual(twice(c), [], 'the Owl folds');
  c = start(); c.add(0, 'light', { x: p.x + 5, z: p.z }); assert.deepEqual(twice(c), [], 'an own unit beside it');
  c = start(); c.add(1, 'heavy', c.along(90, 20)); assert.deepEqual(twice(c, 0, { seenNow: seen(c.m) }), [], 'an enemy in its own range: it fires at that by itself');
  // The enemy's Owl first: its marker is told, and stands on one of the contacts.
  c = start(); const far = c.along(120, 5), q = { x: Math.round(far.x), z: Math.round(far.z) };
  c.m.time = 50; told(c.m, [p, q], q); ask(c.s, c.f); c.m.time += TURN; told(c.m, [p, q], q);
  assert.deepEqual(shots(ask(c.s, c.f)), [[c.v.id, q.x, q.z]]);
});

test('the scout and the Kestrel\'s watch drone go to the nearest contact', () => {
  const f = field(), { m, add, along, geo } = f, s = createRadarBrain(), hare = add(0, 'buggy', along(40));
  assert.equal(radarLook(s, m, hare), null);
  const near = along(125), c = { x: Math.round(near.x), z: Math.round(near.z) }, off = along(140, 30);
  told(m, [{ x: Math.round(off.x), z: Math.round(off.z) }, c]); radarSaw(s, m, 0);
  assert.deepEqual(radarLook(s, m, hare), c);
  const to = shortOf(hare, c);
  assert.ok(Math.abs(Math.hypot(to.x - c.x, to.z - c.z) - LOOK) < 1e-9 && LOOK < RULES.vision.buggy, 'it stops where it can see the place');
  assert.equal(shortOf({ x: c.x + LOOK - 1, z: c.z }, c), null, 'close enough');
  const truck = add(0, 'uav', along(30), { ...up, aboard: 4 }), orders = [];
  kestrelStep(createKestrelBrain(), m, { side: 0, geo, mine: [truck], fighting: [], seenNow: [], used: new Set(), usable, orders, max: 9, look: (p, r) => radarLook(s, m, p, r) });
  assert.deepEqual(orders.filter((o) => o.why === 'kestrel-watch').map((o) => [o.x, o.z]), [[c.x, c.z]]);
  m.time += TURN + 0.1; m.radar[0].contacts = []; radarSaw(s, m, 0);
  assert.equal(radarLook(s, m, hare), null, 'over with the turn');
});

test('at most two fast units hunt an enemy Owl: one it sees, or its marker when it stands away from the enemy HQ or a strike is on', () => {
  const start = () => { const f = field(), s = createRadarBrain(); const fast = [0, 6, 12].map((b, i) => f.add(0, ['light', 'lynx', 'buggy'][i], f.along(50, b))); f.add(0, 'heavy', f.along(52)); return { ...f, f, s, fast }; };
  let c = start(); const owl = c.add(1, 'radar', c.along(75), up);
  let [o] = ask(c.s, c.f, { seenNow: seen(c.m) });
  assert.deepEqual([o.type, o.target, o.ids.length], ['attack', owl.id, 2]);
  assert.ok(o.ids.every((id) => c.fast.some((t) => t.id === id)), 'no Bison');
  for (const id of o.ids) c.m.tanks.find((t) => t.id === id).target = owl.id;
  const again = ask(c.s, c.f, { seenNow: seen(c.m) });
  assert.equal(again.length, 0, 'two are enough'); assert.ok(o.ids.every((id) => again.used.has(id)), 'and nothing else calls them away');
  const mark = (a) => { const p = c.along(a); return { x: Math.round(p.x), z: Math.round(p.z) }; };
  c = start(); told(c.m, [], mark(80)); [o] = ask(c.s, c.f);
  assert.deepEqual([o.type, o.why, o.ids.length, o.x, o.z], ['move', 'owl-marker', 2, mark(80).x, mark(80).z], 'a marker is a place: a drive, no attack');
  c = start(); told(c.m, [], mark(126)); assert.equal(ask(c.s, c.f).length, 0, 'under the guns of its HQ');
  assert.equal(ask(c.s, c.f, { striking: true })[0].why, 'owl-marker');
  c = start(); told(c.m, [], mark(80)); c.m.time += TURN * 2; assert.equal(ask(c.s, c.f).length, 0, 'an old marker: it folded and left');
});

test('it knows no more of a contact than a player: whatever the unit behind it is, wherever it is by now, its orders are the same', () => {
  /** A whole computer on side 0 with an Owl, two Vipers, a Hare and a Kestrel; two units of side 1 stand in the fog. `change` alters them after two turns. */
  const run = (difficulty, change) => {
    const f = field('duel'), { m, add, along, maker } = f;
    placeStartHq(m, 0); placeStartHq(m, 1); maker(0, 'extWheeled'); maker(0, 'extTracked');
    m.money = [600000, 0];
    add(0, 'radar', along(24, 16), up);
    if (difficulty !== 'easy') for (const b of [22, -22]) add(0, 'atgm', along(40, b), up); // on easy they would drive to their ambush and see the two
    for (let i = 0; i < 3; i++) add(0, 'light', along(26, 8 * i - 14));
    const hidden = [add(1, 'heavy', along(125, 6)), add(1, 'howitzer', along(125, -14))];
    for (const t of hidden) t.reload = 1e9;
    const d = createBotDriver(createBot(0, { seed: 5, difficulty })), log = [], think = d.bot.think;
    d.bot.think = (match) => { const o = think(match); log.push(...o.map((k) => ({ ...k, t: Math.round(match.time * 1000) / 1000 }))); return o; };
    while (m.time < 2 * TURN + 1.2) { d.step(m); stepMatch(m); drainEvents(m); }
    for (const t of hidden) assert.ok(!seesTank(m, 0, t), 'in the fog');
    const before = log.length; assert.ok(m.radar[0].contacts.length >= 2);
    add(0, 'buggy', along(4, 30)); add(0, 'uav', along(16, -20), { ...up, aboard: RULES.uav.drones }); // only now: they would have seen the two
    for (const t of m.tanks) if (t.kind === 'atgm') Object.assign(t, along(38, t.id === m.tanks[1].id ? 22 : -22), up, { path: null, speed: 0, reload: 0, mark: null }); // both can fire: one at the place not fired at yet
    m.shells = [];
    change(m, hidden, along);
    for (const t of hidden) assert.ok(!m.tanks.includes(t) || !seesTank(m, 0, t), 'still in the fog');
    for (let i = 0; i < 2.5 / SIM_DT; i++) { m.time += SIM_DT; log.push(...think(m).map((k) => ({ ...k, t: Math.round(m.time * 1000) / 1000 }))); } // the match stands still but for its clock: what was told stays, the truth behind it differs
    return { log, after: log.slice(before) };
  };
  const changes = {
    'other kinds, nearly dead': (m, h) => { h[0].kind = 'mortar'; h[1].kind = 'radar'; for (const t of h) t.hp = 1; },
    'driven away': (m, h, along) => { Object.assign(h[0], along(132, 30)); Object.assign(h[1], along(132, -35)); for (const t of h) { t.prevX = t.x; t.prevZ = t.z; t.speed = 8; } },
    destroyed: (m, h) => { m.tanks = m.tanks.filter((t) => !h.includes(t)); },
    'more of them': (m, h, along) => { for (const b of [-30, 25]) m.tanks.push(Object.assign(createTank({ id: 900 + b, side: 1, kind: 'breaker', ...along(126, b), heading: 0 }), { reload: 1e9 })); },
  };
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const same = run(difficulty, () => {});
    const fired = same.after.filter((o) => o.type === 'attackContact').length;
    assert.equal(fired > 0, difficulty !== 'easy', `${difficulty}: ${fired} missiles ordered after it`);
    assert.ok(same.after.some((o) => o.why === 'kestrel-watch'), 'and a drone goes to look');
    for (const [name, change] of Object.entries(changes)) assert.deepEqual(run(difficulty, change).log, same.log, `${difficulty}: ${name}`);
  }
});

test('a whole match with an Owl a side is the same twice, and every order at a contact is a valid one', async () => {
  const { SIX, owlDuel } = await import('../tools/owl_trials.mjs');
  for (const seed of [3, 9, 14]) {
    const r = owlDuel(level, seed, { arm: 'both', loadout: SIX });
    assert.equal(r.invalid, 0);
    if (seed === 3) assert.deepEqual(owlDuel(level, seed, { arm: 'both', loadout: SIX }), r);
  }
  const none = owlDuel(level, 3, { arm: 'none', loadout: SIX });
  assert.deepEqual([none.alive, none.owls, none.contacts], [[0, 0], [[], []], [0, 0]]);
});
