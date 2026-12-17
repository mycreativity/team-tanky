// The sandbox's buildings (?sandbox, and ?sandbox&vsbot, the admin's "Test starten": a human against the bot): the same build
// flow as online (net/online_game.js) on the page's own match, so both sides play by the same rules. The building menus (story 15:
// a tap on an own building that makes units selects it and opens its menu, ui/buy_panel.js and ui/build_mode.js; menu(); without an HQ its menu stands open, to place one), placement mode (canPlace on the match
// itself: no picture grid to keep in step), the ghost and [✓] (orderBuild: a Mule takes the job; a refusal turns the ghost red), a tap on an
// own unfinished building with Mules selected sends one to go on with it (orderContinue), a tap on an own finished building selects it (a turret: its line in the options bar; the Workshop: its menu with [Upgrade]), enemy buildings are attack targets, the structure view
// draws what the side knows (own, seen, ruins) with the Workshop's doors, damaged buildings smoke. No three.js here: main.js passes the structure view
// (render/structure_view.js) in, so tests drive it with a stub.

import { canPlace, finishedOf, footprint, frontDir, hqOf, missingUnlock, orderUpgrade, placeTerms, structureMaxHp } from '../sim/structures.js';
import { capUsed, orderBuild, orderContinue, plannedOf } from '../sim/jobs.js';
import { cardStateInto } from './build_mode.js';
import { optionButtons, structureStatus } from './options_bar.js';
import { isLocked, isProducer, levelsInto } from './buy_panel.js';
import { smokePoints } from './health_bars.js';

const REFUSED_FOR = 0.6; // seconds a refused ghost stays red

/**
 * @param {{level, structView, cues, match(): object, side(): number, wake(): void, selection, showSelection(): void, requestRender?(): void}} o
 */
