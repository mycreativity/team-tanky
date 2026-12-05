# Task 08 report: Match start and end moments

Branch `feat/polish`. Commits: `8d909e1` (statistics in the rules), `225a4a6` (protocol and online view), `478a1a6` (moments, end card, waiting mark), `c82b157` (end-card colours per side, compact phone card, README), plus the commit with this report and the shots.

## What was built

- **Statistics in the rules** (`src/sim/stats.js`, wired into `src/sim/match.js`).
  - `match.stats` holds `[side 0, side 1]`, each `{destroyed, lost, shots, hits, plateau}`.
  - `tallyStep(match, from)` runs at the end of every `stepMatch`. It reads the events that step added, so it counts exactly what the page is told:
    - `shot` adds one shot for the shooter's side.
    - `hit` adds one hit for the side opposite the struck tank's side. A shell that was a hit at launch but strikes a wreck still counts as a hit.
    - `destroyed` adds one lost for the victim's side and one destroyed for the other side, counted from the victim. One side's destroyed therefore always equals the other's lost.
    - Plateau: `SIM_DT` for the side that owns the plateau (by capture.js `owner`) after the step.
  - The statistics freeze with the result, because a step does nothing once there is a result.
  - `combat.js`, `capture.js`, `rules.js`, `match.result` and the `ended` event are unchanged. About 20 existing tests compare those objects exactly, so the statistics are a separate field.
- **Protocol** (`src/net/protocol.js`).
  - Every full state now carries `stats` (plateau rounded to 1/1000).
  - The `ended` event in the snap that ends the match also carries `stats`. The lobby sends the deciding steps' events in a final snap (`snaps()` when the result is set), so that event is the carrier. Other snaps are unchanged.
  - A match without statistics encodes `null`.
  - **Backward tolerance:** an older server sends no `stats`. The online view then gives `stats: null` and the end card leaves the table out. An old page ignores the extra fields.
- **Online view** (`src/net/online_view.js`). `stats` comes from the last full state or from the `ended` event, is cleared with the match, and is given out in `frame()`.
- **Moments model** (`src/ui/moments.js`, pure). `createMoments().update(t, capture, side, result)` returns the same `{banner, line, seq}` object every frame, so it allocates nothing.
  - **Banner:** shows while match time is under 3 s and there is no result. It is driven by match time, not by events, which handles these cases:
    - A reconnect or late join in the middle of a match arrives with a later time and sees no banner.
    - A rematch (also one held while pages move to another island) starts at t = 0 and opens again.
    - The sandbox, the online match and a match against the computer all take the same path.
  - **Lines:**
    - `held` when the owner becomes you, `lost` when it becomes the enemy, and `lastMinute` when the clock passes 60 s left.
    - One slot: the newest line replaces the older one. `seq` counts the lines so the view can restart the fade.
    - The model takes silent note of where things stand on the first frame, after a reconnect, on a new match (the clock went back more than 1 s) and on a side switch, so nothing that happened earlier is announced.
    - The result clears the line.
  - `endStats(stats, side)` gives the table rows.
  - `TEXTS` holds every string, so task 11 can swap them in one place.
