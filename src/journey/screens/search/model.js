// What J06 (finding an opponent, #279) says, without DOM. The search runs in the hangar: this box takes the place of Into battle.
// Nothing here can tell a person from the computer that steps in (#269): the clock runs on until `found`, whoever it is.

import { RULES } from '../../../sim/rules.js';
import { levelOf } from '../../../net/levels.js';

/** 7 -> "0:07", 75 -> "1:15". */
export const clock = (s) => { const n = Math.max(0, Math.floor(s)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };

/** "Dry River · 1 against 1 · up to 10 min": the level once the server chose one (#500: not while it searches), the sides, the length (RULES.matchTime). */
export const battleLine = (level = null) => `${levelOf(level) ? `${levelOf(level).title} · ` : ''}1 against 1 · up to ${Math.round(RULES.matchTime / 60)} min`;

/** 1 -> "1st", 2 -> "2nd", 11 -> "11th". */
const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/**
 * `state` the store's, `seconds` since this search began on this page. The server's `elapsed` counts on over a break of the connection, so
 * the larger of the two is shown.
 */
export function view(state, seconds, now = 0) {
  const s = state.search;
  const server = s ? s.elapsed + Math.max(0, now - s.at) / 1000 : 0;
  const found = state.battle && state.battle.phase !== 'running';
  return {
    title: found ? 'Opponent found' : 'Finding an opponent',
    clock: clock(Math.max(seconds, server)),
    line: battleLine(),
    busy: !found && s?.state === 'busy' && s.place ? `Every battlefield is in use. You are ${nth(s.place)} in line.` : null,
    found: !!found,
  };
}

export const TIP_S = 6; // seconds a tip stays on J06 (#342)
/** The tip shown after `seconds` of searching: a new one every TIP_S; still (reduced motion) the first. */
export const tipAt = (tips, seconds, still = false) => (tips.length ? tips[still ? 0 : Math.floor(Math.max(0, seconds) / TIP_S) % tips.length] : null);
