// How big every explosion is (#359): the table (src/render/blast_sizes.js), the sound that goes with it, and that the combat view plays it for every unit, building and shell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { finalStart } from '../src/sim/final_phase.js';
import { BLAST_SIZES, CRATER_REF, GROUND_SIZE, burstScale, hitSize, sizeOf, unseenSize } from '../src/render/blast_sizes.js';
import { FILMS, RANK, createFilms, filmCell, justBlown, playBlast, playFilm, stepFilms } from '../src/render/blast_film.js';
import { BLASTS, FIRE_MAX, K, PLUME } from '../src/render/combat_fx.js';
import { beatsDue } from '../src/render/hq_climax.js';
import { eventSound } from '../src/audio/mix.js';
import { ARMOURS, KINDS, STRUCTURE_WEAPON, armourOf, weaponOf } from '../src/sim/kinds.js';
import { RULES, damageFactor } from '../src/sim/rules.js';
import { STRUCTURES, STRUCTURE_ID } from '../src/sim/structures.js';
import { SHEET, explosionsIn } from './helpers/explosions.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { createCombatView } = await import('../src/render/combat_view.js');
const { DEBRIS } = await import('../src/render/blast_debris.js');
const THREE = await import('three');
const ORDER = ['hit', 'burst', 'light', 'medium', 'heavy', 'turret', 'building', 'bomb', 'hq'];
const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
Math.random = dice(Number(process.env.SEED) || 359); // the view throws its dice with it: the same battle every run (SEED=… for another)

test('small to big: a shell, an explosive shell, a light, a medium and a heavy unit, a turret, a building, a Condor\'s drone, the HQ; a bigger one lasts longer, burns slower and never makes room for a smaller one', () => {
  assert.deepEqual(Object.keys(BLAST_SIZES), ORDER);
  for (let k = 1; k < ORDER.length; k++) {
    const a = BLAST_SIZES[ORDER[k - 1]], b = BLAST_SIZES[ORDER[k]];
    assert.ok(b.fire > a.fire * 1.14, `${ORDER[k]} is clearly larger than ${ORDER[k - 1]}`);
    assert.ok(b.seconds > a.seconds && b.rate < a.rate && b.rank > a.rank && (b.wave >= a.wave || ORDER[k] === 'bomb'), ORDER[k]); // the Condor's waves are in bomber_fx.js: they show the edge of its blast
  }
  for (const [name, s] of Object.entries({ ...BLAST_SIZES, ground: GROUND_SIZE })) {
    assert.ok(s.thin < s.seconds && s.films.length && [...s.films, ...s.beside].every((f) => FILMS.includes(f)), name);
    if (s.throws) assert.ok(BLASTS[s.throws[0]].every(([kind]) => !['smoke', 'haze', 'fire', 'core', 'glare'].includes(kind)), `${name}: the film has the fire and the smoke`);
  }
  assert.ok(BLAST_SIZES.hit.seconds <= 0.6, 'a shell that strikes is a short burst, not a cloud');
  assert.ok(BLAST_SIZES.light.seconds - BLAST_SIZES.light.thin / 2 <= 1.1, 'a light unit hides what stands behind it for about a second');
});

test('every kind of unit goes by its armour, every building by what it is, the ones on trial too', () => {
  for (const kind of Object.keys(KINDS)) assert.equal(sizeOf(kind), armourOf(kind), kind);
  const now = Object.fromEntries(Object.keys(STRUCTURES).map((k) => [k, sizeOf(k)]));
  assert.deepEqual(now, { hq: 'hq', extWheeled: 'building', extTracked: 'building', plant: 'building', gunTurret: 'turret', rocketTurret: 'turret', airbase: 'building' });
  for (const kind of [...Object.keys(KINDS), ...Object.keys(STRUCTURES), 'nobody', undefined]) assert.ok(BLAST_SIZES[sizeOf(kind)], String(kind));
});

test('a hit goes by the shell: a bullet strikes sparks, a cannon a short burst, an explosive one a larger; a Rhino breaks a wall open', () => {
  assert.equal(hitSize('buggy'), null);
  for (const kind of ['light', 'heavy', 'lynx', 'gunTurret']) assert.equal(hitSize(kind), 'hit', kind);
  for (const kind of ['mortar', 'howitzer', 'artillery', 'atgm', 'uav', 'rocketTurret', 'hq']) assert.equal(hitSize(kind), 'burst', kind);
  assert.deepEqual([hitSize('breaker'), hitSize('breaker', true)], ['hit', 'burst']);
  assert.deepEqual([hitSize(undefined), hitSize('airdefence')], [undefined, undefined], 'nobody the page knows, or without a gun');
});

