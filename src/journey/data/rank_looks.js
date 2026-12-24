// The rank figure that grows with what the player destroys (#484; design art/brand-v2/rank_figure_484.md). Pure, shared by the page and the server.
//
// Every rank starts over: it begins with its figure of before (look 1) and grows through Hardened, Ruthless and He rules by the units destroyed
// SINCE THE RANK BEGAN. The server keeps that number: `counts.look` {rank, n, at} of the player (`at`: when the last battle was stored, ms), and the same of the computer's people. Missing, of
// another rank or not a number: n is 0. So nobody needs a migration, and a ladder that changes never gives a look of another rank.
// The ranks after the Marine have one look and count all the same.
//
// Another player is told as `figure` {look, ago} of a Person (src/net/journey_protocol.js): the look, and about how many seconds ago the last battle was.
// A server from before #484 does not send it: figureOf() gives look 1, without fire.

import { RANKS, rankInfo } from './ranks.js';

export const LOOKS = 4;
export const LOOK_NAMES = Object.freeze(['Today', 'Hardened', 'Ruthless', 'He rules']);
/** Units destroyed since the rank began for look 2, 3 and 4, by the rank's name. The owner, 24 December 2026: they fit how long a rank lasts. */
export const STEPS = Object.freeze({ rookie: [1, 3, 5], gunner: [2, 4, 7], corporal: [5, 14, 25], sergeant: [5, 14, 25], demolisher: [6, 18, 32], marine: [20, 60, 120] });
const NONE = Object.freeze([]);
const nameOf = (rank) => rankInfo(rank).name.toLowerCase();

/** The steps of rank `rank`: [look 2, look 3, look 4], or [] for a rank with one look. */
export const stepsOfRank = (rank) => STEPS[nameOf(rank)] ?? NONE;
export const grows = (rank) => stepsOfRank(rank).length > 0;

const whole = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
/** The kept number for a player of rank `rank`, from anything: {rank, n, at}. `at` 0: no battle since it is kept. */
export function lookCount(kept, rank) {
  const same = kept !== null && typeof kept === 'object' && kept.rank === rank;
  return { rank, n: same ? whole(kept.n) : 0, at: whole(kept?.at) };
}

/** The look (1 to 4) of rank `rank` after `n` units. */
export const lookOf = (rank, n) => 1 + stepsOfRank(rank).filter((s) => n >= s).length;
/** How many units more to the next look; null at the highest one. */
export const toNextLook = (rank, n) => { const s = stepsOfRank(rank).find((x) => n < x); return s === undefined ? null : s - whole(n); };

const asLook = (rank, v) => (grows(rank) && Number.isInteger(v) && v >= 1 && v <= LOOKS ? v : 1);
/** The picture of rank `rank` in look `look`; a look there is not: the figure of before. */
export const figureFile = (rank, look = 1) => (asLook(rank, look) > 1 ? `assets/ui/journey/figure-${nameOf(rank)}-${look}.webp` : rankInfo(rank).figure);
/** The small head; from look 2 on see-through round it (ui.css .rf-ground). */
export const portraitFile = (rank, look = 1) => (asLook(rank, look) > 1 ? `assets/ui/journey/portrait-${nameOf(rank)}-${look}.webp` : rankInfo(rank).portrait);

// ---- another player

export const LONG_AGO = 604800; // seconds: a week. From here on the fire no longer changes, and no page hears more than this
/** Seconds as others hear them: in steps of 5 minutes in the first hour, then of an hour, never more than it was. When somebody plays is his own business, and exact seconds would tell people from the computer. */
const coarse = (ago) => { const s = Math.min(LONG_AGO, Math.max(0, ago)), step = s < 3600 ? 300 : 3600; return Math.floor(s / step) * step; };
/** What another player may see of `player` {rank, counts}: {look, ago}. `now` in ms. */
export function figureFor({ rank, counts }, now) {
  const { n, at } = lookCount(counts?.look, rank);
  const look = lookOf(rank, n);
  return { look, ago: look > 1 && at ? coarse((now - at) / 1000) : LONG_AGO }; // look 1 has no fire, so nothing is said about when
}
/** The figure of `person` {rank, figure?} as the page may trust it. */
export function figureOf(person) {
  const rank = rankInfo(person?.rank ?? 1).id, f = person?.figure;
  return { rank, look: asLook(rank, f?.look), ago: Number.isFinite(f?.ago) ? Math.min(LONG_AGO, Math.max(0, f.ago)) : LONG_AGO };
}
/**
 * The player's own figure, from the counts of the server: `look.ago`, the seconds since the last battle as the server knew them, and `look.got`, when that
 * came here by this device's clock (store.js). Only the time between is the device's: a phone whose clock is wrong shows the same fire. `now` by that clock.
 */
