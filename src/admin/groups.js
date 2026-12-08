// How the ?admin page groups and explains the numbers of RULES (src/sim/rules.js): one source of truth.
// GROUPS / BY_KEY decide the group of a top-level key; EXPLAIN has a plain-English line for every number,
// keyed by its dotted path ('light.hp'); tests/admin_explain.test.js checks that no number lacks one.
import { RULES } from '../sim/rules.js';
import { UNIT_KINDS } from '../sim/kinds.js';
import { UNIT_NAMES as U, DEFENCE_NAME as H } from '../ui/names.js';

export const GROUPS = { ...Object.fromEntries(UNIT_KINDS.map((k) => [k, U[k]])), hq: 'Base' };
export const BY_KEY = {
  income: 'Money and buying', startMoney: 'Money and buying', cost: 'Money and buying', unitCap: 'Money and buying',
  buildTime: 'Build queue', buildQueueMax: 'Build queue', doorTime: 'Build queue', repair: 'Repair', exitSpeed: 'Build queue',
  scrap: 'Scrap', scrapRadius: 'Scrap',
  buildTime: 'Build queue', buildQueueMax: 'Build queue', doorTime: 'Build queue', exitSpeed: 'Build queue',
  movingDodge: 'Dodge and cover', dodgeSpeed: 'Dodge and cover', treeCover: 'Dodge and cover', heightBonusPerMetre: 'Dodge and cover', heightBonusMax: 'Dodge and cover', chaseLeash: 'Dodge and cover',
  damageSlow: 'Damage', splashFriendly: 'Damage', damageReload: 'Damage', damageSmoke: 'Damage',
  vision: 'Vision', uphillMin: 'Slopes', reloadJitter: 'Match',
  build: 'Buildings', structure: 'Workshop',
  soot: 'Wear', matchTime: 'Match', duelStart: 'Match', abandonTime: 'Match',
};
export const groupOf = (key) => GROUPS[key] ?? BY_KEY[key] ?? 'Other';

// The numbers every tank kind has (the salvage tank has no gun: its gun numbers are 0 and unused).
const TANK = {
  hp: 'Health at the start, in hit points. Higher: the tank survives more hits; lower: it dies sooner.',
  speedFactor: 'Multiplier on the ground speed of the terrain (grass is 7 m/s at 1.0). Higher: faster tank; lower: slower.',
  range: 'How far its gun reaches on level ground, in metres. Higher: it can shoot from further away; lower: it must come closer.',
  damage: 'Health taken from the target by one hit, in hit points. Higher: fewer hits to kill; lower: more hits.',
  reload: 'Seconds between two shots (before the random reloadJitter). Higher: fires less often; lower: fires faster.',
  shellSpeed: 'How fast the shell flies, in m/s. Higher: shells land sooner and moving targets are harder to dodge; lower: slower shells.',
  bodyRadius: 'Size of the hull as a circle, in metres, used for bumping into other tanks and wrecks. Higher: a bigger tank that blocks more; lower: tanks pack tighter.',
  turretRate: 'How fast the turret turns, in radians per second (about 6.3 is one full turn). Higher: it aims at new targets sooner; lower: slow, easier to flank.',
  muzzleForward: 'Metres from the hull centre to the gun muzzle, along the turret. It only moves where shells appear, not how they hit.',
  muzzleHeight: 'Metres above the ground where shells leave the gun. It only moves where shells appear, not how they hit.',
  crater: 'Radius in metres of the crater a missed shell digs in the ground. Higher: bigger holes; lower: smaller. Looks only.',
  waterFactor: 'Times the water speed cap (standing water 2 m/s, deep fords 1.2 m/s); 1 = as the ground allows. Higher: wades through ponds fast, and the router prefers crossing them; lower: ponds slow it more.',
  uphillK: 'How strongly an uphill slope slows this tank: speed is multiplied by 1 minus this number times the steepness. Higher: crawls uphill; lower: climbs easily.',
};
const SALVAGE = {
  hp: `Health of the ${U.salvage}, in hit points. Higher: it survives enemy fire longer on its trips to wrecks.`,
  range: `Always 0: the ${U.salvage} has no gun, so this does nothing.`,
  damage: `Always 0: the ${U.salvage} has no gun, so this does nothing.`,
  reload: `Always 0: the ${U.salvage} has no gun, so this does nothing.`,
  shellSpeed: `Always 0: the ${U.salvage} has no gun, so this does nothing.`,
  crater: `Always 0: the ${U.salvage} fires no shells, so this does nothing.`,
  towSpeedFactor: 'Share of its normal speed while it tows a wreck. Higher (1 = full speed): deliveries are quicker; lower: the slow trip home is riskier.',
  deliverRadius: 'Metres around the own base centre where a towed wreck counts as delivered and pays out. Higher: it can drop the load from further away; lower: it must drive closer in.',
  ownShare: 'Share of the price of the wreck\'s tank paid when an own wreck is delivered (0.35 = 35 %). Higher: recovering your own losses pays more.',
  enemyShare: 'Share of the price of the wreck\'s tank paid when an enemy wreck is delivered (0.25 = 25 %). Higher: stealing enemy wrecks pays more.',
  dangerRange: 'Metres from a wreck within which an enemy tank makes automatic mode skip it. Higher: auto mode is more careful; lower: it takes more risks.',
  pickupSlack: 'Metres beyond touching at which the crane still picks up a wreck. Higher: pickup is more forgiving; lower: it must line up closely.',
  skipTime: 'Seconds automatic mode keeps trying a wreck it found no route to before it leaves it alone. Higher: more patience; lower: gives up sooner.',
  liftTime: 'Seconds, at least, the crane takes to hoist a wreck and swing it behind the tank (a long swing takes longer). Higher: slower, more exposed pickups; lower: quicker ones.',
  hookReach: 'Metres behind the hull\'s rear edge where the crane hook hangs. It moves where the tow starts and how the load trails; it does not change income.',
  pushSpeed: `Speed in m/s at which the ${U.salvage} shoves aside a wreck its body overlaps (wrecks never block it). Higher: wrecks are pushed away faster.`,
  pushSlow: 'Share of its speed it keeps while shoving a wreck (0.5 = half). Higher: shoving barely slows it; lower: it crawls through wrecks.',
};

