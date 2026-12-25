// The edge markers (task 07; style.css #edge-markers): the page side of src/ui/awareness.js. A
// fixed pool of MARKER_MAX buttons, each a 44 px tap target with a small pill in it: a dot in the
// kind's colour (alert for a tank under fire or lost, your side's colour for a selected group and an armed Condor's truck,
// the enemy's for your base under attack, a diamond) and a count when it stands for more than one tank. No text, no
// icons. A tap glides the camera there (onTap(x, z)); the buttons sit over the canvas, so the
// tap never reaches the map and never orders the selected tanks.
//
// The layer is inset by the safe area in CSS; its box and the keep-outs (the match HUD, the menu
// button, [Box], the side switch, the frame-rate line, the money, the building menu, the options bar, the launch dock and the line above it (#446), the bar and the title while a building is placed (#400) the
// battle's word while it shows (#501, J08am) and the strike buttons) are read on resize, on demand (measure),
// and again while one of them is still empty (the HUD hidden in the lobby), never on a frame
// otherwise. A button's transform, kind and count are written only when they change; a pulse
// (a hit) restarts its CSS animation by swapping between two identical keyframes, so no layout
// is read to restart it.

import { MARKER_MAX, MARKER_R } from './awareness.js';
import { colourOf } from './sides.js';

export const LABEL = { hit: 'Your tank under fire', hq: 'Your base is under attack', lost: 'Your tank lost', truck: 'Your Condor with a drone', selected: 'Your selected tanks' };
const KEEP_OUT = ['#match-hud', '#menu-button', '#select-box', '#small-map', '#side-switch', '#hud', '#money', '#build-menu', '#options', '#launch-dock', '#launch-dock .launch-hint', '#build-bar', '#hint.on', '#build-title', '#controls .context-status', '#island', '#strike-drone', '#strike-condor', '#strike-vulture'];

/**
 * @param {{onTap(x: number, z: number): void, parent?: HTMLElement}} opts
 * @returns {{element: HTMLElement, layout(): {ring, keepouts, keepCount}, measure(): void,
 *   update(markers: Array, count: number, side?: number): void}}
 */
export function createEdgeMarkers({ onTap, parent = document.body }) {
  const element = document.createElement('div');
  element.id = 'edge-markers';
  const slots = [];
  for (let i = 0; i < MARKER_MAX; i++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'edge-marker';
    button.hidden = true;
    const pill = document.createElement('span');
    pill.className = 'edge-pill';
    const dot = document.createElement('span');
    dot.className = 'edge-dot';
    const count = document.createElement('span');
    count.className = 'edge-count';
    pill.append(dot, count);
    button.append(pill);
    element.appendChild(button);
    const slot = { button, count, shown: false, kind: '', x: NaN, y: NaN, n: -1, pulse: 'b', wx: 0, wz: 0 };
    button.addEventListener('click', () => { if (slot.shown) onTap(slot.wx, slot.wz); });
    slots.push(slot);
  }
  parent.appendChild(element);

  const ring = { left: 0, top: 0, right: 0, bottom: 0 };
  const keepouts = KEEP_OUT.map(() => ({ left: 0, top: 0, right: 0, bottom: 0 }));
  const layoutOut = { ring, keepouts, keepCount: keepouts.length };
  let originX = 0, originY = 0, shownColour = null;
  let dirty = true;
  const measure = () => { dirty = true; };
  addEventListener('resize', measure);
  addEventListener('orientationchange', measure);

  function read() {
    dirty = false;
    const box = element.getBoundingClientRect();
    originX = box.left; originY = box.top;
    ring.left = box.left + MARKER_R; ring.top = box.top + MARKER_R;
    ring.right = Math.max(ring.left, box.right - MARKER_R); ring.bottom = Math.max(ring.top, box.bottom - MARKER_R);
    for (let i = 0; i < KEEP_OUT.length; i++) {
      const el = document.querySelector(KEEP_OUT[i]);
      const k = keepouts[i];
      const r = el && !el.hidden ? el.getBoundingClientRect() : null;
      k.left = r ? r.left : 0; k.top = r ? r.top : 0; k.right = r ? r.right : 0; k.bottom = r ? r.bottom : 0;
      if (i === 0 && !(k.right > k.left)) dirty = true; // the match HUD not shown yet: read again next time
    }
  }

  return {
    element,
    /** The markers' line and the keep-outs for awareness.update (read only when stale). */
    layout() {
      if (dirty) read();
      return layoutOut;
    },
    /** Read the layout again before the next frame (a button or the HUD changed). */
    measure,
    /** Shows the first `count` of `markers` (createAwareness().markers) and hides the rest; `side` picks the colours. */
    update(markers, count, side = 0) {
      const you = colourOf(side === 1 ? 1 : 0);
      if (count && you !== shownColour) { // as the match HUD
        shownColour = you;
        element.style.setProperty('--you', you.mark);
        element.style.setProperty('--enemy', colourOf(side === 1 ? 0 : 1).mark);
      }
      for (let i = 0; i < MARKER_MAX; i++) {
        const s = slots[i];
        const m = i < count ? markers[i] : null;
        if (!m) { if (s.shown) { s.button.hidden = true; s.shown = false; delete s.button.dataset.pulse; } continue; } // shown again: no old pulse replays
        s.wx = m.wx; s.wz = m.wz;
        if (!s.shown) { s.button.hidden = false; s.shown = true; }
        const x = Math.round(m.x - originX), y = Math.round(m.y - originY);
        if (x !== s.x || y !== s.y) { s.x = x; s.y = y; s.button.style.transform = `translate(${x}px, ${y}px)`; }
        if (m.kind !== s.kind) { s.kind = m.kind; s.button.dataset.kind = m.kind; s.button.setAttribute('aria-label', LABEL[m.kind] ?? ''); }
        if (m.count !== s.n) { s.n = m.count; s.count.textContent = m.count > 1 ? String(m.count) : ''; }
        if (m.pulse) { s.pulse = s.pulse === 'a' ? 'b' : 'a'; s.button.dataset.pulse = s.pulse; }
      }
    },
  };
}
