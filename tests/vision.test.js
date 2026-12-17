// Fog of war (t37): src/sim/vision.js, what the protocol sends through it, and the unit fade.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { VISION_CELL, buildVisionGrid, createVisionGrid, eventVisibleTo, seesTank, visibleTo } from '../src/sim/vision.js';
import { encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';
import { createUnitFade, FADE_S } from '../src/render/unit_fade.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf, killHq } from './helpers/hq.js';

// flat land all over, so only the tests' own hills hide anything
const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) });
const fresh = () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3 });
const wire = (m) => JSON.parse(JSON.stringify(m));
const tankOf = (m, side) => m.tanks.find((t) => t.side === side);

/** A match with one light tank per side at the given spots and the HQs moved out of the way. */
function duel(a, b) {
  const m = fresh();
  m.tanks = [m.tanks.find((t) => t.side === 0), m.tanks.find((t) => t.side === 1)];
  Object.assign(m.tanks[0], { kind: 'light', ...a });
  Object.assign(m.tanks[1], { kind: 'light', ...b });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  return m;
}

test('visibleTo: a circle round each own live tank and the HQ, by kind', () => {
  const m = duel({ x: 100, z: 100 }, { x: 300, z: 100 });
  const r = RULES.vision.light;
  assert.equal(visibleTo(m, 0, 100 + r - 0.1, 100), true);
  assert.equal(visibleTo(m, 0, 100 + r + 0.1, 100), false);
  assert.equal(visibleTo(m, 0, 300, 100), false, 'the enemy tank itself is outside');
  m.tanks[0].kind = 'heavy';
  assert.equal(visibleTo(m, 0, 100 + RULES.vision.heavy + 1, 100), false);
  m.tanks[0].kind = 'salvage';
  assert.equal(visibleTo(m, 0, 100 + RULES.vision.salvage - 1, 100), true);
  hqOf(m, 0).x = 200; hqOf(m, 0).z = 200;
  assert.equal(visibleTo(m, 0, 200 + RULES.vision.hq - 1, 200), true, 'the HQ sees too');
  killHq(m, 0);
  assert.equal(visibleTo(m, 0, 200, 200), false, 'not a destroyed one');
  m.tanks[0].hp = 0;
  assert.equal(visibleTo(m, 0, 100, 100), false, 'a dead tank sees nothing');
  assert.equal(visibleTo(m, null, 5, 5), true, 'a spectator sees all');
});

test('seesTank: own always, enemy only inside the vision', () => {
  const m = duel({ x: 100, z: 100 }, { x: 150, z: 100 });
  assert.equal(seesTank(m, 0, m.tanks[1]), true);
  m.tanks[1].x = 400;
  assert.equal(seesTank(m, 0, m.tanks[1]), false);
  assert.equal(seesTank(m, 1, m.tanks[1]), true);
  assert.equal(seesTank(m, null, m.tanks[1]), true);
});

test('buildVisionGrid: the union of the circles on 4 m cells, soft rim on request, reuse allocates nothing', () => {
  const m = duel({ x: 100, z: 100 }, { x: 300, z: 100 });
  const g = createVisionGrid(level);
  assert.equal(g.cell, VISION_CELL);
  const at = (x, z) => g.data[Math.floor((z - g.minZ) / g.cell) * g.nx + Math.floor((x - g.minX) / g.cell)];
  buildVisionGrid(m, 0, g);
  const data = g.data;
  assert.equal(at(100, 100), 255);
  assert.equal(at(100 + 40, 100), 255);
  assert.equal(at(100 + RULES.vision.light + 8, 100), 0);
  assert.equal(at(300, 100), 0);
  const second = tankOf(m, 0); // a second own tank: the union
  m.tanks.push({ ...second, id: 99, x: 200, z: 100 });
  buildVisionGrid(m, 0, g);
  assert.equal(at(200, 100), 255);
  assert.equal(at(150, 100), 255);
  assert.equal(g.data, data, 'the same buffer');
  buildVisionGrid(m, 0, g, 14);
  assert.equal(at(100, 100), 255);
  const rim = at(100 - RULES.vision.light, 100); // about at the radius: half
  assert.ok(rim > 60 && rim < 200, `soft rim ${rim}`);
  buildVisionGrid(m, null, g);
  assert.ok(g.data.every((v) => v === 255), 'a spectator: all visible');
});

