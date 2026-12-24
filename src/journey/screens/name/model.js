// J02a and J02c (#273), without DOM: the name field. The words are the design's; the rules are the server's (src/net/journey_protocol.js
// checkName, server/journey/ask.js), so a name that passes here is not refused for its form there.

import { checkName, nameFromProfile, NAME_MIN, NAME_MAX } from '../../../net/journey_protocol.js';
import { OLD_WORDS } from '../../switches.js';

export const HELP = `${NAME_MIN} to ${NAME_MAX} letters, digits or _`;
export const CHECK_MS = 350; // a pause in the typing before the name is asked
export const WORDS = {
  refused: 'This name is not allowed.', short: 'Too short', long: 'Too long', chars: 'Only letters, digits and _',
  offline: 'No connection. Trying again…', maintenance: 'Back in a moment. We are working on the game.',
  timeout: 'The server did not answer. Trying again…', rate: 'Too many tries. Wait a minute.', server: 'Something went wrong on the server. Try again in a minute.', old: OLD_WORDS,
};
export const takenWords = (name) => `${name} is taken. How about one of these?`;
const WAITING = new Set(['offline', 'timeout', 'maintenance', 'old']); // they are tried again when the connection is back

/** A name from today's game ('wolfram.profile'), in the form of the journey; null when there is none that fits. */
export function nameFromStorage(storage) {
  try {
    const name = nameFromProfile(JSON.parse(storage?.getItem('wolfram.profile') ?? 'null')?.name);
    return checkName(name).name ?? null;
  } catch { return null; }
}

/** The state of the field as the screen draws it. status: 'idle' | 'form' | 'checking' | 'free' | 'taken' | 'trouble'. */
const state = (status, over = {}) => ({ status, message: '', names: [], canNext: status === 'free', ...over });

/** The state a server error puts the field in. `names`: the three free ones that come with 'taken'. */
export function afterError(error, { name = '', names = [] } = {}) {
  if (error === 'taken') return state('taken', { message: takenWords(name), names: names.slice(0, 3) });
  if (error === 'refused' || error === 'short' || error === 'long' || error === 'chars' || error === 'bad') return state('form', { message: WORDS[error] ?? WORDS.chars });
  return state('trouble', { message: WORDS[error] ?? WORDS.server, waiting: WAITING.has(error) });
}

/**
 * The field's brain. input(text) shows the form at once (too short, wrong letters) and asks the server after a pause; the last answer wins,
 * so a slow answer for 'Mart' never lands on 'Marten'. Next is allowed only when the text now in the field is the one that was found free.
 *   const field = createNameField({check: (name) => Promise<answer>, onChange(state), delay, timer})
 *   field.input(text, {now: true})   field.recheck()   field.apply(error, answer)   field.state   field.name   field.destroy()
 */
export function createNameField({ check, onChange = () => {}, delay = CHECK_MS, timer = { set: (fn, ms) => setTimeout(fn, ms), clear: (t) => clearTimeout(t) } }) {
  let seq = 0, wait = null, text = '', current = state('idle');
  const show = (next) => { current = next; onChange(next); };
  const stop = () => { if (wait !== null) { timer.clear(wait); wait = null; } };

  async function ask(mine, name) {
    let answer;
    try { answer = await check(name); } catch { answer = { ok: false, error: 'offline' }; }
    if (mine !== seq) return; // typed on since: this answer is about an older text
    if (answer?.ok && answer.free) show(state('free'));
    else show(afterError(answer?.error ?? 'server', { name, names: answer?.names }));
  }
  function run(now) {
    stop();
    const mine = ++seq;
    const trimmed = text.trim();
    if (!trimmed) { show(state('idle')); return; }
    const form = checkName(trimmed);
    if (form.error) { show(afterError(form.error)); return; }
    show(state('checking'));
    if (now) ask(mine, form.name);
    else wait = timer.set(() => { wait = null; ask(mine, form.name); }, delay);
  }
  return {
    input(next, { now = false } = {}) { text = next; run(now); },
    /** Ask again (the connection came back, or the wait is over). Does nothing for a text that is not a form-right name. */
    recheck() { if (current.status === 'trouble' && current.waiting) run(true); },
    /** What the ask that went with Next answered, for the name that was SENT: ignored when the field has moved on, and never cancels a newer check. */
    apply(error, answer, sent) {
      if (sent !== undefined && sent !== text.trim()) return;
      seq++; stop(); // the same text: a check that is still on its way says no more than this
      show(afterError(error, { name: sent ?? text.trim(), names: answer?.names }));
    },
    get state() { return current; },
    get name() { return checkName(text).name ?? null; },
    destroy() { seq++; stop(); },
  };
}
