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
//              ARTY_AFTER fighting units and its price to spare (it never saves for it). No scout (Hare) unless the loadout has nothing else:
//              on valley_02 a scout bought at about 1:00 tipped bot duels to the north base (57 to 61 % over 500 to 1000 duels; 49 to 51 % without).
//   5. scout   a scout waits at home: it goes on its tour.
// The Heron, the Rhino, the Viper, the Gecko, the Fox, the Kestrel and the Mantis keep their own buy rules in bot.js and its helpers (they answer what the enemy
// shows); a loadout with nothing else to fight with buys them by the mix as well (FALLBACK_WEIGHT).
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
/** The weight of each unit kind in the buying mix: the share of the army it should be (0: only its own rule buys it). */
export const MIX = { light: 3, lynx: 3, heavy: 1.5, mortar: 1, howitzer: 0, breaker: 0, atgm: 0, uav: 0, airdefence: 0, laser: 0, raider: 0, picket: 0, superheavy: 0, buggy: 0, artillery: 0 };
const FALLBACK_WEIGHT = 1; // the weight of a kind with weight 0 when the loadout has no kind with a weight above 0
/** The difficulty's rule parameters (RULES.bot; an unknown name plays 'normal'). */
export const levelOf = (difficulty) => (Object.hasOwn(RULES.bot, difficulty) ? RULES.bot[difficulty] : RULES.bot.normal);

/** Whether a unit of `kind` counts among the computer's fighting units (bot.js): not the scout, nor a kind with its own rules (the Scorpion, the Beetle, the Heron, the Viper, the Armadillo). */
export const fights = (kind) => RULES[kind].range > 0 && !KINDS[kind].manual && kind !== 'buggy' && kind !== 'mortar' && kind !== 'howitzer' && kind !== 'atgm' && !digs(kind);

/** Whether facts `f` show a finished own building that makes `kind` (kinds.js buyAt). */
export const canMake = (f, kind) => (KINDS[kind].buyAt === 'extWheeled' ? f.ws?.built >= 1 : KINDS[kind].buyAt === 'extTracked' ? !!f.tankWorks : false);

/** The fighting units a strike starts with at match time `now` for difficulty parameters `p`. */
export function groupAt(now, p) {
  const k = Math.max(0, Math.min(1, (now - GROUP_AT[0]) / (GROUP_AT[1] - GROUP_AT[0])));
  return Math.round(p.groupFirst + (p.groupLast - p.groupFirst) * k);
}

/** The mix of loadout `loadout` (null: every unit): [[kind, weight]] of the kinds it buys by weight. */
export function mixOf(loadout, artillery = true) {
  const kinds = Object.keys(MIX).filter((k) => KINDS[k] && allows(loadout, k) && !(k === 'artillery' && !artillery));
  const weighted = kinds.filter((k) => MIX[k] > 0);
  if (weighted.length) return weighted.map((k) => [k, MIX[k]]);
  const guns = kinds.filter((k) => k !== 'buggy' && k !== 'artillery' && !KINDS[k].needs && KINDS[k].gun);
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
  let best = null, bestScore = Infinity;
  for (const [kind, w] of mixOf(f.loadout, !f.noArtillery)) {
    if (!canMake(f, kind) || ((f.own[kind] ?? 0) >= maxOf(kind))) continue;
    const score = ((f.own[kind] ?? 0) + 1) / w;
    if (score < bestScore || (score === bestScore && RULES.cost[kind] < RULES.cost[best])) { best = kind; bestScore = score; }
  }
  if (!best) return null;
  return f.money - f.owed >= RULES.cost[best] ? best : null;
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