test('eventVisibleTo: enemy shots, hits and tank events only where seen; craters, soot and kills too (story 14)', () => {
  const m = duel({ x: 100, z: 100 }, { x: 300, z: 100 });
  const enemy = m.tanks[1];
  const far = { x: 300, z: 100 }, near = { x: 110, z: 100 };
  assert.equal(eventVisibleTo(m, 0, { type: 'shot', id: enemy.id, ...far, to: { x: 320, z: 100 } }), false, 'a shot in the fog');
  assert.equal(eventVisibleTo(m, 0, { type: 'shot', id: enemy.id, ...far, to: near }), true, 'a shell landing on what we see');
  assert.equal(eventVisibleTo(m, 0, { type: 'shot', id: m.tanks[0].id, ...near, to: far }), true, 'our own muzzle');
  assert.equal(eventVisibleTo(m, 0, { type: 'hit', id: enemy.id, ...far }), false);
  assert.equal(eventVisibleTo(m, 0, { type: 'miss', ...far }), false);
  assert.equal(eventVisibleTo(m, 0, { type: 'miss', ...near }), true);
  assert.equal(eventVisibleTo(m, 0, { type: 'halted', id: enemy.id }), false);
  assert.equal(eventVisibleTo(m, 0, { type: 'halted', id: m.tanks[0].id }), true, 'own tank: it is in its own vision');
  assert.equal(eventVisibleTo(m, 0, { type: 'built', side: 1, kind: 'light', id: enemy.id }), false);
  assert.equal(eventVisibleTo(m, 0, { type: 'built', side: 0, kind: 'light', id: 5 }), true);
  for (const e of [{ type: 'crater', ...far, r: 1 }, { type: 'soot', ...far, r: 1 }, { type: 'destroyed', id: enemy.id, side: 1, kind: 'light', ...far }]) {
    assert.equal(eventVisibleTo(m, 0, e), false, `${e.type} in the fog (the fog memory tells it once seen)`);
    assert.equal(eventVisibleTo(m, 0, { ...e, ...near }), true, `${e.type} in sight`);
  }
  assert.equal(eventVisibleTo(m, 0, { type: 'ended' }), true);
  assert.equal(eventVisibleTo(m, null, { type: 'shot', id: 1, ...far, to: far }), true, 'a spectator gets all');
});

test('the protocol sends an enemy tank, its shells and events only inside the receiver\'s vision', () => {
  const m = duel({ x: 100, z: 100 }, { x: 300, z: 100 });
  const [a, b] = m.tanks;
  m.shells.push({ id: 50, from: { x: 300, y: 2, z: 100 }, to: { x: 340, y: 1, z: 100 }, t0: 0, flight: 0.5 });
  const ev = [{ type: 'shot', id: b.id, x: 300, z: 100, to: { x: 340, z: 100 } }, { type: 'miss', shell: 50, x: 340, y: 1, z: 100 }, { type: 'crater', x: 340, z: 100, r: 1 }];
  const ids = (msg) => msg.tanks.map((t) => t[0]);
  // a (side 0) sees only its own; b (side 1) only its own; the spectator both
  assert.deepEqual(ids(encodeFull(m, 0)), [a.id]);
  assert.deepEqual(ids(encodeFull(m, 1)), [b.id]);
  assert.deepEqual(ids(encodeFull(m, null)), [a.id, b.id]);
  assert.equal(encodeFull(m, 0).shells.length, 0);
  assert.equal(encodeFull(m, 1).shells.length, 1);
  assert.deepEqual(encodeSnap(m, ev, 0, 0).events.map((e) => e.type), [], 'no shot, miss or crater from the fog');
  assert.equal(encodeSnap(m, ev, 0, 1).events.length, 3);
  assert.equal(encodeSnap(m, ev, 0, null).events.length, 3);
  assert.deepEqual(ids(encodeSnap(m, [], 0, 0)), [a.id]);
  // the enemy walks into the circle: now it is sent (full and snap), with its tuple intact
  b.x = 100 + RULES.vision.light - 5;
  b.z = 100;
  assert.deepEqual(decodeFull(wire(encodeFull(m, 0))).tanks.map((t) => t.id), [a.id, b.id]);
  assert.deepEqual(decodeSnap(wire(encodeSnap(m, [], 0, 0))).tanks.map((t) => t.id), [a.id, b.id]);
  // own routes never include the enemy
  assert.deepEqual(Object.keys(encodeSnap(m, [], 0, 0).routes).map(Number), [a.id]);
});

