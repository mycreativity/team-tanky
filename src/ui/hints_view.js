// The hint line in the match (style.css #hint): one short line at the bottom centre above the
// buttons, driven by the pure model in hints.js. It catches no taps (pointer-events none, a sibling of
// the canvas). When a selected tank would be under it, it moves to the top (under the clock) instead,
// so it never covers a tank the player has selected. Motion is a CSS fade only; the DOM is written
// when the hint changes. The seen list lives in localStorage['tanky.hints.seen'].

import { createHints, HINTS } from './hints.js';

export const SEEN_KEY = 'tanky.hints.seen';
export const HINTS_RESET_EVENT = 'tanky:hints-reset'; // the hangar's "Show hints again" (#274) while this page already has a battle
const AVOID_PX = 40; // clear space around a selected tank's centre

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
 *   centre / place() moves the line out of the way (a no-op while nothing is shown).
 */
export function createHintsView({ getSetting, onSettingChange, storage = typeof localStorage === 'undefined' ? null : localStorage }) {
  const element = document.createElement('div');
  element.id = 'hint';
  element.setAttribute('role', 'status');
  const text = document.createElement('span');
  element.append(text);
  document.body.appendChild(element);

  const model = createHints({
    seen: readSeen(storage),
    enabled: () => getSetting('hints'),
    onSeen: (list) => { try { storage?.setItem(SEEN_KEY, JSON.stringify(list)); } catch { /* private mode: seen for this visit only */ } },
    onChange(id) {
      if (id) text.textContent = HINTS[id].text; // the old text stays while it fades out
      element.classList.toggle('hint-on', !!id);
      element.dataset.hint = id ?? '';
      rect = null;
    },
  });
  onSettingChange((key) => { if (key === 'hints') model.refresh(); });
  addEventListener(HINTS_RESET_EVENT, () => model.reset());

  let rect = null; // the bottom position's box, measured when the text changes or the window resizes
  let covered = false;
  addEventListener('resize', () => { rect = null; });
  const measure = () => {
    const was = element.classList.contains('hint-top');
    element.classList.remove('hint-top');
    rect = element.getBoundingClientRect();
    if (was) element.classList.add('hint-top');
  };

  return {
    model,
    element,
    /** Starts a frame's check: no selected tank is under the line yet. */
    begin() { covered = false; },
    /** A selected tank is at (x, y) CSS px. */
    covers(x, y) {
      if (covered || !model.current) return;
      if (!rect) measure();
      covered = x > rect.left - AVOID_PX && x < rect.right + AVOID_PX && y > rect.top - AVOID_PX && y < rect.bottom + AVOID_PX;
    },
    /** Ends the check: the line goes to the top while a selected tank is under its bottom place. */
    place() {
      if (element.classList.contains('hint-top') !== covered) element.classList.toggle('hint-top', covered);
    },
  };
}
