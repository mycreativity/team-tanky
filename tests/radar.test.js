// Issue #390: the Owl (src/sim/radar.js): its beam as pure functions of the match's time, and its rules (#401): the mast, the contacts, the missile at a contact.
import './helpers/old_opening.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { beamAngle, beamPassed } from '../src/sim/radar.js';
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

/** A match with the units [kind, side, x, z] and the HQs far away; `up`: Owls, Mantises and Vipers stand set up already, and nobody fires by itself. */
function field(units, { up = true, on = { level, nav }, seed = 5 } = {}) {
  const m = hqMatch(on.level, on.nav, { mode: 'sandbox', seed });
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
