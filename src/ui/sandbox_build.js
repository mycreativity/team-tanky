// The sandbox's buildings (?sandbox, and ?sandbox&vsbot, the admin's "Test starten": a human against the bot): the same build
// flow as online (net/online_game.js) on the page's own match, so both sides play by the same rules. [Build] and the cards
// (ui/build_mode.js, wired by main.js when play.buildToggle exists), placement mode with the hexes (canPlace on the match
// itself: no picture grid to keep in step), the ghost and [✓] (orderPlace at once, a refusal turns the ghost red), a tap on an
// own finished building selects it (options bar: [Upgrade], its line), enemy buildings are attack targets, the structure view
// draws what the side knows (own, seen, ruins) with the Workshop's doors, damaged buildings smoke. No three.js here: main.js passes the structure view
// (render/structure_view.js) in, so tests drive it with a stub.

import { capCount, canPlace, candidateHexes, footprint, missingUnlock, orderPlace, orderUpgrade, structureMaxHp, workshopOf } from '../sim/structures.js';
import { cardStateInto } from './build_mode.js';
import { structureStatus } from './options_bar.js';
import { isLocked } from './buy_panel.js';
import { smokePoints } from './health_bars.js';

const HEX_EVERY = 0.5; // seconds between two colourings of the placement hexes (as online_game.js)
const REFUSED_FOR = 0.6; // seconds a refused ghost stays red

/**
 * @param {{level, terrain, structView, cues, match(): object, side(): number, wake(): void, selection, showSelection(): void, requestRender?(): void}} o
 */
