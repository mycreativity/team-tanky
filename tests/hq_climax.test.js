// How an HQ goes up (#355, src/render/hq_climax.js): the blasts in their order and place, and what the camera does with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { BLAST_SIZES } from '../src/render/blast_sizes.js';
import { BEATS, BIG_AT, FIRES, GLIDE, SHAKE, beatsDue, besideCard, createShake, felt, firesOf, glidePoint, glideReach, glideSeconds, glideWidth } from '../src/render/hq_climax.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { createCameraRig } = await import('../src/render/camera_rig.js');
const { viewAxes } = await import('../src/render/view_yaw.js');
const THREE = await import('three');
import { RULES } from '../src/sim/rules.js';
import { extensionSpot } from '../src/sim/structures.js';
const HQ = { x: 100, z: 60, heading: Math.PI / 2 };

test('small blasts run along the HQ, then one big one takes it; no two look alike', () => {
  const small = BEATS.slice(0, -1), big = BEATS.at(-1);
  assert.deepEqual([big.t, big.size], [BIG_AT, 1]);
  assert.ok(small.length >= 4 && small.every((b, i) => !b.big && b.t < BIG_AT && (i === 0 || b.t > small[i - 1].t)));
  assert.equal(small[0].t, 0, 'the first at once');
  assert.ok(small.every((b) => b.size * 3 < big.size), 'nothing before it comes near the big one');
  assert.equal(new Set(small.map((b) => `${b.turn} ${b.flip}`)).size, small.length);
});

test('beatsDue: each blast once at any frame rate, at its place in the world, less for an HQ that was still rising', () => {
  for (const step of [1 / 60, 1 / 25, 0.7, 5]) {
    const out = [];
    let from = -1;
    for (let t = 0; t < 4 + step; t += step) { beatsDue(HQ, from, t, 1, out); from = t; }
    assert.deepEqual(out.map((b) => b.t), BEATS.map((b) => b.t), `steps of ${step} s`);
  }
  const all = beatsDue(HQ, -1, Infinity);
  assert.ok(all.every((b) => Math.hypot(b.x - HQ.x, b.z - HQ.z) < 9 && b.hq.x === HQ.x && b.hq.z === HQ.z));
  const first = BEATS[0]; // heading 90 degrees: ahead is +z, the right is -x
  assert.ok(Math.abs(all[0].x - (HQ.x - first.v)) < 1e-9 && Math.abs(all[0].z - (HQ.z + first.u)) < 1e-9);
  const half = beatsDue(HQ, -1, Infinity, 0.3);
  assert.ok(half.every((b, i) => b.up <= all[i].up * 0.3 + 1e-9 && b.size < all[i].size * 0.7 && b.size >= all[i].size * 0.5));
});

test('the ruin burns from the big blast on, on top of its pile, wherever the HQ faces', () => {
  const beats = beatsDue(HQ, -1, Infinity);
  assert.ok(beats.slice(0, -1).every((b) => !b.fires), 'not before it is a ruin');
  assert.deepEqual(beats.at(-1).fires, firesOf(HQ));
  assert.ok(FIRES.length >= 2 && FIRES.every((f) => f.up > 2.5 && f.up < 6), 'above the rubble, not inside it');
  const f = FIRES[0], [at] = firesOf(HQ); // heading 90 degrees: ahead is +z, the right is -x
  assert.ok(Math.abs(at.x - (HQ.x - f.v)) < 1e-9 && Math.abs(at.z - (HQ.z + f.u)) < 1e-9);
});

