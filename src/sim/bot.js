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
//   - Strike: with STRIKE_MIN combat tanks (or, once STRIKE_AT seconds have passed, at least 2)
//     all but the GUARD tanks nearest the HQ get an attack order on the enemy HQ (re-sent only to
//     a tank that has nothing to do: never to one still on its way, or one that already has the
//     HQ as its target). Once started it goes on while at least 2 combat tanks are left.
//   - Defence: when its own HQ lost health since the previous think, for DEFEND_FOR seconds every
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
// Buying (task 17, salvage step 1): it reads its own money and buys at most one tank a think, as
// the first order. The first purchase is a salvage tank, once the clock is SALVAGE_AFTER seconds
// old (it saves up for it until then: no light is bought before, unless the enemy has more gun
// tanks than it has: then it buys a light at once, an early rush must not meet only the start tanks) and RULES.cost.salvage is in
// hand; it buys another one (never more than SALVAGE_MAX, and one that died only when a wreck
// lies on the map) only when 3 wrecks lie on the map. Otherwise about MIX lights for each heavy
// (one for one while it is losing the fight: its live health below LOSING of the enemy's), the
// kind it wants, saving up for a heavy rather than buying a light instead. After RESERVE_AFTER
// seconds it keeps RESERVE back, unless it has no combat tank left (then it buys what it can, a
// light when the heavy is out of reach). It never asks for a buy the match would refuse (the cap and the money are checked first),
// and only when its build queue is empty (one unit at a time: no money locked up in the queue; src/sim/build.js). A new salvage tank gets {type: 'auto'} at
// the next think.
// Scouts (story 04): the recon buggy ("buggy") is not a combat tank: it never strikes, holds or attacks the HQ. One is bought right after the first
// salvage tank (BUGGY_MAX alive at most, the second only once STRIKE_MIN combat tanks stand: scouts must not slow the first strike; a dead one replaced after BUGGY_RETRY s). It visits the watch points (the scrapyard edge, the middle of the road, SCOUT_FRONT m in front of the enemy HQ), holding each SCOUT_HOLD s;
// hit, or with an enemy gun unit within SCOUT_FLEE m, it drives back to the previous watch point (the retreat point before the first).
// The Workshop (story 06): right after its first salvage tank it saves for one (no light and no scout is bought meanwhile) and
// places it (bot_build.js pickSite 'behind': away from the enemy, door facing the island centre) once its money reaches
// RULES.structure.workshop.cost + WS_SPARE and no enemy was seen within THREAT_R of its HQ for THREAT_FOR s; the same rebuilds a fallen
// one. Saving never starves the defence: it holds only while calm (no such sighting), not defending a hit, not outnumbered in gun
// tanks, while the last placement try found a site, and after a loss for at most SAVE_HOLD s (then it buys as usual and still
// places once the money is there); no scout is bought while not calm. Salvage tanks count also when inside a door. Heavies are bought only once its Workshop stands (before: lights). From UPGRADE_AT s on, with a finished level-1 Workshop, a
// kind that needs level 2 in the game (KINDS needLevel 2: the Scorpion, story 01), upgradeCost + RESERVE in hand and no threat, it
// sends {type: 'upgrade'} (one try per UPGRADE_RETRY s). A hit on its Workshop starts the defence as a hit on its HQ does (raiders
// nearest the building that was hit). A strike goes for the enemy Workshop instead of the HQ STRIKE_WORKSHOP_SHARE of the time when it
// has seen it and it lies within WS_ON_PATH m of the way from its muster to the enemy HQ; else the HQ. Story 11 (a side is out only
// with its HQ and every Workshop down): once the enemy HQ fell the strike goes on against its seen, standing vital building nearest
// the muster (lastBuilding; the fall shows it, hq.js). With its own HQ down it buys only at its Workshop (heavies), sends only
// Workshop kinds for repair and does not save for a new Workshop (nothing can be placed without the HQ).
// Turrets (story 05, turretOrder): after its Workshop (or from TURRET_AT s) and with RESERVE + the price, only while its HQ is being hit (TURRET_HURT s): a gun turret first, a rocket turret when it saw a Bison lately, up to turretCap, placed 'front' by pickSite. The strike attacks what shoots it (auto-aim covers turrets); no artillery exists yet to counter them.
// Repair (t40): a retreated tank below REPAIR_BELOW of its hp with no enemy within its range + REPAIR_SAFE metres (as last seen), and only when the money pays a full repair plus RESERVE, gets
// {type: 'repair'} (the player's Repair button); it is then left alone until it is back, and is not asked again for REPAIR_RETRY s.
// Cost: think() only reads the match (a few dozen distance tests and a handful of
// nearestDrivable looks around a point); the route searches happen when the orders are
// carried out. The driver carries out at most one order a step (each for one or two tanks,
// never a whole group: a route across island_01 is ~5 ms per tank), only in a step with no
// player order carried out and no chase waiting in the match's route-search queue
// (src/sim/plans.js), and with the same order credit as a player (3 a second).

