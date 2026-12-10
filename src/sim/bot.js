// The computer opponent: plays one side of a duel when no second player comes (the server's
// lobby starts it, server/lobby.js). Pure JavaScript, no DOM; deterministic given the match
// and its seed: all its randomness comes from its own mulberry32 (never Math.random, and
// never match.rng, so its thinking does not shift the combat's draws).
//
// What it may do: only what a player can. think(match) returns orders in the shape of the
// client's messages ({type: 'move', ids, x, z} | {type: 'attack', ids, target} | {type: 'buy',
// kind} | {type: 'auto', ids, on}) for its own side, and the caller carries them out with
// orderMove / orderAttack / orderBuy / orderAuto, the same calls a player's orders go through
// (createBotDriver below, used by the lobby and the tests). What it reads is what a player sees
// on screen: its own tanks, the enemy tanks its side sees now (fog of war, seesTank in vision.js;
// t44), both HQs' place and health, the wrecks, its own money and tanks' routes and attack targets (the page draws
// them), the clock, and the island itself (drivable ground, heights). It never reads the
// enemy's routes, targets or reload, nor an enemy tank out of its vision: it orders attacks only
// on enemies in sight now, and remembers where it last saw the others for SEEN_FOR seconds (for
// buying and for sending a hurt tank home safely). A salvage tank is only ever given automatic mode, as a
// player does with the Automatic button; the combat orders never list one (it has no gun).
//
// The game is a base kill (salvage step 1), so the plan is: buy a salvage tank first, build up
// a group, strike the enemy HQ with most of it, and defend its own.
//   - Muster: before the first strike (and for the GUARD tanks after it) the combat tanks hold a
//     loose group MUSTER_AHEAD metres in front of the HQ towards the island centre, each at its own
//     slot a few metres apart, so early fights happen near home.
//   - Strike: once the policy chose attack_enemy (with at least 2 fighting tanks)
//     all but the GUARD tanks nearest the HQ get an attack order on the enemy HQ (re-sent only to
//     a tank that has nothing to do: never to one still on its way, or one that already has the
//     HQ as its target). Once started it goes on while at least 2 combat tanks are left.
//     One target for all: there is no split into groups. Every striker gets the same target (the enemy HQ, or the Workshop when STRIKE_WORKSHOP_SHARE picks it, then the next vital building), so the whole force goes to the same enemy structure; focus fire only pulls a tank aside for an enemy in range. (Forgejo #53: the old "both groups to the same enemy point" is gone with the capture points, commit eb19581.)
//   - Defence: when the policy chose defend_base (its HQ or Workshop was hit), for DEFEND_FOR seconds every
//     combat tank attacks the enemy tank nearest to its HQ within HQ_DEFEND_R (none left: the
//     tanks that hold go back to a slot), then the strike goes on.
//   - Focus fire: the enemy with the lowest health share that some of its tanks have in range
//     (sometimes, FOCUS_SLOPPY of the time, another enemy in range) gets an attack order from
//     every tank that has it in range. Enemies some of its tanks also see (line of sight,
//     sight.js; polish task 18) come first. It fires by the same rules as a player (combat.js):
//     never through a hill, and a tank ordered onto an enemy it cannot see drives until it sees it.
//     This wins over the strike for the tanks that have an enemy in range.
//   - Retreat: a tank below RETREAT_SHARE of its health drives back towards its own base (it
//     notices with a chance each think, so after a second or two), and stays there as a
//     reserve; when no other tank of its side is left fighting, the reserve comes back to the
//     muster for a last stand (and never pulls back again).
//   - Human-like: attack decisions use the enemies it saw at the previous think and still sees
//     (about a second old; with the think interval that is a reaction of about 1-2 s); buying
//     and repair use the memory as of this think (in sight now, or last seen within SEEN_FOR), the first order
//     comes FIRST_THINK seconds into the match, move points get a few metres of jitter, and
//     now and then a decision is simply skipped.
//   - Dead ends: a tank whose move ended (halted, or refused) away from its goal, or that has
//     not got on for STUCK_TIME seconds, gets a varied goal (rotated around it, a bit farther);
//     after MAX_FAILS failures the goal is marked bad for BAD_TIME seconds and it takes
//     another one (the next muster slot). It never re-sends the same order to a tank that is
//     still on its way (a new order would reset the give-up rules of drive.js and a jam would
//     never dissolve).
//
// Macro (story 12): what it buys, builds, upgrades, and when it strikes, defends and scouts is not scripted here. Every MACRO_EVERY s
// (its own rng stream) it gathers the facts a player sees (macroFacts), and bot_brain.js turns them into the observation of the
// learned policy (ai/rts_bot.onnx, run by onnx.js), masks the invalid actions and samples one with the difficulty's temperature
// (RULES.bot). act() carries it out: a buy, a Workshop placement (pickSite 'behind'), an upgrade, a turret (pickSite 'front'),
// starting the strike, a defence of DEFEND_FOR s, or sending the scouts that wait at home on their tour. The rule bot it learned
// from lives on as the teacher in tools/ai/teacher.mjs (recording only). Without a model it plays bot_brain.js fallbackPolicy.
// A new salvage tank gets {type: 'auto'} at the next think.
// Scouts (story 04): the recon buggy ("buggy") is not a combat tank: it never strikes, holds or attacks the HQ. Sent out (scout), it visits the watch points (the scrapyard edge, the middle of the road, SCOUT_FRONT m in front of the enemy HQ), holding each SCOUT_HOLD s;
// hit, or with an enemy gun unit within SCOUT_FLEE m, it drives back to the previous watch point (the retreat point before the first).
// The strike (attack_enemy) goes for the enemy Workshop instead of the HQ STRIKE_WORKSHOP_SHARE of the time when it has seen it and it lies
// within WS_ON_PATH m of the way from its muster to the enemy HQ; else the HQ. Story 11 (a side is out only with its HQ and every Workshop
// down): once the enemy HQ fell the strike goes on against its seen, standing vital building nearest the muster (lastBuilding). A hit on
// its HQ or Workshop is a fact the policy sees; defend_base sends the fighting tanks at the raider nearest the building that was hit.
// Repair (t40): a retreated tank below REPAIR_BELOW of its hp with no enemy within its range + REPAIR_SAFE metres (as last seen), and only when the money pays a full repair plus REPAIR_RESERVE, gets
// {type: 'repair'} (the player's Repair button); it is then left alone until it is back, and is not asked again for REPAIR_RETRY s.
// The Scorpion (story 01; kinds.js `manual`): not in the macro model (bot_brain.js MODEL_KINDS: the committed model was not retrained
// for it), so a rule overlay plays it, on its own rng stream (artyRng), so the micro draws above are not shifted by it:
//   - The upgrade: the model never sees a kind that needs level 2 (needsLevel2 counts MODEL_KINDS only), so the overlay upgrades its
//     finished level-1 Workshop from ARTY_FROM s on, when money minus repair owed pays upgradeCost and the Scorpion's price (plus
//     ARTY_RESERVE): an upgrade with no money left for the Scorpion buys nothing (island_03 tuning: base kills fell from 16 to 7 of 48).
//   - Buying: with its Workshop at level 2 or more, no Scorpion alive or queued (ARTY_MAX), its build queue free and money minus repair
//     owed at least its price plus ARTY_RESERVE, on a think whose macro tick ordered nothing: {type: 'buy', kind: 'artillery'}. It
//     never saves for it (it buys from money the model left; island_03 tuning: dropping the model's buys to save for it, whenever
//     2 units fought and no threat was near, cut base kills from 16 to 8 of 48), so against an equal bot it rarely affords one. The Rocket rack (Workshop level 3)
//     once it has one and money for rackCost plus RACK_RESERVE.
//   - Firing (manual only, as a player): loaded, no order pending and no volley flying, it is ordered to fire ({type: 'fire'}) at the
//     best of what its side has seen: the middle of the largest group of enemy units in sight now (at least ARTY_GROUP within
//     ARTY_GROUP_R of one another; seen by any unit, the scouts too), else, with no group, the enemy's last seen vital building: its
//     HQ while it stands, else its seen standing Workshop (lastBuilding). Only points between minRange + ARTY_SPARE and range -
//     ARTY_SPARE from it, so the order is never refused. A packed one unfolds first (artillery.js) and stays where it was built.
//   - Safety: an enemy gun unit seen within ARTY_FLEE m sends it back towards its own HQ (it folds and drives).
//   - Counter: an enemy Scorpion it sees (a volley reveals one for RULES.artillery.revealTime s) gets an attack order from its
//     ARTY_HUNT nearest fighting units within ARTY_HUNT_R m that have no enemy in range.
// `artillery: false` (createBot option) leaves the overlay out (tools/balance.mjs compares with and without).
// Cost: think() only reads the match (a few dozen distance tests and a handful of
// nearestDrivable looks around a point); the route searches happen when the orders are
// carried out. The driver carries out at most one order a step (each for one or two tanks,
// never a whole group: a route across island_01 is ~5 ms per tank), only in a step with no
// player order carried out and no chase waiting in the match's route-search queue
// (src/sim/plans.js), and with the same order credit as a player (3 a second).

