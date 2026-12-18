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
//   {type: 'playBot', level?}      Play the computer: Play, and a closed match against the bot at
//                                  once (the player's choice [Play the computer]; no takeover, see
//                                  server/lobby.js and the README)
//   {type: 'move', ids, x, z}      the sender's tanks `ids` drive to (x, z)
//   {type: 'attack', ids, target}  the sender's tanks `ids` attack the enemy tank `target`
//   {type: 'buy', kind}            the sender's side buys a tank, `kind` 'light' | 'heavy' | 'salvage'
//                                  (src/sim/match.js orderBuy: it queues the unit, src/sim/build.js)
//   {type: 'salvage', ids, wreck}  the sender's salvage tanks `ids` fetch the wreck `wreck` (a positive
//                                  id; src/sim/salvage.js orderSalvage)
//   {type: 'auto', ids, on}        the sender's salvage tanks `ids` go automatic (`on` true) or not (false)
//   {type: 'repair', ids}          the sender's damaged tanks `ids` go for repair (src/sim/repair.js)
//   {type: 'place', kind, x, z, dir, ids?}  the sender's side orders a building of `kind` (a structures.js STRUCTURES kind)
//                                  at (x, z), its front `dir` quarter turns (0..3) from +x (src/sim/jobs.js orderBuild; snapped
//                                  to the 2 m squares) from one of its Mules: of `ids` when sent, else any. The HQ is ordered the same way.
//                                  Buildings are never repaired: there is no message for it
//   {type: 'continue', id, ids?}   one of the sender's Mules (of `ids`, else any) goes on with its unfinished building `id` (jobs.js orderContinue)
//   {type: 'join', a, b, ids?}     one of the sender's Mules lays a cable between its buildings `a` and `b` (issue #234, jobs.js orderJoin)
//   {type: 'mend', piece, ids?}    one of the sender's Mules mends its cut piece of cable `piece` (jobs.js orderMend). An 'attack' may name an enemy piece
//   {type: 'upgrade'}              the sender's side upgrades its Workshop: to level 2, or at level 2 the Rocket rack to level 3 (story 01)
//                                  (src/sim/structures.js orderUpgrade; no fields: a side has one Workshop). Refused 'invalid' | 'max' |
//                                  'money': {type: 'refused', reason, upgrade: 'workshop'}
//   {type: 'deploy', ids, on}      the sender's Scorpions or Mantises `ids` unfold (`on` true) or fold (false) (deploy.js orderDeploy)
//   {type: 'upgradeMule', ids}     the sender's Mules `ids` go to a repair bay to be upgraded (issue #242, repair.js orderUpgradeMule)
//   {type: 'drone', target?, x?, z?, ids?}  issue #263: a Kestrel's drone strikes the enemy `target`, or (no target) watches the point (x, z);
//                                  `ids` the sender's Kestrels that may send it (absent: any; uav.js orderDrone)
//   {type: 'blackout', id, x, z}   the sender's Bat `id` charges a blackout at (x, z) (issue #264, jammer.js orderBlackout); refused:
//                                  {type: 'refused', reason ('invalid' | 'reach' | 'recharge' | 'busy' | 'ended'), blackout: id, x, z}
//   {type: 'rematch', level?}      on the end screen; a new match starts when both players ask.
//                                  The first to ask names the next match's level (absent or
//                                  unknown: the same level again); the other's is ignored
//   {type: 'profile', profile}     the player changed its name or avatar (issue #109; invalid: the message is ignored)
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
//   {type: 'full', side, state, level, match, mode, t, time, tanks, routes, wrecks, shells, craters,
//    money, rate, structures, felled, result, stats, stamps, loadout?, looks?}
//       `loadout` (#271, journey battles only): the seat's own loadout, the unit kinds it may buy (the Mule always); absent: every unit.
//       `looks` (#275, journey battles only): [{sticker, camo, mark?}, {sticker, camo, mark?}] by side (mark: the clash rule changed that camo), the same for both seats and onlookers, after
//       the server's clash rule (src/journey/data/looks.js battleLooks); absent: the sides' own colours and emblems, as before.
//       An optional field an older page ignores: no new protocol version.
//       The whole match, for a player: when the match starts, after a reconnect, on a rematch, and
//       in place of a snap after the connection was backed up. `match` names the match (a random id
//       per match, server/lobby.js). Its `stamps` hold every track stamp so far (from 0), or (issue #114)
//       only those from `stamps.from` on, for a page that still holds the ones before (its hello's
//       `resume`, or the stamps this connection was sent before it backed up): the page then keeps
//       its log and adds them. Everything else is always whole. `level` as in the welcome.
//   {type: 'snap', t, tanks, routesChanged?, shells, money, rate, structures?, cables?, build?, time, events, stamps}
//       Every second step (about 15 a second) while the match runs: what moved, the events of
//       the steps since the last snap, and only the track stamps the client has not had yet.
//       Since protocol 5 (issue #114) routes, `structures`, `cables` (protocol 12) and `build` are sent only when
//       they changed for that connection since its last full or snap: `routesChanged` holds the routes
//       (as in `routes`) of only the tanks whose route changed (the page keeps the others, and drops a
//       tank's when it is no longer among the snap's `tanks`), the others are whole when present
//       and unchanged when absent. A snap with `routes` (every own route, as a full's; encodeSnap
//       without `known`) is still read: it replaces them all.
//   {type: 'refused', reason, x, z}
//       A move order nobody could carry out ('blocked' or 'unreachable') at the ordered point.
//       A salvage order refused 'blocked' or 'unreachable' is answered the same way at the wreck.
//       Orders for tanks that are not the sender's live tanks are ignored without an answer.
//   {type: 'refused', reason, buy}
//       A buy the match refused: `buy` the kind, `reason` 'money' | 'locked' | 'cap' | 'queue' (orderBuy;
//       no x or z: there is no point to mark). 'locked': no finished building that makes the kind (the HQ, or a Workshop of its level).
//       'loadout' (#271): the kind is not in the seat's loadout (full `loadout`).
//   {type: 'refused', reason, upgrade}
//       An upgrade the match refused (orderUpgrade): `upgrade` 'workshop', `reason` 'invalid' | 'max' | 'money' (no point either).
//   {type: 'refused', reason, drone: true, x?, z?}
//       A drone order refused (uav.js orderDrone, issue #263): 'invalid' | 'drones' (none ready) | 'range'; x and z for a watch order.
//   {type: 'refused', reason, repair: true} | {type: 'refused', reason, upgradeMule: true}
//       A repair order refused 'bay' (the side has no repair bay), or a Mule upgrade refused (orderUpgradeMule's reason), issue #242.
//   {type: 'refused', reason, place, x, z, dir}
//       A building order the match refused (orderBuild): `place` the kind, `reason` one of orderBuild's or canPlace's
//       (src/sim/jobs.js, structures.js), x, z and dir as ordered, so the page shows it at the spot.
//   {type: 'refused', reason, join: [a, b]} | {type: 'refused', reason, mend: piece}
//       A cable order the match refused (orderJoin, orderMend), the ids as ordered.
//
// The fields:
//   t        match time in seconds (match.time), for interpolating between snaps
//   time     seconds left on the duel clock (RULES.matchTime - t, at least 0); null in a sandbox
//   tanks    one tuple per live tank the receiver sees (its own, and the enemy's inside its vision: fog of war,
//            src/sim/vision.js; side null sees all): [id, side, kind, x, z, heading, turret, hp, mud, tow, auto, exit, repair]
//            (kind 'light' | 'heavy' | 'salvage', angles in radians as atan2(dz, dx), mud 0-1,
//            tow null or [wreck id, wreck side, wreck kind, x, z, heading, lift, turret] (the wreck's pose, it trails the tank; lift 0..1 while the crane hoists it from where it lay) for a salvage tank with a load,
//            auto 0 | 1: automatic mode, exit 0 or [t, clear, door, hid, building]: a unit passing a door of its base (bay: driving out;
//            salvage door: in and out), seconds since the door began to open, when it starts to close, the door's index
//            (src/sim/doors.js) and hid (bit 1 tank, bit 2 its load: wholly inside, not drawn) (src/sim/build.js; the door state comes from it),
//            building 0 for the HQ's doors, else the id of the Workshop whose door it passes (story 06),
//            repair 0 or [phase, k, building, share, upgrade]: on a trip to a repair bay (src/sim/repair.js), phase 0 going / waiting
//            (k its place in the queue, 0 the next), 1 rolling in, 2 rolling off, 3 on the bay (mending: hp is the progress), 4 driving to a
//            spot to stop; building the bay's id, share 0..1 of a running Mule upgrade, upgrade 1 for a Mule sent to be upgraded (issue #242),
//            then (story 01, appended) deploy 0 packed | 1 unfolding | 2 unfolded | 3 folding and unfold 0..1 (the Scorpion's legs
//            and pod, src/sim/artillery.js; 0 and 0 for every other kind), then (Task 9, appended) serial: the unit number on its
//            plates (tank.serial: the shown tactical number 10..99 since #111, offset per match by unitNumber in
//            src/sim/unit_numbers.js, wrapping after 90 units of a side; 0 none), then (issue #169, appended) rank 0..3 (src/sim/rank.js: own units
//            and seen enemy units only, as every field here; a fog-memory ghost carries 0), then (issue #242, appended) upgraded 1 for an
//            upgraded Mule (it may build turrets), else 0
//   routes   {[id]: {dest: {x, z} | null, path: [{x, z}] | null, target: id | null, sight: bool | null[, jobs]}}; `jobs` (issue #236, a Mule's, in
//            the order it works them) [{type: 'build' | 'continue' | 'cable' | 'mend', state: 'wait' | 'go' | 'lay' | 'work', wait: null | 'money' |
//            'needs' | 'power' | 'blocked', structure: id | null, kind}], absent without a job
//            for each of the receiving player's own live tanks (none for the enemy's): the
//            route ahead, thinned to at most ROUTE_POINTS points, the destination, the attack
//            target and whether the tank sees it (combat.js; the ring is dashed while false); a Scorpion's also
//            `reload` (seconds left, 1/100) and `wait` (why a deployed one holds its fire: 'none' nothing in range, 'fast' only
//            fast drivers in range, else null; issue #231): own only, never the enemy's (it would tell what it sees); a Mantis's
//            `rockets` (ready) and `rearm` (seconds to the next, 1/100; issue #246)
//   drones   (issue #263, full and snap; absent when none) [id, side, x, y, z, heading, dive] per Kestrel drone in the air the receiver sees:
//            its own, the enemy's only while it sees the point under it (only where it is now: never the launch place); dive 1 while it dives
//   racks    (issue #263, full and snap; absent when none) [id, aboard] per Kestrel in `tanks`: the drones in its rack (a ghost shows a full one).
//            A Kestrel's route also carries `drones` (how many it can send now), `make` (seconds to the next, 1/100) and `aboard`: own only
//   wrecks   [id, side, kind, x, z, heading, turret] per destroyed tank (not the ones in tow: they ride in their tank's tuple)
//   blackouts (issue #264, jammer.js) [id, side, x, z, r, state, start, pulse, end, hx, hz, bat] per blackout charging (state 0) or dark (1), in full
//            and snap (a snap only when it changed for that connection): the circle, the match times of the order, the pulse and the end, the shimmer
//            point near the Bat (hx, hz), and `bat` its id, 0 for a receiver that neither owns nor sees it. Public: both sides see the ring, also in fog
//   shells   [id, fromX, fromY, fromZ, toX, toY, toZ, t0, flight, arc, splash, lob, aa] (lob: 1 for a Beetle shell lobbed over cover, else 0; aa: 1 for
//            a Mantis interceptor, issue #246; a shell it destroys leaves the list early, with an 'intercept' event) per shell in flight: it
//            leaves `from` at match time t0 and lands at `to` after `flight` seconds
//   soot     [x, z, r] per permanent explosion mark (src/sim/hq.js addSoot), rounded to 1/1000; the
//            'soot' event passes through roundDeep
//   craters  [x, z, r] per crater, rounded to 1/1000 like the 'crater' events, so the page can
//            tell a crater it got as an event from the same one in a later full state
//   money    [side 0, side 1] each side's money (src/sim/money.js), a whole number (x1000 since protocol 2, issue #32: a JSON number, no
//            field width); the enemy's is null for a player (a spectator gets both)
//   rate     [side 0, side 1] the money each side earns a second (the enemy's null for a player, as money)
//   build    the receiver's own build queues by the building that makes them, {hq, workshop, tankWorks}: each {queue: [kind, ...] (first is
//            being built), left: seconds left of the first, ready: units finished and waiting to drive out} (src/sim/build.js), null without
//            that building finished; `build` itself is null without a side. The enemy's are not sent
//   planned  [[kind, x, z, dir, from], ...] the receiver's own ordered, not yet begun buildings (jobs.js orderedOf; `from` the id of the building its cable starts at, null: not set off, or none); the other side's never; seats only (protocol 13)
//   structures  [id, side, kind, x, z, dir, hp, built, ruin, level, upgrade, power[, turret: head angle in 1/1000 rad, turret kinds only]] per building (the HQs too) the receiver
//            may know of (src/sim/structures.js): its own, and the enemy's as last seen (fog memory, below; without one:
//            once seen, then live), in full and snap; positions to the centimetre, hp to 1/100, built and
//            upgrade to 1/1000, ruin 0 | 1; power (issue #234) 1 with power, 0 without (src/sim/power.js), a Plant's how many buildings it
//            feeds (the enemy's: 1 for any). Their 'placed', 'finished', 'upgrading' and 'upgraded' events follow the same rule (vision.js)
//   cables   (issue #234) [cable id, side, a, b, first piece id, states, x, z, x, z, ...] per run of pieces (power.js runsOf) the receiver may know of: all that
//            lies of its own cables, and the enemy's pieces as last seen (fog memory; none that was never seen; without a memory those ever seen). `a` and
//            `b` the buildings it joins (b null while it is being laid; both null for the enemy's), `states` one digit per piece: 0 cut, 1 no current, 2
//            current; x and z the corners of its way in tenths of a metre. In full, and in a snap when anything in it changed
//   felled   [id, t, dx, dz] per pine felled by a tank, a chain or a shell (issue #33, src/sim/trees.js match.felled): the prop's
//            id, the match time it began (or begins: a chain's next pine) to fall, t to 1/1000, and the unit direction it falls in,
//            to 1/1000. Full state only; a snap brings new ones as {type: 'felled', id, t, dx, dz, x, z} events. Like craters,
//            only where the receiver sees (vision.js eventVisibleTo): a pine felled in the fog would give a Bison or its
//            shell away. For a player the list is its fog memory's (below): the pines it saw fall or has seen down since;
//            one felled in the fog stands on its page until its spot is seen, then arrives as a 'felled' event with its
//            real start time (drawn down at once). A spectator, and everyone after the result, gets all of them. A page
//            from before the field reads none; an older server sends none (decodeFull: an empty list)
//   result   null | {winner: 0 | 1 | null, reason}
//   stats    [side 0, side 1] (a player's enemy entry is null until the match has a result, its own lacks destroyed and hits until then: story 01, no count of kills in the fog), each {destroyed, lost, shots, hits, bought, salvaged} (src/sim/stats.js): in every full state, and on the 'ended'
//            event of the snap that ends the match, so both players and a page reconnecting
//            at the end read the same numbers. Null from a match without them (an older
//            server: the page then shows no table)
//   events   the match's events (match.js, combat.js) as they are, numbers rounded
//   stamps   {from, stride, data}: track stamps number `from` onwards, `stride` numbers each
//            (STAMP_FLOATS of src/sim/drive.js, so a stamp that grows a field needs no change
//            here), flattened into `data`; in a full also `log`, which log they number: 's0' | 's1' a side's own (fog
//            memory, below), 'all' the match's (a spectator's, and everyone's once the match has a result)
// Positions are rounded to the centimetre and angles and other fractions to 1/1000 to keep
// the text short (a full state can carry tens of thousands of stamps).
// Fog memory (story 14, src/sim/fog_memory.js; the server keeps one per side and passes it as `memory`): for a
// player, `structures` are the own live and the enemy's as last seen (a remembered tuple: index 12 the turret
// or null, index 13 = 1), `wrecks`, `craters` and `soot` are as last seen, `stamps` come
// from the side's own track log (stamps made in the fog are appended once seen), `ghosts` (full and snap) are
// tank tuples of the remembered enemy units, a snap carries `wrecks` only when the side's known wrecks changed,
// and 'crater' / 'soot' / 'felled' events made in the fog arrive once seen. Without a memory (a spectator) all is live.
// decodeSnap and decodeFull turn the tuples back into objects for the page.

