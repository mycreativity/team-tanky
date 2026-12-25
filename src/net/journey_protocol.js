// The messages of the player journey (#268), next to those of src/net/protocol.js on the same WebSocket. Pure: the page
// (src/journey/link.js), the server (server/journey/) and the tests share it. The old page does not load this file.
//
//   -> {type: 'hello', token?, v, level?, resume?, journey: 1, ranks: 15, camos: 70, insignia: 119, app?}   the first message; without `journey` it is today's lobby;
//        without `ranks` (how many ranks this page knows, #452) it is an app from when there were ten: it is told ten (server/journey/views.js);
//        `camos`: how many camos it knows (#472): a battle shows it no newer ones (looks.js knownTo)
//        `levels` (#500): the names of the levels it has the files of; without it valley_04 alone. `level`: the one it has built, when it has. The server
//        gives a battle a level that both pages have (server/journey/manager.js levelFor)
//        `emotes`: how many emotes it knows (#503): without it a page hears nothing of emotes, not on the road either
//   <- {type: 'welcome', token, protocol, side: null, state: 'hub', level: null, rules?, player: Player | null, catalog, battle, results}
//        `player` null: this token has no player yet (J01); a hello never makes one. state 'maintenance' in place of 'hub': the server
//        cannot reach its player store; then `player` is null too and says NOTHING about this token, so never show J01 on it.
//        `app` (#480): the version of the page's files, '' when it does not know it (yet); a page from before does not say it.
//        `switches` in the welcome (#480), and {type: 'switches', switches} after a change, but never in a battle: then it comes when that is over:
//        {closed: null | {at: ms | null}, message: null | {id, text}, off: [kind], ai, old} (server/switches.js)
//   -> {type: 'ask', id, do, ...}                                    `id` 1, 2, ... per connection
//   <- {type: 'answer', id, ok: true, player?, ...} | {type: 'answer', id, ok: false, error, ...}
//   <- {type: 'player', player}                                      the player changed on another connection, or by a battle
//
// Player {rev, id, name, setup: 'name' | 'look' | 'done', rp, rank, parts, units: [kind], loadout: [kind | null] x 6, sticker, camo,
//         stickers: [id], camos: [id], emotes: [id] (#503), stats: {battles, won, destroyed, parts}, lastParts: [n], news: {loadout, look}, account,
//         loopAt, paidAhead?: [id], roadNews?: RoadNews, counts: {hqs, wonWith: {kind: n}, hits, hitsTaken, built, look: {rank, n, ago}}}
//   counts (#472): enemy HQs that fell, and battles won in which the player bought this unit: for the looks with those deeds
//   hits, hitsTaken, built (#496): shots that landed, the other side's that did, and units ordered; kept for #484, no page shows them yet
//   look (#484): the units destroyed since this rank began, and the seconds since the last battle as this was sent (null: none yet): the rank figure and its fire (src/journey/data/rank_looks.js)
//   loopAt (#452): the rank points of the last stop without end that was paid, 0 before the first; the next one is at max(loopAt, catalog.loop.from) + catalog.loop.step
//   paidAhead (#452): stops this player was paid that lie above its points now (moved up in /admin since; normally absent): show them as had,
//         they are not paid again
//   RoadNews {stops: [id], loops, parts, units: [kind], stickers: [id], camos: [id], emotes?: [id], back?: parts, refund?: {parts, units: [kind]}}: what the rank road gave outside a battle and this
//         player has not been shown (the road came, or changed): the stops passed, how many without end, their parts together (in `parts`
//         already), and only the units and looks the player did not have. `back`: parts given back, because a unit it bought cost less later (#452) or is no longer
//         sold (#487); of that `refund` {parts, units: [kind]} is what came back for the units it bought, when units stopped being sold.
//         It stays, and grows, until news.seen 'road'
// Every ask may be sent twice without harm. The asks of #268:
//   player.get                         -> player; 'no-player'
//   player.create  name?               -> player. Without a name the server picks a free call sign and setup is 'name' (the name screen
//                                         comes next); with one, setup is 'look'. 'exists' (with `player`), 'rate', the name errors
//   name.check     name                -> {free: true}; also for the player's own name. Works before there is a player
//   name.set       name                -> player. Name errors: 'short', 'long', 'chars', 'refused', 'taken' with `names`: three free ones; 'rate'
//   loadout.set    loadout             -> player. The whole row of six, null for a free place. 'empty', 'double', 'not-owned', 'unknown'
//   look.set       sticker?, camo?     -> player. 'locked', 'unknown'
//   setup.done     what: 'name'|'look' -> player. That step of the first start is done: 'name' keeps the name as it is
//   news.seen      what: 'loadout'|'look'|'road' -> player
// The asks of #269 (what happens: server/journey/manager.js):
//   search.start   vs: 'any'|'computer', difficulty?: 'easy'|'normal'|'hard' (#302: the computer's, only read for vs 'computer') -> {}, then `search`. Again: the same search goes on, on the connection that asked last.
//                                         'in-battle' (with `battle`: Running), 'restarting', 'closed', 'old', 'ai-off' (#480)
//   search.stop                        -> {}; also while found. 'started': the countdown runs, the battle comes
//   battle.ready   battle              -> {}; the level is there and drawn. 'over'
//   battle.back    battle              -> {}, then the room's welcome and full state. 'over': there is a result
//   battle.giveUp  battle              -> {}, then `result` (a defeat). 'over'
//   result.seen    battle              -> {}; until then every welcome brings it again (the 10 newest: older ones count as seen)
// The ask of #384 (server/speed_log.js):
//   battle.speed   battle, speed       -> {}: how fast the battle ran on this page; again for the same battle: it takes the place. 'over'
//                                         (not in that battle, or from before the server started), 'bad', 'rate'. The page reads no answer
// The ask of #445 (server/speed_log.js):
//   hangar.speed   speed               -> {}: how fast the hangar ran in one visit of this page; 'bad', 'rate'. The page reads no answer
// The asks of #464 (server/crash_log.js); the page reads no answer:
//   app.open                           -> {}: the app was opened; only counted
//   app.crash      crash, battle?      -> {}: what went wrong (src/perf/crash_record.js); 'bad', 'rate'
// The asks of #480; both also without a player:
//   switches.get                       -> switches
//   app.version    v                   -> switches: the page knows its version now (as `app` in the hello)
// The pushes of #269:
//   {type: 'search', state: 'searching'|'busy'|'stopped', elapsed, place?}   `place` in the line while 'busy', 1 is first. 'stopped' without
//                                         a search.stop: another device took it over, or the server goes down
//   {type: 'found', battle, level, side, me: Person, foe: Person}             may come twice (after a break): the same `battle`. A new
//                                         `looks` (#279, optional): by side, as the battle's full state has them (#275, after the clash rule).
//                                         connection in found or countdown gets it (and `countdown`, `ms` what is left) after its welcome
//   {type: 'countdown', battle, ms}
//   {type: 'result', ...Result}                                              to every connection of the player
//   A room also sends the battle's own welcome (state 'playing' | 'ended', no `token`), full, snap and refused of protocol.js. The match id
//   in `full` is the battle's id, so a hello with `resume.match` = `battle` goes straight back into it.
// Person {name, rank, sticker, camo, figure?: Figure}   Running {id, level, side, foe: Person, looks?, elapsed}
// Figure {look: 1 to 4, ago} (#484): how the rank figure of another player looks, and about how many seconds ago that player's last battle was (steps of 5 minutes, after an hour of an hour; a week at most): its fire. A server from
//        before does not send it: look 1. Never told of the computer in another way than of a person
// Result {id, score?: Score, outcome: 'win'|'loss'|'draw', reason: 'buildings'|'time'|'left'|'server', why?: 'hq'|'damage' (with 'time'), seconds, me: Numbers, foe: Person & Numbers, rewards? (#270)}
//        'left' with a win: the other one gave up. 'left' with a loss: gave up, or away 2 minutes when the battle had to make room. 'server' is always a 'draw': the server went down for an update, nobody lost.
// Numbers {damage, destroyed, lost, shots, hits, buildingsLost: [kind], baseDamage, hq}   `damage`: health taken off enemy units and buildings
//        (src/sim/result.js scoreOf: what decides on time, why 'damage', since #356); `baseDamage`: only in a result from before #356, the hit points its HQ lost, that decided then; `hq`: it ever built an HQ (why 'hq':
//        at time-up a side that never did loses to one that did, src/sim/result.js)
// The ask and push of #270 (server/journey/progress.js):
//   unit.buy       kind                -> never bought (#487), only an app of before asks it: 'owned' (with `player`), or 'locked' with `rank`, the rank that has it at
//                                         the latest; 'unknown'. Nothing is ever paid
//   look.buy       camo, price?        -> player, who wears it at once (#472). `price`: what the page shows; 'bad' when that is not the price of now. Without it (an app
//                                         of before #487) the camo costs the lower of the price of then and of now. 'parts' with `missing` (how many more) and `price`; 'locked' with `rank` (from
//                                         which it is for sale), without: not for sale at all; 'owned' (with `player`): asked twice, the first one bought it; 'unknown'. Price check and payment are one step: never twice, never below 0
//   {type: 'catalog', catalog}         the ranks, prices or rates changed in /admin (the welcome has it too)
//   {type: 'rules', rules}             the battle rules {version, diff} were published in /admin (#277; the welcome has them too)
// Result.rewards (#270) {rp: {result, score}, parts, damage, before: {rp, rank, parts}, after: {rp, rank, parts}, ranks: [id] passed,
//        units, stickers, camos, emotes: [id] new, stops: [id] of the rank road passed (a rank's too), loops: how many without end, roadParts: what those
//        stops gave (#452; in after.parts, not in `parts`), look?: {rank, from, to, n, destroyed, next: n | null} (#484: the rank of before, its look before and after, the units destroyed in
//        that rank and in this battle, how many to the next look; absent for a rank with one look and against the computer by choice), less?: 'left' | 'computer': the win paid rewards.leftWin of the catalog, because the other one left before
//        it was a battle; or the player chose to fight the computer, which gives no rank points (never told of a stand-in)}. The units are the player's at once and are not put in the loadout.
// The asks and pushes of #393 (server/journey/friends.js). `friend`: a player's id, which only friends get.
//   app.front      front: bool         -> {}. The app is on the screen, or went to the back. After every welcome with a player, and at each
//                                         change: without it this player counts as away and is never put into a battle by a friend
//   friends.get                        -> friends: [Friend]
//   invite.link                        -> code: this player's link, the same every time
//   invite.renew                       -> code: the one before stops working. 'rate'
//   invite.shared                      -> {}: the player's link went to the share sheet, only counted (#460)
//   invite.open    code                -> friend: {id, name, rank}, fresh: were they no friends yet, state. Friends, and a yes as challenge.send.
//                                         'no-invite', 'own', 'setup' (a name and a look first), 'full', 'in-battle', 'rate'
//   friend.remove  friend              -> {}. That player cannot use this one's link any more
//   challenge.send friend              -> friend, state. 'no-friend', 'in-battle', 'rate', 'closed', 'old'
//   challenge.answer friend, yes: bool -> yes: as challenge.send; no: {}, also for a challenge of one's own. 'over': there is none any more
//                                         `state`: 'battle' (`found` comes, before or after the answer) | 'asked' (the other one is asked now) |
//                                         'busy' (in a battle, asked after it) | 'told' (not there: hears it later)
//   {type: 'friend', friend: Friend} | {type: 'friend', gone: id}
//   {type: 'friend.news', what: 'no' | 'fell', name, battle?}     said Not now; the battle did not start (the challenge stays open): `battle`, its id, may
//                                                         come once more on a next connection, for a socket that was dead
// Friend {id, name, rank, state: 'hangar'|'battle'|'away', seen: seconds ago, challenge: null | {state: 'ask'|'waiting', first, now, ago}}
//        'ask': this player is to answer; 'waiting': the other one. first: the other one began it. now: the last yes still counts, so an answer
//        starts the battle at once. ago: seconds since that yes
// The asks and push of #354, the rematch (server/journey/manager.js). `battle`: the id of the Result.
//   rematch.want   battle              -> {ms}: this player's yes counts for `ms` more (20 s from the first of the two). Again: the same yes.
//                                         'over' {state?}: there is no rematch to say yes to (the other one went, one of them left the battle,
//                                         the server ended it, it was never stored, ...); `state`: what it came to for this player, while the
//                                         server still knows (as in the push). Both yes: `found`, without a search
//   rematch.leave  battle              -> {}: this player goes on without one (Continue). result.seen says it too
//   {type: 'rematch', battle, state: 'wants' | 'gone' | 'silent' | 'off'}   the other one wants one (again after a welcome) / went back to
//                                         the hangar / there was no answer in time (to both) / this device's card has no rematch any more (this
//                                         player left it, on another device or by being away; or it started elsewhere). How one closed is said
//                                         again to a connection that was not there, at its hello or app.front. A battle that does not start
//                                         after two yeses says `search` 'stopped', as a friend's: neither searches on
// The emotes (#503, server/journey/manager.js). No ask, so it costs nothing: {type: 'emote', id} (protocol.js) in a running battle, or after it for
//        as long as the rematch is on offer (both are still at their card).
//   {type: 'emote', battle, mine: bool, id}   to both players, the sender too: that is when its own page plays it. One that the player does not have,
//                                         or within EMOTE_EVERY seconds of the last, is dropped without a word. Nothing of it is logged or stored
// Score {me, foe, draws} (#354): the finished battles between this player and that opponent, mine first; not the ones the server ended.
//   Result.score is the score after that battle. `found` has `score` when there was such a battle before, and after a rematch
//   `rematch` {battle: the one before, rp?, parts? (what it gave), computer?: true, difficulty? (the computer the player chose)}.
// Any ask can also end with 'no-player' (make one first), 'bad' (malformed: a wrong type, or a field that ask does not have, so nobody
// can send points or parts along), 'unknown-ask', 'server' (the store failed; nothing changed); on the page also 'timeout' and 'offline'.

