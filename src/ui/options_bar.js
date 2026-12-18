// The options bar: action tiles for what the selected units can be set to, in the dock flush with the bottom right corner
// (style.css #options, issue #106: the same place the building menu uses, never both at once). A tile is 52 px: an icon and a
// short word, or the price for an option that costs money (optionTile); the whole label ("Repair · 32.5K") is its name and
// tooltip. The selection's line (repair, the Scorpion, a turret) sits left of the dock with no panel (.option-status).
// One def per option; a unit kind that needs a new option adds a def, this code stays.
// The pure part (OPTION_DEFS, optionButtons, toggleTarget) has Node tests; createOptionsBar is the
// thin DOM layer, which writes the DOM only when the list of buttons or a state changes.
//
// Automatic (toggle) applies to the selected salvage tanks only; it shows on only when all of them
// are on. A tap sets all of them to the opposite of what is shown.

// Repair (a button, not a toggle) shows for selected tanks that are damaged and not already on their way, in a door or loaded;
// its label carries the price of mending the selected ones to full (src/sim/repair.js: money per hp; no automatic repair exists).
// Repairs happen only at a repair bay (issue #242): without a finished, standing one of the side the tile is greyed (still tappable: the
// refused cue) and the line says "Needs a repair bay". [Upgrade] on a selected Mule that is not upgraded (issue #242: only an upgraded Mule
// builds turrets) sends it to a repair bay for the upgrade, greyed the same way without one or the money.
// Upgrade (story 06) shows for a selected own level-1 Workshop that is finished and not upgrading: "Upgrade · 200", greyed (still
// tappable: the caller gives the refused cue) while the money is short. Rocket rack (story 01) is the same for a level-2 Workshop:
// "Rocket rack · 200K" (the Workshop's third level: a Scorpion volley of rackVolley rockets); the caller sends the same upgrade. A selected Workshop's line (structureStatus) says what it
// builds ("Building: Bison 60 % · Queue: 2") or "Upgrading 40 %". No structure ever gets Repair (buildings are never repaired).
import { formatPrice } from './money_format.js';
import { RULES } from '../sim/rules.js';
import { UNIT_NAMES, structureName } from './names.js';
import { STRUCTURES, structureMaxHp } from '../sim/structures.js';
import { repairCost, repairStepCost } from '../sim/repair.js';
import { describe, hideHelp } from './help.js';
import { KINDS, deploys, isAntiAir, isManual } from '../sim/kinds.js';
import { waitOf } from '../sim/artillery.js';
import { rocketsOf } from '../sim/airdefence.js';
import { shownNumber } from '../sim/unit_numbers.js';
import { icon } from './icons.js';

// The Scorpion (story 01): [Deploy/Fold] (a toggle: on while deploying or deployed, then labelled "Fold" (onLabel); a tap folds it again). It
// fires by itself (issue #231), so it has no other option. Its line (artilleryStatus) says what it does: "Deploying 40 %", "Folding", and
// deployed "Auto" (with " · Firing" or " · Reloading 12 s"; plain "Auto" while nothing is in range) or "Waiting: targets too fast" when
// only fast drivers are in range.
const deployed = (u) => u.deploy === 1 || u.deploy === 2;
let bays = true; // whether the player's side has a finished, standing repair bay (setBays, from the caller each frame)
/** The caller says whether the side has a repair bay (issue #242): Repair and the Mule's Upgrade are greyed without one. */
export const setBays = (on) => { bays = !!on; };
const onTrip = (u) => !!u.repair || !!u.tow || !!(u.exit && !u.exit.arrived);

