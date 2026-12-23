// The Kestrel's orders on the screen (issues #396, #397; design J08o and J08r): what [Drone] shows, for which truck a tap buys, what a tap means, and the marks on what the
// drones were sent at. Sandbox and online read the same from a real match. Without a browser: the page's screen is a flat one, 4 px a metre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOST_S, REACH_PX, createKestrel } from '../src/ui/kestrel.js';
import { createSelection } from '../src/input/selection.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { dronesShown, orderDrone, readyOf, waitingOf } from '../src/sim/uav.js';
import { emptyOf, orderLoad } from '../src/sim/loading.js';
import { visibleTo } from '../src/sim/vision.js';
import { createKnown, encodeFull, encodeSnap } from '../src/net/protocol.js';
import { createOnlineView } from '../src/net/online_view.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';

const PRICE = RULES.uav.droneCost, LOAD = RULES.uav.loadTime, PX = 4;
/** A Kestrel as the online page knows it. */
const truck = (id, x, z, o = {}) => ({ id, side: 0, kind: 'uav', x, z, hp: 90, aboard: 0, drones: 0, load: 0, empty: 0, ...o });
const foe = (id, x, z, o = {}) => ({ id, side: 1, kind: 'buggy', x, z, hp: 50, ...o });

function page(units = [], { answer = { ok: true }, front } = {}) {
  const log = { said: [], sent: [], loads: [], red: [], cues: [], undone: [] };
  let t = 100;
  const k = createKestrel({ send: (o) => log.sent.push(o), load: (id) => { log.loads.push(id); return answer; }, front, cue: (n) => log.cues.push(n), refusedAt: (p) => log.red.push(p), now: () => t });
  k.strikes = { say: (id, s) => { log.said.push(s); return true; }, bought: (id, ok) => log.undone.push([id, ok]) };
  const p = {
    k, log, units, ghosts: [], orders: [], drones: [],
    frame(dt = 1 / 60) { t += dt; k.frame(p.units, 0, p.orders, p.drones, p.ghosts, (id) => p.units.find((u) => u.id === id && u.hp > 0)); return p; },
    tap(x, z, o = {}) { return k.strike.tap({ x, y: z, units: p.units, side: 0, screenOf: (u) => ({ x: u.x * PX, y: u.z * PX, r: u.r ?? 10 }), ground: { x: x / PX, z: z / PX }, lost: k.lost(), ...o }); },
    shows(money = 1e6) { const b = k.button(money); return b && Object.fromEntries(Object.entries(b).filter(([key, v]) => v !== undefined && v !== false && v !== '' && key !== 'total')); },
  };
  return p.frame();
}

test('the button, one Kestrel: ready, the price of the empty places, red without the money, loading, all in the air, gone', () => {
  const t = truck(1, 0, 0, { aboard: 4, drones: 4 }), p = page([foe(9, 5, 5)]);
  assert.equal(p.shows(), null);
  p.units.push(t);
  assert.deepEqual(p.shows(), { count: 4, loads: 0 });
  Object.assign(t, { aboard: 0, drones: 0, empty: 2 });
  assert.deepEqual(p.shows(), { price: 2 * PRICE, loads: 0 }, 'two still in the air');
  t.empty = 4;
  assert.deepEqual(p.shows(4 * PRICE - 1), { price: 4 * PRICE, short: true, loads: 0 });
  Object.assign(t, { empty: 0, load: 12 });
  assert.deepEqual([p.shows(), p.k.button(0).total], [{ seconds: 12, loads: 1 }, LOAD]);
  Object.assign(t, { aboard: 1, drones: 1 });
  assert.deepEqual(p.shows(), { count: 1, loads: 1 }, 'one came back while the rest load: it can go');
  Object.assign(t, { aboard: 0, drones: 0, load: 0 });
  assert.deepEqual(p.shows(), { reason: 'All drones are in the air', loads: 0 });
  t.hp = 0;
  assert.equal(p.shows(), null);
});

