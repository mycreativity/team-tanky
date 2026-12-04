# Task 02: Audio engine (report)

Branch `feat/polish`. Spec: `docs/polish/02-audio-engine.md`.

## What was built

- **`src/audio/mix.js`**: the pure core. It has no Web Audio and is tested in Node.
  - `place(x, z, focusX, focusZ, viewWidth, out)` returns `{gain, pan, cutoff}`.
    - In view the gain is 1, and pan is the screen x scaled to ±0.8.
    - Outside the view, gain = 1 / (1 + 1.5 d), where d is the distance in view widths past the view's edge. The view's half-depth in z is 0.3 of the view width.
    - The gain is 0 (not played) beyond 6 view widths.
    - Zoom: from 60 m to 350 m of view width the gain drops to 0.5 and the low-pass cutoff falls from 18 kHz to 3 kHz. Distance also lowers the cutoff.
  - `createVoices(max)`: fixed slots, with `start(name, gain, now, endsAt, handle)`, `evicted`, `release(handle)` and `count(now)`.
    - When the slots are full, the quietest voice gives way; among equals, the oldest.
    - A new sound quieter than every playing voice is refused.
    - Repeat guard: one name is not started twice within `REPEAT_MS` (40 ms).
    - `VOICE_BUDGET` is `{phone: 16, other: 24}`.
  - `vary(seed, variants, out)` returns `{index, rate, gain}`. It uses `hash2` from `sim/rng.js`. The rate varies ±5 % and the gain ±12 %.
  - `parseManifest(json)` returns `{sounds: Map, problems: []}`.
- **`src/audio/engine.js`**: the thin Web Audio layer. The API that tasks 03 to 05 use is documented in its header:
  - `createAudio({phone, settings})`
  - `audio.unlock()`: makes the one AudioContext. Call it synchronously inside a gesture. It also plays a silent sample, for older iOS.
  - `audio.load()`: fetches the manifest and the files in the background. It is called after the first frame. The files are decoded once the context exists.
  - `audio.play(name, {x, z})` and `audio.play(name)` return true when the sound started. They skip silently when the sound is not loaded, the context is not running, the page is hidden, the repeat guard blocks, or the budget is full.
  - `audio.loop(name)` returns `{setGain(v), stop()}`. It fades in and out over 30 ms. Loops are outside the voice budget. Before the sound is loaded or unlocked, it returns a handle that does nothing.
  - `audio.setListener(x, z, width)`, `audio.onEvents(events)`, `audio.voices`.
  - Graph: source → (low-pass → stereo panner, world sounds only) → gain → bus (`effects`, `ambience`, `interface`, `music`) → master → DynamicsCompressor limiter (−3 dB, ratio 20, knee 0, attack 2 ms) → output.
  - The master follows `sound`² and the ambience bus follows `ambience`². Both change live with a 30 ms ramp, and a slider at 0 gives exactly 0.
  - When the page is hidden the context is suspended. When it shows again, and on any later pointerdown or pointerup, it is resumed (iOS can be left 'interrupted').
  - `play` starts nothing unless the context is running, so nothing is queued.
  - Event map: `shot` → `shot`. Task 03 extends `EVENT_SOUNDS`.
- **Manifest** `assets/audio/manifest.json`: `{sounds: [{name, files, bus, gain?, loop?}]}`. `files` are the variants, so there is no separate `variants` field. One entry: `shot` → `placeholder_shot.m4a`.
- **Placeholder** `assets/audio/placeholder_shot.m4a` (6.5 KB, AAC): a 0.3 s noise burst over a 70 Hz thump. It was made in Node and converted with `afconvert`, nothing was downloaded, and it is recorded in `art/sources/README.md`.
- **Wiring**
  - `createSceneSync` (`online_view.js`) takes an optional `audio` and hands it the same `f.events` list.
  - `online_game.js` takes `audio`, unlocks in `onPlay` and `askRematch`, and passes `audio` to the scene sync.
  - In `main.js`:
    - creates the engine with `{phone}`;
    - calls `setListener` every frame, before `play.frame`;
    - calls `load()` after the first frame;
    - unlocks in the match HUD's `onRematch` and on a tap on the map;
    - the sandbox calls `audio.onEvents(play.events)` next to the combat view;
    - `tanky.audio` exists under `?debug`.
