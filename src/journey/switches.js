// What the owner switched (#480), as the page holds it: store.switches, from the server's view (server/switches.js). No DOM.
//   {closed: null | {at}, message: null | {id, text}, off: [kind], ai, old}
// Where a player sees it: closed J00d (the start) and J03k (the hangar), old J00e, message J03j, off J04r, ai the row in the settings (J03e).

export const NONE = Object.freeze({ closed: null, message: null, off: Object.freeze([]), ai: true, old: false });
/** The switches of a state of the store; an older server says nothing of them. */
export const switchesOf = (state) => state?.switches ?? NONE;

/** Why nothing can be asked of the server now, as the screens' SAY has the words: never 'offline' while the server answers (#498). */
export const whyNot = (conn) => (conn === 'maintenance' || conn === 'old' ? conn : 'offline');
export const OLD_WORDS = 'Update the game first.';

/** 'Open again at about 22:15.' in the player's own time, with the day when that is not today; '' when no time was given. */
export function openLine(closed, { now = Date.now(), timeZone } = {}) {
  if (!closed?.at) return '';
  const say = (at, o) => new Intl.DateTimeFormat('en-GB', { timeZone, ...o }).format(at), date = { day: 'numeric', month: 'numeric', year: 'numeric' };
  const day = say(closed.at, date) === say(now, date) ? '' : `${say(closed.at, { weekday: 'long' })} at `;
  return `Open again ${day ? `on ${day}` : 'at '}about ${say(closed.at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}.`;
}

/** The units of a loadout that can go into a battle now. */
export const usable = (loadout, state) => (loadout ?? []).filter((k) => k && !switchesOf(state).off.includes(k));

/**
 * What stands in front of the whole game now: 'closed' (J00d), 'old' (J00e) or null. `start`: the game was just opened; later the hangar says
 * itself that it is closed. `free`: the hangar, and nothing of a battle on the way, running or being looked back on. A battle that runs is never held back.
 */
export function wallOf(state, { start, free }) {
  const { closed, old } = switchesOf(state);
  if (!free || state.battle) return null;
  return start && closed ? 'closed' : old ? 'old' : null;
}

const KEY = 'wolfram.message';
/** The message to show: until the player takes it away; a new one has a new id. */
export function messageOf(state, storage) {
  const { message } = switchesOf(state);
  if (!message) return null;
  try { if (storage?.getItem(KEY) === String(message.id)) return null; } catch { /* no storage */ }
  return message;
}
export function dismiss(message, storage) { try { storage?.setItem(KEY, String(message.id)); } catch { /* it comes back at the next start */ } }
