// The teacher (story 12): the scripted macro rules the computer player had before its learned policy, kept only to record
// imitation data (tools/ai/record.mjs). Never used in the game: src/sim/bot.js asks ai/rts_bot.onnx. teacher(facts, mask)
// returns an action index (bot_brain.js ACTIONS) from the facts bot.js gathers each macro tick; a choice the mask forbids is wait.
// One action per tick, by priority: defend a hit base, start the strike, fire a Scorpion volley, build (Workshop, upgrade, Rocket rack,
// turret), buy, send the scouts.
// The Scorpion (story 01, schema version 2; owner decision on #35, 9 December 2026: dearer, one a side; a support unit since #231: it fires by itself at what its
// side sees within 150 m): from UPGRADE_AT, with a Hare out scouting (the teacher keeps this condition from before #231), it upgrades a level-1 Workshop once it has upgradeCost, then lets the Scorpion
// take the place of its next Bison: it holds that Bison buy until it has the Scorpion's price, buys the Scorpion (again after it is
// lost), fires every volley it may, and buys the Rocket rack once it has a Scorpion and rackCost plus RACK_RESERVE. It never saves
// otherwise. Measured on island_03 (seeds 1-48, old opening, the teacher itself): saving for it from minute 4 with any army bought
// 98-109 Scorpions and ended 0-2 duels by a base kill (8 without the Scorpion); buying only from spare money bought none above a
// price of 300; this rule at 450 from minute 7 bought 33 with 8 base kills (seeds 49-96: 28 and 3, 6 without the Scorpion).
// The Beetle (issue #139, schema version 3; bot.js drives it: it escorts a Mule, shells a seen turret, flees what comes too close): it
// buys one when it has a Mule and scrap lies on the island and it has fewer than MORTAR_ESCORT Beetles (live or queued), or when an enemy
// Badger (gun turret) has been seen and it has fewer than MORTAR_SIEGE; after the salvage tank, keeping the reserve; the first one only
// once the Workshop saving is over (unless a Badger was seen).
// The Lynx (issue #140, schema version 4; a combat tank, bot.js holds it outside a seen Badger's reach): it buys one as the Mule's escort
// (a Mule out, scrap on the island, fewer than LYNX_ESCORT Lynxes live or queued) and as the answer to a seen Badger when no Beetle is at
// hand (fewer than LYNX_SIEGE). The Badger answer comes before the Beetle's rule (else a Beetle would always be bought first and the
// answer never come), the escort after it (the Beetle guards the Mule first); both keep the reserve, and the first Lynx waits for the
// Workshop saving unless a Badger was seen, as the Beetle's.

import { RULES } from '../../src/sim/rules.js';
import { KINDS } from '../../src/sim/kinds.js';
import { canAfford } from '../../src/sim/money.js';
import { ACTION, ARTY_MAX, BUGGY_MAX, RECENT, SALVAGE_MAX, SAVE_HOLD, THREAT_FOR } from '../../src/sim/bot_brain.js';

export const SALVAGE_AFTER = 20; // seconds into the match: the earliest first salvage buy
const SALVAGE_WRECKS = 3; // wrecks that must lie on the map for a second salvage tank
export const STRIKE_MIN = 3; // fighting tanks to start the base attack
export const STRIKE_AT = 240; // seconds: from then on 2 fighting tanks are enough
const MIX = 2; // lights bought for each heavy
const LOSING = 0.8; // own live health below this share of the enemy's: a heavy for each light
const RESERVE = 50000; // money (50K; issue #32: money x1000) kept back after RESERVE_AFTER (and for the upgrade and turrets)
const RESERVE_AFTER = 60; // seconds into the match from which RESERVE is kept back
export const UPGRADE_AT = 420; // seconds into the match: the earliest Workshop upgrade (the mask allows it from 240; earlier cost base kills)
const TURRET_AT = 300; // seconds into the match: turrets even without a Workshop
const TURRET_HURT = RECENT; // seconds after a hit on its HQ (and after an enemy seen near it: bot_brain.js threat_recent) in which it builds turrets
const TURRET_SEEN = 60; // seconds an enemy Bison seen keeps it choosing the rocket turret
const RACK_RESERVE = 150000; // money left after buying the Rocket rack (150K)
export const MORTAR_ESCORT = 2; // Beetles at most bought to guard the Mules (issue #139)
export const MORTAR_SIEGE = 3; // Beetles at most once an enemy turret was seen
export const LYNX_ESCORT = 1; // Lynxes at most bought to escort the Mules (issue #140)
export const LYNX_SIEGE = 2; // Lynxes at most bought against a seen Badger with no Beetle at hand

