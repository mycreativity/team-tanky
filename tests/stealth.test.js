// Issue #167 (part of #159): per-kind stealth (an enemy sees a unit within its own vision radius x the unit's stealth) and
// revealTime after firing for every kind (src/sim/vision.js seesTank, combat.js fireShell), on the wire and in the fog memory.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { eventVisibleTo, maskEvent, muzzleSeen, seesTank, shellVisibleTo, tanksById } from '../src/sim/vision.js';
import { fireShell } from '../src/sim/combat.js';
import { SIM_DT, STAMP_FLOATS, createTank, createTrackLog } from '../src/sim/drive.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { encodeFull, encodeSnap } from '../src/net/protocol.js';
import { applyDiff, validateDiff } from '../src/sim/rules_diff.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { stepMatch } from '../src/sim/match.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }); // flat: only distance counts
const R = RULES.vision.light;
const wire = (m) => JSON.parse(JSON.stringify(m));

/** One light tank per side (a at x 100, b at 100 + d), the HQs far away. */
function duel(d) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3, scrap: false });
  m.tanks = [m.tanks.find((t) => t.side === 0), m.tanks.find((t) => t.side === 1)];
  Object.assign(m.tanks[0], { kind: 'light', x: 100, z: 100 });
  Object.assign(m.tanks[1], { kind: 'light', x: 100 + d, z: 100 });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  return { m, a: m.tanks[0], b: m.tanks[1] };
}

/** Runs `f` with RULES[kind] fields changed, then puts them back. */
function with_(kind, fields, f) {
  const old = Object.fromEntries(Object.keys(fields).map((k) => [k, RULES[kind][k]]));
  Object.assign(RULES[kind], fields);
  try { f(); } finally { Object.assign(RULES[kind], old); }
}

test('the values of #170: stealth 0.8 the Hare, 0.9 the Lynx, 1.2 the Bison, else 1; a shot shows every gun unit (#501), the Beetle and the Scorpion for 6 s', () => {
  for (const k of UNIT_KINDS) assert.equal(RULES[k].stealth, { buggy: 0.8, lynx: 0.9, heavy: 1.2, superheavy: 1.3 }[k] ?? 1, k);
  for (const k of ['light', 'heavy', 'buggy', 'lynx', 'breaker', 'picket', 'superheavy']) assert.ok(RULES[k].revealTime >= 2 && RULES[k].revealTime > RULES[k].reload * (1 + RULES.reloadJitter), `${k}: seen on until its next shot, so it does not flicker`);
  assert.deepEqual([RULES.raider.revealTime, RULES.roofGun.revealTime], [2, 2]);
  assert.equal(RULES.mortar.revealTime, 6);
  assert.equal(RULES.artillery.revealTime, 6);
});

test('a stealth 0.8 unit at 0.9 x vision radius is not seen, at 0.7 x it is (stealth 1 at 0.9 x: seen)', () => {
  const far = duel(0.9 * R), near = duel(0.7 * R);
  assert.equal(seesTank(far.m, 0, far.b), true, 'stealth 1: seen at 0.9 x');
  with_('light', { stealth: 0.8 }, () => {
    // b is light too, so a's own radius is the same R; only the target's stealth differs from a's view
    assert.equal(seesTank(far.m, 0, far.b), false, 'stealth 0.8 at 0.9 x: hidden');
    assert.equal(seesTank(near.m, 0, near.b), true, 'stealth 0.8 at 0.7 x: seen');
    assert.equal(seesTank(far.m, 1, far.b), true, 'its own side always sees it');
    assert.equal(seesTank(far.m, null, far.b), true, 'a spectator sees all');
  });
  with_('light', { stealth: 1.2 }, () => { const { m, b } = duel(1.1 * R); assert.equal(seesTank(m, 0, b), true, 'above 1: seen from further'); });
  with_('light', { stealth: 0 }, () => { const { m, b } = duel(1); assert.equal(seesTank(m, 0, b), false, '0: never seen unless revealed'); });
});