/** What a kind's gun does (rules.js), a Kestrel's by its drones. */
const rule = (kind) => (kind === 'hq' ? RULES.hq.defence : kind === 'uav' ? { ...RULES.uav, damage: RULES.uav.strikeDamage, crater: RULES.uav.droneCrater } : RULES[kind] ?? RULES.structure[kind]);
/** What the events of a shell of `kind` say when it lands (combat.js landOne): how far its splash reaches, and what it does to `armour`. */
const told = (kind, armour) => { const { splash, damage } = rule(kind); return { ...(splash > 0 && { blast: splash }), ...(armour && { damage: damage * damageFactor(weaponOf(kind), armour) }) }; };
const GUNS = [...Object.keys(KINDS).filter((kind) => weaponOf(kind) && !KINDS[kind].beam && !KINDS[kind].bomber), ...Object.keys(STRUCTURE_WEAPON)];
test('a shooter out of sight: by what its shell does there. More than a bullet does to that armour is a hit; a splash beyond a Rhino\'s, or more than any gun does without one, a burst; never larger than the same shell of one in sight', () => {
  const all = (size) => [size, size, size, size], now = Object.fromEntries(GUNS.map((kind) => [kind, ARMOURS.map((a) => unseenSize(told(kind, a), a))]));
  assert.deepEqual(ARMOURS, ['light', 'medium', 'heavy', 'building']);
  assert.deepEqual(now, {
    buggy: all(null),
    light: [null, 'hit', 'hit', 'hit'], gunTurret: [null, 'hit', 'hit', 'hit'], // 4 and 5.5 on light armour, a bullet does 9
    picket: [null, 'hit', 'hit', null], // the Armadillo (#431): 7, 7, 3.5 and 1.4
    superheavy: ['hit', 'hit', 'hit', 'hit'], // the Bear's large gun (#433)
    raider: [null, null, 'hit', 'hit'], // the Fox (#429): one rocket of six does 8, 6, 12 and 6
    lynx: all('hit'), heavy: all('hit'), breaker: all('hit'), dragonfly: all('hit'), rocketTurret: all('hit'),
    mortar: all('burst'), howitzer: all('burst'), artillery: all('burst'), // by their splash
    atgm: all('burst'), uav: all('burst'), hq: all('burst'), // by what they do without one
  });
  const rank = (size) => BLAST_SIZES[size]?.rank ?? 0;
  for (const kind of GUNS) ARMOURS.forEach((a, k) => assert.ok(rank(now[kind][k]) <= rank(hitSize(kind, a === 'building')), `${kind} on ${a}`));
  for (const kind of GUNS) assert.equal(unseenSize(told(kind, 'light')), kind === 'hq' ? 'hit' : now[kind][0], /* the HQ's rocket does 14 since #501 */ `${kind}: on something the page does not know either, the highest limits`);
  const lands = Object.fromEntries(GUNS.map((kind) => [kind, unseenSize({ ...told(kind), crater: rule(kind).crater })]));
  assert.deepEqual(Object.keys(lands).filter((kind) => lands[kind] === 'burst'), ['mortar', 'artillery', 'howitzer', 'atgm'], 'in the ground: by their splash, and a missile by its crater; an HQ\'s rocket and a drone leave one as a gun does');
  assert.deepEqual([unseenSize({}), unseenSize({ damage: 0, blast: 4 }), unseenSize({ damage: 0 }, 'heavy')], [null, 'burst', null], 'what it struck was gone already');
});

test('#356: on an HQ in the last three minutes the factor of its damage is taken out: a shell looks as it did before them', () => {
  for (const factor of [2, 1.5, 10]) for (const kind of GUNS) {
    const before = told(kind, 'building');
    assert.equal(unseenSize({ ...before, damage: before.damage * factor, factor }, 'building'), unseenSize(before, 'building'), `${kind} x${factor}`);
  }
  const t = finalStart(), films = (time, kind, from = 'buggy', more = {}) => {
    const s = scene({ kindOf: (i) => ({ [STRUCTURE_ID]: kind })[i] }), times = kind === 'hq' && time >= t && !more.after ? RULES.finalPhase.hq : 1, shell = told(from, 'building');
    s.view.onEvents([{ type: 'shot', shell: 900, target: STRUCTURE_ID, to: { x: 100, y: 6.6, z: 100 } }], time); s.step();
    s.view.onEvents([{ type: 'hit', id: STRUCTURE_ID, shell: 900, x: 100, y: 7.5, z: 100, hp: 80, ...shell, damage: shell.damage * times, ...more }], time); s.step();
    return s.films().map((f) => +f.fire.toFixed(2));
  };
  assert.deepEqual([films(t - 1, 'hq'), films(t + 1, 'hq'), films(t + 1, 'plant')], [[], [], []], 'a Hare\'s bullets: sparks');
  for (const from of ['light', 'heavy', 'atgm']) assert.deepEqual([films(t + 1, 'hq', from), films(t + 1, 'plant', from)], [films(t - 1, 'hq', from), films(t - 1, 'plant', from)], from);
  assert.deepEqual(films(t + 1, 'hq', 'light', { after: true }), films(t - 1, 'hq', 'light'), 'after the result nothing is doubled');
  for (const [page, call] of [['main.js', 'combat.onEvents(play.events, shownTime(match));'], ['net/online_view.js', 'combat.onEvents(f.events, f.clock);']]) assert.ok(readFileSync(new URL(`../src/${page}`, import.meta.url), 'utf8').includes(call), page);
});

test('the limits for a shooter out of sight follow the rules, that change while a page is open', () => {
  const { buggy } = RULES, turret = RULES.structure.gunTurret, sent = (v) => Math.round(v * 1000) / 1000; // as protocol.js rounds what it sends
  try {
    RULES.buggy = { ...buggy, damage: 6.303 }; // 1.57575 on heavy armour
    assert.deepEqual([sent(1.57575) > 1.57575, unseenSize({ damage: sent(1.57575) }, 'heavy'), unseenSize({ damage: 1.7 }, 'heavy')], [true, null, 'hit']);
    RULES.structure.gunTurret = { ...turret, damage: 30.0337, crater: 0.9006 }; // 45.05055 on heavy armour
    assert.deepEqual([sent(45.05055) > 45.05055, unseenSize({ damage: sent(45.05055) }, 'heavy'), unseenSize({ damage: 45.2 }, 'heavy')], [true, 'hit', 'burst']);
    assert.deepEqual([sent(0.9006) > 0.9006, unseenSize({ crater: sent(0.9006) }), unseenSize({ crater: 1 })], [true, null, 'burst']);
  } finally { RULES.buggy = buggy; RULES.structure.gunTurret = turret; }
});

test('the sound goes the same way as the picture: the heavier the armour, the louder and the deeper', () => {
  const sound = (kind) => { const out = {}; eventSound([{ type: 'destroyed', id: 1, kind }], 0, () => kind, out); return out; };
  const kinds = Object.keys(KINDS).sort((a, b) => BLAST_SIZES[sizeOf(a)].fire - BLAST_SIZES[sizeOf(b)].fire);
  for (let k = 1; k < kinds.length; k++) {
    const a = sound(kinds[k - 1]), b = sound(kinds[k]), same = sizeOf(kinds[k]) === sizeOf(kinds[k - 1]);
    assert.ok(same ? a.gain === b.gain && a.rate === b.rate : b.gain > a.gain && b.rate < a.rate, `${kinds[k - 1]} and ${kinds[k]}`);
  }
});

test('two that go up side by side never show the same picture: another film, or the same the other way round', () => {
  const rand = dice(11);
  for (const [name, size] of Object.entries(BLAST_SIZES)) for (let k = 0; k < 100; k++) {
    const pool = createFilms(), a = playBlast(pool, SHEET, size, 50, 0, 50, { rand }), b = playBlast(pool, SHEET, size, 50 + 0.8 * size.fire, 0, 52, { rand });
    assert.ok(pool.film[a] !== pool.film[b] || pool.flip[a] !== pool.flip[b], name);
    assert.ok(pool.age[b] < pool.age[a] - 0.04, `${name}: and it starts a moment later`);
  }
});

