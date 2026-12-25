// The messages between the game server (server/main.js) and the page, as JSON text over one
// WebSocket (path /ws). Pure JavaScript with no Node or browser APIs, so the server, the page
// and the tests share it.
//
// Client -> server (parseClientMessage checks them; anything else is null and is ignored):
//   {type: 'hello', token?, level?, v?, profile?, resume?} first message on every connection; `resume` (issue #114) {match, log, count}: the
//                                  track stamps this page still holds from before a reconnect: the `match` and `stamps.log` of
//                                  its last full state and how many stamps it has. The server then sends only the stamps after
//                                  them, when they are of the running match and of the log it would send now and not more than
//                                  it has; anything else (also a malformed `resume`, which is dropped from the hello) gets all; `profile` {name, avatar} the player's
//                                  name and avatar (src/net/profile.js; an invalid one is dropped, the hello stands); `v` the page's PROTOCOL_VERSION (absent: a page from
//                                  before issue #32, version 1); `token` (8-64 letters,
//                                  digits, '_' or '-') is the player's own from localStorage,
//                                  absent on a first visit (the server then makes one); `level`
//                                  the level this page shows (one of LEVELS), so the server
//                                  knows when a seated player's page still has to move
//   {type: 'play', level?}         take a side: the first player gets side 0, the second side 1
//                                  (see server/lobby.js for who the other side can be). The
//                                  first player's `level` (one of src/net/levels.js LEVELS; an
//                                  unknown or absent one: the server's default) is the match's
//                                  level; a later player's is ignored
//   {type: 'playBot', level?, difficulty?}  Play the computer: Play, and a closed match against the bot at
//                                  once, 'easy' | 'normal' | 'hard' (#302; absent or unknown: normal) (the player's choice [Play the computer]; no takeover, see
//                                  server/lobby.js and the README)
//   {type: 'move', ids, x, z}      the sender's tanks `ids` drive to (x, z)
//   {type: 'attack', ids, target}  the sender's tanks `ids` attack the enemy tank `target`
//   {type: 'buy', kind}            the sender's side buys a unit of `kind` (src/sim/kinds.js)
//                                  (src/sim/match.js orderBuy: it queues the unit, src/sim/build.js)
//   {type: 'place', kind, x, z, dir}  the sender's side builds a building of `kind` (a structures.js STRUCTURES kind, never the HQ)
//                                  at (x, z), its front `dir` quarter turns (0..3) from +x (src/sim/structures.js orderBuild; snapped
//                                  to the 2 m squares): paid at once, it rises by itself (issue #294). An HQ extension ('extWheeled',
//                                  'extTracked', issue #295) too, against its HQ or free (issue #400); a page from before #400 only
//                                  knows the place against the HQ, which is still a place as any other: no new PROTOCOL_VERSION.
//                                  Buildings are never repaired: there is no message for it
//   {type: 'deploy', ids, on}      the sender's Scorpions or Mantises `ids` unfold (`on` true) or fold (false) (deploy.js orderDeploy)
//   {type: 'drone', target?, x?, z?, ids?}  issue #263: a Kestrel's drone strikes the enemy `target`, or (no target) watches the point (x, z);
//                                  `ids` the sender's Kestrels that may send it (absent: any; uav.js orderDrone)
//   {type: 'launch', target?, x?, z?, bend?, ids?}  issue #375: a Condor's drone flies to the place (x, z), or to where the enemy `target` stands now; `bend` {x, z} the
//                                  point its route curves through (absent: straight); `ids` the sender's Condors that may send it (absent: any; bomber.js orderLaunch)
//   {type: 'strike', x, z, heading}  issue #437: the sender sends its one Vulture, that drops its strip of bombs from (x, z) in the direction `heading` (airstrike.js orderAirstrike)
//   {type: 'attackContact', ids, x, z}  issue #390: the sender's set-up Vipers `ids` fire a missile at the radar contact at (x, z), a place its Owl gave it (radar.js orderContact)
//   {type: 'load', id}             issues #375, #396: the sender's empty Condor or Kestrel `id` buys a drone for each empty place, wherever it is (loading.js orderLoad)
//   {type: 'rematch', level?}      on the end screen; a new match starts when both players ask.
//                                  The first to ask names the next match's level (absent or
//                                  unknown: the same level again); the other's is ignored
//   {type: 'profile', profile}     the player changed its name or avatar (issue #109; invalid: the message is ignored)
//   {type: 'emote', id}            an emote to the other player (#503), also after the battle; only the journey's server knows it (server/journey/manager.js)
//   {type: 'leave'}                Leave match (polish task 13): the sender gives up its seat
//                                  (server/lobby.js leave: against a person the computer takes the
//                                  side over; otherwise the lobby is cleared)
// `ids` is an array of 1 to MAX_IDS tank ids (safe integers). The side always comes from the
// connection, never from the message. A message is at most MAX_MESSAGE_BYTES long.
//
// Server -> client:
//   {type: 'welcome', token, side, state, level, protocol, rematch?, nextLevel?, rules?, players?}   rules: {version, diff}, the published balance diff of the match (t39; welcome and full both carry it)
//       `players` [side 0, side 1]: each seat's {name, avatar} (src/net/profile.js; a player who sent none gets a random one, as
//       the computer does) or null for an empty seat; absent while both seats are empty (issue #109)
//       `protocol` the server's PROTOCOL_VERSION: a page whose own differs reloads for the new files (client.js onOutdated). A hello
//       with another `v` is never seated (server/lobby.js): it gets state 'full' and no match, so an old page never reads new money.
//       The client's standing, sent after hello and again whenever it changes. `token` is the
//       one to keep, `side` 0 | 1 | null, `level` the level folder of the match (chosen by the
//       first Play, kept through rematches) or null while nobody has tapped Play, also for a
//       client with no seat: a page showing another level moves there (client.js), `state`:
//         'idle'     no side yet, and Play is open
//         'waiting'  has a side, waiting for the other player
//         'playing'  has a side, the match runs
//         'ended'    has a side, the match has a result (end screen); `rematch` is then
//                    [side 0 asked, side 1 asked] and `nextLevel` the level the first to
//                    ask for the rematch chose (null until somebody asked); the welcome and
//                    full of the rematch name it as `level`, so a page on the old island moves
//         'full'     no side, and both sides are taken (a third visitor)
//   {type: 'full', side, state, level, match, mode, t, time, tanks, routes, shells, craters, soot, scorch,
//    money, rate, structures, felled, result, stats, stamps, loadout?, looks?}
//       `loadout` (#271, journey battles only): the seat's own loadout, the unit kinds it may buy; absent: every unit.
//       `looks` (#275, journey battles only): [{sticker, camo, mark?}, {sticker, camo, mark?}] by side (mark: the clash rule changed that camo), the same for both seats and onlookers, after
//       the server's clash rule (src/journey/data/looks.js battleLooks); absent: the sides' own colours and emblems, as before.
//       An optional field an older page ignores: no new protocol version.
//       The whole match, for a player: when the match starts, after a reconnect, on a rematch, and
//       in place of a snap after the connection was backed up. `match` names the match (a random id
//       per match, server/lobby.js). Its `stamps` hold every track stamp so far (from 0), or (issue #114)
//       only those from `stamps.from` on, for a page that still holds the ones before (its hello's
//       `resume`, or the stamps this connection was sent before it backed up): the page then keeps
//       its log and adds them. Everything else is always whole. `level` as in the welcome.
//   {type: 'snap', t, tanks, routesChanged?, shells, money, rate, score?, structures?, scorch?, build?, time, events, stamps}
//       Every step (about 30 a second) while the match runs, and for the seconds after its result (issue #355,
//       src/sim/aftermath.js): what moved, the events of the steps since the last snap, and only the track stamps the client has not had yet.
//       Since protocol 5 (issue #114) routes, `structures`, `scorch` (protocol 24), `build` and `score` are sent only when
//       they changed for that connection since its last full or snap: `routesChanged` holds the routes
//       (as in `routes`) of only the tanks whose route changed (the page keeps the others, and drops a
//       tank's when it is no longer among the snap's `tanks`), the others are whole when present
//       and unchanged when absent. A snap with `routes` (every own route, as a full's; encodeSnap
//       without `known`) is still read: it replaces them all.
//   {type: 'refused', reason, x, z}
//       A move order nobody could carry out ('blocked' or 'unreachable') at the ordered point.
//       Orders for tanks that are not the sender's live tanks are ignored without an answer.
//   {type: 'refused', reason, buy}
//       A buy the match refused: `buy` the kind, `reason` 'money' | 'locked' | 'cap' | 'queue' (orderBuy;
//       no x or z: there is no point to mark). 'locked': no finished building that makes the kind (its HQ extension, issue #295).
//       'loadout' (#271): the kind is not in the seat's loadout (full `loadout`).
//   {type: 'refused', reason, drone: true, x?, z?}
//       A drone order refused (uav.js orderDrone, issue #263): 'invalid' | 'drones' (none ready) | 'range'; x and z for a watch order.
//   {type: 'refused', reason, launch: true, x?, z?}
//       A launch refused (bomber.js orderLaunch, issue #375): 'invalid' | 'drones' (no loaded Condor) | 'near' | 'range' | 'seen' | 'long' (the bend); x and z when it named a place.
//   {type: 'refused', reason, strike: true}
//       A Vulture refused (airstrike.js orderAirstrike, issue #437): 'loadout' | 'invalid' | 'used' | 'filling' (its meter) | 'seen' (the middle of the strip).
//   {type: 'refused', reason, contact: true, x, z}
//       An order on a radar contact refused (radar.js orderContact, issue #390): 'invalid' | 'old' (no contact there any more) | 'setup' | 'reload' | 'far' | 'near', the last four of the nearest Viper.
//       Never a word on what stands there.
//   {type: 'refused', reason, load: id}
//       A loading refused (loading.js orderLoad, issues #375 and #396), `load` the truck: 'invalid' | 'loaded' (one aboard or loading) | 'flying' (all in the air) | 'money'.
//   {type: 'refused', reason, place, x, z, dir}
//       A building order the match refused (orderBuild): `place` the kind, `reason` one of orderBuild's or canPlace's
//       (src/sim/structures.js), x, z and dir as ordered, so the page shows it at the spot.
//
// The fields:
//   t        match time in seconds (match.time), for interpolating between snaps
//   time     seconds left on the duel clock (RULES.matchTime - t, at least 0); null in a sandbox
//   tanks    one tuple per live tank the receiver sees (its own, and the enemy's inside its vision: fog of war,
//            src/sim/vision.js; side null sees all): [id, side, kind, x, z, heading, turret, hp, mud, exit, deploy, unfold, serial, rank(, aboard)]
//            (kind a src/sim/kinds.js kind, angles in radians as atan2(dz, dx), mud 0-1,
//            exit 0 or [t, clear, door, hid, building]: a unit passing a door of its base (bay: driving out),
//            seconds since the door began to open, when it starts to close, the door's index
//            (src/sim/doors.js) and hid (bit 1: wholly inside, not drawn) (src/sim/build.js; the door state comes from it),
//            building the id of the HQ extension whose door it passes,
//            deploy 0 packed | 1 unfolding | 2 unfolded | 3 folding and unfold 0..1 (the Scorpion's legs
//            and pod, src/sim/artillery.js; 0 and 0 for every other kind), serial: the unit number on its
//            plates (tank.serial: the shown tactical number 10..99 since #111, offset per match by unitNumber in
//            src/sim/unit_numbers.js, wrapping after 90 units of a side; 0 none), rank 0..3 (src/sim/rank.js: own units
//            and seen enemy units only, as every field here; a fog-memory ghost carries 0), aboard 0 | 1 only on a Condor's
//            (issue #375): its drone on the rail, to whoever sees the truck, a ghost's as last seen; its rail is deploy and unfold. On a Fox's (issue #429) 0..6: the rockets in its launcher, to whoever sees it. Protocol 24 (issue #294) dropped the Mule's
//            tow, auto, repair and upgraded fields.
//   routes   {[id]: {dest: {x, z} | null, path: [{x, z}] | null, target: id | null, sight: bool | null}}
//            for each of the receiving player's own live tanks (none for the enemy's): the
//            route ahead, thinned to at most ROUTE_POINTS points, the destination, the attack
//            target and whether the tank sees it (combat.js; the ring is dashed while false); a Scorpion's also
//            `reload` (seconds left, 1/100) and `wait` (why a deployed one holds its fire: 'none' nothing in range, 'fast' only
//            fast drivers in range, else null; issue #231): own only, never the enemy's (it would tell what it sees); a Mantis's
//            `rockets` (ready) and `rearm` (seconds to the next, 1/100; issue #246); a Condor's (issue #375) `load` (seconds of loading left, 1/100; 0 none)
//            and `launch` ({x, z, bend: {x, z} | null} ordered and not gone yet, else null); a Viper's (issue #390) `busy` 1 while its launcher reloads or its missile flies, absent when it is loaded
//   drones   (issue #263, full and snap; absent when none) [id, side, x, y, z, heading, dive] per Kestrel drone in the air the receiver sees:
//            its own, the enemy's only while it sees the point under it (only where it is now: never the launch place); dive 0..1 how far it is in its dive (a Condor's -1..1: below 0 its nose is up, bomber.js noseOf)
//            A Condor's (issue #375) has more: [..., 1, hits, aimX, aimZ]: 1 its kind, the hits it can still take (0: it falls), and the place it flies to for its own side only. The enemy gets it where it sees the
//            ground under it and in its last seconds (bomber.js shownTo), never what it aims at, its route or its truck
//            An own Kestrel's (#397) has [..., 0, target or -1, x, z] while it is not on its way back: the enemy it was sent at with the place it goes for it, or the place
//            it was sent to (uav.js aimOf). The enemy never gets that.
//   orders   (issue #397, full and snap; absent when none, and for no side) [target or -1, x, z] per own drone order that waits for a truck to send it (its rack still opens)
//   flights  (issue #437, full and snap; absent when none) [id, side, x, y, z, heading, hits, falling 0/1, bay -1..8 (airstrike.js bayOf)(, stripX, stripZ, stripHeading)] per Vulture in the air, both sides', to everyone:
//            the aircraft is never hidden. Its strip only to its own side, until the last bomb (airstrike.js stripOf makes it from these); the enemy never gets it, in no field and no event
//   strike   (issue #437, full and snap; absent when 0) how full the receiver's meter is, whole percents (100: it may send its Vulture), -1 once it has sent it (airstrike.js strikeFill): own only. It never counts damage
//            to what the receiver does not see
//   roofs    (issue #433, full and snap; absent when none) [id, angle] per Bear in `tanks` whose roof gun points another way than its turret (src/sim/roof_gun.js).
//   beams    (issue #349, full and snap; absent when none) [id, target or -1, power 0..1, heat 0..1, hot 0/1] per Gecko in `tanks` that fires or is warm (src/sim/laser.js).
//   racks    (issue #263, full and snap; absent when none) [id, aboard] per Kestrel in `tanks`: the drones in its rack (a ghost shows a full one).
//            A Kestrel's route also carries `drones` (how many it can send now), `aboard`, `load` (whole seconds of loading left, 0 none) and `empty` (the places a tap
//            would buy drones for, loading.js emptyOf): own only
//   shells   [id, fromX, fromY, fromZ, toX, toY, toZ, t0, flight, arc, splash, lob, aa] (lob: 1 for a Beetle shell lobbed over cover, else 0; aa: 1 for
//            a Mantis interceptor, issue #246; a shell it destroys leaves the list early, with an 'intercept' event) per shell in flight: it
//            leaves `from` at match time t0 and lands at `to` after `flight` seconds
//   soot     [x, z, r] per permanent explosion mark of a building (src/sim/hq.js addSoot), rounded to 1/1000; the
//            'soot' event passes through roundDeep
//   scorch   (issues #294, #296) [x, z, r] per destroyed unit (match.scorch, combat.js explode), rounded to 1/1000: the whole list in every full
//            (a phone that joins or reconnects gets them all) and in a snap whenever it grew. A player gets the marks of the deaths it saw and
//            those of spots it has seen since (fog_memory.js scorch; the 'exploded' event's rule), not those of kills hidden in the fog, so the two
//            players may know different marks; a spectator and the end screen get all of them. The 'exploded' event is the explosion itself
//   craters  [x, z, r] per crater, rounded to 1/1000 like the 'crater' events, so the page can
//            tell a crater it got as an event from the same one in a later full state
//   money    [side 0, side 1] each side's money (src/sim/money.js), a whole number (x1000 since protocol 2, issue #32: a JSON number, no
//            field width); the enemy's is null for a player (a spectator gets both)
//   rate     [side 0, side 1] the money each side earns a second (the enemy's null for a player, as money)
//   score    (issue #356) [side 0, side 1] the damage each side did, whole numbers: what decides on the clock (src/sim/result.js scoreOf). In every full, in a snap when it
//            changed; the same to both sides and a spectator. It counts a hit in the fog at once (the owner, 23 December 2026): it tells that something was hit and
//            for how much, and nothing else does: no event, place or kind goes with it. So a missile at a radar contact (attackContact) that struck shows in the score, though its event reads as a miss. {type: 'lead', side}: in the final phase another side is ahead (src/sim/final_phase.js), to everyone
//   build    the receiver's own build queues by the building that makes them, {hq, extWheeled, extTracked}: each {queue: [kind, ...] (first is
//            being built), left: seconds left of the first, ready: units finished and waiting to drive out} (src/sim/build.js), null without
//            that building finished; `build` itself is null without a side. The enemy's are not sent
//   structures  [id, side, kind, x, z, dir, hp, built, ruin, power[, turret: head angle in 1/1000 rad, turret kinds only]] per building (the HQs too) the receiver
//            may know of (src/sim/structures.js): its own, and the enemy's as last seen (fog memory, below; without one:
//            once seen, then live), in full and snap; positions to the centimetre, hp to 1/100 (an HQ extension's: the share of it that stands, 0..1; its
//            base has one health, the HQ's: issue #385), built
//            to 1/1000, ruin 0 | 1; power (issue #234) 1 with power, 0 without (src/sim/power.js), a Plant's how many buildings it
//            feeds (the enemy's: 1 for any). Their 'placed' and 'finished' events follow the same rule (vision.js)
//   felled   [id, t, dx, dz] per pine felled by a tank, a chain or a shell (issue #33, src/sim/trees.js match.felled): the prop's
//            id, the match time it began (or begins: a chain's next pine) to fall, t to 1/1000, and the unit direction it falls in,
//            to 1/1000. Full state only; a snap brings new ones as {type: 'felled', id, t, dx, dz, x, z} events. Like craters,
//            only where the receiver sees (vision.js eventVisibleTo): a pine felled in the fog would give a Bison or its
//            shell away. For a player the list is its fog memory's (below): the pines it saw fall or has seen down since;
//            one felled in the fog stands on its page until its spot is seen, then arrives as a 'felled' event with its
//            real start time (drawn down at once). A spectator, and everyone after the result, gets all of them. A page
//            from before the field reads none; an older server sends none (decodeFull: an empty list)
//   result   null | {winner: 0 | 1 | null, reason}
//   stats    [side 0, side 1] (a player's enemy entry is null until the match has a result, its own lacks destroyed and hits until then: story 01, no count of kills in the fog), each {destroyed, lost, shots, hits, bought} (src/sim/stats.js): in every full state, and on the 'ended'
//            event of the snap that ends the match, so both players and a page reconnecting
//            at the end read the same numbers. Null from a match without them (an older
//            server: the page then shows no table)
//   events   the match's events (match.js, combat.js) as they are, numbers rounded
//            The Owl's (issue #390, src/sim/radar.js): {type: 'contact', x, z}, whole metres, a place where its beam found an enemy unit its side does not see: to
//            its own side only, once a turn (RULES.radar.turn) for each, sorted by x, then z; nothing says which unit it is. {type: 'radarSeen', x, z}: to the other side only, the place of a
//            working Owl, once a turn. Neither is in a full: after a reconnect the list is whole again within a turn
//   stamps   {from, stride, data}: track stamps number `from` onwards, `stride` numbers each
//            (STAMP_FLOATS of src/sim/drive.js, so a stamp that grows a field needs no change
//            here), flattened into `data`; in a full also `log`, which log they number: 's0' | 's1' a side's own (fog
//            memory, below), 'all' the match's (a spectator's, and everyone's once the match has a result)
// Positions are rounded to the centimetre and angles and other fractions to 1/1000 to keep
// the text short (a full state can carry tens of thousands of stamps).
// Fog memory (story 14, src/sim/fog_memory.js; the server keeps one per side and passes it as `memory`): for a
// player, `structures` are the own live and the enemy's as last seen (a remembered tuple: index 10 the turret
// or null, index 11 = 1), `craters` and `soot` are as last seen, `stamps` come
// from the side's own track log (stamps made in the fog are appended once seen), `ghosts` (full and snap) are
// tank tuples of the remembered enemy units, and 'crater' / 'soot' / 'felled' events made in the fog arrive once seen. Without a memory (a spectator) all is live.
// Once the match has a result there is no fog any more, for anyone (issue #355: both are to see the loser's HQ go up, also a winner on the clock who never
// found it): from the snap with the 'ended' event on, `tanks`, `beams`, `drones`, `shells`, `structures`, `scorch` and the events hold everything, live, as for a
// spectator; `routes`, `racks`, `money`, `rate`, `build` and the 'queued' events stay the receiver's own. Craters, soot and felled pines that it had not seen
// until then come only with a full.
// decodeSnap and decodeFull turn the tuples back into objects for the page.