test('the wire: snapshots and full states to the enemy carry no unit hidden by stealth, nor its events or shooter id', () => {
  const ids = (msg) => msg.tanks.map((t) => t[0]);
  with_('light', { stealth: 0.8 }, () => {
    const { m, a, b } = duel(0.9 * R);
    assert.deepEqual(ids(wire(encodeSnap(m, [], 0, 0))), [a.id], 'snap: hidden');
    assert.deepEqual(ids(wire(encodeFull(m, 0))), [a.id], 'full: hidden');
    assert.deepEqual(ids(wire(encodeSnap(m, [], 0, 1))), [b.id], 'its own side gets it (a, a light at stealth 0.8 too, is hidden from it the same way)');
    assert.deepEqual(ids(wire(encodeSnap(m, [], 0, null))).sort(), [a.id, b.id].sort(), 'spectator: both');
    const shot = { type: 'shot', id: b.id, x: b.x, y: 2, z: b.z, to: { x: a.x, y: 1, z: a.z } };
    const masked = maskEvent(m, 0, shot);
    assert.deepEqual([masked.id, masked.x, masked.y, masked.z], [undefined, undefined, undefined, undefined], 'its shot at a seen tank: no id, no muzzle');
    assert.deepEqual(masked.to, shot.to, 'only the impact end');
    m.shells.push({ id: 901, from: { x: b.x, y: 2, z: b.z }, to: { ...shot.to }, t0: 0, flight: 1, shooter: b.id, side: 1 });
    assert.equal(wire(encodeFull(m, 0)).shells.length, 0, 'its shell at a seen tank is not sent either: only the impact shows');
    m.shells.length = 0;
    assert.equal(eventVisibleTo(m, 0, { type: 'halted', id: b.id, side: 1 }), false);
    assert.equal(eventVisibleTo(m, 0, { type: 'hit', id: b.id, x: b.x, z: b.z }), false, 'a hit on it shows nothing');
    assert.equal(eventVisibleTo(m, 1, { type: 'hit', id: b.id, x: b.x, z: b.z }), true, 'its own side is told of a hit on it');
    const sent = wire(encodeSnap(m, [shot, { type: 'halted', id: b.id, side: 1 }], 0, 0)).events;
    assert.ok(sent.every((e) => e.id !== b.id), 'no event on the wire names it');
    // its muzzle flash and shell at something the enemy does not see: neither is sent (the muzzle counts at its stealth)
    const away = { x: b.x + 200, y: 1, z: b.z };
    const blind = { type: 'shot', id: b.id, x: b.x, y: 2, z: b.z, to: away };
    m.shells.push({ id: 900, from: { x: b.x, y: 2, z: b.z }, to: away, t0: 0, flight: 2, shooter: b.id, side: 1 });
    const out = wire(encodeSnap(m, [blind], 0, 0));
    assert.equal(out.events.length, 0, 'no shot event from a hidden stealthy shooter');
    assert.equal(wire(encodeFull(m, 0)).shells.length, 0, 'no shell from it either');
    assert.equal(wire(encodeFull(m, 1)).shells.length, 1, 'its own side gets the shell');
    m.shells.length = 0;
    const close = duel(0.7 * R);
    assert.deepEqual(ids(wire(encodeSnap(close.m, [], 0, 0))).sort(), [close.a.id, close.b.id].sort(), 'at 0.7 x: sent');
  });
});