import { RULES } from './rules.js';
import { mulberry32 } from './rng.js';
import { baseOf, liveCount, orderMove, orderBuy, orderPlace, orderUpgrade } from './match.js';
import { KINDS } from './kinds.js';
import { pickSite } from './bot_build.js';
import { pendingCount } from './build.js';
import { orderSalvage, orderAuto, salvageable } from './salvage.js';
import { orderRepair, repairCost } from './repair.js';

export const BUGGY_MAX = 2; // scouts alive at most
const BUGGY_RETRY = 60; // seconds before a dead scout is replaced
const SCOUT_HOLD = 15; // seconds a scout holds a watch point
const SCOUT_FLEE = 40; // metres: an enemy gun unit this close sends a scout back
const SCOUT_FRONT = 70; // metres in front of the enemy HQ (outside the Hornet's 35 m)
const SCOUT_YARD = 15; // metres from the scrapyard's middle towards the own base: its edge
const REPAIR_SAFE = 25; // metres past its range no enemy may be for the bot to send a hurt tank home
const REPAIR_BELOW = 0.4; // health share below which a retreated tank is sent for repair
const REPAIR_RETRY = 10; // seconds before a refused or finished trip is asked for again
import { canAfford } from './money.js';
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
const MIX = 2; // lights bought for each heavy
const LOSING = 0.8; // own live health below this share of the enemy's: losing the fight, a heavy for each light
const RESERVE = 50; // money kept back after RESERVE_AFTER seconds, while it has combat tanks
const RESERVE_AFTER = 60; // seconds into the match
export const SALVAGE_AFTER = 20; // seconds into the match: the earliest first salvage buy
export const SALVAGE_MAX = 2; // salvage tanks alive at most
const SALVAGE_WRECKS = 3; // wrecks that must lie on the map for a second salvage tank
export const STRIKE_MIN = 3; // combat tanks to start the base attack
export const STRIKE_AT = 240; // seconds: from then on 2 combat tanks are enough
export const GUARD = 0; // combat tanks that stay home during the strike (story 06 tuning: 1 kept the bot-vs-bot base kills at 2 of 12; the HQ's turret and the defence rule guard home)
export const DEFEND_FOR = 15; // seconds the combat tanks answer a hit on the own HQ
export const HQ_DEFEND_R = 90; // metres from the own HQ within which an enemy tank is a raider
export const SEEN_FOR = 30; // seconds an enemy tank out of sight is still counted where it was last seen
const TURRET_AT = 300; // seconds into the match: turrets even without a Workshop
const TURRET_HURT = 60; // seconds after a hit on its HQ in which it builds a third and fourth turret
const TURRET_SEEN = 60; // seconds an enemy Bison seen keeps it choosing the rocket turret
const WS_SPARE = 0; // money beyond the Workshop's price in hand before it is placed
const SAVE_HOLD = 120; // seconds after losing its Workshop it goes on saving for a new one (then it buys as usual)
const THREAT_R = 60; // metres from the own HQ: an enemy seen this close holds back building and upgrading
const THREAT_FOR = 20; // seconds such a sighting holds them back
const PLACE_RETRY = 10; // seconds before a placement that found no site (or was refused) is tried again
export const UPGRADE_AT = 240; // seconds into the match: the earliest Workshop upgrade
const UPGRADE_RETRY = 30; // seconds between two upgrade tries
export const STRIKE_WORKSHOP_SHARE = 1; // share of strikes that go for the enemy Workshop when it is known and on the way (story 06 tuned it to 0; story 11, the Workshop must fall too and the clock counts all building damage, island_03 bot duels seeds 1-24 ending by destruction: 0 gave 8, 0.3 5, 0.5 8, 0.7 8, 1 gave 9, every HQ kill then also taking the Workshop)
const WS_ON_PATH = 60; // metres from the muster-to-enemy-HQ line within which the enemy Workshop counts as on the way
const JITTER = { hold: 1.5, strike: 3, retreat: 6 }; // metres of noise on a move point

