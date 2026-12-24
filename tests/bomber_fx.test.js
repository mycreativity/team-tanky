// The Condor's effects and sounds (#375): what it draws and plays, and that a side hears and sees nothing of what it is not shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RULES } from '../src/sim/rules.js';
import { BOMB, FLIGHT, createBomberFx, createTruckWatch } from '../src/render/bomber_fx.js';
import { BLASTS, COLUMN, FX_PRESET, K, LANES, createFx, poolAlive, setThin, stepFx, viewThin } from '../src/render/combat_fx.js';
import { FILM_KIND, createFilms, filmSize, playFilm, stepFilms } from '../src/render/blast_film.js';
import { bombShake, BEATS, SHAKE } from '../src/render/hq_climax.js';
import { BOMBER_SOUNDS, createBomberSounds, droneSound } from '../src/audio/bomber_sound.js';
import { createSoundscape } from '../src/audio/soundscape.js';
import { eventSound, place } from '../src/audio/mix.js';
import { BLAST_SIZES } from '../src/render/blast_sizes.js';
import { SHEET } from './helpers/explosions.js';

function made({ scale = 1, ready = true, width = 130, floor = 1, ground = 5 } = {}) {
  let n = 7;
  const rand = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  const fx = createFx({ scale }), pool = createFilms(), bursts = [];
  setThin(fx, viewThin(width, floor));
  return { fx, pool, bursts, rand, bomber: createBomberFx({ fx, films: { ready, pool, sheet: SHEET }, debris: { burst: (...a) => bursts.push(a) }, groundAt: () => ground, rand }) };
}
const alive = (m) => poolAlive(m.fx.matte) + poolAlive(m.fx.glow);
const kinds = (pool, k) => pool.kind.reduce((c, v) => c + (v === K[k] ? 1 : 0), 0);
const films = (pool, kind) => [...pool.live.keys()].filter((i) => pool.live[i] && pool.kind[i] === kind);
const boom = (m, x = 0, z = 0) => m.bomber.blast({ type: 'bombBlast', x, y: 5, z, r: RULES.bomber.blastRadius });
const truck = (o = {}) => ({ id: 4, kind: 'bomber', side: 1, x: 10, z: 20, heading: 0, hp: 100, aboard: 1, deploy: 2, unfold: 1, ...o });
const drone = (o = {}) => ({ id: 9, kind: 'bomber', side: 1, x: 0, y: 25, z: 0, heading: 0, dive: 0, ...o });

test('the explosion: bigger than any other but the HQ, its ring ends at the edge of the blast, the flash on every preset', () => {
  for (const p of Object.values(FX_PRESET)) for (const width of [50, 200]) {
    const m = made({ scale: p.scale, width, floor: p.thinFloor });
    boom(m);
    const flash = films(m.pool, FILM_KIND.flash);
    assert.equal(flash.length, 1);
    assert.equal(m.pool.size[flash[0]], BOMB.flash.size, 'the warning is never thinned');
    stepFilms(m.pool, BOMB.waves[0].life - 0.001);
    for (const i of films(m.pool, FILM_KIND.wave)) assert.ok(filmSize(m.pool, i) <= 2 * RULES.bomber.blastRadius + 1e-3);
    assert.ok(filmSize(m.pool, films(m.pool, FILM_KIND.wave)[0]) > 1.95 * RULES.bomber.blastRadius);
  }
  const m = made();
  boom(m);
  assert.ok(Math.abs(m.pool.size[films(m.pool, FILM_KIND.film)[0]] * SHEET.films.hq.fire - BLAST_SIZES.bomb.fire) < 0.01, 'as large as the table says');
});

test('the ring of dust comes to rest at the edge of the blast', () => {
  const m = made();
  boom(m);
  const { matte } = m.fx, lane = matte.lanes.dust;
  for (let t = 0; t < 1.2; t += 1 / 30) stepFx(m.fx, 1 / 30, m.rand);
  let far = 0, n = 0;
  for (let i = lane.start; i < lane.start + lane.size; i++) if (matte.kind[i] === K.dust) { far = Math.max(far, Math.hypot(matte.x[i], matte.z[i])); n++; }
  assert.ok(n > 10 && far > 12 && far < RULES.bomber.blastRadius + 2, `${n} puffs, the farthest at ${far.toFixed(1)} m`);
});

