// The Wolfram Valley server: one Node process that serves the game's files (server/static.js)
// and runs the online match (server/lobby.js) for two players over a WebSocket at /ws, on
// one HTTP port: PORT, default 80 (the container port Coolify maps to host port 3005).
//
//   node server/main.js            PORT=8080 node server/main.js
//
// Everything the server keeps is in PostgreSQL (#333, server/db.js): DATABASE_URL. Without it the game runs, but the player journey, the game
// log and publishing are off. When the database cannot be reached the game runs too, and the rest comes back by itself.
//
// Published balance rules (t39): ADMIN_TOKEN enables publishing from the ?admin page (POST /admin/api/rules;
// unset: disabled). See server/rules_store.js.
//
// The players of the journey (#268): server/journey/. Their ranks, prices, unlocks and reward rates (#270, server/journey/progress.js) are
// published from /admin (POST /admin/api/progress, the same token) and sent to the pages as `catalog`.
// Their battles (#269, server/journey/manager.js) run next to the lobby's match, each in a room of its own: as many as there are, or at most BATTLE_CAP at once when that is set.
//
// A player left waiting BOT_WAIT seconds (default 15; 'off' for never) plays the computer
// (src/sim/bot.js, seeded like the match), see server/lobby.js.
//
// The levels: every level a match can be played on (src/net/levels.js LEVELS: only
// valley_04) is loaded from disk once at start and kept in memory. The lobby still lets the
// first Play choose among LEVELS (server/lobby.js); LEVEL (default valley_04) is the level of a
// Play that names none. Each match and rematch gets
// a navigation grid of its own on its level (wrecks change it) and a random seed. The loop steps it
// at SIM_DT on a monotonic clock with the fixed-step clock of src/sim/drive.js (createClock:
// at most MAX_CATCHUP_STEPS steps per wake-up, the rest of a backlog dropped, so it never
// races to catch up and never drifts), and the lobby sends a snapshot every step. The seconds
// a match plays on after its result (src/sim/aftermath.js, issue #355) run in the same loop.
//
// Never crashing on a client: every socket, the WebSocket server and the HTTP server have
// error listeners; text messages go through parseClientMessage (anything malformed is
// dropped), binary ones are dropped; a message over MAX_MESSAGE_BYTES closes that connection
// (ws maxPayload); a client sending more than RATE messages a second (BURST at once) has the
// rest dropped; orders wait in the lobby's small queue and are carried out a few per step.
// A connection that does not answer pings for HEARTBEAT_MS is closed, so a phone that locks
// or drops off the Wi-Fi without a close counts as gone (and its player can come back with
// its token). Backed up: each connection counts its own unsent bytes (from ws.send to the
// send callback, when the frame has been written to the socket). A full in flight is counted
// apart: snaps queue behind it (ws keeps the order) however big it is, and only a backlog of
// other messages over BACKLOG_BYTES, or a second full while one is in flight, is refused, so
// that the lobby sends that connection a full state again once it can: with only the stamps
// after the last snap it took (server/lobby.js, issue #114), so the message to the slowest
// link is small. BACKLOG_BYTES (128 KiB, issue #114; it was 1 MiB, about 44 s of snaps) is
// some seconds of snaps and over three times the largest snap measured (39.6 kB, a fog reveal
// burst on island_03); the limit is compared with what is already waiting, before the new
// message is added, so one snap of any size to a connection that keeps up is never refused.
// (ws's bufferedAmount
// would count the full itself, uncompressed while it is being compressed: a full over the
// limit, a reconnect late in a busy match, would then refuse every snap after it, and the
// connection would get nothing but fulls.)
// SIGTERM and SIGINT close every WebSocket with 1001 'going away' (a redeploy, not a network
// blip: the client reloads once the server is back), then exit (node runs as PID 1 in the
// container). Before that the battles of the journey end without a defeat and their results are stored (#269), in the first
// moments of close(): `docker stop` kills after 10 s, Coolify after 30 s by default, and we force the exit after 9 s.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { serveStatic } from './static.js';
import { handleAppRequest, lazyManifest } from './app_bundle.js';
import { createInvitePage } from './invite_page.js';
import { createLobby } from './lobby.js';
import { addressOf, createJourney } from './journey/index.js';
import { createPlayers } from './journey/players.js';
import { openDb } from './db.js';
import { createProgress } from './journey/progress.js';
import { BOT_AFTER, CAP } from './journey/manager.js';
import { createActs, mark } from './admin_act.js';
import { createPlayerActs } from './journey/player_acts.js';
import { createAlerts, setRules as setAlertRules } from './alerts.js';
import { createAdminApi } from './admin_api.js';
import { createGameLog, handleGamesRequest } from './game_log.js';
import { NO_SWITCH, WAIT_MORE, createControls } from './controls.js';
import { createSwitches } from './switches.js';
import { createLogBook } from './log_book.js';
import { createTally } from './tally.js';
import { handleSpeedsRequest, pruneSpeeds } from './speed_log.js';
import { loadLevelFromDisk } from './level_fs.js';
import crypto from 'node:crypto';
import { seal } from './seal.js';
import { createRulesStore, handleRulesRequest, DEFAULTS, MIN_TOKEN_LENGTH } from './rules_store.js';
import { RULES } from '../src/sim/rules.js';
import { setRules } from '../src/sim/rules_diff.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createBot } from '../src/sim/bot.js';
import { SIM_DT, createClock } from '../src/sim/drive.js';
import { MAX_MESSAGE_BYTES, PROTOCOL_VERSION, parseClientMessage } from '../src/net/protocol.js';
import { DEFAULT_LEVEL, LEVELS } from '../src/net/levels.js';
import { WS_DEFLATE } from './ws_deflate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HEARTBEAT_MS = 10000; // ping interval; a connection silent for one interval is closed
export const RATE = 20; // messages per second a client may send ...
export const BURST = 40; // ... and at once
export const BACKLOG_BYTES = 128 * 1024; // unsent bytes (besides a full) above which snaps and fulls to a socket are refused (see the header)
export const BOT_WAIT = 15; // seconds a lone player waits before the computer takes the other side
export const IDLE_WAKE_MS = 250; // loop wake-up while no match runs (only the leaving check)
const STORE_GRACE_MS = 5000; // on shutdown, how long the last results get to be stored
const CLOSE_GRACE_MS = 500; // on shutdown, how long clients get to answer the close frame
const KEEP_ALIVE_MS = 95000; // HTTP keep-alive: longer than Traefik keeps idle connections (90 s)

