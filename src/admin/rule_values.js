// How the Rules page (#462) names and orders the numbers of RULES: a short name, a measure and a block for each. The explanation itself is
// in groups.js (EXPLAIN). A number that is not here still shows, with its key as the name: a new rule never goes missing. Pure.
import { UNIT_KINDS, KINDS, roofOf } from '../sim/kinds.js';
import { isMoneyPath } from '../sim/rules_limits.js';
import { unitName, structureName } from '../ui/names.js';
import { EXPLAIN, groupOf } from './groups.js';
import { numberPaths } from './overrides.js';

const VALUES = { // key (the last part, or the whole path): [name, measure]
  hp: ['Health', 'points'], size: ['Size', 'times'], damageSlow: ['Slower when damaged', 'share'], damageReload: ['Reloads slower when damaged', 'share'], bodyRadius: ['Body', 'm'], dodge: ['Dodge', 'share'],
  damage: ['Damage', 'points'], reload: ['Reload', 's'], range: ['Range', 'm'], minRange: ['Nearest shot', 'm'], accuracy: ['Aim', 'share'], accuracyFalloff: ['Aim lost far away', 'share'], moveFire: ['Aim while driving', 'share'], salvo: ['Shots in a burst', 'shots'], salvoGap: ['Between two shots', 's'],
  shellSpeed: ['Speed of the shell', 'm/s'], turretRate: ['Turret turns', 'rad/s'], splash: ['Blast', 'm'], splashShare: ['Damage of the blast', 'share'], splashFriendly: ['Blast on own units', 'share'], arc: ['Height of the arc', 'times'], buildingShare: ['Damage to buildings', 'share'], hqDamage: ['Damage to an HQ', 'points'],
  spreadBase: ['Scatter nearby', 'm'], spreadPerM: ['Scatter per metre', 'm'], rockets: ['Rockets', 'pieces'], rearm: ['Rearms in', 's'], hitChance: ['Hits a drone', 'share'], hits: ['Hits it can take', 'hits'], heatTime: ['Overheats after', 's'],
  speedFactor: ['Top speed', 'times'], accel: ['Speeds up', 'm/s²'], turnRate: ['Turns', 'rad/s'], turnRadius: ['Turning circle', 'm'], uphillK: ['Slower uphill', 'times'], waterFactor: ['Speed in water', 'times'], deployTime: ['Sets up in', 's'], setupTime: ['Sets up in', 's'], foldTime: ['Folds up in', 's'],
  stealth: ['Seen from', 'times'], hiddenStealth: ['Seen from while hidden', 'times'], revealTime: ['Seen after a shot', 's'], vision: ['Sees', 'm'],
  muzzleForward: ['Muzzle, forward', 'm'], muzzleHeight: ['Muzzle, height', 'm'], muzzlePivot: ['Muzzle, turning point', 'm'], crater: ['Crater', 'm'], bombCrater: ['Crater of the bomb', 'm'], droneCrater: ['Crater of a drone', 'm'], launchHeight: ['Launch height', 'm'], ruinHeight: ['Height of the ruin', 'share'],
  fill: ['Meter full at', 'health'], takenShare: ['Damage taken counts', 'times'],
  cost: ['Price', ''], buildTime: ['Built in', 's'], droneCost: ['Price of a drone', ''], hqValue: ['Worth of an HQ', ''], matchTime: ['Length of a battle', 's'], 'finalPhase.seconds': ['Starts before the end', 's'], 'finalPhase.money': ['Money', 'times'], 'finalPhase.hq': ['Damage to an HQ', 'times'], income: ['Money at the start', 'a second'], incomeEnd: ['Money at the end', 'a second'], startMoney: ['Money to start with', ''],
};
const words = (key) => { const t = key.replace(/([A-Z])/g, ' $1').replace(/[._]/g, ' ').toLowerCase().trim(); return t[0].toUpperCase() + t.slice(1); };