import { STAMP_FLOATS, STAMP_SIDE1 } from '../sim/drive.js';
import { RULES, tubesOf } from '../sim/rules.js';
import { hasDrones, hasTubes, isAmbush, isAntiAir, isBeam, isBomber, isKind, roofOf } from '../sim/kinds.js';
import { launcherBusy } from '../sim/atgm.js';
import { scoreOf } from '../sim/result.js';
import { aimOf, noseAt, readyOf, seesDrone, waitingOf } from '../sim/uav.js';
import { bayOf, strikeFill, stripLive } from '../sim/airstrike.js'; // the Vulture (issue #437)
import { emptyOf } from '../sim/loading.js';
import { waitOf } from '../sim/artillery.js';
import { DOORS_OF } from '../sim/doors.js';
import { isLevel } from './levels.js';
import { cleanProfile } from './profile.js';
import { STRUCTURES, finishedOf, footprint } from '../sim/structures.js';
import { isSource } from '../sim/power.js';
import { eventVisibleTo, maskEvent, seesTank, shellVisibleTo, tanksById } from '../sim/vision.js';

/**
 * The version of these messages. 2 (issue #32): money is x1000 (a Jackal 100000, shown as 100K). 3 (feat/smooth-units, merged
 * with #32): also the Scorpion (story 01: the tank tuple's deploy and unfold, routes' reload, the 'deploy'
 * order) and the tank tuple's serial (Task 9, the number on the plates). Bump it whenever a page from before the change would
 * misread a message; the server seats only a hello with the same `v`, and a page welcomed by another reloads. 4 (story 01, owner
 * decision of 9 December 2026): a fire order at fogged ground was refused 'fog' (since gone: 9);
 * a page of 3 would aim anywhere and not say why, so it reloads. 5 (issue #114): a snap carries routes, structures and build queues
 * only when they changed, and a full may hold only the stamps from `stamps.from` on (after a backed-up connection); a page of 4
 * would show no buildings after the first snap without them and an empty track log after such a full. 6 (issue #139): the shell
 * tuple ends with the `lob` flag (a Beetle's mortar round); a page of 5 would draw it as a rocket. 7 (issue #160): the Scorpion fires by
 * itself; its fire order may name a target id and its route's `fire` may be {id, kind}; a page of 6 would still wait for [Fire].
 * 8 (issue #169): the tank tuple ends with the unit's rank and the event 'rank' tells its side of a rank-up; a page of 7 would show no chevrons.
 * 9 (issue #231): the Scorpion no longer takes a target: the 'fire' order and the events 'fireLost' and 'fireEnded' are gone, a route's `fire` is
 * replaced by `wait`, and its range is 150 m; a page of 8 would still show the aiming view and send orders the server no longer knows.
 * 10 (issue #232): the HQ is a building in `structures` (no `hq` field, no negative ids), a structure tuple carries `dir` in place of its
 * heading, and `place` needs `dir`; a page of 9 would show no HQ.
 * 11 (issue #233): `build` holds the queues of every building that makes units (no `buildWs`), a Mule builds what `place` orders, new
 * 'continue' and the events 'jobWaits' and 'jobEnded'; a page of 10 would show no queue and no Tank Works.
 * 12 (issue #234): `cables`, a structure tuple's `power` (before the turret's angle), the orders 'join' and 'mend' and the events 'cableLaid',
 * 'cableCut' and 'cableMended'; a page of 11 would read a turret's power as its angle and show no cable.
 * 13 (issue #235): a snap and a full of a seated player carry `planned`, the buildings that player's Mules have ordered and not begun (the
 * other side's are never sent); a page of 11 would show no outline of an ordered place.
 * 14 (issues #234 and #235 together): the first one with both `cables` and `planned`; 12 and 13 never went live, each was without
 * the other's field. An entry of `planned` says where its cable starts.
 * 15 (#268): the player journey's messages (src/net/journey_protocol.js); nothing here changed, but a journey page of before has no
 * server to talk to.
 * 16 (#269): the journey's search and battles; nothing here changed.
 * 17 (base building, #224): versions 10 to 14 together with 15 and 16; a page of 16 would show no HQ, queue, cable or planned place.
 * 18 (#270): the journey's rewards, unit.buy and the catalog push; nothing here changed.
 * 19 (#242, #246): the repair bay (the repair tuple [phase, k, building, share, upgrade]), the upgraded Mule (tank tuple index 17, the
 * upgradeMule order and its refusal) and the Mantis's intercepts (shell index 12 `aa`, its rockets in the route, the intercept event).
 * 20 (#179, #180): the Heron and the Rhino (kinds `howitzer` and `breaker`); a page of 18 or 19 has no KINDS or RULES for them and breaks on
 * their units.
 * 21 (#283): the journey is the game and the old start screen is gone; nothing on the wire changed, but every page of before reloads
 * into the journey (an app with an old bundle updates itself, platform/live_update.js).
 * 22 (#262): the Viper, a new kind `atgm` (track code 12, the damage row `missile`); its set-up rides on the tank tuple's deploy and unfold,
 * which every kind already sends. A page of 21 has no KINDS or RULES for it and breaks on its units.
 * 23 (#263, after the Viper's 22, #262): the Kestrel, a new kind (an old page has no
 * KINDS or RULES row for it), the 'drone' order and its refusal, the `drones` and `racks` fields, a Kestrel's route `drones`, `make` and
 * `aboard`, and the drone events.
 * 24 (#294): the Mule, salvage, wrecks, cables, repair and the planned places are gone: the tank tuple loses tow, auto, repair and upgraded
 * (14 fields), no `wrecks`, `cables` or `planned`, the orders 'salvage', 'auto', 'repair', 'continue', 'join', 'mend' and 'upgradeMule' are
 * gone and 'place' has no `ids`; `scorch` and the event 'exploded' are new. A page of 23 would read the tuples wrongly.
 * 25 (#295): the HQ extensions 'extWheeled' and 'extTracked' replace the Workshop and the Tank Works (structure kinds, `build` keys); the
 * structure tuple loses `level` and `upgrade` (power moves to index 9), the 'upgrade' order and its refusal are gone. A page of 24 reads the tuples wrongly.
 * 26 (#349): the Gecko, a new kind `laser` (track code 15, the damage row `laser`), and the field `beams`: its beam and its heat. A page of 25 has no
 * KINDS or RULES for it and breaks on its units.
 * 27 (#357): the game is played on valley_03; nothing on the wire changed, but an app with an older bundle has no files of that level, so every page of
 * before reloads (platform/live_update.js).
 * 28: kept for the Condor (#375), on its own branch when 29 was written.
 * 29 (#385): the HQ and its halls are one base with one health. A hall's `hp` in the structure tuple is now the share of it that stands (0..1). A page of 27
 * reads it as hit points and draws an empty bar and smoke on every hall.
 * 30 (#388): the game is played on valley_04; as with 27, an app with an older bundle has no files of that level and reloads.
 * 31 (#375): the Condor, a new kind `bomber` (track code 16: a fifth bit in the stamp's flags, the damage row `bomb`), its `aboard` on the tank tuple, `load` and
 * `launch` in its route, the longer drone tuple, the orders 'launch' and 'load' and their refusals. (#396, #397, before 31 went live:) a Kestrel's `load` and `empty`
 * instead of `make`, what an own drone was sent at in its tuple, the field `orders`. A page of 30 has no KINDS or RULES for it and breaks on its units.
 * 32 (#390, #401): the Owl, a new kind `radar` (track code 17), its mast on the tank tuple's deploy and unfold; the events 'contact' and 'radarSeen', the order
 * 'attackContact' and its refusal. A page of 31 has no KINDS or RULES for it and breaks on its units.
 * 33 (#429): the Fox, a new kind `raider` (track code 18, the damage row `rocket`), the rockets in its
 * launcher as `aboard` on the tank tuple. A page of 32 has no KINDS or RULES for it and breaks on its units.
 * 34 (#356): all damage decides on the clock and the last minutes count double: `score` in full and snap, the event 'lead', RULES.finalPhase. A page of 33 would still
 * draw the battle, but say that the HQ's damage decides, and show neither the score nor why the money doubles.
 * 35 (#437): the Vulture: `flights` and `strike` in full and snap, the order 'strike' and its refusal, its events, RULES.airstrike, and `airstrike` in a loadout. A page of 34
 * would not show the aircraft that bombs it.
 * 36 (#431): the Armadillo, a new kind `picket` (track code 19, the damage row `picket`); its hole rides on the tank tuple's deploy and unfold. A page of 35 would not
 * draw it.
 * 37 (#433): the Bear, a new kind `superheavy` (track code 21), the field `roofs` (its roof gun's angle) and `roof` on that gun's shot events. A page of 36 would
 * draw it as a Jackal, hear its small gun as a large one, and know none of its numbers.
 * 38 (#501): no message changed, the rules did: a gun fires only at a unit its side sees, 5000 to 7000 a second, a Plant of 60K for 2 power, turrets of 120K and 160K. A page
 * of 37 has the old prices and maximum power on its buttons.
 */
