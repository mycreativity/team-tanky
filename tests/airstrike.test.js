// The Vulture (issue #437; src/sim/airstrike.js): the meter that fighting fills, once a match, the strip and its sight rule, the way the aircraft flies, the bombs, the HQ, a Mantis that shoots it down,
// what the enemy may know, driving out of it, and a match with nothing but a Vulture in the loadout.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { sampleHeight } from '../src/world/level.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, orderBuy, orderMove, placeStartHq, stepMatch } from '../src/sim/match.js';
import { blast, matchBusy } from '../src/sim/combat.js';
import { countDamage } from '../src/sim/stats.js';
import { hqOf } from '../src/sim/structures.js';
import { isKind } from '../src/sim/kinds.js';
import { visibleTo } from '../src/sim/vision.js';
import { decodeFull, decodeSnap, encodeFull, encodeSnap, parseClientMessage } from '../src/net/protocol.js';
import { TURN_R, flightAt, orderAirstrike, strikeFill, stripLength, stripOf, targetUntil, turnOf } from '../src/sim/airstrike.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const A = RULES.airstrike;
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_04'); });

const X = 105, Z = 126; // the middle of valley_04's field
const near = (a, b, d, what = '') => assert.ok(Math.abs(a - b) <= d, `${what} ${a} v ${b}`);
/** A sandbox match on valley_04 without units; add(side, kind, x, z) puts one there. */
function setup({ seed = 1, hq = false, loadouts = null } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed, ...(loadouts && { loadouts }) });
  if (hq) { placeStartHq(m, 0); placeStartHq(m, 1); }
  m.tanks = []; m.nextId = 701; m.money = [1e7, 1e7]; m.strikeCharge = [A.fill, A.fill];
  const add = (side, kind, x, z, more = {}) => { const t = Object.assign(createTank({ id: m.nextId++, side, kind, x, z, heading: 0 }), { reload: 1e9 }, more); m.tanks.push(t); return t; };
  return { m, add };
}
function run(m, s, out = []) {
  for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(m); out.push(...m.events); m.events.length = 0; }
  return out;
}
/** A strip whose middle is (x, z). */
const over = (x, z, heading = 0) => ({ x: x - Math.cos(heading) * stripLength() / 2, z: z - Math.sin(heading) * stripLength() / 2, heading });
const has = (list, type) => list.filter((e) => e.type === type);

test('it is no unit: not for sale at a building, and it needs none', () => {
  const { m } = setup();
  assert.equal(isKind('airstrike'), false);
  assert.equal(orderBuy(m, 0, 'airstrike').ok, false);
});

test('the meter: damage a side does and sees counts once, damage it takes takenShare times, its own never; full, it may send one flight, free, and never again', () => {
  const { m, add } = setup();
  m.strikeCharge = [0, 0];
  const own = add(0, 'light', X, Z), foe = add(1, 'heavy', X, Z + 20), hidden = add(1, 'heavy', X, Z + 110), o = over(X, Z + 20);
  countDamage(m, 0, foe, 100);
  assert.deepEqual(m.strikeCharge, [100, 100 * A.takenShare]);
  countDamage(m, 0, foe, 1e6);
  assert.deepEqual(m.strikeCharge, [100 + foe.hp, (100 + foe.hp) * A.takenShare], 'no more than was left');
  const was = [...m.strikeCharge];
  countDamage(m, 0, own, 50);
  assert.deepEqual(m.strikeCharge, was, 'its own units');
  countDamage(m, 0, hidden, 100);
  assert.deepEqual(m.strikeCharge, [was[0], was[1] + 100 * A.takenShare], 'a hit in the fog is not told to who did it');
  m.strikeCharge = [A.fill - 1, 0];
  assert.equal(strikeFill(m, 0), 99);
  assert.equal(orderAirstrike(m, 0, o).reason, 'filling');
  blast(m, foe.x, foe.z, 10, 40, 1, 0, own.id, null, []);
  assert.equal(strikeFill(m, 0), 100);
  assert.equal(m.strikeCharge[0], A.fill, 'and no more');
  assert.equal(orderAirstrike(m, 0, { ...o, heading: NaN }).reason, 'invalid');
  assert.equal(strikeFill(m, 0), 100, 'a refusal keeps it full');
  const money = m.money[0];
  assert.equal(orderAirstrike(m, 0, o).ok, true);
  assert.deepEqual([m.money[0], strikeFill(m, 0)], [money, -1]);
  countDamage(m, 0, foe, 1e6);
  assert.equal(orderAirstrike(m, 0, o).reason, 'used');
  assert.equal(matchBusy(m), true);
});

