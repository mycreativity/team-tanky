# Task 05: Interface sounds and haptics (report)

Branch `feat/polish`. Commits: 3b49041 (the task), 8918bb5 (owner's ambience/engine picks, requested mid-task).

**I could not hear any sound.** Choices come from the acoustic design below and ffmpeg measurements.

## What was built
- `src/audio/cues.js` (pure): cue table, repeat guard (100 ms per cue), select rule, event / clock mapping. `src/ui/haptics.js`: `navigator.vibrate` wrapper following the `haptics` setting.
- `tools/audio/synth.mjs`: offline synthesis (tones with partials and glide, seeded noise). `sounds.mjs` got `synth` layers, peak targets (clicks are shorter than R128's 400 ms window, so LUFS cannot be measured: true peak is the target), `keep` (no start trim for multi-note phrases) and a damped, best-try loop (a peak is not linear after AAC; one file oscillated between -4.4 and -7.6).
- Engine: sounds on the interface bus skip the voice budget, the repeat guard and variation; `audio.fadePhrases(s)` fades interface sounds longer than 1 s.
- Wiring (online and sandbox): taps (`select`, `move`, `attack`, `refused`), [All], `onRefused`, events (`captured`, `destroyed`), clock (last minute, end card), a document click listener for buttons (not [All]), `fadePhrases` on both Rematch paths. `createSceneSync` takes `onEvents`. `?debug`: `tanky.cues`.
- Sound board: cue rows (two candidates each), [Cues in turn], haptic buttons (only where vibrate exists).

## Cue API (task 08)
`cues.fire(name)`, `select(ids)`, `onEvents(events, side)`, `clock(time, result, side)`, `fadePhrases()`. Names: select move attack refused button plateau_taken plateau_lost tank_lost last_minute win lose draw. Documented in the header of `src/audio/cues.js`. Task 08 must not call `clock` again for the same result (it already fires win/lose/draw with the end card, once per match).

## Haptics
tick [15], double [15,70,15], long [45] ms. Select/move/attack: tick. Refused: double. Plateau taken/lost, tank lost, win/lose/draw: long. Button, last minute: none. iPhone Safari has no API: sound only (README says so).

## Sounds (all synthesised here; no third-party material; nothing in art/sources beyond a note)
Default `a`, alternative `b`. Clicks: peak -6 dBTP (last minute -12), manifest gains 0.5-1.0 so they sit under combat. Phrases: -21 LUFS. File lengths measured with ffprobe.

| Cue | a (default) | b | length a/b s | KB a/b |
|---|---|---|---|---|
| select | wood tick (1.25 kHz wood partials + bandpassed noise) | relay click (HF noise + 2.6 kHz) | 0.04/0.02 | 1.5/1.3 |
| move | wooden note 233 Hz | radio blip 262 Hz, low-passed | 0.26/0.18 | 2.7/2.2 |
| attack | firm wooden note 330 Hz + knock | muted bell 392 Hz | 0.23/0.25 | 2.5/2.7 |
| refused | door knock 150 Hz | dull thunk 200->120 Hz | 0.11/0.14 | 1.9/2.0 |
| button | plain click | soft key | 0.02/0.03 | 1.3/1.3 |
| plateau taken | two mallet notes up (E4 B4) | radio tones up | 0.53/0.42 | 5.3/4.4 |
| plateau lost | two mallet notes down | radio tones down | 0.58/0.47 | 5.3/4.7 |
| tank lost | low thud note 147->110 Hz | metal clunk | 0.31/0.31 | 2.7/2.9 |
| last minute | soft bell 740 Hz | radio tone with tremolo | 0.71/0.52 | 5.4/4.0 |
| win | mallet arpeggio C-E-G-C into a chord | radio fanfare | 2.28/1.77 | ~22/18 |
| lose | mallet notes down into A minor | radio descent | 2.66/1.97 | 22/18 |
| draw | mallet open fifth | radio two-tone, open fifth | 2.15/2.01 | ~19/19 |

Defaults total about 91 KB; all candidates about 170 KB. Phrases are 64 kbps. Phrases b come in just under 2 s, so a is nearer the "two to three seconds".

## Audio budget
Ambience + engines (owner's picks, b) about 402 KB plus cues 91 KB = about 493 KB of the shared 1 MB. Manifest total 787 KB (combat 294 KB).

## Picks commit (8918bb5)
sea, wind, bed, engines set to `b` with the owner's gains (already equal), other candidates, their m4a, 6 unused sources and their README rows removed; board rows follow from `candidates.json`. `--check`: identical (46 files). Soundscape uses manifest names, so no code change. A stale board pick stored in the owner's localStorage for a removed letter would not play: tap a letter once.

## Tests and TDD
RED: `cues`, `haptics`, `audio_synth` test files failed with module not found; `online_view` onEvents test failed 1. One synth test failed first (glide measured against decay, fixed with a `glide` field). GREEN: 19 new + 1. `npm test`: 711 tests, 710 pass; only the known timing test "base to base is found quickly" fails.

Browser (Playwright, real clicks, `?sandbox&debug`): before the tap, plays are false; after a map tap `cue_select`, `cue_win`, `cue_tank_lost` start; with 20 combat voices playing, an interface cue still starts. Headless synthetic events log the right vibrate patterns ([15] select, [15,70,15] refused, [45] win, none for the menu button). Console: only the favicon 404. Shots: `task-05-shots/board-laptop.png`, `board-cues-laptop.png` (the sound board; no game screen changed).

## Self-review / concerns
- Not done in a real match: online refusal and plateau events were verified by unit tests and code reading, not live. Sandbox order paths use the same cues object.
- A deselect (tapping the only selected tank) is silent; spec lists no cue.
- The first button click after the page loads (before any tap unlocks audio) is silent.
- A rematch that moves the page to another island reloads and cuts the phrase.
- Cues from stale events after the page was hidden are not muted (the engine's 600 ms quiet applies only to combat).
- Haptic tick of 15 ms may be too weak on the OnePlus 7.

## Owner must judge
By ear on `?sounds`: pick a or b for each of 12 cues (no comic boing; clicks wood/metal/radio; phrases not silly); relative level of cues against combat; the phrases' length and mood (lose/draw not sad-trombone). On the phone: whether tick/double/long are felt and distinct (buttons on the board), whether select taps feel immediate, [All] one cue, double-tap one cue, Rematch fading the phrase, and iPhone silence of haptics.
