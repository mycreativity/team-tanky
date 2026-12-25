// What J07 (you against them, #279) says, without DOM: two people, their ranks and stickers, the battle's line, a tip about a unit of the
// player's own loadout, and 3, 2, 1. Both are drawn the same way whoever they are: the page never knows whether the other one is the
// computer (#269).
//
// The tip is one plain sentence pair about one unit of the player's own loadout, in the voice of the picture ("A Hare sees 85 m but shoots
// only 25 m. Send it ahead and let your tanks fire."): TIPS, said from the unit's field advice (data/advice.js, #277, whose `holds` check the
// claims against RULES). Its numbers come from RULES (`{path}`, advice.js fill) and its name from ui/names.js, so a change shows by itself.

import { RULES } from '../../../sim/rules.js';
import { KINDS, SHOWN_KINDS } from '../../../sim/kinds.js';
import { unitName } from '../../../ui/names.js';
import { fill } from '../../data/advice.js';
import { rankInfo } from '../../data/ranks.js';
import { camoOf, fileNumber, knownLook, stickerOf } from '../../data/looks.js';
import { figureFile, figureOf, fierceness, grows } from '../../data/rank_looks.js';
import { battleLine } from '../search/model.js';
import { grouped, scoreView } from '../result/model.js';

/** Per unit kind (SHOWN_KINDS): `{name}` its name, `{path}` a number of RULES. */
export const TIPS = Object.freeze({
  buggy: 'A {name} sees {vision.buggy} m but shoots only {buggy.range} m. Send it ahead and let your tanks fire.',
  mortar: 'A {name} lobs shells over hills and buildings, up to {mortar.range} m. Park it behind cover and let a scout find the targets.',
  lynx: 'A {name} shoots {lynx.range} m, just further than a Badger turret. Keep your distance and it takes one down without being hit.',
  light: 'A {name} is fast but reaches only {light.range} m. Attack from the side, two or more together.',
  heavy: 'A {name} shoots {heavy.range} m and has {heavy.hp} health. Put it on the front and let them come.',
  artillery: 'A {name} hits groups from far behind the front. Park it 60 m behind the front and let it deploy.',
  airdefence: 'A {name} shoots shells and rockets out of the air within {airdefence.radius} m. Deploy it next to what the enemy shells.',
  atgm: 'A {name} fires only after standing still {atgm.setupTime} s, then hides. Park it where Bisons will come and leave it.', // issue #262
  uav: 'A {name} sends drones up to {uav.strikeRange} m away, and they attack what they meet. Park the truck behind the front.', // issue #263
  bomber: 'A {name} flies to a place {bomber.reachMin} to {bomber.reachMax} m away and blows up what stands there. Aim where enemies stand together.', // issue #375
  radar: 'An {name} finds units up to {radar.radius} m away, also in the fog. It has no gun: park it behind your front and let its mast come up.', // issue #390
  raider: 'A {name} fires {raider.salvo} rockets, then reloads for {raider.reload} s. Hit a Bison, drive away, and come back loaded.', // issue #429
  picket: 'An {name} fires only when it is dug in. Place it where they must pass and let it dig for {picket.digTime} s.', // issue #431
  superheavy: 'A {name} needs a Plant and {cost.superheavy|money}. Save for it, and keep Beetles and Vipers away from it.', // issue #433
  laser: 'A {name} burns harder the longer it stays on one target, for {laser.heatTime} s at a time. Pick a Hare or a Beetle and stay on it.', // issue #349
  howitzer: 'A {name} lobs shells from {howitzer.minRange} to {howitzer.range} m at what your units see. Keep a Hare in front and enemies away from it.',
  airstrike: 'Damage you do and damage you take fill the {name}. You have one a battle: keep it for the moment that counts.', // issue #437
  breaker: 'A {name} does {damageTable.demo.building} times the damage to buildings but little to light units. Send it at turrets with tanks behind it.',
});
/** The tip when no unit of the loadout has one. */
const NO_TIP = 'Your HQ stands from the start and is never rebuilt. Keep it standing and destroy theirs.';
const tipFor = (kind, opts) => (Object.hasOwn(TIPS, kind) ? fill(TIPS[kind].replace('{name}', unitName(kind)), opts) : null);

