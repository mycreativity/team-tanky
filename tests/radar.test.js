// Issue #390: the Owl (src/sim/radar.js): its beam as pure functions of the match's time, and its rules (#401): the mast, the contacts, the missile at a contact.
import './helpers/old_opening.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { beamAngle, beamPassed, inReach, orderContact, radarsOf, stepRadar } from '../src/sim/radar.js';
import { seesTank } from '../src/sim/vision.js';
import { createKnown, encodeFull, encodeSnap, parseClientMessage } from '../src/net/protocol.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, isRadar, levelOf } from '../src/sim/kinds.js';
import { drainEvents, orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { matchBusy, orderAttack } from '../src/sim/combat.js';
import { botLoadout } from '../src/sim/loadout.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { orderDrone } from '../src/sim/uav.js';
import { damageStructure } from '../src/sim/structures.js';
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
  return { m, t: [...m.tanks] }; // t: also the ones that die
}
const run = (m, s) => { for (let i = 0; i < Math.round(s / SIM_DT); i++) stepMatch(m); };

test('the Owl: a light, unarmed medium unit of the wheeled extension with the numbers of its design page', () => {
  assert.ok(isRadar('radar') && !isRadar('bomber'));
  const { armour, weapon, gun, buyAt, code, max } = KINDS.radar;
  assert.deepEqual([armour, weapon, gun, buyAt, code, max, levelOf('radar')], ['light', null, null, 'extWheeled', 17, 1, 'medium']);
  assert.deepEqual([RULES.cost.radar, RULES.buildTime.radar, RULES.vision.radar, R.hp, R.speedFactor, R.radius, R.turn, R.openTime, R.foldTime, R.contactReach, R.helpers], [180000, 7, 40, 70, 1, 120, 3, 4, 2, 2, 2]);
  assert.deepEqual([RULES.atgm.radarRange, RULES.atgm.contactArc, RULES.atgm.range], [100, 0.25, 70]);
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

test('a queued Owl cannot get lost with its extension alone: damage on that is the HQ\'s, and it falls only when the match is over', () => {
  const { m } = field([]); m.money = [1e6, 1e6]; const hq = hqOf(m, 0), hall = giveBuilding(m, 0, 'extWheeled', hq.x, hq.z + 30);
  assert.ok(orderBuy(m, 0, 'radar').ok); const hp = hq.hp;
  damageStructure(m, hall, 50, null); assert.ok(!hall.ruin && hall.build.queue.includes('radar')); assert.equal(hq.hp, hp - 50);
  assert.equal(orderBuy(m, 0, 'radar').reason, 'max');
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

test('it takes no attack order; the computer may bring it (#403), never as its only unit', () => {
  const { m, t: [owl, foe] } = field([['radar', 0, 100, 100], ['light', 1, 120, 100]]);
  assert.equal(orderAttack(m, 0, [owl.id], foe.id).reason, 'invalid');
  for (let seed = 0; seed < 20; seed++) { const l = botLoadout(8, ['radar', 'light', 'buggy'], { seed }); assert.ok(l.includes('radar') && l[0] === 'light', 'a unit with a gun first'); }
  assert.ok(!botLoadout(8, ['radar']).includes('radar'));
});

// ---- Circles and contacts (#401)

const hill = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) + (Math.abs(x - 140) < 8 ? 18 : 0) }); // a ridge along z at x 140
const HILL = { level: hill, nav: buildNavGrid(hill) };
const tell = (m, side, events = m.events) => encodeSnap(m, events, 0, side).events.filter((e) => e.type === 'contact' || e.type === 'radarSeen');
/** The contacts side 0 is sent in one turn, each {x, z} ('x,z'), and the match after it. */
function turnOf(m, s = R.turn) { m.events.length = 0; run(m, s); const out = tell(m, 0).filter((e) => e.type === 'contact').map((e) => `${e.x},${e.z}`); m.events.length = 0; return out; }
const OWL = ['radar', 0, 100, 100];

test('every enemy ground unit within 120 m gives one contact a turn, also behind a hill; one at 121 m none', () => {
  for (const kind of ['light', 'heavy', 'artillery', 'radar']) assert.deepEqual(turnOf(field([OWL, [kind, 1, 219.9, 100]]).m), ['220,100'], kind);
  assert.deepEqual(turnOf(field([OWL, ['light', 1, 221, 100]]).m), []);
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
  assert.deepEqual(at([OWL, ['airdefence', 0, 221, 100], ['light', 1, 271, 100]]), [], 'the Mantis stands outside');
  assert.deepEqual(at([OWL, ['atgm', 0, 200, 100], ['light', 1, 269, 100]]), ['269,100']);
  assert.deepEqual(at([['atgm', 0, 200, 100], ['light', 1, 269, 100]]), [], 'no Owl, no radar');
  const { m, t } = field([OWL, ['atgm', 0, 205, 100], ['atgm', 0, 100, 150], ['atgm', 0, 100, 60], ['airdefence', 0, 100, 120], ['airdefence', 0, 100, 130]]);
  assert.deepEqual(radarsOf(m, 0).map((r) => [r.id, r.r, r.own]), [[t[0].id, 120, true], [t[4].id, 60, false], [t[5].id, 60, false], [t[3].id, 70, false], [t[2].id, 70, false]], 'every Mantis, the two nearest Vipers');
  t[3].deploy = 3; assert.deepEqual(radarsOf(m, 0).filter((r) => r.r === 70).map((r) => r.id), [t[2].id, t[1].id], 'one that folds makes room for the next');
  assert.deepEqual(radarsOf({ tanks: m.tanks }, 0).length, 5, 'a page has only the units');
});

test('a unit in two circles gives one contact a turn', () => {
  const { m } = field([OWL, ['airdefence', 0, 150, 160], ['light', 1, 200, 140]]);
  assert.equal(turnOf(m, 30).length, 10);
});

/** The times (s) of the contacts side 0 gets of one enemy at `at(time)`, over `secs`, with the units `own`; `each(time, t)` changes them on the way. Only the beam runs. */
function contactTimes(own, at, secs, { each = () => {}, phase = 0 } = {}) {
  const { m, t } = field([...own, ['light', 1, at(0).x, at(0).z]]), u = t.at(-1), out = [];
  m.time = Math.round(phase / SIM_DT) * SIM_DT;
  for (let i = 1; i <= Math.round(secs / SIM_DT); i++) {
    const p = at(i * SIM_DT); u.prevX = u.x; u.prevZ = u.z; u.x = p.x; u.z = p.z; each(i * SIM_DT, t);
    m.events.length = 0; stepRadar(m); if (tell(m, 0).some((e) => e.type === 'contact')) out.push(i * SIM_DT);
    m.time += SIM_DT;
  }
  return out;
}
const gapsOf = (times) => times.slice(1).map((v, i) => v - times[i]);
/** Runs `f` with the eyes of side 0's radars shut, so that only the beam finds a unit close by. */
function blindly(f) { const was = { ...RULES.vision }; try { for (const k of ['radar', 'airdefence', 'atgm']) RULES.vision[k] = 0; return f(); } finally { Object.assign(RULES.vision, was); } }

test('a unit that stands gives a contact every 3 s to the step, also when a Mantis or a Viper beside it sets up or folds', () => blindly(() => {
  const near = [];
  for (const helper of ['airdefence', 'atgm']) for (let deg = 0; deg < 360; deg += 45) for (const r of [5, 20, 49]) for (let at = 6.1; at < 9; at += 0.7) for (const up of [true, false]) {
    const place = { x: 160 + r * Math.cos((deg * Math.PI) / 180), z: 100 + r * Math.sin((deg * Math.PI) / 180) }; // inside the Owl's circle too
    const g = gapsOf(contactTimes([OWL, [helper, 0, 160, 100]], () => place, 15, { each: (s, t) => { t[1].deploy = (s >= at) === up ? 2 : 3; } }));
    assert.ok(g.length >= 3); for (const d of g) if (Math.abs(d - R.turn) > SIM_DT + 1e-6) near.push([helper, deg, r, at, up, d]);
  }
  assert.deepEqual(near.slice(0, 5), []);
}));

test('a unit that drives between the circles gives a contact each time the one beam comes round: never two in half a turn, none left out', () => blindly(() => {
  let seed = 1, least = Infinity, most = 0, n = 0; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let k = 0; k < 300; k++) {
    const x = 100 + (rnd() - 0.5) * 200, z = 100 + (rnd() - 0.5) * 200, a = rnd() * 7, speed = rnd() * 14, flip = 3 + rnd() * 6, phase = rnd() * 3, at = (s) => ({ x: x + Math.cos(a) * speed * s, z: z + Math.sin(a) * speed * s });
    const far = (s) => Math.hypot(at(s).x - 100, at(s).z - 100); if ([...Array(121).keys()].some((i) => far(i / 10) < 40 || far(i / 10) > 109)) continue; // nearer than that the Owl sees it
    const times = contactTimes([OWL, ['airdefence', 0, 160, 100], ['airdefence', 0, 60, 120], ['atgm', 0, 100, 40]], at, 12, { phase, each: (s, t) => { t[1].deploy = s < flip ? 2 : 3; t[3].deploy = s < flip ? 1 : 2; } });
    n++; assert.ok(times[0] < 4.2, `found at ${times[0]}`); for (const d of gapsOf(times)) { least = Math.min(least, d); most = Math.max(most, d); }
  }
  assert.ok(n > 60, `${n} units`); assert.ok(least > 2.5 && most < 3.7, `${least} to ${most} s`);
}));