import { parseClientMessage } from './protocol.js';
import { isLevel } from './levels.js';
import { NAME_MIN, NAME_MAX } from './profile.js';
import { isShown } from '../sim/kinds.js';
import { LOADOUT_PLACES } from '../journey/data/progress.js';

export { NAME_MIN, NAME_MAX };
export const HUB = 'hub'; // the welcome's state: in the hangar
export const MAINTENANCE = 'maintenance'; // ... or: no player store

const isText = (v) => typeof v === 'string' && v.length <= 64;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isRow = (v) => Array.isArray(v) && v.length === LOADOUT_PLACES && v.every((k) => k === null || isText(k));
const isYesNo = (v) => typeof v === 'boolean';
const oneOf = (...values) => (v) => values.includes(v);

/**
 * The fields of every ask: {need: {field: check}, may: {field: check}}. A later part (#269, #270, #282) adds its own here and its
 * answer in server/journey/ask.js.
 */
export const ASKS = {
  'player.get': {},
  'player.create': { may: { name: isText } },
  'name.check': { need: { name: isText } },
  'name.set': { need: { name: isText } },
  'loadout.set': { need: { loadout: isRow } },
  'look.set': { may: { sticker: isText, camo: isText } },
  'setup.done': { need: { what: oneOf('name', 'look') } },
  'news.seen': { need: { what: oneOf('loadout', 'look', 'road') } },
  'search.start': { need: { vs: oneOf('any', 'computer') }, may: { difficulty: () => true } }, // an unknown value is dropped by the manager (normal), never a refused ask,
  'search.stop': {},
  'battle.ready': { need: { battle: isText } },
  'battle.back': { need: { battle: isText } },
  'battle.giveUp': { need: { battle: isText } },
  'result.seen': { need: { battle: isText } }, // not `id`: that is the ask's own
  'rematch.want': { need: { battle: isText } },
  'rematch.leave': { need: { battle: isText } },
  'unit.buy': { need: { kind: isText } },
  'look.buy': { need: { camo: isText }, may: { price: Number.isInteger } },
  'app.front': { need: { front: isYesNo } },
  'friends.get': {},
  'invite.link': {},
  'invite.renew': {},
  'invite.shared': {},
  'invite.open': { need: { code: isText } },
  'friend.remove': { need: { friend: isText } },
  'challenge.send': { need: { friend: isText } },
  'challenge.answer': { need: { friend: isText, yes: isYesNo } },
  'battle.speed': { need: { battle: isText, speed: isObject } }, // #384: what of it is kept: src/perf/speed_record.js
  'hangar.speed': { need: { speed: isObject } }, // #445: the same, of a visit to the hangar
  'switches.get': {}, // #480
  'app.version': { need: { v: (v) => isVersion(v) } },
  'app.open': {}, // #464
  'app.crash': { need: { crash: isObject }, may: { battle: isText } }, // what of it is kept: src/perf/crash_record.js
};