export const DIFFICULTIES = ['easy', 'normal', 'hard']; // #302: the computer's difficulty a playBot may name
export const PROTOCOL_VERSION = 38;

export const MAX_MESSAGE_BYTES = 4096; // longest client message; the server drops longer ones
export const MAX_IDS = 32; // tank ids in one order at most
export const ROUTE_POINTS = 32; // points of a route sent at most

const TOKEN = /^[A-Za-z0-9_-]{8,64}$/;
const STAMP_LOGS = ['s0', 's1', 'all'];
const LIMIT = 1e6; // metres; order points beyond this are malformed

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** The client message in `text`, with only its known fields, or null for anything malformed. */
export function parseClientMessage(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_MESSAGE_BYTES) return null;
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (m === null || typeof m !== 'object' || Array.isArray(m) || typeof m.type !== 'string') return null;
  switch (m.type) {
    case 'hello': {
      let token;
      if (m.token === undefined || m.token === null) token = null;
      else if (typeof m.token === 'string' && TOKEN.test(m.token)) token = m.token;
      else return null;
      const v = Number.isSafeInteger(m.v) && m.v > 0 ? m.v : 1; // no v: a page from before protocol 2
      const hello = isLevel(m.level) ? { type: 'hello', token, level: m.level, v } : { type: 'hello', token, v };
      const r = m.resume; // a malformed one is dropped, never the hello: that page gets every stamp
      if (r !== null && typeof r === 'object' && typeof r.match === 'string' && TOKEN.test(r.match) && STAMP_LOGS.includes(r.log) && Number.isSafeInteger(r.count) && r.count >= 0) {
        hello.resume = { match: r.match, log: r.log, count: r.count };
      }
      const profile = cleanProfile(m.profile);
      if (profile) hello.profile = profile;
      return hello;
    }
    case 'profile': {
      const profile = cleanProfile(m.profile);
      return profile ? { type: 'profile', profile } : null;
    }
    case 'playBot': { // #302: an optional difficulty; an unknown one is dropped (the bot plays normal)
      const out = isLevel(m.level) ? { type: 'playBot', level: m.level } : { type: 'playBot' };
      if (DIFFICULTIES.includes(m.difficulty)) out.difficulty = m.difficulty;
      return out;
    }
    case 'play':
    case 'rematch':
      return isLevel(m.level) ? { type: m.type, level: m.level } : { type: m.type }; // an unknown level: the default (rematch: the same)
    case 'emote':
      return typeof m.id === 'string' && /^[a-z]{1,24}$/.test(m.id) ? { type: 'emote', id: m.id } : null;
    case 'leave':
      return { type: 'leave' };
    case 'move':
      return validIds(m.ids) && coord(m.x) && coord(m.z) ? { type: 'move', ids: [...m.ids], x: m.x, z: m.z } : null;
    case 'attack':
      return validIds(m.ids) && Number.isSafeInteger(m.target) ? { type: 'attack', ids: [...m.ids], target: m.target } : null;
    case 'attackContact': // issue #390: a missile of the own Vipers `ids` at a radar contact
      return validIds(m.ids) && coord(m.x) && coord(m.z) ? { type: 'attackContact', ids: [...m.ids], x: m.x, z: m.z } : null;
    case 'buy':
      return isKind(m.kind) ? { type: 'buy', kind: m.kind } : null;
    case 'place':
      return typeof m.kind === 'string' && Object.hasOwn(STRUCTURES, m.kind) && coord(m.x) && coord(m.z) && Number.isInteger(m.dir) && m.dir >= 0 && m.dir < 4 && m.kind !== 'hq' ? { type: 'place', kind: m.kind, x: m.x, z: m.z, dir: m.dir } : null;
    case 'deploy':
      return validIds(m.ids) && (m.on === true || m.on === false) ? { type: 'deploy', ids: [...m.ids], on: m.on } : null;
    case 'drone': // issue #263: a strike on `target`, else a watch at (x, z); `ids` the Kestrels that may send it (absent: any)
      if (m.ids !== undefined && !validIds(m.ids)) return null;
      if (m.target !== undefined && m.target !== null) return Number.isSafeInteger(m.target) ? { type: 'drone', target: m.target, ...(m.ids && { ids: [...m.ids] }) } : null;
      return coord(m.x) && coord(m.z) ? { type: 'drone', x: m.x, z: m.z, ...(m.ids && { ids: [...m.ids] }) } : null;
    case 'launch': { // issue #375: a Condor's drone to the enemy `target`'s place, else to (x, z)
      if (m.ids !== undefined && !validIds(m.ids)) return null;
      const bend = m.bend ?? null;
      if (bend !== null && !(typeof bend === 'object' && coord(bend.x) && coord(bend.z))) return null;
      const more = { ...(bend && { bend: { x: bend.x, z: bend.z } }), ...(m.ids && { ids: [...m.ids] }) };
      if (m.target !== undefined && m.target !== null) return Number.isSafeInteger(m.target) ? { type: 'launch', target: m.target, ...more } : null;
      return coord(m.x) && coord(m.z) ? { type: 'launch', x: m.x, z: m.z, ...more } : null;
    }
    case 'strike': // issue #437: a Vulture
      return coord(m.x) && coord(m.z) && coord(m.heading) ? { type: 'strike', x: m.x, z: m.z, heading: m.heading } : null;
    case 'load': // issue #375: an empty Condor buys a new drone
      return Number.isSafeInteger(m.id) ? { type: 'load', id: m.id } : null;
    default:
      return null;
  }
}