test('a unit that circles the Owl faster than its beam can never give two contacts within half a turn', () => blindly(() => {
  for (const r of [2, 3, 4]) { // against the beam
    const g = gapsOf(contactTimes([OWL], (s) => ({ x: 100 + r * Math.cos((-13 * s) / r), z: 100 + r * Math.sin((-13 * s) / r) }), 20));
    assert.ok(g.length > 2); assert.ok(Math.min(...g) >= R.turn / 2 - SIM_DT, `${r} m: ${Math.min(...g)}`);
  }
}));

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

// ---- A missile at a contact (#401)

RULES.chaseLeash = 0; // in these tests an idle unit stays where it stands
const V = RULES.atgm;
/** field() with combat on, after one turn of the beam; the Vipers of side 0 loaded. */
function hunt(units, opts = {}) {
  const f = field(units, { combat: true, ...opts });
  run(f.m, R.turn + 0.1);
  for (const t of f.t) if (t.kind === 'atgm' && t.side === 0) t.reload = 0;
  f.m.events.length = 0;
  return f;
}
const VIPER = ['atgm', 0, 100, 90];
/** A contact of side 0 at (x, z), now: for a test about the shot, where the setting itself would show the unit. */
const contactAt = (m, x, z) => { m.radar[0].contacts = [{ x, z, at: m.time }]; };
const fired = (m) => m.events.filter((e) => e.type === 'shot' && !e.aa);

