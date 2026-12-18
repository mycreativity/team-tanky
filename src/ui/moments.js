// The match's moments (task 08), pure so the rules of which text shows when have Node tests
// (tests/moments.test.js); the DOM is src/ui/match_hud.js.
//   - The opening: while the match clock is under OPENING_S seconds and there is no result, a
//     banner names the two players ("Marten vs Kestrel_77", #186: never a side's colour or place) over the goal.
//     Driven by match time, not by events: a reconnect in the middle of a match comes in with
//     a later time and sees no banner; a rematch (the clock back at 0, also while the server
//     holds the new match for pages moving to another island) opens again; the sandbox, the
//     online match and the computer opponent's match all take the same path.
//   - Turns of the match: one line under the clock when the clock passes one minute left
//     ('lastMinute'). One slot: a newer line replaces the older; `seq` counts the lines so the
//     view restarts its fade. The first frame of a match, after a reconnect, a new match (the
//     clock went back) or a side switch (the sandbox) only takes note of where things stand, so
//     nothing is announced that happened before. The result clears the line. The sounds for
//     these turns are task 05's cues (src/audio/cues.js), fired from the events and the clock.
//   - Your base under attack: update's `hqHit` (ownHqHit of this frame's events) raises the line
//     'hqHit', at most once every HQ_ALERT_GAP seconds of match time (a new match starts afresh).
//   - An attack outside the view (#280, J08f): update's `attacks` (ownAttacks of this frame's events, already without the hits that are
//     in view) raises 'hqHit' / 'buildingHit' with `target` {x, z} (a tap glides the camera there) and `fired` true for that frame (the
//     page then sounds and buzzes), at most once per ALERT_GAP seconds of match time PER BUILDING. A building hit for a minute gives
//     at most six alerts. Without `attacks` the old rule (hqHit, buildingHit: one line per HQ_ALERT_GAP) holds.
//   - Workshop news (story 06): update's `news` (workshopNews of this frame's events: 'workshopReady' when your Workshop finished,
//     'workshopUpgraded' when its upgrade finished; story 11: 'hqLostFoe' / 'hqLostOwn' when an HQ fell and the match goes on,
//     a Workshop or Tank Works still standing, over an attack line of the same frame; the step that ends the match has a result, which clears
//     the line) raises that line, unless an attack line came in the same frame. The cue is cues.js's ('button').
//   - endStats: the end card's table rows from the match statistics (src/sim/stats.js): tanks
//     destroyed, tanks bought, hit rate, salvage earned.
// TEXTS holds every string, from wiki Art-Brand's string table where it has them; the
// rest is plain. The factions are paused (task 16): a side is its colour (src/ui/sides.js) and
// its base.
// The computer opponent is never named.

import { formatMoney } from './money_format.js';
import { RULES } from '../sim/rules.js';
import { STRUCTURE_ID } from '../sim/structures.js';
import { structureName, unitName } from './names.js';
import { shownNumber } from '../sim/unit_numbers.js';

export const OPENING_S = 3; // seconds of match time the opening banner shows
export const HQ_ALERT_GAP = 10; // seconds of match time between two 'your base is under attack' lines
export const ALERT_GAP = 10; // #280: seconds of match time between two alerts for the same building
export const ALERT_SHOWN_S = 4; // how long the alert shows (style.css --dur-line)
const LAST_MINUTE = 60; // seconds left
const NEW_MATCH_BACK = 1; // seconds the clock must go back to count as a new match (not interpolation jitter)

