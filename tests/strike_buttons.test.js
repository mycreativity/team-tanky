// The column of strike buttons at the right edge (issue #378; design J08l to J08q): what each button shows, one armed at a time, the reason
// line, and that the page is written to only when something changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGAIN_MS, ANSWER_MS, createStrikeButtons } from '../src/ui/strike_buttons.js';
import { createKestrel } from '../src/ui/kestrel.js';
import { createSelection } from '../src/input/selection.js';

let writes = 0; // every write to the fake page after it was built
function fakeElement(tag) {
  const listeners = {}, classes = new Set(), attrs = {}, found = new Map();
  const counted = (target) => new Proxy(target, { set(o, k, v) { writes++; o[k] = v; return true; } });
  const el = counted({
    tag, hidden: false, textContent: '', innerHTML: '', title: '', className: '', id: '', type: '', children: [],
    dataset: counted({}), style: counted({}),
    classList: { add(c) { classes.add(c); }, toggle(c, on) { writes++; if (on) classes.add(c); else classes.delete(c); }, contains: (c) => classes.has(c) },
    setAttribute(k, v) { writes++; attrs[k] = v; },
    getAttribute: (k) => attrs[k],
    append(...c) { el.children.push(...c); },
    querySelector(s) { if (!found.has(s)) found.set(s, fakeElement('span')); return found.get(s); },
    addEventListener(type, fn) { listeners[type] = fn; },
    fire(type) { listeners[type]?.({ stopPropagation() {} }); },
  });
  return el;
}
const fakeDocument = () => ({ createElement: fakeElement, createElementNS: (ns, tag) => fakeElement(tag) });
const words = (line) => line.children.find((e) => e.className === 'msg-text').textContent;