test('the view keeps its width when it shows the whole blast, looks past the HQ, and a blast is felt less the further away it is', () => {
  assert.deepEqual([40, 90, 200].map((w) => glideWidth(w)), [GLIDE.min, 90, GLIDE.max]);
  const big = BLAST_SIZES.hq.fire / JSON.parse(readFileSync(new URL('../assets/effects/explosion.json', import.meta.url))).films.hq.fire; // metres across its whole picture
  assert.ok(big > 40 && GLIDE.min * (390 / 844) > big * 0.7, 'the fire fits under the top of a phone screen');
  for (const yaw of [0, Math.PI, -Math.PI / 2]) { // whichever way the player looks, the HQ stands lower on the screen, on its middle line
    const rig = createCameraRig(844 / 390, { minX: 0, minZ: 0, maxX: 400, maxZ: 400 }, { yaw }), hq = { x: 200, z: 200 };
    Object.assign(rig.focus, glidePoint(hq, viewAxes(yaw))); rig.viewWidth = 90; rig.update();
    const p = new THREE.Vector3(hq.x, 0, hq.z).project(rig.camera);
    assert.ok(Math.abs(p.x) < 1e-6 && p.y < -0.2 && p.y > -0.7, `at ${p.y.toFixed(2)} of the half height`);
  }
  const at = (x) => felt({ x, z: 0 }, { x: 0, z: 0 }, 80);
  assert.equal(at(0), 1);
  assert.equal(at(40), 1, 'at the edge of the picture still whole');
  assert.ok(at(90) < 1 && at(90) > 0 && at(100) < at(90));
  assert.equal(at(200), 0);
});

test('#400: a hall may stand up to 24 m from the HQ, and goes up in the picture wherever that is; the fire of the HQ is cut no more than without it', () => {
  const RISES = 30, reach = RULES.build.hallRadius; // metres: how high the HQ's fire stands
  for (const [w, h] of [[844, 390], [667, 375]]) for (const yaw of [0, Math.PI, -Math.PI / 2]) {
    const axes = viewAxes(yaw), hq = { x: 200, z: 200 }, rig = createCameraRig(w / h, { minX: 0, minZ: 0, maxX: 400, maxZ: 400 }, { yaw });
    const look = (halls, zoom = 60) => { const k = glideReach(hq, halls, axes); Object.assign(rig.focus, glidePoint(hq, axes, 0, k)); rig.viewWidth = glideWidth(zoom, k); rig.update(); return k; };
    const at = (x, y, z) => new THREE.Vector3(x, y, z).project(rig.camera), top = () => at(hq.x, RISES, hq.z).y;
    assert.equal(look([]), 0);
    const plain = top(), focus = { ...rig.focus }, width = rig.viewWidth;
    const dir = Math.round(Math.atan2(axes.fz, axes.fx) / (Math.PI / 2)); // the HQ's front, up the screen
    for (const d of [dir, dir + 2]) { // the own HQ and the enemy's, the halls against them: the view of #355
      assert.equal(look(['extWheeled', 'extTracked'].map((kind) => extensionSpot({ ...hq, dir: d }, kind))), 0);
      assert.deepEqual([{ ...rig.focus }, rig.viewWidth], [focus, width]);
    }
    for (let a = 0; a < 360; a += 5) {
      const u = Math.cos(a * Math.PI / 180), v = Math.sin(a * Math.PI / 180), hall = { x: hq.x + reach * (u * axes.fx + v * axes.rx), z: hq.z + reach * (u * axes.fz + v * axes.rz) };
      const k = look([hall]), p = at(hall.x, 3, hall.z), say = `${w} x ${h}, looking ${yaw.toFixed(1)}, a hall at ${a} degrees`;
      assert.ok(Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.95, `${say}: at ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`);
      assert.ok(top() < plain + 0.05, `${say}: the fire stands at ${top().toFixed(2)}, without halls at ${plain.toFixed(2)}`);
      if (u >= 0) assert.equal(k, 0, `${say}: behind the HQ, as before`);
      assert.ok(rig.viewWidth <= GLIDE.max);
    }
  }
});

test('the shake: up to its share of the width, dying out in SHAKE.seconds; a small blast does not calm the big one', () => {
  const shake = createShake(), out = { x: 9, y: 9 };
  assert.equal(shake.at(0, out), false);
  assert.deepEqual(out, { x: 0, y: 0 }, 'nothing has blown up');
  const most = (from, to) => { let m = 0; for (let t = from; t < to; t += 1 / 60) { shake.at(t, out); m = Math.max(m, Math.hypot(out.x, out.y)); } return m; };
  shake.kick(10, SHAKE.big);
  assert.equal(shake.at(10, out), true);
  const early = most(10, 10.25), late = most(10.25, 10.75);
  assert.ok(early > SHAKE.big * 0.6 && early <= SHAKE.big * Math.SQRT2);
  assert.ok(late < early * 0.6, 'heavy at once, then still');
  assert.equal(shake.at(10 + SHAKE.seconds, out), false);
  shake.kick(20, SHAKE.big); shake.kick(20.05, SHAKE.small);
  assert.ok(most(20.05, 20.3) > SHAKE.small * 2);
  shake.kick(30, SHAKE.small); shake.kick(30.1, SHAKE.big);
  assert.ok(most(30.1, 30.3) > SHAKE.big * 0.6, 'a bigger one takes over');
  shake.kick(40, 0); // too far away to feel
  assert.equal(shake.at(40.1, out), false);
  shake.kick(50, SHAKE.big); shake.stop();
  assert.equal(shake.at(50.1, out), false);
});

