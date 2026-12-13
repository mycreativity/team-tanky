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
import { isManual } from '../sim/kinds.js';
import { shownNumber } from '../sim/unit_numbers.js';
import { icon } from './icons.js';

// The Scorpion (story 01): [Deploy/Fold] (a toggle: on while deploying or deployed, then labelled "Fold" (onLabel); a tap folds it again) and,
// deploying or deployed, [Auto] (issue #160: lit while it picks its own target; a tap drops the manual target a tap on an enemy or the
// ground gave it, see input/selection.js). Its line (artilleryStatus) says what it does: "Deploying 40 %", "Folding", and deployed "Auto",
// "Target: Bison" or "Target: ground" (with " · Firing" or " · Reloading 12 s"), and for a moment after a refused tap why (`ctx.aimNote`:
// "Scout it first: fire only at ground you see", "Too close: 100 m at least").
const deployed = (u) => u.deploy === 1 || u.deploy === 2;

export const OPTION_DEFS = [
  { id: 'auto', label: 'Automatic', toggle: true, appliesTo: (u) => u.kind === 'salvage' },
  { id: 'repair', label: 'Repair', toggle: false, appliesTo: (u) => !u.building && u.hp < RULES[u.kind]?.hp && !u.repair && !u.tow && !(u.exit && !u.exit.arrived), price: repairCost },
  { id: 'upgrade', label: 'Upgrade', toggle: false, short: true, appliesTo: (u) => u.building && u.kind === 'workshop' && u.level === 1 && u.built >= 1 && !u.ruin, busy: (u) => u.upgrade > 0, price: () => RULES.structure.workshop.upgradeCost },
  { id: 'rack', label: 'Rocket rack', toggle: false, short: true, appliesTo: (u) => u.building && u.kind === 'workshop' && u.level === 2 && u.built >= 1 && !u.ruin, busy: (u) => u.upgrade > 0, price: () => RULES.structure.workshop.rackCost },
  { id: 'deploy', label: 'Deploy', onLabel: 'Fold', toggle: true, appliesTo: (u) => !u.building && isManual(u.kind), isOn: deployed },
  { id: 'autoFire', label: 'Auto', toggle: true, appliesTo: (u) => !u.building && isManual(u.kind) && deployed(u), isOn: (u) => !u.fire },
];

/**
 * The line of a selected Scorpion `u` (story 01, issue #160); `note`: why the last tap was refused (ui/aim.js AIM_NOTES, shown for a
 * moment). '' for another kind.
 */
export function artilleryStatus(u, note = '') {
  if (!u || !isManual(u.kind)) return '';
  if (note) return note;
  if (u.deploy === 1) return `Deploying ${Math.min(99, Math.floor(100 * (u.unfold ?? 0)))} %`;
  if (u.deploy === 3) return 'Folding';
  if (u.deploy !== 2) return u.fire ? 'Deploying' : '';
  const f = u.fire, mode = !f ? 'Auto' : f.id === undefined ? 'Target: ground' : `Target: ${f.id < 0 ? 'HQ' : UNIT_NAMES[f.kind] ?? structureName(f.kind)}`;
  return u.volley ? `${mode} · Firing` : u.reload > 0 ? `${mode} · Reloading ${Math.ceil(u.reload)} s` : mode;
}

