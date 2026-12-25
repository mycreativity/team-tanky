// The words of the unit page (#277, J04e to J04j): one strong and one weak point (the Numbers tab) and the field advice (the In the field
// tab), per unit. The texts are those of the wiki page Spec-2026-12-17-unit-field-advice; the strong and weak points of the Bison, the
// Beetle and the Scorpion are the design's (J04e, J04h, J04i), the others were written for #277 in the same voice. Pure, no DOM.
//
// A number a text names is never typed: `{path}` is filled from RULES when the text is read, so a changed rule shows on the page by
// itself. Paths: `heavy.range` (RULES.heavy.range), `vision.buggy`, `structure.rocketTurret.range`, `kinds.artillery.max` (KINDS).
// `{path|count}` writes the number as a word ("One"), `{path|money}` as a price ("100K"). The one figure that is advice and no rule: the Scorpion's "60 m behind the front".
//
// `holds`: what a text claims about the rules ("just further than a Badger turret"); tests/journey_unit.test.js checks each against RULES,
// so a change that makes a text wrong fails there and the text is changed with it.
//
// The Heron (`howitzer`, #179), the Rhino (`breaker`, #180) and the Mantis (`airdefence`, #246) are kinds: their numbers come from RULES.
// The Viper's words (#262) were written for it in the same voice.
// Every kind of src/sim/kinds.js with a level must have an entry (tests/journey_unit.test.js).

import { RULES } from '../../sim/rules.js';
import { KINDS } from '../../sim/kinds.js';
import { formatPrice } from '../../ui/money_format.js';

const levelKinds = (K) => Object.keys(K).filter((k) => K[k].level);
const speed = (R, k) => R[k].speedFactor;
const most = (R, K, k, get) => levelKinds(K).every((o) => get(R, o) <= get(R, k));
const rankOf = (R, K, k, get, down = true) => levelKinds(K).map((o) => get(R, o)).sort((a, b) => (down ? b - a : a - b)).indexOf(get(R, k)); // 0: the first

