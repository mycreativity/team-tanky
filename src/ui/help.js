// What every menu and options-bar button is and does (story 15): the long-press tooltip and the buttons' aria-describedby.
// The texts live here, in one place; the numbers come from RULES, so they stay in step with the admin's rules.
// A button gets `describe(el, key)` (keys: 'unit:<kind>', 'structure:<kind>', 'option:<id>', 'strike:airstrike', 'close'); installHelp() once on
// the page shows the tooltip after LONG_MS of a press (touch or mouse) or of the mouse resting on it. A press that showed the
// tooltip does not click the button; letting go closes it. Pure part (helpText, HELP_KEYS) has Node tests.

import { formatPrice } from './money_format.js';
import { RULES } from '../sim/rules.js';
import { ARMOURS, KINDS, UNIT_KINDS, weaponOf } from '../sim/kinds.js';
import { STRUCTURES, isExtension } from '../sim/structures.js';
import { UNIT_NAMES, structureName } from './names.js';

export const LONG_MS = 450;

export const ROLE = {
  // The roles of #170 (wiki Research-2026-12-12-unit-balance): who beats whom at equal money (tools/duel_matrix.mjs).
  light: 'Fast anti-armour tank: up close its gun cracks Lynxes, Bisons and Rhinos. Its shells do little to light units: a pack of Hares or Beetles beats it.',
  heavy: 'Heavy tank: long range, holds ground, beats Lynxes and Hares. Jackals up close, Beetles and Vipers beat it. Built at the tracked extension.',
  buggy: 'Scout: very fast, sees far ahead and is seen late. Its machine gun fires bursts that shred light units and, in a pack, Jackals; it hardly scratches heavy armour. What it sees, your other units can hit from further away.',
  mortar: 'Mortar truck: lobs shells over cover from far away, but not at anything close; they crack heavy armour and buildings. Needs something in front to see for it; the enemy sees it for a moment after each shot.',
  lynx: 'Light tracked tank with a quick autocannon: from beyond a Badger\'s reach it shreds Hares, Beetles and structures. Loses to Bisons and Jackals.',
  airdefence: `Air defence: deployed, it shoots enemy rockets and shells out of the air within ${RULES.airdefence.radius} m (Scorpion, Beetle, Hornet, the base launcher), about half of a two-rocket volley. ${RULES.airdefence.rockets} rockets, one more every ${RULES.airdefence.rearm} s. No gun: it never fires at the ground. Packed it protects nothing. At most ${KINDS.airdefence.max} at a time, built at the wheeled extension.`,
  artillery: `Rocket artillery that supports the front from behind it: ${RULES.artillery.minRange} to ${RULES.artillery.range} m, at what you see now. Place it behind your tanks and deploy it; it fires by itself, best at standing or slow targets and groups (its rockets take about 3.5 s to land), also at buildings. It sees only ${RULES.vision.artillery} m and cannot hit anything nearer than ${RULES.artillery.minRange} m, so on its own it never fires: another unit has to spot for it. From your base it reaches the middle of the field, never the enemy HQ. The enemy sees it for a moment after each volley. One at a time, built at the wheeled extension.`,
  howitzer: `Self-propelled howitzer: one heavy shell from ${RULES.howitzer.minRange} to ${RULES.howitzer.range} m at what your side sees, also over cover; never at anything closer. It stays where you put it and drives only when you send it. Breaks turrets and buildings from beyond their reach; it does little to light units, but hurts Bisons and holding lines. It fires while it drives, but hits half as often; the enemy sees it for a moment after each shot. Loses to anything that reaches it. At most ${KINDS.howitzer.max} a side. Built at the tracked extension.`,
  breaker: `Heavy breaker: drives up to turrets and the HQ and tears them down (${RULES.damageTable.demo.building} times the damage to buildings). Its gun reaches only ${RULES.breaker.range} m, is weak against light units and cannot hit helicopters: give it an escort. At most ${KINDS.breaker.max} a side. Built at the tracked extension.`,
  superheavy: `The largest tank, one a side: ${RULES.superheavy.hp} health and one heavy gun that takes Bisons and Rhinos first, up to ${RULES.superheavy.range} m. A small gun on its roof picks light units by itself within ${RULES.roofGun.range} m, also while it drives. Very slow. Beetles and Vipers hit it from further away, and a group of Jackals beats it up close. It needs a Plant. Built at the tracked extension.`, // the Bear (#433)
  atgm: `Missile car that hunts Bisons from an ambush: park it in a quiet spot and it raises its launcher by itself. Set up, the enemy sees it only up close; its missile reaches past a Bison's gun but cannot fire at anything nearer than ${RULES.atgm.minRange} m, flies a slack arc when far and a fast unit makes it miss. It sees only ${RULES.vision.atgm} m: beyond that another unit, a Hare for one, has to see the target. It fires by itself only at heavy and medium units. Dies quickly to Hares, Jackals and Beetles that find it.`,
  laser: `Small laser vehicle: its beam never misses and burns harder the longer it stays on one target, also while it drives. An enemy that drives into the beam catches it. Good against Hares, Beetles and Vipers; Jackals and Bisons beat it. By itself it burns down enemy drones within ${RULES.laser.droneReach} m. After ${RULES.laser.heatTime} s of fire it overheats and must cool for ${RULES.laser.reload} s: its wings glow with the heat, so strike an enemy one while they are bright. The enemy sees it while it fires. Built at the tracked extension.`,
  uav: `Drone truck, unarmed: it sends small drones from its rack while it stands (at most ${RULES.uav.inAir} in the air). While you have one, its button stays at the right edge. Tap it, then the ground: one watches there for ${RULES.uav.hoverTime} s (up to ${RULES.uav.watchRange} m) and attacks the first enemy unit it meets; tap an enemy you see: one dives on it and on nothing else (up to ${RULES.uav.strikeRange} m; a driving target can slip away). No drone leaves without your order. With the rack empty the button is grey with a price: tap it to buy a drone for every empty place, ${formatPrice(RULES.uav.droneCost)} each, aboard after ${RULES.uav.loadTime} s, also while it drives. Hares and the Mantis shoot drones down. At most ${KINDS.uav.max} a side.`,
  radar: `Radar vehicle, unarmed. Where it stands its mast comes up by itself in ${RULES.radar.openTime} s. Then it finds enemy units within ${RULES.radar.radius} m, also in the fog, and the small map shows where they are, not what they are. A deployed Mantis and set-up Vipers in that circle add their own. A set-up Viper can fire at what it finds, up to ${RULES.atgm.radarRange} m away. It finds no drones and no Viper that hides. The enemy sees where a working radar stands. The mast goes down before it drives. Only one a side. Built at the wheeled extension.`, // the Owl (#390)
  bomber: `Drone truck with one large winged drone, used once. Tap its button at the right edge, then a place you see ${RULES.bomber.reachMin} to ${RULES.bomber.reachMax} m from the truck, then [Launch]: it flies there and destroys what stands together, your own units too. A driving unit gets out of the way in time. Drag the line to bend its route round air defence. Hares, Geckos and the Mantis shoot it down, and it explodes where it falls. The truck stays where it is; tap the grey button for a new drone: ${formatPrice(RULES.bomber.droneCost)}, aboard in ${RULES.bomber.loadTime} s, also while it drives. A loaded truck that is destroyed explodes as well. At most ${KINDS.bomber.max} a side.`,
  picket: `Digs itself in: place it where the enemy will pass. After ${RULES.picket.digTime} s it stands in the ground, takes ${RULES.picket.dugShare === 0.5 ? 'half' : `${Math.round(100 * RULES.picket.dugShare)}%`} of the damage of straight shots and fires up to ${RULES.picket.range} m. It never fires while it drives or digs. A move order brings it out in ${RULES.picket.outTime} s. Shells and bombs from above do full damage: Beetles and Herons beat it, and so does a Bison. At most ${RULES.picket.max} a side. Built at the tracked extension.`, // the Armadillo (#431)
  raider: `Hit and run: six straight rockets in one burst, at ${RULES.raider.minRange} to ${RULES.raider.range} m, never closer, then ${RULES.raider.reload} s in which it can only drive. Good against Bisons and Vipers. Hares, Geckos and Lynxes beat it, and Jackals when it stays. Built at the wheeled extension.`, // the Fox (#429)
};
export const STRUCTURE_ROLE = {
  hq: `Your main building, standing from the start: it gives ${RULES.power.hq} power and has a rocket launcher. Tap it to place buildings. Its extensions are part of it: one health, and they fall with it. It is never rebuilt: lose it and you lose the match.`,
  extWheeled: `An extension of your HQ that builds the wheeled units: Hare, Fox, Jackal, Beetle, Scorpion, Mantis, Kestrel, Condor and Owl. Place it against the HQ or within ${RULES.build.hallRadius} m of it. Uses ${RULES.power.use} power. Part of the HQ: a hit on it is a hit on the HQ.`,
  extTracked: `An extension of your HQ that builds the tracked units: Armadillo, Gecko, Lynx, Viper, Bison, Heron, Rhino and Bear. Place it against the HQ or within ${RULES.build.hallRadius} m of it. Uses ${RULES.power.use} power. Part of the HQ: a hit on it is a hit on the HQ.`,
  plant: `Makes ${RULES.power.plant} power, enough for ${RULES.power.plant / RULES.power.use} buildings of your side; if an enemy destroys it, the building finished last stops first. Place it within ${RULES.build.hqRadius} m of your HQ.`,
  gunTurret: `Gun turret: guards the ground around it. Within ${RULES.build.hqRadius} m of your HQ. Uses ${RULES.power.use} power; without it, it does not fire.`,
  rocketTurret: `Rocket turret: long range, hits groups. Within ${RULES.build.hqRadius} m of your HQ. Uses ${RULES.power.use} power; without it, it does not fire.`,
  airbase: `Airbase (trial, sandbox only): home of one Dragonfly helicopter, bought here. It refuels it on the pad while it has power (uses ${RULES.power.use}).`,
};
const OPTION = {
  buyAir: () => `Dragonfly (trial): an attack helicopter for this Airbase, ${formatPrice(RULES.cost.dragonfly)}. It flies on fuel and comes back here to refuel; at most ${KINDS.dragonfly.max} a side.`,
  home: 'Return: the helicopter flies home to its Airbase, lands and refuels. It also turns home by itself when its fuel runs low.',
  deploy: () => `Deploy: the Scorpion puts its legs down and raises the pod (${RULES.artillery.deployTime} s). Deployed, it fires by itself at the most valuable target it sees within ${RULES.artillery.minRange}-${RULES.artillery.range} m (the red ring is the closest it fires, the outer one its reach); a move order folds it first (${RULES.artillery.foldTime} s). The Mantis plants its jacks and raises its launcher (${RULES.airdefence.deployTime} s); deployed, it guards the ring round it.`,
};

