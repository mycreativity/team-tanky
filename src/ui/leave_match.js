// The settings sheet's [Leave match] row (polish task 13; #176: in the sheet's footer, every mode, the sandbox too). It shows while this page
// holds a seat (waiting, playing or on the end screen). A tap asks first: the row turns into
// "Leave this match?" with [Stay] and [Leave]; [Leave] sends {type: 'leave'}
// (online_game.js leave; what the server then does is in server/lobby.js `leave`), closes the
// sheet, and the welcome that answers brings the start screen back. Opening the sheet again
// starts from the plain row. The row follows the lobby while the sheet is open (sync, on every
// lobby change): a seat lost meanwhile hides it. A send that failed (offline) says so and stays;
// a seat that was already gone when [Leave] was tapped just hides the row (nothing to leave).
// leaveRowModel is pure (Node tests); createLeaveRow is DOM only.

export const LEAVE_TEXT = {
  label: 'Leave match',
  value: 'Leave',
  ask: 'Leave this match?',
  stay: 'Stay',
  confirm: 'Leave',
  failed: 'Not connected. Try again in a moment.',
};

/** What the row shows: {hidden, asking, label, failed}. */
export function leaveRowModel({ seated = false, asking = false, failed = false } = {}) {
  // `failed`: the last [Leave] could not be sent (offline); a lost seat is `seated` false, not a failure
  if (!seated) return { hidden: true, asking: false, label: LEAVE_TEXT.label, failed: false };
  return { hidden: false, asking, label: asking ? LEAVE_TEXT.ask : LEAVE_TEXT.label, failed: asking && failed };
}

/** What the row does after [Leave]: {asking, failed, close} from leave()'s answer ('sent' | 'not-seated' | 'offline'). */
export function afterLeave(result) {
  if (result === 'sent') return { asking: false, failed: false, close: true };
  if (result === 'offline') return { asking: true, failed: true, close: false };
  return { asking: false, failed: false, close: false }; // not seated any more: the row hides itself
}

/**
 * @param {{seated: () => boolean, leave: () => 'sent' | 'not-seated' | 'offline', closeSheet: () => void}} opts
 * @returns {{element: HTMLElement, refresh(): void, sync(): void}}
 *   refresh: the plain row again (the sheet opens); sync: follow the lobby, keeping the question
 */
export function createLeaveRow({ seated, leave, closeSheet }) {
  const row = document.createElement('div');
  row.className = 'sheet-leave';
  const label = document.createElement('span');
  label.className = 'sheet-label';
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'sheet-leave-open';
  open.textContent = LEAVE_TEXT.value;
  const stay = document.createElement('button');
  stay.type = 'button';
  stay.className = 'sheet-leave-stay';
  stay.textContent = LEAVE_TEXT.stay;
  const confirm = document.createElement('button');
  confirm.type = 'button';
  confirm.className = 'sheet-leave-confirm';
  confirm.textContent = LEAVE_TEXT.confirm;
  const note = document.createElement('span');
  note.className = 'sheet-leave-note';
  note.textContent = LEAVE_TEXT.failed;
  const buttons = document.createElement('span');
  buttons.className = 'sheet-leave-buttons';
  buttons.append(open, stay, confirm);
  row.append(label, buttons, note);

  let asking = false, failed = false;
  function show() {
    const m = leaveRowModel({ seated: seated(), asking, failed });
    row.hidden = m.hidden;
    label.textContent = m.label;
    open.hidden = m.asking;
    stay.hidden = confirm.hidden = !m.asking;
    note.hidden = !m.failed;
  }
  open.addEventListener('click', () => { asking = true; failed = false; show(); confirm.focus({ preventScroll: true }); });
  stay.addEventListener('click', () => { asking = false; failed = false; show(); });
  confirm.addEventListener('click', () => {
    const next = afterLeave(leave());
    asking = next.asking; failed = next.failed;
    if (next.close) closeSheet();
    show();
  });
  show();
  return {
    element: row,
    refresh() { asking = false; failed = false; show(); },
    sync() { if (!seated()) { asking = false; failed = false; } show(); },
  };
}