/** A column with the Drone and a made-up second button that is bought for. */
function column(extra = {}) {
  globalThis.document = fakeDocument();
  const parent = fakeElement('div'), log = [], timers = [];
  const drone = createKestrel({ send: (pick) => log.push(['drone', pick]) }).strike;
  let stay = true, t = 10000, sent = true;
  const second = { id: 'second', name: 'Second', icon: '<svg></svg>', place: 1, title: 'Launch it', waits: 'Aboard', buys: 'Buy one', tap: (at) => { log.push(['second', at]); return stay; }, onArm: (on) => log.push(['second armed', on]),
    buy() { log.push(['buy']); return sent; } };
  const strikes = createStrikeButtons(parent, { buttons: [drone, second], onArm: (id) => log.push(['arm', id]), onRefused: (id, short) => log.push(['refused', id, short]), now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {}, ...extra });
  const button = (place) => parent.children.find((e) => e.dataset.place === String(place) && e.tag === 'button');
  const line = () => parent.children.find((e) => e.classList.contains('strike-reason'));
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
  assert.deepEqual([shownNumber(c.button(0)), c.button(0).dataset.under, label(c.button(0))], ['', 'bar', 'Drones aboard in 12 s']);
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
  assert.deepEqual([c.buys(), words(c.line()), c.log.at(-1)], [0, 'Not enough money', ['refused', 'second', true]]);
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
  assert.deepEqual([words(c.line()), c.buys()], ['Aboard in 1 s', 0]);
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
  assert.deepEqual([c.buys(), words(c.line())], [2, 'Aboard in 20 s']);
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

test('a tap on a grey button arms nothing, plays the refused cue and says why; the line counts, and goes after 4 s (#492)', () => {
  const c = column();
  c.strikes.update('drone', loading(12));
  c.pass(1000);
  c.button(0).fire('click');
  assert.equal(c.strikes.armed, null);
  assert.deepEqual(c.log, [['refused', 'drone', false]]);
  assert.equal(c.line().hidden, false);
  assert.equal(words(c.line()), 'Drones aboard in 12 s');
  assert.equal(c.line().dataset.place, '0');
  assert.equal(c.timers.at(-1).ms, 4000);
  c.strikes.update('drone', loading(11));
  assert.equal(words(c.line()), 'Drones aboard in 11 s', 'the line counts with its button');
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

test('aiming deselects (#457): arming any button of the column, a third one too, clears the selection; a grey tap and putting it away do not', () => {
  globalThis.document = fakeDocument();
  const parent = fakeElement('div'), selection = createSelection();
  const buttons = ['drone', 'condor', 'vulture'].map((id, place) => ({ id, name: id, icon: '<svg></svg>', place, waits: 'Aboard' })); // the Vulture: made up, no code of its own
  const strikes = createStrikeButtons(parent, { buttons, deselect: () => selection.clear() });
  const tap = (id) => parent.children.find((e) => e.id === `strike-${id}`).fire('click');
  for (const { id } of buttons) {
    strikes.update(id, loading(12));
    selection.set([1, 2]);
    tap(id);
    assert.deepEqual(selection.ids(), [1, 2], `${id}: a grey button leaves the selection alone`);
    strikes.update(id, {});
    tap(id);
    assert.deepEqual([strikes.armed, selection.ids()], [id, []], `${id}: armed, nothing selected`);
    selection.set([3]); // a box while aiming
    tap(id);
    assert.deepEqual([strikes.armed, selection.ids()], [null, [3]], `${id}: putting it away clears nothing`);
    selection.clear();
    tap(id); strikes.disarm();
    assert.deepEqual(selection.ids(), [], 'the old selection does not come back');
  }
  selection.set([1]);
  tap('drone');
  selection.set([2]);
  tap('vulture');
  assert.deepEqual([strikes.armed, selection.ids()], ['vulture', []], 'from one armed button to another');
});

test('a weapon that is earned (#437): a level that rises, yellow when full, three pulses and a line once, a reason instead of arming, a place that moves and a line that stays', () => {
  globalThis.document = fakeDocument();
  const parent = fakeElement('div'), refused = [];
  let sayNothing = () => {}, ms = 0;
  const strikes = createStrikeButtons(parent, { buttons: [{ id: 'v', name: 'V', icon: '', place: 2, title: 'Send the V', tap: () => true }], onRefused: (id, short) => refused.push(short), now: () => 0, setTimer: (fn, t) => { sayNothing = fn; ms = t; return 1; }, clearTimer() {} });
  const b = parent.children.find((e) => e.tag === 'button'), line = parent.children.find((e) => e.classList.contains('strike-reason')), READY = { level: 100, reason: '', place: 2 };
  const rise = () => b.querySelector('.strike-rise').style.transform, is = (c) => b.classList.contains(c), at = (level) => ({ ...READY, level, reason: `${level}%` });
  strikes.update('v', at(62)); b.fire('click');
  assert.deepEqual([b.dataset.look, rise(), label(b), words(line), refused.at(-1), strikes.armed, is('grey'), is('full')], ['waiting', 'translateY(38%)', 'V: 62%', '62%', false, null, true, false]);
  strikes.update('v', at(63)); assert.equal(words(line), '63%', 'the line counts with it');
  strikes.announce('v', 'V ready'); strikes.update('v', READY);
  assert.deepEqual([b.dataset.look, b.dataset.under, label(b), words(line), ms, is('full'), is('pulse')], ['ready', 'none', 'Send the V', 'V ready', 4000, true, true]);
  sayNothing(); assert.equal(line.hidden, true);
  assert.equal(strikes.update('v', { ...READY, place: 0 }), true, 'the edge markers measure again'); assert.equal(b.dataset.place, '0');
  strikes.update('v', { ...READY, reason: 'Not connected' }); b.fire('click');
  assert.deepEqual([b.dataset.look, words(line), refused.at(-1), strikes.armed], ['ready', 'Not connected', false, null]);
  strikes.update('v', READY); b.fire('click');
  const HINT = { ...READY, hint: 'Drag' };
  strikes.update('v', HINT); assert.deepEqual([words(line), line.dataset.tone, line.hidden], ['Drag', 'yellow', false]);
  strikes.say('v', 'No'); assert.deepEqual([words(line), line.dataset.tone], ['No', 'red'], 'a refusal (#492)');
  sayNothing(); assert.deepEqual([words(line), line.hidden], ['Drag', false], 'back after what a tap said');
  strikes.update('v', { ...READY, hint: '' }); assert.equal(line.hidden, true);
  strikes.update('v', HINT); strikes.disarm(); strikes.update('v', HINT); assert.equal(line.hidden, true, 'only while armed');
  strikes.update('v', { ...READY, level: 0 });
  assert.deepEqual([rise(), is('grey'), is('pulse'), label(b)], ['translateY(100%)', true, false, 'V'], 'sent');
});
