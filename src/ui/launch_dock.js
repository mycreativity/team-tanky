// The dock in the bottom right corner while a Condor's launch (issue #375, design J08n) or a Vulture's strip (issue #437, design J08ae) is planned: the cross and the
// tick, with a line of help above them. Plain DOM, written to only when it comes or goes. While it shows, the building menu and the option tiles make way (style.css).

import { icon } from './icons.js';
import { formatPrice } from './money_format.js';
import { RULES } from '../sim/rules.js';

const SWALLOW_MS = 400; // as ui/place_screen.js: a double tap on the tick is not also a tap on the map
const WORDS = {
  condor: { group: 'Launch the Condor', hint: 'Drag the line to bend it', ok: () => 'Launch' },
  vulture: { group: 'Send the Vulture', hint: 'Drag again to change it', ok: () => `Send · ${formatPrice(RULES.airstrike.cost)}` },
};

/** @param {HTMLElement} parent the game's buttons layer (ui/hud.js) @param {{onCancel(): void, onConfirm(): void}} o */
export function createLaunchDock(parent, { onCancel, onConfirm }) {
  const el = document.createElement('div');
  el.id = 'launch-dock';
  el.hidden = true;
  el.setAttribute('role', 'group');
  el.innerHTML = `<span class="launch-hint" role="status"></span><button type="button" class="launch-cancel" data-own-cue>${icon('close', 16)}<span>Cancel</span></button><button type="button" class="launch-ok" data-own-cue>${icon('check', 16)}<span></span></button>`;
  let shown = null, gone = null, goneAt = -Infinity;
  const rest = () => { const r = el.getBoundingClientRect(); gone = { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }; };
  el.querySelector('.launch-cancel').addEventListener('click', () => { rest(); onCancel(); });
  el.querySelector('.launch-ok').addEventListener('click', () => { rest(); onConfirm(); });
  (parent.querySelector('.context-row') ?? parent).append(el);
  return {
    element: el,
    /** Shows it for `weapon` ('condor' | 'vulture') or hides it (null); true when that changed (it is an edge-marker keep-out). */
    set(weapon, now = performance.now()) {
      if (weapon === shown) return false;
      shown = weapon; el.hidden = !weapon;
      if (!weapon) { goneAt = now; return true; }
      const w = WORDS[weapon];
      el.setAttribute('aria-label', w.group);
      el.querySelector('.launch-hint').textContent = w.hint;
      el.querySelector('.launch-ok span').textContent = w.ok();
      return true;
    },
    /** Whether a tap at (x, y) falls on the dock that has just gone. */
    swallows: (x, y, now) => !shown && !!gone && now - goneAt < SWALLOW_MS && x >= gone.x0 && x <= gone.x1 && y >= gone.y0 && y <= gone.y1,
  };
}
