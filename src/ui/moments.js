// The match's moments (task 08, #492), pure so the rules of which line shows when have Node tests
// (tests/moments.test.js); the DOM is src/ui/match_hud.js, the look the family of messages (ui/messages.js, design J08aq).
// One line at a time under the clock, LINE_S seconds of match time. LINE_ORDER is the order: a higher line takes the place at once, an equal one too
// (the newest), a lower one waits, LINE_S at most, and then goes unseen. The same line again starts its time again. `seq` counts what is shown or
// started again.
//   - The opening: while the match clock is under OPENING_S seconds and there is no result, a banner names the two players ("Marten vs Kestrel_77", #186: never a
//     side's colour or place) over the goal. Driven by match time, not by events: a reconnect in the middle of a match comes in with a later time and does not
//     see it; a rematch (the clock back at 0) opens again.
//   - One minute left ('lastMinute'), when the clock passes it (LATE_S at most after it). The first frame of a match, after a reconnect, a new match (the clock went back) or a side
//     switch (the sandbox) only takes note of where things stand, so nothing is announced that happened before. The result clears the line. The sounds for
//     these turns are task 05's cues (src/audio/cues.js), fired from the events and the clock.
//   - An attack outside the view (#280, J08f): update's `attacks` (ownAttacks of this frame's events, already without the hits that are in view) raises
//     'hqHit' / 'buildingHit' with `target` {x, z}: that of the line that shows (a tap glides the camera there). `fired` is true in the frame an attack is
//     raised, also when its line has to wait (the page then sounds and buzzes: a warning is not held up), at most once per ALERT_GAP seconds of match time
//     PER BUILDING. Without `attacks` the old rule (hqHit, buildingHit: one line per HQ_ALERT_GAP, not a tap) holds.
//   - News (workshopNews of this frame's events): your HQ extension finished (issue #295), your units with a new rank (issue #169). Units that rank up
//     while such a line shows or waits become one line: "3 units reached a new rank".
//   - The final phase (issue #356; J08w, J08x; src/sim/final_phase.js): `final` is true for BANNER_S seconds from its start (its banner, finalTexts), and
//     update's `lead` (the side of this frame's 'lead' event, else null) raises 'leadYou' / 'leadEnemy' for LEAD_SHOWN_S, with `led` true for that frame (the page
//     then sounds and buzzes). They share the one slot:
//       the banner  the line that shows goes and nothing comes over it: a hit on a building raises its alert with the first hit after it, news waits for its
//                   end (and LINE_S more at most), "One minute left" does not come;
//       a lead      waits for the line that shows, also for a lower one; the newest counts; it is dropped when it is older than LEAD_GAP or no longer true as its turn
//                   comes. An attack and "One minute left" take its place at once, the other news waits for it.
//   - endStats: the end card's table rows from the match statistics (src/sim/stats.js): tanks
//     destroyed, tanks bought, hit rate; over them the damage, the two numbers of the bar (`score`).
// TEXTS holds every string, from wiki Art-Brand's string table where it has them; the
// rest is plain. The factions are paused (task 16): a side is its colour (src/ui/sides.js) and
// its base.
// The computer opponent is never named.

import { RULES } from '../sim/rules.js';
import { STRUCTURE_ID } from '../sim/structures.js';
import { structureName, unitName } from './names.js';
import { shownNumber } from '../sim/unit_numbers.js';
import { BANNER_S, LEAD_GAP, finalStart, leaderOf } from '../sim/final_phase.js';

export const OPENING_S = 3; // seconds of match time the opening banner shows
export const LINE_S = 4; // seconds of match time a line shows, and waits at most
export const LEAD_SHOWN_S = 2.5; // how long a change of lead shows (style.css --dur-lead)
export const HQ_ALERT_GAP = 10; // seconds of match time between two 'your base is under attack' lines
export const ALERT_GAP = 10; // #280: seconds of match time between two alerts for the same building
/** The order of the lines, the highest first (J08aq, rule 1; a lead takes no place from a line that shows, see above). */
export const LINE_ORDER = ['hqHit', 'buildingHit', 'lastMinute', 'leadYou', 'leadEnemy', 'extWheeledReady', 'extTrackedReady', 'rankUp'];
const EQUAL = { extTrackedReady: 'extWheeledReady', leadEnemy: 'leadYou' }; // the two extensions, the two leads
const levelOf = (line) => LINE_ORDER.indexOf(EQUAL[line] ?? line);
const LEAD = levelOf('leadYou');
const LAST_MINUTE = 60; // seconds left
export const LATE_S = 2; // seconds after 1:00 left the line may still come: a page that comes back later in the last minute says nothing (also cues.js)
const NEW_MATCH_BACK = 1; // seconds the clock must go back to count as a new match (not interpolation jitter)