const defaultMonotonic = () => performance.now() / 1000;

/**
 * GET /load.json (#269): how long a step of the battles takes, by the number of battles in it (running, or in the seconds after their
 * end, #355), over the last minutes (manager.load()), with the cap, SIM_DT and the budget of the battles in ms: half a step, the rest is for today's lobby, the sockets
 * and the garbage collector. Figures only: no names, ids or secrets. Without the journey `battles` is
 * null and so are the figures.
 */
export function handleLoadRequest(req, res, battles) {
  let pathname;
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { return false; }
  if (pathname !== '/load.json') return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }); res.end(); return true; }
  const body = JSON.stringify({ simDt: SIM_DT, budgetMs: Math.round(SIM_DT * 5e4) / 100, ...(battles ? battles.load() : { cap: 0, rooms: 0, windowSeconds: 0, byBattles: [] }) });
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : body);
  return true;
}

/**
 * The match loop: steps `lobby` at SIM_DT by the clock `monotonic()` (seconds) through
 * createClock (at most MAX_CATCHUP_STEPS per wake-up, the rest of a backlog dropped), and
 * calls lobby.tick() on every wake-up. `schedule(fn, ms)` arranges the next wake-up
 * (setTimeout; the tests fire wake-ups by hand). Returns stop().
 */
