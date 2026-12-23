// The Dashboard's numbers (t43, #448): pure aggregation of game-log records (server/game_log.js), no DOM.
// A field that a record misses is left out of its average or share: it never counts as zero.
import { unitName } from '../ui/names.js';
import { MONEY_SCALE } from '../sim/rules.js';
import { KINDS } from '../sim/kinds.js';

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const num = (v) => (Number.isFinite(v) ? v : 0);
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
export const DAY = 86400000;

/** Whether `iso` falls in the last `days` days before `now`; every time, also a missing one, when `days` is null. */
export const inPeriod = (iso, days, now = Date.now()) => !days || Date.parse(iso) >= now - days * DAY;

/** The level of the newest match, or null. */
export function newestLevel(games) {
  let at = '', level = null;
  for (const g of Array.isArray(games) ? games : []) if (typeof g?.level === 'string' && g.level && String(g.ended ?? '') >= at) { at = String(g.ended ?? ''); level = g.level; }
  return level;
}

/** Per building: {kind, sides, sidesBuilt} over the sides of people whose record lists it. */
function buildings(list) {
  const out = new Map();
  for (const g of list) for (const s of Array.isArray(g.sides) ? g.sides.slice(0, 2) : []) {
    if (!s || typeof s !== 'object' || s.player === 'bot') continue;
    for (const [kind, n] of Object.entries(obj(s.built))) if (Number.isFinite(n)) { if (!out.has(kind)) out.set(kind, { kind, sides: 0, sidesBuilt: 0 }); const b = out.get(kind); b.sides++; if (n > 0) b.sidesBuilt++; }
  }
  return [...out.values()].sort((a, b) => b.sidesBuilt / b.sides - a.sidesBuilt / a.sides);
}

const unit = () => ({ bought: 0, matches: 0, sides: 0, sidesBought: 0, boughtMatches: 0, boughtKnownLost: 0, lost: 0, lostMatches: 0, winSides: 0, won: 0, winMatches: 0 });

/**
 * Per unit kind of today (retired kinds are left out), over the sides a person played. `sides`: the sides whose record lists the kind
 * at all (a record from before the kind lists it not), `matches` the matches with such a side.
 */
function units(list) {
  const out = new Map();
  for (const g of list) {
    const seen = new Map(); // kind -> what this match adds to the counts of matches
    const sides = Array.isArray(g.sides) ? g.sides.slice(0, 2) : [];
    for (const [i, s] of sides.entries()) {
      if (!s || typeof s !== 'object' || s.player === 'bot') continue;
      const bought = obj(s.bought), lost = obj(s.lost);
      for (const [kind, n] of Object.entries(bought)) {
        if (!Object.hasOwn(KINDS, kind) || !Number.isFinite(n)) continue;
        if (!out.has(kind)) out.set(kind, unit());
        const u = out.get(kind), m = seen.get(kind) ?? seen.set(kind, {}).get(kind);
        u.sides++; u.bought += n; m.matches = true;
        if (n <= 0) continue;
        u.sidesBought++; m.boughtMatches = true;
        if (Number.isFinite(lost[kind])) { u.boughtKnownLost += n; u.lost += lost[kind]; m.lostMatches = true; }
        if (g.winner === 0 || g.winner === 1) { u.winSides++; if (g.winner === i) u.won++; m.winMatches = true; }
      }
    }
    for (const [kind, m] of seen) for (const k of Object.keys(m)) out.get(kind)[k]++;
  }
  return [...out].map(([kind, u]) => ({ kind, name: unitName(kind), ...u })).sort((a, b) => b.bought - a.bought || (a.name < b.name ? -1 : 1));
}

/**
 * Insights of `games` (optionally only `mode`, `level` and the last `days` days); `now` (ms) ends the period and the window of
 * `dayCount` days of `perDay`. Wins: {sides: [n0, n1], decided}; draws counts null winners (draw and abandoned).
 */
