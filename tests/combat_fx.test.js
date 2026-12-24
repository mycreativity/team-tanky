import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createFx, emitShot, emitBlast, startPlume, stepFx, fxActive, fxAlpha, poolAlive, clearFx, tracerAt,
  createCraterLedger, plumeStrength, LANES, PLUME, PLUME_MAX, K, WIND, FLASH_JITTER, spawn,
  BLASTS, COLUMN, COLUMN_MAX, GAS_FLOOR, SOLID_FROM, KINDS, SPEC,
  craterAfter, CRATER_LOOKAHEAD, FX_PRESET, THIN_VIEW, viewThin, setThin, pointCaps, pointDraw,
} from '../src/render/combat_fx.js';
import { mulberry32 } from '../src/sim/rng.js';

const countOf = (type, kind) => BLASTS[type].filter((p) => p[0] === kind).reduce((n, p) => n + p[1], 0);
const kindCount = (pool, k) => { let n = 0; for (let i = 0; i < pool.max; i++) if (pool.kind[i] === k) n++; return n; };
const laneCount = (pool, name) => {
  const l = pool.lanes[name];
  let n = 0;
  for (let i = l.start; i < l.start + l.size; i++) if (pool.kind[i] >= 0) n++;
  return n;
};

test('pools have a fixed size per lane and start empty', () => {
  const fx = createFx();
  for (const [pool, lanes] of [[fx.glow, LANES.glow], [fx.matte, LANES.matte]]) {
    assert.equal(pool.max, lanes.reduce((n, [, s]) => n + s, 0));
    assert.equal(poolAlive(pool), 0);
  }
  assert.equal(fxActive(fx), false);
});

test('a shot makes a flash along the gun and a smoke puff, both gone within two seconds', () => {
  const fx = createFx(), rand = mulberry32(1);
  emitShot(fx, 10, 2, 20, 1, 0, false, 0, rand);
  assert.equal(laneCount(fx.glow, 'flash'), 3);
  assert.equal(laneCount(fx.matte, 'muzzle'), 3);
  // The flash lies ahead of the muzzle along +x, each disc at most FLASH_JITTER.side off the line.
  const l = fx.glow.lanes.flash;
  for (let i = l.start; i < l.start + 3; i++) { assert.ok(fx.glow.x[i] > 10); assert.ok(Math.abs(fx.glow.z[i] - 20) <= FLASH_JITTER.side + 1e-6); }
  // Overlapping discs (one tapered flash, not a row of beads): each next disc starts inside the one before.
  for (let i = l.start + 1; i < l.start + 3; i++) {
    const gap = Math.hypot(fx.glow.x[i] - fx.glow.x[i - 1], fx.glow.z[i] - fx.glow.z[i - 1]);
    assert.ok(gap < (fx.glow.size[i] + fx.glow.size[i - 1]) / 2, `discs ${i - 1} and ${i} overlap`);
  }
  stepFx(fx, 0.15, rand);
  assert.equal(laneCount(fx.glow, 'flash'), 0, 'the flash is short');
  for (let t = 0; t < 2; t += 0.1) stepFx(fx, 0.1, rand);
  assert.equal(fxActive(fx), false);
});

test('dirt falls back to the ground and is gone there, without bouncing', () => {
  const fx = createFx(), rand = mulberry32(2);
  emitBlast(fx, 'ground', 0, 5.2, 0, 5, rand);
  const pool = fx.matte, l = pool.lanes.debris;
  const dirt = [];
  for (let i = l.start; i < l.start + l.size; i++) if (pool.kind[i] === K.dirt) dirt.push(i);
  assert.equal(dirt.length, countOf('ground', 'dirt'));
  let wentUp = false;
  for (let s = 0; s < 40; s++) {
    stepFx(fx, 1 / 30, rand);
    for (const i of dirt) {
      if (pool.kind[i] !== K.dirt) continue;
      if (pool.y[i] > 9) wentUp = true; // a clod reads at the normal zoom: thrown metres high
      assert.ok(pool.y[i] >= 5 - 0.5, 'never far below the ground');
      assert.ok(pool.vy[i] < 13, 'never thrown back up (no bounce)');
    }
  }
  assert.ok(wentUp, 'thrown up');
  for (let s = 0; s < 90; s++) stepFx(fx, 1 / 30, rand);
  for (const i of dirt) assert.notEqual(pool.kind[i], K.dirt, 'landed and gone');
});

test('a full lane reuses its own oldest slots and never takes another lane', () => {
  const fx = createFx(), rand = mulberry32(3);
  const [, plumeSize] = LANES.matte.find(([n]) => n === 'plume');
  for (let k = 0; k < plumeSize + 50; k++) spawn(fx, 'plume', 0, 0, 0, 0, 1, 0, 0, rand);
  assert.equal(laneCount(fx.matte, 'plume'), plumeSize);
  emitBlast(fx, 'tank', 0, 1, 0, 0, rand);
  assert.equal(laneCount(fx.matte, 'smoke'), countOf('tank', 'smoke'), 'explosion smoke has its own room');
  assert.equal(laneCount(fx.matte, 'plume'), plumeSize, 'the plumes keep theirs');
});

test('a burnt-out spot smokes thinner and thinner and stops after PLUME.life', () => {
  const fx = createFx(), rand = mulberry32(4);
  startPlume(fx, 50, 3, 60, 0);
  assert.equal(plumeStrength(0), 1);
  assert.ok(plumeStrength(PLUME.life / 2) < 0.5);
  assert.equal(plumeStrength(PLUME.life), 0);
  const counts = [];
  for (let s = 0; s < 30 * (PLUME.life + 8); s++) {
    stepFx(fx, 1 / 30, rand);
    if (s % (30 * 5) === 0) counts.push(laneCount(fx.matte, 'plume'));
  }
  assert.ok(counts[1] > counts[counts.length - 3], `thins out: ${counts}`);
  assert.equal(fx.plumes.live[0], 0);
  assert.equal(fxActive(fx), false, 'then the spot is cold and the page may sleep');
});

