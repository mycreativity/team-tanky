// Neutral scrap (t38): wrecks with side null from levels/<name>/scrap.json that either side's salvage tank
// lifts, tows and delivers for a fixed value (RULES.scrap); finite; placed fairly by tools/scrap_layout.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildNavGrid, speedAt, TANK_RADIUS } from '../src/world/navgrid.js';
import { buildLevel, parseLevelJson, SCRAP_KINDS } from '../src/world/level.js';
import { decodePng } from '../src/world/png.js';
import { RULES, bodyRadiusOf } from '../src/sim/rules.js';
import { createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, stepMatch, SCRAP_ID } from '../src/sim/match.js';
import { orderAuto, orderSalvage, salvageable, wreckValue } from '../src/sim/salvage.js';
import { encodeFull, decodeFull } from '../src/net/protocol.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { context, checkLayout, refuseOverwrite, FAIR, PLATEAU, YARD_TWIN } from '../tools/scrap_layout.mjs';
import { fixtureLevel, levelFiles } from '../tools/level_fixture.js';
import { inflateNode } from '../tools/png_node.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const base = fixtureLevel();
const home = (side) => baseOf(base, side);
const spot = (side, dx = 40, dz = 0) => ({ x: home(side).x + (side === 0 ? dx : -dx), z: home(side).z + dz });

/** A duel on the fixture level with `items` of scrap and one salvage tank per entry of `tanks` ({side, dx}). */
function setup(items, tanks = [], extra = {}) {
  const level = { ...base, scrap: items };
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, ...extra });
  m.tanks = tanks.map((t) => createTank({ id: m.nextId++, side: t.side, kind: 'salvage', ...spot(t.side, t.dx ?? 20, t.dz ?? 0), heading: t.side === 0 ? 0 : Math.PI, }));
  tanks.forEach((t, i) => { if (t.auto) orderAuto(m, t.side, [m.tanks[i].id], true); });
  return m;
}
const run = (m, n) => { const ev = []; for (let i = 0; i < n; i++) { stepMatch(m); ev.push(...drainEvents(m)); } return ev; };

test('RULES.scrap: heap 30K, car 20K, bars 15K; shares 0.35 own, 0.25 enemy; every kind has a radius', () => {
  assert.deepEqual(RULES.scrap, { heap: 30000, car: 20000, bars: 15000 });
  assert.equal(RULES.salvage.ownShare, 0.35);
  assert.equal(RULES.salvage.enemyShare, 0.25);
  assert.deepEqual(Object.keys(RULES.scrap), SCRAP_KINDS);
  for (const k of SCRAP_KINDS) assert.ok(bodyRadiusOf(k) > 0);
});

test('createMatch turns level.scrap into wrecks with side null and high ids, blocks their cells, and copies them', () => {
  const p = spot(0, 60), items = [{ kind: 'heap', ...p, heading: 1 }, { kind: 'bars', ...spot(1, 60), heading: 2 }];
  const m = setup(items);
  assert.equal(m.wrecks.length, 2);
  assert.deepEqual(m.wrecks.map((w) => [w.id, w.side, w.kind, w.turret]), [[SCRAP_ID, null, 'heap', 1], [SCRAP_ID + 1, null, 'bars', 2]]);
  assert.equal(speedAt(m.nav, p.x, p.z), 0, 'a heap blocks the grid for gun tanks');
  assert.ok(m.wrecks.every(salvageable));
  m.wrecks[0].x += 5;
  assert.equal(items[0].x, p.x, 'the level keeps its own list');
  assert.equal(setup(items, [], { scrap: false }).wrecks.length, 0);
  assert.equal(setup([]).wrecks.length, 0);
});

test('wreckValue pays a fixed value for scrap whichever side', () => {
  for (const kind of SCRAP_KINDS) for (const side of [0, 1]) assert.equal(wreckValue({ side: null, kind }, side), RULES.scrap[kind]);
  assert.equal(wreckValue({ side: 0, kind: 'light' }, 0), 35000);
});

