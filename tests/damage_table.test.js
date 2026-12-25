// Issue #164 (part of #159): armour classes, weapon types, the damage table on every hit and splash, splash for every weapon
// (a near miss hurts), friendly splash per kind (the Scorpion's auto-fire weighs its own units), the strong / weak lines, the rules diff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from '../tools/level_fixture.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES, damageFactor, splashFriendlyOf } from '../src/sim/rules.js';
import { ARMOURS, KINDS, UNIT_KINDS, WEAPONS, armourOf, weaponOf } from '../src/sim/kinds.js';
import { stepMatch } from '../src/sim/match.js';
import { blast, fireShell } from '../src/sim/combat.js';
import { autoAim } from '../src/sim/artillery.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';
import { applyDiff, setRules, validateDiff } from '../src/sim/rules_diff.js';
import { DEFAULTS } from '../server/rules_store.js';
import { counterOf, counterText, helpText } from '../src/ui/help.js';
import { hqMatch, hqOf, hqsOf } from './helpers/hq.js';

const level = fixtureLevel();
const nav = buildNavGrid(level);
const SHOOTER = { mg: 'buggy', auto: 'lynx', ap: 'light', he: 'mortar', demo: 'breaker', missile: 'atgm', howitzer: 'howitzer', rocket: 'raider', picket: 'picket' }; // a unit kind of each weapon type (the Badger's 'turret': its own test)
const TARGET = { light: 'buggy', medium: 'light', heavy: 'heavy' }; // a unit kind of each armour class
const TABLE = Object.fromEntries(WEAPONS.map((w, i) => [w, Object.fromEntries(ARMOURS.map((a, j) => [a, 0.4 + 0.15 * (i * ARMOURS.length + j)]))])); // 16 different factors

function matchWith(specs) {
  const m = hqMatch(level, nav, { mode: 'sandbox', seed: 1 });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  return m;
}
/** Runs `fn` with RULES.damageTable set to `table`, then puts the 1.0 table back. */
function withTable(table, fn) {
  const keep = RULES.damageTable;
  RULES.damageTable = structuredClone(table);
  try { return fn(); } finally { RULES.damageTable = keep; }
}
/** Lands every shell in flight (nobody fires meanwhile). */
function landAll(m) {
  for (let i = 0; i < 600 && m.shells.length; i++) { for (const t of m.tanks) t.reload = 1000; for (const h of hqsOf(m)) h.reload = 1000; stepMatch(m); }
  assert.equal(m.shells.length, 0);
}

test('every unit kind has an armour class; every gun kind, turret and the HQ launcher a weapon type; buildings are armour "building"', () => {
  for (const k of UNIT_KINDS) {
    assert.ok(['light', 'medium', 'heavy'].includes(KINDS[k].armour), k);
    if (KINDS[k].antiAir || KINDS[k].radar) assert.equal(weaponOf(k), null); // the Mantis (#246) has no gun for the ground
    else assert.ok(WEAPONS.includes(weaponOf(k)), k);
  }
  assert.deepEqual([weaponOf('gunTurret'), weaponOf('rocketTurret'), weaponOf('hq'), weaponOf('workshop')], ['turret', 'he', 'he', null]); // #345: the Badger its own row
  for (const b of ['hq', 'workshop', 'gunTurret', 'rocketTurret']) assert.equal(armourOf(b), 'building');
  // #170 (wiki Research-2026-12-12-unit-balance, "Results (#170), rebuilt 21 December 2026"): the four rows of the proposal, tuned in tools/duel_matrix.mjs.
  assert.deepEqual(RULES.damageTable.mg, { light: 1.5, medium: 1, heavy: 0.25, building: 0.25 });
  assert.deepEqual(RULES.damageTable.auto, { light: 1.5, medium: 1, heavy: 0.5, building: 1.5 });
  assert.deepEqual(RULES.damageTable.ap, { light: 0.4, medium: 1.25, heavy: 1.5, building: 1 });
  assert.deepEqual(RULES.damageTable.he, { light: 1, medium: 1, heavy: 1.5, building: 1.5 });
  // The Rhino's demolition gun (#180, wiki Spec-2026-12-17-heron-and-rhino-design) is new, so it starts at its own row: a breaker of buildings.
  assert.deepEqual(RULES.damageTable.demo, { light: 0.25, medium: 0.8, heavy: 1, building: 2.5 }); // #345: light 0.5 -> 0.25
  // The Viper's guided missile (#262, wiki Spec-2026-12-17-viper-and-kestrel-design) is new too: a hunter of heavy armour.
  assert.deepEqual(RULES.damageTable.missile, { light: 0.4, medium: 0.5, heavy: 1, building: 0.3 });
  // The Kestrel's strike drone (#263, wiki Spec-2026-12-17-viper-and-kestrel-design) is new too: weak against heavy armour.
  assert.deepEqual(RULES.damageTable.drone, { light: 1, medium: 1, heavy: 0.4, building: 2 });
  assert.deepEqual(RULES.damageTable.bomb, { light: 1, medium: 1, heavy: 1, building: 1.5 }); // the Condor (#375)
  // #345 (wiki Research-2026-12-12-unit-balance, "Round 2 (#345)"): the Heron's shell and the Badger's gun get their own rows.
  assert.deepEqual(RULES.damageTable.howitzer, { light: 0.5, medium: 1, heavy: 1, building: 1.5 });
  assert.deepEqual(RULES.damageTable.turret, { light: 0.55, medium: 1.25, heavy: 1.5, building: 1 });
});