test('only a side with a Vulture in its loadout has a meter', () => {
  const { m, add } = setup({ loadouts: [['light'], ['airstrike', 'light']] });
  m.strikeCharge = [0, 0];
  add(0, 'light', X, Z);
  countDamage(m, 0, add(1, 'light', X, Z + 20), 50);
  assert.deepEqual(m.strikeCharge, [0, 50 * A.takenShare]);
  assert.equal('strike' in encodeSnap(m, [], 0, 0), false);
  assert.equal(encodeSnap(m, [], 0, 1).strike, Math.floor((100 * 50 * A.takenShare) / A.fill));
  assert.equal('strike' in encodeSnap(m, [], 0, null), false, 'who watches gets none');
});

test('a loadout without it refuses it', () => {
  const { m, add } = setup({ loadouts: [['light'], ['airstrike']] });
  add(0, 'light', X, Z);
  assert.equal(orderAirstrike(m, 0, over(X, Z + 20)).reason, 'loadout');
});

test('the middle of the strip must be seen, or be an enemy building seen before; its ends may lie in the fog', () => {
  const { m, add } = setup({ hq: true });
  const foe = hqOf(m, 1), o = over(foe.x, foe.z);
  assert.equal(orderAirstrike(m, 0, o).reason, 'seen');
  foe.seen[0] = true;
  assert.equal(orderAirstrike(m, 0, o).ok, true);
  const b = setup();
  const eye = b.add(0, 'artillery', X, Z); // sees 30 m
  run(b.m, 0.2);
  assert.equal(visibleTo(b.m, 0, X + 36, Z), false);
  assert.equal(orderAirstrike(b.m, 0, over(eye.x, eye.z)).ok, true);
});

test('a strip that would leave the field is moved inwards, whole and in its own direction', () => {
  for (let h = -3; h <= 3; h += 0.5) for (const [x, z] of [[0, 0], [level.width, 0], [0, level.depth], [level.width, level.depth], [X, Z]]) {
    const s = stripOf(level, level.minX + x, level.minZ + z, h);
    for (const b of [{ x: s.x, z: s.z }, { x: s.x + Math.cos(h) * s.length, z: s.z + Math.sin(h) * s.length }, ...s.bombs]) {
      assert.ok(b.x >= level.minX - 1e-6 && b.x <= level.minX + level.width + 1e-6 && b.z >= level.minZ - 1e-6 && b.z <= level.minZ + level.depth + 1e-6, `${h} ${b.x} ${b.z}`);
    }
  }
  const s = stripOf(level, X, Z, 0);
  assert.deepEqual([s.x, s.z, s.bombs.length, s.length], [X, Z, A.bombs, 80]);
});

test('the way: from every place, in every direction and for both sides it begins outside the field, is leadTime s long, smooth, and straight for its last straightTime s', () => {
  let worst = Infinity;
  for (const side of [0, 1]) for (let x = 5; x < level.width; x += 25) for (let z = 5; z < level.depth; z += 25) for (let k = 0; k < 24; k++) {
    const h = -Math.PI + (k * Math.PI) / 12, strip = stripOf(level, level.minX + x, level.minZ + z, h);
    const f = { t0: 0, lead: A.leadTime, straight: A.straightTime * A.speed, speed: A.speed, gap: A.gap, first: strip.bombs[0], heading0: h, turn: turnOf(level, side, strip), alt: 0 };
    const p = flightAt(f, 0), out = Math.max(level.minX - p.x, p.x - level.minX - level.width, level.minZ - p.z, p.z - level.minZ - level.depth);
    worst = Math.min(worst, out);
    if (x === 105 && z === 130) { // smooth
      let q = p;
      for (let t = SIM_DT; t <= A.leadTime + 2; t += SIM_DT) {
        const n = flightAt(f, t);
        near(Math.hypot(n.x - q.x, n.z - q.z), A.speed * SIM_DT, 0.01, `step at ${t}`);
        const turned = Math.abs(Math.atan2(Math.sin(n.heading - q.heading), Math.cos(n.heading - q.heading)));
        assert.ok(turned <= (A.speed * SIM_DT) / TURN_R + 1e-6, `turn at ${t}: ${turned}`);
        if (t > A.leadTime - A.straightTime + SIM_DT) near(turned, 0, 1e-9, `straight at ${t}`);
        q = n;
      }
      const at = flightAt(f, A.leadTime);
      near(at.x, strip.bombs[0].x, 1e-6); near(at.z, strip.bombs[0].z, 1e-6);
    }
  }
  assert.ok(worst >= 15, `begins ${worst} m outside the field`); // more than half its wings
});

