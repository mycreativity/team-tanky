import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { stepMatch } from '../src/sim/match.js';
import { blast, fireShell } from '../src/sim/combat.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';
import { eventVisibleTo } from '../src/sim/vision.js';
import { encodeFull, decodeFull } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const flat = fixtureLevel();
const ring = (n, cx, cz) => Array.from({ length: n }, (_, i) => ({ kind: 'pine_dense_a', x: cx + 3 * Math.cos(i), z: cz + 3 * Math.sin(i) }));

function matchWith(specs, level = flat) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  return m;
}
const R = RULES.light.bodyRadius;
const splashEvents = (m) => m.events.filter((e) => e.type === 'hit' && e.splash);

test('blast: damage falls off linearly from the body edge, friendly fire follows splashFriendly', () => {
  const m = matchWith([
    { side: 1, kind: 'heavy', x: 200, z: 141 }, // d 0 (inside)
    { side: 1, kind: 'light', x: 200 + R + 2, z: 141 }, // 2 m off the edge
    { side: 1, kind: 'light', x: 200, z: 141 + R + 5 }, // beyond r
    { side: 0, kind: 'heavy', x: 200, z: 141 - 1 },
  ]);
  const hp = m.tanks.map((t) => t.hp);
  const dead = [];
  blast(m, 200, 141, 4, 40, 0.5, 0, 99, null, dead);
  assert.equal(hp[0] - m.tanks[0].hp, 20);
  assert.ok(Math.abs(hp[1] - m.tanks[1].hp - 20 * (1 - 2 / 4)) < 1e-9);
  assert.equal(m.tanks[2].hp, hp[2]);
  assert.equal(m.tanks[3].hp, hp[3], 'no friendly fire by default');
  assert.deepEqual(splashEvents(m).map((e) => e.id), [m.tanks[0].id, m.tanks[1].id], 'by tank order');
  RULES.splashFriendly = 0.5;
  try { blast(m, 200, 141, 4, 40, 0.5, 0, 99, null, dead); } finally { RULES.splashFriendly = 0; }
  assert.equal(hp[3] - m.tanks[3].hp, 10);
});

test('blast: a unit in a door and the skipped target take nothing; cover halves, a kill goes on dead', () => {
  const m = matchWith([
    { side: 1, kind: 'light', x: 200, z: 141 },
    { side: 1, kind: 'light', x: 201, z: 141 },
    { side: 1, kind: 'light', x: 202, z: 141 },
  ]);
  m.tanks[2].hp = 5;
  m.tanks[0].exit = { arrived: false };
  const dead = [];
  blast(m, 200, 141, 4, 20, 1, 0, 7, m.tanks[1].id, dead);
  assert.equal(m.tanks[0].hp, RULES.light.hp);
  assert.equal(m.tanks[1].hp, RULES.light.hp);
  assert.deepEqual(dead.map((d) => [d.tank.id, d.by]), [[m.tanks[2].id, 7]]);

  const woods = fixtureLevel({ props: ring(4, 300, 141) });
  const open = (level, x) => { const k = matchWith([{ side: 1, kind: 'light', x, z: 141 }], level); blast(k, x, 141, 4, 20, 1, 0, 1, null, []); return RULES.light.hp - k.tanks[0].hp; };
  const full = open(flat, 300);
  RULES.light.coverShare = 0.5;
  try { assert.ok(Math.abs(open(woods, 300) - full / 2) < 1e-9); assert.equal(open(woods, 100), full); } finally { delete RULES.light.coverShare; }
});