/** Why a drone order was refused (issue #263, uav.js orderDrone's reasons), for the line on screen. */
export const droneRefusal = (reason) => ({ drones: 'No drone ready', range: 'Out of the drones\' reach', invalid: 'Not a target you see' })[reason] ?? 'That cannot be done';

/** Why a Condor's launch was refused (issue #375, bomber.js orderLaunch's reasons), for the line on screen. */
export const launchRefusal = (reason) => ({ drones: 'No Condor with a drone', near: `Too close: at least ${RULES.bomber.reachMin} m`, range: 'Drive the Condor closer',
  seen: 'Only at a place you see', invalid: 'Not a target you see', long: 'That bend makes the route too long', offline: 'Not connected' })[reason] ?? 'That cannot be done';
/** Why a Vulture was not sent (issue #437, airstrike.js orderAirstrike's reasons), for the line on screen; `fill`: how full its meter is, in percents. */
export const strikeRefusal = (reason, fill = 0) => ({ seen: 'Your side must see the middle', filling: `Fight to fill it · ${fill}%`, loadout: 'Not in your loadout', offline: 'Not connected' })[reason] ?? 'That cannot be done';
/** Why new drones were not loaded (issues #375 and #396, loading.js orderLoad's reasons). */
export const loadRefusal = (reason) => ({ loaded: 'It has a drone already', flying: 'All drones are in the air', money: 'Not enough money', offline: 'Not connected' })[reason] ?? 'That cannot be done';

