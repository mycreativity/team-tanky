# 13 Start screen and island choice

**Model:** Opus 5.5. It reshapes the entry flow around a lobby with many states that must all keep working.

**Story:** As a player, I want to arrive at a start screen that shows the game and lets me pick an island by what it looks like, so that starting a match feels like the beginning of something.

**Read first:** `docs/polish/README.md`, `art/BRAND.md`, the README's "Playing online" section, `src/ui/play_overlay.js` (every lobby state and its model), `src/net/levels.js`, `src/net/online_game.js`, `server/lobby.js`, `src/render/camera_rig.js`, and the results of tasks 09 and 11.

## Today

The online page opens on the island with a small card in the middle: the title, [Play], and three buttons labelled Large, Small and Tiny. The island can be panned behind the card. The first player to tap Play chooses the island; the other player's page moves to it.

## Scope

1. **The start screen.** The live island is the background, as today, but presented: the camera drifts slowly along a composed path over the island while the start screen is up, and stops the moment the player touches the map. The wordmark sits at the top or to one side, clear of the middle of the picture.
2. **Island choice as cards.** One card per island with a small picture of it from above, its name, and what it means for the match in plain words (for example "Large: long drives, room to flank" and a typical match length). The pictures are rendered once per level with `tools/screenshot.sh` and stored where the server serves them (for example `assets/levels/<name>.jpg`), and a script can remake them. Do not run the Blender level build for them. Choosing a card changes the background island, with the loading screen of task 09 in between.
3. **Give the islands names.** Large, Small and Tiny become proper names with the size as a note. Propose names that fit the brand; add them to `src/net/levels.js` next to the labels.
4. **The primary action** stays one big [Play]. Under it, quiet links to How to play and Settings.
5. **All lobby states in the new layout:** connecting, idle, joining, waiting, the island already chosen by the other player (the choice is hidden and the screen says which island the match is on), loading another island, match in progress for a third visitor, reconnecting. The models in `play_overlay.js` stay the source of truth; extend them where a state needs a new field.
6. **From the start screen into the match.** When the match starts, the start screen leaves and the camera glides to the player's base as the opening banner of task 08 shows.
7. **Leaving a match.** A "Leave match" row in the settings sheet, with a confirmation, returns to the start screen. Decide with the server's rules what leaving means for the other player (today a player who closes the page keeps their seat for 120 s); do not change those rules without saying so in the report.

## Constraints

- The lobby rules stay: the first player to tap Play chooses the island, the computer opponent is not announced, a third visitor only watches.
- The camera drift draws frames continuously. On phones it must hold 30 frames a second, lower the cost if needed (a slower drift, a fixed pixel ratio), and stop when the page is hidden.
- The start screen must fit 844 x 390 with all three island cards visible without scrolling.

## Acceptance criteria

- [ ] A first visit shows the loading screen, then the start screen over the drifting island, then a match, with no flash of unstyled or half-built interface in between.
- [ ] Each island card shows its own picture, and choosing one is remembered on the device as today.
- [ ] Every lobby state has a screenshot in the new layout at phone and laptop size.
- [ ] The second player, whose island is chosen for them, sees which island and cannot change it.
- [ ] Leave match returns to the start screen, and what the other player then sees is described in the report.
- [ ] The frame rate on the start screen is measured on a phone preset and recorded in `docs/cost-log.md`.
- [ ] `npm test` passes, with the overlay model's tests extended for the new fields.

**Depends on:** 09 (the loading screen) and 11 (the kit).
