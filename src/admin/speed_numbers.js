// The Dashboard's speed numbers (#448): pure, over the records of /admin/api/speeds?all (battles or visits to the hangar),
// per phone model and per game version. A field that a record misses is left out: it never counts as zero.
import { deviceName } from './speed_table.js';

export const SLOW_SECOND_FPS = 45; // a slowest second above this is not asked what it waited for
export const SCRIPT_SHARE = 0.7; // the page's own work from this share of the frame time: the script is the brake
export const CARD_SHARE = 0.25; // the graphics process from this share of the frame time
export const BEHIND_WEBKIT = 2; // frames the chip is behind from which it is the brake: iPhone (README, Battle speed)
export const BEHIND_CHROME = 3; // the same in Chrome (Android), as speed_table.js

const fin = Number.isFinite;

/**
 * {n, fps, lowFps, under30: {n, of, records} | null, boom, booms} of `records`. `fps`: the mean over the seconds drawn (a record
 * without them: each the same); `under30`: seconds under 30 of the seconds drawn, of the records that have both.
 */
export function summary(records) {
  const speeds = records.map((r) => r.speed ?? {});
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const timed = speeds.filter((s) => fin(s.fps) && fin(s.secs) && s.secs > 0);
  const secs = timed.reduce((a, s) => a + s.secs, 0);
  const counted = speeds.filter((s) => fin(s.under30) && fin(s.secs) && s.secs > 0);
  const lows = speeds.map((s) => s.lowFps).filter(fin), booms = records.map((r) => r.boom?.fps).filter(fin);
  return {
    n: records.length,
    fps: secs ? timed.reduce((a, s) => a + s.fps * s.secs, 0) / secs : mean(speeds.map((s) => s.fps).filter(fin)),
    fpsN: speeds.filter((s) => fin(s.fps)).length,
    lowFps: lows.length ? Math.min(...lows) : null,
    under30: counted.length ? { n: counted.reduce((a, s) => a + s.under30, 0), of: counted.reduce((a, s) => a + s.secs, 0), records: counted.length } : null,
    boom: mean(booms), booms: booms.length,
  };
}

/** Version -> the first time it was seen, over every record given. App versions are hashes: this is their only order. */
export function firstSeen(records) {
  const out = new Map();
  for (const r of records) if (typeof r.v === 'string' && typeof r.time === 'string' && !(out.get(r.v) <= r.time)) out.set(r.v, r.time);
  return out;
}

const behindLimit = (d = {}) => (d.system === 'iOS' || /safari/i.test(d.browser ?? '') && !/android/i.test(d.system ?? '') ? BEHIND_WEBKIT : BEHIND_CHROME);

/** What one slow second waited for: 'script' | 'chip' | 'process' | 'unclear' | 'unmeasured' (the reading rules of the README). */
export function waitedFor(second, device) {
  const frame = 1000 / second.fps;
  if (fin(second.work) && second.work >= SCRIPT_SHARE * frame) return 'script';
  if (fin(second.behind) && second.behind >= behindLimit(device)) return 'chip';
  if (fin(second.card) && second.card >= CARD_SHARE * frame) return 'process';
  return fin(second.behind) || fin(second.card) ? 'unclear' : 'unmeasured';
}

/** {total, script, chip, process, unclear, unmeasured}: the slowest seconds under SLOW_SECOND_FPS of `records`. */
export function waits(records) {
  const out = { total: 0, script: 0, chip: 0, process: 0, unclear: 0, unmeasured: 0 };
  for (const r of records) {
    for (const s of Array.isArray(r.slow) ? r.slow : []) {
      if (!(s?.fps > 0 && s.fps < SLOW_SECOND_FPS)) continue;
      out.total++; out[waitedFor(s, r.device)]++;
    }
  }
  return out;
}

const groupBy = (xs, key) => xs.reduce((m, x) => { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); return m; }, new Map());

/** The versions of `records`, the first seen first: [{v, first, records, ...summary}]. A record without a version is in none. */
export function byVersion(records, seen = firstSeen(records)) {
  return [...groupBy(records.filter((r) => typeof r.v === 'string'), (r) => r.v)]
    .map(([v, list]) => ({ v, first: seen.get(v) ?? '', records: list, ...summary(list) }))
    .sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0));
}

/** The phone model of a record. iOS says "18.7+" (18.7 or later) in one place and "18.7" in another: one phone, so the + goes. */
export const phoneName = (device = {}) => deviceName({ ...device, ...(typeof device.version === 'string' && { version: device.version.replace(/\+$/, '') }) });

/** Only the model, for a chart: "iPhone 14 Pro, 15 or 16", "GM1913"; without one the system. */
export const shortPhone = (device = {}) => { const m = deviceName(device).split(/, (?:iOS|iPadOS|Android|macOS|Windows|Linux|\?)/)[0].replace(/^likely /, ''); return m.startsWith(`${device.system ?? '?'} `) ? `${device.system ?? 'Unknown'}, ${device.browser ?? 'app'}` : m; };

/** Per phone model, the most records first: [{phone, records, ...summary, versions, waits}]. `seen`: firstSeen of all records; `name`: what makes one phone. */
export function byPhone(records, seen = firstSeen(records), name = phoneName) {
  return [...groupBy(records, (r) => name(r.device))]
    .map(([phone, list]) => ({ phone, records: list, ...summary(list), versions: byVersion(list, seen), waits: waits(list) }))
    .sort((a, b) => b.n - a.n || (a.phone < b.phone ? -1 : 1));
}
