// The computer and the Condor (issue #375; wiki Spec-2026-12-22-condor-design, "The computer opponent"): hand-written rules, part of bot.js's think. Pure and
// deterministic: no randomness of its own. It goes by what its side has seen, never by where an unseen unit or a drone's target is.
//   - Buy (bomberBuy): once it has seen two enemy turrets, or three enemy units standing together, and has the truck and one more drone to spare (300K); at most one,
//     hard two; with its wheeled extension and a loadout that allows it. With ESCORT fighting units and ahead it saves for it, and for the next drone (bomberSaves).
//   - Launch (bomberStep): at the largest group (GROUP or more within GROUP_R m) that has stood still STILL s in sight, else at a turret or the Plant it has seen; never where an own unit is
//     within SAFE m of the place, never at the HQ. On normal and hard the route bends round the Hares, Geckos and Mantises it has seen (routeFor: the least metres in their reach).
//   - The truck stands `backOf` m behind its line, so that what fights that line is past its nearest reach (issue #446), and APART m from own units. A loaded one goes to where it reaches
//     the first target it knows, no nearer than it may launch from: forwards never past LINE m behind the line, backwards as far as its base.
//   - An empty truck buys its next drone where it is while it still has a reason to launch, and keeps its place behind the line, without going to a target, until it is loaded.
//   - Against one (bomberDodge): own units near the way ahead of a drone it is shown drive out sideways, sooner on a higher difficulty (REACT); Hares and Geckos near its way go for it.
//     The page tells a player no more than that: how long the drone still flies it knows only from the dive, or from the moment the warning began.

import { RULES } from './rules.js';
import { KINDS, isBomber } from './kinds.js';
import { liveCount, ownedCount } from './match.js';
import { pendingCount } from './build.js';
import { finishedOf } from './structures.js';
import { allows } from './loadout.js';
import { checkLaunch, maySeePlace, routeLength, routePoints, shownTo } from './bomber.js';
import { diveOf } from './uav.js';
import { visibleTo } from './vision.js';
import { hqGap } from './hq.js';

export const STILL = 3; // seconds a group must have stood still
export const GROUP = 2, GROUP_BUY = 3; // units of a group worth a drone, and of one worth the truck
export const GROUP_R = 9; // metres from the middle of a group to its members
export const SAFE = 18; // metres from the place to the nearest own unit
export const LINE = 20; // metres behind its line the loaded truck stays at least
export const backOf = () => Math.max(LINE, RULES.bomber.reachMin - 15); // metres behind its line it stands: an enemy that fights its line, 21 m or more past it, is in reach
const HOME = 16; // metres in front of the middle of its HQ it stands at least
export const ESCORT = 5, AHEAD = 2, SAVE_FROM = 100000; // units with a gun it has before it saves for a Condor (without saving the mix spends everything: it never has 300K)
export const APART = 18; // metres from own units
export const REACT = { easy: 3, normal: 4.5, hard: 6 }; // seconds before it lands that its units begin to move (of the warnTime they are shown it at least)
const REACH_IN = 6; // metres inside its nearest and its furthest reach it places itself
const MOVE_ON = 25, RESEND = 8; // metres its spot must move, and seconds between two move orders of a truck
const MOVED = 1.5; // metres a unit may shift and still stand
const CLEAR = 7; // metres past the blast a unit drives
const HUNT = 45; // metres from the drone's way a Hare or a Gecko goes for it
const ASIDE = [0, 20, -20, 40, -40]; // metres beside the line between the bases it may stand
const BENDS = [12, 24, 36, 48, 60, 72]; // metres beside the straight line it tries a bend at

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round = (v) => Math.round(v * 100) / 100;
const TURRETS = new Set(['gunTurret', 'rocketTurret']);

/** The rules' state of one bot. */
export const createBomberBrain = () => ({ still: new Map(), group: false, spot: new Map(), sent: new Map(), shown: new Map(), dodged: new Map() });

/** The enemy buildings `side` has seen that are worth a drone: the turrets first, then the Plants. */
function buildingsOf(match, side) {
  const all = match.structures.filter((b) => b.side !== side && b.seen?.[side] && !b.ruin && !b.replaced);
  return [...all.filter((b) => TURRETS.has(b.kind)), ...all.filter((b) => b.kind === 'plant')];
}