test('four at once fit the pools of every preset', () => {
  for (const p of Object.values(FX_PRESET)) {
    const m = made({ scale: p.scale });
    for (let i = 0; i < 4; i++) boom(m, i * 25);
    for (const kind of ['spark', 'dust']) assert.ok(kinds(kind === 'spark' ? m.fx.glow : m.fx.matte, kind) > 0);
    assert.ok(films(m.pool, FILM_KIND.film).length === 4 && films(m.pool, FILM_KIND.flash).length === 4);
    for (let t = 0; t < 1; t += 0.05) m.bomber.update([], [], 0.05);
    assert.equal(films(m.pool, FILM_KIND.film).length, p.scale < 1 ? 5 : 8, 'the column of smoke comes when the fire no longer hides it; on a phone one for all four');
    if (p.scale < 1) for (let t = 0; t < BOMB.crowd.within; t += 0.05) m.bomber.update([], [], 0.05);
    boom(m, 25);
    for (let t = 0; t < 1; t += 0.05) m.bomber.update([], [], 0.05);
    assert.equal(films(m.pool, FILM_KIND.film).length, p.scale < 1 ? 7 : 10, 'a later one has its own again');
  }
  assert.ok(BLASTS.bomb && !COLUMN.bomb, 'no column of soft discs: the film has it');
  assert.ok(LANES.matte.length === 14, 'no lane of its own');
});

test('without the film it is particles; over water a column of spray', () => {
  const m = made({ ready: false });
  boom(m);
  assert.ok(alive(m) > 100 && films(m.pool, FILM_KIND.film).length === 0);
  const w = made({ ground: -3 });
  boom(w);
  assert.ok(kinds(w.fx.matte, 'spout') > 0 && kinds(w.fx.matte, 'dirt') === 0 && w.bursts.length === 0);
});

test('a unit in the middle goes without a fireball of its own, for a moment', () => {
  const m = made();
  assert.equal(m.bomber.takesIn({ x: 3, z: 0 }), false);
  boom(m);
  assert.equal(m.bomber.takesIn({ x: 3, z: 0 }), true);
  assert.equal(m.bomber.takesIn({ x: 13, z: 0 }), false);
  for (let t = 0; t < 0.5; t += 0.05) m.bomber.update([], [], 0.05);
  assert.equal(m.bomber.takesIn({ x: 3, z: 0 }), false);
});

test('a big blast takes in the small films under it, not a fire further off', () => {
  const m = made(), near = playFilm(m.pool, 2, 0, 0, 10, { life: 5 }), far = playFilm(m.pool, 40, 0, 0, 10, { life: 5 });
  boom(m);
  assert.ok(m.pool.life[near] <= BOMB.hush + 1e-6 && m.pool.life[far] === 5);
});

test('the launch: only a truck in sight just before and now tells of it', () => {
  const said = [], watch = createTruckWatch(), on = { launch: () => said.push('launch'), loaded: () => said.push('loaded') };
  watch.update([truck({ aboard: 0 })], on); // first seen empty: nothing is told
  assert.deepEqual(said, []);
  watch.update([truck()], on); assert.deepEqual(said, ['loaded']);
  watch.update([], on); // out of sight, launched there, back in sight
  watch.update([truck({ aboard: 0 })], on); assert.deepEqual(said, ['loaded']);
  watch.update([truck()], on); watch.update([truck({ aboard: 0 })], on);
  assert.deepEqual(said, ['loaded', 'loaded', 'launch']);
  watch.update([truck()], on); watch.update([truck({ aboard: 0, hp: 0 })], on); assert.equal(said.length, 4, 'a destroyed one launches nothing');
  const m = made();
  m.bomber.update([truck()], [], 0.03); assert.equal(alive(m), 0);
  m.bomber.update([truck({ aboard: 0 })], [], 0.03);
  assert.ok(kinds(m.fx.matte, 'puff') >= 3 && kinds(m.fx.matte, 'dust') >= 4);
});

test('a side that is shown neither truck nor drone gets no particle, no sound, no loop, no shake', () => {
  const m = made(), plays = [], loops = [];
  for (let k = 0; k < 60; k++) m.bomber.update([], [], 0.05);
  assert.equal(alive(m), 0);
  const audio = { play: (n) => plays.push(n), loop: (n) => { loops.push(n); return { setGain() {}, setRate() {}, setSpot() {}, stop() {} }; }, reserveVoices() {} };
  const s = createBomberSounds({ audio }), at = (x, z, out) => place(x, z, 0, 0, 100, out);
  for (let k = 0; k < 60; k++) s.update({ units: [], drones: [] }, at, true);
  s.update(null, at, true);
  assert.deepEqual([plays, loops], [[], []]);
  assert.equal(bombShake({ x: 200, z: 0, r: 14 }, { x: 0, z: 0 }, 130), 0, 'nor one out of the picture');
  assert.equal(bombShake({ x: 20, z: 0, r: 14 }, { x: 0, z: 0 }, 130), SHAKE.bomb);
  assert.ok(SHAKE.bomb < SHAKE.big && SHAKE.bomb > SHAKE.small);
});