test('without a fog memory wrecks are sent as they are, an HQ once seen; an attack on the own base reaches its owner', () => {
  const m = duel({ x: 100, z: 100 }, { x: 300, z: 100 });
  m.wrecks.push({ id: 77, side: 1, kind: 'light', x: 350, z: 100, heading: 0, turret: 0 });
  const f = encodeFull(m, 0);
  assert.deepEqual(f.wrecks.map((w) => w[0]), [77]);
  assert.deepEqual(decodeFull(wire(f)).structures.map((s) => s.side), [0], 'the own HQ only');
  hqOf(m, 1).seen[0] = true;
  assert.deepEqual(decodeFull(wire(encodeFull(m, 0))).structures.map((s) => s.side), [0, 1]);
  // an enemy rocket from far away landing on our base's vision: the receiver learns of it
  hqOf(m, 0).x = 100; hqOf(m, 0).z = 100; hqOf(m, 0).hp = 100;
  const hit = { type: 'hit', id: hqOf(m, 0).id, shell: 1, x: 100, y: 1, z: 100, damage: 5, hp: 95 };
  assert.equal(encodeSnap(m, [hit], 0, 0).events.length, 1);
});

test('unit fade: own at once, an enemy fades in over FADE_S, gone at once when out of sight (the fog memory draws it), known ones pop back', () => {
  const f = createUnitFade();
  const own = { id: 1, side: 0 }, foe = { id: 2, side: 1 };
  let out = f.update([own, foe], 0, 0); // a frame with no time: shown at once
  assert.deepEqual(out, [own, foe]);
  assert.equal(f.alphaOf(2), 1);
  f.reset();
  out = f.update([own, foe], 0, 0.1);
  assert.equal(f.alphaOf(1), 1);
  assert.ok(f.alphaOf(2) > 0 && f.alphaOf(2) < 1 && f.fading, 'fading in');
  for (let i = 0; i < 5; i++) f.update([own, foe], 0, 0.1);
  assert.equal(f.alphaOf(2), 1);
  assert.equal(f.fading, false);
  out = f.update([own], 0, 0.1); // left the picture: gone at once, no fade-out
  assert.deepEqual(out, [own]);
  assert.equal(f.fading, false);
  out = f.update([own, foe], 0, 0.1); // back: known, so whole at once
  assert.equal(f.alphaOf(2), 1);
  // not visible by predicate: the same
  out = f.update([own, foe], 0, 0.1, (u) => u.side === 0);
  assert.deepEqual(out, [own]);
  // left mid-fade: whole, so the page stops drawing
  f.reset(); f.update([own, foe], 0, 0.1); f.update([own], 0, 0.1);
  assert.equal(f.fading, false);
  // own null: everything passes through (spectator, after the result)
  assert.deepEqual(f.update([own, foe], null, 0.1), [own, foe]);
});

