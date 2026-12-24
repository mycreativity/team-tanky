// The hint line in the match (style.css #hint): one short line at the bottom centre above the
// buttons, driven by the pure model in hints.js. It catches no taps (pointer-events none, a sibling of
// the canvas). When a selected tank would be under it, it moves to the top (under the clock) instead,
// so it never covers a tank the player has selected. The Owl's lines (hints.js `low`: J08t, J08ah) stay
// low while there are targets, also over the Viper that is selected, and rise just over a target that
// would lie under them. Motion is a CSS fade only; the DOM is written
// when the hint changes. The seen list lives in localStorage['wolfram.hints.seen'].

import { createHints } from './hints.js';

export const SEEN_KEY = 'wolfram.hints.seen';
export const HINTS_RESET_EVENT = 'wolfram:hints-reset'; // the hangar's "Show hints again" (#274) while this page already has a battle
const AVOID_PX = 40; // clear space around a selected tank's centre
const TARGET_PX = 22; // the same around a target's centre: its ring and a little
const TOP_PX = 60; // a line does not rise further than this from the top edge: there the match's top bar is
const SETTLE = 60; // frames without a target under the low place before a risen line comes down again

/** How many px the box `rect` {left, right, top, bottom} has to rise to lie clear of every one of the first `n` `targets` {x, y}; never into the top bar, also
 * when a whole column of them leaves no free place under it. */
export function liftOver(rect, targets, n = targets.length) {
  let lift = 0;
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < n; i++) {
      const { x, y } = targets[i];
      if (x <= rect.left - TARGET_PX || x >= rect.right + TARGET_PX || y <= rect.top - lift - TARGET_PX || y >= rect.bottom - lift + TARGET_PX) continue;
      lift = rect.bottom - y + TARGET_PX; again = true;
    }
  }
  return Math.min(lift, Math.max(0, rect.top - TOP_PX));
}

function readSeen(storage) {
  try {
    const list = JSON.parse(storage?.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

/**
 * @param {{getSetting(k): any, onSettingChange(fn): any, storage?: Storage | null}} opts
 * @returns {{model: object, element: HTMLElement, covers(x: number, y: number): void, place(): void}}
 *   model: createHints' object. Per frame: begin() / covers(x, y) for each selected tank's screen
 *   centre / target(x, y) for each target of the Owl / place() moves the line out of the way (a no-op while nothing is shown).
 */
export function createHintsView({ getSetting, onSettingChange, storage = typeof localStorage === 'undefined' ? null : localStorage }) {
  const element = document.createElement('div');
  element.id = 'hint';
  element.setAttribute('role', 'status');
  const text = document.createElement('span');
  element.append(text);
  document.body.appendChild(element);

  let rect = null; // the bottom position's box, measured when the text changes or the window resizes
  let covered = false;
  let low = false, lift = 0, free = 0, n = 0; // low: this line stays low (there were targets under it or elsewhere); lift: px it stands higher; targets[0 .. n - 1] this frame's
  const targets = [];
  function rise(px) { free = 0; if (px === lift) return; lift = px; element.style.setProperty('--hint-lift', `${px}px`); }

  const model = createHints({
    seen: readSeen(storage),
    enabled: () => getSetting('hints'),
    onSeen: (list) => { try { storage?.setItem(SEEN_KEY, JSON.stringify(list)); } catch { /* private mode: seen for this visit only */ } },
    onChange(id) {
      if (id) { text.textContent = model.textOf(id); rect = null; low = false; rise(0); } // the old text stays while it fades out, where it stood
      element.classList.toggle('hint-on', !!id);
      element.dataset.hint = id ?? '';
    },
  });
  onSettingChange((key) => { if (key === 'hints') model.refresh(); });
  addEventListener(HINTS_RESET_EVENT, () => model.reset());

  addEventListener('resize', () => { rect = null; });
  const measure = () => {
    const was = element.classList.contains('hint-top');
    element.classList.remove('hint-top');
    rect = element.getBoundingClientRect();
    if (was) element.classList.add('hint-top');
    if (lift) rect = { left: rect.left, right: rect.right, top: rect.top + lift, bottom: rect.bottom + lift }; // where it stands without the rise
  };

  return {
    model,
    element,
    /** Starts a frame's check: no selected tank is under the line yet. */
    begin() { covered = false; n = 0; },
    /** A selected tank is at (x, y) CSS px. */
    covers(x, y) {
      if (covered || !model.current) return;
      if (!rect) measure();
      covered = x > rect.left - AVOID_PX && x < rect.right + AVOID_PX && y > rect.top - AVOID_PX && y < rect.bottom + AVOID_PX;
    },
    /** A target of the Owl is at (x, y) CSS px. */
    target(x, y) { const p = targets[n++] ??= { x: 0, y: 0 }; p.x = x; p.y = y; },
    /** Ends the check: the line goes to the top while a selected tank is under its bottom place; one of the Owl's stays low once there are targets, and off them. */
    place() {
      if (model.low && n) low = true;
      if (low) {
        covered = false;
        if (!rect) measure();
        const px = liftOver(rect, targets, n);
        if (px >= lift || ++free > SETTLE) rise(px);
      }
      if (element.classList.contains('hint-top') !== covered) element.classList.toggle('hint-top', covered);
    },
  };
}
