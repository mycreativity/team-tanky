# 14 Fog memory: the last-known snapshot under the fog

**Size:** M. **Depends on:** t37 fog of war, story 09 buildings, story 05 turrets, t38 scrap.

## Goal

Owner (8 December 2026): "sowieso wil ik dat alles onder de fog bevriest. Als ik bijv. met tanks aan het aanvallen ben dan zie ik op dat moment vanalles (gebouwen, turrets, tanks, etc.etc.). Als mijn eenheden dan verslagen worden, komt er mist voor in de plaats. Ik wil dan door de mist heen de laatst bekende 'snapshot' kunnen blijven zien. (terwijl de tegenstander intussen van alles aan het veranderen is, scrap ophalen, gebouwen plaatsen, etc., maar dat kan ik pas zien als ik weer units stuur en de mist weggaat)."

Everything under the fog freezes at what the side last saw. It changes only when the side sees that spot again.

## Player-facing behaviour

- **Enemy units.** An enemy unit that leaves the side's vision stays drawn where it was last seen, with the same heading, turret and load. It does not move. It is drawn as remembered: desaturated and darker. You cannot select or target it, it makes no engine sound, it opens no doors and the HQ does not aim at it. It is not counted for hints or edge markers. The old fade-out ("ghosts fade out", t37) is gone. A new enemy still fades in when it is first seen.
- **Enemy buildings and turrets.** These are frozen in their last seen state: rising (build progress), damaged (hp), level, upgrade and turret angle. A remembered building is drawn as remembered (desaturated) and keeps its health bar at the remembered hp. A building that became a ruin in the fog stays standing in memory until the spot is seen again.
- **Enemy HQ.** Its hp in the HUD and on its bar is the last seen value. Your own HQ is always live.
- **Wrecks and scrap.** These are frozen at their last seen spot. A pile picked up, towed or shoved in the fog stays drawn until the spot is seen again. A wreck made in the fog appears once seen. Your own unit's wreck appears where it fell, because you know where your unit died.
- **Craters, soot and track marks.** Made in the fog, they appear only when their spot is seen. They are never taken away (they are permanent).
- **Events in the fog.** A unit or building destroyed in the fog shows no explosion, sound or cue. Your own losses always show. Enemy buildings placed, finished or upgraded in the fog give no news until seen.
- **Re-sight.** When the side sees a spot again, the memory there is replaced by what is there now. A unit or building that is gone is removed. There is never a stale ghost inside the visible area.
- **Own things are never frozen.** These are your units, buildings, HQ, money and queues.
- **Spectators** and the end screen (after the result) see everything live. No memory is used.
- This works online and in the sandbox (`?sandbox`, `?sandbox&vsbot`).

## Decisions

1. **The memory is kept on the server, one per side. The sandbox runs the same code locally.** The module `src/sim/fog_memory.js` is pure and is never read by the sim. Why the server, and not the page:
   - The wire leaked under the fog. These were sent to both sides: every wreck and scrap pile, `towed` and `dropped` events, every crater and soot mark, every track stamp, both HQs' hp, and every structure the side had ever seen (with live hp, build progress and ruin). `damageStructure` also marks a ruin as seen by both sides. A page-side memory cannot hide what the server has already sent. So the server has to filter anyway, and then it may as well keep the memory.
   - **Reconnect restores the memory for free.** The `full` message carries it.
   - Both sides' memories update every snap tick, whether the player is connected or not. A reconnect then shows what that side's units saw while the player was away.
2. **What the side knows at the start.** It knows the level's scrap piles and both HQs at full health, which is the map knowledge it has at t = 0. Everything else must be seen.
3. **Sight test.** A unit, wreck, crater, soot mark or track stamp is seen when its point is `visibleTo` (vision.js). A building or HQ is seen when its centre or any corner of its footprint is `visibleTo`. This is the sim's own `seen` test, exported as `footprintSeen`. The sim's `seen` flag is unchanged: it still decides what may be attacked.
4. **When a ghost goes.** A remembered unit is removed when its spot is seen and the unit is not seen there. An enemy that drives out of sight across the edge vanishes at the edge (it is not seen any more there, but its spot still is). It freezes once its last spot is under the fog.
5. **Determinism.** The memory stores copies, never references to sim objects, and never writes to the match. The bot reads the match as before.
6. **Bandwidth.** Snaps carry the remembered units (`ghosts`, a few tuples) every time. They carry the wreck list only when the side's known wrecks changed: at once for a wreck added or gone, and at most every `WRECK_MOVE_S` (1 s) for moves alone. Meanwhile the page's own `wreckMoved` events move the wrecks it sees.
8. **After the result** the memory steps aside. Fulls and snaps send live buildings, wrecks and HQs, all buildings, and no ghosts. The 'ended' snap's stamps still continue the side's own log, and a full after the result sends the match's whole log.
9. **A wreck shoved out of sight** is removed from memory once its seen spot is visible and the wreck is no longer there. Craters and soot revealed later arrive as their usual events. Track stamps come from a per-side log, so stamps made in the fog are appended when their spot is seen.
7. **Cost.** Stamps, craters and soot still hidden are checked again at most every `RECHECK_S` (0.5 s) of match time, not on every snap.

## Protocol (src/net/protocol.js)

- `encodeFull(match, side, state, level, memory?)` and `encodeSnap(match, events, fromStamp, side, memory?)`. With a memory (a player):
  - `structures`: own live, plus enemy structures from memory. A tuple seen now carries the turret slot as before. A remembered tuple carries index 12 = 1 (index 11 is the turret or null).
  - `wrecks` (full; snap only when changed), `craters`, `soot` (full) come from memory.
  - `ghosts` (full and snap): tank tuples of the remembered enemy units.
  - `hq`: own live, enemy from memory.
  - `stamps`: from the side's own track log. The lobby's `c.stamps` counts that log.
  - Events: `crater` and `soot` only when their spot is seen, plus the revealed ones from memory. `destroyed`: own, or the spot is seen (an HQ always). `towed` (the salvage tank's spot), `dropped` and `wreckMoved` only when seen. `placed`, `finished`, `upgrading`, `upgraded`: own, or the footprint is seen now.
- Without a memory (spectator, tests of the old shape) the old shape is kept.

## Acceptance

- The memory is set on sight: an enemy unit, building, wreck or crater the side sees is remembered.
- It stays frozen when unseen: the enemy moves, builds, takes damage or picks up scrap in the fog, and the side's picture does not change.
- It is cleared or updated when re-seen: the memory at a seen spot equals the live state, and gone things are removed.
- No information from unseen areas: nothing is learned of a thing that was never in sight (wrecks, craters, stamps, structures, HQ hp, events).
- A ruin replaces the building only after re-sight.
- A scrap pickup is visible only after re-sight.
- `full` after a reconnect carries the memory.
- The sim's state is unchanged by the memory (determinism tests stay green).
- A spectator gets everything live.
- `npm test` is green.

## Built

Commits on `feat/t65-fog-memory`. Tests: `tests/fog_memory.test.js` (9), and updated fog cases in `tests/vision.test.js`, `tests/protocol.test.js`, `tests/server_match.test.js`, `tests/lobby_bot.test.js`, `tests/workshop.test.js`. Hidden stamps are kept in 32 m squares, and a square no viewer comes near is skipped: a recheck of 50k hidden stamps on island_03 costs about 1.6 ms per side. A box building kind without a model keeps its paint when remembered (shortcut).
