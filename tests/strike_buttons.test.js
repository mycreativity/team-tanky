// The column of strike buttons at the right edge (issue #378; design J08l to J08q): what each button shows, one armed at a time, the reason
// line, the Drone's state from the Kestrels, and that the page is written to only when something changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStrikeButtons, createDroneTally, droneStrike } from '../src/ui/strike_buttons.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { createMatch, stepMatch, drainEvents } from '../src/sim/match.js';
import { encodeFull, decodeFull } from '../src/net/protocol.js';
import { readyOf, orderDrone } from '../src/sim/uav.js';
import { RULES } from '../src/sim/rules.js';

let writes = 0; // every write to the fake page after it was built
function fakeElement(tag) {
  const listeners = {}, classes = new Set(), attrs = {}, found = new Map();
  const counted = (target) => new Proxy(target, { set(o, k, v) { writes++; o[k] = v; return true; } });
  const el = counted({
    tag, hidden: false, textContent: '', innerHTML: '', title: '', className: '', id: '', type: '', children: [],
    dataset: counted({}), style: counted({}),
    classList: { toggle(c, on) { writes++; if (on) classes.add(c); else classes.delete(c); }, contains: (c) => classes.has(c) },
    setAttribute(k, v) { writes++; attrs[k] = v; },
    getAttribute: (k) => attrs[k],
    append(...c) { el.children.push(...c); },
    querySelector(s) { if (!found.has(s)) found.set(s, fakeElement('span')); return found.get(s); },
    addEventListener(type, fn) { listeners[type] = fn; },
    fire(type) { listeners[type]?.({ stopPropagation() {} }); },
  });
  return el;
}

/** A column with the Drone and a made-up second button (as the Condor will be: no number unless given, no grey, it stays armed). */
function column(extra = {}) {
  globalThis.document = { createElement: fakeElement };
  const parent = fakeElement('div'), log = [], timers = [];
  const drone = droneStrike((pick) => log.push(['drone', pick]));
  let stay = true;
  const second = { id: 'second', name: 'Second', icon: '<svg></svg>', place: 1, tap: (at) => { log.push(['second', at]); return stay; }, onArm: (on) => log.push(['second armed', on]) };
  const strikes = createStrikeButtons(parent, { buttons: [drone, second], onArm: (id) => log.push(['arm', id]), onRefused: (id) => log.push(['refused', id]),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {}, ...extra });
  const button = (place) => parent.children.find((e) => e.dataset.place === String(place) && e.tag === 'button');
  const line = () => parent.children.find((e) => e.className === 'strike-reason');
  return { strikes, parent, log, timers, button, line, stay: (v) => { stay = v; } };
}
const shownNumber = (b) => b.querySelector('.strike-count').textContent;

test('hidden until the side has one, ready with its number, grey with the whole seconds, gone again; the places are fixed', () => {
  const c = column();
  assert.equal(c.button(0).hidden, true);
  assert.equal(c.strikes.update('drone', { count: 2 }), true, 'it appeared: the edge markers measure again');
  assert.equal(c.button(0).hidden, false);
  assert.equal(shownNumber(c.button(0)), '2');
  assert.equal(c.strikes.update('drone', { seconds: 12, reason: 'Next drone in 12 s' }), false);
  assert.equal(c.button(0).classList.contains('grey'), true);
  assert.equal(shownNumber(c.button(0)), '12 s');
  c.strikes.update('drone', { reason: 'All drones are in the air' });
  assert.equal(shownNumber(c.button(0)), '');
  assert.equal(c.button(0).dataset.number, 'none');
  c.strikes.update('second', {});
  assert.equal(c.button(1).hidden, false, 'a button with no number');
  assert.equal(c.button(1).dataset.number, 'none');
  assert.equal(c.strikes.update('drone', null), true);
  assert.equal(c.button(0).hidden, true);
  assert.equal(c.button(1).dataset.place, '1', 'the second keeps its place');
});

test('arming one button puts the other away; a second tap on it puts it away', () => {
  const c = column();
  c.strikes.update('drone', { count: 1 });
  c.strikes.update('second', { count: 2 });
  c.button(1).fire('click');
  assert.equal(c.strikes.armed, 'second');
  c.button(0).fire('click');
  assert.equal(c.strikes.armed, 'drone');
  assert.equal(c.button(0).classList.contains('armed'), true);
  assert.equal(c.button(1).classList.contains('armed'), false);
  assert.deepEqual(c.log.filter((e) => e[0] === 'second armed'), [['second armed', true], ['second armed', false]]);
  c.button(0).fire('click');
  assert.equal(c.strikes.armed, null);
});

test('a tap on a grey button arms nothing, plays the refused cue and says why; the line goes after about 2 s', () => {
  const c = column();
  c.strikes.update('drone', { seconds: 12, reason: 'Next drone in 12 s' });
  c.button(0).fire('click');
  assert.equal(c.strikes.armed, null);
  assert.deepEqual(c.log, [['refused', 'drone']]);
  assert.equal(c.line().hidden, false);
  assert.equal(c.line().textContent, 'Next drone in 12 s');
  assert.equal(c.line().dataset.place, '0');
  assert.equal(c.timers.at(-1).ms, 2000);
  c.strikes.update('drone', { seconds: 11, reason: 'Next drone in 11 s' });
  assert.equal(c.line().textContent, 'Next drone in 11 s', 'the line counts with its button');
  c.timers.at(-1).fn();
  assert.equal(c.line().hidden, true);
});

