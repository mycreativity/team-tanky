# Design: the playable demo (two players on phones)

Date: 3 December 2026

## Intent

The owner wants to play Team Tanky against his son as soon as possible, at home on their phones. The island is finished: `island_01`, with bases, the Tableland and its capture ring, and build pads. What is missing is a game on it.

This document describes the first playable version. It is a short real-time strategy match ("mini-RTS") between two players on the home network. A jarvis server runs the rules, and each phone draws the game and sends orders.

It replaces the build order of the 2026-11-30 spec: destruction, then sight, then combat, then bases, then the computer opponent, then multiplayer last. Two players come first now. The computer opponent, fog of war and full destruction come later.

## Decided by the owner

**Scope ("B").** Short matches about money, buying tanks and holding the central plateau:

- Each player starts with a headquarters (HQ) on their home base, 3 tanks and starting money.
- Money comes in over time, at double the rate while you hold the Tableland.
- You buy tanks at your HQ. There are two kinds:
  - **Light:** cheap and fast, with short range and thin armour.
  - **Heavy:** expensive and slow, with long range and thick armour.
- Each player has at most 8 tanks at once.
- **Combat:**
  - Tanks fire on their own at enemies in range. Tapping an enemy makes it the selected tanks' target.
  - High ground gives more range, and a tank among trees is harder to hit.
  - A destroyed tank stays as a wreck, and a shell that misses leaves a crater.
- **Capture:**
  - The ring around the ruin (the `capture` site) fills a bar in about 15 seconds while only one side's tanks stand in it. When it is full, that side holds the plateau.
  - With both sides in the ring, the bar stands still.
  - The other side must first empty the bar, then fill it for themselves.
- **HQ defence:** the HQ shoots back a little: weakly, and only at tanks close to it. One tank rushing in does not win at once; a real attack with a group still works. (Owner, 3 December.)
- **Winning:**
  - Destroy the enemy HQ.
  - A player also loses at the moment they have no tanks left and too little money to buy a light tank. As long as they can buy one, play goes on. (Owner, 3 December.)
  - If neither HQ is gone after 10 minutes, the player holding the plateau wins.
  - If nobody holds it, the player whose HQ has the most health left wins. A match never lasts longer than 10 minutes.
- **Starting a match:** both players open the site and tap "Play". When both are there, the match starts: the first player gets the west (Fleet Bay), the second the east (the Massif). There are no codes and no accounts.

A tank duel without money and HQ ("A") comes first as a milestone. Both players can already play it.

**Phones now.** The devices are the owner's iPhone 16 (Safari) and the son's OnePlus 7 (2019, Chrome on Android). The OnePlus 7 is the slower one, and it sets the budget for everything drawn. The game is played in landscape. Mac and laptop stay supported.

**Touch controls:**

| Action | Effect |
|---|---|
| Tap your own tank | Only that tank is selected. Tapping another tank switches the selection. |
| Tap the selected tank again | Nothing is selected. |
| Tap empty ground | The selected tanks drive there. |
| Tap an enemy tank or the enemy HQ | The selected tanks attack it. |
| Double-tap your own tank | Selects all your tanks of that kind on screen. |
| [All] button | Selects all your tanks. |
| Drag | Pans the map, as now. |
| Pinch | Zooms, as now. |

A tap close beside a small tank still hits it.

**The screen (landscape):**

```
┌──────────────────────────────────────────────────────┐
│ ⚙  💰 340  +10/s     ⏱ 7:42     Plateau ▓▓▓▓░░ you   │
│                                                      │
│                    (the island)                      │
│                                                      │
│ [All]                        [Light 100] [Heavy 250] │
└──────────────────────────────────────────────────────┘
```

- **Buy buttons:** always at the bottom right, within thumb reach. The owner approved this layout.
- **Gear (⚙):** opens the debug panel.
- **Fps line:** always visible top right (fps, ms, pixel ratio, preset). This comes from the phone-performance work and is not part of this design.

**Quality presets.** There are three, switchable on each device: high (laptop), medium (recent phone) and low (old phone), plus adaptive resolution. They are built separately on `feat/phone-performance`; this demo builds on them.

## Goals

- The owner and his son play a full match of at most 10 minutes on two phones over the home Wi-Fi, from "Play" to the end screen and a rematch, without anyone touching a laptop.
- The look of the island holds: tanks, wrecks, craters and tracks belong to the board's world, and nothing looks like a debug view.
- The controls feel direct: a tap shows feedback at once, even before the server answers.
- At least 30 fps on the iPhone 16 at medium, and on the OnePlus 7 at low, with 16 tanks moving and fighting. Every frame is drawn during a match, so this is a harder budget than today's on-demand rendering.
- A phone that locks or drops off Wi-Fi mid-match can come back in. The match goes on without it.

