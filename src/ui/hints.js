// First-match hints: which one short line to show, from what the player has done. Pure (Node tests);
// src/ui/hints_view.js writes it into the page. One hint at a time, each shown until the thing is done
// or its time (shown time only) is up, then remembered as seen on this device (onSeen gets the list to
// store). A new match starts the per-match counters afresh; the seen list stays.
// The opening (issue #236) comes first. Each step is a state of the match, not of the hint: it shows while that thing is not done, and goes the moment it is,
// so a player who jumps ahead, or knows it from another match (the seen list), never sees it. They need `game` (the last argument of frame):
//   workshop  "Tap your HQ, then an extension"     until an HQ extension stands or rises (the HQ stands from the start, #294; #295)
//   buy       "Tap your extension to buy a unit"   once an extension stands, until a unit is bought
//   plant     "Turrets need power: build a Plant first"       when the side's power is used up, until a Plant stands or rises
//   scorpion  a Scorpion on its own never fires (it sees 30 m, hits nothing nearer than 25 m): shows while one stands without another unit
//   viper     a Viper fires only once it has stood still for its set-up time, then it hides (issue #262): shows while one lives and none is set up
//   noRoute  "No route there"    the first time a red ring appears (event 'refused'); over any other hint
//   select   until a tank is selected
//   move     while something is selected, until a move order (an attack order ends it too)
//   attack   once an enemy has come into view, while something is selected, until an attack order
//   owlMap   "What the radar finds stands on the small map" (#402, design J08ah): while the mast of an own Owl is up, until a contact has stood on the small map for
//            FOUND_MS while this line showed
//   owlTarget "Tap a target the radar found": while a selected, set-up Viper can fire at one, until a target is tapped (event 'target')
//            Both stand after the opening and the first orders, which a player needs before an Owl means anything, and before sight, hills, base and tips: those
//            are true all battle long and can wait, a target is gone within seconds. A line in answer to a tap and "No route there" go over them, as over every hint.
//   sight    "You can only hit what you can see", once a tank of yours holds fire on a target it
//            cannot see (event 'noSight', from groundEvent; line of sight, polish task 18)
//   hills    "Hills slow you down", once a tank of yours drives up a grade of HILL_GRADE or more
//            (event 'uphill', from groundEvent)
//   base     "Destroy the enemy HQ to win", once BASE_AFTER_S seconds of the match have passed
//   tips     after the third single selection of the match
// The answers to a tap (#492): not in the list, never saved as seen, 4 s over every hint; the hint comes back after. The same answer again starts its time again.
//   tooClose "Too close: Viper cannot fire inside 15 m" (#346): an attack order on a target inside the minimum range of an ordered unit (tooCloseText;
//            event 'tooClose' with the line). Not with hints off
//   line     "Reloading" and "Contact lost" (a tap on a radar contact, #390). They show with hints off too (J08ah), as the next one
//   refusal  why the server or a button did not do it ("Not in your loadout"): event 'refusal' with the line
//   note     something the game did by itself ("Lighter ground from the next start"): after any answer, also with hints off; kept until a match runs. Not a
//            refusal: a yellow dot (`tone`)
// While an attack is announced (`hold`), a new hint and the note wait; a hint that stood there already stays, and an answer always shows. While a strike button
// gives its answer beside itself (`cover`) no word shows, and an answer here takes that one away (onAnswer): the newest stays (J08aq, rule 5).
// Order of the list is the order of priority. `enabled()` is the `hints` setting; `start()` /
// `stop()` bracket a match this player plays (a visitor who only watches never starts it).
// Events: 'select' (one tank selected), 'selectMany' ([Box], a double tap), 'move', 'attack', 'refused',
// 'noSight', 'uphill', 'target' (a tap on a target of the Owl), 'tooClose' and 'line' (event(name, text): the line to show).
// frame(now ms, selected count, enemy in view, match time s, game (mule_ui.js createOpening; the opening steps)) once per drawn frame
// allocates nothing and returns the id shown (or null); onChange(id) fires only when it changes.