export function createSandboxBuild({ level, structView, cues, match, side, wake, selection, showSelection, requestRender = () => {}, remembered = null }) {
  let placing = null, ghost = null, badUntil = 0, selStructure = null, clock = 0;
  const known = [], _card = { state: 'ready', note: '' }, _hurt = [], _levels = {};
  const maxOf = (kind, k) => structureMaxHp(k);
  const liveOfKind = (kind) => capUsed(match(), side(), kind); // counts the whole cap group (both turret kinds) and what is ordered
  const missingOf = (kind) => missingUnlock(match(), side(), kind);
  const costOf = (kind) => placeTerms(match(), side(), kind).cost;
  const own = (kind) => finishedOf(match(), side(), kind);
  const playing = () => !match().result;
  const mules = () => match().tanks.filter((t) => t.side === side() && t.kind === 'salvage' && t.hp > 0 && selection.has(t.id)).map((t) => t.id); // the selected ones

  function leave() {
    placing = null; ghost = null;
    structView?.setGhost(null);
  }

  const api = {
    get placing() { return placing; },
    get ghost() { return ghost; },
    get selected() { return selStructure; },
    /** The open building menu: the kind of the selected own building that makes units, or null. Without an HQ (standing or ordered) and with nothing selected it is 'hq': its build sheet places one. */
    menu() {
      if (placing || !playing()) return null;
      if (selStructure === null) return !hqOf(match(), side()) && !plannedOf(match(), side()).some((j) => j.kind === 'hq') && !selection.count() ? 'hq' : null;
      const kind = known.find((k) => k.id === selStructure)?.kind;
      return kind && isProducer(kind) ? kind : null;
    },
    /** Opens the menu of `which` (a building that makes units, when the side has it) or closes it (null); the unit selection is dropped on open. */
    openMenu(which) {
      const id = which ? own(which)?.id ?? null : null;
      if (!playing() || placing) return;
      selStructure = id;
      if (id !== null && selection.count()) { selection.clear(); showSelection(); }
    },
    /** The buildings `side` knows of: its own, and the enemy's as `remembered()` gives them (story 14; without it: seen, and every ruin). */
    get known() { return known; },
    /** The levels of the own buildings that make units (buy_panel.js levelsInto), for the buy buttons; the same object each call. */
    levels() { return levelsInto(_levels, own); },
    pick(kind) {
      if (!playing()) return;
      if (cardStateInto(kind, match().money[side()], liveOfKind(kind), _card, missingOf(kind), costOf(kind)).state !== 'ready') { cues?.fire('refused'); return; }
      placing = kind; ghost = null; selStructure = null;
      cues?.fire('button');
    },
    confirm() {
      if (!placing || !ghost) return null;
      const r = orderBuild(match(), side(), null, placing, ghost.x, ghost.z, ghost.dir);
      cues?.fire(r.ok ? 'move' : 'refused');
      if (r.ok) { leave(); wake(); } else badUntil = clock + REFUSED_FOR;
      return r;
    },
    cancel() { leave(); },
    /** The options bar's Upgrade: orderUpgrade on the match (story 06). */
    upgrade() {
      const r = orderUpgrade(match(), side());
      cues?.fire(r.ok ? 'button' : 'refused');
      if (r.ok) wake();
      return r;
    },
    /** A locked buy button (story 06; its reason is on the button): the refused cue. True when `kind` was locked. */
    lockedBuy(kind) {
      if (!isLocked(kind, api.levels())) return false;
      cues?.fire('refused');
      return true;
    },
    /** In placement mode a tap picks the spot, the front towards the enemy's start (true: the tap is used). */
    tapPlace(ground) {
      if (!placing) return false;
      if (!ground) return true;
      const fp = footprint(level, placing, ground.x, ground.z, frontDir(level, side()));
      if (canPlace(match(), side(), placing, fp.x, fp.z, fp.dir).ok) { ghost = fp; badUntil = 0; cues?.fire('button'); }
      else { cues?.fire('refused'); if (ghost) badUntil = clock + REFUSED_FOR; }
      return true;
    },
    /** A tap on an own finished building `hit(k) -> bool` selects it, on an unfinished one with Mules selected sends one to go on with it (true: the tap is used); any other tap clears it. */
    tapOwn(hit, ownUnitHit) {
      const half = ownUnitHit ? null : known.find((k) => k.side === side() && !k.ruin && k.built < 1 && hit(k)), ids = half ? mules() : [];
      if (ids.length) {
        const r = orderContinue(match(), side(), ids, half.id);
        cues?.fire(r.ok ? 'move' : 'refused');
        if (r.ok) wake();
        return true;
      }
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
      selUnits.push({ ...sel, building: true });
      return structureStatus(sel, sel.build ?? null);
    },
    /** The open menu's header for the buy panel: {status, options} (the queue or upgrade line; [Upgrade]). */
    menuInto(out) {
      const which = api.menu();
      const s = which && known.find((k) => k.id === selStructure); // null: the sheet without an HQ
      out.status = s ? structureStatus(s, s.build ?? null) : '';
      out.options = s ? optionButtons([{ ...s, building: true }]) : [];
      return out;
    },
    /** One frame: `dt` seconds, `buildMode` the sheet (or null), `ghostAt(fp) -> {x, y} | null` the ghost on screen for [✓], `doors` the garage doors wanted open (doors.js doorWanted). */
    frame(dt, buildMode, ghostAt, doors = null) {
      clock += dt;
      const m = match(), s = side();
      known.length = 0;
      for (const k of m.structures ?? []) if (m.result || k.side === s || (!remembered && (k.ruin || k.seen?.[s]))) known.push(k);
      if (remembered && !m.result) for (const k of remembered()) known.push(k); // the enemy's as last seen (story 14, sim/fog_memory.js)
      if (selStructure !== null && !known.some((k) => k.id === selStructure && !k.ruin)) selStructure = null; // it fell
      structView?.update(known, selStructure, dt, doors);
      if (!playing() && placing) leave();
      if (!playing()) selStructure = null;
      structView?.setGhost(placing && ghost ? ghost : null, s, clock < badUntil);
      if (buildMode) {
        buildMode.update({ open: api.menu() === 'hq', placing, money: m.money[s], live: liveOfKind, missing: missingOf, cost: costOf });
        buildMode.setConfirmAt(placing && ghost ? ghostAt?.(ghost) ?? null : null);
      }
    },
    /** Health bar slots for the known buildings (damaged, building up, upgrading) via `place(s) -> slot | null`. */
    barsInto(place) {
      for (const k of known) {
        const max = structureMaxHp(k) || k.hp;
        if (k.ruin || !(max > 0) || (k.hp >= max && !(k.upgrade > 0 && k.side === side()))) continue;
        const it = place(k);
        if (!it) continue;
        it.fill = Math.max(0, Math.min(1, k.hp / max)); it.tone = k.hp / max < 0.3 ? 'critical' : 'ok';
        it.wide = k.kind === 'hq';
        it.progress = k.built < 1 ? k.built : k.upgrade > 0 && k.side === side() ? k.upgrade : null;
      }
    },
    /** The damage smoke of the known buildings (2 or 3 roof points each, health_bars.js smokePoints) added to `out`, as online. */
    smokeInto(out) {
      smokePoints(known, maxOf, _hurt);
      for (const p of _hurt) out.push(p);
      return out;
    },
    /** A new match (ids repeat). */
    reset() { leave(); selStructure = null; structView?.reset(); },
  };
  return api;
}
