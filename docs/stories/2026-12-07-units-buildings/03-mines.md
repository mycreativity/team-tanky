# 03 Mines: laid by the marines (2 each, refilled at the HQ), hard to see, hurt a lot

**Size:** L. **Model:** Opus (a new kind of world object with per-side visibility enforced on the server, a new order with a ground-tap mode, and bot placement).
**Depends on:** 02 (the squad lays them), 10 (the blast). Uses story 09's id-range rule (`sightKey`) only if mines become attack targets (they do, below).

## Goal

Owner (7 December 2026): "mijnen, je kan ze zien ook de vijand, maar niet heel goed, ze zakken een beetje in de grond. Ze doen relatief veel schade als je eroverheen rijdt."

And from the marines (story 02): "een 3-tal mariniers (mensen) die mijnen kunnen leggen".

Owner's decision (7 December 2026): "Ik wil dat alleen mariniers mijnen kunnen leggen. 2x per unit, daarna moeten ze terug naar HQ voor refill (die kost geld 20 p/mijn)." So **only marines lay mines; each squad carries 2; when both are laid it walks back to the HQ and refills, paying 20K per mine**. The price is no longer paid at laying time. He also accepted: seen from 30 m when fresh and 12 m once sunk, only while a unit is near; 60 damage plus splash; soldiers do not set mines off; at most 10 mines per side.

Mines are small objects in the ground. They hurt a vehicle that drives over them a lot. **The enemy can see them, but not well**: a fresh mine is easy to spot, and as it sinks into the ground it can only be seen from close by. This must be real on the wire: the server does not tell a player about an enemy mine his units have not spotted. Faint drawing alone would leak (a player could read the messages).

## Player-facing behaviour

- **Laying:** select one or more of your squads. The options bar shows [Lay mine] with the stock ("Lay mine · 2 left"; greyed "No mines: refill" when no selected squad has one). Only marines have the button: no other unit can lay a mine. A tap on it arms a ground tap: the hint line says "Tap the ground to lay a mine", the cursor ring turns amber. The next tap on the ground orders the squads there; when one arrives, the soldiers kneel and dig for 3 s (`layTime`), then the mine is in the ground and the squad's stock drops by one (spent when the digging starts). No money is paid at laying. A second tap on [Lay mine] or a tap on a unit cancels the mode. Several squads selected: each squad **with a mine** lays its own at slots round the tapped point (group slots, `groupSlots` in match.js, spacing 6 m); squads with none are skipped.
- **Refill at the HQ:** [Refill] (options bar, for squads that carry fewer than 2) sends the squad to the HQ's front. A squad that stands still within `refillRange` (12 m) of the HQ footprint takes one mine every `refillTime` (2 s) and pays **20K per mine** as each is loaded. When the money runs out the refill **pauses** (the line "Refill paused: no money"; the squad waits there) and resumes when money is there. A squad that merely walks past the HQ does not refill. So a squad can lay 2 mines, walk home, pay 40K and go out again; the marines are slow and soft, so the trip is the cost.
- **Arming:** a laid mine arms after 2 s (`armTime`): a vehicle already standing on the spot is not hit at once. Own mines never go off under own units.
- **Own mines:** always visible to you: a small dark disc with a thin ring in your side colour (and on the edge of the view nothing; mines are not edge-marked).
- **Enemy mines, seeing them:** a freshly laid enemy mine shows as a dark lump to any of your units within 30 m. Over 8 s it sinks; after that your units must be within 12 m to see it, and it is drawn as a low, half-buried lump with little contrast. Once seen, it stays on your map while any of your units is within its spot range; out of range it is not shown (no memory; default).
- **Triggering:** an **enemy vehicle** whose body passes over an armed mine sets it off: a sharp blast and a 1.4 m crater. The vehicle takes 60 damage (a Bison loses 30 %, a Jackal more than half, a Hare dies), units round it splash damage. Infantry do not set off mines (too light; default) but take the splash if one goes off near them.
- **Clearing:** a mine you can see can be attacked: tap it with gun units selected (a small amber ring on it). Any hit sets it off harmlessly where it lies (its splash still hurts whoever stands on it). Units never shoot at mines by themselves.
- **Limit:** at most 10 live mines per side (`mineCap`); squads on their way to lay count too. [Lay mine] is greyed with "Max 10 mines" at the cap. (With two bot squads of 2 mines the cap rarely binds; it matters when a player fields five or more squads.)
- **Feedback:** laying: a short dig sound and a soft click when armed (heard only by the owner: the enemy hears nothing). Blast: loud, with the explosion. Your vehicle hit by a mine: the hit marker as for a shell and the line "Mine!" once per 10 s.