import { gradeAt } from '../sim/drive.js';
import { UNIT_NAMES as U } from './names.js';
import { RULES } from '../sim/rules.js';
import { hasGun } from '../sim/combat.js';
import { hqGap } from '../sim/hq.js';
export const HINT_ORDER = ['noRoute', 'workshop', 'buy', 'plant', 'scorpion', 'viper', 'select', 'move', 'attack', 'owlMap', 'owlTarget', 'sight', 'hills', 'base', 'tips'];
export const HINTS = {
  noRoute: { text: 'No route there', ms: 4000 },
  tooClose: { text: 'Too close', ms: 4000 }, // an answer: the line itself comes with the event; not in HINT_ORDER, never saved as seen
  note: { text: '', ms: 4000 }, // the same
  workshop: { text: 'Tap your HQ, then an extension', ms: 60000 },
  buy: { text: 'Tap your extension to buy a unit', ms: 60000 },
  plant: { text: 'Turrets need power: build a Plant first', ms: 60000 },
  scorpion: { text: `A ${U.artillery} alone never fires: it sees ${RULES.vision.artillery} m, hits nothing nearer than ${RULES.artillery.minRange} m`, ms: 12000 },
  viper: { text: `A ${U.atgm} fires after ${RULES.atgm.setupTime} s standing still, then hides: park it where Bisons come`, ms: 12000 }, // issue #262
  select: { text: 'Tap one of your tanks to select it', ms: 30000 },
  move: { text: 'Tap the ground to send it there', ms: 20000 },
  attack: { text: 'Tap an enemy to attack it', ms: 20000 },
  owlMap: { text: 'What the radar finds stands on the small map', ms: 60000 },
  owlTarget: { text: 'Tap a target the radar found', ms: 60000 },
  sight: { text: 'You can only hit what you can see', ms: 6000 },
  hills: { text: 'Hills slow you down', ms: 5000 },
  base: { text: 'Destroy the enemy HQ to win', ms: 8000 },
  tips: { text: 'Double tap a tank: its kind. Double tap ground: let go', ms: 8000 },
};
export const TIPS_AFTER_SINGLES = 3;
export const BASE_AFTER_S = 120; // seconds of match time before the base hint
export const FOUND_MS = 6000; // contacts on the small map for so long under the owlMap line: seen
const MAX_GAP_MS = 250; // a longer gap between frames (hidden tab, idle page) counts as this much shown time
export const HILL_GRADE = 0.15; // a grade (rise per metre along the heading) this steep or more counts as a hill
const HILL_SPEED = 0.5; // m/s; a tank this fast or faster is driving

/**
 * The line for an attack order the units cannot carry out because the target stands inside their minimum range (#346), or null:
 * "Too close: Viper cannot fire inside 15 m" (several kinds: "...; Beetle cannot fire inside 12 m"). Client-side only, what the page
 * knows: `ids` the ordered units, `target` {x, z} a unit's centre (the sim measures a unit by its centre) or, with `building`, a
 * structure (the sim measures the gap to its footprint, hqGap; of a base every one of its `parts` must be too near or out of range, issue #385), `units` the page's units ({id, kind, x, z}). Gun kinds only: the
 * Scorpion fires by itself and takes no attack order. Changes nothing in the sim; the sim still holds the fire on its own.
 */
export function tooCloseText(ids, target, units) {
  const done = [];
  let text = null;
  for (const id of ids) {
    const u = units.find((k) => k.id === id);
    const min = u ? (RULES[u.kind]?.minRange ?? 0) : 0;
    if (!(min > 0) || !hasGun(u.kind) || done.includes(u.kind)) continue;
    const gaps = target.building ? (target.parts ?? [target]).map((p) => hqGap(p, u.x, u.z)) : [Math.hypot(target.x - u.x, target.z - u.z)];
    if (!(Math.min(...gaps) < min) || gaps.some((d) => d >= min && d <= RULES[u.kind].range)) continue; // too near one part of a base it fires at the next (combat.js partInReach)
    done.push(u.kind);
    const part = `${U[u.kind] ?? u.kind} cannot fire inside ${min} m`;
    text = text === null ? `Too close: ${part}` : `${text}; ${part}`;
  }
  return text;
}

