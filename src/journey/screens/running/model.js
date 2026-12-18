// What J03f (your battle is still running, #279) says, without DOM, and the question before giving up.

import { RULES } from '../../../sim/rules.js';
import { clock } from '../search/model.js';

/** Seconds left of a battle that had run `elapsed` seconds `since` seconds ago. */
export const leftOf = (battle, since = 0) => Math.max(0, RULES.matchTime - (battle?.elapsed ?? 0) - since);

/** "You against Kestrel_77, 6:12 to go. Your units keep fighting." */
export const runningText = (battle, since = 0) => `You against ${battle?.foe?.name ?? 'your opponent'}, ${clock(leftOf(battle, since))} to go. Your units keep fighting.`;

export const RUNNING = { title: 'Your battle is still running', back: 'Back to battle', giveUp: 'Give up' };
// J08i's words (src/ui/leave_match.js), for a battle the player is not in: giving up is a defeat; the parts stay
export const GIVE_UP = { title: 'Give up the battle?', text: 'You lose this battle and cannot come back to it. You keep the parts you earned with your damage.', keep: 'Keep fighting', confirm: 'Give up' };
