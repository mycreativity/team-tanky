// The game's buttons over the canvas (landscape, thumb-sized, inside the safe area; style.css
// #controls): [All] at the bottom left selects all your tanks, and [Box] above it, held while another
// finger (or shift and the mouse) drags a rectangle, selects the tanks inside it. The sandbox adds a West / East
// switch right of it (which side you order; the pressed one has a line in its side's colour).
// The money and the buy buttons (ui/buy_panel.js, task 17) live in this layer too: top left and
// bottom right. The fps readout (main.js), the debug gear, the match
// HUD at the top centre (match_hud.js) and the health bars (health_bars.js) are not part of it.

import { SIDE_COLOR } from './sides.js';

const SIDES = [{ side: 0, label: 'West' }, { side: 1, label: 'East' }];

/**
 * @param {{onAll: () => void, onSide?: (side: number) => void}} opts `onSide` given: the
 *   sandbox's side switch is shown.
 * @returns {{element: HTMLElement, setSide(side: number): void}}
 */
export function createHud({ onAll, onSide, onBox = () => {} }) {
  const element = document.createElement('div');
  element.id = 'controls';

  const all = button('All', 'Select all your tanks');
  all.id = 'select-all';
  all.addEventListener('click', () => onAll());
  element.appendChild(all);

  // Held: pointer capture keeps the release coming here wherever the finger is.
  const box = button('Box', 'Hold, then drag with another finger to select tanks in a rectangle');
  box.id = 'select-box';
  box.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; box.setPointerCapture(e.pointerId); box.dataset.held = ''; onBox(true); });
  for (const t of ['pointerup', 'pointercancel']) box.addEventListener(t, () => { delete box.dataset.held; onBox(false); });
  element.appendChild(box);

  const sideButtons = [];
  if (onSide) {
    const group = document.createElement('div');
    group.id = 'side-switch';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Side you order');
    for (const { side, label } of SIDES) {
      const b = button(label, `Order the ${label.toLowerCase()} side`);
      b.addEventListener('click', () => onSide(side));
      b.style.setProperty('--side', SIDE_COLOR[side]); // the pressed button's bottom line: the side's colour
      group.appendChild(b);
      sideButtons.push(b);
    }
    element.appendChild(group);
  }

  document.body.appendChild(element); // a sibling of the canvas: its taps never reach the gestures

  return {
    element,
    setSide(side) {
      sideButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(SIDES[i].side === side)));
    },
  };
}

function button(text, label) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.title = label;
  b.setAttribute('aria-label', label);
  return b;
}
