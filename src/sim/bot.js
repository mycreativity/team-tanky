// The computer opponent: plays one side of a duel when no second player comes (the server's
// lobby starts it, server/lobby.js). Pure JavaScript, no DOM; deterministic given the match
// and its seed: all its randomness comes from its own mulberry32 (never Math.random, and
// never match.rng, so its thinking does not shift the combat's draws).
//
// What it may do: only what a player can. think(match) returns orders in the shape of the
// client's messages ({type: 'move', ids, x, z} | {type: 'attack', ids, target}) for its own
// side, and the caller carries them out with orderMove / orderAttack, the same calls a
// player's orders go through (createBotDriver below, used by the lobby and the tests). What
// it reads is what a player sees on screen: every live tank's place, kind and health (both
// sides see the whole island), its own tanks' routes and attack targets (the page draws
// them), the capture bars, the clock, and the island itself (drivable ground, heights). It
// never reads the enemy's routes, targets or reload.
//
// Three capture points (a level with capture_points.json; polish task 15): it splits its
// force to take and hold two points. At the first think it times the route from its base to
// each point (findNavPath, the time a tank needs) and picks the two it reaches first (the big
// point wins a near tie: it counts as first unless another is BIG_TIE quicker; two small points
// within SMALL_TIE of each other are a tie the seed breaks). The HOLD group (the heavies and the front light, below) goes to
// the big point when it is one of the two, else to the nearer; the other lights hold the
// other point (a lone light goes there too: with task 20's start of 1 light + 1 heavy the heavy
// holds alone, so both points are taken from the start) (role 'hold' at that point: slots there, leash, last stand there). There is no
// flanking then: the lights' point is their flank. A group whose point is already the bot's
// moves on: while the enemy holds 2 points (its score runs) to the enemy's point nearest to
// it, and while nobody scores and the other group has no fighting tank left, to the nearest
// point that is not the bot's (an owned point stays owned while empty, so leaving it costs
// nothing until an enemy steps in).
// Focus fire, retreat, the dead-end rules and the reaction delay are the same. On a level with
// one point everything below holds as it is.
//
// Buying (task 17): it reads its own money (on the player's screen too) and buys at most one
// tank a think, as the first order: about MIX lights for each heavy (one for one while it is
// losing the fight: its live health below LOSING of the enemy's), and the kind it wants, saving
// up for a heavy rather than buying a light instead. Before RESERVE_AFTER seconds it spends all;
// after that it keeps RESERVE back, unless it has no tank left (then it buys what it can, a
// light when the heavy is out of reach). It never asks for a buy the match would refuse (the cap,
// the money and a free spawn spot are checked first). A bought tank joins the group that needs
// it: the one furthest below its size at the first think, the hold group on a tie (so the hold
// group first, then the lights' point); with one point it holds the ring.
//
// One level, "fair but beatable":
//   - Roles: the heavies and the light nearest the front HOLD the capture ring, each at
//     its own slot a few metres from the centre (so they do not clump). The other lights
//     are flankers (a lone light beside a heavy too). Until the ring is the bot's and no enemy is within SAFE_NEAR of it they
//     CONTEST it: they take the two remaining slots, so the whole side fights for the ring
//     as one group (spread out, a few metres apart) instead of being picked off apart.
//     Once it is safe they FLANK: each to a point FLANK_OFF metres beside the ring (one side
//     each, or both the same side, drawn per match), a little towards the enemy; when an
//     enemy comes near the ring again they go back to contesting it.
//   - Focus fire: the enemy with the lowest health share that some of its tanks have in range
//     (sometimes, FOCUS_SLOPPY of the time, another enemy in range) gets an attack order from
//     every tank that has it in range. Enemies some of its tanks also see (line of sight,
//     sight.js; polish task 18) come first. It fires by the same rules as a player (combat.js):
//     never through a hill, and a tank ordered onto an enemy it cannot see drives until it sees
//     it, so a ring holder with only hidden enemies in range moves to a firing spot with sight
//     (its leash, HOLD_LEASH, still brings it back). Ring holders only fire from where they stand (a
//     target in range stops them; a holder pulled more than HOLD_LEASH metres off the ring is
//     sent back to its slot).
//   - Harass: a flanker with nothing in sight for a while goes after the nearest enemy within
//     HARASS_RANGE, but only when that enemy is not among more of its own than the flanker
//     has friends near (no lone charges into a whole army); otherwise it moves its flank
//     point on (never idle for long).
//   - Retreat: a tank below RETREAT_SHARE of its health drives back towards its own base (it
//     notices with a chance each think, so after a second or two), and stays there as a
//     reserve; when no other tank of its side is left fighting, the reserve comes back to the
//     ring for a last stand (and never pulls back again).
//   - Human-like: decisions about the enemy use what it saw at the previous think (about a
//     second old; with the think interval that is a reaction of about 1-2 s), the first order
//     comes FIRST_THINK seconds into the match, move points get a few metres of jitter, and
//     now and then a decision is simply skipped.
//   - Dead ends: a tank whose move ended (halted, or refused) away from its goal, or that has
//     not got on for STUCK_TIME seconds, gets a varied goal (one that is not holding the ring
//     first stands REST seconds: two of its own groups met head on in a choke, and standing
//     idle it is made to give way, match.js) (rotated around it, a bit
//     farther); after MAX_FAILS failures the goal is marked bad for BAD_TIME seconds and it
//     takes another one (the other flank, another ring slot). It never re-sends the same
//     order to a tank that is still on its way (a new order would reset the give-up rules
//     of drive.js and a jam would never dissolve).
// Cost: think() only reads the match (a few dozen distance tests and a handful of
// nearestDrivable looks around a point); the route searches happen when the orders are
// carried out. The driver carries out at most one order a step (each for one or two tanks,
// never a whole group: a route across island_01 is ~5 ms per tank), only in a step with no
// player order carried out and no chase waiting in the match's route-search queue
// (src/sim/plans.js), and with the same order credit as a player (3 a second).