test('a direct-fire kind with revealTime is seen for that time after it fires, wherever it stands; with 0 firing reveals nothing', () => {
  const { m, a, b } = duel(1.5 * R); // b is outside a's vision
  with_('light', { revealTime: 0 }, () => {
    fireShell(m, b, a);
    assert.equal(seesTank(m, 0, b), false, 'revealTime 0: no reveal, not even for one step');
    assert.equal(b.revealUntil, undefined);
  });
  with_('light', { revealTime: 3 }, () => {
    const t0 = m.time;
    fireShell(m, b, a);
    assert.equal(seesTank(m, 0, b), true, 'revealed right after it fires');
    assert.ok(wire(encodeSnap(m, [], 0, 0)).tanks.some((t) => t[0] === b.id), 'and sent to the enemy');
    m.time = t0 + 2.9;
    assert.equal(seesTank(m, 0, b), true, 'still revealed before the time is up');
    m.time = t0 + 3.1;
    assert.equal(seesTank(m, 0, b), false, 'hidden again after revealTime');
    assert.ok(!wire(encodeSnap(m, [], 0, 0)).tanks.some((t) => t[0] === b.id), 'and no longer sent');
  });
  with_('light', { revealTime: 3, stealth: 0 }, () => {
    fireShell(m, b, a);
    assert.equal(seesTank(m, 0, b), true, 'a reveal beats stealth');
  });
  // the HQ launcher and turrets fire through fireShell with their own rule: they are no unit and reveal nothing
});

test('the fog memory follows the same rule: a stealthy unit\'s ghost is cleared only where it would have been seen', () => {
  with_('light', { stealth: 0.8 }, () => {
    const { m, a, b } = duel(0.5 * R);
    const mem = createFogMemory(0);
    mem.update(m);
    assert.equal(mem.ghosts.length, 0, 'seen now');
    a.x = -500; mem.update(m); // the fog closes over it
    assert.equal(mem.ghosts.length, 1, 'a ghost where it was last seen');
    a.x = b.x - 0.9 * R; mem.update(m); // its spot is within a's radius but not within radius x stealth: it may still stand there unseen
    assert.equal(mem.ghosts.length, 1, 'kept: its spot is not seen at its stealth');
    b.x += 400; a.x = b.x - 400 - 0.7 * R; mem.update(m); // it left; its old spot is now seen at its stealth
    assert.equal(mem.ghosts.length, 0, 'cleared: its spot is seen at its stealth and it is not there');
  });
});

test('stealth and revealTime work in a published rules diff, within their limits', () => {
  const defaults = JSON.parse(JSON.stringify(RULES)), rules = JSON.parse(JSON.stringify(RULES));
  const diff = { buggy: { stealth: 0.7 }, light: { revealTime: 5 }, uav: { stealth: 0.9 } };
  assert.deepEqual(validateDiff(diff, defaults), { diff });
  assert.equal(applyDiff(rules, defaults, diff), 3);
  assert.deepEqual([rules.buggy.stealth, rules.light.revealTime, rules.uav.stealth], [0.7, 5, 0.9]);
  for (const bad of [{ stealth: -0.1 }, { stealth: 3.5 }, { revealTime: -1 }]) assert.ok(validateDiff({ light: bad }, defaults).error, JSON.stringify(bad));
  assert.ok(validateDiff({ salvage: { stealth: 0.9 } }, defaults).error, 'the Mule is gone (#294): its rules are refused');
});

test('a revealed shooter\'s shots show: muzzleSeen true while revealUntil runs, the shot keeps its id and muzzle, its shell is sent', () => {
  with_('light', { stealth: 0.8 }, () => {
    const { m, a, b } = duel(1.5 * R); // far outside a's sight
    const shot = { type: 'shot', id: b.id, x: b.x, y: 2, z: b.z, to: { x: a.x, y: 1, z: a.z } };
    const shell = { id: 902, from: { x: b.x, y: 2, z: b.z }, to: { ...shot.to }, t0: 0, flight: 1, shooter: b.id, side: 1 };
    assert.equal(muzzleSeen(m, 0, b.id, b.x, b.z), false);
    b.revealUntil = m.time + 1;
    assert.equal(muzzleSeen(m, 0, b.id, b.x, b.z), true, 'revealed: its muzzle is seen');
    assert.equal(muzzleSeen(m, 0, b.id, b.x, b.z, tanksById(m)), true, 'the same with the id map');
    assert.deepEqual(maskEvent(m, 0, shot), shot, 'id and muzzle kept');
    assert.equal(shellVisibleTo(m, 0, shell, tanksById(m)), true, 'its shell is sent');
    b.revealUntil = m.time - SIM_DT;
    assert.equal(shellVisibleTo(m, 0, shell), false, 'the reveal over: hidden again');
  });
});