export const ADVICE = Object.freeze({
  buggy: {
    plus: 'Sees furthest of all units, and is the fastest.',
    minus: 'The least health of all units.',
    how: 'Send it ahead of your tanks. It sees {vision.buggy} m but shoots only {buggy.range} m, so look and drive on.',
    good: 'Beetle, Viper and Scorpion: they fire at what the Hare sees.',
    watch: '{buggy.hp} health is gone in a moment. Keep it moving: that makes it hard to hit. Its gun hardly scratches a Bison.',
    holds: [
      ['hardly scratches heavy armour', (R) => R.damageTable.mg.heavy <= 0.25],
      ['sees further than it shoots', (R) => R.vision.buggy > R.buggy.range],
      ['sees furthest', (R, K) => most(R, K, 'buggy', (r, k) => r.vision[k])],
      ['fastest', (R, K) => most(R, K, 'buggy', speed)],
      ['least health', (R, K) => most(R, K, 'buggy', (r, k) => -r[k].hp)],
    ],
  },
  mortar: {
    plus: 'Hits what hides behind cover.',
    minus: 'Sees little: needs a scout in front.',
    how: 'Park it behind a hill or a building. It lobs shells over it at anything your side sees, up to {mortar.range} m. Best on turrets, Bisons and parked tanks.',
    good: 'A Hare to spot, a tank in front to guard it.',
    watch: 'Hits nothing closer than {mortar.minRange} m. Each shot shows its place for {mortar.revealTime} s.',
    holds: [
      ['fires over cover', (R, K) => K.mortar.indirect === true],
      ['sees little: among the three that see least', (R, K) => rankOf(R, K, 'mortar', (r, k) => r.vision[k], false) <= 2],
      ['sees less than it shoots', (R) => R.vision.mortar < R.mortar.range],
      ['more damage to heavy armour', (R) => R.damageTable.he.heavy > 1],
    ],
  },
  lynx: {
    plus: 'Outshoots a Badger turret: {lynx.range} m against {structure.gunTurret.range} m.',
    minus: 'Too light for a duel with a Bison or a Jackal.',
    how: 'Keep your distance. Its {lynx.range} m is just further than a Badger turret, so it can shoot one down without being hit. Hares and Beetles fall fast to it.',
    good: 'Jackals: they go in close while the Lynx fires from behind.',
    watch: 'Loses to Bisons and to Jackals. Back off when they come near.',
    holds: [
      ['more damage to light armour', (R) => R.damageTable.auto.light > 1],
      ['reaches further than a Badger turret', (R) => R.lynx.range > R.structure.gunTurret.range],
      ['less health than a Bison', (R) => R.lynx.hp < R.heavy.hp],
    ],
  },
  light: {
    plus: 'Cracks armour: Lynxes, Bisons and Rhinos.',
    minus: 'Short reach: only {light.range} m, and little harm to light units.',
    how: 'Close in, two or more together, on Lynxes, Bisons and Rhinos. Its shells do little to Hares and Beetles.',
    good: 'A Hare to find targets, a Lynx to keep Hares off it.',
    watch: 'Reaches only {light.range} m. A pack of Hares or Beetles beats it; never drive straight at turrets.',
    holds: [
      ['cracks armour', (R) => R.damageTable.ap.medium > 1 && R.damageTable.ap.heavy > 1],
      ['little harm to light units', (R) => R.damageTable.ap.light < 1],
      ['more health than a Lynx', (R) => R.light.hp > R.lynx.hp],
      ['faster than the Lynx and the Bison', (R) => R.light.speedFactor > R.lynx.speedFactor && R.light.speedFactor > R.heavy.speedFactor],
      ['shorter reach than the turrets', (R) => R.light.range < R.structure.gunTurret.range],
    ],
  },
  atgm: { // the Viper (#262; wiki Spec-2026-12-17-viper-and-kestrel-design)
    plus: 'Hidden once set up; its missile hits a Bison hard.',
    minus: 'Cannot fire while it drives.',
    how: 'Park it where Bisons will come, and leave it. After {atgm.setupTime} s it is set up and hidden. It fires by itself at Bisons first, then medium units.',
    good: 'A Hare in front: the Viper sees {vision.atgm} m and shoots {atgm.range} m. A Lynx keeps Hares off.',
    watch: 'Each shot shows it for {atgm.revealTime} s. Blind inside {atgm.minRange} m; fast Hares dodge it. Hares, Jackals and Beetles beat it.',
    holds: [
      ['hidden: seen from less than half as far', (R) => R.atgm.hiddenStealth < 0.5],
      ['hits a Bison hard: half its health in one missile', (R) => R.atgm.damage * R.damageTable.missile.heavy >= R.heavy.hp / 2],
      ['fires by itself at heavy, then medium', (R, K) => K.atgm.ambush === true],
      ['shoots further than it sees, and a Hare sees that far', (R) => R.atgm.range > R.vision.atgm && R.vision.buggy > R.atgm.range],
    ],
  },
  uav: { // the Kestrel (#263; wiki Spec-2026-12-17-viper-and-kestrel-design), written for it in the same voice
    plus: 'Its drones look behind the front and dive on what they find.',
    minus: 'No gun, and a Mantis, a Hare or a Gecko can shoot its drones down.',
    how: 'Park it behind your front. Tap the button with the small drone, then an enemy: one dives on it. Or tap the ground: it scouts and attacks.',
    good: 'Jackals in front, so nothing reaches the truck.',
    watch: 'A target that turns in time slips away. A new drone costs {uav.droneCost|money}, and a rack takes {uav.loadTime} s to load.',
    holds: [
      ['no gun', (R) => !(R.uav.range > 0)],
      ['a Mantis, a Hare or a Gecko can shoot its drones down', (R) => R.buggy.droneChance > 0 && R.buggy.droneReach > 0 && R.laser.droneReach > 0],
      ['strikes further than the truck sees', (R) => R.uav.strikeRange > R.vision.uav],
      ['a driving target can slip away', (R) => R.uav.diveTime > 0],
      ['drones are bought', (R) => R.uav.droneCost > 0],
    ],
  },
  bomber: { // the Condor (#375; wiki Spec-2026-12-22-condor-design), written for it in the same voice
    plus: 'One big blast that destroys what stands together.',
    minus: 'One drone at a time; the next costs {bomber.droneCost|money} and takes {bomber.loadTime} s.',
    how: 'Aim at a group or a turret that stands still, {bomber.reachMin} to {bomber.reachMax} m away. Pull sideways to bend the route round air defence.',
    good: 'A Hare in front, to see where they stand.',
    watch: 'It hurts your own units too. Moving units drive clear. Hares, Geckos and a Mantis shoot it down. A loaded truck explodes when it is hit.',
    holds: [
      ['no gun', (R) => !(R.bomber.range > 0)],
      ['one blast destroys any medium unit in the middle of it', (R) => R.bomber.bombDamage * R.damageTable.bomb.medium >= Math.max(R.light.hp, R.lynx.hp, R.howitzer.hp, R.laser.hp)],
      ['hurts your own units too', (R) => R.bomber.splashFriendly === 1],
      ['reaches further than the truck sees', (R) => R.bomber.reachMax > R.vision.bomber],
      ['Hares, Geckos and a Mantis shoot it down', (R) => R.buggy.droneReach > 0 && R.laser.droneReach > 0 && R.bomber.mantisHits > 0],
    ],
  },
  radar: { // the Owl (#390; wiki Spec-2026-12-22-radar-design), the words of the design (J04q)
    plus: 'Its radar finds units {radar.radius} m into the fog, but not what they are.',
    minus: 'No gun, and it gives itself away while it works.',
    how: 'Park it behind your front. After {radar.openTime} s its mast is up, and what it finds shows as dots on the small map.',
    good: 'A Viper that is set up: select it, then tap what the radar found, up to {atgm.radarRange} m away.',
    watch: 'The enemy sees where it works. It has {radar.hp} health and no gun, so keep it guarded. It misses drones and hidden Vipers.',
    holds: [
      ['no gun', (R, K) => K.radar.gun === null && !(R.radar.range > 0)],
      ['finds further than it sees: into the fog', (R) => R.radar.radius > R.vision.radar],
      ['a set-up Viper reaches further with it', (R, K) => K.atgm.ambush === true && R.atgm.radarRange > R.atgm.range],
      ['only one a side', (R, K) => K.radar.max === 1],
    ],
  },
  raider: { // the Fox (#429; wiki Spec-2026-12-23-fox-design; the design's J04p), written for it in the same voice
    plus: 'Six rockets in one burst, best against Bisons and Vipers.',
    minus: 'Then nothing to fire for {raider.reload} s. Cannot fire closer than {raider.minRange} m.',
    how: 'Fire all six rockets at a Bison or a Viper, then drive away. It drives while it reloads.',
    good: 'A Hare in front, to find a Bison or a Viper on its own.',
    watch: 'Cannot fire at an enemy closer than {raider.minRange} m. Nothing to fire for {raider.reload} s after a burst, so never stay. Hares, Geckos and Lynxes beat it.',
    holds: [
      ['six rockets in one burst', (R) => R.raider.salvo === 6],
      ['a smallest distance inside its reach', (R) => R.raider.minRange > 0 && R.raider.minRange < R.raider.range],
      ['the burst is short beside the reload', (R) => R.raider.salvo * R.raider.salvoGap < R.raider.reload / 10],
      ['most damage to heavy armour', (R) => R.damageTable.rocket.heavy > Math.max(R.damageTable.rocket.light, R.damageTable.rocket.medium, R.damageTable.rocket.building)],
      ['one whole burst nearly destroys a Viper', (R) => R.raider.salvo * R.raider.damage * R.damageTable.rocket.light >= 0.8 * R.atgm.hp],
      ['drives away faster than a Bison and a Lynx', (R) => R.raider.speedFactor > Math.max(R.heavy.speedFactor, R.lynx.speedFactor)],
    ],
  },
  picket: { // the Armadillo (#431; wiki Spec-2026-12-23-armadillo-design; the design's J04w), written for it in the same voice
    plus: 'Dug in, a straight shot does it only half the damage.',
    minus: 'Fires only when it is dug in. What falls from above does full damage.',
    how: 'Place it where the enemy will pass. It digs itself in within {picket.digTime} s and fires from there.',
    good: 'A Jackal behind it, to chase what drives past.',
    watch: 'While it drives it cannot fire. Beetles and Herons hit it from above, and a Bison breaks it. At most {picket.max} a side.',
    holds: [
      ['half the damage dug in', (R) => R.picket.dugShare === 0.5],
      ['fires only dug in', (R, K) => K.picket.digs === true && R.picket.digTime > 0],
      ['a Beetle and a Heron shoot from above', (R) => R.mortar.minRange > 0 && R.howitzer.minRange > 0],
      ['a Bison outranges it', (R) => R.heavy.range > R.picket.range],
    ],
  },
  laser: { // the Gecko (#349; wiki Spec-2026-12-22-gecko-design), written for it in the same voice
    plus: 'Never misses, and burns harder the longer it stays on one target.',
    minus: 'Overheats after {laser.heatTime} s of fire.',
    how: 'Stay on one light unit: its beam is at its strongest after {laser.rampTime} s. It also fires while it drives.',
    good: 'A second Gecko: one fires while the other cools. It burns down drones by itself.',
    watch: 'Bright wings: nearly too hot, then it cools {laser.reload} s. The beam shows its place. Jackals and Bisons beat it.',
    holds: [
      ['never misses: also while it drives', (R, K) => K.laser.beam === true],
      ['burns harder on one target', (R) => R.laser.damage > R.laser.beamStart && R.laser.rampTime > 0],
      ['kills a light unit before it overheats', (R) => (R.laser.beamStart + R.laser.damage) / 2 * R.laser.rampTime + R.laser.damage * (R.laser.heatTime - R.laser.rampTime) > R.mortar.hp],
      ['burns down drones by itself', (R) => R.laser.droneReach > 0],
      ['the beam shows its place', (R) => R.laser.revealTime > 0],
      ['hardly warms a Jackal or a Bison', (R) => R.damageTable.laser.medium <= 0.6 && R.damageTable.laser.heavy <= 0.25],
    ],
  },
  howitzer: {
    plus: 'Breaks turrets from {howitzer.range} m, over cover.',
    minus: 'Hits nothing closer than {howitzer.minRange} m.',
    how: 'Stop it beyond the reach of turrets your scouts see: it fires up to {howitzer.range} m. Driving, it hits half as often.',
    good: 'A Hare to spot, a Bison to hold the front.',
    watch: 'Hits nothing closer than {howitzer.minRange} m, and its gun turns slowly. Each shot shows its place for {howitzer.revealTime} s. {kinds.howitzer.max|count} per side.',
    holds: [
      ['fires over cover', (R, K) => K.howitzer.indirect === true],
      ['reaches further than every turret', (R) => R.howitzer.range > R.structure.rocketTurret.range && R.howitzer.range > R.structure.gunTurret.range],
      ['hits half as often while driving', (R) => R.howitzer.moveFire === 0.5],
      ['sees less than it shoots', (R) => R.vision.howitzer < R.howitzer.range],
    ],
  },
  heavy: {
    plus: 'Much health for its price, and fells single pines.',
    minus: 'One of the slowest units.',
    how: 'Put it on the front and let them come. {heavy.range} m and {heavy.hp} health beat Lynxes and Hares. It drives straight through single pines.',
    good: 'A Hare to see further, a Lynx to guard its sides.',
    watch: 'Slow, so turn back in time. Jackals up close, Beetles and Vipers beat it. A Hornet turret reaches further: {structure.rocketTurret.range} m.',
    holds: [
      ['third in health, after the Bear and the Rhino', (R, K) => rankOf(R, K, 'heavy', (r, k) => r[k].hp) === 2],
      ['fells pines', (R, K) => K.heavy.fells === true],
      ['among the five slowest', (R, K) => rankOf(R, K, 'heavy', speed, false) <= 4],
      ['a Hornet turret reaches further', (R) => R.structure.rocketTurret.range > R.heavy.range],
    ],
  },
  airdefence: { // the Mantis (#246)
    plus: 'Shoots rockets and shells out of the air.',
    minus: 'Cannot fire at anything on the ground.',
    how: 'Park it behind your front and deploy. It shoots rockets and mortar shells out of the air within {airdefence.radius} m.',
    good: 'Tanks or turrets that a Scorpion keeps firing at.',
    watch: 'Cannot fire at anything on the ground. {airdefence.rockets} rockets, then one every {airdefence.rearm} s. A Hare can kill it.',
    holds: [
      ['no gun for the ground', (R, K) => K.airdefence.weapon === null && !(R.airdefence.range > 0)],
      ['deploys first', (R) => R.airdefence.deployTime > 0],
      ['a Hare can kill it', (R) => R.buggy.damage > 0],
    ],
  },
  breaker: {
    plus: '{damageTable.demo.building} times the damage to buildings.',
    minus: 'Slow, and weak against light units.',
    how: 'Drive it behind an escort right up to turrets and the HQ. Its gun reaches only {breaker.range} m. It shoves other units out of its way.',
    good: 'Lynxes and Hares, to keep light units off it.',
    watch: 'Weak against light units, cannot hit helicopters, and slow. Never send it alone. {kinds.breaker.max|count} per side.',
    holds: [
      ['more damage to buildings', (R) => R.damageTable.demo.building > 1],
      ['weak against light units', (R) => R.damageTable.demo.light < 1],
      ['among the three slowest', (R, K) => rankOf(R, K, 'breaker', speed, false) <= 2],
      ['cannot hit helicopters', (R, K) => K.breaker.noAir === true],
    ],
  },
  superheavy: { // the Bear (#433; wiki Spec-2026-12-23-bear-design; the design's J04x), written for it in the same voice
    plus: 'The most health of all. Its roof gun fires at light units by itself.',
    minus: 'The slowest unit.',
    how: 'Save for it: it needs a Plant and {cost.superheavy|money}. Drive it in front of your tanks at Bisons, turrets and the HQ.',
    good: 'A Hare to see further, and Jackals to chase Beetles and Vipers.',
    watch: 'Beetles ({mortar.range} m) and Vipers ({atgm.range} m) hit it from further than its {superheavy.range} m. A group of Jackals beats it up close. {superheavy.max|count} per side.',
    holds: [
      ['most health', (R, K) => most(R, K, 'superheavy', (r, k) => r[k].hp)],
      ['the slowest', (R, K) => rankOf(R, K, 'superheavy', speed, false) === 0],
      ['a roof gun', (R, K) => K.superheavy.roof === 'roofGun' && R.roofGun.range > 0],
      ['needs a Plant', (R, K) => K.superheavy.needs === 'plant'],
      ['a Beetle and a Viper outrange it', (R) => Math.min(R.mortar.range, R.atgm.range) > R.superheavy.range],
      ['a Jackal hurts heavy armour', (R) => R.light.damage > 0],
      ['one a side', (R, K) => (K.superheavy.max ?? R.superheavy.max) === 1],
    ],
  },
  airstrike: { // the Vulture (#437, J04t): no unit, a strike
    plus: '{airstrike.bombs|count} heavy bombs in a row, on the place and in the direction you draw.',
    minus: 'Only one a battle, and you must earn it first.',
    how: 'Damage you do and damage you take fill its button. Full? Tap it and draw the strip over what stands still.',
    good: 'A Hare in front: you must see the middle of the strip.',
    watch: 'You have one a battle. The first bomb falls after {airstrike.leadTime} s and everybody hears it come. The bombs hit your own units too.',
    holds: [
      ['damage you take fills it too', (R) => R.airstrike.takenShare > 0],
      ['hits your own units', (R) => R.airstrike.splashFriendly > 0],
    ],
  },
  artillery: {
    plus: 'Hits groups from behind the front.',
    minus: 'Must deploy first; needs others to see.',
    how: 'Park it 60 m behind the front and let it deploy. It then fires by itself at groups that stand still.',
    good: 'A Hare to spot, tanks that hold the enemy in place.',
    watch: 'Hits nothing closer than {artillery.minRange} m and reloads for {artillery.reload} s. {kinds.artillery.max|count} per side.',
    holds: [
      ['reaches far', (R) => R.artillery.range >= R.heavy.range],
      ['deploys first', (R) => R.artillery.deployTime > 0],
      ['sees less than it shoots', (R) => R.vision.artillery < R.artillery.range],
    ],
  },
});