test('plume smoke rises and drifts with the wind', () => {
  const fx = createFx(), rand = mulberry32(5);
  const e = startPlume(fx, 40, 0, 60, 0);
  const ex = fx.plumes.x[e], ez = fx.plumes.z[e];
  for (let s = 0; s < 90; s++) stepFx(fx, 1 / 30, rand);
  const pool = fx.matte, l = pool.lanes.plume;
  let n = 0, x = 0, y = 0, z = 0;
  for (let i = l.start; i < l.start + l.size; i++) if (pool.kind[i] === K.plume) { n++; x += pool.x[i]; y += pool.y[i]; z += pool.z[i]; }
  assert.ok(n > 0 && y / n > PLUME.height + 0.5, 'risen above where it starts');
  // Drifted downwind, along WIND (the puffs' own sideways push averages out): over 3 s a puff
  // of mean age about 1.5 s has drifted about a third of a metre per 0.7 m/s of wind.
  const dx = x / n - ex, dz = z / n - ez;
  assert.ok(dx * Math.sign(WIND.x) > 0.15, `drifted along x: ${dx.toFixed(3)}`);
  assert.ok(dz * Math.sign(WIND.z) > 0.07, `drifted along z: ${dz.toFixed(3)}`);
  assert.ok(Math.abs(dz / dx - WIND.z / WIND.x) < 0.25, `in the wind's direction: ${(dz / dx).toFixed(2)}`);
});

test('at most PLUME_MAX spots smoke, and units dying together never fill the plume lane', () => {
  const fx = createFx(), rand = mulberry32(9);
  for (let k = 0; k < PLUME_MAX + 3; k++) startPlume(fx, k * 10, 0, 0, 0);
  assert.equal(fx.plumes.live.reduce((a, b) => a + b, 0), PLUME_MAX);
  // PLUME_MAX fresh plumes at once, then the busiest moment (the lane's fullest) over their life.
  const [, size] = LANES.matte.find(([name]) => name === 'plume');
  let most = 0;
  for (let s = 0; s < 30 * 12; s++) { stepFx(fx, 1 / 30, rand); most = Math.max(most, laneCount(fx.matte, 'plume')); }
  assert.ok(most < size, `the lane never full: at most ${most} of ${size}`);
});

test('opacity fades in and out and is 0 for a free slot', () => {
  const fx = createFx(), rand = mulberry32(6);
  const i = spawn(fx, 'smoke', 0, 0, 0, 0, 0, 0, 0, rand);
  assert.ok(fxAlpha(fx.matte, i) < 0.05);
  stepFx(fx, 0.2, rand);
  const mid = fxAlpha(fx.matte, i);
  assert.ok(mid > 0.3);
  stepFx(fx, 1.8, rand);
  assert.ok(fxAlpha(fx.matte, i) < mid);
  assert.equal(fxAlpha(fx.matte, fx.matte.max - 1), 0);
});

test('water: drops thrown up from the surface, no fire', () => {
  const fx = createFx(), rand = mulberry32(7);
  emitBlast(fx, 'water', 0, 0, 0, 0, rand);
  assert.equal(poolAlive(fx.glow), 0);
  assert.equal(laneCount(fx.matte, 'water'), BLASTS.water.reduce((n, p) => n + p[1], 0));
  // A white column: the spout goes up several metres, narrow (thrown up far more than out).
  let top = 0, wide = 0;
  for (let s = 0; s < 30; s++) {
    stepFx(fx, 1 / 30, rand);
    const pool = fx.matte;
    for (let i = 0; i < pool.max; i++) if (pool.kind[i] === K.spout) { top = Math.max(top, pool.y[i]); wide = Math.max(wide, Math.hypot(pool.x[i], pool.z[i])); }
  }
  assert.ok(top > 5, `a column several metres high: ${top.toFixed(1)} m`);
  assert.ok(wide < top / 2, `narrow: ${wide.toFixed(1)} m out at ${top.toFixed(1)} m up`);
});

test('clearFx empties everything', () => {
  const fx = createFx(), rand = mulberry32(8);
  emitBlast(fx, 'destroyed', 0, 1, 0, 0, rand);
  startPlume(fx, 0, 0, 0);
  assert.ok(fxActive(fx));
  clearFx(fx);
  assert.equal(fxActive(fx), false);
});

test('a shell is drawn along its line, with a trail that never reaches behind the muzzle', () => {
  const shell = { from: { x: 0, y: 2, z: 0 }, to: { x: 50, y: 1.3, z: 0 }, t0: 10, flight: 0.5 };
  const out = {};
  assert.equal(tracerAt(shell, 9.98, 6, out), true, 'before t0: at the muzzle');
  assert.equal(out.hx, 0);
  assert.equal(out.tx, 0);
  assert.equal(tracerAt(shell, 10.05, 6, out), true);
  assert.ok(Math.abs(out.hx - 5) < 1e-9);
  assert.ok(Math.abs(out.tx - 0) < 1e-9, 'trail clipped at the muzzle');
  assert.equal(tracerAt(shell, 10.25, 6, out), true);
  assert.ok(Math.abs(out.hx - 25) < 1e-9);
  assert.ok(Math.abs(out.hx - out.tx - 6) < 0.01);
  assert.equal(tracerAt(shell, 10.5, 6, out), false, 'landed');
});

test('the crater ledger stamps each crater once, whatever the order of events and snapshot', () => {
  // A client joining late: two crater events (the 9th and 10th) before its first snapshot of 8.
  const all = Array.from({ length: 10 }, (_, k) => ({ x: 500 + k * 3.25, z: -20 + k * 1.5 }));
  const ledger = createCraterLedger();
  const stamped = [];
  const stamp = (c) => { if (ledger.add(c.x, c.z)) stamped.push(c); };
  stamp(all[8]); stamp(all[9]); // events
  for (const c of all.slice(0, 8)) stamp(c); // the snapshot
  for (const c of all) stamp(c); // a later full snapshot: nothing twice
  assert.equal(stamped.length, 10);
  assert.deepEqual(new Set(stamped), new Set(all));
  ledger.clear();
  assert.equal(ledger.add(all[0].x, all[0].z), true, 'cleared for a new match');
  assert.equal(ledger.add(all[0].x + 0.01, all[0].z), false, 'the same crater within 1/32 m');
});