function validIds(ids) {
  return Array.isArray(ids) && ids.length >= 1 && ids.length <= MAX_IDS && ids.every((id) => Number.isSafeInteger(id));
}

function coord(v) {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= LIMIT;
}

/** The Owl's events (issue #390, radar.js): each for one seat, also in the snap with the result, and never for an onlooker, who sees the units themselves. */
const isRadarNews = (e) => e.type === 'contact' || e.type === 'radarSeen';

/** Whose sight a message to `side` goes by: its own while the match runs, nobody's (all is sent) once it has a result. */
const eyesOf = (match, side) => (match.result ? null : side);

/**
 * The Kestrels' drones in the air the `side` may see (issue #263, uav.js): its own, and the enemy's while it sees the point under them, as
 * [id, side, x, y, z, heading, dive 0..1] (a Condor's longer, #375: the header); only where it is now, so the launch place of one first seen far out is never sent.
 */
function dronesFor(match, side) {
  const out = [];
  for (const d of match.drones ?? []) {
    const all = side !== 0 && side !== 1 || d.side === side;
    if (all || seesDrone(match, side, d)) out.push([d.id, d.side, r2(d.x), r2(d.y), r2(d.z), r3(d.heading), r2(noseAt(d, match.time)), ...(d.kind === 'bomber' ? (all ? [1, d.hits, ...sentTo(d)] : [1, d.hits]) : all ? aimTuple(d) : [])]);
  }
  return out;
}
/** The Vultures in the air (issue #437): both sides' to everyone, the strip only for its own side (and with the whole match) until its last bomb. */
const flightsFor = (match, side) => (match.flights ?? []).filter((f) => f.phase !== 'gone').map((f) => [f.id, f.side, r2(f.x), r2(f.y), r2(f.z), r3(f.heading), f.hits, f.phase === 'fall' ? 1 : 0, bayOf(f, match.time),
  ...(stripLive(f) && ((side !== 0 && side !== 1) || f.side === side) ? [r2(f.strip.x), r2(f.strip.z), r3(f.strip.heading)] : [])]);