## RULES

| Path | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `mine.cost` | 20000 (20K) | 0 or more | Mines | Money per mine, paid when a squad **refills** at the HQ (not when it lays). Owner: 20, which is 20K since issue #32 (every money amount x1000). 0: refills are free. |
| `mine.refillRange` | 12 | 0 or more | Mines | Metres from the HQ footprint within which a standing squad refills its mines. |
| `mine.refillTime` | 2 | at least 0.1 | Mines | Seconds to load one mine while refilling. |
| `mine.layTime` | 3 | at least 0.1 | Mines | Seconds a squad digs to lay one mine; it stands still and cannot fire meanwhile. |
| `mine.armTime` | 2 | 0 or more | Mines | Seconds after laying before it can go off. |
| `mine.damage` | 60 | 0 or more | Mines | Damage to the vehicle that drives over it. "relatief veel schade": half a Jackal. |
| `mine.splash` | 4 | 0 or more | Mines | Radius in metres in which others take blast damage (story 10). |
| `mine.splashShare` | 0.4 | 0 to 1 | Mines | Share of `damage` at the centre of the splash for everyone except the one who drove over it. |
| `mine.trigger` | 0.7 | 0 to 1 | Mines | Share of a vehicle's body radius within which its body sets the mine off (the mine's centre under the hull). |
| `mine.spotFresh` | 30 | 0 or more | Mines | Metres from which the enemy sees a freshly laid mine. |
| `mine.spotSunk` | 12 | 0 or more | Mines | Metres from which the enemy sees a mine once it has sunk. "niet heel goed". |
| `mine.sinkTime` | 8 | at least 0.1 | Mines | Seconds a mine takes to sink from fresh to sunk; its spot distance shrinks over that time. |
| `mine.crater` | 1.4 | 0 or more | Mines | Crater radius when it goes off. Looks only. |
| `mineCap` | 10 | whole number, at least 0 | Mines | Live mines per side at most. |

## Sim changes

### State

`match.mines = []`, each `{ id, side, x, z, laidAt, armedAt, by }` (`by` the squad's id). Ids from `MINE_ID = 300000` up (`match.nextMine`), far from tanks (`nextId`), scrap (`SCRAP_ID` 100000) and structures (`STRUCTURE_ID` 200000, story 09).

Marines carry `t.mines` (0 to `RULES.marines.mines`, 2 at birth: story 02). A squad that is digging: `t.lay = { x, z, until }` (match time when it ends). While `lay` is set the squad has speed 0 and does not fire; a move or attack order cancels the digging (the mine is not given back, as before) and clears `lay`. A squad that is refilling: `t.refill = { next }` (match time of the next mine).

### Order: `orderLayMine(match, side, ids, x, z)` (new, in a new `src/sim/mines.js`)

- Refusals, nothing changes: `'ended'`; `'invalid'` when no id is a live own infantry squad (vehicles can never lay); `'empty'` when none of the squads has a mine; `'cap'` when the side's live mines plus squads currently digging or walking to lay reach `mineCap`; `'blocked'`/`'unreachable'` from the route; `'spot'` when the point is not drivable ground (`speedAt > 0`; mines go only where vehicles can drive) or another mine (any side) lies within 3 m.
- Accepted: each squad **with `mines > 0`** gets a route to its slot (group slots as for moves) and `t.layAt = {x, z}`; the others are left alone. No money is involved.
- In the step (`stepMines`, called after `stepCrush` and before combat): a squad with `layAt` that has arrived (within 1 m, speed 0) checks again (cap, `mines > 0`, a mine there now): if fine, `mines -= 1` and set `lay = {x, z, until: time + layTime}`; else drop the order and add `{type: 'refused', side, reason, x, z}` for its owner. When `lay.until` passes: push the mine (`laidAt = time`, `armedAt = time + armTime`), event `{type: 'mineLaid', id, side, x, z}`, clear `lay`.

### Refill: `orderRefill(match, side, ids)` and `stepRefill`

`orderRefill` (new, in `mines.js`): refusals `'ended'`, `'invalid'` (no live own squad with `mines < marines.mines`), `'unreachable'`. Accepted: each such squad routes to the HQ's front point (the HQ's spawn-lane apron, outside the doors) and drops `layAt`. `stepRefill` runs in `stepMines`, before the laying: for each own squad in `match.tanks` order that is idle (no path, speed 0, not digging) within `refillRange` of its own HQ footprint (`baseDistance`) with `mines < marines.mines`: when `t.refill` is unset, set `next = time + refillTime`; when `time >= next`: if `match.money[side] >= mine.cost` pay it (SLACK as in money.js), `mines += 1`, `next += refillTime`, event `{type: 'mineLoaded', id}` (own side only); else the squad waits (`refill.paused = true`; a `refused` `'money'` once per 10 s to its owner). A squad that moves, fights or is out of range clears `refill`. No rng. A squad idle near the HQ refills even without the [Refill] button; the button is the way to send it home.