test('the line goes with its button', () => {
  const c = column();
  c.strikes.update('drone', { count: 1 });
  c.strikes.say('drone', 'Out of the drones\' reach');
  assert.equal(c.line().hidden, false);
  c.strikes.update('drone', null);
  assert.equal(c.line().hidden, true);
  c.strikes.say('drone', 'nothing to stand beside');
  assert.equal(c.line().hidden, true);
});

test('an armed Drone whose last drone went by itself goes grey and is no longer armed', () => {
  const c = column();
  c.strikes.update('drone', { count: 1 });
  c.button(0).fire('click');
  c.strikes.update('drone', { seconds: 25, reason: 'Next drone in 25 s' });
  assert.equal(c.strikes.armed, null);
  assert.equal(c.button(0).classList.contains('armed'), false);
});

test('a tap on the map belongs to the armed button: the Drone sends and is put away, another may stay armed', () => {
  const c = column();
  const at = { x: 10, y: 10, units: [], side: 0, screenOf: () => null, ground: { x: 3, z: 4 } };
  assert.equal(c.strikes.tap(at), false, 'nothing armed: the page keeps the tap');
  c.strikes.update('drone', { count: 1 });
  c.strikes.update('second', {});
  c.button(0).fire('click');
  assert.equal(c.strikes.tap(at), true);
  assert.deepEqual(c.log.find((e) => e[0] === 'drone'), ['drone', { x: 3, z: 4 }]);
  assert.equal(c.strikes.armed, null);
  c.button(1).fire('click');
  assert.equal(c.strikes.tap(at), true);
  assert.equal(c.strikes.armed, 'second', 'its tap() said: stay armed');
  c.stay(false);
  c.strikes.tap(at);
  assert.equal(c.strikes.armed, null);
});

test('the page is written to only when a value changes', () => {
  const c = column(), state = { count: 2, seconds: undefined, reason: '' };
  c.strikes.update('drone', state);
  c.strikes.update('second', null);
  writes = 0;
  for (let i = 0; i < 600; i++) { c.strikes.update('drone', state); c.strikes.update('second', null); }
  assert.equal(writes, 0);
});

test('the Drone from the Kestrels: ready, the soonest of the next drones, all in the air, none', () => {
  const tally = createDroneTally(), T = RULES.uav.makeTime;
  assert.equal(tally.done(), null, 'no Kestrel: no button');
  tally.add(0, 11.2); tally.add(2, T);
  assert.equal(tally.done().count, 2);
  tally.add(0, 11.2); tally.add(0, 3.01);
  assert.deepEqual({ ...tally.done() }, { count: undefined, seconds: 4, reason: 'Next drone in 4 s' });
  tally.add(0, T); // all of its drones are up: none is being made
  assert.deepEqual({ ...tally.done() }, { count: undefined, seconds: undefined, reason: 'All drones are in the air' });
  assert.equal(tally.done(), null, 'done() starts afresh');
});

/** The Drone's state as the sandbox reads it from the match. */
function sandboxState(match) {
  const tally = createDroneTally();
  for (const t of match.tanks) if (t.side === 0 && t.hp > 0 && t.kind === 'uav') tally.add(readyOf(match, t), t.make);
  const s = tally.done();
  return s && { ...s };
}
/** ... and as the online page reads it from what the server sends (online_view.js puts the route's `drones` and `make` on the unit). */
function onlineState(match) {
  const msg = JSON.parse(JSON.stringify(encodeFull(match, 0))), tally = createDroneTally();
  for (const u of decodeFull(msg).tanks) if (u.side === 0 && u.kind === 'uav') tally.add(msg.routes[u.id].drones, msg.routes[u.id].make);
  const s = tally.done();
  return s && { ...s };
}

test('in a real match, sandbox and online alike: no drone ready is grey with the seconds; with the last Kestrel gone it is gone', async () => {
  const level = await loadLevelFromDisk(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'valley_01');
  const match = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  const truck = createTank({ id: match.nextId++, side: 0, kind: 'uav', x: 0, z: 0, heading: 0 });
  match.tanks = [truck];
  const step = (s) => { for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(match); drainEvents(match); } };
  const both = () => { const a = sandboxState(match); assert.deepEqual(onlineState(match), a); return a; };
  step(3); // the rack opens
  assert.equal(both().count, RULES.uav.drones);
  for (let i = 0; i < RULES.uav.inAir; i++) { assert.equal(orderDrone(match, 0, { x: 40 + i, z: 0 }).ok, true); step(SIM_DT); }
  assert.equal(both().reason, 'All drones are in the air', 'its rack counts full: nothing is being made');
  match.drones.length = 0; // all four lost: it makes one again
  step(1);
  assert.equal(both().seconds, RULES.uav.makeTime - 1);
  truck.path = [{ x: 30, z: 0 }]; // it drives: the button stays
  assert.equal(both().seconds, RULES.uav.makeTime - 1);
  truck.hp = 0;
  assert.equal(both(), null);
});