const isVersion = (v) => typeof v === 'string' && /^(app )?\w{0,16}$/.test(v);

/** A parsed ask: {type, id, do, args}, with `error` in place of `args` when it cannot be carried out; null without a usable id. */
function parseAsk(m) {
  if (!Number.isSafeInteger(m.id) || m.id < 1) return null;
  const { type, id, do: what, ...args } = m;
  const ask = { type: 'ask', id, do: typeof what === 'string' ? what : '' };
  if (!Object.hasOwn(ASKS, ask.do)) return { ...ask, error: 'unknown-ask' };
  const { need = {}, may = {} } = ASKS[ask.do];
  const good = Object.keys(need).every((f) => Object.hasOwn(args, f))
    && Object.entries(args).every(([f, v]) => (Object.hasOwn(need, f) ? need[f](v) : Object.hasOwn(may, f) && may[f](v)));
  return good ? { ...ask, args } : { ...ask, error: 'bad' };
}

/** The journey message in `text`: a hello with `journey: 1`, or an ask (parseAsk); null for everything else. */
export function parseJourneyMessage(text) {
  if (typeof text !== 'string') return null;
  let m;
  try { m = JSON.parse(text); } catch { return null; }
  if (m === null || typeof m !== 'object') return null;
  if (m.type === 'ask') return parseAsk(m);
  if (m.type !== 'hello' || m.journey !== 1) return null;
  const hello = parseClientMessage(text); // the same checks as any hello
  return hello && { ...hello, journey: 1, ...(isVersion(m.app) && { app: m.app }), ...(Number.isInteger(m.ranks) && { ranks: m.ranks }), ...(Number.isInteger(m.camos) && { camos: m.camos }), ...(Number.isInteger(m.insignia) && { insignia: m.insignia }), ...(Number.isInteger(m.emotes) && { emotes: m.emotes }), ...(Array.isArray(m.levels) && { levels: m.levels.filter(isLevel) }) };
}

