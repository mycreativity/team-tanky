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
//   - Strike: once the policy or the rule below chose attack_enemy (with at least 2 fighting tanks)
//     all but the GUARD tanks nearest the HQ get an attack order on the enemy HQ (re-sent only to
//     a tank that has nothing to do: never to one still on its way, or one that already has the
//     HQ as its target). Once started it goes on while STRIKE_LEFT of its units are left.
//     One target for all: there is no split into groups. Every striker gets the same target (the enemy HQ, or the Workshop when STRIKE_WORKSHOP_SHARE picks it, then the next vital building), so the whole force goes to the same enemy structure; focus fire only pulls a tank aside for an enemy in range. (Forgejo #53: the old "both groups to the same enemy point" is gone with the capture points, commit eb19581.)
//     Through a field of wrecks before that goal (issue #257) the strikers that can push most of them go first; the lighter ones wait until those
//     will be at the wrecks before them (heavyFirst), LEAD_WAIT s of a strike at most.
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
// The HQ (issue #232): without one, a living Mule and the money, it places one near its start point at once (bot_build.js hqSite), before any
// think. Its Mule drives there and builds it (jobs.js).
// The base (issue #237): the trained model played the rules of before the base building, so rules decide there. bot_base.js, each think: the HQ, the
// Workshop, the Tank Works, the Plant and a turret after a raid, in that order, what waits or fell, cut cables and a second way for the power. What it saves
// for is in the model's facts as owed, so the model spends the rest on units. Where things stand: bot_build.js.
// With the model (not with an injected policy, the teacher) three more rules hold:
//   - its first OPENING fighting units are Jackals (the model would buy Beetles, and nothing happens for minutes); with a loadout without the
//     Jackal (issue #271) the cheapest fighting unit of the loadout it can make;
//   - it strikes as soon as forceAt(now) units fight, and not with fewer: raids of two first, then larger ones;
//   - where the model waits with more than SPARE in hand, a unit is bought (spareBuy);
// and for both: FLANK_SHARE of the strikes drive round the middle (pickVia), else the two armies only ever meet there. A strike takes the enemy Plant first
// when its fall switches something off, and cuts the one cable a turret in its way hangs on (bot_raid.js).
// The enemy's HQ is where it has seen it; until then a strike drives to the enemy's start point (enemyHq).
// Scouts (story 04): the recon buggy ("buggy") is not a combat tank: it never strikes, holds or attacks the HQ. Sent out (scout), it visits the watch points (the scrapyard edge, the middle of the road, SCOUT_FRONT m in front of the enemy HQ), holding each SCOUT_HOLD s;
// hit, or with an enemy gun unit within SCOUT_FLEE m, it drives back to the previous watch point (the retreat point before the first).
// The strike (attack_enemy) goes for the enemy Workshop instead of the HQ STRIKE_WORKSHOP_SHARE of the time when it has seen it and it lies
// within WS_ON_PATH m of the way from its muster to the enemy HQ; else the HQ. Story 11 (a side is out only with its HQ and every Workshop
// down): once the enemy HQ fell the strike goes on against its seen, standing vital building nearest the muster (lastBuilding). A hit on
// its HQ or Workshop is a fact the policy sees; defend_base sends the fighting tanks at the raider nearest the building that was hit.
// Repair (t40): a tank that pulled back, or holds within REPAIR_NEAR m of home, below REPAIR_BELOW of its hp with no enemy within its range + REPAIR_SAFE metres (as last seen), and only when the money pays a full repair plus REPAIR_RESERVE, gets
// {type: 'repair'} (the player's Repair button); it is then left alone until it is back, and is not asked again for REPAIR_RETRY s.
// The Scorpion (story 01, issue #231; kinds.js `manual`): a support unit with 150 m range that fires by itself at what its side sees. The
// macro model plays it (schema version 2, bot_brain.js): upgrade_workshop (level 2 unlocks it; at level 2 with a Scorpion the Rocket rack),
// buy_scorpion, and fire_volley, which means "use the Scorpion": the first time it is chosen (artyReady: an own Scorpion, packed and not
// about to unfold, with a place to go: artyPlan) the code takes over (artyStep, each think) and moves it as a player would:
//   - Where: the target is the seen enemy group with the highest value (artillery.js aimScorer: the same score the Scorpion fires by, so a
//     fast driver counts for nothing and a standing group for all of it; buildings at their cost x buildingShare), else the enemy nearest its
//     foremost fighting unit; with no enemy in sight, the point ARTY_AHEAD m ahead of its foremost fighting unit (where its units are engaged
//     or stand furthest forward). Its spot is on its own side of that, ARTY_STANDOFF m from the target on the way home, never ahead of its
//     own front (ARTY_BEHIND m behind its foremost fighting unit at most), on drivable ground.
//   - It drives there, deploys within ARTY_AT m of the spot (or at once when a target is in its range already) and stays while anything is
//     in its range, also fast drivers (they may stop). Once nothing has been in range for ARTY_IDLE s, and it has stood ARTY_SETTLE s, and the
//     plan asks for a spot more than ARTY_MOVE m away, it moves along (the route folds it): the fight is elsewhere. No back and forth.
// Rules the model has no action for (artyGuard, each think):
//   - Safety: an enemy gun unit seen within ARTY_FLEE m sends it back towards its own HQ (it folds and drives), and it leaves it alone for ARTY_FLED s.
//   - Counter: an enemy Scorpion it sees (a volley reveals one for RULES.artillery.revealTime s) gets an attack order from its
//     ARTY_HUNT nearest fighting units within ARTY_HUNT_R m that have no enemy in range.
// `artillery: false` (createBot option; tools/balance.mjs --bots --no-artillery) masks buy_scorpion and fire_volley and the level-2
// upgrade (nothing else needs level 2) and leaves artyGuard and artyStep out. `heronRhino: false` (tools/balance.mjs --bots
// --no-heron-rhino) leaves ruleBuy out, so it never buys a Heron or a Rhino (issue #179, #180: the with-and-without duels). The scouts only tour (the old spotter in front of the enemy HQ
// served the range of 1000 m; the Scorpion now sees what its front sees).
// The Beetle (issue #139, schema version 3; kinds.js `indirect`): the model buys it (buy_mortar); bot.js drives it (beetleStep), and it
// is no combat tank here (no muster slot, strike, focus or defence order, not in the `combat` / `fighting` / `foeGuns` facts): it fires
// by itself at what its side sees. Each think, in this order: an enemy unit or building within RULES.mortar.minRange + BEETLE_FLEE m (it
// never fires that close) sends it away to BEETLE_CLEAR m from it; else, with a Mule out and no strike on, it escorts the nearest one, holding
// BEETLE_ESCORT m behind it (on the Mule's home side); else, with an enemy Badger (gun turret) seen, or the building a strike goes for, it holds BEETLE_SIEGE m from it behind its own
// unit nearest the turret, never within a seen Hornet's or the enemy HQ launcher's reach (the spotter: its side must see the turret for it to fire); else it holds BEHIND_MUSTER m behind the muster.
// The Lynx (issue #140, schema version 4): the model buys it (buy_lynx); it is a combat tank like the Jackal (muster, strike, focus,
// defence, retreat), with one rule of its own (lynxHold): it outranges a Badger (48 m against 45 m, both measured from the turret's
// footprint, hqGap), so a fighting Lynx within LYNX_ENGAGE m of a seen, finished enemy Badger holds LYNX_HOLD m from its footprint and
// fires at it from there, instead of driving into its reach on a strike or a chase (an attack order on a building ends at ATTACK_RING,
// 0.8 of the range: inside the Badger's). The band is narrowed by the height bonus of both guns (no hold where none is left), and it
// never holds where a seen Hornet or the enemy HQ's launcher reaches (as the Beetle's siege). A focus-fire order on a unit comes first.
// The Heron (issue #179; kinds.js `indirect`) and the Rhino (issue #180): the trained model has no action for them (that comes with #251), so
// hand-written rules buy and drive them (wiki Spec-2026-12-17-heron-and-rhino-design, "The computer opponent"), without a draw of `rng`:
//   - buying (ruleBuy, in the macro tick when the model chose no posture): a Heron when its side has seen HERON_TURRETS enemy turrets, or
//     HERON_HEAVIES enemy Bisons or Rhinos, and owns a Hare to spot for it; one at a time. A Rhino from RHINO_AT s on, with RHINO_ESCORT other
//     fighting units, once its Tank Works is at level 2 (the Tank Works' upgrade comes with #249: until then the rule never fires): with RHINO_SAVE
//     in hand it saves (the model's unit buys become waits, buildings go on) until it can pay the Rhino, since it otherwise spends all it earns.
//   - the Heron is no combat tank (as the Beetle): beetleStep drives it with its own numbers (HERON): away from an enemy within
//     its minRange + BEETLE_FLEE m (40 m), else HERON_SIEGE m from a seen enemy turret or the strike's building, behind its own unit nearest to it,
//     outside a seen Hornet's or the HQ launcher's reach, else behind the muster. It fires by itself at what its side sees.
//   - the Rhino is a combat tank, but on a strike it waits until RHINO_ESCORT other units strike with it, goes for the nearest seen enemy turret
//     first, then the strike's building, and only once one of its escort is nearer to that than itself (it drives behind). Through a field of
//     wrecks it may lead (heavyFirst: it pushes them all aside, #257).
//   - against them: an enemy Heron in sight (a shot reveals it for its revealTime) is hunted by HERON_HUNT of the nearest fast units (Hare,
//     Jackal) with nothing in range; an enemy Rhino in range comes first for focus fire.
// The repair bay and the Mule upgrade (issue #242): bot_base.js builds a bay after the Tank Works and its Plant, and before the first turret sends a Mule
// there for the upgrade. A hurt tank is sent for repair only while a finished bay of its side has power.
// The Mantis (issue #246, airdefence.js) has no action in the model: these rules buy and drive it (aaStep, each think). Arcing enemy shells and rockets
// the side sees landing within AA_NEAR m of its HQ or its units count as pressure (one per shell); with AA_PRESSURE of them in the last AA_WINDOW s it
// upgrades its Workshop for the Mantis if need be and buys one (a second at twice that pressure; not with `artillery: false`, which leaves level 2 out,
// nor with `airDefence: false`, the createBot option the duels with and without the Mantis use),
// when the money pays it beyond what it keeps back. A
// Mantis drives to where those shells came down lately (else over its HQ), no further than AA_REACH m from home, deploys within AA_AT m of that spot and
// stays; it moves on only when the spot moved more than AA_MOVE m and no shell came for AA_QUIET s, and an enemy gun within ARTY_FLEE m sends it home. While
// the side has a Scorpion or a Beetle, a seen enemy Mantis gets an attack order from up to AA_HUNT of its fast units (Hare, Jackal, Lynx) within ARTY_HUNT_R m.
// The Kestrel (issue #263) has no action in the model either: bot_kestrel.js buys it, places its truck behind the front, sends its drones
// (orders of type 'drone') and keeps a Hare beside each Mule once an enemy drone was seen (such a Hare tours no more).
// Cost: think() only reads the match (a few dozen distance tests and a handful of
// nearestDrivable looks around a point); the route searches happen when the orders are
// carried out. The driver carries out at most one order a step (each for one or two tanks,
// never a whole group: a route across island_01 is ~5 ms per tank), only in a step with no
// player order carried out and no chase waiting in the match's route-search queue
// (src/sim/plans.js), and with the same order credit as a player (3 a second).