test('the fire of a shell and the earth it throws up are one explosion: they start together, also when the shell before it burst there in the same moment', () => {
  const rand = dice(13), pool = createFilms();
  playBlast(pool, SHEET, BLAST_SIZES.burst, 50, 0, 50, { rand });
  const fire = playBlast(pool, SHEET, BLAST_SIZES.burst, 53, 0, 50, { rand }), earth = playBlast(pool, SHEET, GROUND_SIZE, 53, 0, 50, { rand, part: fire });
  assert.ok(pool.age[fire] < 0, 'a moment after its neighbour');
  assert.equal(pool.age[earth], pool.age[fire]);
});

test('from a heavy unit up it is the HQ\'s film, the sharpest there is; a second heavy unit beside the first gets another one', () => {
  const rand = dice(5), hq = FILMS.indexOf('hq');
  for (const name of ['heavy', 'turret', 'building']) for (let k = 0; k < 50; k++) {
    const pool = createFilms();
    for (const x of [50, 58]) playBlast(pool, SHEET, BLAST_SIZES.hit, x, 0, 50, { rand }); // the shells that killed them: too small to count
    const a = playBlast(pool, SHEET, BLAST_SIZES[name], 50, 0, 50, { rand });
    assert.equal(pool.film[a], hq, name);
    assert.ok(pool.age[a] === 0, 'at once: the unit itself is gone from the first frame');
    if (name === 'heavy') assert.notEqual(pool.film[playBlast(pool, SHEET, BLAST_SIZES[name], 58, 0, 52, { rand })], hq);
  }
  for (const [name, size] of Object.entries(BLAST_SIZES)) { // metres of the world for each texel of its pictures: never coarser than the HQ's own explosion
    const texel = (s, film) => s.fire / SHEET.films[film].fire / SHEET.films[film].cell;
    for (const film of size.films) assert.ok(texel(size, film) <= texel(BLAST_SIZES.hq, 'hq') + 1e-9, `${name} from ${film}`);
  }
});

test('whatever is destroyed goes up at once, also when the shell that killed it burst there in the same moment: the unit itself is gone from the first frame', () => {
  const rand = dice(7), shells = [...Object.values(BLAST_SIZES), GROUND_SIZE].filter((s) => s.rank < RANK.unit);
  assert.deepEqual(shells, [BLAST_SIZES.hit, BLAST_SIZES.burst, GROUND_SIZE], 'RANK.unit parts the shells from what they destroy');
  for (const shell of shells) for (const [name, size] of Object.entries(BLAST_SIZES)) for (let k = 0; size.rank >= RANK.unit && k < 40; k++) {
    const pool = createFilms();
    playBlast(pool, SHEET, shell, 50, 0, 50, { rand, scale: 0.7 + 0.02 * k }); // up to larger than a Scorpion's
    assert.equal(pool.age[playBlast(pool, SHEET, size, 50.5, 0, 50, { rand })], 0, name);
  }
});

test('forty explosions in one second: every unit and the HQ play to the end, however many shells strike', () => {
  const rand = dice(3), pool = createFilms(), units = [], hits = [];
  const hq = playFilm(pool, 0, 0, 0, 52, { life: 4.6 });
  for (let k = 0; k < 40; k++) {
    units.push(playBlast(pool, SHEET, BLAST_SIZES[ORDER[2 + (k % 5)]], k * 9, 0, 40, { rand }));
    for (let h = 0; h < 5; h++) hits.push(playBlast(pool, SHEET, BLAST_SIZES.hit, k * 9, 0, 80 + h * 9, { rand }));
    stepFilms(pool, 1 / 40);
  }
  assert.ok(pool.live[hq] && pool.rank[hq] === BLAST_SIZES.hq.rank, 'the HQ');
  assert.ok(units.every((i) => i >= 0), 'each unit got its fire');
  const ranks = [...pool.rank].filter((r, i) => pool.live[i] && r >= BLAST_SIZES.light.rank && r < BLAST_SIZES.hq.rank).length;
  assert.equal(ranks, 40, 'and has it still: a shell took nobody\'s place');
  assert.ok(hits.length === 200);
  const small = createFilms(4);
  for (let k = 0; k < 4; k++) playBlast(small, SHEET, BLAST_SIZES.heavy, 0, 0, 0, { rand });
  assert.equal(playBlast(small, SHEET, BLAST_SIZES.hit, 0, 0, 0, { rand }), -1, 'a pool full of tanks has no room for a shell');
  assert.ok(playBlast(small, SHEET, BLAST_SIZES.building, 0, 0, 0, { rand }) >= 0, 'but for a building it has');
});

// ---- The combat view: from the events of a battle to what is drawn.
const flat = { minX: 0, minZ: 0, maxX: 200, maxZ: 200, height: { cell: 100, nx: 3, nz: 3, data: new Float32Array(9).fill(5) } };
function scene({ film = true, kindOf = () => 'light' } = {}) {
  const stage = { renderer: { getDrawingBufferSize: (v) => v.set(844, 390), getPixelRatio: () => 1 } };
  const view = createCombatView(stage, flat, { preset: 'medium', kindOf });
  const camera = new THREE.PerspectiveCamera(30, 844 / 390, 1, 1000);
  camera.position.set(100, 80, 160); camera.lookAt(100, 5, 100); camera.updateMatrixWorld(true);
  if (film) view.setFilm({ texture: new THREE.Texture(), meta: SHEET });
  const drawn = () => explosionsIn(view, camera);
  const films = () => drawn().filter((p) => p.film && !p.burns), waves = () => drawn().filter((p) => p.wave), burning = () => drawn().filter((p) => p.burns);
  const soft = () => { // particles alive, by kind (combat_fx.js K)
    const out = {};
    for (const cloud of ['combat smoke', 'combat glow']) {
      const p = view.group.getObjectByName(cloud).geometry.attributes.aParams.array;
      for (let i = 0; i < p.length; i += 4) if (p[i] > 0 && p[i + 1] > 0) out[p[i + 2]] = (out[p[i + 2]] ?? 0) + 1;
    }
    return out;
  };
  const pieces = () => { // the length of every big piece in the scene (blast_debris.js), metres
    const d = view.group.getObjectByName('debris'), m = d.instanceMatrix.array, out = [];
    for (let i = 0; d.visible && i < d.count; i++) { const long = Math.hypot(m[16 * i], m[16 * i + 1], m[16 * i + 2]); if (long > 0) out.push(long); }
    return out;
  };
  const step = (dt = 1 / 30) => view.update([], 0, dt, camera), run = (seconds, each = () => {}) => { for (let f = 0; f < Math.round(seconds * 30); f++) { step(); each((f + 1) / 30); } };
  return { view, camera, drawn, films, waves, burning, soft, pieces, step, run };
}
const near = (a, b, by) => Math.abs(a - b) <= by * b;