test('the bombs: the first lands leadTime s after the order, one every gap m, each with a crater; the flight goes past the field and the match comes to rest', () => {
  const { m, add } = setup();
  add(0, 'light', X, Z - 30);
  run(m, 0.2);
  const t0 = m.time, seen = [];
  assert.equal(orderAirstrike(m, 0, over(X, Z)).ok, true);
  assert.equal(m.flights[0].strip.bombs.length, A.bombs);
  const alt = m.flights[0].y;
  assert.ok(alt >= sampleHeight(level, X, Z) + A.height - 1e-6);
  while (m.flights.length && m.time < t0 + 40) { stepMatch(m); for (const e of m.events) if (e.type === 'strikeBomb') seen.push([m.time - t0, e.x]); m.events.length = 0; }
  assert.equal(seen.length, A.bombs);
  seen.forEach(([t, x], i) => { near(t, A.leadTime + (i * A.gap) / A.speed, 2 * SIM_DT, `bomb ${i}`); near(x, X - 28 + i * A.gap, 1e-6); });
  assert.equal(m.flights.length, 0);
});

test('what stands in the line: a Jackal and a Bison on it die, one beside the strip does not; own units are hit as well, own buildings not', () => {
  const { m, add } = setup({ hq: true });
  const a = add(1, 'light', X, Z), b = add(1, 'heavy', X + 8, Z), own = add(0, 'light', X - 10, Z), far = add(1, 'light', X, Z + 18);
  run(m, 0.2);
  assert.equal(orderAirstrike(m, 0, over(X, Z)).ok, true);
  const ev = run(m, 14);
  assert.deepEqual([a.hp > 0, b.hp > 0, own.hp > 0, far.hp], [false, false, false, 130]);
  assert.equal(has(ev, 'destroyed').length, 3);
  const c = setup({ hq: true }), hq = hqOf(c.m, 0), hp = hq.hp;
  orderAirstrike(c.m, 0, over(hq.x, hq.z));
  run(c.m, 14);
  assert.equal(hqOf(c.m, 0).hp, hp);
});

test('the HQ loses at most hqDamage a bomb, 64 a flight, whichever way the strip lies over it', () => {
  let most = 0;
  for (let k = 0; k < 6; k++) {
    const { m } = setup({ hq: true });
    const hq = hqOf(m, 1), hp = hq.hp;
    hq.seen[0] = true;
    assert.equal(orderAirstrike(m, 0, over(hq.x, hq.z, (k * Math.PI) / 6)).ok, true);
    run(m, 14);
    most = Math.max(most, hp - hqOf(m, 1).hp);
  }
  assert.ok(most > 0 && most <= A.bombs * A.hqDamage + 1e-6, `${most}`);
});

/** Flight over a line with a Jackal at its first and its last bomb, shot down `at` s before (below 0: after) the first bomb lands. */
function shotDown(at) {
  const { m, add } = setup();
  const first = add(1, 'light', X - 28, Z), last = add(1, 'light', X + 28, Z);
  add(0, 'light', X, Z - 30);
  run(m, 0.2);
  assert.equal(orderAirstrike(m, 0, over(X, Z)).ok, true);
  const f = m.flights[0], ev = run(m, A.leadTime - at);
  f.downAt = m.time; f.phase = 'fall';
  run(m, 5, ev);
  return { bombs: has(ev, 'strikeBomb').length, first: first.hp, last: last.hp, left: m.flights.length };
}

test('shot down before the first bomb is let go: no damage at all; half way: only what was let go lands', () => {
  assert.deepEqual(shotDown(2), { bombs: 0, first: 130, last: 130, left: 0 });
  const half = shotDown(-1);
  assert.ok(half.bombs >= 4 && half.bombs < A.bombs, `${half.bombs}`);
  assert.ok(half.first < 130);
  assert.equal(half.last, 130);
});

