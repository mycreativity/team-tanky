import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, isIndirect } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { UNIT_NAMES } from '../src/ui/names.js';

test('the Beetle is an HQ kind with the spec values', () => {
  assert.equal(KINDS.mortar.buyAt, 'hq');
  assert.equal(KINDS.mortar.code, 6);
  assert.equal(isIndirect('mortar'), true);
  assert.equal(isIndirect('light'), false);
  assert.equal(UNIT_NAMES.mortar, 'Beetle');
  assert.deepEqual(
    [RULES.mortar.range, RULES.mortar.minRange, RULES.mortar.damage, RULES.mortar.reload, RULES.mortar.splash, RULES.mortar.arc, RULES.mortar.revealTime],
    [60, 12, 12, 3, 3, 0.6, 6]);
  assert.equal(RULES.cost.mortar, 80000);
  assert.equal(RULES.vision.mortar, 40);
});

// Task 2 (issue #139): indirect fire. Setup as tests/artillery.test.js; both HQs moved off the island, so only the units see.
import { fixtureLevel } from '../tools/level_fixture.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderAttack, stepMatch } from '../src/sim/match.js';
import { seesTank, visibleTo } from '../src/sim/vision.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';

const level = fixtureLevel();
const nav = buildNavGrid(level);

/** A match with only `tanks` ({id, side, kind, x, z}), the HQs far off, and the wrecks `wrecks` ([x, z]: a Jackal wreck each). */
function setup({ seed = 1, tanks = [], wrecks = [] } = {}) {
  const m = createMatch(level, nav, { mode: 'duel', seed, opening: false });
  m.money = [10000000, 10000000];
  m.hqs[0].x = m.hqs[0].z = -1000; m.hqs[1].x = m.hqs[1].z = -2000; // no HQ vision, no HQ in range
  m.tanks = tanks.map((t) => createTank(t));
  wrecks.forEach(([x, z], k) => m.wrecks.push({ id: 90000 + k, side: 1, kind: 'light', x, z, heading: 0, turret: 0 }));
  m.nextId = 1000;
  return m;
}
const byId = (m, id) => m.tanks.find((t) => t.id === id);
function run(m, seconds, events = [], each = null) {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepMatch(m);
    const got = drainEvents(m).map((e) => ({ time: m.time, ...e }));
    events.push(...got);
    each?.(got);
  }
  return events;
}
const shotsOf = (events, id) => events.filter((e) => e.type === 'shot' && e.id === id);
const BEETLE = { id: 1, side: 0, kind: 'mortar', x: 100, z: 140 };

test('fires at what its side sees, not what it sees', () => {
  const foe = { id: 2, side: 1, kind: 'salvage', x: 150, z: 140 }; // a Mule: no gun, it stays put
  const spotter = { id: 9, side: 0, kind: 'buggy', x: 160, z: 150 };
  const m = setup({ tanks: [BEETLE, foe, spotter], wrecks: [[144, 140]] });
  const shots = shotsOf(run(m, 6), 1);
  assert.ok(shots.length >= 1, 'the Beetle lobs over the wreck');
  assert.equal(shots[0].target, 2);
  assert.equal(shots[0].lob, true);
  assert.equal(m.shells.length === 0 || m.shells.every((s) => s.shooter !== 1 || s.lob === true), true);
  // A direct-fire gun with the range for it (a Bison, 55 m) in the Beetle's place: the wreck blocks its line, no shot.
  const d = setup({ tanks: [{ ...BEETLE, kind: 'heavy' }, foe, spotter], wrecks: [[144, 140]] });
  assert.equal(shotsOf(run(d, 6), 1).length, 0);
});

test('without a spotter it does not fire beyond its own vision', () => {
  const m = setup({ tanks: [BEETLE, { id: 2, side: 1, kind: 'salvage', x: 155, z: 140 }] }); // a clear line, but 55 m is beyond its 40 m vision
  assert.equal(shotsOf(run(m, 6), 1).length, 0);
});

