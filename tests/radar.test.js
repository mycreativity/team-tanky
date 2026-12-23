// Issue #390: the Owl (src/sim/radar.js): its beam as pure functions of the match's time, and its rules (#401): the mast, the contacts, the missile at a contact.
import './helpers/old_opening.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { beamAngle, beamPassed, radarsOf, stepRadar } from '../src/sim/radar.js';
import { seesTank } from '../src/sim/vision.js';
import { encodeSnap } from '../src/net/protocol.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, isRadar, levelOf } from '../src/sim/kinds.js';
import { drainEvents, orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { matchBusy, orderAttack } from '../src/sim/combat.js';
import { botLoadout } from '../src/sim/loadout.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveBuilding, hqMatch, hqOf } from './helpers/hq.js';

const TURN = 3, RADAR = { x: 12, z: -7 };
const standing = (deg) => () => ({ x: RADAR.x + 40 * Math.cos((deg * Math.PI) / 180), z: RADAR.z + 40 * Math.sin((deg * Math.PI) / 180) });
const orbit = ({ r, speed, dir }) => (t) => ({ x: RADAR.x + r * Math.cos((dir * speed * t) / r), z: RADAR.z + r * Math.sin((dir * speed * t) / r) });

/** The times at which the beam passes a unit whose place is `at(time)`, over `seconds`; the time is summed step by step, as match.time is. */
function passTimes(at, seconds) {
  const out = [];
  let time = 0, prev = at(0);
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    time += SIM_DT;
    const p = at(time);
    if (beamPassed(RADAR, { x: p.x, z: p.z, prevX: prev.x, prevZ: prev.z }, time, SIM_DT, TURN)) out.push(time);
    prev = p;
  }
  return out;
}
const passes = (at, seconds) => passTimes(at, seconds).length;

test('beamAngle: a heading in [0, 2 pi), one even turn every `turn` seconds', () => {
  assert.equal(beamAngle(0, 3), 0);
  assert.ok(Math.abs(beamAngle(0.75, 3) - Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(beamAngle(302.25, 3) - 1.5 * Math.PI) < 1e-9, 'late in a match');
  for (let i = 0; i < 20000; i++) { const a = beamAngle(i * SIM_DT, 3); assert.ok(a >= 0 && a < 2 * Math.PI, `${i}: ${a}`); }
});

test('a standing unit is passed once a turn, at any angle', () => {
  for (let k = 0; k < 360; k++) assert.equal(passes(standing(k), 30), 10, `${k} degrees`); // turn 3 s, 30 s; angle 0 is the wrap
});

test('a unit driving with or against the beam is never passed twice within half a turn, nor missed for two turns', () => {
  for (const dir of [1, -1]) { const at = passTimes(orbit({ r: 40, speed: 12.6, dir }), 60); assert.ok(at.length > 15); for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] > 1.5 && at[i] - at[i - 1] < 6); }
});

// ---- The unit (#401)

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }); // flat: only distance counts
const nav = buildNavGrid(level);
const R = RULES.radar;

/** A match with the units [kind, side, x, z] and the HQs far away; without `combat` nobody aims or drives after an enemy; `up`: Owls, Mantises and Vipers stand set up already, and nobody fires by itself. */
function field(units, { up = true, on = { level, nav }, seed = 5, combat = false } = {}) {
  const m = hqMatch(on.level, on.nav, { mode: 'sandbox', seed, combat });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  m.tanks = units.map(([kind, side, x, z], i) => createTank({ id: 500 + i, side, kind, x, z, heading: side ? Math.PI : 0 }));
  m.nextId = 900;
  for (const t of m.tanks) {
    t.reload = 1e9;
    if (up && ['radar', 'airdefence', 'atgm'].includes(t.kind)) { t.deploy = 2; t.unfold = 1; if (t.wantDeploy !== undefined) t.wantDeploy = true; }
  }
  m.events.length = 0;
  return { m, t: m.tanks };
}
const run = (m, s) => { for (let i = 0; i < Math.round(s / SIM_DT); i++) stepMatch(m); };

