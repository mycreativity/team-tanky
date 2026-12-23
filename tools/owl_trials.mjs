// The Owl's trials (issue #403; wiki Spec-2026-12-22-radar-design, acceptance criteria), run by `node tools/balance.mjs --owl` and `--owl-duels`.
//   owlFight   one scripted fight at equal money: Vipers in ambush and a line of gun units, with an Owl behind them on one side and the Owl's price in fighting units on
//              the other. Both sides play by the same script, as a player would; the Owl's side also fires its Vipers at the contacts that stand.
//   owlDuel    a whole match between two computers of which side 0, side 1, both or neither may have an Owl: who won, how long it took, how long each Owl lived, the
//              missiles at contacts and what they did, the money spent, and how often an attack order was held to a place (combat.js pinChases).
// Pure functions of their seed; balance.mjs prints, and spreads the seeds over processes with --from.

import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { hasGun, orderAttack } from '../src/sim/combat.js';
import { UNIT_KINDS, isAmbush, isRadar } from '../src/sim/kinds.js';
import { isBuildingId } from '../src/sim/structures.js';
import { seesTank } from '../src/sim/vision.js';
import { orderContact } from '../src/sim/radar.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { createRadarBrain, radarSaw, radarStep } from '../src/sim/bot_radar.js';
import { RULES } from '../src/sim/rules.js';
import { field } from './condor_trials.mjs';

export const SIX = ['light', 'lynx', 'heavy', 'mortar', 'atgm', 'radar']; // a loadout that can use the Owl
export const ARMS = { none: [false, false], side0: [true, false], side1: [false, true], both: [true, true] };

/** One whole match, seed `seed`: `arm` of ARMS says who may have an Owl. */
export function owlDuel(level, seed, { arm = 'none', difficulty = 'normal', loadout = UNIT_KINDS, owlFrom } = {}) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
  m.loadouts = ARMS[arm].map((owl) => loadout.filter((k) => owl || !isRadar(k)));
  const bots = [0, 1].map((s) => createBotDriver(createBot(s, { seed: seed * 2 + s + 1, difficulty, owlFrom })));
  const born = new Map(), out = { seed, arm, difficulty, winner: null, reason: null, time: 0, owls: [[], []], alive: [0, 0], work: [0, 0], contacts: [0, 0], shots: [0, 0], hits: [0, 0], kills: [0, 0], spent: [0, 0], vipers: [0, 0],
    chaseS: 0, pinnedS: 0, pinned: 0, pinnedOff: 0 };
  const missiles = new Map(), held = new Map();
  while (!m.result && m.time < RULES.matchTime + 60) {
    for (const b of bots) b.step(m);
    stepMatch(m);
    for (const s of m.shells) if (s.contact && !missiles.has(s.id)) { missiles.set(s.id, s.side); out.shots[s.side]++; }
    for (const e of drainEvents(m)) {
      if (e.type === 'contact') out.contacts[e.side]++;
      if (e.type === 'queued') out.spent[e.side] += RULES.cost[e.kind] ?? 0;
      if (e.type === 'hit' && missiles.has(e.shell)) { out.hits[missiles.get(e.shell)]++; if (e.hp <= 0) out.kills[missiles.get(e.shell)]++; }
    }
    const here = new Set();
    for (const t of m.tanks) {
      if (t.hp <= 0) continue;
      if (isRadar(t.kind)) { here.add(t.id); if (!born.has(t.id)) born.set(t.id, { side: t.side, at: m.time }); if (t.deploy === 2) out.work[t.side] += SIM_DT; }
      if (t.target !== null && !isBuildingId(t.target)) {
        const o = m.tanks.find((k) => k.id === t.target);
        if (o && !seesTank(m, t.side, o)) out.chaseS += SIM_DT;
        if (t.lost) { out.pinnedS += SIM_DT; if (held.get(t.id) !== t.lost) { held.set(t.id, t.lost); out.pinned++; } if (o) out.pinnedOff = Math.max(out.pinnedOff, Math.hypot(o.x - t.lost.x, o.z - t.lost.z)); }
      }
    }
    for (const [id, b] of born) if (!here.has(id) && !b.gone) { b.gone = true; out.owls[b.side].push(Math.round(m.time - b.at)); }
  }
  for (const b of born.values()) if (!b.gone) out.alive[b.side] = Math.round(m.time - b.at);
  out.winner = m.result?.winner ?? null; out.reason = m.result?.reason ?? 'none'; out.time = Math.round(m.time);
  for (const s of [0, 1]) { out.vipers[s] = m.stats[s].boughtBy.atgm; out.refused = (out.refused ?? 0) + bots[s].stats.refused; out.invalid = (out.invalid ?? 0) + bots[s].stats.invalid; }
  for (const k of ['chaseS', 'pinnedS', 'pinnedOff']) out[k] = Math.round(out[k] * 10) / 10;
  out.work = out.work.map(Math.round);
  out.bought = m.stats.map((s) => Object.fromEntries(Object.entries(s.boughtBy).filter(([, n]) => n > 0)));
  return out;
}

const of = (n, k) => Array(n).fill(k);
/** What both sides bring besides (720K), and what the side without an Owl gets for its price (180K). */
export const ARMY = [...of(2, 'atgm'), ...of(3, 'light'), ...of(2, 'lynx')];
export const INSTEAD = { '2 Lynxes': of(2, 'lynx'), '3 Geckos': of(3, 'laser'), '3 Hares': of(3, 'buggy') };
/** Who drives at the other, from which second: [the Owl's side, the other]. Whoever does not drive holds its line; from ALL_IN s on everybody goes, so a fight ends. */
export const PLANS = { 'the Owl\'s side defends': [Infinity, 0], 'both wait 30 s, then both attack': [30, 30], 'the Owl\'s side attacks after 30 s': [30, Infinity], 'both attack at once': [0, 0] };
const ALL_IN = 90, FIGHT = 240;

