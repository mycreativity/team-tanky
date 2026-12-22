// Back in a battle (#280, the plan's "back in a battle opens J08i"): Android's back button, the browser's back and Escape (when no sheet or
// question is open) open the question "Leave the battle?"; back again, or Stay, closes it. Back never leaves the battle by itself.
// How: while a battle runs the page holds one extra history entry (the guard), carrying the journey router's own step number, so the router sees
// a pop onto it as "nothing moved". A pop that lands before the guard is a back press: backAction says what it does, and the guard is made again.
// backAction is pure (tests/lost_connection.test.js holds its test); createBattleBack is the thin DOM layer.

/** What a back press or Escape does: 'ask' (open the question), 'stay' (close it) or null (not in a battle, or something else is open). */
export function backAction({ running, asking, blocked = false, modal = false }) {
  if (!running || modal) return null; // modal: the lost-connection question is up; it has its own button
  if (asking) return 'stay';
  return blocked ? null : 'ask';
}

/**
 * @param {{history: object, doc: EventTarget, running: () => boolean, asking: () => boolean, ask: () => void, stay: () => void,
 *   blocked: () => boolean, modal: () => boolean}} env history: platform/page_history.js, shared with the journey's router; blocked: a sheet or How to play is open (Escape leaves them be); modal: the lost-connection question is open (back and Escape do nothing)
 * @returns {{sync(): void}} sync: call after every lobby change (the guard is made while a battle runs)
 */
export function createBattleBack({ history, doc, running, asking, ask, stay, blocked, modal = () => false }) {
  let armed = false;
  function sync() {
    if (!running() && armed) { armed = false; try { history.back(); } catch { /* nothing to go back to */ } return; } // no battle on screen: the guard goes, or the next back would be lost; armed is false first, so its own pop does nothing
    if (running() && !armed) {
      try { history.pushState({ ...(history.state ?? {}), battleGuard: 1 }, ''); armed = true; } catch { /* no history: Escape still works */ }
    }
  }
  function act(from) {
    const what = backAction({ running: running(), asking: asking(), blocked: from === 'back' ? false : blocked(), modal: modal() });
    if (what === 'ask') { if (from === 'back') ask(); else setTimeout(ask, 0); } // after this Escape: the question's own Escape must not see it
    else if (what === 'stay') stay();
    return what;
  }
  history.onPop(() => {
    if (!armed) return;
    armed = false; // the guard was popped
    if (!running()) { history.back(); return; } // no battle on screen (parked in the hangar, or over): the guard is only a spacer, so the press goes on to the step before it
    act('back'); // a sheet open when back is pressed: the question still opens, over it; the lost-connection question: nothing
    sync();
  });
  doc.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (act('escape') === 'ask') e.preventDefault();
  }, true); // before the sheet's own Escape, so an open sheet is seen as open
  return { sync };
}
