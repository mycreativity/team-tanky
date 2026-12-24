// The match's moments (task 08, #492), pure so the rules of which line shows when have Node tests
// (tests/moments.test.js); the DOM is src/ui/match_hud.js, the look the family of messages (ui/messages.js, design J08aq).
// One line at a time under the clock, LINE_S seconds of match time. LINE_ORDER is the order: a higher line takes the place at once, an equal one too
// (the newest), a lower one waits, LINE_S at most, and then goes unseen. The same line again starts its time again. `seq` counts what is shown or
// started again.
//   - The opening ("Destroy the enemy HQ"): while the match clock is under LINE_S and nothing else shows. Driven by match time, not by events: a reconnect
//     in the middle of a match comes in with a later time and does not see it; a rematch (the clock back at 0) opens again.
//   - One minute left ('lastMinute'), when the clock passes it. The first frame of a match, after a reconnect, a new match (the clock went back) or a side
//     switch (the sandbox) only takes note of where things stand, so nothing is announced that happened before. The result clears the line. The sounds for
//     these turns are task 05's cues (src/audio/cues.js), fired from the events and the clock.
//   - An attack outside the view (#280, J08f): update's `attacks` (ownAttacks of this frame's events, already without the hits that are in view) raises
//     'hqHit' / 'buildingHit' with `target` {x, z}: that of the line that shows (a tap glides the camera there). `fired` is true in the frame an attack is
//     raised, also when its line has to wait (the page then sounds and buzzes: a warning is not held up), at most once per ALERT_GAP seconds of match time
//     PER BUILDING. Without `attacks` the old rule (hqHit, buildingHit: one line per HQ_ALERT_GAP, not a tap) holds.
//   - News (workshopNews of this frame's events): your HQ extension finished (issue #295), your units with a new rank (issue #169). Units that rank up
//     while such a line shows or waits become one line: "3 units reached a new rank".
//   - endStats: the end card's table rows from the match statistics (src/sim/stats.js): tanks
//     destroyed, tanks bought, hit rate.
// TEXTS holds every string, from wiki Art-Brand's string table where it has them; the
// rest is plain. The factions are paused (task 16): a side is its colour (src/ui/sides.js) and
// its base.
// The computer opponent is never named.

import { RULES } from '../sim/rules.js';
import { STRUCTURE_ID } from '../sim/structures.js';
import { structureName, unitName } from './names.js';
import { shownNumber } from '../sim/unit_numbers.js';

export const LINE_S = 4; // seconds of match time a line shows, and waits at most
export const HQ_ALERT_GAP = 10; // seconds of match time between two 'your base is under attack' lines
export const ALERT_GAP = 10; // #280: seconds of match time between two alerts for the same building
/** The order of the lines, the highest first (J08aq, rule 1). */
export const LINE_ORDER = ['hqHit', 'buildingHit', 'lastMinute', 'extWheeledReady', 'extTrackedReady', 'rankUp', 'opening'];
const levelOf = (line) => (line === 'extTrackedReady' ? LINE_ORDER.indexOf('extWheeledReady') : LINE_ORDER.indexOf(line)); // the two extensions are equal
const LAST_MINUTE = 60; // seconds left
const NEW_MATCH_BACK = 1; // seconds the clock must go back to count as a new match (not interpolation jitter)

export const TEXTS = {
  lines: {
    opening: 'Destroy the enemy HQ',
    lastMinute: 'One minute left',
    hqHit: 'Your HQ is under attack',
    buildingHit: 'Your {name} is under attack', // {name}: the building's name (names.js structureName)
    extWheeledReady: 'Wheeled extension ready', // issue #295
    extTrackedReady: 'Tracked extension ready',
    rankUp: '{name}', // issue #169: one of your units ranked up ('rank' event): "Jackal #14 reached rank 2" (rankName)
    ranksUp: '{name} units reached a new rank', // {name}: how many (#492)
  },
  stats: { you: 'You', enemy: 'Enemy', destroyed: 'Tanks destroyed', bought: 'Tanks bought', hitRate: 'Hit rate' },
};

const isSide = (s) => s === 0 || s === 1;

/** The words of the line in `state` (createMoments), '' without one. */
export function lineText({ line, name, count }) {
  if (!line) return '';
  return line === 'rankUp' && count > 1 ? TEXTS.lines.ranksUp.replace('{name}', count) : TEXTS.lines[line].replace('{name}', name ?? '');
}