- `server/static.js`: MIME types `.m4a` audio/mp4 and `.mp3` audio/mpeg (not gzipped).
- README "Sound" section, including the silent-switch note, and a row in `docs/cost-log.md`.

## Tests

- `tests/audio_mix.test.js`: 8 tests covering placement (in view, left and right, far off, behind, silent beyond 6 widths, distance dulling), the zoom fall-off, the voice budget (quietest, then oldest, refusal, expiry), the repeat guard, release, variation, and the manifest.
- `tests/online_view.test.js`: the audio gets the same event list, and leaving out audio is fine.
- `tests/server_static.test.js`: the `.m4a` and manifest MIME types.
- Full `npm test`: 662 tests, 661 pass (after fix round 1: 663, 662). The only failure is the known timing test "base to base is found quickly".

TDD evidence:

- `audio_mix.test.js` was RED first (module missing), then GREEN.
- One placement test failed against the first implementation: it used a 100 m view, where the zoom fall-off already applies. I changed the test to a 50 m close-up view, since that is what "full level in view" means.
- `online_view` was RED (1 failure: the audio was not called), then GREEN.
- `server_static` was RED (`application/octet-stream` instead of `audio/mp4`), then GREEN.

## Browser checks

Done with Playwright Chromium on the Mac, against `PORT=8091 node server/main.js` (port 8080 was taken by gvproxy).

- Before any tap, `tanky.audio.play('shot')` returned false and voices were 0. The console had no audio messages, only the existing favicon 404.
- After a tap on the map (sandbox):
  - An unplaced play returned true.
  - Three placed plays in the same moment returned `[false, false, false]`: the repeat guard, as intended.
  - A sound 10 km away returned false (out of range).
- Online with `?bot=now`: play returned false before [Play] and true after the tap on [Play].
- Hidden page, simulated by overriding `document.hidden` and dispatching `visibilitychange`:
  - While hidden, `play` and `onEvents` started nothing (voices 0).
  - After showing again, play returned true.
- Settings: `setSetting('sound', 0)` and changes to `ambience` worked live without errors. `loop` / `setGain` / `stop` and a double `stop` raised no errors.
- Full battle (`tanky.sandbox.fight`, 10 tanks, 12 s, 40 shots):
  - `audio.onEvents` took 12 ms of main-thread time in all.
  - Frame interval: 56.5 ms mean with sound against 59.6 ms without. That is the same within noise; the frames are slow because this Chromium renders in software.
  - Peak voices: 2.
  - Recorded in `docs/cost-log.md`.

Not verifiable here: the sound actually coming out, clipping measured at the output, and phones.

## Self-review and deviations

- **Unlock on a map tap as well as [Play] / [Rematch]** (a deviation). The sandbox has no [Play]. More importantly, when [Play] picks another level the page reloads onto the match's level (`net/levels.js`), and that new page was never tapped, so it would be silent until [Rematch]. A tap on the map is a valid gesture and the player taps the map anyway.
- `files` doubles as the variants list. The spec named "files" and "variants" separately.
- Loops do not count against the voice budget, so ambience is never cut by blasts. The manifest's `loop` flag is stored but `audio.loop()` loops any sound.
- Levels are squared from the sliders, so the slider is heard as even steps. The spec did not say linear.
- Per frame: `setListener` writes 3 numbers. `onEvents` returns at once while the context is not running, and loops the given list without copying it. Each sound allocates its Web Audio nodes and one small `{source, gain}` handle.
- `navigator.audioSession` is not set, so the silent-switch behaviour stays as the platform has it (noted in the README).

## Concerns for later tasks

- **Seamless loops (task 04).** Seamless looping depends on AAC encoder padding. Both Safari and Chrome should trim the priming through the m4a edit list, but I could not test this without real loop files. If a gap is heard, add `loopStart` / `loopEnd` to the manifest entry or a crossfade in `loop()`.
- `loop()` (since fix round 2 it can be called before the tap) has no pitch or position yet. Task 04's engines will need `setRate` and maybe a pan; add them to the handle.
- `EVENT_SOUNDS` in `engine.js` is the place for task 03's event table. A shooter's kind would need a lookup there.