test('a hit, a kill and a miss on land make blasts of their own size: the kill clearly the biggest', () => {
  const sizeOf = (type) => {
    const fx = createFx(), rand = mulberry32(21);
    emitBlast(fx, type, 0, 1.3, 0, 0, rand);
    let fire = 0, n = 0;
    const g = fx.matte;
    for (let i = 0; i < g.max; i++) if (g.kind[i] === K.fire) { fire += g.size[i]; n++; }
    return { fire: n ? fire / n : 0, n, debris: kindCount(fx.matte, K.metal) + kindCount(fx.matte, K.dirt) };
  };
  const hit = sizeOf('tank'), kill = sizeOf('destroyed'), miss = sizeOf('ground');
  // At the normal zoom (about 6.5 px a metre on a phone) a fireball reads as tens of pixels.
  assert.ok(hit.fire >= 2.5, `a hit's fireball puffs are metres wide: ${hit.fire.toFixed(2)}`);
  assert.ok(kill.fire > 1.3 * hit.fire && kill.n > 2 * hit.n, 'a kill: a bigger fireball');
  assert.ok(kill.debris > hit.debris, 'a kill throws more debris');
  // A miss on land: more earth than fire.
  assert.ok(countOf('ground', 'fire') < countOf('tank', 'fire'));
  assert.ok(countOf('ground', 'earth') + countOf('ground', 'dirt') > 30);
});

test('an explosion\'s smoke rises as a column that drifts and lingers; a kill\'s rises longer', () => {
  const measure = (type, seconds) => {
    const fx = createFx(), rand = mulberry32(22);
    emitBlast(fx, type, 0, 1.3, 0, 0, rand);
    const kind = K[COLUMN[type].kind];
    let top = 0, x = 0, n = 0;
    for (let s = 0; s < seconds * 30; s++) stepFx(fx, 1 / 30, rand);
    const pool = fx.matte;
    for (let i = 0; i < pool.max; i++) if (pool.kind[i] === kind) { top = Math.max(top, pool.y[i]); x += pool.x[i]; n++; }
    return { top, n, x: n ? x / n : 0, live: fxActive(fx) };
  };
  const hit = measure('tank', 3), kill = measure('destroyed', 3);
  assert.ok(hit.top > 7, `a hit's column rises: ${hit.top.toFixed(1)} m after 3 s`);
  assert.ok(hit.x * Math.sign(WIND.x) > 1, `and drifts downwind: ${hit.x.toFixed(1)} m`);
  assert.ok(kill.n > 1.5 * hit.n, `a kill's column is thicker: ${kill.n} puffs vs ${hit.n}`);
  assert.ok(measure('tank', 5).n > 0, 'a hit still smokes after 5 s');
  assert.ok(measure('destroyed', 7.5).n > 0, 'a kill still smokes after 7.5 s');
  assert.equal(measure('tank', 9).live, false, 'then it is gone (the page may sleep)');
});

test('gas never sinks below the ground it was born over', () => {
  const fx = createFx(), rand = mulberry32(23);
  emitBlast(fx, 'destroyed', 0, 11.6, 0, 10, rand);
  for (let s = 0; s < 120; s++) {
    stepFx(fx, 1 / 30, rand);
    for (const pool of [fx.glow, fx.matte]) {
      for (let i = 0; i < pool.max; i++) {
        const k = pool.kind[i];
        if (k < 0 || SPEC[KINDS[k]].falls) continue;
        assert.ok(pool.y[i] >= 10 + GAS_FLOOR * pool.size[i] - 1e-3 || k === K.glare || k === K.core || k === K.fire, `${KINDS[k]} above the ground`);
      }
    }
  }
});

test('a long fight never fills a lane: about five impacts a second for a minute, kills among them', () => {
  for (const scale of [1, 0.6]) {
    const fx = createFx({ scale }), rand = mulberry32(24);
    const full = {};
    let t = 0;
    for (let s = 0; s < 60 * 30; s++) {
      // Five impacts a second: half hits, half misses on land; a kill every eight seconds; a
      // splash now and then; every shot's muzzle flash.
      if (s % 6 === 0) {
        const r = rand();
        const type = r < 0.45 ? 'tank' : r < 0.95 ? 'ground' : 'water';
        emitBlast(fx, type, rand() * 80, 1, rand() * 80, 0, rand, type === 'ground' ? 1.2 : 1);
        emitShot(fx, rand() * 80, 2, rand() * 80, 1, 0, rand() < 0.4, 0, rand);
      }
      if (s % (8 * 30) === 0) { emitBlast(fx, 'destroyed', 40, 1.6, 40, 0, rand); startPlume(fx, 40, 0, 40); }
      stepFx(fx, 1 / 30, rand);
      t += 1 / 30;
      for (const pool of [fx.glow, fx.matte]) {
        for (const [name, lane] of Object.entries(pool.lanes)) {
          const n = laneCount(pool, name);
          full[name] = Math.max(full[name] ?? 0, n / lane.size);
        }
      }
    }
    for (const [name, share] of Object.entries(full)) assert.ok(share < 1, `scale ${scale}: lane ${name} never full (at most ${(share * 100).toFixed(0)} %)`);
  }
});

test('a cheaper preset: smaller pools and fewer particles per blast, of the same size', () => {
  const big = createFx(), small = createFx({ scale: 0.5 });
  assert.ok(small.matte.max < 0.6 * big.matte.max);
  const rand = mulberry32(25);
  emitBlast(big, 'ground', 0, 0, 0, 0, rand);
  emitBlast(small, 'ground', 0, 0, 0, 0, rand);
  assert.ok(kindCount(small.matte, K.dirt) <= Math.ceil(kindCount(big.matte, K.dirt) / 2));
  assert.equal(kindCount(small.glow, K.core), kindCount(big.glow, K.core), 'the fireball itself stays');
});

