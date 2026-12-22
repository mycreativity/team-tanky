// How big every explosion is (#359): the table (src/render/blast_sizes.js), the sound that goes with it, and that the combat view plays it for every unit, building and shell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { BLAST_SIZES, GROUND_SIZE, hitSize, sizeOf } from '../src/render/blast_sizes.js';
import { FILMS, RANK, createFilms, filmCell, justBlown, playBlast, playFilm, stepFilms } from '../src/render/blast_film.js';
import { BLASTS, FIRE_MAX, K, PLUME } from '../src/render/combat_fx.js';
import { beatsDue } from '../src/render/hq_climax.js';
import { eventSound } from '../src/audio/mix.js';
import { KINDS, armourOf } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { STRUCTURES, STRUCTURE_ID } from '../src/sim/structures.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { createCombatView } = await import('../src/render/combat_view.js');
const THREE = await import('three');
const SHEET = JSON.parse(readFileSync(new URL('../assets/effects/explosion.json', import.meta.url)));
const ORDER = ['hit', 'burst', 'light', 'medium', 'heavy', 'turret', 'building', 'hq'];
const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

test('small to big: a shell, an explosive shell, a light, a medium and a heavy unit, a turret, a building, the HQ; a bigger one lasts longer, burns slower and never makes room for a smaller one', () => {
  assert.deepEqual(Object.keys(BLAST_SIZES), ORDER);
  for (let k = 1; k < ORDER.length; k++) {
    const a = BLAST_SIZES[ORDER[k - 1]], b = BLAST_SIZES[ORDER[k]];
    assert.ok(b.fire > a.fire * 1.15, `${ORDER[k]} is clearly larger than ${ORDER[k - 1]}`);
    assert.ok(b.seconds > a.seconds && b.rate < a.rate && b.rank > a.rank && b.wave >= a.wave, ORDER[k]);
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
  const of = (kind, wall = false) => hitSize(kind, 0, wall);
  assert.equal(of('buggy'), null);
  for (const kind of ['light', 'heavy', 'lynx', 'gunTurret']) assert.equal(of(kind), 'hit', kind);
  for (const kind of ['mortar', 'howitzer', 'artillery', 'atgm', 'uav', 'rocketTurret', 'hq']) assert.equal(of(kind), 'burst', kind);
  assert.deepEqual([of('breaker'), of('breaker', true)], ['hit', 'burst']);
  assert.deepEqual([hitSize(''), hitSize('', 1.5), hitSize('', 2), hitSize('', 4)], [null, null, 'burst', 'burst'], 'a shooter nobody saw: sparks, it may be a bullet; only one that reaches far bursts');
  for (const kind of [...Object.keys(KINDS), ...Object.keys(STRUCTURES)]) { // what a kind's own shell reaches never says something else than its weapon
    const splash = (RULES[kind] ?? RULES.structure[kind])?.splash ?? 0;
    assert.equal(hitSize(kind, splash, true), hitSize(kind, 0, true), kind);
  }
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
  const view = createCombatView(stage, flat, { preset: 'medium', kindOf }), mesh = view.group.getObjectByName('explosions');
  const camera = new THREE.PerspectiveCamera(30, 844 / 390, 1, 1000);
  camera.position.set(100, 80, 160); camera.lookAt(100, 5, 100); camera.updateMatrixWorld(true);
  if (film) view.setFilm({ texture: new THREE.Texture(), meta: SHEET });
  // Every picture on screen now, the ones drawn first in front: {wave: metres across, shows, x, y, z} or {film, fire: metres across, picture: which one of the film, shows: its opacity, flip, burns: of a fire that goes on, x, y, z}.
  const drawn = () => {
    const g = mesh.geometry, get = (n, k) => g.attributes[n].array.subarray(k * g.attributes[n].itemSize, (k + 1) * g.attributes[n].itemSize), out = [];
    for (let k = 0; mesh.visible && k < g.instanceCount; k++) {
      const at = get('aAt', k), look = get('aLook', k), cell = get('aCells', k), place = { shows: look[3], x: at[0], y: at[1], z: at[2] };
      if (at[3] < 0) { out.push({ wave: look[0], ...place }); continue; }
      const u = cell[0] * SHEET.width + 1, v = cell[1] * SHEET.height + 1;
      const [film, f] = Object.entries(SHEET.films).find(([, f]) => u > f.x && u < f.x + f.cols * f.cell && v > f.y && v < f.y + Math.ceil(f.at.length / f.cols) * f.cell);
      out.push({ film, fire: look[0] * f.fire, picture: Math.floor((v - f.y) / f.cell) * f.cols + Math.floor((u - f.x) / f.cell), flip: look[2], burns: get('aMore', k)[1] !== 1 || get('aFrame', k)[3] === 0, ...place }); // tongues of flame are drawn taller, their smoke without fire
    }
    return out;
  };
  const films = () => drawn().filter((p) => p.film && !p.burns), waves = () => drawn().filter((p) => p.wave), burning = () => drawn().filter((p) => p.burns);
  const soft = () => { // particles alive, by kind (combat_fx.js K)
    const out = {};
    for (const cloud of ['combat smoke', 'combat glow']) {
      const p = view.group.getObjectByName(cloud).geometry.attributes.aParams.array;
      for (let i = 0; i < p.length; i += 4) if (p[i] > 0 && p[i + 1] > 0) out[p[i + 2]] = (out[p[i + 2]] ?? 0) + 1;
    }
    return out;
  };
  const step = (dt = 1 / 30) => view.update([], 0, dt, camera), run = (seconds, each = () => {}) => { for (let f = 0; f < Math.round(seconds * 30); f++) { step(); each((f + 1) / 30); } };
  return { view, camera, drawn, films, waves, burning, soft, step, run };
}
const rule = (kind) => (kind === 'hq' ? RULES.hq.defence : RULES[kind] ?? RULES.structure[kind]); // what a kind's gun does (rules.js)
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
    return s.films();
  };
  assert.ok(near(strike(1)[0].fire, BLAST_SIZES.hit.fire, 0.02));
  assert.ok(near(strike(2, { blast: 3 })[0].fire, BLAST_SIZES.burst.fire, 0.05));
  assert.ok(near(strike(4, { id: STRUCTURE_ID + 3, blast: 2 })[0].fire, BLAST_SIZES.burst.fire, 0.15), 'a Rhino on a wall');
  assert.deepEqual(strike(3), [], 'a bullet');
  assert.deepEqual(strike(2, { splash: true, shell: undefined }), [], 'beside where it burst');
  const s = scene();
  s.view.onEvents([{ type: 'miss', shell: 5, x: 90, y: 5, z: 90, water: false }, { type: 'crater', x: 90, z: 90, r: 1.6 }]); s.step();
  assert.deepEqual(s.films().map((f) => f.film), [SHEET.films.earth ? 'earth' : 'hq'], 'in the ground: earth');
  s.view.onEvents([{ type: 'miss', shell: 6, x: 120, y: 0, z: 90, water: true }]); s.step();
  assert.equal(s.films().length, 1, 'in the water: the splash of old');
});

