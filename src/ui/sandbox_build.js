// The sandbox's buildings (?sandbox, and ?sandbox&vsbot, the admin's "Test starten": a human against the bot): the same build
// flow as online (net/online_game.js) on the page's own match, so both sides play by the same rules. The building menus (story 15:
// a tap on an own building that makes units selects it and opens its menu, ui/buy_panel.js and ui/build_mode.js; menu(); the HQ stands
// from the start (#294) and its menu is the build sheet), placement mode (canPlace on the match itself: no picture grid to keep in step),
// the outline and its dock (ui/placing.js; [OK] runs orderBuild: the building starts at once and rises by itself; a refusal shows its
// reason), a tap on an own finished building selects it (a turret: its line in the options bar; an HQ extension: its menu), an HQ extension
// is bought straight from the HQ menu at its fixed spot (extensionSpot, #295), enemy buildings are attack targets, the structure view
// draws what the side knows (own, seen, ruins) with the doors, damaged
// buildings smoke. No three.js here: main.js passes the structure view (render/structure_view.js) in, so tests drive it with a stub.

import { canPlace, capCount, capOf, extensionSpot, finishedOf, frontDir, hqOf, isExtension, missingUnlock, orderBuild, placeTerms, structureMaxHp } from '../sim/structures.js';
import { buildingTag } from './mule_ui.js';
import { baseOf } from '../sim/match.js';
import { createPlacing, orderState, reasonText } from './placing.js';
import { createPlaceScreen } from './place_screen.js';
import { cardStateInto } from './build_mode.js';
import { hqStatus, optionButtons, structureStatus } from './options_bar.js';
import { isLocked, isProducer, levelsInto } from './buy_panel.js';
import { KINDS } from '../sim/kinds.js';
import { smokePoints } from './health_bars.js';

const AHEAD = 24; // metres in front of the HQ (or the start point) the outline first appears

/**
 * @param {{level, structView, cues, match(): object, side(): number, wake(): void, selection, showSelection(): void, requestRender?(): void}} o
 */
