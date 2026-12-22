// The column of strike buttons at the right edge (issue #378; design J08l to J08q): what each button shows, one armed at a time, the reason
// line, the Drone's state from the Kestrels, and that the page is written to only when something changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGAIN_MS, ANSWER_MS, createStrikeButtons, createDroneTally, droneStrike } from '../src/ui/strike_buttons.js';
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

/** A column with the Drone and a made-up second button that is bought for. */
function column(extra = {}) {
  globalThis.document = { createElement: fakeElement };
  const parent = fakeElement('div'), log = [], timers = [];
  const drone = droneStrike((pick) => log.push(['drone', pick]));
  let stay = true, t = 10000, sent = true;
  const second = { id: 'second', name: 'Second', icon: '<svg></svg>', place: 1, title: 'Launch it', waits: 'Aboard', buys: 'Buy one', tap: (at) => { log.push(['second', at]); return stay; }, onArm: (on) => log.push(['second armed', on]),
    buy() { log.push(['buy']); return sent; } };
  const strikes = createStrikeButtons(parent, { buttons: [drone, second], onArm: (id) => log.push(['arm', id]), onRefused: (id, short) => log.push(['refused', id, short]), now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {}, ...extra });
  const button = (place) => parent.children.find((e) => e.dataset.place === String(place) && e.tag === 'button');
  const line = () => parent.children.find((e) => e.className === 'strike-reason');
  return { strikes, parent, log, timers, button, line, stay: (v) => { stay = v; }, send: (v) => { sent = v; }, pass: (ms) => { t += ms; }, buys: () => log.filter((e) => e[0] === 'buy').length };
}
const shownNumber = (b) => b.querySelector('.strike-text').textContent;
const bar = (b) => b.querySelector('.strike-fill').style.transform;
const label = (b) => b.getAttribute('aria-label');
const EMPTY = { price: 100000, short: false, loads: 0 }, SHORT = { ...EMPTY, short: true };
const loading = (seconds, more = {}) => ({ seconds, total: 25, loads: 1, ...more });

test('hidden until the side has one, ready with its number, grey with a bar, gone again; the places are fixed; no words', () => {
  const c = column();
  assert.equal(c.button(0).hidden, true);
  assert.equal(c.strikes.update('drone', { count: 2 }), true, 'it appeared: the edge markers measure again');
  assert.equal(c.button(0).hidden, false);
  assert.equal(shownNumber(c.button(0)), '2');
  assert.equal(label(c.button(0)), 'Send a drone: 2 ready');
  assert.equal(c.strikes.update('drone', loading(12)), false);
  assert.equal(c.button(0).classList.contains('grey'), true);
  assert.deepEqual([shownNumber(c.button(0)), c.button(0).dataset.under, label(c.button(0))], ['', 'bar', 'Next drone in 12 s']);
  c.strikes.update('drone', { reason: 'All drones are in the air' });
  assert.deepEqual([shownNumber(c.button(0)), c.button(0).dataset.under, label(c.button(0))], ['', 'none', 'Drone: All drones are in the air']);
  c.strikes.update('second', {});
  assert.equal(c.button(1).hidden, false, 'a button with no number');
  assert.equal(c.button(1).dataset.under, 'none');
  assert.equal(c.strikes.update('drone', null), true);
  assert.equal(c.button(0).hidden, true);
  assert.equal(c.button(1).dataset.place, '1', 'the second keeps its place');
  assert.equal(/strike-name/.test(c.button(1).innerHTML), false);
});

test('empty: the price; a tap buys; with too little money it is red and a tap says why', () => {
  const c = column(), b = c.button(1);
  c.strikes.update('second', SHORT);
  c.pass(1000);
  assert.deepEqual([shownNumber(b), b.classList.contains('short'), label(b)], ['100K', true, 'Buy one, 100K: not enough money']);
  b.fire('click');
  assert.deepEqual([c.buys(), c.line().textContent, c.log.at(-1)], [0, 'Not enough money', ['refused', 'second', true]]);
  c.strikes.update('second', EMPTY);
  assert.deepEqual([b.classList.contains('short'), label(b), c.line().hidden], [false, 'Buy one, 100K', true]);
  b.fire('click');
  assert.equal(c.buys(), 1);
  assert.equal(c.strikes.armed, null, 'a buy arms nothing');
});

test('loading: the bar goes to where it is a second later, at once in the right place after a reconnect; a tap says how long', () => {
  const c = column(), b = c.button(1);
  c.strikes.update('second', loading(9.4));
  c.pass(1000);
  assert.equal(bar(b), 'scaleX(0.640)');
  c.strikes.update('second', loading(9.01));
  assert.equal(bar(b), 'scaleX(0.640)');
  c.strikes.update('second', loading(8.9));
  assert.deepEqual([bar(b), label(b)], ['scaleX(0.680)', 'Aboard in 9 s']);
  c.strikes.update('second', loading(0.2));
  assert.equal(bar(b), 'scaleX(1.000)');
  b.fire('click');
  assert.deepEqual([c.line().textContent, c.buys()], ['Aboard in 1 s', 0]);
  c.strikes.update('second', { count: undefined, loads: 0 });
  assert.deepEqual([b.classList.contains('grey'), c.line().hidden, label(b)], [false, true, 'Launch it']);
});

