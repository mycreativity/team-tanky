// The Mantis (issue #246; src/sim/airdefence.js): it shoots arcing shells out of the air inside its circle, only deployed, never the ground,
// about half of a two-rocket Scorpion volley, a downed shell does no damage and leaves no crater, the events, vision, determinism and the wire.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS } from '../src/sim/kinds.js';
import { createMatch, stepMatch } from '../src/sim/match.js';
import { fireRocket } from '../src/sim/artillery.js';
import { fireShell, orderAttack } from '../src/sim/combat.js';
import { orderDeploy } from '../src/sim/deploy.js';
import { interceptable, priorityOf, rocketsOf } from '../src/sim/airdefence.js';
import { eventVisibleTo } from '../src/sim/vision.js';
import { encodeSnap, decodeSnap } from '../src/net/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'valley_01'); });
const wire = (msg) => JSON.parse(JSON.stringify(msg));

/** A sandbox match: a side-0 Mantis at the origin (deployed unless `packed`), a side-1 Scorpion `dist` m east, a side-0 Kestrel (gunless, its rack never ordered) `off` m west. */
function setup({ seed = 1, packed = false, dist = 130, off = 20 } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed });
  m.tanks = [];
  const aa = createTank({ id: m.nextId++, side: 0, kind: 'airdefence', x: 0, z: 0, heading: 0 });
  if (!packed) { aa.deploy = 2; aa.unfold = 1; }
  const sc = createTank({ id: m.nextId++, side: 1, kind: 'artillery', x: dist, z: 0, heading: Math.PI });
  sc.turret = Math.PI;
  const truck = createTank({ id: m.nextId++, side: 0, kind: 'uav', x: -off, z: 5, heading: 0 });
  m.tanks.push(aa, sc, truck);
  return { m, aa, sc, truck };
}
/** Steps `m` for `s` seconds; returns the events. */
function run(m, s) {
  const out = [];
  for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(m); out.push(...m.events); m.events.length = 0; }
  return out;
}
/** A two-rocket Scorpion volley at the Kestrel (salvoGap apart); returns the rocket ids. */
function volley(m, sc, at) {
  const a = fireRocket(m, sc, { x: at.x, z: at.z }).id;
  run(m, RULES.artillery.salvoGap ?? 0.4);
  return [a, fireRocket(m, sc, { x: at.x, z: at.z }).id];
}

test('the kind: Mantis, a light vehicle bought at the wheeled extension (#295), no gun, deploys, anti-air; RULES.airdefence', () => {
  assert.equal(KINDS.airdefence.buyAt, 'extWheeled');
  assert.equal(KINDS.airdefence.needLevel, undefined, 'no building levels since #295');
  assert.equal(KINDS.airdefence.weapon, null);
  assert.ok(KINDS.airdefence.deploys && KINDS.airdefence.antiAir);
  const r = RULES.airdefence;
  assert.deepEqual([r.hp, r.radius, r.rockets, r.rearm, r.hitChance, r.aaSpeed, r.launchGap, r.retryTime, r.deployTime, r.foldTime, RULES.cost.airdefence],
    [100, 60, 4, 6, 0.75, 150, 0.5, 2, 5, 4, 150000]); // 150K since #379
});

test('it has no gun for the ground: an attack order is refused, it never fires at a unit', () => {
  const { m, aa, sc } = setup();
  assert.equal(orderAttack(m, 0, [aa.id], sc.id).ok, false);
  sc.x = 30; sc.reload = 1e9; // an enemy beside it
  assert.ok(!run(m, 5).some((e) => e.type === 'shot' && e.id === aa.id), 'no shot');
});

test('packed it does nothing; deployed (deployTime s after [Deploy]) it fires at a Scorpion rocket that lands in its circle', () => {
  const { m, aa, sc, truck } = setup({ packed: true });
  volley(m, sc, truck);
  assert.ok(!run(m, 8).some((e) => e.type === 'shot' && e.id === aa.id), 'packed: no rocket');
  assert.equal(orderDeploy(m, 0, [aa.id], true).ok, true);
  run(m, RULES.airdefence.deployTime + 1);
  assert.equal(aa.deploy, 2, 'deployed');
  volley(m, sc, truck);
  const ev = run(m, 8);
  assert.ok(ev.some((e) => e.type === 'shot' && e.id === aa.id && e.aa), 'it launches');
  assert.ok(ev.some((e) => e.type === 'intercept' && e.id === aa.id), 'an intercept event');
});

