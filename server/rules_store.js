// Published balance rules (t39): the ?admin page publishes a diff of RULES (src/sim/rules_diff.js);
// every publish is a version {id, time, note, diff} in the table `published` (server/db.js, #333), an append-only list;
// a revert is a new version holding an old diff. The lobby applies the latest to every NEW match.
// The versions are kept in memory too, so the game never waits for the database: load() reads them, and is tried again until it worked.
// The oldest versions beyond MAX_VERSIONS are dropped so GET /admin/api/rules stays small.
// On load, paths a stored version no longer allows are stripped (logged), not the version.
// Money scale (issue #32): every version is stored with `moneyScale` (RULES' MONEY_SCALE). A version without it was published before the
// money went x1000: on load its money amounts are multiplied by 1000 (rules_diff.js migrateDiff, logged) and it gets the marker, so an
// old published Jackal price of 150 plays as 150K, never as 150 (everything 1000 times cheaper). An old income override is dropped
// instead (owner, D2): the new default applies. A POST must say `moneyScale` (an admin tab opened before the deploy would publish old
// prices): else 409.

import crypto from 'node:crypto';
import { RULES, MONEY_SCALE } from '../src/sim/rules.js';
import { checkDiff, isObj, migrateDiff } from '../src/sim/rules_diff.js';

export const MAX_VERSIONS = 500;
/** The 409 answer to a publish that was made on another version than the one that is live now (#462): it would undo what came in between. */
export const NEWER = 'another version was published meanwhile: look at the changes again';
/** The 409 answer to a publish without the current money scale (an admin page loaded before a money-scale change). */
export const STALE_ADMIN = 'this admin page is out of date (the money scale changed): reload the admin page, check the numbers, then publish again';
export const MAX_NOTE = 200;
export const MAX_BODY_BYTES = 16 * 1024;
export const MIN_TOKEN_LENGTH = 32;
export const DEFAULTS = structuredClone(RULES); // the file is loaded before any match changes RULES

const RETRY_MS = 5000; // between two tries to load

/**
 * The store of `kind` in `db` (null: kept in memory only). The same store keeps the journey's progress numbers (#270,
 * server/journey/progress.js): `kind` 'progress', `defaults` what a diff changes, `check(diff, defaults)` -> {diff, problems} its own
 * limits, `migrate` false (no money scale). `onLoad()` is called when the versions came in later than the first try.
 */