/**
 * The form of a player's name: {name} trimmed, or {error: 'short' | 'long' | 'chars'}. 2 to 16 letters, digits or _, as J02c says. It
 * is narrower than today's names (profile.js also takes '-' and single spaces), so every name made here is valid there too.
 */
export function checkName(text) {
  const name = typeof text === 'string' ? text.trim() : '';
  if (/[^A-Za-z0-9_]/.test(name)) return { error: 'chars' };
  if (name.length < NAME_MIN) return { error: 'short' };
  if (name.length > NAME_MAX) return { error: 'long' };
  return { name };
}

/** A name from before the journey (localStorage 'wolfram.profile') in today's form: spaces and '-' become '_' ("Wren 9": "Wren_9"). */
export const nameFromProfile = (name) => String(name ?? '').trim().replace(/[\s-]+/g, '_');

/** Whether `kind` can stand in a loadout: every unit of the game and the Vulture (#437). */
export const canPlace = (kind) => isShown(kind);

/** What is wrong with a row of six places for a player who owns `units`: 'unknown' | 'double' | 'not-owned' | 'empty', or null. */
export function loadoutError(row, units) {
  const kinds = row.filter((k) => k !== null);
  if (kinds.some((k) => !canPlace(k))) return 'unknown';
  if (new Set(kinds).size !== kinds.length) return 'double';
  if (kinds.some((k) => !units.includes(k))) return 'not-owned';
  return kinds.length ? null : 'empty';
}
