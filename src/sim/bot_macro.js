// The computer player's macro rules (issue #298): what it buys, and when it strikes, defends, scouts and uses its Scorpion, written by hand
// for the small-valley game (wiki Spec-2026-12-18-small-valley-fast-match-design, "The computer opponent"). They replace the learned policy
// (ai/rts_bot.onnx stays in the repository unused until it is retrained on the new game; bot_brain.js keeps its data contract).
// Pure and deterministic, no randomness: bot.js gathers the facts a player sees each macro tick (bot.js macroFacts) and carries out the
// decision. What the base needs (the HQ extensions, a Plant when power runs short, a turret or two after raids) is bot_base.js's; what it
// keeps back for that is `f.owed` here, so the units are paid from the rest.
//
// One decision a macro tick, by priority:
//   1. defend  its base was hit lately (issue #385: a hit on an extension is one on the HQ) and a raider is seen near it; with `guard` (hard) also a
//              seen enemy gun near its HQ before any hit. bot.js then sends the fighting units at the raider for DEFEND_FOR s.
//   2. attack  not striking yet, from `firstStrike` s on, and at least groupAt(now) fighting units ready: the group grows from `groupFirst` to
//              `groupLast` over GROUP_AT (the first raids are small, the later strikes bigger). With firstStrike 110 the first shots of a duel come at
//              about 1:55, the spec's first contact at about 2:00. bot.js picks the target (an enemy Plant that feeds something, else the base).
//              Behind on the score in the final phase (issue #356; the score stands in every player's bar) it does not wait for the big group:
//              it goes with `groupFirst` units, for a side that is behind when the clock runs out has lost.
//   3. volley  an own Scorpion is ready (bot.js artyStep places it behind the front).
//   4. buy     one unit while nothing is queued: the kind of its loadout's mix (mixOf) it has least of for its weight, made by a finished
//              extension of its own; it saves for that kind (no cheaper kind instead), so heavy units come too. The Scorpion once it has
//              ARTY_AFTER fighting units and its price to spare (it never saves for it). Since #501 the mix is the whole loadout (RULES.botMix), with a
//              taste of its own each battle (tasteOf) and more of what beats the units it has seen (answerTo); the first Hare scouts, the others fight.
//   5. scout   a scout waits at home: it goes on its tour.
// The Heron, the Rhino, the Viper, the Gecko, the Fox, the Kestrel and the Mantis keep their own buy rules in bot.js and its helpers too (they answer what the enemy
// shows). A loadout with nothing that fights in the line attacks with what it has (oddArmy).
// Difficulty (RULES.bot[difficulty]): `think` and `macro` seconds between two thinks and two macro ticks (its reaction), `groupFirst`, `groupLast` the attack
// group size, `firstStrike` the match second of its first attack at the earliest, `sloppy` the share of focus fire on another enemy in range than the weakest, `notice` the chance per think of pulling a badly
// hurt unit back, `skip` the chance per think of a moment of inattention, `guard` 1: it defends on a threat before the first hit.

import { RULES, maxOf } from './rules.js';
import { KINDS, digs } from './kinds.js';
import { allows } from './loadout.js';

