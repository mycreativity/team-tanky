// GET /admin/api/<part> for the control room (#461), with Authorization: Bearer ADMIN_TOKEN like publishing. The parts: admin_numbers.js,
// and `now`: who plays at this moment, from memory. One request reads at a time, whatever a browser sends.
import { replyJson } from './game_log.js';
import { askOf, createNumbers } from './admin_numbers.js';
import { tokenOk } from './rules_store.js';

const MAX_WAITING = 40;

/** `live()`: the answer to `now`. Returns (req, res) => true when the path is ours. */
export function createAdminApi({ db, token, catalog, live, release = null, now = Date.now, log = () => {} }) {
  const numbers = db ? createNumbers(db, { catalog, now, release }) : {};
  let line = Promise.resolve(), waiting = 0;

  return (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { return false; }
    const part = /^\/admin\/api\/(.+)$/.exec(url.pathname)?.[1];
    if (part !== 'now' && !(part && Object.hasOwn(numbers, part)) && !(part && !db && /^(overview|players\/|battles\/|logs\/|crashes\/|alerts\/|controls\/|changes\/|releases\/)/.test(part))) return false;
    const reply = (status, body) => { if (!res.headersSent && !res.destroyed) replyJson(req, res, status, body); };
    if (req.method !== 'GET') reply(405, { error: 'GET only' });
    else if (!token) reply(503, { error: 'the control room is closed: the server has no ADMIN_TOKEN of at least 32 characters' });
    else if (!tokenOk(req.headers.authorization, token)) reply(401, { error: 'wrong token' });
    else if (part === 'now') { let at = null; try { at = live(); } catch (err) { log(`admin: now not read: ${err.message}`); } if (at) reply(200, { ...at, release }); else reply(500, { error: 'these numbers could not be read' }); }
    else if (!db) reply(503, { error: 'the server has no database' });
    else if (waiting >= MAX_WAITING) reply(429, { error: 'too many questions at once' });
    else {
      const ask = askOf(url.searchParams), game = Number(url.searchParams.get('game')), battle = url.searchParams.get('battle');
      Object.assign(ask, { game: Number.isInteger(game) && game > 0 && game < 2 ** 31 ? game : 0, battle: /^[\w-]{1,64}$/.test(battle ?? '') ? battle : null, search: url.searchParams });
      waiting++;
      line = line.then(async () => {
        if (res.destroyed) return; // the page went on already
        const body = await numbers[part](ask);
        if (body) reply(200, body); else reply(404, { error: 'not there' });
      }).catch((err) => { log(`admin numbers not read (${part}): ${err.code ?? err.message}`, 'admin.failed', { err, part }); reply(500, { error: 'these numbers could not be read' }); }).finally(() => { waiting--; });
    }
    return true;
  };
}
