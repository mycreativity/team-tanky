// The one family of messages (#492, design J12a and J08aq): the rules and the elements every message in the hangar and the battle is made with.
// The look is messages.css. Five kinds; the first that fits is the right one:
//   stop     the game cannot go on: the whole screen, one button (showStop; the start's own are journey/screens/loading)
//   window   an answer is needed (ui/steel.js and journey/ui/panels.js dialog)
//   notice   something to know that lasts: one at a time, NOTICE_ORDER, never in a battle
//   word     the answer to a tap, or news that asks nothing: goes by itself, the newest takes the place of the old one
//   line     the battle: what happened, under the clock (moments.js has its rules, match_hud.js its place)
// The battle's word, without a plate, is hints.js (which one) and hints_view.js (where). A sign on the thing itself (NEW, OFF, closed) is no message.
// The page is written to only when what is shown changes; the same message again starts its time again, without a blink.

import { plate } from './steel.js';

export const WORD_MS = 4000;
export const LONG_MS = 6000;
export const LONG_CHARS = 50;
/** How long a word of the hangar stays. */
export const durationOf = (text) => (text.length > LONG_CHARS ? LONG_MS : WORD_MS);

export const LOST_TEXT = { offline: 'No connection. Trying again…', maintenance: 'Back in a moment. We are working on the game.' };
export const LOST_SHORT = 'No connection';
export const NOTICE_ORDER = ['connection', 'update', 'message'];
/**
 * The one notice that shows, or null: {kind, text, tone, close}. `conn` as store.conn; `update` the app's line (below) or null; `message` {id, text} or null;
 * `home`: the hangar, where every notice may stand and the connection says its whole line. Elsewhere there is room for two words only.
 * `update` {text, short}; `room` says which of the two there is place for: 'whole' | 'short' | 'none' (#498).
 */
export function noticeOf({ conn = 'online', update = null, message = null, home = true, room = home ? 'whole' : 'none' }) {
  const all = {
    connection: LOST_TEXT[conn] ? { kind: 'connection', text: home ? LOST_TEXT[conn] : LOST_SHORT, tone: 'red', close: false } : null,
    update: update && room !== 'none' ? { kind: 'update', text: room === 'whole' ? update.text : update.short, tone: 'yellow', close: false } : null,
    message: home && message ? { kind: 'message', text: message.text, tone: 'horn', close: true } : null,
  };
  return all[NOTICE_ORDER.find((k) => all[k])] ?? null;
}

/**
 * One place where one message at a time stands. show(item, ms): `item.key` says whether it is the same message (its time starts again, `draw` is not
 * called). `draw(item | null)` writes the page.
 */
export function createSlot({ draw, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t) }) {
  let now = null, timer = null;
  const clear = () => { if (timer !== null) clearTimer(timer); timer = null; if (now) { now = null; draw(null); } };
  return {
    get current() { return now; },
    show(item, ms) {
      if (timer !== null) clearTimer(timer);
      const same = now?.key === item.key;
      now = item;
      timer = setTimer(() => { timer = null; clear(); }, ms);
      if (!same) draw(item);
    },
    clear,
  };
}

const NS = 'http://www.w3.org/2000/svg';
const SIGNS = { // [width, height, path]: the design's own (art/brand-v2/messages_492.py)
  horn: [14, 13, 'M0 4V8.6H2.6L4 12.5H6.3L5.3 8.6H6L12 12V.6L6 4ZM13.3 4.3C14.4 5 14.4 7.6 13.3 8.3Z'],
  alert: [15, 14, 'M7.5 0L15 13.5H0ZM6.6 4.5V9H8.4V4.5ZM6.6 10.2V12H8.4V10.2Z'],
  go: [7, 11, 'M0 0L6 5.5L0 11'],
  close: [8, 8, 'M0 0L8 8M8 0L0 8'],
};
function sign(doc, name) {
  const [w, h, d] = SIGNS[name], svg = doc.createElementNS(NS, 'svg'), path = doc.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h);
  svg.setAttribute('class', `msg-sign msg-${name}`); svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', d); path.setAttribute('fill-rule', 'evenodd');
  svg.append(path);
  return svg;
}

