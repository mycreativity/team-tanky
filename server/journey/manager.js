// Many battles at once (#269): the search, finding an opponent, the rooms, coming back, giving up, results. Pure like server/lobby.js: no
// sockets and no timers; server/main.js steps it (startLoop) and server/journey/index.js gives it the asks and the connections.
//
// A battle goes 'found' -> 'countdown' -> 'running' -> over. The first two live here only; when the countdown ends a room is made, a
// createLobby of its own with its own match, rules version and seat tokens. Over: the results are stored, sent, and nothing is left of it
// but the picture: decided, it plays on for its last seconds (below).
//
// Searching (search.start). One search per player; the connection that asked last has it ('stopped' to the one before).
//   - Two who search get a battle when their ranks are close: REACH ranks apart at first, one more every REACH_EVERY seconds, any after
//     ANY_RANK. The one who waits longest chooses first, the closest rank.
//   - Alone for `botAfter` seconds (random, 15 to 25): the computer steps in. NOBODY IS TOLD: its Person comes from results.js (a name
//     of many forms, a rank about the searcher's as RANK_SPREAD says, seen again now and then), `found` and everything after has the same
//     fields, and it is "ready" after a time like a phone that loads (botReady). `vs: 'computer'` gets it at once.
//   - A searcher without a connection meets nobody. Back within AWAY seconds (link.js asks again by itself) it keeps its place.
//   - No cap (#367), unless `cap` is given: then that many battles at once at most (found ones and today's lobby's match count), and the
//     others wait in line, 'busy' with their `place`.
//     While somebody waits, a battle none of whose players has had any connection (hangar too) for ABANDONED seconds ends, the longest
//     empty one first, as many as the line needs (two who will meet need one): a defeat, reason 'left', for each of them.
// Found. battle.ready from both, or GRACE after found, starts the countdown for both. Until then search.stop ends it: the other one
//   searches on with the time it had. Somebody who is gone and not back at the end of GRACE does not get into the battle either.
// Countdown: nobody can stop it. At zero both are seated (also one who just dropped; not in a battle of two friends, see there) and the first full state starts them together.
// Running. A seat stays the player's until the battle ends; the battle goes on without its players (no RULES.abandonTime). A hello whose
//   `resume.match` is the battle (the id of `found` is also the match's id) is seated at once; any other hears of it in its welcome
//   (Running) and asks battle.back. A new connection of a player in 'found' or 'countdown' gets `found` (and `countdown`) after
//   its welcome. Two devices of one player may both be seated. Giving up or leaving: a defeat, reason 'left'.
// Over. `result` goes to every connection of the player that is online, and in every welcome until result.seen (the newest MAX_RESULTS;
//   older ones count as seen). A store that fails is tried again every second; meanwhile nothing is sent.
// The seconds after it (#355, `lingering`). A battle with a winner or a draw plays on in its room (lobby.js, src/sim/aftermath.js) and sends
//   its snapshots to the connections that were in it, and to nobody else. To the rest of this file it is over: it is in no other list, takes
//   no message and no place, and end() cannot come to it again. A player who searches gets nothing more of it, on any device; when nobody
//   watches it any more, when it fails and when its seconds are up it is let go.
// The store is async (#333) and no step or tick waits for it. A search keeps its player as read when it began (`me`; refresh() for what
//   changes after that), the computer's person is picked before the battle is made (prepare), and results are stored on the side (save).
// stop() (the server goes down): every running battle ends as a draw with reason 'server', stored before the sockets close.
//
// Loadouts (#271): each side's is fixed when the room is made. A player's is its saved one (players.js); the computer's comes from
// botLoadout for its person's rank, from the units that rank has (given by the ranks up to it: botUnits),
// seeded by the battle and the name. The match (createMatch(level, {loadouts})) refuses a buy outside it, and each full state carries the
// seat's own (protocol.js encodeFull `loadout`).
// Looks (#275): each side's sticker and camo are fixed at found (so J07 shows what the battle shows, #279), a player's as it is at that moment, the computer's from its person, and the
// clash rule of #124 (looks.js battleLooks: two camos too alike, one side shows another) is applied once, so every full state of the battle
// (both seats, onlookers, a reconnect) carries the same `looks`.
// Two friends (#393, friends.js): direct() makes a battle of theirs without a search. From `found` on it is any other one, but until the countdown
//   both must be there (`friends.here`), and the countdown only comes when both have loaded and both phones in it show the app at that moment
//   (`friends.front`): a locked one never gets into a battle, also not at zero: then it is
//   held as before the countdown, which comes again. Not within DIRECT_GRACE: it falls through. Nobody searches on then: both hear 'stopped'.
// Rematch (#354, `offers`). A battle with a winner or a draw, which nobody left and the server did not end, is offered again to the same two
//   until one of them goes: rematch.leave (Continue), a search, another battle, no connection for AWAY seconds (REMATCH_KEEP at most). The
//   first yes counts for REMATCH_S seconds. Two yeses, both results stored (the score and what J07b says of them): a battle of the two at
//   once, on direct()'s way, so both must really be there; when it does not start nobody searches on. One push tells the other side
//   'wants', 'gone' or 'silent' (journey_protocol.js).
//   The stand-in answers as a person would (STAND_IN) with the same messages: NOTHING here may tell the page it is the computer. The computer
//   the player chose says yes within a second and never asks first.
// Its figure (#484) grows with what it destroyed, as a person's does: results.js keeps it (`standIn.look`).
// The score (#354) goes with `found`: what a player has against this opponent, read when the search began, only when they finished a battle.
// The owner's switches (#480, server/switches.js): closed, nobody gets into a battle: no search, no friend, no rematch; what was found and does not
//   count down yet is undone, and from the countdown on a battle is played to its end. A unit that is off is left out of every loadout when a room is
//   made, the computer's too. Without Fight the AI nobody finds the computer by choice. A battle that runs notices nothing of any of them.
// A room hears no more than a seat of it may: the seat tokens never leave this file, and a welcome of the room only when it says 'playing'
// or 'ended'. `rules.use(version)` puts the room's own rules into RULES before anything of it runs: RULES is one object per process.

import { errorText } from '../log_lines.js';
import { DIFFICULTIES } from '../../src/net/protocol.js';
import crypto from 'node:crypto';
import { createLobby, LEVEL_GRACE } from '../lobby.js';
import { AVATAR_COUNT } from '../../src/net/profile.js';
import { computerPerson, person } from './results.js';
import { botLoadout, normalLoadout } from '../../src/sim/loadout.js';
import { EMOTE_EVERY, emotesOf } from '../../src/journey/data/emotes.js';
import { catalogOf, looksOfRank } from '../../src/journey/data/progress.js';
import { KNOWN, battleLooks, knownTo, leastKnown } from '../../src/journey/data/looks.js';
import { everHq, isExtension } from '../../src/sim/structures.js';
import { scoreOf } from '../../src/sim/result.js';
import { standInDifficulty } from '../../src/sim/bot.js';

export const BOT_AFTER = [15, 25]; // seconds alone before the computer steps in
export const ANY_RANK = 10; // seconds after which every rank will do
export const REACH = 2, REACH_EVERY = 2; // of fifteen ranks (#452): about the same distance in rank points as 1 and 3 were of ten
export const AWAY = 10; // seconds a search is kept without a connection
export const COUNTDOWN_MS = 3000;
export const GRACE = LEVEL_GRACE; // seconds after found that a slow player can hold up the other
export const DIRECT_GRACE = 30; // the same for two friends (#393), where a phone that does not load ends it: longer, for a slow phone
export const ABANDONED = 120; // seconds without any connection of its players after which a battle gives up its place to somebody in line
export const MAX_RESULTS = 10; // unseen results in a welcome at most
const PLAYED = 4000; // seats remembered after their battle, for its speed record (#384)
export const LOAD_WINDOW = 300; // seconds of step times kept for /load.json
export const CAP = Infinity; // battles at once when nothing says otherwise: no cap (owner, #367); BATTLE_CAP sets one, see the README
const SAVE_AGAIN = 1; // seconds between two tries to store a result
export const REMATCH_S = 20; // seconds a first yes to a rematch waits for the other one (#354)
export const REMATCH_KEEP = 600; // seconds at most that a rematch is on offer while both sit on their card
/**
 * The stand-in and a rematch (#354). Left alone it does one of three, counted from the moment the result is out: gone to the hangar (`leaves`,
 * after `leavesAt` s), asks first (`asks`, after `asksAt` s), or it waits and goes after `waits` s. Asked, it answers after `answers` s: yes
 * (`yes`), or says nothing (`silent`), else it goes. [from, to] in seconds. `ready`: from a rematch's `found` until it is ready; both pages
 * have the battle loaded then, and were ready in under 25 ms (measured at 1 x and 4 x slower), so what is left is their line to the server.
 */