test('camera rig: a nudge moves the picture along the screen and nothing else; the next update puts it back', () => {
  for (const yaw of [0, -Math.PI / 2]) {
    const rig = createCameraRig(844 / 390, { minX: 0, minZ: 0, maxX: 300, maxZ: 300 }, { yaw });
    rig.focus.x = 150; rig.focus.z = 150; rig.viewWidth = 80;
    rig.update();
    const was = rig.camera.position.clone(), look = rig.camera.quaternion.clone();
    const e = rig.camera.matrixWorld.elements.slice(), moved = () => rig.camera.position.clone().sub(was);
    rig.nudge(0.01, 0);
    assert.ok(Math.abs(moved().length() - 0.8) < 1e-9, '1 % of 80 m');
    assert.ok(Math.abs(moved().y) < 1e-9 && moved().x * e[0] + moved().z * e[2] > 0.79, 'to the right of the screen');
    rig.update();
    assert.ok(moved().length() < 1e-9);
    rig.nudge(0, 0.01);
    assert.ok(moved().y > 0.4 && Math.abs(moved().x * e[0] + moved().z * e[2]) < 1e-9, 'up the screen');
    assert.ok(rig.camera.quaternion.equals(look) && rig.focus.x === 150 && rig.focus.z === 150);
    assert.ok(Math.abs(rig.camera.matrixWorld.elements[13] - rig.camera.position.y) < 1e-9, 'ready to draw');
  }
});

test('the card of the result comes: the ruin moves to the middle of the side the card leaves free, whichever way the view looks', () => {
  const [from, to] = [29 / 844, 447 / 844]; // J09's card on a phone (screens/result/result.css)
  const share = besideCard(from, to);
  assert.ok(Math.abs(0.5 + share - (to + 1) / 2) < 1e-9, `at ${0.5 + share} of the width`);
  assert.ok(Math.abs(0.5 + besideCard(1 - to, 1 - from) - (1 - (to + 1) / 2)) < 1e-9, 'a card on the right: the other way round');
  assert.ok(Math.abs(0.5 + besideCard(29 / 667, 447 / 667) - (1 + 447 / 667) / 2) < 1e-9, 'also on the smallest phone, where a third of the width is free (#425)');
  assert.equal(besideCard(0.2, 0.8), 0, 'a card in the middle leaves no side: the view stays');
  assert.equal(besideCard(NaN, NaN), 0, 'no card measured');
  for (const yaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
    const rig = createCameraRig(844 / 390, { minX: 0, minZ: 0, maxX: 300, maxZ: 300 }, { yaw }), hq = { x: 150, z: 150 };
    rig.viewWidth = 90;
    Object.assign(rig.focus, glidePoint(hq, viewAxes(yaw), share * 90));
    rig.update();
    const seen = new THREE.Vector3(hq.x, 0, hq.z).project(rig.camera), x = (seen.x + 1) / 2;
    assert.ok(x > to + 0.1 && x < 0.9, `looking ${yaw}: the HQ stands at ${x.toFixed(2)} of the width, the card ends at ${to.toFixed(2)}`);
  }
});

test('a view that could not go at once (a finger on the screen) is still there by the big blast, and never jumps', () => {
  assert.equal(glideSeconds(0), GLIDE.seconds);
  for (const b of BEATS) assert.ok(glideSeconds(b.t) >= GLIDE.least && glideSeconds(b.t) <= GLIDE.seconds && (b.t + glideSeconds(b.t) <= BIG_AT + 0.25 || b.big), `from ${b.t} s: ${glideSeconds(b.t)}`);
});