test('a Mantis with four rockets beside the start of the strip shoots it down before its first bomb in 60 to 85 %; a Hare and a Gecko never shoot at it', () => {
  let down = 0;
  const N = 60;
  for (let seed = 1; seed <= N; seed++) {
    const { m, add } = setup({ seed });
    add(0, 'light', X, Z - 30);
    const g = add(1, 'airdefence', X - 40, Z + 15, { deploy: 2, unfold: 1 });
    run(m, 0.2);
    assert.equal(orderAirstrike(m, 0, over(X, Z)).ok, true);
    g.hp = 1e6;
    const ev = run(m, 13), first = ev.findIndex((e) => e.type === 'strikeBomb'), hit = ev.findIndex((e) => e.type === 'strikeDown');
    if (hit >= 0 && first < 0) down++;
    assert.ok(has(ev, 'strikeHit').length + has(ev, 'strikeDown').length <= A.hits);
  }
  assert.ok(down / N >= 0.6 && down / N <= 0.85, `${down} of ${N}`);
  const { m, add } = setup();
  add(0, 'light', X, Z - 30);
  for (const kind of ['buggy', 'laser']) add(1, kind, X, Z + 25, { reload: 0, hp: 1e6 });
  m.tanks[0].hp = 1e6;
  run(m, 0.2);
  orderAirstrike(m, 0, over(X, Z));
  const ev = run(m, 14);
  assert.equal(has(ev, 'strikeHit').length + has(ev, 'strikeDown').length, 0);
  assert.equal(has(ev, 'strikeBomb').length, A.bombs);
});

test('after its last bomb is let go no rocket goes to it any more', () => {
  const { m, add } = setup();
  add(0, 'light', X, Z - 30);
  add(1, 'airdefence', X + 40, Z + 15, { deploy: 2, unfold: 1, hp: 1e6 });
  run(m, 0.2);
  orderAirstrike(m, 0, over(X, Z));
  const until = targetUntil(m.flights[0]);
  run(m, until - m.time + 0.1);
  assert.deepEqual(run(m, 5).filter((e) => e.type === 'shot' && e.aa), []);
});

test('the enemy is told where the aircraft is, and nothing of the strip, the meter or that it was sent; its own side is told all of it', () => {
  const { m, add } = setup();
  add(0, 'light', X, Z - 30); add(1, 'light', X, Z + 60);
  run(m, 0.2);
  const o = over(X, Z);
  assert.equal(orderAirstrike(m, 0, o).ok, true);
  for (let i = 0; i < 20 * 14; i++) {
    stepMatch(m);
    const events = m.events.splice(0);
    const foe = encodeSnap(m, events, 0, 1), own = encodeSnap(m, events, 0, 0), full = encodeFull(m, 1);
    for (const msg of [foe, full]) {
      assert.ok((msg.strike ?? 0) === Math.max(0, strikeFill(m, 1)), 'only its own');
      for (const f of msg.flights ?? []) assert.equal(f.length, 9);
    }
    assert.equal(foe.events.some((e) => e.type === 'strikeSent'), false);
    for (const e of foe.events) if (/^strike/.test(e.type)) assert.deepEqual(Object.keys(e).filter((k) => !['type', 'id', 'side', 'by', 'flight', 'x', 'y', 'z', 'r'].includes(k)), []);
    if (i === 0) {
      assert.equal(own.events.some((e) => e.type === 'strikeSent'), true);
      const d = decodeSnap(own);
      near(d.flights[0].strip.x, o.x, 0.01); near(d.flights[0].strip.heading, 0, 0.001); assert.equal(d.strike, -1);
      assert.equal(decodeSnap(foe).flights[0].strip, null);
      assert.equal(decodeFull(encodeFull(m, 0)).flights.length, 1, 'who reconnects sees it');
    }
  }
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'strike', x: 1, z: 2, heading: 0.5, more: 1 })), { type: 'strike', x: 1, z: 2, heading: 0.5 });
  assert.equal(parseClientMessage(JSON.stringify({ type: 'strike', x: 1, z: 2 })), null);
});

test('driving off 2 s after the last straight course begins, every unit that need not fold gets out unhurt, the Rhino too', () => {
  for (const kind of ['buggy', 'light', 'lynx', 'heavy', 'howitzer', 'breaker']) {
    const { m, add } = setup();
    const t = add(1, kind, X, Z);
    add(0, 'light', X - 30, Z - 40);
    run(m, 0.2);
    assert.equal(orderAirstrike(m, 0, over(X, Z)).ok, true);
    run(m, A.leadTime - A.straightTime + 2);
    const hp = t.hp;
    assert.equal(orderMove(m, 1, [t.id], X, Z + 30).ok, true, kind);
    run(m, 8);
    assert.equal(t.hp, hp, kind);
  }
});

test('a match with nothing but a Vulture in the loadout runs to its end; without a fight no meter fills', () => {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3, loadouts: [['airstrike'], ['airstrike']] });
  for (let i = 0; i < (RULES.matchTime + 5) / SIM_DT && !m.result; i++) { stepMatch(m); m.events.length = 0; }
  assert.ok(m.result, 'it ends');
  assert.deepEqual([strikeFill(m, 0), strikeFill(m, 1)], [0, 0]);
});