import { RULES } from './rules.js';
import { mulberry32 } from './rng.js';
import { baseOf, orderMove, orderBuy, spawnSpot } from './match.js';
import { canAfford } from './money.js';
import { effectiveRange, orderAttack } from './combat.js';
import { capturePoints } from './capture.js';
import { scoringSide } from './score.js';
import { findNavPath } from './navpath.js';
import { planStart } from './drive.js';
import { nearestDrivable, regionAt, speedAt } from '../world/navgrid.js';
import { canSee } from './sight.js';

export const THINK_EVERY = 1; // seconds between two thinks, about (THINK_JITTER on top)
const THINK_JITTER = 0.4; // seconds drawn on top of THINK_EVERY each time, at most
const FIRST_THINK = [1, 3]; // seconds into the match of the first think (drawn)
const MAX_ORDERS = 3; // orders one think returns at most
const SLOT_R = 5.5; // metres from the ring centre to a holder's slot
const FLANK_OFF = 35; // metres beside the ring to a flank point
const FLANK_AHEAD = 10; // metres towards the enemy from the ring to a flank point
const RETREAT_AHEAD = 45; // metres from the own base towards the ring to the retreat point
export const RETREAT_SHARE = { light: 0.35, heavy: 0.3 }; // health share below which a tank pulls back
const NOTICE = 0.65; // chance per think of noticing that a tank should pull back
const FOCUS_SLOPPY = 0.2; // chance of picking another enemy in range than the weakest
const SKIP = 0.08; // chance per think of skipping a non-urgent decision
const HOLD_LEASH = 18; // metres beyond the ring radius a holder may be pulled by a fight
const HARASS_RANGE = 160; // metres a flanker looks for an enemy to go after
const QUIET_TIME = 4; // seconds a flanker stands with nothing in sight before it moves on
const SIGHT = 70; // metres; "nothing in sight" means no enemy this close
const FRIENDS_NEAR = 40; // metres; friends this close count for a harass
const ARRIVED = 9; // metres from its goal a tank counts as there
const HALTED_NEAR = 16; // metres; a tank that gave up its move this close to its goal counts as there
const REST = [3, 7]; // seconds a tank that is not holding stands after its move gave up (drawn)
const SAFE_NEAR = 60; // metres beyond the ring radius; no enemy this close: the flankers may leave the ring
const STUCK_TIME = 10; // seconds with a route but less than STUCK_MOVE metres driven (longer than drive.js gives a held tank, GIVE_UP_FAR 8 s, so its own give-up comes first)
const STUCK_MOVE = 2; // metres
const MAX_FAILS = 3; // failures at one goal before it is marked bad
const BAD_TIME = 30; // seconds a bad goal is avoided
const BIG_TIE = 0.1; // three points: the big one counts as reached first unless another is this much (10 %) quicker
const SMALL_TIE = 0.1; // three points: small points within this much (10 %) of each other are a tie, broken by the seed
const MIX = 2; // lights bought for each heavy
const LOSING = 0.8; // own live health below this share of the enemy's: losing the fight, a heavy for each light
const RESERVE = 50; // money kept back after RESERVE_AFTER seconds, while it has tanks
const RESERVE_AFTER = 60; // seconds into the match
const JITTER = { hold: 1.5, flank: 5, retreat: 6, contest: 2, harass: 0 }; // metres of noise on a move point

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
  const mem = new Map(); // tank id -> {role, goal, kind: goal kind, slot, orderedAt, fails, lastX, lastZ, lastAt, quietSince}
  let bad = []; // {x, z, until}: goals that failed MAX_FAILS times
  let prev = null; // the enemy as seen at the previous think: [{id, kind, x, z, hp, share}]
  let nextAt = null;
  let geo = null; // per match: site, bases, axis
  let flankSides = null;
  let decisions = 0; // thinks that decided (the others returned [] at once)
  let groupSize = [0, 0]; // three points: the size of each group at the first think

  const jitter = (p, m) => ({ x: p.x + (rng() * 2 - 1) * m, z: p.z + (rng() * 2 - 1) * m });

  function setup(match) {
    const points = capturePoints(match.level);
    const site = points[0] ?? midpoint(baseOf(match.level, 0), baseOf(match.level, 1));
    const own = baseOf(match.level, side), enemy = baseOf(match.level, foe);
    const ux0 = enemy.x - own.x, uz0 = enemy.z - own.z, len = Math.hypot(ux0, uz0) || 1;
    geo = { site, r: site.r ?? 12.5, own, enemy, ux: ux0 / len, uz: uz0 / len, nx: -uz0 / len, nz: ux0 / len, sites: [site], multi: false };
    if (points.length >= 3) {
      // The two points it reaches first (see the header); the hold group's first.
      const from = planStart(match.nav, own);
      const time = points.map((p) => (from ? findNavPath(match.nav, from, p)?.cost : null) ?? Infinity);
      // Small points in a near tie: the seed picks one, so two bots do not always race to the same flank.
      if (Math.abs(time[1] - time[2]) <= SMALL_TIE * Math.min(time[1], time[2]) && rng() < 0.5) [time[1], time[2]] = [time[2], time[1]];
      const eta = (i) => (i === 0 ? time[i] / (1 + BIG_TIE) : time[i]);
      const two = points.map((p, i) => i).sort((a, b) => eta(a) - eta(b) || a - b).slice(0, 2);
      if (two[1] === 0) two.reverse(); // the big point to the hold group
      geo.points = points;
      geo.targets = two; // per group (0 the hold group, 1 the lights): the index of its point
      geo.site = points[two[0]]; geo.r = geo.site.r;
      geo.multi = true;
    }
    const a = rng() < 0.5 ? -1 : 1;
    flankSides = rng() < 0.6 ? [a, -a] : [a, a];
    nextAt = FIRST_THINK[0] + rng() * (FIRST_THINK[1] - FIRST_THINK[0]);
  }

  /** The tanks' roles at the first think (see the header). */
  function assignRoles(mine) {
    const ahead = (t) => (t.x - geo.own.x) * geo.ux + (t.z - geo.own.z) * geo.uz;
    const lights = mine.filter((t) => t.kind === 'light').sort((a, b) => ahead(b) - ahead(a) || a.id - b.id);
    const heavies = mine.filter((t) => t.kind === 'heavy');
    const front = heavies.length && lights.length < 2 ? 0 : 1; // a lone light goes to the other group (task 20's start: 1 light + 1 heavy)
    const holders = [...heavies, ...lights.slice(0, front)];
    holders.forEach((t, i) => mem.set(t.id, fresh('hold', i)));
    groupSize = [holders.length, lights.length - front];
    lights.slice(front).forEach((t, i) => mem.set(t.id, geo.multi ? fresh('hold', i, 1) : fresh('flank', i))); // three points: group 1
  }

  function fresh(role, slot, point = 0) {
    return { role, home: role, slot, point, goal: null, kind: null, orderedAt: -Infinity, fails: 0, lastX: 0, lastZ: 0, lastAt: 0, quietSince: null, flankStep: 0, lastStand: false, restUntil: null };
  }

  /** A drivable point near p in the region of tank t, not marked bad; null when none. */
  function usable(match, t, p, within = 8) {
    const region = regionAt(match.nav, t.x, t.z) || regionAt(match.nav, ...nearXZ(match, t));
    let q = speedAt(match.nav, p.x, p.z) > 0 && (!region || regionAt(match.nav, p.x, p.z) === region) ? { x: p.x, z: p.z } : nearestDrivable(match.nav, p.x, p.z, within, region);
    if (!q) return null;
    if (bad.some((b) => Math.hypot(b.x - q.x, b.z - q.z) < 6)) return null;
    return q;
  }

  /** The point a tank's group holds ({x, z, r}). */
  const siteOf = (m) => (geo.multi ? geo.points[geo.targets[m.point]] : geo.site);

  /**
   * Three points: a group on a point the bot already owns moves on (see the header): while the
   * enemy scores, to the enemy's point nearest to it; while nobody scores and the other group
   * has no fighting tank left, to the nearest point that is not the bot's.
   */
  function retarget(match, mine) {
    const scoring = scoringSide(match.capture);
    if (scoring === side) return;
    const groups = [0, 1].map((g) => mine.filter((t) => mem.get(t.id)?.point === g && mem.get(t.id).role !== 'retreat'));
    for (let g = 0; g < 2; g++) {
      const group = groups[g];
      if (!group.length || match.capture[geo.targets[g]].owner !== side) continue;
      const want = scoring === foe ? (i) => match.capture[i].owner === foe
        : groups[1 - g].length ? null : (i) => match.capture[i].owner !== side;
      if (!want) continue;
      const c = { x: group.reduce((a, t) => a + t.x, 0) / group.length, z: group.reduce((a, t) => a + t.z, 0) / group.length };
      let best = -1;
      geo.points.forEach((p, i) => { if (want(i) && (best < 0 || distTo(c, p) < distTo(c, geo.points[best]))) best = i; });
      if (best < 0) continue;
      geo.targets[g] = best;
      for (const t of group) { const m = mem.get(t.id); m.goal = null; m.fails = 0; }
    }
  }

  function slotPoint(i, site = geo.site) {
    const { ux, uz, nx, nz } = geo;
    const rel = [[-0.6, 0], [0, 1], [0, -1], [0.6, 0], [-0.4, 0.6]][i % 5]; // along the axis, beside it
    const s = SLOT_R * Math.min(1, (site.r ?? 12.5) / 12.5) * (1 + Math.floor(i / 5) * 0.5); // a small point's slots closer in
    return { x: site.x + (ux * rel[0] + nx * rel[1]) * s, z: site.z + (uz * rel[0] + nz * rel[1]) * s };
  }

  function flankPoint(i, step) {
    const { site, ux, uz, nx, nz } = geo;
    const s = flankSides[i % 2] * (step % 2 ? -1 : 1);
    const ahead = FLANK_AHEAD + 15 * Math.min(3, Math.floor(step / 2));
    const off = FLANK_OFF + 10 * (step % 3);
    return { x: site.x + nx * s * off + ux * ahead, z: site.z + nz * s * off + uz * ahead };
  }

  function retreatPoint() {
    const { own, site } = geo;
    const dx = site.x - own.x, dz = site.z - own.z, len = Math.hypot(dx, dz) || 1;
    return { x: own.x + dx / len * RETREAT_AHEAD, z: own.z + dz / len * RETREAT_AHEAD };
  }

  /** The goal point of a tank's role now (before jitter), or null when it has none. */
  function roleGoal(t, m) {
    if (m.role === 'hold' || m.role === 'contest') return slotPoint(m.role === 'hold' ? m.slot : m.slot + 3, siteOf(m));
    if (m.role === 'flank') return flankPoint(m.slot, m.flankStep);
    if (m.role === 'retreat') return retreatPoint();
    return null;
  }

  const orders = [];
  /** A move of tank t towards its role's goal (varied by its failures); false when none. */
  function sendHome(match, t, m, why) {
    let p = roleGoal(t, m);
    if (!p) return false;
    if (m.fails > 0) {
      // Rotated around the goal and a bit farther, so a dead end is not tried again.
      const a = rng() * Math.PI * 2, d = 4 + 4 * m.fails;
      p = { x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d };
    }
    p = jitter(p, JITTER[m.role] ?? 2);
    let q = usable(match, t, p);
    if (!q) {
      // Marked bad or not drivable: the next flank point, or another ring slot.
      if (m.role === 'flank') m.flankStep++;
      else m.slot++;
      m.fails = 0;
      q = usable(match, t, jitter(roleGoal(t, m), 2));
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

    const mine = match.tanks.filter((t) => t.side === side && t.hp > 0);
    const seenNow = match.tanks.filter((t) => t.side === foe && t.hp > 0)
      .map((t) => ({ id: t.id, kind: t.kind, x: t.x, z: t.z, hp: t.hp, share: t.hp / RULES[t.kind].hp }));
    // Decisions about the enemy use what was seen a think ago (a reaction delay); a tank that
    // has died since is left out (its wreck is on screen at once).
    const alive = new Set(seenNow.map((e) => e.id));
    const foes = (prev ?? seenNow).filter((e) => alive.has(e.id));
    prev = seenNow;
    if (!mem.size) assignRoles(mine);
    for (const id of [...mem.keys()]) if (!mine.some((t) => t.id === id)) mem.delete(id);
    for (const t of mine) if (!mem.has(t.id)) mem.set(t.id, joinGroup(mine));
    const buy = buyOrder(match, mine);
    if (buy) orders.push(buy);

    if (geo.multi) retarget(match, mine);
    const used = new Set(); // tanks with an order this think
    const fighting = mine.filter((t) => mem.get(t.id).role !== 'retreat');

    // 1. Retreat: a badly damaged tank pulls back (while others still fight).
    for (const t of mine) {
      const m = mem.get(t.id);
      if (m.role === 'retreat' || m.lastStand) continue;
      if (t.hp / RULES[t.kind].hp < RETREAT_SHARE[t.kind] && fighting.length > 1 && rng() < NOTICE) {
        m.role = 'retreat'; m.fails = 0; m.goal = null;
        if (sendHome(match, t, m, 'retreat')) used.add(t.id);
        fighting.splice(fighting.indexOf(t), 1);
      }
    }
    // The last stand: nobody left fighting, the reserve goes back to the ring.
    if (!fighting.length) {
      for (const t of mine) {
        const m = mem.get(t.id);
        if (m.role === 'retreat') { m.role = 'contest'; m.lastStand = true; m.goal = null; m.fails = 0; }
      }
    }

    // 2. Focus fire on the weakest enemy in range.
    const inRange = (t, e) => Math.hypot(e.x - t.x, e.z - t.z) <= effectiveRange(match, t, e);
    const candidates = foes.filter((e) => fighting.some((t) => inRange(t, e)));
    if (candidates.length) {
      // Enemies in sight of one of its tanks in range first, then the weakest.
      const hidden = new Map(candidates.map((e) => [e.id, fighting.some((t) => inRange(t, e) && canSee(match.level, t, e, match.wrecks)) ? 0 : 1]));
      candidates.sort((a, b) => hidden.get(a.id) - hidden.get(b.id) || a.share - b.share || a.id - b.id);
      const pick = candidates.length > 1 && rng() < FOCUS_SLOPPY ? candidates[1 + Math.floor(rng() * (candidates.length - 1))] : candidates[0];
      const ids = fighting.filter((t) => !used.has(t.id) && t.target !== pick.id && inRange(t, pick)
        && !(mem.get(t.id).role === 'hold' && t.path && distTo(t, siteOf(mem.get(t.id))) > siteOf(mem.get(t.id)).r)) // a holder on its way keeps going
        .map((t) => t.id);
      if (ids.length) {
        orders.push({ type: 'attack', ids, target: pick.id, why: 'focus' });
        for (const id of ids) used.add(id);
      }
    }

    // 3. The flankers flank only while the ring is the bot's and no enemy is near it;
    // otherwise they contest it with the holders.
    const safe = match.capture[0]?.owner === side && !foes.some((e) => distTo(e, geo.site) <= geo.r + SAFE_NEAR); // flankers exist with one point only
    for (const t of fighting) {
      const m = mem.get(t.id);
      if (!safe && m.role === 'flank') { m.role = 'contest'; m.goal = null; m.fails = 0; }
      else if (safe && m.role === 'contest' && m.home === 'flank') { m.role = 'flank'; m.goal = null; m.fails = 0; }
    }

    // 4. Every tank on its way, holding, or doing something: a new goal when the old one failed.
    const skip = rng() < SKIP;
    for (const t of mine) {
      if (used.has(t.id) || orders.length >= MAX_ORDERS) continue;
      const m = mem.get(t.id);
      const goalOk = m.goal && m.kind === m.role;
      // A holder (or contester) chasing a fight too far off the ring goes back to its slot.
      if (t.target !== null && (m.role === 'hold' || m.role === 'contest') && distTo(t, siteOf(m)) > siteOf(m).r + HOLD_LEASH) {
        if (sendHome(match, t, m, 'leash')) used.add(t.id);
        continue;
      }
      if (t.target !== null) {
        // Busy fighting. A flanker chasing an enemy that is now among more of its own than
        // it has friends near gives up and goes back to its flank.
        const e = foes.find((k) => k.id === t.target);
        if (m.role === 'flank' && e && !inRange(t, e) && harassTarget(t, [e], mine) === null) {
          if (sendHome(match, t, m, 'recall')) used.add(t.id);
          continue;
        }
        m.lastX = t.x; m.lastZ = t.z; m.lastAt = now;
        continue;
      }
      if (t.path && !goalOk) {
        // On its way to the goal of an old role (it pulled back, or went to contest the ring).
        if (sendHome(match, t, m, 'goal')) used.add(t.id);
        continue;
      }
      if (t.path) {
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
        // (a choke met head on) the tank that is not holding the ring first stands for a
        // few seconds: standing idle, it is made to give way (match.js), so the others get
        // through, instead of both sides of the jam pushing again for ever.
        if (m.role !== 'hold' && m.role !== 'contest') {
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
        continue;
      }
      // There. A flanker with nothing in sight moves on: after an enemy, or to a new flank point.
      if (m.role !== 'flank') continue;
      const near = foes.filter((e) => distTo(e, t) <= SIGHT);
      if (near.length) { m.quietSince = null; continue; }
      m.quietSince ??= now;
      if (now - m.quietSince < QUIET_TIME || skip) continue;
      m.quietSince = null;
      const prey = harassTarget(t, foes, mine);
      if (prey) {
        orders.push({ type: 'attack', ids: [t.id], target: prey.id, why: 'harass' });
        used.add(t.id);
      } else {
        m.flankStep++; m.fails = 0;
        if (sendHome(match, t, m, 'patrol')) used.add(t.id);
      }
    }
    return orders.splice(0, MAX_ORDERS);
  }

  /** The memory of a tank new to the bot (bought): the group that needs it (see the header). */
  function joinGroup(mine) {
    if (!geo.multi) return fresh('hold', mem.size);
    const n = [0, 0];
    for (const t of mine) { const m = mem.get(t.id); if (m && m.role !== 'retreat') n[m.point]++; }
    const g = n[0] - groupSize[0] <= n[1] - groupSize[1] ? 0 : 1;
    return fresh('hold', n[g], g);
  }

  /** The buy order of this think, or null (see the header). */
  function buyOrder(match, mine) {
    if (mine.length >= RULES.unitCap) return null;
    const money = match.money?.[side] ?? 0;
    let lights = 0, heavies = 0, hp = 0, foeHp = 0;
    for (const t of mine) { if (t.kind === 'heavy') heavies++; else lights++; hp += t.hp; }
    for (const t of match.tanks) if (t.side === foe && t.hp > 0) foeHp += t.hp;
    let kind = heavies * (hp < LOSING * foeHp ? 1 : MIX) < lights ? 'heavy' : 'light';
    if (!mine.length && !canAfford(money, kind)) kind = 'light';
    const reserve = mine.length && match.time >= RESERVE_AFTER ? RESERVE : 0;
    if (!canAfford(money - reserve, kind) || !spawnSpot(match, side, kind)) return null;
    return { type: 'buy', kind, why: 'buy' };
  }

  /** The nearest enemy within HARASS_RANGE that is not among more of its own than `t` has friends near. */
  function harassTarget(t, foes, mine) {
    const friends = mine.filter((k) => distTo(k, t) <= FRIENDS_NEAR).length; // t included
    let best = null, bestD = HARASS_RANGE;
    for (const e of foes) {
      const d = distTo(e, t);
      if (d > bestD) continue;
      const guards = foes.filter((k) => distTo(k, e) <= FRIENDS_NEAR).length; // e included
      if (guards > friends) continue;
      best = e; bestD = d;
    }
    return best;
  }

  function fail(m, now) {
    m.fails++;
    if (m.fails >= MAX_FAILS && m.goal) {
      bad.push({ x: m.goal.x, z: m.goal.z, until: now + BAD_TIME });
      m.fails = 0;
      if (m.role === 'flank') m.flankStep++;
      else m.slot++;
    }
  }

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
        if (m.role === 'flank') m.flankStep++;
        else m.slot++;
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
      : o.type === 'buy' ? orderBuy(match, bot.side, o.kind) : orderAttack(match, bot.side, o.ids, o.target);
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
      const gone = (id) => !match.tanks.some((t) => t.id === id && t.hp > 0);
      while (queue.length && ((queue[0].ids && queue[0].ids.every(gone)) || (queue[0].type === 'attack' && gone(queue[0].target)))) queue.shift();
      if (!queue.length || credit < every) return null;
      if (match.plans.queue.length && waited < 10) { waited++; return null; }
      waited = 0;
      credit -= every;
      return carry(match, queue.shift());
    },
  };
}

function midpoint(a, b) { return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }; }
function distTo(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
function round(v) { return Math.round(v * 100) / 100; }
function nearXZ(match, t) {
  const p = nearestDrivable(match.nav, t.x, t.z, 8);
  return p ? [p.x, p.z] : [t.x, t.z];
}
