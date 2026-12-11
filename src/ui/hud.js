// The game's buttons over the canvas (landscape, thumb-sized, inside the safe area; style.css
// #controls). [Box] is gone (issue #141: two fingers draw the selection box, see input/gestures.js). The sandbox adds a West / East
// switch at the bottom left (which side you order; the pressed one has a line in its side's colour). The zoom slider on the right
// edge (ui/zoom_slider.js, created by main.js) lives in this layer too.
// The money (ui/buy_panel.js, task 17, story 15) lives in this layer too, pinned over the top dock's reserved end (issue #106),
// and so does the context row at the bottom right: the selection's line (no panel) left of one dock that holds either the
// building menu (ui/buy_panel.js #build-menu) or the action tiles (ui/options_bar.js #options), never both. The fps readout
// (main.js), the match HUD's top dock (match_hud.js) and the health bars (health_bars.js) are not part of it.

import { SIDE_COLOR } from './sides.js';

const SIDES = [{ side: 0, label: 'West' }, { side: 1, label: 'East' }];

/**
 * @param {{onSide?: (side: number) => void}} opts `onSide` given: the sandbox's side switch is shown.
 * @returns {{element: HTMLElement, setSide(side: number): void}}
 */
export function createHud({ onSide } = {}) {
  const element = document.createElement('div');
  element.id = 'controls';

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