export function createSandboxBuild({ level, structView, cues, match, side, wake, selection, showSelection, requestRender = () => {}, remembered = null }) {
  let selStructure = null, clock = 0, env = null;
  let notice = '', noticeUntil = 0; // a refusal in words, for a few seconds
  const spot = createPlacing({ level, check: (kind, x, z, dir, connect) => canPlace(match(), side(), kind, x, z, dir, { connect }), cost: (kind) => costOf(kind) });
  const placeScreen = createPlaceScreen(spot, structView);
  const known = [], _card = { state: 'ready', note: '' }, _hurt = [], _levels = {};
  const maxOf = (kind, k) => structureMaxHp(k);
  const liveOfKind = (kind) => capCount(match().structures, side(), kind); // counts the whole cap group (both turret kinds)
  /** The kind a building of `kind` still needs finished first (structures.js missingUnlock), or null. */
  const missingOf = (kind) => missingUnlock(match(), side(), kind);
  const flash = (text) => { notice = text; noticeUntil = clock + 3.5; };
  const costOf = (kind) => placeTerms(match(), side(), kind).cost;
  const own = (kind) => finishedOf(match(), side(), kind);
  const playing = () => !match().result;

  /** What an order's refusal depends on, now (placing.js orderState): the refusal 'Not enough money' goes when the money is back. */
  const stateNow = () => orderState(match().money[side()] >= costOf(spot.kind), liveOfKind(spot.kind) < capOf(spot.kind), !missingOf(spot.kind));
  function leave() {
    placeScreen.ended(performance.now());
    spot.stop();
    structView?.setGhost(null);
  }
  /** Where the outline first appears: a little in front of the own HQ (else the start point), the front to the enemy. */
  function startAt(kind) {
    const dir = frontDir(level, side()), h = dir * Math.PI / 2;
    const at = hqOf(match(), side()) ?? baseOf(level, side());
    spot.start(kind, at.x + Math.cos(h) * AHEAD, at.z + Math.sin(h) * AHEAD, dir, clock);
  }

  const api = {
    get placing() { return spot.kind; },
    get ghost() { return spot.active ? spot.fp : null; },
    /** The page's screen (ui/placing.js env: width, height, safe, project, ground), set by main.js. */
    set env(e) { env = e; },
    get selected() { return selStructure; },
    /** The open menu: the kind of the selected own building that makes units ('hq': the build sheet, #294), or null. */
    menu() {
      if (spot.active || !playing() || selStructure === null) return null;
      const kind = known.find((k) => k.id === selStructure)?.kind;
      return kind && isProducer(kind) ? kind : null;
    },
    /** A line for the build sheet to show: a refusal for a few seconds, else ''. */
    get line() { return clock < noticeUntil ? notice : ''; },
    flash,
    /** Opens the menu of `which` (a building that makes units, when the side has it) or closes it (null); the unit selection is dropped on open. */
    openMenu(which) {
      const id = which ? own(which)?.id ?? null : null;
      if (!playing() || spot.active) return;
      selStructure = id;
      if (id !== null && selection.count()) { selection.clear(); showSelection(); }
    },
    /** The buildings `side` knows of: its own, and the enemy's as `remembered()` gives them (story 14; without it: seen). */
    get known() { return known; },
    /** The levels of the own buildings that make units (buy_panel.js levelsInto), for the buy buttons; the same object each call. */
    levels() { return levelsInto(_levels, own); },
    pick(kind) {
      if (!playing()) return;
      if (cardStateInto(kind, match().money[side()], liveOfKind(kind), _card, missingOf(kind), costOf(kind)).state !== 'ready') { cues?.fire('refused'); return; }
      if (isExtension(kind)) { // no placement: it goes against the HQ (#295)
        const at = extensionSpot(hqOf(match(), side()), kind);
        const r = orderBuild(match(), side(), kind, at.x, at.z, at.dir);
        cues?.fire(r.ok ? 'move' : 'refused');
        if (r.ok) wake(); else flash(reasonText(r.reason)); // e.g. 'unit': an enemy unit stands on its spot
        return;
      }
      selStructure = null;
      startAt(kind);
      cues?.fire('button');
    },
    confirm() {
      if (!spot.active) return null;
      const kind = spot.kind, fp = spot.fp;
      if (!spot.confirmable()) { cues?.fire('refused'); return { ok: false, reason: spot.result.reason }; }
      const r = orderBuild(match(), side(), kind, fp.x, fp.z, fp.dir);
      cues?.fire(r.ok ? 'move' : 'refused');
      if (r.ok) { leave(); wake(); } else spot.refused(r.reason, stateNow());
      return r;
    },
    /** Debug (tanky.sandbox.placeAt): the outline at (x, z) facing `dir`. */
    placeAt(x, z, dir = 0) { return spot.set(x, z, dir); },
    /** [turn] and the R key: a quarter turn. */
    turn() { if (spot.turn()) cues?.fire('button'); },
    cancel() { leave(); },
    /** A tap at (x, y) at `now` ms that falls on the place of the dock that has just gone is not a tap on the map (true: ignore it). */
    placeSwallow(x, y, now) { return placeScreen.swallows(x, y, now); },
    /** A locked buy button (story 06; its reason is on the button): the refused cue. True when `kind` was locked. */
    lockedBuy(kind) {
      if (!isLocked(kind, api.levels())) return false;
      cues?.fire('refused');
      return true;
    },
    /** In placement mode a tap puts the outline there, whether it fits or not (the squares say why) (true: the tap is used). */
    tapPlace(ground) {
      if (!spot.active) return false;
      if (ground) spot.tapAim(ground.x, ground.z);
      return true;
    },
    /** The outline is grabbed / dragged / let go (input/gestures.js claim): see ui/placing.js. */
    placeDown(x, y, type, t = clock) { return !!env && spot.down(x, y, type, env, t); },
    placeMove(x, y, t = clock) { if (env) spot.move(x, y, env, t); },
    placeUp() { spot.up(); },
    /** A tap on an own finished building `hit(k) -> bool` selects it (true: the tap is used); any other tap clears it. */
    tapOwn(hit, ownUnitHit) {
      const at = ownUnitHit ? null : known.find((k) => k.side === side() && !k.ruin && k.built >= 1 && hit(k));
      if (!at) { selStructure = null; return false; }
      selStructure = selStructure === at.id ? null : at.id;
      if (selection.count()) { selection.clear(); showSelection(); }
      cues?.fire('button');
      return true;
    },
    /** The enemy buildings the side may target (known, not ruined), marked `building`. */
    foes() { return known.filter((k) => k.side !== side() && !k.ruin).map((k) => ({ ...k, building: true })); },
    /** A selected own turret for the options bar ({...s, building: true}) and its line ('' when none; a building that makes units has its menu instead). */
    optionsInto(selUnits) {
      const sel = selStructure === null ? null : known.find((k) => k.id === selStructure && k.side === side());
      if (!sel || isProducer(sel.kind)) return '';
      selUnits.push({ ...sel, building: true, ...(sel.kind === 'airbase' && { hasAir: match().tanks.some((t) => t.hp > 0 && t.base === sel.id && KINDS[t.kind]?.air) }) }); // issue #265: an Airbase with its helicopter sells none
      return structureStatus(sel, sel.build ?? null);
    },
    /** The open menu's header for the buy panel: {status, options} (the queue line; the HQ: the power sum and what stopped). */
    menuInto(out) {
      const which = api.menu();
      const s = which && known.find((k) => k.id === selStructure);
      out.status = !s ? '' : s.kind === 'hq' ? hqStatus(match().structures, side()) : structureStatus(s, s.build ?? null);
      out.options = s ? optionButtons([{ ...s, building: true }]) : [];
      return out;
    },
    /** One frame: `dt` seconds, `buildMode` the sheet (or null), `doors` the garage doors wanted open (doors.js doorWanted). The screen is `env`. */
    frame(dt, buildMode, doors = null) {
      clock += dt;
      const m = match(), s = side();
      known.length = 0;
      for (const k of m.structures ?? []) if (!k.replaced && (m.result || k.side === s || (!remembered && (k.ruin || k.seen?.[s])))) known.push(k); // a replaced ruin: an extension stands on it again (#295)
      if (remembered && !m.result) for (const k of remembered()) known.push(k); // the enemy's as last seen (story 14, sim/fog_memory.js)
      if (selStructure !== null && !known.some((k) => k.id === selStructure && !k.ruin)) selStructure = null; // it fell
      structView?.update(known, selStructure, dt, doors);
      if (!playing() && spot.active) leave();
      if (!playing()) selStructure = null;
      structView?.setGhost(spot.active ? spot.fp : null, s);
      if (spot.active) spot.syncRefusal(stateNow());
      placeScreen.frame(clock, env, buildMode);
      const menu = api.menu();
      buildMode?.update({ trial: !!m.trial, open: menu === 'hq', toolLine: api.line, placing: spot.kind, hint: !spot.touched, money: m.money[s], live: liveOfKind, missing: missingOf, cost: costOf });
    },
    /** Health bar slots for the known buildings (damaged, building up) via `place(s) -> slot | null`. */
    barsInto(place) {
      for (const k of known) {
        const max = structureMaxHp(k) || k.hp;
        const tag = buildingTag(k, side()); // "No power"
        if (k.ruin || !(max > 0) || (k.hp >= max && !tag)) continue;
        const it = place(k);
        if (!it) continue;
        it.tag = tag;
        it.fill = Math.max(0, Math.min(1, k.hp / max)); it.tone = k.hp / max < 0.3 ? 'critical' : 'ok';
        it.wide = k.kind === 'hq';
        it.progress = k.built < 1 ? k.built : null;
      }
    },
    /** The damage smoke of the known buildings (2 or 3 roof points each, health_bars.js smokePoints) added to `out`, as online. */
    smokeInto(out) {
      smokePoints(known, maxOf, _hurt);
      for (const p of _hurt) out.push(p);
      return out;
    },
    /** A new match (ids repeat). */
    reset() { leave(); selStructure = null; notice = ''; structView?.reset(); },
  };
  return api;
}
