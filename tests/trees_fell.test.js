// Destructible trees (issue #33, src/sim/trees.js): the Bison fells sparse pines for a real shortcut and waits until
// they are down, a falling pine takes the next in its fall line, a missed cannon or mortar shell fells a pine (#175), a fallen pine
// gives no cover and blocks nothing, the other kinds never fell, woods stay blocked, and all of it is deterministic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from '../tools/level_fixture.js';
import { buildNavGrid, cellIndex, fellRegions, regionAt, relabelRegions } from '../src/world/navgrid.js';
import { baseOf, createMatch, stepMatch, drainEvents, orderMove } from '../src/sim/match.js';
import { orderPlace, structureMaxHp } from '../src/sim/structures.js';
import { BASE_HQ } from '../src/world/level.js';
import { createTank, planRoute, SIM_DT } from '../src/sim/drive.js';
import { findNavPath } from '../src/sim/navpath.js';
import { amongTrees, fireShell, matchBusy } from '../src/sim/combat.js';
import { fellAt, fellableIds, isFellable, shellFells } from '../src/sim/trees.js';
import { salvageNav } from '../src/sim/salvage.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS } from '../src/sim/kinds.js';

const PINE = 'pine_dense_a';
const HEAVY = { uphillK: RULES.heavy.uphillK, waterFactor: 1, fell: true };

/** A cliff wall across the island at x 236-244 with a 20 m gap at z 130-150 closed by two pines, open again north of `top`. */
function wallLevel(top, extra = []) {
  return fixtureLevel({
    cliffs: [{ x0: 236, x1: 244, z0: 0, z1: 130 }, { x0: 236, x1: 244, z0: 150, z1: top }],
    props: [{ kind: PINE, x: 240, z: 137 }, { kind: PINE, x: 240, z: 143 }, ...extra],
  });
}

function matchOn(level, opts = {}) {
  return createMatch(level, buildNavGrid(level), { opening: false, combat: false, scrap: false, ...opts });
}

function addTank(match, kind, x, z, heading = 0, side = 0) {
  const t = createTank({ id: match.nextId++, side, kind, x, z, heading });
  match.tanks.push(t);
  return t;
}

/** Steps until `done(match)` or `seconds` pass; returns every event with the match time after its step. */
function run(match, seconds, done = () => false) {
  const out = [];
  for (let i = 0; i < seconds / SIM_DT && !done(match); i++) {
    stepMatch(match);
    for (const e of drainEvents(match)) out.push({ ...e, at: match.time });
  }
  return out;
}

const cellsOf = (nav, p) => {
  const out = [];
  for (let z = p.z - 4; z <= p.z + 4; z += 0.5) for (let x = p.x - 4; x <= p.x + 4; x += 0.5) {
    const o = cellIndex(nav, x, z);
    if (Math.hypot(nav.minX + (o % nav.nx) * nav.cell - p.x, nav.minZ + Math.floor(o / nav.nx) * nav.cell - p.z) <= p.radius + 1.9 && !out.includes(o)) out.push(o);
  }
  return out;
};

test('the rules: trees.* leaves with their defaults, and only the Bison fells', () => {
  assert.deepEqual(RULES.trees, { denseCount: 4, denseRadius: 6, fellCost: 6, fallTime: 1.5, chainLength: 6, chainMax: 2, shellFell: 1.5, cannonShells: 1, mortarShells: 1 });
  assert.deepEqual(Object.keys(KINDS).filter((k) => KINDS[k].fells), ['heavy']);
});

