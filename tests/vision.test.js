// Fog of war (t37): src/sim/vision.js, what the protocol sends through it, and the unit fade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';
import { VISION_CELL, buildVisionGrid, createVisionGrid, eventVisibleTo, seesTank, visibleTo } from '../src/sim/vision.js';
import { encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';
import { createUnitFade, FADE_S } from '../src/render/unit_fade.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const level = fixtureLevel();
const fresh = () => createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, seed: 3 });
const wire = (m) => JSON.parse(JSON.stringify(m));
const tankOf = (m, side) => m.tanks.find((t) => t.side === side);

/** A match with one light tank per side at the given spots and the HQs moved out of the way. */
function duel(a, b) {
  const m = fresh();
  m.tanks = [m.tanks.find((t) => t.side === 0), m.tanks.find((t) => t.side === 1)];
  Object.assign(m.tanks[0], { kind: 'light', ...a });
  Object.assign(m.tanks[1], { kind: 'light', ...b });
  m.hqs[0].x = m.hqs[0].z = -1000; m.hqs[1].x = m.hqs[1].z = -2000;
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
  m.hqs[0].x = 200; m.hqs[0].z = 200;
  assert.equal(visibleTo(m, 0, 200 + RULES.vision.base - 1, 200), true, 'the HQ sees too');
  m.hqs[0].hp = 0;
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

test('eventVisibleTo: enemy shots, hits and tank events only where seen; static ones always', () => {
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
  for (const e of [{ type: 'crater', ...far, r: 1 }, { type: 'soot', ...far, r: 1 }, { type: 'destroyed', id: enemy.id, side: 1, kind: 'light', ...far }, { type: 'ended' }]) {
    assert.equal(eventVisibleTo(m, 0, e), true, e.type);
  }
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
  assert.deepEqual(encodeSnap(m, ev, 0, 0).events.map((e) => e.type), ['crater'], 'no shot or miss from the fog');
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

test('the enemy HQ and wrecks are always sent; an attack on the own base reaches its owner', () => {
  const m = duel({ x: 100, z: 100 }, { x: 300, z: 100 });
  m.wrecks.push({ id: 77, side: 1, kind: 'light', x: 350, z: 100, heading: 0, turret: 0 });
  const f = encodeFull(m, 0);
  assert.deepEqual(f.wrecks.map((w) => w[0]), [77]);
  assert.equal(f.hq.length, 2);
  // an enemy rocket from far away landing on our base's vision: the receiver learns of it
  m.hqs[0].x = 100; m.hqs[0].z = 100; m.hqs[0].hp = 100;
  const hit = { type: 'hit', id: m.hqs[0].id, shell: 1, x: 100, y: 1, z: 100, damage: 5, hp: 95 };
  assert.equal(encodeSnap(m, [hit], 0, 0).events.length, 1);
});

test('unit fade: own at once, an enemy over FADE_S in and out, ghosts after it is gone', () => {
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
  out = f.update([own], 0, 0.1); // left the picture: a ghost
  assert.deepEqual(out, [own, foe]);
  assert.ok(f.alphaOf(2) < 1 && f.fading);
  for (let i = 0; i < 5; i++) out = f.update([own], 0, 0.1);
  assert.deepEqual(out, [own]);
  assert.equal(f.fading, false);
  // not visible by predicate: the same
  f.update([own, foe], 0, 1);
  out = f.update([own, foe], 0, 0.1, (u) => u.side === 0);
  assert.ok(out.includes(foe), 'still a ghost');
  out = f.update([own, foe], 0, 1, (u) => u.side === 0);
  assert.deepEqual(out, [own, foe].filter((u) => u === own));
  // own null: everything passes through (spectator, after the result)
  assert.deepEqual(f.update([own, foe], null, 0.1), [own, foe]);
});