export function createSandboxBuild({ level, terrain, structView, cues, match, side, wake, selection, showSelection, requestRender = () => {}, remembered = null }) {
  let buildOpen = false, placing = null, ghost = null, badUntil = 0, selStructure = null, hexesAt = -Infinity, clock = 0;
  const wsDoors = new Map(), known = [], _card = { state: 'ready', note: '' }, _hurt = [];
  const maxOf = (kind, k) => structureMaxHp(k);
  const liveOfKind = (kind) => capCount(match().structures, side(), kind); // counts the whole cap group (both turret kinds)
  const missingOf = (kind) => missingUnlock(match(), side(), kind);
  const ownWorkshop = () => { const w = workshopOf(match(), side()); return w && w.built >= 1 ? w : null; };
  const playing = () => !match().result;

  function leave() {
    placing = null; ghost = null; buildOpen = false;
    terrain?.setPlacement?.(null); structView?.setGhost(null);
  }

  const api = {
    get placing() { return placing; },
    get ghost() { return ghost; },
    get open() { return buildOpen; },
    get selected() { return selStructure; },
    /** The buildings `side` knows of: its own, and the enemy's as `remembered()` gives them (story 14; without it: seen, and every ruin). */
    get known() { return known; },
    /** The Workshop doors wanted open (Map id -> flags): main.js fills it with doorWanted(shown, doors, wsDoors) before frame. */
    wsDoors,
    /** The own Workshop's level (0 without a finished one), for the buy buttons. */
    wsLevel() { return ownWorkshop()?.level ?? 0; },
    toggle() {
      if (!playing()) return;
      if (placing) leave(); else buildOpen = !buildOpen;
      cues?.fire('button');
    },
    pick(kind) {
      if (!playing()) return;
      if (cardStateInto(kind, match().money[side()], liveOfKind(kind), _card, missingOf(kind)).state !== 'ready') { cues?.fire('refused'); return; }
      placing = kind; ghost = null; buildOpen = false; hexesAt = -Infinity; selStructure = null;
      cues?.fire('button');
    },
    confirm() {
      if (!placing || !ghost) return null;
      const r = orderPlace(match(), side(), placing, ghost.x, ghost.z);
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
    /** A locked buy button (story 06): the refused cue, then [Build] flashes (no Workshop) or the Workshop is selected. True when `kind` was locked. */
    lockedBuy(kind, buildMode) {
      const lv = api.wsLevel();
      if (!isLocked(kind, lv)) return false;
      cues?.fire('refused');
      if (lv === 0) buildMode?.flash();
      else { selStructure = ownWorkshop().id; if (selection.count()) { selection.clear(); showSelection(); } }
      return true;
    },
    /** In placement mode a tap picks the hex (true: the tap is used). */
    tapPlace(ground) {
      if (!placing) return false;
      if (!ground) return true;
      const fp = footprint(level, placing, ground.x, ground.z);
      if (canPlace(match(), side(), placing, fp.x, fp.z)) { ghost = fp; badUntil = 0; cues?.fire('button'); }
      else { cues?.fire('refused'); if (ghost) badUntil = clock + REFUSED_FOR; }
      return true;
    },
    /** A tap on an own finished building `hit(k) -> bool` selects it (true: the tap is used); any other tap clears it. */
    tapOwn(hit, ownUnitHit) {
      const own = ownUnitHit ? null : known.find((k) => k.side === side() && !k.ruin && k.built >= 1 && hit(k));
      if (!own) { selStructure = null; return false; }
      selStructure = selStructure === own.id ? null : own.id;
      if (selection.count()) { selection.clear(); showSelection(); }
      cues?.fire('button');
      return true;
    },
    /** The enemy buildings the side may target (known, not ruined), marked `building`. */
    foes() { return known.filter((k) => k.side !== side() && !k.ruin).map((k) => ({ ...k, building: true })); },
    /** The selected own building for the options bar ({...s, building: true}) and its line, or null. */
    optionsInto(selUnits) {
      const sel = selStructure === null ? null : known.find((k) => k.id === selStructure && k.side === side());
      if (!sel) return '';
      selUnits.push({ ...sel, building: true });
      return structureStatus(sel, sel.build ?? null);
    },
    /** One frame: `dt` seconds, `buildMode` the sheet (or null), `ghostAt(fp) -> {x, y} | null` the ghost on screen for [✓]. */
    frame(dt, buildMode, ghostAt) {
      clock += dt;
      const m = match(), s = side();
      known.length = 0;
      for (const k of m.structures ?? []) if (m.result || k.side === s || (!remembered && (k.ruin || k.seen?.[s]))) known.push(k);
      if (remembered && !m.result) for (const k of remembered()) known.push(k); // the enemy's as last seen (story 14, sim/fog_memory.js)
      if (selStructure !== null && !known.some((k) => k.id === selStructure && !k.ruin)) selStructure = null;
      structView?.update(known, selStructure, dt, wsDoors);
      if (!playing() && (placing || buildOpen)) leave();
      if (placing && clock - hexesAt >= HEX_EVERY) {
        hexesAt = clock;
        terrain?.setPlacement?.(candidateHexes(m, s, placing).map((c) => ({ q: c.q, r: c.r, ok: canPlace(m, s, placing, c.x, c.z, { connect: false }) })));
      }
      structView?.setGhost(placing && ghost ? ghost : null, s, clock < badUntil);
      if (buildMode) {
        buildMode.update({ open: buildOpen, placing, money: m.money[s], live: liveOfKind, missing: missingOf });
        buildMode.setConfirmAt(placing && ghost ? ghostAt?.(ghost) ?? null : null);
      }
    },
    /** Health bar slots for the known buildings (damaged, building up, upgrading, selected) via `place(s) -> slot | null`. */
    barsInto(place) {
      for (const k of known) {
        const max = structureMaxHp(k) || k.hp;
        if (k.ruin || !(max > 0) || (k.hp >= max && k.id !== selStructure && !(k.upgrade > 0 && k.side === side()))) continue;
        const it = place(k);
        if (!it) continue;
        it.fill = Math.max(0, Math.min(1, k.hp / max)); it.tone = k.hp / max < 0.3 ? 'critical' : 'ok';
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
