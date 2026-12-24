// The game's buttons over the canvas (landscape, thumb-sized, inside the safe area; style.css
// #controls): [Box] (an icon, issue #161) on the left edge under the menu button, above the battle log, held while another finger
// (or shift and the mouse) drags a rectangle, selects the tanks inside it (story 15: the [All] button is gone). The sandbox adds a
// West / East (or South / North, view_yaw.js sideNames) switch at the bottom left (which side you order; the pressed one has a line in its side's colour).
// The money (ui/buy_panel.js, task 17, story 15) lives in this layer too, pinned over the top dock's reserved end (issue #106),
// and so does the context row at the bottom right: the selection's line (no panel) left of one dock that holds either the
// building menu (ui/buy_panel.js #build-menu) or the action tiles (ui/options_bar.js #options), never both. The fps readout
// (main.js), the match HUD's top dock (match_hud.js) and the health bars (health_bars.js) are not part of it.

import { colourOf } from './sides.js';
import { icon } from './icons.js';


/**
 * @param {{onSide?: (side: number) => void, onBox?: (held: boolean) => void, sideLabels?: string[]}} opts `onSide` given: the
 *   sandbox's side switch is shown, its buttons named by `sideLabels` (default West, East).
 * @returns {{element: HTMLElement, setSide(side: number): void}}
 */
export function createHud({ onSide, onBox = () => {}, sideLabels = ['West', 'East'] }) {
  const SIDES = sideLabels.map((label, side) => ({ side, label }));
  const element = document.createElement('div');
  element.id = 'controls';

  // Held: pointer capture keeps the release coming here wherever the finger is.
  const box = button('', 'Hold, then drag with another finger to select tanks in a rectangle');
  box.id = 'select-box';
  box.innerHTML = icon('select');
  box.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; box.setPointerCapture(e.pointerId); box.dataset.held = ''; onBox(true); });
  for (const t of ['pointerup', 'pointercancel']) box.addEventListener(t, () => { delete box.dataset.held; onBox(false); });
  element.appendChild(box);

  // Bottom right: the selection's line and one dock (buy_panel.js, options_bar.js append into it).
  const row = document.createElement('div');
  row.className = 'context-row';
  element.appendChild(row);

  const sideButtons = [];
  if (onSide) {
    const group = document.createElement('div');
    group.id = 'side-switch';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Side you order');
    for (const { side, label } of SIDES) {
      const b = button(label, `Order the ${label.toLowerCase()} side`);
      b.addEventListener('click', () => onSide(side));
      b.style.setProperty('--side', colourOf(side).mark); // the pressed button's bottom line: the side's colour (the sandbox: nobody's screen)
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