test('its side\'s HQ does not spot for it: an enemy only the HQ sees is no target, one a friendly unit sees is (fix round 2, #145)', () => {
  const foe = { id: 2, side: 1, kind: 'salvage', x: 120, z: 140 }; // 50 m from the Beetle (beyond its 40 m vision), 60 m from its HQ
  const home = (tanks) => { const m = setup({ tanks }); m.hqs[0].x = 60; m.hqs[0].z = 140; return m; };
  const m = home([{ ...BEETLE, x: 70 }, foe]);
  assert.equal(visibleTo(m, 0, foe.x, foe.z), true, 'the HQ sees it (vision base 80 m)');
  assert.equal(shotsOf(run(m, 6), 1).length, 0, 'no shot: the HQ is no spotter');
  const ordered = home([{ ...BEETLE, x: 70 }, foe]);
  assert.ok(orderAttack(ordered, 0, [1], 2).ok);
  const held = run(ordered, 1);
  assert.equal(shotsOf(held, 1).length, 0, 'not on an order either (in range, only the HQ sees it)');
  const spotted = home([{ ...BEETLE, x: 70 }, foe, { id: 9, side: 0, kind: 'buggy', x: 130, z: 150 }]);
  const shots = shotsOf(run(spotted, 6), 1);
  assert.ok(shots.length >= 1 && shots[0].target === 2, 'a friendly unit sees it: it fires');
});

test('never fires inside minRange', () => {
  const m = setup({ tanks: [BEETLE, { id: 2, side: 1, kind: 'buggy', x: 108, z: 140 }] });
  assert.equal(shotsOf(run(m, 3), 1).length, 0, 'not by itself');
  assert.ok(orderAttack(m, 0, [1], 2).ok);
  assert.equal(shotsOf(run(m, 3), 1).length, 0, 'not on an order either');
  // Just outside minRange it does fire.
  const out = setup({ tanks: [BEETLE, { id: 2, side: 1, kind: 'buggy', x: 100 + RULES.mortar.minRange + 3, z: 140 }] });
  assert.ok(shotsOf(run(out, 6), 1).length >= 1);
});

test('a building out of sight now is no target', () => {
  // An enemy workshop 50 m off (beyond the Beetle's 40 m vision) that side 0 saw once: in the fog memory, not seen now.
  const mk = () => {
    const m = setup({ tanks: [BEETLE] });
    const s = { id: STRUCTURE_ID, side: 1, kind: 'workshop', x: 150, z: 140, heading: 0, length: 10, width: 8, height: 5, hp: 100, built: 1, level: 1, upgrade: 0, ruin: false, seen: [true, true], hitAt: null };
    m.structures.push(s);
    return { m, s };
  };
  const auto = mk();
  assert.equal(visibleTo(auto.m, 0, auto.s.x, auto.s.z), false);
  assert.equal(shotsOf(run(auto.m, 6), 1).length, 0, 'no auto shot');
  const ordered = mk();
  assert.ok(orderAttack(ordered.m, 0, [1], ordered.s.id).ok, 'the order itself is fine: the side has seen it');
  let blind = 0, fired = 0;
  run(ordered.m, 20, [], (got) => {
    for (const e of shotsOf(got, 1)) { fired++; if (!visibleTo(ordered.m, 0, ordered.s.x, ordered.s.z)) blind++; }
  });
  assert.equal(blind, 0, 'never a shot at it while the side does not see it now');
  assert.ok(fired >= 1, 'once it drove close enough to see it, it fires');
});