import { RULES } from './rules.js';
import { mulberry32 } from './rng.js';
import { baseOf, liveCount, orderMove, orderBuy, orderPlace, orderUpgrade, orderFire, orderDeploy } from './match.js';
import { KINDS } from './kinds.js';
import { ACTION, ACTIONS, MODEL_KINDS, BUGGY_MAX, lastHit, DEFEND_FOR, MACRO_EVERY, SALVAGE_MAX, THREAT_FOR, TURRET_OF, botModel, fallbackPolicy, maskOf, observe, runOnnx, sample } from './bot_brain.js';
import { pickSite } from './bot_build.js';
import { pendingCount } from './build.js';
import { orderSalvage, orderAuto, salvageable } from './salvage.js';
import { orderRepair, repairCost } from './repair.js';

export { BUGGY_MAX, SALVAGE_MAX, DEFEND_FOR };
const BUGGY_RETRY = 60; // seconds before a dead scout is replaced
const SCOUT_HOLD = 15; // seconds a scout holds a watch point
const SCOUT_FLEE = 40; // metres: an enemy gun unit this close sends a scout back
const SCOUT_FRONT = 70; // metres in front of the enemy HQ (outside the Hornet's 35 m)
const SCOUT_YARD = 15; // metres from the scrapyard's middle towards the own base: its edge
const REPAIR_SAFE = 25; // metres past its range no enemy may be for the bot to send a hurt tank home
const REPAIR_BELOW = 0.4; // health share below which a retreated tank is sent for repair
const REPAIR_RETRY = 10; // seconds before a refused or finished trip is asked for again
import { effectiveRange, hasGun, isSoft, orderAttack } from './combat.js';
import { hqId } from './hq.js';
import { nearestDrivable, regionAt, speedAt } from '../world/navgrid.js';
import { canSee } from './sight.js';
import { STRUCTURES, isStructureId, liveStructure, sightBoxes, workshopLevel } from './structures.js';
import { seesTank } from './vision.js';

export const THINK_EVERY = 1; // seconds between two thinks, about (THINK_JITTER on top)
const THINK_JITTER = 0.4; // seconds drawn on top of THINK_EVERY each time, at most
const FIRST_THINK = [1, 3]; // seconds into the match of the first think (drawn)
const MAX_ORDERS = 3; // orders one think returns at most
const SLOT_R = 5.5; // metres from the muster centre to a holder's slot
const MUSTER_AHEAD = 40; // metres from the own base towards the island centre to the muster point
const RETREAT_AHEAD = 45; // metres from the own base towards the muster point to the retreat point
export const RETREAT_SHARE = { light: 0.35, heavy: 0.3 }; // health share below which a tank pulls back
const NOTICE = 0.65; // chance per think of noticing that a tank should pull back
const FOCUS_SLOPPY = 0.2; // chance of picking another enemy in range than the weakest
const SKIP = 0.08; // chance per think of skipping a non-urgent decision
const HOLD_LEASH = 18; // metres beyond the muster radius a holder may be pulled by a fight
const ARRIVED = 9; // metres from its goal a tank counts as there
const HALTED_NEAR = 16; // metres; a tank that gave up its move this close to its goal counts as there
const REST = [3, 7]; // seconds a tank that is not holding stands after its move gave up (drawn)
const STUCK_TIME = 10; // seconds with a route but less than STUCK_MOVE metres driven (longer than drive.js gives a held tank, GIVE_UP_FAR 8 s, so its own give-up comes first)
const STUCK_MOVE = 2; // metres
const MAX_FAILS = 3; // failures at one goal before it is marked bad
const BAD_TIME = 30; // seconds a bad goal is avoided
const REPAIR_RESERVE = 50000; // money a repair trip leaves in hand (50K)
export const GUARD = 0; // combat tanks that stay home during the strike (story 06 tuning: 1 kept the bot-vs-bot base kills at 2 of 12; the HQ's turret and the defence rule guard home)
export const HQ_DEFEND_R = 90; // metres from the own HQ within which an enemy tank is a raider
export const SEEN_FOR = 30; // seconds an enemy tank out of sight is still counted where it was last seen
const THREAT_R = 60; // metres from the own HQ: an enemy seen this close is a threat (a fact for the policy)
const PLACE_DROPPED = 3; // seconds after which an unreported placement counts as dropped by the driver
const PLACE_RETRY = 10; // seconds before a placement that found no site (or was refused) is tried again
const UPGRADE_RETRY = 30; // seconds between two upgrade tries
export const STRIKE_WORKSHOP_SHARE = 1; // share of strikes that go for the enemy Workshop when it is known and on the way (story 06 tuned it to 0; story 11, the Workshop must fall too and the clock counts all building damage, island_03 bot duels seeds 1-24 ending by destruction: 0 gave 8, 0.3 5, 0.5 8, 0.7 8, 1 gave 9, every HQ kill then also taking the Workshop)
const WS_ON_PATH = 60; // metres from the muster-to-enemy-HQ line within which the enemy Workshop counts as on the way
const JITTER = { hold: 1.5, strike: 3, retreat: 6 }; // metres of noise on a move point
export const ARTY_MAX = 1; // Scorpions alive or queued at most
export const ARTY_FROM = 240; // seconds into the match before the overlay upgrades its Workshop for a Scorpion (story 06: from minute 4)
const ARTY_RESERVE = 0; // money left after the upgrade or the Scorpion
const RACK_RESERVE = 150000; // money left after buying the Rocket rack (150K)
const ARTY_GROUP = 2; // enemy units close together that make a group worth a volley
const ARTY_GROUP_R = 12; // metres between the units of a group
const ARTY_SPARE = 5; // metres inside minRange and range a fire point keeps (never refused)
const ARTY_FLEE = 45; // metres: an enemy gun unit this close sends the Scorpion home
const ARTY_HUNT = 2; // own units sent after a seen enemy Scorpion
const ARTY_HUNT_R = 150; // metres from it within which they are sent

