import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  place, createVoices, vary, parseManifest, eventSound, VOICE_BUDGET, REPEAT_MS, AUDIBLE_WIDTHS, PAN_MAX, PITCH_SPREAD, LEVEL_SPREAD, BUSES,
  DISTANT_PITCH,
} from '../src/audio/mix.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';

const out = () => ({ gain: 0, pan: 0, cutoff: 0, rate: 0 });

test('placement: a sound in view plays at full level, panned by its screen x', () => {
  // close up (50 m of view width): no zoom fall-off
  const p = place(100, 50, 100, 50, 50, out());
  assert.equal(p.gain, 1);
  assert.equal(p.pan, 0);
  const left = place(80, 50, 100, 50, 50, out());
  const right = place(120, 55, 100, 50, 50, out());
  assert.equal(left.gain, 1);
  assert.equal(right.gain, 1);
  assert.ok(left.pan < -0.5 && left.pan >= -PAN_MAX, `left pan ${left.pan}`);
  assert.ok(right.pan > 0.5 && right.pan <= PAN_MAX, `right pan ${right.pan}`);
  assert.ok(Math.abs(left.pan + right.pan) < 1e-9, 'mirror positions pan alike');
});

test('placement: off screen it falls off with distance, stays audible for several view widths, then is silent', () => {
  const w = 100;
  const gains = [1, 2, 3, 4].map((n) => place(100 + w / 2 + n * w, 50, 100, 50, w, out()).gain);
  for (let i = 1; i < gains.length; i++) assert.ok(gains[i] < gains[i - 1], 'quieter further out');
  assert.ok(gains[0] < 1);
  assert.ok(gains[3] > 0.05, `four view widths out still audible: ${gains[3]}`);
  // pan saturates off screen, to the side the sound is on
  assert.equal(place(100 + 3 * w, 50, 100, 50, w, out()).pan, PAN_MAX);
  assert.equal(place(100 - 3 * w, 50, 100, 50, w, out()).pan, -PAN_MAX);
  // far off behind or ahead (z) also falls off, with no pan
  const behind = place(100, 50 + 2 * w, 100, 50, w, out());
  assert.ok(behind.gain < 1 && behind.gain > 0);
  assert.equal(behind.pan, 0);
  assert.equal(place(100 + (AUDIBLE_WIDTHS + 1) * w, 50, 100, 50, w, out()).gain, 0);
  // distance dulls too: four view widths out, the low-pass cutoff is lower than in view
  assert.ok(place(100 + 50 * 4, 50, 100, 50, 50, out()).cutoff < place(100, 50, 100, 50, 50, out()).cutoff, 'distance dulls');
});

test('place: the pan and the distance follow the way the camera looks (#226)', () => {
  const at = (x, z, yaw) => ({ ...place(100 + x, 50 + z, 100, 50, 50, out(), yaw) });
  const east = -Math.PI / 2; // looking along +X: +Z is to the right
  assert.ok(Math.abs(at(0, 20, east).pan - at(20, 0, 0).pan) < 1e-9 && at(0, 20, east).pan > 0.5);
  assert.ok(Math.abs(at(20, 0, east).pan) < 1e-9);
  assert.ok(at(0, 20, Math.PI / 2).pan < -0.5, 'from the other side it is to the left');
  for (const [x, z] of [[60, 0], [0, 60], [-200, 90]]) { // the same sound, the world turned with the camera
    const a = at(x, z, 0), b = at(-z, x, east); // right -> +Z, towards the camera -> -X
    for (const k of ['pan', 'gain', 'cutoff', 'rate']) assert.ok(Math.abs(a[k] - b[k]) < 1e-9 * Math.max(1, a[k]), `${k} at ${x},${z}`);
  }
});

test('zoom: far out a single sound is quieter and duller than close up', () => {
  const near = place(100, 50, 100, 50, 40, out());
  const far = place(100, 50, 100, 50, 350, out());
  assert.ok(far.gain < near.gain, `${far.gain} < ${near.gain}`);
  assert.ok(far.cutoff < near.cutoff, `${far.cutoff} < ${near.cutoff}`);
  assert.equal(near.gain, 1);
  assert.ok(far.gain >= 0.4, 'still clearly audible zoomed out');
});