test('a shot reveals it for revealTime', () => {
  // An enemy Mule 55 m off (its vision is 45 m), a side-0 Hare spotting it from 80 m (beyond its reach).
  const m = setup({ tanks: [BEETLE, { id: 2, side: 1, kind: 'salvage', x: 155, z: 140 }, { id: 9, side: 0, kind: 'buggy', x: 155, z: 220 }] });
  const beetle = byId(m, 1);
  assert.equal(seesTank(m, 1, beetle), false);
  let shot = null;
  for (let s = 0; s < 10 && !shot; s += SIM_DT) { stepMatch(m); shot = shotsOf(drainEvents(m).map((e) => ({ time: m.time, ...e })), 1)[0] ?? null; }
  assert.ok(shot, 'it fired');
  m.tanks = m.tanks.filter((t) => t.id !== 9); // the spotter gone: no more shots
  while (m.time < shot.time + RULES.mortar.revealTime - SIM_DT / 2) {
    assert.equal(seesTank(m, 1, beetle), true, `revealed at ${m.time}`);
    stepMatch(m);
  }
  run(m, 1);
  assert.equal(seesTank(m, 1, beetle), false, 'hidden again');
});

test('lob shells splash and are deterministic', () => {
  // Two enemy Hares 4.2 m apart, 58 m off (in range; beyond their own reach of 55 m), a side-0 Hare spotting them from 80 m.
  const once = () => {
    const m = setup({ seed: 7, tanks: [BEETLE, { id: 2, side: 1, kind: 'buggy', x: 158, z: 140 }, { id: 3, side: 1, kind: 'buggy', x: 158, z: 144.2 }, { id: 9, side: 0, kind: 'buggy', x: 158, z: 220 }] });
    return run(m, 30);
  };
  const a = once(), b = once();
  assert.deepEqual(a, b);
  const shells = new Set(shotsOf(a, 1).map((e) => e.shell));
  assert.ok(shotsOf(a, 1).every((e) => e.lob === true), 'every Beetle shot is a lob');
  const direct = a.find((e) => e.type === 'hit' && e.id === 2 && shells.has(e.shell) && e.damage > 0);
  assert.ok(direct, 'a direct hit on the nearer Hare');
  assert.ok(a.some((e) => e.type === 'hit' && e.id === 3 && e.splash && e.time === direct.time && e.damage > 0), 'the other Hare takes splash');
});

// Task 3 (issue #139): the lob flag on the wire.
import { PROTOCOL_VERSION, encodeFull, encodeSnap, decodeFull, decodeSnap } from '../src/net/protocol.js';

test('the lob flag travels: full state, snap, shot event; an 11-field tuple is not a lob; protocol 6', () => {
  assert.equal(PROTOCOL_VERSION, 6);
  const m = setup({ tanks: [BEETLE, { id: 2, side: 1, kind: 'salvage', x: 150, z: 140 }, { id: 9, side: 0, kind: 'buggy', x: 160, z: 150 }] });
  const events = run(m, 6);
  const shot = shotsOf(events, 1)[0];
  assert.ok(shot && shot.lob === true, 'the sim made a lob shot');
  m.shells.push({ id: 777, from: { x: 100, y: 1, z: 140 }, to: { x: 150, y: 0, z: 140 }, t0: m.time, flight: 2, arc: 0.6, splash: 3, lob: true });
  m.shells.push({ id: 778, from: { x: 100, y: 1, z: 140 }, to: { x: 150, y: 0, z: 140 }, t0: m.time, flight: 2, arc: 0, splash: 0 });
  const lobOf = (shells, id) => shells.find((s) => s.id === id).lob;
  const full = decodeFull(JSON.parse(JSON.stringify(encodeFull(m, 0, null, level))));
  assert.equal(lobOf(full.shells, 777), true);
  assert.equal(lobOf(full.shells, 778), false);
  const snap = decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, [shot], 0, 0))));
  assert.equal(lobOf(snap.shells, 777), true);
  assert.equal(lobOf(snap.shells, 778), false);
  assert.equal(snap.events.find((e) => e.type === 'shot').lob, true, 'the shot event keeps lob');
  const raw = JSON.parse(JSON.stringify(encodeSnap(m, [], 0, 0))).shells;
  const old = decodeSnap({ type: 'snap', tanks: [], shells: [raw.find((a) => a[0] === 777).slice(0, 11)] });
  assert.equal(old.shells[0].lob, false);
});