test('soft kinds before SOLID_FROM, firm lumps after; columns are capped', () => {
  assert.deepEqual(KINDS.slice(SOLID_FROM), ['dirt', 'metal', 'drop', 'spark']);
  const fx = createFx(), rand = mulberry32(26);
  for (let k = 0; k < COLUMN_MAX + 5; k++) emitBlast(fx, 'tank', k, 1, 0, 0, rand);
  assert.equal(fx.columns.live.reduce((a, b) => a + b, 0), COLUMN_MAX);
});

test('craterAfter: the radius of the crater event at the miss, within the look-ahead, else the fallback', () => {
  const miss = { type: 'miss', x: 10.125, y: 1, z: -4.5, water: false };
  const crater = (x, z, r) => ({ type: 'crater', x, z, r });
  const shot = { type: 'shot', x: 0, y: 1, z: 0 };
  assert.equal(craterAfter([miss, crater(10.125, -4.5, 1.9)], 0, 1.6), 1.9, 'right after it');
  assert.equal(craterAfter([shot, miss, shot, crater(3, 3, 1.3), crater(10.125, -4.5, 1.3)], 1, 1.6), 1.3, 'the one at its place, past others');
  const far = [miss, ...Array(CRATER_LOOKAHEAD).fill(shot), crater(10.125, -4.5, 1.9)];
  assert.equal(craterAfter(far, 0, 1.6), 1.6, 'beyond the look-ahead: the fallback');
  assert.equal(craterAfter([crater(10.125, -4.5, 1.9), miss], 1, 1.6), 1.6, 'a crater before the miss is not its own');
  assert.equal(craterAfter([miss, crater(10.126, -4.5, 1.9)], 0, 1.6), 1.6, 'another place: the fallback');
});

test('phone presets: a point is capped on screen and faded by (cap / width)^2; high keeps the GPU limit only', () => {
  const high = pointCaps(FX_PRESET.high, 900, 511);
  assert.equal(high.maxPx, 511);
  assert.equal(high.fadePx, Infinity);
  assert.deepEqual(pointDraw(800, high.maxPx, high.fadePx), [511, 1], 'high: shrunk by the GPU as before, never faded');
  const med = pointCaps(FX_PRESET.medium, 780, 511);
  assert.equal(med.maxPx, FX_PRESET.medium.cap * 780);
  assert.deepEqual(pointDraw(med.maxPx / 2, med.maxPx, med.fadePx), [med.maxPx / 2, 1], 'small points untouched');
  const [w, fade] = pointDraw(med.maxPx * 3, med.maxPx, med.fadePx);
  assert.equal(w, med.maxPx);
  assert.ok(Math.abs(fade - 1 / 9) < 1e-9, 'three times too wide: drawn at the cap, a ninth as opaque');
  assert.equal(pointCaps(FX_PRESET.low, 2000, 64).maxPx, 64, 'never past what the GPU can draw');
  assert.equal(pointDraw(0.2, 100, 100)[0], 1.5, 'at least 1.5 px');
  const out = { maxPx: 0, fadePx: 0 };
  assert.equal(pointCaps(FX_PRESET.low, 585, 511, out), out, 'written into out (nothing allocated per frame)');
});

test('view thinning: phones thin closer views down to their floor; high and unknown views never', () => {
  assert.equal(viewThin(30, FX_PRESET.high.thinFloor), 1);
  assert.equal(viewThin(0, FX_PRESET.medium.thinFloor), 1, 'no view width known');
  assert.equal(viewThin(THIN_VIEW * 2, FX_PRESET.medium.thinFloor), 1);
  assert.equal(viewThin(THIN_VIEW / 2, 0.4), 0.5);
  assert.equal(viewThin(30, FX_PRESET.medium.thinFloor), FX_PRESET.medium.thinFloor);
  assert.ok(FX_PRESET.medium.scale < 1 && FX_PRESET.low.scale < FX_PRESET.medium.scale && FX_PRESET.high.scale === 1);
});

test('a thinned blast: fewer and smaller soft puffs, the fire too; bits keep their size, core and glare their count', () => {
  const full = createFx(), thin = createFx();
  setThin(thin, 0.5);
  emitBlast(full, 'destroyed', 0, 1.6, 0, 0, mulberry32(31));
  emitBlast(thin, 'destroyed', 0, 1.6, 0, 0, mulberry32(31));
  const sizes = (pool, k) => { const s = []; for (let i = 0; i < pool.max; i++) if (pool.kind[i] === k) s.push(pool.size[i]); return s; };
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const k of [K.fire, K.smoke, K.dust, K.metal]) {
    assert.ok(kindCount(thin.matte, k) <= Math.ceil(kindCount(full.matte, k) / 2), `${KINDS[k]}: half as many`);
  }
  assert.ok(mean(sizes(thin.matte, K.fire)) < 0.85 * mean(sizes(full.matte, K.fire)), 'smaller fire puffs');
  assert.ok(mean(sizes(thin.matte, K.metal)) > 0.6 * mean(sizes(full.matte, K.metal)), 'bits keep their size');
  assert.equal(kindCount(thin.glow, K.core), kindCount(full.glow, K.core));
  assert.equal(kindCount(thin.glow, K.glare), kindCount(full.glow, K.glare));
  // The column and a plume are fed thinner too.
  startPlume(full, 0, 0, 0); startPlume(thin, 0, 0, 0);
  const r1 = mulberry32(32), r2 = mulberry32(32);
  for (let s = 0; s < 60; s++) { stepFx(full, 1 / 30, r1); stepFx(thin, 1 / 30, r2); }
  assert.ok(kindCount(thin.matte, K.smoke) < 0.7 * kindCount(full.matte, K.smoke), 'thinner column');
  assert.ok(kindCount(thin.matte, K.plume) < 0.7 * kindCount(full.matte, K.plume), 'thinner plume');
  setThin(thin, 1);
  assert.equal(thin.thin, 1);
  assert.equal(thin.thinSize, 1);
});