test('fellable: a single or sparse pine is, a pine of a wood (denseCount others within denseRadius) is not', () => {
  const wood = [[0, 0], [3, 0], [0, 3], [-3, 0], [0, -3]].map(([dx, dz]) => ({ kind: PINE, x: 150 + dx, z: 140 + dz }));
  const level = fixtureLevel({ props: [{ kind: PINE, x: 100, z: 100 }, { kind: PINE, x: 104, z: 100 }, ...wood, { kind: PINE, x: 158, z: 140 }, { kind: 'rock_tor_a', x: 300, z: 100 }] });
  const ids = fellableIds(level);
  const byXZ = (x, z) => level.props.find((p) => p.x === x && p.z === z);
  assert.ok(isFellable(level, byXZ(100, 100)) && isFellable(level, byXZ(104, 100)), 'the sparse pair');
  assert.ok(!isFellable(level, byXZ(150, 140)), 'the wood\'s middle pine has 4 others within 6 m');
  assert.ok(!isFellable(level, byXZ(153, 140)), 'an edge pine with 4 within 6 m (the far one at exactly 6 m counts)');
  assert.ok(isFellable(level, byXZ(158, 140)), 'a pine 5 m off the clump has one other');
  assert.ok(!ids.has(byXZ(300, 100).id), 'a rock is never fellable');
});

test('a Bison goes round a single pine on open ground: no fall', () => {
  const level = fixtureLevel({ props: [{ kind: PINE, x: 240, z: 140 }] });
  const match = matchOn(level);
  const t = addTank(match, 'heavy', 200, 140);
  assert.ok(planRoute(match.nav, t, 280, 140).ok);
  const events = run(match, 40, () => !t.path);
  assert.ok(Math.hypot(t.x - 280, t.z - 140) < 1, 'it arrives');
  assert.equal(events.filter((e) => e.type === 'felled').length, 0);
});

test('with fellCost out of reach a Bison crossing a field of lone pines never fells one (no corner cut, no unplanned fall)', () => {
  const props = [];
  for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) props.push({ kind: PINE, x: 205 + i * 13 + (j % 2) * 6.5, z: 108 + j * 13 });
  const level = fixtureLevel({ props });
  const keep = RULES.trees.fellCost;
  RULES.trees.fellCost = 1e5;
  try {
    for (const [ax, az, bx, bz] of [[195, 110, 290, 168], [195, 170, 290, 110], [250, 100, 250, 175], [195, 130, 285, 150]]) {
      const match = matchOn(level);
      const t = addTank(match, 'heavy', ax, az, Math.atan2(bz - az, bx - ax));
      assert.ok(planRoute(match.nav, t, bx, bz).ok);
      assert.equal(t.pathFells, false, 'a route round every pine');
      const events = run(match, 60, () => !t.path);
      assert.ok(!t.path, 'it arrives');
      assert.equal(events.filter((e) => e.type === 'felled').length, 0, `no pine felled from ${ax},${az}`);
    }
  } finally { RULES.trees.fellCost = keep; }
});

test('a Bison goes round when the detour costs less than fellCost + fallTime, and fells when it costs more', () => {
  const p = (top) => {
    const level = wallLevel(top);
    const match = matchOn(level);
    return { match, nav: match.nav, route: findNavPath(match.nav, { x: 200, z: 140 }, { x: 280, z: 140 }, HEAVY), plain: findNavPath(match.nav, { x: 200, z: 140 }, { x: 280, z: 140 }, { ...HEAVY, fell: false }) };
  };
  const near = p(175), far = p(215);
  const crosses = ({ nav, route }) => route.points.some((q) => nav.fellTree[cellIndex(nav, q.x, q.z)] > 0);
  assert.ok(!crosses(near), 'a short detour (round the wall end at z 175): it goes round');
  assert.equal(near.route.cost, near.plain.cost, 'the same route as a kind that never fells');
  assert.ok(crosses(far), 'a long detour (z 215): through the gap');
  const straight = 80 / 7 + RULES.trees.fellCost + RULES.trees.fallTime; // 80 m of grass at 7 m/s, plus one felling
  assert.ok(Math.abs(far.route.cost - straight) < 0.5, `the felling counted once: ${far.route.cost} vs ${straight}`);
  assert.ok(far.route.cost < far.plain.cost, 'cheaper than the detour');
  // With fellCost raised past the detour it goes round again.
  const keep = RULES.trees.fellCost;
  RULES.trees.fellCost = 60;
  try { assert.ok(!crosses({ nav: far.nav, route: findNavPath(far.nav, { x: 200, z: 140 }, { x: 280, z: 140 }, HEAVY) }), 'a high fellCost: round'); } finally { RULES.trees.fellCost = keep; }
});

