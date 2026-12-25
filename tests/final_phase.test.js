// Issue #356: all damage decides on the clock, and the last three minutes (src/sim/final_phase.js, result.js, stats.js).
import './helpers/old_opening.js';
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { limitError } from '../src/sim/rules_limits.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { blast } from '../src/sim/combat.js';
import { landBeams } from '../src/sim/laser.js';
import { duelResult, scoreOf } from '../src/sim/result.js';
import { countDamage } from '../src/sim/stats.js';
import { incomeAt, rateAt } from '../src/sim/money.js';
import { finalStart, hqFactor, inFinal, LEAD_GAP, BANNER_S } from '../src/sim/final_phase.js';
import { eventVisibleTo } from '../src/sim/vision.js';
import { damageStructure } from '../src/sim/structures.js';
import { createKnown, encodeFull, encodeSnap } from '../src/net/protocol.js';
import { createOnlineView } from '../src/net/online_view.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveBuilding, hqMatch, hqOf, killHq } from './helpers/hq.js';

const level = fixtureLevel(), was = { matchTime: RULES.matchTime, finalPhase: { ...RULES.finalPhase } };
afterEach(() => { RULES.matchTime = was.matchTime; Object.assign(RULES.finalPhase, was.finalPhase); });

/** A duel at match time `time`, no unit in it unless `tanks`. */
function duel(time = 0, { tanks = false } = {}) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  if (!tanks) m.tanks = [];
  m.time = time;
  return m;
}
const B = RULES.bomber;
const target = { side: 1, kind: 'light', hp: 1e9 }, other = { side: 0, kind: 'light', hp: 1e9 };
const score = (m, a, b) => { m.stats[0].damageDone = a; m.stats[1].damageDone = b; };
const run = (m, seconds) => { const from = Math.round(seconds / SIM_DT); for (let i = 0; i < from; i++) stepMatch(m); return drainEvents(m); };

test('the clock: the higher score wins, units and buildings alike, whatever the HQs lost', () => {
  const m = duel(RULES.matchTime, { tanks: true });
  damageStructure(m, hqOf(m, 0), 900, null); // no score: nobody's hit
  countDamage(m, 0, m.tanks.find((t) => t.side === 1), 30);
  countDamage(m, 0, giveBuilding(m, 1, 'plant', 300, 200), 70);
  countDamage(m, 1, hqOf(m, 0), 99);
  assert.deepEqual(scoreOf(m), [100, 99]);
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'damage' });
});

test('the clock: what the bar shows decides: scores that read the same are a tie', () => {
  const m = duel(RULES.matchTime);
  score(m, 2303.4, 2302.6);
  assert.deepEqual(scoreOf(m), [2303, 2303]);
  assert.deepEqual(duelResult(m), { winner: null, reason: 'damage' });
  score(m, 2303.6, 2303.4);
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'damage' });
});

test('an HQ that falls in the last step wins over the score', () => {
  const m = duel(RULES.matchTime - SIM_DT);
  score(m, 10, 9000);
  killHq(m, 1);
  stepMatch(m);
  assert.deepEqual(m.result, { winner: 0, reason: 'base' });
  assert.equal(m.events.some((e) => e.type === 'lead'), false);
});

test('the score is health taken off: overkill, a dead unit, own fire and a hall without its HQ count for nothing', () => {
  const m = duel(0, { tanks: true });
  const foe = m.tanks.find((t) => t.side === 1), own = m.tanks.find((t) => t.side === 0);
  foe.hp = 5;
  countDamage(m, 0, foe, 40);
  assert.deepEqual(scoreOf(m), [5, 0]);
  foe.hp = -3; countDamage(m, 0, foe, 40);
  countDamage(m, 0, own, 40);
  countDamage(m, 0, giveBuilding(m, 1, 'extWheeled', 300, 200), 40); // the shells land on its HQ (combat.js wholeOf); without one on nothing
  assert.deepEqual(scoreOf(m), [5, 0]);
});

test('the phase: from 3:00 left the money is doubled and a hit on an HQ counts double, on nothing else', () => {
  assert.equal(finalStart(), 420);
  assert.deepEqual([419.9, 420, 600].map(inFinal), [false, true, true]);
  assert.deepEqual([419, 420, 600].map(rateAt), [incomeAt(419), 2 * incomeAt(420), 14000]);
  const hit = (time) => {
    const m = duel(time), hq = hqOf(m, 1), plant = giveBuilding(m, 1, 'plant', hq.x + 60, hq.z);
    for (const b of [hq, plant]) { const hp = b.hp; blast(m, b.x, b.z, 3, 40, 1, 0, null, null, []); b.lost = hp - b.hp; }
    return { hq: hq.lost, plant: plant.lost, score: scoreOf(m)[0], told: m.events.filter((e) => e.type === 'hit').map((e) => e.damage) };
  };
  const before = hit(419), after = hit(420);
  assert.ok(before.hq > 0);
  assert.equal(after.hq, 2 * before.hq);
  assert.equal(after.plant, before.plant);
  assert.equal(before.score, Math.round(before.hq + before.plant));
  assert.equal(after.score, Math.round(after.hq + after.plant), 'the score is what the HQ lost');
  assert.deepEqual(after.told, [after.hq, after.plant]);
  const condor = (time) => { const m = duel(time), hq = hqOf(m, 1), hp = hq.hp; blast(m, hq.x, hq.z, B.blastRadius, B.bombDamage, 1, 0, null, null, [], 1, 'bomb', B.splashFriendly, B.hqDamage); return [hp - hq.hp, m.stats[0].damageDone]; };
  assert.deepEqual([condor(419), condor(420)], [[B.hqDamage, B.hqDamage], [2 * B.hqDamage, 2 * B.hqDamage]], 'a Condor\'s fixed damage to an HQ too');
});