test('damage smoke: none above half hp, wisps below, thick below a quarter; bounded by its lane', async () => {
  const { smokeLevel, emitDamageSmoke, FIRE_MAX, flameStrength } = await import('../src/render/combat_fx.js');
  const lim = { wisp: 0.5, thick: 0.25 };
  assert.deepEqual([100, 51, 49, 26, 24, 1, 0].map((hp) => smokeLevel(hp, 100, lim)), [0, 0, 1, 1, 2, 2, 0]);
  const fx = createFx(), rand = mulberry32(11);
  for (let s = 0; s < 30 * 30; s++) for (let k = 0; k < 20; k++) emitDamageSmoke(fx, 2, k, 0, 0, 0, 1 / 30, rand);
  const [, size] = LANES.matte.find(([n]) => n === 'damage');
  assert.ok(laneCount(fx.matte, 'damage') <= size);
  assert.ok(laneCount(fx.matte, 'damage') > 0);
  const quiet = createFx();
  emitDamageSmoke(quiet, 0, 0, 0, 0, 0, 1, rand);
  assert.equal(poolAlive(quiet.matte), 0);
  assert.equal(flameStrength(0), 1); assert.equal(flameStrength(PLUME.burn), 0);
  void FIRE_MAX;
});

test('at most FIRE_MAX spots burn; the oldest goes to smoulder, and every one smoulders until PLUME.life', async () => {
  const { FIRE_MAX } = await import('../src/render/combat_fx.js');
  const fx = createFx(), rand = mulberry32(12);
  for (let k = 0; k < FIRE_MAX + 2; k++) { startPlume(fx, k * 10, 0, 0, 0); stepFx(fx, 0.5, rand); }
  let burning = 0;
  for (let k = 0; k < PLUME_MAX; k++) if (fx.plumes.live[k] && fx.plumes.age[k] < PLUME.burn) burning++;
  assert.equal(burning, FIRE_MAX);
  for (let s = 0; s < 30 * (PLUME.burn + PLUME.fade + 5); s++) stepFx(fx, 1 / 30, rand);
  assert.ok(fx.plumes.live[0], 'smouldering');
  assert.equal(laneCount(fx.matte, 'flame'), 0, 'no flames left');
  assert.ok(laneCount(fx.matte, 'plume') > 0, 'light smoke');
});

test('a machine gun shot is three tracers 0.06 s apart; a cannon shot one', async () => {
  const { burstOffsets } = await import('../src/render/combat_fx.js');
  const o = burstOffsets(true);
  assert.equal(o.length, 3);
  assert.ok(Math.abs(o[1] - o[0] - 0.06) < 1e-9 && Math.abs(o[2] - o[1] - 0.06) < 1e-9);
  assert.deepEqual(burstOffsets(false), [0]);
});

test('an mg shell stays in the burst tail until its last tracer lands, then goes', async () => {
  const { trackBursts, MG_BURST, BURST_TAIL_MAX } = await import('../src/render/combat_fx.js');
  const sh = { id: 1, t0: 10, flight: 0.18, from: { x: 0, y: 1, z: 0 }, to: { x: 25, y: 1, z: 0 } };
  const tail = new Map();
  trackBursts(tail, [sh], 10.05, () => true);
  assert.equal(tail.size, 1);
  trackBursts(tail, [], 10.18 + 0.1, () => true); // the sim dropped it; tracer 3 still flies
  assert.equal(tail.size, 1);
  const last = MG_BURST[2];
  const near = 10.18 + last - 0.01; // tracer 3 is drawn at now - last
  trackBursts(tail, [], near, () => true);
  assert.equal(tail.size, 1);
  assert.ok(tracerAt(sh, near - last, 1, {}), 'tracer 3 is in the air');
  trackBursts(tail, [], 10.18 + last + 0.001, () => true);
  assert.equal(tail.size, 0);
  assert.ok(!tracerAt(sh, 10.18 + last + 0.001 - last, 1, {}), 'and has landed');
  trackBursts(tail, [sh], 10.1, () => true);
  trackBursts(tail, null, 10.1, () => true); // a result is set: no shells, the tail goes
  assert.equal(tail.size, 0);
  const synth = { ...sh, synth: true, t0: 9.9 };
  trackBursts(tail, [], 10, () => true); tail.set(1, synth);
  trackBursts(tail, [sh], 10.1, () => true);
  assert.equal(tail.get(1), sh, 'the real shell replaces the synthesised one');
  const many = Array.from({ length: BURST_TAIL_MAX + 10 }, (_, i) => ({ ...sh, id: i + 5 }));
  trackBursts(tail, many, 10, () => true);
  assert.equal(tail.size, BURST_TAIL_MAX);
});

test('backblast (story 01): a Scorpion launch throws dust behind the muzzle, back along the shot, fewer on a phone preset', async () => {
  const { createFx, emitBackblast, BACKBLAST, FX_PRESET, setThin, viewThin } = await import('../src/render/combat_fx.js');
  const fx = createFx();
  let r = 0;
  const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const n = emitBackblast(fx, 10, 20, 1, 0, 0, rand);
  assert.equal(n, BACKBLAST.count);
  let found = 0;
  const pool = fx.matte;
  for (let i = 0; i < pool.x.length; i++) {
    if (pool.kind[i] !== -1) {
      found++;
      assert.ok(pool.x[i] < 10 - BACKBLAST.behind + 0.6, 'behind the muzzle');
      assert.ok(pool.vx[i] < 0, 'thrown back, against the shot');
    }
  }
  assert.equal(found, n);
  const low = Object.values(FX_PRESET).reduce((a, p) => (p.scale < a.scale ? p : a));
  const phone = createFx({ scale: low.scale });
  setThin(phone, viewThin(40, low.thinFloor));
  assert.ok(emitBackblast(phone, 0, 0, 0, 1, 0, rand) < n, 'fewer puffs on the phone preset, zoomed in');
});

