// A diff of RULES: a nested object holding only the changed numbers, e.g. {light: {hp: 150}, treeCover: 0.5}.
// Shared by the ?admin page (src/admin/overrides.js), the server's published rules (server/rules_store.js)
// and the online client (src/net/online_game.js). Pure data: no DOM, no Three.js.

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

/** Makes `rules` the defaults plus `diff` (in place). */
export function setRules(rules, defaults, diff) {
  resetRules(rules, defaults);
  return applyDiff(rules, defaults, diff);
}

export const MAX_VALUE = 1e6; // a published number may not exceed this (a typo, not a rule)

/**
 * Checks an untrusted diff against the defaults, strictly (the server's trust boundary): only known
 * paths, finite numbers within MAX_VALUE, the page's sign rule, objects where the defaults have
 * objects. Values equal to the default and empty branches are dropped.
 * Returns {diff} or {error: text}.
 */
export function validateDiff(diff, defaults) {
  if (!isObj(diff)) return { error: 'the diff must be an object' };
  let error = null;
  const walk = (f, d, at) => {
    const out = {};
    for (const [k, v] of Object.entries(f)) {
      const where = [...at, k].join('.');
      if (!Object.hasOwn(d, k)) { error ??= `unknown rule ${where}`; continue; }
      if (typeof d[k] === 'number') {
        if (!validValue(v, d[k]) || Math.abs(v) > MAX_VALUE) { error ??= `${where} must be a finite number${d[k] > 0 ? ' that is not negative' : ''}, at most ${MAX_VALUE}`; continue; }
        if (v !== d[k]) out[k] = v;
      } else if (isObj(d[k])) {
        if (!isObj(v)) { error ??= `${where} must be an object`; continue; }
        const sub = walk(v, d[k], [...at, k]);
        if (Object.keys(sub).length) out[k] = sub;
      } else error ??= `${where} cannot be changed`;
    }
    return out;
  };
  const clean = walk(diff, defaults, []);
  return error ? { error } : { diff: clean };
}