export const OPTION_DEFS = [
  { id: 'auto', label: 'Automatic', toggle: true, appliesTo: (u) => u.kind === 'salvage' },
  { id: 'repair', label: 'Repair', toggle: false, appliesTo: (u) => !u.building && !KINDS[u.kind]?.air && u.hp < RULES[u.kind]?.hp && !onTrip(u), busy: () => !bays, price: repairCost },
  { id: 'upgradeMule', label: 'Upgrade', toggle: false, short: true, appliesTo: (u) => !u.building && u.kind === 'salvage' && !u.upgraded && !onTrip(u), busy: () => !bays, price: () => RULES.structure.repairBay.upgradeCost },
  { id: 'upgrade', label: 'Upgrade', toggle: false, short: true, appliesTo: (u) => u.building && u.kind === 'workshop' && u.level === 1 && u.built >= 1 && !u.ruin, busy: (u) => u.upgrade > 0, price: () => RULES.structure.workshop.upgradeCost },
  { id: 'upgradeWorks', label: 'Upgrade', toggle: false, short: true, appliesTo: (u) => u.building && u.kind === 'tankWorks' && u.level === 1 && u.built >= 1 && !u.ruin, busy: (u) => u.upgrade > 0, price: () => RULES.structure.tankWorks.upgradeCost }, // issue #249: the Tank Works' level 2 (the Rhino)
  { id: 'rack', label: 'Rocket rack', toggle: false, short: true, appliesTo: (u) => u.building && u.kind === 'workshop' && u.level === 2 && u.built >= 1 && !u.ruin, busy: (u) => u.upgrade > 0, price: () => RULES.structure.workshop.rackCost },
  // The Dragonfly trial (issue #265, src/sim/air.js): [Dragonfly] on a selected own Airbase without its helicopter (greyed while one is built); [Return] on a flying one.
  { id: 'buyAir', label: 'Dragonfly', toggle: false, short: true, appliesTo: (u) => u.building && u.kind === 'airbase' && u.built >= 1 && !u.ruin && !u.hasAir, busy: (u) => !!u.make, price: () => RULES.cost.dragonfly },
  { id: 'home', label: 'Return', toggle: false, appliesTo: (u) => !u.building && u.kind === 'dragonfly' && u.base != null && !u.dry },
  { id: 'deploy', label: 'Deploy', onLabel: 'Fold', toggle: true, appliesTo: (u) => !u.building && deploys(u.kind), isOn: deployed }, // the Scorpion and the Mantis
];

/**
 * The line of a selected Scorpion `u` (story 01, issue #231). '' for another kind.
 */
export function artilleryStatus(u) {
  if (!u || !isManual(u.kind)) return '';
  if (u.deploy === 1) return `Deploying ${Math.min(99, Math.floor(100 * (u.unfold ?? 0)))} %`;
  if (u.deploy === 3) return 'Folding';
  if (u.deploy !== 2) return '';
  const wait = u.wait ?? waitOf(u); // online: the server's word; the sandbox: the unit itself
  if (wait === 'fast') return 'Waiting: targets too fast';
  return u.volley ? 'Auto · Firing' : u.reload > 0 && wait !== 'none' ? `Auto · Reloading ${Math.ceil(u.reload)} s` : 'Auto';
}

/**
 * The line of a selected Mantis `u` (issue #246): "Deploy to protect" packed, "Deploying 40 %", "Folding", and deployed "3 of 4 rockets · next in 4 s"
 * ("4 of 4 rockets" when full). The rockets come from the unit (the sandbox) or its route (online: `rockets`, `rearm`). '' for another kind.
 */
export function airDefenceStatus(u) {
  if (!u || !isAntiAir(u.kind)) return '';
  if (u.deploy === 1) return `Deploying ${Math.min(99, Math.floor(100 * (u.unfold ?? 0)))} %`;
  if (u.deploy === 3) return 'Folding';
  if (u.deploy !== 2) return 'Deploy to protect';
  const r = rocketsOf(u);
  return `${r.ready} of ${r.max} rockets${r.next !== null ? ` · next in ${Math.max(1, Math.ceil(r.next))} s` : ''}`;
}

/** The line of a selected building `s` (a turret: its name and health; one that makes units: see below) ({upgrade}) with its own build queue `build` ({queue, left}): '' when it has nothing to say. */
export function structureStatus(s, build = null, net = null) {
  return withPower(workStatus(s, build), s, net);
}

/** The line `work` of building `s` with its power line behind it. */
export function withPower(work, s, net) {
  const power = powerStatus(s, net);
  return work && power ? `${work} · ${power}` : work || power;
}

