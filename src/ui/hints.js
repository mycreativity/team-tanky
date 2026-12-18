// First-match hints: which one short line to show, from what the player has done. Pure (Node tests);
// src/ui/hints_view.js writes it into the page. One hint at a time, each shown until the thing is done
// or its time (shown time only) is up, then remembered as seen on this device (onSeen gets the list to
// store). A new match starts the per-match counters afresh; the seen list stays.
// The opening (issue #236) comes first. Each step is a state of the match, not of the hint: it shows while that thing is not done, and goes the moment it is,
// so a player who jumps ahead, or knows it from another match (the seen list), never sees it. They need `game` (the last argument of frame):
//   hq        "Place your HQ: it is free"          until an HQ is ordered, rising or standing
//   workshop  "Tap your Mule, then the Workshop"   while a Mule is not selected, from the HQ's order until a Workshop (or a Tank Works) is ordered
//   pick      "Pick the Workshop"                  the same while a Mule is selected
//   buy       "Tap your Workshop to buy a Hare"    once a Workshop stands, until a unit is bought
//   mule      "Tap your HQ to buy a second Mule"   once a unit is bought, until there are two Mules
//   plant     "Build a Plant for more power"       when the power of the HQ's network is used up, until a Plant is ordered
//   scorpion  a Scorpion on its own never fires (it sees 30 m, hits nothing nearer than 40 m): shows while one stands without another unit
//   works     "Upgrade the Tank Works for the Rhino" while an own finished Tank Works at level 1 is selected, until one is upgraded or upgrading (#249)
//   noRoute  "No route there"    the first time a red ring appears (event 'refused'); over any other hint
//   select   until a tank is selected
//   move     while something is selected, until a move order (an attack order ends it too)
//   attack   once an enemy has come into view, while something is selected, until an attack order
//   sight    "You can only hit what you can see", once a tank of yours holds fire on a target it
//            cannot see (event 'noSight', from groundEvent; line of sight, polish task 18)
//   hills    "Hills slow you down", once a tank of yours drives up a grade of HILL_GRADE or more
//            (event 'uphill', from groundEvent)
//   base     "Destroy the enemy HQ, Workshop and Tank Works to win", once BASE_AFTER_S seconds of the match have passed
//   salvage  "Wrecks are money: tap a Mule, then Automatic ...", while a wreck lies on the map and no Mule is on Automatic
//   tips     after the third single selection of the match
// Order of the list is the order of priority. `enabled()` is the `hints` setting; `start()` /
// `stop()` bracket a match this player plays (a visitor who only watches never starts it).
// Events: 'select' (one tank selected), 'selectMany' ([Box], a double tap), 'move', 'attack', 'refused',
// 'noSight', 'uphill'.
// frame(now ms, selected count, enemy in view, wrecks lying, a Mule is automatic, match time s, game (mule_ui.js createOpening; the opening steps)) once per drawn frame
// allocates nothing and returns the id shown (or null); onChange(id) fires only when it changes.

