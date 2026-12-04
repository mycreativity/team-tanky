// The route-search budget of a match: at most PLANS_PER_STEP long route searches (A* over the
// navigation grid) per step, over all tanks, taken in turns. One search over a big island can
// cost several milliseconds, and many tanks can want one in the same step (a group attack
// order, eight chasers, a wreck cutting several routes), so the rest wait their turn.
//
// What asks (askPlan): a chase plan (combat.js, attack orders included: orderAttack itself
// plans nothing) and a tank planning its route again after it lost sight of its path or got
// out of blocked ground (drive.js). Not counted: the player's move orders (orderMove answers
// at once, as before), the short plans of giving way (match.js) and of braking to a stop
// (stopSoon, a few metres).
//
// Turns: a tank that is refused joins the queue (once). While the queue is not empty only its
// head gets the budget, so the tanks are served in the order they asked, whatever their ids.
// A head that does not ask in a step (it no longer needs a plan) leaves the queue at the end
// of that step. The queue lives on the match (`match.plans`), so several matches in one
// process do not share it, and it is part of the deterministic state.

export const PLANS_PER_STEP = 1;

/** A match's budget: {left, queue: [tank ids]}. */
export function createPlans() {
  return { left: 0, queue: [] };
}

/** At the start of a step: the budget is refilled; ids of tanks no longer live leave the queue. */
export function startPlans(match) {
  const p = match.plans;
  p.left = PLANS_PER_STEP;
  if (p.queue.length) p.queue = p.queue.filter((id) => match.tanks.some((t) => t.id === id && t.hp > 0));
}

/** True when `tank` may run a route search now (and uses up the budget); else it waits its turn. */
export function askPlan(match, tank) {
  const p = match.plans;
  if (p.left > 0 && (p.queue.length === 0 || p.queue[0] === tank.id)) {
    p.left--;
    if (p.queue[0] === tank.id) p.queue.shift();
    return true;
  }
  if (!p.queue.includes(tank.id)) p.queue.push(tank.id);
  return false;
}

/** At the end of a step: a head of the queue that did not ask (the budget is unused) leaves it. */
export function endPlans(match) {
  const p = match.plans;
  if (p.left > 0 && p.queue.length) p.queue.shift();
}