/** Why a missile at a radar contact was refused (issue #390, radar.js orderContact's reasons), for the line on screen; '' for what a tap cannot bring about. */
export const contactRefusal = (reason) => ({ reload: 'Reloading', old: 'Contact lost' })[reason] ?? '';

// Strong / weak against (issue #164): derived from RULES.damageTable, never typed. An armour class reads as its units (Hare, Beetle, ...).
const ARMOUR_WORD = { light: 'light', medium: 'medium', heavy: 'heavy' };
const armourText = (a, names) => (a === 'building' ? 'buildings' : `${ARMOUR_WORD[a]} armour${names ? ` (${UNIT_KINDS.filter((k) => KINDS[k].armour === a).map((k) => UNIT_NAMES[k]).join(', ')})` : ''}`);

/** The armour classes `kind`'s weapon does more (strong) and less (weak) than its plain damage to, by `table`: {strong, weak}. */
export function counterOf(kind, table = RULES.damageTable) {
  const row = table?.[weaponOf(kind)];
  const pick = (keep) => (row ? ARMOURS.filter((a) => keep(row[a] ?? 1)) : []);
  return { strong: pick((f) => f > 1), weak: pick((f) => f < 1) };
}

/**
 * "Strong against light armour (Hare, Beetle, Scorpion). Weak against buildings." for a unit or turret kind, from `table`; '' with a flat
 * row (the same factor against every armour: nothing to tell, today's 1.0 table) and for a kind without a weapon (the Kestrel, an extension). `names` false: the armour
 * classes without their units, "Strong against medium, heavy armour. Weak against light armour, buildings." (How to play's narrow cards).
 */