const E = {
  damageSlow: 'Share of its speed a tank loses at 0 hp; it drops in step with the hp lost (0.2: 20 % slower near death). Higher: hurt tanks crawl; 0: damage never slows.',
  damageReload: 'Extra reload time at 0 hp as a share of the reload, in step with the hp lost (0.25: a quarter slower near death). Higher: hurt tanks fire much less; 0: no effect.',
  'damageSmoke.wisp': 'Share of its hp below which a tank trails light grey smoke (picture only). Higher: smokes sooner.',
  'damageSmoke.thick': 'Share of its hp below which a tank pours thick dark smoke (picture only). Higher: smokes heavily sooner.',
  reloadJitter: 'Each reload is randomly longer or shorter by up to this share (0.08 = 8 %), so guns do not fire in unison. Higher: more random firing rhythm; 0: every gun fires on a fixed beat.',
  uphillMin: 'The slowest an uphill slope can make a tank, as a share of its normal speed (0.35 = 35 %). Higher: steep slopes slow less; lower: steep slopes nearly stop a tank.',
  heightBonusPerMetre: 'Extra gun range, as a share, for every metre the shooter stands above its target (0.01 = 1 % per metre). Higher: high ground matters more.',
  chaseLeash: 'Metres an idle tank drives from where it stood to go after an enemy it sees outside its gun range; it drives back afterwards. 0: tanks stay put. Higher: units pursue further and spread out.',
  heightBonusMax: 'The most extra range height can ever give, as a share (0.3 = 30 %). Higher: hills are worth more; lower: caps the high-ground advantage.',
  splashFriendly: 'Share of splash damage (rockets, mines) that your own units take (0 = none, 1 = as much as enemies). Higher: friendly fire; 0: splash only hurts the enemy.',
  treeCover: 'How much lower the chance to hit is when the target stands among trees (0.4 = 40 % lower). Higher: forests protect more; 0: trees give no cover.',
  movingDodge: 'How much harder a moving target is to hit, at full speed (0.35 = 35 % lower hit chance). Higher: moving is a stronger defence; 0: standing still costs nothing.',
  dodgeSpeed: 'Target speed in m/s at which the moving-dodge bonus is full. Higher: tanks must go faster to dodge well; lower: even slow tanks dodge fully.',
  matchTime: 'Length of a duel in seconds (900 = 15 minutes). When it runs out the match is decided on points. Higher: longer matches.',
  'duelStart.light': `${U.light}s each side starts the duel with. Default 0: the match starts by buying (see startMoney). Higher: a bigger opening force and a faster fight.`,
  'duelStart.heavy': `${U.heavy}s each side starts the duel with. Higher: a stronger opening force; 0: no heavies at the start.`,
  'soot.factor': 'Size of the scorch mark a destroyed tank leaves, as a multiple of its body radius. Higher: bigger marks. Looks only.',
  'soot.hq': 'Radius in metres of the permanent scorch of a destroyed base. Higher: a bigger burn mark. Looks only.',
  'soot.structure': 'Radius in metres of the scorch a destroyed building leaves. Higher: a bigger burn mark. Looks only.',
  'build.radius': 'Metres from the edge of your HQ (or Workshop, where a kind allows it) within which you may place a building. Owner: 100. Higher: buildings can stand farther out.',
  'build.minGap': 'Metres a new building must keep from other buildings, HQs and the island\'s blocked ground. Higher: a looser base, more room to drive between buildings.',
  'build.startShare': 'Share of its full health a building has when it is placed; it grows to full as it is built. Higher: a fresh scaffold is harder to knock down.',
  'vision.light': `Metres round a ${U.light} that its side can see (fog of war). Enemy tanks outside every circle are hidden. Higher: scouts see further.`,
  'vision.heavy': `Metres round a ${U.heavy} that its side can see. Higher: ${U.heavy}s spot enemies sooner.`,
  'vision.salvage': `Metres round a ${U.salvage} that its side can see. Higher: ${U.salvage}s spot danger sooner.`,
  'vision.buggy': `Metres round a ${U.buggy} that its side can see: the farthest of all units. Higher: a better scout.`,
  'vision.base': 'Metres round the own base that its side always sees. Higher: attackers are spotted further out.',
  'vision.workshop': 'Metres round a finished Workshop that its side sees (both levels). Higher: a Workshop doubles as a watch post.',
  'structure.workshop.hp': 'Health of the Workshop at level 1 (the upgrade adds structure.workshop.upgradeHp). The HQ has 1500. Higher: harder to raid.',
  'structure.workshop.cost': `Price to place the Workshop, which unlocks the ${U.heavy}. With 200 to start and 2 a second, the first one comes after about 50 s of saving. Higher: a later ${U.heavy}.`,
  'structure.workshop.buildTime': 'Seconds the Workshop takes to rise after it is placed. Higher: a longer window to raid it.',
  'structure.workshop.upgradeCost': 'Price of the Workshop upgrade to level 2 (the Scorpion unlock). Higher: the Scorpion comes later.',
  'structure.workshop.upgradeTime': 'Seconds the Workshop upgrade takes. The Workshop keeps building and repairing meanwhile. Higher: a longer wait for the Scorpion.',
  'structure.workshop.upgradeHp': 'Health the upgrade adds to the Workshop (to its maximum and its current health; damage taken stays taken). Higher: a level-2 Workshop is harder to raid.',
  'hq.hp': 'Hit points of each side\'s base (HQ). Destroying it and every enemy Workshop wins the duel. Higher: bases last longer and fights run longer; lower: quicker rushes win.',
  'hq.defence.range': `Metres from the base footprint within which its ${H} rocket launcher shoots enemy tanks it can see. Higher: bases are harder to approach; lower: tanks can come closer.`,
  'hq.defence.damage': `Hit points a ${H} rocket takes off a tank per hit. Higher: bases punish raiders harder; lower: they only annoy.`,
  'hq.defence.reload': `Seconds between two ${H} rockets. Higher: fires less often; lower: a stream of rockets.`,
  'hq.defence.muzzleHeight': `Metres above the floor where base rockets leave the ${H}. It changes where the rockets appear and what blocks the line of sight.`,
  'hq.defence.shellSpeed': 'Speed of base rockets in m/s along their curved path (the horizontal speed is even, the climb and fall come with the arc). Flight time is the path length divided by this speed. Higher: they land sooner and are harder to dodge; lower: easier to avoid.',
  'hq.defence.arc': `How high the ${H} rockets arc, as a share of the distance they fly (the apex above the straight line). Higher: steeper, longer flights, so they land later and are easier to dodge; 0: straight shots.`,
  'hq.defence.crater': 'Radius in metres of the crater a missed base rocket digs. Looks only.',
  income: 'Money each side earns every second, always. Higher: more tanks sooner; lower: a slower, tighter match.',
  startMoney: 'Money each side has at the start; with no starting tanks (duelStart) this buys the first ones. Higher: a bigger first buy; 0: everyone waits for income.',
  'cost.light': `Price of a ${U.light}. Higher: fewer ${U.light}s per minute; lower: more of them.`,
  'cost.heavy': `Price of a ${U.heavy}. Higher: ${U.heavy}s are rarer; lower: they come quickly.`,
  'scrap.heap': 'Money paid for delivering a scrap heap, to whichever side tows it home (neutral scrap has no owner). Higher: the scrapyard is worth more fighting for.',
  'scrap.car': 'Money paid for delivering a scrap car wreck, to whichever side tows it home. Higher: the small cars around the island are worth a trip.',
  'scrap.bars': 'Money paid for delivering a bundle of steel bars, to whichever side tows it home. Higher: bars are worth more.',
  'scrapRadius.heap': `Body radius in metres of a scrap heap: the ground it blocks and how close a ${U.salvage} must come to lift it.`,
  'scrapRadius.car': `Body radius in metres of a scrap car wreck: the ground it blocks and how close a ${U.salvage} must come to lift it.`,
  'scrapRadius.bars': `Body radius in metres of a bundle of steel bars: the ground it blocks and how close a ${U.salvage} must come to lift it.`,
  'cost.buggy': `Price of a ${U.buggy}. Higher: fewer scouts; lower: more of them.`,
  'cost.salvage': `Price of a ${U.salvage}. Higher: fewer ${U.salvage}s, so wrecks stay on the field longer.`,
  unitCap: 'Most tanks a side may have, live plus queued (wrecks do not count). Higher: bigger armies; lower: smaller, more tactical fights.',
  'buildTime.light': `Seconds the base needs to build one ${U.light}. Higher: slower reinforcements; lower: faster.`,
  'buildTime.salvage': `Seconds the base needs to build one ${U.salvage}. Higher: slower; lower: faster.`,
  'buildTime.heavy': `Seconds the Workshop needs to build one ${U.heavy}. Higher: ${U.heavy}s arrive slowly; lower: faster.`,
  'buildTime.buggy': `Seconds the base needs to build one ${U.buggy}. Higher: slower; lower: faster.`,
  buildQueueMax: 'Units a building (the HQ, the Workshop) may have in its build queue (the one being built plus those waiting). Higher: more can be queued ahead; lower: buying must be paced.',
  doorTime: 'Seconds the garage door takes to open, and again to close. Higher: a longer wait before each unit rolls out; lower: quicker exits.',
  exitSpeed: 'Speed in m/s at which a finished unit rolls out of the bay across the apron. Higher: units clear the door sooner; lower: a longer traffic jam.',
  'repair.rate': 'Hit points a tank gets back every second inside the repair door (paid per hp, see repair.costShare). Higher: tanks are back in the fight sooner; lower: a long wait, and a queue of damaged tanks.',
  'repair.costShare': 'Share of a unit\'s price that a repair from nothing to full costs, paid per hp (0.65: a full Bison repair costs 162 of 250). Higher: repairs cost more; 0: free. Max 0.95.',
  abandonTime: 'Seconds a match waits with both players gone before it ends. Higher: more time to come back; lower: dead matches end sooner.',
};

/** Every number of RULES with its plain-English line, keyed by dotted path. */
export const EXPLAIN = { ...E };
const KIND_EXPLAIN = { salvage: SALVAGE }; // per-kind overrides of the tank lines
for (const kind of UNIT_KINDS) {
  for (const k of Object.keys(RULES[kind])) {
    EXPLAIN[`${kind}.${k}`] = KIND_EXPLAIN[kind]?.[k] || TANK[k];
  }
}