## Non-goals (later steps)

- **Content:** harvesters, extra buildings and build pads in use, marines, mines, drones, artillery and repair tanks.
- **Opponents and visibility:** the computer opponent and fog of war. Both players see the whole island.
- **Full destruction** from the 2026-12-01 destruction design: falling trees, splintering and debris. The demo has only craters and wrecks.
- **Hosting and accounts:** play over the internet, more than two players, accounts, a lobby with codes, spectators.

## Anti-goals

- **Waiting on the network:** controls that feel laggy, or a tap that seems ignored.
- **Lost matches:** a match that is lost because a phone locked its screen for a moment.
- **Tank behaviour:** tanks that drive through each other, stack on one spot, or get stuck in a heap at a ramp.
- **Readability:** a battle you can't read on a phone, where it isn't clear which tanks are yours, which are selected, or who is winning.
- **Effects:** cartoon effects. The destruction design's rule holds: semi-realistic but playful, with no comic flashes and no bouncing debris.

## Constraints

- **Stack:** Three.js r160 from `vendor/`, ES modules, and no build step for the browser. Node 26 for tests and the server.
- **Shared rules:** the game rules stay pure JavaScript with no DOM and no Three.js, in `src/sim/`, so the server and the tests run the same code. `src/sim/game.js` today drives one tank (route finding over `navgrid`, mud, track stamps) and is the starting point.
- **Hosting:** jarvis, through Coolify (app `team-tanky`, host port 3005, Traefik router `team-tanky.yml`, `docker-port-restrict.sh`). A push to `main` deploys after CI is green, and the jarvis wiki's rules apply, including the documentation pass for any change to hosting.
- **Network:** home Wi-Fi only (LAN or VPN), nothing public. jarvis is currently on slow Wi-Fi, so a phone's first load of the ~50 MB of level and assets takes minutes. Later loads revalidate from the browser cache. A cable for jarvis is the owner's fix and not this design's.
- **Language:** everything on disk is in English, and in-game text is in English.

## Approaches considered

1. **The server runs the rules (chosen).** The jarvis server runs the simulation at 30 steps per second, and the phones send orders and draw the state it sends back.
   - The rules exist once and nobody can disagree about what happened.
   - A phone that drops out just reconnects and gets the current state.
   - Cost: a server process on jarvis, and the phones must smooth movement between updates.
2. **Both phones run the rules in lockstep** and exchange only orders. This uses the least network, but it needs bit-identical results on Safari and Chrome. JavaScript's `Math.sin`, `Math.cos` and `Math.atan2` are not guaranteed to agree across engines, so matches would slowly drift apart. Recovering a phone that drops out is also hard. Rejected.
3. **One phone hosts the game** over WebRTC. This needs no server, but the host phone carries the rules and its own drawing, which is costly on the older phone, and a host that locks its screen ends the match. Rejected.

The owner was told the choice and why. He speaks in outcomes and left the how to the builder.

## The how, as far as it is decided

- **One container serves both.** A single Node 26 process in the existing Coolify app replaces nginx: it serves the static files and the game's WebSocket on the same port.
  - Static behaviour stays as `deploy/nginx.conf` has it: MIME types for `.glb` and `.u16`, gzip, and `Cache-Control: no-cache` with ETag.
  - Keeping one app means no new port, firewall rule or router. Traefik passes WebSockets through.
