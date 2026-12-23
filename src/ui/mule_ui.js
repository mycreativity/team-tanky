// What the screen says of the side's buildings and power, and the opening's state (issue #236; the Mule and its jobs went in #294, the name of
// this file stayed). Pure, so the sandbox (src/ui/sandbox_build.js, main.js) and the online page (src/net/online_game.js) read the same: both hand
// in plain units ({id, side, kind, hp, deploy}) and buildings ({id, side, kind, built, powered, ruin}).
//
//   buildingTag   'nopower' (a finished building the side's power cannot feed) | null; health_bars.js shows TAG_TEXT
//   comes         whether a building of `kind` of the side stands or rises
//   powerText, powerState   the power readout (mule_hud.js)
//   createPowerSampler      the side's power, looked at four times a second
//   createOpening           the state the opening hints read (hints.js `game`)

import { sidePower } from '../sim/power.js';

/** 'nopower' for an own finished building that has no power (a source never lacks it), else null. */
export function buildingTag(s, side) {
  if (s.side !== side || s.ruin || s.built < 1) return null;
  return s.powered === false && s.kind !== 'hq' && s.kind !== 'plant' ? 'nopower' : null;
}
export const TAG_TEXT = { nopower: 'No power', hidden: 'Hidden' }; // hidden: an own Viper set up (issue #262, health_bars.js hiddenTag)

/** Whether a building of `kind` of `side` stands or rises (`structures` the known buildings; ruins left out). */
export function comes(structures, side, kind) {
  for (const s of structures) if (s.side === side && s.kind === kind && !s.ruin) return true;
  return false;
}

/** The power readout's text: "2 / 8" (used of made). */
export const powerText = (p) => `${p.used} / ${p.made}`;

/** The mood of the readout: 'none' (nothing made yet), 'full' (all of it used: the next building gets none), 'ok'. */
export const powerState = (p) => (p.made <= 0 ? 'none' : p.used >= p.made ? 'full' : 'ok');

/**
 * The power of a side for the readout, looked at four times a second only (powerOf builds lists): `read(known, side, t)` with `known` {structures} the
 * match's or the page's, `t` seconds on any steady clock. null while the side has no building. The same object each call.
 */
export function createPowerSampler(every = 0.25) {
  const out = { made: 0, used: 0 }, hq = { made: 0, used: 0 };
  let at = -Infinity, was = null, none = true;
  return {
    /** The side's power {made, used} as of the last look ({0, 0} without a finished HQ): the Plant hint's (power is a sum per side since #294). */
    hq,
    read(known, side, t) {
      if (t - at >= every || side !== was) {
        at = t; was = side;
        none = !known.structures.some((s) => s.side === side && !s.ruin);
        if (!none) {
          const p = sidePower(known, side); out.made = p.made; out.used = p.used;
          const h = known.structures.some((s) => s.side === side && s.kind === 'hq' && !s.ruin && s.built >= 1);
          hq.made = h ? p.made : 0; hq.used = h ? p.used : 0;
        }
      }
      return none ? null : out;
    },
  };
}

/**
 * The state of the match the opening hints read (hints.js `game`): one object, written again every call, with what only grows kept for the match
 * (`bought`). `args`: {units (the page's own and seen), structures, side, build (the own queues by building, or null), selected (id => bool),
 * hqNet ({made, used}, the side's power), owl (ui/owl.js `guide`)}. `reset()` for a new match.
 */
export function createOpening() {
  const fresh = () => ({ hq: false, hqDone: false, workshop: false, workshopDone: false, bought: false, plant: false, powerFull: false, lonelyScorpion: false, viperWaits: false, owlUp: false, owlFound: false, owlTarget: false, fighters: 0, selectedFighters: 0 });
  const g = fresh();
  return {
    state: g,
    reset() { Object.assign(g, fresh()); },
    update({ units, structures, side, build, selected, hqNet, owl = null }) {
      g.hq = comes(structures, side, 'hq');
      g.workshop = comes(structures, side, 'extWheeled') || comes(structures, side, 'extTracked'); // an HQ extension (issue #295; the key keeps the hints' name)
      g.plant = comes(structures, side, 'plant');
      g.hqDone = g.workshopDone = false;
      for (const s of structures) {
        if (s.side !== side || s.ruin || s.built < 1) continue;
        if (s.kind === 'hq') g.hqDone = true;
        else if (s.kind === 'extWheeled' || s.kind === 'extTracked') g.workshopDone = true;
      }
      let fighters = 0, scorpions = 0, selFighters = 0, vipers = 0, viperSet = false;
      for (const u of units) {
        if (u.side !== side || !(u.hp > 0)) continue;
        fighters++; if (selected(u.id)) selFighters++;
        if (u.kind === 'artillery') scorpions++;
        if (u.kind === 'atgm') { vipers++; if (u.deploy === 2) viperSet = true; } // issue #262: the Viper hint
      }
      let queued = 0;
      if (build) for (const k of Object.keys(build)) queued += build[k]?.queue?.length ?? 0;
      g.fighters = fighters; g.selectedFighters = selFighters;
      g.lonelyScorpion = scorpions > 0 && fighters === scorpions;
      g.viperWaits = vipers > 0 && !viperSet; // a Viper and none set up yet (issue #262)
      g.owlUp = !!owl?.up; g.owlFound = !!owl?.found; g.owlTarget = !!owl?.target; // the Owl's two hints (J08ah)
      if (fighters + queued > 0) g.bought = true;
      g.powerFull = g.hqDone && hqNet.made > 0 && hqNet.used >= hqNet.made;
      return g;
    },
  };
}