test('an explosive shell that lands beside its target bursts there, in the middle of the earth it throws up; a plain one throws up earth and no more', () => {
  const FIRES = Object.keys(KINDS).concat('gunTurret', 'rocketTurret', 'hq').filter((kind) => rule(kind).shellSpeed > 0 && !KINDS[kind]?.beam);
  const land = (kind, more = {}) => { // as combat.js landOne tells it: a Scorpion's rocket always comes this way, it is never aimed at a unit
    const s = scene({ kindOf: () => (kind === 'nobody' ? undefined : kind) }), { splash, crater } = rule(kind) ?? {};
    s.view.onEvents([shot(1, 900)]); s.step();
    s.view.onEvents([{ type: 'miss', shell: 900, x: 90, y: 5, z: 90, water: false, ...(splash > 0 && { blast: splash }), ...more }, { type: 'crater', x: 90, z: 90, r: crater || 1.5 }]); s.step();
    return s;
  };
  const explosive = [], plain = [], bits = [];
  for (const kind of FIRES) {
    const s = land(kind), pictures = s.drawn().filter((p) => p.film);
    if (pictures.length === 2) {
      explosive.push(kind);
      const [earth, fire] = pictures; // drawn in this order, both in the first frame
      assert.ok(earth.film === 'earth' && fire.film !== 'earth', `${kind}: the fire over the earth`);
      assert.ok(near(fire.fire, BLAST_SIZES.burst.fire, 0.27), `${kind}: ${fire.fire.toFixed(1)} m of fire`);
      assert.ok(earth.fire > 1.1 * fire.fire, `${kind}: earth round it, ${earth.fire.toFixed(1)} m`);
      assert.ok(Math.hypot(fire.x - 90, fire.z - 90) < 1e-3 && fire.y > 5, kind);
    } else if (pictures.length === 1) { plain.push(kind); assert.equal(pictures[0].film, 'earth', kind); } else { bits.push(kind); assert.ok(s.soft()[K.dirt] > 0, kind); }
  }
  assert.deepEqual(explosive, ['mortar', 'artillery', 'howitzer', 'atgm', 'dragonfly', 'rocketTurret', 'hq']);
  assert.deepEqual(plain, ['light', 'heavy', 'lynx', 'breaker', 'gunTurret']);
  assert.deepEqual(bits, ['buggy'], 'a bullet: only bits of earth');
  assert.equal(land('nobody', { blast: 5 }).films().length, 2, 'a Scorpion out of sight');
  assert.equal(land('nobody', { blast: 1.5 }).films().length, 1);
  assert.equal(land('artillery', { water: true, y: 0 }).films().length, 0, 'in the water: the splash of old');
});