## What the owner must judge (on the phones)

1. **iPhone 16 and OnePlus 7.** Open the game, tap [Play] (with `?bot=now`) and watch a firefight:
   - shots are heard;
   - they are panned left or right by their place on the screen;
   - they are quieter with the camera elsewhere and duller zoomed out.
   - Silent switch off on the iPhone.
2. **Lock and unlock** during a match: no burst of missed shots, and the sound works again.
3. **Sound slider** in the menu: at 0 everything is silent, and changes are heard at once.
4. **The frame rate in a full battle** on the phones, with "Show frame rate" on, compared with sound at 0 or no tap.
5. **Two deviations to accept:**
   - The map tap also unlocks audio.
   - The placeholder thump is only a test sound.

## Fix round 1 (from the controller's pre-report check)

- **The repeat guard keeps the loudest, not the first.**
  - Before: inside the 40 ms window every repeat of a name was refused. A far shot that came first in a frame's list could hide a loud shot on screen.
  - Now: a louder repeat takes over the earlier voice's slot, and the earlier voice is evicted (stopped with a 30 ms fade). A repeat that is quieter or equal is still refused.
  - New test in `tests/audio_mix.test.js`. RED: 1 failure with the old `mix.js` (stashed). GREEN: 9 of 9.
- **The first frame back stays quiet.**
  - `online_view.js` hands out the last 0.5 s of effects on the first frame after the page shows again.
  - The engine now ignores `onEvents` for 600 ms after a `visibilitychange` to visible, so not even one stale shot plays.
  - Browser check (simulated hide and show, sandbox): voices were 0 while hidden, 0 for events 150 ms after showing, and 1 for events 850 ms after.
  - A near shot played right after a far one that was out of range still started.
- **Budget under stress.** The battle peaked at 2 voices, because the placeholder is 0.3 s long and the repeat guard applies. The budget logic is therefore proven by the Node tests only. Task 03's longer sounds are its real test.
- **Another worktree touched.** The Playwright tool wrote its logs to `.playwright-mcp/` in the main worktree (`team-tanky`), which is its working folder. I removed that folder after each session; nothing else there was touched.

## Fix round 2 (task review)

1. **A Promise was allocated on every frame.**
   - Cause: `audio.load()` was `async` and `main.js` calls it on every drawn frame.
   - Fix: `load()` is now a plain synchronous guard (`if (loading || !get) return; loading = true; fetchAll();`). The fetching moved into an inner `async function fetchAll()`. A frame now costs one boolean check.
2. **`loop()` before the tap or before decoding stayed silent forever.**
   - `loop(name)` now always returns a live handle `{setGain(v), stop(), playing}`.
   - Until the context and the buffer both exist, the handle waits in a `waiting` set and remembers its gain. It starts by itself (with a fade-in at the remembered gain) when its buffer is decoded. Decoding only happens once the context exists, so that covers both the tap and the file arriving.
   - `stop()` before that cancels it.
   - `NO_LOOP` is gone. The logic is a few lines in `engine.js` (`startLoop`, `startWaiting`), so it has no separate pure module.
   - Browser check, Playwright on `?sandbox&debug`:
     - A loop asked for before any tap, given `setGain(0.3)`: `playing` stayed false for 1.5 s.
     - A second loop stopped before the tap: never started.
     - After a tap on the map: the first loop played and the stopped one did not. `stop()` set `playing` to false.
     - A loop asked for after the tap played at once.
     - The console showed only the existing favicon 404.
3. Comments:
   - `main.js`: a map tap also unlocks.
   - `tests/audio_mix.test.js`: the comment now matches the "distance dulls" check.

Commands and output:
- `node --test tests/audio_mix.test.js tests/online_view.test.js`: 19 tests, 19 pass.
- `npm test`: 663 tests, 662 pass. The only failure is the known timing test "base to base is found quickly".