test('what is destroyed goes up in the size of the table, whatever it is; an HQ only by its own beats', () => {
  for (const kind of [...Object.keys(KINDS), ...Object.keys(STRUCTURES)]) {
    const s = scene(), id = STRUCTURES[kind] ? STRUCTURE_ID + 1 : 7;
    s.view.onEvents([{ type: 'destroyed', id, kind, x: 100, z: 100, heading: 0 }]);
    s.step();
    const big = s.films();
    if (kind === 'hq') { assert.equal(big.length, 0); continue; }
    assert.equal(big.length, 1, kind);
    assert.ok(near(big[0].fire, BLAST_SIZES[sizeOf(kind)].fire, 0.02), `${kind}: ${big[0].fire.toFixed(1)} m`);
    assert.ok(s.view.filming, 'the page draws every frame for it');
  }
});

test('the end of an HQ looks as it was judged (#355): how large, how slow and how long its big blast is, how far its dust runs, and the small ones before it', () => {
  const s = scene(), hq = SHEET.films.hq, beats = beatsDue({ x: 100, z: 100, heading: 0 }, -1, Infinity);
  s.view.blast(beats.at(-1)); s.step();
  assert.deepEqual(s.films().map((f) => f.film), ['hq']);
  assert.ok(near(s.films()[0].fire / hq.fire, 52, 0.003), `${(s.films()[0].fire / hq.fire).toFixed(1)} m across the whole picture`);
  assert.ok(near(s.films()[0].fire, BLAST_SIZES.hq.fire, 0.003), 'as the table says');
  let ring = 0, slow = -1, thin = 0, gone = 0;
  s.run(5, (t) => {
    const f = s.films().find((p) => p.film === 'hq'), now = t + 1 / 30;
    ring = Math.max(ring, ...s.waves().map((w) => w.wave));
    if (slow < 0 && now >= 2) slow = f.picture;
    if (!thin && now >= 3.4) thin = f.shows;
    if (!f && !gone) gone = now;
  });
  assert.ok(near(ring, 96.2, 0.005) && near(ring, BLAST_SIZES.hq.wave, 0.003), `dust out to ${ring.toFixed(1)} m`);
  assert.equal(slow, filmCell(hq, 2 * 0.62).a, 'after 2 s it is at 1.24 s of the simulation');
  assert.ok(near(thin, 0.5, 0.03), `1.2 s before the end half of it is left: ${thin.toFixed(2)}`);
  assert.ok(near(gone, 4.6, 0.015), `gone after ${gone.toFixed(2)} s`);
  const small = beats.slice(0, -1).map((b) => { const one = scene(); one.view.blast(b); one.step(); return one.films().map((f) => f.fire / hq.fire); });
  for (const [k, across] of [13, 0, 12.5, 0, 15].entries()) assert.ok(across ? near(small[k][0], across, 0.006) : small[k].length === 0, `small blast ${k + 1}`);
});

const shot = (id, shell, more = {}) => ({ type: 'shot', id, shell, x: 60, y: 7, z: 100, to: { x: 100, y: 6.6, z: 100 }, flight: 0.3, ...more });
const die = (id, kind, x = 100, z = 100) => ({ type: 'destroyed', id, kind, x, z, heading: 0 });
test('where a unit stood it goes on burning, when the smoke of its explosion thins, and then only smoulders', () => {
  const s = scene(), { seconds, thin } = BLAST_SIZES.medium;
  let first = 0, last = 0, most = 0;
  s.view.onEvents([die(1, 'light')]);
  s.run(25, (t) => { const n = s.burning().length; if (n && !first) first = t; if (n) last = t; most = Math.max(most, n); });
  assert.ok(first > seconds - thin && first < seconds, `flames from ${first.toFixed(1)} s on`);
  assert.ok(last > PLUME.burn && last < PLUME.burn + 5, `until ${last.toFixed(1)} s`);
  assert.ok(most >= 6 && most <= ONE_SPOT, `${most} pictures of one fire`);
  assert.ok(s.soft()[K.plume] > 0 && s.view.active, 'it smoulders on');
});

const ONE_SPOT = 12; // pictures a burning spot has on screen at most
test('what has burnt out smokes on: the spot where a unit stood less than the ruin of an HQ, though the fire was as large', () => {
  const smoke = (light) => { // puffs in the air in the ten seconds after the flames, on average
    const s = scene(), spot = [];
    light(s);
    s.run(PLUME.burn + 16, () => { if (!s.burning().length) spot.push(s.soft()[K.plume] ?? 0); });
    const after = spot.slice(-300); // the flames are out for longer than that
    return after.reduce((a, b) => a + b, 0) / after.length;
  };
  const { smoulder } = BLAST_SIZES.medium, spot = smoke((s) => s.view.onEvents([die(1, 'light')])), ruin = smoke((s) => s.view.blast({ x: 100, z: 100, up: 0, size: 0.1, fires: [{ x: 100, z: 100, up: 0, size: smoulder }] }));
  assert.ok(spot > 2 && spot < 0.7 * ruin, `${spot.toFixed(1)} puffs over a spot, ${ruin.toFixed(1)} over a ruin`);
});