/** The groups of enemies that have stood `least` s in sight, within `r` m of one of them, the largest first: [{x, z, n}]. */
function groupsOf(s, now, least = STILL, r = GROUP_R) {
  const still = [...s.still.values()].filter((e) => now - e.since >= least);
  const out = [];
  for (const a of still) {
    const near = still.filter((b) => dist(a, b) <= r);
    if (near.length < GROUP) continue;
    out.push({ x: near.reduce((v, b) => v + b.x, 0) / near.length, z: near.reduce((v, b) => v + b.z, 0) / near.length, n: near.length, id: a.id });
  }
  return out.sort((a, b) => b.n - a.n || a.id - b.id);
}

/** What the rules remember of the enemies in sight (`seenNow`), once a think. */
export function bomberSaw(s, seenNow, now) {
  const seen = new Map(seenNow.map((e) => [e.id, e]));
  for (const id of [...s.still.keys()]) if (!seen.has(id)) s.still.delete(id);
  for (const e of seenNow) {
    const m = s.still.get(e.id);
    if (!m || dist(m, e) > MOVED) s.still.set(e.id, { id: e.id, x: e.x, z: e.z, since: now });
  }
  if (!s.group && groupsOf(s, now, 0.5, RULES.bomber.blastRadius)[0]?.n >= GROUP_BUY) s.group = true;
}

/** Whether the bot has a reason for a Condor: two turrets seen, or three units standing together. */
const reason = (s, match, side) => s.group || match.structures.filter((b) => b.side !== side && b.seen?.[side] && !b.ruin && TURRETS.has(b.kind)).length >= 2;

/** Whether the bot of `side` buys a Condor now: a buy order, or null. `spare` the money it may spend. */
export function bomberBuy(s, match, side, spare, difficulty) {
  if (spare < RULES.cost.bomber + RULES.bomber.droneCost) return null;
  if (ownedCount(match, side, 'bomber') >= Math.min(KINDS.bomber.max, difficulty === 'hard' ? 2 : 1) || !reason(s, match, side)) return null;
  if (liveCount(match, side) + pendingCount(match, side) >= RULES.unitCap || !finishedOf(match, side, 'extWheeled') || !allows(match.loadouts?.[side] ?? null, 'bomber')) return null;
  return { type: 'buy', kind: 'bomber', why: 'condor' };
}

/** Whether the mix's unit buys wait, so that a Condor or an empty one's next drone can be paid (`fighters`: its units with a gun, `foes`: the enemy's it knows of, `calm`:
 * no enemy near its HQ): only with ESCORT of them, AHEAD more than the enemy shows, and SAVE_FROM in hand, as for the Rhino (bot.js): a side that saves while it is behind loses. */
export function bomberSaves(s, match, side, { fighters, foes, calm }, difficulty) {
  if (fighters < ESCORT || fighters < foes + AHEAD || !calm || match.money[side] < SAVE_FROM || !reason(s, match, side) || !allows(match.loadouts?.[side] ?? null, 'bomber') || !finishedOf(match, side, 'extWheeled')) return false;
  if (match.tanks.some((t) => t.side === side && t.hp > 0 && isBomber(t.kind) && !t.aboard && !(t.load > 0))) return true;
  return ownedCount(match, side, 'bomber') < Math.min(KINDS.bomber.max, difficulty === 'hard' ? 2 : 1);
}

/** The reach of an enemy unit that can shoot the drone down, 0 for the others. */
const reachOn = (kind) => (kind === 'buggy' ? RULES.buggy.droneReach : kind === 'laser' ? RULES.laser.droneReach : kind === 'airdefence' ? RULES.airdefence.radius : 0);

/** Metres of the route from `from` to `to` over `bend` within the reach of `guards` [{x, z, r}]. */
function exposure(from, to, bend, guards) {
  const pts = routePoints(from, to, bend);
  let sum = 0;
  for (let i = 1; i < pts.length; i++) for (const g of guards) if (Math.hypot(pts[i].x - g.x, pts[i].z - g.z) <= g.r) sum += pts[i].s - pts[i - 1].s;
  return sum;
}

/** The bend {x, z} (null: straight) of the route with the least metres in the reach of `guards`, the shortest of equals. */
export function routeFor(from, to, guards) {
  let best = null, bestE = exposure(from, to, null, guards);
  if (!(bestE > 0)) return null;
  const dx = to.x - from.x, dz = to.z - from.z, l = Math.hypot(dx, dz) || 1;
  for (const off of BENDS) for (const k of [0.5, 0.35, 0.65]) for (const turn of [1, -1]) {
    const p = { x: from.x + dx * k - dz / l * off * turn, z: from.z + dz * k + dx / l * off * turn };
    if (routeLength(from, to, p) > RULES.bomber.routeMax) continue;
    const e = exposure(from, to, p, guards);
    if (e < bestE - 1) { best = p; bestE = e; }
  }
  return best && { x: round(best.x), z: round(best.z) };
}

