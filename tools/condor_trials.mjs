// The Condor's trial fights (issue #375; wiki Spec-2026-12-22-condor-design, "Trial fights"), run by `node tools/balance.mjs --condor [seeds]`.
// Every trial runs in the real sim on open, flat ground, half of the seeds with the sides changed over (odd seeds: the Condor in the east, and the
// other side's units first in match.tanks). condorTrials(arena, seeds) gives one row a trial: {id, name, want, value, ok}. The whole matches between
// two computers (trial i) are condorDuels; the HQ alone (trial j) condorAtHq.

import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, orderMove, placeStartHq, stepMatch } from '../src/sim/match.js';
import { hasGun, orderAttack } from '../src/sim/combat.js';
import { UNIT_KINDS, hasDrones, isBomber } from '../src/sim/kinds.js';
import { addStructure, footprint, hqOf } from '../src/sim/structures.js';
import { checkLaunch, maySeePlace, orderLaunch, shownTo } from '../src/sim/bomber.js';
import { emptyOf, orderLoad } from '../src/sim/loading.js';
import { dronesFor, orderDrone, readyOf, waitingOf } from '../src/sim/uav.js';
import { seesTank } from '../src/sim/vision.js';
import { routeFor } from '../src/sim/bot_bomber.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { RULES } from '../src/sim/rules.js';
import { mulberry32 } from '../src/sim/rng.js';

const B = () => RULES.bomber;
const CLOSE = () => B().reachMin + 5; // metres a raid starts from unless it says so: past the nearest reach, whichever way the truck is shaken
const REACHES = () => [B().reachMin + 2, Math.round((B().reachMin + B().reachMax) / 2), B().reachMax - 2]; // near, middle and far
const share = (n, of) => Math.round((100 * n) / of);

/** A match with the Condor's side `w`: `at(along, across)` metres from the middle of `arena`, along towards the enemy. */
export function field(arena, seed) {
  const m = createMatch(arena.level, buildNavGrid(arena.level), { mode: 'sandbox', seed }), dir = seed % 2 ? -1 : 1, jitter = mulberry32(seed * 7919 + 13);
  m.tanks = [];
  const at = (along, across) => ({ x: arena.x + dir * along, z: arena.z + across });
  const add = (side, kind, along, across, shake = 1) => {
    const p = at(along + (jitter() * 2 - 1) * shake, across + (jitter() * 2 - 1) * shake);
    const t = createTank({ id: m.nextId++, side, kind, ...p, heading: (side === 0) === (dir > 0) ? 0 : Math.PI });
    if (kind === 'bomber' || kind === 'airdefence' || kind === 'uav') { t.deploy = 2; t.unfold = 1; }
    if (seed % 2) m.tanks.unshift(t); else m.tanks.push(t);
    return t;
  };
  return { m, at, add, dir };
}

/**
 * One drone from `d` m at the middle of `targets` [[kind, along, across]] (from that point), with `guards` the same; `flee` {after}: the targets drive away that many
 * seconds after the drone is shown to them. `bend`: round the guards (bot_bomber.js routeFor). {through, dead (targets), hurt, shown (s before it lands)}
 */