import { gradeAt } from '../sim/drive.js';
import { UNIT_NAMES as U } from './names.js';
import { RULES } from '../sim/rules.js';
export const HINT_ORDER = ['noRoute', 'hq', 'workshop', 'pick', 'buy', 'mule', 'plant', 'scorpion', 'works', 'select', 'move', 'attack', 'sight', 'hills', 'base', 'salvage', 'tips'];
export const HINTS = {
  noRoute: { text: 'No route there', ms: 4000 },
  hq: { text: 'Place your HQ: tap the HQ tile, it is free', ms: 60000 },
  workshop: { text: `Tap your ${U.salvage}, then the Workshop`, ms: 60000 },
  pick: { text: 'Pick the Workshop, then tap where it goes', ms: 60000 },
  buy: { text: `Tap your Workshop to buy a ${U.buggy}`, ms: 60000 },
  mule: { text: `Tap your HQ to buy a second ${U.salvage}`, ms: 45000 },
  plant: { text: 'Power is used up: build a Plant with a Mule', ms: 60000 },
  scorpion: { text: `A ${U.artillery} alone never fires: it sees ${RULES.vision.artillery} m, hits nothing nearer than ${RULES.artillery.minRange} m`, ms: 12000 },
  works: { text: `Upgrade the Tank Works to build the ${U.breaker}`, ms: 10000 }, // issue #249
  select: { text: 'Tap one of your tanks to select it', ms: 30000 },
  move: { text: 'Tap the ground to send it there', ms: 20000 },
  attack: { text: 'Tap an enemy to attack it', ms: 20000 },
  sight: { text: 'You can only hit what you can see', ms: 6000 },
  hills: { text: 'Hills slow you down', ms: 5000 },
  base: { text: 'Destroy the enemy HQ, Workshop and Tank Works to win', ms: 8000 },
  salvage: { text: `Wrecks are money: tap a ${U.salvage}, then Automatic`, ms: 8000 },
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

/** Whether a live Mule of `side` is on Automatic (nothing allocated): the salvage hint is for a player who has not turned it on. */
export function anyAuto(units, side) {
  for (const u of units) if (u.side === side && u.kind === 'salvage' && u.hp > 0 && u.auto) return true;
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
  let selected = 0, enemy = false, wrecks = false, salvager = false, matchTime = 0, game = null;
  let singles = 0, refused = false, noSight = false, uphill = false;

  const eligible = (id) => {
    const selFighters = game ? game.selectedFighters : selected; // a Mule is no tank: tapping it is not the select, move or attack of the first match
    switch (id) {
      case 'noRoute': return refused;
      case 'hq': return !!game && !game.hq;
      case 'workshop': return !!game && game.hq && !game.workshop && !game.muleSelected;
      case 'pick': return !!game && game.hq && !game.workshop && game.muleSelected;
      case 'buy': return !!game && game.workshopDone && !game.bought;
      case 'mule': return !!game && game.hqDone && game.bought && game.mules < 2;
      case 'plant': return !!game && game.powerFull && !game.plant;
      case 'scorpion': return !!game && game.lonelyScorpion;
      case 'works': return !!game && game.worksSelected && !game.worksUp;
      case 'select': return selected === 0 && (!game || game.fighters > 0);
      case 'move': return selFighters > 0;
      case 'attack': return enemy && selFighters > 0;
      case 'sight': return noSight;
      case 'hills': return uphill;
      case 'base': return matchTime >= BASE_AFTER_S;
      case 'salvage': return wrecks && !salvager && (!game || game.mules > 0);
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
      running = true; last = null; selected = 0; enemy = false; wrecks = false; salvager = false; matchTime = 0; game = null; singles = 0; refused = false; noSight = false; uphill = false;
      for (const id of HINT_ORDER) shown[id] = 0;
      evaluate();
    },
    stop() { running = false; last = null; evaluate(); },
    event(name) {
      if (!running) return;
      if (name === 'select') { singles++; selected = Math.max(selected, 1); if (!game) markSeen('select'); }
      else if (name === 'selectMany') { selected = Math.max(selected, 2); if (!game) markSeen('select'); }
      else if (name === 'move') { if (!game || game.selectedFighters > 0) markSeen('move'); }
      else if (name === 'attack') { markSeen('attack'); markSeen('move'); }
      else if (name === 'refused') refused = !done.has('noRoute');
      else if (name === 'noSight') noSight = true;
      else if (name === 'uphill') uphill = true;
      evaluate();
    },
    frame(now, selectedCount, enemyVisible, wrecksLying, haveSalvageTank, time, state = null) {
      if (!running) return null;
      const dt = last === null ? 0 : Math.min(now - last, MAX_GAP_MS);
      last = now;
      selected = selectedCount;
      wrecks = wrecksLying; salvager = haveSalvageTank; matchTime = time; game = state;
      if (game) { // the opening's steps are done by the state of the match, whoever did them and whenever
        if (game.hq) markSeen('hq');
        if (game.workshop) { markSeen('workshop'); markSeen('pick'); }
        if (game.bought) markSeen('buy');
        if (game.mules >= 2) markSeen('mule');
        if (game.plant) markSeen('plant');
        if (game.worksUp) markSeen('works'); // issue #249: done once a Tank Works is upgraded or upgrading
      }
      if (salvager) markSeen('salvage'); // it knows
      if (enemyVisible) enemy = true; // once seen, kept for the match
      if (game ? game.selectedFighters > 0 : selected > 0) markSeen('select');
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