test('a shooter nobody saw (vision.js maskEvent: its shot comes without an id): its bullet strikes sparks, only a shell that says it reaches far bursts', () => {
  const kinds = { 1: 'buggy', 2: 'heavy' };
  const hit = (shot, more = {}) => {
    const s = scene({ kindOf: (id) => kinds[id] });
    s.view.onEvents([{ type: 'shot', shell: 900, target: 50, to: { x: 100, y: 6.6, z: 100 }, ...shot }]); s.step();
    s.view.onEvents([{ type: 'hit', id: 50, shell: 900, x: 100, y: 7.5, z: 100, damage: 6, hp: 80, ...more }]); s.step();
    return s;
  };
  const seen = { x: 60, y: 7, z: 100, flight: 0.3 }, sparks = (s) => { assert.deepEqual(s.films(), []); assert.ok(s.soft()[K.spark] > 0, 'sparks'); };
  sparks(hit({}));
  sparks(hit({ id: 77, ...seen })); // an id the page has no unit for yet
  sparks(hit({}, { blast: 1.5 })); // a Bison's out of the dark: all it says is that it reaches 1.5 m
  assert.ok(near(hit({}, { blast: 4 }).films()[0].fire, BLAST_SIZES.burst.fire, 0.1), 'a Heron\'s');
  sparks(hit({ id: 1, ...seen }));
  assert.ok(near(hit({ id: 2, ...seen }).films()[0].fire, BLAST_SIZES.hit.fire, 0.02), 'one it does know: as before');
  // Its unit comes into the list a frame after its shot: from then on the page knows.
  const late = scene({ kindOf: (id) => kinds[id] }), shell = { id: 900, shooter: 3, from: { x: 60, y: 7, z: 100 }, to: { x: 100, y: 6.6, z: 100 }, t0: 0, flight: 0.3 };
  late.view.onEvents([{ type: 'shot', shell: 900, id: 3, to: shell.to, ...seen }]); late.view.update([shell], 0, 1 / 30, late.camera);
  kinds[3] = 'heavy';
  late.view.update([shell], 0.05, 1 / 30, late.camera);
  late.view.onEvents([{ type: 'hit', id: 50, shell: 900, x: 100, y: 7.5, z: 100, damage: 6, hp: 80 }]); late.step();
  assert.equal(late.films().length, 1);
  for (const page of ['main.js', 'net/online_game.js']) { // the 'light' gun a page hears in place of one it does not know is no kind for the shell
    assert.ok(/createCombatView\(stage, level, \{[^}]*kindOf: knownKind,/.test(readFileSync(new URL(`../src/${page}`, import.meta.url), 'utf8')), page);
  }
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
  const pool = createFilms(); playFilm(pool, 5, 0, 5, 6, { life: 2 });
  assert.deepEqual([justBlown(pool, 6, 5, 1.6, 0.35), justBlown(pool, 9, 5, 1.6, 0.35)], [true, false]);
  stepFilms(pool, 0.5);
  assert.equal(justBlown(pool, 6, 5, 1.6, 0.35), false, 'a moment later it burns again');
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