export const DEFEND_FOR = 15; // seconds the fighting units answer a hit on the base (defend)
export const THREAT_FOR = 20; // seconds an enemy seen near the HQ counts as a threat
export const ARTY_MAX = KINDS.artillery.max; // Scorpions alive or queued at most
export const GROUP_AT = [120, 330]; // seconds into the match over which the attack group grows from groupFirst to groupLast
export const ARTY_AFTER = 5; // fighting units before the Scorpion
const FALLBACK_WEIGHT = 1; // the weight of a kind with weight 0 when the loadout has no kind with a weight above 0
export const MIX_MAX = { atgm: 2, picket: 1, uav: 1, howitzer: 1, breaker: 1, buggy: 3 }; // so many at once by the mix (bot_viper.js has two places; two Armadillos hold up its own attack, #431)
const BIG = 200000, BIG_FROM = 3; // a unit of this price, or one that only supports, waits for so many fighting units
/** What beats what at equal money (tools/duel_matrix.mjs; wiki Review-2026-12-gameplay-and-balance): the computer buys more of what beats the units it has seen, and less of what they beat. */
export const BEATS = {
  light: ['heavy', 'lynx', 'laser', 'atgm', 'howitzer', 'breaker', 'raider', 'picket'], heavy: ['lynx', 'buggy', 'laser', 'howitzer', 'breaker', 'picket', 'superheavy'],
  buggy: ['light', 'mortar', 'atgm', 'raider', 'howitzer', 'breaker'], mortar: ['heavy', 'atgm', 'howitzer', 'breaker', 'superheavy', 'raider', 'picket'],
  lynx: ['buggy', 'mortar', 'atgm', 'raider', 'howitzer', 'breaker', 'picket', 'laser'], laser: ['buggy', 'mortar', 'atgm', 'raider', 'howitzer', 'breaker'],
  raider: ['heavy', 'atgm', 'howitzer', 'breaker'], atgm: ['heavy', 'breaker', 'superheavy', 'howitzer'], picket: ['buggy', 'atgm', 'raider', 'breaker'], howitzer: ['picket', 'breaker'], breaker: [], uav: ['mortar', 'howitzer', 'picket'],
};
const ANSWER = 2, AVOID = 0.6; // how much more of what beats all it has seen, and how much less of what all of it beats
/** The difficulty's rule parameters (RULES.bot; an unknown name plays 'normal'). */
export const levelOf = (difficulty) => (Object.hasOwn(RULES.bot, difficulty) ? RULES.bot[difficulty] : RULES.bot.normal);

/** Whether a unit of `kind` counts among the computer's fighting units (bot.js): not the scout, nor a kind with its own rules (the Scorpion, the Beetle, the Heron, the Viper, the Armadillo). */
export const fights = (kind) => RULES[kind].range > 0 && !KINDS[kind].manual && kind !== 'buggy' && kind !== 'mortar' && kind !== 'howitzer' && kind !== 'atgm' && !digs(kind);

/** Whether the mix of `loadout` holds nothing that fights by the usual rules (only Beetles, Herons, Vipers, Armadillos): then what it has goes on the attack itself (issue #501). */
export const oddArmy = (loadout) => !mixOf(loadout).some(([k]) => fights(k));

/** The taste of one computer for one battle: a factor per kind, between 1 / RULES.botTaste and RULES.botTaste. */
export const tasteOf = (rng) => Object.fromEntries(Object.keys(RULES.botMix).map((k) => [k, RULES.botTaste ** (rng() * 2 - 1)]));

/** The factor for what the enemy shows: `foe` {kind: count} of the units it knows of. */
export function answerTo(kind, foe) {
  let all = 0, good = 0, bad = 0;
  for (const [k, n] of Object.entries(foe ?? {})) { all += n; if (BEATS[kind]?.includes(k)) good += n; else if (BEATS[k]?.includes(kind)) bad += n; }
  return all ? 1 + (ANSWER * good - AVOID * bad) / all : 1;
}

/** Whether facts `f` show a finished own building that makes `kind` (kinds.js buyAt). */
export const canMake = (f, kind) => (KINDS[kind].buyAt === 'extWheeled' ? f.ws?.built >= 1 : KINDS[kind].buyAt === 'extTracked' ? !!f.tankWorks : false);

/** The fighting units a strike starts with at match time `now` for difficulty parameters `p`. */
export function groupAt(now, p) {
  const k = Math.max(0, Math.min(1, (now - GROUP_AT[0]) / (GROUP_AT[1] - GROUP_AT[0])));
  return Math.round(p.groupFirst + (p.groupLast - p.groupFirst) * k);
}