/** The power line of a building (issue #234): what its network uses of what it makes (`net`, power.js networkOf), or that it stands without. Plain until #236. */
export function powerStatus(s, net) {
  if (!net || !s || s.ruin || s.built < 1) return '';
  return s.powered === false ? (net.made > 0 ? `No power: ${net.used} needed, ${net.made} made` : 'No power: no cable to a source') : `Power: ${net.used} of ${net.made} used`;
}

function workStatus(s, build) {
  if (!s || s.ruin) return '';
  if (STRUCTURES[s.kind]?.gun || s.kind === 'plant') return `${structureName(s.kind)} · ${Math.ceil(s.hp)}/${structureMaxHp(s)}`; // a turret (story 05): its health; no options, it cannot be repaired
  if (s.kind === 'airbase') return s.make ? `Building: Dragonfly ${Math.max(0, Math.min(99, Math.floor(100 * (1 - s.make.left / RULES.buildTime[s.make.kind]))))} %` : ''; // issue #265
  if (s.upgrade > 0) return `Upgrading ${Math.min(99, Math.floor(100 * s.upgrade))} %`;
  const q = build?.queue ?? [];
  if (!q.length) return '';
  const pct = Math.max(0, Math.min(99, Math.floor(100 * (1 - build.left / RULES.buildTime[q[0]]))));
  return `Building: ${UNIT_NAMES[q[0]] ?? q[0]} ${pct} %${q.length > 1 ? ` · Queue: ${q.length}` : ''}`;
}

/**
 * The selection line (issue #111): the tactical numbers the selected units carry on their plates, so the player can
 * match the unit on screen: one unit "Bison #14", several "#14 #25 #36" (at most SELECTION_SHOWN, then "+2"). '' when
 * no unit with a number is selected (a building, or an older tuple without one). The line yields to the repair and the
 * Scorpion lines. Issue #169: one selected unit with a rank adds " · Rank 2" (selectionRank gives the chevrons above the line).
 */
export const SELECTION_SHOWN = 5;
export function selectionLabel(units) {
  let first = null, n = 0, text = '';
  for (const u of units) {
    const k = u.building ? 0 : shownNumber(u.serial);
    if (!k) continue;
    if (!first) first = u;
    if (n < SELECTION_SHOWN) text += `${n ? ' ' : ''}#${k}`;
    n++;
  }
  const rank = selectionRank(units), tail = rank ? ` · Rank ${rank}` : ''; // issue #169: the same rank as the chevrons
  if (!first) { const u = rank ? units.find((k) => !k.building) : null; return u ? `${UNIT_NAMES[u.kind] ?? u.kind}${tail}` : ''; } // a ranked unit without a plate number
  if (n === 1) return `${UNIT_NAMES[first.kind] ?? first.kind} ${text}${tail}`;
  return n > SELECTION_SHOWN ? `${text} +${n - SELECTION_SHOWN}` : text;
}

/** The rank (1..3) whose chevrons the selection line shows: the one selected unit's (buildings aside), with or without a plate number; 0 for several (issue #169). */
export function selectionRank(units) {
  let rank = 0, n = 0;
  for (const u of units) if (!u.building) { n++; rank = Math.min(3, u.rank | 0); }
  return n === 1 ? rank : 0;
}

const BAY_DEFS = OPTION_DEFS.filter((d) => d.id === 'repair' || d.id === 'upgradeMule');

/** The buttons for `units` (the selected ones): [{id, label, toggle, on, ids}], none when no def applies. */
export function optionButtons(units, defs = OPTION_DEFS) {
  const out = [];
  for (const def of defs) {
    const ids = [];
    let on = true, price = 0, busy = false;
    for (const u of units) {
      if (!def.appliesTo(u)) continue;
      ids.push(u.id);
      if (def.busy?.(u)) busy = true;
      if (def.price) price += def.price(u);
      if (!(def.isOn ? def.isOn(u) : u[def.id])) on = false;
    }
    const label = on && def.onLabel ? def.onLabel : def.label; // [Deploy] reads [Fold] once all of them are (being) deployed
    if (ids.length) out.push({ id: def.id, label: def.price ? `${label} · ${formatPrice(price)}` : label, toggle: def.toggle, on, ids, price, short: !!def.short, busy });
  }
  return out;
}

