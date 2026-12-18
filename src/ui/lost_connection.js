// A lost connection in the battle (J08j, #280). The page tries again by itself (net/client.js). A blip is nothing: after SHOW_AFTER_MS without a
// connection the question "Connection lost" goes up, with the seconds left to come back and a way to the hangar; when the connection returns it goes
// away by itself and the battle goes on, without a tap. After LIMIT_MS, or with the button, the player goes to the hangar (the journey: J03f says the
// battle still runs; on the battle page alone, ?journey=0, the page watches the island). The seat stays free for the player until the battle ends, so nothing is given up here.
// lostView is pure (Node tests, tests/lost_connection.test.js); createLostConnection is DOM only.

import { plate, dialog } from './steel.js';

export const SHOW_AFTER_MS = 3000; // a shorter loss shows nothing
export const LIMIT_MS = 60000; // then to the hangar by itself

export const LOST_TEXT = {
  title: 'Connection lost',
  back: (left) => `Getting you back in, ${left} left. Your units keep fighting.`,
  hangar: 'From the hangar you can still come back.',
  menu: 'From the menu you can still come back.',
  button: 'To the hangar',
  buttonMenu: 'To the menu',
};

/** `m:ss`, from whole seconds. */
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** What the question shows for a connection that has been down `downMs` (null: it is up): {visible, left (seconds, whole), over}. */
export function lostView(downMs) {
  if (downMs === null || !(downMs >= 0)) return { visible: false, left: 0, over: false };
  const left = Math.max(0, Math.ceil((LIMIT_MS - downMs) / 1000));
  return { visible: downMs >= SHOW_AFTER_MS, left, over: downMs >= LIMIT_MS };
}

/**
 * @param {{toHangar: () => void, hangar?: boolean, now?: () => number, every?: (fn: () => void, ms: number) => any, stop?: (t: any) => void}} opts
 *   toHangar: where the button and the time limit lead; hangar: the journey's words (else "the menu")
 * @returns {{set(connected: boolean): void, readonly visible: boolean}}
 *   set: the page's connection while a battle runs (call it again with true when the battle is over or the seat is gone)
 */
export function createLostConnection({ toHangar, hangar = false, now = () => performance.now(), every = (fn, ms) => setInterval(fn, ms), stop = (t) => clearInterval(t) }) {
  let since = null, timer = null, open = null, words = null, gone = false;
  const onHangar = () => { if (gone) return; gone = true; if (timer !== null) { stop(timer); timer = null; } hide(); toHangar(); };
  function show(left) {
    if (open) { words.textContent = text(left); return; }
    const bar = document.createElement('div');
    bar.className = 'bs-progress';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Reconnecting');
    bar.append(document.createElement('i'));
    open = dialog({ title: LOST_TEXT.title, text: text(left), body: bar, actions: [plate({ label: hangar ? LOST_TEXT.button : LOST_TEXT.buttonMenu, tone: 'steel', onTap: onHangar })] });
    open.element.classList.add('bs-lost');
    words = open.text;
    words.setAttribute('role', 'status');
  }
  const text = (left) => `${LOST_TEXT.back(clock(left))}\n${hangar ? LOST_TEXT.hangar : LOST_TEXT.menu}`;
  function hide() { open?.close(); open = null; words = null; }
  function tick() {
    if (since === null) return;
    const v = lostView(now() - since);
    if (v.over) { onHangar(); return; }
    if (v.visible) show(v.left); else hide();
  }
  return {
    get visible() { return open !== null; },
    set(connected) {
      if (connected) {
        since = null; gone = false;
        if (timer !== null) { stop(timer); timer = null; }
        hide();
        return;
      }
      if (since !== null) return;
      since = now();
      timer = every(tick, 250);
    },
  };
}
