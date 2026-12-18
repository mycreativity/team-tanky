// What the screen says of the Mules and of what they build (issue #236). Pure, so the sandbox (src/ui/sandbox_build.js, main.js) and the online page
// (src/net/online_game.js) read the same: both hand in plain units ({id, side, kind, hp, auto, tow, jobs}) and buildings ({id, side, kind, built, powered,
// ruin}); a Mule's `jobs` are the match's own (the sandbox) or the server's `routes[id].jobs` (online, protocol.js): {type, state, wait, structure, kind}.
//
//   muleTask      'free' (no job, not collecting) | 'collecting' (automatic, or towing a load) | 'building' (has a job, even one that waits)
//   muleCounts    the Mule button's number: the Mules that are not building (of all the side's live Mules)
//   pickMule      the Mule the button jumps to: one without a job first, then one collecting scrap, then one that is building; again and it moves on
//   jobLine       what one Mule is doing, in a few words
//   buildingTag   'paused' (a rising building no Mule works on) | 'nopower' (a finished one the network cannot feed) | null
//   startLine     the line beside the menu while no HQ stands or is ordered: why nothing else can be bought yet
//   comes         whether a building of `kind` stands, rises or is ordered (the rules' `needs`: orderBuild takes the HQ ordered as enough)

import { structureName } from './names.js';
import { networkOf, sidePower } from '../sim/power.js';
import { optionButtons, repairKey, repairText, selectionLabel } from './options_bar.js';

export const isMule = (u) => u.kind === 'salvage' && u.hp > 0;

/** 'free' | 'collecting' | 'building' */
export function muleTask(u) {
  if (u.jobs?.length) return 'building';
  return u.auto || u.tow ? 'collecting' : 'free';
}

const RANK = { free: 0, collecting: 1, building: 2 };

/** Into `out` {total, free}: the side's live Mules and those without a job (the Mule button's number: Mules that are not building). Allocates nothing. */
export function muleCounts(units, side, out) {
  out.total = 0; out.free = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.side !== side || !isMule(u)) continue;
    out.total++;
    if (!u.jobs?.length) out.free++;
  }
  return out;
}

/**
 * The Mule the button jumps to, or null without one: the idle first, then the collecting, then the building ones, the lowest id first among equals. When
 * exactly one Mule is selected and it is the first of them, the next one: a second tap goes on round the Mules. `selected(id)` is the page's selection.
 */
export function pickMule(units, side, selected = () => false) {
  const list = units.filter((u) => u.side === side && isMule(u)).sort((a, b) => RANK[muleTask(a)] - RANK[muleTask(b)] || a.id - b.id);
  if (!list.length) return null;
  const chosen = list.filter((u) => selected(u.id));
  if (chosen.length === 1 && list.length > 1) { const at = list.indexOf(chosen[0]); return list[(at + 1) % list.length]; }
  return list[0];
}

/** The ids of the buildings a Mule of `side` is working on now (a job in state 'work'), into `out` (a Set, cleared first). */
export function workingInto(units, side, out) {
  out.clear();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.side !== side || !u.jobs?.length) continue;
    const j = u.jobs[0];
    if (j.state === 'work' && j.structure != null) out.add(j.structure);
  }
  return out;
}

/** 'paused' for an own building that is rising and no Mule works on, 'nopower' for a finished one that has no power (a source never lacks it), else null. */
export function buildingTag(s, side, working) {
  if (s.side !== side || s.ruin) return null;
  if (s.built < 1) return working.has(s.id) ? null : 'paused';
  return s.powered === false && s.kind !== 'hq' && s.kind !== 'plant' ? 'nopower' : null;
}
export const TAG_TEXT = { paused: 'Paused', nopower: 'No power' };

const WAITS = { money: 'Waits for money', needs: 'Waits for the HQ', power: 'Waits for power', blocked: 'Place is blocked' };

/** What a Mule is doing, in a few words; '' when it has no job. */
export function jobLine(u) {
  if (u.repair) return repairText(repairKey(u)); // on its way to a repair bay, mended or upgraded there (issue #242)
  const j = u.jobs?.[0];
  if (!j) return u.auto || u.tow ? 'Collecting scrap' : '';
  const name = j.kind ? structureName(j.kind) : '';
  const more = u.jobs.length > 1 ? ` · ${u.jobs.length - 1} more` : '';
  let line;
  if (j.state === 'wait') line = `${WAITS[j.wait] ?? 'Waiting'}${name ? `: ${name}` : ''}`;
  else if (j.type === 'cable') line = 'Laying a cable';
  else if (j.type === 'mend') line = 'Mending a cable';
  else if (j.state === 'work') line = `Building ${name}`;
  else if (j.state === 'lay') line = `Laying cable for ${name}`;
  else line = j.type === 'continue' ? `Going to finish ${name}` : `Going to build ${name}`;
  return line + more;
}

/** Whether a building of `kind` of `side` stands, rises or is ordered: `structures` the known buildings, `planned` the own ordered places ({kind}). */
export function comes(structures, planned, side, kind) {
  for (const s of structures) if (s.side === side && s.kind === kind && !s.ruin) return true;
  for (const j of planned) if (j.kind === kind) return true;
  return false;
}

/** The line beside the menu while the side has no HQ: `first` when it never had one (the first is free). */
export const startLine = (first) => (first
  ? 'Place your HQ first, it is free. Nothing else can be bought until it stands.'
  : 'Your HQ fell. Place a new one: Mules and power need it.');

