// The Condor's two docks in the bottom right corner (issue #375): plain DOM, written to only when a state or a number changes.
//   - createLaunchDock: the cross and the tick while a launch is planned (design J08n), with the line "Drag the line to bend it" above it. While it shows, the
//     building menu and the option tiles make way (style.css).
//   - createCondorBar: the selected truck's own bar (design J08p): [Drone], its price, the loading. Its state comes from ui/condor.js truckBarInto. A loaded truck has no tile.

import { RULES } from '../sim/rules.js';
import { formatPrice } from './money_format.js';
import { describe } from './help.js';
import { icon } from './icons.js';

const SWALLOW_MS = 400; // as ui/place_screen.js: a double tap on the tick is not also a tap on the map
const STEPS = 50; // the loading bar moves in 2 % steps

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

/** @param {HTMLElement} parent the game's buttons layer @param {{onLoad(): void}} o */
export function createCondorBar(parent, { onLoad }) {
  const el = document.createElement('div');
  el.id = 'condor-bar';
  el.hidden = true;
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', 'The Condor');
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'buy-button';
  b.dataset.ownCue = '';
  b.innerHTML = '<span class="tile-picture" aria-hidden="true"><span class="load-ground"></span><img class="buy-picture" src="assets/ui/units/bomber_drone.png" alt="" draggable="false"><span class="load-bar"><span class="load-fill"></span></span></span><span class="tile-foot"><span class="buy-name" aria-hidden="true">Drone</span><span class="buy-price"></span></span>';
  const price = b.querySelector('.buy-price'), ground = b.querySelector('.load-ground'), fill = b.querySelector('.load-fill');
  b.addEventListener('click', () => onLoad());
  describe(b, 'option:load');
  el.append(b);
  (parent.querySelector('.context-row') ?? parent).append(el);
  let state = null, foot = '', step = -1;
  const LABEL = { hq: 'Load a new drone', money: 'New drone: not enough money', away: 'New drone: only at your HQ', loading: 'The drone is being loaded', paused: 'Loading paused: stand still at your HQ' };
  return {
    element: el,
    /** `s` from truckBarInto, or null (no Condor selected). True when it came or went. */
    update(s) {
      const next = !s || s.state === 'loaded' ? null : s.state, moved = (next === null) !== (state === null);
      if (next !== state) {
        state = next;
        if (moved) el.hidden = next === null;
        if (next !== null) {
          b.dataset.load = next;
          b.classList.toggle('is-building', next === 'loading');
          b.setAttribute('aria-disabled', String(next !== 'hq'));
          b.setAttribute('aria-label', LABEL[next]);
        }
      }
      if (next === null) return moved;
      const text = next === 'away' ? 'At your HQ' : next === 'paused' ? 'Paused' : next === 'loading' ? `${s.seconds} s` : formatPrice(RULES.bomber.droneCost);
      if (text !== foot) { foot = text; price.textContent = text; }
      const k = Math.round(s.part * STEPS);
      if (k !== step) { step = k; ground.style.transform = fill.style.transform = `scaleX(${k / STEPS})`; }
      return moved;
    },
  };
}
