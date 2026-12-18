// A battle against the computer and back to the hangar (#267). PROVISIONAL: today's lobby has one seat pair for everybody; #269 gives every
// battle a room and #279 makes the search, then this file goes. Pure: what the lobby says comes in, what must happen goes out.
//
// A player is never left in it: another battle in the lobby ('full'), nothing for `waitMs` after the battle came on screen ('silent'), or a
// connection that stays away for LOST_MS during the battle ('lost', also the button of J08j: hangar()) all end in back(why). A seat the lobby still
// gives us after that is given up, except after 'lost': the battle still runs and the seat stays free for the player until it ends (J08j).

export const WAIT_MS = 20000;
export const LOST_MS = 60000; // #280 (J08j): a connection that stays away this long during the battle leads to the hangar; the battle goes on meanwhile

/** `ask()` for the match, `leave()` the seat ('sent' when it was sent), `back(why)` to the hangar: why is null after a battle. */
export function createTrip({ ask, leave, back, waitMs = WAIT_MS, lostMs = LOST_MS, setTimeout: later = globalThis.setTimeout, clearTimeout: cancel = globalThis.clearTimeout }) {
  let phase = 'arriving'; // then 'asked', 'on', 'over'
  let timer = null, left = false, kept = false;
  const calm = () => { if (timer !== null) cancel(timer); timer = null; };
  const wait = (why, ms = waitMs) => { timer ??= later(() => { timer = null; end(why); }, ms); };
  function end(why = null) {
    phase = 'over';
    calm();
    kept = why === 'lost';
    back(why);
    if (why && !kept) giveUp();
  }
  function giveUp() {
    if (left) return;
    left = true; // first: leaving makes the lobby speak again
    left = leave() === 'sent';
  }
  wait('silent');
  return {
    get phase() { return phase; },
    /** The lobby's state, after every change of it: 'idle', 'waiting', 'playing', 'ended', 'full', or null before the first. */
    lobby(state) {
      if (phase === 'over') { if (!kept && (state === 'playing' || state === 'ended' || state === 'waiting')) giveUp(); else left = false; return; }
      if (state === 'full') end('full');
      else if (state === 'playing') { if (phase !== 'on') { phase = 'on'; calm(); } }
      else if (state === 'idle' && phase === 'on') end();
      else if (state === 'idle' && phase === 'arriving') { phase = 'asked'; ask(); } // the phase first: asking makes the lobby speak again
    },
    connection(up) { if (phase === 'on') { if (up) calm(); else wait('lost', lostMs); } },
    /** The button of J08j: to the hangar now, the battle still runs. */
    hangar() { if (phase !== 'over') end('lost'); },
  };
}