export const TEXTS = {
  get goal() { return `Destroy their HQ. After ${matchLength()}, most damage wins.`; },
  lines: {
    lastMinute: 'One minute left',
    hqHit: 'Your HQ is under attack',
    buildingHit: 'Your {name} is under attack', // {name}: the building's name (names.js structureName)
    extWheeledReady: 'Wheeled extension ready', // issue #295
    extTrackedReady: 'Tracked extension ready',
    leadYou: 'You take the lead', // issue #356
    leadEnemy: '{name} takes the lead', // {name}: the other player's
    rankUp: '{name}', // issue #169: one of your units ranked up ('rank' event): "Jackal #14 reached rank 2" (rankName)
    ranksUp: '{name} units reached a new rank', // {name}: how many (#492)
  },
  stats: { you: 'You', enemy: 'Enemy', damage: 'Damage done', destroyed: 'Tanks destroyed', bought: 'Tanks bought', hitRate: 'Hit rate' },
};

const TIMES = { 2: 'Double', 3: 'Triple' };
const clockWords = (s) => (s % 60 === 0 ? `${s / 60} minute${s === 60 ? '' : 's'}` : s < 60 ? `${s} second${s === 1 ? '' : 's'}` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

const whole = (seconds) => Math.max(1, Math.round(seconds)); // never "0 minutes"

/** "10 minutes" (RULES.matchTime, which /admin can change; "7:30" when it is no whole number of them). */
export const matchLength = () => clockWords(whole(RULES.matchTime));

/** The banner of the final phase, by its values (RULES.finalPhase): {title: 'Last 3 minutes', sub: 'Double money, and the HQs take double damage.'}. */
export function finalTexts() {
  const { seconds, money, hq } = RULES.finalPhase, left = whole(Math.min(seconds, RULES.matchTime));
  const pay = money === 1 ? '' : `${TIMES[money] ?? `${money} times the`} money`;
  const hits = hq === 1 ? '' : `the HQs take ${TIMES[hq]?.toLowerCase() ?? `${hq} times the`} damage`;
  const sub = pay && hits ? `${pay}, and ${hits}.` : pay ? `${pay}.` : hits ? `${hits[0].toUpperCase()}${hits.slice(1)}.` : 'Most damage wins.';
  return { title: `Last ${left === 60 ? 'minute' : left === 1 ? 'second' : clockWords(left)}`, sub };
}

const isSide = (s) => s === 0 || s === 1;

/** The banner's two lines for `side`: {name: "<you> vs <enemy>", goal}, or null without a side. `you` / `enemy` are the names the dock shows (match_hud.js playerLabels). */
export function openingText(side, you = TEXTS.stats.you, enemy = TEXTS.stats.enemy) {
  if (!isSide(side)) return null;
  return { name: `${you} vs ${enemy}`, goal: TEXTS.goal };
}

/** The words of the line in `state` (createMoments), '' without one. `enemy`: the other player's name, for a change of lead. */
export function lineText({ line, name, count }, enemy = TEXTS.stats.enemy) {
  if (!line) return '';
  if (line === 'leadEnemy') name = enemy;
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

/** The side of the last 'lead' event in `events` (src/sim/final_phase.js), or null. Allocates nothing. */
export function leadIn(events) {
  for (let i = events.length - 1; i >= 0; i--) if (events[i].type === 'lead') return events[i].side;
  return null;
}

/** True when `events` hold a hit that damaged an HQ of `side` (damage 0 is a shell on the ruin). Allocates nothing. */
export function ownHqHit(events, side) {
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'hit' && e.kind === 'hq' && e.side === side && e.damage > 0) return true;
  }
  return false;
}

