import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seaShare, ambienceLevels, engineLevels, createEngineSlots, ENGINE_SLOTS, ENGINE_TOP, WIND_TOP } from '../src/audio/ambience.js';
import { place } from '../src/audio/mix.js';

// a straight shore along x = 0: sea (-5 m) to the left, land (+3 m) to the right
const shore = (x) => (x < 0 ? -5 : 3);
const levels = () => ({ sea: 0, wind: 0, bed: 0 });

test('sea share: all sea, all land, and a shore in between', () => {
  assert.equal(seaShare(() => -4, 0, 0, 100), 1);
  assert.equal(seaShare(() => 12, 0, 0, 100), 0);
  const on = seaShare((x) => shore(x), 0, 0, 100);
  assert.ok(on > 0.3 && on < 0.7, `on the shore ${on}`);
});

test('sea share: falls smoothly as the focus moves inland (no step bigger than a few percent per metre)', () => {
  let last = seaShare(shore, -200, 0, 100);
  assert.equal(last, 1);
  let worst = 0;
  for (let x = -199; x <= 200; x++) {
    const s = seaShare(shore, x, 0, 100);
    assert.ok(s <= last + 1e-9, 'never rises while going inland');
    worst = Math.max(worst, last - s);
    last = s;
  }
  assert.equal(last, 0);
  assert.ok(worst < 0.2, `largest step per metre ${worst}`);
});

test('sea share: soft at the water line, and the sea level is a parameter', () => {
  assert.equal(seaShare(() => 0.5, 0, 0, 100), 0);
  assert.equal(seaShare(() => -0.5, 0, 0, 100), 1);
  assert.ok(Math.abs(seaShare(() => 0, 0, 0, 100) - 0.5) < 1e-9);
  assert.equal(seaShare(() => 4, 0, 0, 100, 5), 1);
});

test('sea share: zoomed out, the rings reach the sea that a close view does not see', () => {
  const island = (x, z) => (Math.hypot(x, z) < 100 ? 8 : -3);
  assert.equal(seaShare(island, 0, 0, 60), 0);
  assert.ok(seaShare(island, 0, 0, 350) > 0.4);
});

test('ambience: loud sea on the beach, almost gone on the Tableland; wind rises with height and zoom; bed is inland', () => {
  const beach = ambienceLevels(0.5, 1, 80, levels());
  const plateau = ambienceLevels(0, 26, 80, levels());
  const forest = ambienceLevels(0, 8, 80, levels());
  assert.equal(beach.sea, 1);
  assert.ok(plateau.sea < 0.01);
  assert.ok(beach.bed < 0.01 && forest.bed > 0.5, `bed ${beach.bed} ${forest.bed}`);
  const low = ambienceLevels(0, 0, 60, levels()).wind, high = ambienceLevels(0, WIND_TOP, 60, levels()).wind, wide = ambienceLevels(0, 0, 350, levels()).wind;
  assert.ok(high > low && wide > low);
  for (const l of [beach, plateau, forest]) for (const v of [l.sea, l.wind, l.bed]) assert.ok(v >= 0 && v <= 1);
});

test('ambience: the levels follow the share continuously', () => {
  let last = ambienceLevels(0, 5, 100, levels()).sea;
  for (let s = 0.01; s <= 1; s += 0.01) {
    const v = ambienceLevels(s, 5, 100, levels()).sea;
    assert.ok(v >= last && v - last < 0.08, `step at ${s}: ${v - last}`);
    last = v;
  }
});