test('several Kestrels: with one drone ready it fires; with all empty each tap loads one, first the one nearest the enemy\'s base', () => {
  const a = truck(1, 0, 0, { empty: 4 }), b = truck(2, 50, 0, { aboard: 1, drones: 1 }), p = page([a, b], { front: () => ({ x: 200, z: 0 }) });
  assert.deepEqual(p.shows(), { count: 1, loads: 0 });
  Object.assign(b, { aboard: 0, drones: 0, empty: 3 });
  assert.deepEqual(p.shows(), { price: 3 * PRICE, loads: 0 }, 'the price of the truck the tap buys for');
  assert.equal(p.k.strike.buy(), true);
  Object.assign(b, { load: 25, empty: 0 });
  assert.deepEqual(p.shows(), { price: 4 * PRICE, seconds: 25, more: true, loads: 1 });
  p.k.strike.buy();
  assert.deepEqual(p.log.loads, [2, 1]);
  Object.assign(a, { load: 20, empty: 0 });
  assert.deepEqual(p.shows(), { seconds: 20, loads: 2 }, 'the first to be ready');
  assert.equal(p.k.strike.buy(), false, 'nothing left to buy for');
});

test('an order that waits for the rack to open takes its drone off the number; a refused purchase says why', () => {
  const t = truck(1, 0, 0, { aboard: 2, drones: 2 }), p = page([t], { answer: { ok: false, reason: 'money' } });
  p.orders = [{ target: 9, x: 5, z: 5 }]; p.frame();
  assert.deepEqual(p.shows(), { count: 1, loads: 0 });
  p.orders.push({ target: null, x: 50, z: 5 }); p.frame();
  assert.deepEqual(p.shows(), { reason: 'No drone ready', loads: 0 });
  p.orders = []; Object.assign(t, { aboard: 0, drones: 0, empty: 4 }); p.frame();
  assert.equal(p.k.strike.buy(), false);
  p.k.notLoaded('flying'); p.k.refused('range');
  assert.deepEqual(p.log.said, ['Not enough money', 'All drones are in the air', 'Out of the drones\' reach']);
  assert.deepEqual(p.log.undone, [['drone', false]]);
});

test('a tap up to 44 px beside an enemy is that enemy, the nearest of several; clear of every enemy it is a place', () => {
  const p = page([truck(1, 0, 0), foe(5, 100, 100), foe(6, 130, 100), { ...foe(7, 100, 200), kind: undefined, building: true, r: 40 }]); // discs of 10 px at 400 and 520 px, a building's of 40
  assert.equal(p.tap(400, 400 - 10 - REACH_PX), false);
  p.tap(400, 400 - 11 - REACH_PX);
  p.tap(452, 400); p.tap(468, 400);
  p.tap(400, 800 + 40 + REACH_PX);
  p.tap(400, 400, { units: p.units.map((u) => ({ ...u, hp: 0, building: false })) });
  assert.deepEqual(p.log.sent, [{ target: 5 }, { x: 100, z: (389 - REACH_PX) / PX }, { target: 5 }, { target: 6 }, { target: 7 }, { x: 100, z: 100 }]);
  assert.equal(REACH_PX, 44);
});

test('a unit beside a building goes before it within a finger of its middle; the rest of the building is still the building', () => {
  const p = page([truck(1, 0, 0), foe(5, 112, 100), { ...foe(7, 100, 100), kind: undefined, building: true, r: 40 }]); // the unit's middle at 448 px, the building's at 400
  p.tap(448 - 19, 400); p.tap(448 - 23, 400);
  assert.deepEqual(p.log.sent, [{ target: 5 }, { target: 7 }]);
});