export const TEXTS = {
  goal: 'Destroy the enemy HQ, Workshop and Tank Works.',
  lines: {
    lastMinute: 'One minute left',
    hqHit: 'Your HQ is under attack',
    buildingHit: 'Your {name} is under attack', // {name}: the building's name (names.js structureName)
    workshopReady: 'Workshop ready',
    tankWorksReady: 'Tank Works ready',
    repairBayReady: 'Repair bay ready: send hurt units to it', // issue #242
    muleUpgraded: 'Mule upgraded: it can build turrets', // issue #242 ('muleUpgraded')
    jobBlocked: '{name} not built, money back', // issue #233: a Mule found the place blocked ('jobEnded')
    jobMoney: 'Mule waits for money: {name}', // and one that cannot pay its building yet ('jobWaits')
    jobPower: 'Mule waits for power: {name}', // issue #234: a Plant that gives it is still rising ('jobWaits')
    jobNoPower: 'No power for it, money back: {name}', // and one no Plant gives it ('jobEnded')
    cableCut: 'Your cable was cut: tap it to mend',
    workshopUpgraded: 'Workshop upgraded: Scorpion and Mantis ready',
    tankWorksUpgraded: 'Tank Works upgraded: Rhino ready', // issue #249
    rackReady: 'Rocket rack ready: Scorpions fire 3 rockets', // story 01: the Workshop's level 3
    hqLostFoe: 'Enemy HQ destroyed: destroy the rest of the base to win', // story 11: the match goes on while a Workshop or a Tank Works stands
    hqLostOwn: 'Your HQ is destroyed: defend what is left',
    rankUp: '{name}', // issue #169: one of your units ranked up ('rank' event): "Jackal #14 reached rank 2" (rankName)
  },
  stats: { you: 'You', enemy: 'Enemy', destroyed: 'Tanks destroyed', bought: 'Tanks bought', hitRate: 'Hit rate', salvaged: 'Salvage earned' },
};

const isSide = (s) => s === 0 || s === 1;

