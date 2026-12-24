// The one family of messages (#492, design J12a, J08aq): which one shows, for how long, what takes its place, and where it stands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMessage, createSlot, createWord, durationOf, LONG_CHARS, LONG_MS, LOST_SHORT, LOST_TEXT, noticeOf, showStop, WORD_MS } from '../src/ui/messages.js';
import { createNotices } from '../src/journey/notices.js';
import { createMoments, HQ_ALERT_GAP, LINE_ORDER, LINE_S, lineText } from '../src/ui/moments.js';
import { createHints, HINTS } from '../src/ui/hints.js';
import { createHealthBars } from '../src/ui/health_bars.js';
import { wordPlace } from '../src/ui/hints_view.js';
import { RULES } from '../src/sim/rules.js';
import { BROKEN_TEXT, NEEDED_TEXT, RESTART_TEXT, STORE_TEXT, STORE_TEXT_IOS, UPDATING_TEXT, shortOf } from '../src/platform/live_update.js';
import { OLD_WORDS, whyNot } from '../src/journey/switches.js';
import { tooOldView } from '../src/journey/screens/loading/model.js';
import { SAY as HANGAR } from '../src/journey/screens/hangar/model.js';
import { SAY as UNIT } from '../src/journey/screens/unit/model.js';
import { SAY as LOADOUT } from '../src/journey/screens/loadout/model.js';
import { SAY as LOOK } from '../src/journey/screens/look/model.js';
import { SAY as PROFILE } from '../src/journey/screens/profile/model.js';
import { fakeDom, fakeTimers } from './helpers/fake_dom.js';

const MESSAGE = { id: 'a', text: 'Tonight at eight we play together.' };

test('one notice at a time: the connection, then the app, then the message of the owner', () => {
  const all = { conn: 'offline', update: { text: 'Updating…', short: 'Updating…' }, message: MESSAGE };
  assert.deepEqual(noticeOf(all), { kind: 'connection', text: LOST_TEXT.offline, tone: 'red', close: false });
  assert.equal(noticeOf({ ...all, conn: 'maintenance' }).text, LOST_TEXT.maintenance);
  assert.deepEqual(noticeOf({ ...all, conn: 'online' }), { kind: 'update', text: 'Updating…', tone: 'yellow', close: false });
  assert.deepEqual(noticeOf({ ...all, conn: 'online', update: null }), { kind: 'message', text: MESSAGE.text, tone: 'horn', close: true });
  assert.equal(noticeOf({}), null);
});

test('outside the hangar the connection shows in two words, the app where there is room, the message of the owner never', () => {
  const update = { text: STORE_TEXT, short: shortOf(STORE_TEXT) }, out = { update, message: MESSAGE, home: false };
  assert.equal(noticeOf({ ...out, conn: 'offline', room: 'whole' }).text, LOST_SHORT, 'the connection goes first');
  assert.equal(noticeOf(out), null);
  assert.deepEqual(noticeOf({ ...out, room: 'short' }), { kind: 'update', text: 'Update the app', tone: 'yellow', close: false });
  assert.equal(noticeOf({ ...out, room: 'whole' }).text, STORE_TEXT);
});

test('the short words of the app are no longer than "No connection" by more than a letter (J12b: the room there is)', () => {
  for (const t of [STORE_TEXT, STORE_TEXT_IOS, BROKEN_TEXT, RESTART_TEXT, NEEDED_TEXT, UPDATING_TEXT]) assert.ok(shortOf(t).length <= LOST_SHORT.length + 1, shortOf(t));
});

test('a word stays 4 s, a long one 6 s', () => {
  assert.deepEqual([WORD_MS, LONG_MS], [4000, 6000]);
  assert.equal(durationOf('x'.repeat(LONG_CHARS)), WORD_MS);
  assert.equal(durationOf('x'.repeat(LONG_CHARS + 1)), LONG_MS);
});

test('a place holds one message: the newest replaces, the same one starts its time again without a write', () => {
  const t = fakeTimers(), log = [];
  const slot = createSlot({ ...t, draw: (item) => log.push(item?.key ?? null) });
  slot.show({ key: 'a' }, 4000); t.pass(3000);
  slot.show({ key: 'a' }, 4000); t.pass(3000);
  assert.deepEqual(log, ['a'], 'again: no blink, and its time started again');
  slot.show({ key: 'b' }, 4000); t.pass(3999);
  assert.deepEqual(log, ['a', 'b']);
  t.pass(1);
  assert.deepEqual(log, ['a', 'b', null]);
  slot.clear();
  assert.deepEqual([log.length, t.waiting], [3, 0]);
});