/** The rule bot's macro choice for facts `f` (see the header). */
export function teacher(f, mask) {
  const ok = (a) => mask[ACTION[a]] && ACTION[a];
  const now = f.now, money = f.money, calm = now - f.threatAt >= THREAT_FOR, hqUp = f.hqHp > 0;
  // Defend whenever it may (bot.js keeps it going while the base is hit).
  if (ok('defend_base')) return ACTION.defend_base; // the mask: hit in the last DEFEND_FOR s, a raider seen, not defending yet
  if ((f.fighting >= STRIKE_MIN || (now >= STRIKE_AT && f.fighting >= 2)) && ok('attack_enemy')) return ACTION.attack_enemy;
  if (ok('fire_volley')) return ACTION.fire_volley; // story 01: use the Scorpion whenever it may (bot.js then places it behind the front, #231)
  // Build: the Workshop once it has had a salvage tank, the upgrade from UPGRADE_AT, the Scorpion once it has the price, the Rocket rack once it has one,
  // turrets only while its HQ is being hit and an enemy was seen near it lately (story 01: not against a Scorpion's volleys, which no
  // turret reaches; without this the teacher built 235 gun turrets in 48 duels instead of 29).
  const ws = RULES.structure.workshop, scorpions = f.own.artillery ?? 0;
  if (f.everSalvage && calm && money >= ws.cost && ok('place_workshop')) return ACTION.place_workshop;
  if (f.ws?.level === 1 && (f.own.buggy ?? 0) > 0 && calm && now >= UPGRADE_AT && money >= ws.upgradeCost + f.owed && ok('upgrade_workshop')) return ACTION.upgrade_workshop;
  if ((f.own.buggy ?? 0) > 0 && ok('buy_scorpion')) return ACTION.buy_scorpion; // with a Hare out scouting (it fires only at what its side sees)
  if (f.ws?.level === 2 && scorpions > 0 && calm && money >= ws.rackCost + RACK_RESERVE + f.owed && ok('upgrade_workshop')) return ACTION.upgrade_workshop;
  if (hqUp && calm && (f.ws?.built >= 1 || now >= TURRET_AT) && now - f.hqHurtAt <= TURRET_HURT && now - f.threatAt <= TURRET_HURT && f.turrets < RULES.turretCap) {
    const a = now - f.heavySeenAt <= TURRET_SEEN ? 'place_rocket_turret' : 'place_gun_turret';
    const kind = a === 'place_rocket_turret' ? 'rocketTurret' : 'gunTurret';
    if (money >= RULES.structure[kind].cost + RESERVE + f.owed && ok(a)) return ACTION[a];
  }
  const buy = buyChoice(f, calm, hqUp);
  if (buy && ok(`buy_${buy}`)) return ACTION[`buy_${buy}`];
  if (ok('scout')) return ACTION.scout;
  return ACTION.wait;
}

