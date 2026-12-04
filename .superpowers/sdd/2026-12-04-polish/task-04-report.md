# Task 04: Ambience and tank engines (report)

Branch `feat/polish`. Spec: `docs/polish/04-ambience-and-engines.md`.

**Plainly: I could not listen to any of this.** Sources were chosen from titles, descriptions, durations, level statistics and spectra; loops were checked by measurement (seam, crossfade level, decoded length). Whether the sea sounds like sea and the engines like tanks is for the owner, on `?sounds`.

## First: the owner's combat picks (separate commit 1c0e71e)

Commit "audio: owner's combat sound picks; unchosen candidates removed": `sounds.json` now has only the picked candidate per sound (picks shot_light b, shot_heavy b, hit_armour a, hit_wreck b, miss_land a, miss_water a, destroyed a; gains as sent, which equal the file's), the 19 unchosen .m4a files are gone, 11 unused sources dropped from `sounds.json` and `art/sources/README.md`, the "Used in" column corrected, and the warning line added to the header of `sounds.mjs`. `--check`: identical. Gun-order check still passes. Shipped combat audio: 294 KB.

## What was built

- **`src/audio/ambience.js`** (pure): `seaShare` (focus + two rings of 8 points, each point soft over +-0.5 m around the sea level y=0), `ambienceLevels` (sea / wind / bed), `engineLevels` (idle/drive equal-power crossfade over 0-1.5 m/s, rate, mud low-pass), `createEngineSlots` (nearest four, hysteresis 25 %, fade out before a voice is reused, smoothing, rev on acceleration, `moving` flag).
- **`src/audio/soundscape.js`**: plays them through `audio.loop` handles; ambience recomputed only when the camera moved (0.25 m or 1 % width); engines every 50 ms; `reserveVoices`.
- **Engine API** (`engine.js`): `loop(name, {spatial, offset})` handles gain `setGain(v, tau)`, `setRate(r, tau)`, `setSpot(pan, cutoff, tau)`; glides with `setTargetAtTime`; `reserveVoices(n)` (mix.js `voices.reserve`: one-shots get max - n, so a blast never takes an engine slot; engines are loops outside the slots); `fadeEffects(on, s)`; `onEvents` fades the effects bus over 3 s on the `ended` event and unlock() / a shot 5 s later restores it. Loops start at an offset so tanks are not in phase. No per-frame allocation in the new paths except `audio.loop()` when a voice is given to a new tank.
- **Wiring** (`main.js`): `soundscape.frame` after `play.frame`; `play.engineUnits` on the sandbox and online plays (null outside a running match: engines fade); a 50 ms timer runs only while engines are still settling after frames stop (no canvas frame is asked for). `tanky.soundscape` under `?debug`.
- **Menu / end screen**: ambience loops start as soon as audio is unlocked and never depend on the match; at the result the engines fade and the effects bus fades over 3 s, the beds go on.
- **Build script** (`sounds.mjs`): loops (`loop: {len, xfade}`), equal-power crossfade of the tail into the head, per-sound `bitrate`, seam and crossfade-dip measurements, fails on a seam above 4 sample steps or a decoded length off by more than 30 ms, `loop: true` in the manifest line.
- **Sound board**: loop rows (tap to start/stop a candidate), [Ambience at] Beach / Forest / Tableland / Zoomed out / Off (the real soundscape with the picks), [Drive] light / heavy / one of each (20 s stand, start, cruise, stop through the real slot code). Screenshot: `task-04-shots/sound-board-laptop.png` (top of the page only).
- README "Sound" section and `art/sources/README.md` updated.

## Sounds (all CC0 1.0, checked on each freesound page; HQ previews, sha256 in `sounds.json`)

Built at 40 kbps mono AAC. Targets: sea -30 LUFS, wind -36, bed -38, engines -32. Seam = jump from last to first sample of the encoded file in typical sample steps (about 1 is seamless, limit 4); dip = level of the crossfade zone against the rest.

| File | Source (author) | Len s | KB | seam | dip dB |
|---|---|---|---|---|---|
| sea/a (default) | Ambiance_Ocean_Ribeira_Grande_Loop (Nox_Sound, 829629) | 22.0 | 113 | 1.05 | 0.4 |
| sea/b | Gentle Ocean Waves Loop (kkenny101, 852826) | 19.5 | 101 | 1.06 | 0.0 |
| sea/c | Waves on a Shingle Beach (Mr_Lamppost, 800900) | 22.0 | 114 | 0.13 | 4.6 |
| wind/a (default) | Wind through trees (loop) (NomadApe, 444921) | 21.0 | 108 | 0.02 | 0.7 |
| wind/b | Wind through pines (kvgarlic, 184277) | 21.0 | 108 | 0.02 | -0.5 |
| bed/a (default) | Forest, birds, wind loop (Nox_Sound, 570492) | 26.0 | 134 | 2.48 | -1.3 |
| bed/b | Strong wind through spruce with birds, high-passed 400 Hz (Sotiris_Laskaris, 679753) | 21.0 | 108 | 0.12 | 1.4 |
| engine_idle_{light,heavy}/a (default) | Truck Engine Idle Loops (qubodup, 187564), light x1.0, heavy x0.8 pitch, low-passed | 5.5 | 29 each | 1.1 / 0.4 | -0.1 / -0.3 |
| engine_drive_{light,heavy}/a (default) | Driving Tank Engine (qubodup, 187676), light x1.1, heavy x0.85 pitch, low-passed | 4.1 | 22 each | 0.7 / 0.6 | 0.3 / -0.1 |
| engine_*/b | AMX-13 Engine (AdamHarvester, 702456): drive as is / x0.85; idle slowed to x0.6 / x0.5 | 4.0 | 21 each | 0.1 to 1.4 | -1.4 to 1.5 |

Decoded lengths equal the designed lengths (AAC edit list trims the encoder delay), so the browser's `loop = true` repeats exactly the crossfaded file. Sea/c has a crossfade 4.6 dB louder than the rest (a swell falls in the fade): audible as a pulse every 22 s if chosen; pick another offset first.

## Defaults and candidates

- Sea a (steadiest, made as a loop), b (gentle, with an audible swell rhythm), c (shingle crackle). Wind a (trees, with a soft rumble taken out), b (pines). Bed a (authored loop with birds), b (spruce with birds; the wind roar filtered out). Engines a (a real tank for driving, a truck diesel for idle) and b (one real light tank pitched down for heavy, idle made by slowing it).
- Weakest points: the idle is a truck, not a tank, and heavy vs light is only pitch and filter.

## Sizes

New shipped audio (defaults): 456 KB (sea 113, wind 108, bed 134, engines about 100). Combat sounds 294 KB. Total shipped 750 KB. Candidates not picked: 517 KB, deleted after the owner chooses. The budget is 1 MB for this task and task 05 together; task 04 uses 456 KB, so task 05 has about 540 KB. Cheap saving if needed: bed/b (108) instead of bed/a (134), 32 kbps.

## Measurements in the browser (Playwright, Chromium, `?sandbox&debug`, level island_01)

- All loops decode; no console messages beyond the existing favicon 404; sound board loads and runs [Ambience at] and [Drive] without errors.
- Real level, walking from a beach point (50, 350) to the plateau (520, 340): sea level 1.0 on the beach, 0.14 at 20 % of the way, 0 inland; at the 27 m plateau 0 (sea) with wind 0.59 and bed 0.61; largest change 0.15 per 1 % of the path (4.7 m), then glided over 0.4 s. `seaShare` costs about 1 microsecond per call.
- Ten tanks, both sides ordered to drive: `count` stayed 4; at the start rate rose from 0.80 to 1.0-1.3 (revs) and settled; a voice change (tank 1 to tank 2) faded 0.90 to 0.06 to 0 before the new voice faded in; stopping returned idle 0.89, drive 0.08 within seconds.

## Tests and TDD

- `tests/audio_ambience.test.js` (16): sea share (all sea/land, a shore, smooth walking inland with step < 0.2/m, soft edge, sea level parameter, zoom), ambience levels (beach, plateau, forest, wind with height and zoom, continuity), engine levels (idle at rest, drive at speed, equal power, mud duller, heavy tops out lower, monotone), slots (at most four of ten and the nearest four, dead and far tanks none, rise-and-settle and back to idle, fade-out before reuse and level step < 0.2 per update, hysteresis, off frees voices, silent far off, `moving` settles), voice reserve.
- `tests/audio_soundscape.test.js` (5), with a fake audio: silent beds, sea follows the camera, computed only on movement, eight engine loops for ten tanks and 4 reserved, idle vs driving, throttle and stop.
- Honest TDD note: I wrote the module and the tests close together; the tests were not run RED against an empty module. Mutation check instead: setting `ENGINE_SLOTS = 5` made 2 tests fail. Fixes during GREEN: three test expectations were wrong (the zoomed-out share, the top rate 1.3, the step size); the fade-out time constant went from 0.18 to 0.25 s so a swap steps less than 0.2 per update.
- Full `npm test`: 691 tests, 690 pass; the only failure is the known timing test "base to base is found quickly".

## Files

New: `src/audio/ambience.js`, `src/audio/soundscape.js`, `tests/audio_ambience.test.js`, `tests/audio_soundscape.test.js`, 15 new .m4a. Changed: `src/audio/engine.js`, `src/audio/mix.js` (voices.reserve), `src/main.js`, `src/net/online_game.js`, `src/ui/sound_board.js`, `style.css`, `tools/audio/sounds.json`, `tools/audio/sounds.mjs`, `assets/audio/manifest.json` and `candidates.json`, `README.md`, `art/sources/README.md`.

## Self-review and concerns

- Engines use `place()` squared, so beyond about 4 view widths they are silent and get no voice; in a zoomed-out view (350 m) a distant tank has little level.
- `audio.loop` wait-list: engine loops asked for before the tap wait and start when decoded; a slot that churns before the tap creates and cancels handles (cheap).
- The effects-bus fade also fades engines (intended); `unlock()` restores on the next tap; the sandbox has no result screen so it is only reached by `ended` events.
- AAC loop gap: I measured the decoded files with ffmpeg (edit list honoured). Safari and Chrome should do the same; if a click shows up on a phone, add a manifest `loopStart/loopEnd` or a longer crossfade.
- 4 engines run 8 looping sources plus 8 filters and panners, 3 beds; I did not measure CPU on the phones.
- Ambience resets after a [Play] that moves the page to another level (the new page needs a tap), the known issue from task 02.
- The wind is not louder when trees are near; the bed is tied only to the share of land, not to where the pines are.

## What the owner must judge by ear (on `?sounds`)

1. **sea a / b / c**: which sounds like surf rather than a hiss; whether the 22 s repeat is noticed (c has a swell pulse).
2. **wind a / b**, **bed a / b**: soft enough not to draw attention; are the birds too prominent (bed a) or missing (bed b)?
3. **Ambience at**: Beach vs Forest vs Tableland: does the sea fade to almost nothing on the Tableland, is the wind a little higher there, and zoomed out over a shore?
4. **Drive** (light, heavy, one of each) with a candidate pair: does it sound like an engine revving up and settling, idle to drive without a seam, light clearly higher than heavy?
5. **engine a vs b**: a truck idle on a tank, or the slowed AMX-13.
6. Overall levels against combat (play a [Volley] with a spot on), and the Ambience slider: at 0 only combat and engines remain.
7. On the phones: frame rate with four engines driving.
