// #524: the switch Range circles. On by default and kept on the device; off, a selected unit or turret has no range ring and no minimum ring,
// at once, while the selection mark and what aims a weapon stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';
import { createSettings, SETTING_DEFAULTS } from '../src/ui/settings.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { createTankView } = await import('../src/render/tank_view.js');
const { createStructureView } = await import('../src/render/structure_view.js');
const { createCondorMarks } = await import('../src/render/condor_marks.js');

const uniforms = () => ({ uHeight: {}, uHeightOffset: {}, uGrid: {}, uGridSize: {}, uPlace: {}, uRings: {} });
const memory = (raw = null) => { let v = raw; return { getItem: () => v, setItem: (k, s) => { v = s; } }; };
const triangles = (group) => {
  const m = group.getObjectByName('tank marks');
  return m?.visible ? m.geometry.drawRange.count / 3 : 0;
};

test('on by default, and off is remembered', () => {
  assert.equal(SETTING_DEFAULTS.rangeCircles, true);
  const store = memory();
  const s = createSettings(store);
  assert.equal(s.getSetting('rangeCircles'), true);
  s.setSetting('rangeCircles', false);
  assert.equal(createSettings(store).getSetting('rangeCircles'), false);
  assert.equal(createSettings(memory(JSON.stringify({ rangeCircles: 'no' }))).getSetting('rangeCircles'), true);
});

function tankView() {
  const stage = { shadows: 'off', addMover: () => () => {}, invalidateShadow() {}, staticCaster() {} };
  const level = fixtureLevel();
  const view = createTankView(stage, level, null, { terrain: { uniforms: uniforms() } });
  const x = level.minX + 60, z = level.minZ + 60;
  // A Scorpion (ring and minimum ring), a Mantis (the circle it guards) and a Viper (under an Owl: setReach).
  view.update(['artillery', 'airdefence', 'atgm'].map((kind, i) => ({ id: i + 1, side: 0, kind, hp: 100, serial: i + 1, x: x + i * 12, z, prevX: x + i * 12, prevZ: z, heading: 0, prevHeading: 0, turret: 0, prevTurret: 0 })), 1);
  view.setReach((id) => (id === 3 ? 90 : 0));
  return view;
}

test('off takes the rings of a selection away at once and on brings them back; the selection mark stays', () => {
  const view = tankView();
  view.setSelection([1, 2, 3]);
  const all = triangles(view.group);
  view.setRangeCircles(false);
  const off = triangles(view.group);
  assert.ok(off > 0, 'the selection marks stay');
  assert.ok(off < all, `${off} < ${all}`);
  view.setRangeCircles(true);
  assert.equal(triangles(view.group), all);
  view.dispose();
});

test('off: what a Kestrel drone is aimed at is still drawn', () => {
  const view = tankView();
  view.setRangeCircles(false);
  view.setSelection([1]);
  const before = triangles(view.group);
  view.showAims([{ target: null, x: 100, z: 100 }]);
  view.setSelection([1]);
  assert.ok(triangles(view.group) > before);
  view.dispose();
});

test('off: the circles of aiming a Condor or a Vulture are still drawn', () => {
  const marks = createCondorMarks(fixtureLevel(), uniforms()); // no switch: it never hides
  marks.update({ rev: 1, marks: [{ x: 100, z: 100 }], rings: [{ x: 100, z: 100 }], route: null, dim: false });
  assert.ok(marks.group.getObjectByName('condor rings and route').geometry.drawRange.count > 0);
  marks.dispose();
});

test('a selected turret and HQ: off leaves the outline, without rings; on brings them back, with the same selection', () => {
  const view = createStructureView(fixtureLevel(), null, { uniforms: uniforms() });
  for (const kind of ['rocketTurret', 'hq']) {
    const s = { id: 200000, side: 0, kind, x: 100, z: 100, heading: 0, length: 8, width: 8, height: 3, hp: 500, built: 1, level: 1, upgrade: 0, ruin: false };
    view.setRangeCircles(true);
    view.update([s], s.id, 0);
    const all = triangles(view.group);
    view.setRangeCircles(false);
    view.update([s], s.id, 0);
    const off = triangles(view.group);
    assert.ok(off > 0 && off < all, `${kind}: 0 < ${off} < ${all}`);
    view.setRangeCircles(true);
    view.update([s], s.id, 0);
    assert.equal(triangles(view.group), all, kind);
  }
});
