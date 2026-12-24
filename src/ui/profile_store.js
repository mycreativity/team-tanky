// The player's own name and avatar on this device (issue #109), in localStorage['wolfram.profile'] as {name, avatar}. A first visit
// gets a random call sign and avatar (src/net/profile.js randomProfile) and keeps them. The page sends them in its hello
// (src/net/client.js `profile`) and, when the player changes them, as {type: 'profile', profile}.

import { cleanProfile, randomProfile } from '../net/profile.js';

const KEY = 'wolfram.profile';

function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** {get(): {name, avatar}, set(profile): {name, avatar} | null}: get never returns null; set refuses an invalid one (null). */
export function createProfileStore({ storage = defaultStorage(), random = Math.random } = {}) {
  let current = null;
  try { current = cleanProfile(JSON.parse(storage?.getItem(KEY) ?? 'null')); } catch { current = null; }
  const save = () => { try { storage?.setItem(KEY, JSON.stringify(current)); } catch { /* private mode: this page keeps it */ } };
  if (!current) { current = randomProfile(random); save(); }
  return {
    get: () => ({ ...current }),
    set(p) {
      const clean = cleanProfile(p);
      if (!clean) return null;
      current = clean;
      save();
      return { ...current };
    },
  };
}