/** The line of a selected building `s` (a turret: its name and health; a Workshop: see below) ({upgrade}) with its own build queue `buildWs` ({queue, left}): '' when it has nothing to say. */
export function structureStatus(s, buildWs = null) {
  if (!s || s.ruin) return '';
  if (STRUCTURES[s.kind]?.gun) return `${structureName(s.kind)} · ${Math.ceil(s.hp)}/${structureMaxHp(s)}`; // a turret (story 05): its health; no options, it cannot be repaired
  if (s.upgrade > 0) return `Upgrading ${Math.min(99, Math.floor(100 * s.upgrade))} %`;
  const q = buildWs?.queue ?? [];
  if (!q.length) return '';
  const pct = Math.max(0, Math.min(99, Math.floor(100 * (1 - buildWs.left / RULES.buildTime[q[0]]))));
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

/** The buttons for `units` (the selected ones): [{id, label, toggle, on, ids}], none when no def applies. */
export function optionButtons(units, defs = OPTION_DEFS, ctx = null) {
  const out = [];
  for (const def of defs) {
    const ids = [];
    let on = true, price = 0, busy = false;
    for (const u of units) {
      if (!def.appliesTo(u)) continue;
      ids.push(u.id);
      if (def.busy?.(u)) busy = true;
      if (def.price) price += def.price(u);
      if (!(def.isOn ? def.isOn(u, ctx) : u[def.id])) on = false;
    }
    const label = on && def.onLabel ? def.onLabel : def.label; // [Deploy] reads [Fold] once all of them are (being) deployed
    if (ids.length) out.push({ id: def.id, label: def.price ? `${label} · ${formatPrice(price)}` : label, toggle: def.toggle, on, ids, price, short: !!def.short, busy });
  }
  return out;
}

const PHASE = { go: 1, in: 2, out: 3 };
/** A number that changes when what the repair line says changes: 0 for a unit not on a repair trip, else phase, queue place and progress in per cent; phase 4: in the bay with `money` below one step of repair (as stepFix). */
export function repairKey(u, money = Infinity) {
  const r = u.repair;
  if (!r) return 0;
  if (r.phase === 'in' && money < repairStepCost(u)) return 4e6; // the sim's own test: one step's cost
  return PHASE[r.phase] * 1e6 + Math.min(99, r.k | 0) * 1e3 + (r.phase === 'in' ? Math.round((100 * u.hp) / (RULES[u.kind]?.hp || 1)) : 0);
}

/** The repair line for a repairKey: the queue place while waiting, the progress while mending. */
export function repairText(key) {
  const phase = Math.floor(key / 1e6), k = Math.floor((key % 1e6) / 1e3), pct = key % 1e3;
  return phase === 1 ? (k === 0 ? 'Repair: next in line' : `Repair queue: ${k + 1}`) : phase === 2 ? `Repairing ${pct} %` : phase === 3 ? 'Repaired' : phase === 4 ? 'Repair paused: no money' : '';
}

/** Per option id: [icon, word] and, for a toggle that reads otherwise when on, [icon, word] when on (src/ui/icons.js). */
export const OPTION_LOOK = {
  auto: ['auto', 'Auto'],
  repair: ['repair', 'Repair'],
  upgrade: ['upgrade', 'Upgrade'],
  rack: ['rack', 'Rack'],
  deploy: ['deploy', 'Deploy', 'fold', 'Fold'],
  autoFire: ['auto', 'Auto'],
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
    /** Call every frame with the selected units (or a selected building); `note` (structureStatus) replaces the repair line; `ctx` ({aimNote}: a refused tap's reason) for the Scorpion's line and the defs' isOn. Allocates and writes the DOM only when the buttons change; returns true when it wrote (the dock's box changed: it is an edge-marker keep-out). */
    update(selected, money = Infinity, note = '', ctx = null) {
      let changed = sig.length !== now.length;
      OPTION_DEFS.forEach((def, i) => {
        const n = now[i];
        n[0] = 0; n[1] = 1; n[2] = 0;
        for (let k = 0; k < selected.length; k++) {
          const u = selected[k];
          if (!def.appliesTo(u)) continue;
          n[0]++; n[2] = (n[2] * 31 + u.id + (def.price ? Math.round(def.price(u)) : 0) + (def.short && money < def.price(u) ? 7 : 0) + (def.busy?.(u) ? 13 : 0) + (def.onLabel && def.isOn(u, ctx) ? 17 : 0)) | 0; // the label too (Deploy / Fold)
          if (!(def.isOn ? def.isOn(u, ctx) : u[def.id])) n[1] = 0;
        }
        const o = sig[i];
        if (!o || o[0] !== n[0] || o[1] !== n[1] || o[2] !== n[2]) changed = true;
      });
      let key = 0;
      for (let k = 0; k < selected.length && !key; k++) key = repairKey(selected[k], money);
      for (let k = 0; k < selected.length && !key && !note; k++) if (isManual(selected[k].kind) && !selected[k].building) note = artilleryStatus(selected[k], ctx?.aimNote ?? ''); // the Scorpion's line (story 01)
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
      for (const b of optionButtons(selected, OPTION_DEFS, ctx)) {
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