export function startLoop(lobby, { monotonic = defaultMonotonic, schedule = setTimeout, cancel = clearTimeout, guard = (what, fn) => fn() } = {}) {
  const clock = createClock(() => guard('step', () => lobby.step()));
  let last = monotonic(), wasPlaying = false, timer = null, stopped = false;
  const loop = () => {
    if (stopped) return;
    const t = monotonic();
    let wait = IDLE_WAKE_MS;
    const before = lobby.state === 'playing';
    if (before) {
      // A match that started since the last wake-up counts its time from this wake-up.
      const alpha = clock.advance(null, wasPlaying ? t - last : SIM_DT);
      wait = Math.max(1, (1 - alpha) * SIM_DT * 1000);
    }
    last = t;
    guard('tick', () => lobby.tick());
    // After the tick: a lobby it cleared is not playing, so a match started before the next
    // wake-up starts afresh instead of with the idle wait as a backlog. A match the tick
    // started (the bot after the wait) has not been stepped yet: it starts afresh too, one
    // step from now.
    const after = lobby.state === 'playing';
    wasPlaying = before && after;
    timer = schedule(loop, after ? (before ? wait : SIM_DT * 1000) : IDLE_WAKE_MS);
  };
  loop();
  return () => { stopped = true; cancel(timer); };
}

/** Every level of LEVELS from <root>/levels/, as a Map name -> Level. */
export async function loadLevels(root = ROOT, names = LEVELS.map((l) => l.name)) {
  const levels = new Map();
  for (const name of names) {
    try {
      levels.set(name, await loadLevelFromDisk(root, name));
    } catch (err) {
      throw new Error(`The level folder levels/${name} (one of src/net/levels.js LEVELS) could not be loaded, so the server does not start: ${err.message}`);
    }
  }
  return levels;
}

/**
 * The lobby's `send(conn, message)` over a WebSocket: false when the message was not sent (the socket is not open, or the
 * connection is backed up, see the header). conn = {ws, unsent: bytes of messages other than fulls not yet written, fulls: fulls in flight}.
 */
export function createSend(log = () => {}) {
  return (conn, msg) => {
    const ws = conn.ws;
    if (ws.readyState !== WebSocket.OPEN) return false;
    // Backed up (a phone not reading): no snap or full now; the lobby sends a full later.
    const isFull = msg.type === 'full';
    if ((msg.type === 'snap' || isFull) && conn.unsent > BACKLOG_BYTES) return false;
    if (isFull && conn.fulls > 0) return false;
    let text;
    try {
      text = JSON.stringify(msg);
    } catch (err) {
      log(`send failed: ${err.message}`, 'server.send', { err });
      return false;
    }
    const bytes = isFull ? 0 : Buffer.byteLength(text);
    if (isFull) conn.fulls++;
    else conn.unsent += bytes;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      if (isFull) conn.fulls--;
      else conn.unsent -= bytes;
    };
    try {
      ws.send(text, done); // called once the frame is written, or with an error
      return true;
    } catch (err) {
      done();
      log(`send failed: ${err.message}`, 'server.send', { err });
      return false;
    }
  };
}

/**
 * Starts the server. Options: `port` (0 for a free one), `host`, `root` (the repository, for
 * the files and the levels), `levels` (a Map name -> Level; else every level of LEVELS is
 * loaded from disk), `level` (one loaded Level instead, under the name `levelName`; for the
 * tests), `levelName` (the default level: a Play that names none plays it),
 * `mode` ('duel'), `seed` (a number for every match; else random per match), `now` (seconds,
 * for the leaving rule; monotonic by default), `monotonic` (seconds, for the match loop and
 * the rate limit), `heartbeatMs`, `botWait` (seconds before a lone player plays the computer;
 * null: never), `battles` (options for server/journey/manager.js: `cap`, `botAfter`), `log`, `random` (the first player's side: < 0.5 is west).
 * Resolves {port, lobby, close()} once listening.
 */