test('an order on a contact: within 2 m of one of this side at most a turn old, else old; the distance counts to the contact', () => {
  const { m, t: [, v, foe] } = hunt([OWL, VIPER, ['light', 1, 180, 90]]);
  const go = (x, z, ids = [v.id], side = 0) => { const r = orderContact(m, side, ids, x, z); return r.ok ? 'ok' : r.reason; };
  assert.equal(go(183, 90), 'old'); assert.equal(go(180, 90, [v.id], 1), 'invalid', 'not the other side\'s Viper');
  assert.equal(go(180, 90, [m.tanks[0].id]), 'invalid', 'an Owl fires nothing'); assert.equal(go(NaN, 90), 'invalid'); assert.equal(go(180, 90, 'x'), 'invalid');
  assert.equal(go(181.5, 91), 'ok'); assert.deepEqual([v.mark.x, v.mark.z], [180, 90], 'at the contact, not at the finger');
  foe.x = 400; foe.prevX = 400; assert.equal(go(180, 90), 'ok', 'where the unit is now makes no difference');
  run(m, R.turn + 0.2); assert.equal(go(180, 90), 'old', 'more than a turn later');
  m.result = { winner: 0, reason: 'base' }; assert.equal(go(180, 90), 'ended');
});

test('a contact at the very rim of a circle can be ordered though its rounded place lies outside; one whose circle is gone cannot', () => {
  const rim = 0.6, x = 100 + 119.9 * Math.cos(rim), z = 100 + 119.9 * Math.sin(rim), at = { x: Math.round(x), z: Math.round(z) };
  assert.ok(Math.hypot(at.x - 100, at.z - 100) > R.radius, 'rounded outward');
  const { m, t: [, v] } = hunt([OWL, ['atgm', 0, 110, 130], ['light', 1, x, z]]);
  assert.ok(m.radar[0].contacts.some((c) => c.x === at.x && c.z === at.z)); assert.equal(inReach([at], [v], radarsOf(m, 0)).length, 1); assert.deepEqual(orderContact(m, 0, [v.id], at.x, at.z), { ok: true });
  const f = hunt([OWL, ['atgm', 0, 180, 60], ['light', 1, 255, 100], ['airdefence', 0, 200, 100]]), order = () => orderContact(f.m, 0, [f.t[1].id], 255, 100); // only the Mantis' circle reaches it
  assert.equal(f.m.radar[0].contacts.length, 1); f.t[3].deploy = 3; assert.equal(order().reason, 'old', 'the Mantis folds'); f.t[3].deploy = 2; assert.ok(order().ok);
});

