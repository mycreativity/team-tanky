// A diff of RULES: a nested object holding only the changed numbers, e.g. {light: {hp: 150}, treeCover: 0.5}.
// Shared by the ?admin page (src/admin/overrides.js), the server's published rules (server/rules_store.js)
// and the online client (src/net/online_game.js). Pure data: no DOM, no Three.js.

import { limitError, isMoneyPath } from './rules_limits.js';
import { MONEY_SCALE } from './rules.js';

export const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Every editable number in `obj`: [[path array, value], ...]; arrays and other types are skipped. */
export function numberPaths(obj, prefix = []) {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'number') out.push([[...prefix, k], v]);
    else if (isObj(v)) out.push(...numberPaths(v, [...prefix, k]));
  }
  return out;
}

/** Whether `v` is allowed for the number at dotted `path` (src/sim/rules_limits.js). */
export const validValue = (v, path) => limitError(path, v) === null;

/** Writes the valid, known numbers of `diff` into `rules` (in place). Returns how many it applied. */
export function applyDiff(rules, defaults, diff) {
  let n = 0;
  const walk = (r, d, f, at) => {
    if (!isObj(f)) return;
    for (const [k, v] of Object.entries(f)) {
      if (!Object.hasOwn(d, k)) continue;
      const where = at ? `${at}.${k}` : k;
      if (typeof d[k] === 'number') {
        if (validValue(v, where)) { r[k] = v; n++; }
      } else if (isObj(d[k])) walk(r[k], d[k], v, where);
    }
  };
  walk(rules, defaults, diff, '');
  return n;
}

/** Puts every number of `rules` back to its default (in place). */
export function resetRules(rules, defaults) {
  for (const [path, v] of numberPaths(defaults)) {
    let o = rules;
    for (const k of path.slice(0, -1)) o = o[k];
    o[path[path.length - 1]] = v;
  }
}

/** Makes `rules` the defaults plus `diff` (in place). */
export function setRules(rules, defaults, diff) {
  resetRules(rules, defaults);
  return applyDiff(rules, defaults, diff);
}

/**
 * Checks a diff against the defaults, collecting every problem: unknown paths, values outside the limits of
 * src/sim/rules_limits.js, objects where the defaults have objects. Returns {diff, problems}: `diff` holds the
 * good numbers only (values equal to the default and empty branches dropped), `problems` says what was left out.
 */
export function checkDiff(diff, defaults) {
  const problems = [];
  const walk = (f, d, at) => {
    const out = {};
    for (const [k, v] of Object.entries(f)) {
      const where = [...at, k].join('.');
      if (!Object.hasOwn(d, k)) { problems.push(`unknown rule ${where}`); continue; }
      if (typeof d[k] === 'number') {
        const bad = limitError(where, v);
        if (bad) { problems.push(`${where} ${bad}`); continue; }
        if (v !== d[k]) out[k] = v;
      } else if (isObj(d[k])) {
        if (!isObj(v)) { problems.push(`${where} must be an object`); continue; }
        const sub = walk(v, d[k], [...at, k]);
        if (Object.keys(sub).length) out[k] = sub;
      } else problems.push(`${where} cannot be changed`);
    }
    return out;
  };
  const out = walk(diff, defaults, []);
  // Cross-field: a rocket launcher's minRange stays below its range (the merged values, a diff may change one of them).
  for (const path of [['structure', 'rocketTurret'], ['hq', 'defence']]) {
    const get = (o) => path.reduce((a, k) => a?.[k], o);
    const changed = get(out), pick = (n) => changed?.[n] ?? get(defaults)?.[n];
    const name = path.join('.');
    if ((changed?.minRange !== undefined || changed?.range !== undefined) && pick('minRange') >= pick('range')) problems.push(`${name}.minRange must be less than ${name}.range`);
  }
  return { diff: out, problems };
}

/**
 * An old stored diff made usable again: {diff, left} with `diff` holding the paths that still exist and `left` the paths dropped (a rule
 * that was removed, or a value now outside its limit). The admin page's [Load into form] and [Revert to this] use it, so a version that
 * holds a since-removed rule can still be loaded and published.
 */