export function insights(games, { mode = null, level = null, days: period = null, dayCount = 14, now = Date.now() } = {}) {
  const list = (Array.isArray(games) ? games : []).filter((g) => g && typeof g === 'object' && (!mode || g.mode === mode) && (!level || g.level === level) && inPeriod(g.ended, period, now));
  const durations = list.map((g) => g.duration).filter(Number.isFinite);
  const out = {
    total: list.length, byMode: Object.create(null), wins: { sides: [0, 0], decided: 0 }, winsByLevel: Object.create(null), draws: 0,
    duration: { avg: avg(durations), median: median(durations), n: durations.length },
    reasons: Object.create(null), bought: Object.create(null), lost: Object.create(null), // no prototype: log strings like 'constructor' stay plain keys
    built: Object.create(null), buildingsLost: 0, turretKills: 0, // placed buildings (story 09); older records have none
    extension: { human: { at: null, n: 0 }, bot: { at: null, n: 0 } }, // issue #295: median match seconds of the first HQ extension finished (null: none)
    perSide: [], // #295: no salvage or repair since #294
    extensionMatches: list.filter((g) => Array.isArray(g.sides) && g.sides.some((s) => s?.player !== 'bot' && Number.isFinite(s?.extensionAt))).length, // the matches behind extension.human
    humanVsBot: { matches: 0, humanWins: 0, botWins: 0, draws: 0 },
    units: units(list), buildings: buildings(list),
    perDay: [], // `dayCount` entries oldest first: {day: 'YYYY-MM-DD', count}
  };
  const days = new Map();
  for (let i = dayCount - 1; i >= 0; i--) days.set(new Date(now - i * DAY).toISOString().slice(0, 10), 0);
  const money = [0, 1].map(() => ({ spent: [], buildSpent: [] }));
  const extTimes = { human: [], bot: [] };
  for (const g of list) {
    bump(out.byMode, g.mode ?? 'unknown');
    bump(out.reasons, g.reason ?? 'unknown');
    const w = g.winner === 0 || g.winner === 1 ? g.winner : null;
    if (w === null) out.draws++;
    else {
      out.wins.sides[w]++; out.wins.decided++;
      const l = (out.winsByLevel[g.level ?? 'unknown'] ??= { sides: [0, 0], decided: 0 });
      l.sides[w]++; l.decided++;
    }
    const sides = Array.isArray(g.sides) ? g.sides : [];
    for (const [i, s] of sides.slice(0, 2).entries()) {
      if (!s || typeof s !== 'object') continue;
      for (const [k, n] of Object.entries(obj(s.bought))) bump(out.bought, unitName(k), num(n));
      for (const [k, n] of Object.entries(obj(s.lost))) bump(out.lost, unitName(k), num(n));
      for (const [k, n] of Object.entries(obj(s.built))) bump(out.built, unitName(k), num(n));
      out.buildingsLost += num(s.structuresLost);
      out.turretKills += num(s.turretKills);
      if (Number.isFinite(s.extensionAt)) extTimes[s.player === 'bot' ? 'bot' : 'human'].push(s.extensionAt);
      const k = MONEY_SCALE / (Number.isFinite(g.moneyScale) && g.moneyScale > 0 ? g.moneyScale : 1); // issue #32: a record from before the money went x1000 has no moneyScale, so the charts never mix scales
      for (const f of ['spent', 'buildSpent']) if (Number.isFinite(s[f])) money[i][f].push(k * s[f]);
    }
    if (g.mode === 'computer') {
      const h = sides.findIndex((s) => s?.player === 'human'), hv = out.humanVsBot;
      if (h >= 0) { hv.matches++; if (w === null) hv.draws++; else if (w === h) hv.humanWins++; else hv.botWins++; }
    }
    const day = typeof g.ended === 'string' ? g.ended.slice(0, 10) : '';
    if (days.has(day)) days.set(day, days.get(day) + 1);
  }
  out.perSide = money.map((m) => ({ spent: avg(m.spent), buildSpent: avg(m.buildSpent) }));
  for (const k of ['human', 'bot']) out.extension[k] = { at: median(extTimes[k]), n: extTimes[k].length };
  out.perDay = [...days].map(([day, count]) => ({ day, count }));
  return out;
}