/**
 * A computer player for `side`. `seed` seeds its randomness. Returns {side, think(match) ->
 * orders, report(order, result)}: think decides and returns at most MAX_ORDERS orders (the
 * client message shape); report tells it how an order it returned was carried out (the
 * result of orderMove / orderAttack), so it learns the goals its tanks took and the refusals.
 * think may be called at any interval; it decides only every THINK_EVERY seconds or so of
 * match time (and returns [] in between). `difficulty` ('easy' | 'normal' | 'hard') picks the sampling temperature (RULES.bot);
 * `model` is the macro model (bot_brain.js botModel(); null plays the fallback); `policy({obs, mask, facts})` -> action index
 * replaces the model (tools/ai/record.mjs plugs the teacher in).
 */
export function createBot(side, { seed = 1, difficulty = 'normal', model = botModel(), policy = null, artillery = true } = {}) {
  const rng = mulberry32(seed);
  const artyRng = mulberry32((seed ^ 0x5c0f1e5d) >>> 0); // the Scorpion overlay's draws (story 01): its own stream
  const macroRng = mulberry32((seed ^ 0x9e3779b9) >>> 0); // the macro draws: their own stream, so micro draws never shift them
  let macroAt = null, lastMacroAt = -Infinity, wsHurtAt = -Infinity; // the next macro tick, the previous one, the last hit on its Workshop
  const toured = new Set(); // scouts sent on their tour (scout)
  let placingAt = null; // match time of a placement ordered and not yet carried out (no second one meanwhile)
  const foe = 1 - side;
  const scout = new Map(); // scout id -> {i: watch point (-1: the retreat point), going, sentAt, holdUntil, hp, cool}
  let scoutsSeen = 0, buggyAt = -Infinity; // scouts alive at the previous think; the match time from which a dead one is replaced
  const mem = new Map(); // combat tank id -> {role: 'hold' | 'strike' | 'retreat', goal, kind: goal kind, slot, orderedAt, fails, lastX, lastZ, lastAt}
  let bad = []; // {x, z, until}: goals that failed MAX_FAILS times
  let prev = null; // the enemy as seen at the previous think: [{id, kind, x, z, hp, share}]
  let nextAt = null;
  let geo = null; // per match: site (the muster point), own base
  let decisions = 0; // thinks that decided (the others returned [] at once)
  let striking = false; // the base attack is on
  let lastHqHp = null; // the own HQ's health at the previous think
  let hqHurtAt = -Infinity, heavySeenAt = -Infinity; // match times of the last hit on its HQ, and of the last enemy Workshop kind (Bison) in sight (story 05)
  let defendUntil = -Infinity; // match time until which the combat tanks answer a hit on the own HQ
  let everSalvage = false; // a salvage tank of its own has been seen
  let everBuggy = false; // a scout of its own has been seen
  let threatAt = -Infinity; // the last match time an enemy was seen within THREAT_R of its HQ
  let placeAt = -Infinity, upgradeAt = -Infinity; // match times before which no placement / upgrade is tried again
  let wsHadAt = -Infinity; // the last think its Workshop stood (or rose)
  let siteless = false; // the last placement try found no site: no saving until one is found
  let lastWsHp = null, wsId = null; // its Workshop's health at the previous think, and which Workshop that was
  let defendAt = null; // the building {x, z} whose hit started the defence
  let strikeTarget = null; // the strike's goal: the enemy HQ's id, or the enemy Workshop's
  let lastAction = null, macros = 0; // the macro action of the last tick (ACTIONS), and the macro ticks so far
  const lastSeen = new Map(); // enemy tank id -> {id, kind, x, z, hp, share, at}: where it was last in sight (fog of war)

  const jitter = (p, m) => ({ x: p.x + (rng() * 2 - 1) * m, z: p.z + (rng() * 2 - 1) * m });

  function setup(match) {
    const own = baseOf(match.level, side), enemy = baseOf(match.level, foe);
    const ux0 = enemy.x - own.x, uz0 = enemy.z - own.z, len = Math.hypot(ux0, uz0) || 1;
    const ahead = Math.min(MUSTER_AHEAD, len * 0.3);
    const ux = ux0 / len, uz = uz0 / len;
    geo = { site: { x: own.x + ux * ahead, z: own.z + uz * ahead, r: 12.5 }, own, enemy, ux, uz, nx: -uz, nz: ux };
    nextAt = FIRST_THINK[0] + rng() * (FIRST_THINK[1] - FIRST_THINK[0]);
    macroAt = nextAt;
  }

  function fresh(role, slot) {
    return { role, slot, goal: null, kind: null, orderedAt: -Infinity, fails: 0, lastX: 0, lastZ: 0, lastAt: 0, lastStand: false, restUntil: null };
  }

  /** A drivable point near p in the region of tank t, not marked bad; null when none. */
  function usable(match, t, p, within = 8) {
    const region = regionAt(match.nav, t.x, t.z) || regionAt(match.nav, ...nearXZ(match, t));
    let q = speedAt(match.nav, p.x, p.z) > 0 && (!region || regionAt(match.nav, p.x, p.z) === region) ? { x: p.x, z: p.z } : nearestDrivable(match.nav, p.x, p.z, within, region);
    if (!q) return null;
    if (bad.some((b) => Math.hypot(b.x - q.x, b.z - q.z) < 6)) return null;
    return q;
  }

  function slotPoint(i) {
    const { ux, uz, nx, nz, site } = geo;
    const rel = [[-0.6, 0], [0, 1], [0, -1], [0.6, 0], [-0.4, 0.6]][i % 5]; // along the axis, beside it
    const s = SLOT_R * (1 + Math.floor(i / 5) * 0.5);
    return { x: site.x + (ux * rel[0] + nx * rel[1]) * s, z: site.z + (uz * rel[0] + nz * rel[1]) * s };
  }

  function retreatPoint() {
    const { own, site } = geo;
    const dx = site.x - own.x, dz = site.z - own.z, len = Math.hypot(dx, dz) || 1;
    return { x: own.x + dx / len * RETREAT_AHEAD, z: own.z + dz / len * RETREAT_AHEAD };
  }

  /** The goal point of a tank's role now (before jitter). */
  function roleGoal(m) {
    return m.role === 'retreat' ? retreatPoint() : slotPoint(m.slot);
  }

  const orders = [];
  const repairRetryAt = new Map(); // tank id -> match time before which it is not sent for repair again
  /** A move of tank t towards its role's goal (varied by its failures); false when none. */
  function sendHome(match, t, m, why) {
    let p = roleGoal(m);
    if (m.fails > 0) {
      // Rotated around the goal and a bit farther, so a dead end is not tried again.
      const a = rng() * Math.PI * 2, d = 4 + 4 * m.fails;
      p = { x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d };
    }
    p = jitter(p, JITTER[m.role] ?? 2);
    let q = usable(match, t, p);
    if (!q) {
      // Marked bad or not drivable: another muster slot, further out when the slots are all marked.
      m.slot++;
      m.fails = 0;
      q = usable(match, t, jitter(roleGoal(m), 2)) ?? usable(match, t, jitter(roleGoal(m), 14), 14);
      if (!q) return false;
    }
    orders.push({ type: 'move', ids: [t.id], x: round(q.x), z: round(q.z), why, kind: m.role });
    return true;
  }

  function think(match) {
    if (match.result) return [];
    if (!geo) setup(match);
    if (match.time + 1e-9 < nextAt) return [];
    decisions++;
    nextAt = match.time + THINK_EVERY + rng() * THINK_JITTER;
    orders.length = 0;
    let spent = 0; // what this think's macro order costs (the repair purse leaves it)
    const now = match.time;
    bad = bad.filter((b) => b.until > now);

    const mine = match.tanks.filter((t) => t.side === side && t.hp > 0 && !t.repair && !(t.exit && !t.exit.arrived)); // a unit still driving out takes no order yet; one on its way to the repair door is left alone
    const combat = mine.filter((t) => hasGun(t.kind) && t.kind !== 'buggy');
    const scouts = mine.filter((t) => t.kind === 'buggy');
    const buggies = match.tanks.filter((t) => t.side === side && t.hp > 0 && t.kind === 'buggy').length; // all alive, also those driving out or in the repair bay
    if (buggies < scoutsSeen) buggyAt = now + BUGGY_RETRY;
    if (buggies) everBuggy = true;
    scoutsSeen = buggies;
    const salvage = mine.filter((t) => t.kind === 'salvage');
    if (salvage.length) everSalvage = true;
    const seenNow = match.tanks.filter((t) => t.side === foe && t.hp > 0 && !(t.exit && !t.exit.arrived) && seesTank(match, side, t)) // nobody sees (or can target) a unit still inside the bay
      .map((t) => ({ id: t.id, kind: t.kind, x: t.x, z: t.z, hp: t.hp, share: t.hp / RULES[t.kind].hp, at: now }));
    // Decisions about the enemy use what was seen a think ago (a reaction delay); a tank that
    // has died or left its vision since is left out (a wreck is on screen at once; an attack needs sight).
    const alive = new Set(seenNow.map((e) => e.id));
    const foes = (prev ?? seenNow).filter((e) => alive.has(e.id));
    prev = seenNow;
    // The memory: the enemies in sight, and the others where last seen, until SEEN_FOR, their wreck
    // (public, it keeps the tank's id) or a sight of them back in their bay.
    for (const e of seenNow) { lastSeen.set(e.id, e); if (KINDS[e.kind]?.buyAt === 'workshop') heavySeenAt = now; }
    for (const [id, e] of lastSeen) if (now - e.at > SEEN_FOR) lastSeen.delete(id);
    for (const w of match.wrecks) lastSeen.delete(w.id);
    for (const t of match.tanks) if (t.side === foe && t.exit && !t.exit.arrived && seesTank(match, side, t)) lastSeen.delete(t.id);
    const known = [...lastSeen.values()];
    if (seenNow.some((e) => distTo(e, match.hqs[side]) <= THREAT_R)) threatAt = now;
    const ws = (match.structures ?? []).find((k) => k.side === side && k.kind === 'workshop' && !k.ruin) ?? null; // finished or rising
    if (ws) wsHadAt = now; // a Workshop stands (or rises): a later loss starts the capped hold
    const foeGuns = known.filter((e) => hasGun(e.kind) && e.kind !== 'buggy').length;
    for (const id of [...mem.keys()]) if (!combat.some((t) => t.id === id)) mem.delete(id);
    for (const t of combat) if (!mem.has(t.id)) mem.set(t.id, fresh('hold', mem.size));
    // Hits on its HQ or Workshop since the last think (facts for the policy; defend_base answers them).
    const home = match.hqs[side], foeHq = match.hqs[foe];
    if (lastHqHp !== null && home.hp < lastHqHp) { defendAt = home; hqHurtAt = now; }
    lastHqHp = home.hp;
    if (ws && ws.id === wsId && lastWsHp !== null && ws.hp < lastWsHp) { defendAt = ws; wsHurtAt = now; }
    wsId = ws?.id ?? null; lastWsHp = ws?.hp ?? null;
    if (now < defendUntil && Math.max(hqHurtAt, wsHurtAt) === now) defendUntil = now + DEFEND_FOR; // a defence goes on while the base is being hit
    const manual = salvage.filter((t) => !t.auto).map((t) => t.id);
    if (manual.length) orders.push({ type: 'auto', ids: manual, on: true, why: 'auto' });

    for (const t of scouts) { if (orders.length >= MAX_ORDERS) break; if (toured.has(t.id)) scoutStep(match, t, seenNow, now); }

    const used = new Set(); // tanks with an order this think
    const fighting = combat.filter((t) => mem.get(t.id).role !== 'retreat');

    // 1. Retreat: a badly damaged tank pulls back (while others still fight).
    for (const t of combat) {
      const m = mem.get(t.id);
      if (m.role === 'retreat' || m.lastStand) continue;
      if (t.hp / RULES[t.kind].hp < RETREAT_SHARE[t.kind] && fighting.length > 1 && rng() < NOTICE) {
        m.role = 'retreat'; m.fails = 0; m.goal = null;
        if (sendHome(match, t, m, 'retreat')) used.add(t.id);
        fighting.splice(fighting.indexOf(t), 1);
      }
    }
    // The last stand: nobody left fighting, the reserve goes back to the muster.
    if (!fighting.length) {
      for (const t of combat) {
        const m = mem.get(t.id);
        if (m.role === 'retreat') { m.role = 'hold'; m.lastStand = true; m.goal = null; m.fails = 0; fighting.push(t); }
      }
    }

    // The macro tick (story 12): after the retreat step, so `fighting` counts only the tanks that still fight.
    if (now + 1e-9 >= macroAt) {
      const f = macroFacts(match, { ws, combat, fighting, scouts, known, foes, foeGuns, home, foeHq, now });
      const mask = maskOf(f), obs = observe(f, mask);
      let a = policy ? policy({ obs, mask, facts: f }) : model ? sample(runOnnx(model, obs), mask, RULES.bot[difficulty] ?? RULES.bot.normal, macroRng) : fallbackPolicy(mask);
      if (!mask[a]) a = ACTION.wait;
      lastMacroAt = now; macroAt = Math.max(macroAt + MACRO_EVERY, now); macros++;
      lastAction = ACTIONS[a];
      const o = act(match, ACTIONS[a], now, scouts, foeHq);
      if (o) orders.unshift(o); // first, as a player's buy comes before his moves
      spent = o?.type === 'buy' ? RULES.cost[o.kind] : o?.type === 'place' ? RULES.structure[o.kind].cost : o?.type === 'upgrade' ? RULES.structure.workshop.upgradeCost : 0;
    }
    if (artillery) spent += artyThink(match, { mine, seenNow, fighting, used, home, foeHq, now, spent }); // story 01: the Scorpion overlay
    // Repair: a retreated tank below REPAIR_BELOW of its hp, with no enemy near (as last seen), goes through the repair door (when it can pay).
    const unsafe = (t) => known.some((e) => Math.hypot(e.x - t.x, e.z - t.z) <= (RULES[t.kind].range || RULES.light.range) + REPAIR_SAFE);
    const hurt = combat.filter((t) => mem.get(t.id).role === 'retreat' && !used.has(t.id) && (KINDS[t.kind].buyAt === 'workshop' ? workshopLevel(match, side) > 0 : match.hqs[side].hp > 0) && t.hp < REPAIR_BELOW * RULES[t.kind].hp && !(repairRetryAt.get(t.id) > now) && !unsafe(t));
    if (hurt.length) {
      let purse = match.money[side] - REPAIR_RESERVE - owed(match) - spent; // each repair ordered takes its share, so the bay never waits for money
      const pay = [];
      for (const t of hurt) { const c = repairCost(t); if (purse >= c) { purse -= c; pay.push(t); repairRetryAt.set(t.id, now + REPAIR_RETRY); used.add(t.id); } }
      if (pay.length) orders.push({ type: 'repair', ids: pay.map((t) => t.id), why: 'repair' });
    }

    // 2. Focus fire on the weakest enemy in range.
    const inRange = (t, e) => Math.hypot(e.x - t.x, e.z - t.z) <= effectiveRange(match, t, e);
    const candidates = foes.filter((e) => fighting.some((t) => inRange(t, e)));
    if (candidates.length) {
      // Enemies in sight of one of its tanks in range first, then the weakest.
      const hidden = new Map(candidates.map((e) => [e.id, fighting.some((t) => inRange(t, e) && canSee(match.level, t, e, match.wrecks, sightBoxes(match))) ? 0 : 1]));
      candidates.sort((a, b) => hidden.get(a.id) - hidden.get(b.id) || a.share - b.share || a.id - b.id);
      const pick = candidates.length > 1 && rng() < FOCUS_SLOPPY ? candidates[1 + Math.floor(rng() * (candidates.length - 1))] : candidates[0];
      const ids = fighting.filter((t) => !used.has(t.id) && t.target !== pick.id && inRange(t, pick)
        && !(mem.get(t.id).role === 'hold' && t.path && distTo(t, geo.site) > geo.site.r)) // a holder on its way keeps going
        .map((t) => t.id);
      if (ids.length) {
        orders.push({ type: 'attack', ids, target: pick.id, why: 'focus' });
        for (const id of ids) used.add(id);
      }
    }

    // 3. Strike or muster: who goes for the enemy HQ.
    const goalUp = (id) => (id < 0 ? foeHq.hp > 0 : !!liveStructure(match, id));
    striking = striking && (foeHq.hp > 0 || !!lastBuilding(match, foeHq)) && fighting.length >= 2; // started by attack_enemy, on while 2 fight
    if (!striking || !goalUp(strikeTarget)) strikeTarget = foeHq.hp > 0 || !striking ? hqId(foe) : lastBuilding(match, foeHq).id; // story 11: the HQ down, its Workshop next
    const byHome = [...fighting].sort((a, b) => distTo(a, home) - distTo(b, home) || a.id - b.id);
    byHome.forEach((t, i) => {
      const m = mem.get(t.id);
      const role = striking && i >= GUARD ? 'strike' : 'hold';
      if (m.role !== role) { m.role = role; m.goal = null; m.fails = 0; }
    });

    // 4. Defence (defend_base): the fighting tanks attack the raider nearest the building last hit.
    const defending = now < defendUntil;
    if (defending) {
      let raider = null, best = HQ_DEFEND_R;
      const at = defendAt ?? home;
      for (const e of foes) { const d = distTo(e, at); if (d <= best) { raider = e; best = d; } }
      if (raider) {
        const ids = fighting.filter((t) => !used.has(t.id) && t.target !== raider.id).map((t) => t.id);
        if (ids.length) {
          orders.push({ type: 'attack', ids, target: raider.id, why: 'defend' });
          for (const id of ids) used.add(id);
        }
      }
    }

    // 5. The strike: tanks with nothing else to do (no enemy in range, not on their way) go for the HQ.
    if (striking && !defending) {
      const ids = [];
      for (const t of fighting) {
        if (used.has(t.id) || mem.get(t.id).role !== 'strike') continue;
        const cur = t.target;
        const engaged = cur !== null && cur !== strikeTarget && foes.some((e) => e.id === cur && inRange(t, e));
        if (cur === strikeTarget || engaged) continue;
        ids.push(t.id);
      }
      if (ids.length) {
        orders.push({ type: 'attack', ids, target: strikeTarget, why: 'strike' });
        for (const id of ids) used.add(id);
      }
    }

    // 6. Every other tank on its way, holding, or doing something: a new goal when the old one failed.
    const skip = rng() < SKIP;
    for (const t of combat) {
      if (used.has(t.id) || orders.length >= MAX_ORDERS) continue;
      const m = mem.get(t.id);
      if (m.role === 'strike') continue;
      const goalOk = m.goal && m.kind === m.role;
      // A holder chasing a fight too far off the muster goes back to its slot.
      if (t.target !== null && m.role === 'hold' && !defending && distTo(t, geo.site) > geo.site.r + HOLD_LEASH) {
        if (sendHome(match, t, m, 'leash')) used.add(t.id);
        continue;
      }
      if (t.target !== null) { m.lastX = t.x; m.lastZ = t.z; m.lastAt = now; continue; }
      const moving = t.path && !isSoft(t); // an auto chase (combat.js) is not an order: the tank counts as standing
      if (moving && !goalOk) {
        // On its way to the goal of an old role (it pulled back, or stopped striking).
        if (sendHome(match, t, m, 'goal')) used.add(t.id);
        continue;
      }
      if (moving) {
        // On its way: only a tank that does not get on is given another goal.
        if (Math.hypot(t.x - m.lastX, t.z - m.lastZ) >= STUCK_MOVE) { m.lastX = t.x; m.lastZ = t.z; m.lastAt = now; }
        else if (now - m.lastAt >= STUCK_TIME) { fail(m, now); if (sendHome(match, t, m, 'stuck')) used.add(t.id); }
        continue;
      }
      // Standing.
      const off = goalOk ? Math.hypot(t.x - m.goal.x, t.z - m.goal.z) : Infinity;
      const halted = t.haltedAt !== null && t.haltedAt >= m.orderedAt;
      // Halted close by (its place was taken, drive.js): as good as there.
      const there = off <= ARRIVED || (halted && off <= HALTED_NEAR);
      if (goalOk && !there && halted) {
        // Its move gave up away from the goal: a dead end or a jam. In a jam of its own side
        // (a choke met head on) a tank that is not holding stands for a few seconds first:
        // standing idle, it is made to give way (match.js), so the others get through.
        if (m.role !== 'hold') {
          if (m.restUntil === null) m.restUntil = now + REST[0] + rng() * (REST[1] - REST[0]);
          if (now < m.restUntil) continue;
        }
        m.restUntil = null;
        fail(m, now);
        if (sendHome(match, t, m, 'halted')) used.add(t.id);
        continue;
      }
      if (!goalOk || !there) {
        if (skip && goalOk) continue; // a moment of inattention
        if (sendHome(match, t, m, goalOk ? 'again' : 'goal')) used.add(t.id);
      }
    }
    return orders.splice(0, MAX_ORDERS);
  }

  /**
   * The Scorpion overlay (see the header): its buy, the Rocket rack, its fire orders, its flight and the hunt for the enemy's. Pushes its
   * orders (a buy or the rack first, as a player's buy) and returns what they cost.
   */
  function artyThink(match, { mine, seenNow, fighting, used, home, foeHq, now, spent }) {
    const rule = RULES.artillery, own = mine.filter((t) => t.kind === 'artillery');
    let cost = 0;
    // Buying, and the Rocket rack.
    const ws = (match.structures ?? []).find((k) => k.side === side && k.kind === 'workshop' && k.built >= 1 && !k.ruin) ?? null;
    const alive = match.tanks.filter((t) => t.side === side && t.hp > 0 && t.kind === 'artillery').length;
    const queued = [...(ws?.build?.queue ?? []), ...(ws?.build?.ready ?? [])].filter((k) => k === 'artillery').length;
    const free = (match.money?.[side] ?? 0) - owed(match) - spent;
    if (!spent && ws && ws.level === 1 && !(ws.upgrade > 0) && now >= ARTY_FROM && now >= upgradeAt && alive + queued < ARTY_MAX
      && free >= RULES.structure.workshop.upgradeCost + RULES.cost.artillery + ARTY_RESERVE && now - threatAt >= THREAT_FOR) { // the Scorpion's price too: an upgrade alone buys nothing
      upgradeAt = now + UPGRADE_RETRY;
      orders.unshift({ type: 'upgrade', why: 'upgrade' });
      cost += RULES.structure.workshop.upgradeCost;
    } else if (!spent && ws && workshopLevel(match, side) >= 2 && alive + queued < ARTY_MAX && pendingCount(match, side) === 0
      && liveCount(match, side) < RULES.unitCap && free >= RULES.cost.artillery + ARTY_RESERVE) {
      orders.unshift({ type: 'buy', kind: 'artillery', why: 'buy' });
      cost += RULES.cost.artillery;
    } else if (!spent && ws && ws.level === 2 && !(ws.upgrade > 0) && alive > 0 && now >= upgradeAt && free >= RULES.structure.workshop.rackCost + RACK_RESERVE) {
      upgradeAt = now + UPGRADE_RETRY;
      orders.unshift({ type: 'upgrade', why: 'rack' });
      cost += RULES.structure.workshop.rackCost;
    }
    for (const t of own) {
      if (orders.length >= MAX_ORDERS) break;
      // Safety first: an enemy gun unit close by sends it home (it folds and drives).
      const threat = seenNow.some((e) => (hasGun(e.kind) || e.kind === 'artillery') && distTo(e, t) <= ARTY_FLEE);
      if (threat) {
        if (t.path) continue; // on its way already
        const q = usable(match, t, jitter(retreatPoint(), 3), 14);
        if (q && distTo(q, t) > ARTY_FLEE / 2) orders.push({ type: 'move', ids: [t.id], x: round(q.x), z: round(q.z), why: 'arty-flee', kind: 'arty' });
        continue;
      }
      if (t.reload > 0 || t.fire || t.volley || t.path || t.deploy === 3) continue; // reloading, an order pending, or on the move
      const p = artyTarget(match, t, seenNow, foeHq);
      if (p) orders.push({ type: 'fire', ids: [t.id], x: round(p.x), z: round(p.z), why: 'volley' });
    }
    // The counter: an enemy Scorpion in sight (a volley reveals it) is hunted by the nearest fighting units with nothing in range.
    for (const e of seenNow) {
      if (e.kind !== 'artillery' || orders.length >= MAX_ORDERS) continue;
      const hunters = fighting.filter((t) => !used.has(t.id) && t.target !== e.id && distTo(t, e) <= ARTY_HUNT_R
        && !seenNow.some((o) => o.kind !== 'artillery' && Math.hypot(o.x - t.x, o.z - t.z) <= effectiveRange(match, t, o)))
        .sort((a, b) => distTo(a, e) - distTo(b, e) || a.id - b.id).slice(0, ARTY_HUNT);
      if (!hunters.length) continue;
      orders.push({ type: 'attack', ids: hunters.map((t) => t.id), target: e.id, why: 'hunt' });
      for (const t of hunters) used.add(t.id);
    }
    return cost;
  }

  /** Where Scorpion `t` fires (see the header): a group of enemies in sight, else the enemy's HQ or its last seen vital building; null when none is in its range. */
  function artyTarget(match, t, seenNow, foeHq) {
    const rule = RULES[t.kind];
    const ok = (p) => { const d = distTo(p, t); return d >= rule.minRange + ARTY_SPARE && d <= rule.range - ARTY_SPARE; };
    let best = null, bestN = ARTY_GROUP - 1;
    for (const e of seenNow) {
      const near = seenNow.filter((o) => distTo(o, e) <= ARTY_GROUP_R);
      if (near.length <= bestN) continue;
      const c = { x: near.reduce((a, o) => a + o.x, 0) / near.length, z: near.reduce((a, o) => a + o.z, 0) / near.length };
      if (ok(c)) { best = c; bestN = near.length; }
    }
    if (best) return best;
    const b = foeHq.hp > 0 ? foeHq : lastBuilding(match, foeHq);
    if (!b) return null;
    const p = { x: b.x + (artyRng() * 2 - 1) * 2, z: b.z + (artyRng() * 2 - 1) * 2 }; // a little aim noise, as a player's tap
    return ok(p) ? p : null;
  }

  /** The enemy's seen, standing vital structure nearest the muster (story 11: what is left to destroy once its HQ fell), or null. */
  function lastBuilding(match, foeHq) {
    let best = null, bd = Infinity;
    for (const k of match.structures ?? []) {
      if (k.side !== foe || k.ruin || !k.seen[side] || !STRUCTURES[k.kind]?.vital) continue;
      const d = distTo(k, geo.site);
      if (d < bd) { best = k; bd = d; }
    }
    return best;
  }

  /** The strike's goal (see the header): the enemy Workshop STRIKE_WORKSHOP_SHARE of the time when it was seen and lies on the way, else the HQ (once it fell: lastBuilding). */
  function pickStrikeTarget(match, foeHq) {
    if (foeHq.hp <= 0) return lastBuilding(match, foeHq).id;
    const w = (match.structures ?? []).find((k) => k.side === foe && k.kind === 'workshop' && !k.ruin && k.seen[side]);
    if (!w || segDist(w, geo.site, foeHq) > WS_ON_PATH) return hqId(foe);
    return rng() < STRIKE_WORKSHOP_SHARE ? w.id : hqId(foe);
  }

  /** The facts of this macro tick (bot_brain.js turns them into the observation and the mask): only what a player sees. */
  function macroFacts(match, { ws, combat, fighting, scouts, known, foes, foeGuns, home, foeHq, now }) {
    const own = {}, foeKinds = {};
    for (const t of match.tanks) if (t.side === side && t.hp > 0) own[t.kind] = (own[t.kind] ?? 0) + 1; // also those in a door
    for (const e of known) foeKinds[e.kind] = (foeKinds[e.kind] ?? 0) + 1;
    let hp = 0, foeHp = 0, turrets = 0, foeBuildingsSeen = 0, foeWsSeen = false;
    for (const t of combat) hp += t.hp;
    for (const e of known) if (e.kind !== 'buggy') foeHp += e.hp; // scouts are no fighting force
    for (const k of match.structures ?? []) {
      if (k.ruin) continue;
      if (k.side === side && STRUCTURES[k.kind]?.group === 'turret') turrets++;
      if (k.side === foe && k.seen?.[side]) { foeBuildingsSeen++; if (k.kind === 'workshop') foeWsSeen = true; }
    }
    const near = (e) => distTo(e, home) <= HQ_DEFEND_R || (ws && distTo(e, ws) <= HQ_DEFEND_R);
    return {
      now, money: match.money?.[side] ?? 0, owed: owed(match), hqHp: home.hp / RULES.hq.hp, foeHqHp: foeHq.hp / RULES.hq.hp,
      own, foe: foeKinds, pending: pendingCount(match, side), live: liveCount(match, side),
      combat: combat.length, fighting: fighting.length, hp, foeHp, foeGuns,
      ws: ws ? { built: ws.built, level: ws.level, upgrade: ws.upgrade } : null, wsLevel: workshopLevel(match, side), wsHadAt, siteless, turrets,
      foeWsSeen, foeBuildingsSeen, threatAt, raiderNear: foes.some(near), hqHurtAt, wsHurtAt, lastMacroAt, defendUntil, striking,
      strikeable: foeHq.hp > 0 || !!lastBuilding(match, foeHq), heavySeenAt, everSalvage, wrecks: match.wrecks.filter(salvageable).length,
      buggyAt, idleScouts: scouts.filter((t) => !toured.has(t.id)).length, placeAt, upgradeAt,
      placing: placingAt !== null && now - placingAt < PLACE_DROPPED, // an unsent order is dropped at the next think (createBotDriver)
      needsLevel2: MODEL_KINDS.some((k) => KINDS[k].needLevel >= 2), // the upgrade unlocks something the model buys (story 01: the Scorpion is the overlay's, which upgrades for it)
    };
  }

  /** Carries out macro action `a` (ACTIONS): returns its order, or null (a posture or a scout send needs none; no site found). */
  function act(match, a, now, scouts, foeHq) {
    if (a.startsWith('buy_')) return { type: 'buy', kind: a.slice(4), why: 'buy' };
    if (a === 'place_workshop' || TURRET_OF[a]) {
      placeAt = now + PLACE_RETRY;
      const o = pickSite(match, side, TURRET_OF[a] ?? 'workshop', TURRET_OF[a] ? 'front' : 'behind'); // the Workshop away from the enemy, turrets towards it
      if (a === 'place_workshop') siteless = !o;
      if (o) placingAt = now; // ordered, not yet carried out (report clears it)
      return o ? { ...o, why: 'build' } : null;
    }
    if (a === 'upgrade_workshop') { upgradeAt = now + UPGRADE_RETRY; return { type: 'upgrade', why: 'upgrade' }; }
    if (a === 'defend_base') defendUntil = lastHit({ hqHurtAt, wsHurtAt }) + DEFEND_FOR; // DEFEND_FOR from the last hit (each further hit extends it)
    if (a === 'attack_enemy') { striking = true; strikeTarget = pickStrikeTarget(match, foeHq); }
    if (a === 'scout') for (const t of scouts) toured.add(t.id);
    return null;
  }

  /** The scout's watch points: the scrapyard edge (when the level has neutral scrap), the middle of the road, in front of the enemy HQ. */
  function watchPoints(match) {
    const { own, enemy, ux, uz } = geo, pts = [];
    const yard = match.wrecks.filter((w) => w.side === null);
    if (yard.length) {
      const cx = yard.reduce((s, w) => s + w.x, 0) / yard.length, cz = yard.reduce((s, w) => s + w.z, 0) / yard.length;
      const d = Math.hypot(own.x - cx, own.z - cz) || 1;
      pts.push({ x: cx + (own.x - cx) / d * SCOUT_YARD, z: cz + (own.z - cz) / d * SCOUT_YARD });
    }
    pts.push({ x: (own.x + enemy.x) / 2, z: (own.z + enemy.z) / 2 }, { x: enemy.x - ux * SCOUT_FRONT, z: enemy.z - uz * SCOUT_FRONT });
    return pts;
  }

  /** One think of one scout: hold, move on, or fall back. Only ever a move order: a scout is never sent to attack. */
  function scoutStep(match, t, seenNow, now) {
    const s = scout.get(t.id) ?? scout.set(t.id, { i: -1, going: false, sentAt: -Infinity, holdUntil: -Infinity, hp: t.hp, cool: -Infinity }).get(t.id);
    const hit = t.hp < s.hp, threat = seenNow.some((e) => hasGun(e.kind) && distTo(e, t) <= SCOUT_FLEE);
    s.hp = t.hp;
    if (s.going && !t.path && now - s.sentAt > 3) { s.going = false; s.holdUntil = now + SCOUT_HOLD; } // arrived (or the move ended)
    const pts = watchPoints(match);
    let send = false;
    if ((hit || threat) && now >= s.cool) { s.i = Math.max(-1, Math.min(s.i, pts.length - 1) - 1); s.cool = now + 5; send = true; }
    else if (!s.going && now >= s.holdUntil) { s.i = (s.i + 1) % pts.length; send = true; }
    if (!send) return;
    const q = usable(match, t, jitter(s.i < 0 ? retreatPoint() : pts[s.i], 3), 14);
    if (!q) { s.holdUntil = now + SCOUT_HOLD; return; }
    s.going = true; s.sentAt = now;
    orders.push({ type: 'move', ids: [t.id], x: round(q.x), z: round(q.z), why: 'scout', kind: 'scout' });
  }

  function fail(m, now) {
    m.fails++;
    if (m.fails >= MAX_FAILS && m.goal) {
      bad.push({ x: m.goal.x, z: m.goal.z, until: now + BAD_TIME });
      m.fails = 0;
      m.slot++;
    }
  }

  /** What the own tank in the repair bay still costs to finish: kept back so it never waits for money. Tanks only queued are not held back: that starved the bot's buying (the base-kill balance test dropped from 5 to 2 of 12). */
  const owed = (match) => match.tanks.reduce((s, t) => s + (t.side === side && t.hp > 0 && t.repair && t.repair.phase === 'in' ? repairCost(t) : 0), 0);

  /** How an order this bot returned was carried out (orderMove / orderAttack's result). */
  function report(order, result, match) {
    if (order.type === 'place') placingAt = null;
    if (order.type !== 'move') return;
    const now = match ? match.time : 0;
    for (const id of order.ids) {
      const m = mem.get(id);
      if (!m) continue;
      m.orderedAt = now;
      m.lastAt = now;
      m.restUntil = null;
      const t = match?.tanks.find((k) => k.id === id);
      if (t) { m.lastX = t.x; m.lastZ = t.z; }
      const dest = result && result.ok ? result.dests?.[id] : null;
      if (dest) { m.goal = { x: dest.x, z: dest.z }; m.kind = order.kind; }
      else {
        // Refused (blocked, unreachable): this point is a dead end for now.
        bad.push({ x: order.x, z: order.z, until: now + BAD_TIME });
        m.fails = 0;
        m.slot++;
        m.goal = null;
      }
    }
  }

  return { side, think, report, get usesModel() { return !policy && !!model; }, get lastAction() { return lastAction; }, get macros() { return macros; }, get decisions() { return decisions; }, get roles() { return new Map([...mem].map(([id, m]) => [id, m.role])); } };
}