test('the phase: a beam and a shell on an HQ count double too, and never more than the HQ had left', () => {
  const m = duel(500), hq = hqOf(m, 1), gun = { id: 1, side: 0, kind: 'laser', x: hq.x - 30, z: hq.z };
  landBeams(m, [{ shooter: gun, target: hq, amount: 10 }], []);
  const a = m.stats[0].damageDone;
  m.time = 100;
  landBeams(m, [{ shooter: gun, target: hq, amount: 10 }], []);
  assert.ok(Math.abs(a - 2 * (m.stats[0].damageDone - a)) < 1e-9);
  const shell = (time, hp) => {
    const n = duel(time), b = hqOf(n, 1);
    b.hp = hp;
    n.shells.push({ id: 1, side: 0, shooter: 1, weapon: 'ap', damage: 40, hit: true, target: b.id, from: { x: b.x - 30, y: 2, z: b.z }, to: { x: b.x, y: 2, z: b.z }, t0: time - 1, flight: 1, splash: 0, crater: 1 });
    stepMatch(n);
    return n.stats[0].damageDone;
  };
  const one = shell(100, 1000);
  assert.ok(one > 0);
  assert.equal(shell(500, 1000), 2 * one);
  assert.equal(shell(500, 12), 12, 'the last of it, not the double of the hit');
});

test('the phase only in a duel that runs; the credited rate follows the clock', () => {
  const m = duel(500);
  assert.equal(hqFactor(m, hqOf(m, 0)), 2);
  m.mode = 'sandbox'; assert.equal(hqFactor(m, hqOf(m, 0)), 1);
  m.mode = 'duel'; m.result = { winner: 0, reason: 'base' }; assert.equal(hqFactor(m, hqOf(m, 0)), 1);
  const n = duel(420 - 2 * SIM_DT);
  stepMatch(n); assert.equal(n.rate[0], incomeAt(n.time));
  stepMatch(n); assert.deepEqual(n.rate, [rateAt(420), rateAt(420)]);
  assert.equal(n.rate[0], 2 * incomeAt(n.time));
});

test('/admin: the phase follows the match time and its own values, and may be switched off', () => {
  RULES.matchTime = 900; assert.equal(finalStart(), 720);
  RULES.matchTime = 120; assert.equal(finalStart(), 0, 'longer than the match: all of it');
  RULES.matchTime = 600; RULES.finalPhase.seconds = 60; assert.equal(finalStart(), 540);
  RULES.finalPhase.money = 3; assert.equal(rateAt(600), 21000);
  RULES.finalPhase.money = 1.5; assert.equal(rateAt(541), Math.floor(1.5 * incomeAt(541)), 'whole money');
  RULES.finalPhase.seconds = 0; assert.equal(inFinal(600), false);
  assert.equal(rateAt(600), 7000);
  for (const [k, v, ok] of [['seconds', 0, true], ['seconds', -1, false], ['money', 1, true], ['money', 0.5, false], ['hq', 11, false], ['hq', 3, true]]) assert.equal(limitError(`finalPhase.${k}`, v) === null, ok, `${k} ${v}`);
});

test('the lead: told to both when it changes, at most once every 5 s, then the newest; not before the banner is gone, not on a tie', () => {
  const m = duel(finalStart());
  score(m, 100, 50);
  assert.deepEqual(run(m, 1).filter((e) => e.type === 'lead'), [], 'who is ahead at the start is no news');
  score(m, 100, 120);
  assert.deepEqual(run(m, BANNER_S - 1.5).filter((e) => e.type === 'lead'), [], 'the banner stands');
  let told = run(m, 1).filter((e) => e.type === 'lead');
  assert.deepEqual(told, [{ type: 'lead', side: 1 }]);
  assert.deepEqual([0, 1].map((s) => eventVisibleTo(m, s, told[0])), [true, true]);
  score(m, 130, 120); assert.equal(run(m, 1).length, 0, 'within 5 s');
  score(m, 130, 140); assert.equal(run(m, LEAD_GAP).filter((e) => e.type === 'lead').length, 0, 'changed back meanwhile: nothing');
  score(m, 140, 140); assert.equal(run(m, 1).filter((e) => e.type === 'lead').length, 0, 'a tie is nobody\'s lead');
  score(m, 150, 140); told = run(m, 1).filter((e) => e.type === 'lead');
  assert.deepEqual(told, [{ type: 'lead', side: 0 }]);
  assert.deepEqual(run(m, 10).filter((e) => e.type === 'lead'), [], 'once');
});