test('engine levels: idle at a standstill, driving when moving, equal power in between, pitch and cutoff follow', () => {
  const o = { idle: 0, drive: 0, rateIdle: 0, rateDrive: 0, cutoff: 0 };
  const still = { ...engineLevels(0, 'light', 0, o) };
  assert.equal(still.idle, 1);
  assert.equal(still.drive, 0);
  const fast = { ...engineLevels(ENGINE_TOP.light, 'light', 0, o) };
  assert.ok(fast.idle < 1e-9 && fast.drive > 0.99);
  assert.ok(fast.rateDrive > still.rateDrive && fast.rateIdle > still.rateIdle);
  const mid = engineLevels(0.75, 'light', 0, o);
  assert.ok(mid.idle > 0.5 && mid.drive > 0.3, 'both audible half way');
  assert.ok(engineLevels(5, 'light', 1, o).cutoff < engineLevels(5, 'light', 0, o).cutoff, 'mud is duller');
  // a heavy tank reaches its top pitch at a lower speed
  assert.ok(engineLevels(6, 'heavy', 0, { ...o }).rateDrive > engineLevels(6, 'light', 0, { ...o }).rateDrive);
  let last = -1;
  for (let v = 0; v <= 12; v += 0.25) { const d = engineLevels(v, 'heavy', 0, o).rateDrive; assert.ok(d >= last); last = d; }
});

// ---- engine slots

const view = (fx, fz, w) => (x, z, out) => place(x, z, fx, fz, w, out);
const tank = (id, x, z, speed = 0, kind = 'light') => ({ id, kind, x, z, speed, mud: 0, hp: 100 });
const run = (slots, units, seconds, opts = {}) => {
  const { fx = 0, fz = 0, w = 80, on = true, dt = 0.05 } = opts;
  const p = view(fx, fz, w);
  for (let t = 0; t < seconds; t += dt) slots.update(units, fx, fz, w, dt, p, on);
};
const ids = (slots) => slots.slots.filter((s) => s.id !== null).map((s) => s.id).sort((a, b) => a - b);

test('engine slots: with ten tanks in view at most four have a voice, the four nearest the focus', () => {
  const slots = createEngineSlots();
  const units = [];
  for (let i = 1; i <= 10; i++) units.push(tank(i, i * 3, (i % 3) * 2, 6));
  run(slots, units, 2);
  assert.equal(slots.count, ENGINE_SLOTS);
  assert.deepEqual(ids(slots), [1, 2, 3, 4]);
});

test('engine slots: dead and far tanks get no voice', () => {
  const slots = createEngineSlots();
  const units = [{ ...tank(1, 3, 0, 5), hp: 0 }, tank(2, 4000, 0, 5), tank(3, 6, 0, 5)];
  run(slots, units, 1);
  assert.deepEqual(ids(slots), [3]);
});

test('engine slots: a tank that starts driving rises in pitch and settles; stopping brings it back to idle', () => {
  const slots = createEngineSlots();
  const u = tank(1, 5, 0, 0, 'heavy');
  run(slots, [u], 2);
  const s = slots.slots.find((x) => x.id === 1);
  assert.ok(s.idle > 0.95 && s.drive < 0.05);
  const idleRate = s.rateDrive;
  const rates = [];
  for (let i = 0; i < 120; i++) { u.speed = Math.min(6, u.speed + 0.2); run(slots, [u], 0.05); rates.push(s.rateDrive); }
  const peak = Math.max(...rates);
  assert.ok(peak > idleRate + 0.2, `rose ${idleRate} -> ${peak}`);
  assert.ok(s.drive > 0.9 && s.idle < 0.1);
  run(slots, [u], 3);
  const settled = s.rateDrive;
  assert.ok(Math.abs(settled - 1.3) < 0.05, `settled at ${settled}`);
  for (let i = 0; i < 60; i++) { u.speed = Math.max(0, u.speed - 0.2); run(slots, [u], 0.05); }
  run(slots, [u], 3);
  assert.ok(s.idle > 0.95 && s.drive < 0.05, 'idle again');
});