test('the Bison fells along its heading, is held until the pines are down, then drives over them; grids consistent with nav.bare', () => {
  const level = wallLevel(215);
  const match = matchOn(level);
  const { nav } = match;
  salvageNav(match); // the salvage grid exists, so it must follow
  const t = addTank(match, 'heavy', 200, 140);
  assert.ok(planRoute(nav, t, 280, 140).ok);
  let fellAtT = null, heldFrom = null, heldX = null, released = null;
  const events = [];
  for (let i = 0; i < 40 / SIM_DT && t.path; i++) {
    stepMatch(match);
    for (const e of drainEvents(match)) { events.push(e); if (e.type === 'felled' && fellAtT === null) fellAtT = e.t; }
    if (t.felling !== null && heldFrom === null) { heldFrom = match.time; heldX = t.x; }
    if (t.felling !== null) { assert.equal(t.x, heldX, 'held: it does not move'); assert.equal(t.speed, 0); assert.equal(t.held, 0, 'held by a pine is not held up'); }
    if (heldFrom !== null && released === null && t.felling === null) released = match.time;
  }
  const felled = events.filter((e) => e.type === 'felled');
  assert.deepEqual(felled.map((e) => e.id).sort(), level.props.filter((p) => p.kind === PINE).map((p) => p.id).sort(), 'both pines of the gap');
  for (const e of felled) { assert.ok(Math.abs(e.dx - 1) < 1e-9 && Math.abs(e.dz) < 1e-9, 'along its heading (east)'); assert.equal(e.t, fellAtT); }
  assert.ok(Math.abs(released - heldFrom - RULES.trees.fallTime) < SIM_DT * 1.5, `held fallTime: ${released - heldFrom}`);
  assert.ok(Math.hypot(t.x - 280, t.z - 140) < 1, 'it arrives');
  assert.deepEqual(match.felled.map((f) => [f.id, f.dx, f.dz]), felled.map((e) => [e.id, e.dx, e.dz]));
  for (const p of level.props) {
    assert.ok(nav.felled.has(p.id), 'down: in nav.felled');
    for (const o of cellsOf(nav, p)) {
      assert.equal(nav.baseSpeed[o], nav.bare[o], 'baseSpeed back to the bare grid');
      assert.equal(nav.speed[o], nav.bare[o], 'speed too (no wrecks)');
      assert.equal(match.navS.speed[o], nav.bare[o], 'the salvage grid too');
      assert.equal(nav.fellTree[o], 0, 'no pine left to fell there');
    }
  }
  assert.equal(regionAt(nav, 200, 140), regionAt(nav, 280, 140));
});

test('only the Bison fells: the other kinds go round, and none of them can cross a gap closed by pines', () => {
  const level = fixtureLevel({ channel: { x: 240, bridge: { z: 140, width: 10 } }, props: [{ kind: PINE, x: 240, z: 138 }, { kind: PINE, x: 240, z: 142 }] });
  const match = matchOn(level);
  const { nav } = match;
  assert.notEqual(regionAt(nav, 200, 140), regionAt(nav, 280, 140), 'the bridge is closed for driving');
  const fr = fellRegions(nav);
  assert.equal(fr[cellIndex(nav, 200, 140)], fr[cellIndex(nav, 280, 140)], 'open for a kind that fells');
  for (const kind of ['light', 'buggy', 'salvage']) {
    const t = addTank(match, kind, 200, 140);
    assert.deepEqual(planRoute(kind === 'salvage' ? salvageNav(match) : nav, t, 280, 140), { ok: false, reason: 'unreachable' }, kind);
  }
  const h = addTank(match, 'heavy', 200, 146);
  assert.ok(orderMove(match, 0, [h.id], 280, 140).ok, 'the Bison may go');
  const events = run(match, 40, () => !h.path);
  assert.ok(Math.hypot(h.x - 280, h.z - 140) < 1, 'and gets there');
  assert.ok(events.filter((e) => e.type === 'felled').length >= 1, 'it felled its way through');
  assert.equal(regionAt(nav, 200, 140), regionAt(nav, 280, 140), 'the regions joined once the pines are down');
});

