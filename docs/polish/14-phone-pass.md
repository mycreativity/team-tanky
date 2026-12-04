# 14 Phone pass and consistency review

**Model:** Fable 5.2. It reviews the whole across thirteen tasks and decides what is not good enough yet.

**Story:** As the owner, I want one pass over the finished polish on real phone sizes, so that the pieces built apart read as one game and nothing got slower.

**Read first:** `docs/polish/README.md`, every task file in this folder and its report in `.superpowers/sdd/2026-12-04-polish/`, `art/BRAND.md`, `art/LOOK_AND_FEEL.md`, `docs/cost-log.md`.

## Scope

1. **Walk the whole flow** as a player would, at 844 x 390 and at the OnePlus 7's size, on the `medium` and `low` presets, and on a laptop: first load, start screen, island choice, waiting, the opening, a full match against the computer (`?bot=now`), the end card, a rematch on another island, leaving, and a reconnect in the middle of a match. Take a screenshot of every step.
2. **Consistency.** Compare every screen with the brand document and the kit page: spacing, type sizes, colours, the wording and its tone, the icon style, how things enter and leave. List every deviation and fix it.
3. **Layout edge cases:** the notch and the home indicator in both landscape directions, a very wide phone, a tablet, a small laptop window, the rotate-your-device screen, and large system text.
4. **Things that fight each other:** a hint over an edge marker, a banner over the HUD, the settings sheet over the end card, the opening banner during a reconnect, sounds stacking at the moment a match ends.
5. **Cost.** Measure the frame time in a busy battle and on the start screen against the numbers in `docs/cost-log.md` from before the polish work, and the first-load size against the roughly 50 MB of before. Fix regressions or report them with their cause.
6. **Sound mix.** With the sound board and a full match: check by measurement that nothing clips, that combat, ambience and interface sit at their target levels, and list for the owner what only ears can decide.
7. **The README.** Bring its opening and "Playing online" sections in line with what the game now is.

## Acceptance criteria

- [ ] A screenshot set of the whole flow at phone and laptop size, stored with the report.
- [ ] A list of every deviation found, each one fixed or handed to the owner with a reason.
- [ ] Frame time and load size before and after, in `docs/cost-log.md`.
- [ ] No console errors or warnings through the whole flow.
- [ ] `npm test` passes.
- [ ] A short list for the owner of what to try on the real phones: the things an agent cannot judge (sound by ear, haptics in the hand, readability in daylight).

**Depends on:** all other tasks.
