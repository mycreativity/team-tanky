// What the Owl's radar gives the player on the screen (issue #390; design screens J08ab, J08s, J08t; wiki Spec-2026-12-22-radar-design): the model behind the marks
// on the ground (render/contact_marks.js) and the small map (ui/small_map.js), for the sandbox and the online page alike. No DOM and no Three.js (tests/owl_ui.test.js).
//
//   contacts   from the match's events 'contact' {x, z}: a place, never a unit. Each fades to nothing in one turn of the beam. The small map (`map`) shows all of them, also
//              the last ones after the mast went down; `look` has those a selected, set-up Viper can reach (radar.js inReach, so the page shows what the server takes).
//   dimmed     a target that only Vipers reach whose launcher is still busy. A tap on it says "Reloading" and sends nothing.
//   the order  a tap on a target (contactAt, input/selection.js, fire): the orange ring of an attack order stands while a selected Viper still has it to fire: until the last
//              of them fired or got another order, and at once when the Owl stops working, because the server drops the order then too. When its time runs out and none
//              fired, it says "Contact lost".
//   lost       a target in the last tenth of its life, and the spot of one that was drawn up to GONE_S ago, whatever made it go (its time, the Owl that folds or dies, a
//              Mantis that packs up): a tap there says "Contact lost" and orders nothing, because it was not meant as a drive out of the ambush.
//   the ping   (cue 'contact') the first contact after a whole turn without one.
//   masts      from 'radarSeen' {x, z}: the enemy's working Owl, in the field and on the map, whoever is selected. It comes once a turn; its mark holds a little longer
//              than that, so that it does not blink when the messages come late.
//
// Time is the match's (`t` of frame: the drawn time, as the panel on the model has it), so the map's beam, the panel and the contacts agree.

import { RULES } from '../sim/rules.js';
import { isAmbush, isRadar } from '../sim/kinds.js';
import { inReach, owlFor, radarsOf } from '../sim/radar.js';
import { sampleHeight } from '../world/level.js';
import { contactRefusal } from './help.js';

export const CONTACT_PX = 24; // how far from a target a tap may be
export const FRESH = 0.9; // share of its life in which a contact can be ordered at
// Seconds after a target was last drawn in which a tap there still means it. A finger that is already on its way needs about a second: some 0.4 to decide, 0.3 to 0.5 for the way
// over the screen and 0.1 to 0.2 for the tap. Longer would stand in the way of a drive to that spot on purpose; that works after this time, and CONTACT_PX beside it at once.
export const GONE_S = 1.2;
const ANSWER_S = 0.6; // seconds a missile fired in the last moment may take to show here (the way to the server and back), before an order counts as run out
const QUIET = 1.5; // turns without a contact before the next one pings: a whole turn, and a little for a unit that drives along with the beam
const MAST_LATE = 0.7, MAST_FADE = 0.5; // an enemy's mast stands until so many seconds after the next turn is due, and fades in the last of them
export const TARGET = 0, MAST = 1, ORDER = 2; // the kinds of mark in `look`
export const DIMMED = 0.4;

/**
 * @param {{level: object | null, send(ids: number[], x: number, z: number): {ok: boolean, reason?: string}, busy?(viper): boolean, cue?(name): void, say?(text): void, tapped?(): void}} o
 *   send: the order of radar.js orderContact; busy: whether that Viper's launcher cannot fire yet; say: a line for the player; tapped: a tap on a target, whatever came of it (its hint is done)
 */