- **DOM** (`src/ui/match_hud.js`).
  - A new layer `#match-moments` (z 17, no pointer events) holds the banner (upper middle, 30 % from the top) and the turn line (`top +58px`, just under the HUD).
    - The layer is separate from `#match-hud`, so the HUD's box (an edge-marker keep-out, measured only on resize) never changes.
    - `syncMatchHud` hides the layer together with the HUD.
    - The banner fades with a CSS transition. The line fades with a CSS animation, restarted by swapping two identical keyframes (`data-run` a/b, as task 07's pulse).
    - The DOM is written only when the banner state, the line `seq` or the side changes.
  - The end card has a statistics table under the reason: you on the left and the enemy on the right, column marks in each side's colour, and 0 shots shown as "–".
  - The card appears **1.2 s** after the result (`END_DELAY_MS`; a destroyed tank's fireball lasts up to 0.8 s).
    - The delay is a `setTimeout`, not a frame check, because frames stop once the smoke is gone.
    - `shownAt` (the 0.7 s [Rematch] arming) starts when the card actually appears.
    - The timer is cancelled if the result goes away, and a side switch does not restart it.
    - The backdrop keeps `pointer-events: none`, so the map stays pannable around the card.
  - A `max-height: 430px` rule tightens the card on phones.
- **Waiting screen** (`src/ui/play_overlay.js`, `style.css .play-wait`).
  - The waiting card model gets `wait: true`, except while reconnecting.
  - The mark is a short dash that moves to and fro on a faint track (CSS, 1.6 s, alternate). It never fills, so it says nothing about when or whether anyone joins.
  - `prefers-reduced-motion` stops it.
  - The text is today's: "Waiting for the other player…".
- **Wiring:** `hudArgs.stats` in the sandbox (`match.stats`) and online (`f.stats`).
- **Debug hook:** `tanky.moments.state` (`?debug`). Every state can already be reached through the existing sandbox hooks (`rematch`, `place`, `skip`, the side switch), so I added no forcing hook.
- **Other changes:**
  - `#hint.hint-top` moved from +64 to +92 px, so it sits under the turn line instead of on it.
  - New tokens: `--dur-banner`, `--dur-line` and `--dur-wait`.
- **README:** a new section, "Match start and end moments".

## Texts and their source

| Where | Text | Source |
|---|---|---|
| Banner, side 0 | Bluejackets · west bay | BRAND.md "opening, west" |
| Banner, side 1 | Brood · east massif | BRAND.md "opening, east". The rust tanks stand in for the Brood (BRAND.md). |
| Goal | Knock them out, or hold the Podium. | BRAND.md "goal" |
| Line, you take the plateau | You hold the Podium! The crowd goes wild. | BRAND.md "plateau taken" |
| Line, the enemy takes it | The Podium changes hands! | BRAND.md "plateau lost" |
| Line, last minute | One minute left | the brief (not in BRAND.md) |
| Table | You / Enemy, Tanks destroyed, Hit rate, Time on the plateau | plain: the brief, and today's HUD labels |
| Waiting | Waiting for the other player… | unchanged (the brief: "the text as today") |

The end card's title and reason are unchanged ("You win", and so on); they belong to task 11's reskin. No string mentions the computer; a test checks the table for "computer", "bot" and "ai".

## Tests and TDD evidence

- **RED:**
  - `tests/stats.test.js` failed with `ERR_MODULE_NOT_FOUND src/sim/stats.js`.
  - The new protocol and online view tests failed, 2 of 17.
  - `tests/moments.test.js` failed with `ERR_MODULE_NOT_FOUND src/ui/moments.js`.
  - The waiting-mark test failed, 1 of 6.
- **First GREEN run of stats:** one failure. The scripted duel was over in 12 s, before the 15 s capture, so the "side 0 held the plateau" assertion failed. That was a fault in the test scenario, not in the code. I moved side 1 out of range and delayed the attacks until 20 s. The scripted duel now ends in 36.6 s with stats `[{destroyed 3, lost 0, shots 12, hits 7, plateau 21.67}, {0, 3, 13, 6, 0}]`.
- **Lobby test:** the new `tests/lobby_bot.test.js` case passed on its first run, because the protocol was already done. It is an integration check: two players get the same `stats` on their ending snaps, and a reconnect's full state carries them.
- **What the 16 new tests cover:**
  - The statistics against an independent count from the event stream, through a scripted duel with real combat and capture.
  - The brief's invariants: destroyed equals the other side's lost, hits are at most shots, and the plateau seconds of both sides are at most the match time.
  - The statistics freezing after the result, and determinism by seed.
  - The sandbox mode counting the same way.
  - The encoding in full states and on the ending `ended` event (identical for both sides), and `null` from an older server.
  - The online view taking them from the snap, from a reconnect's full state, and clearing them.
  - The banner per side, at 2.95 s and at 3 s, never with a result, and none for side null.
  - No banner and no line on a mid-match reconnect.
  - Every line, replacement, last minute once, the result clearing the line, side 1's view, rematch and side switch priming silently, and no allocation.
  - `endStats` from both sides, including "–" for 0 shots.
  - The waiting model.
- **Full suite:** `npm test` gave **761 tests, 761 pass** (the baseline was 745, all passing).

## Files changed

New:
- `src/sim/stats.js`
- `src/ui/moments.js`
- `tests/stats.test.js`
- `tests/moments.test.js`

Changed:
- `src/sim/match.js`
- `src/net/protocol.js`
- `src/net/online_view.js`
- `src/net/online_game.js`
- `src/ui/match_hud.js`
- `src/ui/play_overlay.js`
- `src/main.js`
- `style.css`
- `README.md`
- `tests/protocol.test.js`
- `tests/online_view.test.js`
- `tests/lobby_bot.test.js`
- `tests/play_overlay.test.js`

## Screenshots (`task-08-shots/`, phone 844 x 390 and laptop 1600 x 900)

Taken with headless Chrome. Port 8080 is taken on this Mac, so the game server ran on `PORT=8094`; it is stopped, killed by PID. There was no `.playwright-mcp/`.

- **Opening banner:**
  - `t08-opening-west-*`: sandbox, "Bluejackets · west bay" in blue over the goal, clear of the HUD, the hint line and the buttons.
  - `t08-opening-east-*`: after the side switch, "Brood · east massif" in rust, with your own pips rust on the left.
  - `t08-online-opening-*`: a real online `?bot=now` match. The banner shows at 10:00, and nothing on screen says the other side is the computer.
  - `t08-online-midjoin-laptop`: shot by accident and kept. A second page tapped Play while the bot match from the previous shot was running, so it took over the bot's side in the middle of the match. As intended, it shows **no banner** (live evidence for the reconnect rule).
- **Turn lines:**
  - `t08-line-held-*`: real capture through `place` + `skip(16)`. The HUD's "You" pill is filled, and the line sits under the HUD.
  - `t08-line-lost-*`: the same with the enemy.
  - `t08-line-minute-*`: `skip(541)`.
- **End cards:** each shot was taken 2.2 s after the result.
  - `t08-end-fight-*` (win) and `t08-end-lose-*` (the same fight, seen from side 1 by the side switch): real statistics from `fight()`. The win side reads 5 destroyed, 71 %, 0:00 against 4, 53 %, 0:00, and the lose side shows it mirrored. Column marks are in each side's colour.
  - `t08-end-draw-*`: a draw on time, 0 shots, so the hit rate reads "–".
  - **Fit check:** `t08-end-draw-choice-*` is the draw card (its reason wraps to two lines) with a Large / Small / Tiny row added by the eval to `.match-end-card`. The row uses the same element and class as the online `syncEndChoice`. On the phone the card spans y 55 to 335 of 390 with no scroll: it fits, with its top edge just under the HUD.
  - An eval also checked the delay: the card was still hidden 0.4 s after the result and shown by 2.2 s.
- **Waiting:** `t08-waiting-*`: the card with today's text and the progress mark.

## Self-review

- **Per frame:**
  - The moments update allocates nothing.
  - DOM writes happen only on change.
  - The end table is rebuilt only when the result, side or stats object changes.
  - The sim's `tallyStep` loops by index. `sideOf` is a linear search over at most 10 tanks, run only on shot and hit events.
- **No canvas frames are forced:**
  - The banner and line are CSS.
  - The end-card delay is a timer that writes `hidden` and requests no frame.
  - The progress mark is CSS.
- **No double cues:** I call no cue anywhere.
  - Task 05 already fires plateau_taken, plateau_lost and last_minute from the events and the clock, and win/lose/draw on the first frame with the result.
  - The end phrase therefore starts with the result, 1.2 s before the card appears. I left this alone rather than delaying the cue, which would need a timer in the cue path, and the phrase (2 to 3 s) still plays over the card.
- **The rules are untouched:** `src/sim/rules.js` is unchanged.
- **Determinism:** the statistics are counted from deterministic events, so the server and the sandbox agree, and a same-seed test checks it.
- **Known edges:**
  - A player who reloads in the first 3 s of a match sees the rest of the banner. The rule is match time, by design.
  - The online `t` is interpolated 100 ms behind, so the banner online lasts about 3 s plus the hold.
  - The turn line (+58 px) and the overlay's "Reconnecting…" banner (+56 px, z 31) can overlap if a line fires while the connection is lost. The reconnect banner sits on top.

## Concerns / what the owner must judge

1. **Mixed vocabulary.** I followed the instruction to use BRAND.md's strings where it has them. The goal and the two plateau lines therefore say "the Podium", but the Podium does not exist in the game yet. The HUD, the end-card reasons and the table say "plateau", and the plateau line "The Podium changes hands!" also shows when the enemy takes a neutral plateau. The other option is the brief's plain strings ("Destroy the enemy or hold the plateau", "You hold the plateau", "The enemy holds the plateau"). Switching is a three-line change in `TEXTS` (`src/ui/moments.js`). Owner's call.
2. **Fixed "west bay" / "east massif".** All three islands have the bay base west of the massif, so the side names are fixed per side rather than derived from base positions. A future island with the bay in the east would need a change.
3. **Timings:** the banner shows for 3 s of match time, the line for 4 s, and the end card waits 1.2 s. These are builder's choices.
4. **Banner position:** 30 % from the top, so it partly covers the top of your start block for 3 s. It does not block taps.
5. **Not tested in a browser:**
   - a real rematch on another island (the banner after a reload during the hold);
   - a real reconnect at the end;
   - an online end card with the server-driven island choice.

   These paths are covered in Node (online view, lobby) and by the match-time rule. The phone fit was checked with an injected choice row.
6. **Task 11:** the glass, lime and team-glow styling of the banner, line and table is left for the reskin. They use the current tokens.

## Fix (found in the final self-check): stale turn line after a mid-match reload

- **Bug:** on page load, `syncMatchHud` called `hud.update` with `side: side === 1 ? 1 : 0` while the player was not yet seated. That primed the moments model as side 0 at t = 0. When the full state of a running match then came in (side 0, holding the plateau, last minute), the model treated it as a change and showed "You hold the Podium!" and "One minute left" for things that had happened before the reload. Side 1 escaped, because its side switch re-primes.
- **RED:** a new test in `tests/play_overlay.test.js` forwards the fake HUD's `update` to a real `createMoments()`, calls `syncMatchHud` unseated, then sends one frame at t = 570 with owner 0 and side 0. It failed with line `held`.
- **Fix:** the hide call now passes `side: null` (`src/ui/play_overlay.js`). The model un-primes without a side.
- **GREEN:** `npm test` gave 762 tests, 762 pass. In the browser, an online `?bot=now` page still shows the opening banner at the start (`{"banner":true}`).