/**
 * Carries out a bot's orders the way the server carries out a player's (a buy too: orderBuy):
 * think() about every second, then at most one order a step (one whose tanks or target died
 * since the think is dropped), from the bot's side only, with a player's order
 * credit (`every` steps per order, `burst` saved up), never in a step where `busy` (a player's
 * order was carried out, or chases wait in the route-search queue for more than a few steps).
 * step(match, {busy}) once per match step, before stepMatch. Returns {bot, step, stats}.
 */
export function createBotDriver(bot, { every = 10, burst = 4 } = {}) {
  const full = every * burst;
  let credit = full;
  let queue = [];
  let waited = 0; // steps an order has waited for an empty route-search queue
  const stats = { thinks: 0, thinkMs: 0, thinkMaxMs: 0, orders: 0, orderMs: 0, orderMaxMs: 0, refused: 0, invalid: 0, invalidWhy: {}, why: {} };
  const clock = () => globalThis.performance.now(); // for the stats only: nothing decides by it
  const mules = new Set(); // own salvage tanks already out of the bay (story 15)

  function carry(match, o) {
    const t0 = clock();
    const r = o.type === 'move' ? orderMove(match, bot.side, o.ids, o.x, o.z)
      : o.type === 'buy' ? orderBuy(match, bot.side, o.kind)
      : o.type === 'salvage' ? orderSalvage(match, bot.side, o.ids, o.wreck)
      : o.type === 'auto' ? orderAuto(match, bot.side, o.ids, o.on)
      : o.type === 'place' ? orderPlace(match, bot.side, o.kind, o.x, o.z) // a site from bot_build.js pickSite
      : o.type === 'upgrade' ? orderUpgrade(match, bot.side)
      : o.type === 'fire' ? orderFire(match, bot.side, o.ids, o.x, o.z) // story 01: the Scorpion
      : o.type === 'deploy' ? orderDeploy(match, bot.side, o.ids, o.on)
      : o.type === 'repair' ? orderRepair(match, bot.side, o.ids) : orderAttack(match, bot.side, o.ids, o.target);
    const dt = clock() - t0;
    stats.why[o.why] = (stats.why[o.why] ?? 0) + 1;
    stats.orders++; stats.orderMs += dt; stats.orderMaxMs = Math.max(stats.orderMaxMs, dt);
    if (!r.ok) {
      if (r.reason === 'blocked' || r.reason === 'unreachable') stats.refused++;
      else { stats.invalid++; stats.invalidWhy[`${o.type}:${r.reason}`] = (stats.invalidWhy[`${o.type}:${r.reason}`] ?? 0) + 1; }
    }
    bot.report(o, r, match);
    return r;
  }

  return {
    bot,
    stats,
    /** One match step; `busy` when a player's order was carried out in it. */
    step(match, { busy = false } = {}) {
      if (match.result) return null;
      credit = Math.min(full, credit + 1);
      if (busy) return null;
      // Story 15: a new Mule leaves the bay in Automatic; the bot drives its Mules as before, so once one is out it switches
      // Automatic off, as a player could with the toggle (and its think turns it on again when it wants, as it always did).
      // The Mule's first decision waits AUTO_EVERY after the bay (salvage.js), so this comes first. `mules`: the live ones handled.
      for (const id of mules) if (!match.tanks.some((t) => t.id === id && t.hp > 0)) mules.delete(id);
      for (const t of match.tanks) {
        if (t.side !== bot.side || t.kind !== 'salvage' || t.hp <= 0 || (t.exit && !t.exit.arrived) || mules.has(t.id)) continue;
        mules.add(t.id);
        if (t.auto) orderAuto(match, bot.side, [t.id], false);
      }
      const before = bot.decisions, t0 = clock();
      const fresh = bot.think(match);
      if (bot.decisions !== before) {
        const dt = clock() - t0;
        stats.thinks++; stats.thinkMs += dt; stats.thinkMaxMs = Math.max(stats.thinkMaxMs, dt);
        queue = fresh; // what the bot sees now replaces what it had not sent yet
      }
      // An order whose tanks (or target) died since the think is dropped: the bot would not give it now.
      // So is an attack on a tank that left the side's vision since (a player could not order it: lobby.js refuses it).
      const gone = (id) => !match.tanks.some((t) => t.id === id && t.hp > 0);
      const unseen = (id) => { const t = match.tanks.find((k) => k.id === id); return !t || !seesTank(match, bot.side, t); };
      const targetGone = (id) => (id < 0 ? match.hqs[-1 - id].hp <= 0 : isStructureId(id) ? !liveStructure(match, id) : gone(id) || unseen(id));
      while (queue.length && ((queue[0].ids && queue[0].ids.every(gone)) || (queue[0].type === 'attack' && targetGone(queue[0].target)))) queue.shift();
      if (!queue.length || credit < every) return null;
      if (match.plans.queue.length && waited < 10) { waited++; return null; }
      waited = 0;
      credit -= every;
      return carry(match, queue.shift());
    },
  };
}

function distTo(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
/** Distance from point p to the segment a-b. */
function segDist(p, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
  const k = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(p.x - a.x - dx * k, p.z - a.z - dz * k);
}
function round(v) { return Math.round(v * 100) / 100; }
function nearXZ(match, t) {
  const p = nearestDrivable(match.nav, t.x, t.z, 8);
  return p ? [p.x, p.z] : [t.x, t.z];
}