test('only arcs that land inside the circle: not a shell landing outside it, not a straight gun shot, not its own side\'s', () => {
  const far = setup({ off: RULES.airdefence.radius + 25 });
  volley(far.m, far.sc, far.truck);
  assert.ok(!run(far.m, 8).some((e) => e.type === 'shot' && e.id === far.aa.id), 'lands outside: left alone');
  const gun = setup();
  const light = createTank({ id: gun.m.nextId++, side: 1, kind: 'light', x: 40, z: 5, heading: Math.PI });
  gun.m.tanks.push(light);
  const s = fireShell(gun.m, light, gun.truck);
  assert.equal(interceptable(s), false, 'a gun shell flies straight');
  assert.ok(!run(gun.m, 3).some((e) => e.type === 'shot' && e.id === gun.aa.id), 'no rocket at a gun shell');
  const own = setup();
  own.sc.side = 0; // a Scorpion of its own side
  volley(own.m, own.sc, own.truck);
  assert.ok(!run(own.m, 8).some((e) => e.type === 'shot' && e.id === own.aa.id), 'its own side\'s rockets are left alone');
});

test('the first choice: a Scorpion rocket before a Hornet\'s, before a Beetle\'s shell', () => {
  assert.ok(priorityOf({ arty: true }) > priorityOf({}) && priorityOf({}) > priorityOf({ lob: true }));
});

test('about half of a two-rocket Scorpion volley is stopped whole; a downed rocket does no damage and leaves no crater', () => {
  const N = 120;
  let both = 0, clean = 0, rockets = 0, downedAll = 0;
  for (let seed = 1; seed <= N; seed++) {
    const { m, aa, sc, truck } = setup({ seed });
    const craters = m.craters.length;
    const ids = volley(m, sc, truck);
    const ev = run(m, 10);
    const downed = new Set(ev.filter((e) => e.type === 'intercept' && e.hit).map((e) => e.shell));
    const n = ids.filter((id) => downed.has(id)).length;
    downedAll += n;
    rockets += ev.filter((e) => e.type === 'shot' && e.id === aa.id).length;
    if (n === 2) {
      both++;
      if (truck.hp === RULES.uav.hp && m.craters.length === craters) clean++;
    }
    assert.ok(!ev.some((e) => e.type === 'shot' && e.id === aa.id && e.aims !== undefined && !ids.includes(e.aims)), 'it only aims at the volley');
  }
  assert.ok(both / N > 0.4 && both / N < 0.72, `both stopped in ${both} of ${N}`);
  assert.equal(clean, both, 'a volley shot down does no harm');
  assert.ok(downedAll / (2 * N) > 0.6, `rockets stopped ${downedAll} of ${2 * N}`);
  assert.ok(rockets / N <= RULES.airdefence.rockets, 'never more rockets than it carries');
});

test('rockets: one less a launch, one more every rearm s while deployed; rocketsOf for the options bar; the stats count what it stopped', () => {
  const { m, aa, sc, truck } = setup({ seed: 3 });
  assert.equal(aa.rockets, RULES.airdefence.rockets);
  fireRocket(m, sc, { x: truck.x, z: truck.z });
  const ev = [];
  for (let i = 0; i < Math.round(8 / SIM_DT) && !ev.some((e) => e.type === 'shot' && e.id === aa.id); i++) ev.push(...run(m, SIM_DT));
  assert.equal(aa.rockets, RULES.airdefence.rockets - 1, 'one less a launch');
  fireRocket(m, sc, { x: truck.x, z: truck.z });
  ev.push(...run(m, 6));
  const fired = ev.filter((e) => e.type === 'shot' && e.id === aa.id).length;
  assert.ok(fired >= 2, `${fired} launched`);
  assert.deepEqual(rocketsOf(aa).ready, aa.rockets);
  assert.equal(m.stats[0].stopped, ev.filter((e) => e.type === 'intercept' && e.hit).length);
  run(m, RULES.airdefence.rearm * fired + 1);
  assert.equal(aa.rockets, RULES.airdefence.rockets, 'rearmed');
  assert.equal(rocketsOf(aa).next, null);
  assert.equal(rocketsOf(truck), null);
});