import { STAMP_FLOATS, STAMP_SIDE1 } from '../sim/drive.js';
import { RULES } from '../sim/rules.js';
import { hasDrones, isAntiAir, isJammer, isKind } from '../sim/kinds.js';
import { readyOf } from '../sim/uav.js';
import { waitOf } from '../sim/artillery.js';
import { DOORS_OF } from '../sim/doors.js';
import { isLevel } from './levels.js';
import { cleanProfile } from './profile.js';
import { STRUCTURES, finishedOf, footprint } from '../sim/structures.js';
import { PIECE, isPieceId, isSource, partOf, pieceShape, runsOf, wayLength } from '../sim/power.js';
import { orderedOf } from '../sim/jobs.js';
import { eventVisibleTo, maskEvent, seesTank, shellVisibleTo, tanksById, visibleTo } from '../sim/vision.js';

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
 * 24 (#264, after the Kestrel's 23): the Bat, a new kind `jammer` (track code 14; an old page has no KINDS or RULES row for it), the 'blackout'
 * order and its refusal, the `blackouts` field, a Bat's route `recharge` and `charging`, and the blackout events. Its masts ride on deploy and unfold.
 */
export const PROTOCOL_VERSION = 24;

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
    case 'play':
    case 'playBot':
    case 'rematch':
      return isLevel(m.level) ? { type: m.type, level: m.level } : { type: m.type }; // an unknown level: the default (rematch: the same)
    case 'leave':
      return { type: 'leave' };
    case 'move':
      return validIds(m.ids) && coord(m.x) && coord(m.z) ? { type: 'move', ids: [...m.ids], x: m.x, z: m.z } : null;
    case 'attack':
      return validIds(m.ids) && Number.isSafeInteger(m.target) ? { type: 'attack', ids: [...m.ids], target: m.target } : null;
    case 'buy':
      return isKind(m.kind) ? { type: 'buy', kind: m.kind } : null;
    case 'salvage':
      return validIds(m.ids) && Number.isSafeInteger(m.wreck) && m.wreck > 0 ? { type: 'salvage', ids: [...m.ids], wreck: m.wreck } : null;
    case 'auto':
      return validIds(m.ids) && (m.on === true || m.on === false) ? { type: 'auto', ids: [...m.ids], on: m.on } : null;
    case 'repair':
      return validIds(m.ids) ? { type: 'repair', ids: [...m.ids] } : null;
    case 'place':
      return typeof m.kind === 'string' && Object.hasOwn(STRUCTURES, m.kind) && coord(m.x) && coord(m.z) && Number.isInteger(m.dir) && m.dir >= 0 && m.dir < 4 && (m.ids === undefined || validIds(m.ids)) ? { type: 'place', kind: m.kind, x: m.x, z: m.z, dir: m.dir, ...(m.ids && { ids: [...m.ids] }) } : null;
    case 'continue':
      return Number.isSafeInteger(m.id) && (m.ids === undefined || validIds(m.ids)) ? { type: 'continue', id: m.id, ...(m.ids && { ids: [...m.ids] }) } : null;
    case 'join':
      return Number.isSafeInteger(m.a) && Number.isSafeInteger(m.b) && (m.ids === undefined || validIds(m.ids)) ? { type: 'join', a: m.a, b: m.b, ...(m.ids && { ids: [...m.ids] }) } : null;
    case 'mend':
      return isPieceId(m.piece) && Number.isSafeInteger(m.piece) && (m.ids === undefined || validIds(m.ids)) ? { type: 'mend', piece: m.piece, ...(m.ids && { ids: [...m.ids] }) } : null;
    case 'upgrade':
      return { type: 'upgrade' };
    case 'deploy':
      return validIds(m.ids) && (m.on === true || m.on === false) ? { type: 'deploy', ids: [...m.ids], on: m.on } : null;
    case 'upgradeMule':
      return validIds(m.ids) ? { type: 'upgradeMule', ids: [...m.ids] } : null;
    case 'drone': // issue #263: a strike on `target`, else a watch at (x, z); `ids` the Kestrels that may send it (absent: any)
      if (m.ids !== undefined && !validIds(m.ids)) return null;
      if (m.target !== undefined && m.target !== null) return Number.isSafeInteger(m.target) ? { type: 'drone', target: m.target, ...(m.ids && { ids: [...m.ids] }) } : null;
      return coord(m.x) && coord(m.z) ? { type: 'drone', x: m.x, z: m.z, ...(m.ids && { ids: [...m.ids] }) } : null;
    case 'blackout':
      return Number.isSafeInteger(m.id) && coord(m.x) && coord(m.z) ? { type: 'blackout', id: m.id, x: m.x, z: m.z } : null;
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

/**
 * The Kestrels' drones in the air the `side` may see (issue #263, uav.js): its own, and the enemy's while it sees the point under them, as
 * [id, side, x, y, z, heading, dive 0 | 1]; only where it is now, so the launch place of one first seen far out is never sent.
 */
function dronesFor(match, side) {
  const out = [];
  for (const d of match.drones ?? []) if (side !== 0 && side !== 1 || d.side === side || visibleTo(match, side, d.x, d.z)) out.push([d.id, d.side, r2(d.x), r2(d.y), r2(d.z), r3(d.heading), d.phase === 'dive' ? 1 : 0]);
  return out;
}
/** The drones aboard each Kestrel in `tanks` (the tuples sent): [[id, aboard], ...] (issue #263: the rack's cells). */
const racksOf = (tanks) => tanks.filter((t) => hasDrones(t.kind)).map((t) => [t.id, t.aboard ?? 0]);
/** `tanks` (decoded) with their `aboard` from `racks`; a Kestrel without an entry (an enemy's, or a remembered one) shows a full rack. */
function withRacks(tanks, racks) {
  const m = new Map(racks ?? []);
  for (const t of tanks) if (hasDrones(t.kind)) t.aboard = m.get(t.id) ?? RULES.uav.drones;
  return tanks;
}
const decodeDrone = (a) => ({ id: a[0], side: a[1], x: a[2], y: a[3], z: a[4], heading: a[5], dive: a[6] === 1 });

/** The tuple of a live tank. */
const PHASES = ['go', 'in', 'out', 'fix', 'park']; // issue #242: 'fix' and 'park' appended, the old indices keep their meaning

function tankTuple(t) {
  return [t.id, t.side, t.kind, r2(t.x), r2(t.z), r3(t.heading), r3(t.turret), r2(t.hp), r3(t.mud), t.tow ? [t.tow.id, t.tow.side, t.tow.kind, r2(t.tow.x), r2(t.tow.z), r3(t.tow.heading), r3(t.tow.lift ?? 1), r3(t.tow.turret ?? t.tow.heading)] : null, t.auto ? 1 : 0, t.exit ? [r3(t.exit.t), r3(t.exit.clear), t.exit.door ?? 0, t.exit.hid ?? 0, t.exit.building ?? 0] : 0, t.repair ? [PHASES.indexOf(t.repair.phase), t.repair.k, t.repair.building ?? 0, r3(t.repair.share ?? 0), t.repair.upgrade ? 1 : 0] : 0, t.deploy ?? 0, r3(t.unfold ?? 0), t.serial ?? 0, t.rank ?? 0, t.upgraded ? 1 : 0];
}

/** What the page needs of a Mule's job (jobs.js): {type, state, wait, structure, kind}; the way, the cable and the money stay on the server. */
const jobTuple = (j) => ({ type: j.type, state: j.state, wait: j.wait ?? null, structure: j.structure ?? null, kind: j.kind ?? null });

/** The routes of the `side`'s own live tanks (none for side null). */
function routesOf(match, side) {
  const routes = {};
  if (side !== 0 && side !== 1) return routes;
  for (const t of match.tanks) {
    if (t.side !== side || t.hp <= 0) continue;
    const foe = t.target >= 0 ? match.tanks.find((k) => k.id === t.target) : null;
    if (foe && foe.hp > 0 && !seesTank(match, side, foe)) { routes[t.id] = { dest: null, path: null, target: null, sight: null }; continue; } // a chase of what left vision: no leak of where it is
    routes[t.id] = {
      dest: t.dest ? { x: r2(t.dest.x), z: r2(t.dest.z) } : null,
      path: t.path ? thin(t.path).map((p) => ({ x: r2(p.x), z: r2(p.z) })) : null,
      target: t.target ?? null,
      sight: t.sight ?? null,
      ...(t.wantDeploy !== undefined && !isAntiAir(t.kind) && { reload: r2(t.reload), wait: waitOf(t) }), // a Scorpion (story 01; issue #231)
      ...(isAntiAir(t.kind) && { rockets: t.rockets ?? 0, rearm: r2(Math.max(0, t.rearm ?? 0)) }),
      ...(isJammer(t.kind) && { recharge: r2(t.recharge ?? 0), charging: t.charging ? 1 : 0 }), // a Bat (issue #264): seconds to recharge, charging now // a Mantis (issue #246): rockets ready, seconds to the next
      ...(hasDrones(t.kind) && { drones: readyOf(match, t), make: r2(Math.max(0, t.make ?? 0)), aboard: t.aboard ?? 0 }), // a Kestrel (issue #263): drones it can send now, seconds to the next, in the rack
      ...(t.jobs?.length && { jobs: t.jobs.map(jobTuple) }), // a Mule's jobs (issue #236): the Mule button, "paused", the hints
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

/** The blackouts for `side` (see the header): every ring is public; the Bat's id only for its side, or one that sees it now. */
function blackoutsFor(match, side) {
  return (match.blackouts ?? []).map((b) => {
    const t = match.tanks.find((k) => k.id === b.bat), told = side === null || side === b.side || (t && t.hp > 0 && seesTank(match, side, t));
    return [b.id, b.side, r2(b.x), r2(b.z), r2(b.r), b.state === 'dark' ? 1 : 0, r3(b.start), r3(b.pulse), r3(b.end), r2(b.hx), r2(b.hz), told ? b.bat : 0];
  });
}
const decodeBlackout = (a) => ({ id: a[0], side: a[1], x: a[2], z: a[3], r: a[4], state: a[5] === 1 ? 'dark' : 'charge', start: a[6], pulse: a[7], end: a[8], hx: a[9], hz: a[10], bat: a[11] || null });
/** The rings `side` is told of (null: all, as they are), as a page decodes them: the sandbox draws through this, so it shows what online shows (issue #264). */
export const blackoutsShown = (match, side) => blackoutsFor(match, side).map(decodeBlackout);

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
  return { routes: new Map(), structures: null, cables: null, build: null, planned: null, blackouts: null };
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
    ? { lost: s.lost, shots: s.shots, bought: s.bought ?? 0, salvaged: s.salvaged ?? 0 }
    : { destroyed: s.destroyed, lost: s.lost, shots: s.shots, hits: s.hits, bought: s.bought ?? 0, salvaged: s.salvaged ?? 0 }));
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

const structureTuple = (s, owns) => [s.id, s.side, s.kind, r2(s.x), r2(s.z), s.dir, r2(s.hp), r3(s.built), s.ruin ? 1 : 0, s.level, s.upgrade > 0 ? Math.max(0.001, r3(s.upgrade)) : 0, powerField(s, owns),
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

const cableTuple = (r) => [r.id, r.side, r.a, r.b, r.pieces[0].id, r.pieces.map((p) => (p.hp <= 0 ? 0 : p.live ? 2 : 1)).join(''), ...r.points.flatMap((p) => [Math.round(p.x * 10), Math.round(p.z * 10)])];

/** The cables `side` may know of (see the header), as tuples. */
function cablesFor(match, side, memory = null) {
  const all = match.result || (side !== 0 && side !== 1), out = [];
  for (const c of match.cables ?? []) {
    if (all || c.side === side) out.push(...runsOf(c));
    else if (!memory) out.push(...runsOf({ ...c, a: null, b: null }, c.pieces.filter((p) => p.seen[side])));
  }
  if (memory) out.push(...memory.cables);
  return out.map(cableTuple);
}

/**
 * A cable tuple as an object like a cable of the match: {id, side, a, b, points, pieces: [{id, cable, side, kind, k, x0, z0, x1, z1, via, x, z, length, hp,
 * live}]}, `k` counted from the run's first piece, `hp` full or 0. The pieces' ends are within a decimetre of the match's where a run begins inside a cable.
 */
export function decodeCable(a) {
  const states = a[5], points = [];
  for (let i = 6; i < a.length; i += 2) points.push({ x: a[i] / 10, z: a[i + 1] / 10 });
  const way = wayLength(points), length = Math.min(way, states.length * PIECE); // rounded ends can make it a hair longer than its pieces
  return {
    id: a[0], side: a[1], a: a[2], b: a[3], points: length < way ? partOf(points, 0, length) : points,
    pieces: [...states].map((s, k) => ({ id: a[4] + k, cable: a[0], side: a[1], kind: 'cable', k, ...pieceShape(points, length, k), hp: s === '0' ? 0 : RULES.power.pieceHp, live: s === '2' })),
  };
}

/** The buildings `side` has ordered and not begun (jobs.js orderedOf) as [kind, x, z, dir, from]; the other side's are never told. Seats only. */
function plannedFor(match, side) {
  if (side !== 0 && side !== 1) return [];
  return orderedOf(match, side).map((j) => [j.kind, r2(j.x), r2(j.z), j.dir, j.from]);
}

/** The tuples of `planned` as the buildings spareFor, cablePreview and canPlace want: {kind, from, ...footprint}. */
export const decodePlanned = (level, list) => list.map(([kind, x, z, dir, from = null]) => ({ kind, from, ...footprint(level, kind, x, z, dir) }));

const felledTuple = (f) => [f.id, r3(f.t), r3(f.dx), r3(f.dz)];
const wreckTuple = (w) => [w.id, w.side, w.kind, r2(w.x), r2(w.z), r3(w.heading), r3(w.turret)];
const markTuple = (c) => [r3(c.x), r3(c.z), r3(c.r)]; // as their 'crater' / 'soot' events: the page's ledger matches the two by position

/** A structure tuple as an object {id, side, kind, x, z, dir, heading, hp, built, ruin, level, upgrade, powered[, feeds][, turret]}. */
export function decodeStructure(a) {
  return { id: a[0], side: a[1], kind: a[2], x: a[3], z: a[4], dir: a[5], heading: a[5] * Math.PI / 2, hp: a[6], built: a[7], ruin: a[8] === 1, level: a[9] ?? 1, upgrade: a[10] ?? 0,
    powered: isSource(a[2]) ? a[7] >= 1 && a[8] !== 1 : a[11] > 0, ...(a[2] === 'plant' && { feeds: a[11] ?? 0 }), ...(a[12] != null && { turret: a[12] / 1000 }), ...(a[13] === 1 && { memory: true }) };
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
  const routes = routesOf(match, side), build = buildOf(match, side), structures = structuresFor(match, side, mem), cables = cablesFor(match, side, mem), planned = plannedFor(match, side);
  const blackouts = blackoutsFor(match, side);
  if (known) { known.routes.clear(); changedRoutes(routes, known); changed(known, 'blackouts', blackouts); changed(known, 'structures', structures); changed(known, 'cables', cables); changed(known, 'build', build); changed(known, 'planned', planned); }
  return {
    type: 'full',
    side, state, level, mode: match.mode,
    t: r3(match.time), time: clock(match),
    ...seenTanks(match, side),
    ...(mem && { ghosts: mem.ghosts.map(tankTuple) }),
    routes,
    wrecks: (mem ? mem.wrecks : match.wrecks).map(wreckTuple),
    shells: shellsFor(match, side).map(shellTuple),
    blackouts: blackouts,
    craters: (mem ? mem.craters : match.craters).map(markTuple),
    soot: (mem ? mem.soot : match.soot).map(markTuple),
    money: moneyOf(match, side),
    rate: rateOf(match, side),
    build,
    structures,
    cables,
    planned,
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
  const mem = seat && !match.result ? seat : null;
  const wrecks = seat && match.result ? match.wrecks : mem?.wrecksChanged ? mem.wrecks : null; // the result: all live
  const told = (events ?? []).filter( // the other side's buys and what the fog hides are not sent
    (e) => (e.type !== 'queued' || side === null || e.side === side) && eventVisibleTo(match, side, e)).map((e) => (e.type === 'ended' ? { ...roundDeep(e), stats: statsOf(match, side) } : roundDeep(maskEvent(match, side, e))));
  if (mem) for (const e of mem.fresh) told.push(roundDeep(e)); // craters, soot and felled pines made in the fog, seen now
  const all = routesOf(match, side), build = buildOf(match, side), structures = structuresFor(match, side, mem), cables = cablesFor(match, side, mem), planned = plannedFor(match, side);
  const routesChanged = known ? changedRoutes(all, known) : null, blackouts = blackoutsFor(match, side);
  return {
    type: 'snap',
    t: r3(match.time), time: clock(match),
    ...seenTanks(match, side),
    ...(mem && { ghosts: mem.ghosts.map(tankTuple) }),
    ...(wrecks && { wrecks: wrecks.map(wreckTuple) }),
    ...(known ? routesChanged && { routesChanged } : { routes: all }),
    shells: shellsFor(match, side).map(shellTuple),
    money: moneyOf(match, side),
    rate: rateOf(match, side),
    ...((!known || changed(known, 'blackouts', blackouts)) && { blackouts }),
    ...((!known || changed(known, 'build', build)) && { build }),
    ...((!known || changed(known, 'structures', structures)) && { structures }),
    ...((!known || changed(known, 'cables', cables)) && { cables }),
    ...((!known || changed(known, 'planned', planned)) && { planned }),
    events: told,
    stamps: stampsFrom(seat ? seat.tracks : match.tracks, fromStamp),
  };
}

/** The tanks the `side` sees as tuples, and (issue #263) the Kestrels' drones in the air it sees and the racks of its own Kestrels (an enemy's
 * rack count is never sent: the page shows it full): {tanks, drones?, racks?}. */
function seenTanks(match, side) {
  const seen = match.tanks.filter((t) => t.hp > 0 && seesTank(match, side, t)), racks = racksOf(side === 0 || side === 1 ? seen.filter((t) => t.side === side) : seen), drones = dronesFor(match, side);
  return { tanks: seen.map(tankTuple), ...(drones.length && { drones }), ...(racks.length && { racks }) };
}

/** A tank tuple as an object {id, side, kind, x, z, heading, turret, hp, mud, tow, auto, exit, repair, deploy, unfold, serial, rank, upgraded} (tow null or {id, side, kind, x, z, heading, lift, turret}: the wreck's pose, lift 0..1 while it is being hoisted, else 1). */
export function decodeTank(a) {
  const w = a[9];
  return { id: a[0], side: a[1], kind: a[2], x: a[3], z: a[4], heading: a[5], turret: a[6], hp: a[7], mud: a[8], tow: Array.isArray(w) ? { id: w[0], side: w[1], kind: w[2], x: w[3], z: w[4], heading: w[5], lift: w[6] ?? 1, turret: w[7] ?? w[5] } : null, auto: a[10] === 1, exit: Array.isArray(a[11]) ? { t: a[11][0], clear: a[11][1], door: a[11][2] ?? 0, hid: a[11][3] ?? 0, building: a[11][4] || null } : null, repair: Array.isArray(a[12]) ? { phase: PHASES[a[12][0]] ?? 'go', k: a[12][1] ?? 0, building: a[12][2] || null, share: a[12][3] ?? 0, upgrade: a[12][4] === 1 } : null, deploy: a[13] ?? 0, unfold: a[14] ?? 0, serial: a[15] ?? 0, rank: a[16] ?? 0, upgraded: a[17] === 1 };
}

function decodeShell(a) {
  return { id: a[0], from: { x: a[1], y: a[2], z: a[3] }, to: { x: a[4], y: a[5], z: a[6] }, t0: a[7], flight: a[8], arc: a[9] ?? 0, splash: a[10] ?? 0, lob: a[11] === 1, aa: a[12] === 1 };
}

const decodeWreck = (a) => ({ id: a[0], side: a[1], kind: a[2], x: a[3], z: a[4], heading: a[5], turret: a[6] });
/** Remembered enemy units (story 14): tank objects marked `memory`. */
const decodeGhosts = (list) => (list ?? []).map((a) => ({ ...decodeTank(a), memory: true }));

/** A received snap with its tanks and shells as objects (ghosts always a list; wrecks, structures and cables only when sent). */
export function decodeSnap(msg) {
  return { ...msg, tanks: withRacks(msg.tanks.map(decodeTank), msg.racks), drones: (msg.drones ?? []).map(decodeDrone), ghosts: withRacks(decodeGhosts(msg.ghosts), null), shells: msg.shells.map(decodeShell), ...(msg.structures && { structures: msg.structures.map(decodeStructure) }), ...(msg.cables && { cables: msg.cables.map(decodeCable) }), ...(msg.wrecks && { wrecks: msg.wrecks.map(decodeWreck) }), ...(msg.blackouts && { blackouts: msg.blackouts.map(decodeBlackout) }) };
}

/** A received full state with its tanks, shells, wrecks and craters as objects. */
export function decodeFull(msg) {
  return {
    ...msg,
    tanks: withRacks(msg.tanks.map(decodeTank), msg.racks),
    drones: (msg.drones ?? []).map(decodeDrone),
    shells: msg.shells.map(decodeShell),
    blackouts: (msg.blackouts ?? []).map(decodeBlackout),
    ghosts: withRacks(decodeGhosts(msg.ghosts), null),
    structures: (msg.structures ?? []).map(decodeStructure),
    cables: (msg.cables ?? []).map(decodeCable),
    wrecks: msg.wrecks.map(decodeWreck),
    craters: msg.craters.map((a) => ({ x: a[0], z: a[1], r: a[2] })),
    soot: msg.soot.map((a) => ({ x: a[0], z: a[1], r: a[2] })),
    felled: (msg.felled ?? []).map((a) => ({ id: a[0], t: a[1], dx: a[2], dz: a[3] })),
  };
}
