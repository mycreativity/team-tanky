// The levels a match can be played on, shared by the server (server/main.js loads them all at
// start), the protocol (a Play's `level` must be one of them) and the Play overlay (a choice
// row only when there are two or more). The default is island_03 (Tiny), with island_04 beside it as a test (#222); island_01 and
// island_02 left the game (their folders stay in levels/), so any other level a Play, a hello
// or a stored 'tanky.level' names is not one of them and falls back to DEFAULT_LEVEL. The
// first player to tap Play starts the match; the other player, the computer opponent and a
// takeover of its side play that level (server/lobby.js). Pure, no browser or Node APIs.
//
// A welcome naming another level than the page shows moves the page there (client.js onLevel;
// online_game.js reloads with ?level=).
//
// The start screen (ui/play_overlay.js, polish task 13) shows one card per level, made from
// these entries: `title` the island's proper name, `label` its size as a note, `blurb` what it
// means for a match in plain words, and the picture from above at levelPicture(name) (made by
// tools/level_pictures.mjs, never by the Blender build). A new level is one more entry here,
// one more picture, and the server's level list (server/main.js loads LEVELS).

export const LEVELS = [
  { name: 'island_03', label: 'Tiny', title: 'Tableland', blurb: 'Short drives. Three roads meet at the plateau.' },
  // Temporary (#222): the owner plays it on the live game before approving it. #221 gives it its name, text and far
  // ground bake, or it goes out again.
  { name: 'island_04', label: 'Test', title: 'Island 04', blurb: 'Work in progress. Open ground, green in the west, desert in the east.' },
];
export const DEFAULT_LEVEL = 'island_03'; // Tiny
export const LEVEL_KEY = 'tanky.level';

/** The level's picture from above (tools/level_pictures.mjs), as a page-relative address. */
export function levelPicture(name) {
  return `assets/levels/${name}.jpg`;
}

/** The LEVELS entry of `name`, or null. */
export function levelOf(name) {
  return LEVELS.find((l) => l.name === name) ?? null;
}

/** Whether `name` is one of LEVELS. */
export function isLevel(name) {
  return typeof name === 'string' && LEVELS.some((l) => l.name === name);
}

/** The level chosen last on this device (localStorage; `storage` may be null or throw), or null. */
export function readLevelChoice(storage) {
  try {
    const v = storage?.getItem(LEVEL_KEY) ?? null;
    return isLevel(v) ? v : null;
  } catch {
    return null;
  }
}

/** Remembers `name` as this device's choice; false when it is not a level or storage refuses. */
export function writeLevelChoice(storage, name) {
  try {
    if (!storage || !isLevel(name)) return false;
    storage.setItem(LEVEL_KEY, name);
    return true;
  } catch {
    return false;
  }
}

/**
 * The level folder the page opens: ?level when given (any folder, for the sandbox and tests);
 * else the sandbox's own default; else the device's last choice; else DEFAULT_LEVEL.
 */
export function pageLevel(params, storage, sandboxDefault) {
  const asked = params.get('level');
  if (asked) return asked;
  if (params.has('sandbox') && sandboxDefault) return sandboxDefault;
  return readLevelChoice(storage) ?? DEFAULT_LEVEL;
}

/**
 * The address of this page on level `name` after a move to the match's level: the same query
 * with ?level=name, without ?view (a view of another island means nothing there), and the hash
 * #moved (with t=<token> when storage refused the token, so the reload keeps the player's
 * seat). `href` is location.href. The new page reads the hash with arrival() and takes ?level
 * and the hash out of its address again.
 */
export function levelHref(href, name, { token = null } = {}) {
  const url = new URL(href);
  url.searchParams.set('level', name);
  url.searchParams.delete('view');
  url.search = url.searchParams.toString().replace(/=(?=&|$)/g, ''); // ?debug stays ?debug, not ?debug=
  url.hash = token ? `moved&t=${encodeURIComponent(token)}` : 'moved';
  return url.toString();
}

/**
 * What a page opened by levelHref finds in its address: {moved, token, cleanHref}. cleanHref is
 * the address without ?level and the hash (for history.replaceState: a later refresh opens on
 * the device's own choice, not on the island this page followed another player to); null when
 * the page was not moved (its ?level is the user's own).
 */
export function arrival(href) {
  const url = new URL(href);
  const h = new URLSearchParams(url.hash.replace(/^#/, ''));
  if (!h.has('moved')) return { moved: false, token: null, cleanHref: null };
  url.searchParams.delete('level');
  url.search = url.searchParams.toString().replace(/=(?=&|$)/g, '');
  url.hash = '';
  return { moved: true, token: h.get('t') || null, cleanHref: url.toString() };
}