/** The banner's two lines for `side`: {name: "<you> vs <enemy>", goal}, or null without a side. `you` / `enemy` are the names the dock shows (match_hud.js playerLabels). */
export function openingText(side, you = TEXTS.stats.you, enemy = TEXTS.stats.enemy) {
  if (!isSide(side)) return null;
  return { name: `${you} vs ${enemy}`, goal: TEXTS.goal };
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
    if (e.type !== 'hit' || !(e.damage > 0) || !(e.id >= STRUCTURE_ID) || e.side !== side || e.kind === 'cable') continue;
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

const jobName = (kind) => (kind === 'cable' ? 'cable' : structureName(kind));
const READY = { workshop: 'workshopReady', tankWorks: 'tankWorksReady', repairBay: 'repairBayReady' };

/** 'hqLostOwn' / 'hqLostFoe' when `events` hold an HQ's fall (first), else 'workshopUpgraded' / 'rackReady' (level 3, story 01) / 'workshopReady' for the upgrade or the finish of a Workshop of `side` (the upgrade wins), else {line: 'jobBlocked' | 'jobMoney', name} for a Mule's job that ended or waits (issue #233), else {line: 'rankUp', name} when a unit of `side` ranked up (issue #169), else null. */
export function workshopNews(events, side) {
  let news = null;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'destroyed' && e.kind === 'hq' && isSide(side)) return e.side === side ? 'hqLostOwn' : 'hqLostFoe';
    if (e.side !== side) continue;
    if (e.type === 'cableCut') news = 'cableCut'; // issue #236
    if (e.type === 'upgraded') return e.kind === 'tankWorks' ? 'tankWorksUpgraded' : e.level === 3 ? 'rackReady' : 'workshopUpgraded'; // issue #249: the Tank Works' own line
    if (e.type === 'finished' && READY[e.kind]) news = READY[e.kind];
    if (e.type === 'muleUpgraded') news = 'muleUpgraded'; // issue #242
    if (e.type === 'jobEnded' && (e.reason === 'blocked' || e.reason === 'unreachable')) news = { line: 'jobBlocked', name: jobName(e.kind) };
    if (e.type === 'jobEnded' && e.reason === 'power') news = { line: 'jobNoPower', name: jobName(e.kind) };
    if (e.type === 'jobWaits' && e.reason === 'power' && !news) news = { line: 'jobPower', name: jobName(e.kind) };
    if (e.type === 'jobWaits' && e.reason === 'money' && !news) news = { line: 'jobMoney', name: jobName(e.kind) };
    if (e.type === 'rank' && (!news || news.line === 'rankUp')) news = { line: 'rankUp', name: rankName(e) }; // the last rank-up of the frame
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

/** The moments model: update(t, side, result, hqHit) once per frame -> {banner, line, seq} (the same object). */
export function createMoments() {
  const out = { banner: false, line: null, name: null, seq: 0, target: null, fired: false };
  const lastAlert = new Map(); // building id -> match time of its last alert
  let primed = false, prevT = 0, prevSide = null, prevLeft = 0, lastHq = -Infinity, lastBuilding = -Infinity;
  return {
    /** The last state {banner, line, seq}. */
    get state() { return out; },
    /** `t` match time in seconds, `side` 0 | 1 | null, `result` null | {winner, reason}, `hqHit` your HQ was hit this frame, `buildingHit` the name of your placed building hit this frame (or null). */
    update(t, side, result, hqHit = false, buildingHit = null, news = null, attacks = null) {
      out.fired = false;
      let newsName = null;
      if (news && typeof news === 'object') { newsName = news.name; news = news.line; } // a rank-up carries its unit's name (issue #169)
      const time = Number.isFinite(t) ? t : 0;
      const left = RULES.matchTime - time;
      out.banner = !result && isSide(side) && time < OPENING_S;
      if (result || !isSide(side)) {
        out.line = null;
        primed = false;
        lastHq = lastBuilding = -Infinity;
        lastAlert.clear();
      } else if (!primed || time < prevT - NEW_MATCH_BACK || side !== prevSide) {
        out.line = null;
        primed = true;
        lastHq = lastBuilding = -Infinity;
        lastAlert.clear();
      } else if (prevLeft > LAST_MINUTE && left <= LAST_MINUTE) {
        out.line = 'lastMinute'; out.seq++;
      }
      let alerted = false;
      if (attacks && !result && isSide(side)) {
        for (let i = 0; i < attacks.length; i++) {
          const a = attacks[i];
          if (time - (lastAlert.get(a.id) ?? -Infinity) < ALERT_GAP) continue;
          lastAlert.set(a.id, time);
          out.line = a.hq ? 'hqHit' : 'buildingHit'; out.name = a.name; out.seq++;
          out.target = { x: a.x, z: a.z }; out.fired = alerted = true;
        }
        hqHit = false; buildingHit = null; // the alerts replace the old rule
      }
      const fell = news === 'hqLostOwn' || news === 'hqLostFoe'; // story 11: the killing shot is also a hit; the fall wins over the attack line
      if (fell && !result && isSide(side) && primed) {
        out.line = news; out.seq++;
      } else if (hqHit && !result && isSide(side) && time - lastHq >= HQ_ALERT_GAP) {
        out.line = 'hqHit'; out.seq++; lastHq = time;
      } else if (buildingHit && !result && isSide(side) && time - lastBuilding >= HQ_ALERT_GAP) {
        out.line = 'buildingHit'; out.name = buildingHit; out.seq++; lastBuilding = time;
      } else if (alerted) {
        // an alert is on screen this frame: it wins over the other news of the same frame
      } else if (news && !result && isSide(side) && primed) {
        out.line = news; out.seq++;
        if (newsName !== null) out.name = newsName;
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
/**
 * Two money amounts as money_format.js shows them (issue #32). When both read the same but differ (a win by a hair) and are 100K or
 * more, they get one more decimal, rounded down: 120.7K and 120.3K rather than 120K and 120K, 1.23M and 1.27M rather than 1.2M twice.
 */
function moneyPair(a, b) {
  const fa = formatMoney(a), fb = formatMoney(b);
  if (fa !== fb || Math.floor(a) === Math.floor(b) || Math.min(a, b) < 100000) return [fa, fb];
  const ga = formatMoney(a, 'down', 1), gb = formatMoney(b, 'down', 1);
  return ga === gb ? [fa, fb] : [ga, gb]; // no decimal tells them apart: as they are, not a fake margin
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
  const [salvYou, salvEnemy] = moneyPair(you.salvaged ?? 0, enemy.salvaged ?? 0);
  const rows = [
    { label: L.destroyed, you: String(you.destroyed), enemy: String(enemy.destroyed) },
    ...(Number.isFinite(you.bought) ? [{ label: L.bought, you: String(you.bought), enemy: String(enemy.bought ?? 0) }] : []), // task 17; not from an older server
    { label: L.hitRate, you: rateYou, enemy: rateEnemy },
    { label: L.salvaged, you: salvYou, enemy: salvEnemy },
  ];
  return rows;
}
