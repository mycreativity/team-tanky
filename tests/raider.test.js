// Issue #429: the Fox (unit id raider; wiki Spec-2026-12-23-fox-design): six straight rockets in one burst, then a long reload in which it can only drive.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES, tubesOf } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS, hasTubes } from '../src/sim/kinds.js';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { matchBusy, orderAttack } from '../src/sim/combat.js';
import { checkDiff } from '../src/sim/rules_diff.js';
import { tooCloseText } from '../src/ui/hints.js';
import { rangeRings } from '../src/render/range_rings.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { encodeSnap, decodeSnap } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }); // flat: only distance counts
const nav = buildNavGrid(level);
const R = RULES.raider, LEASH = RULES.chaseLeash;

/** A match with a Fox of side 0 at (100, 100) and enemies [{kind, x, z}] of side 1 that hold their fire; the HQs far away. */
function field(enemies = [], seed = 5) {
  const m = hqMatch(level, nav, { mode: 'sandbox', seed, scrap: false });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const f = createTank({ id: 500, side: 0, kind: 'raider', x: 100, z: 100 });
  const foes = enemies.map((e, i) => Object.assign(createTank({ id: 501 + i, side: 1, kind: e.kind, x: e.x, z: e.z, heading: Math.PI }), { reload: 1e9 }));
  m.tanks = [f, ...foes];
  drainEvents(m);
  return { m, f, foes };
}
/** Steps for `s` seconds or until `until()`; returns the events, each with the match time it came at. */
function run(m, s, until = () => false) {
  const out = [];
  for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(m); for (const e of drainEvents(m)) out.push({ ...e, at: m.time, shooter: e.shooter }); if (until()) break; }
  return out;
}
const shotsOf = (events, id = 500) => events.filter((e) => e.type === 'shot' && e.id === id);

test('the Fox: a light raider of the wheeled extension, its own weapon row, no limit on how many', () => {
  const K = KINDS.raider;
  assert.deepEqual([K.buyAt, K.level, K.armour, K.weapon, K.code, K.max], ['extWheeled', 'light', 'light', 'rocket', 18, undefined]);
  assert.deepEqual([RULES.cost.raider, RULES.buildTime.raider, R.hp, R.speedFactor, RULES.vision.raider, R.minRange, R.range], [70000, 4, 60, 1.45, 60, 12, 40]);
  assert.deepEqual([R.salvo, R.salvoGap, R.damage, R.reload, R.splash, R.splashShare, R.revealTime], [6, 0.12, 8, 10, 2, 0.3, 2]);
  assert.deepEqual(RULES.damageTable.rocket, { light: 1, medium: 0.75, heavy: 1.5, building: 0.75 });
  assert.deepEqual(UNIT_KINDS.filter(hasTubes), ['raider']);
  assert.ok(R.speedFactor < RULES.buggy.speedFactor && R.speedFactor > RULES.light.speedFactor, 'between the Hare and the Jackal');
});

test('six rockets in under a second, then nothing for ten seconds, counted from the last rocket', () => {
  const { m } = field([{ kind: 'heavy', x: 125, z: 100 }]);
  const shots = shotsOf(run(m, 15));
  assert.equal(shots.length, 12, 'two bursts in 15 s');
  assert.ok(shots[5].at - shots[0].at < 1, `${shots[5].at - shots[0].at} s`);
  const pause = shots[6].at - shots[5].at;
  assert.ok(pause >= R.reload * (1 - RULES.reloadJitter) - 0.05 && pause <= R.reload * (1 + RULES.reloadJitter) + 0.05, `${pause} s`);
});

test('the damage of one burst on each armour, when every rocket hits', () => {
  for (const [kind, want] of [['heavy', 72], ['light', 36], ['buggy', 48]]) {
    const { m, foes } = field([{ kind, x: 120, z: 100 }]);
    m.rng = () => 0; // the lowest draw: every rocket hits
    run(m, 4);
    assert.ok(Math.abs(RULES[kind].hp - foes[0].hp - want) < 0.01, `${kind}: ${RULES[kind].hp - foes[0].hp}`);
  }
});