test('engine slots: a voice is faded out before it goes to another tank, and nobody jumps in level', () => {
  const slots = createEngineSlots();
  const units = [1, 2, 3, 4].map((i) => tank(i, i * 2, 0, 5));
  run(slots, units, 2);
  assert.equal(slots.count, 4);
  const before = new Map(slots.slots.map((s) => [s.id, s.level]));
  // tank 5 appears nearer than tank 4 (the farthest): 4 must fade out before 5 sounds
  units.push(tank(5, 1, 0, 5));
  const p = view(0, 0, 80);
  let worst = 0, last = new Map(slots.slots.map((s) => [s.id, s.level]));
  let fiveStarted = -1, fourGone = -1;
  for (let i = 0; i < 100; i++) {
    slots.update(units, 0, 0, 80, 0.05, p, true);
    assert.ok(slots.count <= 4, 'never more than four voices');
    for (const s of slots.slots) {
      if (s.id !== null && last.has(s.id)) worst = Math.max(worst, Math.abs(s.level - last.get(s.id)));
    }
    last = new Map(slots.slots.filter((s) => s.id !== null).map((s) => [s.id, s.level]));
    if (fourGone < 0 && !ids(slots).includes(4)) fourGone = i;
    if (fiveStarted < 0 && ids(slots).includes(5)) fiveStarted = i;
  }
  assert.deepEqual(ids(slots), [1, 2, 3, 5]);
  assert.ok(fourGone >= 0 && fiveStarted >= fourGone, 'voice freed first, then given to tank 5');
  assert.ok(worst < 0.2, `largest level step ${worst}`);
  assert.ok([...before.values()].every((v) => v > 0.1));
  assert.ok(slots.slots.find((s) => s.id === 5).level > 0.1, 'and 5 faded in');
});

test('engine slots: a tank keeps its voice against one a little nearer (no flip-flop)', () => {
  const slots = createEngineSlots(1);
  const units = [tank(1, 10, 0, 5), tank(2, 9.5, 0, 5)];
  run(slots, [units[0]], 1);
  run(slots, units, 2);
  assert.deepEqual(ids(slots), [1]);
  units[1].x = 3; // clearly nearer
  run(slots, units, 3);
  assert.deepEqual(ids(slots), [2]);
});

test('engine slots: off (no match) fades every voice out and frees it; serial changes with each new tank', () => {
  const slots = createEngineSlots();
  run(slots, [tank(1, 3, 0, 5), tank(2, 6, 0, 0, 'heavy')], 1);
  const serials = slots.slots.filter((s) => s.id !== null).map((s) => s.serial);
  assert.equal(new Set(serials).size, 2);
  assert.equal(slots.slots.find((s) => s.id === 2).kind, 'heavy');
  run(slots, [tank(1, 3, 0, 5)], 3, { on: false });
  assert.equal(slots.count, 0);
  assert.deepEqual(ids(slots), []);
});

test('engine slots: far outside the view the engines are silent, in the view they are not', () => {
  const slots = createEngineSlots();
  run(slots, [tank(1, 0, 0, 5), tank(2, 700, 0, 5)], 2, { w: 80 });
  assert.deepEqual(ids(slots), [1]);
  assert.ok(slots.slots.find((s) => s.id === 1).level > 0.9);
});

test('voice budget: reserving voices for the engines leaves the one-shots the rest, and a blast never takes an engine slot', async () => {
  const { createVoices } = await import('../src/audio/mix.js');
  const v = createVoices(16);
  v.reserve(4);
  assert.equal(v.capacity, 12);
  let started = 0;
  for (let i = 0; i < 40; i++) if (v.start(`s${i}`, 0.5 + i * 0.001, 1, 10, { i })) started++;
  assert.equal(started, 40); // louder sounds keep replacing the quietest ones
  assert.equal(v.count(2), 12, 'never more than 16 - 4 playing at once');
  v.reserve(0);
  assert.equal(v.capacity, 16);
  v.reserve(99);
  assert.equal(v.capacity, 1);
});

test('engine slots: `moving` is true while a voice changes and false once everything has settled (the page can stop its timer)', () => {
  const slots = createEngineSlots();
  const u = tank(1, 5, 0, 6);
  run(slots, [u], 0.1);
  assert.equal(slots.moving, true);
  run(slots, [u], 8);
  assert.equal(slots.moving, false);
  u.speed = 0;
  run(slots, [u], 0.1);
  assert.equal(slots.moving, true);
  run(slots, [u], 8);
  assert.equal(slots.moving, false);
  run(slots, [], 0.2, { on: false });
  assert.equal(slots.moving, true);
  run(slots, [], 8, { on: false });
  assert.equal(slots.moving, false);
  assert.equal(slots.count, 0);
});
