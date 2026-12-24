// The lobby: the two seats, the one match and who hears what. Pure: no sockets and no timers.
// server/main.js hands it connections (any object, one per WebSocket), parsed client
// messages (src/net/protocol.js), a step every SIM_DT and a tick now and then; the lobby
// answers through `send(conn, message)`.
//
// Players and seats:
//   - A connection counts after its hello. Its token (the client's own, or a new one) is the
//     player; a token on a seat gets that seat's side back on any connection, also while an
//     older connection of it is still open (a phone that dropped without a close).
//   - Play: the first player gets a random side (`random() < 0.5`: 0, west; else 1, east;
//     'waiting'), the second the other one, and the match starts ('playing'). Sides stay as
//     they are in a rematch. With both seats taken, anyone else is told 'full'.
//   - The match ends with its result (match.result set by the rules): 'ended'. Rematch on the
//     end screen: when both players have asked, a new match starts (createMatch gives it a
//     navigation grid of its own).
//   - The battle does not freeze then (issue #355): for the seconds of src/sim/aftermath.js step() plays it on for the
//     eye (`lingering`), and who has a seat and is connected keeps getting snapshots. Everything that counts (the log,
//     onEnd, the welcomes) was done at the decision. A rematch, a cleared lobby or nobody left ends them at once.
//   - Leave match ({type: 'leave'}, polish task 13; `leave` below): a seated player gives up its
//     seat at once. Against a person, while playing, that is a loss (owner, #176): the match ends
//     with the other side as winner, reason 'left', and that player gets the end screen. Then
//     (and on the end screen) the computer takes that side over and is ready for the rematch; otherwise (waiting, against the computer)
//     the lobby is cleared as below. The leaver cannot return to that match: it watches ('full')
//     until the match ends, and its Play never takes the seat back; another visitor may.
//   - Both seated players gone (no open connection) for RULES.abandonTime seconds by `now()`:
//     the seats and the match are cleared and the lobby is open again ('idle'). This also
//     frees a seat whose player left while waiting. One player gone keeps everything.
//   - Every change of standing sends each connection its 'welcome' again; a seated player also
//     gets the 'full' state whenever a match starts or after it reconnects.
//
// The level: the first Play (the one that takes the first seat) names it (`level`, checked by
// `hasLevel`; an absent or unknown one gives `defaultLevel`). From then on it is the lobby's
// level: the second player, the computer opponent, a takeover of its side and every rematch
// play it, and a later Play's level is ignored. Every welcome and full state carries it, also
// to a connection without a seat, so a page showing another island moves to it before Play
// (client.js). It is cleared only with the seats (both players gone RULES.abandonTime); the
// next first Play chooses again. `createMatch(level)` builds each match on it.
// On the end screen the first rematch ask names the next match's level (`nextLevel`, sent in
// the 'ended' welcome so the other player's page shows it; absent or unknown: the same level);
// the other player's ask joins it. The rematch then starts on that level, and its welcome and
// full name it, so a page still on the old island moves there (and is seated again by its
// token). Against the computer the human's ask starts the next match at once, on the level
// it names.
//
// The level-change hold: when a match starts while a seated player's page shows another level
// (its hello said so: a rematch on a new island, or a first player whose page moves to the
// island it chose), that page reloads first. The match is held (no orders, no bot, no clock,
// no snaps) until every seated player has a connection whose page shows the match's level, or
// LEVEL_GRACE seconds by now() have passed. The rule is the same with the computer or a
// person on the other side, so the pause tells nothing. A page that said no level (an old
// client) counts as on the right one.
//
// Orders: queued per connection (at most QUEUE_MAX waiting, more are dropped) and carried out
// at the start of a step while the side has credit: each side earns one order every
// ORDER_EVERY steps (3 a second), up to ORDER_BURST saved up. A move order runs its route
// searches at once (about 10 ms per tank across island_01, 50 ms for a group of five), so a
// client sending too fast, on any number of connections, costs its side's share and never
// stalls the loop; a person tapping orders never notices the limit. Only while playing, only for the
// sender's side; orders for tanks that are not its live tanks change nothing (orderMove and
// orderAttack ignore them), and only a move refused as 'blocked' or 'unreachable' is answered
// ('refused'). A buy ({type: 'buy', kind}, task 17) is an order like the others: the same queue
// and credit, only from a seated connection (an onlooker's is dropped), carried out by orderBuy
// for the sender's side; a refused buy is answered {type: 'refused', reason, buy: kind}. A placement ({type: 'place', kind, x, z},
// story 09) the same, by orderBuild (paid and started at once, issue #294; it runs canPlace with the connectivity check); refused: {type: 'refused', reason, place: kind, x, z}.
// An order on a radar contact ({type: 'attackContact', ids, x, z}, issue #390) by orderContact; refused: {type: 'refused', reason, contact: true, x, z}.
// An HQ extension (issue #295) is a placement as any other, against its HQ or free, a little away from it (issue #400); a page from before #400 only sends the first.
// Story 01, the Scorpion: {type: 'deploy', ids, on} by orderDeploy, never answered (it fires by itself, issue #231). The welcome carries `protocol` (PROTOCOL_VERSION): a page with another one reloads.
//
// Snapshots: every SNAP_EVERY steps while playing and in the seconds after the result, one per seated connection, with the events
// of the steps since the last one and the track stamps that connection has not had: each
// connection keeps its stamp cursor (which match, which stamp log, protocol.js stampLog, and
// how many stamps of it), set to all of them by a 'full'. A snap carries routes, structures and
// build queues only where they changed for that connection (`known`, protocol.js createKnown,
// issue #114). When send() returns false for a snap or a full (the connection is backed up),
// that connection is marked stale and what it knows is forgotten: the events it missed are
// gone, so instead of its next snap it gets a 'full' again (scorch, craters, routes, buildings:
// everything a missed snap can lose), as soon as send() takes one. Once the match has ended
// tick() keeps retrying the full (it carries the result) too: the snaps stop after those seconds.
// The stamps of a full (issue #114): from the connection's cursor on when that cursor is of the
// running match and of the log the full sends now, else all of them. So a backed-up connection
// gets only the stamps after the last snap it was sent (what send() took is delivered in order),
// and a reconnecting page whose hello names the stamps it still holds (`resume`: match, log and
// count, checked against the match's id, the log and its length; anything else counts as
// nothing) gets only the later ones. After the result the full sends the match's own log
// ('all'), numbered differently from a side's: a cursor in a side's log then gets every stamp.
// The snaps after the result go on in the log of the connection's last full.
// A new match, a seat given up and a cleared lobby forget the cursor.
// A full sent between two snaps (a reconnect) already holds the effects of the events so
// far: that connection's next snap carries only the events after it (an event cursor per
// connection), so no crater or explosion is added twice.
// A seated player's repeated Play or hello only repeats the welcome (a full can be megabytes).
//
// The computer opponent (src/sim/bot.js), when `botWait` is a number of seconds:
//   - A player who has waited that long by `now()` for a second player (and is connected)
//     gets a match against the bot, which takes the free side. A second player tapping Play
//     before then gets the normal two-player match. Nobody is told: the welcome, the full
//     state and the snapshots of a bot match are those of any match (the owner's wish), and
//     the waiting screen says only "Finding you an opponent… the crowd is restless.".
//   - {type: 'playBot'} (the player's choice [Play the computer]; also ?bot=now) is Play
//     followed by the bot match at once. That match is CLOSED (below); the match the wait
//     starts is open.
//   - Two modes, so: "Enter the arena" (play: waits for a person; after botWait the computer
//     takes the free side, and a visitor may still take over its seat) and "Play the
//     computer" (playBot: a closed match, the player chose to be alone).
//   - Closed match (playBot): no takeover. A visitor during it, on its end screen and across
//     its rematches is told 'full' (the owner knows why it is full), and its Play, playBot
//     or rematch changes nothing. The owner reconnecting with its token returns to the match
//     as in any. Its rematch is a computer match again. The flag is cleared with the seats
//     and set again by each playBot; a match the wait starts is never closed.
//   - Takeover (open bot match, from the wait): the bot only keeps a seat until a real
//     player wants it. A visitor during it is told 'idle' (Play is open, nothing says why),
//     and a Play (or playBot, or
//     a rematch) from it takes the bot's side at once: mid-match with that side's tanks as
//     they are (their orders cleared), or on the end screen (then a rematch needs both
//     players, as in any match of two). The bot stops; the first player is told nothing
//     new and plays on. So two phones that tap Play a little apart always end up in one
//     match. With both seats held by players, a visitor is told 'full' as before.
//     The takeover does not wait for the first player: one who is away (dropped, locked
//     phone) keeps its seat and comes back to the match with its token, now against the
//     newcomer. (A newcomer on another tab or after clearing its storage has a new token, so
//     it is a new player and takes the bot's side.)
//   - A bot that throws (a bug) is dropped and logged once; the match goes on for the player
//     with that side's tanks standing, and the seat stays open to a takeover (not in a closed match).
//     The bot's seat can never be claimed by a hello: it has no token. Its orders go through orderMove / orderAttack for its own side, with
//     a player's order credit, at most one a step and never in a step that carried out the
//     player's order (createBotDriver in bot.js).
//   - Rematch: the human's ask starts the new match at once (the bot is always ready).
//   - Leaving: only the human counts; gone RULES.abandonTime, the lobby is cleared as for
//     two players.