- **The server loads the level from disk** with the existing parsers (`buildLevel`, `decodePng` with Node's zlib) and builds the navigation grid.
- **Update rates:** the server sends state snapshots about 15 times a second. The phones draw about 100 ms in the past and interpolate between snapshots. Orders go to the server at once, and the phone shows its own feedback (a ring at the tapped point, the selection) without waiting.
- **Reconnecting:** each phone keeps a player token in local storage, and reopening the page during a match rejoins the same side.
  - If one player is gone, the match runs on. If both are gone for 2 minutes, it ends.
  - The page asks for a screen wake lock during a match, where the browser supports it.
- **Starting values** live together in one rules file, so a playtest can tune them. They are starting points, not promises:

| Value | Light | Heavy |
|---|---|---|
| Cost | 100 | 250 |
| Health | 100 | 260 |
| Speed | 1.3 × ground speed | 0.8 × ground speed |
| Range | 30 m | 55 m |
| Damage, reload | 15 every 1.5 s | 50 every 3 s |

| Value | Start |
|---|---|
| Starting money | 300 |
| Starting tanks | 2 light, 1 heavy |
| Income | 5 per second (10 while holding the plateau) |
| HQ health | 1500 |
| HQ gun | 25 m range, 10 damage every 2 s, at the nearest enemy tank |
| Range bonus | +1% per metre the shooter stands above its target, up to +30% |
| Hit chance | falls off with distance; −40% when the target stands among trees |
| Shells | fly visibly, with a short travel time |

- **Tanks:**
  - **Models (owner, 3 December):** own models in the boards' style, built by Blender script like the rest of the kit, not downloaded.
    - The west player is the fleet (`art/boards/r4-B-tanks-vloot.jpeg`): low and round, blue-grey riveted steel, brass, and a mast with a pennant.
    - The east player is the mountain faction (`art/boards/r6-A-tanks-berg-eigen-vormen.jpeg`): tall and angular, ochre and rust, canvas and lanterns. `art/LOOK_AND_FEEL.md` describes both.
    - Each faction has a light tank (small and low) and a heavy tank (large, with a long gun).
    - Faction and kind must read from overview height on a phone, and silhouette matters more than detail.
    - The turret turns separately from the hull.
    - Each model has a near and a far version, light enough for 16 moving tanks on the OnePlus 7.
    - Until those models exist, simple placeholders in the faction colours stand in for them, so milestone 1 does not wait on art.
  - **On the ground:** they follow the ground and tilt with it, get muddy, and leave permanent tracks.
  - **Group moves:** they avoid each other, and a group sent to one point spreads around it instead of piling up.
  - This folds in the hand-built world plan's Task 17 (tank view and wear-map tracks).
- **HQ:** a placeholder building from basic shapes at each base's centre (`level.bases`), with a health bar.
- **Wrecks and craters:**
  - A wreck is the destroyed tank in burnt colours, and it blocks driving.
  - A crater is a ground decal with a scorched centre.
  - Both stay for the whole match.

## Builder's calls made while writing this down

These questions came up in the builder check. They are settled here as the controller's calls; the owner can overrule them.

- **Phone performance first.** `feat/phone-performance` (presets, adaptive resolution, fps line) is merged to `main` before milestone 1 starts. The 30 fps goals are measured on top of it.
- **Branches and deploys.** Work happens on English-named feature branches. Each milestone is merged to `main` when it is done and reviewed, and that push deploys it. A half-finished milestone never goes to `main`.
- **Entry points.** The page opens on the island with a "Play" overlay. `?sandbox` skips the server: it is the single-device mode of milestone 1, where you can order both sides from one device. It stays as a test tool after that. The existing `?debug`, `?view`, `?q` and `?grid` parameters keep working.
- **The rules code may be restructured.** `src/sim/game.js` may be rewritten into a multi-tank simulation; its single-tank `createGame` API does not have to survive. Its behaviours still hold for every tank, and their tests move along with it:
  - braking to arrive;
  - turning on the spot;
  - never entering blocked ground;
  - driving out when stranded;
  - snapping orders to the nearest drivable point;
  - mud;
  - track stamps.
- **Wrecks change the navigation grid during a match.** That uses the existing `blockCircle` and `relabelRegions` and the stranded and replanning rules, so the tests above cover it.
- **Spawning.** A new tank appears just in front of its HQ, on the side facing the island's centre, at the nearest free drivable spot. It then waits there.
- **Duel start (milestone 2).** Each side has 3 light and 2 heavy tanks, there is nothing to buy, and the unit cap does not apply. The win rules, in order:
  1. A player wins by destroying all enemy tanks.
  2. At 10 minutes, the player holding the plateau wins.
  3. Otherwise, the player with the most total tank health left wins.
  4. If that is equal too, the match is a draw.

## Milestones

1. **Tanks on screen, played on one phone.** Tanks are drawn, selected and driven with the touch controls above, avoid each other, and leave tracks. Both sides can be ordered from one device for testing.
2. **Tank duel ("A") on two phones.** The server, connecting, reconnecting and smooth movement; combat, wrecks and craters; capture. A player wins by destroying all enemy tanks or by holding the plateau when the 10 minutes end. The owner can play this against his son.
3. **Mini-RTS ("B").** Money, HQs, buying, the unit cap, winning by HQ, the HUD, the end screen and a rematch.

Each milestone is deployed to jarvis and played by the owner before the next one starts.

## Left to the builder

- **Network:** the wire format, snapshot compression, and how interpolation handles a late snapshot.
- **Movement and targeting:** the unit-avoidance and group-spreading method; how a tank picks its target when nothing was ordered (nearest, weakest, or whatever was last ordered).
- **Visuals:** exact colours, the selection ring, health bars, the end screen's look, and the shell and explosion effects within the anti-goals.
- **Sounds:** a few sounds for firing and explosions are welcome if they are cheap. Phones need the "Play" tap to unlock audio.
- **Edge cases:** what a third visitor sees while a match runs (a "match in progress" note is enough), and what happens when both players tap "Play" at the same moment.