const PHASE = { go: 1, fix: 2, out: 3, park: 3, in: 5 };
/**
 * A number that changes when what the repair line says changes: 0 for a unit not on a repair trip, else phase, queue place and progress in per cent;
 * phase 4: on the bay with `money` below one step of repair (as repair.js stepBay); 5 rolling in; 6 a Mule's upgrade under way (its share).
 */
export function repairKey(u, money = Infinity) {
  const r = u.repair;
  if (!r) return 0;
  const full = u.hp >= (RULES[u.kind]?.hp ?? 0) - 1e-9;
  if (r.phase === 'fix' && full && r.upgrade && !u.upgraded) return 6e6 + Math.min(99, Math.floor(100 * (r.share ?? 0)));
  if (r.phase === 'fix' && !full && money < repairStepCost(u)) return 4e6; // the sim's own test: one step's cost
  return (PHASE[r.phase] ?? 1) * 1e6 + Math.min(99, r.k | 0) * 1e3 + (r.phase === 'fix' ? Math.min(99, Math.floor((100 * u.hp) / (RULES[u.kind]?.hp || 1))) : 0);
}

/** The repair line for a repairKey: the queue place while waiting, the progress while mending. */
export function repairText(key) {
  const phase = Math.floor(key / 1e6), k = Math.floor((key % 1e6) / 1e3), pct = key % 1e3;
  return phase === 1 ? (k === 0 ? 'Repair: next in line' : `Repair queue: ${k + 1}`) : phase === 2 ? `Repairing ${pct} %` : phase === 3 ? 'Repaired'
    : phase === 4 ? 'Repair paused: no money' : phase === 5 ? 'Repair: driving onto the bay' : phase === 6 ? `Upgrading ${pct} %` : '';
}

/** Per option id: [icon, word] and, for a toggle that reads otherwise when on, [icon, word] when on (src/ui/icons.js). */
export const OPTION_LOOK = {
  auto: ['auto', 'Auto'],
  repair: ['repair', 'Repair'],
  upgradeMule: ['upgrade', 'Upgrade'],
  upgrade: ['upgrade', 'Upgrade'],
  upgradeWorks: ['upgrade', 'Upgrade'],
  rack: ['rack', 'Rack'],
  deploy: ['deploy', 'Deploy', 'fold', 'Fold'],
  buyAir: ['unit', 'Dragonfly'], // the trial has no helicopter icon (icons.js is generated): the generic unit
  home: [null, 'Return'],
};

/** A button's tile (issue #106): {icon, text}: the option's icon (null for one without a look) and its word, or its price when it costs money. */
export function optionTile(b) {
  const look = OPTION_LOOK[b.id] ?? [null, b.label];
  const on = !!(b.on && look[2]);
  return { icon: on ? look[2] : look[0], text: b.price > 0 ? formatPrice(b.price) : on ? look[3] : look[1] };
}

/** Writes button `b`'s tile (optionTile) into the element `el`; its whole label becomes its name. */
export function fillOptionTile(el, b) {
  const t = optionTile(b);
  el.innerHTML = t.icon ? icon(t.icon, 22) : '';
  const word = document.createElement('span');
  word.className = 'option-label';
  word.textContent = t.text;
  el.appendChild(word);
  el.setAttribute('aria-label', b.label);
  if (b.price > 0) el.dataset.priced = '';
}

/** What a tap on `button` sets its units to. */
export const toggleTarget = (button) => !button.on;

/**
 * @param {HTMLElement} parent the game's buttons layer
 * @param {{onToggle(id: string, ids: number[], on: boolean): void}} opts
 */