test('voice budget: 16 on phones, 24 elsewhere; full, the quietest gives way, then the oldest', () => {
  assert.equal(VOICE_BUDGET.phone, 16);
  assert.equal(VOICE_BUDGET.other, 24);
  const v = createVoices(3);
  assert.equal(v.start('a', 0.5, 0, 10, 'A'), true);
  assert.equal(v.evicted, null);
  v.start('b', 0.2, 1, 10, 'B');
  v.start('c', 0.5, 2, 10, 'C');
  assert.equal(v.count(3), 3);
  assert.equal(v.start('d', 0.6, 3, 10, 'D'), true);
  assert.equal(v.evicted, 'B', 'the quietest gave way');
  assert.equal(v.count(3), 3);
  assert.equal(v.start('e', 0.5, 4, 10, 'E'), true);
  assert.equal(v.evicted, 'A', 'equal level: the oldest gave way');
  // quieter than everything playing: refused, nothing gives way
  assert.equal(v.start('f', 0.1, 5, 10, 'F'), false);
  assert.equal(v.evicted, null);
  // ended voices free their slot without anyone giving way
  assert.equal(v.count(20), 0);
  assert.equal(v.start('g', 0.1, 20, 21, 'G'), true);
  assert.equal(v.evicted, null);
});

test('repeat guard: the same sound is not started twice within REPEAT_MS; other sounds are', () => {
  assert.ok(REPEAT_MS >= 20 && REPEAT_MS <= 80);
  const v = createVoices(8);
  assert.equal(v.start('shot', 1, 1, 2, 1), true);
  assert.equal(v.start('shot', 1, 1 + (REPEAT_MS - 1) / 1000, 2, 2), false);
  assert.equal(v.start('hit', 1, 1 + 0.001, 2, 3), true);
  assert.equal(v.start('shot', 1, 1 + (REPEAT_MS + 1) / 1000, 2, 4), true);
  assert.equal(v.count(1.5), 3);
});

test('repeat guard: a louder repeat within REPEAT_MS replaces the earlier voice; a quieter or equal one is refused', () => {
  const v = createVoices(8);
  assert.equal(v.start('shot', 0.1, 1, 2, 'far'), true); // a fight far off, first in the list
  assert.equal(v.start('shot', 0.9, 1.005, 2, 'near'), true); // the one on screen
  assert.equal(v.evicted, 'far');
  assert.equal(v.count(1.01), 1);
  assert.equal(v.start('shot', 0.9, 1.01, 2, 'again'), false, 'equal level: refused');
  assert.equal(v.start('shot', 0.2, 1.02, 2, 'quiet'), false);
  assert.equal(v.evicted, null);
  assert.equal(v.count(1.03), 1);
});

test('voices: release frees a slot by its handle (a voice stopped early)', () => {
  const v = createVoices(2);
  v.start('a', 1, 0, 10, 'A');
  v.start('b', 1, 1, 10, 'B');
  v.release('A');
  assert.equal(v.count(2), 1);
  assert.equal(v.start('c', 0.1, 2, 10, 'C'), true);
  assert.equal(v.evicted, null);
});

test('variation: deterministic per seed, every variant reachable, small pitch and level spread', () => {
  const a = vary(42, 3, {}), b = vary(42, 3, {});
  assert.deepEqual(a, b);
  const seen = new Set();
  for (let s = 0; s < 200; s++) {
    const r = vary(s, 3, {});
    seen.add(r.index);
    assert.ok(Number.isInteger(r.index) && r.index >= 0 && r.index < 3);
    assert.ok(Math.abs(r.rate - 1) <= PITCH_SPREAD + 1e-12);
    assert.ok(Math.abs(r.gain - 1) <= LEVEL_SPREAD + 1e-12);
  }
  assert.equal(seen.size, 3);
  assert.notDeepEqual(vary(1, 3, {}), vary(2, 3, {}));
  assert.equal(vary(7, 1, {}).index, 0);
});

test('manifest: valid entries kept with defaults, bad ones skipped with a reason', () => {
  const { sounds, problems } = parseManifest({
    sounds: [
      { name: 'shot', files: ['a.m4a', 'b.m4a'], bus: 'effects', gain: 0.7 },
      { name: 'wind', files: ['w.m4a'], bus: 'ambience', loop: true },
      { name: 'voice', files: ['v.m4a'], bus: 'interface', late: true },
      { name: 'bad-bus', files: ['x.m4a'], bus: 'nope' },
      { name: 'no-files', files: [], bus: 'effects' },
      { files: ['y.m4a'], bus: 'effects' },
    ],
  });
  assert.deepEqual([...sounds.keys()], ['shot', 'wind', 'voice']);
  assert.equal(sounds.get('voice').late, true);
  assert.deepEqual(sounds.get('shot'), { name: 'shot', files: ['a.m4a', 'b.m4a'], bus: 'effects', gain: 0.7, loop: false, late: false, priority: false });
  assert.deepEqual(sounds.get('wind'), { name: 'wind', files: ['w.m4a'], bus: 'ambience', gain: 1, loop: true, late: false, priority: false });
  assert.equal(problems.length, 3);
  assert.deepEqual(BUSES, ['effects', 'ambience', 'interface', 'music']);
  assert.equal(parseManifest(null).sounds.size, 0);
  assert.equal(parseManifest({ sounds: 'x' }).problems.length, 1);
});