/** The kind the rule bot buys now, or null (one unit in the queue at a time, saving for the Workshop, the salvage tank first). */
function buyChoice(f, calm, hqUp) {
  if (f.live + f.pending >= RULES.unitCap || f.pending > 0) return null;
  const money = f.money, free = money - f.owed, now = f.now;
  if (!hqUp) return 'heavy'; // story 11: no HQ, only the Workshop builds (the mask checks its level and the money)
  const saving = !f.ws && f.everSalvage && calm && now >= f.defendUntil && f.foeGuns <= f.combat && !f.siteless
    && !(f.wsHadAt > -Infinity && now - f.wsHadAt > SAVE_HOLD);
  let rush = false;
  if (f.combat) {
    const own = f.own.salvage ?? 0;
    const want = own === 0 ? !f.everSalvage || f.wrecks >= 1 : !(f.everSalvage && !f.ws) && own < SALVAGE_MAX && f.wrecks >= SALVAGE_WRECKS;
    rush = want && f.foeGuns > f.combat;
    if (want && !rush && own === 0 && now < SALVAGE_AFTER) return null;
    if (want && !rush) return canAfford(free, 'salvage') ? 'salvage' : null;
  }
  const reserveNow = (f.combat && now >= RESERVE_AFTER ? RESERVE : 0) + f.owed;
  // Issue #140: a seen Badger with no Beetle at hand is answered by a Lynx (it outranges it), before the Beetle's rule.
  if (!rush && lynxForBadger(f) && canAfford(money - reserveNow, 'lynx')) return 'lynx';
  // Issue #139: the first Beetle waits for the Workshop saving (F2), unless an enemy Badger was seen.
  if (!rush && wantsMortar(f) && !(saving && (f.mortars ?? f.own.mortar ?? 0) === 0 && !f.foeBadgerSeen) && canAfford(money - reserveNow, 'mortar')) return 'mortar';
  // Issue #140: the Lynx after the Beetle, the first one also after the Workshop saving unless a Badger was seen.
  if (!rush && wantsLynx(f) && !(saving && (f.lynxes ?? f.own.lynx ?? 0) === 0 && !f.foeBadgerSeen) && canAfford(money - reserveNow, 'lynx')) return 'lynx';
  const buggies = f.own.buggy ?? 0;
  if (!rush && !saving && calm && f.everSalvage && buggies < (f.combat >= STRIKE_MIN ? BUGGY_MAX : 1) && now >= f.buggyAt && canAfford(free, 'buggy')) return 'buggy';
  const heavies = f.own.heavy ?? 0, lights = f.own.light ?? 0;
  let kind = heavies * (f.hp < LOSING * f.foeHp ? 1 : MIX) < lights ? 'heavy' : 'light';
  if (KINDS[kind].buyAt === 'workshop' && f.wsLevel < KINDS[kind].needLevel) kind = 'light';
  if (rush || (!f.combat && !canAfford(money, kind))) kind = 'light';
  if (saving && !rush && f.combat) return null;
  if (kind === 'heavy' && !rush && holdForScorpion(f, calm)) return null;
  const reserve = (f.combat && now >= RESERVE_AFTER ? RESERVE : 0) + f.owed;
  return canAfford(money - reserve, kind) ? kind : null;
}

/** Issue #139: a Beetle to guard a Mule that has scrap to fetch, or to shell a seen enemy Badger (gun turret; a Hornet outranges it). */
export function wantsMortar(f) {
  const n = f.mortars ?? f.own.mortar ?? 0;
  if (KINDS.mortar.max && n >= KINDS.mortar.max) return false; // the kinds.js cap (the mask forbids more)
  return ((f.own.salvage ?? 0) > 0 && f.wrecks > 0 && n < MORTAR_ESCORT) || (!!f.foeBadgerSeen && n < MORTAR_SIEGE);
}

/** Issue #140: a Lynx to escort a Mule that has scrap to fetch, or to answer a seen enemy Badger when no Beetle is at hand. */
export function wantsLynx(f) {
  const n = f.lynxes ?? f.own.lynx ?? 0;
  return ((f.own.salvage ?? 0) > 0 && f.wrecks > 0 && n < LYNX_ESCORT) || lynxForBadger(f);
}
/** Issue #140: a seen enemy Badger, no Beetle live or queued, fewer than LYNX_SIEGE Lynxes. */
export function lynxForBadger(f) {
  return !!f.foeBadgerSeen && (f.mortars ?? f.own.mortar ?? 0) === 0 && (f.lynxes ?? f.own.lynx ?? 0) < LYNX_SIEGE;
}

/** The Scorpion takes the place of the next Bison (see the header): a level-2 Workshop, a Hare, no Scorpion, from UPGRADE_AT, calm,
 * and less than its price in hand. */
export function holdForScorpion(f, calm) {
  return calm && f.ws?.level >= 2 && (f.own.buggy ?? 0) > 0 && (f.own.artillery ?? 0) < ARTY_MAX && !f.noArtillery && f.now >= UPGRADE_AT
    && f.money - f.owed < RULES.cost.artillery;
}
