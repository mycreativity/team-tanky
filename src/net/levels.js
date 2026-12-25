// The levels a match can be played on, shared by the server (server/main.js loads them all at
// start), the protocol (a Play's `level` must be one of them) and the Play overlay (a choice
// row only when there are two or more). The levels are valley_04 (#388) and valley_05 (#500,
// the middle of valley_01); island_01 to island_04 and valley_01 to valley_03 left the game (their folders stay in levels/), so any other
// level a Play, a hello or a stored 'wolfram.level' names is not one of them and falls back to
// DEFAULT_LEVEL, with no error. Today's lobby (server/lobby.js, the battle page alone) starts the
// match on the level its first player asks for; the journey's server chooses one a battle (server/journey/manager.js levelFor).
// Pure, no browser or Node APIs.
//
// A welcome naming another level than the page shows moves the page there (client.js onLevel;
// online_game.js reloads with ?level=).
//
// The old start screen showed one card per level (gone with #283: one level, no choice); the
// entries stay for the battle line of J06 and J07 and for tools: `title` the level's proper name, `label` its size as a note, `blurb` what it
// means for a match in plain words, and the picture from above at levelPicture(name) (made by
// tools/level_pictures.mjs, never by the Blender build). A new level is one more entry here,
// one more picture, and the server's level list (server/main.js loads LEVELS).

export const LEVELS = [
  { name: 'valley_04', label: 'Small', title: 'Dry River', blurb: 'A shot-up village on a dry riverbed, green on one bank and desert on the other. One road through it, a way round it on either side, with shelter on the flanks.' },
  { name: 'valley_05', label: 'Small', title: 'Three Roads', blurb: 'Grassland in the west, desert in the east and a dry riverbed between them. Three roads cross it, the middle one through a shot-up village.' },
];
export const DEFAULT_LEVEL = 'valley_04'; // Small
/** The only level of an app that does not say which ones it has (#500, a bundle from before valley_05). */
export const FIRST_LEVEL = 'valley_04';
/** Levels that left the choice (#221, #293, #357, #388): their folders stay, but only a sandbox or debug page opens them by ?level. */
export const RETIRED_LEVELS = ['island_01', 'island_02', 'island_03', 'island_04', 'valley_01', 'valley_02', 'valley_03'];
export const LEVEL_KEY = 'wolfram.level';

/** The level's picture from above (tools/level_pictures.mjs), as a page-relative address. */
export function levelPicture(name) {
  return `assets/levels/${name}.jpg`;
}

/** The ground of the small map (ui/small_map.js), the level's field straight from above in a few flat tones (tools/level_pictures.mjs --map). */
export function levelMapPicture(name) {
  return `assets/levels/${name}_map.jpg`;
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
 * The level folder the page opens: ?level when given (any folder, for the sandbox and tests; a
 * retired level (island_01 to island_04, valley_01 to valley_03) only on a ?sandbox or ?debug page, so an old bookmark
 * of the online page opens the valley); else the sandbox's own default; else the device's last
 * choice; else DEFAULT_LEVEL.
 */
export function pageLevel(params, storage, sandboxDefault) {
  const asked = params.get('level');
  if (asked && !(RETIRED_LEVELS.includes(asked) && !params.has('sandbox') && !params.has('debug'))) return asked;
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