export async function startServer({
  port = 80, host, root = ROOT, levels = null, level = null, levelName = DEFAULT_LEVEL, mode = 'duel', seed = null,
  monotonic = defaultMonotonic, now = monotonic, heartbeatMs = HEARTBEAT_MS, botWait = BOT_WAIT, log = console.log, random = Math.random,
  db = null, adminToken = null, battles = {},
} = {}) {
  const databaseUrl = db?.url ?? null, release = releaseOf(root);
  const book = createLogBook(db, { release, log }); // #464: the log of the control room
  const plain = log;
  log = (text, what, fields) => { plain(text); if (what) book.note(what, fields); };
  db?.tell?.(log);
  const all = levels ?? (level ? new Map([[levelName, level]]) : await loadLevels(root));
  if (!all.has(levelName)) throw new Error(`The default level ${levelName} is not one of ${[...all.keys()].join(', ')}`);
  const makeBot = (side, { difficulty } = {}) => createBot(side, { seed: seed ?? (Math.random() * 2 ** 32) >>> 0, difficulty });
  // Published rules (t39, server/rules_store.js): a new match gets RULES = defaults + the latest published diff;
  // `applied` stays what the running match was made with, whatever is published meanwhile. Off (the tests'
  // default) when no db is given: RULES is then left alone. RULES is one object for the whole process and several
  // matches run in it (#269), each on the version it started with: useRules() puts a version into RULES before anything of its match
  // runs (a step, a message, a tick). All of that is synchronous, so nothing comes in between; it costs something only while two
  // versions are in play. `inUse` is the version in RULES now; nothing else on the server may write to RULES.
  // `version` is "<boot id>.<id>": ids restart from the history on a new boot, the boot id keeps clients from
  // mistaking a different history for the one they already applied.
  const store = db ? createRulesStore({ db, log, onLoad: () => journey.rulesPublished() }) : null;
  const boot = crypto.randomBytes(4).toString('hex');
  let token = adminToken;
  if (token && token.length < MIN_TOKEN_LENGTH) {
    log(`ADMIN_TOKEN is shorter than ${MIN_TOKEN_LENGTH} characters: publishing from /admin is disabled`);
    token = null;
  }
  let applied = null;
  let inUse = null;
  const useRules = (v) => {
    if (!v || v.version === inUse) return;
    inUse = null; // a setRules that fails half way leaves neither
    setRules(RULES, DEFAULTS, v.diff);
    inUse = v.version;
  };
  const rulesOf = (v) => ({ version: `${boot}.${v?.id ?? 0}`, diff: v?.diff ?? {} });
  const rulesInfo = store ? () => (lobby.state === 'idle' || !applied ? rulesOf(store.current()) : applied) : null;
  /** A match on the rules that are in RULES now; `opts` more createMatch options (#271: the journey's `loadouts`). */
  const newMatch = (name, opts = {}) => {
    const lvl = all.get(name);
    if (!lvl) throw new Error(`no level ${name} on this server`); // the lobby checks names with hasLevel
    return createMatch(lvl, buildNavGrid(lvl), { mode, seed: seed ?? (Math.random() * 2 ** 32) >>> 0, ...opts });
  };
  const makeMatch = (name) => {
    const next = store ? rulesOf(store.current()) : null;
    useRules(next);
    const match = newMatch(name);
    if (next) applied = next; // only once the match exists: a failed createMatch leaves the previous `applied`
    return match;
  };

  const send = createSend(log);
  const appCtx = { manifest: lazyManifest(root), root, protocol: PROTOCOL_VERSION }; // the Android app's live-update files (app_bundle.js)
  const ownApp = () => appCtx.manifest().then((m) => `app ${m.bundleId.slice(0, 7)}`); // as an app says it (src/perf/page_facts.js)
  const gameLog = createGameLog(db, log, { release });
  const tally = createTally(db, { log }); // #460
  const lobby = createLobby({
    createMatch: makeMatch, now, send, botWait, createBot: makeBot, log, gameLog, random, defaultLevel: levelName, hasLevel: (name) => all.has(name), rulesInfo,
    shut: (computer) => !!switches && (switches.closed || (computer && !switches.ai)),
    closeConn: (conn) => { try { conn.ws.close(1001, 'new version'); } catch { conn.ws.terminate(); } }, // an old page reloads (lobby.js, issue #32)
  });
  const guard = (what, fn) => {
    try {
      fn();
    } catch (err) {
      log(`${what} failed: ${err && err.stack ? err.stack : err}`, 'server.failed', { err });
    }
  };

  // #270: ranks, prices, unlocks and reward rates, tuned in /admin like the rules (server/journey/progress.js); in memory without a db.
  const progress = createProgress({ db, log });
  if (!db) log('THE PLAYER JOURNEY IS OFF, the rest of the game runs: there is no database (DATABASE_URL)');
  const players = db && createPlayers(db, { catalog: progress.catalog }); // #268; without it only the journey is off
  const switches = db && createSwitches({ db, release, app: ownApp, log, changed: () => journey.switched() }); // #480
  const journey = createJourney({ switches, progress, players, tally, note: book.note, taken: () => book.on, seal: sealer(adminToken), ready: () => !db || (store.loaded() && progress.store.loaded()), send, log, now: monotonic, rules: store ? () => rulesOf(store.current()) : () => null,
    battles: {
      createMatch: newMatch, createBot: makeBot, gameLog, level: levelName, levels: [...all.keys()], others: () => (lobby.state === 'playing' ? 1 : 0),
      rules: { current: () => (store ? rulesOf(store.current()) : null), use: useRules }, ...battles,
    } });

  // Every publish is logged: what changed, the note and the time (#270); not the address it came from: no personal information in a log (#464).
  const published = (what) => (v) => log(`${what} published: version ${v.id} at ${v.time}: ${JSON.stringify(v.diff)}${v.note ? ` (note: ${JSON.stringify(v.note)})` : ''}`, 'published', { kind: what, version: v.id });
  const rulesApi = { store: store ?? createRulesStore(), token: store ? token : null, onPublish: (v) => { published('rules')(v); journey.rulesPublished(); } }; // #277: the pages in a hangar get them at once
  const progressApi = { store: progress.store, token: store ? token : null, at: '/admin/api/progress', scaled: false, onPublish: (v) => { published('progress')(v); progress.published(); } };
  const invitePage = createInvitePage({ inviteFrom: (code) => (db ? journey.inviteFrom(code) : null), addressOf, now: monotonic, log, opened: () => tally.count('link.opened') }); // the page behind a link (#412)
  const alerts = createAlerts({ db, url: databaseUrl, log }); // #465
  // #467: what the owner switches in /admin. The start values are those of the environment (BATTLE_CAP) and the code.
  const controls = createControls({ db, log, start: { wait: (battles?.botAfter ?? BOT_AFTER)[0], cap: Number.isFinite(battles?.cap) ? battles.cap : null, logs: true, ...NO_SWITCH }, first: () => progress.catalog().ranks[0]?.units ?? [],
    apply: (own) => { journey.battles?.tune({ wait: own.wait && [own.wait, own.wait + WAIT_MORE], most: own.cap === undefined ? 0 : own.cap ?? Infinity }); book.on = own.logs ?? true; switches?.use(own); } });
  const heard = (doer) => async (args, tools) => { const out = await doer(args, tools); return out.error ? out : { ...out, after: () => { out.after?.(); alerts.recount().catch(() => {}); } }; };
  const adminApi = createAdminApi({ db, token: store ? token : null, catalog: progress.catalog, release, log, live: () => ({ ...journey.live(), cap: journey.battles?.load().cap ?? null, alerts: alerts.count(), controls: controls.values }) }); // #461
  const playerActs = players && createPlayerActs({ players, journey: () => journey, catalog: progress.catalog });
  const acts = createActs({ db, token: store ? token : null, doers: { mark: heard(mark), alerts: heard(setAlertRules), control: controls.set, ...playerActs, ...(players && { 'player.delete': heard(playerActs['player.delete']) }) }, asks: { check: async () => ({ ok: await alerts.run() }) }, log }); // #464, #465
  const server = http.createServer((req, res) => {
    try { if (handleRulesRequest(req, res, rulesApi) || handleRulesRequest(req, res, progressApi)) return; } catch (err) { log(`rules request failed: ${err.message}`, 'server.failed', { err }); if (!res.headersSent) { res.writeHead(500); res.end(); } return; }
    if (adminApi(req, res) || acts(req, res)) return;
    if (handleGamesRequest(req, res, { db, token: store ? token : null })) return;
    if (handleSpeedsRequest(req, res, { db, token: store ? token : null })) return;
    if (handleAppRequest(req, res, appCtx)) return;
    if (invitePage(req, res)) return;
    if (handleLoadRequest(req, res, journey.battles)) return;
    serveStatic(req, res, root);
  });
  server.keepAliveTimeout = KEEP_ALIVE_MS;
  server.headersTimeout = KEEP_ALIVE_MS + 5000;
  server.on('clientError', (err, socket) => { socket.destroy(); });
  const wss = new WebSocketServer({
    server, path: '/ws', maxPayload: MAX_MESSAGE_BYTES,
    // Snaps and full states are deflated, with context takeover (ws_deflate.js).
    perMessageDeflate: { ...WS_DEFLATE },
  });
  wss.on('error', (err) => log(`websocket server error: ${err.message}`, 'server.failed', { err }));
  wss.on('connection', (ws, req) => {
    const conn = { ws, unsent: 0, fulls: 0 };
    const address = addressOf(req);
    let tokens = BURST, refilled = monotonic();
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', () => {}); // a bad frame or a reset: 'close' follows
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const t = monotonic();
      tokens = Math.min(BURST, tokens + (t - refilled) * RATE);
      refilled = t;
      if (tokens < 1) return;
      tokens -= 1;
      const text = data.toString('utf8');
      // #268: a first message that is a journey hello takes the connection out of the lobby for good (server/journey/index.js).
      if (!conn.inLobby) {
        let taken = false;
        guard('journey', () => { taken = journey.take(conn, text, address); });
        if (taken) { if (!conn.inJourney) { conn.inJourney = true; lobby.close(conn); } return; }
      }
      const msg = parseClientMessage(text);
      if (msg) { conn.inLobby = true; guard('message', () => { useRules(applied); lobby.message(conn, msg); }); }
    });
    ws.on('close', () => guard('close', () => { if (conn.inJourney) journey.close(conn); else lobby.close(conn); }));
    guard('open', () => lobby.open(conn));
  });

  // Heartbeat: a connection that did not answer the last ping is closed.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch { ws.terminate(); }
    }
  }, heartbeatMs);

  // Two loops: today's lobby, and all the rooms of the journey together. Each puts its own rules into RULES first.
  const stopLoop = startLoop({
    get state() { return lobby.lingering ? 'playing' : lobby.state; }, // the seconds after a result run at the pace of the match (#355)
    step() { useRules(applied); lobby.step(); },
    tick() { useRules(applied); lobby.tick(); },
  }, { monotonic, guard });
  const stopBattles = journey.battles ? startLoop(journey.battles, { monotonic, guard }) : () => {};

  if (db) await Promise.all([store.load(), progress.store.load(), controls.load()]); // when that fails: tried again by itself, the game starts all the same
  const started = new Date();
  let noting = null; // the row of this release (#465), tried again until the database is there
  const noteRelease = async () => {
    const app = await ownApp().catch(() => null);
    try { await db.query('INSERT INTO releases (id, at, app) VALUES ($1, $3, $2) ON CONFLICT (id) DO UPDATE SET app = excluded.app', [release, app, started]); } catch { if (!stopped) { noting = setTimeout(noteRelease, 10000); noting.unref(); } }
  };
  let stopped = false;
  if (db && release !== 'dev') noteRelease();
  if (db) alerts.recount().catch(() => {});
  if (db) { pruneSpeeds(db, log); book.prune(); } // #384, #464; not awaited: the server listens either way
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
  server.on('error', (err) => log(`http server error: ${err.message}`, 'server.failed', { err }));
  const actual = server.address().port;
  log(`wolfram-valley listening on port ${actual}; levels ${[...all.keys()].join(', ')} (default ${levelName})`, 'server.start', { port: actual });

  return {
    log, // text, and a line for the log of the control room
    port: actual,
    lobby,
    journey,
    levels: all,
    async close() {
      stopLoop();
      stopBattles();
      clearInterval(heartbeat);
      store?.close();
      progress.store.close();
      alerts.close();
      controls.close();
      switches?.close();
      stopped = true; clearTimeout(noting);
      guard('stop', () => journey.battles?.stop()); // first of all: results are stored and sent before any socket closes
      await within(STORE_GRACE_MS, journey.settled());
      // 1001 'going away' first, so a client can tell a restart from a dropped network; who
      // has not answered within CLOSE_GRACE_MS is cut off.
      const open = [...wss.clients];
      for (const ws of open) {
        try { ws.close(1001, 'server restarting'); } catch { ws.terminate(); }
      }
      let grace;
      await Promise.race([
        Promise.all(open.map((ws) => (ws.readyState === WebSocket.CLOSED ? null : new Promise((r) => ws.once('close', r))))),
        new Promise((r) => { grace = setTimeout(r, CLOSE_GRACE_MS); }),
      ]);
      clearTimeout(grace);
      for (const ws of wss.clients) ws.terminate();
      await new Promise((resolve) => wss.close(() => resolve()));
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
      if (db) { await within(STORE_GRACE_MS, Promise.all([journey.settled(), tally.close(), book.close(), db.settled()])); await within(CLOSE_GRACE_MS, db.close()); } // last: no message can come any more
    },
  };
}