import { RULES, MONEY_SCALE } from '../src/sim/rules.js';
import { seesTank } from '../src/sim/vision.js';
import { orderMove, orderAttack, orderBuy, orderBuild, orderDeploy, stepMatch, drainEvents } from '../src/sim/match.js';
import { aftermathBusy, stepAftermath } from '../src/sim/aftermath.js';
import { orderDrone } from '../src/sim/uav.js';
import { orderLaunch, orderLoad } from '../src/sim/bomber.js';
import { orderAirstrike } from '../src/sim/airstrike.js'; // the Vulture (issue #437)
import { orderContact } from '../src/sim/radar.js';
import { encodeFull, encodeSnap, createKnown, stampLog, PROTOCOL_VERSION, DIFFICULTIES } from '../src/net/protocol.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { hqOf, hqState } from '../src/sim/structures.js';
import { createBot as defaultCreateBot, createBotDriver } from '../src/sim/bot.js';
import { randomProfile } from '../src/net/profile.js';

export const SNAP_EVERY = 1; // steps per snapshot: 30 a second at SIM_DT = 1/30 (#398: a tap is answered sooner; 0.8 kB/s more with 10 tanks, 2.1 with 25)
export const ORDER_EVERY = 10; // steps per order credit of a side: 3 orders a second
export const ORDER_BURST = 4; // order credits a side can save up
export const QUEUE_MAX = 4; // orders waiting per connection at most
export const LEVEL_GRACE = 15; // seconds (jarvis serves over Wi-Fi; a phone reload can take ~8 s) a match waits at most for seated pages to move to its level