test('the word: red for what did not work, yellow for what did; news waits for a window to close, an answer does not', () => {
  const { doc } = fakeDom(), t = fakeTimers();
  let open = false;
  const say = createWord(doc.body, { doc, busy: () => open, ...t }), el = say.element;
  const now = () => (el.hidden ? null : [el.words.textContent, el.dataset.tone]);
  say('No connection. Nothing changed.');
  assert.deepEqual(now(), ['No connection. Nothing changed.', 'red']);
  say('Link copied', { good: true });
  assert.deepEqual(now(), ['Link copied', 'yellow']);
  t.pass(4000);
  assert.equal(now(), null);
  open = true;
  say('Konkie says no', { news: true });
  assert.equal(now(), null, 'news waits');
  say('Too many tries.');
  assert.deepEqual(now(), ['Too many tries.', 'red'], 'the answer to a tap in the window');
  say.free();
  assert.equal(now()[0], 'Too many tries.', 'still open');
  t.pass(4000); open = false; say.free();
  assert.deepEqual(now(), ['Konkie says no', 'red'], 'in its own colour');
  t.pass(4000); say.free();
  assert.equal(now(), null, 'once');
});

test('a message of the family is said to a screen reader, and its tap areas have a name', () => {
  const { doc } = fakeDom();
  let taps = 0, closed = 0;
  const line = createMessage('line', { doc, onTap: () => taps++ }), notice = createMessage('notice', { doc, onClose: () => closed++ });
  assert.deepEqual([line.getAttribute('role'), notice.getAttribute('role')], ['status', 'status']);
  const go = line.find('msg-go-tap'), cross = notice.find('msg-close-tap');
  assert.ok(go.getAttribute('aria-label') && cross.getAttribute('aria-label'));
  go.click(); cross.click();
  assert.deepEqual([taps, closed], [1, 1]);
});

test('the same words again write nothing', () => {
  const { doc, writes, reset } = fakeDom(), el = createMessage('line', { doc });
  el.set({ text: 'One minute left', tone: 'yellow' });
  reset();
  for (let i = 0; i < 300; i++) el.set({ text: 'One minute left', tone: 'yellow' });
  assert.equal(writes(), 0);
});

test('a stop fills the page: what is wrong, and one button', () => {
  const { doc } = fakeDom();
  let taps = 0;
  const before = globalThis.document;
  globalThis.document = doc; // steel.js plate()
  try {
    const el = showStop(doc, { head: 'New version', line: 'Reload the page to play on.', button: 'Reload', onTap: () => taps++ });
    assert.equal(el.getAttribute('role'), 'alert');
    assert.equal(el.hidden, false);
    assert.equal(el.find('stop-head').textContent, 'New version');
    el.find('stop-button').click();
    assert.equal(taps, 1);
  } finally { globalThis.document = before; }
});

// ---- The hangar's (journey/notices.js)
function hangar(state, storage = null) {
  const { doc, writes, reset } = fakeDom(), root = doc.createElement('div'), kept = new Map();
  for (const name of ['j-screens', 'j-over', 'j-notes']) { const n = doc.createElement('div'); n.className = name; root.append(n); }
  root.dataset.place = 'hangar';
  let now = { conn: 'online', switches: null, ...state };
  const subs = [];
  const store = { get: () => now, on: (pick, fn) => subs.push(fn), set(s) { now = { ...now, ...s }; for (const fn of subs) fn(); } };
  storage ??= { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) };
  const m = createNotices({ root, store, storage, doc });
  m.check();
  const el = root.find('j-notices').children[0];
  return { m, root, store, storage, doc, el, writes, reset, text: () => (el.hidden ? null : el.words.textContent) };
}

test('the message of the owner goes with its cross and does not come back; a new one shows (#480)', () => {
  const p = hangar({ switches: { message: MESSAGE } });
  assert.equal(p.text(), MESSAGE.text);
  p.el.find('msg-close-tap').click();
  assert.equal(p.text(), null);
  p.store.set({ switches: { message: { ...MESSAGE } } });
  assert.equal(p.text(), null, 'the same message, sent again');
  const again = hangar({ switches: { message: MESSAGE } }, p.storage);
  assert.equal(again.text(), null, 'nor after a restart');
  p.store.set({ switches: { message: { id: 'b', text: 'Another one.' } } });
  assert.equal(p.text(), 'Another one.');
});

