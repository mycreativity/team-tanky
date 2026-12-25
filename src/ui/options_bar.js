// The options bar: action tiles for what the selected units can be set to, in the dock flush with the bottom right corner
// (style.css #options, issue #106: the same place the building menu uses, never both at once). A tile is 52 px: an icon and a
// short word, or the price for an option that costs money (optionTile); the whole label ("Upgrade · 200K") is its name and
// tooltip. The selection's line (the Scorpion, the Mantis, the Owl, a turret, the units' numbers) sits left of the dock with no panel (.option-status).
// One def per option; a unit kind that needs a new option adds a def, this code stays.
// The pure part (OPTION_DEFS, optionButtons, toggleTarget) has Node tests; createOptionsBar is the
// thin DOM layer, which writes the DOM only when the list of buttons or a state changes.
//
// Nothing is repaired (#294: no repair, no Mule; units and buildings keep their damage). No building levels or upgrades (#295).
// A selected HQ extension's line (structureStatus) says what it builds ("Building: Bison 60 % · Queue: 2"); the HQ's (hqStatus, issue #295)
// the side's power sum and what stopped for want of power, the building finished last first ("Power: 5 of 4 used", "Stopped: Hornet").
import { formatPrice } from './money_format.js';
import { RULES } from '../sim/rules.js';
import { UNIT_NAMES, structureName } from './names.js';
import { STRUCTURES, structureMaxHp } from '../sim/structures.js';
import { isSource, sidePower } from '../sim/power.js';
import { describe, hideHelp } from './help.js';
import { deploys, isAntiAir, isManual, isRadar } from '../sim/kinds.js';
import { waitOf } from '../sim/artillery.js';
import { rocketsOf } from '../sim/airdefence.js';
import { shownNumber } from '../sim/unit_numbers.js';
import { icon } from './icons.js';

// The Scorpion (story 01): [Deploy/Fold] (a toggle: on while deploying or deployed, then labelled "Fold" (onLabel); a tap folds it again). It
// fires by itself (issue #231), so it has no other option. Its line (artilleryStatus) says what it does: "Deploying 40 %", "Folding", and
// deployed "Auto" (with " · Firing" or " · Reloading 12 s"; plain "Auto" while nothing is in range) or "Waiting: targets too fast" when
// only fast drivers are in range.
const deployed = (u) => u.deploy === 1 || u.deploy === 2;

