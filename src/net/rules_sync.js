// The server's published rules on the client (t39): the welcome and full state carry `rules: {version, diff}`;
// this keeps `rules` (RULES) at defaults + that diff, and takes it off again when a later match has none.
// A message without `rules` (an older server) changes nothing. Pure: no DOM.
import { setRules } from '../sim/rules_diff.js';

/** Returns apply(msg): true when it changed `rules`. `defaults` is a copy taken before anything changed `rules`. */
export function createRulesSync(rules, defaults) {
  let seen = null;
  return (msg) => {
    const r = msg?.rules;
    if (!r || typeof r !== 'object') return false;
    const key = JSON.stringify([r.version, r.diff]); // the diff too: a restarted server may reuse a version
    if (key === seen) return false;
    seen = key;
    setRules(rules, defaults, r.diff);
    return true;
  };
}
