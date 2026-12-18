// The sandbox's buildings (?sandbox, and ?sandbox&vsbot, the admin's "Test starten": a human against the bot): the same build
// flow as online (net/online_game.js) on the page's own match, so both sides play by the same rules. The building menus (story 15:
// a tap on an own building that makes units selects it and opens its menu, ui/buy_panel.js and ui/build_mode.js; menu(); without an HQ its menu stands open, to place one), placement mode (canPlace on the match
// itself: no picture grid to keep in step), the outline and its dock (ui/placing.js; [OK] runs orderBuild: a Mule takes the job; a refusal shows its reason), a tap on an
// own unfinished building with Mules selected sends one to go on with it (orderContinue), a tap on an own finished building selects it (a turret: its line in the options bar; the Workshop: its menu with [Upgrade]), enemy buildings are attack targets, the structure view
// draws what the side knows (own, seen, ruins) with the Workshop's doors, damaged buildings smoke. No three.js here: main.js passes the structure view
// (render/structure_view.js) in, so tests drive it with a stub.

import { STRUCTURES, canPlace, everHq, capOf, finishedOf, frontDir, hasMule, hqOf, orderUpgrade, placeTerms, structureMaxHp } from '../sim/structures.js';
import { capUsed, orderBuild, orderContinue, orderJoin, orderMend, orderedOf, plannedOf } from '../sim/jobs.js';
import { orderAttack } from '../sim/combat.js';
import { sampleHeight } from '../world/level.js';
import { createCableTool } from './cable_tool.js';
import { cableAction, cableAt } from './cable_tap.js';
import { REFUSALS, buildingTag, comes, workingInto, isMule, muleHeader, startLine } from './mule_ui.js';
import { baseOf } from '../sim/match.js';
import { createPlacing, orderState, powerKey } from './placing.js';
import { cablePreview } from '../sim/power.js';
import { createPlaceScreen } from './place_screen.js';
import { cardStateInto, missingFor } from './build_mode.js';
import { optionButtons, structureStatus } from './options_bar.js';
import { isLocked, isProducer, levelsInto } from './buy_panel.js';
import { KINDS } from '../sim/kinds.js';
import { smokePoints } from './health_bars.js';

const NONE = [];
const PLANNED_EVERY = 0.15; // seconds between looks at the ordered places
const AHEAD = 12; // metres in front of the Mule (or the start point) the outline first appears

/**
 * @param {{level, structView, cues, match(): object, side(): number, wake(): void, selection, showSelection(): void, requestRender?(): void}} o
 */
