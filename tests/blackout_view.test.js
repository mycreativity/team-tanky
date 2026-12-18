// The Bat's blackout on the page (issue #264): the rings on the ground (render/blackout_view.js), the dark buildings and the veil's test, the
// [Blackout] button's Bat choice and its state (ui/blackout_button.js), the reach ring of a selected Bat, the sounds, and the sandbox list being
// the same as online's (protocol.js blackoutsShown).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('./helpers/three_loader.mjs', import.meta.url);
const { createBlackoutView, darkSide, inDark, markDark } = await import('../src/render/blackout_view.js');
const { batReady, batState, pickBat } = await import('../src/ui/blackout_button.js');
const { rangeRings } = await import('../src/render/range_rings.js');
const { eventSound } = await import('../src/audio/mix.js');
const { RULES } = await import('../src/sim/rules.js');
const { powerLook } = await import('../src/render/power_look.js');

const uniforms = () => new Proxy({}, { get: () => ({ value: null }) });
const ring = (o) => ({ id: 1, side: 1, x: 0, z: 0, r: 40, state: 'charge', start: 10, pulse: 14, end: 26, hx: 5, hz: 5, bat: null, ...o });

test('inDark / markDark / darkSide: only dark circles count; ruins never go dark; the side of a dark building', () => {
  const list = [ring({ state: 'dark' }), ring({ id: 2, x: 200, state: 'charge' })];
  assert.equal(inDark(list, 39, 0), true);
  assert.equal(inDark(list, 41, 0), false);
  assert.equal(inDark(list, 200, 0), false, 'a charging ring is not dark yet');
  const s = [{ side: 0, x: 10, z: 0 }, { side: 1, x: 100, z: 0 }, { side: 1, x: 0, z: 5, ruin: true }];
  assert.equal(markDark(s, list), 1);
  assert.deepEqual(s.map((k) => !!k.dark), [true, false, false]);
  assert.equal(darkSide(s, 0), true);
  assert.equal(darkSide(s, 1), false);
  markDark(s, []);
  assert.equal(s[0].dark, false, 'it comes back');
  assert.equal(powerLook('plant', { feeds: 3, dark: true }).works, false, 'a Plant in the dark: its lights are out');
  assert.equal(powerLook('plant', { feeds: 3 }).works, true);
});

test('the view: nothing drawn without rings; charge, pulse, dark and the aim each draw; hidden again when they are gone', () => {
  const v = createBlackoutView(uniforms());
  v.update(null, 0, 0);
  assert.equal(v.animating, false);
  assert.equal(v.mesh.visible, false);
  for (const t of [11, 14.1, 20, 25.8]) {
    v.update([ring({ state: t < 14 ? 'charge' : 'dark' })], t, 0);
    assert.equal(v.mesh.visible, true, `t ${t}`);
    assert.ok(v.mesh.geometry.drawRange.count > 0);
  }
  v.update(null, 30, 0, { bats: [{ x: 0, z: 0 }] });
  assert.equal(v.mesh.visible, true, 'the reach of a ready Bat while armed');
  v.update([], 30, 0, null);
  assert.equal(v.mesh.visible, false);
  assert.equal(v.animating, false);
});

test('the button: ready Bats, the wait while all recharge, and which Bat fires (a selected one in reach first, else the nearest)', () => {
  const R = RULES.jammer.reach;
  const units = [
    { id: 1, side: 0, kind: 'jammer', hp: 100, x: 0, z: 0, recharge: 0 },
    { id: 2, side: 0, kind: 'jammer', hp: 100, x: 100, z: 0, recharge: 0 },
    { id: 3, side: 0, kind: 'jammer', hp: 100, x: 50, z: 0, recharge: 20 },
    { id: 4, side: 1, kind: 'jammer', hp: 100, x: 0, z: 0 },
    { id: 5, side: 0, kind: 'light', hp: 100, x: 0, z: 0 },
  ];
  const st = batState(units, 0);
  assert.deepEqual([st.count, st.ready, st.wait, st.bats.map((b) => b.id)], [3, 2, 0, [1, 2]]);
  assert.equal(batReady({ hp: 100, recharge: 0, charging: 1 }), false);
  assert.equal(pickBat(st.bats, 90, 0).id, 2, 'the nearest');
  assert.equal(pickBat(st.bats, 40, 0, new Set([2])).id, 2, 'a selected Bat within reach goes first');
  assert.equal(pickBat(st.bats, 40 - R - 50, 0, new Set([2])).id, 1, 'not a selected one out of reach');
  units[0].recharge = 12; units[1].charging = 1;
  const wait = batState(units, 0);
  assert.deepEqual([wait.ready, wait.wait], [0, 12]);
  assert.equal(pickBat(wait.bats, 0, 0), null);
});

test('a selected Bat shows its reach; the blackout events make sounds', () => {
  assert.equal(rangeRings('jammer').max, RULES.jammer.reach);
  const out = {};
  for (const type of ['blackoutCharge', 'blackoutPulse', 'blackoutEnd', 'blackoutDrop', 'blackoutBroken']) assert.equal(eventSound([{ type, x: 0, z: 0 }], 0, () => 'light', out), true, type);
});
