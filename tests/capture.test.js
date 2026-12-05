import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, matchBusy, orderAttack, orderMove, stepMatch } from '../src/sim/match.js';
import { fixtureLevel } from './helpers/level_fixture.js';

// ---------------------------------------------------------------------------
// Helpers

/** The capture ring in the middle of the open fixture, between the bases (90.4, 141) and (389.6, 141). */
const SITE = { kind: 'capture', x: 240, z: 141, r: 12.5 };
const level = fixtureLevel({ sites: [SITE] });

/** Far from the ring and from each other: standing places for the tanks that must not count. */
const WEST = { x: 120, z: 141 }, EAST = { x: 360, z: 141 };

/** Steps in `seconds` of match. */
const steps = (seconds) => Math.round(seconds / SIM_DT);

/** Steps of filling the bar with one side alone in the ring: captureTime / SIM_DT. */
const FILL = steps(RULES.captureTime);

/**
 * A match on the ring level in `mode` (default 'duel') with the tanks `specs`
 * ({side, kind, x, z, heading?, hp?}) in place of the starting ones. Combat is off unless
 * asked for, so tanks standing side by side do not fight.
 */
function matchWith(specs, { mode = 'duel', combat = false, seed = 1 } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode, seed, combat });
  m.tanks = specs.map(({ hp, ...s }) => {
    const t = createTank({ id: m.nextId++, heading: 0, ...s });
    if (hp !== undefined) t.hp = hp;
    return t;
  });
  m.money = [-1e9, -1e9]; // never enough for a tank: a side without tanks is out at once (the money rule has tests/money.test.js)
  return m;
}

/** Steps n times; returns the events with the step they came in ({step, ...event}), 1-based. */
function run(m, n) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    stepMatch(m);
    for (const e of drainEvents(m)) out.push({ step: i, ...e });
  }
  return out;
}

/** The capture and result events only, without the step. */
const outcome = (events) => events.filter((e) => ['captured', 'lost', 'ended'].includes(e.type)).map(({ step, ...e }) => e);

const place = (t, p) => { t.x = p.x; t.z = p.z; t.prevX = p.x; t.prevZ = p.z; };

const EPS = 1e-9;

// ---------------------------------------------------------------------------
// Capture

test('alone in the ring fills in 15 s', () => {
  for (const side of [0, 1]) {
    const full = side === 0 ? 1 : -1;
    const m = matchWith([
      { side, kind: 'light', x: SITE.x, z: SITE.z },
      { side: 1 - side, kind: 'light', ...(side === 0 ? EAST : WEST) },
    ]);
    assert.deepEqual(m.capture[0], { owner: null, progress: 0 });
    let events = run(m, FILL / 2);
    assert.ok(Math.abs(m.capture[0].progress - full / 2) < EPS, `side ${side}: half full after 7.5 s (${m.capture[0].progress})`);
    events.push(...run(m, FILL / 2 - 1));
    assert.ok(Math.abs(m.capture[0].progress) < 1 && Math.abs(m.capture[0].progress - full) < 2 / FILL, `side ${side}: one step short`);
    assert.equal(m.capture[0].owner, null, `side ${side}: no owner one step before 15 s`);
    assert.deepEqual(outcome(events), []);
    events = run(m, 1);
    assert.deepEqual(m.capture[0], { owner: side, progress: full }, `side ${side}: full and owned at 15 s`);
    assert.deepEqual(outcome(events), [{ type: 'captured', side, point: 0 }]);
    // Full stays full, with no second event.
    events = run(m, steps(5));
    assert.deepEqual(m.capture[0], { owner: side, progress: full });
    assert.deepEqual(outcome(events), []);
    assert.equal(m.result, null);
  }
});