test('refused only when none can, with the reason of the nearest: setup, reload, near, far', () => {
  const reason = (units, change = () => {}) => { const f = hunt([OWL, ['light', 1, 180, 90], ...units]); contactAt(f.m, 180, 90); change(f.t.slice(2), f.m); const r = orderContact(f.m, 0, f.t.slice(2).map((t) => t.id), 180, 90); return r.ok ? 'ok' : r.reason; };
  assert.equal(reason([VIPER], ([v]) => { v.deploy = 1; }), 'setup');
  assert.equal(reason([VIPER], ([v]) => { v.reload = 3; }), 'reload');
  assert.equal(reason([VIPER], ([v], m) => { m.shells.push({ id: 5 }); v.wire = 5; }), 'reload', 'its missile is still in the air');
  assert.equal(reason([['atgm', 0, 170, 90]]), 'near'); assert.equal(reason([['atgm', 0, 79, 90]]), 'far');
  assert.equal(reason([['atgm', 0, 79, 90], VIPER], ([, v]) => { v.reload = 3; }), 'reload', 'of the nearest');
  assert.equal(reason([['atgm', 0, 170, 90], VIPER]), 'ok');
});

test('every selected Viper that can fires one missile, over a hill too, in a high arc to the place; the shot names no target and reveals it for 4 s', () => {
  const { m, t: [, a, b, c] } = hunt([OWL, VIPER, ['atgm', 0, 100, 110], ['atgm', 0, 172, 100], ['heavy', 1, 180, 100]], { on: HILL });
  contactAt(m, 180, 100); assert.ok(orderContact(m, 0, [a.id, b.id, c.id], 180, 100).ok);
  run(m, 0.6);
  assert.deepEqual(fired(m).map((e) => e.id), [a.id, b.id], 'the third stands too close');
  for (const e of fired(m)) { assert.ok(!('target' in e)); assert.deepEqual([e.to.x, e.to.z], [180, 100]); assert.ok(Math.abs(e.arc - V.contactArc * Math.hypot(e.to.x - e.x, e.to.z - e.z)) < 1e-9); }
  const s = m.shells[0]; assert.ok(s.missile && s.wire && s.contact && a.wire === s.id && s.target === null);
  assert.ok(a.revealUntil > m.time + 3 && a.revealUntil <= m.time + 4); assert.equal(a.mark, null); assert.ok(a.reload > 9);
});

test('a unit that stands takes the damage of any missile; one that drove on is missed; one of its own side is not hit', () => {
  const shoot = (units, change = () => {}) => { const f = hunt([OWL, VIPER, ...units]); contactAt(f.m, 180, 90); assert.ok(orderContact(f.m, 0, [f.t[1].id], 180, 90).ok); change(f); run(f.m, 5); return f; };
  const stand = shoot([['heavy', 1, 180, 90]]); assert.equal(stand.t[2].hp, RULES.heavy.hp - 100);
  const med = shoot([['light', 1, 180, 90]]); assert.equal(med.t[2].hp, RULES.light.hp - 50, 'the damage table as ever');
  const drove = shoot([['light', 1, 180, 90]], ({ m, t }) => orderMove(m, 1, [t[2].id], 180, 130)); assert.equal(drove.t[2].hp, RULES.light.hp); assert.ok(drove.t[2].z > 95);
  const own = shoot([['light', 1, 180, 90], ['light', 0, 180, 92]], ({ t }) => { t[2].x = t[2].prevX = 400; }); assert.equal(own.t[3].hp, RULES.light.hp);
  const swap = shoot([['light', 1, 180, 90], ['mortar', 1, 178, 112]], ({ t }) => { t[2].x = t[2].prevX = 400; t[3].x = t[3].prevX = 180; t[3].z = t[3].prevZ = 91; }); assert.ok(swap.t[3].hp < RULES.mortar.hp, 'whoever stands there when it lands');
});