/** A whole number from `text`: the same battle gives the same tip on every look at it. */
const seedOf = (text) => [...String(text)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** Every tip of the loadout's units, for J06 to show one after the other (#342). */
export const tipsOf = (loadout, { rules = RULES, kinds = KINDS } = {}) => [...new Set(loadout ?? [])].filter((k) => SHOWN_KINDS.includes(k)).map((k) => tipFor(k, { rules, kinds })).filter(Boolean);

/** The tip for this battle: one unit of the loadout, picked by the battle's id. */
export function tipOf(loadout, battle = '', { rules = RULES, kinds = KINDS } = {}) {
  const tips = [...new Set(loadout ?? [])].filter((k) => SHOWN_KINDS.includes(k)).map((k) => tipFor(k, { rules, kinds })).filter(Boolean);
  if (!tips.length) return NO_TIP; // a loadout without words (never in a real one)
  return tips[seedOf(battle) % tips.length];
}

/** A camo for half the screen (#456): its large picture (tools/images/camo_wide.py), and its base tone for as long as that is not there. */
const wide = (c) => (c ? { src: `assets/ui/journey/wide-${fileNumber(c)}.webp`, tone: c.tones[0] } : null);

const side = (p, own, look) => {
  const r = rankInfo(p?.rank ?? 1), s = stickerOf(look?.sticker ?? p?.sticker);
  const sticker = s ? `assets/ui/journey/${s.file}` : null, f = figureOf(p); // #484: the look he has reached, and how long ago he last fought; nothing from a server of before it: look 1, no fire
  const grown = grows(r.id) ? { rank: r.id, look: f.look, sticker, fire: f.look > 1 ? Math.round(fierceness(f.ago) * 100) / 100 : 0, sides: 'outer', mirrored: !own } : null;
  return { name: p?.name ?? '', rank: r.name, figure: figureFile(r.id, f.look), grown, sticker, camo: wide(camoOf(look?.camo ?? p?.camo)), own };
};

/** The look the battle shows for one side (#275, after the server's clash rule): `battle.looks` by side, when `found` brought them. */
export const lookOf = (battle, own) => {
  const k = battle?.side === 0 || battle?.side === 1 ? (own ? battle.side : 1 - battle.side) : null;
  return k === null ? null : battle?.looks?.[k] ?? null;
};

/** J07c (#456): your camo is another one in this battle, because the two were too alike (looks.js battleLooks). Said to the player whose camo changed, not to the other one. */
export function changedCamo(battle, player) {
  const look = lookOf(battle, true), c = look?.mark ? camoOf(look.camo) : null;
  if (!c) return '';
  const why = knownLook(battle.me).camo === knownLook(battle.foe).camo ? 'Same camo' : 'Camos alike';
  return player?.camos && !player.camos.includes(c.id) ? `${why}: ${c.name}, lent for this battle` : `${why}: you wear ${c.name} this battle`;
}

/** The foe's line on J07 in a battle the player chose against the computer (Fight the AI), in place of the rank. */
export const COMPUTER = 'The computer';

/**
 * `battle` {id, me, foe, level, side?, looks?, vs?}: with `looks` the stickers (and camos) are the battle's, so J07 and the battle agree; `count` the seconds of the countdown left (null: none yet, or over). The middle says VS until the countdown,
 * then 3, 2, 1.
 */
export function view({ battle, player = null, count = null }) {
  return {
    me: side(battle?.me ?? player, true, lookOf(battle, true)),
    foe: { ...side(battle?.foe, false, lookOf(battle, false)), ...(battle?.vs === 'computer' ? { rank: COMPUTER } : {}) }, // Fight the AI: the player chose it, so J07 says so (#283)
    line: battleLine(battle?.level).toUpperCase(),
    middle: count === null || count <= 0 ? 'VS' : String(Math.min(3, count)),
    counting: count !== null && count > 0,
    score: scoreView(battle?.score, battle?.foe?.name), // #354: not on a first battle against each other
    gain: [[battle?.rematch?.rp, 'RP'], [battle?.rematch?.parts, 'parts']].filter(([v]) => v > 0).map(([v, what]) => `+${grouped(v)} ${what}`).join(' \u00b7 '), // J07b: what the battle before gave; nothing that is zero
    note: changedCamo(battle, player),
    tip: tipOf(player?.loadout, battle?.id),
  };
}

/** The pictures of a view, to ask for them before the screen opens (app.js `meet`). */
export const picturesOf = ({ me, foe }) => [...new Set([me, foe].flatMap((p) => [p.camo?.src, p.figure, p.sticker]).filter(Boolean))];

/** Whole seconds left of a countdown that ends at `endsAt` (the page's clock), 3 at most. */
export const countOf = (endsAt, now) => (Number.isFinite(endsAt) ? Math.min(3, Math.ceil((endsAt - now) / 1000)) : null);