export function createRulesStore({ db = null, log = () => {}, kind = 'rules', defaults = DEFAULTS, check = checkDiff, migrate = true, onLoad = () => {} } = {}) {
  const validate = (diff) => {
    if (!isObj(diff)) return { error: 'the diff must be an object' };
    const out = check(diff, defaults);
    return out.problems.length ? { error: out.problems[0] } : { diff: out.diff };
  };
  let versions = [], loaded = !db, lastId = 0, timer = null, closed = false, line = Promise.resolve();

  /** A stored row as a version, or null. */
  function toVersion(row) {
    if (!isObj(row.diff)) { log(`${kind} history: version ${row.id} dropped (its diff is not an object)`, 'published.changed', { kind, version: row.id }); return null; }
    const scale = row.money_scale;
    const raw = migrate ? migrateDiff(row.diff, scale) : row.diff; // also renames old leaves (rules_diff.js)
    if (migrate && scale !== MONEY_SCALE && JSON.stringify(raw) !== JSON.stringify(row.diff)) log(`${kind} history: version ${row.id}: money amounts scaled from ${scale} to ${MONEY_SCALE}${'income' in row.diff ? ' (its income override dropped: the default applies)' : ''}`);
    const { diff, problems } = check(raw, defaults);
    if (problems.length) log(`${kind} history: version ${row.id}: stripped ${problems.join('; ')}`, 'published.changed', { kind, version: row.id });
    return { id: row.id, time: row.at.toISOString(), note: row.note, diff, moneyScale: MONEY_SCALE };
  }

  /** Reads the versions; when that fails it is logged and tried again by itself. Resolves whether it worked. */
  async function load() {
    if (loaded) return true;
    try {
      const rows = await db.query('SELECT id, at, note, money_scale, diff FROM published WHERE kind = $1 ORDER BY id', [kind]);
      versions = rows.map(toVersion).filter(Boolean);
      loaded = true;
      return true;
    } catch (err) {
      if (closed) return false;
      log(`${kind} history not loaded: ${err.message}`, 'published.unread', { err, kind });
      timer = setTimeout(async () => { if (await load()) onLoad(); }, RETRY_MS);
      timer.unref();
      return false;
    }
  }

  async function add(diff, note, base) {
    const checked = validate(diff);
    if (checked.error) return { error: checked.error };
    if (base !== null && base !== (versions.at(-1)?.id ?? 0)) return { error: NEWER };
    const v = { id: ++lastId, time: new Date().toISOString(), note: typeof note === 'string' ? note.trim().slice(0, MAX_NOTE) : '', diff: checked.diff, moneyScale: MONEY_SCALE };
    if (db) {
      try {
        if (!loaded) throw new Error('the history is not loaded yet');
        v.id = await db.transaction(async () => {
          const [{ id }] = await db.query('SELECT coalesce(max(id), 0) + 1 AS id FROM published WHERE kind = $1', [kind]);
          await db.query('INSERT INTO published (kind, id, at, note, money_scale, diff) VALUES ($1, $2, $3, $4, $5, $6)', [kind, id, v.time, v.note, MONEY_SCALE, JSON.stringify(v.diff)]);
          await db.query('DELETE FROM published WHERE kind = $1 AND id <= $2', [kind, id - MAX_VERSIONS]);
          return id;
        });
      } catch (err) {
        log(`${kind} history not saved: ${err.message}`, 'published.failed', { err, kind });
        return { error: 'the server could not save the version' };
      }
    }
    versions = [...versions, v].sort((x, y) => x.id - y.id).slice(-MAX_VERSIONS); // two publishes at once may come back in any order
    return { version: v };
  }

  return {
    load,
    /** Whether current() is what was published, not only the defaults because the database was not there yet. */
    loaded: () => loaded,
    versions: () => versions,
    /** The latest version, or null (the defaults). */
    current: () => versions.at(-1) ?? null,
    /** Validates and stores a new version. Resolves {version} or {error}. `base`: the id it was made on (0 the defaults), refused when another one is live; null: not asked. */
    publish(diff, note = '', base = null) {
      const one = line.then(() => add(diff, note, base)); // one at a time, so `base` is compared with what came just before
      line = one.catch(() => {});
      return one;
    },
    close() { closed = true; clearTimeout(timer); },
  };
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();

/** Whether the Authorization header carries the bearer `token` (constant-time; false when no token is set). */
export const tokenOk = (header, token) => !!token && typeof header === 'string' && header.startsWith('Bearer ') && crypto.timingSafeEqual(sha(header.slice(7)), sha(token));

/**
 * The HTTP side of /admin/api/rules: handles `req` and returns true when the path is ours.
 * GET: {enabled, current, history} (no token). POST {diff, note, moneyScale, base} with `Authorization: Bearer <token>`; a missing or
 * other moneyScale than MONEY_SCALE is refused with 409 (STALE_ADMIN), so an old admin tab never publishes old-scale prices.
 * `at` another path (the journey's progress: /admin/api/progress), `scaled` false: no money scale asked. `onPublish(version, req)`.
 */
export function handleRulesRequest(req, res, { store, token, onPublish = () => {}, at = '/admin/api/rules', scaled = true }) {
  let pathname;
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { return false; }
  if (pathname !== at) return false;
  const reply = (status, body) => {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(text) });
    res.end(text);
  };
  if (req.method === 'GET') {
    reply(200, { enabled: !!token, current: store.current(), history: [...store.versions()].reverse() });
    return true;
  }
  if (req.method !== 'POST') { reply(405, { error: 'GET or POST only' }); return true; }
  // A refused request is answered at once and its body is not read: the socket is closed after the reply.
  const refuse = (status, body) => { res.setHeader('Connection', 'close'); reply(status, body); res.once('finish', () => req.destroy()); };
  if (!token) { refuse(503, { error: 'publishing is disabled: the server has no ADMIN_TOKEN of at least 32 characters' }); return true; }
  if (!tokenOk(req.headers.authorization, token)) { refuse(401, { error: 'wrong token' }); return true; }
  const declared = Number(req.headers['content-length']);
  if (declared > MAX_BODY_BYTES) { refuse(413, { error: `the request is over ${MAX_BODY_BYTES} bytes` }); return true; }
  const chunks = [];
  let size = 0, over = false;
  req.on('data', (c) => {
    if (over) return;
    size += c.length;
    if (size > MAX_BODY_BYTES) { over = true; refuse(413, { error: `the request is over ${MAX_BODY_BYTES} bytes` }); } else chunks.push(c);
  });
  req.on('error', () => {});
  req.on('end', async () => {
    if (over) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { error: 'not JSON' }); }
    if (!body || typeof body !== 'object') return reply(400, { error: 'expected {diff, note, moneyScale}' });
    // Issue #32: an admin tab opened before the money went x1000 sends no scale (or another one): its prices are 1000 times too low.
    if (scaled && body.moneyScale !== MONEY_SCALE) return reply(409, { error: STALE_ADMIN });
    const out = await store.publish(body.diff, body.note, Number.isInteger(body.base) ? body.base : null);
    if (out.error) return reply(out.error === NEWER ? 409 : out.error.startsWith('the server') ? 500 : 400, { error: out.error });
    onPublish(out.version, req);
    reply(200, { ok: true, version: out.version });
  });
  return true;
}