test('too old for the server: the update text on every screen, never "No connection"; it goes with the right version (#498)', () => {
  const p = hangar({ conn: 'old' });
  assert.equal(p.text(), UPDATING_TEXT, 'before the app has said anything');
  p.m.update(NEEDED_TEXT);
  assert.equal(p.text(), NEEDED_TEXT);
  for (const place of ['name', 'first_look', 'look', 'unit', 'profile', 'friends', 'road', 'settings', 'loadout', 'result']) {
    p.root.dataset.place = place; p.m.check();
    assert.equal(p.text(), 'Reopen the app', place);
  }
  p.root.dataset.place = 'loadout'; p.m.check();
  assert.equal(p.root.classList.contains('is-lost'), true, 'its two lines make place, as for a lost connection');
  p.store.set({ conn: 'offline' });
  assert.equal(p.text(), LOST_SHORT, 'really gone: that goes first');
  p.store.set({ conn: 'online' });
  assert.equal(p.text(), null, 'the loadout has no update text while the app can play');
  p.root.dataset.place = 'hangar'; p.m.update(null); p.m.check();
  assert.equal(p.text(), null);
});

test('what a tap on a grey button says: the reason there is (#498)', () => {
  assert.deepEqual(['offline', 'connecting', 'maintenance', 'old'].map(whyNot), ['offline', 'offline', 'maintenance', 'old']);
  for (const SAY of [HANGAR, UNIT, LOADOUT, LOOK, PROFILE]) assert.equal(SAY.old, OLD_WORDS);
});

test('J00f: the stop says what the app found, and its button does something about it (#498)', () => {
  const say = (t) => { const v = tooOldView(t); return [v.line, v.button, !!v.get]; };
  assert.deepEqual(say(NEEDED_TEXT), ['This version is too old for the server.', 'Update', false]);
  assert.deepEqual(say(null), say(NEEDED_TEXT));
  assert.deepEqual(say(UPDATING_TEXT), ['Updating…', 'Update', false]);
  assert.deepEqual(say(BROKEN_TEXT), ['The server has a broken update. Try again later.', 'Try again', false]);
  assert.deepEqual(say(STORE_TEXT), ['This app is too old. Download the new one and open it to install.', 'Download', true]);
  assert.deepEqual(say(STORE_TEXT_IOS), ['This app is too old. Install a new build.', 'Try again', false]);
  assert.deepEqual(say(RESTART_TEXT), ['The update is ready. Close the game and open it again.', 'Try again', false]);
});

test('the connection notice comes and goes by itself, over what was there', () => {
  const p = hangar({ switches: { message: MESSAGE } });
  p.store.set({ conn: 'offline' });
  assert.equal(p.text(), LOST_TEXT.offline);
  assert.equal(p.root.classList.contains('is-lost'), true);
  p.root.dataset.place = 'friends'; p.m.check();
  assert.equal(p.text(), LOST_SHORT);
  p.store.set({ conn: 'online' });
  assert.equal(p.text(), null, 'the message is the hangar\'s');
  assert.equal(p.root.classList.contains('is-lost'), false);
  p.root.dataset.place = 'hangar'; p.m.check();
  assert.equal(p.text(), MESSAGE.text);
});

test('the update text of the app: whole in the hangar and the start, short elsewhere, not where it would cover something (#498)', () => {
  const p = hangar({}), at = (place) => { p.root.dataset.place = place; p.m.check(); return p.text(); };
  p.m.update(STORE_TEXT);
  assert.equal(p.text(), STORE_TEXT);
  assert.equal(at('start'), STORE_TEXT);
  for (const place of ['name', 'first_look', 'look', 'unit', 'profile', 'friends', 'road', 'settings']) assert.equal(at(place), 'Update the app', place);
  assert.equal(p.root.classList.contains('has-notice'), true);
  for (const place of ['loadout', 'result', 'versus']) assert.equal(at(place), null, place);
  assert.equal(p.root.classList.contains('has-notice'), false);
  at('name'); p.store.set({ conn: 'offline' });
  assert.equal(p.text(), LOST_SHORT);
  p.store.set({ conn: 'online' });
  assert.equal(p.text(), 'Update the app', 'back when the connection is');
});

test('the notice lies under the windows, and a check that changes nothing writes nothing to it', () => {
  const p = hangar({ switches: { message: MESSAGE } }), order = p.root.children.map((c) => c.className);
  assert.ok(order.indexOf('j-notices') < order.indexOf('j-over') && order.indexOf('j-notices') > order.indexOf('j-screens'));
  const text = p.el.words;
  let n = 0;
  const own = p.el.set; p.el.set = (x) => { n++; own(x); };
  for (let i = 0; i < 100; i++) p.m.check();
  assert.deepEqual([n, text.textContent], [0, MESSAGE.text]);
});