export const STAND_IN = { leaves: 0.2, leavesAt: [4, 10], asks: 0.2, asksAt: [4, 9], waits: [15, 40], answers: [1.5, 6], yes: 0.85, silent: 0.05, ready: [0.05, 0.4] };
/**
 * The computer's emotes (#503), a stand-in's and a chosen computer's alike: those its rank has, within the same EMOTE_EVERY. `answers`: the chance that it
 * answers one, after `answersIn` s. `kill`: the chance per unit or building it destroys, `most` times in a battle, after `killIn` s. `end`: after the battle.
 */
export const BOT_EMOTES = { answers: 0.35, answersIn: [1.5, 4], kill: 0.07, killIn: [0.8, 2.2], most: 2, end: 0.35, endIn: [1.2, 3.2] };
export const COMPUTER_ANSWERS = [0.4, 1]; // the computer the player chose: yes, after this
const NOT_IN_A_ROOM = new Set(['hello', 'play', 'playBot', 'rematch', 'profile']); // the lobby's own: who sits where is decided here
const REASONS = { base: 'buildings', draw: 'buildings', damage: 'time', left: 'left' };

const OPEN = Object.freeze({ closed: false, ai: true, off: Object.freeze([]) });

/** Seconds after found until the computer is "ready": as a phone that loads, from 0.5 s on; mostly quick (a second battle), sometimes slow. */
export function botReady(random) {
  const u = random();
  return random() < 0.55 ? 0.5 + 2 * u : 2.5 + 11 * u ** 1.5;
}

/** The units a computer person of `rank` has in `catalog` (catalogOf): those the ranks up to it give. */
export const botUnits = (catalog, rank) => catalog.ranks.filter((r) => r.id <= rank).flatMap((r) => r.units);

/** A whole number 0 .. 2^32 - 1 from `text`: the same text, the same number. */
const seedOf = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

const id24 = () => crypto.randomBytes(18).toString('base64url');
const tenth = (s) => Math.max(0, Math.round(s * 10) / 10);