test('the drone in the air: hardly a haze, smoke by its hits, and it burns as it falls', () => {
  const smoke = (prepare) => {
    const m = made();
    prepare(m.bomber);
    for (let k = 0; k <= 30; k++) { m.bomber.update([], [drone({ x: k / 3 })], 1 / 30); }
    return m;
  };
  const whole = smoke(() => {}), once = smoke((b) => b.hit({ id: 9, left: 2, x: 0, y: 25, z: 0 })), twice = smoke((b) => b.hit({ id: 9, left: 1, x: 0, y: 25, z: 0 })), falls = smoke((b) => b.down({ id: 9, kind: 'bomber', x: 0, y: 25, z: 0 }));
  assert.ok(alive(whole) <= FLIGHT.haze.rate + 1);
  assert.ok(kinds(once.fx.matte, 'wisp') > kinds(whole.fx.matte, 'wisp') * 2 && kinds(once.fx.glow, 'spark') > 0);
  assert.ok(kinds(twice.fx.matte, 'dsmoke') > 15 && kinds(twice.fx.matte, 'flame') === 0);
  assert.ok(kinds(falls.fx.matte, 'dsmoke') > kinds(twice.fx.matte, 'dsmoke') && films(falls.pool, FILM_KIND.film).length > 8);
  const off = made();
  for (let k = 0; k <= 30; k++) off.bomber.update([], [drone({ x: k / 3 })], 1 / 30, () => false);
  assert.equal(alive(off), 0, 'off the screen nothing is made');
  const kestrel = made();
  for (let k = 0; k <= 30; k++) kestrel.bomber.update([], [drone({ kind: 'uav', x: k / 3 })], 1 / 30);
  assert.equal(alive(kestrel), 0);
});

test('a page that heard no event (a reconnect): the drone smokes by its own hits, and burns as it falls', () => {
  const smoke = (hits) => { const m = made(); for (let k = 0; k <= 30; k++) m.bomber.update([], [drone({ hits, x: k / 3 })], 1 / 30); return m; };
  const whole = smoke(RULES.bomber.hits), once = smoke(2), twice = smoke(1), falls = smoke(0);
  assert.ok(alive(whole) <= FLIGHT.haze.rate + 1);
  assert.ok(kinds(once.fx.matte, 'wisp') > kinds(whole.fx.matte, 'wisp') * 2);
  assert.ok(kinds(twice.fx.matte, 'dsmoke') > 15 && films(twice.pool, FILM_KIND.film).length === 0);
  assert.ok(films(falls.pool, FILM_KIND.film).length > 8);
});

test('out of sight and back: it smokes on, without a trail over where it was hidden', () => {
  const m = made();
  m.bomber.hit({ id: 9, left: 1, x: 0, y: 25, z: 0 });
  m.bomber.update([], [drone()], 0.03);
  for (let k = 0; k < 30; k++) m.bomber.update([], [], 0.05);
  m.fx.matte.kind.fill(-1);
  for (let k = 0; k < 15; k++) m.bomber.update([], [drone({ x: 50 + k / 3 })], 1 / 30);
  assert.ok(kinds(m.fx.matte, 'dsmoke') > 5);
  for (let i = 0; i < m.fx.matte.max; i++) if (m.fx.matte.kind[i] === K.dsmoke) assert.ok(m.fx.matte.x[i] > 45);
});

