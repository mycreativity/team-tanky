# 03 Combat sounds and the sound board

**Model:** Opus 5.5. Finding, licensing and preparing sounds needs judgement, and the agent cannot hear: it must work from descriptions and measurements and set up the owner's choice well.

**Story:** As a player, I want shots, impacts and explosions that match what I see, so that a hit feels like a hit and a heavy gun sounds heavier than a light one.

**Read first:** `docs/polish/README.md`, task 02's result (`src/audio/`), `src/render/combat_view.js` (its header describes each effect), `src/sim/rules.js` (the two tank kinds), `art/LOOK_AND_FEEL.md`, `art/sources/README.md`.

## The sounds

| Sound | When | Notes |
|---|---|---|
| Light gun shot | `shot` by a light tank | A sharp crack; 3 variants |
| Heavy gun shot | `shot` by a heavy tank | A deep thump with a tail; 3 variants |
| Hit on armour | `hit` with damage | Metallic impact; 3 variants |
| Hit on a wreck | `hit` with no damage | Duller |
| Miss on land | `miss`, not in water | Earth thrown up; sized by the `crater` event that follows |
| Miss in water | `miss` in water | A splash column |
| Tank destroyed | `destroyed` | Clearly bigger, with a low tail |
| Wreck burning | while a wreck smokes | A quiet loop near the wreck, optional if the budget is tight |

The tone is realistic but restrained: no film-trailer booms, no arcade zaps.

## Scope

1. **Source the sounds.** Find candidates under CC0 (for example on freesound.org filtered to CC0, or Kenney's CC0 packs). Choose by title, description, duration and the waveform's measured properties (peak, length, spectral centre). Download into a git-ignored cache, as `tools/blender/kit/fetch_scans.py` does for scans, and record every file kept in `art/sources/README.md`.
2. **Prepare them** with a script in `tools/audio/` (ffmpeg, which the task may require to be installed): trim silence, short fades, mono, loudness normalised to one target per category, encoded to the format task 02 chose. The script is rerunnable and writes `assets/audio/`.
3. **Two or three candidates per sound** where the choice is not obvious. The agent's first pick is the default in the manifest, so the game has sound at once and tasks 04 and 05 are not blocked. The other candidates sit in a separate list that is loaded only under `?sounds`, and they do not count against the 3 MB budget. After the owner picked, the unchosen files are removed.
4. **The sound board:** a page for the owner, opened with `?sounds`. It lists every sound with a button per candidate, plays it through the real engine, and has a "volley" button that plays a realistic battle mix for ten seconds. The owner picks by ear; the board shows the manifest lines to keep. This page is how the work gets judged, so make it quick to use on a phone.
5. **Wire the events** in `audio.onEvents`: the table above, with the shooter's kind taken from the shot's tank and the miss size from its crater.
6. **Distance character.** A blast far outside the view should sound distant (lower and softer), using the engine's zoom and distance handling. Add to the engine what is missing.

## Acceptance criteria

- [ ] Every event in the table has a sound, with variants where listed.
- [ ] Every shipped file is listed in `art/sources/README.md` with its URL, author and licence.
- [ ] The preparation script rebuilds `assets/audio/` from the cache with identical output.
- [ ] `?sounds` works on a phone and plays each candidate and the volley.
- [ ] The measured loudness per category is within 1 dB of its target, and the heavy gun measures lower in pitch and longer than the light one.
- [ ] The total size of `assets/audio/` is reported and stays inside the 3 MB budget together with what tasks 04 and 05 will add (leave them 1 MB).
- [ ] The task's report says plainly that the agent could not listen, and lists what the owner must judge on the sound board.

**Depends on:** 02.