/** The name of a placed building of `side` (in `structures`, {id, side, kind}) that `events` hold a damaging hit on, or null. */
export function ownBuildingHit(events, side, structures) {
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type !== 'hit' || !(e.damage > 0) || !(e.id >= STRUCTURE_ID) || e.kind === 'hq') continue; // the HQ has its own line (ownHqHit)
    for (const s of structures) if (s.id === e.id && s.side === side) return structureName(s.kind);
  }
  return null;
}

const _attacks = [];
/**
 * The damaging hits of `events` on a placed building (the HQ too) of `side`, one entry per building, into a reused array:
 * [{id, hq, name, x, z}] (name null for the HQ: its line has no name). `inView(x, z)` true drops the hit (the player sees it).
 */
export function ownAttacks(events, side, structures, inView = null) {
  _attacks.length = 0;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type !== 'hit' || !(e.damage > 0) || !(e.id >= STRUCTURE_ID) || e.side !== side) continue;
    if (inView && inView(e.x, e.z)) continue;
    let dup = false;
    for (let j = 0; j < _attacks.length; j++) if (_attacks[j].id === e.id) { dup = true; break; }
    if (dup) continue;
    let kind = e.kind;
    if (!kind) for (const s of structures) if (s.id === e.id) { kind = s.kind; break; }
    if (!kind) continue;
    _attacks.push({ id: e.id, hq: kind === 'hq', name: kind === 'hq' ? null : structureName(kind), x: e.x, z: e.z });
  }
  return _attacks;
}

/** The rank-up line's {name} for a 'rank' event (issue #169): "Jackal #14 reached rank 2" (no number: "Jackal reached rank 2"). */
export function rankName(e) {
  const n = shownNumber(e.serial);
  return `${unitName(e.kind)}${n ? ` #${n}` : ''} reached rank ${e.rank}`;
}

const READY = { extWheeled: 'extWheeledReady', extTracked: 'extTrackedReady' };

/** The news of `side` in `events`, or null: {ready: 'extWheeledReady' | 'extTrackedReady' | null, name: the last rank-up's words (rankName) | null, ids: the units that ranked up}. */
export function workshopNews(events, side) {
  let news = null;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.side !== side) continue;
    if (e.type === 'finished' && READY[e.kind]) (news ??= { ready: null, name: null, ids: [] }).ready = READY[e.kind];
    if (e.type === 'rank') { news ??= { ready: null, name: null, ids: [] }; news.name = rankName(e); news.ids.push(e.id ?? `${e.kind}${e.serial}`); }
  }
  return news;
}

/** True when `events` hold a hit that damaged an HQ of `side` (damage 0 is a shell on the ruin). Allocates nothing. */
export function ownHqHit(events, side) {
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'hit' && e.kind === 'hq' && e.side === side && e.damage > 0) return true;
  }
  return false;
}