test('the rockets fly straight, blast what stands beside the target, and none of the own side', () => {
  const { m, foes, f } = field([{ kind: 'heavy', x: 120, z: 100 }, { kind: 'buggy', x: 120, z: 104.5 }]);
  const own = createTank({ id: 600, side: 0, kind: 'buggy', x: 120, z: 95.5 }); own.reload = 1e9; own.droneAt = 1e9; m.tanks.push(own);
  m.rng = () => 0;
  orderAttack(m, 0, [f.id], foes[0].id);
  const shots = shotsOf(run(m, 4));
  assert.ok(shots.length === 6 && shots.every((s) => s.arc === 0), 'arc 0: a Mantis lets them pass');
  assert.equal(own.hp, RULES.buggy.hp, 'no harm to the own side');
  const far = field([{ kind: 'heavy', x: 120, z: 100 }, { kind: 'buggy', x: 120, z: 112 }]);
  far.m.rng = () => 0; orderAttack(far.m, 0, [500], far.foes[0].id); run(far.m, 4);
  assert.equal(far.foes[1].hp, RULES.buggy.hp, 'outside the blast');
});

test('a Mantis does not shoot at them', () => {
  const { m, foes } = field([{ kind: 'airdefence', x: 122, z: 104 }, { kind: 'heavy', x: 122, z: 100 }]);
  Object.assign(foes[0], { deploy: 2, unfold: 1, wantDeploy: true, reload: 0 });
  m.rng = () => 0;
  const events = run(m, 4);
  assert.equal(shotsOf(events).length, 6);
  assert.equal(events.filter((e) => e.type === 'intercept' || e.type === 'launch').length, 0);
  assert.equal(foes[0].rockets, RULES.airdefence.rockets, 'every Mantis rocket is still there');
});

test('a burst that is cut off costs the full reload too', () => {
  const { m, f, foes } = field([{ kind: 'heavy', x: 125, z: 100 }]);
  run(m, 4, () => f.burst?.left === 3);
  assert.equal(f.burst.left, 3);
  foes[0].x = 190; foes[0].prevX = 190; // out of range
  run(m, 0.3);
  assert.equal(f.burst, null);
  assert.ok(f.reload > 8, `${f.reload} s to go`);
  assert.equal(tubesOf(f), 0, 'the launcher is empty, not half full');
});

test('it drives during the whole reload, and the launcher counts its rockets', () => {
  const { m, f } = field([{ kind: 'heavy', x: 125, z: 100 }]);
  assert.equal(tubesOf(f), 6);
  run(m, 4, () => f.burst?.left === 2);
  assert.equal(tubesOf(f), 2);
  run(m, 2, () => !f.burst);
  assert.equal(tubesOf(f), 0);
  orderMove(m, 0, [f.id], 60, 100);
  const x = f.x; run(m, 5);
  assert.ok(x - f.x > 15, `${(x - f.x).toFixed(0)} m in 5 s, the half turn included`);
  run(m, 6);
  assert.equal(tubesOf(f), 6, 'full again');
});

test('both players see the rockets in it, a remembered one shows them as last seen', () => {
  const { m, f, foes } = field([{ kind: 'heavy', x: 125, z: 100 }]);
  const seen = (side) => decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, [], 0, side)))).tanks.find((t) => t.id === f.id);
  const memory = createFogMemory(1);
  assert.deepEqual([seen(0).aboard, seen(1).aboard], [6, 6]);
  run(m, 4, () => f.burst?.left === 4);
  assert.deepEqual([seen(0).aboard, seen(1).aboard], [4, 4]);
  run(m, 2, () => !f.burst);
  assert.deepEqual([seen(0).aboard, seen(1).aboard], [0, 0]);
  memory.update(m);
  f.x = 20; f.z = 20; f.prevX = 20; f.prevZ = 20; f.reload = 0; f.revealUntil = undefined; // away in the fog, loaded again, its last shot long ago
  foes[0].x = foes[0].prevX = 300; // and nobody looks at where it stood (seen empty, the memory would go)
  memory.update(m);
  assert.equal(memory.ghosts.find((g) => g.id === f.id)?.aboard, 0);
});