test('a Mantis under the flight can stop it, and the death of the Viper in flight drops it', () => {
  let stopped = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const f = hunt([OWL, VIPER, ['light', 1, 180, 90], ['airdefence', 1, 180, 110]], { seed });
    assert.ok(orderContact(f.m, 0, [f.t[1].id], 180, 90).ok); run(f.m, 5);
    if (f.m.events.some((e) => e.type === 'intercept' && e.hit)) { stopped++; assert.equal(f.t[2].hp, RULES.light.hp); }
  }
  assert.ok(stopped > 0);
  const { m, t: [, v, foe] } = hunt([OWL, VIPER, ['light', 1, 180, 90]]);
  assert.ok(orderContact(m, 0, [v.id], 180, 90).ok); run(m, 1);
  assert.equal(m.shells.length, 1);
  for (let i = 0; i < 5; i++) m.tanks.push(createTank({ id: 700 + i, side: 1, kind: 'light', x: 88 + 6 * i, z: 66, heading: Math.PI / 2 })); // five Jackals beside it
  v.hp = 0.1;
  for (let i = 0; i < 60 && v.hp > 0; i++) { stepMatch(m); }
  if (v.hp <= 0) { run(m, 3); assert.equal(foe.hp, RULES.light.hp, 'it fell short'); }
  assert.ok(v.hp <= 0, 'the Viper was shot');
});

test('the waiting shot ends after 3 s, at a new order or when the Owl stops working; until then the Viper fires at nothing else', () => {
  const wait = () => { const f = hunt([OWL, VIPER, ['light', 1, 180, 90], ['heavy', 1, 150, 90], ['airdefence', 0, 150, 120]]); f.t[1].reload = 0; f.t[1].turret = f.t[1].prevTurret = Math.PI; return f; }; // its launcher points away, a seen Bison stands in reach
  const rate = V.turretRate;
  try {
    V.turretRate = 0.2;
    const late = wait(); assert.ok(orderContact(late.m, 0, [late.t[1].id], 180, 90).ok); run(late.m, 2.9); assert.ok(late.t[1].mark); assert.deepEqual(fired(late.m), []);
    run(late.m, 0.2); assert.equal(late.t[1].mark, null);
    const owl = wait(); orderContact(owl.m, 0, [owl.t[1].id], 180, 90); orderMove(owl.m, 0, [owl.t[0].id], 100, 140); run(owl.m, 0.1); assert.equal(owl.t[1].mark, null);
    const move = wait(); orderContact(move.m, 0, [move.t[1].id], 180, 90); orderMove(move.m, 0, [move.t[1].id], 80, 90); assert.equal(move.t[1].mark, null);
    const att = wait(); orderContact(att.m, 0, [att.t[1].id], 180, 90); orderAttack(att.m, 0, [att.t[1].id], att.t[3].id); assert.equal(att.t[1].mark, null);
    orderContact(att.m, 0, [att.t[1].id], 180, 90); assert.equal(att.t[1].target, null, 'and the other way round');
  } finally { V.turretRate = rate; }
  const full = wait(); orderContact(full.m, 0, [full.t[1].id], 180, 90); run(full.m, 2.9); assert.deepEqual(fired(full.m).map((e) => [e.to.x, e.to.z]), [[180, 90]], 'half a turn fits in the wait');
});

test('a kill at a contact gives no rank and names nobody, not even in the event itself', () => {
  const { m, t: [, v, foe] } = hunt([OWL, VIPER, ['artillery', 1, 180, 90]]);
  foe.hp = 1; assert.ok(orderContact(m, 0, [v.id], 180, 90).ok); run(m, 5);
  assert.ok(foe.hp <= 0);
  const d = m.events.filter((e) => e.type === 'destroyed'); assert.equal(d.length, 1); assert.ok(!('by' in d[0]));
  assert.deepEqual([v.rank, v.killValue], [0, 0]); assert.ok(!m.events.some((e) => e.type === 'rank'));
  const told = encodeSnap(m, m.events, 0, 0).events.map((e) => e.type); for (const k of ['destroyed', 'exploded', 'hit', 'crater', 'miss']) assert.ok(!told.includes(k), k);
  assert.ok(encodeSnap(m, m.events, 0, 1).events.some((e) => e.type === 'destroyed'), 'its owner knows');
});

/** `o` (a snap or a full) as text without the score: since #356 that tells at once that something was struck, and for how much (the owner's choice); nothing else may. */
const butScore = ({ score, ...o }) => JSON.stringify(o);