/** The figures in the texts that are advice, not rules (tests/journey_unit.test.js allows only these). */
export const TYPED = Object.freeze(['60 m behind the front']);
export const PARTS = Object.freeze(['how', 'good', 'watch']);
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** 55 -> "55", 19.23 -> "19.2", 0.5 -> "0.5". */
export const figure = (n) => String(Math.round(n * 10) / 10);

/** The value at `path` in RULES (or KINDS for `kinds.`), else the draft's number, else undefined. */
export function valueAt(path, { rules = RULES, kinds = KINDS, numbers = {} } = {}) {
  const [head, ...rest] = path.split('.');
  let v = head === 'kinds' ? kinds : rules[head];
  for (const k of rest) v = v?.[k];
  return Number.isFinite(v) ? v : numbers[path];
}

/** A text with its `{path}` filled in. A path with no number left: the text is not shown (null), never a wrong figure. */
export function fill(text, opts = {}) {
  let ok = true;
  const out = text.replace(/\{([\w.]+)(?:\|(\w+))?\}/g, (_, path, how) => {
    const v = valueAt(path, opts);
    if (!Number.isFinite(v)) { ok = false; return ''; }
    return how === 'count' ? WORDS[v] ?? figure(v) : how === 'money' ? formatPrice(v) : figure(v);
  });
  return ok ? out : null;
}

/** The paths a text names. */
export const pathsOf = (text) => [...text.matchAll(/\{([\w.]+)(?:\|\w+)?\}/g)].map((m) => m[1]);

/** Everything the page says about `kind`, filled from the rules: {draft, plus, minus, how, good, watch}; null for a unit without words. */
export function adviceOf(kind, { rules = RULES, kinds = KINDS } = {}) {
  const a = Object.hasOwn(ADVICE, kind) ? ADVICE[kind] : null;
  if (!a) return null;
  const opts = { rules, kinds, numbers: a.numbers ?? {} };
  const out = { draft: a.draft ?? null };
  for (const part of ['plus', 'minus', ...PARTS]) out[part] = fill(a[part], opts);
  return out;
}