test('a direct hit takes damage x damageTable[weapon][armour], for every weapon and armour pair (units and an HQ)', () => withTable(TABLE, () => {
  for (const w of WEAPONS.filter((x) => x !== 'drone' && x !== 'turret' && x !== 'laser' && x !== 'bomb')) { // the Condor's blast: tests/bomber.test.js; the drone's dive: tests/uav.test.js (it lands through the same code); the Badger's gun: the turret test below; the Gecko's beam: tests/laser.test.js
    const kind = SHOOTER[w];
    for (const a of ['light', 'medium', 'heavy']) {
      const m = matchWith([{ side: 0, kind, x: 100, z: 141 }, { side: 1, kind: TARGET[a], x: 125, z: 141 }]);
      m.rng = () => 0; // a hit
      const [s, t] = m.tanks, hp0 = t.hp;
      const shell = fireShell(m, s, t);
      assert.equal(shell.weapon, w);
      landAll(m);
      assert.ok(Math.abs(hp0 - t.hp - RULES[kind].damage * TABLE[w][a]) < 1e-9, `${w} on ${a}: ${hp0 - t.hp}`);
    }
    const m = matchWith([{ side: 0, kind, x: 100, z: 141 }]);
    const hq = hqOf(m, 1), hp0 = hq.hp;
    fireShell(m, m.tanks[0], hq);
    landAll(m);
    assert.ok(Math.abs(hp0 - hq.hp - RULES[kind].damage * TABLE[w].building) < 1e-9, `${w} on building: ${hp0 - hq.hp}`);
  }
}));

test('the turrets and the HQ launcher fire their weapon type: the Badger its own (#345), the Hornets HE', () => withTable(TABLE, () => {
  const m = matchWith([{ side: 1, kind: 'heavy', x: 125, z: 141 }]);
  m.rng = () => 0;
  const t = m.tanks[0], hp0 = t.hp;
  assert.equal(fireShell(m, hqOf(m, 0), t, { ...RULES.hq.defence, muzzleForward: 0 }, { x: 100, y: 6, z: 141 }).weapon, 'he');
  landAll(m);
  assert.ok(Math.abs(hp0 - t.hp - RULES.hq.defence.damage * TABLE.he.heavy) < 1e-9);
  const badger = { id: STRUCTURE_ID, side: 0, kind: 'gunTurret', x: 100, z: 141 };
  const hp1 = t.hp;
  assert.equal(fireShell(m, badger, t, { ...RULES.structure.gunTurret, muzzleForward: 0 }, { x: 100, y: 2, z: 141 }).weapon, 'turret');
  landAll(m);
  assert.ok(Math.abs(hp1 - t.hp - RULES.structure.gunTurret.damage * TABLE.turret.heavy) < 1e-9, 'the Badger hits with its own row');
  assert.equal(fireShell(m, { ...badger, kind: 'rocketTurret' }, t, { ...RULES.structure.rocketTurret, muzzleForward: 0 }, { x: 100, y: 2, z: 141 }).weapon, 'he');
}));