test('a destroyed unit hidden by stealth is not told; its own side is', () => {
  with_('light', { stealth: 0.8 }, () => {
    const { m, b } = duel(0.9 * R);
    const kill = { type: 'destroyed', id: b.id, side: 1, kind: 'light', x: b.x, z: b.z, heading: 0, by: -1 };
    assert.equal(eventVisibleTo(m, 0, kill), false, 'in the band: no destroyed event');
    assert.equal(eventVisibleTo(m, 1, kill), true, 'an own loss always');
    const near = duel(0.7 * R);
    assert.equal(eventVisibleTo(near.m, 0, { ...kill, id: near.b.id, x: near.b.x, z: near.b.z }), true, 'within radius x stealth: told');
  });
});

test('track stamps of a unit hidden by stealth stay in the fog memory\'s hidden list, live and on replay; own stamps never do', () => {
  with_('light', { stealth: 0.8 }, () => {
    const { m, a, b } = duel(0.9 * R);
    m.tracks = createTrackLog();
    const mem = createFogMemory(0);
    mem.update(m);
    const stamp = (t, side) => { const o = m.tracks.count * STAMP_FLOATS; m.tracks.data.set([t.x, t.z, 0, 0, 1 + (side === 1 ? 32 : 0)], o); m.tracks.count++; };
    stamp(b, 1); // the stealthy enemy in the band (R x 0.8, R]
    stamp(a, 0); // an own one
    mem.update(m);
    assert.equal(mem.tracks.count, 1, 'only the own stamp is learnt');
    assert.equal(mem.tracks.data[0], a.x);
    const full = wire(encodeFull(m, 0, null, null, mem));
    assert.ok(full.stamps.data.every((v, i) => i % STAMP_FLOATS !== 0 || v !== b.x), 'the enemy stamp is not on the wire');
    a.x = b.x - 0.7 * R; m.time += 1; mem.update(m); // close enough to see it at its stealth, at the next recheck
    assert.equal(mem.tracks.count, 2, 'replayed once seen at its stealth');
    assert.equal(mem.tracks.data[STAMP_FLOATS], b.x);
  });
  with_('light', { stealth: 0 }, () => {
    const { m } = duel(1.5 * R);
    m.tracks = createTrackLog();
    const mem = createFogMemory(1);
    mem.update(m);
    m.tracks.data.set([m.tanks[1].x - 0.4, m.tanks[1].z, 0, 0, 1 + 32], 0); m.tracks.count = 1; // own stamp just behind its own stealth-0 tank
    mem.update(m);
    assert.equal(mem.tracks.count, 1, 'an own stamp at the plain radius, whatever its stealth');
  });
});

