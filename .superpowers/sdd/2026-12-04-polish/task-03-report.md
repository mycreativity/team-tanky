# Task 03: Combat sounds and the sound board (report)

Branch `feat/polish`. Spec: `docs/polish/03-combat-sounds.md`.

**Plainly: I could not listen to any of these sounds.** I chose them from their titles,
descriptions, durations, spectrograms and waveforms (rendered with ffmpeg and looked at as
images), and from loudness, true-peak, length and spectral-centroid measurements. Whether they
sound like heavy guns and not like a cap gun is for the owner to judge on the sound board.

## What was built

- **`tools/audio/sounds.json`**: the recipes. It holds three things:
  - every source: its freesound page, title, author, licence, preview URL and sha256;
  - every sound (name, when it plays, category, bus, manifest gain, `pick`);
  - each sound's candidates. A candidate has a label, an ffmpeg filter, a maximum length and a fade. Its variants are mixes of layers (`src`, `at`, `len`, `gain` dB, `delay` s, `af`).
- **`tools/audio/sounds.mjs`**: the preparation script. It needs Node 22 and ffmpeg (8.0.1 here). It is rerunnable.
  - **Fetch.** It downloads missing or wrong-hash sources into `art/sources/freesound/` (git-ignored) and checks each sha256. A download with a bad hash is deleted and the run stops.
  - **Cut and mix.** Each layer is decoded by ffmpeg to mono 44.1 kHz with its own filter. The layers are summed in JS. ffmpeg's `amix` turned out not to be deterministic: a rebuild gave a different miss_land_a1.
  - **Filter.** Then a 38 Hz high-pass and the candidate's filter.
  - **Trim and fade.** The start goes to the transient (the first sample within 24 dB of the peak, with 1 ms before it). The end goes to where the level stays 60 dB under the peak, at most the candidate's `max`. Fades: 2 ms in, 0.12 s out (0.6 to 1 s for heavy shots and explosions).
  - **Level.** One fixed gain brings each file to its category's integrated loudness. No compressor and no `loudnorm`, which would flatten the transient. A peak limiter at -3.5 dBFS (1 ms attack) then shaves only the first milliseconds of the loudest cracks, so files stay at or under -1 dBTP. The table shows how many dB it took off.
  - **Encode.** Mono AAC at 80 kbps in .m4a, with bit-exact flags and no metadata. It measures the encoded file again and corrects the gain until it is within 0.2 dB.
  - **Output.** It writes `assets/audio/manifest.json` (the picks) and `assets/audio/candidates.json` (every candidate, with its manifest line and measurements), and deletes stale .m4a files.
  - **Checks.** It prints the table and **fails** in three cases: a file is more than 1 dB off its target, a file peaks above -1 dBTP, or a heavy-gun candidate is not lower (centroid) *and* longer than *every* light-gun candidate. So any combination the owner picks keeps that order.
  - **`--check`** rebuilds into a temporary folder and compares every file byte for byte with `assets/audio/`.
- **`src/audio/mix.js`** (pure):
  - `eventSound(events, k, kindOf, out)` is the event table.
    - A shot is `shot_light` or `shot_heavy`, by `kindOf(shooter id)`.
    - A hit with damage is `hit_armour`; a hit without damage is `hit_wreck`.
    - A miss in the water is `miss_water`. A miss on land is `miss_land`, sized by the crater that follows it (`craterAfter` from combat_fx.js, which imports nothing). The light gun's 1.3 m crater gives gain 0.75 and rate 1.06; the heavy gun's 1.9 m crater gives 1.0 and 0.94. A miss without a crater gets the middle.
    - `destroyed` is `destroyed`.
    - A killing hit sounds (the clang) as well as the `destroyed` after it. That is a decision, and it is tested.
  - **Distance character.** `place()` now also returns `rate`: the pitch is up to 6 % lower two view widths or more outside the view. The distance dulling is stronger: cutoff / (1 + 3d), was (1 + 2d). Two view widths out the cutoff is now under 3 kHz.