/** Everything side 0 is sent from the order until just before the beam comes round again, in a match where `after(foe, m)` happens right after the order. */
function toldOf(units, place, after, { on } = {}) {
  const { m, t } = hunt(units, { on }), mem = createFogMemory(0), known = createKnown(), out = [];
  mem.update(m); encodeFull(m, 0, 'playing', 'x', mem, { known });
  assert.ok(orderContact(m, 0, [t[1].id], place[0], place[1]).ok);
  after(t[2], m);
  const from = m.time, stats = [], pass = () => m.radar[0].contacts.some((c) => c.at > from + 1);
  while (m.time < from + 6) {
    stepMatch(m);
    if (pass()) break; // the next look of the beam may differ: that is what it is for
    mem.update(m); const ev = m.events.splice(0);
    out.push(butScore(encodeSnap(m, ev, 0, 0, mem, known)), butScore(encodeFull(m, 0, 'playing', 'x', mem)));
    if (m.time > from + 2.75) break;
  }
  return { out, foe: t[2], m, score: encodeFull(m, 0, 'playing', 'x', mem).score };
}

test('the page learns nothing of what stood at the contact: hit, killed or driven off, all it is sent but the score (#356) is the same until the beam comes round', () => {
  const scenes = {
    'in the fog': [[OWL, VIPER, ['light', 1, 180, 90]], [180, 90], [180, 130]], // 80 m: up to 70 m a Viper aims by itself at what it has a clear line to, seen or not, as it always did
    'a Hare unseen on ground the side sees': [[OWL, ['atgm', 0, 100, 60], ['buggy', 1, 135, 100]], [135, 100], [190, 100]],
  };
  for (const [name, [units, place, away]] of Object.entries(scenes)) {
    const stands = toldOf(units, place, () => {});
    const killed = toldOf(units, place, (foe) => { foe.hp = 1; });
    const drives = toldOf(units, place, (foe, m) => assert.ok(orderMove(m, 1, [foe.id], ...away).ok));
    assert.ok(stands.foe.hp < RULES[stands.foe.kind].hp && stands.foe.hp > 0, `${name}: hit`); assert.ok(killed.foe.hp <= 0, `${name}: killed`); assert.equal(drives.foe.hp, RULES[drives.foe.kind].hp, `${name}: missed`);
    assert.ok(stands.out.length > 100 && stands.out.some((s) => s.includes('"shot"')));
    assert.deepEqual(killed.out, stands.out, `${name}: killed as hit`); assert.deepEqual(drives.out, stands.out, `${name}: missed as hit`);
    assert.deepEqual([stands.score, killed.score, drives.score], [[Math.round(RULES[stands.foe.kind].hp - stands.foe.hp), 0], [1, 0], [0, 0]], `${name}: the score tells the health it took`);
    if (name !== 'in the fog') assert.ok(stands.out.some((s) => s.includes('"miss"')), 'it sees the missile strike the ground');
  }
});

/**
 * What side 0 is sent while a unit of it goes after `foe`, which left its sight, and a Viper's missile strikes the contact there: one text a step without the contacts themselves (the beam's next
 * look may differ), and the step at which the page is shown the foe again (Infinity: never). `hit`: 'stands', 'killed', or 'drives' (gone before the missile lands).
 */
function chased(hit, { chaser = 'light', foe: kind = 'light', from = [95, 120], place = [180, 90], away = [240, 60], seenFor = 0, secs = 20 } = {}) {
  const { m, t: [, v, foe, own] } = hunt([OWL, VIPER, [kind, 1, ...place], [chaser, 0, ...from]]), mem = createFogMemory(0), known = createKnown(), out = [];
  for (const k of [foe, own]) k.reload = 1e9;
  foe.revealUntil = m.time + seenFor + SIM_DT / 2; assert.ok(orderAttack(m, 0, [own.id], foe.id).ok); // seen for a moment, then gone
  mem.update(m); encodeFull(m, 0, 'playing', 'x', mem, { known });
  contactAt(m, ...place); assert.ok(orderContact(m, 0, [v.id], ...place).ok);
  let shown = Infinity, stood = Infinity, fate = false;
  for (let i = 0; i < secs / SIM_DT; i++) {
    if (!fate && own.lost) { fate = true; v.reload = 1e9; assert.ok(!seesTank(m, 0, foe)); if (hit === 'killed') foe.hp = 1; if (hit === 'drives') assert.ok(orderMove(m, 1, [foe.id], ...away).ok); } // the missile is in the air and the foe out of sight: until then all three are the same match
    stepMatch(m); mem.update(m);
    const ev = m.events.splice(0).filter((e) => e.type !== 'contact'), snap = encodeSnap(m, ev, 0, 0, mem, known);
    if (i * SIM_DT > seenFor + 0.1 && snap.tanks.some((k) => k[0] === foe.id)) shown = Math.min(shown, i);
    if (own.target === null && !own.path && own.speed === 0) stood = Math.min(stood, i);
    delete snap.stamps; delete snap.scorch; // fresh tracks, and a turn later the scorch mark, on ground the unit itself now looks at: what it sees, it may know
    delete snap.score; // #356: that something was struck it does tell
    out.push(JSON.stringify([snap, encodeFull(m, 0, 'playing', 'x', mem).routes]));
  }
  return { out, shown, stood, foe, own, m };
}
const firstOff = (a, b) => { const i = a.findIndex((s, k) => s !== b[k]); return i < 0 ? Infinity : i; };

