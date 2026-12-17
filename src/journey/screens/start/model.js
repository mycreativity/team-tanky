// How the game opens (#273), without DOM: which screen comes first, and which comes next in the first start. The server's player says how far
// the first start is (`setup`: 'name' | 'look' | 'done'), so a game that was closed half way goes on where it stopped.

export const STEPS = { name: 'name', look: 'first_look' }; // setup -> route

/** The route that goes with `player.setup`; 'hangar' when it is done (or the setup is one we do not know: never trap a player). */
export const routeOfSetup = (setup) => STEPS[setup] ?? 'hangar';

/**
 * What the opening shows, from the store's state:
 *   {route}   the first screen
 *   {wait}    'loading' (J00a goes on) | 'offline' | 'maintenance' (J00c): nothing to decide yet
 * A player kept on the device draws the hangar before the socket answers (store.js). But a first start that is not done is decided by
 * the server's word only, so a cached 'name' never opens a screen the server has long left behind.
 */
export function opening({ conn, player }) {
  if (player && player.setup === 'done') return { route: 'hangar' };
  if (conn === 'online') return { route: player ? routeOfSetup(player.setup) : 'start' };
  if (conn === 'offline' || conn === 'maintenance') return { wait: conn };
  return { wait: 'loading' };
}

/** After a step of the first start: where the player goes next. */
export const after = (player) => routeOfSetup(player?.setup);
