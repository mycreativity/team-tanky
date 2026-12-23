// The numbers of the player's progress for /admin (#270): rank points, which rank opens which unit, prices in parts, the rewards. Pure.
import { TUNING, TUNING_LIMITS, checkTuning, tuningOf } from '../journey/data/progress.js';
import { rankInfo } from '../journey/data/ranks.js';
import { isKind } from '../sim/kinds.js';
import { unitName } from '../ui/names.js';

export const REWARDS = { win: ['Win', 'rank points'], draw: ['Draw', 'rank points'], rpPer: ['Damage for 1 point', 'damage'], partsPer: ['Damage for 1 part', 'damage'] };
export const USUAL_DAMAGE = 2600; // of a side in a battle, measured with tools/reward_rates.mjs (54 battles, December 2026): measure again when the battle changes

/** What to call the number `key` ('points.4', 'opens.breaker', ...). */
export function nameOf(key) {
  const [group, k] = key.split('.');
  if (group === 'points') return `${rankInfo(Number(k)).name}: points`;
  if (group === 'rewards') return REWARDS[k]?.[0] ?? k;
  return `${unitName(k)}: ${group === 'opens' ? 'rank' : 'price'}`;
}
export const limitsOf = (key) => TUNING_LIMITS[key] ?? TUNING_LIMITS[key.split('.')[0]];
/** Every number that counts with the published `diff`: {'points.2': 100, ...}. */
export const flatTuning = (diff = {}) => Object.fromEntries(Object.entries(tuningOf(diff)).flatMap(([group, of]) => (TUNING[group] ? Object.keys(TUNING[group]).map((k) => [`${group}.${k}`, of[k]]) : [])));
/** The diff of the form's values {'group.key': number}: {diff, problems} (checkTuning). */
export function diffOf(values) {
  const diff = {};
  for (const [key, v] of Object.entries(values)) { const [group, k] = key.split('.'); (diff[group] ??= {})[k] = v; }
  return checkTuning(diff);
}
/** The units that `next` opens at another rank than `now` (both diffs): [{kind, from, to}]; rank 0: not opened. */
export function opensMoved(now, next) {
  const a = tuningOf(now).opens, b = tuningOf(next).opens;
  return Object.keys(b).filter((k) => a[k] !== b[k]).map((kind) => ({ kind, from: a[kind] || 0, to: b[kind] || 0 }));
}
export const isReal = (kind) => isKind(kind);