export function counterText(kind, table = RULES.damageTable, names = true) {
  const row = table?.[weaponOf(kind)];
  if (!row || new Set(ARMOURS.map((a) => row[a] ?? 1)).size === 1) return ''; // no weapon, or the same factor against every armour
  const { strong, weak } = counterOf(kind, table);
  const line = (word, list) => (list.length ? `${word} against ${list.map((a) => armourText(a, names)).join(', ')}.` : '');
  return [line('Strong', strong), line('Weak', weak)].filter(Boolean).join(' ');
}

/** Every key a button may have (for the test that each one has a text). */
export const HELP_KEYS = [...UNIT_KINDS.map((k) => `unit:${k}`), ...Object.keys(STRUCTURES).map((k) => `structure:${k}`), ...Object.keys(OPTION).map((k) => `option:${k}`), 'strike:airstrike', 'close'];

/** The tooltip's text for `key` ('' for an unknown one); a unit's or turret's ends with its strong / weak line by `table` (counterText). */
export function helpText(key, table = RULES.damageTable) {
  const [type, id] = String(key).split(':');
  if (type === 'unit' && KINDS[id]) {
    const r = RULES[id], gun = r.damage > 0 ? `, range ${r.range} m, damage ${r.damage}` : r.bombDamage > 0 ? `, blast damage ${r.bombDamage}` : ''; // the Condor (#375): one blast a drone
    return `${UNIT_NAMES[id]}. ${ROLE[id] ?? ''} Cost ${formatPrice(RULES.cost[id])}, hp ${r.hp}${gun}, speed ×${r.speedFactor}.${tail(counterText(id, table))}`;
  }
  if (type === 'structure' && STRUCTURES[id]) {
    const r = RULES.structure?.[id] ?? {}, gun = r.range ? `, range ${r.range} m, damage ${r.damage}` : '';
    const role = typeof STRUCTURE_ROLE[id] === 'function' ? STRUCTURE_ROLE[id]() : STRUCTURE_ROLE[id] ?? '';
    if (isExtension(id)) return `${structureName(id)}. ${role} Cost ${formatPrice(r.cost)}, builds in ${r.buildTime} s.`; // no health of its own: the HQ's (#385)
    const made = id === 'hq' ? `Hp ${r.hp}${gun}` : `Cost ${formatPrice(r.cost)}, hp ${r.hp}${gun}, builds in ${r.buildTime} s`; // the HQ is nobody's to buy (#294)
    return `${structureName(id)}. ${role} ${made}.${tail(counterText(id, table))} One that falls stays as a ruin that nobody can clear or build on.`;
  }
  if (type === 'option' && OPTION[id]) return typeof OPTION[id] === 'function' ? OPTION[id]() : OPTION[id];
  if (type === 'strike' && id === 'airstrike') {
    const r = RULES.airstrike;
    return `A heavy bomber, once a battle. Fighting fills its button: damage you do, and damage you take even faster. Full? Tap it, then drag a strip of ${(r.bombs - 1) * r.gap + 2 * r.blastRadius} x ${2 * r.blastRadius} m: where the bombs fall and which way it flies. Your side must see the middle. The first bomb falls ${r.leadTime} s later. The bombs hit friend and foe, not your own buildings. A ${UNIT_NAMES.airdefence} shoots it down with ${r.hits} hits.`;
  }
  if (type === 'close') return 'Close this menu (Esc). A tap on the ground closes it too.';
  return '';
}