export function raid(arena, { d = CLOSE(), targets, guards = [], flee = null, bend = false }, seed) {
  const { m, at, add } = field(arena, seed), c = add(0, 'bomber', -d / 2, 0, 0), T = at(d / 2, 0);
  const foes = targets.map(([k, a, b]) => add(1, k, d / 2 + a, b, 0.5)), g = guards.map(([k, a, b]) => add(1, k, d / 2 + a, b, 0.5));
  for (const t of foes) { t.reload = 1e9; if (t.kind === 'airdefence') { t.deploy = 0; t.unfold = 0; } } // a target drives: packed
  const route = bend ? routeFor(c, T, g.map((t) => ({ x: t.x, z: t.z, r: RULES[t.kind].droneReach ?? RULES.airdefence.radius }))) : null;
  const r = checkLaunch(m.tanks, 0, { ...T, bend: route }); // no spotter in the field (the targets would drive at it): the place was seen a moment ago
  if (!r.ok) throw new Error(`launch refused: ${r.reason}`);
  c.launch = { ...T, bend: r.bend };
  let shownAt = null, fled = false, through = true, over = false, left = 0;
  while (!over && m.time < 30) {
    stepMatch(m);
    const drone = m.drones[0];
    if (drone && shownAt === null && shownTo(m, 1, drone)) { shownAt = m.time; left = drone.t0 + drone.flight - m.time; }
    if (flee && shownAt !== null && !fled && m.time >= shownAt + flee.after - 1e-6) {
      fled = true;
      foes.forEach((t, i) => { const s = t.z >= T.z ? 1 : -1; orderMove(m, 1, [t.id], t.x + i, t.z + s * 40); });
    }
    for (const e of drainEvents(m)) { if (e.type === 'droneDown') through = false; if (e.type === 'bombBlast') over = true; }
  }
  return { through, dead: foes.filter((t) => t.hp <= 0).length, hurt: Math.max(...foes.map((t) => 1 - Math.max(0, t.hp) / RULES[t.kind].hp)), shown: left };
}

/**
 * One truck that stays where it is, with `more` drones to buy after the one it brings, at targets that stay put: it launches at them (`aim` picks the place) as soon as its
 * rail is up, and buys the next as soon as the last one left. Side 0 sees everything. {fell: [seconds from its first order until each was destroyed], sent, time}
 */
function siege(m, c, foes, more, aim) {
  const alive = (b) => (b.kind in RULES.structure ? !b.ruin && b.hp > 0 : b.hp > 0), fell = new Map();
  m.money[0] = more * B().droneCost;
  let sent = 0, last = false;
  while (m.time < 240) {
    const left = foes.filter(alive);
    for (const b of foes) if (!alive(b) && !fell.has(b)) fell.set(b, Math.round(m.time));
    if (!left.length) break;
    if (c.aboard && !c.launch) {
      const p = aim(left), r = checkLaunch([c], 0, p); // no spotter in the field: the place was seen a moment ago
      if (!r.ok) throw new Error(`launch refused: ${r.reason}`);
      c.launch = { x: p.x, z: p.z, bend: null }; sent++;
    } else if (!c.aboard && !c.load && !orderLoad(m, 0, c.id).ok) { // no money left: until its last drone is spent
      if (last && !m.drones.length && !m.shells.length) break;
      last = true;
    }
    stepMatch(m); drainEvents(m);
  }
  return { fell: [...fell.values()], sent, time: m.time };
}

/** A Condor with `more` drones to buy at two Badgers `gap` m apart with `guards` beside them (siege). */
export function badgers(arena, guards, seed, more = 1, gap = 24) {
  const { m, at, add } = field(arena, seed), d = CLOSE(), c = add(0, 'bomber', -d / 2, 0, 0);
  const towers = [-1, 1].map((s) => { const p = at(d / 2, s * gap / 2), b = addStructure(m, 1, 'gunTurret', footprint(m.level, 'gunTurret', p.x, p.z, 0), { cost: 0, buildTime: 0 }); b.built = 1; b.hp = RULES.structure.gunTurret.hp; b.powered = true; b.seen = [true, true]; return b; });
  for (const [k, a, b] of guards) add(1, k, d / 2 + a, b, 0.5).reload = 1e9;
  return siege(m, c, towers, more, (left) => left[0]);
}