test('both sides in the ring: progress stands still', () => {
  const m = matchWith([
    { side: 0, kind: 'light', x: SITE.x, z: SITE.z },
    { side: 1, kind: 'heavy', ...EAST },
  ]);
  const [a, b] = m.tanks;
  run(m, FILL / 2);
  const half = m.capture[0].progress;
  assert.ok(Math.abs(half - 0.5) < EPS);

  // An enemy just inside the ring (its centre within r): the bar stands still.
  place(b, { x: SITE.x + SITE.r - 0.05, z: SITE.z });
  let events = run(m, steps(10));
  assert.deepEqual(m.capture[0], { owner: null, progress: half });
  assert.deepEqual(outcome(events), []);

  // Nobody in the ring: it stands still too (it does not drain back).
  place(a, WEST); place(b, EAST);
  events = run(m, steps(10));
  assert.deepEqual(m.capture[0], { owner: null, progress: half });

  // An enemy just outside the ring does not count: side 0 fills on.
  place(a, { x: SITE.x, z: SITE.z - SITE.r + 0.05 });
  place(b, { x: SITE.x + SITE.r + 0.05, z: SITE.z });
  events = run(m, FILL / 2);
  assert.deepEqual(m.capture[0], { owner: 0, progress: 1 });
  assert.deepEqual(outcome(events), [{ type: 'captured', side: 0, point: 0 }]);
});

test('retaking needs emptying first', () => {
  const m = matchWith([
    { side: 0, kind: 'light', x: SITE.x, z: SITE.z },
    { side: 1, kind: 'light', ...EAST },
  ]);
  const [a, b] = m.tanks;
  run(m, FILL);
  assert.deepEqual(m.capture[0], { owner: 0, progress: 1 });

  // Side 1 drains it half way and leaves; side 0 fills it again: no owner change, no event.
  place(a, WEST); place(b, { x: SITE.x, z: SITE.z });
  let events = run(m, FILL / 2);
  assert.ok(Math.abs(m.capture[0].progress - 0.5) < EPS);
  assert.equal(m.capture[0].owner, 0, 'still side 0\'s while the bar is on its side');
  place(b, EAST); place(a, { x: SITE.x, z: SITE.z });
  events.push(...run(m, FILL / 2));
  assert.deepEqual(m.capture[0], { owner: 0, progress: 1 });
  assert.deepEqual(outcome(events), [], 'refilling without crossing 0 changes nothing');

  // Side 1 alone: 15 s to empty it (side 0 loses it at 0), 15 s more to fill it for side 1.
  place(a, WEST); place(b, { x: SITE.x, z: SITE.z });
  events = [];
  let prev = m.capture[0].progress;
  for (let i = 1; i <= 2 * FILL; i++) {
    events.push(...run(m, 1).map((e) => ({ ...e, step: i })));
    const p = m.capture[0].progress;
    assert.ok(p <= prev && prev - p <= 1 / FILL + EPS, `step ${i}: moves down by at most one step's share (${prev} -> ${p})`);
    prev = p;
    if (i < FILL) assert.ok(p > 0 && m.capture[0].owner === 0, `step ${i}: side 0 keeps it until the bar is empty`);
    if (i >= FILL && i < 2 * FILL) assert.ok(p <= 0 && p > -1 && m.capture[0].owner === null, `step ${i}: emptied, not yet side 1's`);
  }
  assert.deepEqual(m.capture[0], { owner: 1, progress: -1 });
  assert.deepEqual(events.filter((e) => e.type === 'lost' || e.type === 'captured').map(({ type, side, step }) => ({ type, side, step })), [
    { type: 'lost', side: 0, step: FILL },
    { type: 'captured', side: 1, step: 2 * FILL },
  ]);
});