// ---- Issue #143: the Beetle's mortar rounds do not look like rockets
const lanePuffs = (fx, pool, lane) => laneCount(fx[pool], lane);
const rocketShell = { id: 1, from: { x: 0, y: 2, z: 0 }, to: { x: 60, y: 0, z: 0 }, t0: 0, flight: 2, arc: 36 };
const lobShell = { ...rocketShell, id: 2, lob: true };

test('#143 rocketTrail: a lob shell sheds no trail and no exhaust flame; a rocket still does', async () => {
  const { emitRocketTrail } = await import('../src/render/combat_fx.js');
  const rand = mulberry32(3), head = {}, prev = {};
  tracerAt(rocketShell, 1, 1, head); tracerAt(rocketShell, 0.98, 1, prev);
  const lob = createFx();
  assert.equal(emitRocketTrail(lob, lobShell, head, prev, 4, 0, rand), 0);
  assert.equal(lanePuffs(lob, 'matte', 'trail') + lanePuffs(lob, 'glow', 'flash'), 0, 'no trail or flash particles for a lob shell');
  const rocket = createFx();
  assert.ok(emitRocketTrail(rocket, rocketShell, head, prev, 4, 0, rand) > 0);
  assert.equal(lanePuffs(rocket, 'matte', 'trail'), 4);
  assert.equal(lanePuffs(rocket, 'glow', 'flash'), 1);
  const flat = createFx(), straight = { ...rocketShell, arc: 0 };
  assert.equal(emitRocketTrail(flat, straight, head, prev, 4, 0, rand), 0, 'no arc, no mark: nothing');
  assert.ok(emitRocketTrail(flat, straight, head, prev, 4, 0, rand, true) > 0, '#341: a Viper missile at arc 0 still has its trail');
});

const shotEvent = (id, extra = {}) => ({ type: 'shot', id, shell: 9, x: 10, y: 3, z: 20, to: { x: 50, y: 0, z: 20 }, flight: 2, arc: 0, ...extra });
const flat = () => 0;

test('#143 a Beetle shot: a small flame up along the tube and a grey puff, no backblast and no cannon smoke', async () => {
  const { emitShotEvent, MORTAR_SHOT } = await import('../src/render/combat_fx.js');
  const fx = createFx(), rand = mulberry32(4);
  emitShotEvent(fx, shotEvent(5, { lob: true, arc: 24 }), 'mortar', null, flat, rand);
  assert.equal(lanePuffs(fx, 'matte', 'dust'), 0, 'no backblast');
  assert.equal(lanePuffs(fx, 'matte', 'muzzle'), 0, 'no cannon smoke pushed forward');
  assert.equal(lanePuffs(fx, 'matte', 'puff'), MORTAR_SHOT.puffs);
  const l = fx.glow.lanes.flash, g = fx.glow;
  const n = lanePuffs(fx, 'glow', 'flash');
  assert.ok(n > 0, 'a flame');
  // Up along the tube (the shell's launch direction), and smaller than a cannon's flash.
  const cannon = createFx();
  emitShot(cannon, 10, 3, 20, 1, 0, false, 0, mulberry32(4));
  for (let i = l.start; i < l.start + n; i++) {
    assert.ok(g.y[i] > 3, 'above the mouth');
    assert.ok(g.vy[i] > Math.abs(g.vx[i]), 'pointing up more than along');
    assert.ok(g.size[i] < cannon.glow.size[l.start], 'smaller than a cannon flash');
  }
  // The puff rises and hangs one to two seconds.
  const p = fx.matte, pl = p.lanes.puff;
  for (let i = pl.start; i < pl.start + MORTAR_SHOT.puffs; i++) { assert.ok(p.vy[i] > 0); assert.ok(p.life[i] >= 1.2 && p.life[i] <= 2.0, `life ${p.life[i]}`); }
});

test('#143 a Scorpion launch still throws its backblast; a lob shell lands in an earth burst without fire', async () => {
  const { emitShotEvent } = await import('../src/render/combat_fx.js');
  const fx = createFx();
  emitShotEvent(fx, shotEvent(6, { arc: 24 }), 'artillery', null, flat, mulberry32(5));
  assert.ok(lanePuffs(fx, 'matte', 'dust') > 0);
  assert.equal(countOf('lob', 'fire'), 0, 'no fireball');
  assert.ok(countOf('lob', 'earth') + countOf('lob', 'dirt') > countOf('ground', 'earth') + countOf('ground', 'dirt'), 'more earth than a cannon miss');
  assert.ok(COLUMN.lob, 'a dust column');
  const b = createFx();
  emitBlast(b, 'lob', 0, 0, 0, 0, mulberry32(6));
  assert.equal(laneCount(b.matte, 'fire'), 0);
});

test('#143 the mortar puff is counted by the preset and the view thin (phones get fewer), never none', async () => {
  const { emitMortarShot, MORTAR_SHOT } = await import('../src/render/combat_fx.js');
  const e = shotEvent(5, { lob: true, arc: 24 });
  const full = createFx();
  assert.equal(emitMortarShot(full, e, 0, mulberry32(1)), MORTAR_SHOT.puffs);
  const phone = createFx({ scale: FX_PRESET.low.scale });
  setThin(phone, viewThin(40, FX_PRESET.low.thinFloor));
  const n = emitMortarShot(phone, e, 0, mulberry32(1));
  assert.ok(n >= 1 && n < MORTAR_SHOT.puffs, `${n} puffs on a zoomed-in phone`);
});

// ---- Issue #146: Bison, Jackal (and the Lynx to come) leave a small grey smoke wisp after the flash, the same for all three
const puffSlots = (fx) => { const p = fx.matte, l = p.lanes.puff, out = []; for (let i = l.start; i < l.start + l.size; i++) if (p.kind[i] >= 0) out.push([p.size[i], p.life[i], p.vx[i], p.vy[i], p.vz[i], p.y[i]]); return out; };

