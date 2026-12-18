// What every menu and options-bar button is and does (story 15): the long-press tooltip and the buttons' aria-describedby.
// The texts live here, in one place; the numbers come from RULES, so they stay in step with the admin's rules.
// A button gets `describe(el, key)` (keys: 'unit:<kind>', 'structure:<kind>', 'option:<id>', 'close'); installHelp() once on
// the page shows the tooltip after LONG_MS of a press (touch or mouse) or of the mouse resting on it. A press that showed the
// tooltip does not click the button; letting go closes it. Pure part (helpText, HELP_KEYS) has Node tests.

import { formatPrice } from './money_format.js';
import { RULES, pushOf, pushesAll } from '../sim/rules.js';
import { ARMOURS, KINDS, UNIT_KINDS, weaponOf } from '../sim/kinds.js';
import { STRUCTURES } from '../sim/structures.js';
import { UNIT_NAMES, structureName } from './names.js';
import { repairCostPerHp } from '../sim/repair.js';

export const LONG_MS = 450;

export const ROLE = {
  light: 'Fast tank: strikes up close and from the side.',
  heavy: 'Heavy tank: long range, holds ground. Built at the Tank Works.',
  salvage: `Builds every building and lays the cables, and tows wrecks and scrap home for money once an HQ stands. Automatic is on until you give it a job. Lose your last one before the first HQ stands and you lose the match.`,
  buggy: 'Scout: very fast, sees far ahead, light gun.',
  mortar: 'Mortar truck: lobs shells over cover from far away, but not at anything close. Needs something in front to see for it; the enemy sees it for a moment after each shot.',
  lynx: 'Light tracked tank: cheap and quick, a smaller Bison. Loses to a Bison or two Jackals, good against structures and lone scouts.',
  airdefence: `Air defence: deployed, it shoots enemy rockets and shells out of the air within ${RULES.airdefence.radius} m (Scorpion, Beetle, Hornet, the base launcher), about half of a two-rocket volley. ${RULES.airdefence.rockets} rockets, one more every ${RULES.airdefence.rearm} s. No gun: it never fires at the ground. Packed it protects nothing. At most ${KINDS.airdefence.max} at a time, built at an upgraded Workshop.`,
  artillery: 'Rocket artillery that supports the front from behind it: 150 m range, at what you see now. Place it behind your tanks and deploy it; it fires by itself, best at standing or slow targets and groups (its rockets take about 3.5 s to land), also at buildings. It sees only 30 m and cannot hit anything nearer than 40 m, so on its own it never fires: another unit has to spot for it. The enemy sees it for a moment after each volley. One at a time, built at an upgraded Workshop.',
  howitzer: `Self-propelled howitzer: one heavy shell from ${RULES.howitzer.minRange} to ${RULES.howitzer.range} m at what your side sees, also over cover; never at anything closer. Breaks turrets and parked tanks from beyond their reach. It fires while it drives, but hits half as often; the enemy sees it for a moment after each shot. Loses to anything that reaches it. At most ${KINDS.howitzer.max} a side. Built at the Tank Works.`,
  jammer: `Blackout truck: select it, tap [Blackout] and a place within ${RULES.jammer.reach} m. It charges for ${RULES.jammer.chargeTime} s, seen and heard by both sides; then everything with power within ${RULES.jammer.radius} m goes dark for ${RULES.jammer.blackoutTime} s: turrets and the base launcher stop, Workshops pause, a Mantis stops, missiles and drones fall. Yours too: aim. A hit while it charges breaks it. Then ${RULES.jammer.recharge} s to recharge. No gun. At most ${KINDS.jammer.max} a side, built at an upgraded Workshop.`,
  breaker: `Heavy breaker: drives up to turrets and the HQ and tears them down (${RULES.damageTable.demo.building} times the damage to buildings), and pushes every wreck aside. Its gun reaches only ${RULES.breaker.range} m, is weak against light units and cannot hit helicopters: give it an escort. At most ${KINDS.breaker.max} a side. Built at the Tank Works, level 2.`,
  atgm: 'Missile car that hunts Bisons from an ambush: park it in a quiet spot and it raises its launcher by itself. Set up, the enemy sees it only up close; its missile reaches past a Bison\'s gun and fires by itself only at heavy and medium units. Dies quickly to Hares, Jackals and Beetles that find it.',
  uav: `Drone truck, unarmed: it sends small drones from its rack while it stands (at most ${RULES.uav.inAir} in the air). Tap [Drone], then the ground: one watches there for ${RULES.uav.hoverTime} s (up to ${RULES.uav.watchRange} m); then an enemy you see: one dives on it (up to ${RULES.uav.strikeRange} m; a driving target can slip away). It makes a new drone every ${RULES.uav.makeTime} s, up to ${RULES.uav.drones}. Hares and the Mantis shoot drones down. At most ${KINDS.uav.max} a side.`,
};
export const STRUCTURE_ROLE = {
  hq: `Your main building: it makes Mules only, takes in wrecks, gives ${RULES.power.hq} power and has a rocket launcher. The first one is free and a Mule places it first, nothing else can be bought before; a new one after it fell costs money. Keep ${RULES.build.enemyStart} m from the enemy start: "Too close to the enemy start".`,
  workshop: `Builds the wheeled units: Hare, Jackal, Beetle and Viper; upgrade it for the Scorpion, the Mantis and the Bat. Uses ${RULES.power.use} power.`,
  tankWorks: `Builds the tracked tanks: Lynx, Bison and Heron; the Rhino comes with its level 2. Uses ${RULES.power.use} power.`,
  repairBay: `Repair bay: an open frame with welding arms. Units drive through it and are mended one at a time, paid per hp; the others wait in line behind it. It upgrades a Mule for ${formatPrice(RULES.structure.repairBay?.upgradeCost ?? 0)} (only an upgraded Mule builds turrets). Works only with power (uses ${RULES.power.use}). Its ruin blocks the ground.`,
  plant: `Makes ${RULES.power.plant} power, enough for ${RULES.power.plant / RULES.power.use} buildings. Its cables carry it; an enemy can cut a cable or destroy the Plant, and what it fed stops. Keep ${RULES.build.enemyStart} m from the enemy start: "Too close to the enemy start".`,
  gunTurret: `Gun turret: guards the ground around it. Uses ${RULES.power.use} power; without it, it does not fire. Only an upgraded Mule builds it.`,
  rocketTurret: `Rocket turret: long range, hits groups. Uses ${RULES.power.use} power; without it, it does not fire. Only an upgraded Mule builds it.`,
  airbase: `Airbase (trial, sandbox only): home of one Dragonfly helicopter, bought here. It refuels it on the pad while it has power (uses ${RULES.power.use}).`,
};
const OPTION = {
  auto: 'Automatic: the Mule finds wrecks and tows them home by itself. A building job or a move order stops it; tap again to give orders yourself.',
  cable: () => `Cable: tap two of your buildings and a Mule lays a cable between them, so one cut does not switch everything off. The first ${RULES.power.freeCable} m are free, then ${formatPrice(RULES.power.cost)} a metre. Cables come by themselves when a Mule builds. An enemy can cut a piece; tap it and a Mule mends it for its price.`,
  repair: () => `Repair: the unit drives to your repair bay, waits its turn, is mended on it and drives off at the far end. Costs money per hp (a Jackal ${formatPrice(repairCostPerHp('light'))} a hp). Needs a repair bay with power.`,
  upgradeMule: () => `Upgrade: the Mule drives to your repair bay and is upgraded there in ${RULES.structure.repairBay.upgradeTime} s for ${formatPrice(RULES.structure.repairBay.upgradeCost)}. Only an upgraded Mule builds turrets.`,
  upgrade: () => `Upgrade: the Workshop gets stronger and can build more tanks. Costs ${formatPrice(RULES.structure.workshop.upgradeCost)}.`,
  rack: () => `Rocket rack: every Scorpion fires ${RULES.artillery.rackVolley} rockets a volley instead of ${RULES.artillery.salvo}. Costs ${formatPrice(RULES.structure.workshop.rackCost)}; lost with the Workshop.`,
  buyAir: () => `Dragonfly (trial): an attack helicopter for this Airbase, ${formatPrice(RULES.cost.dragonfly)}. It flies on fuel and comes back here to refuel; at most ${KINDS.dragonfly.max} a side.`,
  home: 'Return: the helicopter flies home to its Airbase, lands and refuels. It also turns home by itself when its fuel runs low.',
  deploy: () => `Deploy: the Scorpion puts its legs down and raises the pod (${RULES.artillery.deployTime} s). Deployed, it fires by itself at the most valuable target it sees within ${RULES.artillery.minRange}-${RULES.artillery.range} m (the red ring is the closest it fires, the outer one its reach); a move order folds it first (${RULES.artillery.foldTime} s). The Mantis plants its jacks and raises its launcher (${RULES.airdefence.deployTime} s); deployed, it guards the ring round it.`,
};