test('wrecks do not count', () => {
  // A dead tank still in match.tanks (with combat off nothing removes it) does not hold the ring.
  {
    const m = matchWith([
      { side: 0, kind: 'light', x: SITE.x, z: SITE.z },
      { side: 1, kind: 'light', x: SITE.x + 8, z: SITE.z, hp: 0 },
      { side: 1, kind: 'light', ...EAST },
    ]);
    run(m, FILL);
    assert.deepEqual(m.capture[0], { owner: 0, progress: 1 });
  }
  // A real wreck: a side 1 light with 1 hp in the ring is shot by a side 0 heavy beside it.
  // While both live the bar stands still; the wreck left in the ring does not stop side 0.
  const m = matchWith([
    { side: 0, kind: 'heavy', x: SITE.x + 8, z: SITE.z, heading: Math.PI },
    { side: 1, kind: 'light', x: SITE.x, z: SITE.z, hp: 1 },
    { side: 1, kind: 'light', ...EAST },
  ], { combat: true });
  let destroyedAt = null;
  for (let i = 1; i <= steps(10) && destroyedAt === null; i++) {
    for (const e of run(m, 1)) if (e.type === 'destroyed') destroyedAt = i;
    if (destroyedAt === null) assert.equal(m.capture[0].progress, 0, `step ${i}: both in the ring, the bar stands still`);
  }
  assert.ok(destroyedAt !== null, 'the light was destroyed');
  assert.equal(m.wrecks.length, 1);
  assert.ok(Math.hypot(m.wrecks[0].x - SITE.x, m.wrecks[0].z - SITE.z) <= SITE.r, 'the wreck lies in the ring');
  const events = run(m, FILL);
  assert.deepEqual(m.capture[0], { owner: 0, progress: 1 }, 'filled in 15 s beside the wreck');
  assert.deepEqual(outcome(events), [{ type: 'captured', side: 0, point: 0 }]);
  assert.equal(m.result, null, 'side 1 still has a tank');
});

// ---------------------------------------------------------------------------
// The result

test('eliminating all enemy tanks ends with eliminated', () => {
  const m = matchWith([
    { side: 0, kind: 'heavy', x: 200, z: 141, heading: 0 },
    { side: 1, kind: 'light', x: 215, z: 141, heading: Math.PI, hp: 1 },
  ], { combat: true });
  assert.equal(matchBusy(m), true);
  let events = [];
  for (let i = 1; i <= steps(20) && !m.result; i++) events.push(...run(m, 1).map((e) => ({ ...e, step: i })));
  assert.deepEqual(m.result, { winner: 0, reason: 'eliminated' });
  const ended = events.filter((e) => e.type === 'ended');
  const destroyed = events.filter((e) => e.type === 'destroyed');
  assert.equal(ended.length, 1);
  assert.deepEqual({ ...ended[0], step: undefined }, { type: 'ended', winner: 0, reason: 'eliminated', step: undefined });
  assert.equal(ended[0].step, destroyed[0].step, 'it ends in the step of the last destruction');
  assert.ok(m.time < RULES.matchTime);

  // The mirror: side 1 destroys side 0's last tank and wins.
  const w = matchWith([
    { side: 1, kind: 'heavy', x: 200, z: 141, heading: 0 },
    { side: 0, kind: 'light', x: 215, z: 141, heading: Math.PI, hp: 1 },
  ], { combat: true });
  events = [];
  for (let i = 1; i <= steps(20) && !w.result; i++) events.push(...run(w, 1));
  assert.deepEqual(w.result, { winner: 1, reason: 'eliminated' });
  assert.deepEqual(outcome(events), [{ type: 'ended', winner: 1, reason: 'eliminated' }]);

  // Elimination comes before the clock: side 1 owns the plateau and loses its last tank in the
  // step that reaches 600 s. Side 0 wins by elimination, not side 1 by the plateau.
  const r = matchWith([
    { side: 0, kind: 'light', ...WEST },
    { side: 1, kind: 'light', x: SITE.x, z: SITE.z, hp: 0 },
  ]);
  r.capture[0] = { owner: 1, progress: -1 };
  r.time = RULES.matchTime - SIM_DT;
  events = run(r, 1);
  assert.ok(Math.abs(r.time - RULES.matchTime) < 1e-6, 'the deciding step reaches 600 s');
  assert.deepEqual(r.result, { winner: 0, reason: 'eliminated' });
  assert.deepEqual(outcome(events), [{ type: 'ended', winner: 0, reason: 'eliminated' }]);

  // Both sides destroyed in the same step (two shells in flight at once): a draw.
  const d = matchWith([
    { side: 0, kind: 'light', x: 200, z: 141, heading: 0, hp: 1 },
    { side: 1, kind: 'light', x: 215, z: 141, heading: Math.PI, hp: 1 },
  ], { combat: true });
  d.rng = () => 0; // every shot hits
  events = [];
  for (let i = 0; i < steps(5) && !d.result; i++) events.push(...run(d, 1));
  assert.equal(events.filter((e) => e.type === 'destroyed').length, 2);
  assert.deepEqual(d.result, { winner: null, reason: 'draw' });
  assert.deepEqual(outcome(events), [{ type: 'ended', winner: null, reason: 'draw' }]);
});

