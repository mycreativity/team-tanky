// What the profile (J05d, #278) shows, without DOM: the player's rank, the bar to the next one, the fifteen portraits with the
// thresholds of the server's catalog (so a change in /admin shows here) and the four numbers. The rank is player.rank, never worked out here.
import { RANKS, rankInfo } from '../../data/ranks.js';
import { LOOKS, grows, lookOf, ownFigure, stepsOfRank, toNextLook } from '../../data/rank_looks.js';
import { figureView } from '../hangar/model.js';
import { grouped } from '../../ui/dom.js';
import { OLD_WORDS } from '../../switches.js';

export const SAY = Object.freeze({ offline: 'No connection. This needs the server.', maintenance: 'Back in a moment. We are working on the game.', old: OLD_WORDS });

/** The points of rank `id` in the catalog (null when the catalog does not know it). */
export const pointsOf = (catalog, id) => catalog?.ranks?.find((r) => r.id === id)?.points ?? null;

/** The four looks of the rank the player has now (#484): {count, who, next, heads: [{look, needs, state}]}; null for a rank with one look. */
export function looksOf(player) {
  const rank = rankInfo(player.rank).id;
  if (!grows(rank)) return null;
  const { n } = ownFigure(player, 0), look = lookOf(rank, n), to = toNextLook(rank, n), steps = stepsOfRank(rank);
  return {
    rank, count: n, who: `destroyed as ${rankInfo(rank).name}`, next: to === null ? 'All four reached' : `${grouped(to)} to the next`,
    heads: Array.from({ length: LOOKS }, (_, i) => ({ look: i + 1, needs: i ? grouped(steps[i - 1]) : 'start', state: i + 1 < look ? 'reached' : i + 1 === look ? 'current' : 'far' })),
  };
}

/** What the profile draws, from the store's state. `empty`: no player or no catalog to show yet. */
export function view(state) {
  const { player, catalog, conn } = state;
  if (!player) return { empty: true };
  const known = !!catalog?.ranks?.length; // without it (a cold start offline) the cached player shows, with dashes for the thresholds
  const rank = rankInfo(player.rank).id;
  const rp = Math.max(0, player.rp ?? 0);
  const here = pointsOf(catalog, rank) ?? 0;
  const nextPoints = rank < RANKS.length ? pointsOf(catalog, rank + 1) : null;
  const top = rank >= RANKS.length;
  const span = top || nextPoints === null ? 0 : Math.max(1, nextPoints - here);
  const bar = top ? 1 : span ? Math.min(1, Math.max(0, (rp - here) / span)) : 0;
  const stats = player.stats ?? {};
  return {
    empty: false,
    name: player.name, rank, rankName: rankInfo(rank).name, figure: rankInfo(rank).figure, looks: looksOf(player),
    rp, bar, top, known, toNext: top ? 0 : nextPoints === null ? null : Math.max(0, nextPoints - rp), due: !top && nextPoints !== null && rp >= nextPoints, nextName: top ? null : rankInfo(rank + 1).name,
    toNextLine: top || nextPoints === null ? null : `${grouped(Math.max(0, nextPoints - rp))} RP to ${rankInfo(rank + 1).name}`, // under the bar on the hub (#342); none at the top
    ladder: RANKS.map((r) => ({ id: r.id, name: r.name, portrait: r.portrait, points: pointsOf(catalog, r.id), state: r.id < rank ? 'passed' : r.id === rank ? 'current' : 'locked' })),
    numbers: [
      { id: 'battles', label: 'Battles', value: stats.battles ?? 0 },
      { id: 'won', label: 'Won', value: stats.won ?? 0 },
      { id: 'destroyed', label: 'Units destroyed', value: stats.destroyed ?? 0 },
      { id: 'parts', label: 'Parts earned', value: stats.parts ?? 0 },
    ],
    grown: figureView({ player })?.is ?? null, // he wears his look here too, without the fire
    offline: conn !== 'online',
  };
}

/** What Change look does: open the look screen, or say why not (it saves on the server). */
export function tap(state, what) {
  if (what !== 'look') return null;
  if (state.conn === 'offline') return { say: 'offline' };
  if (state.conn === 'maintenance' || state.conn === 'old') return { say: state.conn };
  return { open: 'look' };
}