/** The Condors' orders this think (as bot_kestrel.js kestrelStep; `known` the enemies as last seen, `spare` the money it may spend). */
export function bomberStep(s, match, { side, geo, mine, fighting, known, used, usable, orders, max, spare, difficulty }) {
  const trucks = mine.filter((t) => isBomber(t.kind));
  for (const id of [...s.spot.keys()]) if (!trucks.some((t) => t.id === id)) s.spot.delete(id);
  if (!trucks.length) return;
  const now = match.time, rule = RULES.bomber;
  const others = mine.filter((t) => !isBomber(t.kind));
  const guards = difficulty === 'easy' ? [] : known.filter((e) => reachOn(e.kind) > 0).map((e) => ({ x: e.x, z: e.z, r: reachOn(e.kind) }));
  const targets = [...groupsOf(s, now), ...buildingsOf(match, side)];
  const safe = (p) => match.tanks.every((t) => t.side !== side || t.hp <= 0 || dist(t, p) >= SAFE);
  const foeHqs = match.structures.filter((b) => b.kind === 'hq' && b.side !== side && b.seen?.[side]);
  const good = targets.filter((p) => safe(p) && foeHqs.every((b) => hqGap(b, p.x, p.z) > 0));
  const flight = rule.openTime + rule.routeMax / rule.flySpeed + 4; // s from an order until its drone has landed at the latest
  for (const [key, at] of s.sent) if (now - at > flight) s.sent.delete(key);

  for (const t of trucks) {
    if (orders.length >= max || used.has(t.id) || t.launch) continue;
    if (!t.aboard) {
      if (!(t.load > 0) && spare >= rule.droneCost && reason(s, match, side)) { orders.push({ type: 'load', id: t.id, why: 'condor-load' }); spare -= rule.droneCost; }
      if (orders.length >= max) continue;
    }
    const at = t.aboard && good.find((p) => ![...s.sent.keys()].some((k) => Math.hypot(k.x - p.x, k.z - p.z) < rule.blastRadius) && checkLaunch([t], side, p, maySeePlace(match, side, p.x, p.z)).ok);
    if (at) {
      const bend = routeFor(t, at, guards);
      s.sent.set({ x: at.x, z: at.z }, now);
      used.add(t.id);
      orders.push({ type: 'launch', x: round(at.x), z: round(at.z), ...(bend && { bend }), ids: [t.id], why: 'condor-launch' });
      continue;
    }
    // Its place: backOf m behind the line, or, loaded, the nearest to it from where it reaches the first target it can (nearReach, farReach).
    const along = (p) => (p.x - geo.own.x) * geo.ux + (p.z - geo.own.z) * geo.uz, across = (p) => (p.x - geo.own.x) * geo.nx + (p.z - geo.own.z) * geo.nz;
    let front = along(geo.site);
    for (const u of fighting) front = Math.max(front, along(u));
    const k = Math.max(HOME, front - backOf()), most = Math.max(HOME, front - LINE);
    const spot = (at, v) => ({ x: geo.own.x + geo.ux * at + geo.nx * v, z: geo.own.z + geo.uz * at + geo.nz * v });
    const apart = (p) => others.every((u) => dist(u, p) >= APART) && trucks.every((u) => u === t || dist(s.spot.get(u.id) ?? u, p) >= APART);
    const m = s.spot.get(t.id), nearReach = rule.reachMin + REACH_IN, farReach = rule.reachMax - REACH_IN;
    const serves = (p, goal) => { const d = dist(p, goal); return d >= nearReach - 0.1 && d <= farReach + 0.1; };
    let want = null;
    if (t.aboard) for (const goal of good) {
      const a = along(goal), c = across(goal), spots = [];
      for (const v of ASIDE) {
        const far = Math.sqrt(farReach ** 2 - (c - v) ** 2), close = Math.sqrt(Math.max(0, nearReach ** 2 - (c - v) ** 2)); // metres along to the target at most and at least, from that far aside
        const at = Math.min(Math.max(k, a - far), a - close); // NaN: too far aside
        if (at >= HOME && at <= most) spots.push(spot(at, v));
      }
      if (!spots.length) continue;
      want = m && dist(m, spots[0]) <= MOVE_ON && serves(m, goal) && apart(m) ? m : spots.find(apart) ?? spots[0];
      break;
    }
    if (!want) {
      const spots = ASIDE.map((v) => spot(k, v));
      want = m && dist(m, spots[0]) <= MOVE_ON && apart(m) ? m : spots.find(apart) ?? spots[0];
    }
    if (dist(t, want) > 6) move(t, want, 'condor-place');
  }

  function move(t, want, why) {
    const m = s.spot.get(t.id);
    if (m && now - m.at < RESEND || t.path) return;
    const q = usable(match, t, want, 14);
    if (!q || dist(q, t) < 6) return;
    s.spot.set(t.id, { x: q.x, z: q.z, at: now });
    used.add(t.id);
    orders.push({ type: 'move', ids: [t.id], x: round(q.x), z: round(q.z), why, kind: 'bomber' });
  }
}