import { RULES, pushOf, topSpeedOf, weightOf } from './rules.js';
import { mulberry32 } from './rng.js';
import { baseOf, liveCount, ownedCount, orderMove, orderBuy, orderBuild, orderContinue, orderJoin, orderMend, orderUpgrade, orderDeploy } from './match.js';
import { KINDS } from './kinds.js';
import { allows } from './loadout.js';
import { createViperBrain, viperBuy, viperSaw, viperStep } from './bot_viper.js';
import { createJammerBrain, jammerBuy, jammerSaw, jammerStep } from './bot_jammer.js';
import { orderBlackout } from './jammer.js';
import { ACTION, ACTIONS, ARTY_MAX, BUY_KIND, BUGGY_MAX, lastHit, DEFEND_FOR, MACRO_EVERY, SALVAGE_MAX, THREAT_FOR, TURRET_OF, botModel, canMake, fallbackPolicy, maskOf, observe, runOnnx, sample } from './bot_brain.js';
import { baseRules, createBase, danger } from './bot_base.js';
import { hqSite, pickSite } from './bot_build.js';
import { lookAtPower, plantGoal, weakCable } from './bot_raid.js';
import { pendingCount } from './build.js';
import { plannedOf, powerFor } from './jobs.js';
import { gapOf, isPieceId } from './power.js';
import { navOf, orderSalvage, orderAuto, salvageable } from './salvage.js';
import { baysOf, orderRepair, orderUpgradeMule, repairCost } from './repair.js';

export { ARTY_MAX, BUGGY_MAX, SALVAGE_MAX, DEFEND_FOR };
const BUGGY_RETRY = 60; // seconds before a dead scout is replaced
const SCOUT_HOLD = 15; // seconds a scout holds a watch point
const SCOUT_FLEE = 40; // metres: an enemy gun unit this close sends a scout back
const SCOUT_FRONT = 70; // metres in front of the enemy HQ (outside the Hornet's 35 m)
const SCOUT_YARD = 15; // metres from the scrapyard's middle towards the own base: its edge
const REPAIR_SAFE = 25; // metres past its range no enemy may be for the bot to send a hurt tank home
const REPAIR_BELOW = 0.6; // health share below which a tank that pulled back, or holds near home, is sent for repair
const REPAIR_NEAR = 80; // metres from the own HQ within which a holding tank is sent
const REPAIR_RETRY = 10; // seconds before a refused or finished trip is asked for again
import { effectiveRange, hasGun, isSoft, orderAttack, rangeOver } from './combat.js';
import { hqGap, targetOf } from './hq.js';
import { baseGroundRange, sampleHeight } from '../world/level.js';
import { nearestDrivable, regionAt, speedAt } from '../world/navgrid.js';
import { canSee } from './sight.js';
import { STRUCTURES, finishedOf, footprint, capCount, hasMule, hqOf, isBuildingId, liveStructure, placeTerms, sightBoxes, upgradeCostAt, workshopLevel, wreckKnown } from './structures.js';
import { seesTank, shellVisibleTo, visibleTo } from './vision.js';
import { aimScorer, bestAim } from './artillery.js';
import { createKestrelBrain, kestrelBuy, kestrelSaw, kestrelStep } from './bot_kestrel.js';
import { orderDrone } from './uav.js';