/** seal(text): `text` that only who has the admin token can read (tools/open_results.mjs), or null without one. */
const sealer = (token) => (text) => (token ? seal(text, token) : null);

/** The commit this server runs (version.txt, made with the image), 7 characters; 'dev' on a laptop. */
function releaseOf(root) {
  try { return /^[0-9a-f]{7}/.exec(fs.readFileSync(path.join(root, 'version.txt'), 'utf8'))?.[0] ?? 'dev'; } catch { return 'dev'; }
}

/** Waits for `promise`, but `ms` at most. */
async function within(ms, promise) {
  let timer;
  await Promise.race([promise, new Promise((r) => { timer = setTimeout(r, ms); })]);
  clearTimeout(timer);
}

// Run as a program (not when imported by the tests).
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = process.env.PORT === undefined || process.env.PORT === '' ? 80 : Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT must be a port number, not ${process.env.PORT}`);
    process.exit(1);
  }
  try {
    const wait = process.env.BOT_WAIT;
    const botWait = wait === undefined || wait === '' ? BOT_WAIT : wait === 'off' ? null : Number(wait);
    if (botWait !== null && !(botWait >= 0)) {
      console.error(`BOT_WAIT must be seconds or 'off', not ${wait}`);
      process.exit(1);
    }
    const cap = process.env.BATTLE_CAP ? Number(process.env.BATTLE_CAP) : CAP;
    if (cap !== CAP && (!Number.isInteger(cap) || cap < 1)) {
      console.error(`BATTLE_CAP must be a whole number from 1, not ${process.env.BATTLE_CAP}`);
      process.exit(1);
    }
    const server = await startServer({ port, levelName: process.env.LEVEL || DEFAULT_LEVEL, botWait, adminToken: process.env.ADMIN_TOKEN || null, battles: { cap },
      db: process.env.DATABASE_URL ? openDb(process.env.DATABASE_URL, { log: console.log }) : null });
    let closing = false;
    const shutdown = (signal) => {
      if (closing) return;
      closing = true;
      server.log(`${signal}: closing`, 'server.stop', { signal });
      const force = setTimeout(() => process.exit(0), 9000); // Docker kills after 10 s
      force.unref();
      server.close().then(() => process.exit(0), () => process.exit(0));
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error(err && err.code === 'EACCES' ? `No permission to listen on port ${port}: ${err.message}` : err);
    process.exit(1);
  }
}
