// Published balance rules (t39): the ?admin page publishes a diff of RULES (src/sim/rules_diff.js);
// every publish is a version {id, time, note, diff} kept in <dir>/history.json (an append-only list;
// a revert is a new version holding an old diff). The lobby applies the latest to every NEW match.
// Writes go to a temp file and are renamed over the old one, so a crash never leaves half a file.
// The oldest versions beyond MAX_VERSIONS are dropped so the file and GET /admin/api/rules stay small.
// A missing or unreadable file starts an empty history (logged); it is not overwritten until the next publish.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { RULES } from '../src/sim/rules.js';
import { validateDiff } from '../src/sim/rules_diff.js';

export const MAX_VERSIONS = 500;
export const MAX_NOTE = 200;
export const MAX_BODY_BYTES = 16 * 1024;
export const DEFAULTS = structuredClone(RULES); // the file is loaded before any match changes RULES

/** The store in `dir` (null: kept in memory only). */
export function createRulesStore({ dir = null, log = () => {} } = {}) {
  const file = dir ? path.join(dir, 'history.json') : null;
  let versions = [];
  if (file) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(file)) {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        versions = (Array.isArray(data) ? data : []).filter((v) => v && Number.isInteger(v.id) && validateDiff(v.diff, DEFAULTS).diff);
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
      const checked = validateDiff(diff, DEFAULTS);
      if (checked.error) return { error: checked.error };
      const v = {
        id: (versions.at(-1)?.id ?? 0) + 1,
        time: new Date().toISOString(),
        note: typeof note === 'string' ? note.trim().slice(0, MAX_NOTE) : '',
        diff: checked.diff,
      };
      const next = [...versions, v].slice(-MAX_VERSIONS);
      if (file) {
        try {
          const tmp = `${file}.${process.pid}.tmp`;
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(tmp, JSON.stringify(next));
          fs.renameSync(tmp, file);
        } catch (err) {
          log(`rules history not saved: ${err.message}`);
          return { error: 'the server could not save the version' };
        }
      }
      versions = next;
      return { version: v };
    },
  };
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();

/** Whether the Authorization header carries the bearer `token` (constant-time; false when no token is set). */
export const tokenOk = (header, token) => !!token && typeof header === 'string' && header.startsWith('Bearer ') && crypto.timingSafeEqual(sha(header.slice(7)), sha(token));

/**
 * The HTTP side of /admin/api/rules: handles `req` and returns true when the path is ours.
 * GET: {enabled, current, history} (no token). POST {diff, note} with `Authorization: Bearer <token>`.
 */
export function handleRulesRequest(req, res, { store, token, onPublish = () => {} }) {
  let pathname;
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { return false; }
  if (pathname !== '/admin/api/rules') return false;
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
  if (!token) { req.resume(); reply(503, { error: 'publishing is disabled: the server has no ADMIN_TOKEN' }); return true; }
  if (!tokenOk(req.headers.authorization, token)) { req.resume(); reply(401, { error: 'wrong token' }); return true; }
  const chunks = [];
  let size = 0, over = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_BODY_BYTES) over = true; else chunks.push(c);
  });
  req.on('error', () => {});
  req.on('end', () => {
    if (over) return reply(413, { error: `the request is over ${MAX_BODY_BYTES} bytes` });
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { error: 'not JSON' }); }
    if (!body || typeof body !== 'object') return reply(400, { error: 'expected {diff, note}' });
    const out = store.publish(body.diff, body.note);
    if (out.error) return reply(out.error.startsWith('the server') ? 500 : 400, { error: out.error });
    onPublish(out.version);
    reply(200, { ok: true, version: out.version });
  });
  return true;
}
