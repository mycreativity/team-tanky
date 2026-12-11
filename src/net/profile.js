// A player's name and avatar (issue #109: usernames instead of You / Enemy, with a small avatar, so players can tell each other
// apart). Pure JavaScript, shared by the page, the server and the tests.
//   name     2 to 16 characters: letters, digits, '_', '-' and single spaces (cleanName trims and collapses spaces; anything else
//            makes it invalid: null)
//   avatar   1 to AVATAR_COUNT: assets/ui/avatars/<nn>.jpg (avatarUrl)
// A first visit gets randomProfile(); the page keeps it in localStorage (src/ui/profile_store.js) and sends it in its hello. The
// server relays both seats' profiles in every welcome as `players` (server/lobby.js); the computer opponent gets a random one per
// match, like a person's (the owner: nobody is told a match is against the bot).

export const AVATAR_COUNT = 18;
export const NAME_MIN = 2, NAME_MAX = 16;
const NAME = /^[A-Za-z0-9_-]+( [A-Za-z0-9_-]+)*$/;

/** `name` trimmed with its spaces collapsed, or null when it is not a valid name. */
export function cleanName(name) {
  if (typeof name !== 'string') return null;
  const n = name.trim().replace(/\s+/g, ' ');
  return n.length >= NAME_MIN && n.length <= NAME_MAX && NAME.test(n) ? n : null;
}

/** Whether `a` is an avatar number. */
export const validAvatar = (a) => Number.isSafeInteger(a) && a >= 1 && a <= AVATAR_COUNT;

/** {name, avatar} cleaned, or null when either is invalid. */
export function cleanProfile(p) {
  if (p === null || typeof p !== 'object') return null;
  const name = cleanName(p.name);
  return name !== null && validAvatar(p.avatar) ? { name, avatar: p.avatar } : null;
}

// call signs: animals and weather, none of them a tank's name (src/ui/names.js: Jackal, Bison, Mule, Hare, Scorpion)
const SIGNS = ['Kestrel', 'Marten', 'Badger', 'Viper', 'Falcon', 'Lynx', 'Raven', 'Wolf', 'Otter', 'Heron', 'Osprey', 'Stoat',
  'Hornet', 'Cobra', 'Mako', 'Puma', 'Gale', 'Flint', 'Ember', 'Squall', 'Tusk', 'Rook', 'Wren', 'Pike'];

/** A random call sign such as "Kestrel_77" and a random avatar; `random()` in [0, 1). */
export function randomProfile(random = Math.random) {
  const sign = SIGNS[Math.floor(random() * SIGNS.length)];
  const num = 10 + Math.floor(random() * 90);
  return { name: `${sign}_${num}`, avatar: 1 + Math.floor(random() * AVATAR_COUNT) };
}

/** The picture of avatar `a`, relative to the page. */
export const avatarUrl = (a) => `./assets/ui/avatars/${String(a).padStart(2, '0')}.jpg`;
