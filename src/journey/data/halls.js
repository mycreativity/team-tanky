// Which halls the HQ menu of a battle offers (#452, the owner's choice of 23 December 2026): only those that make something of the player's
// loadout. Everybody starts with units on wheels alone, and a tracked hall with an empty menu is money thrown away. It is a rule of the menu, not of
// the battle: the server refuses nothing (such a hall gives no advantage, and an older app still shows both), and the computer builds by the same
// makesAt already. The menu is src/ui/build_mode.js (J08ak); src/net/online_game.js and src/ui/sandbox_build.js ask hallOffered.
import { makesAt } from '../../sim/loadout.js';

const HALLS = ['extWheeled', 'extTracked']; // the HQ's halls (src/sim/structures.js isExtension), in the menu's order

/**
 * The halls to show, in the game's order. `loadout` as the battle has it (the full state's; null: every unit is allowed, so every hall);
 * `built`: the kinds of the halls this side has already, standing or rising: those stay, whatever the loadout.
 */
export const hallsShown = (loadout, built = []) => HALLS.filter((hall) => built.includes(hall) || makesAt(loadout, hall));

/** Whether hall `kind` has a tile in the menu of `side`, whose buildings are among `structures` [{side, kind}]. */
export const hallOffered = (kind, loadout, structures, side) => makesAt(loadout, kind) || structures.some((s) => s.side === side && s.kind === kind);
