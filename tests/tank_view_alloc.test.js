// The towing path of tank_view.js allocates nothing per frame (issue #59): a salvage tank tows a wreck, update() runs many
// frames, and the heap does not grow with the frames. The pose functions' optional `out` gives the same numbers as without.
import test from 'node:test';
import assert from 'node:assert/strict';
import inspector from 'node:inspector';
import { register } from 'node:module';
import { fixtureLevel } from './helpers/level_fixture.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { createTankView } = await import('../src/render/tank_view.js');
const { tankPose, towedPose } = await import('../src/render/tank_pose.js');
const { bakeAt } = await import('../src/render/props_layout.js');

test('the pose functions give the same numbers into a reused object', () => {
  const level = fixtureLevel();
  const heightAt = (x, z) => 0.002 * x + 0.001 * z * z * 0.01;
  const u = { id: 3, kind: 'salvage', x: 60, z: 90, prevX: 58, prevZ: 89, heading: 0.9, prevHeading: 0.5, turret: 1.4, prevTurret: 1.1,
    tow: { id: 8, side: 0, kind: 'heavy', x: 55, z: 88, prevX: 54, prevZ: 87.5, heading: 0.7, prevHeading: 0.4, turret: 0.8, lift: 0.4 } };
  const size = { length: 6, width: 3.2 }, out = {}, tout = {}, bout = {};
  for (const alpha of [0, 0.37, 1]) {
    assert.deepEqual(structuredClone(tankPose(u, alpha, heightAt, size, out)), tankPose(u, alpha, heightAt, size));
    assert.deepEqual({ ...towedPose(u, alpha, tout) }, towedPose(u, alpha));
    assert.deepEqual({ ...bakeAt(level, 60 + alpha, 90, bout) }, bakeAt(level, 60 + alpha, 90));
  }
  assert.equal(towedPose({ id: 1 }, 1, tout), null);
});

// Note: createTankView gets no models here, so the hook block (tank_view.js, the hook/hitch vectors) and drawCable never run;
// they already reuse their vectors. What is measured is the pose, bake and wreck path of update().
/** Bytes allocated per update() frame, by V8's sampling heap profiler (counting the objects a scavenge has already freed). */
async function bytesPerFrame(towing, N = 20000) {
  const level = fixtureLevel();
  const stage = { shadows: 'off', addMover() { return () => {}; }, invalidateShadow() {}, staticCaster() {} };
  const view = createTankView(stage, level, null);
  const x = level.minX + 120, z = level.minZ + 100;
  const unit = { id: 1, side: 0, kind: 'salvage', hp: 100, x, z, prevX: x, prevZ: z, heading: 0.3, prevHeading: 0.3, turret: 0.3,
    tow: towing ? { id: 9, side: 1, kind: 'heavy', x: x - 5, z, prevX: x - 5, prevZ: z, heading: 0.3, prevHeading: 0.3, turret: 0.3, lift: 1 } : undefined };
  const units = [unit];
  const frame = (i) => { // the tank drives on, the load follows
    unit.x = x + 0.01 * i; unit.prevX = unit.x;
    if (unit.tow) { unit.tow.x = unit.x - 5; unit.tow.prevX = unit.tow.x; }
    view.update(units, 0.5);
  };
  for (let i = 0; i < 3000; i++) frame(i); // warm up: the wreck is built, the JIT has run
  const session = new inspector.Session();
  session.connect();
  const post = (m, p) => new Promise((res, rej) => session.post(m, p, (e, r) => (e ? rej(e) : res(r))));
  await post('HeapProfiler.startSampling', { samplingInterval: 64, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  for (let i = 0; i < N; i++) frame(i);
  const { profile } = await post('HeapProfiler.stopSampling');
  session.disconnect();
  let total = 0;
  (function walk(n) { total += n.selfSize; n.children.forEach(walk); })(profile.head);
  view.dispose();
  return total / N;
}

// Byte counts depend on the CPU and the V8 build: on the arm64 laptop the tow adds about 835 bytes, on the x86 CI runner
// about 1300 (before #59 it added about 1700 on the laptop). So this measurement is opt-in: run it with
// `TANKY_ALLOC_TEST=1 node --test tests/tank_view_alloc.test.js` on the laptop. The parity test above runs everywhere.
const measure = process.env.TANKY_ALLOC_TEST === '1';
test('a salvage tank towing a wreck: update() allocates next to nothing more than without the tow', { skip: !measure && 'opt-in: byte counts depend on CPU and V8 build; set TANKY_ALLOC_TEST=1' }, async () => {
  // Noise (JIT tiers, a GC mid-run) only ever adds bytes, so each case is measured a few times and the minimum is compared.
  const REPS = 3;
  let without = Infinity, towing = Infinity;
  for (let r = 0; r < REPS; r++) {
    without = Math.min(without, await bytesPerFrame(false));
    towing = Math.min(towing, await bytesPerFrame(true));
  }
  console.log(`# update(): ${without.toFixed(0)} bytes/frame without a tow, ${towing.toFixed(0)} towing (min of ${REPS}; the tow adds ${(towing - without).toFixed(0)}; before #59 it added about 1700: a wreck record, three pose results with their normals, a bake result, closures)`);
  // What is left is V8 boxing doubles (heightAt's returns), not objects; a regression to per-frame objects adds well over 1 KB.
  assert.ok(towing - without < 1000, `the tow adds ${(towing - without).toFixed(0)} bytes per frame`);
});