/** The power readout's text: "2 / 8" (used of made). */
export const powerText = (p) => `${p.used} / ${p.made}`;

/** The mood of the readout: 'none' (nothing made yet), 'full' (all of it used: the next building waits), 'ok'. */
export const powerState = (p) => (p.made <= 0 ? 'none' : p.used >= p.made ? 'full' : 'ok');

/** Why a cable order was refused, in words, by the reason jobs.js orderJoin and orderMend give. */
export const REFUSALS = {
  join: { joined: 'Those two are joined already', invalid: 'Pick two of your buildings', mule: 'You need a Mule for that', queue: 'Your Mules have too much to do', unreachable: 'No Mule can get there', ended: '' },
  mend: { invalid: 'Nothing to mend there', mule: 'You need a Mule for that', queue: 'Your Mules have too much to do', unreachable: 'No Mule can get there', ended: '' },
};

/** The header of the Mule menu into `out`: {status, options}: "Mule #12 · Building Workshop" and the Mules' Automatic and Repair tiles (options_bar.js optionButtons). */
export function muleHeader(selected, out) {
  out.status = [selectionLabel(selected) || (selected.length === 1 ? 'Mule' : `${selected.length} Mules`), selected.length === 1 ? jobLine(selected[0]) : ''].filter(Boolean).join(' · ');
  out.options = optionButtons(selected);
  return out;
}

/**
 * The power of a side for the readout, looked at four times a second only (powerOf builds lists): `read(known, side, t)` with `known` {structures, cables} the
 * match's or the page's, `t` seconds on any steady clock. null while the side has no building. The same object each call.
 */
export function createPowerSampler(every = 0.25) {
  const out = { made: 0, used: 0 }, hq = { made: 0, used: 0 };
  let at = -Infinity, was = null, none = true;
  return {
    /** The HQ's own network {made, used} as of the last look ({0, 0} without a finished HQ): the Plant hint's. */
    hq,
    read(known, side, t) {
      if (t - at >= every || side !== was) {
        at = t; was = side;
        none = !known.structures.some((s) => s.side === side && !s.ruin);
        if (!none) {
          const p = sidePower(known, side); out.made = p.made; out.used = p.used;
          const h = known.structures.find((s) => s.side === side && s.kind === 'hq' && !s.ruin && s.built >= 1), n = h && networkOf(known, h);
          hq.made = n?.made ?? 0; hq.used = n?.used ?? 0;
        }
      }
      return none ? null : out;
    },
  };
}

/**
 * The state of the match the opening hints read (hints.js `game`): one object, written again every call, with what only grows kept for the match
 * (`bought`). `args`: {units (the page's own and seen), structures, planned ({kind}), side, build (the own queues by building, or null), selected (id => bool),
 * hqNet ({made, used}, the HQ's network)}. `reset()` for a new match.
 */
export function createOpening() {
  const g = { hq: false, hqDone: false, workshop: false, workshopDone: false, bought: false, mules: 0, plant: false, powerFull: false, lonelyScorpion: false, fighters: 0, selectedFighters: 0, muleSelected: false, worksSelected: false, worksUp: false, worksSelected: false, worksUp: false };
  return {
    state: g,
    reset() { Object.assign(g, { hq: false, hqDone: false, workshop: false, workshopDone: false, bought: false, mules: 0, plant: false, powerFull: false, lonelyScorpion: false, fighters: 0, selectedFighters: 0, muleSelected: false, worksSelected: false, worksUp: false, worksSelected: false, worksUp: false }); },
    update({ units, structures, planned, side, build, selected, hqNet }) {
      g.hq = comes(structures, planned, side, 'hq');
      g.workshop = comes(structures, planned, side, 'workshop') || comes(structures, planned, side, 'tankWorks');
      g.plant = comes(structures, planned, side, 'plant');
      g.hqDone = g.workshopDone = g.worksSelected = g.worksUp = false;
      for (const s of structures) {
        if (s.side !== side || s.ruin || s.built < 1) continue;
        if (s.kind === 'tankWorks') { // issue #249: its upgrade, the Rhino's level
          if (s.level >= 2 || s.upgrade > 0) g.worksUp = true;
          else if (selected(s.id)) g.worksSelected = true;
        }
        if (s.kind === 'hq') g.hqDone = true;
        else if (s.kind === 'workshop' || s.kind === 'tankWorks') g.workshopDone = true;
      }
      let mules = 0, fighters = 0, scorpions = 0, selFighters = 0, selMules = 0;
      for (const u of units) {
        if (u.side !== side || !(u.hp > 0)) continue;
        const sel = selected(u.id);
        if (u.kind === 'salvage') { mules++; if (sel) selMules++; continue; }
        fighters++; if (sel) selFighters++;
        if (u.kind === 'artillery') scorpions++;
      }
      let queued = 0;
      if (build) for (const k of Object.keys(build)) for (const q of build[k]?.queue ?? []) { if (q === 'salvage') mules++; else queued++; }
      g.mules = mules; g.fighters = fighters; g.selectedFighters = selFighters;
      g.muleSelected = selMules > 0 && selFighters === 0;
      g.lonelyScorpion = scorpions > 0 && fighters === scorpions;
      if (fighters + queued > 0) g.bought = true;
      g.powerFull = g.hqDone && hqNet.made > 0 && hqNet.used >= hqNet.made;
      return g;
    },
  };
}
