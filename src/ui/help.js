// What every menu and options-bar button is and does (story 15): the long-press tooltip and the buttons' aria-describedby.
// The texts live here, in one place; the numbers come from RULES, so they stay in step with the admin's rules.
// A button gets `describe(el, key)` (keys: 'unit:<kind>', 'structure:<kind>', 'option:<id>', 'close'); installHelp() once on
// the page shows the tooltip after LONG_MS of a press (touch or mouse) or of the mouse resting on it. A press that showed the
// tooltip does not click the button; letting go closes it. Pure part (helpText, HELP_KEYS) has Node tests.

import { RULES } from '../sim/rules.js';
import { KINDS, UNIT_KINDS } from '../sim/kinds.js';
import { STRUCTURES } from '../sim/structures.js';
import { UNIT_NAMES, structureName } from './names.js';
import { repairCostPerHp } from '../sim/repair.js';

export const LONG_MS = 450;

const ROLE = {
  light: 'Fast tank: strikes up close and from the side.',
  heavy: 'Heavy tank: long range, holds ground. Built at the Workshop.',
  salvage: 'Salvage tank: tows wrecks and scrap home for money. Starts in Automatic.',
  buggy: 'Scout: very fast, sees far ahead, light gun.',
};
const STRUCTURE_ROLE = {
  workshop: 'Builds the Bison and repairs it; upgrade it for stronger tanks.',
  gunTurret: 'Gun turret: guards the ground around it.',
  rocketTurret: 'Rocket turret: long range, hits groups.',
};
const OPTION = {
  auto: 'Automatic: the salvage tank finds wrecks and tows them home by itself. Tap again to give orders yourself.',
  repair: () => `Repair: the tank drives to its repair door and is mended there, then stays by the door. Costs money per hp (a Jackal about ${repairCostPerHp('light').toFixed(1)} a hp).`,
  upgrade: () => `Upgrade: the Workshop gets stronger and can build more tanks. Costs ${RULES.structure.workshop.upgradeCost}.`,
};

/** Every key a button may have (for the test that each one has a text). */
export const HELP_KEYS = [...UNIT_KINDS.map((k) => `unit:${k}`), ...Object.keys(STRUCTURES).map((k) => `structure:${k}`), ...Object.keys(OPTION).map((k) => `option:${k}`), 'close'];

/** The tooltip's text for `key` ('' for an unknown one). */
export function helpText(key) {
  const [type, id] = String(key).split(':');
  if (type === 'unit' && KINDS[id]) {
    const r = RULES[id], gun = r.damage > 0 ? `, range ${r.range} m, damage ${r.damage}` : '';
    return `${UNIT_NAMES[id]}. ${ROLE[id] ?? ''} Cost ${RULES.cost[id]}, hp ${r.hp}${gun}, speed ×${r.speedFactor}.`;
  }
  if (type === 'structure' && STRUCTURES[id]) {
    const r = RULES.structure?.[id] ?? {}, gun = r.range ? `, range ${r.range} m, damage ${r.damage}` : '';
    return `${structureName(id)}. ${STRUCTURE_ROLE[id] ?? ''} Cost ${r.cost}, hp ${r.hp}${gun}, builds in ${r.buildTime} s. Buildings cannot be repaired.`;
  }
  if (type === 'option' && OPTION[id]) return typeof OPTION[id] === 'function' ? OPTION[id]() : OPTION[id];
  if (type === 'close') return 'Close this menu (Esc). A tap on the ground closes it too.';
  return '';
}

let texts = null; // the hidden holder of the aria-describedby texts

/** Gives `el` the help of `key`: the long-press tooltip and an aria-describedby text. `extra` (a lock reason) is added. */
export function describe(el, key, extra = '') {
  el.dataset.help = key;
  if (extra) el.dataset.helpExtra = extra; else delete el.dataset.helpExtra;
  if (typeof document === 'undefined') return;
  if (!texts) { texts = document.createElement('div'); texts.hidden = true; texts.id = 'help-texts'; document.body.appendChild(texts); }
  const id = `help-${key.replace(/[^a-z0-9]/gi, '-')}`;
  let span = document.getElementById(id);
  if (!span) { span = document.createElement('span'); span.id = id; texts.appendChild(span); }
  span.textContent = helpText(key);
  el.setAttribute('aria-describedby', id);
}

/** The tooltip on the page: a long press (touch or mouse) or the mouse resting on a [data-help] button. Call once. */
export function installHelp() {
  const tip = document.createElement('div');
  tip.id = 'tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.appendChild(tip);
  let timer = 0, swallow = null, start = null;
  const show = (el) => {
    tip.textContent = [helpText(el.dataset.help), el.dataset.helpExtra].filter(Boolean).join(' ');
    tip.hidden = false;
    const b = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, b.left + b.width / 2 - w / 2))}px`;
    tip.style.top = `${b.top - h - 8 >= 8 ? b.top - h - 8 : b.bottom + 8}px`;
  };
  const hide = () => { clearTimeout(timer); tip.hidden = true; start = null; };
  const target = (e) => e.target.closest?.('[data-help]');
  document.addEventListener('pointerdown', (e) => {
    swallow = null;
    const el = target(e);
    hide();
    if (!el) return;
    start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => { show(el); swallow = el; }, LONG_MS);
  }, true);
  document.addEventListener('pointermove', (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) hide(); }, true);
  for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, hide, true);
  document.addEventListener('click', (e) => { // a press that showed the tooltip does not click
    if (swallow && swallow.contains(e.target)) { e.stopPropagation(); e.preventDefault(); }
    swallow = null;
  }, true);
  document.addEventListener('contextmenu', (e) => { if (target(e)) e.preventDefault(); }, true); // no long-press menu on a phone
  // The mouse resting on a button (desktop): the same tooltip, gone when it leaves.
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || start) return;
    const el = target(e);
    if (!el || el.contains(e.relatedTarget)) return; // moving within the button
    clearTimeout(timer);
    timer = setTimeout(() => show(el), LONG_MS);
  });
  document.addEventListener('pointerout', (e) => { const el = target(e); if (e.pointerType === 'mouse' && el && !el.contains(e.relatedTarget) && !start) hide(); });
}