/**
 * A computer player for `side`. `seed` seeds its randomness. Returns {side, think(match) ->
 * orders, report(order, result)}: think decides and returns at most MAX_ORDERS orders (the
 * client message shape); report tells it how an order it returned was carried out (the
 * result of orderMove / orderAttack), so it learns the goals its tanks took and the refusals.
 * think may be called at any interval; it decides only every THINK_EVERY seconds or so of
 * match time (and returns [] in between).
 */
export function createBot(side, { seed = 1 } = {}) {
  const rng = mulberry32(seed);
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
  const lastSeen = new Map(); // enemy tank id -> {id, kind, x, z, hp, share, at}: where it was last in sight (fog of war)

  const jitter = (p, m) => ({ x: p.x + (rng() * 2 - 1) * m, z: p.z + (rng() * 2 - 1) * m });

  function setup(match) {
    const own = baseOf(match.level, side), enemy = baseOf(match.level, foe);
    const ux0 = enemy.x - own.x, uz0 = enemy.z - own.z, len = Math.hypot(ux0, uz0) || 1;
    const ahead = Math.min(MUSTER_AHEAD, len * 0.3);
    const ux = ux0 / len, uz = uz0 / len;
    geo = { site: { x: own.x + ux * ahead, z: own.z + uz * ahead, r: 12.5 }, own, enemy, ux, uz, nx: -uz, nz: ux };
    nextAt = FIRST_THINK[0] + rng() * (FIRST_THINK[1] - FIRST_THINK[0]);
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
    const calm = now - threatAt >= THREAT_FOR;
    const ws = (match.structures ?? []).find((k) => k.side === side && k.kind === 'workshop' && !k.ruin) ?? null; // finished or rising
    if (ws) wsHadAt = now; // a Workshop stands (or rises): a later loss starts the capped hold
    const foeGuns = known.filter((e) => hasGun(e.kind) && e.kind !== 'buggy').length;
    // Saving up for the Workshop (see the header): only while calm, not defending, not outnumbered, with a site, and after a loss
    // for at most SAVE_HOLD s; then it buys as usual and places once the money is there anyway.
    const saving = !ws && match.hqs[side].hp > 0 && everSalvage && calm && now >= defendUntil && foeGuns <= combat.length && !siteless
      && !(wsHadAt > -Infinity && now - wsHadAt > SAVE_HOLD);
    for (const id of [...mem.keys()]) if (!combat.some((t) => t.id === id)) mem.delete(id);
    for (const t of combat) if (!mem.has(t.id)) mem.set(t.id, fresh('hold', mem.size));
    const build = buildOrder(match, ws, saving, calm, now);
    if (build) orders.push(build);
    const buy = build ? null : buyOrder(match, mine, combat, salvage, buggies, foeGuns, known, saving, calm);
    if (buy) orders.push(buy);
    const manual = salvage.filter((t) => !t.auto).map((t) => t.id);
    if (manual.length) orders.push({ type: 'auto', ids: manual, on: true, why: 'auto' });

    for (const t of scouts) { if (orders.length >= MAX_ORDERS) break; scoutStep(match, t, seenNow, now); }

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

    // Repair: a retreated tank below REPAIR_BELOW of its hp, with no enemy near (as last seen), goes through the repair door (when it can pay).
    const unsafe = (t) => known.some((e) => Math.hypot(e.x - t.x, e.z - t.z) <= (RULES[t.kind].range || RULES.light.range) + REPAIR_SAFE);
    const hurt = combat.filter((t) => mem.get(t.id).role === 'retreat' && !used.has(t.id) && (KINDS[t.kind].buyAt === 'workshop' ? workshopLevel(match, side) > 0 : match.hqs[side].hp > 0) && t.hp < REPAIR_BELOW * RULES[t.kind].hp && !(repairRetryAt.get(t.id) > now) && !unsafe(t));
    if (hurt.length) {
      let purse = match.money[side] - RESERVE - owed(match); // each repair ordered takes its share, so the bay never waits for money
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
    const foeHq = match.hqs[foe];
    const wasStriking = striking;
    const goalUp = (id) => (id < 0 ? foeHq.hp > 0 : !!liveStructure(match, id));
    striking = (foeHq.hp > 0 || !!lastBuilding(match, foeHq)) && (fighting.length >= STRIKE_MIN || (now >= STRIKE_AT && fighting.length >= 2) || (striking && fighting.length >= 2));
    if (striking && !wasStriking) strikeTarget = pickStrikeTarget(match, foeHq);
    if (!striking || !goalUp(strikeTarget)) strikeTarget = foeHq.hp > 0 || !striking ? hqId(foe) : lastBuilding(match, foeHq).id; // story 11: the HQ down, its Workshop next
    const home = match.hqs[side];
    const byHome = [...fighting].sort((a, b) => distTo(a, home) - distTo(b, home) || a.id - b.id);
    byHome.forEach((t, i) => {
      const m = mem.get(t.id);
      const role = striking && i >= GUARD ? 'strike' : 'hold';
      if (m.role !== role) { m.role = role; m.goal = null; m.fails = 0; }
    });

    // 4. Defence: the own HQ (or Workshop) lost health since the last think.
    if (lastHqHp !== null && home.hp < lastHqHp) { defendUntil = now + DEFEND_FOR; defendAt = home; hqHurtAt = now; }
    lastHqHp = home.hp;
    if (ws && ws.id === wsId && lastWsHp !== null && ws.hp < lastWsHp) { defendUntil = now + DEFEND_FOR; defendAt = ws; }
    wsId = ws?.id ?? null; lastWsHp = ws?.hp ?? null;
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

  /** A placement or upgrade order for the Workshop this think, or null (see the header). */
  function buildOrder(match, ws, saving, calm, now) {
    const rule = RULES.structure?.workshop, money = match.money?.[side] ?? 0;
    if (!rule) return null;
    if (!ws && everSalvage && calm && now >= placeAt && money >= rule.cost + WS_SPARE) {
      placeAt = now + PLACE_RETRY;
      const o = pickSite(match, side, 'workshop', 'behind');
      siteless = !o;
      if (o) return { ...o, why: 'build' };
    }
    if (ws && ws.built >= 1 && ws.level === 1 && !(ws.upgrade > 0) && calm && now >= UPGRADE_AT && now >= upgradeAt
      && Object.values(KINDS).some((k) => k.needLevel >= 2) && money >= rule.upgradeCost + RESERVE + owed(match)) {
      upgradeAt = now + UPGRADE_RETRY;
      return { type: 'upgrade', why: 'upgrade' };
    }
    return turretOrder(match, ws, money, calm, now);
  }

  /**
   * A turret (story 05): once its Workshop stands (or from TURRET_AT s without one), with RESERVE + the price in hand, calm, up to turretCap, but only
   * while its HQ lost health in the last TURRET_HURT s. Not at once as the story first said (two turrets from the start): on island_03 seeds 1-24 that
   * gave 0 to 1 base kills (wins 23 / 1) against 10 (17 / 7) now, the turrets made every attack on a base futile. A rocket turret when it has seen
   * a Workshop kind of enemy (the Bison) in the last TURRET_SEEN s, else a gun turret; placed by pickSite 'front' (towards the enemy, high ground first).
   */
  function turretOrder(match, ws, money, calm, now) {
    if (match.hqs[side].hp <= 0 || !calm || now < placeAt || !(ws?.built >= 1 || now >= TURRET_AT)) return null;
    let n = 0;
    for (const s of match.structures ?? []) if (s.side === side && !s.ruin && STRUCTURES[s.kind]?.group === 'turret') n++;
    if (now - hqHurtAt > TURRET_HURT || n >= RULES.turretCap) return null; // only while the HQ is being hit (see turretOrder)
    const kind = now - heavySeenAt <= TURRET_SEEN ? 'rocketTurret' : 'gunTurret', rule = RULES.structure?.[kind];
    if (!rule || money < rule.cost + RESERVE + owed(match)) return null;
    placeAt = now + PLACE_RETRY;
    const o = pickSite(match, side, kind, 'front');
    return o ? { ...o, why: 'build' } : null;
  }

  /** True while it has no Workshop (finished or rising) and is past its first salvage tank: the Workshop comes before a second one. */
  const wsWanted = (match) => everSalvage && !(match.structures ?? []).some((k) => k.side === side && k.kind === 'workshop' && !k.ruin);

  /** The buy order of this think, or null (see the header). */
  function buyOrder(match, mine, combat, salvage, buggies, foeGuns, known, saving = false, calm = true) {
    // One unit in the build queue at a time (the same queue as a player's): money is not locked up in it, and the kinds it counts stay right.
    if (liveCount(match, side) + pendingCount(match, side) >= RULES.unitCap || pendingCount(match, side) > 0) return null;
    const money = match.money?.[side] ?? 0;
    if (match.hqs[side].hp <= 0) return workshopLevel(match, side) >= KINDS.heavy.needLevel && canAfford(money - owed(match), 'heavy') ? { type: 'buy', kind: 'heavy', why: 'buy' } : null; // story 11: no HQ, only the Workshop builds
    const wrecks = match.wrecks.filter(salvageable).length;
    let rush = false; // outnumbered in gun tanks (an early rush): no waiting for salvage, a light first
    if (combat.length) {
      // The first salvage tank (or a new one after a loss, when a wreck lies) and a second (3 wrecks) are saved for.
      const own = match.tanks.reduce((n, t) => n + (t.side === side && t.hp > 0 && t.kind === 'salvage' ? 1 : 0), 0); // also one in a door (delivering, repaired)
      const want = own === 0 ? !everSalvage || wrecks >= 1 : !wsWanted(match) && own < SALVAGE_MAX && wrecks >= SALVAGE_WRECKS; // no second one before the Workshop
      rush = want && foeGuns > combat.length;
      if (want && !rush && own === 0 && match.time < SALVAGE_AFTER) return null;
      if (want && !rush) return canAfford(money, 'salvage') ? { type: 'buy', kind: 'salvage', why: 'buy' } : null;
    }
    if (!rush && !saving && calm && everSalvage && buggies < (combat.length >= STRIKE_MIN ? BUGGY_MAX : 1) && match.time >= buggyAt && canAfford(money - owed(match), 'buggy')) return { type: 'buy', kind: 'buggy', why: 'buy' };
    let lights = 0, heavies = 0, hp = 0, foeHp = 0;
    for (const t of combat) { if (t.kind === 'heavy') heavies++; else lights++; hp += t.hp; }
    for (const e of known) if (e.kind !== 'buggy') foeHp += e.hp; // scouts are no fighting force
    let kind = heavies * (hp < LOSING * foeHp ? 1 : MIX) < lights ? 'heavy' : 'light';
    if (KINDS[kind].buyAt === 'workshop' && workshopLevel(match, side) < KINDS[kind].needLevel) kind = 'light'; // no Workshop yet: lights
    if (rush || (!combat.length && !canAfford(money, kind))) kind = 'light';
    if (saving && !rush && combat.length) return null; // saving up for the Workshop (with no gun unit left it still buys one)
    const reserve = (combat.length && match.time >= RESERVE_AFTER ? RESERVE : 0) + owed(match);
    if (!canAfford(money - reserve, kind)) return null;
    return { type: 'buy', kind, why: 'buy' };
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

  return { side, think, report, get decisions() { return decisions; }, get roles() { return new Map([...mem].map(([id, m]) => [id, m.role])); } };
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
  const stats = { thinks: 0, thinkMs: 0, thinkMaxMs: 0, orders: 0, orderMs: 0, orderMaxMs: 0, refused: 0, invalid: 0, why: {} };
  const clock = () => globalThis.performance.now(); // for the stats only: nothing decides by it

  function carry(match, o) {
    const t0 = clock();
    const r = o.type === 'move' ? orderMove(match, bot.side, o.ids, o.x, o.z)
      : o.type === 'buy' ? orderBuy(match, bot.side, o.kind)
      : o.type === 'salvage' ? orderSalvage(match, bot.side, o.ids, o.wreck)
      : o.type === 'auto' ? orderAuto(match, bot.side, o.ids, o.on)
      : o.type === 'place' ? orderPlace(match, bot.side, o.kind, o.x, o.z) // a site from bot_build.js pickSite
      : o.type === 'upgrade' ? orderUpgrade(match, bot.side)
      : o.type === 'repair' ? orderRepair(match, bot.side, o.ids) : orderAttack(match, bot.side, o.ids, o.target);
    const dt = clock() - t0;
    stats.why[o.why] = (stats.why[o.why] ?? 0) + 1;
    stats.orders++; stats.orderMs += dt; stats.orderMaxMs = Math.max(stats.orderMaxMs, dt);
    if (!r.ok) {
      if (r.reason === 'blocked' || r.reason === 'unreachable') stats.refused++;
      else stats.invalid++;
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