const PLAIN = ['light', 'heavy', 'lynx', 'mortar']; // without a loadout (the sandbox, tests; every real battle has one): the tanks and the Beetle
/** The mix of loadout `loadout` (null: every unit may be bought, by the mix those of PLAIN): [[kind, weight]] of the kinds it buys by weight (RULES.botMix). */
export function mixOf(loadout, artillery = true) {
  const MIX = RULES.botMix, kinds = Object.keys(MIX).filter((k) => KINDS[k] && allows(loadout, k) && !(k === 'artillery' && !artillery));
  const weighted = kinds.filter((k) => MIX[k] > 0 && (loadout || PLAIN.includes(k)));
  const byWeight = weighted.map((k) => [k, MIX[k]]);
  if (weighted.some((k) => KINDS[k].gun && maxOf(k) === Infinity)) return byWeight;
  const armed = kinds.filter((k) => !KINDS[k].needs && KINDS[k].gun), guns = armed.filter((k) => k !== 'buggy' && k !== 'artillery');
  if (weighted.length) return [...byWeight, ...(guns.length ? guns : armed).filter((k) => !weighted.includes(k)).map((k) => [k, FALLBACK_WEIGHT])]; // only what has a maximum or no gun (Rhinos, Herons, Kestrels): the Fox or the Scorpion too
  const free = kinds.filter((k) => !KINDS[k].needs), rest = free.filter((k) => k !== 'buggy'); // the Bear (#433) needs a Plant: bot_bear.js saves for it, the mix cannot buy it
  return (guns.length ? guns : rest.length ? rest : free.length ? free : kinds).map((k) => [k, FALLBACK_WEIGHT]); // only the scout: it buys scouts
}

/** Whether facts `f` let it buy one `kind` now: within its loadout and the caps, a finished maker, the money past what is owed. */
export function canBuy(f, kind) {
  if (!allows(f.loadout, kind) || !canMake(f, kind)) return false;
  if ((f.own[kind] ?? 0) >= maxOf(kind)) return false;
  return f.money - f.owed >= RULES.cost[kind];
}

/** The unit kind to buy now (see the header), or null: nothing, or saving for it. */
export function buyChoice(f) {
  if (f.pending > 0 || f.live + f.pending >= RULES.unitCap) return null;
  if (!f.noArtillery && allows(f.loadout, 'artillery') && (f.own.artillery ?? 0) < ARTY_MAX && f.combat >= ARTY_AFTER && canMake(f, 'artillery')) {
    if (canBuy(f, 'artillery')) return 'artillery'; // from money to spare: it does not save for it (the army comes first)
  }
  const mix = mixOf(f.loadout, !f.noArtillery), front = mix.some(([k]) => fights(k) && canMake(f, k));
  const best = (front && leastOf(f, mix, true)) || leastOf(f, mix, false); // the line first; when that leaves nothing to buy (a Rhino is all it has for the line), whatever it can
  return best && f.money - f.owed >= RULES.cost[best] ? best : null;
}

/** The kind of `mix` that `f` has least of for its weight, or null. `line`: with the caps of MIX_MAX, and what is dear or only supports after BIG_FROM fighting units. */
function leastOf(f, mix, line) {
  let best = null, bestScore = Infinity;
  const others = f.live - f.combat; // what does not fight in the line
  for (const [kind, weight] of mix) {
    if (!canMake(f, kind) || (f.own[kind] ?? 0) >= Math.min(maxOf(kind), line ? MIX_MAX[kind] ?? Infinity : Infinity)) continue;
    if (line && (!fights(kind) || (RULES.cost[kind] > BIG && kind !== 'heavy')) && (f.combat < BIG_FROM || (!fights(kind) && others >= f.combat))) continue;
    const w = weight * (f.taste?.[kind] ?? 1) * answerTo(kind, f.foe), score = ((f.own[kind] ?? 0) + 1) / w;
    if (score < bestScore || (score === bestScore && RULES.cost[kind] < RULES.cost[best])) { best = kind; bestScore = score; }
  }
  return best;
}

/**
 * The macro decision for facts `f` (bot.js macroFacts) with difficulty parameters `p` (levelOf): {act: 'defend' | 'attack' | 'volley' |
 * 'scout'} or {act: 'buy', kind}, or null (wait).
 */
export function macroDecide(f, p) {
  const raided = f.now < f.hqHurtAt + DEFEND_FOR && f.raiderNear;
  const threat = p.guard > 0 && f.raiderNear && f.now - f.threatAt < 1e-9 + 2 * p.macro;
  if (f.fighting > 0 && f.now >= f.defendUntil && (raided || threat)) return { act: 'defend' };
  if (!f.striking && f.strikeable && f.now >= p.firstStrike && f.fit >= Math.max(2, f.behind ? p.groupFirst : groupAt(f.now, p))) return { act: 'attack' };
  if (!f.noArtillery && f.artyReady > 0) return { act: 'volley' };
  const kind = buyChoice(f);
  if (kind) return { act: 'buy', kind };
  if (f.idleScouts > 0) return { act: 'scout' };
  return null;
}