export function ownFigure(player, now) {
  const rank = rankInfo(player?.rank ?? 1).id, kept = player?.counts?.look, { n } = lookCount(kept, rank);
  const ago = Number.isFinite(kept?.ago) ? Math.min(LONG_AGO, Math.max(0, kept.ago) + Math.max(0, now - (kept.got ?? now)) / 1000) : LONG_AGO;
  return { rank, look: lookOf(rank, n), ago, n };
}

/** A whole number 0 .. 2^32 - 1 from `text`: the same text, the same number. */
const seedOf = (text) => { let h = [...text].reduce((x, c) => Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261); h = Math.imul(h ^ (h >>> 15), 2246822519); return (h ^ (h >>> 13)) >>> 0; };
const share = (text) => seedOf(text) / 2 ** 32;
/**
 * What one of the computer's people had destroyed in its rank, and when it last fought, the first time it is met: {rank, n, at}, as `counts.look` of a player.
 * Somewhere in the rank, and mostly just out of a battle. The server keeps it from then on and it goes as a person's does (server/journey/results.js createComputers).
 */
export function firstLook({ name, rank }, now) {
  const last = stepsOfRank(rank).at(-1) ?? 0, u = share(`${name}:when`);
  const ago = u < 0.6 ? 20 + u * 900 : u < 0.8 ? 600 + (u - 0.6) * 25000 : 5600 + (u - 0.8) * 1.2e6;
  return { rank, n: Math.floor(share(`${name}:${rank}`) * last * 1.25), at: Math.round(now - ago * 1000) };
}

// ---- the fire

const FADE = Object.freeze([[0, 1], [3600, 0.6], [86400, 0.3], [LONG_AGO, 0.15]]); // seconds since the last battle -> how fierce
const log = (s) => Math.log(1 + s / 60);
/** How fierce the fire is `ago` seconds after the last battle: 1 to 0.15, quickly less and then ever more slowly; never out. Between the points it goes with the logarithm of the time. */
export function fierceness(ago) {
  const t = Math.min(LONG_AGO, Math.max(0, Number.isFinite(ago) ? ago : LONG_AGO)), i = Math.max(1, FADE.findIndex(([s]) => t <= s)), [a, from] = FADE[i - 1], [b, to] = FADE[i];
  return from + (to - from) * ((log(t) - log(a)) / (log(b) - log(a)));
}