test('splash takes damage x damageTable[weapon][armour] too, for every pair (units and a placed building)', () => withTable(TABLE, () => {
  for (const w of WEAPONS) {
    for (const a of ['light', 'medium', 'heavy']) {
      const m = matchWith([{ side: 1, kind: TARGET[a], x: 200, z: 141 }]);
      const t = m.tanks[0], hp0 = t.hp, d = 1; // the blast 1 m off the body edge
      blast(m, 200 + RULES[TARGET[a]].bodyRadius + d, 141, 4, 40, 0.5, 0, 99, null, [], 1, w);
      assert.ok(Math.abs(hp0 - t.hp - 40 * 0.5 * (1 - d / 4) * TABLE[w][a]) < 1e-9, `${w} splash on ${a}`);
    }
    const m = matchWith([]);
    const b = { id: STRUCTURE_ID, side: 1, kind: 'workshop', x: 200, z: 141, heading: 0, length: 10, width: 10, hp: 500, built: 1, level: 1, upgrade: 0, ruin: false, seen: [true, true], hitAt: null };
    m.structures.push(b);
    blast(m, 190, 141, 8, 40, 0.5, 0, 77, null, [], 0.5, w); // 5 m from the footprint edge, buildingShare 0.5
    assert.ok(Math.abs(500 - b.hp - 40 * 0.5 * (1 - 5 / 8) * 0.5 * TABLE[w].building) < 1e-9, `${w} splash on a building`);
  }
}));

const ONES = Object.fromEntries(WEAPONS.map((w) => [w, Object.fromEntries(ARMOURS.map((a) => [a, 1]))]));
test('with a table of 1.0 a hit and a splash do exactly the plain damage; a shell without a weapon always does', () => withTable(ONES, () => {
  for (const w of [...WEAPONS, null, undefined]) for (const a of ARMOURS) assert.equal(damageFactor(w, a), 1);
  const m = matchWith([{ side: 1, kind: 'light', x: 200, z: 141 }]);
  blast(m, 200, 141, 4, 40, 0.5, 0, 99, null, [], 1, 'ap');
  assert.equal(RULES.light.hp - m.tanks[0].hp, 20);
}));

test('every gun weapon has splash and splashShare (0 for the cannons and the MG today), turrets and the HQ launcher included; friendly splash per kind', () => {
  for (const k of UNIT_KINDS.filter((x) => weaponOf(x))) {
    assert.equal(typeof RULES[k].splash, 'number', k);
    assert.equal(typeof RULES[k].splashShare, 'number', k);
    assert.equal(RULES[k].splashFriendly, k === 'artillery' ? 0.5 : k === 'bomber' ? 1 : 0, k); // the Condor's blast (#375) does not know friend from foe; #170: the Scorpion's rockets hurt its own units at half
  }
  // #170: the cannons splash a little (a near miss hurts), the MG not at all.
  assert.deepEqual(['light', 'heavy', 'buggy', 'lynx'].map((k) => [RULES[k].splash, RULES[k].splashShare]), [[0.5, 0.2], [1.5, 0.4], [0, 0], [0.5, 0.2]]);
  for (const r of [RULES.structure.gunTurret, RULES.structure.rocketTurret, RULES.hq.defence]) assert.equal(typeof r.splash, 'number');
  RULES.splashFriendly = 0.3;
  try {
    assert.equal(splashFriendlyOf('mortar'), 0, 'the kind\'s own value wins');
    assert.equal(splashFriendlyOf('gunTurret'), 0.3, 'turrets and the HQ: the global');
    assert.equal(splashFriendlyOf('hq'), 0.3);
  } finally { RULES.splashFriendly = 0; }
});