test('a wood stays blocked for everyone, the Bison too', () => {
  const wood = [];
  for (let dz = -12; dz <= 12; dz += 3) for (const dx of [-3, 0, 3]) wood.push({ kind: PINE, x: 240 + dx, z: 140 + dz });
  const level = fixtureLevel({ channel: { x: 240, bridge: { z: 140, width: 10 } }, props: wood });
  const match = matchOn(level);
  const { nav } = match;
  assert.equal(nav.fellTree[cellIndex(nav, 240, 140)], 0, 'no fellable cell in the wood');
  const h = addTank(match, 'heavy', 200, 140);
  assert.deepEqual(planRoute(nav, h, 280, 140), { ok: false, reason: 'unreachable' });
});

test('chain: a falling pine knocks over the next ones in its fall line, chainMax at most, delayed by distance', () => {
  // Four pines in a row along +x, 4 m apart, and one beside the line (out of it).
  const row = [0, 4, 8, 12].map((dx) => ({ kind: PINE, x: 200 + dx, z: 140 }));
  const level = fixtureLevel({ props: [...row, { kind: PINE, x: 204, z: 145 }] });
  const match = matchOn(level);
  const id = (x, z) => level.props.find((p) => p.x === x && p.z === z).id;
  const t = addTank(match, 'heavy', 196, 140, 0);
  assert.ok(fellAt(match, t, cellIndex(match.nav, 198, 140)));
  const felled = drainEvents(match).filter((e) => e.type === 'felled');
  assert.deepEqual(felled.map((e) => e.id), [id(200, 140), id(204, 140), id(208, 140)], 'the first and chainMax (2) more, nearest first; not the pine beside the line');
  const ft = RULES.trees.fallTime;
  assert.equal(felled[0].t, 0);
  assert.ok(Math.abs(felled[1].t - ft * 4 / RULES.trees.chainLength) < 1e-9 && Math.abs(felled[2].t - ft * 8 / RULES.trees.chainLength) < 1e-9, 'each delayed by its distance');
  for (const e of felled) assert.deepEqual([e.dx, e.dz], [1, 0], 'the same direction');
  assert.equal(t.felling, id(200, 140), 'the tank waits for the pine it pushed');
  assert.ok(matchBusy(match), 'busy while pines fall');
  run(match, felled[2].t + ft + 0.1);
  assert.ok(!matchBusy(match), 'all down');
  for (const e of felled) assert.ok(match.nav.felled.has(e.id));
  assert.ok(!match.nav.felled.has(id(212, 140)), 'the fourth stands');
});

test('a missed cannon or mortar shell next to a fellable pine fells it, away from the impact; a shell flagged otherwise does not', () => {
  const level = fixtureLevel({ props: [{ kind: PINE, x: 240, z: 140 }, { kind: PINE, x: 280, z: 140 }] });
  const match = matchOn(level, { combat: true });
  const shell = (fells, x, z) => match.shells.push({ id: match.nextId++, from: { x: x - 30, y: 3, z }, to: { x, y: 1.5, z }, t0: match.time, flight: 0.1, hit: false, shooter: 999, target: 998, damage: 50, crater: 1, arc: 0, splash: 0, splashShare: 0.5, side: 0, fells });
  shell(false, 279, 140); // a shell that may not fell (a Buggy's, a turret's) 1 m short of the east pine
  shell(true, 239, 140); // a cannon shell 1 m short of the west pine
  shell(true, 300, 100); // a cannon shell far from any pine
  const events = run(match, 0.5);
  const felled = events.filter((e) => e.type === 'felled');
  assert.equal(felled.length, 1);
  assert.equal(felled[0].x, 240);
  assert.deepEqual([felled[0].dx, felled[0].dz], [1, 0], 'away from the impact');
});