/**
 * The ground event a frame of `units` gives for the player of `side`, or null (nothing
 * allocated): 'noSight' when one of its tanks has an attack target it does not see (`sight`
 * false), else 'uphill' when one drives (speed at least HILL_SPEED) up a grade of HILL_GRADE
 * or more on `level` (drive.js gradeAt works on a level as on a navigation grid).
 */
export function groundEvent(units, side, level) {
  let uphill = false;
  for (const u of units) {
    if (u.side !== side || !(u.hp > 0)) continue;
    if (u.target !== null && u.target !== undefined && u.sight === false) return 'noSight';
    if (!uphill && u.speed >= HILL_SPEED && gradeAt(level, u) >= HILL_GRADE) uphill = true;
  }
  return uphill ? 'uphill' : null;
}

/** Whether a live tank of the other side than `side` is within `view` {x, z, radius} (nothing allocated). */
export function enemyInView(units, side, view) {
  for (const u of units) {
    if (u.side !== side && u.hp > 0 && Math.hypot(u.x - view.x, u.z - view.z) <= view.radius) return true;
  }
  return false;
}

export function createHints({ seen = [], enabled = () => true, onSeen = () => {}, onChange = () => {}, onAnswer = () => {} } = {}) {
  const done = new Set(seen.filter((id) => HINTS[id]));
  const shown = {}; // id -> ms shown this match
  let running = false, current = null, last = null;
  let selected = 0, enemy = false, matchTime = 0, game = null;
  let singles = 0, refused = false, noSight = false, uphill = false, closeText = '', answer = '', noteText = '', found = 0; // closeText: the answer's words while it shows; answer: its event; found: ms of contacts under owlMap
  let held = false, covered = false, lastHint = null; // lastHint: the hint that shows, or stood there before an answer

  const eligible = (id) => {
    const selFighters = game ? game.selectedFighters : selected;
    switch (id) {
      case 'noRoute': return refused;
      case 'workshop': return !!game && game.hqDone && !game.workshop;
      case 'buy': return !!game && game.workshopDone && !game.bought;
      case 'plant': return !!game && game.powerFull && !game.plant;
      case 'scorpion': return !!game && game.lonelyScorpion;
      case 'viper': return !!game && game.viperWaits;
      case 'select': return selected === 0 && (!game || game.fighters > 0);
      case 'move': return selFighters > 0;
      case 'attack': return enemy && selFighters > 0;
      case 'owlMap': return !!game && !!game.owlUp;
      case 'owlTarget': return !!game && !!game.owlTarget;
      case 'sight': return noSight;
      case 'hills': return uphill;
      case 'base': return matchTime >= BASE_AFTER_S;
      default: return singles >= TIPS_AFTER_SINGLES;
    }
  };
  const markSeen = (id) => {
    if (done.has(id)) return;
    done.add(id);
    onSeen([...done]);
  };
  function evaluate() {
    let next = null;
    if (running && !covered) {
      if (closeText && (answer !== 'tooClose' || enabled())) next = 'tooClose';
      else {
        if (enabled()) for (const id of HINT_ORDER) if (!done.has(id) && eligible(id)) { next = id; break; }
        if (noteText && next !== 'noRoute' && !held) next = 'note';
        else if (held && next !== 'noRoute' && next !== lastHint) next = lastHint && enabled() && !done.has(lastHint) && eligible(lastHint) ? lastHint : null;
        if (next !== 'note' && next !== 'noRoute') lastHint = next;
      }
    }
    if (next === current) return current;
    current = next;
    onChange(current);
    return current;
  }

  const api = {
    get current() { return current; },
    /** A match this player plays begins: counters afresh, the seen list kept. */
    start() {
      running = true; last = null; selected = 0; enemy = false; matchTime = 0; game = null; singles = 0; refused = false; noSight = false; uphill = false; closeText = ''; found = 0; held = covered = false; lastHint = null;
      for (const id of HINT_ORDER) shown[id] = 0;
      evaluate();
    },
    stop() { running = false; last = null; closeText = ''; evaluate(); },
    /** Whether the line on screen is one of the Owl's (its two hints, "Reloading", "Contact lost"): it stays low while there are targets, and off them (hints_view.js). */
    get low() { return current === 'owlMap' || current === 'owlTarget' || (current === 'tooClose' && answer === 'line'); },
    /** The line on screen for `id` (an answer's is the one given with its event). */
    textOf(id) { return id === 'tooClose' && closeText ? closeText : id === 'note' ? noteText : HINTS[id].text; },
    /** The dot of the word on screen: red for what did not work. */
    get tone() { return current === 'tooClose' || current === 'noRoute' ? 'red' : 'yellow'; },
    /** An attack is being announced (true), or no longer. */
    hold(on) { if (on === held) return; held = on; evaluate(); },
    /** A strike button says something beside itself (true): no word then, and an answer that stood here is over. */
    cover(on) { if (on === covered) return; covered = on; if (on) { closeText = ''; refused = false; } evaluate(); },
    event(name, text = '') {
      if (name === 'note') { noteText = text; shown.note = 0; if (running) evaluate(); return; } // it waits for a match that runs
      if (!running) return;
      if (name === 'tooClose' || name === 'line' || name === 'refusal') { // a refusal in words, not a first-match hint: never saved as seen; 'tooClose' is dropped while hints are off
        if (!text || (name === 'tooClose' && !enabled())) return;
        const again = current === 'tooClose' && closeText !== text;
        closeText = text; answer = name; shown.tooClose = 0;
        onAnswer();
        if (again) onChange(current); // the line changed under a showing one: the view writes the new text
        evaluate();
        return;
      }
      if (name === 'select') { singles++; selected = Math.max(selected, 1); if (!game) markSeen('select'); }
      else if (name === 'selectMany') { selected = Math.max(selected, 2); if (!game) markSeen('select'); }
      else if (name === 'move') { if (!game || game.selectedFighters > 0) markSeen('move'); }
      else if (name === 'attack') { markSeen('attack'); markSeen('move'); }
      else if (name === 'target') markSeen('owlTarget');
      else if (name === 'refused') { refused = !done.has('noRoute'); if (refused && enabled()) { closeText = ''; onAnswer(); } }
      else if (name === 'noSight') noSight = true;
      else if (name === 'uphill') uphill = true;
      evaluate();
    },
    frame(now, selectedCount, enemyVisible, time, state = null) {
      if (!running) return null;
      const dt = last === null ? 0 : Math.min(now - last, MAX_GAP_MS);
      last = now;
      selected = selectedCount;
      matchTime = time; game = state;
      if (game) { // the opening's steps are done by the state of the match, whoever did them and whenever
        if (game.workshop) markSeen('workshop');
        if (game.bought) markSeen('buy');
        if (game.plant) markSeen('plant');
      }
      if (enemyVisible) enemy = true; // once seen, kept for the match
      if (game ? game.selectedFighters > 0 : selected > 0) markSeen('select');
      if (current === 'owlMap' && enabled() && game?.owlFound && (found += dt) >= FOUND_MS) markSeen('owlMap');
      else if (current && (enabled() || current === 'tooClose' || current === 'note') && (shown[current] += dt) >= HINTS[current].ms) {
        if (current === 'tooClose') closeText = '';
        else if (current === 'note') noteText = '';
        else markSeen(current);
        if (current === 'noRoute') refused = false;
      }
      return evaluate();
    },
    /** The `hints` setting changed: show or put away at once. */
    refresh() { return evaluate(); },
    /** "Show hints again": every hint comes back. */
    reset() {
      done.clear(); found = 0;
      for (const id of HINT_ORDER) shown[id] = 0;
      onSeen([]);
      evaluate();
    },
    remaining() { return HINT_ORDER.length - done.size; },
    /** Whether frame() has something to do: a hint may still come, or a line is on the screen and must go again. */
    get busy() { return done.size < HINT_ORDER.length || !!current || !!noteText; },
    seenIds() { return [...done]; },
  };
  for (const id of HINT_ORDER) shown[id] = 0;
  shown.tooClose = shown.note = 0;
  return api;
}
