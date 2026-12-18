// The power readout (issue #236, style.css #power), in the game's buttons layer (#controls): a bolt and "used / made" of the side's power
// (power.js sidePower: a sum per side since #294), top right under the money; hidden until the side has a building. The Mule button that stood
// here went with the Mule (#294); the name of this file stayed. The DOM is written only when a shown value changes.
import { icon } from './icons.js';
import { powerState, powerText } from './mule_ui.js';

/**
 * @param {HTMLElement} parent the buttons layer (ui/hud.js #controls)
 */
export function createPowerHud(parent) {
  const power = document.createElement('div');
  power.id = 'power';
  power.hidden = true;
  power.setAttribute('role', 'status');
  power.innerHTML = `${icon('bolt', 16)}<span class="power-text">0 / 0</span>`;
  const text = power.querySelector('.power-text');
  parent.append(power);
  const shown = { power: '', state: '' };
  return {
    power,
    /** `p` {used, made} or null (no building yet). */
    update(p) {
      const t = p ? powerText(p) : '', st = p ? powerState(p) : '';
      if (t !== shown.power) { shown.power = t; power.hidden = !p; text.textContent = t; power.setAttribute('aria-label', p ? `Power: ${p.used} used of ${p.made} made` : 'Power'); }
      if (st !== shown.state) { shown.state = st; power.dataset.state = st; }
    },
  };
}
