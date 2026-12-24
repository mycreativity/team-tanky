// What the players see of the owner's switches (#480), made from the values of controls.js. Every page in the journey gets it in its welcome and,
// after a change, as a push; a page in a battle gets it when the battle is over (journey/index.js): nothing is sent in a battle.
//
//   Switches {closed: null | {at}, message: null | {id, text}, off: [kind], ai, old}   `at` in ms, null when no time was given or it has passed;
//                                                                                      `old`: this page is older than the oldest version that may play
//
// The times are the server's: a message comes and goes here, by one timer to the next moment something changes, so no page needs a timer or a right clock.
//
// The version. A page says which files it has: the commit on the website, 'app <id of its files>' in the app (src/perf/page_facts.js), as in `releases`.
//   '' (it cannot tell) and 'dev' may play, and so may who runs what this server hands out, whatever the table says: an update must always help.
//   A page that says nothing at all is from before #480. One that the table does not know is too old. A database that fails keeps nobody out.
import { NO_SWITCH } from './controls.js';

const FAR = 2 ** 31 - 1; // the longest a timer can be

export function createSwitches({ db = null, release = null, app = async () => null, now = Date.now, changed = () => {}, log = () => {} } = {}) {
  let own = NO_SWITCH, timer = null, ages = new Map(); // version -> Promise of whether it is too old, for this `oldest`

  /** The next moment that something comes or goes by itself. */
  function wait() {
    clearTimeout(timer);
    const t = now(), next = Math.min(...[own.closed?.at, own.message?.from, own.message?.until].filter((x) => x > t));
    if (!Number.isFinite(next)) return;
    timer = setTimeout(() => { wait(); changed(); }, Math.min(FAR, next - t));
    timer.unref?.();
  }
  async function older(v) {
    if (v === release || v === await app().catch(() => null)) return false;
    const [r] = await db.query('SELECT (SELECT max(at) FROM releases WHERE id = $1 OR app = $1) AS at, (SELECT at FROM releases WHERE id = $2) AS least', [v, own.oldest]);
    return !!r?.least && !(r.at >= r.least);
  }

  return {
    use(values) {
      const next = Object.fromEntries(Object.keys(NO_SWITCH).map((k) => [k, values[k] ?? NO_SWITCH[k]]));
      if (JSON.stringify(next) === JSON.stringify(own)) return; // another switch: the pages hear nothing
      if (next.oldest !== own.oldest) ages = new Map();
      own = next;
      wait();
      changed();
    },
    get closed() { return own.closed !== null; },
    get ai() { return own.ai; },
    get off() { return own.off; },
    view(old = false) {
      const t = now(), { closed, message: m } = own;
      return { closed: closed && { at: closed.at > t ? closed.at : null }, message: m && !(m.from > t) && !(m.until && m.until <= t) ? { id: m.id, text: m.text } : null, off: own.off, ai: own.ai, old };
    },
    /** Whether a page of version `v` is too old (see above). */
    async tooOld(v) {
      if (!own.oldest || !db || v === '' || v === 'dev') return false;
      if (v === undefined) return true;
      if (!ages.has(v)) {
        if (ages.size > 500) ages.clear(); // versions are what pages say: anything
        const kept = ages;
        kept.set(v, older(v).catch((err) => { kept.delete(v); log(`a version was not checked: ${err.code ?? err.name}`); return false; }));
      }
      return ages.get(v);
    },
    close() { clearTimeout(timer); },
  };
}
