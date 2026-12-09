// The teacher (story 12): the scripted macro rules the computer player had before its learned policy, kept only to record
// imitation data (tools/ai/record.mjs). Never used in the game: src/sim/bot.js asks ai/rts_bot.onnx. teacher(facts, mask)
// returns an action index (bot_brain.js ACTIONS) from the facts bot.js gathers each macro tick; a choice the mask forbids is wait.
// One action per tick, by priority: defend a hit base, start the strike, build (Workshop, upgrade, turret), buy, send the scouts.

import { RULES } from '../../src/sim/rules.js';
import { KINDS } from '../../src/sim/kinds.js';
import { canAfford } from '../../src/sim/money.js';
import { ACTION, BUGGY_MAX, SALVAGE_MAX, SAVE_HOLD, THREAT_FOR } from '../../src/sim/bot_brain.js';

export const SALVAGE_AFTER = 20; // seconds into the match: the earliest first salvage buy
const SALVAGE_WRECKS = 3; // wrecks that must lie on the map for a second salvage tank
export const STRIKE_MIN = 3; // fighting tanks to start the base attack
export const STRIKE_AT = 240; // seconds: from then on 2 fighting tanks are enough
const MIX = 2; // lights bought for each heavy
const LOSING = 0.8; // own live health below this share of the enemy's: a heavy for each light
const RESERVE = 50000; // money (50K; issue #32: money x1000) kept back after RESERVE_AFTER (and for the upgrade and turrets)
const RESERVE_AFTER = 60; // seconds into the match from which RESERVE is kept back
export const UPGRADE_AT = 240; // seconds into the match: the earliest Workshop upgrade
const TURRET_AT = 300; // seconds into the match: turrets even without a Workshop
const TURRET_HURT = 60; // seconds after a hit on its HQ in which it builds turrets
const TURRET_SEEN = 60; // seconds an enemy Bison seen keeps it choosing the rocket turret

/** The rule bot's macro choice for facts `f` (see the header). */
export function teacher(f, mask) {
  const ok = (a) => mask[ACTION[a]] && ACTION[a];
  const now = f.now, money = f.money, calm = now - f.threatAt >= THREAT_FOR, hqUp = f.hqHp > 0;
  // Defend whenever it may (bot.js keeps it going while the base is hit).
  if (ok('defend_base')) return ACTION.defend_base; // the mask: hit in the last DEFEND_FOR s, a raider seen, not defending yet
  if ((f.fighting >= STRIKE_MIN || (now >= STRIKE_AT && f.fighting >= 2)) && ok('attack_enemy')) return ACTION.attack_enemy;
  // Build: the Workshop once it has had a salvage tank, the upgrade from minute 4, turrets only while its HQ is being hit.
  const ws = RULES.structure.workshop;
  if (f.everSalvage && calm && money >= ws.cost && ok('place_workshop')) return ACTION.place_workshop;
  if (calm && now >= UPGRADE_AT && money >= ws.upgradeCost + RESERVE + f.owed && ok('upgrade_workshop')) return ACTION.upgrade_workshop;
  if (hqUp && calm && (f.ws?.built >= 1 || now >= TURRET_AT) && now - f.hqHurtAt <= TURRET_HURT && f.turrets < RULES.turretCap) {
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
  const buggies = f.own.buggy ?? 0;
  if (!rush && !saving && calm && f.everSalvage && buggies < (f.combat >= STRIKE_MIN ? BUGGY_MAX : 1) && now >= f.buggyAt && canAfford(free, 'buggy')) return 'buggy';
  const heavies = f.own.heavy ?? 0, lights = f.own.light ?? 0;
  let kind = heavies * (f.hp < LOSING * f.foeHp ? 1 : MIX) < lights ? 'heavy' : 'light';
  if (KINDS[kind].buyAt === 'workshop' && f.wsLevel < KINDS[kind].needLevel) kind = 'light';
  if (rush || (!f.combat && !canAfford(money, kind))) kind = 'light';
  if (saving && !rush && f.combat) return null;
  const reserve = (f.combat && now >= RESERVE_AFTER ? RESERVE : 0) + f.owed;
  return canAfford(money - reserve, kind) ? kind : null;
}
