// The Team Tanky server: one Node process that serves the game's files (server/static.js)
// and runs the online match (server/lobby.js) for two players over a WebSocket at /ws, on
// one HTTP port: PORT, default 80 (the container port Coolify maps to host port 3005).
//
//   node server/main.js            PORT=8080 node server/main.js
//
// The match: island_01 (or LEVEL), loaded from disk once at start; each match and rematch
// gets a navigation grid of its own (wrecks change it) and a random seed. The loop steps it
// at SIM_DT on a monotonic clock with the fixed-step clock of src/sim/drive.js (createClock:
// at most MAX_CATCHUP_STEPS steps per wake-up, the rest of a backlog dropped, so it never
// races to catch up and never drifts), and the lobby sends a snapshot every 2nd step.
//
// Never crashing on a client: every socket, the WebSocket server and the HTTP server have
// error listeners; text messages go through parseClientMessage (anything malformed is
// dropped), binary ones are dropped; a message over MAX_MESSAGE_BYTES closes that connection
// (ws maxPayload); a client sending more than RATE messages a second (BURST at once) has the
// rest dropped; orders wait in the lobby's small queue and are carried out a few per step.
// A connection that does not answer pings for HEARTBEAT_MS is closed, so a phone that locks
// or drops off the Wi-Fi without a close counts as gone (and its player can come back with
// its token). A snap or full to a connection that is backed up (BACKLOG_BYTES unsent) is
// skipped; the lobby then sends that connection a full state once it can.
// SIGTERM and SIGINT close everything and exit (node runs as PID 1 in the container).

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { serveStatic } from './static.js';
import { createLobby } from './lobby.js';
import { loadLevelFromDisk } from './level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { SIM_DT, createClock } from '../src/sim/drive.js';
import { MAX_MESSAGE_BYTES, parseClientMessage } from '../src/net/protocol.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HEARTBEAT_MS = 10000; // ping interval; a connection silent for one interval is closed
export const RATE = 20; // messages per second a client may send ...
export const BURST = 40; // ... and at once
const BACKLOG_BYTES = 1 << 20; // unsent bytes on a socket above which snaps to it are skipped
const IDLE_WAKE_MS = 250; // loop wake-up while no match runs (only the leaving check)

const monotonic = () => performance.now() / 1000;

/**
 * Starts the server. Options: `port` (0 for a free one), `host`, `root` (the repository, for
 * the files and the level), `level` (a loaded Level; else `levelName` is loaded from disk),
 * `mode` ('duel'), `seed` (a number for every match; else random per match), `now` (seconds,
 * for the leaving rule; monotonic by default), `heartbeatMs`, `log`.
 * Resolves {port, lobby, close()} once listening.
 */
export async function startServer({
  port = 80, host, root = ROOT, level = null, levelName = 'island_01', mode = 'duel', seed = null,
  now = monotonic, heartbeatMs = HEARTBEAT_MS, log = console.log,
} = {}) {
  const lvl = level ?? await loadLevelFromDisk(root, levelName);
  const makeMatch = () => createMatch(lvl, buildNavGrid(lvl), {
    mode, seed: seed ?? (Math.random() * 2 ** 32) >>> 0,
  });

  const send = (conn, msg) => {
    const ws = conn.ws;
    if (ws.readyState !== WebSocket.OPEN) return false;
    // Backed up (a phone not reading): no snap or full now; the lobby sends a full later.
    if ((msg.type === 'snap' || msg.type === 'full') && ws.bufferedAmount > BACKLOG_BYTES) return false;
    try {
      ws.send(JSON.stringify(msg));
      return true;
    } catch (err) {
      log(`send failed: ${err.message}`);
      return false;
    }
  };
  const lobby = createLobby({ createMatch: makeMatch, now, send });
  const guard = (what, fn) => {
    try {
      fn();
    } catch (err) {
      log(`${what} failed: ${err && err.stack ? err.stack : err}`);
    }
  };

  const server = http.createServer((req, res) => { serveStatic(req, res, root); });
  server.on('clientError', (err, socket) => { socket.destroy(); });
  const wss = new WebSocketServer({
    server, path: '/ws', maxPayload: MAX_MESSAGE_BYTES,
    // Only big messages (a full state with many stamps) are compressed; snaps go as they are.
    perMessageDeflate: { threshold: 16 * 1024, serverNoContextTakeover: true, clientNoContextTakeover: true },
  });
  wss.on('error', (err) => log(`websocket server error: ${err.message}`));
  wss.on('connection', (ws) => {
    const conn = { ws };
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
      const msg = parseClientMessage(data.toString('utf8'));
      if (msg) guard('message', () => lobby.message(conn, msg));
    });
    ws.on('close', () => guard('close', () => lobby.close(conn)));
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

  // The match loop.
  const clock = createClock(() => guard('step', () => lobby.step()));
  let last = monotonic(), wasPlaying = false, timer = null, stopped = false;
  const loop = () => {
    if (stopped) return;
    const t = monotonic();
    let wait = IDLE_WAKE_MS;
    if (lobby.state === 'playing') {
      // The time since the match started counts from this wake-up, not from the idle one before.
      const alpha = clock.advance(null, wasPlaying ? t - last : SIM_DT);
      wait = Math.max(1, (1 - alpha) * SIM_DT * 1000);
    }
    wasPlaying = lobby.state === 'playing';
    last = t;
    guard('tick', () => lobby.tick());
    timer = setTimeout(loop, lobby.state === 'playing' ? wait : IDLE_WAKE_MS);
  };
  loop();

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
  server.on('error', (err) => log(`http server error: ${err.message}`));
  const actual = server.address().port;
  log(`team-tanky listening on port ${actual}`);

  return {
    port: actual,
    lobby,
    async close() {
      stopped = true;
      clearTimeout(timer);
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      await new Promise((resolve) => wss.close(() => resolve()));
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

// Run as a program (not when imported by the tests).
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = process.env.PORT === undefined || process.env.PORT === '' ? 80 : Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT must be a port number, not ${process.env.PORT}`);
    process.exit(1);
  }
  try {
    const server = await startServer({ port, levelName: process.env.LEVEL || 'island_01' });
    let closing = false;
    const shutdown = (signal) => {
      if (closing) return;
      closing = true;
      console.log(`${signal}: closing`);
      const force = setTimeout(() => process.exit(0), 3000);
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