test('at 600 s the plateau owner wins', () => {
  // Side 0 holds the ring with one light; side 1 has more health (a heavy) but no plateau.
  const m = matchWith([
    { side: 0, kind: 'light', x: SITE.x, z: SITE.z },
    { side: 1, kind: 'heavy', ...EAST },
  ]);
  const total = steps(RULES.matchTime);
  let events = run(m, total - 1);
  assert.equal(m.result, null, 'not yet one step before 600 s');
  assert.deepEqual(outcome(events), [{ type: 'captured', side: 0, point: 0 }]);
  events = run(m, 1);
  assert.deepEqual(m.result, { winner: 0, reason: 'plateau' });
  assert.deepEqual(outcome(events), [{ type: 'ended', winner: 0, reason: 'plateau' }]);
  assert.ok(Math.abs(m.time - RULES.matchTime) < 1e-6, `the clock stops at 600 s (${m.time})`);

  // The mirror: side 1 holds the ring with a light, side 0 has more health (a heavy). The
  // owner wins on the plateau, not on health.
  const n = matchWith([
    { side: 1, kind: 'light', x: SITE.x, z: SITE.z },
    { side: 0, kind: 'heavy', ...WEST },
  ]);
  assert.ok(n.tanks[1].hp > n.tanks[0].hp, 'the plateau owner is behind on health');
  n.time = RULES.matchTime - 20;
  events = run(n, steps(20));
  assert.deepEqual(n.capture, [{ owner: 1, progress: -1 }]);
  assert.deepEqual(n.result, { winner: 1, reason: 'plateau' });
  assert.deepEqual(outcome(events), [{ type: 'captured', side: 1, point: 0 }, { type: 'ended', winner: 1, reason: 'plateau' }]);
});

test('the bar filling in the step that reaches 600 s counts: capture before result', () => {
  for (const side of [0, 1]) {
    // The lone light enters an empty ring captureTime before the end; the other side has a heavy.
    const m = matchWith([
      { side, kind: 'light', x: SITE.x, z: SITE.z },
      { side: 1 - side, kind: 'heavy', ...(side === 0 ? EAST : WEST) },
    ]);
    m.time = RULES.matchTime - RULES.captureTime;
    let events = run(m, FILL - 1);
    assert.equal(m.capture[0].owner, null, `side ${side}: not yet full one step before the end`);
    assert.equal(m.result, null);
    events = run(m, 1);
    assert.equal(events.at(-1).step, 1);
    assert.deepEqual(m.capture[0].owner, side);
    assert.deepEqual(m.result, { winner: side, reason: 'plateau' }, `side ${side}: full in the last step wins`);
    assert.deepEqual(outcome(events), [{ type: 'captured', side, point: 0 }, { type: 'ended', winner: side, reason: 'plateau' }]);
  }
});