test('the Owl: a light, unarmed medium unit of the wheeled extension with the numbers of its design page', () => {
  assert.ok(isRadar('radar') && !isRadar('bomber'));
  const { armour, weapon, gun, buyAt, code, max } = KINDS.radar;
  assert.deepEqual([armour, weapon, gun, buyAt, code, max, levelOf('radar')], ['light', null, null, 'extWheeled', 17, 1, 'medium']);
  assert.deepEqual([RULES.cost.radar, RULES.buildTime.radar, RULES.vision.radar, R.hp, R.speedFactor, R.radius, R.turn, R.openTime, R.foldTime, R.contactReach, R.helpers], [180000, 7, 40, 70, 1, 110, 3, 4, 2, 2, 2]);
  assert.deepEqual([RULES.atgm.radarRange, RULES.atgm.contactArc, RULES.atgm.range], [90, 0.25, 70]);
});

test('standing, its mast is up after 4 s; an order to drive starts it moving only 2 s later', () => {
  const { m, t: [owl] } = field([['radar', 0, 100, 100]], { up: false });
  run(m, 3.9); assert.equal(owl.deploy, 1);
  run(m, 0.2); assert.deepEqual([owl.deploy, owl.unfold], [2, 1]);
  assert.ok(matchBusy(m), 'its beam turns with the time: a sandbox keeps stepping');
  assert.ok(orderMove(m, 0, [owl.id], 130, 100).ok);
  run(m, 1.9); assert.equal(owl.x, 100, 'the mast goes down first');
  run(m, 1); assert.ok(owl.x > 100, 'then it drives');
  assert.deepEqual([owl.deploy, owl.unfold], [0, 0]);
});

test('one Owl a side: a second is refused while the first lives or is queued, and allowed once it is destroyed', () => {
  const m = hqMatch(level, nav, { mode: 'duel', seed: 5 });
  giveBuilding(m, 0, 'extWheeled', hqOf(m, 0).x, hqOf(m, 0).z + 30);
  m.money[0] = 1e6;
  assert.ok(orderBuy(m, 0, 'radar').ok);
  assert.equal(orderBuy(m, 0, 'radar').reason, 'max', 'queued');
  const own = () => m.tanks.find((t) => t.kind === 'radar');
  for (let i = 0; i < 20 / SIM_DT && !own()?.exit?.arrived && !(own() && !own().exit); i++) stepMatch(m);
  assert.ok(own()); assert.equal(orderBuy(m, 0, 'radar').reason, 'max', 'alive');
  own().hp = 0; m.tanks = m.tanks.filter((t) => t.hp > 0);
  assert.ok(orderBuy(m, 0, 'radar').ok);
  drainEvents(m);
});

test('it takes no attack order, and the computer does not bring it yet (#403)', () => {
  const { m, t: [owl, foe] } = field([['radar', 0, 100, 100], ['light', 1, 120, 100]]);
  assert.equal(orderAttack(m, 0, [owl.id], foe.id).reason, 'invalid');
  for (let seed = 0; seed < 20; seed++) assert.ok(!botLoadout(8, ['radar', 'light', 'buggy'], { seed }).includes('radar'));
  assert.ok(!botLoadout(8, ['radar']).includes('radar'));
});

// ---- Circles and contacts (#401)

const hill = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) + (Math.abs(x - 140) < 8 ? 18 : 0) }); // a ridge along z at x 140
const HILL = { level: hill, nav: buildNavGrid(hill) };
const tell = (m, side, events = m.events) => encodeSnap(m, events, 0, side).events.filter((e) => e.type === 'contact' || e.type === 'radarSeen');
/** The contacts side 0 is sent in one turn, each {x, z} ('x,z'), and the match after it. */
function turnOf(m, s = R.turn) { m.events.length = 0; run(m, s); const out = tell(m, 0).filter((e) => e.type === 'contact').map((e) => `${e.x},${e.z}`); m.events.length = 0; return out; }
const OWL = ['radar', 0, 100, 100];