/** The moments model: update(t, side, result, ...) once per frame -> {line, name, count, seq, target, fired} (the same object). */
export function createMoments() {
  const out = { line: null, name: null, count: 0, seq: 0, target: null, fired: false };
  const lastAlert = new Map(); // building id -> match time of its last alert
  let shown = null; // {line, name, ids, target, until}
  const waiting = new Map(); // line -> the same, until: when it goes unseen
  let primed = false, prevT = 0, prevSide = null, prevLeft = 0, lastHq = -Infinity, lastBuilding = -Infinity;

  function put(m) {
    shown = m;
    out.line = m?.line ?? null; out.name = m?.name ?? null; out.count = m?.ids?.size ?? 0; out.target = m?.target ?? null;
    if (m) out.seq++;
  }
  function clear() { put(null); waiting.clear(); lastHq = lastBuilding = -Infinity; lastAlert.clear(); }
  function raise(time, line, name = null, target = null, ids = null) {
    const m = { line, name, target, until: time + LINE_S, ids };
    if (ids) { // ranks: with those that show or wait
      const before = shown?.line === line ? shown : waiting.get(line);
      if (before) for (const id of before.ids) ids.add(id);
      waiting.delete(line);
    }
    if (shown && levelOf(line) > levelOf(shown.line)) { waiting.set(line, m); return; }
    if (shown && shown.until === m.until && levelOf(line) < levelOf(shown.line)) waiting.set(shown.line, shown); // both in this frame: it was never seen, so it waits
    put(m);
  }
  /** What has had its time goes; the highest that waits comes, for its whole time. */
  function next(time) {
    if (shown && time >= shown.until) put(null);
    if (!waiting.size) return;
    let best = null;
    for (const m of waiting.values()) if (time > m.until) waiting.delete(m.line); else if (!best || levelOf(m.line) < levelOf(best.line)) best = m;
    if (shown || !best) return;
    waiting.delete(best.line);
    best.until = time + LINE_S;
    put(best);
  }

  return {
    /** The last state. */
    get state() { return out; },
    /** `t` match time in seconds, `side` 0 | 1 | null, `result` null | {winner, reason}, `hqHit` your HQ was hit this frame, `buildingHit` the name of your placed building hit this frame (or null), `news` workshopNews or null, `attacks` ownAttacks or null. */
    update(t, side, result, hqHit = false, buildingHit = null, news = null, attacks = null) {
      out.fired = false;
      const time = Number.isFinite(t) ? t : 0;
      const left = RULES.matchTime - time, on = !result && isSide(side);
      if (!on) {
        if (primed || shown) clear();
        primed = false;
      } else {
        const fresh = !primed || time < prevT - NEW_MATCH_BACK || side !== prevSide;
        if (fresh) { clear(); primed = true; }
        next(time);
        if (news && !fresh) {
          if (news.name) raise(time, 'rankUp', news.name, null, new Set(news.ids));
          if (news.ready) raise(time, news.ready);
        }
        if (!fresh && prevLeft > LAST_MINUTE && left <= LAST_MINUTE) raise(time, 'lastMinute');
        if (attacks) {
          for (let i = 0; i < attacks.length; i++) {
            const a = attacks[i];
            if (time - (lastAlert.get(a.id) ?? -Infinity) < ALERT_GAP) continue;
            lastAlert.set(a.id, time);
            raise(time, a.hq ? 'hqHit' : 'buildingHit', a.name, { x: a.x, z: a.z });
            out.fired = true;
          }
        } else {
          if (buildingHit && time - lastBuilding >= HQ_ALERT_GAP) { raise(time, 'buildingHit', buildingHit); lastBuilding = time; }
          if (hqHit && time - lastHq >= HQ_ALERT_GAP) { raise(time, 'hqHit'); lastHq = time; }
        }
        if (!shown && time < LINE_S) { put({ line: 'opening', name: null, target: null, ids: null, until: LINE_S }); }
      }
      prevT = time; prevSide = side; prevLeft = left;
      return out;
    },
  };
}

const pct = (s) => (s.shots > 0 ? (100 * s.hits) / s.shots : null);

/**
 * `a` and `b` as a pair of strings: by `whole` (a rounding or floor to a whole number) and, when
 * those are equal, by `tenth` (the same rounding at one decimal), if that tells them apart. A
 * margin under one unit then does not read as a tie (the reason text names the winner).
 */
function pair(a, b, whole, tenth, unit = '') {
  if (a === null || b === null) return [a === null ? '–' : `${whole(a)}${unit}`, b === null ? '–' : `${whole(b)}${unit}`];
  if (whole(a) === whole(b)) {
    const ta = tenth(a).toFixed(1), tb = tenth(b).toFixed(1);
    if (ta !== tb) return [`${ta}${unit}`, `${tb}${unit}`];
  }
  return [`${whole(a)}${unit}`, `${whole(b)}${unit}`];
}
const roundTenth = (x) => Math.round(x * 10) / 10; // the decimal of Math.round

/**
 * The end card's rows [{label, you, enemy}] from `stats` ([side 0, side 1]) seen by `side`;
 * null without stats.
 */
export function endStats(stats, side) {
  if (!Array.isArray(stats) || !stats[0] || !stats[1]) return null;
  const me = side === 1 ? 1 : 0;
  const you = stats[me], enemy = stats[1 - me];
  const L = TEXTS.stats;
  const [rateYou, rateEnemy] = pair(pct(you), pct(enemy), Math.round, roundTenth, '%');
  const rows = [
    { label: L.destroyed, you: String(you.destroyed), enemy: String(enemy.destroyed) },
    ...(Number.isFinite(you.bought) ? [{ label: L.bought, you: String(you.bought), enemy: String(enemy.bought ?? 0) }] : []), // task 17; not from an older server
    { label: L.hitRate, you: rateYou, enemy: rateEnemy },
  ];
  return rows;
}
