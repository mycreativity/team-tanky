# 05 Interface sounds and haptics

**Model:** Sonnet 5.5. Wiring a short list of cues into known places.

**Story:** As a player, I want every tap and every turn of the match to answer me with a small sound or a tick in my hand, so that I know my order was taken without looking for the ring.

**Read first:** `docs/polish/README.md`, tasks 02 and 03's results, `src/input/selection.js` (taps, selection, orders and refusals), `src/ui/match_hud.js`, `src/ui/play_overlay.js`, `src/sim/capture.js` (the `captured` event).

## The cues

| Cue | When | Sound | Haptic |
|---|---|---|---|
| Select | A tank or [All] is selected | A soft click | A short tick |
| Move order | An order to the ground is accepted | A low confirming note | A short tick |
| Attack order | An order on an enemy is accepted | A firmer note | A short tick |
| Refused | The red ring: no route or a refused target | A dull knock | A double tick |
| Button | Play, Rematch, island choice, sheet buttons | A plain click | none |
| Plateau taken | `captured` by your side | A rising two-note cue | A long tick |
| Plateau lost | `captured` by the enemy | A falling cue | A long tick |
| Tank lost | One of your tanks is destroyed | A short low cue, apart from the blast itself | A long tick |
| Last minute | The clock passes 1:00 | One quiet warning | none |
| Win, Lose, Draw | The end card appears | A short phrase of two to three seconds each | A long tick |

The tone matches the look: wood, metal and radio-like clicks, not synthetic beeps or coins.

## Scope

1. **Sounds.** These are short and simple enough to synthesise offline with a script in `tools/audio/` (documented and rerunnable), or to source under CC0 as in task 03. Either way they go through the same preparation and onto the sound board with two candidates each.
2. **Haptics** `src/ui/haptics.js`: a thin wrapper over `navigator.vibrate` that follows the `haptics` setting and does nothing where the API is missing. Safari on iPhone has no vibration API; say so in the README and do not try to work around it.
3. **Wiring.** Interface cues play on the interface bus, unplaced. A cue for an order plays at the tap, not when the server answers, so it never feels late; a refusal that arrives afterwards plays the refused cue.
4. **Restraint.** Selecting several tanks at once plays one cue. No cue repeats faster than about ten times a second.

## Acceptance criteria

- [ ] Every row of the table is wired, online and in the sandbox.
- [ ] With Sound at zero and Haptics off, nothing plays and nothing vibrates.
- [ ] A double-tap that selects every tank of a kind gives one cue.
- [ ] The win, lose and draw phrases start with the end card and are not cut by a quick Rematch (they fade).
- [ ] Node tests cover the mapping from selection and match events to cues, including the repeat guard.
- [ ] The report lists what the owner must judge by ear and on a phone in the hand.

**Depends on:** 03. It can run next to 04.