test('who fells with a missed shell (#175): cannon (Jackal, Bison, Lynx) and mortar (Beetle), each switchable; never the Buggy, the Scorpion, a turret or the HQ', () => {
  const level = fixtureLevel({});
  const match = matchOn(level, { combat: true });
  const target = addTank(match, 'light', 300, 140, 0, 1);
  const fells = (kind, rule) => {
    const t = addTank(match, kind, 260, 140, 0, 0);
    return fireShell(match, t, target, rule).fells;
  };
  assert.deepEqual(['light', 'heavy', 'lynx', 'mortar', 'buggy'].map((k) => fells(k)), [true, true, true, true, false]);
  assert.equal(shellFells('artillery'), false, 'the Scorpion: rockets (its shells are artillery.js\'s, without fells)');
  assert.equal(shellFells('salvage'), false);
  assert.equal(fells('light', { ...RULES.light }), false, 'a shell fired with a rule of its own (a turret, the HQ launcher) never fells');
  const keep = { ...RULES.trees };
  try {
    RULES.trees.cannonShells = 0;
    assert.deepEqual(['light', 'heavy', 'lynx', 'mortar'].map((k) => fells(k)), [false, false, false, true], 'cannonShells 0');
    RULES.trees.cannonShells = 1; RULES.trees.mortarShells = 0;
    assert.deepEqual(['light', 'heavy', 'lynx', 'mortar'].map((k) => fells(k)), [true, true, true, false], 'mortarShells 0');
  } finally { Object.assign(RULES.trees, keep); }
});

// Through stepMatch: the shooter fires its own shell by the rules of the step; once it is in flight it is made a miss that
// lands 1 m west of a lone pine (the hit roll forced, everything else as fired), then the steps land it (combat.js).
const LONE = { kind: PINE, x: 240, z: 60 };
function missBeside(match, shooterId) {
  let s = null;
  for (let i = 0; i < 20 / SIM_DT && !s; i++) { stepMatch(match); drainEvents(match); s = match.shells.find((k) => k.shooter === shooterId); }
  assert.ok(s, `shooter ${shooterId} fired`);
  s.hit = false;
  s.to = { x: LONE.x - 1, y: 1.5, z: LONE.z };
  const out = run(match, s.flight + 1, () => !match.shells.includes(s));
  return out.filter((e) => e.type === 'felled').length;
}
/** A fixture with bases a little apart (as tests/turrets.test.js) and the lone pine; no units but the given ones. */
function shootingMatch() {
  const level = fixtureLevel({ props: [LONE] });
  level.baseSites = [
    { side: 0, x: baseOf(level, 0).x - 30, z: baseOf(level, 0).z, heading: 0, ...BASE_HQ },
    { side: 1, x: baseOf(level, 1).x + 30, z: baseOf(level, 1).z, heading: Math.PI, ...BASE_HQ },
  ];
  const match = createMatch(level, buildNavGrid(level), { opening: false, seed: 1, scrap: false });
  match.tanks = [];
  match.money = [1e8, 1e8];
  return match;
}
/** A gunless enemy that never dies, at (x, z). */
function dummy(match, x, z) {
  const t = addTank(match, 'salvage', x, z, 0, 1);
  t.hp = 1e6;
  return t;
}

test('a real miss in the step (#175): a Jackal, Bison, Lynx or Beetle shell next to a lone pine fells it, a Buggy\'s does not', () => {
  const felledBy = (kind) => {
    const match = shootingMatch();
    const gap = kind === 'mortar' ? 30 : 20; // the Beetle never fires inside RULES.mortar.minRange
    const t = addTank(match, kind, 240, 140, 0, 0);
    dummy(match, 240 + gap, 140);
    return missBeside(match, t.id);
  };
  assert.deepEqual(['light', 'heavy', 'lynx', 'mortar', 'buggy'].map(felledBy), [1, 1, 1, 1, 0]);
});