test('#146 a Bison and a Jackal shot leave the same lingering smoke wisp; their flash stays', async () => {
  const { emitShotEvent, SHOT_SMOKE } = await import('../src/render/combat_fx.js');
  assert.ok(SHOT_SMOKE.kinds.has('heavy') && SHOT_SMOKE.kinds.has('light') && SHOT_SMOKE.kinds.has('lynx'));
  const bison = createFx(), jackal = createFx();
  emitShotEvent(bison, shotEvent(5), 'heavy', null, flat, mulberry32(9));
  emitShotEvent(jackal, shotEvent(5), 'light', null, flat, mulberry32(9));
  const b = puffSlots(bison), j = puffSlots(jackal);
  assert.equal(b.length, SHOT_SMOKE.puffs);
  // Same size and timing: only the flash (drawn before, its own random draws) may differ, so compare the puffs' own numbers by shape.
  assert.equal(j.length, b.length);
  assert.deepEqual(j, b, 'the same seed gives the very same wisp for a Bison and a Jackal');
  for (const w of [...b, ...j]) {
    assert.ok(w[1] >= 1.2 && w[1] <= 2.0, 'lingers one to two seconds');
    assert.ok(w[3] > 0, 'drifts up');
    assert.ok(w[0] >= SPEC.puff.size[0] * SHOT_SMOKE.size * 0.85 - 1e-9 && w[0] <= SPEC.puff.size[1] * SHOT_SMOKE.size * 1.15 + 1e-9, 'one size for all');
  }
  assert.ok(laneCount(bison.glow, 'flash') > 0 && laneCount(jackal.glow, 'flash') > 0, 'the muzzle flash stays');
});

test('#146 the wisp itself is the same for every tank: one emitter, no per-kind scale', async () => {
  const { emitShotSmoke } = await import('../src/render/combat_fx.js');
  const a = createFx(), c = createFx();
  emitShotSmoke(a, 10, 3, 20, 1, 0, 0, mulberry32(2));
  emitShotSmoke(c, 10, 3, 20, 1, 0, 0, mulberry32(2));
  assert.deepEqual(puffSlots(a), puffSlots(c));
  assert.equal(emitShotSmoke.length, 8, 'no kind or scale argument');
});

test('#146 no wisp for a Hare, a gun turret, a rocket turret or a Scorpion', async () => {
  const { emitShotEvent } = await import('../src/render/combat_fx.js');
  for (const kind of ['buggy', 'gunTurret', 'rocketTurret', 'artillery']) {
    const fx = createFx();
    emitShotEvent(fx, shotEvent(5), kind, null, flat, mulberry32(3));
    assert.equal(laneCount(fx.matte, 'puff'), 0, kind);
  }
});

test('#146 the wisp count respects the preset and the view thin, never none', async () => {
  const { emitShotSmoke, SHOT_SMOKE } = await import('../src/render/combat_fx.js');
  const full = createFx();
  assert.equal(emitShotSmoke(full, 0, 2, 0, 1, 0, 0, mulberry32(1)), SHOT_SMOKE.puffs);
  const phone = createFx({ scale: FX_PRESET.low.scale });
  setThin(phone, viewThin(40, FX_PRESET.low.thinFloor));
  const n = emitShotSmoke(phone, 0, 2, 0, 1, 0, 0, mulberry32(1));
  assert.ok(n >= 1 && n < SHOT_SMOKE.puffs, `${n} on a zoomed-in phone`);
});

test('#146 a Bison and a Jackal shot spawn the same flash and forward smoke (owner: the same for all three); turrets and the mg unchanged', async () => {
  const { emitShotEvent } = await import('../src/render/combat_fx.js');
  const slots = (fx, pool, lane) => { const p = fx[pool], l = p.lanes[lane], out = []; for (let i = l.start; i < l.start + l.size; i++) if (p.kind[i] >= 0) out.push([p.x[i], p.y[i], p.z[i], p.size[i], p.vx[i], p.vy[i], p.vz[i]]); return out; };
  const bison = createFx(), jackal = createFx();
  emitShotEvent(bison, shotEvent(5), 'heavy', null, flat, mulberry32(11));
  emitShotEvent(jackal, shotEvent(5), 'light', null, flat, mulberry32(11));
  assert.equal(slots(bison, 'glow', 'flash').length, 3);
  assert.deepEqual(slots(bison, 'glow', 'flash'), slots(jackal, 'glow', 'flash'));
  assert.deepEqual(slots(bison, 'matte', 'muzzle'), slots(jackal, 'matte', 'muzzle'));
  // The gun turret keeps the heavy gun's bigger flash, the Hare its small one.
  const turret = createFx(), plain = createFx(), hare = createFx();
  emitShotEvent(turret, shotEvent(5), 'gunTurret', null, flat, mulberry32(11));
  emitShot(plain, 10, 3, 20, 1, 0, true, 0, mulberry32(11));
  assert.deepEqual(slots(turret, 'glow', 'flash'), slots(plain, 'glow', 'flash'));
  emitShotEvent(hare, shotEvent(5), 'buggy', null, flat, mulberry32(11));
  assert.ok(slots(hare, 'glow', 'flash')[0][3] < slots(jackal, 'glow', 'flash')[0][3]);
});