export function createOptionsBar(parent, { onToggle }) {
  const element = document.createElement('div');
  element.id = 'options';
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', 'Options for the selected tanks');
  element.hidden = true;
  const status = document.createElement('div'); // the selection's line (first selected tank on a trip, the Scorpion, a turret), left of the dock
  status.className = 'context-status option-status';
  status.setAttribute('aria-live', 'polite');
  status.hidden = true;
  const row = parent.querySelector('.context-row') ?? parent; // ui/hud.js
  row.append(status, element);
  let statusKey = 0, statusRank = 0, buttons = 0;
  let sig = []; // per def: [count, on, hash of the ids], to see a change without allocating
  const now = OPTION_DEFS.map(() => [0, 1, 0]);
  return {
    element,
    /** Call every frame with the selected units (or a selected building); `note` (structureStatus) replaces the repair line. Allocates and writes the DOM only when the buttons change; returns true when it wrote (the dock's box changed: it is an edge-marker keep-out). */
    update(selected, money = Infinity, note = '') {
      let changed = sig.length !== now.length;
      OPTION_DEFS.forEach((def, i) => {
        const n = now[i];
        n[0] = 0; n[1] = 1; n[2] = 0;
        for (let k = 0; k < selected.length; k++) {
          const u = selected[k];
          if (!def.appliesTo(u)) continue;
          n[0]++; n[2] = (n[2] * 31 + u.id + (def.price ? Math.round(def.price(u)) : 0) + (def.short && money < def.price(u) ? 7 : 0) + (def.busy?.(u) ? 13 : 0) + (def.onLabel && def.isOn(u) ? 17 : 0)) | 0; // the label too (Deploy / Fold)
          if (!(def.isOn ? def.isOn(u) : u[def.id])) n[1] = 0;
        }
        const o = sig[i];
        if (!o || o[0] !== n[0] || o[1] !== n[1] || o[2] !== n[2]) changed = true;
      });
      let key = 0;
      for (let k = 0; k < selected.length && !key; k++) key = repairKey(selected[k], money);
      for (let k = 0; k < selected.length && !key && !note; k++) if (isManual(selected[k].kind) && !selected[k].building) note = artilleryStatus(selected[k]); // the Scorpion's line (story 01)
      for (let k = 0; k < selected.length && !key && !note; k++) if (isAntiAir(selected[k].kind) && !selected[k].building) note = airDefenceStatus(selected[k]); // the Mantis's (issue #246)
      if (!key && !note && !bays && selected.some((u) => !u.building && BAY_DEFS.some((d) => d.appliesTo(u)))) note = 'Needs a repair bay'; // issue #242
      if (!key && !note) note = selectionLabel(selected); // #111: the selected units' tactical numbers
      if (note) key = note;
      const rank = key ? selectionRank(selected) : 0; // #169: the one selected unit's chevrons over whichever line shows (a Scorpion's, a repair trip's too)
      let wrote = false;
      if (key !== statusKey) {
        statusKey = key; status.textContent = note || repairText(key); status.hidden = !key;
        status.classList.toggle('is-alert', key === 4e6); // "Repair paused: no money"
        wrote = true;
      }
      if (rank !== statusRank) { statusRank = rank; if (rank) status.dataset.rank = String(rank); else delete status.dataset.rank; wrote = true; } // style.css: the chevrons
      if (!changed) return wrote;
      sig = now.map((n) => n.slice());
      const focused = element.contains(document.activeElement) ? document.activeElement.dataset.option : null; // keyboard focus survives the rebuild
      hideHelp();
      element.replaceChildren();
      buttons = 0;
      for (const b of optionButtons(selected, OPTION_DEFS)) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'option-button';
        el.dataset.option = b.id;
        fillOptionTile(el, b);
        if (b.toggle) el.setAttribute('aria-pressed', String(b.on));
        if (b.busy || (b.short && money < b.price)) { el.dataset.state = 'short'; el.setAttribute('aria-disabled', 'true'); } // greyed: the reason is the status line ("Upgrading 40 %") or the money
        el.addEventListener('click', () => onToggle(b.id, b.ids, toggleTarget(b)));
        describe(el, `option:${b.id}`); // the long-press tooltip (help.js)
        element.appendChild(el);
        buttons++;
      }
      element.hidden = !buttons;
      if (focused) element.querySelector(`[data-option="${focused}"]`)?.focus({ preventScroll: true });
      return true;
    },
  };
}