test('a cannon miss within its splash radius damages the unit beside it (and nothing with splash 0)', () => {
  const miss = (splash) => {
    const keep = { splash: RULES.light.splash, splashShare: RULES.light.splashShare };
    Object.assign(RULES.light, { splash, splashShare: 0.5 });
    try {
      const m = matchWith([{ side: 0, kind: 'light', x: 100, z: 141 }, { side: 1, kind: 'heavy', x: 125, z: 141 }]);
      m.rng = () => 0.99; // a miss (the hit chance is at most 0.95), landing R + 1 + 4.95 m from the target's centre
      const t = m.tanks[1];
      const shell = fireShell(m, m.tanks[0], t);
      assert.equal(shell.hit, false);
      const edge = Math.hypot(shell.to.x - t.x, shell.to.z - t.z) - RULES.heavy.bodyRadius;
      landAll(m);
      return { lost: RULES.heavy.hp - t.hp, edge };
    } finally { Object.assign(RULES.light, keep); }
  };
  assert.equal(miss(0).lost, 0, 'splash 0: a miss hurts nothing');
  const { lost, edge } = miss(8);
  assert.ok(edge > 0 && edge < 8, `landed ${edge} m off the hull`);
  assert.ok(Math.abs(lost - RULES.light.damage * 0.5 * (1 - edge / 8) * damageFactor('ap', 'heavy')) < 1e-6, `the near miss took ${lost}`);
});

test('friendly splash: own units take friendly x the splash; auto-fire never picks a point where it hurts more own value than enemy value', () => {
  const m = matchWith([{ side: 0, kind: 'light', x: 200, z: 141 }]);
  blast(m, 200, 141, 4, 40, 0.5, 0, 99, null, [], 1, 'he', 0.5);
  assert.equal(RULES.light.hp - m.tanks[0].hp, 10);

  const scene = (own) => {
    const k = hqMatch(level, nav, { mode: 'duel', seed: 1 });
    k.tanks = [
      createTank({ id: 1, side: 0, kind: 'artillery', x: 150, z: 190 }), createTank({ id: 9, side: 0, kind: 'buggy', x: 275, z: 215 }), // the Scorpion and its spotter
      createTank({ id: 2, side: 1, kind: 'light', x: 200, z: 230 }), // the nearer enemy, with ...
      createTank({ id: 3, side: 1, kind: 'light', x: 230, z: 170 }), // ... the same price as this one
      ...(own ? [createTank({ id: 4, side: 0, kind: 'heavy', x: 200.5, z: 230 })] : []), // an own Bison right beside the nearer one
    ];
    k.nextId = 1000;
    const t = k.tanks[0];
    t.deploy = 2; t.unfold = 1;
    return { k, t };
  };
  const a = scene(true);
  const R = RULES.artillery, keep = R.splashFriendly;
  R.splashFriendly = 0;
  try { assert.equal(autoAim(a.k, a.t).id, 2, 'friendly share 0: own units do not count'); } finally { R.splashFriendly = keep; }
  R.splashFriendly = 0.5; // the Scorpion's own value since #170
  try {
    // At (200, 230): the enemy Jackal 100K x 1 against the own Bison 220K x (1 - 0.5 / 5) x 0.5 x 1.5 (HE on heavy armour) = 148.5K: it hurts more own than enemy.
    assert.equal(autoAim(a.k, a.t).id, 3, 'it shells the other Jackal instead');
    const alone = scene(true);
    alone.k.tanks = alone.k.tanks.filter((x) => x.id !== 3);
    assert.equal(autoAim(alone.k, alone.t), null, 'no point is worth it: no pick');
    const clear = scene(false);
    assert.equal(autoAim(clear.k, clear.t).id, 2, 'with no own unit near, the nearer one as before');
    // and the volley it fires goes there
    const shot = scene(true);
    let at = null;
    for (let i = 0; i < Math.round(3 / SIM_DT) && !at; i++) { stepMatch(shot.k); if (shot.t.volley) at = { x: shot.t.volley.x, z: shot.t.volley.z }; }
    assert.deepEqual(at, { x: 230, z: 170 }, 'the volley is aimed at the lone Jackal, not beside its own Bison');
  } finally { R.splashFriendly = keep; }
});