/** The moments model: update(t, side, result, ...) once per frame -> {banner, final, line, name, count, seq, target, fired, led} (the same object). */
export function createMoments() {
  const out = { banner: false, final: false, line: null, name: null, count: 0, seq: 0, target: null, fired: false, led: false };
  const lastAlert = new Map(); // building id -> match time of its last alert
  let shown = null; // {line, name, ids, target, until}
  const waiting = new Map(); // line -> the same, until: when it goes unseen
  let primed = false, prevT = 0, prevSide = null, prevLeft = 0, lastHq = -Infinity, lastBuilding = -Infinity;
  let finalAt = -Infinity, leader = null, leadAt = 0; // the phase's banner; a lead that waits

  function put(m) {
    shown = m;
    out.line = m?.line ?? null; out.name = m?.name ?? null; out.count = m?.ids?.size ?? 0; out.target = m?.target ?? null;
    if (m) out.seq++;
  }
  function clear() { put(null); waiting.clear(); lastHq = lastBuilding = finalAt = -Infinity; leader = null; lastAlert.clear(); }
  /** A line that is news now: in the place of the line that shows when it is not lower, else it waits; without one the frame's highest comes (next). `from`: when its wait starts. */
  function raise(time, line, name = null, target = null, ids = null, from = time) {
    const m = { line, name, target, until: from + LINE_S, ids };
    if (ids) { // ranks: with those that show or wait
      const before = shown?.line === line ? shown : waiting.get(line);
      if (before) for (const id of before.ids) ids.add(id);
      waiting.delete(line);
    }
    if (!shown || levelOf(line) > levelOf(shown.line)) { waiting.set(line, m); return; }
    if (shown.until === m.until && levelOf(line) < levelOf(shown.line)) waiting.set(shown.line, shown); // both in this frame: it was never seen, so it waits
    put(m);
  }
  /** What has had its time goes. Returns when the place came free: a line that waited until then has not waited too long because this frame is a little later. */
  function expire(time) {
    const until = shown?.until;
    if (!shown || time < until) return time;
    put(null);
    return time - until < LATE_S ? until : time;
  }
  /** The highest that waits comes when the place is free, for its whole time; a lead before all but an attack and the last minute. */
  function next(time, free, side, score) {
    if (leader !== null && (time - leadAt > LEAD_GAP || (!shown && score && leaderOf(score) !== leader))) leader = null; // too old, or no longer true when its turn comes
    let best = null;
    for (const m of waiting.values()) if (free > m.until) waiting.delete(m.line); else if (!best || levelOf(m.line) < levelOf(best.line)) best = m;
    if (shown) return;
    if (leader !== null && (!best || levelOf(best.line) > LEAD)) {
      put({ line: leader === side ? 'leadYou' : 'leadEnemy', name: null, target: null, ids: null, until: time + LEAD_SHOWN_S });
      out.led = true; leader = null;
    } else if (best) {
      waiting.delete(best.line);
      best.until = time + LINE_S;
      put(best);
    }
  }
  function told(time, news, from = time) {
    if (news?.name) raise(time, 'rankUp', news.name, null, new Set(news.ids), from);
    if (news?.ready) raise(time, news.ready, null, null, null, from);
  }

  return {
    /** The last state. */
    get state() { return out; },
    /** `t` match time in seconds, `side` 0 | 1 | null, `result` null | {winner, reason}, `hqHit` your HQ was hit this frame, `buildingHit` the name of your placed building hit this frame (or null), `news` workshopNews or null, `attacks` ownAttacks or null, `lead` the side that took the lead this frame (or null), `score` [side 0, side 1] as shown (null: not known). */
    update(t, side, result, hqHit = false, buildingHit = null, news = null, attacks = null, lead = null, score = null) {
      out.fired = out.led = false;
      const time = Number.isFinite(t) ? t : 0;
      const left = RULES.matchTime - time, on = !result && isSide(side);
      out.banner = on && time < OPENING_S;
      if (!on) {
        if (primed || shown) clear();
        primed = out.final = false;
      } else {
        const fresh = !primed || time < prevT - NEW_MATCH_BACK || side !== prevSide;
        if (fresh) { clear(); primed = true; }
        const free = expire(time), from = Math.max(OPENING_S, finalStart()); // a phase as long as the match: after the opening
        if (!fresh && prevT < from && time >= from) {
          finalAt = from; put(null);
          for (const m of waiting.values()) if (levelOf(m.line) > LEAD) m.until = from + BANNER_S + LINE_S; // the banner does not count for the wait
        }
        out.final = time < finalAt + BANNER_S;
        if (isSide(lead)) { leader = lead; leadAt = time; }
        if (out.final) { // nothing comes over the banner
          if (!fresh) told(time, news, finalAt + BANNER_S);
        } else {
          if (!fresh) told(time, news);
          if (!fresh && prevLeft > LAST_MINUTE && left <= LAST_MINUTE && left > LAST_MINUTE - LATE_S) raise(time, 'lastMinute');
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
          next(time, free, side, score);
        }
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
 * null without stats. `score` ([side 0, side 1], result.js scoreOf): the first row, the same two numbers as in the bar.
 */
export function endStats(stats, side, score = null) {
  if (!Array.isArray(stats) || !stats[0] || !stats[1]) return null;
  const me = side === 1 ? 1 : 0;
  const you = stats[me], enemy = stats[1 - me];
  const L = TEXTS.stats;
  const [rateYou, rateEnemy] = pair(pct(you), pct(enemy), Math.round, roundTenth, '%');
  const rows = [
    ...(score ? [{ label: L.damage, you: String(score[me]), enemy: String(score[1 - me]) }] : []),
    { label: L.destroyed, you: String(you.destroyed), enemy: String(enemy.destroyed) },
    ...(Number.isFinite(you.bought) ? [{ label: L.bought, you: String(you.bought), enemy: String(enemy.bought ?? 0) }] : []), // task 17; not from an older server
    { label: L.hitRate, you: rateYou, enemy: rateEnemy },
  ];
  return rows;
}