test('an enemy gone into the fog a moment ago under the tap: nothing is sent, a red ring, the button stays armed; later its spot is a place', () => {
  const p = page([truck(1, 0, 0), foe(5, 100, 100)]);
  const ghost = { ...p.units.pop(), memory: true };
  p.ghosts = [ghost]; p.frame();
  assert.equal(p.tap(420, 400), true, 'stays armed');
  assert.deepEqual([p.log.sent, p.log.said, p.log.cues, p.log.red], [[], ['Not a target you see'], ['refused'], [{ x: 100, z: 100, ok: false }]]);
  p.units.push(foe(6, 112, 100));
  p.tap(420, 400);
  assert.deepEqual(p.log.sent, [{ target: 6 }], 'a visible enemy within reach goes before it');
  p.units.pop(); p.frame(LOST_S);
  assert.equal(p.tap(420, 400), false);
  assert.deepEqual(p.log.sent[1], { x: 105, z: 100 });
  p.ghosts = []; p.frame(); p.ghosts = [ghost]; p.frame();
  assert.equal(p.tap(420, 400), true, 'seen again and lost again');
  p.k.frame(p.units, null); p.frame();
  assert.equal(p.k.lost().length, 0, 'what was a ghost at the first look is an old one');
});

test('selected Kestrels: the same reach and the same answer for one gone; a mixed selection keeps the usual reach, and own units are still picked', () => {
  const s = createSelection(), units = [truck(1, 0, 0), foe(5, 100, 100), { id: 2, side: 0, kind: 'light', hp: 100, x: 60, z: 100 }];
  const tap = (x, y, o = {}) => s.tap({ x, y, units, side: 0, screenOf: (u) => ({ x: u.x * PX, y: u.z * PX, r: 10 }), visibleIds: [], ground: { x: x / PX, z: y / PX }, now: o.now ?? 0, lost: o.lost });
  s.set([1]);
  assert.deepEqual(tap(400, 454), { strike: { ids: [1], target: 5 } });
  assert.deepEqual(tap(400, 455), { move: { ids: [1], x: 100, z: 455 / PX } });
  const lost = [foe(8, 200, 100)];
  assert.deepEqual(tap(800, 430, { lost, now: 1000 }), { lost: lost[0] });
  assert.deepEqual(tap(250, 400, { now: 2000 }), { select: [2] });
  s.set([1, 2]);
  assert.deepEqual(tap(400, 439, { now: 3000 }), { move: { ids: [1, 2], x: 100, z: 439 / PX } });
  assert.deepEqual(tap(800, 430, { lost, now: 4000 }), { move: { ids: [1, 2], x: 200, z: 430 / PX } });
});

test('the marks: once per enemy and place, own drones and waiting orders only, dashed where the enemy is out of sight, a building at its own place', () => {
  const p = page([truck(1, 0, 0), foe(5, 100, 100), { id: 1000, side: 1, building: true, hp: 1, x: 40, z: 40, length: 12, width: 8 }]);
  const drone = (aim, o = {}) => ({ side: 0, kind: 'uav', aim, ...o });
  p.drones = [drone({ target: 5, x: 98, z: 100 }), drone({ target: 5, x: 99, z: 100 }), drone(null), drone({ target: null, x: 20, z: 20 }), drone({ target: 6, x: 70, z: 70 }), drone({ x: 1, z: 1 }, { kind: 'bomber' }), drone({ target: null, x: 9, z: 9 }, { side: 1 })];
  p.orders = [{ target: null, x: 20.1, z: 20 }, { target: 1000, x: 41, z: 40 }];
  p.frame();
  assert.deepEqual(p.k.aims.map((a) => ({ ...a })), [
    { target: 5, seen: true, building: false, x: 98, z: 100, r: 0 }, { target: null, seen: false, building: false, x: 20, z: 20, r: 0 },
    { target: 6, seen: false, building: false, x: 70, z: 70, r: 0 }, { target: 1000, seen: true, building: true, x: 40, z: 40, r: 6 }]);
  p.k.frame(p.units, null, p.orders, p.drones);
  assert.equal(p.k.aims.length, 0, 'none for an onlooker or after the end');
});