// ---- #179, #180: the Heron's and the Rhino's shots look apart from the Beetle's and the Bison's
test('#179 a Heron shot: a flash bigger than a cannon\'s, smoke out to both sides of the muzzle brake, not the Beetle\'s puff; cheaper on a phone', async () => {
  const { emitShotEvent, HOWITZER_SHOT } = await import('../src/render/combat_fx.js');
  const fx = createFx(), e = shotEvent(5, { lob: true, arc: 24 }); // its shells are lobs too (kinds.js indirect)
  emitShotEvent(fx, e, 'howitzer', null, flat, mulberry32(4));
  const cannon = createFx();
  emitShot(cannon, 10, 3, 20, 1, 0, false, 0, mulberry32(4));
  const g = fx.glow, l = g.lanes.flash;
  assert.ok(g.size[l.start] > cannon.glow.size[cannon.glow.lanes.flash.start] * 1.4, 'a large flash');
  const p = fx.matte, m = p.lanes.muzzle;
  const jets = []; for (let i = m.start; i < m.start + m.size; i++) if (p.kind[i] >= 0) jets.push(p.vz[i]);
  assert.equal(jets.length, HOWITZER_SHOT.jets);
  assert.ok(jets.some((v) => v > 2) && jets.some((v) => v < -2), 'thrown out to the left and the right of the barrel (it fires along +x)');
  const phone = createFx({ scale: FX_PRESET.low.scale });
  setThin(phone, viewThin(40, FX_PRESET.low.thinFloor));
  const n = (f) => lanePuffs(f, 'matte', 'muzzle') + lanePuffs(f, 'matte', 'puff');
  emitShotEvent(phone, e, 'howitzer', null, flat, mulberry32(4));
  assert.ok(n(phone) >= 3 && n(phone) < n(fx), `${n(phone)} puffs on a zoomed-in phone against ${n(fx)}`);
});

test('#179 a Heron shell lands in a tall column of earth: thrown higher than the Beetle\'s, little fire', () => {
  assert.ok(COLUMN.howitzer, 'a column');
  const top = (type) => Math.max(...BLASTS[type].filter(([k]) => k === 'earth').map((p) => p[4]));
  assert.ok(top('howitzer') > top('lob') * 1.5, 'its earth is thrown much higher');
  assert.ok(countOf('howitzer', 'fire') <= 2, 'a flash, not a fireball');
});

test('#180 a Rhino shot: a bright flash and a ball of grey smoke; on a building twice a Bison\'s hit in dust and chunks', async () => {
  const { emitShotEvent, BREAKER_SHOT, BREACH_SCALE } = await import('../src/render/combat_fx.js');
  const rhino = createFx(), bison = createFx();
  emitShotEvent(rhino, shotEvent(5), 'breaker', null, flat, mulberry32(3));
  emitShotEvent(bison, shotEvent(5), 'heavy', null, flat, mulberry32(3));
  assert.ok(rhino.glow.size[rhino.glow.lanes.flash.start] > bison.glow.size[bison.glow.lanes.flash.start] * 1.2, 'brighter, bigger flash');
  assert.equal(lanePuffs(rhino, 'matte', 'puff'), BREAKER_SHOT.puffs, 'a ball of smoke');
  assert.ok(lanePuffs(rhino, 'matte', 'puff') > lanePuffs(bison, 'matte', 'puff') * 2);
  assert.equal(BREACH_SCALE, 2);
  const chunks = (type) => countOf(type, 'dirt') + countOf(type, 'metal'), dust = (type) => countOf(type, 'dust') + countOf(type, 'haze');
  assert.ok(chunks('breach') > chunks('tank') && dust('breach') > dust('tank'), 'more dust and chunks than the Bison\'s hit, before its size');
});

test('a larger fire (a ruin, #355): larger flames over a wider foot, not more of them', () => {
  const run = (size) => {
    const fx = createFx(), rand = (() => { let s = 3; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    startPlume(fx, 0, 0, 0, 0, size);
    for (let t = 0; t < 3; t += 1 / 30) stepFx(fx, 1 / 30, rand);
    let n = 0, across = 0, wide = 0;
    for (let i = 0; i < fx.matte.max; i++) if (fx.matte.kind[i] === K.flame) { n++; across += fx.matte.size[i]; wide = Math.max(wide, Math.hypot(fx.matte.x[i], fx.matte.z[i])); }
    return { n, across: across / n, wide };
  };
  const one = run(1), two = run(2);
  assert.equal(one.n, two.n);
  assert.ok(two.across > one.across * 1.5 && two.wide > one.wide);
});

test('#429 a Fox\'s rocket: a small flash at its tube, one puff out of its back, fewer particles than a cannon\'s shot; its smoke shrinks as more Foxes fire', async () => {
  const { emitShotEvent, emitRocketTrail, tubeTrailShare, TUBE_SHOT, TUBE_TRAIL } = await import('../src/render/combat_fx.js');
  const fox = createFx(), jackal = createFx(), all = (fx) => ['matte', 'glow'].reduce((n, pool) => n + [...fx[pool].kind].filter((k) => k !== -1).length, 0);
  emitShotEvent(fox, shotEvent(5), 'raider', null, flat, mulberry32(4));
  emitShotEvent(jackal, shotEvent(5), 'light', null, flat, mulberry32(4));
  assert.ok(all(fox) <= 3 && all(fox) < all(jackal), `${all(fox)} particles, a Jackal's ${all(jackal)}`);
  const lane = fox.matte.lanes.muzzle;
  assert.ok(Math.abs(fox.matte.x[lane.start] - (10 - TUBE_SHOT.behind)) < 1e-4 && fox.matte.vx[lane.start] < 0, 'the smoke leaves the back of the tube, away from the shot');
  assert.equal(tubeTrailShare(1), TUBE_TRAIL.share);
  for (const rockets of [6, 30, 90]) assert.ok(rockets * tubeTrailShare(rockets) <= TUBE_TRAIL.most + 1e-9, `${rockets} rockets`);
  const big = createFx(), small = createFx(), straight = { ...rocketShell, arc: 0 }, head = {}, prev = {};
  tracerAt(straight, 1, 1, head); tracerAt(straight, 0.98, 1, prev);
  emitRocketTrail(big, straight, head, prev, 1, 0, mulberry32(3), true); emitRocketTrail(small, straight, head, prev, 1, 0, mulberry32(3), true, 0.6);
  const at = big.matte.lanes.trail.start;
  assert.ok(Math.abs(small.matte.size[at] / big.matte.size[at] - 0.6) < 1e-4, 'a smaller trail');
});