export const THINK_EVERY = 1; // seconds between two thinks, about (THINK_JITTER on top)
const OPENING = 2, OPENING_FOR = 240; // Jackals it buys before anything else the Workshop makes, and the seconds of the match in which it holds to that
const FORCE = [2, 6], FORCE_AT = [240, 450]; // fighting units it strikes with by rule: the first number until the first time (raids), growing to the second at the second
const forceAt = (now) => Math.round(FORCE[0] + (FORCE[1] - FORCE[0]) * Math.max(0, Math.min(1, (now - FORCE_AT[0]) / (FORCE_AT[1] - FORCE_AT[0]))));
const STRIKE_LEFT = 2; // a strike ends with fewer of its units left
const SPARE = 150000; // money it does not leave idle (spareBuy)
const BUY_ACTIONS = new Set(Object.keys(BUY_KIND).filter((a) => BUY_KIND[a] !== 'salvage').map((a) => ACTION[a])); // the model's unit buys but the Mule's (saving for a Rhino)
const BUY_OF = Object.fromEntries(Object.entries(BUY_KIND).map(([a, k]) => [k, ACTION[a]])); // unit kind -> its buy action (issue #271: spareBuy within a loadout)
const FLANK_SHARE = 0.67, FLANK_OFF = 0.33; // share of its strikes that go round the middle, and how far beside it (of the metres between the start points)
const BISON_EVERY = 3; // Lynxes for each Bison it buys with idle money
const THINK_JITTER = 0.4; // seconds drawn on top of THINK_EVERY each time, at most
const FIRST_THINK = [1, 3]; // seconds into the match of the first think (drawn)
const MAX_ORDERS = 3; // orders one think returns at most
const SLOT_R = 5.5; // metres from the muster centre to a holder's slot
const MUSTER_AHEAD = 40; // metres from the own base towards the island centre to the muster point
const RETREAT_AHEAD = 45; // metres from the own base towards the muster point to the retreat point
export const RETREAT_SHARE = { light: 0.35, heavy: 0.3, lynx: 0.35, breaker: 0.25 }; // health share below which a tank pulls back
const NOTICE = 0.65; // chance per think of noticing that a tank should pull back
const FOCUS_SLOPPY = 0.2; // chance of picking another enemy in range than the weakest
const SKIP = 0.08; // chance per think of skipping a non-urgent decision
const HOLD_LEASH = 18; // metres beyond the muster radius a holder may be pulled by a fight
const ARRIVED = 9; // metres from its goal a tank counts as there
const HALTED_NEAR = 16; // metres; a tank that gave up its move this close to its goal counts as there
const REST = [3, 7]; // seconds a tank that is not holding stands after its move gave up (drawn)
const VIA_AT = 18, VIA_FOR = 60; // metres from the point beside the road at which a tank counts as past it, and seconds after which it goes on anyhow
const SEARCH_R = 20; // metres from the enemy's start point at which a strike that has not found the HQ is there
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
const SAME_PLACE = 2; // metres within which two places for a building are the same one
const PLACE_RETRY = 10; // seconds before a placement that found no site (or was refused) is tried again
const SITE_RETRY = 60; // seconds before the base rules look for a place again after none was found
const HQ_RETRY = 2; // seconds before a placement of the HQ is tried again
const HQ_BACKOFF = 2; // after that many searches in a row found no place, the wait doubles, then doubles once more (8 s): a search that fails costs 10 to 30 ms
const PLANT_NEAR = 14; // metres from an own building at most where it puts a Plant: well inside RULES.power.freeCable, so its cable comes by itself
const FIELD_WRECKS = 4, FIELD_WIDE = 12, FIELD_DEEP = 90; // issue #257: wrecks that make a field, metres off the line to the strike's goal and metres before it within which they count
const LEAD_WAIT = 40; // seconds at most of one strike that the lighter units wait for the heavy ones to go first through such a field
const UPGRADE_RETRY = 30; // seconds between two upgrade tries
export const STRIKE_WORKSHOP_SHARE = 1; // share of strikes that go for the enemy Workshop when it is known and on the way (story 06 tuned it to 0; story 11, the Workshop must fall too and the clock counts all building damage, island_03 bot duels seeds 1-24 ending by destruction: 0 gave 8, 0.3 5, 0.5 8, 0.7 8, 1 gave 9, every HQ kill then also taking the Workshop)
const WS_ON_PATH = 60; // metres from the muster-to-enemy-HQ line within which the enemy Workshop counts as on the way
const JITTER = { hold: 1.5, strike: 3, retreat: 6 }; // metres of noise on a move point
const ARTY_GROUP = 2; // enemy units close together that make a group (artyPlan's `group` fact)
const ARTY_GROUP_R = 12; // metres between the units of a group
const ARTY_STANDOFF = 110; // metres from its target group the Scorpion's spot lies (its range is 150, its minimum 40)
const ARTY_AHEAD = 60; // metres ahead of its foremost fighting unit the target is taken with no enemy in sight
const ARTY_BEHIND = 15; // metres behind its foremost fighting unit the spot lies at most
const ARTY_AT = 10; // metres from its spot within which it deploys
const ARTY_IDLE = 12; // seconds with nothing in range before it may fold and move along
const ARTY_SETTLE = 20; // seconds after it started to deploy before it folds again (no back and forth)
const ARTY_MOVE = 25; // metres a better spot must be away before it is worth folding for
const ARTY_RESEND = 4; // seconds between two move orders to the Scorpion
const ARTY_FLED = 10; // seconds after a flight before it is sent forward again
const ARTY_FLEE = 45; // metres: an enemy gun unit this close sends the Scorpion home
const ARTY_HUNT = 2; // own units sent after a seen enemy Scorpion
const ARTY_HUNT_R = 150; // metres from it within which they are sent
const BEETLE_FLEE = 10; // metres past RULES.mortar.minRange within which an enemy sends a Beetle away (issue #139)
const BEETLE_CLEAR = 30; // metres from that enemy a fleeing Beetle drives to
const BEETLE_ESCORT = [15, 25]; // metres behind its Mule an escorting Beetle holds
const BEETLE_SIEGE = [50, 58]; // metres from a seen enemy turret a Beetle holds
const BEHIND_MUSTER = 12; // metres behind the muster (towards the own HQ) a Beetle with nothing to do holds
const BEETLE_SPREAD = 6; // metres between the hold points of two Beetles
const BEETLE_SLACK = 8; // metres a Beetle may be off its hold point before it is sent again
const BEETLE_RESEND = 3; // seconds between two hold orders to the same Beetle
// The Heron and the Rhino (#179, #180; see the header).
const HERON = { kind: 'howitzer', siege: [70, 90], clear: 60, escort: false }; // beetleStep's numbers for the Heron: metres from its target, from an enemy it flees, no Mule escort
const BEETLE = { kind: 'mortar', siege: BEETLE_SIEGE, clear: BEETLE_CLEAR, escort: true };
const HERON_TURRETS = 2, HERON_HEAVIES = 3; // seen enemy turrets, or known enemy Bisons and Rhinos, that make it buy a Heron
const HERON_HUNT = 2, HERON_HUNT_R = 120; // fast units sent at a seen enemy Heron, and from how far
const RHINO_AT = 480, RHINO_SAVE = 200000, RHINO_ESCORT = 4; // from minute 8, with four other fighting units, it starts saving with 200K in hand
const LYNX_HOLD = [46, 47]; // metres from a seen enemy Badger's footprint a Lynx holds (issue #140: its range 48, the Badger's 45)
const LYNX_ENGAGE = 60; // metres from a seen Badger's footprint within which a fighting Lynx holds against it (about its vision)
const LYNX_RESEND = 3; // seconds between two hold moves to the same Lynx
const AA_NEAR = 60, AA_PRESSURE = 4, AA_WINDOW = 120; // the Mantis (issue #246): metres from the HQ or an own unit a seen arcing shell counts within, how many make it worth one, and in how many seconds
const AA_RECENT = 40, AA_REACH = 90, AA_AT = 10, AA_MOVE = 40, AA_QUIET = 20, AA_SETTLE = 20, AA_RESEND = 4, AA_HUNT = 2; // seconds of landings its spot follows, metres from home at most, deploy distance, metres before a new spot is worth folding for, seconds without shells before it moves, seconds it stays deployed at least, seconds between moves, units sent after an enemy Mantis
const HORNET_MARGIN = 4; // metres past a Hornet's reach (from its middle: half its footprint and a little) a sieging Beetle keeps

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
export function createBot(side, { seed = 1, difficulty = 'normal', model = botModel(), policy = null, artillery = true, airDefence = true, heronRhino = true } = {}) {
  const rng = mulberry32(seed);
  const macroRng = mulberry32((seed ^ 0x9e3779b9) >>> 0); // the macro draws: their own stream, so micro draws never shift them
  const planRng = mulberry32((seed ^ 0x51ed270b) >>> 0); // the roads of its strikes: a stream of their own as well
  let savingRhino = false; // issue #180: saving for a Rhino (rhinoWanted), the model's unit buys wait
  let via = null; // the point {x, z} beside the straight road this strike drives through first, or null
  let macroAt = null, lastMacroAt = -Infinity, wsHurtAt = -Infinity; // the next macro tick, the previous one, the last hit on its Workshop
  const toured = new Set(); // scouts sent on their tour (scout)
  let placingAt = null; // match time of a placement ordered and not yet carried out (no second one meanwhile)
  const foe = 1 - side;
  const lynx = new Map(); // Lynx id -> {at: match time of its last hold move, goal} (issue #140)
  const beetle = new Map(); // Beetle id -> {at: match time of its last order, goal}
  const scout = new Map(); // scout id -> {i: watch point (-1: the retreat point), going, sentAt, holdUntil, hp, cool}
  let scoutsSeen = 0, buggyAt = -Infinity; // scouts alive at the previous think; the match time from which a dead one is replaced
  const mem = new Map(); // combat tank id -> {role: 'hold' | 'strike' | 'retreat', goal, kind: goal kind, slot, orderedAt, fails, lastX, lastZ, lastAt}
  let bad = []; // {x, z, until}: goals that failed MAX_FAILS times
  let prev = null; // the enemy as seen at the previous think: [{id, kind, x, z, hp, share}]
  let nextAt = null;
  let geo = null; // per match: site (the muster point), own base
  let decisions = 0; // thinks that decided (the others returned [] at once)
  let striking = false; // the base attack is on
  let begun = false; // it began in this think: nobody is on the way yet
  let lastHq = null; // the own HQ at the previous think, {id, hp}
  let hqAt = 0, hqMissed = 0; // match time from which it tries to place an HQ while it has none; searches in a row that found no place
  const viper = createViperBrain(); // the Viper's hand-written rules (issue #262, bot_viper.js) until #251
  const bat = createJammerBrain(); // the Bat's hand-written rules (issue #264, bot_jammer.js) until #251
  let hqHurtAt = -Infinity, heavySeenAt = -Infinity; // match times of the last hit on its HQ, and of the last enemy Bison in sight (story 05)
  let defendUntil = -Infinity; // match time until which the combat tanks answer a hit on the own HQ
  let everSalvage = false; // a salvage tank of its own has been seen
  let everBuggy = false; // a scout of its own has been seen
  let threatAt = -Infinity; // the last match time an enemy was seen within THREAT_R of its HQ
  let placeAt = -Infinity, upgradeAt = -Infinity; // match times before which no placement / upgrade is tried again
  let wsHadAt = -Infinity; // the last think its Workshop stood (or rose)
  let noSite = null; // the kind the last search found no place for
  let siteAt = -Infinity; // match time before which baseStep looks for no site
  const tried = []; // the places {x, z} it ordered a building on where none has started: not taken again (siteFor)
  const told = new Map(); // enemy building id -> whether it had power when last in sight (bot_raid.js)
  const base = createBase(); // the state of the base rules (bot_base.js, issue #237)
  let reserve = 0; // money the base rules keep back in this think
  let siteless = false; // the last placement try found no site: no saving until one is found
  let lastWsHp = null, wsId = null; // its Workshop's health at the previous think, and which Workshop that was
  let defendAt = null; // the building {x, z} whose hit started the defence
  let leadFrom = null; // match time from which this strike's lighter units wait for the heavy ones (heavyFirst, issue #257)
  let strikeTarget = null; // the strike's goal: the id of the enemy HQ or Workshop, null: the enemy's start point while its HQ is not found
  let lastAction = null, macros = 0; // the macro action of the last tick (ACTIONS), and the macro ticks so far
  const arty = { active: false, deployedAt: -Infinity, idleSince: null, sentAt: -Infinity, fleeUntil: -Infinity, goal: null }; // the Scorpion's plan state (artyStep)
  const lastSeen = new Map(); // enemy tank id -> {id, kind, x, z, hp, share, at}: where it was last in sight (fog of war)
  const kestrel = createKestrelBrain(); // the Kestrel's hand-written rules (issue #263, bot_kestrel.js) until #251
  const incoming = new Map(); // issue #246: seen arcing enemy shell id -> {x, z, at}: where it comes down near the side's things, and when it was seen
  const aa = new Map(); // own Mantis id -> {sentAt, deployedAt}
  let aaUpgradeAt = -Infinity;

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
    const nav = navOf(match, t); // a tank walled in by wrecks plans without them (#147)
    const region = regionAt(nav, t.x, t.z) || regionAt(nav, ...nearXZ(nav, t));
    let q = speedAt(nav, p.x, p.z) > 0 && (!region || regionAt(nav, p.x, p.z) === region) ? { x: p.x, z: p.z } : nearestDrivable(nav, p.x, p.z, within, region);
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
    if (!hqOf(match, side) && !ordered(match, 'hq') && match.time >= hqAt && hasMule(match, side) && match.money[side] >= placeTerms(match, side, 'hq').cost) { // before anything else, from the first step on
      const o = siteFor(match, (skip) => hqSite(match, side, (s) => skip(s) || threatened(match, s)));
      hqMissed = o ? 0 : hqMissed + 1;
      hqAt = match.time + HQ_RETRY * 2 ** Math.min(2, Math.max(0, hqMissed - HQ_BACKOFF + 1));
      if (o) { decisions++; return [{ ...o, why: 'build' }]; }
    }
    if (match.time + 1e-9 < nextAt) return [];
    decisions++;
    nextAt = match.time + THINK_EVERY + rng() * THINK_JITTER;
    orders.length = 0;
    let spent = 0; // what this think's macro order costs (the repair purse leaves it)
    const now = match.time;
    bad = bad.filter((b) => b.until > now);

    const mine = match.tanks.filter((t) => t.side === side && t.hp > 0 && !t.repair && !(t.exit && !t.exit.arrived)); // a unit still driving out takes no order yet; one on its way to the repair door is left alone
    const combat = mine.filter((t) => hasGun(t.kind) && t.kind !== 'buggy' && t.kind !== 'mortar' && t.kind !== 'howitzer' && t.kind !== 'atgm'); // the Beetle and the Heron: beetleStep; the Viper: viperStep
    const guards = kestrel.guards.size ? new Set([...kestrel.guards.values()].map((g) => g.hare)) : null;
    const scouts = mine.filter((t) => t.kind === 'buggy' && !guards?.has(t.id)); // a Hare guarding a Mule (bot_kestrel.js) tours no more
    const buggies = match.tanks.filter((t) => t.side === side && t.hp > 0 && t.kind === 'buggy').length; // all alive, also those driving out or in the repair bay
    if (buggies < scoutsSeen) buggyAt = now + BUGGY_RETRY;
    if (buggies) everBuggy = true;
    scoutsSeen = buggies;
    const salvage = mine.filter((t) => t.kind === 'salvage');
    if (salvage.length) everSalvage = true;
    const seenNow = match.tanks.filter((t) => t.side === foe && t.hp > 0 && !(t.exit && !t.exit.arrived) && seesTank(match, side, t)) // nobody sees (or can target) a unit still inside the bay
      .map((t) => ({ id: t.id, kind: t.kind, x: t.x, z: t.z, hp: t.hp, share: t.hp / RULES[t.kind].hp, speed: t.speed, at: now }));
    // Decisions about the enemy use what was seen a think ago (a reaction delay); a tank that
    // has died or left its vision since is left out (a wreck is on screen at once; an attack needs sight).
    const alive = new Set(seenNow.map((e) => e.id));
    const foes = (prev ?? seenNow).filter((e) => alive.has(e.id));
    prev = seenNow;
    // The memory: the enemies in sight, and the others where last seen, until SEEN_FOR, their wreck
    // (public, it keeps the tank's id) or a sight of them back in their bay.
    kestrelSaw(kestrel, seenNow); // the enemy Mules it has seen (issue #263)
    for (const e of seenNow) { lastSeen.set(e.id, e); if (e.kind === 'heavy') heavySeenAt = now; } // a Bison
    viperSaw(viper, seenNow); // the Bisons it has seen: two make it buy Vipers (issue #262)
    jammerSaw(bat, seenNow); // an enemy Mantis it has seen makes it buy a Bat (issue #264)
    for (const [id, e] of lastSeen) if (now - e.at > SEEN_FOR) lastSeen.delete(id);
    for (const w of match.wrecks) if (wreckKnown(w, side)) lastSeen.delete(w.id); // an unseen wreck tells nothing (#286)
    for (const t of match.tanks) if (t.side === foe && t.exit && !t.exit.arrived && seesTank(match, side, t)) lastSeen.delete(t.id);
    const known = [...lastSeen.values()];
    const home = ownHq(match), foeHq = enemyHq(match);
    if (seenNow.some((e) => distTo(e, home) <= THREAT_R)) threatAt = now;
    const ws = (match.structures).find((k) => k.side === side && k.kind === 'workshop' && !k.ruin) ?? null; // finished or rising
    if (ws) wsHadAt = now; // a Workshop stands (or rises): a later loss starts the capped hold
    const foeGuns = known.filter((e) => hasGun(e.kind) && e.kind !== 'buggy' && e.kind !== 'mortar' && e.kind !== 'howitzer' && e.kind !== 'atgm').length; // as `combat`: no scouts, no Beetles, no Herons, no Vipers
    for (const id of [...mem.keys()]) if (!combat.some((t) => t.id === id)) mem.delete(id);
    for (const t of combat) if (!mem.has(t.id)) mem.set(t.id, fresh('hold', mem.size));
    // Hits on its HQ or Workshop since the last think (facts for the policy; defend_base answers them).
    if (lastHq && home.id === lastHq.id && home.hp < lastHq.hp) { defendAt = home; hqHurtAt = now; }
    lastHq = { id: home.id, hp: home.hp };
    if (ws && ws.id === wsId && lastWsHp !== null && ws.hp < lastWsHp) { defendAt = ws; wsHurtAt = now; }
    wsId = ws?.id ?? null; lastWsHp = ws?.hp ?? null;
    if (now < defendUntil && Math.max(hqHurtAt, wsHurtAt) === now) defendUntil = now + DEFEND_FOR; // a defence goes on while the base is being hit
    const manual = salvage.filter((t) => !t.auto).map((t) => t.id);
    if (manual.length) orders.push({ type: 'auto', ids: manual, on: true, why: 'auto' });

    for (const t of scouts) { if (orders.length >= MAX_ORDERS) break; if (toured.has(t.id)) scoutStep(match, t, seenNow, now); }
    beetleStep(match, mine, seenNow, now, true); // issue #139: the flight first (urgent), the holds last (beetleStep below)
    beetleStep(match, mine, seenNow, now, true, HERON); // issue #179: the Heron the same way, with its own numbers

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

    const built = baseStep(match, known, now) ?? viperBuy(viper, match, side, match.money[side] - owed(match) - reserve) ?? kestrelBuy(kestrel, match, side, match.money[side] - owed(match) - reserve) ?? jammerBuy(bat, match, side, match.money[side] - owed(match) - reserve); // (issue #262: a Viper when nothing of the base is due) // (issue #263: a Kestrel when nothing of the base is due; issue #264: then a Bat)
    if (built) { orders.unshift(built); spent = built.type === 'place' ? RULES.structure[built.kind].cost : built.type === 'buy' ? RULES.cost[built.kind] : built.type === 'upgradeMule' ? RULES.structure.repairBay.upgradeCost : 0; }
    spent += aaStep(match, { mine, combat, fighting, seenNow, home, ws, used, now, spent }); // issue #246: the Mantis
    kestrelStep(kestrel, match, { side, geo, mine, fighting, seenNow, used, usable, orders, max: MAX_ORDERS }); // issue #263: the Kestrel's place and drones, Hares beside the Mules

    // The macro tick (story 12): after the retreat step, so `fighting` counts only the tanks that still fight.
    if (now + 1e-9 >= macroAt) {
      const ready = artillery ? readyScorpions(match, mine, seenNow, fighting) : [];
      const f = macroFacts(match, { ws, combat, fighting, scouts, known, foes, foeGuns, home, foeHq, now, ready });
      f.owed += Math.max(spent, reserve); // what the base rules order in this think or save for is not there to spend
      const mask = maskOf(f);
      const fit = fighting.filter((t) => !mem.get(t.id).lastStand).length, strong = fit >= forceAt(now); // a last stand holds at home
      if (!policy && !strong) mask[ACTION.attack_enemy] = false;
      const obs = observe(f, mask);
      let a = policy ? policy({ obs, mask, facts: f }) : model ? sample(runOnnx(model, obs), mask, RULES.bot[difficulty] ?? RULES.bot.normal, macroRng) : fallbackPolicy(mask);
      if (!mask[a]) a = ACTION.wait;
      if (!policy && strong && mask[ACTION.attack_enemy]) a = ACTION.attack_enemy;
      else if (!policy && a === ACTION.wait && f.money - f.owed >= SPARE) a = spareBuy(f, mask) ?? a;
      const postures = [ACTION.attack_enemy, ACTION.defend_base, ACTION.scout];
      if (!policy && now < OPENING_FOR && !postures.includes(a) && f.combat + f.pending < OPENING) {
        if (canMake(f, 'light') && allows(f.loadout, 'light')) a = mask[ACTION.buy_light] ? ACTION.buy_light : ACTION.wait;
        else if (f.loadout && !allows(f.loadout, 'light')) { const o = openingBuy(f); if (o !== null) a = mask[o] ? o : ACTION.wait; } // issue #271: no Jackal in the loadout
      }
      savingRhino = !policy && heronRhino && rhinoWanted(match, f, combat, now);
      if (savingRhino && BUY_ACTIONS.has(a)) a = ACTION.wait; // issue #180: save for the Rhino
      lastMacroAt = now; macroAt = Math.max(macroAt + MACRO_EVERY, now); macros++;
      const rule = !policy && heronRhino && !postures.includes(a) ? ruleBuy(match, f, combat, now) : null; // issue #179, #180: the Heron and the Rhino by rule
      lastAction = rule ? `buy_${rule}` : ACTIONS[a];
      const o = rule ? { type: 'buy', kind: rule, why: 'buy-rule' } : act(match, ACTIONS[a], now, scouts, foeHq, ready, ws);
      if (o) orders.unshift(o); // first, as a player's buy comes before his moves
      spent += o?.type === 'buy' ? RULES.cost[o.kind] : o?.type === 'place' ? RULES.structure[o.kind].cost : o?.type === 'upgrade' ? upgradeCostAt(ws?.level ?? 1) : 0;
    }
    if (artillery) { artyGuard(match, { mine, seenNow, fighting, used, now }); artyStep(match, { mine, seenNow, fighting, now }); }
    heronHunt(match, { mine, seenNow, used }); // issue #179: fast units go for an enemy Heron that showed itself // story 01: the Scorpion's safety, the hunt for the enemy's, and its place at the front (issue #231)
    // Repair: a tank that pulled back or holds near home, below REPAIR_BELOW of its hp, with no enemy near (as last seen), goes through the repair door (when it can pay).
    const unsafe = (t) => known.some((e) => Math.hypot(e.x - t.x, e.z - t.z) <= (RULES[t.kind].range || RULES.light.range) + REPAIR_SAFE);
    const bayWorks = baysOf(match, side).some((s) => s.powered); // issue #242: only a repair bay with power mends
    const hurt = combat.filter((t) => (mem.get(t.id).role === 'retreat' || mem.get(t.id).role === 'hold' && distTo(t, home) < REPAIR_NEAR) && !used.has(t.id) && bayWorks && t.hp < REPAIR_BELOW * RULES[t.kind].hp && !(repairRetryAt.get(t.id) > now) && !unsafe(t));
    if (hurt.length) {
      let purse = match.money[side] - REPAIR_RESERVE - owed(match) - Math.max(spent, reserve); // each repair ordered takes its share, so the bay never waits for money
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
      const rhino = (e) => (e.kind === 'breaker' ? 0 : 1); // issue #180: an enemy Rhino in range first
      candidates.sort((a, b) => rhino(a) - rhino(b) || hidden.get(a.id) - hidden.get(b.id) || a.share - b.share || a.id - b.id);
      const pick = candidates.length > 1 && rng() < FOCUS_SLOPPY ? candidates[1 + Math.floor(rng() * (candidates.length - 1))] : candidates[0];
      const ids = fighting.filter((t) => !used.has(t.id) && t.target !== pick.id && inRange(t, pick)
        && !(mem.get(t.id).role === 'hold' && t.path && distTo(t, geo.site) > geo.site.r)) // a holder on its way keeps going
        .map((t) => t.id);
      if (ids.length) {
        orders.push({ type: 'attack', ids, target: pick.id, why: 'focus' });
        for (const id of ids) used.add(id);
      }
    }

    // 2b. The Lynx against a seen Badger (issue #140): it holds outside the Badger's reach and fires from there.
    if (now >= defendUntil) lynxHold(match, fighting, used, now);
    viperStep(viper, match, { geo, mine, seenNow, used, usable, orders, max: MAX_ORDERS }); // 2c. the Vipers to their ambush, the Hares after an enemy one (issue #262)
    jammerStep(bat, match, { side, geo, mine, seenNow, used, usable, orders, max: MAX_ORDERS }); // 2d. the Bat behind its attack, two units at an enemy ring (issue #264)

    // 3. Strike or muster: who goes for the enemy HQ.
    const goalUp = (id) => (id === null ? foeHq.hp > 0 && foeHq.id === null : !!liveStructure(match, id));
    const strikers = fighting.filter((t) => mem.get(t.id).role === 'strike').length;
    striking = striking && (foeHq.hp > 0 || !!lastBuilding(match, foeHq)) && fighting.length >= 2 && (begun || strikers >= STRIKE_LEFT); // started by attack_enemy, on while enough of those that went fight
    begun = false;
    if (!striking) leadFrom = null;
    if (!striking || !goalUp(strikeTarget)) strikeTarget = foeHq.hp > 0 || !striking ? foeHq.id : lastBuilding(match, foeHq).id; // story 11: the HQ down, its Workshop next
    lookAtPower(match, side, told);
    const plant = striking ? plantGoal(match, side, told) : null;
    if (plant) strikeTarget = plant.id; // what feeds its base first (issue #237)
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
      cutCables(match, fighting, used);
      const ids = [], beside = []; // those that go for the goal, and those that take the road beside the middle first
      for (const t of fighting) {
        if (used.has(t.id) || mem.get(t.id).role !== 'strike') continue;
        const cur = t.target, m = mem.get(t.id);
        if (via && m.past !== via) { // first along its road round the middle
          if (distTo(t, via) <= VIA_AT || distTo(t, foeHq) < distTo(via, foeHq) || m.viaAt && m.viaOf === via && now - m.viaAt > VIA_FOR) m.past = via;
          else if (m.viaOf === via && (t.path || now - m.viaAt < 3)) continue;
          else { beside.push(t.id); if (m.viaOf !== via) { m.viaOf = via; m.viaAt = now; } continue; }
        }
        if (strikeTarget === null && (mem.get(t.id).kind === 'strike' && t.path || distTo(t, foeHq) <= SEARCH_R)) continue; // on its way to where the HQ should be, or there
        const engaged = cur !== null && cur !== strikeTarget && foes.some((e) => e.id === cur && inRange(t, e));
        if ((strikeTarget !== null && cur === strikeTarget) || engaged) continue;
        ids.push(t.id);
      }
      if (beside.length) {
        const p = usable(match, match.tanks.find((t) => t.id === beside[0]), via, SEARCH_R);
        if (p) { orders.push({ type: 'move', ids: beside, x: round(p.x), z: round(p.z), why: 'flank', kind: 'strike' }); for (const id of beside) used.add(id); }
        else via = null;
      }
      rhinoBehind(match, ids, fighting, used);
      if (ids.length) heavyFirst(match, ids, fighting, now);
      if (ids.length) {
        const p = strikeTarget === null ? usable(match, match.tanks.find((t) => t.id === ids[0]), foeHq, SEARCH_R) ?? usable(match, match.tanks.find((t) => t.id === ids[0]), jitter(foeHq, SEARCH_R), SEARCH_R) : null; // not found yet: to where it should be, or near there when that was refused
        if (strikeTarget !== null) orders.push({ type: 'attack', ids, target: strikeTarget, why: 'strike' });
        else if (p) orders.push({ type: 'move', ids, x: round(p.x), z: round(p.z), why: 'strike', kind: 'strike' });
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
    beetleStep(match, mine, seenNow, now, false); // issue #139: escort, siege or hold, only with orders to spare (never before a fight's)
    beetleStep(match, mine, seenNow, now, false, HERON); // issue #179
    return orders.splice(0, MAX_ORDERS);
  }

  /**
   * A field of wrecks before the strike's goal (issue #257): takes out of `ids` the units that can push fewer of those wrecks than the strongest
   * strikers can, until the first of these will be at the wrecks before them, or LEAD_WAIT s are over.
   */
  function heavyFirst(match, ids, fighting, now) {
    if (leadFrom !== null && now - leadFrom >= LEAD_WAIT) return;
    const goal = liveStructure(match, strikeTarget) ?? enemyHq(match), strikers = fighting.filter((t) => mem.get(t.id).role === 'strike');
    const far = strikers.reduce((a, t) => (distTo(t, goal) > distTo(a, goal) ? t : a)), len = distTo(far, goal) || 1;
    const ux = (goal.x - far.x) / len, uz = (goal.z - far.z) / len;
    const field = match.wrecks.filter((w) => wreckKnown(w, side)).filter((w) => {
      const dx = w.x - far.x, dz = w.z - far.z, along = dx * ux + dz * uz;
      return along > Math.max(0, len - FIELD_DEEP) && along < len && Math.abs(dz * ux - dx * uz) <= FIELD_WIDE;
    });
    if (field.length < FIELD_WRECKS) return;
    const moves = (t) => field.reduce((n, w) => n + (pushOf(t.kind) >= weightOf(w.kind) ? 1 : 0), 0);
    const most = Math.max(...strikers.map(moves)), edge = Math.max(...field.map((w) => distTo(w, goal)));
    const eta = (t) => Math.max(0, distTo(t, goal) - edge) / topSpeedOf(t.kind);
    const lead = Math.min(...strikers.filter((t) => moves(t) === most).map(eta));
    const go = ids.filter((id) => { const t = strikers.find((k) => k.id === id); return moves(t) === most || eta(t) > lead; });
    if (go.length === ids.length) return;
    leadFrom ??= now;
    ids.splice(0, ids.length, ...go);
  }

  /**
   * The Mantis rules (see the header): the pressure of arcing shells, the buy (and the Workshop upgrade it needs), each own Mantis's spot and deploy, and the
   * hunt for a seen enemy Mantis. Returns the money its buy or upgrade order costs. No rng: the other rules' draws stay as they were.
   */
  function aaStep(match, { mine, fighting, seenNow, home, ws, used, now, spent }) {
    const own = match.tanks.filter((t) => t.side === side && t.hp > 0);
    for (const s of match.shells) {
      if (s.side !== foe || !(s.arc > 0) || s.aa || incoming.has(s.id) || !shellVisibleTo(match, side, s)) continue;
      if (distTo(s.to, home) <= AA_NEAR || own.some((t) => distTo(s.to, t) <= AA_NEAR)) incoming.set(s.id, { x: s.to.x, z: s.to.z, at: now });
    }
    for (const [id, p] of incoming) if (now - p.at > AA_WINDOW) incoming.delete(id);
    let cost = 0;
    const pressure = incoming.size, want = pressure >= 2 * AA_PRESSURE ? 2 : pressure >= AA_PRESSURE ? 1 : 0;
    const have = ownedCount(match, side, 'airdefence'), free = match.money[side] - owed(match) - Math.max(spent, reserve);
    if (artillery && airDefence && allows(match.loadouts?.[side] ?? null, 'airdefence') && want > have && orders.length < MAX_ORDERS && ws && ws.built >= 1) { // `artillery: false` leaves level 2 out (see the header)
      if (workshopLevel(match, side) >= KINDS.airdefence.needLevel) {
        if (free >= RULES.cost.airdefence && have < KINDS.airdefence.max) { orders.unshift({ type: 'buy', kind: 'airdefence', why: 'aa' }); cost = RULES.cost.airdefence; }
      } else if (!(ws.upgrade > 0) && now - aaUpgradeAt >= UPGRADE_RETRY && free >= upgradeCostAt(ws.level)) { aaUpgradeAt = now; orders.unshift({ type: 'upgrade', why: 'aa' }); cost = upgradeCostAt(ws.level); }
    }
    // Each own Mantis: to the spot, deployed there.
    let sx = 0, sz = 0, n = 0;
    for (const p of incoming.values()) if (now - p.at <= AA_RECENT) { sx += p.x; sz += p.z; n++; }
    let spot = n ? { x: sx / n, z: sz / n } : { x: home.x + geo.ux * 15, z: home.z + geo.uz * 15 };
    const far = distTo(spot, home);
    if (far > AA_REACH) spot = { x: home.x + (spot.x - home.x) * AA_REACH / far, z: home.z + (spot.z - home.z) * AA_REACH / far };
    const lastShell = Math.max(-Infinity, ...[...incoming.values()].map((p) => p.at));
    for (const id of [...aa.keys()]) if (!mine.some((t) => t.id === id)) aa.delete(id);
    for (const t of mine) {
      if (t.kind !== 'airdefence' || orders.length >= MAX_ORDERS) continue;
      const m = aa.get(t.id) ?? { sentAt: -Infinity, deployedAt: -Infinity };
      aa.set(t.id, m);
      if (seenNow.some((e) => hasGun(e.kind) && distTo(e, t) <= ARTY_FLEE)) { // an enemy gun close by: home
        if (!t.path && now - m.sentAt >= AA_RESEND && distTo(t, home) > 25) { m.sentAt = now; orders.push({ type: 'move', ids: [t.id], x: round(home.x + geo.ux * 10), z: round(home.z + geo.uz * 10), why: 'aa-flee', kind: 'aa' }); }
        continue;
      }
      if (t.path || (t.deploy !== 0 && t.deploy !== 2)) continue; // on its way, or unfolding / folding
      if (t.deploy === 0) {
        if (t.wantDeploy) continue;
        if (distTo(t, spot) <= AA_AT) { m.deployedAt = now; orders.push({ type: 'deploy', ids: [t.id], on: true, why: 'aa' }); }
        else if (now - m.sentAt >= AA_RESEND) { m.sentAt = now; orders.push({ type: 'move', ids: [t.id], x: round(spot.x), z: round(spot.z), why: 'aa-spot', kind: 'aa' }); }
      } else if (distTo(t, spot) > AA_MOVE && now - lastShell >= AA_QUIET && now - m.deployedAt >= AA_SETTLE && now - m.sentAt >= AA_RESEND) {
        m.sentAt = now; orders.push({ type: 'move', ids: [t.id], x: round(spot.x), z: round(spot.z), why: 'aa-spot', kind: 'aa' }); // the route folds it first
      }
    }
    // The hunt for a seen enemy Mantis while the side has shells for it to stop.
    if (own.some((t) => t.kind === 'artillery' || t.kind === 'mortar')) {
      for (const e of seenNow) {
        if (e.kind !== 'airdefence' || orders.length >= MAX_ORDERS) continue;
        const ids = fighting.filter((t) => (t.kind === 'buggy' || t.kind === 'light' || t.kind === 'lynx') && !used.has(t.id) && t.target !== e.id && distTo(t, e) <= ARTY_HUNT_R)
          .sort((a, b) => distTo(a, e) - distTo(b, e) || a.id - b.id).slice(0, AA_HUNT).map((t) => t.id);
        if (ids.length) { for (const id of ids) used.add(id); orders.push({ type: 'attack', ids, target: e.id, why: 'aa-hunt' }); }
      }
    }
    return cost;
  }

  /** Whether the side has ordered a building of `kind` that has not started. */
  const ordered = (match, kind) => plannedOf(match, side).some((j) => j.kind === kind);

  /** The base rules (bot_base.js) in this think: one order, or null. */
  function baseStep(match, known, now) {
    const r = baseRules(match, side, { now, known, state: base, placing: placing(now), calm: now - threatAt > THREAT_FOR, hurtAt: lastHit({ hqHurtAt, wsHurtAt }), canTry: now >= siteAt, siteless: (kind) => noSite === kind, site: (kind) => {
      const far = (s) => kind === 'plant' && !match.structures.some((b) => b.side === side && !b.ruin && gapOf(b, footprint(match.level, kind, s.x, s.z)) <= PLANT_NEAR); // near enough to be joined by itself
      return siteFor(match, (skip) => pickSite(match, side, kind, STRUCTURES[kind].group === 'turret' ? 'front' : 'behind', (s) => skip(s) || far(s) || danger(known, s, now)));
    } });
    reserve = r.reserve;
    if (r.tried) {
      siteAt = now + (r.order ? PLACE_RETRY : SITE_RETRY);
      noSite = r.order ? null : r.tried;
      if (r.tried === 'workshop') siteless = !r.order;
      if (r.order) placingAt = now;
    }
    return r.order;
  }

  /** Whether an enemy gun it remembers stands near `p`: no place for a building now. */
  const threatened = (match, p) => danger([...lastSeen.values()], p, match.time);

  /** The power to spare for one more building (a Plant that rises or is ordered counts). */
  const spareOf = (match) => powerFor(match, side, 'plant', ownHq(match)).spare;

  /**
   * The place `find(skip)` gives, not one where an earlier job ended without a building: what stopped it there may be something this side
   * cannot see (structures.js startStructure), so canPlace would offer the place for ever. With nothing else left it starts over.
   */
  function siteFor(match, find) {
    const on = (p) => (s) => Math.hypot(s.x - p.x, s.z - p.z) < SAME_PLACE;
    for (let i = tried.length - 1; i >= 0; i--) if (match.structures.some((s) => s.side === side && on(tried[i])(s))) tried.splice(i, 1);
    const o = find((s) => tried.some(on(s)));
    if (o || !tried.length) return o;
    tried.length = 0;
    return find(() => false);
  }

  /** Whether a placement was ordered and not yet carried out: an unsent order is dropped at the next think (createBotDriver). */
  const placing = (now) => placingAt !== null && now - placingAt < PLACE_DROPPED;

  /** The Scorpion rules the model has no action for (see the header): its flight from enemy guns and the hunt for the enemy's Scorpion. */
  function artyGuard(match, { mine, seenNow, fighting, used, now }) {
    for (const t of mine) {
      if (t.kind !== 'artillery' || orders.length >= MAX_ORDERS || t.path || !artyThreat(t, seenNow)) continue; // on its way already, or safe
      // An enemy gun unit close by sends it home (it folds and drives).
      const q = usable(match, t, jitter(retreatPoint(), 3), 14);
      if (q && distTo(q, t) > ARTY_FLEE / 2) { orders.push({ type: 'move', ids: [t.id], x: round(q.x), z: round(q.z), why: 'arty-flee', kind: 'arty' }); arty.fleeUntil = now + ARTY_FLED; }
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
  }

  /** An enemy gun unit (or Scorpion) seen within ARTY_FLEE m of Scorpion `t`. */
  const artyThreat = (t, seenNow) => seenNow.some((e) => (hasGun(e.kind) || e.kind === 'artillery') && distTo(e, t) <= ARTY_FLEE);

  /** The own Scorpions fire_volley would put to work now (see the header): packed, not about to unfold, with a spot to go to, each with its plan. */
  function readyScorpions(match, mine, seenNow, fighting) {
    const out = [];
    if (arty.active) return out; // fire_volley is already in use: artyStep drives it, the mask offers nothing more
    for (const t of mine) {
      if (t.kind !== 'artillery' || t.deploy !== 0 || t.wantDeploy || t.volley || t.path || match.time < arty.fleeUntil || artyThreat(t, seenNow)) continue;
      const plan = artyPlan(match, t, seenNow, fighting);
      if (plan) out.push({ t, ...plan });
    }
    return out;
  }

  /** The enemy units in sight (with their speed) and the buildings its side sees now, for the Scorpion's score. */
  function artyFoes(match, seenNow) {
    const out = seenNow.slice();
    for (const k of match.structures) if (k.side === foe && k.hp > 0 && !k.ruin && k.seen[side] && visibleTo(match, side, k.x, k.z)) out.push(k);
    return out;
  }

  /**
   * Where Scorpion `t` should stand (see the header): {spot (drivable), target, group} or null with nothing to support. The target is
   * the seen enemy point with the highest artillery.js score from the spot's distance (the Scorpion's own value of a group), else the enemy
   * nearest the foremost fighting unit, else (nothing in sight) ARTY_AHEAD m ahead of that unit.
   */
  function artyPlan(match, t, seenNow, fighting) {
    const { own, ux, uz } = geo, prog = (p) => (p.x - own.x) * ux + (p.z - own.z) * uz;
    let front = null; // the foremost fighting unit
    for (const k of fighting) if (!front || prog(k) > prog(front)) front = k;
    const foes = artyFoes(match, seenNow);
    let target = null, group = false, best = 0;
    for (const p of foes) {
      const d = Math.hypot(own.x - p.x, own.z - p.z) || 1, from = { x: p.x + (own.x - p.x) / d * ARTY_STANDOFF, z: p.z + (own.z - p.z) / d * ARTY_STANDOFF };
      const score = aimScorer('artillery', from, foes)(p);
      if (score > best || (score === best && score > 0 && target && distTo(p, t) < distTo(target, t))) { best = score; target = p; }
    }
    if (target) group = seenNow.filter((o) => distTo(o, target) <= ARTY_GROUP_R).length >= ARTY_GROUP;
    else if (seenNow.length && front) target = seenNow.reduce((a, o) => (!a || distTo(o, front) < distTo(a, front) ? o : a), null); // all fast drivers: the nearest to the front
    else if (front) target = { x: front.x + ux * ARTY_AHEAD, z: front.z + uz * ARTY_AHEAD };
    if (!target) return null;
    // On its own side of the target, on the way home, never ahead of the own front.
    const d = Math.hypot(own.x - target.x, own.z - target.z) || 1;
    let sx = target.x + (own.x - target.x) / d * ARTY_STANDOFF, sz = target.z + (own.z - target.z) / d * ARTY_STANDOFF;
    const limit = front ? prog(front) - ARTY_BEHIND : prog(geo.site);
    const over = prog({ x: sx, z: sz }) - limit;
    if (over > 0) { sx -= ux * over; sz -= uz * over; }
    const spot = usable(match, t, { x: sx, z: sz }, 14);
    return spot ? { spot, target, group } : null;
  }

  /** The Scorpion once fire_volley chose it (see the header): to its spot, deployed there, along when the fight moved on. */
  function artyStep(match, { mine, seenNow, fighting, now }) {
    if (!arty.active) return;
    const t = mine.find((k) => k.kind === 'artillery');
    if (!t) { arty.active = false; return; } // lost: the model buys and sends the next one
    if (t.path || orders.length >= MAX_ORDERS || now < arty.fleeUntil || (t.deploy !== 0 && t.deploy !== 2)) return; // on its way, fleeing, or unfolding / folding
    const plan = artyPlan(match, t, seenNow, fighting);
    if (t.deploy === 0) {
      if (t.wantDeploy || !plan) return;
      const inRange = !!bestAim(match, 'artillery', t, artyFoes(match, seenNow));
      if (inRange || distTo(t, plan.spot) <= ARTY_AT || (arty.goal && distTo(t, arty.goal) <= ARTY_AT)) { orders.push({ type: 'deploy', ids: [t.id], on: true, why: 'volley' }); arty.deployedAt = now; arty.idleSince = null; arty.goal = null; }
      else if (now - arty.sentAt >= ARTY_RESEND) { arty.sentAt = now; arty.goal = plan.spot; orders.push({ type: 'move', ids: [t.id], x: round(plan.spot.x), z: round(plan.spot.z), why: 'arty-spot', kind: 'arty' }); }
      return;
    }
    const pick = t.autoPick;
    if (!pick || pick.id !== null || pick.wait !== 'none') { arty.idleSince = null; return; } // a target, or fast ones that may stop: it stays
    arty.idleSince ??= now;
    if (now - arty.idleSince >= ARTY_IDLE && now - arty.deployedAt >= ARTY_SETTLE && plan && distTo(t, plan.spot) > ARTY_MOVE && now - arty.sentAt >= ARTY_RESEND) {
      arty.sentAt = now; arty.idleSince = null; arty.goal = plan.spot;
      orders.push({ type: 'move', ids: [t.id], x: round(plan.spot.x), z: round(plan.spot.z), why: 'arty-spot', kind: 'arty' }); // the route folds it first
    }
  }

  /** The enemy's seen, standing vital structure nearest the muster (story 11: what is left to destroy once its HQ fell), or null. */
  function lastBuilding(match, foeHq) {
    let best = null, bd = Infinity;
    for (const k of match.structures) {
      if (k.side !== foe || k.ruin || !k.seen[side] || !STRUCTURES[k.kind]?.vital) continue;
      const d = distTo(k, geo.site);
      if (d < bd) { best = k; bd = d; }
    }
    return best;
  }

  /** The own HQ, rising or finished; without one its start point with no health. */
  const ownHq = (match) => hqOf(match, side) ?? { id: null, hp: 0, x: geo.own.x, z: geo.own.z };

  /**
   * The enemy's HQ as this side knows it: the seen one; no health once the last one it knew of is a ruin; else (never seen) the place it
   * most likely stands, the enemy's start point, with full health and no id.
   */
  function enemyHq(match) {
    let known = null;
    for (const k of match.structures) if (k.side === foe && k.kind === 'hq' && k.seen[side]) known = k;
    return known ?? { id: null, hp: RULES.structure.hq.hp, x: geo.enemy.x, z: geo.enemy.z };
  }

  /** The strike's goal (see the header): the enemy Workshop STRIKE_WORKSHOP_SHARE of the time when it was seen and lies on the way, else the HQ (once it fell: lastBuilding). */
  function pickStrikeTarget(match, foeHq) {
    if (foeHq.hp <= 0) return lastBuilding(match, foeHq).id;
    const w = (match.structures).find((k) => k.side === foe && k.kind === 'workshop' && !k.ruin && k.seen[side]);
    if (!w || segDist(w, geo.site, foeHq) > WS_ON_PATH) return foeHq.id;
    return rng() < STRIKE_WORKSHOP_SHARE ? w.id : foeHq.id;
  }

  /** The strikers near an enemy turret that reaches further than they do cut the one cable it hangs on, when they see it (bot_raid.js weakCable). */
  function cutCables(match, fighting, used) {
    for (const k of match.structures) {
      if (k.side !== foe || k.ruin || k.built < 1 || !k.seen[side] || STRUCTURES[k.kind].group !== 'turret' || !told.get(k.id)) continue;
      const near = fighting.filter((t) => !used.has(t.id) && mem.get(t.id).role === 'strike' && t.kind !== 'lynx' && hqGap(k, t.x, t.z) <= RULES.structure[k.kind].range);
      const piece = near.length ? weakCable(match, side, k) : null;
      if (!piece) continue;
      const ids = near.filter((t) => t.target !== piece.id).map((t) => t.id);
      for (const t of near) used.add(t.id);
      if (ids.length && orders.length < MAX_ORDERS) orders.push({ type: 'attack', ids, target: piece.id, why: 'cable' });
    }
  }

  /** The point this strike drives through first: to the left or the right of the straight road, or null for the straight one. */
  function pickVia(match) {
    const k = planRng(), { own, enemy, nx, nz } = geo;
    if (k >= FLANK_SHARE) return null;
    const off = Math.hypot(enemy.x - own.x, enemy.z - own.z) * FLANK_OFF * (k < FLANK_SHARE / 2 ? 1 : -1);
    return { x: (own.x + enemy.x) / 2 + nx * off, z: (own.z + enemy.z) / 2 + nz * off };
  }

  /** The facts of this macro tick (bot_brain.js turns them into the observation and the mask): only what a player sees. */
  function macroFacts(match, { ws, combat, fighting, scouts, known, foes, foeGuns, home, foeHq, now, ready }) {
    const own = {}, foeKinds = {};
    for (const t of match.tanks) if (t.side === side && t.hp > 0) own[t.kind] = (own[t.kind] ?? 0) + 1; // also those in a door
    for (const e of known) foeKinds[e.kind] = (foeKinds[e.kind] ?? 0) + 1;
    let hp = 0, foeHp = 0, turrets = 0, foeBuildingsSeen = 0, foeWsSeen = false, foeBadgerSeen = false;
    for (const t of combat) hp += t.hp;
    for (const e of known) if (e.kind !== 'buggy' && e.kind !== 'mortar' && e.kind !== 'howitzer' && e.kind !== 'atgm') foeHp += e.hp; // scouts are no fighting force; Beetles as `combat`
    for (const k of match.structures) {
      if (k.ruin) continue;
      if (k.side === side && STRUCTURES[k.kind]?.group === 'turret') turrets++;
      if (k.side === foe && k.seen[side]) { foeBuildingsSeen++; if (k.kind === 'workshop') foeWsSeen = true; if (k.kind === 'gunTurret') foeBadgerSeen = true; }
    }
    const near = (e) => distTo(e, home) <= HQ_DEFEND_R || (ws && distTo(e, ws) <= HQ_DEFEND_R);
    return {
      now, money: match.money?.[side] ?? 0, owed: owed(match), hqHp: home.built >= 1 ? home.hp / RULES.structure.hq.hp : 0, foeHqHp: foeHq.hp / RULES.structure.hq.hp,
      own, foe: foeKinds, pending: pendingCount(match, side), live: liveCount(match, side),
      combat: combat.length, fighting: fighting.length, hp, foeHp, foeGuns,
      ws: ws ? { built: ws.built, level: ws.level, upgrade: ws.upgrade } : null, wsLevel: workshopLevel(match, side), wsHadAt, siteless, turrets,
      foeWsSeen, foeBuildingsSeen, foeBadgerSeen, threatAt, raiderNear: foes.some(near), hqHurtAt, wsHurtAt, lastMacroAt, defendUntil, striking,
      strikeable: foeHq.hp > 0 || !!lastBuilding(match, foeHq), heavySeenAt, everSalvage, wrecks: match.wrecks.filter((w) => salvageable(w) && wreckKnown(w, side)).length,
      buggyAt, idleScouts: scouts.filter((t) => !toured.has(t.id)).length, placeAt, upgradeAt,
      placing: placing(now) || plannedOf(match, side).length > 0 || spareOf(match) < RULES.power.use, // one building ordered at a time, and none without power for it
      tankWorks: !!finishedOf(match, side, 'tankWorks'),
      needsLevel2: Object.values(BUY_KIND).some((k) => KINDS[k].needLevel >= 2 && (artillery || k !== 'artillery')), // the upgrade unlocks something the model buys (story 01: the Scorpion)
      noArtillery: !artillery, artyReady: ready.length, artyGroup: ready.some((r) => r.group),
      upgradedMule: match.tanks.some((t) => t.side === side && t.hp > 0 && t.kind === 'salvage' && t.upgraded), // issue #242: only an upgraded Mule builds a turret (the mask)
      mortars: ownedCount(match, side, 'mortar'), // issue #139: own Beetles live or queued (own_mortar)
      lynxes: ownedCount(match, side, 'lynx'), // issue #140: own Lynxes live or queued (own_lynx)
      loadout: match.loadouts?.[side] ?? null, // issue #271: the units it may buy (createMatch `loadouts`; null: every unit); bot_brain.js maskOf keeps to it
    };
  }

  /**
   * What idle money buys: a Lynx, after BISON_EVERY of them a Bison (it waits for its price), without a Tank Works a Jackal; null: nothing now.
   * Issue #271: with a loadout the Bison only when it is in it; with neither a Lynx nor a Jackal to buy, the first unit of the loadout it can buy
   * now (the scout last), else the Workshop's level 2 when the loadout has a unit made there.
   */
  function spareBuy(f, mask) {
    if (canMake(f, 'heavy') && allows(f.loadout, 'heavy') && (f.own.heavy ?? 0) * BISON_EVERY < f.lynxes) return mask[ACTION.buy_heavy] ? ACTION.buy_heavy : null;
    const pick = [ACTION.buy_lynx, ACTION.buy_light].find((k) => mask[k]);
    if (pick !== undefined || !f.loadout) return pick ?? null;
    const buys = [...f.loadout].sort((a, b) => (a === 'buggy') - (b === 'buggy')).map((k) => BUY_OF[k]).filter((k) => k !== undefined && mask[k]);
    if (buys.length) return buys[0];
    return mask[ACTION.upgrade_workshop] && f.ws?.level === 1 ? ACTION.upgrade_workshop : null;
  }

  /** Issue #271: the opening's unit for a loadout without the Jackal: the cheapest fighting unit of it (not the scout) a finished building makes now; its buy action, or null. */
  function openingBuy(f) {
    let best = null;
    for (const k of f.loadout) if (k !== 'buggy' && BUY_OF[k] !== undefined && canMake(f, k) && !(k === 'artillery' && f.noArtillery) && (best === null || RULES.cost[k] < RULES.cost[best])) best = k;
    return best === null ? null : BUY_OF[best];
  }

  /** Carries out macro action `a` (ACTIONS): returns its order, or null (a posture or a scout send needs none; no site found). */
  function act(match, a, now, scouts, foeHq, ready, ws) {
    if (BUY_KIND[a]) return { type: 'buy', kind: BUY_KIND[a], why: 'buy' };
    if (a === 'fire_volley') { arty.active = true; return null; } // "use the Scorpion": from now on artyStep places it (ARTY_MAX: one)
    if (a === 'place_workshop' || TURRET_OF[a]) {
      placeAt = now + PLACE_RETRY;
      const o = siteFor(match, (skip) => pickSite(match, side, TURRET_OF[a] ?? 'workshop', TURRET_OF[a] ? 'front' : 'behind', skip)); // the Workshop away from the enemy, turrets towards it
      if (a === 'place_workshop') siteless = !o;
      if (o) placingAt = now; // ordered, not yet carried out (report clears it)
      return o ? { ...o, why: 'build' } : null;
    }
    if (a === 'upgrade_workshop') { upgradeAt = now + UPGRADE_RETRY; return { type: 'upgrade', why: ws?.level >= 2 ? 'rack' : 'upgrade' }; }
    if (a === 'defend_base') defendUntil = lastHit({ hqHurtAt, wsHurtAt }) + DEFEND_FOR; // DEFEND_FOR from the last hit (each further hit extends it)
    if (a === 'attack_enemy') { striking = true; begun = true; via = pickVia(match); for (const m of mem.values()) m.past = null; strikeTarget = pickStrikeTarget(match, foeHq); }
    if (a === 'scout') for (const t of scouts) toured.add(t.id);
    return null;
  }

  /**
   * The Heron or the Rhino the rules buy now (issues #179, #180; see the header), or null. Only what a player knows: its own units, money and
   * buildings, the enemy turrets it has seen, the enemy units it remembers. No draw of `rng`.
   */
  function ruleBuy(match, f, combat, now) {
    if (f.pending > 0 || f.live + f.pending >= RULES.unitCap) return null; // one unit in the queue at a time, as the model's buys (maskOf)
    const can = (k) => allows(f.loadout, k) && ownedCount(match, side, k) < (KINDS[k].max ?? Infinity) && f.money - f.owed >= RULES.cost[k];
    if (can('breaker') && savingRhino) return 'breaker';
    if (can('howitzer') && canMake(f, 'howitzer') && ownedCount(match, side, 'howitzer') < 1 && (f.own.buggy ?? 0) > 0) {
      let turrets = 0;
      for (const k of match.structures) if (k.side === foe && !k.ruin && k.seen[side] && STRUCTURES[k.kind]?.group === 'turret') turrets++;
      if (turrets >= HERON_TURRETS || (f.foe.heavy ?? 0) + (f.foe.breaker ?? 0) >= HERON_HEAVIES) return 'howitzer';
    }
    return null;
  }

  /**
   * Whether it wants a Rhino now (issue #180; see the header): from RHINO_AT s, a level 2 Tank Works, RHINO_ESCORT other fighting units, fewer
   * than the most, and RHINO_SAVE in hand to start saving (once saving, it goes on below that, so a building it pays for does not end it).
   */
  function rhinoWanted(match, f, combat, now) {
    if (!allows(f.loadout, 'breaker') || ownedCount(match, side, 'breaker') >= KINDS.breaker.max || now < RHINO_AT) return false;
    if ((finishedOf(match, side, 'tankWorks')?.level ?? 0) < KINDS.breaker.needLevel) return false;
    if (combat.filter((t) => t.kind !== 'breaker').length < RHINO_ESCORT) return false;
    return savingRhino || f.money - f.owed >= RHINO_SAVE;
  }

  /**
   * The Rhino on a strike (issue #180): it waits at home until RHINO_ESCORT other units strike, then goes for the nearest seen enemy turret,
   * else the strike's building, once one of its escort is nearer to that than itself. Takes the Rhinos out of `ids` and orders them here.
   */
  function rhinoBehind(match, ids, fighting, used) {
    const rhinos = ids.filter((id) => match.tanks.find((t) => t.id === id)?.kind === 'breaker');
    if (!rhinos.length) return;
    ids.splice(0, ids.length, ...ids.filter((id) => !rhinos.includes(id)));
    const escort = fighting.filter((t) => t.kind !== 'breaker' && mem.get(t.id).role === 'strike');
    if (escort.length < RHINO_ESCORT) return;
    const turrets = match.structures.filter((k) => k.side === foe && !k.ruin && k.built >= 1 && k.seen[side] && STRUCTURES[k.kind]?.group === 'turret');
    for (const id of rhinos) {
      if (orders.length >= MAX_ORDERS) return;
      const t = match.tanks.find((k) => k.id === id);
      const goal = nearestOf(turrets, t) ?? liveStructure(match, strikeTarget);
      if (!goal || t.target === goal.id) continue;
      if (!escort.some((e) => distTo(e, goal) < distTo(t, goal))) continue; // behind its escort
      orders.push({ type: 'attack', ids: [id], target: goal.id, why: 'rhino' });
      used.add(id);
    }
  }

  /** An enemy Heron in sight (issue #179: a shot reveals it) gets an attack order from the HERON_HUNT nearest Hares and Jackals with nothing in range. */
  function heronHunt(match, { mine, seenNow, used }) {
    for (const e of seenNow) {
      if (e.kind !== 'howitzer' || orders.length >= MAX_ORDERS) continue;
      const hunters = mine.filter((t) => (t.kind === 'buggy' || t.kind === 'light') && !used.has(t.id) && t.target !== e.id && distTo(t, e) <= HERON_HUNT_R
        && !seenNow.some((o) => o.kind !== 'howitzer' && Math.hypot(o.x - t.x, o.z - t.z) <= effectiveRange(match, t, o)))
        .sort((a, b) => distTo(a, e) - distTo(b, e) || a.id - b.id).slice(0, HERON_HUNT);
      if (!hunters.length) continue;
      orders.push({ type: 'attack', ids: hunters.map((t) => t.id), target: e.id, why: 'hunt-heron' });
      for (const t of hunters) used.add(t.id);
    }
  }

  /** The Lynx's hold against a seen enemy Badger (issue #140, see the header): marks the Lynxes it holds as used. */
  function lynxHold(match, fighting, used, now) {
    const lynxes = fighting.filter((t) => t.kind === 'lynx');
    for (const [id] of lynx) if (!lynxes.some((t) => t.id === id)) lynx.delete(id);
    if (!lynxes.length) return;
    const foeBuildings = (match.structures).filter((k) => k.side === foe && !k.ruin && k.seen[side]);
    const badgers = foeBuildings.filter((k) => k.kind === 'gunTurret' && k.built >= 1);
    if (!badgers.length) return;
    const hornets = foeBuildings.filter((k) => k.kind === 'rocketTurret');
    const hornetReach = RULES.structure.rocketTurret.range * (1 + RULES.heightBonusMax) + HORNET_MARGIN;
    const foeHq = enemyHq(match), hqReach = RULES.hq.defence.range + HORNET_MARGIN + 10;
    const safe = (p) => !hornets.some((k) => distTo(k, p) <= hornetReach) && !(foeHq.hp > 0 && distTo(foeHq, p) <= hqReach);
    const h = (p) => sampleHeight(match.level, p.x, p.z);
    for (const t of lynxes) {
      if (used.has(t.id)) continue; // a focus-fire order on a unit in range comes first
      let k = null, kd = LYNX_ENGAGE;
      for (const b of badgers) { const d = hqGap(b, t.x, t.z); if (d < kd) { k = b; kd = d; } }
      if (!k) continue;
      // The band at a point: outside the Badger's reach (its floor's height bonus), inside the Lynx's own (its height bonus).
      const floor = baseGroundRange(match.level, k)[1];
      const band = (p) => [Math.max(LYNX_HOLD[0], rangeOver(RULES.structure.gunTurret.range, floor - h(p)) + 1), Math.min(LYNX_HOLD[1], rangeOver(RULES.lynx.range, h(p) - h(k)) - 1)];
      const inBand = (p) => { const [lo, hi] = band(p), g = hqGap(k, p.x, p.z); return lo <= hi && g >= lo && g <= hi; };
      const l = lynx.get(t.id) ?? lynx.set(t.id, { at: -Infinity, goal: null }).get(t.id);
      if (inBand(t) && safe(t)) {
        used.add(t.id);
        if (t.target !== k.id && orders.length < MAX_ORDERS) orders.push({ type: 'attack', ids: [t.id], target: k.id, why: 'lynx-badger' }); // in range: it stops and fires
        continue;
      }
      // The hold point: on the line from the Badger towards the Lynx (or a little round it), at the middle of the band.
      const mid = (LYNX_HOLD[0] + LYNX_HOLD[1]) / 2, a0 = Math.atan2(t.z - k.z, t.x - k.x);
      let goal = null;
      for (const da of [0, 0.25, -0.25, 0.5, -0.5]) {
        const ux = Math.cos(a0 + da), uz = Math.sin(a0 + da);
        let r = mid + Math.max(k.length, k.width) / 2;
        for (let i = 0; i < 3; i++) r += mid - hqGap(k, k.x + ux * r, k.z + uz * r); // hqGap is from the footprint: a few steps onto the band
        const q = usable(match, t, { x: k.x + ux * r, z: k.z + uz * r }, 2);
        if (q && inBand(q) && safe(q)) { goal = q; break; }
      }
      if (!goal) continue; // no safe hold here: it fights as any combat tank
      used.add(t.id);
      if (t.path && t.dest && t.target === null && distTo(t.dest, goal) <= 3) continue; // on its way there (its route's real end, not a remembered goal)
      if (orders.length >= MAX_ORDERS || (t.target === null && now - l.at < LYNX_RESEND)) continue; // a chase (an attack target) is turned at once
      l.at = now; l.goal = goal;
      orders.push({ type: 'move', ids: [t.id], x: round(goal.x), z: round(goal.z), why: 'lynx-hold', kind: 'lynx' });
    }
  }

  /** The Beetles' driving (issue #139, see the header): with `flee` only the flight, else escort a Mule, besiege a seen turret, or hold behind the muster. */
  function beetleStep(match, mine, seenNow, now, flee, how = BEETLE) {
    const beetles = mine.filter((t) => t.kind === how.kind);
    for (const [id, b] of beetle) if (b.kind === how.kind && !beetles.some((t) => t.id === id)) beetle.delete(id);
    if (!beetles.length) return;
    const near = RULES[how.kind].minRange + BEETLE_FLEE, home = ownHq(match), foeHq = enemyHq(match);
    const foeBuildings = (match.structures).filter((k) => k.side === foe && !k.ruin && k.seen[side]);
    const threats = [...seenNow, ...foeBuildings, ...(foeHq.hp > 0 ? [foeHq] : [])];
    const mules = mine.filter((t) => t.kind === 'salvage');
    const badgers = foeBuildings.filter((k) => k.kind === 'gunTurret' || (how.kind === 'howitzer' && k.kind === 'rocketTurret')); // F3: a Hornet (rocketTurret, range 60) outranges the Beetle's siege band, not the Heron's
    const hornets = foeBuildings.filter((k) => k.kind === 'rocketTurret');
    const hornetReach = RULES.structure.rocketTurret.range * (how.kind === 'howitzer' ? 1 : 1 + RULES.heightBonusMax) + HORNET_MARGIN; // the Heron's band starts past the Hornet's flat reach
    const hqReach = RULES.hq.defence.range + HORNET_MARGIN + 10; // the HQ's own launcher, measured from its walls
    const safe = (p) => !hornets.some((k) => distTo(k, p) <= hornetReach) && !(foeHq.hp > 0 && distTo(foeHq, p) <= hqReach);
    const helpers = mine.filter((t) => t.kind !== 'mortar' && t.kind !== 'howitzer' && t.kind !== 'salvage');
    beetles.forEach((t, i) => {
      if (orders.length >= MAX_ORDERS) return;
      const b = beetle.get(t.id) ?? beetle.set(t.id, { at: -Infinity, goal: null, kind: how.kind }).get(t.id);
      const off = BEETLE_SPREAD * (i % 2 ? Math.ceil(i / 2) : -i / 2); // 0, +6, -6, +12, ... metres across
      const send = (p, why) => {
        const q = usable(match, t, p, 14);
        if (!q) return;
        b.at = now; b.goal = q;
        orders.push({ type: 'move', ids: [t.id], x: round(q.x), z: round(q.z), why, kind: 'beetle' });
      };
      // Flight: an enemy it would never fire at (inside minRange) is too close. Not skipped on the move: unless already heading clear of it.
      let foeNear = null, fd = near;
      for (const e of threats) { const d = distTo(e, t); if (d < fd) { foeNear = e; fd = d; } }
      if (foeNear) {
        if (!flee) return; // handled by the first pass
        if (t.path && t.dest && distTo(t.dest, foeNear) >= near && now - b.at < BEETLE_RESEND * 2) return;
        const away = unit(t.x - foeNear.x, t.z - foeNear.z, t.x - home.x, t.z - home.z, -1);
        const p = { x: foeNear.x + away.x * how.clear, z: foeNear.z + away.z * how.clear };
        const q = usable(match, t, p, 14) ?? usable(match, t, retreatPoint(), 14);
        if (q) { b.at = now; b.goal = q; orders.push({ type: 'move', ids: [t.id], x: round(q.x), z: round(q.z), why: 'beetle-flee', kind: 'beetle' }); }
        return;
      }
      if (flee) return;
      let goal = null, why = null, inBand = false;
      const mule = nearestOf(mules, t);
      if (how.escort && mule && !striking) {
        // Escort: behind the Mule, on its home side, a few metres apart per Beetle.
        const back = unit(home.x - mule.x, home.z - mule.z, 1, 0);
        const mid = (BEETLE_ESCORT[0] + BEETLE_ESCORT[1]) / 2;
        goal = { x: mule.x + back.x * mid - back.z * off, z: mule.z + back.z * mid + back.x * off };
        const d = distTo(t, mule), behind = (t.x - mule.x) * back.x + (t.z - mule.z) * back.z;
        inBand = d >= BEETLE_ESCORT[0] && d <= BEETLE_ESCORT[1] && behind > 0.5 * d;
        why = 'beetle-escort';
      }
      const prey = striking ? liveStructure(match, strikeTarget) : null, besieged = badgers.length ? badgers : prey ? [prey] : [];
      if (!goal && besieged.length) {
        // Siege of a turret, or of the strike's goal (issue #237: without it few strikes end a match): out of a Badger's reach, behind its own unit nearest the turret (the spotter), so its side sees what it shells; never
        // where a seen Hornet or the enemy HQ's launcher reaches (range plus the full height bonus).
        const k = nearestOf(besieged, t), spot = nearestOf(helpers, k);
        const dir = spot && distTo(spot, k) > 1 ? unit(spot.x - k.x, spot.z - k.z, 1, 0) : unit(home.x - k.x, home.z - k.z, 1, 0);
        const mid = (how.siege[0] + how.siege[1]) / 2;
        const g = { x: k.x + dir.x * mid - dir.z * off, z: k.z + dir.z * mid + dir.x * off };
        if (safe(g)) {
          goal = g;
          const d = distTo(t, k);
          inBand = d >= how.siege[0] && d <= how.siege[1];
          why = 'beetle-siege';
        }
      }
      if (!goal) {
        // Nothing to guard or shell: behind the muster, out of the first clash.
        const { site, ux, uz } = geo;
        goal = { x: site.x - ux * BEHIND_MUSTER - uz * off, z: site.z - uz * BEHIND_MUSTER + ux * off };
        inBand = distTo(t, goal) <= BEETLE_SLACK;
        why = 'beetle-hold';
      }
      if (inBand && !t.path) return; // holding
      if (threats.some((e) => distTo(e, goal) < near + BEETLE_SLACK)) return; // the goal is too near an enemy: it stays clear (the flight's point)
      if (now - b.at < BEETLE_RESEND) return;
      if (t.path && b.goal && distTo(b.goal, goal) <= BEETLE_SLACK) return; // on its way there
      if (!t.path && distTo(t, goal) <= BEETLE_SLACK) return;
      send(goal, why);
    });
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
  const owed = (match) => match.tanks.reduce((s, t) => s + (t.side === side && t.hp > 0 && t.repair && t.repair.phase === 'fix' ? repairCost(t) : 0), 0)
    + plannedOf(match, side).reduce((s, j) => s + (j.terms ? 0 : placeTerms(match, side, j.kind).cost), 0); // and a building ordered: paid when its Mule sets off

  /** How an order this bot returned was carried out (orderMove / orderAttack's result). */
  function report(order, result, match) {
    if (order.type === 'place') { placingAt = null; if (result?.ok) tried.push({ x: order.x, z: order.z }); }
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
      : o.type === 'place' ? orderBuild(match, bot.side, null, o.kind, o.x, o.z, o.dir) // a site from bot_build.js; any of its Mules
      : o.type === 'continue' ? orderContinue(match, bot.side, null, o.structure)
      : o.type === 'mend' ? orderMend(match, bot.side, null, o.piece)
      : o.type === 'join' ? orderJoin(match, bot.side, null, o.a, o.b)
      : o.type === 'upgrade' ? orderUpgrade(match, bot.side)
      : o.type === 'deploy' ? orderDeploy(match, bot.side, o.ids, o.on)
      : o.type === 'repair' ? orderRepair(match, bot.side, o.ids)
      : o.type === 'upgradeMule' ? orderUpgradeMule(match, bot.side, o.ids)
      : o.type === 'blackout' ? orderBlackout(match, bot.side, o.id, o.x, o.z)
      : o.type === 'drone' ? orderDrone(match, bot.side, o) : orderAttack(match, bot.side, o.ids, o.target);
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
      const targetGone = (id) => (isBuildingId(id) || isPieceId(id) ? !targetOf(match, id) : gone(id) || unseen(id));
      const forMule = (o) => o.type === 'place' || o.type === 'continue' || o.type === 'mend' || o.type === 'join'; // its last Mule died: nobody to do it
      const turretGone = (o) => o.type === 'place' && STRUCTURES[o.kind]?.group === 'turret' && !match.tanks.some((t) => t.side === bot.side && t.hp > 0 && t.kind === 'salvage' && t.upgraded); // issue #242: its upgraded Mule died
      while (queue.length && ((queue[0].ids && queue[0].ids.every(gone)) || (forMule(queue[0]) && !hasMule(match, bot.side)) || turretGone(queue[0]) || (queue[0].type === 'attack' && targetGone(queue[0].target)))) queue.shift();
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
/** To the centimetre; never -0, which JSON would send as 0. */
function round(v) { return Math.round(v * 100) / 100 + 0; }
/** The unit vector (dx, dz), or (fx, fz) scaled by `sign` when it has no length. */
function unit(dx, dz, fx, fz, sign = 1) {
  const l = Math.hypot(dx, dz);
  if (l > 1e-6) return { x: dx / l, z: dz / l };
  const m = Math.hypot(fx, fz) || 1;
  return { x: sign * fx / m, z: sign * fz / m };
}
/** The item of `list` nearest to `p`, or null. */
function nearestOf(list, p) {
  let best = null, bd = Infinity;
  for (const o of list) { const d = distTo(o, p); if (d < bd) { best = o; bd = d; } }
  return best;
}
function nearXZ(nav, t) {
  const p = nearestDrivable(nav, t.x, t.z, 8);
  return p ? [p.x, p.z] : [t.x, t.z];
}