test('a bar drained to exactly 0 holds nothing when the clock runs out', () => {
  // Side 0 owns the bar; side 1 drains it in exactly captureTime (the SNAP lands it on 0) and
  // is gone just as the clock runs out. 'Passes 0' includes reaching it: no owner, health
  // decides (side 1's heavy against side 0's light).
  const m = matchWith([
    { side: 0, kind: 'light', ...WEST },
    { side: 1, kind: 'heavy', x: SITE.x, z: SITE.z },
  ]);
  m.capture[0] = { owner: 0, progress: 1 };
  m.time = RULES.matchTime - RULES.captureTime;
  const events = run(m, FILL);
  assert.deepEqual(m.capture[0], { owner: null, progress: 0 });
  assert.deepEqual(m.result, { winner: 1, reason: 'health' });
  assert.deepEqual(events.filter((e) => ['lost', 'ended'].includes(e.type)), [
    { step: FILL, type: 'lost', side: 0, point: 0 },
    { step: FILL, type: 'ended', winner: 1, reason: 'health' },
  ]);
});

test('no owner at 600 s: more total health wins', () => {
  // Side 0 fills the bar half way and leaves it: progress without an owner holds nothing.
  const m = matchWith([
    { side: 0, kind: 'light', x: SITE.x, z: SITE.z },
    { side: 0, kind: 'light', ...WEST },
    { side: 1, kind: 'heavy', ...EAST, hp: 2 * RULES.light.hp - 50 },
    { side: 1, kind: 'light', x: EAST.x, z: EAST.z + 20, hp: 60 },
  ]);
  run(m, FILL / 2);
  place(m.tanks[0], { x: WEST.x, z: WEST.z + 20 });
  m.time = RULES.matchTime - 1; // the clock jumped on: the last second
  const events = run(m, steps(1));
  assert.deepEqual(m.capture[0].owner, null);
  assert.ok(Math.abs(m.capture[0].progress - 0.5) < EPS);
  // Side 0: two full lights (220); side 1: 170 + 60 = 230.
  assert.deepEqual(m.result, { winner: 1, reason: 'health' });
  assert.deepEqual(outcome(events), [{ type: 'ended', winner: 1, reason: 'health' }]);

  // The other way round: side 0 ahead on health.
  const n = matchWith([
    { side: 0, kind: 'heavy', ...WEST, hp: 61 },
    { side: 1, kind: 'light', ...EAST, hp: 60 },
  ]);
  n.time = RULES.matchTime - 1;
  run(n, steps(1));
  assert.deepEqual(n.result, { winner: 0, reason: 'health' });
});

test('equal health: draw', () => {
  const m = matchWith([
    { side: 0, kind: 'light', ...WEST, hp: 70 },
    { side: 0, kind: 'light', x: WEST.x, z: WEST.z + 20, hp: 30 },
    { side: 1, kind: 'heavy', ...EAST, hp: 100 },
    { side: 1, kind: 'light', x: EAST.x, z: EAST.z + 20, hp: 0 }, // dead: counts nothing
  ]);
  m.time = RULES.matchTime - 1;
  let events = run(m, steps(1) - 1);
  assert.equal(m.result, null);
  events = run(m, 1);
  assert.deepEqual(m.result, { winner: null, reason: 'draw' });
  assert.deepEqual(outcome(events), [{ type: 'ended', winner: null, reason: 'draw' }]);
});