test('distance: far outside the view a sound is lower in pitch too; in view it is not', () => {
  const w = 100;
  assert.equal(place(100, 50, 100, 50, w, out()).rate, 1);
  const rates = [0.5, 1, 2, 4].map((n) => place(100 + w / 2 + n * w, 50, 100, 50, w, out()).rate);
  for (let i = 1; i < rates.length; i++) assert.ok(rates[i] <= rates[i - 1], `lower further out: ${rates}`);
  assert.ok(rates[0] < 1, 'half a view width out is already a little lower');
  assert.ok(Math.min(...rates) >= 1 - DISTANT_PITCH - 1e-9, 'never more than DISTANT_PITCH lower');
  // the dulling is strong enough to be heard as distant: two view widths out the cutoff is under 3 kHz
  assert.ok(place(100 + w / 2 + 2 * w, 50, 100, 50, w, out()).cutoff < 3000);
});

test('events: each match event maps to its sound (shooter kind, armour or no damage, land or water, crater size)', () => {
  const kinds = new Map([[1, 'light'], [2, 'heavy']]);
  const kindOf = (id) => kinds.get(id) ?? 'light';
  const s = { name: '', gain: 0, rate: 0 };
  const map = (events, k = 0) => (eventSound(events, k, kindOf, s) ? { ...s } : null);
  assert.equal(map([{ type: 'shot', id: 1 }]).name, 'shot_light');
  assert.equal(map([{ type: 'shot', id: 2 }]).name, 'shot_heavy');
  assert.equal(map([{ type: 'shot', id: 99 }]).name, 'shot_light', 'an unknown shooter counts as light');
  assert.equal(map([{ type: 'hit', damage: 15, hp: 40 }]).name, 'hit_armour');
  assert.equal(map([{ type: 'hit', damage: 0, hp: 0 }]).name, 'hit_wreck');
  assert.equal(map([{ type: 'miss', water: true, x: 1, z: 1 }]).name, 'miss_water');
  assert.equal(map([{ type: 'destroyed', id: 4, kind: 'heavy' }]).name, 'destroyed');
  for (const type of ['crater', 'ended', 'capture']) assert.equal(map([{ type }]), null, type);
  // a killing hit is followed by 'destroyed' in the same list: both sound (the clang, then the blast)
  const kill = [{ type: 'hit', damage: 50, hp: 0 }, { type: 'destroyed', kind: 'light' }];
  assert.equal(map(kill, 0).name, 'hit_armour');
  assert.equal(map(kill, 1).name, 'destroyed');
  // unscaled sounds: gain and rate 1
  assert.deepEqual([map([{ type: 'shot', id: 2 }]).gain, map([{ type: 'shot', id: 2 }]).rate], [1, 1]);
});

test('destroyed (#355): a unit gets a variant by its id and a level and pitch by its armour; a building the falling one; the HQ none', () => {
  const s = { name: '', gain: 0, rate: 0 };
  const map = (e) => (eventSound([e], 0, () => 'light', s) ? { ...s } : null);
  const unit = (kind, id = 5) => map({ type: 'destroyed', id, kind });
  assert.equal(unit('light', 5).name, 'destroyed');
  assert.equal(unit('light', 5).variant, 5, 'the variant follows the id (the engine takes it modulo the number of files)');
  assert.deepEqual(unit('light', 5), unit('light', 5), 'the same for both players');
  const light = unit('buggy'), medium = unit('light'), heavy = unit('heavy'); // armour: buggy light, Jackal medium, Bison heavy
  assert.ok(light.rate > medium.rate && medium.rate > heavy.rate, 'heavier is lower');
  assert.ok(light.gain < medium.gain && medium.gain < heavy.gain, 'heavier is louder');
  assert.equal(unit('nobody').gain, medium.gain, 'an unknown kind sounds medium');
  for (const kind of ['extWheeled', 'gunTurret']) {
    const b = map({ type: 'destroyed', id: STRUCTURE_ID + 3, kind });
    assert.equal(b.name, 'destroyed_building', kind);
    assert.deepEqual([b.gain, b.rate, b.variant], [1, 1, -1], kind);
  }
  assert.equal(map({ type: 'destroyed', id: STRUCTURE_ID, kind: 'hq' }), null, 'the picture plays the HQ itself');
  map({ type: 'destroyed', id: 7, kind: 'light' });
  assert.equal(map({ type: 'shot', id: 1 }).variant, -1, 'the reused object is reset');
});

