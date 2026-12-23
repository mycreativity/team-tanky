// The dock in the bottom right corner while a Condor's launch is planned (issue #375, design J08n): the cross and the tick, with the line "Drag the line to bend it"
// above them. Plain DOM, written to only when it comes or goes. While it shows, the building menu and the option tiles make way (style.css).

import { icon } from './icons.js';

const SWALLOW_MS = 400; // as ui/place_screen.js: a double tap on the tick is not also a tap on the map

/** @param {HTMLElement} parent the game's buttons layer (ui/hud.js) @param {{onCancel(): void, onConfirm(): void}} o */
export function createLaunchDock(parent, { onCancel, onConfirm }) {
  const el = document.createElement('div');
  el.id = 'launch-dock';
  el.hidden = true;
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Launch the Condor');
  el.innerHTML = `<span class="launch-hint" role="status">Drag the line to bend it</span><button type="button" class="launch-cancel" data-own-cue>${icon('close', 16)}<span>Cancel</span></button><button type="button" class="launch-ok" data-own-cue>${icon('check', 16)}<span>Launch</span></button>`;
  let shown = false, gone = null, goneAt = -Infinity;
  const rest = () => { const r = el.getBoundingClientRect(); gone = { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }; };
  el.querySelector('.launch-cancel').addEventListener('click', () => { rest(); onCancel(); });
  el.querySelector('.launch-ok').addEventListener('click', () => { rest(); onConfirm(); });
  (parent.querySelector('.context-row') ?? parent).append(el);
  return {
    element: el,
    /** Shows or hides it; true when that changed (it is an edge-marker keep-out). */
    set(on, now = performance.now()) {
      if (on === shown) return false;
      shown = on; el.hidden = !on;
      if (!on) goneAt = now;
      return true;
    },
    /** Whether a tap at (x, y) falls on the dock that has just gone. */
    swallows: (x, y, now) => !shown && !!gone && now - goneAt < SWALLOW_MS && x >= gone.x0 && x <= gone.x1 && y >= gone.y0 && y <= gone.y1,
  };
}