const NO_FLIGHTS = [];
const decodeFlights = (list) => (list?.length ? list.map((a) => ({ id: a[0], side: a[1], x: a[2], y: a[3], z: a[4], heading: a[5], hits: a[6], falling: a[7] === 1, bay: a[8], strip: a.length > 9 ? { x: a[9], z: a[10], heading: a[11] } : null })) : NO_FLIGHTS);
/** Where a Condor's drone was sent: the end of its route, also while it falls short of it (`to` is then where it comes down). */
const sentTo = ({ path }) => { const p = path[path.length - 1]; return [r2(p.x), r2(p.z)]; };
/** What an own Kestrel drone was sent at, for the end of its tuple (#397); nothing on its way back. */
function aimTuple(d) {
  const a = aimOf(d);
  return a ? [0, a.target ?? -1, r2(a.x), r2(a.z)] : [];
}
const aimFrom = (t, x, z) => ({ target: t === -1 ? null : t, x, z });
/** The Geckos in `tanks` (those the side sees) that fire or are warm (issue #349): [[id, target or -1, power, heat, hot 0/1], ...]. State, not an event: a player who joins sees a beam that was already on. */
const beamsOf = (tanks) => tanks.filter((t) => isBeam(t.kind) && (t.beam || t.heat > 0)).map((t) => [t.id, t.beam?.target ?? -1, r2(t.beam?.power ?? 0), r2(t.heat), t.hot ? 1 : 0]);
/** `tanks` (decoded) with `beam` {target, power} or null, `heat` 0..1 and `hot` from `beams`; a Gecko without an entry is cold. */
function withBeams(tanks, beams) {
  const m = new Map((beams ?? []).map((b) => [b[0], b]));
  for (const t of tanks) if (isBeam(t.kind)) { const b = m.get(t.id); t.beam = b && b[1] !== -1 ? { target: b[1], power: b[2] } : null; t.heat = b?.[3] ?? 0; t.hot = b?.[4] === 1; }
  return tanks;
}
/** The roof gun of each Bear in `tanks` that points another way than its turret: [[id, angle], ...] (issue #433). */
const roofsOf = (tanks) => tanks.filter((t) => t.roofGun && r3(t.roofGun.turret) !== r3(t.turret)).map((t) => [t.id, r3(t.roofGun.turret)]);
/** `tanks` (decoded) with `roofTurret`, the angle of a Bear's roof gun, from `roofs`; without an entry (at rest, or remembered) that of its turret. */
function withRoofs(tanks, roofs) {
  for (const t of tanks) if (roofOf(t.kind)) t.roofTurret = roofs?.find((r) => r[0] === t.id)?.[1] ?? t.turret;
  return tanks;
}
/** The drones aboard each Kestrel in `tanks` (the tuples sent): [[id, aboard], ...] (issue #263: the rack's cells). */
const racksOf = (tanks) => tanks.filter((t) => hasDrones(t.kind)).map((t) => [t.id, t.aboard ?? 0]);
/** `tanks` (decoded) with their `aboard` from `racks`; a Kestrel without an entry (an enemy's, or a remembered one) shows a full rack. */
function withRacks(tanks, racks) {
  const m = new Map(racks ?? []);
  for (const t of tanks) if (hasDrones(t.kind)) t.aboard = m.get(t.id) ?? RULES.uav.drones;
  return tanks;
}
const decodeDrone = (a) => ({ id: a[0], side: a[1], x: a[2], y: a[3], z: a[4], heading: a[5], dive: a[6], ...(a[7] === 1 && { kind: 'bomber', hits: a[8], aim: a.length > 10 ? { x: a[9], z: a[10] } : null }), ...(a[7] === 0 && { aim: aimFrom(a[8], a[9], a[10]) }) });

