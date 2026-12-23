// Balance overrides for the ?admin page and the offline match (polish task 22). Only the page
// imports this: the server never does (tests/admin_overrides.test.js checks it). Pure apart
// from the storage and RULES passed in.
//
// A diff is a nested object holding only the changed numbers, e.g. {light: {hp: 150}, treeCover: 0.5}.
// Only paths that are numbers in the defaults are known; anything else in a diff is ignored.
// Stored as {moneyScale, diff} (issue #32): a bare diff in storage was saved before the money went x1000, and loadDiff scales its
// money amounts by 1000 (rules_diff.js migrateDiff), so an old local override never makes everything 1000 times cheaper.

export const OVERRIDES_KEY = 'wolfram.rules.diff';

/** A copy of `rules` to compare against later (take it before any override is applied). */
export const snapshot = (rules) => structuredClone(rules);

import { isObj, numberPaths, validValue, applyDiff, resetRules, migrateDiff } from '../sim/rules_diff.js';
import { MONEY_SCALE } from '../sim/rules.js';
export { numberPaths, validValue, applyDiff, resetRules };

/** The diff of `rules` from `defaults`: only the numbers that differ ({} when none). */
export function diffOf(rules, defaults) {
  const diff = {};
  for (const [path, d] of numberPaths(defaults)) {
    let v = rules;
    for (const k of path) v = v?.[k];
    if (v === d) continue;
    let o = diff;
    for (const k of path.slice(0, -1)) o = o[k] ??= {};
    o[path[path.length - 1]] = v;
  }
  return diff;
}

/** The body of a publish POST (server/rules_store.js): the diff, the version it was made on (`base`, 0 the defaults) and the money scale it is on, so the server refuses a page from
 * before a money-scale change. Every publish of the admin page sends this. */
export const publishBody = (diff, note, base) => JSON.stringify({ diff, note, moneyScale: MONEY_SCALE, base });

/** The stored diff, or {} when there is none or it is not an object (storage may be null or throw). */
export function loadDiff(storage) {
  try {
    const v = JSON.parse(storage?.getItem(OVERRIDES_KEY) ?? 'null');
    if (!isObj(v)) return {};
    if (typeof v.moneyScale === 'number' && isObj(v.diff)) return migrateDiff(v.diff, v.moneyScale); // also renames old leaves (rules_diff.js)
    return migrateDiff(v, 1); // a bare diff: saved on the old scale
  } catch {
    return {};
  }
}

/** `on`: the diff that was live when these changes were made, so that a version published elsewhere later is never taken for a change of this browser (#462). */
export function saveDiff(storage, diff, on = null) {
  try {
    if (Object.keys(diff).length) storage.setItem(OVERRIDES_KEY, JSON.stringify({ moneyScale: MONEY_SCALE, diff, ...(on && { on }) }));
    else storage.removeItem(OVERRIDES_KEY);
  } catch { /* storage refused: the values just do not stay */ }
}

/** The diff that was live when the stored one was made; null when that was not kept. */
export function loadBase(storage) {
  try { const v = JSON.parse(storage?.getItem(OVERRIDES_KEY) ?? 'null'); return isObj(v) && isObj(v.on) && typeof v.moneyScale === 'number' ? migrateDiff(v.on, v.moneyScale) : null; } catch { return null; }
}

/** Applies the stored diff to `rules`; returns how many numbers it changed (0: no banner). */
export function applyStored(storage, rules, defaults) {
  return applyDiff(rules, defaults, loadDiff(storage));
}