test('fog review: routes hide a hidden target, towed by its salvage tank\'s spot, wreckMoved by its own spot, own money/stats only', () => {
  const m = duel({ x: 100, z: 100 }, { x: 300, z: 100 });
  const [a, b] = m.tanks;
  Object.assign(a, { target: b.id, dest: { x: 280, z: 100 }, path: [{ x: 200, z: 100 }, { x: 280, z: 100 }], sight: false });
  const hidden = encodeSnap(m, [], 0, 0).routes[a.id];
  assert.deepEqual(hidden, { dest: null, path: null, target: null, sight: null }, 'a hidden target leaks no route');
  b.x = 100 + 20; b.z = 100;
  assert.equal(encodeSnap(m, [], 0, 0).routes[a.id].target, b.id, 'seen: the route is sent');
  b.x = 300;
  // towed: only where its salvage tank is seen (story 14: the fog memory keeps the pile until then); salvaged stays hidden
  b.kind = 'salvage';
  assert.equal(eventVisibleTo(m, 0, { type: 'towed', id: b.id, wreck: 9, side: 1, kind: 'light' }), false);
  assert.equal(eventVisibleTo(m, 0, { type: 'towed', id: a.id, wreck: 9, side: 0, kind: 'light' }), true, 'its own');
  assert.equal(eventVisibleTo(m, 0, { type: 'salvaged', id: b.id, side: 1, wreck: 9, kind: 'light', value: 5 }), false);
  // wreckMoved follows the wreck's own spot
  assert.equal(eventVisibleTo(m, 0, { type: 'wreckMoved', wreck: 9, x: 300, z: 100 }), false);
  assert.equal(eventVisibleTo(m, 0, { type: 'wreckMoved', wreck: 9, x: 110, z: 100 }), true);
  // money, rate, stats: the receiver's own side only, a spectator and a finished match both
  m.money = [10, 20]; m.rate = [1, 2];
  m.stats = [{ destroyed: 1, lost: 0, shots: 3, hits: 2 }, { destroyed: 0, lost: 1, shots: 4, hits: 1 }];
  const f = encodeFull(m, 0);
  assert.deepEqual([f.money, f.rate], [[10, null], [1, null]]);
  assert.equal(f.stats[0].shots, 3); assert.equal(f.stats[1], null);
  assert.deepEqual(encodeSnap(m, [], 0, 1).money, [null, 20]);
  assert.deepEqual(encodeFull(m, null).money, [10, 20]);
  assert.equal(encodeFull(m, null).stats[1].shots, 4);
  m.result = { winner: 0, reason: 'base' };
  assert.equal(encodeFull(m, 0).stats[1].shots, 4, 'the end screen compares both');
});

test('fog review (#167 decision): a hidden shooter shows neither its id nor its muzzle, only the impact; a hidden killer is not named', () => {
  const m = duel({ x: 100, z: 100 }, { x: 300, z: 100 });
  const [a, b] = m.tanks;
  const shot = { type: 'shot', id: b.id, shell: 5, target: a.id, x: 300, y: 2, z: 100, to: { x: 105, y: 1, z: 100 }, flight: 1 };
  const [s] = encodeSnap(m, [shot], 0, 0).events;
  assert.equal(s.id, undefined, 'no id');
  assert.deepEqual([s.x, s.y, s.z], [undefined, undefined, undefined], 'and no muzzle position');
  assert.deepEqual(s.to, { x: 105, y: 1, z: 100 }, 'the impact end stays');
  assert.equal(encodeSnap(m, [shot], 0, 1).events[0].id, b.id, 'its own side keeps it');
  const hq = hqOf(m, 1), rocket = { ...shot, id: hq.id, x: hq.x, z: hq.z };
  assert.equal(encodeSnap(m, [rocket], 0, 0).events[0].id, undefined, 'an unseen HQ launcher neither');
  hq.seen[0] = true;
  assert.equal(encodeSnap(m, [rocket], 0, 0).events[0].id, hq.id, 'a known building is named');
  const kill = { type: 'destroyed', id: a.id, side: 0, kind: 'light', x: 100, z: 100, heading: 0, by: b.id };
  assert.equal('by' in encodeSnap(m, [kill], 0, 0).events[0], false);
  assert.equal(encodeSnap(m, [kill], 0, 1).events.length, 0, 'a kill in the fog is not told to the killer\'s side (story 14)');
  b.x = 110;
  assert.equal(encodeSnap(m, [kill], 0, 0).events[0].by, b.id, 'a seen killer is named');
  assert.equal(encodeSnap(m, [kill], 0, 1).events[0].by, b.id);
});

test('unit fade: a unit that dies explodes in place, no ghost', () => {
  const f = createUnitFade();
  const own = { id: 1, side: 0 }, foe = { id: 2, side: 1 };
  for (let i = 0; i < 5; i++) f.update([own, foe], 0, 0.1);
  const out = f.update([own], 0, 0.1, null, [{ type: 'destroyed', id: 2 }]);
  assert.deepEqual(out, [own]);
  assert.equal(f.fading, false);
});