/** The tuple of a live tank. */
function tankTuple(t) {
  return [t.id, t.side, t.kind, r2(t.x), r2(t.z), r3(t.heading), r3(t.turret), r2(t.hp), r3(t.mud), t.exit ? [r3(t.exit.t), r3(t.exit.clear), t.exit.door ?? 0, t.exit.hid ?? 0, t.exit.building ?? 0] : 0, t.deploy ?? 0, r3(t.unfold ?? 0), t.serial ?? 0, t.rank ?? 0, ...(isBomber(t.kind) ? [t.aboard ? 1 : 0] : hasTubes(t.kind) ? [tubesOf(t)] : [])];
}

/** The routes of the `side`'s own live tanks (none for side null). */
function routesOf(match, side) {
  const routes = {};
  if (side !== 0 && side !== 1) return routes;
  for (const t of match.tanks) {
    if (t.side !== side || t.hp <= 0) continue;
    const foe = t.target >= 0 ? match.tanks.find((k) => k.id === t.target) : null, pinned = t.target !== null && t.lost?.id === t.target; // pinned (combat.js pinChases): the enemy may be dead, which it must not show
    const busy = isAmbush(t.kind) && launcherBusy(match, t) && { busy: 1 }; // a Viper (issue #390) that reloads or flies its missile, no seconds: its route goes out again when that changes only
    if (foe && foe.hp > 0 ? !seesTank(match, side, foe) : pinned) { routes[t.id] = { dest: null, path: null, target: null, sight: null, ...busy }; continue; } // a chase of what left vision: no leak of where it is
    routes[t.id] = {
      dest: t.dest ? { x: r2(t.dest.x), z: r2(t.dest.z) } : null,
      path: t.path ? thin(t.path).map((p) => ({ x: r2(p.x), z: r2(p.z) })) : null,
      target: t.target ?? null,
      sight: t.sight ?? null,
      ...busy,
      ...(t.wantDeploy !== undefined && !isAntiAir(t.kind) && { reload: r2(t.reload), wait: waitOf(t) }), // a Scorpion (story 01; issue #231)
      ...(isAntiAir(t.kind) && { rockets: t.rockets ?? 0, rearm: r2(Math.max(0, t.rearm ?? 0)) }), // a Mantis (issue #246): rockets ready, seconds to the next
      ...(hasDrones(t.kind) && { drones: readyOf(match, t), aboard: t.aboard ?? 0, load: Math.max(0, Math.ceil((t.load ?? 0) - 1e-6)), empty: emptyOf(match, t) }), // a Kestrel (issues #263, #396): drones it can send now, in the rack, the loading in whole seconds (as the Condor's), places to buy for
      ...(isBomber(t.kind) && { load: Math.max(0, Math.ceil(t.load - 1e-6)), launch: t.launch && { x: r2(t.launch.x), z: r2(t.launch.z), bend: t.launch.bend && { x: r2(t.launch.bend.x), z: r2(t.launch.bend.z) } } }), // a Condor (issue #375): the loading in whole seconds, so the route goes out once a second, not with every snap
    };
  }
  return routes;
}

/** At most ROUTE_POINTS of a path, evenly picked, the first and the last kept. */
function thin(path) {
  if (path.length <= ROUTE_POINTS) return path;
  const out = [];
  for (let i = 0; i < ROUTE_POINTS; i++) out.push(path[Math.round((i * (path.length - 1)) / (ROUTE_POINTS - 1))]);
  return out;
}

function shellTuple(s) {
  return [s.id, r2(s.from.x), r2(s.from.y), r2(s.from.z), r2(s.to.x), r2(s.to.y), r2(s.to.z), r3(s.t0), r3(s.flight), r2(s.arc ?? 0), r2(s.splash ?? 0), s.lob ? 1 : 0, s.aa ? 1 : 0];
}

/** The shells in flight the `side` may see: either end in its vision, none of a hidden unit shooter (src/sim/vision.js shellVisibleTo, #167). */
function shellsFor(match, side) {
  if (side !== 0 && side !== 1) return match.shells;
  const byId = tanksById(match);
  return match.shells.filter((s) => shellVisibleTo(match, side, s, byId));
}

