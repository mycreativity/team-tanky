// Controls (#467, A10): switches of the live game that work at once, without a release or a restart. Kept in `settings`, key 'controls': only
// what the owner changed; the rest is what the server was started with. They count for new battles: a battle that runs notices nothing.
//   wait  seconds before the computer steps in for who searches alone (and up to WAIT_MORE more, by chance)
//   cap   most battles at once, null: no limit. Who searches then waits in line, as with BATTLE_CAP.
//   logs  the log lines and crash reports of the control room (log_book.js)
import { settingOf } from './alerts.js';

const SETTING = 'controls', AGAIN_MS = 10000;
export const WAIT_MORE = 10;
const RIGHT = {
  wait: (v) => Number.isInteger(v) && v >= 5 && v <= 120,
  cap: (v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 10000),
  logs: (v) => typeof v === 'boolean',
};
/** What is right of a stored value: one that is not known or not right (any more) is left out. */
const cleaned = (value) => Object.fromEntries(Object.entries(value ?? {}).filter(([k, v]) => Object.hasOwn(RIGHT, k) && RIGHT[k](v)));

/** `start`: the values without the owner; `apply(changed)`: puts what the owner set into the game. */
export function createControls({ db, start, apply, log = () => {}, again = AGAIN_MS }) {
  let own = {}, timer = null, closed = false, turn = 0;
  const use = (next) => { turn++; own = next; apply(own); };
  return {
    get values() { return { ...start, ...own }; },
    /** What the owner set, from the database; tried again until it is read: a brake must not be forgotten by a restart. */
    async load() {
      const mine = turn;
      try { const read = cleaned(await settingOf(db, SETTING)); if (mine === turn && !closed) use(read); } catch (err) {
        log(`the controls are not read yet: ${err.code ?? 'no connection'}`);
        if (!closed) { timer = setTimeout(() => this.load(), again); timer.unref(); }
      }
    },
    /** The doer `control` of admin_act.js: {set: {wait?, cap?, logs?}}. */
    set: async ({ set }, { db: on, now }) => {
      if (!set || typeof set !== 'object' || Array.isArray(set) || !Object.keys(set).length || Object.keys(cleaned(set)).length !== Object.keys(set).length) return { error: 'that is not a value of this switch' };
      const stored = cleaned(await settingOf(on, SETTING)), was = { ...start, ...stored }, next = { ...stored, ...set };
      const changed = Object.keys(set).filter((k) => was[k] !== set[k]);
      if (!changed.length) return { error: 'nothing is changed' };
      await on.query('INSERT INTO settings (key, at, value) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET at = excluded.at, value = excluded.value', [SETTING, new Date(now()), JSON.stringify(next)]);
      return { subject: 'controls', data: Object.fromEntries(changed.map((k) => [k, { from: was[k], to: set[k] }])), after: () => use(next) };
    },
    close() { closed = true; clearTimeout(timer); },
  };
}