/**
 * One fight, side 0 with the Owl (in the east on odd seeds): the lines stand `gap` m apart, as the two musters on the level played, the Vipers set up beside them, the Owl
 * 20 m behind. The attackers go for the nearest enemy, the
 * Vipers fire by themselves and, with the Owl, at the contacts that stand (bot_radar.js: what a player may do too). {winner 0 | 1 | null, shots, hits, owl: it lived}
 */
export function owlFight(arena, { instead = '2 Lynxes', plan = 'both wait 30 s, then both attack', gap = 80, contacts = true } = {}, seed) {
  const { m, at, add } = field(arena, seed), go = PLANS[plan], brain = createRadarBrain();
  [[...ARMY, 'radar'], [...ARMY, ...INSTEAD[instead]]].forEach((kinds, side) => {
    const sign = side ? 1 : -1, line = kinds.filter((k) => !isAmbush(k) && !isRadar(k));
    line.forEach((k, i) => add(side, k, sign * gap / 2, (i - (line.length - 1) / 2) * 10, 2));
    kinds.filter(isAmbush).forEach((k, i) => Object.assign(add(side, k, sign * (gap / 2 + 4), i ? 30 : -30, 2), { deploy: 2, unfold: 1 }));
    if (kinds.some(isRadar)) add(side, 'radar', sign * (gap / 2 + 20), 0, 2);
  });
  const own = at(-(gap / 2 + 20), 0), foe = at(gap / 2 + 20, 0), ux = Math.sign(foe.x - own.x), geo = { own, enemy: foe, ux, uz: 0, nx: 0, nz: ux };
  const guns = (s) => m.tanks.filter((t) => t.side === s && t.hp > 0 && hasGun(t.kind)), missiles = new Set(), out = { winner: null, shots: 0, hits: 0, owl: false, time: 0 };
  const owl = m.tanks.find((t) => isRadar(t.kind));
  while (guns(0).length && guns(1).length && m.time < FIGHT) {
    for (const t of m.tanks) {
      if (t.hp <= 0 || !hasGun(t.kind) || m.time < Math.min(go[t.side], ALL_IN) || (isAmbush(t.kind) && m.time < ALL_IN) || (t.target !== null && m.tanks.some((o) => o.id === t.target && o.hp > 0))) continue;
      const foes = guns(1 - t.side).length ? m.tanks.filter((o) => o.side !== t.side && o.hp > 0) : [];
      if (foes.length) orderAttack(m, t.side, [t.id], foes.reduce((a, b) => (Math.hypot(a.x - t.x, a.z - t.z) <= Math.hypot(b.x - t.x, b.z - t.z) ? a : b)).id);
    }
    if (contacts && Math.round(m.time / SIM_DT) % 20 === 0) { // a think, as the computer's
      radarSaw(brain, m, 0);
      const mine = m.tanks.filter((t) => t.side === 0 && t.hp > 0), orders = [];
      if (owl.hp > 0) Object.assign(brain, { id: owl.id, hp: owl.hp, spot: { x: owl.x, z: owl.z }, away: false }); // it stays where it stands
      radarStep(brain, m, { side: 0, geo, mine, fighting: [], seenNow: m.tanks.filter((t) => t.side === 1 && t.hp > 0 && seesTank(m, 0, t)), foeHq: foe, striking: false, used: new Set(), usable: () => null, orders, max: 9, difficulty: 'hard' });
      for (const o of orders) if (o.type === 'attackContact') orderContact(m, 0, o.ids, o.x, o.z);
    }
    stepMatch(m);
    for (const s of m.shells) if (s.contact && !missiles.has(s.id)) { missiles.add(s.id); out.shots++; }
    for (const e of drainEvents(m)) if (e.type === 'hit' && missiles.has(e.shell)) out.hits++;
  }
  const left = [guns(0).length, guns(1).length];
  out.winner = left[0] && !left[1] ? 0 : left[1] && !left[0] ? 1 : null; out.owl = owl.hp > 0; out.time = m.time;
  return out;
}

/** The Wilson interval of `k` out of `n`, 95 %, in whole percents [low, high]. */
export function wilson(k, n) {
  if (!n) return [0, 100];
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.round(100 * (c - w) / d), Math.round(100 * (c + w) / d)];
}

/** The table of the fights: `seeds` a cell, from seed `from`: rows {plan, instead, n, wins, draws, share (of the decided), low, high, shots, hits, owl}. */
export function owlTrials(arena, seeds, { from = 1, contacts = true, gap = 80, plans = Object.keys(PLANS), others = Object.keys(INSTEAD) } = {}) {
  const rows = [];
  for (const plan of plans) for (const instead of others) {
    const r = Array.from({ length: seeds }, (_, i) => owlFight(arena, { plan, instead, contacts, gap }, from + i)), wins = r.filter((k) => k.winner === 0).length, draws = r.filter((k) => k.winner === null).length;
    const [low, high] = wilson(wins, seeds - draws), mean = (k) => Math.round(10 * r.reduce((v, x) => v + x[k], 0) / seeds) / 10;
    rows.push({ plan, instead, n: seeds, wins, draws, share: Math.round(100 * wins / Math.max(1, seeds - draws)), low, high, shots: mean('shots'), hits: mean('hits'), owl: Math.round(100 * r.filter((k) => k.owl).length / seeds), time: Math.round(mean('time')) });
  }
  return rows;
}