test('a real miss in the step (#175): a gun turret, a rocket turret or the HQ launcher next to a lone pine leaves it standing', () => {
  for (const kind of ['gunTurret', 'rocketTurret']) {
    const match = shootingMatch();
    const r = orderPlace(match, 0, kind, 112, 150);
    assert.ok(r.ok, `${kind} placed (${r.reason})`);
    const s = match.structures.find((k) => k.id === r.id);
    s.built = 1; s.hp = structureMaxHp(s);
    dummy(match, s.x + s.length / 2 + (RULES.structure[kind].minRange ?? 0) + 10, s.z); // outside the Hornet's minRange
    assert.equal(missBeside(match, s.id), 0, kind);
  }
  const match = shootingMatch();
  const hq = match.hqs[0];
  dummy(match, hq.x + RULES.hq.defence.minRange + 12, hq.z);
  assert.equal(missBeside(match, -1), 0, 'the HQ launcher'); // HQ 0's shots carry id -1 (combat.js)
  assert.equal(shellFells('artillery'), false, 'the Scorpion: rockets (artillery.js\'s shells carry no fells)');
});

test('a felled pine gives no cover from the moment it begins to fall', () => {
  const three = [0, 2, 4].map((dx) => ({ kind: PINE, x: 240 + dx, z: 143 }));
  const level = fixtureLevel({ props: three });
  const match = matchOn(level);
  assert.ok(amongTrees(level, 242, 140, match.fallen, match.nav.felled), 'among trees');
  const t = addTank(match, 'heavy', 236, 143, 0);
  fellAt(match, t, cellIndex(match.nav, 238, 143));
  assert.ok(match.fallen.size >= 1 && !amongTrees(level, 242, 140, match.fallen, match.nav.felled), 'no cover');
  assert.ok(amongTrees(level, 242, 140), 'the level itself (shared between matches) is unchanged');
});

test('a building placed later is no pine to fell; nav.fellTree drops its cells', async () => {
  const { blockBases } = await import('../src/world/navgrid.js');
  const level = fixtureLevel({ props: [{ kind: PINE, x: 240, z: 140 }] });
  const match = matchOn(level);
  const o = cellIndex(match.nav, 240, 142);
  assert.ok(match.nav.fellTree[o] > 0);
  blockBases({ ...match.nav, speed: match.nav.fellTree }, [{ x: 240, z: 140, heading: 0, length: 6, width: 6 }]); // as structures.js blockStructure does
  relabelRegions(match.nav);
  assert.equal(match.nav.fellTree[o], 0);
});

test('deterministic: the same felling, chain and shell twice on one level object give the same match', () => {
  const level = wallLevel(215, [{ kind: PINE, x: 245, z: 137 }, { kind: PINE, x: 300, z: 120 }]);
  const once = () => {
    const match = matchOn(level, { combat: true, seed: 5 });
    const t = addTank(match, 'heavy', 200, 138);
    planRoute(match.nav, t, 280, 138);
    match.shells.push({ id: match.nextId++, from: { x: 270, y: 3, z: 120 }, to: { x: 299, y: 1.5, z: 120 }, t0: 0, flight: 0.3, hit: false, shooter: 999, target: 998, damage: 50, crater: 1, arc: 0, splash: 0, splashShare: 0.5, side: 1, fells: true });
    const events = run(match, 30, (m) => !t.path && !m.falls.length);
    return JSON.stringify({ felled: match.felled, x: t.x, z: t.z, time: match.time, events: events.filter((e) => e.type === 'felled'), speed: Array.from(match.nav.speed) });
  };
  const a = once(), b = once();
  assert.equal(a, b);
  const felled = JSON.parse(a).felled;
  assert.ok(felled.length >= 4, `the gap's pines, the one in their fall line and the shell's: ${felled.length}`);
});
