# Deferred findings from the polish run (tasks 01–10, 15)

Small findings from the task reviews and the final review that were left open on purpose. None blocks play. Pick them up with tasks 11–14 or when the owner's sound picks arrive.

## Waiting on the owner
- Task 05 interface cue picks: apply them in `tools/audio/sounds.json` and remove the unchosen candidates (about 517 KB).
- Phone audio budget: 23 sources against a budget of 16 (task 04). Measure on the OnePlus 7 before changing anything.

## Interface (tasks 11 and 14)
- The opening banner overlaps the top hint and the moment line in the first 3 s (`style.css` banner against `#hint.hint-top`).
- The sheet switch sizes, the `#loading-retry` height (52px) and the focus ring after a tap use literal values instead of `var(--tap)`.
- The "Show hints again" switch also turns hints on and off (`how_to_play.js`).
- Hints: the `refused` flag latches while hints are off (`hints.js`).
- Edge markers: `getBoundingClientRect` runs after a resize; a merge across kinds hides the lower count; the hot path uses `for…of`.
- After a reconnect into an ended match, the end card waits 1.2 s.
- The end card floors the meters, so a win by less than 1 s shows equal scores.

## Audio
- Engine (`src/audio/engine.js`): nodes are built before the budget check; `setTargetAtTime` has no cancel after a ramp; the `startWaiting` warning is misleading; `new URL` sits outside the try; there are no Node tests for the engine or for pending loops.
- Cues: a double tap with one tank of a kind plays two select cues; the rematch fade runs twice; an island move cuts the phrase; the first click is silent before loading.
- Sound board (`?sounds`): the status timer never stops on a decode failure.
- `tools/audio/sounds.mjs` rewrites `manifest.json` and deletes any `.m4a` that is not listed, and its header has no warning about this.

## Other
- Settings: `key in` accepts `toString` (`Object.hasOwn` would not); there is no test for a `localStorage` that throws.
- Loading: `expectSizes` adds one round trip before the first fetch.
- Bot: both groups can go to the same enemy point. This is not documented.
- `tests/capture_points.test.js` recognises the fairness warning by its message prefix. Rewording that message in `tools/capture_points.mjs` turns the warning back into a failure.
- `art/brand`: 9 font families (3.6 MB) are not used.
- ~~Group moves (task 18): a tank parked on its slot never gives way within 15 m of the arriving tank's slot, so after uphill slowing a heavy in the Tableland gully can stop up to 15 m short.~~ Done in issue #56: a held tank swaps slots with a parked tank of the same group order (`src/sim/match.js` swapSlots); `tests/island_01.test.js` now wants every tank within 2 m of a dealt slot.
- ~~Balance (task 19): heavies holding at 70 m win about 50 %, not the brief's >60 %; it needs heavy range about 75 m, which breaks the capture rings' out-of-range rule (owner's call). `RULES.dodgeSpeed` 9.1 is typed in, not derived from the light's speed. `tests/balance.test.js` checks 30-70 % at 50 m (goal 40-60 %) for seed noise. `tools/balance.mjs` imports a test helper and has no `--baseline` switch.~~ Issue #57: `dodgeSpeed` is derived (grass speed x the light's speedFactor, still 9.1); `tools/balance.mjs` has `--baseline <file.json>` and imports `tools/level_fixture.js` (moved from `tests/helpers/` with `png_node.js`); `tests/balance.test.js` runs the equal-money cases over 100 seeds and checks 40-60 % at 50 m. Re-measured over 100-200 seeds, holding heavies at 70 m win about 37-44 %, not 50 %; a range change is still the owner's call.
- `node tools/capture_points.mjs --check island_01` reports route fairness 14 % against 5 % (found in task 19; it only warns).
- Bot (task 20): a bot light sent to a small point can stand idle about 7 s, because every spot in the small ring lies inside the 6 m zone the bot then avoids.
- Salvage step 1, task 4: `src/render/tank_view.js` ~661 allocates a wreck object and two pose results per towing tank per frame (bounded by salvage tanks); reuse a scratch object. A full `tools/blender/kit/tanks.py` run rendered the salvage check images solid magenta and spoiled `assets/ui/tank_light.png` (likely headless EEVEE state after many renders, not the model code); build one kind with `--only <kind>`. `render_ui` re-renders every kind's buy picture.
- Bot vs bot on island_03 favours side 0 (about 60 % over 200 seeds); not fixed in salvage step 1. `cue_plateau_taken` in `tools/audio/sounds.json` has no user any more (`cue_plateau_lost` is the HQ-hit cue). The capture-point work above is superseded by the base-kill rules.
