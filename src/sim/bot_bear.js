// The computer and the Bear (issue #433; wiki Spec-2026-12-23-bear-design, "The computer opponent"): hand-written rules, part of bot.js's think. They draw nothing from the bot's rng, and
// without a Bear on either side, or a loadout with one, they do nothing, so such a match plays as before.
//   - Save: from FROM s on, with a finished tracked extension, ESCORT other fighting units, no enemy near its base lately and no more than BEHIND fewer guns than it knows the
//     enemy to have, it starts once it has START in hand: first a Plant if it has none, then the Bear. The mix buys nothing meanwhile; the first threat ends it, and units come first.
//     A loadout whose mix can never give it ESCORT of them (only the Hare beside the Bear, or a capped kind): it saves as soon as it has those it can have, without the other conditions.
//   - Drive: in the field it is a fighting unit like the others (muster, strike, defence). Its roof gun needs no orders.
//   - Answer: an enemy Bear it has seen in the last FORGET s makes it buy what outranges it, up to ANSWER Beetles, or Vipers without a Beetle.

import { RULES, maxOf } from './rules.js';
import { KINDS } from './kinds.js';
import { liveCount, ownedCount } from './match.js';
import { pendingCount } from './build.js';
import { finishedOf } from './structures.js';
import { allows } from './loadout.js';
import { fights, mixOf } from './bot_macro.js';

const ID = 'superheavy';
export const FROM = 300; // seconds into the match before it saves for one
export const ESCORT = 4; // other fighting units first
export const BEHIND = 1; // it may have this many guns fewer than the enemy it knows of, and still save
export const START = 100000; // money in hand when it starts to save
export const FORGET = 60; // seconds a seen enemy Bear counts
export const ANSWER = 3; // Beetles, or Vipers, it wants against one

/** The rules' state of one bot: whether it saves now, when it last saw an enemy Bear. */
export const createBearBrain = () => ({ saving: false, seenAt: -Infinity });

/** What the bot saw this think. */
export function bearSaw(s, seenNow, now) { if (seenNow.some((e) => e.kind === ID)) s.seenAt = now; }

/** How many fighting units beside the Bear the buying mix of `loadout` can have at once. */
const escortsOf = (loadout) => mixOf(loadout, false).reduce((n, [kind]) => n + (kind !== ID && fights(kind) ? maxOf(kind) : 0), 0);

/** Whether the bot of `side` saves for a Bear now. `others` its other fighting units, `foes` the enemy guns it knows of, `calm` no enemy near its base lately, `money` what it may spend. */
export function bearSaves(s, match, side, { others, foes, calm, money, now }) {
  const loadout = match.loadouts?.[side] ?? null, need = Math.min(ESCORT, escortsOf(loadout)), few = need < ESCORT;
  const may = allows(loadout, ID) && ownedCount(match, side, ID) < maxOf(ID) && liveCount(match, side) + 1 < RULES.unitCap /* as bearBuy: the last place stays free */ && !!finishedOf(match, side, KINDS[ID].buyAt)
    && others >= need && (few || (now >= FROM && calm && others + BEHIND >= foes));
  return s.saving = may && (few || s.saving || money >= START);
}

/** The building it still needs for the Bear it saves for (bot_base.js builds it), or null. */
export const bearNeeds = (s, match, side) => (s.saving && !finishedOf(match, side, KINDS[ID].needs) ? KINDS[ID].needs : null);

/** The Bear, or what answers an enemy one: a buy order, or null. `spare` the money it may spend. */
export function bearBuy(s, match, side, spare, now) {
  if (pendingCount(match, side) > 0 || liveCount(match, side) + 1 >= RULES.unitCap) return null; // the last place stays free, as in bot_picket.js
  const may = (kind) => spare >= RULES.cost[kind] && allows(match.loadouts?.[side] ?? null, kind) && !!finishedOf(match, side, KINDS[kind].buyAt);
  if (now - s.seenAt <= FORGET) for (const kind of ['mortar', 'atgm']) {
    if (!allows(match.loadouts?.[side] ?? null, kind)) continue;
    if (ownedCount(match, side, kind) < ANSWER && may(kind)) return { type: 'buy', kind, why: 'bear-answer' };
    break; // one of the two is enough
  }
  return s.saving && may(ID) && finishedOf(match, side, KINDS[ID].needs) ? { type: 'buy', kind: ID, why: 'bear' } : null;
}