### Triggering

In `stepMines`, after laying: for each armed mine (mines in id order), for each live **enemy vehicle** (`isVehicle`, `match.tanks` order, not in a door), if `dist(mine, vehicle) < bodyRadius(vehicle) * mine.trigger`: the mine goes off (below) and stops checking. A vehicle can set off two mines in one step (fine).

**Going off:** remove the mine; the vehicle takes `mine.damage` (a `'hit'` event with `mine: true`); `blast(match, x, z, mine.splash, mine.damage, mine.splashShare, mine.side, mine.id, vehicle.id, dead)` (story 10) for everyone else; a crater `{x, z, r: mine.crater}` and its event; event `{type: 'mineBlast', id, side, x, z, by: vehicle.id}`. Kills credit the mine's side (`by` = the mine's id; `stats.js` `sideOf` must know mine ids: keep the side on the mine and look it up, or carry `side` on the `'destroyed'` event's credit). The dead go through the normal wreck path: run `stepMines` **before** `stepCombat` and hand its `dead` list to it, or turn the dead into wrecks with the same helper `stepCombat` uses (factor it out: `bury(match, dead)`).

### Clearing by fire

- `orderAttack(match, side, ids, targetId)` accepts a mine id when the mine is an enemy's and **visible to the side** (below). The attackers chase as for a unit (a mine does not move). Auto-aim never picks mines.
- `fireShell` at a mine: no rng draw for the hit? A mine is tiny: use the normal hit chance with the target's `bodyRadius` 0.5; a miss lands near and does not set it off unless its splash covers it (default: shell splash does not set mines off; only a direct hit).
- A hit sets the mine off as above, with `by` = the shooter (no vehicle took the direct damage; the blast hurts whoever stands near).
- `combat.js` `sightKey`: needs the story-09 fix if mines can be targets (their ids are large). Do that here if 09 has not landed.

### Who sees a mine (the core rule)

`mineVisibleTo(match, side, mine)` in `src/sim/vision.js`:

- Own side: always true. Side null (spectator): true.
- Enemy side: true when some live unit of `side` (or its HQ, or a finished structure that gives vision) is within `spot(mine)` metres of it, where `spot = lerp(spotFresh, spotSunk, clamp((time - laidAt) / sinkTime, 0, 1))`, **and** that point is in the side's terrain-clear vision (`visibleTo(match, side, mine.x, mine.z)` on feat/polish: hills hide mines too).

That is all the "memory" there is: a mine leaves the enemy's view as soon as no unit is near. (Not built: remembering mines once seen.)

Cost: at most 20 mines x about 15 units: a few hundred distance checks per snap and side. Compute once per snap per side on the server.

### Determinism

No rng in laying or triggering. Mine ids and order are fixed. The shell-at-mine hit draw follows `fireShell`'s order.

## Protocol