test('a unit sent after an enemy that left sight does not tell that a missile at a contact killed it: its route, its way, its turret and the end of the chase are those of a miss and of a hit', () => {
  for (const [name, o] of Object.entries({ 'a Jackal': {}, 'a Bison': { chaser: 'heavy' }, 'a Beetle': { chaser: 'mortar' }, 'from further away': { from: [70, 160], secs: 26 }, 'gone from sight while the missile flies': { seenFor: 0.3 } })) {
    const killed = chased('killed', o), drives = chased('drives', o), stands = chased('stands', o);
    assert.ok(killed.foe.hp <= 0, `${name}: killed`); assert.equal(drives.foe.hp, RULES.light.hp, `${name}: missed`); assert.ok(stands.foe.hp > 0 && stands.foe.hp < RULES.light.hp, `${name}: hit`);
    assert.ok(killed.stood < Infinity, `${name}: the chase ends`); assert.ok(Math.hypot(killed.own.x - 180, killed.own.z - 90) < 60, `${name}: it went there`);
    assert.ok(firstOff(killed.out, drives.out) >= drives.shown, `${name}: killed as missed, step ${firstOff(killed.out, drives.out)}, shown ${drives.shown}`);
    assert.ok(firstOff(killed.out, stands.out) >= stands.shown, `${name}: killed as hit, step ${firstOff(killed.out, stands.out)}, shown ${stands.shown}`);
    assert.ok(stands.shown > 90, `${name}: seen again only near the place`);
  }
});

test('a chase that a missile at a contact made go to a place takes up its enemy again when the side sees it, and an order without such a missile is as it was', () => {
  const { m, t: [, v, foe, own] } = hunt([OWL, VIPER, ['light', 1, 180, 90], ['light', 0, 95, 120]]);
  foe.reload = own.reload = 1e9; foe.revealUntil = m.time + 0.01; assert.ok(orderAttack(m, 0, [own.id], foe.id).ok);
  v.reload = 1e9; run(m, 1); v.reload = 0; assert.equal(own.lost, null, 'no missile: it goes after the enemy');
  contactAt(m, 180, 90); assert.ok(orderContact(m, 0, [v.id], 180, 90).ok); run(m, 1); assert.deepEqual([own.lost.x, own.lost.z], [180, 90]);
  foe.revealUntil = m.time + 1; run(m, 0.2); assert.equal(own.lost, null); assert.equal(own.target, foe.id);
});

test('a drone on its way to an enemy that a missile at a contact kills unseen waits there as for one that drove out of sight', () => {
  const flown = (killed) => {
    const { m, t: [, v, foe, truck] } = hunt([OWL, VIPER, ['light', 1, 180, 90], ['uav', 0, 100, 60]]); foe.reload = v.reload = 1e9; if (killed) foe.hp = 1;
    truck.deploy = 2; truck.unfold = 1; truck.aboard = 4; const seen = () => { foe.revealUntil = m.time + SIM_DT / 2; };
    seen(); assert.ok(orderDrone(m, 0, { target: foe.id }).ok); while (!m.drones.length) { seen(); stepMatch(m); }
    v.reload = 0; contactAt(m, 180, 90); assert.ok(orderContact(m, 0, [v.id], 180, 90).ok);
    const s = () => m.shells.find((k) => k.contact); while (!s()) { seen(); stepMatch(m); } while (m.time + SIM_DT < s().t0 + s().flight - 1e-6) { seen(); stepMatch(m); } // seen until the very step it lands
    if (!killed) { foe.x = foe.prevX = 250; foe.z = foe.prevZ = 40; }
    const way = []; for (let i = 0; i < 12 / SIM_DT; i++) { stepMatch(m); way.push(m.drones.map((d) => d.phase).join()); } assert.equal(foe.hp <= 0, killed); return way;
  };
  const dead = flown(true); assert.deepEqual(dead, flown(false)); assert.ok(dead.filter((p) => p === 'wait').length * SIM_DT > RULES.uav.loiterTime - 0.2, 'it waits');
});

