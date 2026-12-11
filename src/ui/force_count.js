// The force count in the match HUD (task 07; style.css .force): next to each side's end of the
// score meter, one pip per tank a side starts a duel with (RULES.duelStart), a light tank's pip
// small and a heavy's larger (the kind by size: pip shape is the team's, wiki Art-Brand). A tank
// lost dims its pip over a moment (a CSS transition), so the loss is seen and nothing shifts.
// The count comes from the live tanks every frame, never from events, so it is right at the
// start, after every loss and after a reconnect alike. A side with more live tanks of a kind than
// it has pips (it bought them, task 17) gets a pip more, so a kind shows as many pips as it ever
// had live at once, the lost ones dimmed; a tank bought after a loss lights a dimmed pip again.
// At most RULES.unitCap (20) tanks a side, so the row stays short (20 light pips are about 180 px). The DOM is written only when a side's
// live count of a kind changes. forceCountInto is pure (Node tests); createForceCount makes DOM.

import { RULES } from '../sim/rules.js';
import { KINDS, UNIT_KINDS } from '../sim/kinds.js';

export const FORCE_KINDS = UNIT_KINDS.filter((k) => KINDS[k].gun); // the gun kinds, in table order; // from the outside towards the bar
const WHO = ['you', 'enemy'];

/** Live tanks per kind from `side`'s view, into `out` {you: {light, heavy}, enemy: {light, heavy}}. */
export function forceCountInto(units, side, out) {
  for (const k of FORCE_KINDS) { out.you[k] = 0; out.enemy[k] = 0; }
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!(u.hp > 0) || !FORCE_KINDS.includes(u.kind)) continue;
    out[u.side === side ? 'you' : 'enemy'][u.kind]++;
  }
  return out;
}

/** A fresh count object for forceCountInto. */
export function forceCount() {
  const zero = () => Object.fromEntries(FORCE_KINDS.map((k) => [k, 0]));
  return { you: zero(), enemy: zero() };
}

/**
 * @param {{start?: {light: number, heavy: number}}} [opts] pips per kind (RULES.duelStart)
 * @returns {{you: HTMLElement, enemy: HTMLElement, update(units, side): void}}
 */
export function createForceCount({ start = RULES.duelStart } = {}) {
  const groups = {};
  const pips = { you: {}, enemy: {} };
  for (const who of WHO) {
    const g = document.createElement('span');
    g.className = `force force-${who}`;
    g.setAttribute('aria-label', who === 'you' ? 'Your tanks' : 'Enemy tanks');
    for (const kind of FORCE_KINDS) {
      pips[who][kind] = [];
      for (let i = 0; i < (start[kind] ?? 0); i++) {
        const p = document.createElement('span');
        p.className = `pip pip-${kind}`;
        g.appendChild(p);
        pips[who][kind].push(p);
      }
    }
    groups[who] = g;
  }
  const shown = { you: Object.fromEntries(FORCE_KINDS.map((k) => [k, -1])), enemy: Object.fromEntries(FORCE_KINDS.map((k) => [k, -1])) };
  const count = forceCount();
  return {
    you: groups.you,
    enemy: groups.enemy,
    update(units, side) {
      forceCountInto(units, side, count);
      for (const who of WHO) {
        let changed = false;
        for (const kind of FORCE_KINDS) {
          const live = count[who][kind];
          if (live === shown[who][kind]) continue;
          shown[who][kind] = live;
          changed = true;
          const list = pips[who][kind];
          while (list.length < live) { // a bought tank beyond the pips: one more, lights before heavies
            const p = document.createElement('span');
            p.className = `pip pip-${kind}`;
            const later = FORCE_KINDS.slice(FORCE_KINDS.indexOf(kind) + 1).map((k) => pips[who][k][0]).find(Boolean);
            if (later) later.before(p);
            else groups[who].appendChild(p);
            list.push(p);
          }
          for (let i = 0; i < list.length; i++) list[i].classList.toggle('pip-lost', i >= live);
        }
        if (changed) groups[who].setAttribute('aria-label', `${who === 'you' ? 'Your' : 'Enemy'} tanks: ${FORCE_KINDS.map((k) => `${count[who][k]} ${k}`).join(', ')}`);
      }
    },
  };
}