test('voices (#355): a priority sound is never refused and never evicted', () => {
  const v = createVoices(3);
  for (let i = 0; i < 3; i++) v.start(`loud${i}`, 1, i, 10, i);
  assert.equal(v.start('hq', 0.1, 4, 10, 'HQ', true), true, 'quieter than all, still played');
  assert.notEqual(v.evicted, null);
  for (let i = 0; i < 20; i++) v.start(`more${i}`, 1, 5 + i / 10, 10, `m${i}`);
  assert.notEqual(v.evicted, 'HQ');
  for (let i = 0; i < 3; i++) v.release(`m${i}`);
  assert.equal(v.count(7) >= 1, true);
});

test('the manifest (#355): three unit blasts, a falling building and the HQ blast, the HQ one priority', async () => {
  const fs = await import('node:fs');
  const json = JSON.parse(fs.readFileSync(new URL('../assets/audio/manifest.json', import.meta.url), 'utf8'));
  const sounds = parseManifest(json).sounds;
  assert.equal(sounds.get('destroyed').files.length, 3);
  assert.ok(sounds.get('destroyed_building').files.length >= 1);
  assert.equal(sounds.get('hq_blast').priority, true);
  assert.equal(sounds.get('destroyed').priority, false);
  for (const n of ['destroyed', 'destroyed_building', 'hq_blast']) {
    assert.equal(sounds.get(n).late, false, `${n} is loaded with the first sounds`);
    for (const f of sounds.get(n).files) assert.ok(fs.existsSync(new URL(`../assets/audio/${f}`, import.meta.url)), f);
  }
});

test("events (#429): a Fox's rockets play shot_rocket too, sharper and softer than a Scorpion's", () => {
  const s = { name: '', gain: 0, rate: 0 }, of = (kind) => { eventSound([{ type: 'shot', id: 7 }], 0, () => kind, s); return { ...s }; };
  const fox = of('raider'), scorpion = of('artillery');
  assert.equal(fox.name, scorpion.name);
  assert.ok(fox.rate > scorpion.rate && fox.gain < scorpion.gain);
});

test('events (story 01): a Scorpion\'s rockets play shot_rocket; its deploy event plays deploy_servo, folding a little lower', () => {
  const kindOf = (id) => (id === 7 ? 'artillery' : 'light');
  const s = { name: '', gain: 0, rate: 0 };
  const map = (e) => (eventSound([e], 0, kindOf, s) ? { ...s } : null);
  assert.equal(map({ type: 'shot', id: 7 }).name, 'shot_rocket');
  const out = map({ type: 'deploy', id: 7, side: 0, x: 1, z: 2, on: true }), back = map({ type: 'deploy', id: 7, side: 0, x: 1, z: 2, on: false });
  assert.equal(out.name, 'deploy_servo');
  assert.equal(back.name, 'deploy_servo');
  assert.equal(out.rate, 1);
  assert.ok(back.rate < 1 && back.rate >= 0.8, `folding a little lower: ${back.rate}`);
});

test('the manifest has deploy_servo on the effects bus (story 01)', async () => {
  const fs = await import('node:fs');
  const json = JSON.parse(fs.readFileSync(new URL('../assets/audio/manifest.json', import.meta.url), 'utf8'));
  const { sounds, problems } = parseManifest(json);
  assert.deepEqual(problems, []);
  assert.equal(sounds.get('deploy_servo')?.bus, 'effects');
  for (const f of sounds.get('deploy_servo').files) assert.ok(fs.existsSync(new URL(`../assets/audio/${f}`, import.meta.url)), f);
});

test('events: a miss on land is sized by the crater that follows it (a heavy shell louder and deeper)', () => {
  const kindOf = () => 'light';
  const s = { name: '', gain: 0, rate: 0 };
  const miss = (r) => {
    const events = [{ type: 'miss', water: false, x: 5, z: 7 }, { type: 'crater', x: 5, z: 7, r }];
    eventSound(events, 0, kindOf, s);
    return { ...s };
  };
  const light = miss(1.3), heavy = miss(1.9);
  assert.equal(light.name, 'miss_land');
  assert.ok(heavy.gain > light.gain, `${heavy.gain} > ${light.gain}`);
  assert.ok(heavy.rate < light.rate, `${heavy.rate} < ${light.rate}`);
  assert.ok(light.gain > 0.5 && heavy.gain <= 1, 'both clearly audible, never above 1');
  assert.ok(light.rate <= 1.1 && heavy.rate >= 0.9, 'a small pitch change');
  // without its crater (an older snapshot) the miss still sounds, at a middle size
  eventSound([{ type: 'miss', water: false, x: 5, z: 7 }], 0, kindOf, s);
  assert.ok(s.gain > light.gain && s.gain < heavy.gain);
});