test('in a real match, sandbox and online alike: the button and the marks, also after a reconnect; the enemy is told nothing of the buying or the aims', async () => {
  const level = await loadLevelFromDisk(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'valley_01');
  const match = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  const t = createTank({ id: match.nextId++, side: 0, kind: 'uav', x: 270, z: 176, heading: 0 }), e = createTank({ id: match.nextId++, side: 1, kind: 'uav', x: 300, z: 176, heading: 0 });
  match.tanks = [t, e]; match.money = [300000, 0];
  const wire = (m) => JSON.parse(JSON.stringify(m));
  const sandbox = createKestrel({ send() {}, load() {}, ready: (k) => readyOf(match, k), empty: (k) => emptyOf(match, k), now: () => 0 });
  const online = createKestrel({ send() {}, load() {}, now: () => 0 });
  let view, known, at = 0, stamps = 0;
  const join = () => { view = createOnlineView(); known = createKnown(); const full = wire(encodeFull(match, 0, null, null, null, { known })); view.applyFull(full, at); stamps = full.stamps.from + full.stamps.data.length / full.stamps.stride; };
  const step = (s) => {
    const n = Math.round(s / SIM_DT);
    for (let i = 0; i < n; i++) {
      stepMatch(match); at += SIM_DT;
      const m = encodeSnap(match, drainEvents(match), stamps, 0, null, known); stamps += m.stamps.data.length / m.stamps.stride;
      view.applySnap(wire(m), at);
    }
  };
  const foeOf = (list) => (id) => list.find((u) => u.id === id && u.hp > 0);
  const both = () => {
    const money = match.money[0];
    sandbox.frame(match.tanks, 0, waitingOf(match, 0), dronesShown(match, 0, 1, [], [], visibleTo), [], foeOf(match.tanks));
    const f = view.frame(at + 0.3);
    online.frame(f.units, 0, f.orders, f.aimed, f.ghosts, foeOf(f.units));
    const a = { ...sandbox.button(money) }, b = { ...online.button(money) };
    if (a.seconds) a.seconds = Math.ceil(a.seconds - 1e-6);
    assert.deepEqual(b, a);
    const marks = (l) => l.map((m) => [m.target, m.seen, Math.round(m.x), Math.round(m.z)]);
    assert.deepEqual(marks(online.aims), marks(sandbox.aims));
    return { ...a, marks: marks(sandbox.aims) };
  };
  join(); step(3);
  assert.equal(both().count, 4);
  assert.equal(orderDrone(match, 0, { target: e.id }).ok, true); assert.equal(orderDrone(match, 0, { x: 270, z: 230 }).ok, true);
  step(0.2); // one leaves a step
  assert.deepEqual([both().count, both().marks], [2, [[e.id, true, 300, 176], [null, false, 270, 230]]]);
  join(); step(0.1);
  assert.deepEqual(both().marks, [[e.id, true, 300, 176], [null, false, 270, 230]], 'after a reconnect');
  for (let i = 0; i < 2; i++) { assert.equal(orderDrone(match, 0, { x: 270, z: 230 }).ok, true); step(0.1); }
  assert.equal(both().reason, 'All drones are in the air');
  match.drones.length = 1;
  step(0.1);
  assert.equal(both().price, 3 * PRICE);
  assert.equal(orderLoad(match, 0, t.id).ok, true);
  step(2.05);
  assert.deepEqual([both().seconds, both().loads], [23, 1]);
  join(); step(0.1);
  assert.equal(both().seconds, 23, 'after a reconnect');
  for (let i = 0; i < 23.5 / SIM_DT; i++) { step(SIM_DT); const f = view.frame(at + 0.05); online.frame(f.units, 0, f.orders, f.aimed, f.ghosts); const b = online.button(1e6); assert.ok(b.price === undefined && !b.reason, 'no price and no other grey as they come aboard'); }
  assert.equal(both().count, 3);
  t.aboard = 0; t.load = 5; t.coming = 3; step(0.1);
  const told = [encodeFull(match, 1), encodeSnap(match, [], 0, 1)].map((m) => JSON.stringify(m));
  for (const s of told) {
    const m = JSON.parse(s);
    assert.deepEqual(Object.keys(m.routes), [String(e.id)], 'only its own truck\'s');
    assert.ok(!m.orders && m.racks.every((r) => r[0] !== t.id) && !(m.drones ?? []).some((d) => d.length > 7));
  }
  t.hp = 0; match.tanks = [e]; step(0.1);
  sandbox.frame(match.tanks, 0); online.frame(view.frame(at + 0.3).units, 0);
  assert.deepEqual([sandbox.button(1e6), online.button(1e6)], [null, null]);
});
