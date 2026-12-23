// POST /admin/api/act: everything the owner does in the control room but publishing (#464 to #467). Every action has a reason and is a row of
// the change log (`actions`), written in the same transaction as what it does: no action without a line, and no line without the action.
import { replyJson } from './game_log.js';
import { tokenOk } from './rules_store.js';

const MAX_BODY = 8192;
export const MAX_REASON = 200;

/** `doers`: what -> async (args, {db, now, undo(fn)}) => {error} or {subject, data, player?, answer?, after?}: `subject` what it was done to, `data` what changed, `clean(reason)` what may be kept of the reason, `after()` once it is stored.
 * `asks`: what -> async () => answer, what changes nothing ("Check now"): no reason and no line. */
export function createActs({ db, token, doers, asks = {}, now = Date.now, log = () => {} }) {
  async function act({ do: what, reason, ...args }) {
    const undone = []; // what a doer took back in memory when it is not done after all
    if (typeof what === 'string' && Object.hasOwn(asks, what)) return { status: 200, ...await asks[what](args) };
    if (typeof what !== 'string' || !Object.hasOwn(doers, what)) return { status: 400, error: 'no such action' };
    const why = typeof reason === 'string' ? reason.trim().slice(0, MAX_REASON) : '';
    if (!why) return { status: 400, error: 'say why' };
    let out;
    const refused = {};
    try {
      await db.transaction(async () => {
        out = await doers[what](args, { db, now, undo: (fn) => undone.push(fn) });
        if (out.error) throw refused; // undo what it did so far
        await db.query('INSERT INTO actions (at, what, subject, player, reason, data) VALUES ($1, $2, $3, $4, $5, $6)', [new Date(now()), what, out.subject ?? '', out.player ?? null, out.clean?.(why) ?? why, JSON.stringify(out.data ?? {})]);
      });
    } catch (err) { for (const fn of undone) fn(); if (err !== refused) throw err; return { status: 409, error: out.error }; }
    out.after?.();
    return { status: 200, ...out.answer };
  }

  return (req, res) => {
    if (!/^\/admin\/api\/act(\?|$)/.test(req.url)) return false;
    const reply = (status, body) => { if (!res.headersSent && !res.destroyed) replyJson(req, res, status, body); };
    const refuse = (status, error) => { res.setHeader('Connection', 'close'); reply(status, { error }); res.once('finish', () => req.destroy()); };
    if (req.method !== 'POST') { refuse(405, 'POST only'); return true; }
    if (!token) { refuse(503, 'the control room is closed: the server has no ADMIN_TOKEN of at least 32 characters'); return true; }
    if (!tokenOk(req.headers.authorization, token)) { refuse(401, 'wrong token'); return true; }
    if (!db) { refuse(503, 'the server has no database'); return true; }
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); else if (!res.headersSent) refuse(413, 'too long'); });
    req.on('error', () => {});
    req.on('end', async () => {
      if (size > MAX_BODY) return;
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { error: 'not JSON' }); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400, { error: 'not an action' });
      try { const { status, ...out } = await act(body); reply(status, out); } catch (err) { log(`an action of the control room failed: ${err.code ?? err.name}`, 'admin.failed', { err }); reply(500, { error: 'the server could not do it; nothing was changed' }); }
    });
    return true;
  };
}

const DAY = 86400000;
/** Solved, or not wanted for a while (`days`), or open again: a kind of crash ('crash:<cause>') or an alert ('alert:<rule>'). */
export async function mark({ subject, state = null, days = null, title = '' }, { db, now }) {
  if (typeof subject !== 'string' || !/^(crash|alert):[\w|/. :-]{1,200}$/.test(subject)) return { error: 'mark what?' };
  if (![null, 'solved', 'muted'].includes(state)) return { error: 'solved or muted' };
  const until = state === 'muted' ? new Date(now() + Math.min(365, Math.max(1, Math.round(Number(days)) || 7)) * DAY) : null;
  if (state) await db.query('INSERT INTO marks (subject, state, at, until) VALUES ($1, $2, $3, $4) ON CONFLICT (subject) DO UPDATE SET state = excluded.state, at = excluded.at, until = excluded.until', [subject, state, new Date(now()), until]);
  else await db.query('DELETE FROM marks WHERE subject = $1', [subject]);
  if (state === 'solved') await db.query("UPDATE alerts SET closed = $2, how = 'solved' WHERE subject = $1 AND closed IS NULL", [subject, new Date(now())]);
  if (!state) await db.query("UPDATE alerts SET closed = NULL, how = NULL WHERE id = (SELECT max(id) FROM alerts WHERE subject = $1 AND how = 'solved') AND NOT EXISTS (SELECT 1 FROM alerts WHERE subject = $1 AND closed IS NULL)", [subject]);
  return { subject, data: { state: state ?? 'open', title: String(title).slice(0, 120), ...(until && { until: until.toISOString() }) } };
}