test('the sounds: a propeller while it is shown, a howl in the dive, the rail motor while it moves, all placed; silent when it is lost from sight', () => {
  const loops = [], plays = [];
  const audio = { play: (n, p) => plays.push([n, p.x]), reserved: 0, reserveVoices(n) { this.reserved = n; }, loop: (name, opts) => { const l = { name, opts, gain: 0, rate: 1, pan: 0, stopped: false, setGain(v) { l.gain = v; }, setRate(r) { l.rate = r; }, setSpot(p) { l.pan = p; }, stop() { l.stopped = true; } }; loops.push(l); return l; } };
  const s = createSoundscape({ audio, heightAt: () => 5 }), focus = { x: 0, z: 0, width: 100 }, live = (n) => loops.filter((l) => l.name === n && !l.stopped);
  let t = 0;
  const frame = (units, drones, on = true) => s.frame(t += 60, focus, [], on, { units, drones });
  frame([], [drone({ x: 30 })]);
  assert.equal(live('bomber_prop').length, 1); assert.equal(live('bomber_howl').length, 0);
  const level = { ...live('bomber_prop')[0] };
  assert.ok(level.opts.spatial && level.gain > 0 && level.pan > 0.3);
  frame([], [drone({ x: 30, dive: 0.9 })]);
  assert.ok(live('bomber_howl')[0].gain > 0.5 && live('bomber_prop')[0].rate > level.rate * 1.3);
  assert.equal(audio.reserved, 2, 'room for them in the voice budget');
  frame([], []);
  assert.equal(live('bomber_prop').length + live('bomber_howl').length, 0);
  frame([truck({ deploy: 1, unfold: 0.2 })], []);
  const up = live('bomber_rail')[0].rate;
  frame([truck({ deploy: 3, unfold: 0.8 })], []);
  assert.ok(live('bomber_rail').length === 1 && live('bomber_rail')[0].rate < up);
  frame([truck({ deploy: 2 })], []); assert.equal(live('bomber_rail').length, 0);
  frame([truck({ kind: 'radar', deploy: 1, unfold: 0.2 })], []); // the Owl's mast (#390): the same motor, higher
  assert.ok(live('bomber_rail').length === 1 && live('bomber_rail')[0].rate > up * 1.2);
  frame([truck({ deploy: 2 })], []); assert.equal(live('bomber_rail').length, 0);
  frame([truck({ deploy: 2, aboard: 0 })], [drone()]); assert.deepEqual(plays, [['bomber_launch', 10]]);
  frame([truck({ deploy: 2, aboard: 0 })], [drone()], false); assert.equal(live('bomber_prop').length, 0, 'after the match');
});

test('droneSound rises with the dive', () => {
  let last = { howl: -1, howlRate: 0, propRate: 0 };
  for (const k of [0, 0.25, 0.5, 0.75, 1]) { const now = { ...droneSound(k) }; assert.ok(now.howl > last.howl && now.howlRate > last.howlRate && now.propRate > last.propRate); last = now; }
  assert.equal(droneSound(-0.4).howl, 0);
});

test('the files: in the manifest, small, the explosion never refused', () => {
  const dir = new URL('../assets/audio/', import.meta.url), { sounds } = JSON.parse(readFileSync(new URL('manifest.json', dir)));
  let bytes = 0;
  for (const name of [...Object.values(BOMBER_SOUNDS).filter((n) => n.startsWith('bomber_')), 'bomb_blast']) { const s = sounds.find((q) => q.name === name); assert.ok(s, name); for (const f of s.files) bytes += readFileSync(new URL(f, dir)).length; }
  assert.ok(bytes < 110 * 1024, `${bytes} bytes`);
  assert.equal(sounds.find((s) => s.name === 'bomb_blast').priority, true);
  const out = {};
  assert.ok(eventSound([{ type: 'bombBlast', x: 0, z: 0, r: 14 }], 0, () => 'light', out) && out.name === 'bomb_blast');
});

test('the Vulture (#437): its first bomb is a full blast, the rest of the strip small ones on every preset; it smokes when hit and burns out where it falls', () => {
  const m = made(), a = RULES.airstrike, bomb = (x) => m.bomber.blast({ type: 'strikeBomb', x, y: 5, z: 0, r: a.blastRadius });
  bomb(0); const waves = films(m.pool, FILM_KIND.wave).length; bomb(a.gap); assert.equal(films(m.pool, FILM_KIND.wave).length, waves + 1);
  assert.equal(films(m.pool, FILM_KIND.flash).length, 2, 'the flash is never dropped');
  const down = [], w = made(), fx = createBomberFx({ fx: w.fx, films: { ready: false, pool: w.pool, sheet: SHEET }, debris: { burst() {} }, groundAt: () => 5, rand: w.rand, crash: (x, z) => down.push([x, z]) });
  const fly = (x, o = {}) => fx.update(null, null, 0.1, undefined, [{ id: 7, x, y: 40, z: 0, heading: 0, hits: a.hits, falling: false, ...o }]);
  fly(0); fly(3); assert.equal(alive(w), 0, 'whole: no smoke');
  fly(6, { hits: 1 }); fly(9, { hits: 1 }); assert.ok(kinds(w.fx.matte, 'dsmoke') > 0);
  fx.down({ type: 'strikeDown', id: 7, x: 9, y: 40, z: 0 }); fly(12, { hits: 0, falling: true }); assert.deepEqual(down, []);
  fx.update(null, null, 0.1, undefined, []); fx.update(null, null, 0.1, undefined, []); assert.deepEqual(down, [[12, 0]], 'once');
});