/** Track stamps number `from` to the end, flattened, rounded; the flags without STAMP_SIDE1 (drive.js: the fog memory's, not the page's). */
function stampsFrom(tracks, from) {
  const { count, data } = tracks;
  const start = Math.max(0, Math.min(count, Number.isInteger(from) ? from : 0));
  const out = new Array((count - start) * STAMP_FLOATS);
  for (let i = 0, o = start * STAMP_FLOATS; i < out.length; i++) out[i] = i % STAMP_FLOATS === 4 ? (data[o + i] | 0) & ~STAMP_SIDE1 : r3(data[o + i]);
  return { from: start, stride: STAMP_FLOATS, data: out };
}

/**
 * Which stamp log a full state for `side` holds now (its `stamps.log`): 's0' | 's1' the side's own (its fog memory's), 'all' the
 * match's (no side, no memory, or the match has a result). The two number their stamps differently.
 */
export function stampLog(match, side, memory = null) {
  return (side === 0 || side === 1) && memory && !match.result ? `s${side}` : 'all';
}

/**
 * What one connection has of the fields a snap sends only on a change (issue #114): pass the same object to that connection's
 * encodeFull and encodeSnap calls. A new one (nothing known) makes the next snap carry them all, so start again with one
 * whenever a message made with it was not sent.
 */
export function createKnown() {
  return { routes: new Map(), structures: null, scorch: null, build: null, score: null };
}

/** `routes` as sent to a connection that knows `known`: only the changed ones (null: none); `known` then holds them all. */
function changedRoutes(routes, known) {
  let out = null;
  for (const id of Object.keys(routes)) {
    const text = JSON.stringify(routes[id]);
    if (known.routes.get(id) === text) continue;
    known.routes.set(id, text);
    (out ??= {})[id] = routes[id];
  }
  if (known.routes.size > Object.keys(routes).length) for (const id of known.routes.keys()) if (!Object.hasOwn(routes, id)) known.routes.delete(id);
  return out;
}

/** Whether `value` differs from what `known` holds under `key`; `known` then holds it. */
function changed(known, key, value) {
  const text = JSON.stringify(value);
  if (known[key] === text) return false;
  known[key] = text;
  return true;
}

function clock(match) {
  return match.mode === 'duel' ? r3(Math.max(0, RULES.matchTime - match.time)) : null;
}

/** The statistics as sent (see the header), or null. */
function statsOf(match, side = null) {
  if (!Array.isArray(match.stats)) return null;
  const mid = !match.result && (side === 0 || side === 1);
  // Mid-match a player's own `destroyed` and `hits` would count kills and hits it cannot see (a Scorpion volley into the fog,
  // story 01; splash): they come with the result only (the end card is their only reader).
  return match.stats.map((s, i) => (mid && i !== side ? null : mid
    ? { lost: s.lost, shots: s.shots, bought: s.bought ?? 0 }
    : { destroyed: s.destroyed, lost: s.lost, shots: s.shots, hits: s.hits, bought: s.bought ?? 0 }));
}

/** A build record as sent: {queue, left, ready}, or null. */
const recordOf = (b) => (b ? { queue: [...b.queue], left: r2(b.left), ready: b.ready.length } : null);

/** The receiver's own build queues (the header's `build`): by each kind of building that makes units. */
const buildOf = (match, side) => (side !== 0 && side !== 1 ? null : Object.fromEntries(Object.keys(DOORS_OF).map((kind) => [kind, recordOf(finishedOf(match, side, kind)?.build)])));

/** [side 0, side 1] of `f(value)`, the enemy's null for a player (a spectator, side null, gets both). */
const ownOnly = (arr, side, f) => arr.map((v, i) => (side === 0 || side === 1) && i !== side ? null : f(v));

function moneyOf(match, side) {
  return ownOnly(match.money ?? [0, 0], side, r2);
}

function rateOf(match, side) {
  return ownOnly(match.rate ?? [0, 0], side, r3);
}

/** A building's power as sent to one who `owns` it (or may know all). */
const powerField = (s, owns) => (s.kind === 'plant' ? (owns ? s.feeds ?? 0 : s.feeds > 0 ? 1 : 0) : s.powered ? 1 : 0);

const structureTuple = (s, owns) => [s.id, s.side, s.kind, r2(s.x), r2(s.z), s.dir, r2(s.hp), r3(s.built), s.ruin ? 1 : 0, powerField(s, owns),
  ...(s.memory ? [s.turret !== undefined ? Math.round(s.turret * 1000) : null, 1] : s.turret !== undefined ? [Math.round(s.turret * 1000)] : [])];

/** The placed buildings `side` may know of (see the header), as tuples: with a fog memory the own live and the enemy's as remembered (story 14). */
function structuresFor(match, side, memory = null) {
  const out = [];
  for (const s of match.structures ?? []) {
    if ((side === 0 || side === 1) && !match.result && s.side !== side && (memory || !s.seen[side])) continue; // the end screen: all, as the sandbox's
    out.push(structureTuple(s, s.side === side || match.result || (side !== 0 && side !== 1)));
  }
  if (memory) for (const s of memory.structures) out.push(structureTuple(s, false));
  return out;
}

const felledTuple = (f) => [f.id, r3(f.t), r3(f.dx), r3(f.dz)];
const markTuple = (c) => [r3(c.x), r3(c.z), r3(c.r)]; // as their 'crater' / 'soot' events: the page's ledger matches the two by position
const decodeMark = (a) => ({ x: a[0], z: a[1], r: a[2] });
/** The scorch marks of the destroyed units (issues #294, #296), as tuples: the ones `mem` (the receiver's fog memory) knows, all of them without it (see the header). */
const scorchOf = (match, mem) => (mem ? mem.scorch : match.scorch ?? []).map(markTuple);

/** A structure tuple as an object {id, side, kind, x, z, dir, heading, hp, built, ruin, powered[, feeds][, turret]}. */
export function decodeStructure(a) {
  return { id: a[0], side: a[1], kind: a[2], x: a[3], z: a[4], dir: a[5], heading: a[5] * Math.PI / 2, hp: a[6], built: a[7], ruin: a[8] === 1,
    powered: isSource(a[2]) ? a[7] >= 1 && a[8] !== 1 : a[9] > 0, ...(a[2] === 'plant' && { feeds: a[9] ?? 0 }), ...(a[10] != null && { turret: a[10] / 1000 }), ...(a[11] === 1 && { memory: true }) };
}

/** Numbers rounded to 1/1000 all through an event (events are plain JSON data). */
function roundDeep(v) {
  if (typeof v === 'number') return Number.isInteger(v) || !Number.isFinite(v) ? v : r3(v);
  if (Array.isArray(v)) return v.map(roundDeep);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v)) out[k] = roundDeep(v[k]);
    return out;
  }
  return v;
}

/**
 * The whole match for the player of `side` (0 | 1; null for no routes). `state` is the
 * receiver's lobby state, sent along for convenience; `level` the match's level folder.
 * `from`: the first track stamp to send (the receiver holds the ones before, of the log stampLog names; 0: all).
 * `known` (createKnown): filled with what this full tells, for the connection's next snaps.
 */
