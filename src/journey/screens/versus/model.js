// What J07 (you against them, #279) says, without DOM: two people, their ranks and stickers, the battle's line, a tip about a unit of the
// player's own loadout, and 3, 2, 1. Both are drawn the same way whoever they are: the page never knows whether the other one is the
// computer (#269).
//
// The tips are one line each from the field advice of the units (wiki Spec-2026-12-17-unit-field-advice), with every number from RULES.
// #277 brings data/advice.js with the whole advice; when it is in, tipOf can take its lines instead of TIPS.

import { RULES } from '../../../sim/rules.js';
import { isKind } from '../../../sim/kinds.js';
import { unitName } from '../../../ui/names.js';
import { rankInfo } from '../../data/ranks.js';
import { stickerOf } from '../../data/looks.js';
import { battleLine } from '../search/model.js';

const TIPS = {
  buggy: (R) => `A Hare sees ${R.vision.buggy} m but shoots only ${R.buggy.range} m. Send it ahead and let your tanks fire.`,
  mortar: (R) => `A Beetle lobs shells over hills and houses up to ${R.mortar.range} m, but hits nothing closer than ${R.mortar.minRange} m.`,
  lynx: (R) => `A Lynx reaches ${R.lynx.range} m, a Badger turret ${R.structure.gunTurret.range} m. Keep your distance and shoot it down unhurt.`,
  light: (R) => `A Jackal reaches only ${R.light.range} m. Attack from the side, two or more together, and go for the Mules.`,
  heavy: (R) => `A Bison has ${R.heavy.hp} health and knocks over trees. Put it in front and let the others fire from behind.`,
  artillery: (R) => `Park your Scorpion well behind the front: it fires ${R.artillery.range} m, but hits nothing closer than ${R.artillery.minRange} m.`,
};
const MULE = () => `Your ${unitName('salvage')} builds and mends. Keep it out of the fight, and buy a second one early.`;

/** A whole number from `text`: the same battle gives the same tip on every look at it. */
const seedOf = (text) => [...String(text)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** The tip for this battle: one unit of the loadout, picked by the battle's id. */
export function tipOf(loadout, battle = '', R = RULES) {
  const kinds = (loadout ?? []).filter((k) => isKind(k) && TIPS[k]);
  if (!kinds.length) return MULE();
  return TIPS[kinds[seedOf(battle) % kinds.length]](R);
}

const side = (p, own) => {
  const r = rankInfo(p?.rank ?? 1), s = stickerOf(p?.sticker);
  return { name: p?.name ?? '', rank: r.name, figure: r.figure, portrait: r.portrait, sticker: s ? `assets/ui/journey/${s.file}` : null, own };
};

/**
 * `battle` {id, me, foe, level}; `count` the seconds of the countdown left (null: none yet, or over). The middle says VS until the countdown,
 * then 3, 2, 1.
 */
export function view({ battle, player = null, count = null }) {
  return {
    me: side(battle?.me ?? player, true),
    foe: side(battle?.foe, false),
    line: battleLine(battle?.level).toUpperCase(),
    middle: count === null || count <= 0 ? 'VS' : String(Math.min(3, count)),
    counting: count !== null && count > 0,
    tip: tipOf(player?.loadout, battle?.id),
  };
}

/** Whole seconds left of a countdown that ends at `endsAt` (the page's clock), 3 at most. */
export const countOf = (endsAt, now) => (Number.isFinite(endsAt) ? Math.min(3, Math.ceil((endsAt - now) / 1000)) : null);