/** The same at a group of `n` `kind`s side by side, `step` m between their middles, that stays put: each drone at the place with the most of them near. */
export function group(arena, kind, n, seed, more, step = 8) {
  const { m, add } = field(arena, seed), d = CLOSE(), c = add(0, 'bomber', -d / 2, 0, 0);
  const foes = Array.from({ length: n }, (_, i) => add(1, kind, d / 2, (i - (n - 1) / 2) * step, 0.5));
  for (const t of foes) t.reload = 1e9;
  const near = (p, left) => left.filter((t) => Math.hypot(t.x - p.x, t.z - p.z) <= B().blastRadius * 0.7).length;
  return siege(m, c, foes, more, (left) => left.flatMap((a) => left.map((b) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }))).reduce((p, q) => (near(q, left) > near(p, left) ? q : p)));
}

/** Kestrel `t` as a player plays it (#396: nothing leaves by itself): each drone ready goes at the nearest enemy its side sees within reach that still needs one, and an empty rack is bought again while there is money. */
export function playKestrel(m, t) {
  if (emptyOf(m, t)) orderLoad(m, t.side, t.id);
  if (readyOf(m, t) <= 0) return;
  const seen = m.tanks.filter((e) => e.side !== t.side && e.hp > 0 && seesTank(m, t.side, e)).map((e) => ({ e, d: Math.hypot(e.x - t.x, e.z - t.z) })).filter((k) => k.d <= RULES.uav.strikeRange).sort((a, b) => a.d - b.d);
  for (const { e } of seen) for (let n = dronesFor(m, t.side, e) - waitingOf(m, t.side).filter((o) => o.target === e.id).length; n > 0; n--) if (!orderDrone(m, t.side, { target: e.id, ids: [t.id] }).ok) return;
}

/** A fight to the end between `sides` of [kinds] at `gap` m: gun units attack the nearest, a Kestrel stands `back` m behind and strikes at the nearest it sees (playKestrel), a Condor there launches at the best group it may (its side has the money for `spare` more drones, or as many full racks of a Kestrel (both 100K), bought as soon as the last one left). `holds`: that side's guns stand where they are and fire at what comes. `first`: side 0's guns wait up to 10 s for its first drone to land, as a player would. `tick(m)`: called every step (the Vulture's trials). The winner, or null. */
export function battle(arena, sides, seed, { gap = 70, back = 50, spare = [0, 0], holds = null, first = false, tick = null } = {}) {
  const { m, add } = field(arena, seed);
  m.money = spare.map((n) => n * B().droneCost);
  sides.forEach((kinds, side) => {
    const sign = side ? 1 : -1, guns = kinds.filter((k) => hasGun(k)), rest = kinds.filter((k) => !hasGun(k));
    guns.forEach((k, i) => add(side, k, sign * gap / 2, (i - (guns.length - 1) / 2) * 9, 2));
    rest.forEach((k, i) => add(side, k, sign * (gap / 2 + (guns.length ? back : 0)), (i - (rest.length - 1) / 2) * 20, 2));
  });
  const live = (s) => m.tanks.filter((t) => t.side === s && t.hp > 0);
  while (live(0).length && live(1).length && m.time < 180) {
    for (const t of m.tanks) {
      if (t.hp <= 0) continue;
      const foes = live(1 - t.side);
      if (isBomber(t.kind)) {
        if (!t.aboard) { orderLoad(m, t.side, t.id); continue; }
        if (t.launch || Math.round(m.time / SIM_DT) % 15) continue;
        const best = foes.filter((e) => e.speed < 1 || foes.length === 1).map((e) => ({ x: e.x, z: e.z, n: foes.filter((o) => Math.hypot(o.x - e.x, o.z - e.z) < 9).length })).filter((p) => live(t.side).every((o) => Math.hypot(o.x - p.x, o.z - p.z) >= 18) && checkLaunch([t], t.side, p, maySeePlace(m, t.side, p.x, p.z)).ok).sort((a, b) => b.n - a.n)[0];
        if (best) orderLaunch(m, t.side, { x: best.x, z: best.z, ids: [t.id] });
        continue;
      }
      if (hasDrones(t.kind)) { if (!(Math.round(m.time / SIM_DT) % 15)) playKestrel(m, t); continue; }
      if (!hasGun(t.kind) || t.side === holds || (first && t.side === 0 && m.time < 10 && (m.time < 1 || m.drones.some((d) => d.kind === 'bomber'))) || (t.target !== null && m.tanks.some((o) => o.id === t.target && o.hp > 0)) || !foes.length) continue;
      orderAttack(m, t.side, [t.id], foes.reduce((a, b) => (Math.hypot(a.x - t.x, a.z - t.z) <= Math.hypot(b.x - t.x, b.z - t.z) ? a : b)).id);
    }
    tick?.(m);
    stepMatch(m); drainEvents(m);
  }
  const s = [live(0).length, live(1).length];
  return s[0] && !s[1] ? 0 : s[1] && !s[0] ? 1 : null;
}