/** Why a drone order was refused (issue #263, uav.js orderDrone's reasons), for the line on screen. */
export const droneRefusal = (reason) => ({ drones: 'No drone ready', range: 'Out of the drones\' reach', invalid: 'Not a target you see' })[reason] ?? 'That cannot be done';
export const blackoutRefusal = (reason) => ({ reach: 'Out of the Bat\'s reach', recharge: 'The Bat is still recharging', busy: 'The Bat is already charging', invalid: 'No Bat can do that' })[reason] ?? 'That cannot be done'; // issue #264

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
 * row (the same factor against every armour: nothing to tell, today's 1.0 table) and for a kind without a weapon (the salvage tank, the Workshop). `names` false: the armour
 * classes without their units, "Strong against medium, heavy armour. Weak against light armour, buildings." (How to play's narrow cards).
 */
export function counterText(kind, table = RULES.damageTable, names = true) {
  const row = table?.[weaponOf(kind)];
  if (!row || new Set(ARMOURS.map((a) => row[a] ?? 1)).size === 1) return ''; // no weapon, or the same factor against every armour
  const { strong, weak } = counterOf(kind, table);
  const line = (word, list) => (list.length ? `${word} against ${list.map((a) => armourText(a, names)).join(', ')}.` : '');
  return [line('Strong', strong), line('Weak', weak)].filter(Boolean).join(' ');
}

/** "Pushes wrecks: none / light / heavy / all." (issue #257), from the kind's strength: heavy from what moves a Bison's wreck, all from what drives straight through every wreck. */
export function pushText(kind) {
  const s = pushOf(kind);
  const word = pushesAll(kind) ? 'all' : !(s > 0) ? 'none' : s < RULES.heavy.weight ? 'light' : 'heavy';
  return `Pushes wrecks: ${word}.`;
}

/** Every key a button may have (for the test that each one has a text). */
export const HELP_KEYS = [...UNIT_KINDS.map((k) => `unit:${k}`), ...Object.keys(STRUCTURES).map((k) => `structure:${k}`), ...Object.keys(OPTION).map((k) => `option:${k}`), 'close'];

/** The tooltip's text for `key` ('' for an unknown one); a unit's or turret's ends with its strong / weak line by `table` (counterText). */
export function helpText(key, table = RULES.damageTable) {
  const [type, id] = String(key).split(':');
  if (type === 'unit' && KINDS[id]) {
    const r = RULES[id], gun = r.damage > 0 ? `, range ${r.range} m, damage ${r.damage}` : '';
    return `${UNIT_NAMES[id]}. ${ROLE[id] ?? ''} Cost ${formatPrice(RULES.cost[id])}, hp ${r.hp}${gun}, speed ×${r.speedFactor}. ${pushText(id)}${tail(counterText(id, table))}`;
  }
  if (type === 'structure' && STRUCTURES[id]) {
    const r = RULES.structure?.[id] ?? {}, gun = r.range ? `, range ${r.range} m, damage ${r.damage}` : '';
    const role = typeof STRUCTURE_ROLE[id] === 'function' ? STRUCTURE_ROLE[id]() : STRUCTURE_ROLE[id] ?? '';
    const price = id === 'hq' ? `Cost ${formatPrice(r.firstCost)} the first time, then ${formatPrice(r.cost)}` : `Cost ${formatPrice(r.cost)}`;
    return `${structureName(id)}. ${role} ${price}, hp ${r.hp}${gun}, builds in ${id === 'hq' ? `${r.firstBuildTime} s the first time, then ${r.buildTime} s` : `${r.buildTime} s`}.${tail(counterText(id, table))} Buildings cannot be repaired; one that falls stays as a ruin that nobody can clear or build on.`;
  }
  if (type === 'option' && OPTION[id]) return typeof OPTION[id] === 'function' ? OPTION[id]() : OPTION[id];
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