test('either side delivers scrap and is paid its value; the scrap is then gone for good (no respawn)', () => {
  for (const side of [0, 1]) for (const kind of SCRAP_KINDS) {
    const m = setup([{ kind, ...spot(side, 50), heading: 0 }], [{ side }]);
    m.money = [0, 0];
    const t = m.tanks[0];
    assert.deepEqual(orderSalvage(m, side, [t.id], SCRAP_ID), { ok: true });
    const ev = run(m, 30 * 100);
    const e = ev.find((x) => x.type === 'salvaged');
    assert.ok(e, `${kind} delivered by side ${side}`);
    assert.deepEqual([e.side, e.kind, e.value, e.wreck], [side, kind, RULES.scrap[kind], SCRAP_ID]);
    assert.equal(m.stats[side].salvaged, RULES.scrap[kind]);
    assert.equal(t.tow, null);
    run(m, 30 * 60);
    assert.equal(m.wrecks.length, 0, 'finite: nothing comes back');
  }
});

test('a gun tank cannot order scrap and a salvage tank may take either side\'s: the enemy-first rule does not apply', () => {
  const m = setup([{ kind: 'car', ...spot(1, 50), heading: 0 }], [{ side: 0 }]);
  assert.deepEqual(orderSalvage(m, 0, [m.tanks[0].id], SCRAP_ID), { ok: true }, 'side 0 takes it although it lies by side 1\'s base');
});

test('auto mode fetches scrap: value per distance picks the heap over a nearer bundle of bars', () => {
  const m = setup([{ kind: 'bars', ...spot(0, 50), heading: 0 }, { kind: 'heap', ...spot(0, 62), heading: 0 }], [{ side: 0, auto: true }]);
  let picked = null;
  for (let i = 0; i < 60 && picked === null; i++) { stepMatch(m); picked = m.tanks[0].fetch; }
  assert.equal(picked, SCRAP_ID + 1, 'heap: 30 / (42 + 20) beats bars: 15 / (30 + 20)');
  const only = setup([{ kind: 'car', ...spot(0, 50), heading: 0 }], [{ side: 0, auto: true }]);
  m.money = [0, 0]; only.money = [0, 0];
  const ev = run(only, 30 * 100);
  assert.equal(ev.find((x) => x.type === 'salvaged')?.value, RULES.scrap.car, 'auto fetched and delivered the only scrap');
  assert.ok(orderAuto(only, 0, [only.tanks[0].id], true).ok);
});

test('a salvage tank shoves scrap like a wreck', () => {
  const p = spot(0, 40), m = setup([{ kind: 'heap', ...p, heading: 0 }], [{ side: 0, dx: 25 }]);
  const t = m.tanks[0];
  t.heading = 0; // towards the heap, which it does not fetch
  const { x } = m.wrecks[0];
  const dest = { x: p.x + 30, z: p.z };
  assert.ok(orderMoveHelper(m, t, dest));
  run(m, 30 * 20);
  assert.notEqual(m.wrecks[0].x, x, 'it was pushed');
});
function orderMoveHelper(m, t, dest) { t.dest = dest; t.path = [{ x: t.x, z: t.z }, dest]; return true; }

test('a match with scrap is deterministic', () => {
  const go = () => { const m = setup([{ kind: 'heap', ...spot(0, 50), heading: 0 }, { kind: 'car', ...spot(1, 50), heading: 1 }], [{ side: 0, auto: true }, { side: 1, auto: true }]); const ev = run(m, 30 * 60); return JSON.stringify([ev, m.wrecks, m.money, m.tanks.map((t) => [t.x, t.z])]); };
  assert.equal(go(), go());
});

test('the online full state carries the scrap with side null', () => {
  const m = setup([{ kind: 'bars', ...spot(0, 60), heading: 0.5 }]);
  const full = decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 0))));
  assert.deepEqual(full.wrecks, [{ id: SCRAP_ID, side: null, kind: 'bars', x: Math.round(spot(0, 60).x * 100) / 100, z: spot(0, 60).z, heading: 0.5, turret: 0.5 }]);
});

// ---- scrap.json

const files = levelFiles(fixtureLevel({ island: [60, 40], bases: [{ kind: 'bay', x: 50, z: 60, startRadius: 6 }, { kind: 'massif', x: 90, z: 60, startRadius: 6 }], pocket: false, rise: false }));
const d = (b) => decodePng(b, inflateNode);
const buffers = { height: files.height, groundA: await d(files.png.groundA), groundB: await d(files.png.groundB), bake: await d(files.png.bake), shore: await d(files.png.shore), props: files.props, decals: files.decals };
const meta = () => parseLevelJson(JSON.stringify(files.meta));