// ---- where a figure stands. Every number is a share of the height from the eyes to the foot of the picture, so the person is as large in every look.
//   box    [width, height, face middle, eyes] of the picture      patch   [x, y, radius] of the round patch for the insignia
//   fire   px the fire's halves move out: the hangar at 844 (left, right), at 667 (left, right), versus at 844, at 667 (the outer side)
// Written by art/ranks-grow-484/game_files.py; never by hand.
// places
const PLACES = {
  rookie: [
    { box: [0.5586, 1.0842, 0.3168, 0.0842] },
    { box: [0.5832, 1.0818, 0.3518, 0.0818], patch: [0.3781, 0.4073, 0.0365], fire: [21, 0, 37, 3, 0, 0] },
    { box: [0.8807, 1.1185, 0.4840, 0.1185], patch: [0.4739, 0.4645, 0.0421], fire: [76, 28, 76, 24, 72, 66] },
    { box: [0.9924, 1.1043, 0.4912, 0.1043], patch: [0.5316, 0.4890, 0.0586], fire: [71, 15, 74, 68, 65, 59] },
  ],
  gunner: [
    { box: [0.5729, 1.0799, 0.2998, 0.0799] },
    { box: [0.8788, 1.1086, 0.4454, 0.1086], patch: [0.5011, 0.4639, 0.0454], fire: [93, 87, 93, 89, 84, 77] },
    { box: [0.9507, 1.1105, 0.4690, 0.1105], patch: [0.5422, 0.5019, 0.0411], fire: [95, 95, 95, 95, 95, 87] },
    { box: [0.9379, 1.0863, 0.4956, 0.0863], patch: [0.4576, 0.4459, 0.0614], fire: [79, 64, 79, 64, 68, 67] },
  ],
  corporal: [
    { box: [0.6012, 1.0878, 0.3462, 0.0878] },
    { box: [0.6176, 1.0904, 0.3632, 0.0904], patch: [0.3824, 0.4206, 0.0412], fire: [41, 0, 61, 0, 29, 25] },
    { box: [0.7834, 1.1176, 0.3511, 0.1176], patch: [0.3759, 0.4486, 0.0394], fire: [37, 88, 57, 88, 25, 21] },
    { box: [0.8885, 1.1255, 0.4513, 0.1255], patch: [0.4489, 0.4583, 0.0429], fire: [81, 93, 76, 93, 75, 68] },
  ],
  sergeant: [
    { box: [0.5940, 1.0782, 0.3120, 0.0782] },
    { box: [0.8049, 1.0961, 0.4161, 0.0961], patch: [0.5440, 0.4508, 0.0495], fire: [76, 67, 82, 72, 66, 60] },
    { box: [0.7988, 1.0975, 0.4117, 0.0975], patch: [0.5438, 0.4501, 0.0476], fire: [77, 69, 79, 71, 40, 35] },
    { box: [0.9978, 1.1192, 0.5262, 0.1192], patch: [0.5607, 0.5127, 0.0592], fire: [79, 95, 89, 95, 7, 3] },
  ],
  demolisher: [
    { box: [0.6022, 1.0767, 0.3169, 0.0767] },
    { box: [0.6045, 1.0723, 0.2928, 0.0723], patch: [0.4208, 0.3666, 0.0412], fire: [15, 21, 32, 35, 0, 0] },
    { box: [0.8102, 1.0741, 0.4381, 0.0741], patch: [0.3469, 0.4033, 0.0571], fire: [87, 35, 90, 27, 67, 60] },
    { box: [1.0613, 1.0686, 0.5934, 0.0686], patch: [0.5166, 0.4339, 0.0517], fire: [62, 95, 95, 95, 71, 64] },
  ],
  marine: [
    { box: [0.5791, 1.1205, 0.3620, 0.1205] },
    { box: [0.6241, 1.1345, 0.3897, 0.1345], patch: [0.3882, 0.4558, 0.0576], fire: [44, 0, 40, 0, 40, 35] },
    { box: [0.5673, 1.1495, 0.3498, 0.1495], patch: [0.3560, 0.4515, 0.0610], fire: [52, 3, 54, 3, 49, 43] },
    { box: [0.7262, 1.1662, 0.3869, 0.1662], patch: [0.3731, 0.4477, 0.0523], fire: [76, 46, 76, 46, 59, 54] },
  ],
};
// end of places
const BOOST = [1, 1, 1, 1.03];

/** Where rank `rank` in look `look` stands: {box, patch, fire, boost, feet}; null for a rank without looks. `feet`: the Gunner with his machine gun stands on the edge of the screen, smaller. */
export function placeOf(rank, look = 1) {
  const all = PLACES[nameOf(rank)];
  if (!all) return null;
  const n = asLook(rank, look);
  return { patch: null, fire: null, ...all[n - 1], boost: BOOST[n - 1], feet: nameOf(rank) === 'gunner' && n === 4 };
}
/** The ranks that grow, by id. */
export const GROWING = Object.freeze(RANKS.filter((r) => grows(r.id)).map((r) => r.id));
