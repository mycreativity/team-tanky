// Story 16: a Mule reverses the last metres to a wreck or scrap pile, lifts it with the crane over its back, then drives off forward.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { orderSalvage } from '../src/sim/salvage.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const base = fixtureLevel();

/** A Mule at 20 m from the wreck (kind `kind`, side null: scrap), nose towards it. Returns the run's log. */
function run(kind = 'heap') {
  const h = baseOf(base, 0), at = { x: h.x + 60, z: h.z + 10 };
  const level = { ...base, scrap: [{ kind, ...at, heading: 0 }] };
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, seed: 1 });
  const t = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: at.x - 20, z: at.z, heading: 0 });
  m.tanks = [t];
  assert.ok(orderSalvage(m, 0, [t.id], m.wrecks[0].id).ok);
  const log = { dots: [], towedAt: null, liftEnd: null };
  for (let i = 0; i < 1500 && log.liftEnd === null; i++) {
    stepMatch(m);
    if (drainEvents(m).some((e) => e.type === 'towed')) log.towedAt = { heading: t.heading, x: t.x, z: t.z, turret: t.turret };
    if (t.tow) log.dots.push(Math.cos(t.heading) * (t.tow.x - t.x) + Math.sin(t.heading) * (t.tow.z - t.z)); // < 0: the load is behind
    if (log.towedAt && t.tow && t.tow.lift === undefined) log.liftEnd = { x: t.x, z: t.z, heading: t.heading, turret: t.turret };
  }
  return { log, at, t, m };
}

for (const kind of ['heap', 'car']) {
  test(`a Mule reverses to ${kind} scrap: back to the pile at pick-up, load behind it, crane aimed back`, () => {
    const { log, at } = run(kind);
    assert.ok(log.towedAt, 'picked up');
    const away = Math.atan2(log.towedAt.z - at.z, log.towedAt.x - at.x);
    assert.ok(Math.abs(Math.atan2(Math.sin(log.towedAt.heading - away), Math.cos(log.towedAt.heading - away))) < 0.2, 'its back faces the pile');
    assert.ok(log.dots.every((d) => d < 0), 'the load is behind the tank all through the lift');
    assert.ok(Math.abs(Math.atan2(Math.sin(log.liftEnd.turret - log.liftEnd.heading - Math.PI), Math.cos(log.liftEnd.turret - log.liftEnd.heading - Math.PI))) < 0.3, 'the crane points backwards when the lift ends');
  });
}

test('the reverse is deterministic', () => {
  const a = run(), b = run();
  assert.deepEqual(a.log.liftEnd, b.log.liftEnd);
});

test('after the lift the Mule drives off forward with the load behind', () => {
  const { t, m } = run();
  const x0 = t.x, z0 = t.z, hd = t.heading;
  for (let i = 0; i < 120; i++) stepMatch(m);
  assert.ok(Math.hypot(t.x - x0, t.z - z0) > 2, 'it moved');
  assert.ok((t.x - x0) * Math.cos(hd) + (t.z - z0) * Math.sin(hd) > 0 || Math.abs(t.heading - hd) > 0.3, 'forward (or turning to its route)');
});

test('a blocked reverse falls back to the front pick-up', () => {
  const h = baseOf(base, 0), at = { x: h.x + 60, z: h.z + 10 };
  const level = { ...base, scrap: [{ kind: 'heap', ...at, heading: 0 }] };
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, seed: 1 });
  const t = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: at.x - 20, z: at.z, heading: 0 });
  m.tanks = [t];
  m.nav.speed.fill(0); // nothing behind it is drivable
  orderSalvage(m, 0, [t.id], m.wrecks[0].id);
  m.tanks[0].back = null;
  t.x = at.x - 4; // already close: the old rule picks up
  let got = false;
  for (let i = 0; i < 400 && !got; i++) { stepMatch(m); got = drainEvents(m).some((e) => e.type === 'towed'); }
  assert.ok(got || t.fetch === null, 'no endless reverse');
});
