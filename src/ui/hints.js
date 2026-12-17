// First-match hints: which one short line to show, from what the player has done. Pure (Node tests);
// src/ui/hints_view.js writes it into the page. One hint at a time, each shown until the thing is done
// or its time (shown time only) is up, then remembered as seen on this device (onSeen gets the list to
// store). A new match starts the per-match counters afresh; the seen list stays.
//   noRoute  "No route there"    the first time a red ring appears (event 'refused'); over any other hint
//   select   until a tank is selected
//   move     while something is selected, until a move order (an attack order ends it too)
//   attack   once an enemy has come into view, while something is selected, until an attack order
//   sight    "You can only hit what you can see", once a tank of yours holds fire on a target it
//            cannot see (event 'noSight', from groundEvent; line of sight, polish task 18)
//   hills    "Hills slow you down", once a tank of yours drives up a grade of HILL_GRADE or more
//            (event 'uphill', from groundEvent)
//   base     "Destroy the enemy HQ, Workshop and Tank Works to win", once BASE_AFTER_S seconds of the match have passed
//   salvage  "Tap your HQ to buy a Mule ...", while a wreck lies on the map and you have no salvage tank
//   tips     after the third single selection of the match
// Order of the list is the order of priority. `enabled()` is the `hints` setting; `start()` /
// `stop()` bracket a match this player plays (a visitor who only watches never starts it).
// Events: 'select' (one tank selected), 'selectMany' ([Box], a double tap), 'move', 'attack', 'refused',
// 'noSight', 'uphill'.
// frame(now ms, selected count, enemy in view, wrecks lying, you have a salvage tank, match time s) once per drawn frame
// allocates nothing and returns the id shown (or null); onChange(id) fires only when it changes.

import { gradeAt } from '../sim/drive.js';
import { UNIT_NAMES as U } from './names.js';
export const HINT_ORDER = ['noRoute', 'select', 'move', 'attack', 'sight', 'hills', 'base', 'salvage', 'tips'];
export const HINTS = {
  noRoute: { text: 'No route there', ms: 4000 },
  select: { text: 'Tap one of your tanks to select it', ms: 30000 },
  move: { text: 'Tap the ground to send it there', ms: 20000 },
  attack: { text: 'Tap an enemy to attack it', ms: 20000 },
  sight: { text: 'You can only hit what you can see', ms: 6000 },
  hills: { text: 'Hills slow you down', ms: 5000 },
  base: { text: 'Destroy the enemy HQ, Workshop and Tank Works to win', ms: 8000 },
  salvage: { text: `Tap your HQ to buy a ${U.salvage}: it tows wrecks home`, ms: 8000 },
  tips: { text: 'Double tap a tank: its kind. Double tap ground: let go', ms: 8000 },
};
export const TIPS_AFTER_SINGLES = 3;
export const BASE_AFTER_S = 120; // seconds of match time before the base hint
const MAX_GAP_MS = 250; // a longer gap between frames (hidden tab, idle page) counts as this much shown time
export const HILL_GRADE = 0.15; // a grade (rise per metre along the heading) this steep or more counts as a hill
const HILL_SPEED = 0.5; // m/s; a tank this fast or faster is driving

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

/** Whether `side` has a live salvage tank (nothing allocated). */
export function haveSalvage(units, side) {
  for (const u of units) if (u.side === side && u.kind === 'salvage' && u.hp > 0) return true;
  return false;
}

/** Whether a live tank of the other side than `side` is within `view` {x, z, radius} (nothing allocated). */
export function enemyInView(units, side, view) {
  for (const u of units) {
    if (u.side !== side && u.hp > 0 && Math.hypot(u.x - view.x, u.z - view.z) <= view.radius) return true;
  }
  return false;
}

export function createHints({ seen = [], enabled = () => true, onSeen = () => {}, onChange = () => {} } = {}) {
  const done = new Set(seen.filter((id) => HINTS[id]));
  const shown = {}; // id -> ms shown this match
  let running = false, current = null, last = null;
  let selected = 0, enemy = false, wrecks = false, salvager = false, matchTime = 0;
  let singles = 0, refused = false, noSight = false, uphill = false;

  const eligible = (id) => {
    switch (id) {
      case 'noRoute': return refused;
      case 'select': return selected === 0;
      case 'move': return selected > 0;
      case 'attack': return enemy && selected > 0;
      case 'sight': return noSight;
      case 'hills': return uphill;
      case 'base': return matchTime >= BASE_AFTER_S;
      case 'salvage': return wrecks && !salvager;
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
    if (running && enabled()) {
      for (const id of HINT_ORDER) if (!done.has(id) && eligible(id)) { next = id; break; }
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
      running = true; last = null; selected = 0; enemy = false; wrecks = false; salvager = false; matchTime = 0; singles = 0; refused = false; noSight = false; uphill = false;
      for (const id of HINT_ORDER) shown[id] = 0;
      evaluate();
    },
    stop() { running = false; last = null; evaluate(); },
    event(name) {
      if (!running) return;
      if (name === 'select') { singles++; selected = Math.max(selected, 1); markSeen('select'); }
      else if (name === 'selectMany') { selected = Math.max(selected, 2); markSeen('select'); }
      else if (name === 'move') markSeen('move');
      else if (name === 'attack') { markSeen('attack'); markSeen('move'); }
      else if (name === 'refused') refused = !done.has('noRoute');
      else if (name === 'noSight') noSight = true;
      else if (name === 'uphill') uphill = true;
      evaluate();
    },
    frame(now, selectedCount, enemyVisible, wrecksLying, haveSalvageTank, time) {
      if (!running) return null;
      const dt = last === null ? 0 : Math.min(now - last, MAX_GAP_MS);
      last = now;
      selected = selectedCount;
      wrecks = wrecksLying; salvager = haveSalvageTank; matchTime = time;
      if (salvager) markSeen('salvage'); // it knows
      if (enemyVisible) enemy = true; // once seen, kept for the match
      if (selected > 0) markSeen('select');
      if (current && enabled() && (shown[current] += dt) >= HINTS[current].ms) {
        markSeen(current);
        if (current === 'noRoute') refused = false;
      }
      return evaluate();
    },
    /** The `hints` setting changed: show or put away at once. */
    refresh() { return evaluate(); },
    /** "Show hints again": every hint comes back. */
    reset() {
      done.clear();
      for (const id of HINT_ORDER) shown[id] = 0;
      onSeen([]);
      evaluate();
    },
    remaining() { return HINT_ORDER.length - done.size; },
    seenIds() { return [...done]; },
  };
  for (const id of HINT_ORDER) shown[id] = 0;
  return api;
}
