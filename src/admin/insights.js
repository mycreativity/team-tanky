// The Dashboard's numbers (t43): pure aggregation of game-log records (server/game_log.js), no DOM.
import { unitName } from '../ui/names.js';
import { MONEY_SCALE } from '../sim/rules.js';

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const num = (v) => (Number.isFinite(v) ? v : 0);
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const DAY = 86400000;

/**
 * Insights of `games` (optionally only `mode` and/or `level`); `now` (ms) ends the 14-day window.
 * Wins: {sides: [n0, n1], decided}; draws counts null winners (draw and abandoned).
 */
export function insights(games, { mode = null, level = null, now = Date.now() } = {}) {
  const list = (Array.isArray(games) ? games : []).filter((g) => g && typeof g === 'object' && (!mode || g.mode === mode) && (!level || g.level === level));
  const out = {
    total: list.length, byMode: Object.create(null), wins: { sides: [0, 0], decided: 0 }, winsByLevel: Object.create(null), draws: 0,
    duration: { avg: avg(list.map((g) => num(g.duration))), median: median(list.map((g) => num(g.duration))) },
    reasons: Object.create(null), bought: Object.create(null), lost: Object.create(null), // no prototype: log strings like 'constructor' stay plain keys
    built: Object.create(null), buildingsLost: 0, turretKills: 0, // placed buildings (story 09); older records have none
    workshop: { human: { at: null, l2: null, n: 0, nL2: 0 }, bot: { at: null, l2: null, n: 0, nL2: 0 } }, // story 06: median match seconds of the first Workshop and of level 2 (null: none)
    perSide: [0, 1].map(() => ({ salvaged: 0, spent: 0, repairSpent: 0, buildSpent: 0 })),
    humanVsBot: { matches: 0, humanWins: 0, botWins: 0, draws: 0 },
    perDay: [], // 14 entries oldest first: {day: 'YYYY-MM-DD', count}
  };
  const days = new Map();
  for (let i = 13; i >= 0; i--) days.set(new Date(now - i * DAY).toISOString().slice(0, 10), 0);
  const sideTotals = [0, 1].map(() => ({ n: 0, salvaged: 0, spent: 0, repairSpent: 0, buildSpent: 0 }));
  const wsTimes = { human: { at: [], l2: [] }, bot: { at: [], l2: [] } };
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
      const who = wsTimes[s.player === 'bot' ? 'bot' : 'human'];
      if (Number.isFinite(s.workshopAt)) who.at.push(s.workshopAt);
      if (Number.isFinite(s.workshopL2At)) who.l2.push(s.workshopL2At);
      const k = MONEY_SCALE / (Number.isFinite(g.moneyScale) && g.moneyScale > 0 ? g.moneyScale : 1); // issue #32: a record from before the money went x1000 has no moneyScale, so the charts never mix scales
      sideTotals[i].n++; sideTotals[i].salvaged += k * num(s.salvaged); sideTotals[i].spent += k * num(s.spent); sideTotals[i].repairSpent += k * num(s.repairSpent); sideTotals[i].buildSpent += k * num(s.buildSpent);
    }
    if (g.mode === 'computer') {
      const h = sides.findIndex((s) => s?.player === 'human'), hv = out.humanVsBot;
      if (h >= 0) { hv.matches++; if (w === null) hv.draws++; else if (w === h) hv.humanWins++; else hv.botWins++; }
    }
    const day = typeof g.ended === 'string' ? g.ended.slice(0, 10) : '';
    if (days.has(day)) days.set(day, days.get(day) + 1);
  }
  out.perSide = sideTotals.map((t) => ({ salvaged: t.n ? t.salvaged / t.n : 0, spent: t.n ? t.spent / t.n : 0, repairSpent: t.n ? t.repairSpent / t.n : 0, buildSpent: t.n ? t.buildSpent / t.n : 0 }));
  for (const k of ['human', 'bot']) {
    const t = wsTimes[k];
    out.workshop[k] = { at: t.at.length ? median(t.at) : null, l2: t.l2.length ? median(t.l2) : null, n: t.at.length, nL2: t.l2.length };
  }
  out.perDay = [...days].map(([day, count]) => ({ day, count }));
  return out;
}
