// The Kestrel's trials (issue #396), run by `node tools/balance.mjs --kestrel [seeds]`, on the same open field as the Condor's (tools/condor_trials.mjs): what the four drones of
// one rack (100K) destroy on average of targets that stay put 100 m away, with and without a Hare beside them, and fights to the end at equal money against the usual kinds.

import { drainEvents, stepMatch } from '../src/sim/match.js';
import { addStructure, footprint } from '../src/sim/structures.js';
import { orderDrone, readyOf, waitingOf } from '../src/sim/uav.js';
import { armourOf } from '../src/sim/kinds.js';
import { RULES, damageFactor } from '../src/sim/rules.js';
import { battle, field } from './condor_trials.mjs';

const of = (n, k) => Array(n).fill(k);

/**
 * One rack at `targets` (unit kinds side by side 8 m apart, or 'gunTurret's 24 m apart) with `hares` beside the middle one: the drones go at one target after the other, as many
 * as each needs, and no more is bought. A Hare of the own side sees them from 70 m. {dead, cost (what those are worth), damage (hit points taken of the targets)}
 */
export function rack(arena, targets, hares, seed) {
  const { m, at, add } = field(arena, seed), d = 100, k = add(0, 'uav', -d / 2, 0, 0), turret = targets[0] === 'gunTurret', step = turret ? 24 : 8;
  m.money = [0, 0];
  const foes = targets.map((kind, i) => {
    const across = (i - (targets.length - 1) / 2) * step;
    if (!turret) { const t = add(1, kind, d / 2, across, 0.5); t.reload = 1e9; return t; }
    const p = at(d / 2, across), b = addStructure(m, 1, kind, footprint(m.level, kind, p.x, p.z, 0), { cost: 0, buildTime: 0 });
    b.built = 1; b.hp = RULES.structure[kind].hp; b.powered = true; b.seen = [true, true];
    return b;
  });
  const middle = turret ? 0 : foes.length % 2 ? 4 : 0;
  for (let i = 0; i < hares; i++) add(1, 'buggy', d / 2 - 5, middle, 0.5).reload = 1e9;
  add(0, 'buggy', d / 2 - 70, 12, 0.5).reload = 1e9;
  const full = foes.map((t) => t.hp), alive = (t) => t.hp > 0 && !t.ruin;
  const need = (t) => {
    const each = RULES.uav.strikeDamage * damageFactor('drone', turret ? 'building' : armourOf(t.kind));
    return Math.ceil(t.hp / each - 1e-6) - m.drones.filter((o) => o.target === t.id && o.phase !== 'back').length - waitingOf(m, 0).filter((o) => o.target === t.id).length;
  };
  while (m.time < 120 && (readyOf(m, k) > 0 || m.drones.length || waitingOf(m, 0).length) && foes.some(alive)) {
    for (const t of foes) while (alive(t) && need(t) > 0 && orderDrone(m, 0, { target: t.id }).ok);
    stepMatch(m); drainEvents(m);
  }
  const dead = foes.filter((t) => !alive(t));
  return { dead: dead.length, cost: dead.reduce((s, t) => s + (turret ? RULES.structure[t.kind].cost : RULES.cost[t.kind]), 0), damage: foes.reduce((s, t, i) => s + full[i] - Math.max(0, t.hp), 0) };
}

/** Rows {name, value}. */
export function kestrelTrials(arena, seeds) {
  const rows = [], mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  for (const [name, targets] of [['four Jackals', of(4, 'light')], ['four Hares', of(4, 'buggy')], ['four Beetles', of(4, 'mortar')], ['a Heron', ['howitzer']], ['two Badgers', of(2, 'gunTurret')]]) for (const hares of [0, 1]) {
    const all = Array.from({ length: seeds }, (_, i) => rack(arena, targets, hares, i + 1));
    rows.push({ name: `one rack (100K) at ${name}${hares ? ' with a Hare beside them' : ''}`, value: `${mean(all.map((r) => r.dead)).toFixed(1)} of ${targets.length} destroyed, ${Math.round(mean(all.map((r) => r.cost)) / 1000)}K; ${Math.round(mean(all.map((r) => r.damage)))} hit points` });
  }
  const line = ['uav', 'buggy', ...of(3, 'light')];
  const fights = [
    ['a Hare and five Jackals', ['buggy', ...of(5, 'light')], ['buggy', ...of(6, 'light')]], ['six Lynxes, seven with the rack (540K, 630K)', of(6, 'lynx'), of(7, 'lynx')],
    ['two Bisons and two Geckos, or three Bisons (560K, 660K)', ['heavy', 'heavy', 'laser', 'laser'], of(3, 'heavy')], ['nine Hares, eleven with the rack (540K, 660K)', of(9, 'buggy'), of(11, 'buggy')],
    ['seven Beetles, eight with the rack (560K, 640K)', of(7, 'mortar'), of(8, 'mortar')],
  ];
  for (const [name, a, b] of fights) {
    const win = (foes, spare) => { const r = Array.from({ length: seeds }, (_, i) => battle(arena, [line, foes], i + 1, { gap: 60, back: 25, spare: [spare, 0] })); return `${Math.round((100 * r.filter((w) => w === 0).length) / seeds)} % (draws ${Math.round((100 * r.filter((w) => w === null).length) / seeds)} %)`; };
    rows.push({ name: `a Kestrel, a Hare and three Jackals v ${name}: the Kestrel's side wins`, value: `${win(a, 0)} at 560K, ${win(b, 1)} at 660K with one more rack` });
  }
  return rows;
}
