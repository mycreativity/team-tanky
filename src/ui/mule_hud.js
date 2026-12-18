// The Mule button and the power readout (issue #236, style.css #mule-button, #power): both in the game's buttons layer (#controls).
//   - [Mule]: on the left edge under [Box]; a tap jumps to a Mule and selects it (mule_ui.js pickMule), its number the Mules that are not building. Hidden
//     without a Mule.
//   - Power: a bolt and "used / made" of all the side's networks (power.js sidePower), top right under the money; hidden until the side has a building.
// The DOM is written only when a shown value changes.
import { icon } from './icons.js';
import { powerState, powerText } from './mule_ui.js';

/**
 * @param {HTMLElement} parent the buttons layer (ui/hud.js #controls)
 * @param {{onMule(): void}} opts
 */
export function createMuleHud(parent, { onMule }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'mule-button';
  button.hidden = true;
  button.innerHTML = `${icon('mule', 28)}<span class="mule-count" aria-hidden="true">0</span>`;
  button.addEventListener('click', () => onMule());
  const count = button.querySelector('.mule-count');
  const power = document.createElement('div');
  power.id = 'power';
  power.hidden = true;
  power.setAttribute('role', 'status');
  power.innerHTML = `${icon('bolt', 16)}<span class="power-text">0 / 0</span>`;
  const text = power.querySelector('.power-text');
  parent.append(button, power);
  const shown = { total: -1, free: -1, power: '', state: '' };
  return {
    button, power,
    /** `muleCounts` {total, free}; `p` {used, made} or null (no building yet). */
    update(counts, p) {
      if (counts.total !== shown.total || counts.free !== shown.free) {
        shown.total = counts.total; shown.free = counts.free;
        button.hidden = counts.total === 0;
        count.textContent = String(counts.free);
        button.dataset.free = String(counts.free);
        const label = counts.free === 1 ? 'Go to a Mule: 1 is free' : `Go to a Mule: ${counts.free} are free`;
        button.setAttribute('aria-label', label); button.title = label;
      }
      const t = p ? powerText(p) : '', st = p ? powerState(p) : '';
      if (t !== shown.power) { shown.power = t; power.hidden = !p; text.textContent = t; power.setAttribute('aria-label', p ? `Power: ${p.used} used of ${p.made} made` : 'Power'); }
      if (st !== shown.state) { shown.state = st; power.dataset.state = st; }
    },
  };
}