- Client: `{type: 'layMine', ids, x, z}` (finite numbers, ids as for move) and `{type: 'refill', ids}`. Rate-limited and queued like other orders (`server/lobby.js` `carryOut` and the accepted list). Refusals: `{type: 'refused', reason, x, z}` as for a move ('cap', 'empty', 'spot', 'blocked', 'unreachable'; 'money' only while refilling).
- Server, full and every snap: `mines: [[id, side, x, z, laidAt, armed], ...]` with **only the mines `mineVisibleTo` the receiver** (own: all; enemy: spotted ones; spectator: all). Positions to the centimetre; `laidAt` (for the sink pose) to 1/10 s; `armed` 0/1. A snap always carries the full visible list (small; at most 20 entries), so the page needs no add/remove bookkeeping.
- Tank tuple: add `lay` (0, or seconds of digging left rounded to 1/10) for infantry, so the view kneels them and shows a dig bar, and `mines` (carried, 0 to 2; own squads only, 0 in the enemy's tuple: the enemy need not know the stock) after it.
- Events:
  - `'mineLoaded'` `{id}`: own side only (the refill click).
  - `'mineLaid'` `{id, side, x, z}`: sent only to its own side (and spectators). The enemy never hears of a laying (it may see the squad kneeling there if it is in vision: that is the honest tell).
  - `'mineBlast'` `{id, side, x, z, by}`: sent by position (`eventVisibleTo` like `'hit'`); `by` masked when the vehicle is hidden.
  - `'hit'` with `mine: true`, `'crater'`: as today.
- `eventVisibleTo` gets the two new types; `maskEvent` handles `'mineBlast'`.

## Rendering

- **Model:** a tiny mine made in code (no GLB needed): a flat cylinder 0.45 m across and 0.12 m high with a small pressure cap, dark olive with the side's accent ring on the own side's view. Instanced (`InstancedMesh`) in a new `src/render/mine_view.js`.
- **Sinking (the owner's picture):** each mine is drawn at `y = ground + 0.06 - sinkDepth * s`, `s = clamp((now - laidAt) / sinkTime)`, `sinkDepth` 0.09 m, so a sunk mine shows only its top rim and cap. Freshly laid: a small ring of darker disturbed earth round it (a decal, fading out over `sinkTime` too, so a sunk mine is harder to read).
- **Own vs enemy:** own mines get the accent ring and a faint pulsing dot at medium zoom (so the owner always finds his own mines, even zoomed out: draw a 6 px screen-space dot beyond 120 m). Enemy mines: no ring, no dot, lower contrast (multiply albedo 0.8), only the lump.
- **Digging:** the squad's `kneel` pose (story 02), a little dirt kicked up every 0.5 s while `lay` > 0, and a thin progress bar over the squad.
- **Mines carried:** two small disc pips next to the three man pips in `health_bars.js` (filled for a carried mine); no model change on the soldiers. While refilling a thin bar over the squad, as for digging.
- **Blast:** the existing kill blast at mine size (scaled by `mine.splash`), dirt thrown high (a mine throws more earth than fire), crater 1.4 m, soot.
- **Fog:** mines outside the receiver's vision are not in the list, so not drawn; the fade-in uses `unit_fade.js`.

## Audio

- New `mine_dig`: a short shovel scrape (about 0.6 s), played twice per lay, own side only (it is placed, on the effects bus, but the enemy's page never gets the event).
- New `mine_arm`: a soft click (synthesised like the cues: `tools/audio/synth.mjs`), own side only. The same click (`mine_arm`, a little lower in pitch) plays for each mine loaded at the HQ.
- Blast: `destroyed`'s explosion at gain 1.1 with `miss_land`'s deep variant layered (two existing sounds; no new file). Optional new `mine_blast` candidate if the owner wants a sharper crack.
- Budget: about 25 KB.

## Bot behaviour

`src/sim/bot.js`:

- **Where to mine:** at the match start, compute the route from the enemy HQ's spawn spot to its own HQ (`planRoute`/`findNavPath` on the match grid, read-only). Pick up to 6 candidate points along it between 50 and 120 m from its own HQ, preferring narrow spots (few drivable cells across the route: bridges, gaps between rocks) and points just past a crest (the enemy sees them late). Also the approach to its own salvage door. Recompute when a structure changes the grid.
- **When:** its squads (role `'guard'`, story 02) go laying when they carry a mine, the bot has fewer than 6 own mines and no enemy is seen within 40 m of the point. One squad lays at a time; the other guards. A squad with 0 mines walks back to the HQ (`{type: 'refill'}`) when the bot's money is at least `RESERVE + mine.cost` and nothing is seen within 40 m of its HQ; otherwise it keeps guarding (in cover, story 02) and tries again on the next think. The bot pays its refills like a player does.
- **Avoiding enemy mines:** the bot's units see enemy mines by the same rule as a player (it reads `mineVisibleTo` for its side, never all mines). A move order whose straight path to the next waypoint passes within 3 m of a seen enemy mine gets a detour point 6 m to the side. Default: no change to the router itself (see Out of scope).
- **Clearing:** a seen enemy mine within 30 m of its route or its base gets an attack order from the nearest idle gun unit that is not a buggy.
- **Countering laying:** the bot attacks a player squad it sees kneeling (digging) with focus fire first (it is standing still and exposed), and likewise one standing at its HQ refilling.

## Fog / vision

The core rule above: own always; enemy within a spot distance that shrinks as the mine sinks, and only through terrain-clear vision. Enforced on the server: an enemy mine that is not spotted is never sent.

## Salvage

None. Mines are not wrecks. A wreck created on a mine does not set it off (only live vehicles do).

## Repair

None for mines. A vehicle hurt by a mine repairs as usual (story 07, 06).

## Damage visuals

Hit sparks and hull soot from the blast direction (from below: use `dx, dz` 0 and a flag so the view puts the soot on the belly/skirts); smoke shares as usual.

## Game log / dashboard

Per side: `minesLaid`, `mineBlasts` (own mines that went off on an enemy), `mineDamage` (damage done by own mines, splash included), `mineKills`, and `mineRefills` (mines loaded at the HQ; money spent is `mineRefills x mine.cost`). The dashboard shows them per match.

## Tests

- `tests/mines.test.js`:
  - `orderLayMine` refusals (ended, invalid, empty, cap, spot, unreachable); a vehicle id is refused `'invalid'` (only marines lay mines); no money is paid for laying; the squad's `mines` drops by one when digging starts; a squad with 0 mines is skipped; a move order cancels digging without giving the mine back.
  - Refill: a squad standing within `refillRange` of its HQ loads one mine per `refillTime` and pays `mine.cost` for each (money drops by 20K per mine); it stops at `marines.mines`; with no money it waits and continues when money arrives; a squad walking past the HQ or out of range does not refill; `orderRefill` sends a squad to the HQ and refuses `'invalid'` for a full squad; the enemy's tuple never shows `mines`.
  - Laying takes `layTime`; the mine arms after `armTime`; a vehicle over an unarmed mine does nothing.
  - An enemy vehicle over an armed mine: 60 damage, splash to a second enemy 2 m away, crater, `'mineBlast'`, the mine is gone; an own vehicle over it: nothing; an enemy squad walking over it: nothing.
  - A kill by a mine makes a wreck and credits the mine's side.
  - Visibility: the enemy sees a fresh mine from 29 m and not from 31 m; a sunk mine from 11 m and not 13 m; a hill between hides it (feat/polish vision); the own side always.
  - Protocol: the enemy's full state and snaps never contain an unspotted mine (scan the JSON); `'mineLaid'` is never sent to the enemy.
  - Attack order on a seen enemy mine sets it off; on an unseen one it is refused.
  - `mineCap` counts mines plus squads on their way to lay.
  - Determinism: two seeded runs with laying and triggers give the same events.
- `tests/bot.test.js`: the bot lays mines on the enemy's approach within 50 to 120 m of its HQ; its units detour round a seen mine.

## Acceptance criteria

- [ ] Only marines can lay mines: a squad lays one with [Lay mine] and a ground tap, digging for 3 s; each squad carries 2.
- [ ] A squad with no mines walks to the HQ, and refilling there costs 20K per mine and pauses when money runs out.
- [ ] Own mines always show; enemy mines show only to units within 30 m (fresh) to 12 m (sunk), drawn half-buried and low in contrast.
- [ ] The server never sends an unspotted enemy mine.
- [ ] Driving an enemy vehicle over an armed mine costs it 60 hp and blasts round it.
- [ ] Mines can be cleared by an attack order once seen.
- [ ] The bot lays mines on the approach to its base, refills at its HQ and steps round seen mines.
- [ ] README: a Mines paragraph.

## Dependencies

02 (carries and lays), 10. (09 for the id rule if it has not landed: do the `sightKey` fix here.)

## Out of scope

- Any other unit laying mines; free or stocked-by-vehicle refills (only the HQ refills); a router that avoids seen mines per side (a per-side cost layer); mine-clearing vehicles; anti-infantry mines.
- Remembering mines once seen (not built; the owner accepted no memory).

## Decisions (owner, 7 December 2026)

1. **Seeing them:** "akkoord": 30 m when fresh, 12 m once sunk, only while a unit is near (no memory).
2. **Damage:** 60 to the vehicle plus splash (accepted).
3. **Infantry:** soldiers do not set mines off (accepted).
4. **Who lays, price and limit:** only marines lay mines, 2 per squad; then back to the HQ to refill at 20K per mine; at most 10 live mines per side (accepted).
5. **Pathing:** vehicles do not route round enemy mines by themselves (default accepted).