/** A random token for a first visit. */
function randomToken() {
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63];
  return s;
}

/**
 * A lobby. `createMatch()` returns a new match (level, fresh navigation grid, mode and seed
 * bound by the caller); `now()` is the time in seconds (for leaving and the bot's wait);
 * `send(conn, message)` delivers a message and returns false when it could not. `botWait`:
 * seconds a lone player waits before the computer takes the other side (null: never);
 * `createBot(side, {difficulty})` makes the bot for a match (#302: difficulty is the player's pick for a closed computer match, 'normal' for the auto-bot and a takeover; src/sim/bot.js createBot; the server seeds it);
 * `log(text)` reports a bot that failed (it is dropped and the match goes on without it).
 * `defaultLevel`: the level when the first Play names none (or one `hasLevel` refuses);
 * `createMatch(level)` is then called with the lobby's level for every match.
 * `random()`: [0, 1) for the first player's side (tests inject it).
 * `botProfile`: the {name, avatar} of the computer opponent (else a random one per match); `abandonTime`: seconds in place of
 * RULES.abandonTime, null: the match goes on without anybody; `onEnd({match, result, left})`: once per match, after everybody has been
 * told: `result` null when it was cleared without one, `left` the side that left or null (#269: the rooms of server/journey/manager.js).
 * `shut(computer)`: the owner closed the game, or (`computer`) switched off playing the computer (#480): no new match begins; one that runs goes on.
 * `newMatchId()`: a name for each match (8-64 letters, digits, '_' or '-'; random, so a page never resumes a match of a server before a restart).
 */