test('one tap, one buy: a double tap buys once, answered at once (sandbox) or later (online); the second of two needs a tap of its own', () => {
  const c = column(), b = c.button(1), more = loading(25, { price: 100000, more: true });
  c.strikes.update('second', EMPTY);
  c.pass(1000);
  b.fire('click');
  c.strikes.update('second', more); // the sandbox: loading in the next frame
  c.pass(250); b.fire('click');
  assert.equal(c.buys(), 1, 'a double tap');
  c.pass(400); b.fire('click');
  assert.equal(c.buys(), 1, 'and a third tap right after it');
  c.pass(AGAIN_MS + 1); b.fire('click');
  assert.equal(c.buys(), 2, 'a tap of its own');
  c.pass(1000); b.fire('click');
  assert.equal(c.buys(), 2, 'online: the match has not answered');
  c.strikes.update('second', { ...loading(20), loads: 2 });
  c.pass(1000); b.fire('click');
  assert.deepEqual([c.buys(), c.line().textContent], [2, 'Aboard in 20 s']);
});

test('a buy that is refused, not sent or never answered can be tried again', () => {
  const c = column(), b = c.button(1), tap = (ms) => { c.pass(ms); b.fire('click'); return c.buys(); };
  c.strikes.update('second', EMPTY);
  assert.equal(tap(1000), 1);
  c.strikes.bought('second', false);
  assert.equal(tap(1000), 2);
  assert.equal(tap(1000), 2);
  assert.equal(tap(ANSWER_MS), 3);
  c.strikes.bought('second', false);
  c.send(false);
  assert.equal(tap(1000), 4);
  assert.equal(tap(1000), 5);
});

test('a tap meant to launch, just as the last drone left, buys nothing', () => {
  const c = column(), b = c.button(1);
  c.strikes.update('second', {});
  c.pass(5000);
  c.strikes.update('second', EMPTY);
  c.pass(200); b.fire('click');
  assert.equal(c.buys(), 0);
  c.pass(AGAIN_MS + 1); b.fire('click');
  assert.equal(c.buys(), 1);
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

test('a tap on a grey button arms nothing, plays the refused cue and says why; the line counts, and goes after about 2 s', () => {
  const c = column();
  c.strikes.update('drone', loading(12));
  c.pass(1000);
  c.button(0).fire('click');
  assert.equal(c.strikes.armed, null);
  assert.deepEqual(c.log, [['refused', 'drone', false]]);
  assert.equal(c.line().hidden, false);
  assert.equal(c.line().textContent, 'Next drone in 12 s');
  assert.equal(c.line().dataset.place, '0');
  assert.equal(c.timers.at(-1).ms, 2000);
  c.strikes.update('drone', loading(11));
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
  c.strikes.update('drone', loading(25));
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
  c.strikes.update('second', loading(20));
  writes = 0;
  for (let i = 1; i <= 600; i++) c.strikes.update('second', loading(20 - i / 60)); // ten seconds of loading
  assert.ok(writes <= 10 * 3, `the bar, the title and the label once a second: ${writes}`);
});

test('the Drone from the Kestrels: ready, the soonest of the next drones, all in the air, none', () => {
  const tally = createDroneTally(), T = RULES.uav.makeTime;
  assert.equal(tally.done(), null, 'no Kestrel: no button');
  tally.add(0, 11.2); tally.add(2, T);
  assert.equal(tally.done().count, 2);
  tally.add(0, 11.2); tally.add(0, 3.01);
  assert.deepEqual({ ...tally.done() }, { count: undefined, seconds: 3.01, total: T, reason: '' });
  tally.add(0, T); // all of its drones are up: none is being made
  assert.deepEqual({ ...tally.done() }, { count: undefined, seconds: undefined, total: undefined, reason: 'All drones are in the air' });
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

test('in a real match, sandbox and online alike: no drone ready is grey with the bar; with the last Kestrel gone it is gone', async () => {
  const level = await loadLevelFromDisk(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'valley_01');
  const match = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  const truck = createTank({ id: match.nextId++, side: 0, kind: 'uav', x: 0, z: 0, heading: 0 });
  match.tanks = [truck];
  const step = (s) => { for (let i = 0; i < Math.round(s / SIM_DT); i++) { stepMatch(match); drainEvents(match); } };
  const cents = (s) => s && { ...s, seconds: s.seconds && Math.round(s.seconds * 100) }; // the wire's
  const both = () => { const a = sandboxState(match); assert.deepEqual(cents(onlineState(match)), cents(a)); return a; };
  step(3); // the rack opens
  assert.equal(both().count, RULES.uav.drones);
  for (let i = 0; i < RULES.uav.inAir; i++) { assert.equal(orderDrone(match, 0, { x: 40 + i, z: 0 }).ok, true); step(SIM_DT); }
  assert.equal(both().reason, 'All drones are in the air', 'its rack counts full: nothing is being made');
  match.drones.length = 0; // all four lost: it makes one again
  step(1);
  assert.ok(Math.abs(both().seconds - RULES.uav.makeTime + 1) < 0.02);
  truck.path = [{ x: 30, z: 0 }]; // it drives: the button stays
  assert.ok(Math.abs(both().seconds - RULES.uav.makeTime + 1) < 0.02);
  truck.hp = 0;
  assert.equal(both(), null);
});