/** Two Condors that only ever fly at the enemy HQ, unopposed, for a whole match with the money of one: {damage, drones}. */
export function condorAtHq(level) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  placeStartHq(m, 0); placeStartHq(m, 1);
  m.tanks = [];
  const own = hqOf(m, 0), foe = hqOf(m, 1), hp = foe.hp, l = Math.hypot(own.x - foe.x, own.z - foe.z), u = { x: (own.x - foe.x) / l, z: (own.z - foe.z) / l };
  foe.seen = [true, true];
  let money = RULES.startMoney - RULES.structure.extWheeled.cost, drones = 0, trucks = 0;
  while (m.time < RULES.matchTime) {
    money += RULES.income * SIM_DT;
    if (trucks < 2 && m.time > RULES.structure.extWheeled.buildTime + RULES.buildTime.bomber * (trucks + 1) && money >= RULES.cost.bomber) {
      money -= RULES.cost.bomber; trucks++;
      const b = baseOf(level, 0);
      m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'bomber', x: b.x - u.x * 22, z: b.z - u.z * 22 + trucks * 8, heading: 0 }));
    }
    m.money[0] = money;
    for (const t of m.tanks) {
      if (Math.round(m.time / SIM_DT) % 15) break;
      if (!t.aboard) { if (orderLoad(m, 0, t.id).ok) money -= B().droneCost; continue; }
      if (t.launch) continue;
      if (Math.hypot(t.x - foe.x, t.z - foe.z) <= B().reachMax) { if (orderLaunch(m, 0, { x: foe.x, z: foe.z, ids: [t.id] }).ok) drones++; } else if (!t.path) orderMove(m, 0, [t.id], foe.x + u.x * (B().reachMax - 6), foe.z + u.z * (B().reachMax - 6) + (t.id % 2 ? 6 : -6));
    }
    stepMatch(m); drainEvents(m);
  }
  return { damage: Math.round(hp - foe.hp), drones };
}

/** `seeds` whole matches between two computers in which one side may have Condors (seed odd: side 1): {n, wins (that side's), draws, time, bought, launched}. With `none` nobody may. */
export function condorDuels(level, seeds, { from = 1, difficulty = 'normal', none = false } = {}) {
  const out = { n: 0, wins: 0, draws: 0, time: 0, used: 0, usedWins: 0, launched: 0, down: 0 }, without = UNIT_KINDS.filter((k) => k !== 'bomber');
  for (let seed = from; seed < from + seeds; seed++) {
    const w = seed % 2, m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
    m.loadouts = [0, 1].map((s) => (s === w && !none ? null : without));
    const bots = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 2 + s + 1, difficulty })));
    while (!m.result && m.time < RULES.matchTime + 60) {
      for (const b of bots) b.step(m);
      stepMatch(m);
      for (const e of drainEvents(m)) if (e.kind === 'bomber') { if (e.type === 'droneLaunch') out.launched++; if (e.type === 'droneDown') out.down++; }
    }
    out.n++; out.time += m.time;
    const win = m.result?.winner ?? null, used = m.stats[w].boughtBy.bomber > 0;
    if (win === null) out.draws++; else if (win === w) out.wins++;
    if (used) { out.used++; if (win === w) out.usedWins++; }
  }
  out.time /= out.n;
  return out;
}