const tail = (text) => (text ? ` ${text}` : '');

let texts = null; // the hidden holder of the aria-describedby texts

/** Gives `el` the help of `key`: the long-press tooltip and an aria-describedby text. `extra` (a lock reason) is added. */
export function describe(el, key, extra = '') {
  el.dataset.help = key;
  if (extra) el.dataset.helpExtra = extra; else delete el.dataset.helpExtra;
  if (typeof document === 'undefined') return;
  if (!texts) { texts = document.createElement('div'); texts.hidden = true; texts.id = 'help-texts'; document.body.appendChild(texts); }
  const id = `help-${key.replace(/[^a-z0-9]/gi, '-')}`;
  let span = document.getElementById(id);
  if (!span) { span = document.createElement('span'); span.id = id; texts.appendChild(span); }
  span.textContent = helpText(key);
  el.setAttribute('aria-describedby', id);
}

let hideTip = () => {}; // installHelp's hide, for hideHelp

/** Hides the tooltip and stops a pending one (a menu that closes or rebuilds its buttons calls it). */
export const hideHelp = () => hideTip();

/**
 * The tooltip on the page: a long press (touch or mouse) or the mouse resting on a [data-help] button. Call once.
 * `doc` and `timers` ({setTimeout, clearTimeout}) are the page's (tests pass stubs). Returns {tip, hide}.
 */
export function installHelp(doc = document, timers = globalThis) {
  const tip = doc.createElement('div');
  tip.id = 'tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  doc.body.appendChild(tip);
  let timer = 0, swallow = null, start = null;
  const show = (el) => {
    if (!el.isConnected) return; // its menu closed or rebuilt meanwhile
    tip.textContent = [helpText(el.dataset.help), el.dataset.helpExtra].filter(Boolean).join(' ');
    tip.hidden = false;
    const b = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, vw = doc.documentElement?.clientWidth || 800;
    tip.style.left = `${Math.max(8, Math.min(vw - w - 8, b.left + b.width / 2 - w / 2))}px`;
    tip.style.top = `${b.top - h - 8 >= 8 ? b.top - h - 8 : b.bottom + 8}px`;
  };
  const hide = () => { timers.clearTimeout(timer); timer = 0; tip.hidden = true; start = null; };
  hideTip = hide;
  const target = (e) => e.target?.closest?.('[data-help]');
  doc.addEventListener('pointerdown', (e) => {
    swallow = null;
    const el = target(e);
    hide();
    if (!el) return;
    start = { x: e.clientX, y: e.clientY };
    timer = timers.setTimeout(() => { timer = 0; show(el); if (!tip.hidden) swallow = el; }, LONG_MS);
  }, true);
  doc.addEventListener('pointermove', (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) hide(); }, true);
  for (const t of ['pointerup', 'pointercancel']) doc.addEventListener(t, () => {
    hide();
    timers.setTimeout(() => { swallow = null; }, 0); // after the click this release may give (which it swallows); none comes after a cancel
  }, true);
  doc.addEventListener('click', (e) => { // a press that showed the tooltip does not click
    if (swallow && swallow.contains(e.target)) { e.stopPropagation(); e.preventDefault(); }
    swallow = null;
  }, true);
  doc.addEventListener('contextmenu', (e) => { if (target(e)) e.preventDefault(); }, true); // no long-press menu on a phone
  // The mouse resting on a button (desktop): the same tooltip, gone when it leaves.
  doc.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse' || start) return;
    const el = target(e);
    if (!el || el.contains(e.relatedTarget)) return; // moving within the button
    timers.clearTimeout(timer);
    timer = timers.setTimeout(() => { timer = 0; show(el); }, LONG_MS);
  });
  doc.addEventListener('pointerout', (e) => { const el = target(e); if (e.pointerType === 'mouse' && el && !el.contains(e.relatedTarget) && !start) hide(); });
  return { tip, hide };
}