export function createLobby({
  createMatch, now, send, newToken = randomToken, botWait = null, createBot = (side, opts) => defaultCreateBot(side, opts), log = () => {}, gameLog = () => {},
  random = Math.random, profileRandom = Math.random, defaultLevel = null, hasLevel = (name) => name === defaultLevel, rulesInfo = null, closeConn = null, newMatchId = randomToken,
  botProfile = null, abandonTime, onEnd = null, shut = () => false,
}) {
  // Old pages (issue #32, protocol.js PROTOCOL_VERSION): a hello whose `v` differs is never seated and never gets a match (its standing
  // is 'full'), so it never reads money on a scale it does not know. A page from before the version existed cannot be told to reload,
  // but it reloads when it is welcomed after a 1001 close (client.js onRestart). So every outdated hello is welcomed (with a token: a
  // page that had none stores it and comes back with it) and then closed with 1001 (`closeConn`); its reconnect is welcomed and the
  // page reloads for the new files. No loop: a token is closed at most OUTDATED_CLOSES times per OUTDATED_WINDOW seconds (one page
  // uses two per reload: the close and its reconnect's), so a second tab on the same token still reloads, and a page that stays old
  // (a stale cache) reloads at most three times and then stays on 'full'. At most OUTDATED_MAX tokens are remembered.
  const outdatedCloses = new Map(); // token -> now() of its recent closes
  const OUTDATED_MAX = 1000;
  const OUTDATED_CLOSES = 6;
  const OUTDATED_WINDOW = 600;
  const conns = new Map(); // conn -> {token, side, match, log, stamps: its stamp cursor (see the header), known, stale, eventsFrom, queue: orders}
  let seats = [null, null]; // {token, goneSince: seconds | null}, or the bot's {token: null, bot: true, goneSince: null, profile}
  const profiles = new Map(); // token -> {name, avatar} (issue #109: its hello or a later 'profile' message)
  const PROFILES_MAX = 4096; // a bound on the map: past it, it is cleared (a seated player's next hello or profile sets its own again)
  let state = 'idle'; // 'idle' | 'waiting' | 'playing' | 'ended'
  let playsOn = false; // 'ended': the match still plays on for who watches it (playOn below)
  let level = null; // the match's level folder, from the first Play until the seats are cleared
  let nextLevel = null; // on the end screen: the rematch's level, named by the first to ask
  let holdUntil = null; // now() until which a new match waits for pages to move to its level (null: not held)
  let match = null;
  let matchId = null; // the match's name in every full state (a reconnecting page's cursor names it)
  let memories = []; // [side 0, side 1] fog memories of the match (src/sim/fog_memory.js)
  let steps = 0;
  let events = []; // match events since the last snap
  let rematch = [false, false];
  const FULL_CREDIT = ORDER_BURST * ORDER_EVERY;
  let credit = [FULL_CREDIT, FULL_CREDIT]; // in steps: ORDER_EVERY of them buy one order (see the header)
  let waitingSince = null; // now() when the lone player took a seat
  let botSide = null; // the bot's side while its seat is taken
  let difficulty = 'normal'; // #302: the pick of the playBot that started the closed match; kept across its rematches
  let closed = false; // the bot match came from playBot: no takeover, visitors are told 'full'
  let driver = null; // the bot of the current match (createBotDriver)
  let left = new Set(); // tokens that left this match (Leave match): never seated in it again; cleared when it ends, a new one starts or the lobby clears
  let leftAt = [null, null]; // per side: match seconds when its player left (the game log)
  let startDifficulty = 'normal'; // #302: the difficulty the match's bot started with
  let startMode = null; // the match's mode when it started (the game log; a leave turns it into a bot match later)

  const human = (side) => !!seats[side] && !seats[side].bot;
  const sideOf = (token) => (human(0) && seats[0].token === token ? 0 : human(1) && seats[1].token === token ? 1 : null);
  const present = (side) => [...conns.values()].some((c) => c.token !== null && c.side === side);
  const watched = () => present(0) || present(1);

  function standing(c) {
    if (c.outdated) return 'full'; // an old page: no seat, no match (see above)
    if (c.side !== null) return state;
    if (left.has(c.token)) return 'full'; // the leaver watches this match until it ends (it cannot take its seat back)
    return (human(0) && human(1)) || closed ? 'full' : 'idle'; // the bot's seat is open to a player, unless closed
  }

  function welcome(conn) {
    const c = conns.get(conn);
    const msg = { type: 'welcome', token: c.token, side: c.side, state: standing(c), level, protocol: PROTOCOL_VERSION };
    if (msg.state === 'ended') { msg.rematch = [...rematch]; msg.nextLevel = nextLevel; }
    const rules = rulesInfo?.(); // the published rules of the match (t39): {version, diff}
    if (rules) msg.rules = rules;
    if (seats[0] || seats[1]) msg.players = [0, 1].map(seatProfile); // issue #109: the two seats' names and avatars
    send(conn, msg);
  }

  /** Seat `side`'s {name, avatar}: the player's own, the bot's per-match one, or null. */
  function seatProfile(side) {
    const s = seats[side];
    if (!s) return null;
    if (s.bot) return s.profile;
    if (!profiles.has(s.token)) setProfile(s.token, randomProfile(profileRandom)); // a page that sent none (an old one): a name all the same, so no seat stands out
    return profiles.get(s.token);
  }

  function setProfile(token, profile) {
    if (!profiles.has(token) && profiles.size >= PROFILES_MAX) profiles.clear();
    profiles.set(token, profile);
  }

  /** The connection holds no stamps (of this match) any more. */
  const forget = (c) => { c.match = null; c.log = null; c.stamps = 0; };

  /**
   * The full state to a seated connection, its stamps from the connection's cursor on (see the header). `resume`: a hello's
   * {match, log, count}, taken as the cursor when it is of this match, of the log sent now and not past its end.
   */
  function sendFull(conn, resume = null) {
    const c = conns.get(conn);
    if (!match || c.side === null) return;
    const mem = memories[c.side];
    mem.update(match); // up to this step: the events since the last snap are in the full, not sent again
    const log = stampLog(match, c.side, mem); // after the result the full sends the match's own log
    const count = log === 'all' ? match.tracks.count : mem.tracks.count;
    if (resume && resume.match === matchId && resume.log === log && resume.count <= count) { c.match = matchId; c.log = log; c.stamps = resume.count; }
    const from = c.match === matchId && c.log === log && c.stamps <= count ? c.stamps : 0;
    const known = createKnown();
    const full = encodeFull(match, c.side, state, level, mem, { from, known });
    full.match = matchId;
    const rules = rulesInfo?.();
    if (rules) full.rules = rules;
    if (send(conn, full) !== false) { c.match = matchId; c.log = log; c.stamps = count; c.known = known; c.stale = false; }
    else { c.stale = true; c.known = null; }
  }

  /** Every connection after hello gets its welcome again (nothing else). */
  function broadcastWelcome() {
    for (const [conn, c] of conns) if (c.token !== null) welcome(conn);
  }

  /** Every connection after hello gets its welcome; seated ones the full state too when `full`. */
  function broadcast(full = false) {
    for (const [conn, c] of conns) {
      if (c.token === null) continue;
      welcome(conn);
      if (full) sendFull(conn);
    }
  }

  /** Empties the events since the last snap (and every connection's place in them). */
  function clearEvents() {
    events = [];
    for (const c of conns.values()) c.eventsFrom = 0;
  }

  /** A full again to every seated connection still stale (sendFull clears it when it went): it holds the events so far. */
  function retryStale() {
    for (const [conn, c] of conns) {
      if (!c.stale || c.side === null) continue;
      sendFull(conn);
      if (!c.stale) c.eventsFrom = events.length;
    }
  }

  function startMatch() {
    left.clear(); // a new match: whoever left the last one may play this one
    leftAt = [null, null];
    if (nextLevel !== null) level = nextLevel;
    nextLevel = null;
    match = createMatch(level);
    matchId = newMatchId();
    for (const c of conns.values()) forget(c);
    drainEvents(match);
    memories = [createFogMemory(0), createFogMemory(1)]; // story 14: what each side last saw, kept whether its player is here or not (a reconnect gets it back)
    for (const m of memories) m.update(match);
    holdUntil = null;
    state = 'playing';
    steps = 0;
    clearEvents();
    rematch = [false, false];
    credit = [FULL_CREDIT, FULL_CREDIT];
    waitingSince = null;
    driver = botSide === null ? null : createBotDriver(createBot(botSide, { difficulty: closed ? difficulty : 'normal' }), { every: ORDER_EVERY, burst: ORDER_BURST });
    startDifficulty = closed ? difficulty : 'normal';
    startMode = botSide === null ? 'online' : closed ? 'computer' : 'auto-bot';
    for (const c of conns.values()) c.queue.length = 0;
    if (!onLevel()) holdUntil = now() + LEVEL_GRACE; // decided before the broadcast that moves the pages
    broadcast(true);
  }

  /** One line to the game log for the match as it stands (finished, or abandoned with `reason`). Never throws. */
  function logMatch(reason) {
    try {
      const r = match.result, st = match.stats;
      gameLog({
        ended: new Date().toISOString(), level, mode: startMode ?? (botSide === null ? 'online' : closed ? 'computer' : 'auto-bot'), // as it started
        ...(startMode === 'computer' && { difficulty: startDifficulty }),
        seed: match.seed, duration: Math.round(match.time * 10) / 10, moneyScale: MONEY_SCALE, // issue #32: money fields x1000 since this marker (older records: 1)
        winner: r ? r.winner : null, reason: reason ?? r.reason,
        sides: [0, 1].map((s) => ({
          player: seats[s]?.bot ? 'bot' : 'human', hq: hqOf(match, s)?.hp ?? 0, hqState: hqState(match, s), bought: { ...st[s].boughtBy }, lost: { ...st[s].lostBy },
          spent: st[s].spent, buildSpent: st[s].buildSpent ?? 0,
          built: { ...st[s].builtBy }, structuresLost: st[s].structuresLost ?? 0, turretKills: st[s].turretKills ?? 0,
          extensionAt: st[s].extensionAt ?? null, hqLostAt: st[s].hqLostAt ?? null,
          leftAt: leftAt[s], // match seconds when this side's player left (Leave match; the computer played it from then), or null
        })),
      });
    } catch (err) {
      log(`game log failed: ${err && err.message ? err.message : err}`, 'battle.log', { err });
    }
  }

  /** Whether every seated player has a connection whose page shows the match's level. */
  function onLevel() {
    for (const side of [0, 1]) {
      if (!human(side)) continue;
      const ok = [...conns.values()].some((c) => c.token !== null && c.side === side && (c.level === null || c.level === level));
      if (!ok) return false;
    }
    return true;
  }

  /** The lone waiting player gets the bot on the free side. */
  function startBotMatch(isClosed = false, picked = 'normal') {
    closed = isClosed;
    difficulty = picked;
    botSide = seats[0] ? 1 : 0;
    seats[botSide] = { token: null, bot: true, goneSince: null, profile: botProfile ?? randomProfile(profileRandom) }; // a name like a person's (the owner: nobody is told)
    startMatch();
  }

  function snaps() {
    for (const m of memories) m.update(match);
    for (const [conn, c] of conns) {
      if (c.side === null) continue;
      if (c.stale) { sendFull(conn); continue; }
      const mine = c.eventsFrom ? events.slice(c.eventsFrom) : events;
      const mem = c.log === 'all' ? null : memories[c.side]; // its full came after the result: it counts the stamps of the match's own log
      c.known ??= createKnown();
      if (send(conn, encodeSnap(match, mine, c.stamps, c.side, mem, c.known)) !== false) c.stamps = (mem ?? match).tracks.count;
      else { c.stale = true; c.known = null; } // the full that follows tells it everything again
    }
    for (const m of memories) m.settle();
    clearEvents();
  }

  /**
   * One step of the seconds after the result (issue #355, aftermath.js), for the eye: snapshots only; the log and onEnd had the match when it was
   * decided. Over for good when they are up, when nobody with a seat is connected any more, and when a step fails.
   */
  function playOn() {
    playsOn = false;
    if (!watched()) return;
    stepAftermath(match);
    events.push(...drainEvents(match));
    steps++;
    const more = aftermathBusy(match);
    if (steps % SNAP_EVERY === 0 || !more) snaps();
    playsOn = more;
  }

  function hello(conn, c, token, pageLevel, v = PROTOCOL_VERSION, profile = null, resume = null) {
    if (c.token !== null) return welcome(conn); // already known: just the standing again
    if (v !== PROTOCOL_VERSION) { // an old page (see the top of createLobby)
      c.outdated = true;
      c.token = token ?? newToken();
      c.level = pageLevel ?? null;
      welcome(conn);
      if (!closeConn) return;
      const t = now();
      const recent = (outdatedCloses.get(c.token) ?? []).filter((x) => t - x < OUTDATED_WINDOW);
      if (recent.length >= OUTDATED_CLOSES) return; // it stays old after three reloads: left on 'full'
      if (!outdatedCloses.has(c.token) && outdatedCloses.size >= OUTDATED_MAX) outdatedCloses.clear();
      outdatedCloses.set(c.token, [...recent, t]);
      log(`a page on protocol ${v} (the server's is ${PROTOCOL_VERSION}): welcomed, then closed with 1001 so it reloads`, 'page.old', { protocol: v });
      closeConn(conn);
      return;
    }
    c.level = pageLevel ?? null;
    c.token = token ?? newToken();
    if (profile) setProfile(c.token, profile);
    c.side = sideOf(c.token);
    if (c.side !== null) seats[c.side].goneSince = null;
    welcome(conn);
    sendFull(conn, resume);
    c.eventsFrom = events.length; // the full holds the events so far
  }

  function play(conn, c, wanted) {
    if (c.side !== null) return welcome(conn); // seated already: it has the full state
    if (!seats[0] && !seats[1]) {
      seats[random() < 0.5 ? 0 : 1] = { token: c.token, goneSince: null };
      level = wanted !== undefined && wanted !== null && hasLevel(wanted) ? wanted : defaultLevel;
      state = 'waiting';
      waitingSince = now();
    } else if (state === 'waiting' && !(seats[0] && seats[1])) {
      seats[seats[0] ? 1 : 0] = { token: c.token, goneSince: null };
    } else if (botSide !== null && !closed && !left.has(c.token)) return takeOver(conn, c);
    else return welcome(conn); // full (or the leaver of this match)
    for (const k of conns.values()) k.side = k.token === null ? null : sideOf(k.token);
    if (seats[0] && seats[1]) startMatch();
    else broadcast();
  }

  /**
   * A player takes the bot's side (see the header): the bot stops, that side's tanks keep
   * where they are with no orders, and the newcomer gets its welcome and the full state.
   */
  function takeOver(conn, c) {
    const side = botSide;
    seats[side] = { token: c.token, goneSince: null };
    botSide = null;
    driver = null;
    rematch[side] = false;
    if (match) {
      for (const t of match.tanks) {
        if (t.side !== side) continue;
        t.path = null; t.dest = null; t.target = null; t.attackAngle = null; t.chase = null;
        if (t.mark) t.mark = null; // a Viper's waiting shot at a contact (radar.js)
      }
    }
    for (const k of conns.values()) k.side = k.token === null ? null : sideOf(k.token);
    for (const [k, kc] of conns) {
      if (kc.token === null) continue;
      if (kc.side === side) { welcome(k); sendFull(k); kc.eventsFrom = events.length; kc.queue.length = 0; }
      else if (kc.side === null) welcome(k); // other visitors: now 'full'
    }
  }

  /** Play, then the closed bot match at once. */
  function playBot(conn, c, wanted, picked) {
    if (c.side === null) play(conn, c, wanted);
    if (c.side !== null && state === 'waiting' && !seats[1 - c.side]) startBotMatch(true, DIFFICULTIES.includes(picked) ? picked : 'normal');
  }

  function carryOut(conn, c, o) {
    if (o.type === 'move') {
      const r = orderMove(match, c.side, o.ids, o.x, o.z);
      if (!r.ok && (r.reason === 'blocked' || r.reason === 'unreachable')) send(conn, { type: 'refused', reason: r.reason, x: o.x, z: o.z });
    } else if (o.type === 'buy') {
      const r = orderBuy(match, c.side, o.kind);
      if (!r.ok) send(conn, { type: 'refused', reason: r.reason, buy: o.kind });
    } else if (o.type === 'deploy') orderDeploy(match, c.side, o.ids, o.on);
    else if (o.type === 'drone') { // issue #263: a Kestrel's drone; a refusal at the point (a watch) or with no point (a strike)
      const r = orderDrone(match, c.side, o);
      if (!r.ok && r.reason !== 'ended') send(conn, { type: 'refused', reason: r.reason, drone: true, ...(o.target === undefined && { x: o.x, z: o.z }) });
    }
    else if (o.type === 'launch') { // issue #375: a Condor's drone
      const r = orderLaunch(match, c.side, o);
      if (!r.ok && r.reason !== 'ended') send(conn, { type: 'refused', reason: r.reason, launch: true, ...(o.target === undefined && { x: o.x, z: o.z }) });
    } else if (o.type === 'strike') { // issue #437: a Vulture
      const r = orderAirstrike(match, c.side, o);
      if (!r.ok && r.reason !== 'ended') send(conn, { type: 'refused', reason: r.reason, strike: true });
    } else if (o.type === 'load') {
      const r = orderLoad(match, c.side, o.id);
      if (!r.ok && r.reason !== 'ended') send(conn, { type: 'refused', reason: r.reason, load: o.id });
    } else if (o.type === 'attackContact') { // issue #390: a Viper's missile at a radar contact
      const r = orderContact(match, c.side, o.ids, o.x, o.z);
      if (!r.ok && r.reason !== 'ended') send(conn, { type: 'refused', reason: r.reason, contact: true, x: o.x, z: o.z });
    }
    else if (o.type === 'place') { // canPlace with the connectivity check runs inside orderBuild: the server validates every placement
      const r = orderBuild(match, c.side, o.kind, o.x, o.z, o.dir);
      if (!r.ok) send(conn, { type: 'refused', reason: r.reason, place: o.kind, x: o.x, z: o.z, dir: o.dir });
    } else {
      const foe = match.tanks.find((k) => k.id === o.target);
      if (foe && !seesTank(match, c.side, foe)) return; // 'invalid': a tank the side cannot see (orderAttack refuses an unseen building itself)
      orderAttack(match, c.side, o.ids, o.target);
    }
  }

  /** Clears the seats and the match: the lobby is open again ('idle'). `reason` goes to the game log when a match was running. */
  function clearLobby(reason, leaver = null) {
    const running = state === 'playing' ? match : null;
    if (state === 'playing' && match) logMatch(reason);
    left.clear();
    leftAt = [null, null];
    seats = [null, null];
    level = null; // the next first Play chooses again
    nextLevel = null;
    holdUntil = null;
    match = null;
    matchId = null;
    botSide = null;
    closed = false;
    difficulty = 'normal';
    driver = null;
    waitingSince = null;
    state = 'idle';
    clearEvents();
    rematch = [false, false];
    for (const c of conns.values()) { c.side = null; c.queue.length = 0; c.known = null; forget(c); }
    broadcast();
    if (running) onEnd?.({ match: running, result: running.result, left: leaver });
  }

  /**
   * Leave match (the settings sheet, polish task 13; owner decision on issue #13): the player of
   * `c` gives up its seat now, on every connection of its token. Against a person, while playing,
   * the match ends at once with the other side as winner (result reason 'left', logged like any
   * result, the leaver's `leftAt` set) and that player gets the end screen; then, as on the end
   * screen, the computer takes the leaver's side and is ready for the rematch at once (the other
   * player's own ask names the rematch's level). The leaver cannot return to that
   * match: its token is kept in `left` until the match ends, a new one starts or the lobby
   * clears; until then it is told 'full' (it watches) and its Play, playBot or rematch never
   * takes the seat back. Another visitor may still take the seat over (the takeover rule).
   * Alone (waiting), against the computer, or with the other player's seat empty, the lobby is
   * cleared as when both players are gone RULES.abandonTime. The game log keeps the match's mode
   * as it started and each side's `leftAt`.
   */
  function leave(conn, c) {
    if (c.side === null) return welcome(conn);
    const side = c.side;
    for (const k of conns.values()) if (k.token === c.token) { k.side = null; k.queue.length = 0; k.known = null; forget(k); } // its page drops the match
    if (match) leftAt[side] = Math.round(match.time * 10) / 10;
    if (!human(1 - side) || (state !== 'playing' && state !== 'ended')) { clearLobby('left', side); return; }
    const running = state === 'playing' && !match.result;
    if (running) { // owner decision (#176): leaving a running match against a person is a loss
      match.result = { winner: 1 - side, reason: 'left' };
      match.events.push({ type: 'ended', winner: 1 - side, reason: 'left' });
      const decision = drainEvents(match);
      events.push(...decision);
      snaps(); // the opponent gets the 'ended' event (the leaver's connections are seatless already)
      if (steps % SNAP_EVERY === 0) { // its page drops a second snapshot of one moment (src/net/interp.js push), so the next one tells all of it again
        events.push(...decision);
        for (const k of conns.values()) if (k.log === 'all') k.eventsFrom = events.length; else k.known = null; // 'all': it was backed up, and got a full with the result just now
      }
      logMatch();
      state = 'ended';
      playsOn = watched();
      holdUntil = null; // a leave in the level-change hold ends the hold too
      for (const k of conns.values()) k.queue.length = 0;
    }
    left.add(c.token);
    seats[side] = { token: null, bot: true, goneSince: null };
    botSide = side;
    closed = false;
    rematch[side] = true; // the bot is always ready
    if (rematch[0] && rematch[1]) { startMatch(); return; }
    broadcast();
    if (running) onEnd?.({ match, result: match.result, left: side });
  }

  return {
    /** A new connection; nothing is sent until its hello. */
    open(conn) {
      conns.set(conn, { token: null, side: null, level: null, match: null, log: null, stamps: 0, known: null, stale: false, eventsFrom: 0, queue: [] });
    },

    /** A parsed client message (parseClientMessage) from `conn`. */
    message(conn, msg) {
      const c = conns.get(conn);
      if (!c || !msg) return;
      if (msg.type === 'hello') {
        const seated = sideOf(msg.token ?? '') !== null;
        hello(conn, c, msg.token, msg.level, msg.v, msg.profile ?? null, msg.resume ?? null);
        if (seated && msg.profile) broadcastWelcome(); // a seated player's name may have changed: the other side sees it
        return;
      }
      if (c.token === null || c.outdated) return; // nothing before hello; nothing from an old page
      if ((['play', 'playBot', 'rematch'].includes(msg.type) && shut(false)) || ((msg.type === 'playBot' || (msg.type === 'rematch' && closed)) && shut(true))) return welcome(conn);
      if (msg.type === 'play') return play(conn, c, msg.level);
      if (msg.type === 'playBot') return playBot(conn, c, msg.level, msg.difficulty);
      if (msg.type === 'leave') return leave(conn, c);
      if (msg.type === 'profile') { // issue #109: a new name or avatar; everybody's welcome shows it when the player is seated
        setProfile(c.token, msg.profile);
        return c.side !== null ? broadcastWelcome() : welcome(conn);
      }
      if (msg.type === 'rematch') {
        if (state === 'ended' && c.side === null && botSide !== null && !closed && !left.has(c.token)) return takeOver(conn, c);
        if (state !== 'ended' || c.side === null) return;
        const askedBy = (side) => rematch[side] && !seats[side]?.bot; // the bot is always ready: its flag names nothing
        if (!askedBy(0) && !askedBy(1) && nextLevel === null) { // the first person to ask names the level
          nextLevel = msg.level !== undefined && msg.level !== null && hasLevel(msg.level) ? msg.level : level;
        }
        rematch[c.side] = true;
        if (botSide !== null) rematch[botSide] = true; // the bot is always ready
        if (rematch[0] && rematch[1]) startMatch();
        else broadcast();
        return;
      }
      if ((msg.type === 'move' || msg.type === 'attack' || msg.type === 'buy' || msg.type === 'place' || msg.type === 'deploy' || msg.type === 'drone' || msg.type === 'launch' || msg.type === 'load' || msg.type === 'attackContact' || msg.type === 'strike') && state === 'playing' && c.side !== null && c.queue.length < QUEUE_MAX) {
        c.queue.push(msg);
      }
    },

    /** The connection closed. */
    close(conn) {
      const c = conns.get(conn);
      if (!c) return;
      conns.delete(conn);
      if (c.side !== null && seats[c.side] && !present(c.side)) seats[c.side].goneSince = now();
      playsOn &&= watched();
    },

    /** One step of the match (SIM_DT) while playing: orders, the rules, snapshots, the result; then of the seconds after it (`lingering`). */
    step() {
      if (state === 'ended' && playsOn) return playOn();
      if (state !== 'playing' || !match) return;
      if (holdUntil !== null) { // the level-change hold (see the header)
        if (now() < holdUntil && !onLevel()) {
          for (const c of conns.values()) c.queue.length = 0;
          return;
        }
        holdUntil = null;
      }
      for (const side of [0, 1]) credit[side] = Math.min(FULL_CREDIT, credit[side] + 1);
      let ordered = false;
      for (const [conn, c] of conns) {
        if (c.side === null || !c.queue.length || credit[c.side] < ORDER_EVERY) continue;
        credit[c.side] -= ORDER_EVERY;
        carryOut(conn, c, c.queue.shift());
        ordered = true;
      }
      // The bot thinks and orders only in a step without a player's route searches. A bot
      // that throws is dropped (logged once): the match goes on without it.
      if (driver) {
        try {
          driver.step(match, { busy: ordered });
        } catch (err) {
          driver = null;
          log(`bot stopped: ${err && err.stack ? err.stack : err}`, 'battle.bot', { err });
        }
      }
      if (!match.result) {
        stepMatch(match);
        events.push(...drainEvents(match));
        steps++;
      }
      if (match.result) {
        snaps(); // the last steps' events, the 'ended' among them
        logMatch();
        state = 'ended';
        playsOn = watched();
        left.clear(); // the match is over: its leavers get the normal start screen (a visitor's takeover rule again)
        for (const c of conns.values()) c.queue.length = 0;
        broadcast();
        retryStale(); // a connection whose last snap was refused still needs the result
        onEnd?.({ match, result: match.result, left: null });
      } else if (steps % SNAP_EVERY === 0) snaps();
    },

    /**
     * Retries the full for stale connections once the match has ended; clears the lobby when
     * both seated players have been gone for RULES.abandonTime.
     */
    tick() {
      if (state === 'ended') retryStale();
      if (state === 'idle') return;
      if (state === 'waiting' && !shut(false) && botWait !== null && waitingSince !== null && present(seats[0] ? 0 : 1) && now() - waitingSince >= botWait) {
        startBotMatch();
        return;
      }
      if (abandonTime === null) return;
      const taken = seats.filter((s) => s && !s.bot); // only the players count for leaving
      if (taken.some((s) => s.goneSince === null)) return;
      if (now() - Math.max(...taken.map((s) => s.goneSince)) < (abandonTime ?? RULES.abandonTime)) return;
      clearLobby('abandoned');
    },

    get state() { return state; },
    /** Whether the decided match still plays on: step() is to be called at the pace of a running one (issue #355). */
    get lingering() { return state === 'ended' && playsOn; },
    /** The match's level folder (null while nobody has tapped Play). */
    get level() { return level; },
    /** On the end screen: the rematch's level once somebody asked, else null. */
    get nextLevel() { return nextLevel; },
    /** Whether the new match waits for pages to move to its level (the level-change hold). */
    get held() { return holdUntil !== null; },
    get match() { return match; },
    /** One line in the game log for a match that its owner ends before it is over (journey/manager.js makeRoom). */
    logAbandoned() { if (state === 'playing' && match) logMatch('abandoned'); },
    /** The running match's name in its full states (null without a match). */
    get matchId() { return matchId; },
    /** [side 0, side 1] fog memories of the match (story 14; for tests). */
    get memories() { return memories; },
    get seats() { return seats.map((s) => (s ? { ...s } : null)); },
    /** The bot's side while it plays (null in a match of two players or none). */
    get botSide() { return botSide; },
    /** The bot of the current match (createBotDriver: {bot, stats}), or null. */
    get bot() { return driver; },
  };
}
