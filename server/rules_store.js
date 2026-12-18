// Published balance rules (t39): the ?admin page publishes a diff of RULES (src/sim/rules_diff.js);
// every publish is a version {id, time, note, diff} kept in <dir>/history.json (an append-only list;
// a revert is a new version holding an old diff). The lobby applies the latest to every NEW match.
// Writes go to a temp file and are renamed over the old one, so a crash never leaves half a file.
// The oldest versions beyond MAX_VERSIONS are dropped so the file and GET /admin/api/rules stay small.
// A corrupt file is renamed to history.json.corrupt-<time> (logged) and the history starts empty; ids continue
// after the highest one found in it. On load, paths a stored version no longer allows are stripped (logged), not the version.
// Money scale (issue #32): every version is stored with `moneyScale` (RULES' MONEY_SCALE). A version without it was published before the
// money went x1000: on load its money amounts are multiplied by 1000 (rules_diff.js migrateDiff, logged) and it gets the marker, so an
// old published Jackal price of 150 plays as 150K, never as 150 (everything 1000 times cheaper). An old income override is dropped
// instead (owner, D2): the new default applies. The file is rewritten at the next publish, so a rollback after that needs the backup
// (README, Deploy). A POST must say `moneyScale` (an admin tab opened before the deploy would publish old prices): else 409.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { RULES, MONEY_SCALE } from '../src/sim/rules.js';
import { checkDiff, isObj, migrateDiff } from '../src/sim/rules_diff.js';

export const MAX_VERSIONS = 500;
/** The 409 answer to a publish without the current money scale (an admin page loaded before a money-scale change). */
export const STALE_ADMIN = 'this admin page is out of date (the money scale changed): reload the admin page, check the numbers, then publish again';
export const MAX_NOTE = 200;
export const MAX_BODY_BYTES = 16 * 1024;
export const MIN_TOKEN_LENGTH = 32;
export const DEFAULTS = structuredClone(RULES); // the file is loaded before any match changes RULES

/**
 * The store in `dir` (null: kept in memory only). The same store keeps the journey's progress numbers (#270, server/journey/progress.js):
 * `name` its file, `defaults` what a diff changes, `check(diff, defaults)` -> {diff, problems} its own limits, `migrate` false (no money scale).
 */
export function createRulesStore({ dir = null, log = () => {}, name = 'history.json', defaults = DEFAULTS, check = checkDiff, migrate = true } = {}) {
  const file = dir ? path.join(dir, name) : null;
  const validate = (diff) => {
    if (!isObj(diff)) return { error: 'the diff must be an object' };
    const out = check(diff, defaults);
    return out.problems.length ? { error: out.problems[0] } : { diff: out.diff };
  };
  let versions = [];
  let lastId = 0; // the highest id ever seen: ids are never reused, not even after a version was dropped or the file renamed
  if (file) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(file)) {
        const text = fs.readFileSync(file, 'utf8');
        try {
          const data = JSON.parse(text);
          if (!Array.isArray(data)) throw new Error('not a list');
          for (const v of data) {
            if (!v || !Number.isInteger(v.id)) continue;
            lastId = Math.max(lastId, v.id);
            if (!isObj(v.diff)) { log(`rules history: version ${v.id} dropped (its diff is not an object)`); continue; }
            const scale = v.moneyScale ?? 1;
            const raw = migrate ? migrateDiff(v.diff, scale) : v.diff; // also renames old leaves (rules_diff.js)
            if (migrate && scale !== MONEY_SCALE && JSON.stringify(raw) !== JSON.stringify(v.diff)) log(`rules history: version ${v.id}: money amounts scaled from ${scale} to ${MONEY_SCALE}${'income' in v.diff ? ' (its income override dropped: the default applies)' : ''}`);
            const { diff, problems } = check(raw, defaults);
            if (problems.length) log(`rules history: version ${v.id}: stripped ${problems.join('; ')}`);
            versions.push({ ...v, moneyScale: MONEY_SCALE, diff });
          }
        } catch (err) {
          for (const m of text.matchAll(/"id"\s*:\s*(\d+)/g)) lastId = Math.max(lastId, Number(m[1]));
          const backup = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
          fs.renameSync(file, backup);
          versions = [];
          log(`rules history ${file} is corrupt (${err.message}): moved to ${backup}, starting empty`);
        }
      }
    } catch (err) {
      log(`rules history not loaded from ${file}: ${err.message}`);
    }
  }
  return {
    versions: () => versions,
    /** The latest version, or null (the defaults). */
    current: () => versions.at(-1) ?? null,
    /** Validates and stores a new version. Returns {version} or {error}. */
    publish(diff, note = '') {
      const checked = validate(diff);
      if (checked.error) return { error: checked.error };
      const v = {
        id: lastId + 1,
        time: new Date().toISOString(),
        note: typeof note === 'string' ? note.trim().slice(0, MAX_NOTE) : '',
        diff: checked.diff,
        moneyScale: MONEY_SCALE,
      };
      const next = [...versions, v].slice(-MAX_VERSIONS);
      if (file) {
        try {
          const tmp = `${file}.${process.pid}.tmp`;
          fs.mkdirSync(dir, { recursive: true });
          const fd = fs.openSync(tmp, 'w');
          try { fs.writeFileSync(fd, JSON.stringify(next)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
          fs.renameSync(tmp, file);
        } catch (err) {
          log(`rules history not saved: ${err.message}`);
          return { error: 'the server could not save the version' };
        }
      }
      versions = next;
      lastId = v.id;
      return { version: v };
    },
  };
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();

/** Whether the Authorization header carries the bearer `token` (constant-time; false when no token is set). */
export const tokenOk = (header, token) => !!token && typeof header === 'string' && header.startsWith('Bearer ') && crypto.timingSafeEqual(sha(header.slice(7)), sha(token));

/**
 * The HTTP side of /admin/api/rules: handles `req` and returns true when the path is ours.
 * GET: {enabled, current, history} (no token). POST {diff, note, moneyScale} with `Authorization: Bearer <token>`; a missing or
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
  req.on('end', () => {
    if (over) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { error: 'not JSON' }); }
    if (!body || typeof body !== 'object') return reply(400, { error: 'expected {diff, note, moneyScale}' });
    // Issue #32: an admin tab opened before the money went x1000 sends no scale (or another one): its prices are 1000 times too low.
    if (scaled && body.moneyScale !== MONEY_SCALE) return reply(409, { error: STALE_ADMIN });
    const out = store.publish(body.diff, body.note);
    if (out.error) return reply(out.error.startsWith('the server') ? 500 : 400, { error: out.error });
    onPublish(out.version, req);
    reply(200, { ok: true, version: out.version });
  });
  return true;
}
