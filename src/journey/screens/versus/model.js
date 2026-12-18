// What J07 (you against them, #279) says, without DOM: two people, their ranks and stickers, the battle's line, a tip about a unit of the
// player's own loadout, and 3, 2, 1. Both are drawn the same way whoever they are: the page never knows whether the other one is the
// computer (#269).
//
// The tip is the "In the field" line (`how`) of the field advice of one unit of the player's own loadout (data/advice.js, #277), with its
// numbers from RULES, so a changed rule shows here by itself.

import { RULES } from '../../../sim/rules.js';
import { KINDS, UNIT_KINDS } from '../../../sim/kinds.js';
import { unitName } from '../../../ui/names.js';
import { adviceOf } from '../../data/advice.js';
import { rankInfo } from '../../data/ranks.js';
import { stickerOf } from '../../data/looks.js';
import { battleLine } from '../search/model.js';

const MULE = () => `${unitName('salvage')}: builds and mends. Keep it out of the fight, and buy a second one early.`; // a loadout without words (never in a real one)

/** A whole number from `text`: the same battle gives the same tip on every look at it. */
const seedOf = (text) => [...String(text)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** The tip for this battle: one unit of the loadout, picked by the battle's id. */
export function tipOf(loadout, battle = '', { rules = RULES, kinds = KINDS } = {}) {
  const tips = (loadout ?? []).filter((k) => UNIT_KINDS.includes(k)).map((k) => [k, adviceOf(k, { rules, kinds })?.how]).filter(([, how]) => how);
  if (!tips.length) return MULE();
  const [kind, how] = tips[seedOf(battle) % tips.length];
  return `${unitName(kind)}: ${how}`;
}

const side = (p, own, look) => {
  const r = rankInfo(p?.rank ?? 1), s = stickerOf(look?.sticker ?? p?.sticker);
  return { name: p?.name ?? '', rank: r.name, figure: r.figure, portrait: r.portrait, sticker: s ? `assets/ui/journey/${s.file}` : null, camo: look?.camo ?? p?.camo ?? null, own };
};

/** The look the battle shows for one side (#275, after the server's clash rule): `battle.looks` by side, when `found` brought them. */
export const lookOf = (battle, own) => {
  const k = battle?.side === 0 || battle?.side === 1 ? (own ? battle.side : 1 - battle.side) : null;
  return k === null ? null : battle?.looks?.[k] ?? null;
};

/**
 * `battle` {id, me, foe, level, side?, looks?}: with `looks` the stickers (and camos) are the battle's, so J07 and the battle agree; `count` the seconds of the countdown left (null: none yet, or over). The middle says VS until the countdown,
 * then 3, 2, 1.
 */
export function view({ battle, player = null, count = null }) {
  return {
    me: side(battle?.me ?? player, true, lookOf(battle, true)),
    foe: side(battle?.foe, false, lookOf(battle, false)),
    line: battleLine(battle?.level).toUpperCase(),
    middle: count === null || count <= 0 ? 'VS' : String(Math.min(3, count)),
    counting: count !== null && count > 0,
    tip: tipOf(player?.loadout, battle?.id),
  };
}

/** Whole seconds left of a countdown that ends at `endsAt` (the page's clock), 3 at most. */
export const countOf = (endsAt, now) => (Number.isFinite(endsAt) ? Math.min(3, Math.ceil((endsAt - now) / 1000)) : null);