export function createOwl({ level, send, busy = (v) => !!v.busy, cue = () => {}, say = () => {}, tapped = () => {} }) {
  let heard = -Infinity; // the match time of the last contact
  let contacts = [], masts = [], targets = [], order = null, side = null, has = () => false, units = [];
  const ready = new Set(); // the targets a loaded Viper reaches
  const drawn = new Map(); // target -> the match time it was last drawn, up to GONE_S ago
  let setUp = false; // whether a selected Viper stands set up
  const pool = [], look = { count: 0, foe: 1, marks: pool }; // what the ground shows: marks[0 .. count - 1] {kind, x, z, alpha}, in the colour of side `foe`
  const map = { shown: false, working: false, t: 0, side: 0, radars: [], contacts: [], masts: [] }; // contacts and masts: {x, z, alpha}
  const guide = { up: false, found: false, target: false }; // for the two hints (hints.js): the mast is up, a contact stands on the map, a selected Viper can fire at one
  let readyAt = -Infinity; // the match time a target was last ready: its hint does not blink between two turns of the beam
  const reach = new Map(); // Viper id -> metres, while the Owl lengthens it (the range ring)
  const NONE = [];

  const put = (kind, x, z, alpha) => { const m = pool[look.count++] ??= { kind: 0, x: 0, z: 0, alpha: 0 }; m.kind = kind; m.x = x; m.z = z; m.alpha = alpha; };
  const left = (c, t, life) => Math.max(0, Math.min(1, 1 - (t - c.at) / life));

  const stands = (m, t) => Math.max(0, Math.min(1, (m.at + RULES.radar.turn + MAST_LATE - t) / MAST_FADE));

  function reset() {
    heard = -Infinity;
    contacts = []; masts = []; targets = []; order = null; units = [];
    ready.clear(); reach.clear(); drawn.clear(); setUp = false;
    look.count = 0;
    map.shown = map.working = false; map.radars = NONE; map.contacts = []; map.masts = [];
    guide.up = guide.found = guide.target = false; readyAt = -Infinity;
  }

  /** Each frame while an order stands: which of its Vipers still have it, and whether its time is over. */
  function follow(t, working) {
    order.vipers = order.vipers.filter((v) => {
      const u = units.find((k) => k.id === v.id);
      if (!u || !(u.hp > 0) || u.path || u.deploy !== 2) return false;
      if (busy(u)) { order.fired = true; return false; }
      if ((u.target ?? null) === null) v.target = null; // online the target it had goes with the server's answer
      else if (u.target !== v.target) return false; // an attack ordered since
      return true;
    });
    if (!working || !order.vipers.length || t < order.from) order = null;
    else if (t > order.until) { if (order.fired) order = null; else refused('old'); }
  }

  function tell(reason) {
    cue('refused');
    const text = contactRefusal(reason);
    if (text) say(text);
  }

  /** The order standing is not carried out: by the server's answer, or because its time ran out. */
  function refused(reason) { order = null; tell(reason); }

  return {
    look, map, guide,
    /** How far the Viper `id` reaches with the Owl's help, in metres (0: no further than by itself). */
    reachOf: (id) => reach.get(id) ?? 0,
    /**
     * Every drawn frame. `all` the units the page has, `own` the player's side (null: nothing to show: no seat, or the match is decided), `events` those of this frame the side
     * may know, `t` the drawn match time, `selected(id)`.
     */
    frame({ units: all, side: own, events, t, selected }) {
      if (own !== 0 && own !== 1) { if (side !== null) { reset(); side = null; } return; }
      if (own !== side) { reset(); side = own; look.foe = 1 - own; }
      units = all; has = selected;
      const { turn } = RULES.radar;
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.type === 'contact') {
          contacts.push({ x: e.x, z: e.z, at: t });
          if (t < heard || t - heard > turn * QUIET) cue('contact');
          heard = t;
        }
        else if (e.type === 'radarSeen') { masts.length = 0; masts.push({ x: e.x, z: e.z, at: t }); } // a side has at most one Owl
      }
      if (contacts.some((c) => t - c.at > turn || c.at > t + 1)) contacts = contacts.filter((c) => t - c.at <= turn && c.at <= t + 1); // later than now: another match
      if (masts.length && (t - masts[0].at > turn + MAST_LATE || masts[0].at > t + 1)) masts.length = 0;
      let mine = false, any = false;
      for (let i = 0; i < all.length; i++) {
        const u = all[i];
        if (u.side !== own || !(u.hp > 0)) continue;
        if (isRadar(u.kind)) mine = true; else if (isAmbush(u.kind)) any = true;
      }
      const radars = mine ? radarsOf({ tanks: all }, own) : NONE;

      targets = NONE; ready.clear(); reach.clear();
      const vipers = any && (radars.length || drawn.size) ? all.filter((u) => u.side === own && u.hp > 0 && isAmbush(u.kind) && selected(u.id)) : NONE;
      setUp = vipers.some((v) => v.deploy === 2 && !v.path);
      if (radars.length) {
        for (const v of vipers) if (owlFor({ tanks: all }, v)) reach.set(v.id, Math.max(RULES[v.kind].range, RULES[v.kind].radarRange));
        if (vipers.length && contacts.length) {
          targets = inReach(contacts, vipers, radars);
          for (const c of inReach(targets, vipers.filter((v) => !busy(v)), radars)) ready.add(c);
        }
      }
      if (order) follow(t, radars.length > 0);

      look.count = 0;
      for (const c of targets) { const a = left(c, t, turn) * (ready.has(c) ? 1 : DIMMED); if (a > 0) { put(TARGET, c.x, c.z, a); drawn.set(c, t); } }
      for (const [c, at] of drawn) if (t - at > GONE_S || at > t) drawn.delete(c);
      if (order && order.vipers.some((v) => selected(v.id))) put(ORDER, order.x, order.z, 1);
      for (const m of masts) put(MAST, m.x, m.z, stands(m, t));

      map.shown = mine; map.working = radars.length > 0; map.t = t; map.side = own; map.radars = radars;
      map.contacts.length = 0; map.masts.length = 0;
      if (mine) {
        for (const c of contacts) { const alpha = left(c, t, turn); if (alpha > 0) map.contacts.push({ x: c.x, z: c.z, alpha }); }
        for (const m of masts) map.masts.push({ x: m.x, z: m.z, alpha: stands(m, t) });
      }
      if (ready.size) readyAt = t;
      guide.up = map.working; guide.found = map.working && map.contacts.length > 0; guide.target = setUp && map.working && t >= readyAt && t - readyAt <= GONE_S;
    },
    /**
     * The target a tap at (x, y) CSS px means, for selection.tap, or null: {x, z, state}, `state` 'ready' | 'busy' (its Vipers reload) | 'lost' (its time is over, or it is
     * gone since a moment). The nearest within CONTACT_PX; one that can still be ordered goes before a lost one. Only while a selected Viper stands set up. `project(p, 0)` -> {x, y} | null: a world point on the screen.
     */
    contactAt(x, y, project) {
      let best = null, bestD = Infinity, fresh = false;
      if (!setUp) return null;
      for (const c of drawn.keys()) {
        const p = project({ x: c.x, y: level ? sampleHeight(level, c.x, c.z) : 0, z: c.z }, 0);
        if (!p) continue;
        const d = Math.hypot(p.x - x, p.y - y), young = targets.includes(c) && map.t - c.at <= FRESH * RULES.radar.turn;
        if (d > CONTACT_PX || (fresh && !young) || (fresh === young && d >= bestD)) continue;
        best = c; bestD = d; fresh = young;
      }
      return best && { x: best.x, z: best.z, state: !fresh ? 'lost' : ready.has(best) ? 'ready' : 'busy' };
    },
    /** The order a tap gave (selection.tap's `contact` {ids, x, z, state}): sent, or refused in words. */
    fire({ ids, x, z, state }) {
      tapped();
      if (state !== 'ready') { tell(state === 'busy' ? 'reload' : 'old'); return { ok: false }; } // nothing sent: an order before it stands
      const r = send(ids, x, z);
      if (!r.ok) { tell(r.reason); return r; }
      cue('attack');
      // Those that took it, by the server's own limits (radar.js inReach). The target is read after the order: the sandbox has cleared it by now.
      const radars = radarsOf({ tanks: units }, side), took = units.filter((u) => ids.includes(u.id) && !busy(u) && inReach([{ x, z }], [u], radars).length);
      const wait = Math.max(0, ...took.map((v) => RULES[v.kind].contactWait ?? 0));
      order = took.length ? { vipers: took.map((v) => ({ id: v.id, target: v.target ?? null })), fired: false, x, z, from: map.t, until: map.t + wait + ANSWER_S } : null;
      return r;
    },
    /** The server's answer to an order it did not take. */
    refused,
    reset,
  };
}