test('a splash shell: the kill and stats credit the shooter, hits stay at the one direct hit, buildings take splash, same events twice', () => {
  const run = () => {
    const m = matchWith([
      { side: 0, kind: 'heavy', x: 100, z: 141 },
      { side: 1, kind: 'light', x: 130, z: 141 },
      { side: 1, kind: 'light', x: 133, z: 141 },
    ]);
    const heavy = RULES.heavy;
    const rule = { ...heavy, splash: 6, splashShare: 0.5 };
    m.rng = () => 0; // a hit
    m.tanks[2].hp = 3;
    fireShell(m, m.tanks[0], m.tanks[1], rule);
    for (const t of m.tanks) t.reload = 1000; // nobody else fires
    hqOf(m, 1).x = 133; hqOf(m, 1).z = 141 + 8; // its footprint reaches into the blast
    const hq = hqOf(m, 1), hp0 = hq.hp;
    const victim = m.tanks[2].id;
    for (let i = 0; i < 200; i++) stepMatch(m);
    return { m, hq, hp0, victim };
  };
  const { m, hq, hp0, victim } = run();
  assert.ok(m.scorch.length >= 1, 'a scorch mark');
  assert.ok(m.events.some((e) => e.type === 'exploded' && e.id === victim), 'the splash kill explodes (no wreck since #294)');
  assert.ok(splashEvents(m).length >= 2);
  assert.equal(m.stats[0].hits + m.stats[1].hits, m.events.filter((e) => e.type === 'hit' && !e.splash).length, 'splash hits are not counted');
  assert.ok(m.stats[0].destroyed >= 1);
  assert.ok(hq.hp < hp0, 'the HQ took splash');
  const a = JSON.stringify(run().m.events), b = JSON.stringify(m.events);
  assert.equal(a, b);
});

test('blast: a structure in range is damaged, a kill makes a ruin with by, the ruin is skipped by a second blast; the event sits on the footprint', () => {
  const m = matchWith([]);
  const w = { id: STRUCTURE_ID + 5, side: 1, kind: 'workshop', x: 200, z: 141, heading: 0, length: 10, width: 10, hp: 100, built: 1, level: 1, upgrade: 0, ruin: false, seen: [true, true], hitAt: null };
  m.structures.push(w);
  const dead = [];
  blast(m, 190, 141, 8, 40, 0.5, 0, 77, null, dead); // 5 m from the footprint edge (x 195)
  assert.ok(Math.abs(100 - w.hp - 20 * (1 - 5 / 8)) < 1e-9);
  let e = splashEvents(m).at(-1);
  assert.equal(e.id, w.id);
  assert.equal(e.x, 195, 'on the nearest footprint point');
  assert.equal(e.dx, 1); assert.equal(e.dz, 0);
  const own = matchWith([]); own.structures.push({ ...w, side: 0, hp: 100 });
  blast(own, 190, 141, 8, 40, 0.5, 0, 77, null, []);
  assert.equal(own.structures.at(-1).hp, 100, 'own building takes nothing');
  m.events.length = 0;
  blast(m, 195, 141, 8, 1000, 1, 0, 77, null, dead);
  assert.ok(w.ruin && w.hp === 0);
  const d = m.events.find((x) => x.type === 'destroyed');
  assert.equal(d.id, w.id); assert.equal(d.by, 77);
  m.events.length = 0;
  blast(m, 195, 141, 8, 1000, 1, 0, 77, null, dead);
  assert.equal(m.events.length, 0, 'a ruin takes nothing');
});

test('an HQ owner is always told of splash hits on its own HQ; the wire keeps a shell splash', () => {
  const m = matchWith([]);
  const hq = hqOf(m, 1);
  blast(m, hq.x, hq.z, 8, 40, 0.5, 0, 1, null, []);
  const e = splashEvents(m).find((x) => x.id === hq.id);
  assert.ok(e);
  assert.equal(eventVisibleTo(m, 1, e), true);
  m.shells.push({ id: 100, from: { x: 1, y: 2, z: 3 }, to: { x: 4, y: 5, z: 6 }, t0: 0.3, flight: 0.5, arc: 0, splash: 6.5 });
  const full = decodeFull(JSON.parse(JSON.stringify(encodeFull(m, null))));
  assert.equal(full.shells.find((x) => x.id === 100).splash, 6.5);
});