const of = (n, k) => Array(n).fill(k);
const PAIR = [['light', 0, -3.5], ['light', 0, 3.5]];

/** All fights but the whole matches: rows {id, name, want, value, ok}. */
const FOLDS = ['artillery', 'airdefence', 'uav', 'bomber'];
export function condorTrials(arena, seeds) {
  const rows = [], put = (id, name, want, value, ok) => rows.push({ id, name, want, value, ok });
  const many = (c) => Array.from({ length: seeds }, (_, i) => raid(arena, c, i + 1));
  const within = (v, a, b) => v >= a && v <= b;
  const still = share(many({ targets: PAIR }).filter((r) => r.dead === 2).length, seeds);
  put('a', 'two Jackals that stand: both destroyed', '100 %', `${still} %`, still === 100);
  for (const d of REACHES()) { const v = share(many({ d, targets: PAIR, flee: { after: 2 } }).filter((r) => r.dead > 0).length, seeds); put('a', `two Jackals that drive off 2 s after it is shown, from ${d} m: one or both destroyed`, '0 %', `${v} %`, v === 0); }
  const through = (c) => share(many({ targets: PAIR, ...c }).filter((r) => r.through).length, seeds);
  let v = 0;
  for (const d of REACHES()) { // what gets through does not depend on the distance (#446)
    v = through({ d, guards: [['buggy', 5, 0]] }); put('b', `a group with one Hare, from ${d} m: gets through`, '60-85 %', `${v} %`, within(v, 60, 85));
    v = through({ d, guards: [['buggy', 5, 0], ['buggy', -5, 0]] }); put('b', `a group with two Hares, from ${d} m: gets through`, '15-40 %', `${v} %`, within(v, 15, 40));
    v = through({ d, guards: [['airdefence', 12, 0]] }); put('b', `under a Mantis with four rockets, from ${d} m: gets through`, 'at most 20 %', `${v} %`, v <= 20);
    v = through({ d, guards: [['laser', 5, 0]] }); put('b', `a group with one Gecko, from ${d} m: gets through (no demand in the design)`, '-', `${v} %`, null);
    v = through({ d, guards: [['laser', 5, 0], ['laser', -5, 0]] }); put('b', `a group with two Geckos, from ${d} m: gets through (no demand in the design)`, '-', `${v} %`, null);
  }
  const fell = (guards) => Array.from({ length: seeds }, (_, i) => badgers(arena, guards, i + 1).fell.length);
  // The owner (22 December 2026) keeps the turrets as they are: no demand on c with Hares any more, the numbers stay in view.
  let f = fell([['buggy', -6, 4], ['buggy', -6, -4]]);
  v = share(f.filter((n) => n >= 1).length, seeds); put('c', 'truck and one more drone v two Badgers with two Hares: at least one falls (accepted as it is)', '-', `${v} %`, null);
  v = share(f.filter((n) => n === 2).length, seeds); put('c', 'the same: both fall (accepted as it is)', '-', `${v} %`, null);
  f = fell([]); v = share(f.filter((n) => n === 2).length, seeds); put('c', 'the same without the Hares: both fall', '100 %', `${v} %`, v === 100);
  // What a truck does that stays and buys on (22 December 2026): it brings one drone and has the money for three more. No demand in the design.
  const mid = (list) => list.sort((a, b) => a - b)[list.length >> 1], hares = [['buggy', -6, 4], ['buggy', -6, -4]];
  for (const [name, n, one] of [['two Badgers with two Hares', 2, (i, more) => badgers(arena, hares, i, more)], ['two Badgers alone', 2, (i, more) => badgers(arena, [], i, more)],
    ['three Bisons that stay put, 8 m apart', 3, (i, more) => group(arena, 'heavy', 3, i, more)], ['six Jackals that stay put, 8 m apart', 6, (i, more) => group(arena, 'light', 6, i, more)]]) for (const more of [2, 3]) {
    const all = Array.from({ length: seeds }, (_, i) => one(i + 1, more)), done = all.filter((k) => k.fell.length === n), first = all.filter((k) => k.fell.length);
    put('k', `one truck, ${more + 1} drones in all (${more} bought) v ${name}: all destroyed`, '-', `${share(done.length, seeds)} %${done.length ? `, after ${mid(done.map((k) => k.fell.at(-1)))} s and ${mid(done.map((k) => k.sent))} drones` : ''}; the first after ${first.length ? mid(first.map((k) => k.fell[0])) : '-'} s, ${(all.reduce((v, k) => v + k.fell.length, 0) / seeds).toFixed(1)} of ${n} on average`, null);
  }
  const line = { guards: [['buggy', -40, 0]] }, straight = through(line), bent = through({ ...line, bend: true });
  put('d', 'one Hare half way under the straight line: bent round it v straight over it', 'more often', `${bent} % v ${straight} %`, bent > straight);
  for (const d of REACHES()) {
    // The units that must fold first (Scorpion, Mantis, Kestrel, Condor) may be caught: the Condor is there for them (owner, 22 December 2026).
    const bad = UNIT_KINDS.filter((k) => !FOLDS.includes(k)).map((k) => [k, Math.max(...Array.from({ length: Math.min(8, seeds) }, (_, i) => raid(arena, { d, targets: [[k, 0, 0]], flee: { after: 0 } }, i + 1).hurt))]).filter(([, h]) => h > 0);
    put('e', `every unit that need not fold first and starts to drive when it is shown gets out, from ${d} m`, 'no harm', bad.length ? bad.map(([k, h]) => `${k} loses ${Math.round(100 * h)} %`).join(', ') : 'no harm', !bad.length);
  }
  const wins = (sides, o) => share(Array.from({ length: seeds }, (_, i) => battle(arena, sides, i + 1, o)).filter((w) => w === 0).length, seeds);
  for (const [k, n, name] of [['light', 6, 'Jackals'], ['lynx', 7, 'Lynxes'], ['heavy', 3, 'Bisons']]) { v = wins([of(2, 'bomber'), of(n, k)], { spare: [2, 0] }); put('f', `600K of Condors (two, two more drones) v ${n} ${name}, no escort: wins`, 'at most 30 %', `${v} %`, v <= 30); }
  const escort = ['buggy', ...of(3, 'light')], even = (name, o) => { v = wins([['bomber', ...escort], ['uav', ...escort]], { gap: 60, back: 25, ...o }); put('g', name, '40-60 %', `${v} %`, within(v, 40, 60)); };
  even('a Condor v a Kestrel, each with a Hare and three Jackals (560K a side), all attack at once: the Condor wins', {});
  even('the same, the Condor launches first and its escort waits for the drone', { first: true });
  even('the same, and the Kestrel\'s side holds its place', { first: true, holds: 1 });
  for (const back of [50, 80]) { // #446: what the long reach is for, the truck further behind its line (a Kestrel too); above, 25 m behind it, the reach makes no difference
    even(`the first, both trucks ${back} m behind their line`, { back });
    even(`the second, both trucks ${back} m behind their line`, { back, first: true });
    even(`the third, both trucks ${back} m behind their line`, { back, first: true, holds: 1 });
  }
  v = wins([['bomber', 'light'], of(5, 'buggy')]); put('h', 'opening, 300K: a Condor and a Jackal v five Hares: wins', 'at most 50 %', `${v} %`, v <= 50);
  v = wins([['bomber', 'light'], of(5, 'laser')]); put('h', 'opening, 300K: a Condor and a Jackal v five Geckos: wins', 'at most 50 %', `${v} %`, v <= 50);
  return rows;
}