test('hills hide what is behind them (t47): behind a hill unseen, open ground seen, a hilltop looks down, grid agrees', () => {
  const hilly = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5), hills: [{ x: 200, z: 100, h: 20, r: 12 }] });
  const mk = (a, b) => { const m = hqMatch(hilly, buildNavGrid(hilly), { mode: 'duel', seed: 3 }); m.tanks = [m.tanks.find((t) => t.side === 0), m.tanks.find((t) => t.side === 1)]; Object.assign(m.tanks[0], { kind: 'light', ...a }); Object.assign(m.tanks[1], { kind: 'light', ...b }); hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000; return m; };
  const behind = mk({ x: 160, z: 100 }, { x: 235, z: 100 });
  assert.equal(Math.hypot(60, 0) <= RULES.vision.light, true, 'in radius');
  assert.equal(seesTank(behind, 0, behind.tanks[1]), false, 'hill between');
  const open = mk({ x: 160, z: 160 }, { x: 160, z: 215 });
  assert.equal(seesTank(open, 0, open.tanks[1]), true, 'open ground');
  const top = mk({ x: 200, z: 100 }, { x: 250, z: 100 }); // viewer on the summit
  assert.equal(seesTank(top, 0, top.tanks[1]), true, 'hilltop looks down');
  const g = createVisionGrid(hilly);
  buildVisionGrid(behind, 0, g);
  const at = (x, z) => g.data[Math.floor((z - g.minZ) / g.cell) * g.nx + Math.floor((x - g.minX) / g.cell)];
  assert.equal(at(220, 100), 0, 'grid: behind the hill dark');
  assert.equal(at(130, 100), 255, 'grid: this side lit');
  for (const [x, z] of [[220, 100], [130, 100], [200, 100], [185, 140], [170, 60]]) {
    const cx = g.minX + (Math.floor((x - g.minX) / g.cell) + 0.5) * g.cell, cz = g.minZ + (Math.floor((z - g.minZ) / g.cell) + 0.5) * g.cell;
    assert.equal(at(x, z) === 255, visibleTo(behind, 0, cx, cz), `grid and visibleTo agree at ${x},${z}`);
  }
});

const hillyLevel = () => fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5), hills: [{ x: 200, z: 100, h: 20, r: 12 }] });

test('the page fog hands the level to buildVisionGrid (three is not importable here, so the source is read)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/render/fog_view.js', import.meta.url), 'utf8');
  assert.match(src, /const source = \{ level,/, 'without the level the fog falls back to plain circles');
  // and what it then builds shades the ground behind a hill
  const lv = hillyLevel();
  const g = createVisionGrid(lv);
  buildVisionGrid({ level: lv, tanks: [{ side: 0, kind: 'light', hp: 100, x: 160, z: 100 }], hqs: [{ hp: 0 }, { hp: 0 }] }, 0, g, 14);
  assert.equal(g.data[Math.floor(100 / g.cell) * g.nx + Math.floor(220 / g.cell)], 0);
});

test('visibleTo: a target within one cell is seen (no ray steps), a dead-flat line is clear', () => {
  const m = duel({ x: 100, z: 100 }, { x: 300, z: 100 });
  m.tanks[1].x = 100 + VISION_CELL - 0.5; m.tanks[1].z = 100;
  assert.equal(seesTank(m, 0, m.tanks[1]), true);
});

test('grid vs visibleTo on valley_01: at most 5 % of the lit cells differ (seeded random viewers)', async () => {
  const { loadLevelFolder } = await import('./helpers/level_folder.js');
  const { level: lv } = await loadLevelFolder('valley_01');
  const m = hqMatch(lv, buildNavGrid(lv), { mode: 'duel', seed: 3 });
  const base = m.tanks.find((t) => t.side === 0) ?? { ...m.tanks[0], side: 0 };
  let s = 12345; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  m.tanks = [];
  for (let i = 0; i < 10; i++) m.tanks.push({ ...base, id: i, side: 0, kind: i % 3 ? 'light' : 'heavy', hp: 100, x: lv.minX + lv.width * (0.2 + 0.6 * rnd()), z: lv.minZ + lv.depth * (0.2 + 0.6 * rnd()) });
  const g = createVisionGrid(lv);
  buildVisionGrid(m, 0, g);
  let n = 0, diff = 0;
  for (let j = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++) {
    const a = g.data[j * g.nx + i] === 255, b = visibleTo(m, 0, g.minX + (i + 0.5) * g.cell, g.minZ + (j + 0.5) * g.cell);
    if (a || b) { n++; if (a !== b) diff++; }
  }
  assert.ok(n > 500, 'something is lit');
  assert.ok(diff / n < 0.05, `${diff} of ${n} cells differ`);
});