test('a shell on its way to a unit that a missile at a contact kills unseen tells nothing of it either', () => {
  const told = (hp) => { // a Hare on ground the side sees, itself unseen
    const { m, t: [, v, foe, own] } = hunt([OWL, ['atgm', 0, 100, 60], ['buggy', 1, 135, 100], ['light', 0, 60, 128]]); foe.hp = hp; foe.reload = v.reload = own.reload = 1e9; v.reload = 0;
    contactAt(m, 135, 100); assert.ok(orderContact(m, 0, [v.id], 135, 100).ok); while (!m.shells.length) stepMatch(m);
    const s = m.shells[0], land = s.t0 + s.flight; m.shells.push({ ...s, id: 899, shooter: own.id, target: foe.id, hit: true, contact: false, wire: false, damage: 5, t0: s.t0 + 0.2, weapon: 'ap', to: { x: 135, y: 2, z: 100 } });
    m.events.length = 0; while (m.time < land + 0.5) stepMatch(m);
    assert.ok(!seesTank(m, 0, foe)); return JSON.stringify(encodeSnap(m, m.events, 0, 0).events.filter((e) => e.shell === 899));
  };
  const alive = told(RULES.buggy.hp + 200), dead = told(1); assert.equal(dead, alive); assert.equal(dead, '[]');
});

test('the mark of a unit killed unseen on ground the side sees comes a turn later, and not in the size of its kind', () => {
  const marks = (kind) => { const { m, t } = hunt([OWL, ['atgm', 0, 100, 60], [kind, 1, 135, 100]]), mem = createFogMemory(0); t[2].hp = 1; mem.update(m); orderContact(m, 0, [t[1].id], 135, 100); while (t[2].hp > 0) stepMatch(m); mem.update(m); const at = mem.scorch.length; run(m, R.turn + 1); mem.update(m); return [at, mem.scorch.map((c) => c.r), m.scorch[0].r]; };
  const [now, later, real] = marks('buggy'); assert.equal(now, 0); assert.equal(later.length, 1); assert.notEqual(later[0], real);
});

test('inReach: the contacts a page shows for the selected Vipers are those orderContact takes', () => {
  const { m, t } = hunt([OWL, VIPER, ['light', 1, 189, 90], ['light', 1, 202, 90], ['light', 1, 100, 170], ['light', 1, 208, 100], ['atgm', 0, 180, 100]]);
  const list = m.radar[0].contacts = [[189, 90], [202, 90], [100, 170], [208, 100]].map(([x, z]) => ({ x, z, at: m.time })), mine = (vipers) => inReach(list, vipers, radarsOf(m, 0)).map((c) => `${c.x},${c.z}`).sort();
  assert.equal(list.length, 4);
  for (const v of [[t[1]], [t[6]], [t[1], t[6]]]) {
    const ok = list.filter((c) => orderContact(m, 0, v.map((k) => k.id), c.x, c.z).ok).map((c) => `${c.x},${c.z}`).sort();
    assert.deepEqual(mine(v), ok); assert.ok(ok.length > 0);
  }
  assert.deepEqual(mine([t[1]]), ['100,170', '189,90']);
  t[1].reload = 5; assert.deepEqual(mine([t[1]]), ['100,170', '189,90'], 'while it reloads they stay (the page dims them)');
  t[1].deploy = 1; assert.deepEqual(mine([t[1]]), []); assert.deepEqual(inReach(list, [t[6]], []), [], 'no working Owl');
});

test('the order on the wire: attackContact with its known fields; anything malformed is nothing', () => {
  const p = (m) => parseClientMessage(JSON.stringify(m));
  assert.deepEqual(p({ type: 'attackContact', ids: [5, 6], x: 1.5, z: -2, target: 9 }), { type: 'attackContact', ids: [5, 6], x: 1.5, z: -2 });
  for (const bad of [{}, { ids: [5] }, { ids: [5], x: 1 }, { ids: [5], x: 'a', z: 2 }, { ids: [], x: 1, z: 2 }, { ids: 5, x: 1, z: 2 }, { ids: [1.5], x: 1, z: 2 }, { ids: Array(33).fill(1), x: 1, z: 2 }, { ids: [5], x: 1e9, z: 2 }, { ids: [5], x: null, z: 2 }]) assert.equal(p({ type: 'attackContact', ...bad }), null, JSON.stringify(bad));
});
