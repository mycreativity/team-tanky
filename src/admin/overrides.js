// Balance overrides for the ?admin page and the offline match (polish task 22). Only the page
// imports this: the server never does (tests/admin_overrides.test.js checks it). Pure apart
// from the storage and RULES passed in.
//
// A diff is a nested object holding only the changed numbers, e.g. {light: {hp: 150}, treeCover: 0.5}.
// Only paths that are numbers in the defaults are known; anything else in a diff is ignored.

export const OVERRIDES_KEY = 'tanky.rules.diff';

/** A copy of `rules` to compare against later (take it before any override is applied). */
export const snapshot = (rules) => structuredClone(rules);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Every editable number in `obj`: [[path array, value], ...]; arrays and other types are skipped. */
export function numberPaths(obj, prefix = []) {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'number') out.push([[...prefix, k], v]);
    else if (isObj(v)) out.push(...numberPaths(v, [...prefix, k]));
  }
  return out;
}

/** Whether `v` may replace default `d`: a finite number, not negative where the default is positive. */
export const validValue = (v, d) => typeof v === 'number' && Number.isFinite(v) && !(d > 0 && v < 0);

/** Writes the valid, known numbers of `diff` into `rules` (in place). Returns how many it applied. */
export function applyDiff(rules, defaults, diff) {
  let n = 0;
  const walk = (r, d, f) => {
    if (!isObj(f)) return;
    for (const [k, v] of Object.entries(f)) {
      if (!Object.hasOwn(d, k)) continue;
      if (typeof d[k] === 'number') {
        if (validValue(v, d[k])) { r[k] = v; n++; }
      } else if (isObj(d[k])) walk(r[k], d[k], v);
    }
  };
  walk(rules, defaults, diff);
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

/** The stored diff, or {} when there is none or it is not an object (storage may be null or throw). */
export function loadDiff(storage) {
  try {
    const v = JSON.parse(storage?.getItem(OVERRIDES_KEY) ?? 'null');
    return isObj(v) ? v : {};
  } catch {
    return {};
  }
}

export function saveDiff(storage, diff) {
  try {
    if (Object.keys(diff).length) storage.setItem(OVERRIDES_KEY, JSON.stringify(diff));
    else storage.removeItem(OVERRIDES_KEY);
  } catch { /* storage refused: the values just do not stay */ }
}

/** Applies the stored diff to `rules`; returns how many numbers it changed (0: no banner). */
export function applyStored(storage, rules, defaults) {
  return applyDiff(rules, defaults, loadDiff(storage));
}
