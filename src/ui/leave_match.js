// [Leave the battle] (J08h, J08i; #280, before that polish task 13 and #176): a steel plate at the foot of the settings sheet's Game tab. It shows
// while this page holds a seat (waiting, playing or on the end screen). A tap opens the question over the battle: "Leave the battle?" with [Stay], the
// yellow button, first, and [Leave]. Closing the question (a tap beside it, Escape) is [Stay]: the wrong tap costs nothing. [Leave] sends {type: 'leave'}
// (online_game.js leave; what the server then does is in server/lobby.js `leave`: the leaver loses, the other player wins), and the welcome that
// answers brings the hangar back (on the battle page alone, ?journey=0, the page watches the island). A send that failed (offline) says so in the question and it stays; a seat
// that was already gone when [Leave] was tapped just closes it.
// The sentence about parts is the journey's (parts exist only there, J08i): `parts` adds it. leaveRowModel and afterLeave are pure (Node tests);
// createLeaveRow is DOM only.

import { plate, dialog } from './steel.js';

export const LEAVE_TEXT = {
  label: 'Leave the battle',
  title: 'Leave the battle?',
  ask: 'You lose this battle and cannot come back to it.',
  parts: ' You keep the parts you earned with your damage.', // behind the journey switch
  stay: 'Stay',
  confirm: 'Leave',
  failed: 'Not connected. Try again in a moment.',
};

/** What the row shows: {hidden, failed}. */
export function leaveRowModel({ seated = false, failed = false } = {}) {
  // `failed`: the last [Leave] could not be sent (offline); a lost seat is `seated` false, not a failure
  return { hidden: !seated, failed: seated && failed };
}

/** What the question does after [Leave]: {failed, close} from leave()'s answer ('sent' | 'not-seated' | 'offline'). */
export function afterLeave(result) {
  if (result === 'offline') return { failed: true, close: false };
  return { failed: false, close: true }; // sent, or the seat was gone already (the row hides itself)
}

/** The question's words: the journey adds the parts. */
export const leaveQuestion = ({ parts = false, failed = false } = {}) => LEAVE_TEXT.ask + (parts ? LEAVE_TEXT.parts : '') + (failed ? ` ${LEAVE_TEXT.failed}` : '');

/**
 * @param {{seated: () => boolean, leave: () => 'sent' | 'not-seated' | 'offline', closeSheet: () => void, parts?: boolean}} opts
 * @returns {{element: HTMLElement, refresh(): void, sync(): void, ask(): void, stay(): void, isAsking(): boolean}}
 *   refresh: the sheet opens; sync: follow the lobby (a seat lost while the question is up closes it)
 */
export function createLeaveRow({ seated, leave, closeSheet, parts = false }) {
  const row = document.createElement('div');
  row.className = 'sheet-leave-row';
  let open = null; // the question, while it is up
  const stay = () => { open?.close(); open = null; };
  function ask(failed = false) {
    stay();
    closeSheet(); // the battle behind it, as in the picture
    const text = leaveQuestion({ parts, failed });
    open = dialog({
      title: LEAVE_TEXT.title, text, onClose: stay,
      actions: [
        plate({ label: LEAVE_TEXT.stay, tone: 'yellow', onTap: stay }),
        plate({ label: LEAVE_TEXT.confirm, tone: 'steel', onTap: () => {
          const next = afterLeave(leave());
          if (next.close) stay(); else { open.text.textContent = leaveQuestion({ parts, failed: true }); }
        } }),
      ],
    });
  }
  row.append(plate({ label: LEAVE_TEXT.label, tone: 'steel', onTap: () => ask() }));
  const show = () => { row.hidden = leaveRowModel({ seated: seated() }).hidden; };
  show();
  return {
    element: row,
    refresh: show,
    sync() { if (!seated()) stay(); show(); },
    ask: () => ask(),
    stay,
    isAsking: () => open !== null,
  };
}