test('a kept auto pick is scored again: own units that walk into its blast while the pod turns make it pick again, not fire (friendly share > 0)', () => {
  const run = (share) => {
    const k = hqMatch(level, nav, { mode: 'duel', seed: 1 });
    k.tanks = [createTank({ id: 1, side: 0, kind: 'artillery', x: 150, z: 190 }), createTank({ id: 9, side: 0, kind: 'buggy', x: 275, z: 215 }),
      createTank({ id: 2, side: 1, kind: 'light', x: 200, z: 230 }), createTank({ id: 4, side: 0, kind: 'heavy', x: 120, z: 180 })];
    k.nextId = 1000;
    const t = k.tanks[0];
    t.deploy = 2; t.unfold = 1; t.reload = 0;
    t.turret = Math.atan2(230 - 190, 200 - 150) + Math.PI; // loaded, the pod facing away: the pick is kept while it turns (about 2.6 s)
    const R = RULES.artillery, keep = R.splashFriendly;
    R.splashFriendly = share;
    try {
      for (let i = 0; i < Math.round(0.5 / SIM_DT); i++) stepMatch(k);
      assert.equal(t.autoPick?.id, 2, 'it picked the Jackal, loaded');
      assert.equal(t.autoPick.loaded, true);
      assert.ok(!t.volley, 'still turning');
      const bison = k.tanks.find((x) => x.id === 4), jackal = k.tanks.find((x) => x.id === 2);
      for (const o of [bison]) { o.x = o.prevX = jackal.x + 0.5; o.z = o.prevZ = jackal.z; } // the own Bison drives up to it
      let volley = null;
      for (let i = 0; i < Math.round(4 / SIM_DT) && !volley; i++) { stepMatch(k); if (t.volley) volley = { x: t.volley.x, z: t.volley.z }; }
      return { volley, pick: t.autoPick?.id ?? null };
    } finally { R.splashFriendly = keep; }
  };
  assert.ok(run(0).volley, 'share 0: own units do not count, it fires at the Jackal');
  const r = run(0.5);
  assert.equal(r.volley, null, 'share 0.5: no volley at a point that hurts its own Bison more');
  assert.equal(r.pick, null, 'and the pick is dropped');
});

test('auto-fire never picks a point that scores 0, whatever the friendly share (a damage factor of 0 against every target)', () => {
  const k = hqMatch(level, nav, { mode: 'duel', seed: 1 });
  k.tanks = [createTank({ id: 1, side: 0, kind: 'artillery', x: 150, z: 190 }), createTank({ id: 9, side: 0, kind: 'buggy', x: 275, z: 215 }), createTank({ id: 2, side: 1, kind: 'light', x: 200, z: 230 })];
  const t = k.tanks[0];
  t.deploy = 2; t.unfold = 1;
  assert.equal(autoAim(k, t).id, 2);
  const R = RULES.artillery, keep = R.splashFriendly;
  try {
    for (const share of [0, 0.5]) {
      R.splashFriendly = share;
      withTable({ ...RULES.damageTable, he: { light: 0, medium: 0, heavy: 0, building: 0 } }, () => assert.equal(autoAim(k, t), null, `share ${share}: nothing to gain: no pick, no useless volley`));
    }
  } finally { R.splashFriendly = keep; }
});

test('a published rules diff sets a damage table value, a kind\'s splash and friendly share; a hit then uses it', () => {
  const diff = { damageTable: { ap: { heavy: 1.75 }, mg: { building: 0.5 } }, light: { splash: 1, splashShare: 0.3 }, artillery: { splashFriendly: 0.25 }, structure: { gunTurret: { splash: 1 } }, hq: { defence: { splashShare: 0.3 } } };
  const checked = validateDiff(diff, DEFAULTS);
  assert.equal(checked.error, undefined);
  assert.deepEqual(checked.diff, diff);
  assert.ok(validateDiff({ damageTable: { ap: { heavy: -1 } } }, DEFAULTS).error, 'a negative factor is refused');
  assert.ok(validateDiff({ damageTable: { ap: { nope: 1 } } }, DEFAULTS).error, 'an unknown armour is refused');
  try {
    assert.equal(applyDiff(RULES, DEFAULTS, diff), 7);
    const m = matchWith([{ side: 0, kind: 'heavy', x: 100, z: 141 }, { side: 1, kind: 'heavy', x: 125, z: 141 }]);
    m.rng = () => 0;
    fireShell(m, m.tanks[0], m.tanks[1]);
    landAll(m);
    assert.equal(RULES.heavy.hp - m.tanks[1].hp, RULES.heavy.damage * 1.75);
  } finally { setRules(RULES, DEFAULTS, {}); }
  assert.equal(RULES.damageTable.ap.heavy, 1.5);
});

