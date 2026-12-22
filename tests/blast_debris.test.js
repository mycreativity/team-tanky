// The big pieces an explosion throws (#355, src/render/blast_debris.js): they fly out all round, come down once, lie half in the ground and stay; one draw call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./helpers/three_loader.mjs', import.meta.url);
const { DEBRIS, PIECES_MAX, TRAIL_FROM, TRAIL_STEP, createDebris } = await import('../src/render/blast_debris.js');
const { FX_PRESET, SPEC, TRAIL_LIFE, createFx, emitDebrisTrail, poolAlive, stepFx } = await import('../src/render/combat_fx.js');
const THREE = await import('three');

const dice = (seed = 11) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const slope = (x) => 2 + 0.05 * x;
function rig(opts = {}) {
  const trails = [], landed = [];
  const debris = createDebris({ groundAt: slope, rand: dice(), emit: { trail: (...a) => trails.push(a), land: (...a) => landed.push(a) }, ...opts });
  return { debris, trails, landed, run(seconds, fps = 30) { for (let t = 0; t < seconds; t += 1 / fps) debris.update(1 / fps); } };
}

test('a big blast throws its pieces all round; each comes down once and stays lying half in the ground', () => {
  const { debris, landed, run } = rig();
  assert.equal(debris.flying, false);
  assert.equal(debris.mesh.visible, false, 'nothing to draw before the first blast');
  debris.burst(100, slope(100), 50, DEBRIS.big);
  assert.equal(debris.flying, true);
  const start = debris.pieces;
  assert.equal(start.length, DEBRIS.big.count);
  const quarters = new Set(start.map((p) => `${p.x > 100}${p.z > 50}`));
  assert.equal(quarters.size, 4);
  run(1);
  assert.ok(debris.pieces.filter((p) => p.y > slope(p.x) + 3).length > 5, 'a second later many are still in the air');
  run(4);
  assert.equal(debris.flying, false, 'down before the card comes');
  assert.equal(landed.length, DEBRIS.big.count, 'no bounce');
  for (const p of debris.pieces) {
    const far = Math.hypot(p.x - 100, p.z - 50);
    assert.ok(far > 6 && far < 60, `${far.toFixed(0)} m away`);
    assert.ok(Math.abs(p.y - slope(p.x)) < 0.6, 'on the ground, not over it');
  }
  const was = debris.pieces;
  run(2);
  assert.deepEqual(debris.pieces, was, 'they stay');
});

test('few big ones and many small; only the big ones trail smoke', () => {
  const { debris, trails, run } = rig();
  debris.burst(0, 2, 0, DEBRIS.big);
  const sizes = debris.pieces.map((p) => p.size), big = sizes.filter((s) => s >= TRAIL_FROM).length;
  assert.ok(big >= 2 && big < sizes.length / 2, `${big} big ones of ${sizes.length}`);
  run(5);
  assert.ok(trails.length > 20 && trails.length < 320, `${trails.length} puffs`);
  assert.ok(trails.every(([, , , size]) => size >= TRAIL_FROM));
  const small = rig();
  small.debris.burst(0, 2, 0, DEBRIS.small);
  small.run(4);
  assert.equal(small.trails.length, 0);
});

test('on a phone the smoke behind a piece is gone sooner, before it is at its widest; the laptop keeps the whole trail', () => {
  const trail = (preset) => { // 60 puffs of one flight: how many are born, when the last one goes and how wide one gets
    const fx = createFx(FX_PRESET[preset]), { kind, size } = fx.matte;
    for (let k = 0, rand = dice(); k < 60; k++) emitDebrisTrail(fx, k * TRAIL_STEP, 8, 0, 4, rand);
    const born = poolAlive(fx.matte);
    let seconds = 0, widest = 0;
    for (; poolAlive(fx.matte) > 0 && seconds < 10; seconds += 1 / 30) { stepFx(fx, 1 / 30, dice()); size.forEach((s, i) => { if (kind[i] >= 0) widest = Math.max(widest, s); }); }
    return { born, seconds, widest };
  };
  const full = SPEC.smoke.life[1], high = trail('high');
  assert.equal(high.born, 60);
  assert.ok(high.seconds > 0.9 * full && high.seconds < full + 0.1, `high: ${high.seconds.toFixed(1)} s`);
  for (const preset of ['medium', 'low']) {
    const phone = trail(preset);
    assert.ok(Math.abs(phone.born / 60 - FX_PRESET[preset].scale) < 0.15, `${preset}: ${phone.born} puffs`);
    assert.ok(phone.seconds > 0.85 * TRAIL_LIFE * full && phone.seconds < TRAIL_LIFE * full + 0.1, `${preset}: ${phone.seconds.toFixed(1)} s`);
    assert.ok(phone.widest < 0.75 * high.widest, `${preset}: ${phone.widest.toFixed(1)} m wide against ${high.widest.toFixed(1)}`);
  }
});

test('one instanced mesh for all of them: the oldest is thrown again, and a new match starts clean', () => {
  const { debris, run } = rig();
  for (let k = 0; k < 4; k++) debris.burst(k * 50, 2, 0, DEBRIS.big);
  assert.ok(debris.pieces.length <= PIECES_MAX);
  assert.ok(debris.mesh.isInstancedMesh && debris.mesh.count === PIECES_MAX);
  assert.ok(debris.mesh.geometry.attributes.position.count / 3 <= 24, 'triangles a piece');
  assert.ok(debris.mesh.instanceColor, 'the colours are there from the start: the shader compiled ahead of the battle is the one that draws');
  run(0.5);
  debris.reset();
  assert.equal(debris.flying, false);
  assert.equal(debris.pieces.length, 0);
  assert.equal(debris.mesh.visible, false);
  const m = new THREE.Matrix4();
  for (let i = 0; i < PIECES_MAX; i++) { debris.mesh.getMatrixAt(i, m); assert.equal(m.determinant(), 0); }
  debris.dispose();
});

test('the frame rate does not change where they fall much, and a page that was hidden does not break them', () => {
  const at = (fps) => { const { debris, run } = rig(); debris.burst(0, 2, 0, DEBRIS.big); run(6, fps); return debris.pieces; };
  const a = at(60), b = at(25);
  a.forEach((p, i) => assert.ok(Math.hypot(p.x - b[i].x, p.z - b[i].z) < 2.5));
  const { debris } = rig();
  debris.burst(0, 2, 0, DEBRIS.big);
  debris.update(0); debris.update(NaN);
  for (let k = 0; k < 90; k++) debris.update(0.1); // combat_view.js hands in at most 0.1 s
  assert.equal(debris.flying, false);
});
