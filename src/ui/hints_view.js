// The battle's word (#492, design J08aq; the rules of which one: hints.js): a hint or the answer to a tap, only words and a dot, at the foot of the
// screen (ui/messages.css .msg-is-bare). It catches no taps. Where it stands is worked out when its words change, the screen turns or a bar comes or
// goes (a ResizeObserver on the bars), never per frame:
//   - in the middle, FOOT px above the foot; on a screen narrower than WIDE in the middle of what the log leaves free; never over the log's column
//   - above an open bar (the building menu, the action tiles, the launch bar), and above the words beside it when it would touch them
//   - when a selected tank would be under it: under the clock, below the line
//   - the Owl's lines (hints.js `low`: J08t, J08ah) stay low while there are targets, and rise just over a target or a selected unit that would lie under them.
// Motion is a CSS fade only. The seen list lives in localStorage['wolfram.hints.seen'].

import { createHints } from './hints.js';
import { createMessage, hug } from './messages.js';

export const SEEN_KEY = 'wolfram.hints.seen';
export const HINTS_RESET_EVENT = 'wolfram:hints-reset'; // the hangar's "Show hints again" (#274) while this page already has a battle
const AVOID_PX = 40; // clear space around a selected tank's centre
const TARGET_PX = 22; // the same around a target's centre: its ring and a little
const FOOT = 22, SIDE = 8, WIDE = 800, LOG = 260 + SIDE; // the log's column (style.css #battle-log)
const OVER_BAR = 9, OVER_WORDS = 3; // above a bar, above the words beside it
const TOP_ROW = 78, TOP_ROWS = { on: 98, banner: 120 }; // under the line under the clock; in the final phase (#356, html data-final) lower: under the clock's plate and a change of lead, under the banner
const BARS = ['build-menu', 'options', 'launch-dock'], WORDS = '.context-status, .menu-line, .launch-hint, #buy-note';
const TOP_PX = 60; // a line does not rise further than this from the top edge: there the match's top bar is
const SETTLE = 60; // frames without a target under the low place before a risen line comes down again

/** How many px the box `rect` {left, right, top, bottom} has to rise to lie clear of every one of the first `n` `targets` {x, y}; never into the top bar, also
 * when a whole column of them leaves no free place under it. A target may have its own `r`. */
export function liftOver(rect, targets, n = targets.length) {
  let lift = 0;
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < n; i++) {
      const { x, y, r = TARGET_PX } = targets[i];
      if (x <= rect.left - r || x >= rect.right + r || y <= rect.top - lift - r || y >= rect.bottom - lift + r) continue;
      lift = rect.bottom - y + r; again = true;
    }
  }
  return Math.min(lift, Math.max(0, rect.top - TOP_PX));
}

/**
 * Where the word of `w` x `h` px stands low on a screen of `W` x `H`: {left, top, right, bottom}. `safe` {l, r, b}; `bars` the boxes of what stands in the
 * bottom right corner {top}, `words` the boxes of the lines beside them. Pure.
 */
export function wordPlace(w, h, { W, H, safe = { l: 0, r: 0, b: 0 }, bars = [], words = [] }) {
  const from = safe.l + LOG, to = W - safe.r - SIDE;
  const middle = W >= WIDE ? W / 2 : (from + to) / 2;
  const left = Math.round(Math.max(from, Math.min(middle - w / 2, to - w)));
  let bottom = H - Math.max(FOOT, safe.b + SIDE);
  for (const b of bars) bottom = Math.min(bottom, b.top - OVER_BAR);
  for (const b of words) if (b.right > left - SIDE && b.left < left + w + SIDE && b.bottom > bottom - h && b.top < bottom + OVER_WORDS) bottom = b.top - OVER_WORDS;
  bottom = Math.round(bottom);
  return { left, right: left + w, top: bottom - h, bottom };
}