test('strong / weak against comes from the table: a flat row says nothing; the tooltip carries it', () => {
  for (const k of UNIT_KINDS) assert.equal(counterText(k, ONES), '', `${k}: a 1.0 table has nothing to tell`);
  for (const k of UNIT_KINDS) assert.doesNotMatch(helpText(`unit:${k}`, ONES), /(Strong|Weak) against|every armour/);
  // #170's table: every gun now has a line.
  assert.equal(counterText('buggy'), 'Strong against light armour (Hare, Beetle, Scorpion, Mantis, Viper, Kestrel, Condor, Owl, Fox). Weak against heavy armour (Bison, Rhino, Bear), buildings.', 'the Hare');
  assert.equal(counterText('light'), 'Strong against medium armour (Jackal, Lynx, Heron, Gecko, Armadillo), heavy armour (Bison, Rhino, Bear). Weak against light armour (Hare, Beetle, Scorpion, Mantis, Viper, Kestrel, Condor, Owl, Fox).', 'the Jackal');
  assert.equal(counterText('lynx'), 'Strong against light armour (Hare, Beetle, Scorpion, Mantis, Viper, Kestrel, Condor, Owl, Fox), buildings. Weak against heavy armour (Bison, Rhino, Bear).', 'the Lynx');
  assert.equal(counterText('mortar'), 'Strong against heavy armour (Bison, Rhino, Bear), buildings.', 'the Beetle');
  assert.equal(counterText('breaker'), 'Strong against buildings. Weak against light armour (Hare, Beetle, Scorpion, Mantis, Viper, Kestrel, Condor, Owl, Fox), medium armour (Jackal, Lynx, Heron, Gecko, Armadillo).', 'the Rhino (#180)');
  assert.equal(counterText('atgm'), 'Weak against light armour (Hare, Beetle, Scorpion, Mantis, Viper, Kestrel, Condor, Owl, Fox), medium armour (Jackal, Lynx, Heron, Gecko, Armadillo), buildings.', 'the Viper (#262)');
  assert.equal(counterText('uav'), 'Strong against buildings. Weak against heavy armour (Bison, Rhino, Bear).', 'the Kestrel (#263)');
  assert.equal(counterText('bomber'), 'Strong against buildings.', 'the Condor (#375)');
  assert.equal(counterText('raider'), 'Strong against heavy armour (Bison, Rhino, Bear). Weak against medium armour (Jackal, Lynx, Heron, Gecko, Armadillo), buildings.', 'the Fox (#429)');
  assert.equal(counterText('picket'), 'Weak against heavy armour (Bison, Rhino, Bear), buildings.', 'the Armadillo (#431)');
  assert.match(helpText('unit:breaker'), /Strong against buildings\./);
  assert.equal(counterText('howitzer'), 'Strong against buildings. Weak against light armour (Hare, Beetle, Scorpion, Mantis, Viper, Kestrel, Condor, Owl, Fox).', 'the Heron (#345)');
  assert.equal(counterText('gunTurret'), 'Strong against medium armour (Jackal, Lynx, Heron, Gecko, Armadillo), heavy armour (Bison, Rhino, Bear). Weak against light armour (Hare, Beetle, Scorpion, Mantis, Viper, Kestrel, Condor, Owl, Fox).', 'the Badger (#345)');
  assert.equal(counterText('heavy', { ap: { light: 2, medium: 2, heavy: 2, building: 2 } }), '', 'any flat row');
  const sample = { mg: { light: 1.5, medium: 0.5, heavy: 0.25, building: 0.25 }, ap: { light: 0.75, medium: 1.25, heavy: 1.5, building: 0.75 } };
  assert.deepEqual(counterOf('buggy', sample), { strong: ['light'], weak: ['medium', 'heavy', 'building'] });
  assert.equal(counterText('heavy', sample), 'Strong against medium armour (Jackal, Lynx, Heron, Gecko, Armadillo), heavy armour (Bison, Rhino, Bear). Weak against light armour (Hare, Beetle, Scorpion, Mantis, Viper, Kestrel, Condor, Owl, Fox), buildings.');
  assert.equal(counterText('heavy', sample, false), 'Strong against medium armour, heavy armour. Weak against light armour, buildings.');
  assert.match(helpText('unit:buggy', sample), /Strong against light armour \(Hare, Beetle, Scorpion, Mantis, Viper, Kestrel, Condor, Owl, Fox\)\. Weak against/);
  assert.match(helpText('structure:gunTurret', { ...sample, turret: sample.ap }), /Strong against medium armour/); // #345: the Badger fires its own row
  assert.doesNotMatch(helpText('structure:workshop', sample), /against/);
});