export const SECTIONS = [
  { id: 'survive', title: 'Survive', sub: 'Health and armour', keys: ['hp', 'size', 'damageSlow', 'damageReload', 'dodge', 'hits', 'bodyRadius'] },
  { id: 'shoot', title: 'Shoot', sub: 'Damage, reach and aim', keys: ['damage', 'reload', 'range', 'accuracy', 'accuracyFalloff', 'moveFire', 'salvo', 'salvoGap', 'minRange', 'shellSpeed', 'turretRate', 'splash', 'splashShare', 'splashFriendly', 'arc', 'buildingShare', 'spreadBase', 'spreadPerM', 'rockets', 'rearm', 'beamStart', 'rampTime', 'tick', 'heatTime'] },
  { id: 'move', title: 'Move', sub: 'Speed, turning, hills and water', keys: ['speedFactor', 'accel', 'turnRate', 'turnRadius', 'uphillK', 'waterFactor', 'deployTime', 'setupTime', 'foldTime'] },
  { id: 'special', title: 'What only it can do', sub: 'Drones, radar, the bomb and other things of its own', keys: null },
  { id: 'hide', title: 'Hide and be seen', sub: 'Sight, stealth and muzzle flash', keys: ['vision', 'stealth', 'revealTime', 'hiddenStealth'] },
  { id: 'buy', title: 'Buy', sub: 'Price and building time', keys: ['cost', 'buildTime'] },
  { id: 'looks', title: 'Only looks', sub: 'Muzzle place and craters. They change nothing in a battle', keys: ['muzzleForward', 'muzzleHeight', 'muzzlePivot', 'crater', 'bombCrater', 'droneCrater', 'launchHeight'] },
];
const sectionOf = (key) => (SECTIONS.find((s) => s.keys?.includes(key)) ?? SECTIONS[3]).id;

const MOUNTED = Object.fromEntries(UNIT_KINDS.filter(roofOf).map((k) => [roofOf(k), k])); // a small gun on a unit has numbers of its own (RULES.roofGun): on that unit's page, under what only it can do (#433)

/** Groups of groups.js that are not a unit, in blocks of the list. */
export const BATTLE = [
  ['money', 'Match and money', ['Match', 'Money and buying', 'Build queue', 'Ranks']],
  ['buildings', 'Buildings and power', ['Base', 'Buildings', 'Turrets', 'Power']],
  ['ground', 'Ground and vision', ['Damage', 'Dodge and cover', 'Vision', 'Slopes', 'Trees', 'Wear', 'Other']],
  ['vulture', 'Vulture', ['Vulture']], // a bomber on request, no unit (#437)
  ['computer', 'Computer player', ['Computer player']],
];

/** Every number of `defaults`: {key, path, def, unit | null, page, section, name, title, measure, money, why, hint}. */
export function valuesOf(defaults) {
  return numberPaths(defaults).map(([path, def]) => {
    const key = path.join('.'), [first, second] = path;
    const unit = KINDS[first] ? first : MOUNTED[first] ? MOUNTED[first] : ['cost', 'buildTime', 'vision'].includes(first) && KINDS[second] ? second : null; // price, building time and sight are of the unit
    const own = unit ? (first === unit ? path.slice(1).join('.') : MOUNTED[first] ? path.join('.') : first) : path.at(-1);
    const group = unit ? null : groupOf(first, second), money = isMoneyPath(key);
    const [plain, measure] = VALUES[key] ?? VALUES[own] ?? VALUES[MOUNTED[first] && path.at(-1)] ?? [words(own), ''], name = MOUNTED[first] ? `${words(first)}: ${plain.toLowerCase()}` : plain;
    let title = name;
    if (!unit) { // "Badger: damage", "Easy: think", "Mg against light"
      const inside = path.slice(0, -1).filter((p) => !['structure', 'bot', 'damageTable', 'cost', 'buildTime', 'vision', 'airstrike'].includes(p));
      const last = first === 'vision' || first === 'cost' || first === 'buildTime' ? `${structureName(second)}: ${(VALUES[first]?.[0] ?? words(first)).toLowerCase()}` : first === 'damageTable' ? `${words(second)} against ${path[2]}` : null;
      const of = inside.map((p) => (structureName(p) === p ? words(p) : structureName(p))).join(' ');
      title = last ?? (of ? `${of}: ${name.toLowerCase()}` : name);
    }
    const why = EXPLAIN[key] ?? '';
    return { key, path, def, unit, page: unit ?? BATTLE.find(([, , groups]) => groups.includes(group))?.[0] ?? 'ground', section: unit ? sectionOf(own) : group, own, name: unit ? name : title, title: unit ? `${unitName(unit)}: ${name.toLowerCase()}` : title, measure: money ? '' : measure, money, why,
      hint: why.split(/(?<=[a-z0-9)%])\.\s/)[0].replace(/\.$/, '') };
  });
}
export const UNITS = UNIT_KINDS;
/** All kinds with a page: the trial ones last. */
export const kindsOf = (values) => [...UNIT_KINDS, ...new Set(values.filter((v) => v.unit && !UNIT_KINDS.includes(v.unit)).map((v) => v.unit))];
