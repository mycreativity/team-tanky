# Task 15 report: three capture points and the score meter

Date: 5 December 2026. Branch `feat/polish`. Status: **DONE_WITH_CONCERNS**. The concerns are listed at the end; none of them blocks the task.

Commits, in order:

| Commit | Content |
|---|---|
| `b6e6593` | Sim: three bars, the score meter, the new result order; optional `capture_points.json` in both level loaders. |
| `1482527` | `tools/capture_points.mjs` and `capture_points.json` for island_01 to island_03. |
| `1c3c6db` | Protocol: the full state carries the points; snaps and fulls carry the bars and the score. The online view keeps them. |
| `d1f11ae` | View and HUD: three rings, point marks, score meters, per-point edge markers, lines, hints, How to play, cues. |
| `6875c92` | Bot: splits its force over two points, moves on while the enemy scores. Also adds the `index.html` modulepreload. |
| `16fbb37` | Docs: README rules, HUD and level data; BRAND.md string rows. |
| (this one) | This report and `task-15-shots/`. |

## Decisions

- **Order and names.** `level.points` and `match.capture` are always in the order big, north, south. North is the small point with the lower z. Player text says "points"; the big one is "the Podium" in the How to play card, the moments lines for the big point ("You hold the Podium!") and the single-point goal.
- **One array for every level.** `match.capture` is an array of bars on every level. A level without `capture_points.json` has one bar, so the HUD, protocol and view need no special case. On such a level, the result keeps the old 'plateau' rule: the owner wins on time. The meter never runs, because two points cannot be held.
- **The meter.** `src/sim/score.js` holds the meter. `scoringSide(capture)` is the "holds at least 2" test, exported so that milestone 3 (money from points) can reuse it. The meter is +SIM_DT a step, clamped to `RULES.scoreTarget` with a 1e-6 slack, because a sum of 1/30 steps falls a hair short of 180.
- **Result order** (`duelResult` in `src/sim/capture.js`):
  1. eliminated;
  2. a meter at the target ('points', at once);
  3. the clock not yet up: no result;
  4. different meters ('points');
  5. single-point level with an owner ('plateau');
  6. health;
  7. draw.
- **Events.** `captured` and `lost` carry `point` (the index). `scoring` `{side, on}` fires when a meter starts or stops.
- **Stats.** `stats.plateau` is renamed `stats.points`. It counts point-seconds: two points held for 3 s count 6. The end card label is "Time on points". The end card shows a Score row first on three-point levels.
- **HUD mark order.** The small mark on the west is on the left for side 0. Side 1 sees the order reversed, so "your" side of the bar is always on the left, matching the existing force bar.
- **Internal names kept.** The awareness kind `'plateau'` and the cue names `plateau_taken` / `plateau_lost` keep their names, to avoid churn in the sound manifest and settings. Only player text changed.
- **One loader.** `buildLevel(meta, files.capturePoints)` in `src/world/level.js` parses and validates the file for both sides. The client passes null on a 404 (`src/level/load_level.js`); the server passes null when `existsSync` is false (`server/level_fs.js`). Validation:
  - exactly 2 points, each with numeric x and z, r > 0 and `size: "small"`;
  - each point inside the level;
  - the level must have a capture site.
  
  Errors read "Invalid level: capture_points.json ...".
- **Bot.** See "Bot evidence" below. On levels with three or more points:
  - The bot ranks the points by route time from its base (findNavPath ETA). It sends the heavies to the first point and the lights to the second.
  - The big point wins a near tie (within 10 %, `BIG_TIE`), so both sides behave alike on mirrored maps.
  - A group on a point it owns moves to the nearest enemy point while the enemy scores.
  - When nobody scores and the other group is gone, a group moves to the nearest point the bot does not own.

## Point positions and route lengths

Picked by `node tools/capture_points.mjs` and checked by `node tools/capture_points.mjs --check`; all three pass. Small points are r 8 and the big point is r 12.5. Each ring was checked every 1 m for:
- drivable ground, reachable from both bases;
- dry (0.2 m above the water level), mud at most 64;
- slope at most 0.15, height range at most 1.2 m;
- at least 45 m from the other points.

| Island | Big | North | South |
|---|---|---|---|
| island_01 | (558, 300) | (622, 278) | (498, 326) |
| island_02 | (320, 192) | (326, 98) | (308, 284) |
| island_03 | (225, 140) | (206, 78) | (246, 202) |

Route lengths (metres along the fastest route, with route time) from each base's start point:

| Island | Base 0 to N | Base 0 to S | Base 1 to N | Base 1 to S | Worst difference (limit 5 %) |
|---|---|---|---|---|---|
| island_01 | 519.7 m (65.1 s) | 450.3 m (56.7 s) | 470.6 m (58.2 s) | 542.9 m (67.5 s) | 4.32 % |
| island_02 | 264.2 m (30.7 s) | 241.7 m (30.5 s) | 245.5 m (29.2 s) | 263.4 m (31.4 s) | 1.53 % |
| island_03 | 138.0 m (16.4 s) | 174.8 m (22.0 s) | 175.9 m (20.5 s) | 137.1 m (16.1 s) | 0.65 % |