test('it fires from 12 to 40 m: nothing just inside or just outside, by itself or on an order', () => {
  for (const order of [false, true]) for (const [d, fires] of [[R.minRange - 0.3, false], [R.minRange + 0.3, true], [R.range - 0.3, true], [R.range + 0.5, false]]) {
    const { m, f, foes } = field([{ kind: 'heavy', x: 100 + d, z: 100 }]);
    RULES.chaseLeash = 0; // it stays where it is: only the distance counts
    if (order) orderAttack(m, 0, [f.id], foes[0].id);
    const shots = shotsOf(run(m, 1, () => f.x !== 100)); // an order from too far off makes it drive
    RULES.chaseLeash = LEASH;
    assert.equal(shots.length > 0, fires, `${d} m${order ? ', ordered' : ''}`);
  }
});

test('an enemy inside the minimum is left for one in reach; with an order on it too', () => {
  for (const order of [false, true]) {
    const { m, f, foes } = field([{ kind: 'buggy', x: 106, z: 100 }, { kind: 'heavy', x: 125, z: 106 }]);
    if (order) orderAttack(m, 0, [f.id], foes[0].id);
    const shots = shotsOf(run(m, 3));
    assert.equal(shots.length, R.salvo); assert.ok(shots.every((s) => s.target === foes[1].id), 'all at the Bison');
  }
});

test('a burst stops when its target comes inside the minimum, and the full reload starts', () => {
  const { m, f, foes } = field([{ kind: 'heavy', x: 125, z: 100 }]);
  run(m, 4, () => f.burst?.left === 3);
  foes[0].x = foes[0].prevX = 108;
  assert.equal(shotsOf(run(m, 1)).length, 0);
  assert.equal(f.burst, null); assert.ok(f.reload > 7, `${f.reload} s`);
});

test('the player sees the minimum as on a Beetle: the inner ring and the refusal of an order', () => {
  assert.deepEqual(rangeRings('raider'), { max: 40, min: 12, foot: false });
  assert.equal(tooCloseText([1], { x: 5, z: 0 }, [{ id: 1, kind: 'raider', x: 0, z: 0 }]), `Too close: Fox cannot fire inside ${R.minRange} m`);
  assert.equal(tooCloseText([1], { x: 20, z: 0 }, [{ id: 1, kind: 'raider', x: 0, z: 0 }]), null);
});

test('/admin cannot set the minimum at or above the maximum', () => {
  assert.deepEqual(checkDiff({ raider: { minRange: 40 } }, RULES).problems, ['raider.minRange must be less than raider.range']);
  assert.deepEqual(checkDiff({ raider: { minRange: 8, range: 35 } }, RULES).problems, []);
});

test('the launcher comes up before the first rocket, stays up for the burst and sinks back level; both players see it', () => {
  const { m, f } = field([{ kind: 'heavy', x: 125, z: 100 }]);
  assert.equal(f.unfold, 0);
  const seen = () => decodeSnap(JSON.parse(JSON.stringify(encodeSnap(m, [], 0, 1)))).tanks.find((t) => t.id === f.id).unfold;
  const lift = run(m, 2, () => f.unfold > 0.4);
  assert.equal(shotsOf(lift).length, 0, 'no rocket on the way up');
  assert.ok(Math.abs(seen() - f.unfold) < 0.001);
  const first = shotsOf(run(m, 2, () => f.burst))[0];
  assert.ok(first && f.unfold === 1);
  assert.ok(first.at >= R.liftTime, `${first.at} s`);
  while (f.burst) { assert.equal(f.unfold, 1); stepMatch(m); }
  drainEvents(m);
  run(m, 0.1); assert.ok(f.unfold < 1 && f.unfold > 0, 'on its way down');
  assert.ok(matchBusy(m), 'the match keeps stepping while it moves');
  run(m, 2 * R.liftTime + 0.1);
  assert.equal(f.unfold, 0);
});

test('with nothing in reach the launcher stays level, also while it drives', () => {
  const { m, f } = field([{ kind: 'heavy', x: 200, z: 100 }]);
  orderMove(m, 0, [f.id], 80, 100);
  run(m, 3, () => { assert.equal(f.unfold, 0); return false; });
});