- **`src/audio/engine.js`**:
  - `onEvents(events, kindOf)` uses `eventSound`.
  - `play(name, pos, scale?)`: `scale` {gain, rate} multiplies the level and the rate, and so does place's rate. The voice's end time uses the final rate.
  - `has(name)` is true once the sound is decoded.
  - `EVENT_SOUNDS` is gone.
  - Deferred minor fixed, because I touched `fetchAll`: `new URL` is inside the try now. The other two deferred minors are untouched.
- **Wiring.**
  - `createSceneSync` takes `kindOf` and passes it to `audio.onEvents`.
  - `online_game.js` hands it the same `kinds` lookup the combat view uses.
  - The sandbox passes its `kindOf`.
- **Sound board** (`?sounds`): `src/audio/board.js` (pure), `src/ui/sound_board.js` (DOM) and `style.css #sound-board` (tokens only).
  - `main()` branches to it before the level loads, so nothing else loads.
  - It plays through the real engine, with `candidates.json` as its manifest (names like `shot_light/b`), at the default sound level (0.8, not the player's slider).
  - It sits above the rotate notice, so it works upright too.
  - It is for the owner only: the game never loads it and never loads `candidates.json`.
- **Removed:** the placeholder `placeholder_shot.m4a` and its row in the sources README.
- **Docs:**
  - README "Sound" section: the mapping, distance, the build script, the board and the clean-up after the owner picks.
  - A `?sounds` row in "URL options".
  - `art/sources/README.md` "Sounds": every source.
  - `main.js` header and `engine.js` API header.
  - `.gitignore`: the cache folder.

## Every sound: source, author, licence

All are CC0 1.0. I checked the CC0 licence link on each sound's freesound page on 4 December 2026.
The files are freesound's HQ previews (128 kbps MP3), not the originals, which need a login.
Several of qubodup's sounds are extracts from US Army videos (public domain, as his pages say).

| Sound | Page | Licence | Author | Used in |
|---|---|---|---|---|
| M406 HE shell explosion on gravel | https://freesound.org/s/151076/ | CC0 1.0 | vabadus | miss_land/a, miss_water/b |
| Artillery Shots.flac | https://freesound.org/s/182822/ | CC0 1.0 | qubodup | shot_light/a |
| Cannon Shot | https://freesound.org/s/187767/ | CC0 1.0 | qubodup | shot_heavy/b |
| Tanks Shooting.flac | https://freesound.org/s/189344/ | CC0 1.0 | qubodup | shot_light/c |
| Metal Boom | https://freesound.org/s/209772/ | CC0 1.0 | Johnnyfarmer | hit_armour/a, hit_armour/b |
| Tank Shots | https://freesound.org/s/239135/ | CC0 1.0 | qubodup | shot_heavy/c |
| Artillery Gunfire | https://freesound.org/s/239137/ | CC0 1.0 | qubodup | shot_heavy/c |
| Bang/Explosion Metallic | https://freesound.org/s/244394/ | CC0 1.0 | Werra | hit_armour/b, hit_wreck/b |
| ANI Big Pipe Hit | https://freesound.org/s/244983/ | CC0 1.0 | ani_music | hit_armour/a |
| Dynamite explosion in the mountain | https://freesound.org/s/251401/ | CC0 1.0 | felix.blume | destroyed/a |
| Anvil Hit 2 | https://freesound.org/s/270588/ | CC0 1.0 | michorvath | hit_armour/a, hit_armour/b |
| Big Splash.wav | https://freesound.org/s/316744/ | CC0 1.0 | Bird_man | miss_water/b |
| Big Water Splash | https://freesound.org/s/442773/ | CC0 1.0 | qubodup | miss_water/a |
| R12-36-155mm Howitzer Fires.wav | https://freesound.org/s/486030/ | CC0 1.0 | craigsmith | shot_heavy/a |
| R30-04-Large Guns Fire Shells Explode.wav | https://freesound.org/s/486037/ | CC0 1.0 | craigsmith | miss_land/b |
| BODY FALL - V HVY - DIRT | https://freesound.org/s/504626/ | CC0 1.0 | leonelmail | miss_land/a, miss_land/c |
| Water Explosion | https://freesound.org/s/519008/ | CC0 1.0 | Sheyvan | miss_water/a |
| Metal Impact | https://freesound.org/s/530486/ | CC0 1.0 | Rickplayer | hit_armour/a |
| Explosion_Debris_Short_Stereo.wav | https://freesound.org/s/560510/ | CC0 1.0 | Nox_Sound | destroyed/b, hit_armour/a |
| Grenade Explosion SFX (medium-sized, meaty, realistic) | https://freesound.org/s/609587/ | CC0 1.0 | unfa | miss_land/c |
| Heavy Metal Thud on Ground | https://freesound.org/s/640204/ | CC0 1.0 | 7of9Designs | hit_wreck/a |
| S20-48 A squad firing 37mm anti tank guns.wav | https://freesound.org/s/675587/ | CC0 1.0 | craigsmith | shot_light/b |
| Big falling debris (crash) | https://freesound.org/s/703247/ | CC0 1.0 | xkeril | destroyed/b, miss_land/a |
| Explosion 1 (Burning Car rec by Ñado) | https://freesound.org/s/843247/ | CC0 1.0 | qubodup | hit_armour/b |
| Explosion 4 (Burning Car rec by Ñado) | https://freesound.org/s/843250/ | CC0 1.0 | qubodup | hit_wreck/a |

## Candidates and default picks, with reasons

The defaults are the `a` candidates, except shot_light, where the default is `b` (fix round 1, below). Tasks 04 and 05 are not blocked.

- **shot_light** (3 candidates, 3 variants each; owner feedback: the shots sound like a cap gun)
  - **a** (the first default, see fix round 1): field guns (qubodup 182822). In the source, 60 to 80 % of the energy of these shots is in the 150 to 500 Hz body band, the band a phone speaker can still play. They are short (about 1.7 s) with a crack. The tails are cut short by video edits in the source, so they end sooner than b's.
  - **b, the default since fix round 1:** a real 37 mm anti-tank gun recorded outdoors (craigsmith). The longest natural echo (2.0 s), the lowest light centroid, and probably the most "weight". It has only 2 distinct shots; the third variant is the first one 5 % higher.
  - **c:** tank guns on a range (qubodup 189344). Crisp, with a clear crack and a long, high-frequency tail. Less than 1 % of its energy is under 150 Hz in the source, so it is the most likely to sound thin.
- **shot_heavy** (3 candidates, 3 variants each)
  - **a, the default:** a 155 mm howitzer on an open range (craigsmith). A slow, deep "whoomp" without a sharp crack, with a 2.7 s tail and the lowest centroid (740 to 1030 Hz). The recording has a noise floor (about 24 dB under the peaks), heard as distant range ambience in the tail.
  - **b:** a cannon with a long roll (qubodup 187767), 8 % lower and low-passed at 6 kHz. It has only 2 distinct shots; the third variant is the first one pitched down 5 % more (about 13 % lower in all).
  - **c:** dense, loud tank guns (qubodup 239135, plus 239137), 8 % lower and low-passed. The source video audio is heavily compressed or saturated, so it may sound distorted.
- **hit_armour** (2 candidates, 3 variants each)
  - **a, the default:** a blast with debris (Nox_Sound) layered with metal (metal impact, pipe hit or metal boom) and a faint anvil ring for the metallic edge.
  - **b:** a hollow metallic bang (Werra; metal boom with a burning-car explosion).
- **hit_wreck:**
  - **a, the default:** a dull metal thud on dirt with a muffled short explosion (low-passed at 1.5 kHz), 0.5 s: duller and shorter than armour.
  - **b:** Werra's bang low-passed at 1.2 kHz, 1.3 s.
- **miss_land:**
  - **a, the default:** a real M406 HE shell bursting on gravel (vabadus), with thrown earth (a dirt body fall) and a faint debris clatter.
  - **b:** craigsmith's artillery burst with debris.
  - **c:** unfa's grenade-sized blast. It is designed: a synth plus a firecracker.
  - Sizing by the crater is done in the engine (gain and rate), not with separate files.
- **miss_water:**
  - **a, the default:** a recorded water explosion (Sheyvan) with a big splash (qubodup).
  - **b:** a pool splash over a low-passed thump.
- **destroyed:**
  - **a, the default:** a real dynamite blast in the mountains, with its echo (felix.blume), 3.8 s, centroid about 900 Hz: the "low tail".
  - **b:** Nox_Sound's explosion with falling debris, 2.8 s, brighter.
- **Wreck burning loop: skipped.** It is optional in the spec. `loop()` has no position yet, and up to 12 wrecks smoke at once, so it needs a positional loop design. That design fits better with task 04's engine loops (they need position and rate too). The budget was not the reason.

Mix levels: manifest gains are 1.0 for destroyed, 0.85 for the heavy shot, 0.65 for armour, 0.6 for the light shot, 0.55 for miss land, 0.5 for water and 0.45 for wreck. The file loudness targets are -18 LUFS for explosions, -19 for shots and -20 for impacts. Together, destroyed is the loudest and the heavy gun is clearly louder than the light one.

## Measurements (output of `node tools/audio/sounds.mjs`, on the encoded files)

Column notes:
- len is the time until the level stays 40 dB under its loudest 10 ms.
- centroid is the energy-weighted mean of ffmpeg's aspectralstats over 2048-sample frames.
- limiter dB is how much the peak limiter took off the highest peak.

```
file                       category   target  LUFS-I   dBTP  limiter dB  len s  centroid Hz   KB
shot_light_a1.m4a          shot         -19   -19.0   -4.0         0.0   1.73        2007   19.0
shot_light_a2.m4a          shot         -19   -19.1   -2.5         1.7   1.78        2509   19.1
shot_light_a3.m4a          shot         -19   -19.1   -1.4         0.4   1.46        2893   19.0
shot_light_b1.m4a          shot         -19   -19.1   -3.0         0.0   1.97        1376   20.9
shot_light_b2.m4a          shot         -19   -19.0   -5.8         0.0   1.99        1401   21.1
shot_light_b3.m4a          shot         -19   -19.1   -4.8         0.0   1.96        1431   20.9
shot_light_c1.m4a          shot         -19   -19.1   -4.6         0.0   1.97        2705   21.0
shot_light_c2.m4a          shot         -19   -19.1   -4.5         0.0   1.97        2549   21.0
shot_light_c3.m4a          shot         -19   -19.1   -2.3         0.0   1.98        2307   21.0
shot_heavy_a1.m4a          shot         -19   -19.0   -5.3         0.0   2.73         961   28.9
shot_heavy_a2.m4a          shot         -19   -19.1   -4.5         0.0   2.71        1029   28.9
shot_heavy_a3.m4a          shot         -19   -19.0   -5.8         0.0   2.70         743   28.9
shot_heavy_b1.m4a          shot         -19   -19.0   -3.1         5.3   2.57        1143   28.8
shot_heavy_b2.m4a          shot         -19   -18.9   -3.1         5.0   2.60        1283   28.8
shot_heavy_b3.m4a          shot         -19   -19.0   -3.2         5.3   2.58        1077   28.8
shot_heavy_c1.m4a          shot         -19   -19.0   -3.7         1.2   2.71        1119   28.9
shot_heavy_c2.m4a          shot         -19   -19.1   -3.5         2.1   2.74        1093   28.9
shot_heavy_c3.m4a          shot         -19   -19.0   -3.2         3.8   2.75        1102   29.0
hit_armour_a1.m4a          impact       -20   -20.0   -3.1         5.6   1.47        3488   17.0
hit_armour_a2.m4a          impact       -20   -20.1   -3.6         3.9   1.57        3289   17.1
hit_armour_a3.m4a          impact       -20   -20.0   -1.2         1.9   1.50        3225   16.5
hit_armour_b1.m4a          impact       -20   -20.2   -2.7         4.6   1.50        1054   16.7
hit_armour_b2.m4a          impact       -20   -19.9   -4.3         0.0   1.21        1097   13.7
hit_armour_b3.m4a          impact       -20   -20.2   -3.1         3.4   1.43        1356   15.8
hit_wreck_a1.m4a           impact       -20   -20.2   -4.3         0.0   0.52         666    6.9
hit_wreck_b1.m4a           impact       -20   -20.1   -3.3         4.2   1.30         337   14.6
miss_land_a1.m4a           impact       -20   -20.0   -4.0         4.4   1.76        2462   19.2
miss_land_b1.m4a           impact       -20   -20.0   -8.5         0.0   1.79        1373   19.3
miss_land_c1.m4a           impact       -20   -20.2   -1.2         4.1   1.69        2782   19.0
miss_water_a1.m4a          impact       -20   -20.2   -3.1         0.9   1.77        4432   19.2
miss_water_b1.m4a          impact       -20   -20.1   -3.2         4.9   1.63        3004   17.9
destroyed_a1.m4a           explosion    -18   -18.2   -2.4         8.2   3.84         908   40.7
destroyed_b1.m4a           explosion    -18   -18.1   -2.7         6.5   2.81        3608   32.5
shipped (manifest): 280 KB; candidates only: 449 KB
```

- **Loudness:** every file is within 0.2 dB of its category target, so within 1 dB as required. Every true peak is at most -1.2 dBTP.
- **Heavy gun against light gun:** every heavy candidate is lower and longer than every light candidate. The script enforces this.
  - Default pair (since fix round 1): heavy a averages 911 Hz and 2.71 s; light b averages 1403 Hz and 1.97 s. (Light a: 2470 Hz, 1.66 s.)
  - The closest pair: heavy b (1168 Hz) against light b (1403 Hz).
- **Limiter:** it takes 5 to 8 dB off the very first milliseconds of a few files (destroyed_a1 8.2 dB, hit_armour_a1 5.6, heavy b 5.3). On a crack that is the attack transient, so it should be inaudible, but the owner should judge destroyed a.
- **Identical output:** `node tools/audio/sounds.mjs --check` prints "identical: 35 files". I ran it 4 times, on this machine with ffmpeg 8.0.1. Another ffmpeg version may encode differently.

## Sizes

- **Shipped** (the manifest's files and manifest.json): **324 KB on disk** (286 KB of audio) since fix round 1; 312 KB with light a.
- **Candidates only:** 443 KB (since fix round 1). These are not in the budget and are removed after the owner picks.
- **All of `assets/audio/`:** 832 KB with the candidates.
- Budget: 3 MB, minus 1 MB kept for tasks 04 and 05, leaves 2 MB for this task. It uses about 0.3 MB.

## What a phone speaker can and cannot do (honest note)

- Phone speakers roll off steeply below about 150 to 200 Hz. The OnePlus 7's single bottom speaker is probably higher still.
- The sub-bass "boom" of a real gun (30 to 100 Hz) will not be heard on a phone at any level. That is why everything under 38 Hz is cut: it only eats headroom.
- On a phone, weight has to come from the 100 to 500 Hz body and the length of the tail. That is why the defaults favour sounds with energy there and real tails. Headphones and laptops will hear the full low end.
- I did not add synthetic sub-bass or saturation. Harmonics added on purpose could help phones, but I could not judge the result by ear.

## How the owner uses the sound board

1. Open `https://<server>/?sounds` on the phone (landscape or upright) or on a laptop. Locally: `PORT=8080 node server/main.js`, then `http://<mac-ip>:8080/?sounds`. Silent switch off on the iPhone.
2. Tap any letter. The first tap starts the sound, and the status line counts the decoded candidates until "Ready".
3. Per sound, tap A, B or C to hear it. Each tap plays the next variant, and the tapped letter becomes the pick (highlighted). The picks are remembered on the device.
4. Tap **Volley (10 s)**: a firefight with the current picks, through the game's own event mapping and placement.
   - Two sides of light and heavy tanks trade fire in view.
   - One tank fires from just off the right edge.
   - A second fight runs far off to the right: quieter, duller and a little lower.
   - One tank is destroyed at about 5.4 s, and a later shell hits its wreck.
5. Under the rows: the manifest lines of the picks, a line like `shot_light: b, shot_heavy: a, …`, and [Copy].
   - On plain http, a phone may refuse the clipboard. The button then selects the text for a manual copy.
6. Send the picks line back. The follow-up is:
   - set `pick` in `tools/audio/sounds.json`;
   - delete the other candidates (and their sources, here and in the sources README);
   - run `node tools/audio/sounds.mjs`. The unchosen files are deleted.

Screenshots (Playwright, Chromium):
- `task-03-shots/board-phone.png`: 844 x 390, the first screen.
- `task-03-shots/board-phone-full.png`: the whole page at phone width.
- `task-03-shots/board-laptop.png`: 1440 x 900, after picking light B.

## Browser checks (Playwright Chromium, `PORT=8091 node server/main.js`)

- **`?sounds` at 844 x 390.**
  - The page renders, and the only console message is the existing favicon 404.
  - After one tap on light B, the status said "Ready" (every candidate decoded) within 1.5 s. The pick was saved and the manifest lines updated.
  - Volley, counting `AudioBufferSourceNode.start` calls: 68 sounds started in 10 s, with playback rates from 0.849 to 1.109. That covers the crater sizing, the distance pitch and the variation. The button came back after 10 s.
- **`?sandbox&debug`.** After a map tap, `tanky.sandbox.fight` at the focus ran for 15 s, counting the starts of `tanky.audio.play`: 19 shot_light, 14 shot_heavy, 18 hit_armour, 14 miss_land, 5 destroyed, 2 hit_wreck. No miss fell in the water there; miss_water was heard in the volley. The peak was **14 voices**: the budget there is 24 and on a phone 16, so a big phone battle will run at the budget and the quietest sounds will give way.
- Not verifiable here: how anything sounds, and phones.

## Tests and TDD evidence

- `tests/audio_mix.test.js`, 3 new tests: distance pitch and dulling, the event table, and miss sizing by crater. RED first: `does not provide an export named 'DISTANT_PITCH'`. Then GREEN, 12 of 12.
- `tests/audio_board.test.js`, new, 4 tests:
  - the volley is deterministic, in time order, within 10 s and has every sound;
  - it has sounds in view, off screen and far off;
  - every land miss is followed by its crater, and after the kill the wreck takes no damage and does not shoot;
  - the manifest lines.
  - RED first: module not found. Then GREEN, 4 of 4.
- `tests/online_view.test.js`: the kind lookup goes with the events. RED (1 failure), then GREEN.
- `tests/server_static.test.js`: the .m4a MIME check now takes its file from manifest.json, because the placeholder is gone.
- Full `npm test`: 670 tests, 669 pass. The only failure is the known timing test "base to base is found quickly". On the first full run the static test failed because of the deleted placeholder; that is fixed above.

## Files changed

- **New:**
  - `tools/audio/sounds.mjs` and `tools/audio/sounds.json`
  - `src/audio/board.js`, `src/ui/sound_board.js` and `tests/audio_board.test.js`
  - `assets/audio/candidates.json` and 33 .m4a files
- **Changed:**
  - `src/audio/mix.js` and `src/audio/engine.js`
  - `src/net/online_view.js`, `src/net/online_game.js` and `src/main.js`
  - `style.css`
  - `assets/audio/manifest.json`
  - `tests/audio_mix.test.js`, `tests/online_view.test.js` and `tests/server_static.test.js`
  - `README.md`, `art/sources/README.md` and `.gitignore`
- **Removed:** `assets/audio/placeholder_shot.m4a`.

## Self-review

- Per frame nothing new: `onEvents` reuses one `heard` object, and `eventSound` allocates nothing. `craterAfter` is a short loop.
- The board allocates freely, but it is not the game.
- `src/audio/mix.js` now imports `render/combat_fx.js` (for `craterAfter`) and `sim/rules.js`. Both have no DOM or Three.js, so it is still Node-testable. Importing from `render/` is a small layering smell; I chose it over copying the six lines.
- Candidate files live next to the shipped ones in `assets/audio/`, so a picked candidate's manifest line is exactly the line to keep. Only `candidates.json` lists the extra files.
- `audio.play`'s third argument is optional, so tasks 04 and 05 are unaffected.

## Concerns

- **Listening.** None of this was heard.
  - The cap-gun complaint is addressed by measurement: longer tails (1.7 to 2.7 s instead of 0.3 s), body energy in 100 to 500 Hz, and real recordings.
  - But only the owner can confirm it.
- **Sources.**
  - The sources are 128 kbps MP3 previews, re-encoded to 80 kbps AAC. That should be fine for game sound effects, but it is a second lossy generation.
  - Some sources are video extracts: shot_light a and c, shot_heavy b and c. Video audio is often compressed, and its tails are cut short by edits.
- **Voices.** 14 at the peak in a 10-tank fight. On a phone (16) quieter sounds will give way, mostly distant ones, which is the intent.
- **Licence choice.** CC0 is my proposal, as the polish README says; the owner confirms it.
- **The burning-wreck loop was not built** (optional). It should come with task 04's positional loops.

## What the owner must judge (on the sound board, then in a match)

1. **Light against heavy gun:** weight and difference. Is the light gun a sharp crack with body, not a cap gun? Is the heavy gun a deep thump with a tail? Try all three of each: light b (the 37 mm, now the default) against light a and c.
2. **Hit on armour against hit on a wreck:** metallic against dull.
3. **Miss on land against in the water,** and in a match: does the heavy gun's miss sound bigger?
4. **Destroyed:** clearly bigger with a low tail, but not a film-trailer boom? (a: dynamite and mountain echo; b: debris.)
5. **Volley:** realistic but restrained, not a wall of noise. Does the far fight sound far?
6. **On both phones:** what survives of the low end, and the frame rate in a big battle.
7. Accept: **CC0 freesound previews** as the source, and the **skipped burning-wreck loop**.

## Fix round 1 (after the advisor's check; work moved to /Users/jaspersteenweg/Projects/team-tanky)

1. **The light-shot default is now `b`, the 37 mm anti-tank gun.**
   - The encoded files contradicted my first pick. Light a is the brightest light candidate (2470 Hz) and the shortest (1.66 s), and its tails are video-edit fades.
   - Light b is 1403 Hz and 1.97 s, with a natural outdoor echo: the "tail across the island" the owner asked for.
   - Body band (150 to 500 Hz share, encoded): a1 0.64, a2 0.25, a3 0.50; b1 0.48, b2 0.44. So the averages are even (a 0.46, b 0.46), and b has less above 2 kHz (0.06 to 0.07 against 0.08 to 0.17).
   - b has only 2 distinct shots. The third variant is the first one 5 % higher, and the engine adds ±5 % per play.
   - Changed: `"pick": "b"` in `tools/audio/sounds.json`, `assets/audio/manifest.json` and `candidates.json` rebuilt. The order check still passes (heavy a 911 Hz / 2.71 s against light b 1403 Hz / 1.97 s).
2. **The download path ran for real.** The old worktree (and its git-ignored cache) is gone, so the script started with an empty `art/sources/freesound/`.
   - It fetched all 25 sources with Node's `fetch`, and every sha256 matched.
   - Every rebuilt .m4a is byte-identical to the files in commit b495c95; only the two JSON files changed, because of the new pick. That also shows identical output from a fresh cache.
3. **`art/sources/README.md`** now names the files: `<sound>_<letter><n>.m4a`, listed per candidate in `candidates.json` (commit 61ef639).
4. **Report corrections.** shot_heavy b and c use an 8 % pitch drop, not 5 % (b3 about 13 %). The owner's Dutch quote is given in English.

Commands:
- `node tools/audio/sounds.mjs`: 25 fetches, no problems; shipped 286 KB of audio, 443 KB of candidates.
- `npm test`: 670 tests, 669 pass; the only failure is the known timing test "base to base is found quickly".