test('at most FIRE_MAX spots burn, however many die: the pool is not filled with their flames', () => {
  for (const gap of [1, 0.5, 0.2]) { // seconds from death to death
    const s = scene();
    let n = 0, most = 0;
    s.run(20, (t) => {
      if (t >= n * gap) s.view.onEvents([die(n, 'light', 20 + 11 * (n % 15), 60 + 15 * (n++ % 4))]);
      most = Math.max(most, s.burning().length);
    });
    assert.ok(most > 2 * ONE_SPOT, 'several burn');
    assert.ok(most <= (FIRE_MAX + 1) * ONE_SPOT, `${most} pictures of flames and smoke with a death every ${gap} s: ${FIRE_MAX} fires, and what is left of the last one that had to make room`);
  }
});

test('shells: each strikes by who fired it, on the hull and not in the ground; bullets and the edge of a blast make no fire', () => {
  const kinds = { 1: 'heavy', 2: 'mortar', 3: 'buggy', 4: 'breaker' };
  const strike = (shooter, more = {}) => {
    const s = scene({ kindOf: (id) => kinds[id] });
    s.view.onEvents([shot(shooter, 900)]);
    s.step(); s.view.onEvents([{ type: 'hit', id: 50, shell: 900, x: 100, y: 7.5, z: 100, damage: 20, hp: 80, ...more }]); s.step();
    for (const f of s.films()) assert.ok(Math.abs(f.middle - (more.y ?? 7.5)) < 0.2 * f.fire, `${kinds[shooter]}: it struck at ${more.y ?? 7.5} m, its fire begins at ${f.middle.toFixed(1)} m`);
    return s.films();
  };
  assert.ok(near(strike(1)[0].fire, BLAST_SIZES.hit.fire, 0.02));
  assert.ok(near(strike(2, { blast: 3 })[0].fire, BLAST_SIZES.burst.fire, 0.05));
  assert.ok(near(strike(4, { id: STRUCTURE_ID + 3, blast: 2 })[0].fire, BLAST_SIZES.burst.fire, 0.15), 'a Rhino on a wall');
  strike(1, { y: 14 }); // high on a roof
  assert.deepEqual(strike(3), [], 'a bullet');
  assert.deepEqual(strike(2, { splash: true, shell: undefined }), [], 'beside where it burst');
  const s = scene();
  s.view.onEvents([{ type: 'miss', shell: 5, x: 90, y: 5, z: 90, water: false, blast: 0.5 }, { type: 'crater', x: 90, z: 90, r: 0.8 }]); s.step();
  assert.deepEqual(s.films().map((f) => f.film), [SHEET.films.earth ? 'earth' : 'hq'], 'in the ground: earth');
  s.view.onEvents([{ type: 'miss', shell: 6, x: 120, y: 0, z: 90, water: true }]); s.step();
  assert.equal(s.films().length, 1, 'in the water: the splash of old');
});

test('an explosive shell that lands beside its target bursts there, in the middle of the earth it throws up; a plain one throws up earth and no more', () => {
  const FIRES = GUNS.filter((kind) => rule(kind).shellSpeed > 0);
  const land = (kind, more = {}) => { // as combat.js landOne tells it: a Scorpion's rocket always comes this way, it is never aimed at a unit
    const s = scene({ kindOf: () => kind });
    s.view.onEvents([shot(1, 900)]); s.step();
    s.view.onEvents([{ type: 'miss', shell: 900, x: 90, y: 5, z: 90, water: false, ...told(kind), ...more }, { type: 'crater', x: 90, z: 90, r: rule(kind).crater }]); s.step();
    return s;
  };
  const explosive = [], plain = [], bits = [], across = {};
  for (const kind of FIRES) {
    const s = land(kind), pictures = s.drawn().filter((p) => p.film);
    if (pictures.length === 2) {
      explosive.push(kind);
      const [earth, fire] = pictures; // drawn in this order, both in the first frame
      across[kind] = fire.fire;
      assert.ok(earth.film === 'earth' && fire.film !== 'earth', `${kind}: the fire over the earth`);
      assert.ok(near(fire.fire, BLAST_SIZES.burst.fire, 0.27), `${kind}: ${fire.fire.toFixed(1)} m of fire`);
      assert.ok(earth.fire > 1.1 * fire.fire, `${kind}: earth round it, ${earth.fire.toFixed(1)} m`);
      assert.ok(Math.hypot(fire.x - 90, fire.z - 90) < 1e-3 && fire.y > 5, kind);
    } else if (pictures.length === 1) { plain.push(kind); assert.equal(pictures[0].film, 'earth', kind); } else { bits.push(kind); assert.ok(s.soft()[K.dirt] > 0, kind); }
  }
  assert.deepEqual(explosive, ['mortar', 'artillery', 'howitzer', 'atgm', 'dragonfly', 'rocketTurret', 'hq']);
  assert.ok(across.artillery > 1.4 * across.atgm && across.howitzer > across.mortar, `the further its splash reaches, the larger its fire: ${JSON.stringify(across)}`);
  assert.deepEqual(plain, ['light', 'heavy', 'lynx', 'breaker', 'picket', 'superheavy', 'gunTurret']);
  assert.deepEqual(bits, ['buggy', 'raider'], 'a bullet, and one of the Fox\'s six small rockets (#429; their own picture comes with its model): only bits of earth');
  const dark = (from, hole = true) => { // the same of a shooter out of sight; `hole`: with the crater that tells of it
    const s = scene({ kindOf: () => undefined }), { crater } = rule(from);
    s.view.onEvents([{ type: 'shot', shell: 900, to: { x: 90, y: 5, z: 90 } }]); s.step();
    s.view.onEvents([{ type: 'miss', shell: 900, x: 90, y: 5, z: 90, water: false, ...told(from) }, ...(hole ? [{ type: 'crater', x: 90, z: 90, r: crater }] : [])]); s.step();
    return s.films().map((f) => (f.film === 'earth' ? 'earth' : f.fire > 0.7 * BLAST_SIZES.burst.fire ? 'fire' : 'less'));
  };
  for (const from of ['mortar', 'artillery', 'howitzer', 'atgm']) assert.deepEqual(dark(from), ['earth', 'fire'], `a ${from} out of sight`);
  for (const from of ['light', 'heavy', 'lynx', 'breaker', 'picket', 'superheavy', 'gunTurret']) assert.deepEqual(dark(from), ['earth'], `a ${from} out of sight`);
  assert.deepEqual([dark('buggy'), dark('buggy', false), dark('atgm', false)], [[], ['earth'], ['earth']], 'without a crater nothing tells a missile: no fire');
  assert.equal(land('artillery', { water: true, y: 0 }).films().length, 0, 'in the water: the splash of old');
});

