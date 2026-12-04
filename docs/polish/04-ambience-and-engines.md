# 04 Ambience and tank engines

**Model:** Sonnet 5.5. A clear specification on top of an existing engine and pipeline.

**Story:** As a player, I want to hear the sea, the wind and my tanks' engines, so that the island feels like a place even when nobody is shooting.

**Read first:** `docs/polish/README.md`, tasks 02 and 03's results (`src/audio/`, `tools/audio/`, the sound board), `src/world/level.js` (the height field and the sea level), `src/render/camera_rig.js`, `src/render/tank_view.js` (where the drawn tanks' positions and speeds come from).

## Scope

1. **Sea.** A surf loop whose level follows how much sea is near the camera's focus: sample the height field around the focus at a few fixed points and take the share under the sea level. Loud on the beach, almost gone on the Tableland. Compute it only when the camera moves, in a pure function with tests.
2. **Wind and land.** A soft wind loop that rises a little with the focus height and with zooming out, and a quiet bed (pines in wind, a few distant birds) inland. Nothing rhythmic or musical, and nothing that draws attention.
3. **Tank engines.** One idle loop and one driving loop per tank kind. The tanks nearest the focus get a voice, at most four at once; the others are silent. Level and pitch follow the tank's speed, with smooth changes when a tank starts, stops or drops out of the nearest four. Tracks on mud may sound duller if the budget allows.
4. **Menu and end screen.** Ambience plays behind the Play card once audio is unlocked, and continues over the end screen while combat sounds fade.
5. **Sourcing and preparation** as in task 03: CC0, recorded in `art/sources/README.md`, through the same script, with candidates on the sound board and a switch there to hear ambience at beach, forest and plateau.

## Constraints

- Loops are seamless and long enough (20 s or more for sea and wind) that the repeat is not noticed.
- Ambience uses the ambience bus, so its slider in the settings works.
- Engine voices count against the voice budget but are never the ones cut for a blast.
- At most 1 MB of audio for this task and task 05 together.

## Acceptance criteria

- [ ] Panning from the beach to the Tableland fades the sea out smoothly, with no steps or clicks.
- [ ] Ordering a tank to drive makes its engine rise and settle; stopping brings it back to idle.
- [ ] With all tanks driving in view there are at most four engine voices, and switching between them is not audible as a cut.
- [ ] The Ambience slider at zero silences sea, wind and bed, and leaves combat untouched.
- [ ] Node tests cover the sea share, the choice of the nearest tanks and the speed-to-level mapping.
- [ ] The report lists what the owner must judge by ear.

**Depends on:** 03 (the pipeline and the sound board). It can run next to 05.