export function encodeFull(match, side = null, state = null, level = null, memory = null, { from = 0, known = null } = {}) {
  const mem = (side === 0 || side === 1) && !match.result ? memory : null; // after the result all is live (the end screen)
  const routes = routesOf(match, side), build = buildOf(match, side), structures = structuresFor(match, side, mem), scorch = scorchOf(match, mem), score = scoreOf(match);
  if (known) { known.routes.clear(); changedRoutes(routes, known); changed(known, 'structures', structures); known.scorch = scorch.length; changed(known, 'build', build); changed(known, 'score', score); }
  return {
    type: 'full',
    side, state, level, mode: match.mode,
    t: r3(match.time), time: clock(match),
    ...seenTanks(match, side),
    ...(mem && { ghosts: mem.ghosts.map(tankTuple) }),
    routes,
    shells: shellsFor(match, eyesOf(match, side)).map(shellTuple),
    craters: (mem ? mem.craters : match.craters).map(markTuple),
    soot: (mem ? mem.soot : match.soot).map(markTuple),
    scorch,
    money: moneyOf(match, side),
    rate: rateOf(match, side),
    score,
    build,
    structures,
    felled: (mem ? mem.felled : match.felled ?? []).map(felledTuple),
    result: match.result ? { winner: match.result.winner ?? null, reason: match.result.reason } : null,
    stats: statsOf(match, side),
    stamps: { ...stampsFrom(mem ? mem.tracks : match.tracks, from), log: stampLog(match, side, mem) },
    ...((side === 0 || side === 1) && match.loadouts?.[side] && { loadout: [...match.loadouts[side]] }), // #271: the seat's own loadout, fixed at the start (none: every unit, as before)
    ...(match.looks && { looks: match.looks.map((l) => ({ sticker: l.sticker, camo: l.camo, ...(l.mark && { mark: true }) })) }), // #275: both sides' looks, to every seat and onlooker
  };
}

/**
 * A snapshot for the player of `side` (null: no routes): `events` since the last snap and the
 * track stamps from number `fromStamp` on (the first the client has not had). With `known` (createKnown, the
 * connection's): routes, structures and build queues only where they differ from it (it is updated); without: all of them.
 */
export function encodeSnap(match, events, fromStamp, side = null, memory = null, known = null) {
  const seat = (side === 0 || side === 1) && memory ? memory : null; // its stamp log numbers this connection's stamps, also in the snap that ends the match
  const mem = seat && !match.result ? seat : null, eyes = eyesOf(match, side);
  const told = (events ?? []).filter( // the other side's buys and what the fog hides are not sent
    (e) => (e.type !== 'queued' || side === null || e.side === side) && eventVisibleTo(match, isRadarNews(e) ? side : eyes, e) && !(side === null && isRadarNews(e))).map((e) => (e.type === 'ended' ? { ...roundDeep(e), stats: statsOf(match, side) } : roundDeep(maskEvent(match, eyes, e))));
  if (mem) for (const e of mem.fresh) told.push(roundDeep(e)); // craters, soot and felled pines made in the fog, seen now
  const all = routesOf(match, side), build = buildOf(match, side), structures = structuresFor(match, side, mem);
  const scorch = !known || known.scorch !== (mem ? mem.scorch : match.scorch ?? []).length ? scorchOf(match, mem) : null; // the whole list, when it grew
  if (known && scorch) known.scorch = scorch.length;
  const routesChanged = known ? changedRoutes(all, known) : null, score = scoreOf(match);
  return {
    type: 'snap',
    t: r3(match.time), time: clock(match),
    ...seenTanks(match, side),
    ...(mem && { ghosts: mem.ghosts.map(tankTuple) }),
    ...(known ? routesChanged && { routesChanged } : { routes: all }),
    shells: shellsFor(match, eyes).map(shellTuple),
    money: moneyOf(match, side),
    rate: rateOf(match, side),
    ...((!known || changed(known, 'score', score)) && { score }),
    ...((!known || changed(known, 'build', build)) && { build }),
    ...((!known || changed(known, 'structures', structures)) && { structures }),
    ...(scorch && { scorch }),
    events: told,
    stamps: stampsFrom(seat ? seat.tracks : match.tracks, fromStamp),
  };
}

/** The tanks the `side` sees as tuples, and (issue #263) the Kestrels' drones in the air it sees and the racks of its own Kestrels (an enemy's
 * rack count is never sent: the page shows it full), its waiting drone orders (#397), the Vultures and its own meter (#437): {tanks, beams?, roofs?, drones?, racks?, orders?, flights?, strike?}. */
function seenTanks(match, side) {
  const eyes = eyesOf(match, side);
  const seen = match.tanks.filter((t) => t.hp > 0 && seesTank(match, eyes, t)), racks = racksOf(side === 0 || side === 1 ? seen.filter((t) => t.side === side) : seen), drones = dronesFor(match, eyes);
  const flights = flightsFor(match, eyes), strike = side === 0 || side === 1 ? strikeFill(match, side) : 0; // #437
  const beams = beamsOf(seen), roofs = roofsOf(seen), orders = waitingOf(match, side).map((o) => [o.target ?? -1, r2(o.x), r2(o.z)]);
  return { tanks: seen.map(tankTuple), ...(beams.length && { beams }), ...(roofs.length && { roofs }), ...(drones.length && { drones }), ...(racks.length && { racks }), ...(orders.length && { orders }), ...(flights.length && { flights }), ...(strike !== 0 && { strike }) };
}

/** A tank tuple as an object {id, side, kind, x, z, heading, turret, hp, mud, exit, deploy, unfold, serial, rank}. */
export function decodeTank(a) {
  return { id: a[0], side: a[1], kind: a[2], x: a[3], z: a[4], heading: a[5], turret: a[6], hp: a[7], mud: a[8], exit: Array.isArray(a[9]) ? { t: a[9][0], clear: a[9][1], door: a[9][2] ?? 0, hid: a[9][3] ?? 0, building: a[9][4] || null } : null, deploy: a[10] ?? 0, unfold: a[11] ?? 0, serial: a[12] ?? 0, rank: a[13] ?? 0, ...(a.length > 14 && { aboard: a[14] }) };
}

function decodeShell(a) {
  return { id: a[0], from: { x: a[1], y: a[2], z: a[3] }, to: { x: a[4], y: a[5], z: a[6] }, t0: a[7], flight: a[8], arc: a[9] ?? 0, splash: a[10] ?? 0, lob: a[11] === 1, aa: a[12] === 1 };
}

const NO_ORDERS = [];
/** The own drone orders that wait (#397): [{target, x, z}]. */
const decodeOrders = (list) => (list?.length ? list.map((a) => aimFrom(a[0], a[1], a[2])) : NO_ORDERS);

/** Remembered enemy units (story 14): tank objects marked `memory`. */
const decodeGhosts = (list) => (list ?? []).map((a) => ({ ...decodeTank(a), memory: true }));

/** A received snap with its tanks and shells as objects (ghosts always a list; structures and scorch only when sent). */
export function decodeSnap(msg) {
  return { ...msg, tanks: withRoofs(withBeams(withRacks(msg.tanks.map(decodeTank), msg.racks), msg.beams), msg.roofs), drones: (msg.drones ?? []).map(decodeDrone), orders: decodeOrders(msg.orders), flights: decodeFlights(msg.flights), strike: msg.strike ?? 0, ghosts: withRacks(decodeGhosts(msg.ghosts), null), shells: msg.shells.map(decodeShell), ...(msg.structures && { structures: msg.structures.map(decodeStructure) }), ...(msg.scorch && { scorch: msg.scorch.map(decodeMark) }) };
}

/** A received full state with its tanks, shells, craters and marks as objects. */
export function decodeFull(msg) {
  return {
    ...msg,
    tanks: withRoofs(withBeams(withRacks(msg.tanks.map(decodeTank), msg.racks), msg.beams), msg.roofs),
    drones: (msg.drones ?? []).map(decodeDrone),
    orders: decodeOrders(msg.orders),
    flights: decodeFlights(msg.flights), strike: msg.strike ?? 0,
    shells: msg.shells.map(decodeShell),
    ghosts: withRacks(decodeGhosts(msg.ghosts), null),
    structures: (msg.structures ?? []).map(decodeStructure),
    craters: msg.craters.map(decodeMark),
    soot: msg.soot.map(decodeMark),
    scorch: (msg.scorch ?? []).map(decodeMark),
    felled: (msg.felled ?? []).map((a) => ({ id: a[0], t: a[1], dx: a[2], dz: a[3] })),
  };
}