Route lengths from each base's start point to the big point (this point comes from the level; it is not picked by the tool):

| Island | Base 0 to big | Base 1 to big |
|---|---|---|
| island_01 | 467.2 m (57.4 s) | 496.5 m (60.2 s) |
| island_02 | 259.4 m (31.5 s) | 250.9 m (30.4 s) |
| island_03 | 170.3 m (21.3 s) | 170.1 m (21.3 s) |

Fairness compares each base's near point with the other base's near point (0 to N with 1 to S, 0 to S with 1 to N) and the two sums. Each side has a "near" small point and a "far" small point at mirrored cost.

Route times to [big, N, S] used by the bot:

| Island | Side 0 | Side 1 |
|---|---|---|
| island_01 | 57.4, 65.1, 56.7 s | 60.2, 58.2, 67.5 s |
| island_02 | 31.5, 30.7, 30.5 s | 30.4, 29.2, 31.4 s |
| island_03 | 21.3, 16.4, 22.0 s | 21.3, 20.5, 16.1 s |

## Rule and meter tests

`tests/points.test.js` (new, 11 tests) covers:
- three bars in the order big, north, south;
- independent bars: small in 10 s, big in 15 s;
- contested and empty points stand still;
- `captured` / `lost` carry the index;
- `scoringSide`;
- the meter runs only with 2 or more points, +1 a second, never drains, and fires `scoring` on and off;
- reaching 180 wins at once with reason 'points', in that step;
- holding 2 from the start wins at exactly 180 s, and one step short does not;
- at the clock's end: the higher meter wins even with less health; equal meters go to health, then to a draw;
- a level without the file keeps one bar and the 'plateau' win;
- stats count point-seconds.

Other new or changed tests:
- `tests/level.test.js`: 3 new tests (file loaded, order, validation errors).
- `tests/capture_points.test.js` (new): the committed files pass `checkPair` on every island.
- `capture`, `stats`, `match`, `protocol`, `online_view`, `lobby_bot`, `server_match`, `match_hud`, `moments`, `awareness`, `hints`, `play_overlay` and `bot` were updated for the array of bars and the score.

TDD evidence:

| Test file | RED | GREEN |
|---|---|---|
| `level.test.js` | 3 fail with `level.js` stashed | pass |
| `points.test.js` | module not found (`score.js`) | 11 pass |
| `match_hud.test.js` | missing `markOrder` export | pass |
| `moments.test.js` | 6 fail | pass |

The suite went from 762 to 782 tests: 782 pass, 0 fail.

## Protocol changes (`src/net/protocol.js`)

- `capture` in snap and full is an array of `{owner, progress}`, one per point. Before, it was a single object.
- `score: [s0, s1]` is added to snap and full.
- The full state adds `points: [{x, z, r, size}]`. The page builds its rings from this on a rebuild (`combat.setPoints`).
- The stats field `plateau` is renamed `points`.
- `tests/server_match.test.js` checks that:
  - fulls carry three points;
  - both pages see the same bars;
  - a reconnect restores the bars, points and score.

## Bot evidence

**Bot against bot.** Scratch script, 12 seeds per island, both sides bots:
- Every run: both sides captured a small point.
- No side kept its whole force in the big ring for long. The longest stretch was 42 s; the acceptance test requires under 60 s.
- Matches end between 58 and 280 s, mostly by elimination; there was one points win.

| Island | Side 0 wins | Side 1 wins |
|---|---|---|
| island_01 | 8 | 4 |
| island_02 | 6 | 6 |
| island_03 | 8 | 4 |

**Bot against an idle player**, with the lobby's exact settings (unseeded bot, `ORDER_EVERY` 10, `ORDER_BURST` 4) on island_03:
- as side 0: takes N at 24.6 s and the big point at 32.3 s, scores from 32.3 s, wins on points at 212.2 s;
- as side 1: takes S at 24.6 s and the big point at 32.3 s, wins on points at 212.3 s.

**Live online check** (`?bot=now&debug`, island_03, the player idle): the bot's lights sat on S (247, 203) and the heavies on the big point by 35 s. Owners were `[1, null, 1]`.

An earlier online run seemed to show the bot on the big point only. That server had been started before the final `bot.js` (08:16 against 08:26). After a restart the online bot behaves as in the sim.

**Acceptance test in `tests/bot.test.js`.** On every island, seeds 1 to 4, each side takes a small point, and no side has its whole force in the big ring for 60 s or more. The idle test now expects a 'points' win on island_01, with 2 points taken and at least 5 orders.

## Screenshots (`task-15-shots/`; phone 844 x 390, laptop 1600 x 900)