test('every enemy ground unit within 110 m gives one contact a turn, also behind a hill; one at 111 m none', () => {
  for (const kind of ['light', 'heavy', 'artillery', 'radar']) assert.deepEqual(turnOf(field([OWL, [kind, 1, 209.9, 100]]).m), ['210,100'], kind);
  assert.deepEqual(turnOf(field([OWL, ['light', 1, 211, 100]]).m), []);
  assert.deepEqual(turnOf(field([OWL, ['light', 1, 160, 100]], { on: HILL }).m), ['160,100'], 'behind the ridge');
  const { m } = field([OWL, ['light', 1, 180, 100], ['light', 0, 175, 160]]);
  m.tanks[2].hp = 0; assert.equal(turnOf(m, 5 * R.turn).length, 5, 'one a turn');
});

test('none from a set-up Viper, a building, a drone, a unit in a door or one of its own; one from a Viper that folds, sets up or drives', () => {
  const viper = (deploy, unfold) => { const { m, t } = field([OWL, ['atgm', 1, 180, 100]]); t[1].deploy = deploy; t[1].unfold = unfold; return m; };
  assert.deepEqual(turnOf(viper(2, 1)), []);
  assert.deepEqual(turnOf(viper(1, 0), 3), ['180,100'], 'setting up');
  const m = viper(2, 1); orderMove(m, 1, [m.tanks[1].id], 181, 160); assert.equal(turnOf(m, R.turn + 0.5).length, 1, 'folding, then driving');
  const b = field([OWL]).m; giveBuilding(b, 1, 'gunTurret', 180, 100); b.drones.push({ id: 77, side: 1, kind: 'uav', x: 170, y: 20, z: 100, prevX: 170, prevZ: 100, phase: 'x' });
  stepRadar(b); b.events.length = 0; for (let i = 0; i < 90; i++) { stepRadar(b); b.time += SIM_DT; } assert.deepEqual(tell(b, 0), []);
  const d = field([OWL, ['light', 1, 180, 100]]); d.t[1].exit = { t: 0, clear: 9, arrived: false }; d.m.events.length = 0;
  for (let i = 0; i < 90; i++) { stepRadar(d.m); d.m.time += SIM_DT; } assert.deepEqual(tell(d.m, 0), [], 'in a door');
  assert.deepEqual(turnOf(field([OWL, ['light', 0, 180, 100]]).m), [], 'its own');
});

test('a Viper that fired less than 4 s ago is on the page itself, wherever it stands: no contact beside it; after that it is hidden again', () => {
  const { m, t: [, v] } = field([OWL, ['atgm', 1, 180, 100]]);
  v.revealUntil = m.time + 4;
  assert.ok(seesTank(m, 0, v)); assert.deepEqual(turnOf(m), []);
  run(m, 1.5); assert.ok(!seesTank(m, 0, v)); assert.deepEqual(turnOf(m), []);
});

test('none with the mast down or going down, and none after the Owl died', () => {
  const { m, t: [owl] } = field([OWL, ['light', 1, 180, 100]], { up: false });
  assert.deepEqual(turnOf(m), [], 'its mast still rises');
  run(m, 1.1); assert.equal(turnOf(m).length, 1);
  orderMove(m, 0, [owl.id], 100, 130); assert.deepEqual(turnOf(m), [], 'folding and driving');
  const dead = field([OWL, ['light', 1, 180, 100]]); dead.t[0].hp = 0; assert.deepEqual(turnOf(dead.m), []); assert.deepEqual(radarsOf(dead.m, 0), []);
});