test('a shooter nobody saw (vision.js maskEvent: its shot comes without an id): its shell burns as large as what it does there says, a bullet strikes sparks', () => {
  const wall = STRUCTURE_ID + 3, struck = { 50: 'buggy', 51: 'light', 52: 'heavy', [wall]: 'plant' }, kinds = { ...struck, 1: 'buggy', 2: 'heavy' };
  const hit = (from, id, more = {}, shot = {}) => { // a shell of a `from` strikes unit or building `id`
    const s = scene({ kindOf: (i) => kinds[i] });
    s.view.onEvents([{ type: 'shot', shell: 900, target: id, to: { x: 100, y: 6.6, z: 100 }, ...shot }]); s.step();
    s.view.onEvents([{ type: 'hit', id, shell: 900, x: 100, y: 7.5, z: 100, hp: 80, ...told(from, armourOf(struck[id])), ...more }]); s.step();
    return s;
  };
  const seen = { x: 60, y: 7, z: 100, flight: 0.3 }, sparks = (s, what) => { assert.deepEqual(s.films(), [], what); assert.ok(s.soft()[K.spark] > 0, `${what}: sparks`); };
  const burns = (s, size, scale, what) => { const [f, ...more] = s.films(); assert.ok(f && !more.length && near(f.fire, BLAST_SIZES[size].fire * scale, 0.02), `${what}: ${f?.fire.toFixed(1)} m of fire`); };
  for (const id of [50, 51, 52, wall]) {
    sparks(hit('buggy', id), `a Hare's bullet on ${id}`);
    for (const from of ['heavy', 'lynx', 'breaker']) burns(hit(from, id), 'hit', 1, `a ${from}'s on ${id}`);
    for (const from of ['atgm', 'howitzer']) burns(hit(from, id), 'burst', burstScale(rule(from).splash), `a ${from}'s on ${id}`);
    burns(hit('heavy', id, {}, { id: 77, ...seen }), 'hit', 1, `on ${id}, from an id the page has no unit for`);
  }
  sparks(hit('light', 50), 'a Jackal\'s only scratches light armour');
  burns(hit('light', 51), 'hit', 1, 'a Jackal\'s on medium armour');
  sparks(hit('buggy', 60, { damage: 9 }), 'a bullet on a unit that is gone from the page\'s list: it has just died');
  sparks(hit('heavy', 52, { splash: true, shell: undefined }), 'beside where a shell burst');
  sparks(hit('heavy', 52, {}, { id: 1, ...seen }), 'one it does know goes by its gun, whatever it does');
  burns(hit('buggy', 52, {}, { id: 2, ...seen }), 'hit', 1, 'and the other way round');
  for (const page of ['main.js', 'net/online_game.js']) { // the 'light' gun a page hears in place of one it does not know is no kind for the shell
    assert.ok(/createCombatView\(stage, level, \{[^}]*kindOf: knownKind,/.test(readFileSync(new URL(`../src/${page}`, import.meta.url), 'utf8')), page);
  }
});

test('a plain shell in the ground throws up earth by its crater: a heavy gun\'s more than a light one\'s', () => {
  const land = (r) => {
    const s = scene({ kindOf: () => 'light' });
    s.view.onEvents([shot(1, 900)]); s.step();
    s.view.onEvents([{ type: 'miss', shell: 900, x: 90, y: 5, z: 90, water: false }, ...(r ? [{ type: 'crater', x: 90, z: 90, r }] : [])]); s.step();
    return s.films()[0].fire;
  };
  for (const [r, across] of [[1, 3.77], [CRATER_REF, 5], [2.4, 6.38], [undefined, 5]]) assert.ok(near(land(r), across, 0.01), `a crater of ${r} m: ${land(r).toFixed(2)} m of earth`);
});

test('the dust of a blast runs out over the ground under its fire, as far as the table says; a plain shell raises none', () => {
  const kinds = [...Object.keys(KINDS), ...Object.keys(STRUCTURES)];
  for (const [name, size] of Object.entries(BLAST_SIZES)) {
    if (name === 'hq' || name === 'bomb') continue; // the end of an HQ, above; a Condor's drone: tests/bomber_fx.test.js
    const shooter = { hit: 'heavy', burst: 'mortar' }[name], s = scene({ kindOf: () => shooter });
    if (shooter) { s.view.onEvents([shot(1, 900)]); s.step(); }
    s.view.onEvents([shooter ? { type: 'hit', id: 50, shell: 900, x: 100, y: 7, z: 100, damage: 20, hp: 80, blast: rule(shooter).splash } : die(7, kinds.find((k) => sizeOf(k) === name))]);
    let far = 0, first = true;
    s.run(4, () => { for (const w of s.waves()) { far = Math.max(far, w.wave); first &&= s.drawn()[0].wave > 0 && w.y < 8; } });
    const wanted = size.wave * (name === 'burst' ? burstScale(rule(shooter).splash) : 1);
    assert.ok(wanted ? near(far, wanted, 0.01) : far === 0, `${name}: ${far.toFixed(1)} of ${wanted.toFixed(1)} m`);
    assert.ok(first, `${name}: drawn first, so under the fire`);
  }
});

test('in the air, a drone that is shot down and a shell that a rocket meets burst up there, small; a rocket that misses only strikes sparks', () => {
  const air = (e) => { const s = scene(); s.view.onEvents([{ x: 100, y: 30, z: 100, ...e }]); s.step(); return s; };
  for (const [e, scale] of [[{ type: 'droneDown', id: 4 }, 0.9], [{ type: 'intercept', hit: true }, 1.3]]) {
    const [f, ...more] = air(e).films();
    assert.ok(f && !more.length && near(f.fire, scale * BLAST_SIZES.hit.fire, 0.01), e.type);
    assert.ok(Math.abs(f.middle - 30) < 0.2 * f.fire, `${e.type}: at ${f.middle.toFixed(1)} m`);
  }
  const past = air({ type: 'intercept', hit: false });
  assert.deepEqual(past.films(), []);
  assert.ok(past.soft()[K.spark] > 0);
});

test('what flies out of a blast: bits from every one and no soft smoke, big pieces from a heavy unit up, as large as the table says', () => {
  const SHAPES = [0.62, 1.3], [short, long] = DEBRIS.small.size; // the shortest and the longest shape, for each metre of size (blast_debris.js)
  for (const kind of [...Object.keys(KINDS), ...Object.keys(STRUCTURES)]) {
    if (kind === 'hq') continue;
    const s = scene(), size = BLAST_SIZES[sizeOf(kind)];
    s.view.onEvents([die(7, kind)]); s.step();
    const bits = s.soft(), pieces = s.pieces();
    for (const k of ['metal', 'dirt', 'spark']) assert.ok(bits[K[k]] >= 3, `${kind}: ${k}`);
    for (const k of ['smoke', 'haze', 'fire', 'core', 'glare', 'plume']) assert.ok(!bits[K[k]], `${kind}: ${k} is the film's`);
    assert.equal(pieces.length, size.pieces ? DEBRIS.small.count : 0, kind);
    for (const p of pieces) assert.ok(p > 0.99 * SHAPES[0] * short * size.pieces && p < 1.01 * SHAPES[1] * long * size.pieces, `${kind}: ${p.toFixed(1)} m`);
  }
  assert.deepEqual(['light', 'medium', 'heavy', 'turret', 'building'].map((n) => BLAST_SIZES[n].pieces > 0), [false, false, true, true, true]);
  const beats = beatsDue({ x: 100, z: 100, heading: 0 }, -1, Infinity), thrown = (b) => { const s = scene(); s.view.blast(b); s.step(); return s.pieces(); };
  assert.deepEqual(beats.map((b) => thrown(b).length), beats.map((b) => (b.big ? DEBRIS.big : DEBRIS.small).count), 'an HQ: at each of its blasts');
  assert.ok(Math.max(...thrown(beats.at(-1))) > 2.5, 'whole slabs of wall at the end');
});

test('a Rhino breaks chunks and dust out of a wall, on top of its burst; on armour it does not', () => {
  const kinds = { 1: 'breaker', 2: 'mortar' }, bits = (shooter, id) => {
    const s = scene({ kindOf: (i) => kinds[i] });
    s.view.onEvents([shot(shooter, 900)]); s.step();
    const was = s.soft();
    s.view.onEvents([{ type: 'hit', id, shell: 900, x: 100, y: 7.5, z: 100, damage: 20, hp: 80, blast: 2 }]); s.step();
    return Object.fromEntries(['dirt', 'metal', 'dust'].map((k) => [k, (s.soft()[K[k]] ?? 0) - (was[K[k]] ?? 0)]));
  };
  const wall = bits(1, STRUCTURE_ID + 3), other = bits(2, STRUCTURE_ID + 3), hull = bits(1, 50);
  assert.ok(wall.dirt >= 2 * other.dirt && wall.metal >= other.metal + 2 && wall.dust > other.dust, JSON.stringify({ wall, other }));
  assert.ok(hull.dirt <= 0 && hull.dust <= 0, JSON.stringify(hull));
});

test('a new match: nothing of the last one burns, flies or smokes on', () => {
  const s = scene();
  s.view.onEvents([die(1, 'light', 60), die(2, 'heavy', 90)]);
  s.run(2);
  s.view.onEvents([die(3, 'heavy', 130)]); s.step(); // it still explodes: its fire waits
  assert.ok(s.burning().length && s.films().length && s.pieces().length && s.view.active && s.view.filming);
  s.view.reset();
  assert.deepEqual([s.drawn(), s.pieces(), s.view.active, s.view.filming], [[], [], false, false]);
  s.run(6, () => assert.deepEqual([s.drawn(), s.pieces(), s.soft(), s.view.active], [[], [], {}, false]));
});

test('a new match: the shells\' numbers start again, and nothing of the last match says what they are', () => {
  const s = scene({ kindOf: (id) => ({ 1: 'buggy', 2: 'breaker', 50: 'heavy', [STRUCTURE_ID + 3]: 'plant' })[id] }), at = { x: 100, y: 7, z: 100 };
  s.view.onEvents([shot(1, 900), shot(2, 901)]);
  s.view.update([{ id: 902, from: { x: 60, y: 7, z: 100 }, to: at, t0: 0, flight: 9, splash: 5 }], 0, 1 / 30, s.camera, null, null, [{ id: 903, x: 60, y: 20, z: 60 }]); // one whose splash was seen in flight, and a drone in the air
  s.view.reset(); s.step();
  const next = (e) => { s.view.onEvents(e); s.step(); const out = s.films().map((f) => (f.film === 'earth' ? 'earth' : near(f.fire, BLAST_SIZES.hit.fire, 0.02) ? 'hit' : 'burst')), bits = s.soft()[K.dust] ?? 0; s.run(3); return [out, bits]; };
  assert.deepEqual(next([{ type: 'hit', id: 50, shell: 900, ...at, ...told('heavy', 'heavy'), hp: 80 }])[0], ['hit'], 'not a bullet of the Hare that fired number 900 then');
  const wall = { type: 'hit', id: STRUCTURE_ID + 3, ...at, ...told('howitzer', 'building'), hp: 80 };
  assert.ok(next([{ ...wall, shell: 901 }])[1] < 2 + next([{ ...wall, shell: 999 }])[1], 'nor a Rhino\'s that breaks a wall');
  assert.deepEqual(next([{ type: 'hit', id: 50, shell: 902, ...at, ...told('buggy', 'heavy'), hp: 80 }])[0], [], 'nor one that reaches 5 m');
  assert.deepEqual(next([{ type: 'miss', shell: 903, x: 100, y: 5, z: 100, water: false, ...told('light') }, { type: 'crater', x: 100, z: 100, r: RULES.light.crater }])[0], ['earth'], 'nor a drone');
});

test('a drone is known by its number for as long as it flies, however many shells fall meanwhile: no event says that what struck was one', () => {
  const s = scene({ kindOf: () => 'light' }), drones = [{ id: 7, x: 60, y: 20, z: 60 }];
  for (let k = 0; k < 40; k++) { s.view.onEvents(Array.from({ length: 10 }, (_, n) => shot(1, 100 + 10 * k + n))); s.view.update([], 0, 1 / 30, s.camera, null, null, drones); }
  s.view.onEvents([...Array.from({ length: 10 }, (_, n) => shot(1, 600 + n)), { type: 'miss', shell: 7, x: 100, y: 5, z: 100, water: false }, { type: 'crater', x: 100, z: 100, r: RULES.uav.droneCrater }]);
  s.view.update([], 0, 1 / 30, s.camera, null, null, []); // it is gone from the list in the frame in which it strikes
  assert.deepEqual(s.films().map((f) => f.film === 'earth'), [true, false], 'a burst in the earth');
});

test('what the first shot and the first explosion need is there from the start, hidden and without size: prewarm.js draws it once behind the loading screen', () => {
  const s = scene({ film: false }), of = (name) => s.view.group.getObjectByName(name), none = (a) => a.array.every((v) => v === 0);
  for (const name of ['explosions', 'debris', 'combat smoke', 'combat glow', 'shells']) assert.ok(of(name) && !of(name).visible && !of(name).frustumCulled, name);
  const { geometry, material } = of('explosions'), pieces = of('debris');
  assert.ok(geometry.instanceCount === 1 && none(geometry.attributes.aLook), 'one picture: with none at all three.js would not draw');
  assert.ok(pieces.count > 0 && pieces.instanceColor && pieces.instanceMatrix.array.every((v, i) => v === (i % 16 === 15 ? 1 : 0)), 'every piece, with a colour of its own: another shader without');
  assert.ok(none(of('combat smoke').geometry.attributes.aParams) && none(of('combat glow').geometry.attributes.aParams) && none(of('shells').geometry.attributes.aEnd));
  assert.deepEqual(s.view.prewarmTextures, [material.uniforms.uGrain.value], 'and the noise in the films goes to the graphics card');
  const texture = new THREE.Texture();
  s.view.setFilm({ texture, meta: SHEET });
  assert.deepEqual(s.view.prewarmTextures, [material.uniforms.uGrain.value, texture], 'the films too once they are here: after a lost WebGL context they are gone from the card');
});

test('a gun that fires fast does not pile up clouds: the same spot burns once', () => {
  const s = scene({ kindOf: () => 'gunTurret' });
  let most = 0, all = 0;
  for (let f = 0; f < 90; f++) {
    if (f % 3 === 0) s.view.onEvents([shot(9, 1000 + f), { type: 'hit', id: 50, shell: 1000 + f, x: 100 + (f % 2) * 0.5, y: 7, z: 100, damage: 5, hp: 80 }]); // ten a second
    s.step(1 / 30);
    most = Math.max(most, s.films().length); all += s.films().length;
  }
  assert.ok(all > 0 && most <= 2, `${most} fires at once`);
  const pool = createFilms(), blown = (x, fire = 2.4) => justBlown(pool, SHEET, x, 5, 1.6, 0.35, fire); playFilm(pool, 5, 0, 5, 6, { life: 2 });
  assert.deepEqual([blown(6), blown(9)], [true, false]);
  assert.deepEqual([blown(6, 6 * SHEET.films.hq.fire), blown(6, 6.2 * SHEET.films.hq.fire)], [true, false], 'one as large, but none that is larger');
  stepFilms(pool, 0.5);
  assert.equal(blown(6), false, 'a moment later it burns again');
});

test('a small hit never swallows a larger one: what strikes the same tank a moment later burns by itself when it is larger than what burns there, and strikes sparks when it is not', () => {
  const kinds = { 1: 'light', 2: 'howitzer', 3: 'atgm' }, fire = { 1: BLAST_SIZES.hit.fire, 2: BLAST_SIZES.burst.fire * burstScale(RULES.howitzer.splash), 3: BLAST_SIZES.burst.fire * burstScale(0) };
  const land = (s, shooter, shell, type = 'hit', x = 100) => {
    const { splash } = rule(kinds[shooter]);
    s.view.onEvents([shot(shooter, shell)]); s.step(1 / 120);
    s.view.onEvents([{ type, id: 50, shell, x, y: 7, z: 100, damage: 20, hp: 80, ...(splash > 0 && { blast: splash }) }]);
  };
  const second = (first, then, type) => { // the largest fire and ring of dust there is after the second shell that was not there before it, metres
    const s = scene({ kindOf: (id) => kinds[id] });
    land(s, first, 900, type, type ? 101 : 100); s.run(0.1);
    const n = s.films().length, dust = s.waves().length;
    land(s, then, 901);
    let more = 0, ring = 0;
    s.run(0.2, () => { if (s.films().length > n) more = Math.max(more, ...s.films().filter((f) => f.film !== 'earth').map((f) => f.fire)); ring = Math.max(ring, s.waves().length - dust); });
    return { more, ring };
  };
  const heron = second(1, 2);
  assert.ok(near(heron.more, fire[2], 0.01) && heron.ring === 1, `a Heron after a Jackal: ${JSON.stringify(heron)}`);
  assert.ok(near(second(3, 2).more, fire[2], 0.01), 'a Heron after a Viper: the larger of two bursts');
  for (const [a, b] of [[2, 1], [2, 3], [2, 2], [3, 3], [1, 1], [3, 1]]) assert.deepEqual(second(a, b), { more: 0, ring: 0 }, `${kinds[b]} after ${kinds[a]}`);
  assert.ok(near(second(1, 1, 'miss').more, fire[1], 0.01), 'the earth that a miss throws up beside the tank is no fire');
});

test('a fight of units that go up one after another: hardly a soft disc; without the film the particles of old', () => {
  const count = (film) => {
    const s = scene({ film });
    let discs = 0;
    for (let f = 0; f < 60; f++) {
      if (f % 15 === 0) s.view.onEvents([{ type: 'destroyed', id: f, kind: 'heavy', x: 60 + f, z: 100, heading: 0 }, { type: 'hit', id: 90, shell: f, x: 60 + f, y: 7, z: 80, damage: 9, hp: 9 }]);
      s.step();
      discs += Object.values(s.soft()).reduce((a, b) => a + b, 0);
    }
    return { discs: discs / 60, films: s.films().length };
  };
  const now = count(true), old = count(false);
  assert.ok(now.films > 0 && old.films === 0);
  assert.ok(now.discs < 0.5 * old.discs, `${Math.round(now.discs)} discs with the film, ${Math.round(old.discs)} without`);
});