/** The avatar of a name in a room's welcome (src/net/profile.js): always the same one, for a person and the computer alike. */
export const avatarOf = (name) => 1 + ([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATAR_COUNT);

/** The figures of J09 for one side: damage, units destroyed and lost, shots and hits, and the kinds of the buildings it lost (a hall of the HQ is none: it goes with it, #385). */
export function numbersOf(match, side) {
  const s = match.stats[side];
  const gone = [...(match.hqs ?? []).filter((h) => h.hp <= 0), ...(match.structures ?? []).filter((b) => b.ruin && !isExtension(b.kind))].filter((b) => b.side === side);
  return { damage: scoreOf(match)[side], destroyed: s.destroyed, lost: s.lost, shots: s.shots, hits: s.hits, buildingsLost: [...new Set(gone.map((b) => b.kind ?? 'hq'))],
    hq: everHq(match, side) }; // `damage` is the score that decides on the clock (src/sim/result.js, #356); whether it ever had an HQ
}

/**
 * `createMatch(level)`, `createBot(side)`, `gameLog` and `now` as for a lobby; `rules` {current(), use(version)}: the published version for
 * a new battle, and what makes it the one in RULES; `rates()`: the catalog's rewards for a new battle (#270), kept with it until its end; `others()`: battles outside this file that run now. `push(player, message)` sends to
 * every connection of a player. `note(what, fields)`: a line for the control room (server/log_book.js), `seal(text)`: text that only the owner can open (a result
 * that could not be stored before the server stopped). `changed(player)` tells them that the player itself changed.
 */
export function createManager({
  players, results, computers, createMatch, createBot, send, push, changed = () => {}, now, random = Math.random, log = () => {}, note = () => {}, seal = () => null, gameLog = () => {},
  knownOf = () => KNOWN, // (player): {camos, insignia}, how many of them all its pages know
  friends = { here: () => true, front: () => true, moved() {}, began() {}, fell() {}, tick() {} },
  rules = { current: () => null, use() {} }, rates = () => null, catalog = () => catalogOf(), level, cap = CAP, others = () => 0, botAfter = BOT_AFTER, clock = () => performance.now(), wall = Date.now, switches = OPEN,
  levels = [level], pageOf = () => ({ levels: [level], built: null }), // #500: the levels in turn, and (conn): which of them its page has the files of, and which one it has built (levelFor)
  tooOld = () => false, // (conn): its page is older than the oldest version that may play (#480)
}) {
  const searches = new Map(); // player -> {player, conn | null, goneAt, vs, rank, since, botAt, place: in the line while busy, or 0, me: the player, standIn: the computer's person once picked, picking, pickAt}
  const battles = new Map(); // id -> {id, stage, vs, seats: [2], foundAt, zeroAt, lobby, rules, over, inStep}
  const battleOf = new Map(); // player -> battle
  const rooms = new Map(); // conn -> {battle, seat, welcome: the room's last one to it}
  const lingering = new Map(); // battle -> its lobby: over, and still to be seen (see the header)
  const offers = new Map(); // battle id -> {id, vs, difficulty, seats: [2] {player, person, me, yes, score, rewards, act}, since, until, waiting, ready}
  const offerOf = new Map(); // player -> the rematch it can still say yes to
  // player -> {id, state, until, told}: how its last rematch closed, as it is for this player, and the connections that heard it. Kept until the
  // player's next offer, search or battle, REMATCH_KEEP after the offer at most: one for each player who was in a battle that lately.
  const closed = new Map();
  const played = new Map(); // `${battle}|${player}` -> {side, level}: who was in which battle, also after it (#384); the newest PLAYED
  const lastLevel = new Map(); // player -> the level of its last battle (#500), of the newest PLAYED
  const builtOn = new WeakMap(); // conn -> the level its page has built since its hello (#500)
  let unsaved = []; // [{entries, at}]: results the store did not take
  const saving = new Set(); // results on their way to the store
  const work = new Set(); // promises not done yet
  const track = (promise) => { work.add(promise); promise.finally(() => work.delete(promise)); return promise; }; // of a promise that never rejects
  let picks = Promise.resolve(); // one pick after the other: two at once could get the same person
  let stopping = false;

  const between = ([a, b]) => a + (b - a) * random();
  const humans = (b) => b.seats.filter((s) => s.player !== null);
  const seatOf = (b, player) => b.seats.find((s) => s.player === player);
  const foeOf = (b, seat) => b.seats[1 - seat.side];
  // #466, by player and not by a copy of it: a copy that was read just before knows nothing of it.
  const pauses = new Map(); // player -> until (ms), 0: not any more; what the owner said since this server started, before what a copy says
  const leaving = new Set(); // players that are being deleted, or were
  const paused = (x) => (pauses.get(x.player) ?? x.me?.paused ?? 0) > wall(); // {player, me}: not in battles with people
  const running = (player) => { const b = battleOf.get(player); return b?.stage === 'running' ? b : null; };
  // As `scores.foe` (results.js). The computer the player chose has a key of its own: J07 calls it the computer, so a stand-in of the same
  // name must not carry its score.
  const keyOf = (seat, vs) => seat.player ?? `${vs === 'computer' ? 'computer:' : ''}${seat.person.name.toLowerCase()}`;
  const runningOf = (b, player) => { const s = seatOf(b, player); return { id: b.id, level: b.level, side: s.side, foe: foeOf(b, s).person, looks: b.looks, elapsed: tenth(b.lobby.match.time) }; };

  // --- searching ---

  const tell = (s) => { if (s.conn) send(s.conn, { type: 'search', state: s.place ? 'busy' : 'searching', elapsed: tenth(now() - s.since), ...(s.place && { place: s.place }) }); };
  const stopped = (conn) => { if (conn) send(conn, { type: 'search', state: 'stopped', elapsed: 0 }); };

  /**
   * The level of a battle between `seats` (the people in it, #500): one that every page has the files of. A page keeps the level it has built, because another
   * one costs it a reload; two pages with different ones: either. With nothing built yet: not the one they played last, so an app that starts again brings
   * the other valley. A rematch does not come here: it stays where it was.
   */
  const builtOf = (conn) => builtOn.get(conn) ?? pageOf(conn).built;
  function levelFor(seats) {
    const pages = seats.flatMap((s) => [...s.conns]).map((conn) => { const p = pageOf(conn); return { ...p, built: builtOf(conn) }; });
    const can = levels.filter((name) => pages.every((p) => p.levels.includes(name)));
    if (can.length < 2) return can[0] ?? level;
    const one = (list) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
    const built = [...new Set(pages.map((p) => p.built).filter((name) => can.includes(name)))];
    if (built.length) return built.length === 1 ? built[0] : one(built);
    const last = seats.map((s) => lastLevel.get(s.player)), fresh = can.filter((name) => !last.includes(name));
    return fresh.length === 1 ? fresh[0] : one(fresh.length ? fresh : can);
  }

  function found(a, b, direct = false, ofFriends = false) { // `ofFriends`: made by two friends, or a rematch of such a battle (#461)
    const t = now();
    const side = random() < 0.5 ? 0 : 1; // of the first
    const seat = (s, k) => ({ player: s.player, side: k, person: person(s.me, wall()), me: s.me, token: id24(), conns: new Set([s.conn]), ready: false, search: s, again: s.again });
    const first = seat(a, side);
    const second = b ? seat(b, 1 - side)
      : { player: null, side: 1 - side, person: computerPerson(a.standIn, wall()), standIn: a.standIn, readyAt: t + (a.vs === 'computer' ? 0 : a.again ? between(STAND_IN.ready) : botReady(random)) };
    const battle = { id: id24(), stage: 'found', vs: b ? 'person' : a.vs === 'computer' ? 'computer' : 'stand-in', ...(!b && a.vs === 'computer' && a.difficulty && { difficulty: a.difficulty }), seats: side ? [second, first] : [first, second], foundAt: t, zeroAt: null };
    battle.level = a.level ?? levelFor(humans(battle)); // #500: `level` from a rematch
    for (const s of humans(battle)) s.reloads = [...s.conns].some((conn) => builtOf(conn) && builtOf(conn) !== battle.level); // its page starts again for this level: a while without a connection
    battle.looks = looksOf(battle); // #275 after the clash rule, fixed at found: J07 (#279) and the battle show the same
    battles.set(battle.id, battle);
    if (direct) battle.direct = true;
    if (ofFriends) battle.ofFriends = true;
    if (humans(battle).some((s) => s.again)) battle.rematch = true;
    for (const s of humans(battle)) s.score = s.search.scores?.get(keyOf(foeOf(battle, s), battle.vs)); // #354: before showFound
    for (const s of humans(battle)) for (const conn of s.conns) if (live.has(conn)) seen(s.player, conn); // a player made on this connection is not in liveOf yet
    for (const s of humans(battle)) { leftRematch(s.player); searches.delete(s.player); battleOf.set(s.player, battle); if (!direct) showFound(battle, s); }
    for (const s of humans(battle)) friends.moved(s.player);
    if (!direct) note('search.found', { battle: battle.id, vs: battle.vs, seconds: Math.max(0, t - a.since) });
    return battle;
  }

  function showFound(b, seat, only = null) {
    for (const conn of only ? [only] : seat.conns) {
      send(conn, { type: 'found', battle: b.id, level: b.level, side: seat.side, me: seat.person, foe: foeOf(b, seat).person, looks: b.looks, ...(seat.score && { score: seat.score }), ...(seat.again && { rematch: seat.again }) });
      if (b.stage === 'countdown') send(conn, { type: 'countdown', battle: b.id, ms: Math.max(0, Math.round((b.zeroAt - now()) * 1000)) });
    }
  }

  /** Picks the computer's person for search `s`, then looks again. A store that fails is asked again after SAVE_AGAIN. */
  function prepare(s) {
    if (s.picking || now() < (s.pickAt ?? 0)) return;
    s.picking = true;
    picks = track(picks.then(async () => {
      const not = [...battles.values(), ...offers.values()].flatMap((b) => b.seats.map((x) => x.person.name)).concat([...searches.values()].flatMap((x) => x.standIn?.name ?? []));
      s.standIn = await computers.pick({ rank: s.rank, not });
    }).catch((err) => { s.pickAt = now() + SAVE_AGAIN; log(`no computer opponent yet: ${errorText(err)}`, 'search.failed', { err }); }).then(() => { s.picking = false; if (s.standIn) match(); })
      .catch((err) => log(`the search failed: ${errorText(err)}`, 'search.failed', { err })));
  }

  /** Looks for opponents for everybody in the line, the longest waiting first. */
  function match() {
    if (!searches.size || stopping || switches.closed) return;
    const t = now();
    const line = [...searches.values()].filter((s) => s.conn).sort((a, b) => a.since - b.since);
    let free = cap - battles.size - others();
    if (free <= 0 && line.length) {
      // places as they are needed: two who will meet need one; one alone still in its wait for the computer needs none yet
      const any = line.filter((s) => s.vs === 'any'), alone = any.length % 2 && any.some((s) => t >= s.botAt) ? 1 : 0;
      const need = line.length - any.length + Math.floor(any.length / 2) + alone;
      if (need > 0 && free === 0) free += makeRoom(need, t); // above a limit that was lowered (#467) battles run on
    }
    const reach = (s) => (t - s.since >= ANY_RANK ? Infinity : REACH + Math.floor((t - s.since) / REACH_EVERY));
    const held = new Set(); // their opponent is being picked: they keep the place they got, and hear nothing (a person who is found does not either)
    for (const s of line) {
      if (free <= 0) break;
      if (!searches.has(s.player)) continue; // found by one before it
      let best = null;
      const gap = (o) => Math.abs(o.rank - s.rank);
      if (s.vs === 'any' && !paused(s)) for (const o of line) if (o !== s && o.vs === 'any' && !paused(o) && searches.has(o.player) && gap(o) <= reach(s) && (!best || gap(o) < gap(best))) best = o;
      if (!best && s.vs === 'any' && t < s.botAt) continue;
      if (!best && !s.standIn) { prepare(s); if (s.picking) { held.add(s); free--; } continue; }
      found(s, best);
      free--;
    }
    let place = 0;
    for (const s of line) {
      if (!searches.has(s.player) || held.has(s)) continue;
      const was = s.place;
      s.place = free <= 0 ? ++place : 0;
      if (s.place !== was) tell(s);
    }
  }

  /**
   * Somebody waits for a place: battles that nobody of theirs has been connected to for ABANDONED seconds end, the longest empty one first,
   * up to `want` of them. Who walked away loses (reason 'left'). Returns how many places it made.
   */
  function makeRoom(want, t) {
    const empty = [...battles.values()].filter((b) => b.stage === 'running' && b.emptySince !== null && t - b.emptySince >= ABANDONED).sort((x, y) => x.emptySince - y.emptySince).slice(0, want);
    for (const b of empty) { b.lobby.logAbandoned(); b.over = { match: b.lobby.match, result: null, left: null, walked: humans(b).map((s) => s.side) }; end([b]); }
    return empty.length;
  }

  /** Notes when the last connection of a running battle's players went (null: somebody is there). */
  function looked(b) {
    if (b.stage !== 'running') return;
    const here = humans(b).some((s) => s.conns.size || liveOf.get(s.player)?.size); // also a hangar or a welcome: not away
    if (here) b.emptySince = null; else b.emptySince ??= now();
  }

  /** Ends a battle that has not begun; its players search on, but `leaver` and whoever has no connection. */
  function undo(b, leaver = null) {
    battles.delete(b.id);
    for (const s of humans(b)) {
      battleOf.delete(s.player);
      if (b.direct) { if (s.player !== leaver) for (const conn of s.conns) stopped(conn); continue; }
      const conn = [...s.conns].at(-1) ?? null;
      if (s.player === leaver || !conn) continue;
      if (stopping || switches.closed || tooOld(conn) || (s.search.vs === 'computer' && !switches.ai)) { stopped(conn); continue; }
      const again = { ...s.search, conn, place: 0, me: s.me, standIn: null, picking: false, botAt: Math.max(s.search.botAt, now() + 3 + 5 * random()) }; // not the next moment: that would look odd
      searches.set(s.player, again);
      tell(again);
    }
    for (const s of humans(b)) friends.moved(s.player);
    if (b.direct && !b.rematch && !stopping) friends.fell(b.seats, leaver, b.id); // a rematch that does not start says nothing: both are in the hangar
  }

  // --- rooms ---

  /** Runs `fn` on the room with its own rules in RULES. A room that fails ends like one that the server stops, so nobody is stuck in it. */
  function inRoom(b, fn) {
    if (b.over) return;
    try { rules.use(b.rules); fn(b.lobby); } catch (err) {
      log(`battle ${b.id} failed and was ended: ${err?.stack ?? err}`, 'battle.failed', { err, battle: b.id });
      b.over ??= { match: b.lobby?.match ?? null, result: null, left: null };
    }
    if (b.over) end([b]);
  }

  function roomSend(b, conn, msg) {
    const r = rooms.get(conn);
    if (lingering.has(b)) return r || msg.type === 'welcome' ? true : send(conn, msg); // over: nobody is in this room any more, and who is in another one hears only that
    if (!r) return true; // the stand-in for a player who is away
    if (msg.type !== 'welcome') return send(conn, msg);
    if (msg.state !== 'playing' && msg.state !== 'ended') return true;
    const { token, ...rest } = msg; // the seat's secret; the page would keep it in place of the player's own
    r.welcome = rest;
    return send(conn, rest);
  }

  function start(b) {
    b.stage = 'running';
    b.rules = rules.current();
    b.rates = rates(); // #270: the rewards count as they were when the battle began
    const bot = b.seats.find((s) => s.player === null);
    const order = humans(b); // side 0 first: the lobby gives the first to play the side that random() says
    for (const s of order) {
      played.set(`${b.id}|${s.player}`, { side: s.side, level: b.level });
      lastLevel.delete(s.player); // to the end of the line
      lastLevel.set(s.player, b.level);
      for (const conn of s.conns) builtOn.set(conn, b.level);
    }
    for (const map of [played, lastLevel]) while (map.size > PLAYED) map.delete(map.keys().next().value);
    const away = new Map(order.map((s) => [s, {}]));
    const loadouts = b.loadouts = [0, 1].map((side) => loadoutOf(b, b.seats.find((s) => s.side === side))); // #271: fixed from here on
    const looks = b.looks ??= looksOf(b); // #275: fixed at found (found() above), after the clash rule
    const enter = (lobby, seat, conn) => { lobby.open(conn); lobby.message(conn, { type: 'hello', token: seat.token, level: b.level, profile: profileOf(seat) }); };
    inRoom(b, () => {
      const lobby = b.lobby = createLobby({
        createMatch: (lvl) => Object.assign(createMatch(lvl, { loadouts }), { looks }), createBot, now, log, send: (conn, msg) => roomSend(b, conn, msg), defaultLevel: b.level, rulesInfo: b.rules && (() => b.rules), random: () => (order[0].side === 0 ? 0 : 0.9),
        newMatchId: () => b.id, botWait: null, botProfile: bot && profileOf(bot), abandonTime: null, onEnd: (e) => { b.over ??= e; },
        gameLog: ({ difficulty, ...record }) => gameLog({ ...record, battle: b.id, rules: rulesId(b.rules), ...(b.vs === 'computer' && difficulty && { difficulty }), mode: { person: 'online', 'stand-in': 'auto-bot', computer: 'computer' }[b.vs] }),
      });
      for (const seat of order) {
        for (const conn of seat.conns) { rooms.set(conn, { battle: b, seat, welcome: null }); enter(lobby, seat, conn); }
        enter(lobby, seat, away.get(seat)); // also for a player who just dropped: it has a seat all the same
      }
      for (const seat of order) lobby.message(away.get(seat), { type: bot ? 'playBot' : 'play', level: b.level, ...(bot && { difficulty: b.vs === 'computer' ? b.difficulty ?? 'normal' : standInDifficulty(seat.person.rank) }) }); // #501: a stand-in plays as well as the player's rank asks
      for (const conn of away.values()) lobby.close(conn);
      if (!lobby.match) throw new Error('no match');
    });
    b.emptySince = null;
    looked(b);
    if (battles.has(b.id)) note('battle.start', { battle: b.id, vs: b.vs });
    if (b.direct && battles.has(b.id) && humans(b).length === 2) friends.began(b.seats);
  }
  /**
   * The loadout `seat` brings to battle `b` (see the header), as the match keeps it (normalLoadout). Never an empty one: a saved loadout that
   * normalises to [] (only kinds the game no longer has) falls back to the player's own units, then to botLoadout of them (never empty).
   */
  function loadoutOf(b, seat) {
    const on = (kinds) => (kinds ?? []).filter((k) => !switches.off.includes(k)); // #480: as it is when the room is made
    const some = (kinds) => (on(kinds).length ? on(kinds) : kinds); // every one of them off (the first rank got other units since): then these, never one that is not theirs
    const seed = seedOf(`${b.id}:${seat.person.name}`);
    if (seat.player !== null) {
      const p = seat.me, saved = normalLoadout(on(p?.loadout));
      if (saved.length) return saved;
      const own = normalLoadout(on(p?.units));
      return own.length ? own : botLoadout(p?.rank ?? 1, some(p?.units), { seed });
    }
    const rank = seat.person.rank ?? 1;
    return botLoadout(rank, some(botUnits(catalog(), rank)), { seed });
  }
  /** The look `seat` brings to battle (#275): a player's own as it is now, the computer's from its person. */
  function lookOf(seat) {
    const p = seat?.me;
    if (p) return { sticker: p.sticker, camo: p.camo, camos: p.camos };
    const person = seat?.person; // the computer's: what is open at its rank (results.js createComputers)
    return { sticker: person?.sticker, camo: person?.camo, camos: person ? looksOfRank('camos', person.rank, catalog()) : [] };
  }
  /** The looks of battle `b` by side, after the clash rule: only camos and insignia that the pages of both players know. */
  const looksOf = (b) => { const known = leastKnown(humans(b).map((s) => knownOf(s.player))); return battleLooks([0, 1].map((side) => knownTo(lookOf(b.seats.find((s) => s.side === side)), known))); };
  /** The number of a published version ('<boot id>.<id>', main.js), 0 for the defaults; null when there is none. */
  const rulesId = (v) => { const n = Number(`${v?.version ?? ''}`.split('.').at(-1) || NaN); return Number.isInteger(n) ? n : null; };
  const profileOf = (seat) => ({ name: seat.person.name, avatar: avatarOf(seat.person.name) });

  /** Connection `conn` takes (or has) the player's seat. `resume`: its hello's, the stamps it still holds. */
  function seat(b, player, conn, resume = null) {
    const was = rooms.get(conn);
    if (was) { // already in a room: the page left it while connected (J08j, then Back to battle): the room's welcome and full again, nothing seated twice
      if (was.battle === b) inRoom(b, (lobby) => { lobby.close(conn); lobby.open(conn); lobby.message(conn, { type: 'hello', token: was.seat.token, level: b.level, resume }); }); // a known connection would get its welcome only
      return;
    }
    const s = seatOf(b, player);
    if (s.awayAt !== undefined) { note('battle.back', { battle: b.id, seconds: now() - s.awayAt }); delete s.awayAt; }
    s.conns.add(conn);
    rooms.set(conn, { battle: b, seat: s, welcome: null });
    b.emptySince = null;
    inRoom(b, (lobby) => { lobby.open(conn); lobby.message(conn, { type: 'hello', token: s.token, level: b.level, resume }); });
  }

  /** The player gives up its battle, from a connection in it or from the hangar. */
  function giveUp(b, player) {
    const conn = {};
    inRoom(b, (lobby) => {
      lobby.open(conn);
      lobby.message(conn, { type: 'hello', token: seatOf(b, player).token, level: b.level });
      lobby.message(conn, { type: 'leave' });
    });
  }

  // --- a rematch (#354) ---

  const people = (o) => o.seats.filter((s) => s.player !== null);
  const computerOf = (o) => o.seats.find((s) => s.player === null);
  const say = (player, battle, state, except = null) => push(player, { type: 'rematch', battle, state }, except);
  const msLeft = (o) => Math.max(0, Math.round((o.since + REMATCH_S - now()) * 1000));

  function drop(o) {
    offers.delete(o.id);
    for (const s of people(o)) if (offerOf.get(s.player) === o) offerOf.delete(s.player);
  }
  /**
   * The rematch is off. Both hear `state`, but `leaver`, whose devices hear 'off' (not `from`, the one it left on). What it is to each is kept
   * (closed): 'off' for the leaver, and for who was asked and said nothing.
   */
  function closeRematch(o, state, leaver = null, from = null) {
    drop(o);
    for (const s of people(o)) {
      const left = s.player === leaver;
      say(s.player, o.id, left ? 'off' : state, left ? from : null);
      if (now() < o.until) closed.set(s.player, { id: o.id, state: left || (state === 'silent' && !s.yes) ? 'off' : state, until: o.until, told: new Set(liveOf.get(s.player)) });
    }
  }
  /** `player` has gone on to something else (on connection `from`): its offer closes, and what an older one came to is forgotten. */
  function leftRematch(player, from = null) {
    const o = offerOf.get(player);
    if (o) closeRematch(o, 'gone', player, from);
    closed.delete(player);
  }
  /** A connection that came, or came back to the front, after its player's rematch closed hears now what it came to. */
  function tellClosed(player, conn) {
    const m = closed.get(player);
    if (!m || m.told.has(conn) || !live.has(conn)) return;
    m.told.add(conn);
    send(conn, { type: 'rematch', battle: m.id, state: m.state });
  }
  /** `c` goes on without a rematch of battle `battle`. Not when its yes was said on another device that is still there. */
  function leave(c, battle) {
    const o = offerOf.get(c.id);
    if (!o || o.id !== battle) return;
    const { yes } = o.seats.find((s) => s.player === c.id);
    if (yes && yes.conn !== c.conn && live.has(yes.conn)) return;
    closeRematch(o, 'gone', c.id, c.conn);
  }

  /** The offer of battle `b`, decided. It waits for the results of its players (stored()). */
  function offerRematch(b) {
    const o = {
      id: b.id, vs: b.vs, level: b.level, ofFriends: !!b.ofFriends, difficulty: b.difficulty, since: null, until: now() + REMATCH_KEEP, waiting: humans(b).length, ready: false,
      seats: b.seats.map((s) => ({ player: s.player, person: s.person, standIn: s.standIn, me: s.me, yes: null, goneAt: null, side: s.side, emoteAt: s.emoteAt })),
    };
    for (const s of people(o)) { leftRematch(s.player); offerOf.set(s.player, o); }
    offers.set(o.id, o);
    const c = computerOf(o), winner = b.over.result?.winner ?? null;
    if (c && random() < BOT_EMOTES.end) botEmote(c, BOT_EMOTES.endIn, winner === c.side); // it says goodbye, or rubs it in
    return o;
  }

  /** The result of `player` is in the store: what it says goes with the rematch. With both, the stand-in's clock starts. */
  function stored(o, player, done) {
    if (offers.get(o.id) !== o) return;
    if (!done) { closeRematch(o, 'gone', player); return; } // the player is gone
    const s = o.seats.find((x) => x.player === player);
    Object.assign(s, { score: done.result.score, rewards: done.result.rewards, me: done.player ?? s.me });
    if (--o.waiting) return;
    o.ready = true;
    if (noRematch(o)) { closeRematch(o, 'off'); return; }
    const away = o.seats.every((x) => x.player !== null) && o.seats.find(paused); // paused during the battle: not against this person again
    if (away) { closeRematch(o, 'gone', away.player); return; }
    const c = computerOf(o);
    if (c) {
      if (people(o)[0].yes) asked(o, c);
      else if (o.vs !== 'computer') {
        const u = random(), at = (range) => now() + between(range);
        c.act = u < STAND_IN.leaves ? { at: at(STAND_IN.leavesAt), goes: true } : u < STAND_IN.leaves + STAND_IN.asks ? { at: at(STAND_IN.asksAt) } : { at: at(STAND_IN.waits), goes: true };
      }
    }
    tryRematch(o);
  }

  /** Whether the owner's switches hold back rematch `o` (#480). */
  const noRematch = (o) => switches.closed || (o.vs === 'computer' && !switches.ai);

  /** The person asked: how the computer of the other seat answers, and when. Silent: it does nothing, and the 20 s say it (no earlier leaving). */
  function asked(o, c) {
    if (c.yes || !o.ready) return; // not ready: stored() comes here
    if (o.vs === 'computer') { c.act = { at: now() + between(COMPUTER_ANSWERS) }; return; }
    const at = now() + between(STAND_IN.answers), u = random();
    c.act = u >= 1 - STAND_IN.silent ? null : { at, goes: u >= STAND_IN.yes };
  }

  /** Battle of rematch `o` when both said yes and both can play; on direct()'s way, without a search. */
  function tryRematch(o) {
    if (stopping || !o.ready || offers.get(o.id) !== o || !o.seats.every((s) => s.yes)) return;
    const conns = new Map();
    for (const s of people(o)) {
      const conn = [s.yes.conn, ...(liveOf.get(s.player) ?? [])].find((x) => live.has(x) && friends.front(s.player, new Set([x])));
      if (conn && tooOld(conn)) { closeRematch(o, 'off'); return; }
      if (!conn || !friends.here(s.player) || battleOf.has(s.player)) { closeRematch(o, 'gone', s.player); return; }
      conns.set(s, conn);
    }
    drop(o);
    for (const s of people(o)) say(s.player, o.id, 'off', conns.get(s)); // the battle is on one device of each: the others' cards are done
    goOn((x) => conns.has(o.seats.find((s) => s.player === x.player)));
    const t = now(), bot = computerOf(o);
    const [a, b = null] = people(o).map((s) => {
      const foe = o.seats.find((x) => x !== s), { rp, parts } = s.rewards ?? {};
      return {
        player: s.player, conn: conns.get(s), me: s.me, vs: o.vs === 'computer' ? 'computer' : 'any', level: o.level, difficulty: o.difficulty, standIn: bot?.standIn, since: t, botAt: Infinity,
        scores: new Map(s.score ? [[keyOf(foe, o.vs), s.score]] : []),
        again: { battle: o.id, ...(rp && { rp: rp.result + rp.score, parts }), ...(o.vs === 'computer' && { computer: true, ...(o.difficulty && { difficulty: o.difficulty }) }) },
      };
    });
    const battle = found(a, b, true, o.ofFriends);
    for (const s of humans(battle)) showFound(battle, s);
  }

  // --- the emotes (#503) ---

  /** What `seat` may send: a player's own, and for the computer those of the road up to its rank. From memory: nothing is read or written for an emote. */
  const emotesFor = (seat) => (seat.player !== null ? seat.me?.emotes ?? [] : botEmotes(seat.person.rank ?? 1));
  function botEmotes(rank) {
    const c = catalog(), upTo = c.ranks.find((r) => r.id === rank)?.points ?? 0;
    return emotesOf(c.stops.filter((s) => s.points <= upTo).map((s) => s.id));
  }

  /** `seat` of `b` (a running battle, or the offer after it) sends emote `id`: to both, or to nobody. */
  function emote(b, seat, id) {
    const t = now();
    if (t - (seat.emoteAt ?? -Infinity) < EMOTE_EVERY || !emotesFor(seat).includes(id)) return;
    seat.emoteAt = t;
    const after = offers.get(b.id) === b, bot = b.seats.find((s) => s.player === null);
    for (const s of b.seats) if (s.player !== null) for (const conn of (after ? liveOf.get(s.player) : s.conns) ?? []) send(conn, { type: 'emote', battle: b.id, mine: s === seat, id });
    if (bot && bot !== seat && !bot.emote && random() < BOT_EMOTES.answers) botEmote(bot, BOT_EMOTES.answersIn, random() < 0.5);
  }
  /** The computer in `seat` will send one: a hard one (`hard`) when its rank has any, else its salute. */
  function botEmote(seat, range, hard) {
    const all = botEmotes(seat.person.rank ?? 1), some = hard && all.length > 1 ? all.slice(1) : all.slice(0, 1);
    seat.emote = { at: Math.max(now() + between(range), (seat.emoteAt ?? -Infinity) + EMOTE_EVERY + random()), id: some[Math.floor(random() * some.length)] };
  }
  /** With tick(): the computer's emote of `b` that is due, and in a battle now and then one after a kill. */
  function botPlays(b, t) {
    const seat = b.seats.find((s) => s.player === null);
    if (!seat) return;
    if (seat.emote && t >= seat.emote.at) { const { id } = seat.emote; seat.emote = null; emote(b, seat, id); }
    const n = b.lobby?.match?.stats?.[seat.side].destroyed ?? 0, was = seat.kills ?? 0;
    if (n <= was) return;
    seat.kills = n;
    if (!seat.emote && (seat.boasts ?? 0) < BOT_EMOTES.most && random() < 1 - (1 - BOT_EMOTES.kill) ** (n - was)) { seat.boasts = (seat.boasts ?? 0) + 1; botEmote(seat, BOT_EMOTES.killIn, true); }
  }

  /** With tick(): who went away, what the computer does, and the two clocks of an offer. */
  function offered(t) {
    for (const [player, m] of closed) if (t >= m.until) closed.delete(player);
    for (const o of [...offers.values()]) {
      if (offers.get(o.id) !== o) continue;
      const gone = people(o).find((s) => {
        if (s.yes) return !friends.here(s.player); // a phone behind its lock screen is not played with
        if (liveOf.has(s.player)) { s.goneAt = null; return false; }
        s.goneAt ??= t;
        return t - s.goneAt >= AWAY;
      });
      if (gone) { closeRematch(o, 'gone', gone.player); continue; }
      botPlays(o, t);
      const c = computerOf(o);
      if (c?.act && t >= c.act.at) {
        const { goes } = c.act;
        c.act = null;
        if (goes) { closeRematch(o, 'gone'); continue; }
        c.yes = {};
        o.since ??= t;
        const [other] = people(o);
        if (!other.yes) say(other.player, o.id, 'wants');
        tryRematch(o);
        if (offers.get(o.id) !== o) continue;
      }
      if (o.since !== null && t - o.since >= REMATCH_S - 1e-6) closeRematch(o, 'silent');
      else if (t >= o.until) closeRematch(o, 'gone');
    }
  }

  // --- the end ---

  /** Ends the battles in `list` (b.over: what is known of the end; no winner and nobody left: the server's doing, no defeat). */
  function end(list) {
    const entries = [];
    for (const b of list) { battles.delete(b.id); for (const s of humans(b)) battleOf.delete(s.player); } // first: nobody may stay stuck in it
    for (const b of list) {
      const { match: m, result: r, left, walked = null } = b.over;
      const winner = r ? r.winner : left !== null ? 1 - left : null;
      const reason = left !== null || walked ? 'left' : r ? REASONS[r.reason] ?? 'buildings' : 'server';
      if (m) note('battle.end', { battle: b.id, reason, seconds: m.time, ...(winner !== null && { winner }) });
      const bot = m && b.seats.find((s) => s.player === null);
      if (bot) bot.standIn = computers.fought(bot.standIn, m.stats[bot.side].destroyed, wall()); // #484: kept as a person's is, on the side: before the offer, which may have it back at once
      const offer = m && r && left === null && !walked ? offerRematch(b) : null; // #354: nothing to offer when one left or the server ended it
      for (const s of humans(b)) {
        for (const conn of s.conns) {
          const w = rooms.get(conn)?.welcome;
          rooms.delete(conn);
          if (w?.state === 'playing') send(conn, { ...w, side: s.side, state: 'ended', rematch: [false, false], nextLevel: null });
        }
        if (!m) { for (const conn of s.conns) stopped(conn); continue; } // it never began
        const foe = foeOf(b, s);
        entries.push({
          player: s.player, side: s.side, vs: b.vs, rates: b.rates ?? null, conns: [...s.conns], offer,
          play: { direct: !!b.ofFriends, waited: b.direct || s.again || !(b.foundAt >= s.search?.since) ? null : Math.round(b.foundAt - s.search.since), // #460
            units: Object.entries(m.stats[s.side].boughtBy).filter(([, n]) => n > 0).map(([kind]) => kind), // #452: for the deeds with a unit
            built: m.stats[s.side].bought }, // #496
          against: keyOf(foe, b.vs), counts: !(walked?.length === 2), // #354: both walked away: their two scores could not agree
          result: { id: b.id, outcome: walked?.includes(s.side) ? 'loss' : winner === null ? 'draw' : winner === s.side ? 'win' : 'loss', reason, ...(reason === 'time' && { why: everHq(m, 0) !== everHq(m, 1) ? 'hq' : 'damage' }), seconds: Math.round(m.time), me: numbersOf(m, s.side), foe: { ...foe.person, ...numbersOf(m, foe.side) } },
        });
      }
      if (r && b.lobby?.lingering) lingering.set(b, b.lobby); // read, and only to be seen from here on
      b.lobby = null;
    }
    for (const b of list) for (const s of humans(b)) friends.moved(s.player);
    save(entries);
    if (list.some((b) => b.seats.some((s) => s.player === null))) track(computers.keep()); // #484: behind the results
  }

  /** One step of each battle that is over and still to be seen; returns how many. */
  function playOn() {
    const n = lingering.size;
    for (const [b, lobby] of lingering) {
      try { rules.use(b.rules); lobby.step(); } catch (err) { lingering.delete(b); log(`the seconds after battle ${b.id} failed: ${err?.stack ?? err}`, 'battle.after', { err, battle: b.id }); }
      if (!lobby.lingering) lingering.delete(b);
    }
    return n;
  }

  /** The connections that `goes(seat, conn)` names watch no battle that is over any more. */
  function goOn(goes) {
    for (const [b, lobby] of lingering) {
      for (const s of humans(b)) for (const conn of s.conns) if (goes(s, conn)) lobby.close(conn);
      if (!lobby.lingering) lingering.delete(b);
    }
  }

  /** Stores results on the side, all of them in one transaction, and then sends them. */
  const save = (entries) => { if (entries.length) track(store(entries).catch((err) => log(`after a result: ${errorText(err)}`, 'journey.failed', { err }))); };
  async function store(entries) {
    let saved;
    for (const e of entries) saving.add(e);
    try { saved = await players.transaction(async () => { const out = []; for (const e of entries) out.push(await results.save(e)); return out; }); } catch (err) {
      for (const e of entries) saving.delete(e);
      log(`THE RESULT OF ${entries.map((e) => e.result.id).join(', ')} IS NOT STORED YET: ${err.code ?? err.name}`, 'result.waits', { err, battle: entries[0].result.id, n: entries.length });
      if (stopping) { // the last chance: into the log of the container, but sealed, as it holds players (tools/open_results.mjs opens it)
        const sealed = seal(JSON.stringify(entries.map(({ player, side, vs, rates: at, result, against, counts, play }) => ({ player, side, vs, rates: at, result, against, counts, play })))); // play: without it a result put back by hand has no units built
        log(sealed ? `lost unless put back by hand (node tools/open_results.mjs): ${sealed}` : `${entries.length} results are lost: without ADMIN_TOKEN they cannot be kept in the log`, 'result.lost', { n: entries.length });
      }
      if (entries.length > 1) { for (const e of entries) await store([e]); return; } // one bad one must not keep back the others
      unsaved.push({ entries, at: now() });
      return;
    }
    for (const e of entries) saving.delete(e);
    saved.forEach((done, i) => {
      const { player, offer } = entries[i];
      if (done) { // else the player is gone
        push(player, { type: 'result', ...done.result }); // every device of the player that is online, in the battle or not
        if (done.changed) changed(done.player);
        if (done.player && done.result.rewards?.ranks?.length) note('player.rank', { rank: done.player.rank }); // no player: the result was stored already
      }
      if (offer) stored(offer, player, done); // after the result: a yes of the computer comes behind the card
    });
  }
  const live = new Set(); // the connections the journey has now
  const liveOf = new Map(); // player -> the connections of that player the journey has now, hangar ones too
  const playerOf = new Map(); // conn -> its player: for an emote after the battle, when it is in no room
  function seen(player, conn) { if (!liveOf.has(player)) liveOf.set(player, new Set()); liveOf.get(player).add(conn); playerOf.set(conn, player); }
  const load = createLoad(Math.round(LOAD_WINDOW * 30) + 300); // 30 steps a second, and room for a loop that catches up

  function tick() {
    const t = now();
    friends.tick();
    offered(t);
    for (const [player, s] of searches) if (!s.conn && t - s.goneAt >= AWAY) searches.delete(player);
    for (const b of [...battles.values()]) {
      if (b.stage === 'running') botPlays(b, t);
      if (b.stage === 'found' && b.direct && !humans(b).every((s) => friends.here(s.player) || s.reloads)) undo(b); // one that reloads for the level (#500) has DIRECT_GRACE
      else if (b.stage === 'found') {
        const here = humans(b).every((s) => s.conns.size && (!b.direct || friends.front(s.player, s.conns))), late = t - b.foundAt >= (b.direct ? DIRECT_GRACE : GRACE);
        if (here && ((late && !b.direct) || b.seats.every((s) => (s.player === null ? t >= s.readyAt : s.ready)))) {
          b.stage = 'countdown';
          b.zeroAt = t + COUNTDOWN_MS / 1000;
          for (const s of humans(b)) for (const conn of s.conns) send(conn, { type: 'countdown', battle: b.id, ms: COUNTDOWN_MS });
        } else if (late) undo(b);
      } else if (b.stage === 'countdown' && t >= b.zeroAt - 1e-6) {
        if (b.direct && !humans(b).every((s) => friends.front(s.player, s.conns))) { b.stage = 'found'; if (switches.closed) undo(b); } // locked or gone in these seconds: held again, and counted again when it is back; not in a game that closed meanwhile
        else start(b);
      }
    }
    match();
    const again = unsaved.filter((u) => t - u.at >= SAVE_AGAIN);
    if (again.length) { unsaved = unsaved.filter((u) => !again.includes(u)); for (const u of again) save(u.entries); }
  }

  /** The player's battle when its id is `id` and it has come to `stage`s, else null. */
  const own = (c, id, ...stages) => { const b = battleOf.get(c.id); return b && b.id === id && stages.includes(b.stage) ? b : null; };

  /** The asks of #269 (ask.js `more`). `after` runs when the answer has been sent. */
  const asks = {
    async 'search.start'(c, { vs, difficulty }) {
      const [me, scores] = await Promise.all([players.read(c.id), scoresOf(c.id)]);
      if (stopping || !live.has(c.conn) || !me || leaving.has(c.id)) return { error: 'restarting' }; // or the connection went meanwhile
      const b = battleOf.get(c.id);
      if (b?.stage === 'running') return { error: 'in-battle', battle: runningOf(b, c.id) };
      if (switches.closed && !b) return { error: 'closed' }; // #480
      if (c.outdated && !b) return { error: 'old' };
      if (vs === 'computer' && !switches.ai && !b) return { error: 'ai-off' };
      if (b) { // found already, and asked again after a break or on another device: this connection has it now
        const s = seatOf(b, c.id);
        for (const conn of s.conns) if (conn !== c.conn) stopped(conn);
        s.conns = new Set([c.conn]);
        return { after: () => showFound(b, s) };
      }
      goOn((x) => x.player === c.id);
      leftRematch(c.id, c.conn); // who searches has gone on
      const t = now();
      if (!searches.has(c.id)) note('search.start', { vs });
      const s = searches.get(c.id) ?? { player: c.id, since: t, botAt: t + between(botAfter), place: 0 };
      if (s.conn && s.conn !== c.conn) stopped(s.conn);
      Object.assign(s, { conn: c.conn, goneAt: null, scores, vs, difficulty: vs === 'computer' && DIFFICULTIES.includes(difficulty) ? difficulty : undefined, rank: me.rank, me: s.me?.rev > me.rev ? s.me : me }); // refresh() may have been first
      searches.set(c.id, s);
      return { after: () => { tell(s); match(); } };
    },
    'search.stop'(c) {
      const b = battleOf.get(c.id);
      if (b && b.stage !== 'found') return { error: 'started' };
      const s = searches.get(c.id);
      if (s && s.conn !== c.conn) stopped(s.conn);
      if (s) note('search.stop', { seconds: now() - s.since });
      searches.delete(c.id);
      if (!b) return {};
      for (const conn of seatOf(b, c.id).conns) if (conn !== c.conn) stopped(conn);
      return { after: () => { undo(b, c.id); match(); } };
    },
    'battle.ready'(c, { battle }) {
      const b = own(c, battle, 'found', 'countdown', 'running');
      if (!b) return { error: 'over' };
      if (b.stage === 'found') seatOf(b, c.id).ready = true;
      return { after: tick };
    },
    'battle.back'(c, { battle }) {
      const b = own(c, battle, 'running');
      return b ? { after: () => { if (b.lobby && live.has(c.conn)) seat(b, c.id, c.conn); } } : { error: 'over' };
    },
    'battle.giveUp'(c, { battle }) {
      const b = own(c, battle, 'running');
      return b ? { after: () => { if (b.lobby) giveUp(b, c.id); } } : { error: 'over' };
    },
    async 'result.seen'(c, { battle }) { await results.seen(c.id, battle); return { after: () => leave(c, battle) }; }, // an app without a rematch left its card
    'rematch.want'(c, { battle }) {
      const o = offerOf.get(c.id);
      if (o?.id === battle && (noRematch(o) || c.outdated)) return { error: 'over', state: 'off' };
      if (!o || o.id !== battle || stopping) {
        const m = closed.get(c.id);
        return { error: 'over', ...(m?.id === battle && { state: m.state }) };
      }
      const s = o.seats.find((x) => x.player === c.id), first = !s.yes; // again: the same yes, from this connection now
      s.yes = { conn: c.conn };
      o.since ??= now();
      return {
        ms: msLeft(o),
        after: () => {
          if (offers.get(o.id) !== o) return;
          const other = o.seats.find((x) => x !== s);
          if (first && !other.yes) { if (other.player === null) asked(o, other); else say(other.player, o.id, 'wants'); }
          tryRematch(o);
        },
      };
    },
    'rematch.leave'(c, { battle }) { return { after: () => leave(c, battle) }; },
  };

  /** The scores of `player` by opponent; none when the store fails: a `found` without them is still a `found`. */
  const scoresOf = (player) => results.scores(player).catch((err) => { log(`no scores: ${errorText(err)}`); return new Map(); });

  return {
    asks,
    scoresOf,
    /** Whether `player` is in a battle, from found to its end. */
    inBattle: (player) => battleOf.has(player),
    /** Whether `player` is in a battle or its result is not stored yet (#466: it cannot be deleted now). */
    holds: (player) => battleOf.has(player) || [...saving, ...unsaved.flatMap((u) => u.entries)].some((e) => e.player === player || e.against === player),
    /** From now on nobody is matched with `player`, who is being deleted; false when it cannot be now. stay() when it was not done after all. */
    leave(player) {
      if (this.holds(player)) return false;
      leaving.add(player);
      leftRematch(player);
      const s = searches.get(player);
      if (s?.conn) stopped(s.conn);
      searches.delete(player);
      return true;
    },
    stay: (player) => leaving.delete(player),
    /** `player` is not in battles with people until `until` (ms), or again (null): also a search and a rematch that are there now (#466). */
    paused(player, until) {
      pauses.set(player, until ?? 0);
      const o = offerOf.get(player);
      if (until !== null && o?.seats.every((x) => x.player !== null)) leftRematch(player);
    },
    /** `player` is deleted (#466). */
    forget(player) { leftRematch(player); goOn((x) => x.player === player); searches.delete(player); liveOf.delete(player); },
    /** Whether `a` and `b` are in the same one. */
    together: (a, b) => battleOf.has(a) && battleOf.get(a) === battleOf.get(b),
    /** A battle for two friends ({player, conn, me} each) and what tells them `found`; null when it cannot be. It ends a search of either. Not held back by `cap`. */
    direct(a, b) {
      if (stopping || switches.closed || [a, b].some((x) => paused(x) || leaving.has(x.player) || battleOf.has(x.player) || !live.has(x.conn) || tooOld(x.conn))) return null;
      const t = now();
      for (const x of [a, b]) {
        const s = searches.get(x.player);
        if (s?.conn && s.conn !== x.conn) stopped(s.conn);
        goOn((seat) => seat.player === x.player);
      }
      const battle = found({ ...a, vs: 'any', since: t, botAt: Infinity }, { ...b, vs: 'any', since: t, botAt: Infinity }, true, true);
      return () => { if (battles.has(battle.id)) for (const s of humans(battle)) showFound(battle, s); };
    },
    /** What the welcome says: Running or null. */
    battleOf: (player) => { const b = running(player); return b ? runningOf(b, player) : null; },
    /** The owner turned a switch (#480): who searches, was found or thinks about a rematch hears it now. A battle from its countdown on goes on. */
    switched() {
      for (const b of [...battles.values()]) if (b.stage === 'found' && (switches.closed || (!switches.ai && humans(b).some((s) => s.search.vs === 'computer')))) undo(b);
      for (const s of [...searches.values()]) if (switches.closed || (s.vs === 'computer' && !switches.ai)) { stopped(s.conn); searches.delete(s.player); }
      for (const o of [...offers.values()]) if (o.ready && offers.get(o.id) === o && noRematch(o)) closeRematch(o, 'off');
    },
    /** The page on `conn` turned out to be too old: it does not get the battle it looks for or was found for. */
    outdated(conn) {
      for (const b of [...battles.values()]) if (b.stage === 'found' && humans(b).some((s) => s.conns.has(conn))) undo(b);
      for (const s of [...searches.values()]) if (s.conn === conn) { stopped(conn); searches.delete(s.player); }
    },
    /** Other values from now on (controls.js): a search that runs keeps the moment it got. */
    tune({ wait, most }) { if (wait) botAfter = wait; if (most) cap = most; },
    /** The side and level of `player` in battle `id`, running or over (since the server started), else null. */
    played: (player, id) => played.get(`${id}|${player}`) ?? null,
    async resultsOf(player) {
      const all = await results.unseen(player);
      for (const r of all.slice(0, -MAX_RESULTS)) await results.seen(player, r.id);
      return all.slice(-MAX_RESULTS);
    },

    /** `player` changed: who searches or was found has it as it is now. */
    refresh(player) {
      const s = searches.get(player.id) ?? (battleOf.has(player.id) ? seatOf(battleOf.get(player.id), player.id) : null);
      if (s) s.me = { ...player, paused: s.me?.paused ?? null }; // a page's Player does not say it
      // another call sign (#466): also in the result and the rematch of a battle that runs
      for (const x of [...(battleOf.get(player.id)?.seats ?? []), ...(offerOf.get(player.id)?.seats ?? [])]) if (x.player === player.id && x.person.name !== player.name) x.person = { ...x.person, name: player.name };
    },

    /** A connection of `player` (or null: none yet), after its welcome with `unseen` results. */
    hello(conn, player, resume = null, unseen = []) {
      live.add(conn);
      if (player !== null) seen(player, conn);
      const b = player === null ? null : battleOf.get(player);
      if (b) looked(b);
      const o = player === null ? null : offerOf.get(player); // the other one asked while this page was away
      if (o && o.seats.some((x) => x.player !== player && x.yes) && !o.seats.find((x) => x.player === player).yes) send(conn, { type: 'rematch', battle: o.id, state: 'wants' });
      if (player !== null) tellClosed(player, conn);
      if (resume && b?.id !== resume.match && player !== null && ![...unseen, ...[...saving, ...unsaved.flatMap((u) => u.entries)].filter((e) => e.player === player).map((e) => e.result)].some((r) => r.id === resume.match)) stopped(conn); // it waits for a battle that did not come
      if (!b || rooms.has(conn)) return;
      if (b.stage === 'running') { if (resume?.match === b.id) seat(b, player, conn, resume); return; }
      const s = seatOf(b, player);
      if (s.conns.has(conn)) return;
      s.conns.add(conn); // a reload, or another device: it is never left behind
      showFound(b, s, conn);
    },
    /** Connection `conn` of `player` came to the front (app.front, friends.js). */
    front: tellClosed,
    /** What is held for rematches (a test). */
    get rematches() { return { offers: offers.size, open: offerOf.size, closed: closed.size }; },

    close(conn) {
      live.delete(conn);
      playerOf.delete(conn);
      for (const [player, conns] of liveOf) if (conns.delete(conn) && !conns.size) liveOf.delete(player);
      const r = rooms.get(conn);
      if (r) {
        rooms.delete(conn);
        r.seat.conns.delete(conn);
        if (!r.seat.conns.size && !r.battle.over) { r.seat.awayAt = now(); note('battle.away', { battle: r.battle.id }); }
        inRoom(r.battle, (lobby) => lobby.close(conn));
      }
      goOn((x, k) => k === conn);
      for (const s of searches.values()) if (s.conn === conn) { s.conn = null; s.goneAt = now(); s.place = 0; }
      for (const b of battles.values()) { for (const s of humans(b)) s.conns.delete(conn); looked(b); }
    },
    /** A message of the battle (src/net/protocol.js) from a connection in a room; nothing from any other. */
    message(conn, msg) {
      const r = rooms.get(conn);
      if (msg?.type === 'emote') { // #503: the lobby never sees one
        if (r) { if (!r.battle.over) emote(r.battle, r.seat, msg.id); return; }
        const player = playerOf.get(conn), o = offerOf.get(player);
        if (o) emote(o, o.seats.find((s) => s.player === player), msg.id);
        return;
      }
      if (!r || !msg || NOT_IN_A_ROOM.has(msg.type)) return;
      if (msg.type === 'leave') giveUp(r.battle, r.seat.player);
      else inRoom(r.battle, (lobby) => lobby.message(conn, msg));
    },

    // For startLoop (server/main.js): a countdown also needs the fast clock, so both start on time, and so do the seconds after the end.
    get state() { for (const b of battles.values()) if (b.stage !== 'found') return 'playing'; return lingering.size ? 'playing' : 'idle'; },
    step() {
      const t0 = clock();
      let n = playOn(); // first: one that ends in this step plays on from the next
      for (const b of [...battles.values()]) if (b.stage === 'running') { n++; inRoom(b, (lobby) => lobby.step()); }
      if (n) load.add(n, clock() - t0, now());
    },
    /** The step times by the number of battles stepped in them, also in the seconds after their end (/load.json); `rooms`: the running ones; `cap` null: none. */
    load: () => ({ cap: cap === Infinity ? null : cap, rooms: [...battles.values()].filter((b) => b.stage === 'running').length, windowSeconds: LOAD_WINDOW, byBattles: load.report(now()) }),
    tick,

    get busy() { return work.size > 0; },
    /** When everything on its way to and from the store is done, well or not. */
    async settled() { while (work.size) await Promise.all([...work]); },

    /** The server goes down: no search, no new battle; what runs ends without a defeat and is stored. Then wait for settled(), and close the sockets. */
    stop() {
      if (stopping) return;
      stopping = true;
      lingering.clear();
      offers.clear();
      offerOf.clear();
      closed.clear();
      for (const s of searches.values()) stopped(s.conn);
      searches.clear();
      const list = [];
      for (const b of [...battles.values()]) {
        if (b.stage !== 'running') { undo(b); continue; }
        b.over ??= { match: b.lobby.match, result: null, left: null };
        list.push(b);
      }
      end(list);
      const last = unsaved;
      unsaved = [];
      for (const u of last) save(u.entries);
    },

    /** For tests and the log. */
    get size() { return { searches: searches.size, battles: battles.size, players: battleOf.size, rooms: rooms.size, conns: live.size, unsaved: unsaved.length }; },
    /** Seconds that the one who waits longest searches now (0: nobody), for the control room (#461). */
    get longest() { let t = now(); for (const s of searches.values()) t = Math.min(t, s.since); return now() - t; },
    get battles() { return [...battles.values()]; },
    /** How many battles are over and still to be seen. */
    get lingering() { return lingering.size; },
  };
}

/**
 * The last `size` step times with the number of battles of each step and when it was (seconds), in a ring: nothing is made per step.
 * report(t) groups the steps of the last `window` seconds before `t` by that number: [{battles, steps, meanMs, p99Ms, maxMs}].
 */
export function createLoad(size, window = LOAD_WINDOW) {
  const ms = new Float32Array(size), count = new Uint16Array(size), at = new Float64Array(size);
  let next = 0, filled = 0;
  return {
    add(battles, time, t) { ms[next] = time; count[next] = Math.min(65535, battles); at[next] = t; next = (next + 1) % size; filled = Math.min(size, filled + 1); },
    report(t) {
      const by = new Map();
      for (let i = 0; i < filled; i++) {
        if (t - at[i] > window) continue;
        if (!by.has(count[i])) by.set(count[i], []);
        by.get(count[i]).push(ms[i]);
      }
      const r2 = (v) => Math.round(v * 100) / 100;
      return [...by].sort((a, b) => a[0] - b[0]).map(([battles, list]) => {
        list.sort((a, b) => a - b);
        return { battles, steps: list.length, meanMs: r2(list.reduce((a, b) => a + b, 0) / list.length), p99Ms: r2(list[Math.min(list.length - 1, Math.floor(list.length * 0.99))]), maxMs: r2(list.at(-1)) };
      });
    },
  };
}