test('a deployed Mantis adds 60 m and a set-up Viper 70 m, only inside the Owl\'s own circle; of three Vipers the two nearest', () => {
  const at = (units) => turnOf(field(units).m);
  assert.deepEqual(at([OWL, ['airdefence', 0, 200, 100], ['light', 1, 259, 100]]), ['259,100']);
  assert.deepEqual(at([OWL, ['airdefence', 0, 200, 100], ['light', 1, 261, 100]]), []);
  assert.deepEqual(at([OWL, ['airdefence', 0, 211, 100], ['light', 1, 261, 100]]), [], 'the Mantis stands outside');
  assert.deepEqual(at([OWL, ['atgm', 0, 200, 100], ['light', 1, 269, 100]]), ['269,100']);
  assert.deepEqual(at([['atgm', 0, 200, 100], ['light', 1, 269, 100]]), [], 'no Owl, no radar');
  const { m, t } = field([OWL, ['atgm', 0, 205, 100], ['atgm', 0, 100, 150], ['atgm', 0, 100, 60], ['airdefence', 0, 100, 120], ['airdefence', 0, 100, 130]]);
  assert.deepEqual(radarsOf(m, 0).map((r) => [r.id, r.r, r.own]), [[t[0].id, 110, true], [t[4].id, 60, false], [t[5].id, 60, false], [t[3].id, 70, false], [t[2].id, 70, false]], 'every Mantis, the two nearest Vipers');
  t[3].deploy = 3; assert.deepEqual(radarsOf(m, 0).filter((r) => r.r === 70).map((r) => r.id), [t[2].id, t[1].id], 'one that folds makes room for the next');
  assert.deepEqual(radarsOf({ tanks: m.tanks }, 0).length, 5, 'a page has only the units');
});

test('a unit in two circles gives one contact a turn', () => {
  const { m } = field([OWL, ['airdefence', 0, 150, 160], ['light', 1, 200, 140]]);
  assert.equal(turnOf(m, 30).length, 10);
});

test('a unit the side sees gives no contact; a stealthy one close by that it does not see does', () => {
  assert.deepEqual(turnOf(field([OWL, ['light', 1, 139, 100]]).m), [], 'seen: it is on the page itself');
  assert.deepEqual(turnOf(field([OWL, ['buggy', 1, 136, 100]]).m), ['136,100'], 'a Hare is seen within 0.8 x 40 m only');
});

test('the message: exactly {type, x, z} in whole metres, sorted by x then z; the enemy gets one radarSeen a turn and no contact', () => {
  const units = [OWL, ['heavy', 1, 199.6, 100.4], ['buggy', 1, 180.2, 101.7], ['light', 1, 180.4, 98.6], ['mortar', 1, -0.3 + 5, 100]];
  const { m, t } = field(units);
  for (const u of t.slice(1)) { u.prevX = u.x; u.prevZ = u.z; }
  t[1].hp = 3;
  m.time = 0; run(m, R.turn);
  const mine = encodeSnap(m, m.events, 0, 0).events, foe = encodeSnap(m, m.events, 0, 1).events;
  const c = mine.filter((e) => e.type === 'contact');
  assert.equal(c.length, 4); for (const e of c) assert.deepEqual(Object.keys(e), ['type', 'x', 'z']);
  for (const e of c) assert.ok(Number.isInteger(e.x) && Number.isInteger(e.z) && !Object.is(e.x, -0) && !Object.is(e.z, -0));
  assert.ok(!mine.some((e) => e.type === 'radarSeen'), 'the owner knows its own Owl');
  assert.deepEqual(foe.filter((e) => /contact|radar/i.test(e.type)), [{ type: 'radarSeen', x: 100, z: 100 }]);
  assert.deepEqual(tell(m, null), [], 'an onlooker sees the units themselves');
  // three in one step: sorted by place, whatever their order in the match
  const s = field([OWL, ['heavy', 1, 200, 100], ['light', 1, 160, 100], ['buggy', 1, 180, 100]]).m;
  assert.deepEqual(turnOf(s), ['160,100', '180,100', '200,100']);
});

test('after the result nothing of the radar is told any more, though there is no fog then', () => {
  const { m } = field([OWL, ['light', 1, 180, 100]]);
  run(m, R.turn); m.result = { winner: 0, reason: 'base' };
  assert.deepEqual([tell(m, 1).map((e) => e.type), tell(m, 0).map((e) => e.type)], [['radarSeen'], ['contact']]);
  m.events.length = 0; for (let i = 0; i < 90; i++) { stepRadar(m); m.time += SIM_DT; } assert.deepEqual(m.events, []);
});