test('the lead before the phase is no news; from a tie the first one ahead is', () => {
  const m = duel(100);
  score(m, 5, 0); run(m, 1); score(m, 5, 9);
  assert.equal(run(m, 8).filter((e) => e.type === 'lead').length, 0);
  const n = duel(finalStart());
  run(n, BANNER_S + 1); score(n, 0, 1);
  assert.deepEqual(run(n, 1).filter((e) => e.type === 'lead'), [{ type: 'lead', side: 1 }]);
});

/** A phone of `side`: its view fed over the wire, as the server's lobby does (JSON both ways). */
function phone(m, side) {
  const view = createOnlineView(), known = createKnown(), wire = (x) => JSON.parse(JSON.stringify(x));
  let arrival = m.time;
  return {
    view, sent: [],
    full() { view.applyFull(wire(encodeFull(m, side, 'playing', 'fixture', null, { known })), arrival = m.time); },
    snap(events) { const s = wire(encodeSnap(m, events, m.tracks.count, side, null, known)); this.sent.push(s); view.applySnap(s, arrival = m.time); },
    frame: () => view.frame(arrival),
  };
}

test('both phones show the same score at the same match time, and it is sent only when it changes', () => {
  const m = duel(500), phones = [phone(m, 0), phone(m, 1)], seen = [new Map(), new Map()];
  score(m, 12.4, 7);
  for (const p of phones) p.full();
  for (let i = 0; i < 90; i++) {
    if (i === 20) score(m, 312.6, 7);
    if (i === 50) score(m, 312.6, 400);
    stepMatch(m);
    const events = drainEvents(m);
    phones.forEach((p, s) => { p.snap(events); const f = p.frame(); seen[s].set(f.clock.toFixed(3), [...f.score].join()); });
  }
  assert.deepEqual([...seen[0]], [...seen[1]]);
  assert.deepEqual([...new Set(seen[0].values())], ['12,7', '313,7', '313,400']);
  assert.equal(phones[0].sent.filter((s) => s.score).length, 2);
  assert.deepEqual(phones[0].sent.map((s) => s.score), phones[1].sent.map((s) => s.score));
});

test('the score on screen is that of the match time on screen, not of the last snapshot that came in', () => {
  const m = duel(500), p = phone(m, 0), was = [];
  p.full(); was.push([m.time, 0]);
  let behind = 0;
  for (let i = 1; i <= 90; i++) {
    score(m, 10 * i, 0); // another score every step
    stepMatch(m); p.snap(drainEvents(m)); was.push([m.time, 10 * i]);
    const f = p.frame(), due = was.findLast(([t]) => t <= f.clock + 1e-6);
    if (!due) continue;
    assert.equal(f.score[0], due[1], `at ${f.clock.toFixed(3)}`);
    if (f.score[0] < 10 * i) behind++;
  }
  assert.ok(behind > 60, `the picture runs behind the snapshots (${behind})`);
});

test('a reconnect in the phase: the score at once, the same as the other phone has; no lead told again', () => {
  const m = duel(finalStart()), a = phone(m, 0);
  score(m, 10, 20); a.full();
  const leads = [];
  const play = (n, ...ps) => { for (let i = 0; i < n; i++) { stepMatch(m); const e = drainEvents(m); for (const p of ps) { p.snap(e); leads.push(...p.frame().events.filter((x) => x.type === 'lead').map((x) => [ps.indexOf(p), x.side])); } } };
  play(150, a);
  score(m, 30, 20);
  play(30, a);
  assert.deepEqual(leads, [[0, 0]]);
  const b = phone(m, 1); // it lost its connection and comes back
  b.full();
  assert.deepEqual([...b.frame().score], [30, 20]);
  leads.length = 0;
  play(60, a, b);
  assert.deepEqual(leads, []);
  score(m, 30, 50);
  play(90, a, b);
  assert.deepEqual(leads.sort(), [[0, 1], [1, 1]], 'the next one both are told');
});

test('the fog: a hit it hides changes the score and nothing else that is sent', () => {
  const make = (hurt) => {
    const m = duel(100, { tanks: true });
    const foe = m.tanks.find((t) => t.side === 1);
    stepMatch(m); drainEvents(m);
    if (hurt) blast(m, foe.x, foe.z, 3, 20, 1, 0, null, null, []);
    return { m, snap: JSON.parse(JSON.stringify(encodeSnap(m, drainEvents(m), m.tracks.count, 0, null))) };
  };
  const hit = make(true), none = make(false);
  assert.ok(hit.m.stats[0].damageDone > 0);
  assert.ok(!hit.snap.tanks.some((t) => t[1] === 1), 'side 0 does not see it');
  assert.notDeepEqual(hit.snap.score, none.snap.score);
  assert.deepEqual({ ...hit.snap, score: null }, { ...none.snap, score: null });
});