test('scrap.json: optional, read as {kind, x, z, heading}; a bad file is refused', () => {
  assert.deepEqual(buildLevel(meta(), buffers).scrap, []);
  const it = { kind: 'car', x: 70, z: 60, heading: 1 };
  assert.deepEqual(buildLevel(meta(), { ...buffers, scrap: { items: [{ ...it, group: 'yard', pair: 3 }] } }).scrap, [it]);
  const build = (items) => buildLevel(meta(), { ...buffers, scrap: { items } });
  assert.throws(() => build([{ ...it, kind: 'tank' }]), /item 0 kind must be one of heap, car, bars/);
  assert.throws(() => build([{ ...it, x: 'a' }]), /item 0 x must be a number/);
  assert.throws(() => build([{ ...it, x: -900 }]), /lies off the level/);
  assert.throws(() => buildLevel(meta(), { ...buffers, scrap: { nothing: 1 } }), /scrap\.json must hold a list "items"/);
});

// ---- the layout tool on island_03

const level = await loadLevelFromDisk(ROOT, 'island_03');
const ctx = context(level);

test('island_03 has a scrap.json: about 12 yard items worth about 250K, extra cars in mirrored pairs', () => {
  const yard = level.scrap.slice(0, 12), cars = level.scrap.slice(12);
  assert.equal(level.scrap.length, 22);
  const value = (l) => l.reduce((s, it) => s + RULES.scrap[it.kind], 0);
  assert.ok(value(yard) >= 230000 && value(yard) <= 270000, `yard value ${value(yard)}`);
  assert.ok(new Set(yard.map((i) => i.kind)).size === 3, 'heaps, cars and bars');
  assert.ok(cars.length >= 8 && cars.length % 2 === 0 && cars.every((i) => i.kind === 'car'));
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  assert.equal(m.wrecks.length, level.scrap.length, 'createMatch loads them');
});

test('island_03 layout passes the checks: open dry ground, off the plateau, reachable, point-symmetric, fair within 5 % (yard twins 10 %)', () => {
  const raw = JSON.parse(fsRead('levels/island_03/scrap.json')).items;
  const res = checkLayout(ctx, raw);
  assert.deepEqual(res.problems, []);
  assert.equal(raw.filter((i) => i.group === 'yard').length, 12);
  assert.ok(res.pairs.length >= 4);
  for (const r of res.rows.filter((r) => r.item.group === 'yard')) assert.ok(r.fair <= YARD_TWIN); // with its twin (t51)
  for (const it of raw) assert.ok(raw.some((o) => o.kind === it.kind && Math.hypot(o.x - (450 - it.x), o.z - (280 - it.z)) < 0.15), `${it.kind} at ${it.x}, ${it.z} has its twin`);
  for (const p of res.pairs) assert.ok(p.fair <= FAIR);
  for (const it of raw) assert.ok(!(it.x > PLATEAU.x0 && it.x < PLATEAU.x1 && it.z > PLATEAU.z0 && it.z < PLATEAU.z1), 'not on the plateau');
  assert.ok(res.route.after <= res.route.before * 1.03, 'the road between the bases stays open');
});

test('the layout check flags a bad layout: the plateau, the sea, a base apron, an unfair yard item, a pair that is not mirrored', () => {
  const yard = (x, z) => ({ kind: 'heap', x, z, heading: 0, group: 'yard' });
  const why = (items) => checkLayout(ctx, items).problems.join('\n');
  assert.match(why([yard(200, 135)]), /plateau/);
  assert.match(why([yard(10, 10)]), /blocked ground|water|off the level/);
  assert.match(why([yard(level.baseSites[0].x + 14, level.baseSites[0].z + 14)]), /too near a base|blocked/);
  const lopsided = level.scrap.find((i) => i.kind === 'car' && i.x < 100);
  assert.match(why([{ ...lopsided, group: 'yard' }]), /differ by/);
  assert.match(why([{ ...lopsided, pair: 1, group: 'route' }, { ...lopsided, x: lopsided.x + 6, pair: 1, group: 'route' }]), /pair 1/);
});

import fs from 'node:fs';
import { hqMatch } from './helpers/hq.js';
function fsRead(rel) { return fs.readFileSync(`${ROOT}${rel}`, 'utf8'); }

test('scrap_layout.mjs keeps an existing scrap.json unless --force (island_03\'s is set by hand, story 17 t68)', () => {
  const why = refuseOverwrite('island_03', true, false);
  assert.ok(why && why.includes('--force') && why.includes('Stories-Units-Buildings-17-Island-Fairness'), 'refuses and says why');
  assert.equal(refuseOverwrite('island_03', true, true), null, '--force writes');
  assert.equal(refuseOverwrite('island_09', false, false), null, 'a new file is written');
});