// ---- The line of the battle (moments.js)
const attack = (id, hq = false) => ({ id, hq, name: hq ? null : 'Plant', x: id, z: 2 });
const news = (more) => ({ ready: null, name: null, ids: [], ...more });

test('the order of the lines: an attack, the last minute, a lead, what is ready, ranks', () => {
  assert.deepEqual(LINE_ORDER, ['hqHit', 'buildingHit', 'lastMinute', 'leadYou', 'leadEnemy', 'extWheeledReady', 'extTrackedReady', 'rankUp']);
});

test('everything in one frame: the highest shows, the others wait their turn, 4 s at most', () => {
  const m = createMoments(), at = RULES.matchTime - 60;
  m.update(at - 1, 0, null);
  const all = [news({ ready: 'extWheeledReady', name: 'Jackal #14 reached rank 2', ids: [1] }), [attack(1), attack(2, true)]];
  let s = m.update(at, 0, null, false, null, ...all);
  assert.deepEqual([s.line, s.fired, s.target], ['hqHit', true, { x: 2, z: 2 }]);
  s = m.update(at + LINE_S - 0.1, 0, null);
  assert.equal(s.line, 'hqHit');
  s = m.update(at + LINE_S, 0, null);
  assert.deepEqual([s.line, s.target], ['buildingHit', { x: 1, z: 2 }], 'the next in the order, with its own place to go to');
  s = m.update(at + 2 * LINE_S, 0, null);
  assert.equal(s.line, null, 'the others waited longer than 4 s: unseen');
});

test('a higher line takes the place at once, a lower one waits; what was pushed away does not come back', () => {
  const m = createMoments();
  m.update(20, 0, null);
  m.update(21, 0, null, false, null, news({ ready: 'extWheeledReady' }));
  assert.equal(m.state.line, 'extWheeledReady');
  m.update(22, 0, null, false, null, news({ name: 'Jackal #14 reached rank 2', ids: [1] }));
  assert.equal(m.state.line, 'extWheeledReady', 'ranks wait');
  m.update(23, 0, null, false, null, null, [attack(1)]);
  assert.equal(m.state.line, 'buildingHit');
  assert.equal(m.update(27, 0, null).line, null, 'the rank has waited 5 s');
});

test('two attacks: the newest building shows and is the one a tap goes to; the HQ goes over both', () => {
  const m = createMoments();
  m.update(20, 0, null);
  m.update(21, 0, null, false, null, null, [attack(1)]);
  assert.deepEqual(m.update(22, 0, null, false, null, null, [attack(3)]).target, { x: 3, z: 2 });
  m.update(23, 0, null, false, null, null, [attack(9, true)]);
  const s = m.update(24, 0, null, false, null, null, [attack(4)]);
  assert.deepEqual([s.line, s.target, s.fired], ['hqHit', { x: 9, z: 2 }, true], 'the warning sounds at once, the line of the HQ stays');
  assert.ok(HQ_ALERT_GAP > LINE_S);
});

test('several units with a new rank are one line', () => {
  const m = createMoments();
  m.update(20, 0, null);
  m.update(21, 0, null, false, null, news({ name: 'Jackal #14 reached rank 2', ids: [1] }));
  assert.equal(lineText(m.state), 'Jackal #14 reached rank 2');
  m.update(22, 0, null, false, null, news({ name: 'Bison #3 reached rank 3', ids: [2, 3] }));
  assert.equal(lineText(m.state), '3 units reached a new rank');
  m.update(23, 0, null, false, null, news({ name: 'Jackal #14 reached rank 3', ids: [1] }));
  assert.equal(lineText(m.state), '3 units reached a new rank', 'the same unit twice is one');
  assert.equal(m.update(27, 0, null).line, null);
});

// ---- The battle's word (hints.js, hints_view.js)
test('an answer goes over a hint and the hint comes back; the same answer again starts its time again', () => {
  const h = createHints(), show = (t) => h.frame(t, 0, false, 0);
  h.start(); show(0);
  h.event('refusal', 'Not in your loadout');
  assert.deepEqual([h.textOf(h.current), h.tone], ['Not in your loadout', 'red']);
  let t = 0;
  for (; t < 3000; t += 100) show(t);
  h.event('refusal', 'Not in your loadout');
  for (; t < 6500; t += 100) show(t);
  assert.equal(h.textOf(h.current), 'Not in your loadout');
  for (; t < 7500; t += 100) show(t);
  assert.deepEqual([h.current, h.tone], ['select', 'yellow']);
});

