// Controls (#467, A10): switches of the live game that work at once, without a release or a restart. Kept in `settings`, key 'controls': only
// what the owner changed; the rest is what the server was started with. They count for new battles: a battle that runs notices nothing.
//   wait  seconds before the computer steps in for who searches alone (and up to WAIT_MORE more, by chance)
//   cap   most battles at once, null: no limit. Who searches then waits in line, as with BATTLE_CAP.
//   logs  the log lines and crash reports of the control room (log_book.js)
// What a player sees something of (#480; switches.js makes of it what the pages get):
//   closed   null, or {at}: nobody starts a battle; `at` (ms, or null) about when it is open again. Only the owner opens it
//   message  null, or {id, text, from, until}: in the hangar of every player, from and until a time (ms, or null). A new text is a new id
//   off      the units that nobody can take into a new battle
//   ai       whether Fight the AI is there
//   oldest   null, or the release that a page must have at least
import { settingOf } from './alerts.js';
import { isLoadoutKind } from '../src/sim/loadout.js';

const SETTING = 'controls', AGAIN_MS = 10000;
export const WAIT_MORE = 10;
export const MESSAGE_MAX = 120;
const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v), time = (v) => v === undefined || v === null || (Number.isSafeInteger(v) && v > 0 && v < 8e15);
const RIGHT = {
  wait: (v) => Number.isInteger(v) && v >= 5 && v <= 120,
  cap: (v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 10000),
  logs: (v) => typeof v === 'boolean',
  closed: (v) => v === null || (isPlain(v) && time(v.at)),
  message: (v) => v === null || (isPlain(v) && typeof v.text === 'string' && v.text.trim().length > 0 && v.text.length <= MESSAGE_MAX && time(v.from) && time(v.until) && !(v.from && v.until && v.until <= v.from)),
  off: (v) => Array.isArray(v) && v.every((k) => typeof k === 'string' && isLoadoutKind(k)) && new Set(v).size === v.length,
  ai: (v) => typeof v === 'boolean',
  oldest: (v) => v === null || (typeof v === 'string' && /^[0-9a-f]{7}$/.test(v)),
};
/** The value as it is kept: only the fields that are known. */
const KEEP = {
  closed: (v) => v && { at: v.at ?? null },
  message: (v) => v && { id: v.id ?? null, text: v.text.trim(), from: v.from ?? null, until: v.until ?? null },
  off: (v) => [...v].sort(),
};
export const NO_SWITCH = Object.freeze({ closed: null, message: null, off: Object.freeze([]), ai: true, oldest: null });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** What is right of a stored value: one that is not known or not right (any more) is left out. */
const cleaned = (value) => Object.fromEntries(Object.entries(value ?? {}).filter(([k, v]) => Object.hasOwn(RIGHT, k) && RIGHT[k](v)).map(([k, v]) => [k, KEEP[k] ? KEEP[k](v) : v]));

/** `start`: the values without the owner; `apply(changed)`: puts what the owner set into the game; `first()`: the units of a new player. */
export function createControls({ db, start, apply, first = () => [], log = () => {}, again = AGAIN_MS }) {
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
    /** The doer `control` of admin_act.js: {set: {one or more of RIGHT}}. */
    set: async ({ set }, { db: on, now }) => {
      if (!set || typeof set !== 'object' || Array.isArray(set) || !Object.keys(set).length || Object.keys(cleaned(set)).length !== Object.keys(set).length) return { error: 'that is not a value of this switch' };
      set = cleaned(set);
      if (set.off && first().length && first().every((k) => set.off.includes(k))) return { error: 'a new player would have no unit left: leave one of the first rank on' };
      if (set.message?.until && set.message.until <= now()) return { error: 'that message would be over already' };
      if (set.message) set.message.id = now();
      if (set.oldest && !(await on.query('SELECT 1 FROM releases WHERE id = $1', [set.oldest])).length) return { error: 'that version is not known' };
      const stored = cleaned(await settingOf(on, SETTING)), was = { ...start, ...stored }, next = { ...stored, ...set };
      const changed = Object.keys(set).filter((k) => !same(was[k], set[k]));
      if (!changed.length) return { error: 'nothing is changed' };
      await on.query('INSERT INTO settings (key, at, value) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET at = excluded.at, value = excluded.value', [SETTING, new Date(now()), JSON.stringify(next)]);
      return { subject: 'controls', data: Object.fromEntries(changed.map((k) => [k, { from: was[k], to: set[k] }])), after: () => use(next) };
    },
    close() { closed = true; clearTimeout(timer); },
  };
}