- `t15-hud-mixed-phone.png`, `t15-hud-mixed-laptop.png`: the sandbox with mixed states. One point is yours, one is the enemy's, and one is partly filled. The conic ring on each mark shows the fill. The meters sit beside the clock. Everything fits at 844 wide.
- `t15-hud-running-phone.png`: your meter running. The "You" pill is lit and the meter breathes. The line reads "You hold 2 points: your score runs".
- `t15-rings-laptop.png`: the three rings on the ground of island_01.
- `t15-ring-north-laptop.png`: a close view of the north ring with a 40 % arc. The first shot had the arc invisible against a light track; the track was darkened (`rgba(var(--black-rgb), 0.45)`).
- `t15-end-early-phone.png`, `t15-end-early-laptop.png`: "You win", with "Your score filled: you held 2 of the 3 points long enough." Score 180 / 62 is the first stats row.
- `t15-end-ontime-phone.png`, `t15-end-ontime-laptop.png`: "You lose", with "Time ran out with the enemy's score ahead." The score is 88 / 131, with the three rings of island_03 behind the card.
- `t15-online-phone.png`: the online duel against the bot on island_03 at about 50 s. The rings come from the full state. The enemy holds the big point and the south point. Their pill is lit and their meter fills. The fps readout at the top right comes from `?debug`, which was needed to read the state.

- `t15-howto-phone.png`, `t15-howto-laptop.png`: How to play. The goal line reads "Destroy every enemy tank, or hold 2 of the 3 points until your score is full." The card "The points" shows a small dot, a large dot and an open circle, labelled "point / Podium / point". The labels do not overlap, and the card fits 844 x 390 with its three-line text. The opening banner shows faintly through the translucent card; that was already so before this task.

## Files changed

Fifty files, +1443 / -406.

- New: `src/sim/score.js`, `tools/capture_points.mjs`, `levels/island_0{1,2,3}/capture_points.json`, `tests/points.test.js`, `tests/capture_points.test.js`.
- Sim and levels: `src/sim/{capture,match,rules,stats,bot}.js`, `src/world/level.js`, `src/level/load_level.js`, `server/level_fs.js`.
- Net: `src/net/{protocol,online_view,online_game}.js`.
- View and UI: `src/render/combat_view.js`, `src/ui/{match_hud,moments,awareness,hints,edge_markers,how_to_play,play_overlay}.js`.
- Comment-only: `src/ui/{sides,health_bars,force_count}.js`, `src/audio/cues.js`.
- Also: `src/main.js`, `style.css`, `index.html`.
- Docs: `README.md`, `art/BRAND.md`.
- Tests: 16 test files and `tests/helpers/level_fixture.js`.

The exported level files are not changed, and no level was rebuilt. Served files stay in the allowed folders.

## Self-review

- **No per-frame allocation in the new code.**
  - `sidesInRing` uses a module scratch array.
  - The HUD keeps `pointMarkInto` / `meterInto` output objects.
  - `awareness` keeps a `Float64Array` of timers; `moments` keeps an `Int8Array` of previous owners.
  - The combat view keeps per-ring arrays and redraws only when an owner, side or step changes.
- **DOM writes happen only on change.** Marks compare `data-holder`, `data-lean` and `--fill` before writing. The meters compare the rounded value.
- **The computer opponent is not announced.** No text names the bot.
- **Phones first.** The HUD fits at 844 x 390 with all three marks and both meters.
- **Accessibility.** The point group has an aria label that names the holders and the score. The meter animation has a reduced-motion fallback.
- **Known shortcut.** The bot's flanking move still exists only on single-point levels. On three-point levels the split over two points replaces it.

## Concerns

1. **island_01's fairness is 4.32 %, close to the 5 % limit.** The half-turn partner did not pass the ground checks, so the tool took the fairest passing cell nearby. The owner may move a point by editing the JSON and re-running `--check`.
2. **Points wins are rare in bot-against-bot play.** Most matches end by elimination well before the clock, so a points win needs a passive opponent. Whether the meter matters in human play is a playtest question.
3. **Brand voice is missing for the new strings.** BRAND.md has rows for them, but the copy is plain. A brand pass may want to reword the lines and the end reasons.
4. **One commit left a test red.** In commit `1482527` (tool and data), one bot test was red until the bot commit `6875c92`. Every later commit is green.

## What the owner must judge in a playtest

- **The 180 s target.** Is it the right length against the 8-minute clock? Holding 2 points from about 30 s wins at about 210 s.
- **Point positions.** Do the small points feel fair and worth the detour on each island? island_01's points are about 450 to 540 m from the bases.
- **The HUD.** Are the three marks and the meters readable on a phone in play, not only in stills? Does the breathing meter draw the eye without nagging?
- **The bot.** Is the split believable and beatable? Moving on while the enemy scores should feel like pressure, not like cheating.
- **The single-point rule.** On a level without `capture_points.json` ('plateau'), the old rule still applies. Is that still wanted?