export function cleanOldDiff(diff, defaults) {
  const { diff: clean, problems } = checkDiff(diff, defaults);
  return { diff: clean, left: problems.map((p) => (p.startsWith('unknown rule ') ? p.slice(13) : p.split(' ')[0])) };
}

/** The server's trust boundary: {diff} when every part of `diff` is allowed, else {error: text}. */
export function validateDiff(diff, defaults) {
  if (!isObj(diff)) return { error: 'the diff must be an object' };
  const { diff: clean, problems } = checkDiff(diff, defaults);
  return problems.length ? { error: problems[0] } : { diff: clean };
}

/** Leaves renamed since a diff may have been stored (issue #166): the Scorpion's volley and volleyGap are its salvo and salvoGap. */
const RENAMED = { 'artillery.volley': 'salvo', 'artillery.volleyGap': 'salvoGap' };
function renameLeaves(diff) {
  const a = diff?.artillery;
  if (!isObj(a) || !('volley' in a || 'volleyGap' in a)) return diff;
  const art = {};
  for (const [k, v] of Object.entries(a)) { const to = RENAMED[`artillery.${k}`]; if (!to) art[k] = v; else if (!(to in a)) art[to] = v; }
  return { ...diff, artillery: art };
}

/**
 * The Scorpion's numbers before issue #231 (support unit): an override that still holds exactly one of them is a copy of the old default, not
 * a wish for the new rules (the admin form publishes every field it shows), so it is dropped and the new default applies: an old range
 * of 1000 never brings the whole-map artillery back. Any other value (a range of 200, a reload of 10) still loads.
 */
export const STALE_ARTILLERY = { range: 1000, minRange: 100, reload: 30, shellSpeed: 100, hqValue: 1000000 };
function dropStale(diff) {
  const a = diff?.artillery;
  if (!isObj(a) || !Object.keys(STALE_ARTILLERY).some((k) => a[k] === STALE_ARTILLERY[k])) return diff;
  const art = {};
  for (const [k, v] of Object.entries(a)) if (STALE_ARTILLERY[k] !== v) art[k] = v;
  const out = { ...diff, artillery: art };
  if (!Object.keys(art).length) delete out.artillery;
  return out;
}

/** Money paths an old-scale diff loses instead of being scaled (D2: the new income default applies). */
export const MIGRATE_DROPS = new Set(['income']);

/**
 * A diff stored at money scale `fromScale` brought to MONEY_SCALE (issue #32): every money amount (isMoneyPath) times
 * MONEY_SCALE / fromScale, rounded to a whole number; everything else as it was. A diff stored before the money went x1000 has no
 * scale marker: its scale is 1, so a published 150 for a Jackal becomes 150000 (not a Jackal 1000 times cheaper).
 * The one exception is `income` (owner's decision D2 on #32): an old income override is DROPPED, so the new default (2500/s, not
 * 1000 times the old value) applies. Returns a new object; a diff already at MONEY_SCALE comes back unchanged (bar the renamed leaves, renameLeaves, and the Scorpion's stale values, dropStale).
 */
export function migrateDiff(diff, fromScale = 1) {
  diff = renameLeaves(diff);
  const scale = Number.isFinite(fromScale) && fromScale > 0 ? fromScale : 1;
  if (scale === MONEY_SCALE) return dropStale(diff);
  const factor = MONEY_SCALE / scale;
  const walk = (f, at) => {
    if (!isObj(f)) return f;
    const out = {};
    for (const [k, v] of Object.entries(f)) {
      const where = at ? `${at}.${k}` : k;
      if (MIGRATE_DROPS.has(where)) continue;
      out[k] = typeof v === 'number' && Number.isFinite(v) && isMoneyPath(where) ? Math.round(v * factor) : isObj(v) ? walk(v, where) : v;
    }
    return out;
  };
  return dropStale(walk(diff, ''));
}