export function createSandboxBuild({ level, structView, cues, match, side, wake, selection, showSelection, requestRender = () => {}, remembered = null }) {
  let selStructure = null, clock = 0, env = null, plannedAt = -1, baseKey = '';
  const working = new Set();
  const tool = createCableTool(); // the Cable tile (issue #236)
  let notice = '', noticeUntil = 0; // a refusal in words, for a few seconds
  const spot = createPlacing({ level, check: (kind, x, z, dir, connect) => canPlace(match(), side(), kind, x, z, dir, { connect, planned: plannedOf(match(), side()) }),
    cable: (kind, fp, whole) => cablePreview(match(), side(), kind, fp, orderedOf(match(), side()), whole), cost: (kind) => costOf(kind) });
  const placeScreen = createPlaceScreen(spot, structView);
  const known = [], _card = { state: 'ready', note: '' }, _hurt = [], _levels = {};
  const maxOf = (kind, k) => structureMaxHp(k);
  const liveOfKind = (kind) => capUsed(match(), side(), kind); // counts the whole cap group (both turret kinds) and what is ordered
  const comesNow = (kind) => comes(match().structures, plannedOf(match(), side()), side(), kind);
  /** The kind a building of `kind` still needs ordered first (the HQ): the rules take an HQ that is ordered or rising as enough (jobs.js orderBuild), so it is not 'finished' here. */
  const missingOf = (kind) => { const need = STRUCTURES[kind]?.needs; return missingFor(kind, need && !comesNow(need) ? need : null, match().tanks, side()); }; // issue #242: a turret needs an upgraded Mule
  const selectedUnits = () => match().tanks.filter((t) => t.side === side() && t.hp > 0 && selection.has(t.id));
  /** Whether the selection is empty or holds only own Mules (the Mule's menu, or the start tile, may open). */
  const muleSelection = () => selectedUnits().every(isMule);
  const flash = (text) => { notice = text; noticeUntil = clock + 3.5; };
  const costOf = (kind) => placeTerms(match(), side(), kind).cost;
  const own = (kind) => finishedOf(match(), side(), kind);
  const playing = () => !match().result;
  const mules = () => match().tanks.filter((t) => t.side === side() && t.kind === 'salvage' && t.hp > 0 && selection.has(t.id)).map((t) => t.id); // the selected ones

  /** What an order's refusal depends on, now (placing.js orderState): the refusal 'Not enough money' goes when the money is back. */
  const stateNow = () => orderState(match().money[side()] >= costOf(spot.kind), liveOfKind(spot.kind) < capOf(spot.kind), !missingOf(spot.kind), hasMule(match(), side()));
  function leave() {
    placeScreen.ended(performance.now());
    spot.stop();
    structView?.setGhost(null);
  }
  /** Where the outline first appears: a little in front of the own Mule (else the start point), the front to the enemy. */
  function startAt(kind) {
    const dir = frontDir(level, side()), h = dir * Math.PI / 2;
    const mule = match().tanks.find((t) => t.side === side() && t.kind === 'salvage' && t.hp > 0) ?? baseOf(level, side());
    spot.start(kind, mule.x + Math.cos(h) * AHEAD, mule.z + Math.sin(h) * AHEAD, dir, clock);
  }

  const api = {
    get placing() { return spot.kind; },
    get ghost() { return spot.active ? spot.fp : null; },
    /** The page's screen (ui/placing.js env: width, height, safe, project, ground), set by main.js. */
    set env(e) { env = e; },
    get selected() { return selStructure; },
    /**
     * The open menu (issue #236): 'start' while the side has no HQ standing, rising or ordered and the selection is empty or only Mules (one large HQ tile and
     * why nothing else can be bought); 'mule' while only Mules are selected (the buildings and the Cable tile); else the kind of the selected own
     * building that makes units, or null.
     */
    menu() {
      if (spot.active || !playing()) return null;
      if (selStructure === null) {
        if (!comesNow('hq') && muleSelection()) return 'start';
        return selectedUnits().length && muleSelection() ? 'mule' : null;
      }
      const kind = known.find((k) => k.id === selStructure)?.kind;
      return kind && isProducer(kind) ? kind : null;
    },
    /** The Cable tile (the page's button): true when it is on now. */
    cable() {
      if (known.filter((k) => k.side === side() && !k.ruin).length < 2) { cues?.fire('refused'); flash('Build two buildings first'); return false; }
      cues?.fire('button');
      return tool.toggle();
    },
    get cableTool() { return tool; },
    /** A line for the build sheet to show: a refusal for a few seconds, else what the Cable tool wants next. */
    get line() { return clock < noticeUntil ? notice : tool.line; },
    /** Why nothing else can be bought yet ('' once an HQ is ordered or stands). */
    startNote() { return !comesNow('hq') ? startLine(!everHq(match(), side())) : ''; },
    /** The buildings the Cable tool may join: own, no ruins. */
    get buildingCount() { return known.filter((k) => k.side === side() && !k.ruin).length; },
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
      selStructure = null;
      startAt(kind);
      cues?.fire('button');
    },
    confirm() {
      if (!spot.active) return null;
      const kind = spot.kind, fp = spot.fp;
      if (!spot.confirmable()) { cues?.fire('refused'); return { ok: false, reason: spot.result.reason }; }
      const ids = mules(); // the selected Mules do the job; none selected: any
      const r = orderBuild(match(), side(), ids.length ? ids : null, kind, fp.x, fp.z, fp.dir);
      cues?.fire(r.ok ? 'move' : 'refused');
      if (r.ok) { leave(); wake(); } else spot.refused(r.reason, stateNow());
      return r;
    },
    /** Debug (tanky.sandbox.placeAt): the outline at (x, z) facing `dir`. */
    placeAt(x, z, dir = 0) { return spot.set(x, z, dir); },
    /** [turn] and the R key: a quarter turn. */
    turn() { if (spot.turn()) cues?.fire('button'); },
    cancel() { leave(); tool.cancel(); },
    /** A tap at (x, y) at `now` ms that falls on the place of the dock that has just gone is not a tap on the map (true: ignore it). */
    placeSwallow(x, y, now) { return placeScreen.swallows(x, y, now); },
    /** The options bar's Upgrade: orderUpgrade on the match (story 06) of the building `kind` (the Workshop, or the Tank Works, #249). */
    upgrade(kind = 'workshop') {
      const r = orderUpgrade(match(), side(), kind);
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
    /** A tap on an own finished building `hit(k) -> bool` selects it, on an unfinished one with Mules selected sends one to go on with it (true: the tap is used); any other tap clears it. */
    tapOwn(hit, ownUnitHit) {
      if (tool.on && !ownUnitHit) { // the Cable tile is on: a tap on one of the own buildings is its first or second end (issue #236)
        const end = known.find((k) => k.side === side() && !k.ruin && hit(k));
        if (end) {
          const r = tool.tap(end.id);
          if (r?.join) {
            const res = orderJoin(match(), side(), mules().length ? mules() : null, r.join[0], r.join[1]);
            cues?.fire(res.ok ? 'move' : 'refused');
            if (res.ok) wake(); else flash(REFUSALS.join[res.reason] ?? 'No cable there');
          } else cues?.fire('button');
          return true;
        }
        tool.cancel(); // a tap elsewhere puts it away; the tap itself goes on as any tap
      }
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
    /**
     * A tap at (x, y) that may be on a piece of cable (issue #236; src/ui/cable_tap.js): an own cut piece is mended by a Mule (the selected ones, else any),
     * an enemy piece is attacked by the selected units that have a gun. `project({x, y, z}, r)` the page's, `covered` a unit or building is under the tap,
     * `runs` the cables the side knows of. True when the tap was used.
     */
    tapCable(x, y, project, covered, runs) {
      if (tool.on) return false;
      const act = cableAction(cableAt(runs, x, y, (q) => project({ x: q.x, y: sampleHeight(level, q.x, q.z), z: q.z }, 0), covered), side());
      if (!act) return false;
      if (act.mend) {
        const res = orderMend(match(), side(), mules().length ? mules() : null, act.mend);
        cues?.fire(res.ok ? 'move' : 'refused');
        if (res.ok) wake(); else flash(REFUSALS.mend[res.reason] ?? 'Cannot mend that');
        return true;
      }
      const ids = selectedUnits().filter((t) => !isMule(t)).map((t) => t.id);
      if (!ids.length) return false;
      const res = orderAttack(match(), side(), ids, act.attack);
      cues?.fire(res.ok ? 'attack' : 'refused');
      if (res.ok) wake();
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
    /** The open menu's header for the buy panel: {status, options} (the queue or upgrade line; [Upgrade]). */
    menuInto(out) {
      const which = api.menu();
      if (which === 'start') { out.status = api.startNote(); out.options = []; return out; }
      if (which === 'mule') return muleHeader(selectedUnits(), out);
      const s = which && known.find((k) => k.id === selStructure);
      out.status = s ? structureStatus(s, s.build ?? null) : '';
      out.options = s ? optionButtons([{ ...s, building: true }]) : [];
      return out;
    },
    /** One frame: `dt` seconds, `buildMode` the sheet (or null), `doors` the garage doors wanted open (doors.js doorWanted), `units` the units seen (a repair bay's arms). The screen is `env`. */
    frame(dt, buildMode, doors = null, units = null) {
      clock += dt;
      const m = match(), s = side();
      known.length = 0;
      for (const k of m.structures ?? []) if (m.result || k.side === s || (!remembered && (k.ruin || k.seen?.[s]))) known.push(k);
      if (remembered && !m.result) for (const k of remembered()) known.push(k); // the enemy's as last seen (story 14, sim/fog_memory.js)
      if (selStructure !== null && !known.some((k) => k.id === selStructure && !k.ruin)) selStructure = null; // it fell
      if (tool.on && api.menu() !== 'mule') tool.cancel(); // the Mule was let go, or an HQ ordered meanwhile: the tool goes
      structView?.update(known, selStructure ?? tool.first, dt, doors, units); // the first end of a cable stands out like a selected building
      if (!playing() && spot.active) leave();
      if (!playing()) selStructure = null;
      structView?.setGhost(spot.active ? spot.fp : null, s);
      if (clock - plannedAt >= PLANNED_EVERY) {
        plannedAt = clock;
        const places = plannedOf(m, s); // the own ordered places no Mule has begun
        structView?.setPlanned(m.result ? NONE : places);
        const key = powerKey(m.cableRev, m.structures, s, orderedOf(m, s)); // a Plant came, a cable was cut: the outline's cable again
        if (key !== baseKey) { baseKey = key; if (spot.active) spot.recheck(); }
      }
      if (spot.active) spot.syncRefusal(stateNow());
      placeScreen.frame(clock, env, buildMode);
      const menu = api.menu();
      buildMode?.update({ trial: !!m.trial, open: menu === 'start' || menu === 'mule', start: menu === 'start', cableOn: tool.on, buildings: api.buildingCount, toolLine: api.line, placing: spot.kind, hint: !spot.touched, money: m.money[s], live: liveOfKind, missing: missingOf, cost: costOf });
    },
    /** Health bar slots for the known buildings (damaged, building up, upgrading) via `place(s) -> slot | null`. */
    barsInto(place) {
      workingInto(match().tanks, side(), working);
      for (const k of known) {
        const max = structureMaxHp(k) || k.hp;
        const tag = buildingTag(k, side(), working); // "Paused", "No power" (issue #236)
        if (k.ruin || !(max > 0) || (k.hp >= max && !(k.upgrade > 0 && k.side === side()) && !tag)) continue;
        const it = place(k);
        if (!it) continue;
        it.tag = tag;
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
    reset() { leave(); selStructure = null; tool.cancel(); notice = ''; structView?.reset(); },
  };
  return api;
}