function readSeen(storage) {
  try {
    const list = JSON.parse(storage?.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

/**
 * @param {{getSetting(k): any, onSettingChange(fn): any, onAnswer?: () => void, onMove?: () => void, storage?: Storage | null}} opts onAnswer: an answer to a tap comes on the screen; onMove: the word comes, goes or
 *   stands elsewhere (the edge markers keep off it, #501)
 * @returns {{model: object, element: HTMLElement, begin(): void, covers(x: number, y: number): void, target(x: number, y: number): void, place(): void}}
 *   model: createHints' object. Per frame, only while a word shows: begin() / covers(x, y) for each selected tank's screen centre / target(x, y) for each
 *   target of the Owl / place() moves the word out of the way.
 */
export function createHintsView({ getSetting, onSettingChange, onAnswer = () => {}, onMove = () => {}, storage = typeof localStorage === 'undefined' ? null : localStorage }) {
  const element = createMessage('bare');
  element.id = 'hint';
  document.body.appendChild(element);

  let rect = null, wide = 0; // its low place, until something changes there; the width of the screen then
  let covered = false, at = '';
  let low = false, lift = 0, free = 0, n = 0; // low: this word stays low (there were targets under it or elsewhere); lift: px it stands higher; points[0 .. n - 1] this frame's
  let targets = 0; // how many of them are the Owl's
  const points = [];
  const point = (x, y, r) => { const p = points[n++] ??= { x: 0, y: 0, r: 0 }; p.x = x; p.y = y; p.r = r; };

  const model = createHints({
    seen: readSeen(storage),
    enabled: () => getSetting('hints'),
    onSeen: (list) => { try { storage?.setItem(SEEN_KEY, JSON.stringify(list)); } catch { /* private mode: seen for this visit only */ } },
    onAnswer,
    onChange(id) {
      if (id) { element.set({ text: model.textOf(id), tone: model.tone }); hug(element); rect = null; low = false; lift = 0; covered = false; stand(); } // the old words stay while they fade out, where they stood
      element.classList.toggle('on', !!id);
      element.dataset.hint = id ?? '';
      onMove();
    },
  });
  onSettingChange((key) => { if (key === 'hints') model.refresh(); });
  addEventListener(HINTS_RESET_EVENT, () => model.reset());

  // The bars are made after this (main.js): they are looked for when a word first shows.
  let bars = [], watched = false;
  const again = () => { rect = null; if (model.current) stand(); };
  addEventListener('resize', () => { if (model.current) hug(element); again(); });
  function watch() {
    bars = BARS.map((id) => document.getElementById(id)).filter(Boolean);
    if (bars.length < BARS.length) return;
    watched = true;
    if (typeof ResizeObserver === 'undefined') return;
    const eye = new ResizeObserver(() => { if (model.current) again(); else rect = null; });
    for (const el of [...bars, ...document.querySelectorAll(WORDS)]) eye.observe(el);
  }
  const boxes = (list) => [...list].map((el) => el.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
  const px = (style, name) => parseFloat(style.getPropertyValue(name)) || 0;
  function measure() {
    if (!watched) watch();
    const style = getComputedStyle(document.documentElement);
    wide = innerWidth;
    rect = wordPlace(element.offsetWidth, element.offsetHeight, { W: wide, H: innerHeight, safe: { l: px(style, '--safe-l'), r: px(style, '--safe-r'), b: px(style, '--safe-b') }, bars: boxes(bars), words: boxes(document.querySelectorAll(WORDS)) });
  }
  /** Writes where it stands, only when that is another place. */
  function stand() {
    if (!rect) measure();
    const w = rect.right - rect.left, to = covered ? `translate(${Math.round((wide - w) / 2)}px, ${TOP_ROWS[document.documentElement.dataset.final] ?? TOP_ROW}px)` : `translate(${rect.left}px, ${Math.round(rect.top - lift)}px)`;
    if (to !== at) { at = to; element.style.transform = to; onMove(); }
  }

  return {
    model,
    element,
    /** Starts a frame's check: no selected tank is under the word yet. */
    begin() { covered = false; n = targets = 0; },
    /** A selected tank is at (x, y) CSS px. */
    covers(x, y) {
      if (!model.current) return;
      if (!rect) measure();
      if (model.low) point(x, y, AVOID_PX);
      covered ||= x > rect.left - AVOID_PX && x < rect.right + AVOID_PX && y > rect.top - AVOID_PX && y < rect.bottom + AVOID_PX;
    },
    /** A target of the Owl is at (x, y) CSS px. */
    target(x, y) { targets++; point(x, y, TARGET_PX); },
    /** Ends the check: the word goes under the clock while a selected tank is under its low place; one of the Owl's stays low once there are targets, and off them. */
    place() {
      if (!model.current) return;
      if (model.low && targets) low = true;
      if (low) {
        covered = false;
        if (!rect) measure();
        const up = liftOver(rect, points, n);
        if (up >= lift || ++free > SETTLE) { free = 0; lift = up; }
      }
      stand();
    },
  };
}