test('a hidden shooter\'s shot carries no flight, arc or lob and its hit no dx, dz (bearing x flight would give the muzzle away); a revealed one\'s do', () => {
  with_('light', { stealth: 0.8 }, () => {
    const { m, a, b } = duel(0.9 * R);
    const shot = { type: 'shot', id: b.id, shell: 7, target: a.id, x: b.x, y: 2, z: b.z, to: { x: a.x, y: 1, z: a.z }, flight: 0.4, arc: 3, lob: true };
    const hit = Object.defineProperty({ type: 'hit', id: a.id, shell: 7, x: a.x, y: 1, z: a.z, dx: -1, dz: 0, damage: 10, hp: 90 }, 'shooter', { value: b.id }); // as combat.js makes it
    const hidden = wire(encodeSnap(m, [shot, hit], 0, 0)).events;
    assert.equal(hidden.length, 2, 'both told: the impact is seen');
    for (const f of ['id', 'x', 'y', 'z', 'flight', 'arc', 'lob']) assert.equal(f in hidden[0], false, `shot without ${f}`);
    for (const f of ['dx', 'dz', 'shooter']) assert.equal(f in hidden[1], false, `hit without ${f}`);
    b.revealUntil = m.time + 1;
    const shown = wire(encodeSnap(m, [shot, hit], 0, 0)).events;
    for (const f of ['id', 'x', 'y', 'z', 'flight', 'arc', 'lob']) assert.equal(f in shown[0], true, `revealed: shot keeps ${f}`);
    for (const f of ['dx', 'dz']) assert.equal(f in shown[1], true, `revealed: hit keeps ${f}`);
    assert.equal('shooter' in shown[1], false, 'the shooter field never goes to a side');
    assert.equal(wire(encodeSnap(m, [hit], 0, null)).events[0].dx, -1, 'a spectator gets all');
  });
});

/** `mine` (side 0, idle, at x 100) and `theirs` (side 1, `d` m away on ground `hill` m higher), nobody else: {shots by side, m, a, b} after `s` s. */
function shotAt(mine, theirs, d, hill = 0, s = 12) {
  const lvl = fixtureLevel({ shape: (x) => (x > 100 + d - 6 ? 1.5 + hill : 1.5) }), m = hqMatch(lvl, buildNavGrid(lvl), { mode: 'sandbox', seed: 5, scrap: false });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const a = createTank({ id: 500, side: 0, kind: mine, x: 100, z: 100 }), b = createTank({ id: 501, side: 1, kind: theirs, x: 100 + d, z: 100, heading: Math.PI });
  if (mine === 'atgm') Object.assign(a, { deploy: 2, unfold: 1 }); // set up
  m.tanks = [a, b]; m.events.length = 0;
  const shots = [0, 0], first = [null, null];
  while (m.time < s) { stepMatch(m); for (const e of m.events) if (e.type === 'shot') { shots[e.id - 500]++; first[e.id - 500] ??= m.time; } m.events.length = 0; }
  return { shots, first, m, a, b };
}

test('who fires gives itself away: a unit shot at by one it does not see answers by itself (#501)', () => {
  const bear = shotAt('superheavy', 'lynx', 47), bison = shotAt('heavy', 'lynx', 52, 12);
  for (const [name, r] of [['the Bear, a Lynx at 47 m', bear], ['the Bison, a Lynx at 52 m on a hill', bison]]) {
    assert.ok(r.shots[0] >= 3, `${name}: it answers (${r.shots})`);
    assert.ok(r.first[1] < r.first[0], `${name}: the first shot is the Lynx's`);
  }
  with_('lynx', { revealTime: 0 }, () => assert.equal(shotAt('superheavy', 'lynx', 47).shots[0], 0, 'without the rule it only takes the shots'));
  const viper = shotAt('atgm', 'heavy', 48);
  assert.ok(viper.first[0] !== null && (viper.first[1] === null || viper.first[0] <= viper.first[1]), 'a Viper in hiding is still not fired at before its first missile');
});

test('the roof gun shows its Bear, and never ends the large gun\'s reveal early (#501)', () => {
  const { m, a, b } = shotAt('superheavy', 'buggy', 33, 0, 0.1);
  b.reload = 1e9; b.hp = 1e6; a.reload = 1e9; a.revealUntil = undefined;
  while (m.time < 3) stepMatch(m);
  assert.ok(a.revealUntil > m.time, 'its small gun fires');
  a.revealUntil = m.time + 100;
  while (m.time < 8) stepMatch(m);
  assert.ok(a.revealUntil > m.time + 90);
});