test('after the result, steps change nothing', () => {
  // Two heavies firing at each other outside the ring and a light driving away when the clock
  // runs out: a shell is in flight and a tank has a route at the end. Built twice: `twin` is
  // not stepped after the result, so its rng shows whether the steps drew from `m`'s.
  const ended = () => {
    const k = matchWith([
      { side: 0, kind: 'heavy', x: 150, z: 141, heading: 0 },
      { side: 0, kind: 'light', x: 150, z: 120 },
      { side: 1, kind: 'heavy', x: 190, z: 141, heading: Math.PI },
    ], { combat: true });
    assert.equal(orderMove(k, 0, [k.tanks[1].id], 120, 90).ok, true);
    k.time = RULES.matchTime - 0.2;
    const evs = [];
    for (let i = 0; i < steps(1) && !k.result; i++) evs.push(...run(k, 1));
    return { k, evs };
  };
  const { k: m, evs: events } = ended();
  const { k: twin } = ended();
  assert.deepEqual(m.result, { winner: 0, reason: 'health' }, 'side 0: 260 + 100 against 260');
  assert.ok(m.shells.length > 0, 'a shell is in flight at the end');
  assert.ok(m.tanks[1].path, 'a tank still has a route at the end');
  assert.equal(events.filter((e) => e.type === 'ended').length, 1);
  assert.equal(matchBusy(m), false, 'nothing to step once the match has ended');

  const snapshot = () => structuredClone({
    tanks: m.tanks, wrecks: m.wrecks, shells: m.shells, craters: m.craters, capture: m.capture[0],
    result: m.result, time: m.time, speed: m.nav.speed, region: m.nav.region, tracks: m.tracks.count, plans: m.plans,
  });
  const before = snapshot();
  // Orders are refused once the match has ended, and change nothing.
  const [heavy, light, enemy] = m.tanks;
  assert.deepEqual(orderMove(m, 0, [light.id], 200, 160), { ok: false, reason: 'ended' });
  assert.deepEqual(orderMove(m, 0, [heavy.id, light.id], 200, 160), { ok: false, reason: 'ended' });
  assert.deepEqual(orderAttack(m, 0, [heavy.id], enemy.id), { ok: false, reason: 'ended' });
  assert.deepEqual(orderAttack(m, 1, [enemy.id], heavy.id), { ok: false, reason: 'ended' });
  assert.deepEqual(snapshot(), before, 'the refused orders changed nothing');
  const after = run(m, steps(10));
  assert.deepEqual(after, [], 'no events, no second ended');
  assert.deepEqual(snapshot(), before);
  assert.equal(m.rng(), twin.rng(), 'no random draws after the result');
  assert.equal(matchBusy(m), false);
});

// ---------------------------------------------------------------------------
// Modes and matchBusy

test('sandbox: no capture and no result', () => {
  const m = matchWith([
    { side: 0, kind: 'light', x: SITE.x, z: SITE.z },
    { side: 1, kind: 'light', ...EAST },
  ], { mode: 'sandbox' });
  let events = run(m, steps(20));
  assert.deepEqual(m.capture[0], { owner: null, progress: 0 });
  assert.equal(m.result, null);
  // One side gone, and past 600 s: still no result.
  m.tanks.pop();
  m.time = RULES.matchTime - 1;
  events.push(...run(m, steps(2)));
  assert.equal(m.result, null);
  assert.deepEqual(outcome(events), []);
  assert.ok(m.time > RULES.matchTime, 'the sandbox clock runs on');
});

test('matchBusy: a duel runs its clock until the result', () => {
  // Nobody moving, nobody in range: a duel is still busy (the clock and the bar run), a sandbox is not.
  const specs = [{ side: 0, kind: 'light', x: SITE.x, z: SITE.z }, { side: 1, kind: 'light', ...EAST }];
  assert.equal(matchBusy(matchWith(specs, { mode: 'sandbox' })), false);
  const m = matchWith(specs);
  assert.equal(matchBusy(m), true);
  m.time = RULES.matchTime - 1;
  run(m, steps(1));
  assert.ok(m.result);
  assert.equal(matchBusy(m), false);
});

test('no capture site: no bar, and health decides at 600 s', () => {
  const plain = fixtureLevel();
  const m = createMatch(plain, buildNavGrid(plain), { mode: 'duel', seed: 1, combat: false });
  m.tanks = [createTank({ id: 1, side: 0, kind: 'light', x: 240, z: 141 }), createTank({ id: 2, side: 1, kind: 'heavy', ...EAST })];
  run(m, FILL);
  assert.deepEqual(m.capture, []);
  m.time = RULES.matchTime - 1;
  run(m, steps(1));
  assert.deepEqual(m.result, { winner: 1, reason: 'health' });
});
