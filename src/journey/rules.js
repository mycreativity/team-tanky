// The server's published rules in the hangar (#277): the welcome brings `rules: {version, diff}` and a push `{type: 'rules', rules}` comes
// after every publish in /admin, so the unit page, the loadout's lines and the next battle show the numbers of now without a reload.
// RULES becomes the code's defaults plus that diff (src/net/rules_sync.js, as the battle page does with its own welcome and `full`).
// While a battle runs it is left alone: the battle keeps the version its room started with; the newest is put back when it is over.
// The store's `rules` ({version, diff}) changes with it, so every screen in sight draws again. Pure: no DOM.

import { RULES } from '../sim/rules.js';
import { setRules } from '../sim/rules_diff.js';
import { RULES_DEFAULTS } from '../net/rules_sync.js';

/** Follows the link's rules into `rules` (RULES); returns off(). */
export function followRules(store, link, { rules = RULES, defaults = RULES_DEFAULTS } = {}) {
  let latest = null, applied = null; // the newest {version, diff} the server sent; the one in `rules` now (null: none of ours)
  const key = (r) => JSON.stringify([r.version, r.diff]);
  function apply() {
    if (!latest || store.get().battle) return;
    if (applied === key(latest)) return;
    setRules(rules, defaults, latest.diff ?? {});
    applied = key(latest);
    store.set({ rules: latest });
  }
  const take = (m) => { if (m?.rules && typeof m.rules === 'object') { latest = m.rules; apply(); } };
  const offs = [
    link.on('welcome', take),
    link.on('rules', take),
    // a battle puts its room's version in RULES (online_game.js): after it, ours again
    store.on((s) => !!s.battle, (inBattle) => { if (inBattle) applied = null; else apply(); }),
  ];
  return () => { for (const off of offs) off(); };
}