/**
 * A message: a dot (or a sign) and its words. `kind`: 'notice' | 'word' | 'line' | 'bare' (the battle's word, no plate). `onTap`: a tap area of 44 px over the whole of it (a line);
 * `onClose`: a cross. set({text, tone}) writes; tone 'yellow' | 'red' | 'horn' | 'attack' (red, the sign, a chevron) | 'building' (glass, a red sign, a chevron) |
 * 'you' | 'enemy' (a dot in that side's colour: a change of lead, #498).
 */
export function createMessage(kind, { doc = document, onTap = null, onClose = null, tapLabel = 'Go there', closeLabel = 'Take this message away' } = {}) {
  const el = doc.createElement('div'), words = doc.createElement('span'), dot = doc.createElement('i');
  el.className = `msg msg-is-${kind}`;
  el.setAttribute('role', 'status');
  dot.className = 'msg-dot'; dot.setAttribute('aria-hidden', 'true');
  words.className = 'msg-text';
  el.append(dot);
  if (kind === 'notice') el.append(sign(doc, 'horn'));
  if (kind === 'line') el.append(sign(doc, 'alert'));
  el.append(words);
  const button = (name, label, onclick) => {
    const b = doc.createElement('button');
    b.type = 'button'; b.className = `msg-${name}-tap`; b.dataset.ownCue = '';
    b.setAttribute('aria-label', label);
    b.onclick = onclick;
    return b;
  };
  if (onTap) { el.append(sign(doc, 'go')); el.append(button('go', tapLabel, onTap)); }
  if (onClose) { const b = button('close', closeLabel, onClose); b.append(sign(doc, 'close')); el.append(b); }
  el.set = ({ text, tone = 'yellow' }) => {
    if (words.textContent !== text) words.textContent = text;
    if (el.dataset.tone !== tone) el.dataset.tone = tone;
  };
  el.words = words;
  return el;
}

/** Makes the plate as narrow as its lines are: the browser balances them (text-wrap), but keeps the box at its full width. One read of the layout, so only after a new text or size. */
export function hug(el) {
  const { words } = el;
  words.style.width = '';
  if (words.offsetHeight < 30) return; // one line: as wide as its words already
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(words);
  const box = words.getBoundingClientRect(), scale = words.offsetWidth ? box.width / words.offsetWidth : 1;
  words.style.width = `${Math.ceil(range.getBoundingClientRect().width / (scale || 1)) + 1}px`;
}

/**
 * The word of the hangar: say(text, {good, news}). Red when it did not work, yellow (`good`) for what did and for news that is not bad. `news` waits while a window is open
 * (`busy()`), an answer to a tap in that window does not; call free() when a window has closed. It returns what takes the word away again,
 * if no other came since (#493: a save that turns out to have worked).
 */
export function createWord(root, { doc = document, busy = () => false, setTimer, clearTimer } = {}) {
  const el = createMessage('word', { doc });
  el.hidden = true;
  root.append(el);
  const slot = createSlot({ setTimer, clearTimer, draw(item) { el.hidden = !item; if (item) { el.set(item); hug(el); } } });
  let held = null;
  const put = (text, good) => {
    const mine = { key: `${good}|${text}`, text, tone: good ? 'yellow' : 'red' };
    slot.show(mine, durationOf(text));
    return () => { if (slot.current === mine) slot.clear(); };
  };
  const say = (text, { good = false, news = false } = {}) => {
    if (!news || !busy()) return put(text, good);
    const mine = held = { text, good };
    return () => { if (held === mine) held = null; };
  };
  say.free = () => { if (held !== null && !busy()) { const { text, good } = held; held = null; put(text, good); } };
  say.element = el;
  return say;
}

export const STOP_ID = 'message';
/** The whole screen, one button: the game could not start, or a new version is needed. `line` may be ''. The element is the page's own (index.html). */
export function showStop(doc, { head, line = '', button, onTap, el = doc.getElementById(STOP_ID) }) {
  const make = (tag, name, text) => { const n = doc.createElement(tag); n.className = name; if (text) n.textContent = text; return n; };
  const mark = make('img', 'stop-mark'), title = make('h1', 'stop-title', 'Wolfram '), tap = plate({ label: button, tone: 'yellow', onTap: () => onTap() });
  tap.classList.add('stop-button');
  mark.src = './assets/ui/mark.svg'; mark.alt = '';
  title.append(make('span', 'wordmark-accent', 'Valley'));
  el.setAttribute('role', 'alert');
  el.replaceChildren(mark, title, make('p', 'stop-head', head), ...(line ? [make('p', 'stop-line', line)] : []), tap);
  el.hidden = false;
  return el;
}