/**
 * Own units out of the way of a Condor's drone (see the header): move orders on `orders`; returns the ids that are dodging or hunting now, which the other rules leave alone.
 */
export function bomberDodge(s, match, { side, mine, usable, orders, max, difficulty }) {
  const now = match.time, rule = RULES.bomber, drones = (match.drones ?? []).filter((d) => d.kind === 'bomber' && d.side !== side && d.phase === 'fly' && shownTo(match, side, d));
  for (const [id, until] of s.dodged) if (now >= until) s.dodged.delete(id);
  for (const id of [...s.shown.keys()]) if (!drones.some((d) => d.id === id)) s.shown.delete(id);
  for (const d of drones) {
    if (!s.shown.has(d.id)) s.shown.set(d.id, { at: now, lands: visibleTo(match, side, d.x, d.z) ? Infinity : now + rule.warnTime }); // shown over ground it does not see: the warning, so it knows when it lands
    const { at, lands } = s.shown.get(d.id), dive = diveOf(d, now);
    const left = dive > 0 ? rule.diveRun * (1 - dive) / rule.flySpeed : Math.min(rule.warnTime, lands - now);
    if (now - at < rule.warnTime - REACT[difficulty] - 1e-6 && !(dive > 0 && left <= REACT[difficulty])) continue;
    const ux = Math.cos(d.heading), uz = Math.sin(d.heading), run = Math.max(0, left) * rule.flySpeed;
    const known = dive > 0 || lands < Infinity; // where it lands, near enough; else anywhere on its way
    const groups = [[], []];
    for (const t of mine) {
      if (s.dodged.has(t.id) || (t.deploy === 2 && KINDS[t.kind].antiAir)) continue; // a deployed Mantis shoots
      const a = (t.x - d.x) * ux + (t.z - d.z) * uz, b = -(t.x - d.x) * uz + (t.z - d.z) * ux; // metres ahead, and beside its way
      const near = Math.hypot(known ? a - run : a - Math.max(0, Math.min(run, a)), b), need = rule.blastRadius + (RULES[t.kind].bodyRadius ?? 3);
      if (near < need + 2) groups[b >= 0 ? 0 : 1].push({ t, a, b });
      else if (reachOn(t.kind) > 0 && t.kind !== 'airdefence' && Math.abs(b) <= HUNT && Math.abs(b) > reachOn(t.kind) * 0.7 && a > 0 && a < run && orders.length < max) {
        const p = usable(match, t, { x: t.x + uz * Math.sign(b) * (Math.abs(b) - 15), z: t.z - ux * Math.sign(b) * (Math.abs(b) - 15) });
        if (!p) continue;
        orders.push({ type: 'move', ids: [t.id], x: round(p.x), z: round(p.z), why: 'condor-hunt', kind: 'dodge' });
        s.dodged.set(t.id, now + left);
      }
    }
    for (const g of groups) {
      if (!g.length || orders.length >= max) continue;
      const sign = g === groups[0] ? 1 : -1;
      const a = g.reduce((v, k) => v + k.a, 0) / g.length, out = rule.blastRadius + CLEAR + 4 * Math.sqrt(g.length);
      const p = usable(match, g[0].t, { x: d.x + ux * a - uz * out * sign, z: d.z + uz * a + ux * out * sign }, 14);
      if (!p) continue;
      orders.push({ type: 'move', ids: g.map((k) => k.t.id), x: round(p.x), z: round(p.z), why: 'condor-dodge', kind: 'dodge' });
      for (const k of g) s.dodged.set(k.t.id, now + left + 1);
    }
  }
  return new Set(s.dodged.keys());
}