export const OPTION_DEFS = [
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

/** The line of a selected Owl `u` (issue #390, design J08ac): "Setting up 40 %", "Radar working", "Folding"; '' while it drives (its name and number then) and for another kind. */
export function radarStatus(u) {
  if (!u || !isRadar(u.kind)) return '';
  if (u.deploy === 1) return `Setting up ${Math.min(99, Math.floor(100 * (u.unfold ?? 0)))} %`;
  return u.deploy === 2 ? 'Radar working' : u.deploy === 3 ? 'Folding' : '';
}

/** The line of a selected building `s` (a turret: its name and health; one that makes units: see below) with its own build queue `build` ({queue, left}): '' when it has nothing to say. */
export function structureStatus(s, build = null, net = null) {
  return withPower(workStatus(s, build), s, net);
}

/** The line `work` of building `s` with its power line behind it. */
export function withPower(work, s, net) {
  const power = powerStatus(s, net);
  return work && power ? `${work} · ${power}` : work || power;
}

/** The power line of a building (issue #234): what its side uses of what it makes (`net`, power.js networkOf: a sum per side since #294), or that it stands without. */
export function powerStatus(s, net) {
  if (!net || !s || s.ruin || s.built < 1) return '';
  return s.powered === false ? (net.made > 0 ? `No power: ${net.used} needed, ${net.made} made` : 'No power') : `Power: ${net.used} of ${net.made} used`;
}

function workStatus(s, build) {
  if (!s || s.ruin) return '';
  if (STRUCTURES[s.kind]?.gun || s.kind === 'plant') return `${structureName(s.kind)} · ${Math.ceil(s.hp)}/${structureMaxHp(s)}`; // a turret (story 05): its health; no options
  if (s.kind === 'airbase') return s.make ? `Building: Dragonfly ${Math.max(0, Math.min(99, Math.floor(100 * (1 - s.make.left / RULES.buildTime[s.make.kind]))))} %` : ''; // issue #265
  const q = build?.queue ?? [];
  if (!q.length) return '';
  const pct = Math.max(0, Math.min(99, Math.floor(100 * (1 - build.left / RULES.buildTime[q[0]]))));
  return `Building: ${UNIT_NAMES[q[0]] ?? q[0]} ${pct} %${q.length > 1 ? ` · Queue: ${q.length}` : ''}`;
}

/**
 * The HQ menu's line (issue #295): the power sum of `side` over `structures` (the match's or the page's known ones: {side, kind, built, ruin, powered,
 * done}) and the buildings that stopped for want of it, the one finished last first: "Power: 3 of 4 used", "Power: 5 of 2 used", and on
 * a second line "Stopped: Hornet, Badger" (J08az). '' without an HQ that stands.
 */
export function hqStatus(structures, side) {
  if (!structures?.some((s) => s.side === side && s.kind === 'hq' && !s.ruin)) return '';
  const { made, used } = sidePower({ structures }, side);
  const stopped = structures.filter((s) => s.side === side && !s.ruin && s.built >= 1 && !isSource(s.kind) && s.powered === false)
    .sort((a, b) => (b.done ?? b.id) - (a.done ?? a.id));
  return `Power: ${used} of ${made} used${stopped.length ? `\nStopped: ${stopped.map((s) => structureName(s.kind)).join(', ')}` : ''}`;
}

/**
 * The selection line (issue #111): the tactical numbers the selected units carry on their plates, so the player can
 * match the unit on screen: one unit "Bison #14", several "#14 #25 #36" (at most SELECTION_SHOWN, then "+2"). '' when
 * no unit with a number is selected (a building, or an older tuple without one). The line yields to the Scorpion's and the
 * Mantis' lines. Issue #169: one selected unit with a rank adds " · Rank 2" (selectionRank gives the chevrons above the line).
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

/** Per option id: [icon, word] and, for a toggle that reads otherwise when on, [icon, word] when on (src/ui/icons.js). */
export const OPTION_LOOK = {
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
  const status = document.createElement('div'); // the selection's line (the Scorpion, the Mantis, the Owl, a turret, the numbers), left of the dock
  status.className = 'context-status option-status';
  status.setAttribute('aria-live', 'polite');
  status.hidden = true;
  const row = parent.querySelector('.context-row') ?? parent; // ui/hud.js
  row.append(status, element);
  let statusKey = '', statusRank = 0, buttons = 0;
  let sig = []; // per def: [count, on, hash of the ids], to see a change without allocating
  const now = OPTION_DEFS.map(() => [0, 1, 0]);
  return {
    element,
    /** Call every frame with the selected units (or a selected building); `note` (structureStatus) replaces the selection's line. Allocates and writes the DOM only when the buttons change; returns true when it wrote (the dock's box changed: it is an edge-marker keep-out). */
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
      for (let k = 0; k < selected.length && !note; k++) if (isManual(selected[k].kind) && !selected[k].building) note = artilleryStatus(selected[k]); // the Scorpion's line (story 01)
      for (let k = 0; k < selected.length && !note; k++) if (isAntiAir(selected[k].kind) && !selected[k].building) note = airDefenceStatus(selected[k]); // the Mantis's (issue #246)
      for (let k = 0; k < selected.length && !note; k++) if (isRadar(selected[k].kind) && !selected[k].building) note = radarStatus(selected[k]); // the Owl's (issue #390)
      if (!note) note = selectionLabel(selected); // #111: the selected units' tactical numbers
      const key = note;
      const rank = key ? selectionRank(selected) : 0; // #169: the one selected unit's chevrons over whichever line shows (a Scorpion's too)
      let wrote = false;
      if (key !== statusKey) {
        statusKey = key; status.textContent = note; status.hidden = !key;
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