test('while an attack is announced a new hint waits, the one that stands stays, an answer shows', () => {
  const h = createHints();
  h.start(); h.hold(true);
  h.event('line', 'Contact lost');
  assert.equal(h.textOf(h.current), 'Contact lost');
  h.hold(false);
  const k = createHints();
  k.start(); k.frame(0, 0, false, 0);
  k.hold(true);
  assert.equal(k.current, 'select');
  k.event('select');
  assert.equal(k.current, null, 'the next one waits');
  k.hold(false);
  assert.equal(k.current, 'move');
});

test('the newest answer stays: one beside a strike button puts the word away, and the other way round', () => {
  let answers = 0;
  const h = createHints({ onAnswer: () => answers++ });
  h.start(); h.frame(0, 0, false, 0);
  h.event('refusal', 'Not enough money');
  assert.equal(answers, 1);
  h.cover(true);
  assert.equal(h.current, null);
  h.cover(false);
  assert.equal(h.current, 'select', 'the hint, not the old answer');
});

test('what the game did by itself waits for a match, shows with hints off too, and is not red', () => {
  const h = createHints({ enabled: () => false });
  h.event('note', 'Lighter ground from the next start');
  assert.equal(h.current, null);
  h.start();
  assert.deepEqual([h.textOf(h.current), h.tone], ['Lighter ground from the next start', 'yellow']);
  for (let t = 0; t <= HINTS.note.ms + 200; t += 100) h.frame(t, 0, false, 0);
  assert.equal(h.current, null);
});

test('the word stands in the middle at the foot, clear of the log, the open bar and what is beside it', () => {
  const wide = { W: 844, H: 390 }, small = { W: 667, H: 375 }, notch = { W: 852, H: 393, safe: { l: 59, r: 59, b: 21 } };
  assert.deepEqual(wordPlace(200, 18, wide), { left: 322, right: 522, top: 350, bottom: 368 });
  const s = wordPlace(300, 36, small);
  assert.ok(s.left >= 268 && s.right <= 667 - 8, 'between the log and the edge');
  const n = wordPlace(300, 36, notch);
  assert.ok(n.left >= 59 + 268 && n.right <= 852 - 59 - 8 && n.bottom <= 393 - 21);
  assert.equal(wordPlace(200, 18, { ...wide, bars: [{ top: 313 }] }).bottom, 304, 'above the building menu');
  assert.equal(wordPlace(200, 18, { ...small, bars: [{ top: 298 }], words: [{ left: 400, right: 560, top: 272, bottom: 290 }] }).bottom, 269, 'above "Power: 1 of 6 used"');
  assert.equal(wordPlace(200, 18, { ...wide, words: [{ left: 700, right: 830, top: 350, bottom: 366 }] }).bottom, 368, 'words further away do not lift it');
});

test('under the line of the battle no sign is drawn, HIDDEN nor NO POWER, and it comes back', () => {
  const { doc } = fakeDom(), saved = { document: globalThis.document, listen: globalThis.addEventListener };
  globalThis.document = doc; globalThis.addEventListener = () => {};
  try {
    let line = null, reads = 0;
    const bars = createHealthBars(doc.body, { line: () => { reads++; return line; } });
    const items = [{ x: 422, y: 60, fill: 1, tone: 'ok', tag: 'Hidden' }, { x: 100, y: 200, fill: 1, tone: 'ok', tag: 'Hidden' }];
    const shown = () => bars.element.children.map((b) => !b.hidden).slice(0, 2);
    bars.update(items, 2);
    assert.deepEqual(shown(), [true, true]);
    line = { left: 305, right: 539, top: 39, bottom: 70 };
    bars.update(items, 2);
    assert.deepEqual(shown(), [false, true]);
    line = null;
    bars.update(items, 2);
    assert.deepEqual(shown(), [true, true]);
    reads = 0; bars.update(items, 0);
    assert.equal(reads, 0, 'without units nothing is asked');
  } finally { globalThis.document = saved.document; globalThis.addEventListener = saved.listen; }
});

test('a notice is hidden in a battle, not on the result that stands over the battlefield', () => {
  const css = readFileSync(new URL('../src/journey/journey.css', import.meta.url), 'utf8');
  const hiding = css.split('\n').filter((l) => /data-scene="battle"/.test(l) && /\.j-notices/.test(l) && /visibility: hidden/.test(l));
  assert.equal(hiding.length, 1);
  assert.match(hiding[0], /:not\(\[data-battle="over"\]\)/);
});