test('vision: its own side sees every intercept; the enemy only one where it sees the Mantis or the point; a launch reveals it for a while', () => {
  const { m, aa, sc, truck } = setup({ seed: 2 });
  volley(m, sc, truck);
  const ev = run(m, 6).filter((e) => e.type === 'intercept');
  assert.ok(ev.length);
  for (const e of ev) assert.equal(eventVisibleTo(m, 0, e), true);
  assert.ok(aa.revealUntil > m.time - 6, 'revealed by its launches');
  const hidden = { ...ev[0], id: -1, x: 1e5, z: 1e5 };
  assert.equal(eventVisibleTo(m, 1, hidden), false, 'neither the Mantis nor the point in sight');
});

test('the wire: the interceptor carries aa, the Mantis its rockets and rearm in its route', () => {
  const { m, aa, sc, truck } = setup({ seed: 4 });
  volley(m, sc, truck);
  let snap = null;
  for (let i = 0; i < Math.round(3 / SIM_DT) && !snap; i++) {
    stepMatch(m);
    const ev = m.events.splice(0);
    if (m.shells.some((s) => s.aa)) snap = decodeSnap(wire(encodeSnap(m, ev, i + 1, 0)));
  }
  assert.ok(snap, 'an interceptor in flight');
  assert.ok(snap.shells.some((s) => s.aa), 'the interceptor is sent with aa (the Scorpion\'s rockets went in an earlier snapshot)');
  assert.equal(snap.routes[aa.id].rockets, aa.rockets);
  assert.ok(typeof snap.routes[aa.id].rearm === 'number');
});

test('deterministic: the same seed gives the same intercepts', () => {
  const trace = (seed) => {
    const { m, sc, truck } = setup({ seed });
    volley(m, sc, truck);
    return JSON.stringify(run(m, 10).filter((e) => e.type === 'intercept'));
  };
  assert.equal(trace(7), trace(7));
});

test('the Heron\'s shells arc, so a deployed Mantis shoots them down too (#179): interceptable, launched at and some destroyed, those do no damage', () => {
  const { m, aa, truck } = setup();
  m.tanks = m.tanks.filter((t) => t.kind !== 'artillery');
  const heron = createTank({ id: m.nextId++, side: 1, kind: 'howitzer', x: 80, z: 0, heading: Math.PI });
  heron.turret = Math.PI;
  m.tanks.push(heron);
  const ids = [], events = [];
  for (let i = 0; i < 6; i++) {
    const before = new Set(m.shells.map((s) => s.id));
    fireShell(m, heron, truck);
    const shell = m.shells.find((s) => !before.has(s.id) && s.side === 1);
    assert.ok(shell && shell.arc > 0 && interceptable(shell), 'a Heron shell is an arcing shell the Mantis may shoot at');
    ids.push(shell.id);
    events.push(...run(m, 3));
  }
  events.push(...run(m, 5));
  const at = events.filter((e) => e.type === 'intercept' && ids.includes(e.shell));
  assert.ok(at.length >= 3, `the Mantis flew at ${at.length} of 6 Heron shells`);
  assert.ok(at.some((e) => e.hit), 'and destroyed some');
  const downed = new Set(at.filter((e) => e.hit).map((e) => e.shell));
  assert.ok(truck.hp >= RULES.uav.hp - RULES.howitzer.damage * (ids.length - downed.size) - 1e-9, `a downed shell does no damage: the Kestrel lost ${(RULES.uav.hp - truck.hp).toFixed(0)} hp from ${ids.length - downed.size} shells that got through`);
  assert.ok(aa.hp > 0);
});
