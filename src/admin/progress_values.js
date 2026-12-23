// The numbers of the player's progress for /admin (#270, #452): the points and parts of the rank road's stops, which stop opens which unit,
// prices in parts, the rewards. Pure.
import { TUNING, TUNING_LIMITS, battlesTo, checkTuning, rankOf, tuningOf } from '../journey/data/progress.js';
import { CAMOS, STICKERS } from '../journey/data/looks.js';
import { RANKS } from '../journey/data/ranks.js';
import { STOPS } from '../journey/data/road.js';
import { isKind } from '../sim/kinds.js';
import { unitName } from '../ui/names.js';

export const REWARDS = {
  win: ['Win', 'rank points'], draw: ['Draw', 'rank points'], loss: ['Defeat', 'rank points'], payFrom: ['A draw or defeat pays from', 'damage'],
  leftWin: ['Win, the other left at once', 'rank points'], leftDamage: ['A full win from', 'damage'], leftSeconds: ['or from', 'seconds'],
  rpPer: ['Damage for 1 point', 'damage'], partsPer: ['Damage for 1 part', 'damage'],
};
export const LOOP = { step: ['A stop every', 'rank points'], parts: ['It gives', 'parts'] };

const NAMES = new Map([...STICKERS.map((l) => [`stickers ${l.id}`, l.name]), ...CAMOS.map((l) => [`camos ${l.id}`, l.name])]);
const byId = new Map(STOPS.map((s) => [s.id, s]));
/** The rank whose stop `id` is (ranks.js), or null for a small stop. */
export const rankAt = (id) => RANKS.find((r) => r.stop === id) ?? null;
/** The small stops: all that are no rank's. */
export const SMALL = STOPS.filter((s) => !s.rank);
/** What to call stop `id`: 'Gunner', 'Swamp camo', 'Wolf insignia', 'Parts at 1 250'; '' (no stop): 'not opened'. */
export function stopName(id) {
  const s = byId.get(id);
  if (!s) return 'not opened';
  const of = (list, word) => (s[list] ? [`${s[list].map((x) => NAMES.get(`${list} ${x}`) ?? x).join(', ')} ${word}`] : []);
  return s.rank ?? ([...of('stickers', 'insignia'), ...of('camos', 'camo'), ...s.units?.map(unitName) ?? []].join(', ') || `Parts at ${String(s.points).replace(/\B(?=(\d{3})+$)/g, ' ')}`);
}
/** What to call the number `key` ('points.marine', 'opens.breaker', ...). */
export function nameOf(key) {
  const [group, k] = key.split('.');
  if (group === 'points' || group === 'parts') return `${stopName(k)}: ${group}`;
  if (group === 'rewards') return REWARDS[k]?.[0] ?? k;
  if (group === 'loop') return `After General: ${(LOOP[k]?.[0] ?? k).toLowerCase()}`;
  return `${unitName(k)}: ${group === 'opens' ? 'stop' : 'price'}`;
}
export const limitsOf = (key) => TUNING_LIMITS[key] ?? TUNING_LIMITS[key.split('.')[0]] ?? null; // null: `opens`, the id of a stop
/** Every value that counts with the published `diff`: {'points.gunner': 40, 'opens.lynx': 'gunner', ...}. */
export const flatTuning = (diff = {}) => Object.fromEntries(Object.entries(tuningOf(diff)).flatMap(([group, of]) => (TUNING[group] ? Object.keys(TUNING[group]).map((k) => [`${group}.${k}`, of[k]]) : [])));
const grouped = (values) => { const out = {}; for (const [key, v] of Object.entries(values)) { const [group, k] = key.split('.'); (out[group] ??= {})[k] = v; } return out; };
/** The diff of the form's values {'group.key': value}: {diff, problems} (checkTuning). */
export const diffOf = (values) => checkTuning(grouped(values));
/** '8 / 6 / 5': the battles to `points` for a player who wins 30, 50 and 70 % of them, with the rewards in the form's `values`. */
export const paceOf = (points, values) => [0.3, 0.5, 0.7].map((share) => { const n = battlesTo(points, grouped(values).rewards, share); return Number.isFinite(n) ? n : 'never'; }).join(' / ');
/** The units that `next` opens at another stop than `now` (both diffs): [{kind, from, to}], ids of stops; '': not opened. */
export function opensMoved(now, next) {
  const a = tuningOf(now).opens, b = tuningOf(next).opens;
  return Object.keys(b).filter((k) => a[k] !== b[k]).map((kind) => ({ kind, from: a[kind], to: b[kind] }));
}
/** The points of stop `id` in the form's `values`; Infinity for none. */
export const pointsOf = (id, values) => (id ? values[`points.${id}`] ?? 0 : Infinity);
/**
 * How many players (`counts`: [{rank, n}]) may be past stop `to` and not past `from` ('': none), by the points in `values`. Players are counted
 * per rank, so with a small stop the rank it lies in counts whole: {n, exact}.
 */
export function between(to, from, values, counts) {
  const ladder = RANKS.map((r) => ({ id: r.id, points: pointsOf(r.stop, values) }));
  const a = pointsOf(to, values), b = pointsOf(from, values);
  const first = rankOf(a, ladder), last = b === Infinity ? RANKS.length : rankOf(b, ladder) - (rankAt(from) ? 1 : 0);
  return { n: counts.filter((c) => c.rank >= first && c.rank <= last).reduce((sum, c) => sum + c.n, 0), exact: !!rankAt(to) && (!from || !!rankAt(from)) };
}
export const isReal = (kind) => isKind(kind);
