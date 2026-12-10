# Polish 13: Start screen and island choice (issue #13)

Branch `feat/t13-start-screen`, from main `0dc625d`.

## Owner decisions (issue #13, 9 December 2026)

Leave match: the computer takes over the leaver's side and the other player plays on; the leaver cannot return to that match. Tableland is accepted for island_03, and Longreach and Twin Coves for future levels. "Up to 15 min" is accepted.

### Review fixes (after "merge after fixes")
- **M1:** the lobby keeps the tokens that left the current match (`left`), and clears them when the match ends, a new match starts or the lobby clears. A leaver is told `full`: its start screen shows "On air" and which island, with no buttons, until the match ends. Its Play, Play the computer and Rematch, and a reconnect with the same token, never take the seat back. Another visitor may still take the computer's seat over. Once the match ends the leaver gets the normal start screen.
- **Browser check of M1** (shot `15-after-leave-vs-person-phone`): the page played a second person (a WebSocket peer) and left. The page went to `full` with "On air", "A match is on Tableland. Look around." and no buttons. A tap on Play the computer kept it `full`. The peer received only `playing` welcomes throughout.
- **L1:** a leave on the end screen no longer names the rematch island. The person's own Rematch names it; the computer's ready flag does not count as the first ask.
- **L2:** the game log keeps the mode the match started with (`online`) and each side's `leftAt` (match seconds).
- **L3:** the Leave row follows the lobby while the sheet is open, so a seat lost meanwhile hides it. `leave()` answers `sent`, `not-seated` or `offline`: only `offline` shows "Not connected"; a seat already gone just hides the row.

## The questions as they were put

1. **What Leave match means for the other player.** This is a server rule change: a new client message, `{type: 'leave'}` (`src/net/protocol.js`, `server/lobby.js` `leave`). What it does now:
   - Against a person, while playing or on the end screen, the computer takes over the leaver's side, as an open bot match. The other player is told nothing and plays on. On the end screen the computer counts as ready for the rematch, so a rematch the other player already asked for starts at once.
   - Alone (waiting), against the computer (closed or open), or with the other seat empty, the lobby is cleared at once, as when both players are gone `RULES.abandonTime` (120 s). The game log records `reason: 'left'`.
   - The leaver's token no longer holds a seat, so a reload does not seat it again. Its page shows the start screen.
   - (Fixed in review: the leaver now watches and cannot take its side back; see M1 above.)
   - (Fixed in review, L1: leaving on the end screen no longer names the rematch island.)
   - The 120 s seat hold for a closed page is unchanged.
   - Tested in the lobby (`tests/lobby_leave.test.js`, all five cases). In a browser only alone against the computer (shots 12 and 13, and a leave 60 s into a match with placement mode open). Leaving against a second person was not run in two browsers.
   - Alternatives: (a) the leaver forfeits and the other player wins with a new end reason; (b) no server change: the seat stays held 120 s and the leaver watches as "On air" until the match ends (the leaver cannot start a new match meanwhile).
2. **Island names.** `island_03` is **Tableland**, size note **Tiny**, line "Short drives. Three roads meet at the plateau." The name comes from its central plateau, which `levels/island_03/build.py` already calls "The Tableland". For future levels, proposals in the same spirit: **Longreach** (Large: "Long drives, room to flank.") and **Twin Coves** (Small: "Two bays, one ridge between."). These two appear only on the `?kit` page and in the three-card screenshots, with island_03's picture.
3. **One live island: one card or none.** The issue was written for three islands. Since 6 December only `island_03` is live, and `src/net/levels.js` on main already lists only it. The coordinator relayed the owner's wish: one live level shows its single card, presented, not as a choice. That is what is built. Two or three cards also fit 844 x 390 (shots 03 and 07). The other islands are not exposed as playable on main, so nothing was removed.
4. **Match length on the card** is "Up to 15 min" (`RULES.matchTime`), not a measured typical length. No real match-length data was taken.

## What was built

- **Start screen** (`src/ui/play_overlay.js`). The wordmark, tagline and sticker sit at the top left beside the menu button, with a text shadow. One glass panel at the bottom holds the island cards on the left. On the right are the status line, [Enter the arena], [Play the computer], and two quiet links, How to play and Settings. The panel is the only part that catches taps; the island pans and zooms around it. The overlay model gained `start` (status, live, wait, buttons, pick, cards, note, links) beside `card`, which is now the end card only, and `banner`. New input: `matchLevel`.
- **Every lobby state in the new layout:** connecting, idle, joining, waiting, island already chosen by the other player (only that card plus "This match is on <name>.", no choice, [Play] stays), loading another island, third visitor ("On air" with the live dot, which island, no buttons), reconnecting. While playing nothing changes, and the end card is as before.
- **Camera drift** (`src/render/drift.js`, pure; wired in `src/main.js`). A closed Catmull-Rom loop built from the level: west base, the middle seen from the north, east base, the middle seen from the south. It runs at a steady pace by arc length (about 3 m/s, 150 s a round) and stays inside the zoom limits. It eases in from the camera's own pose. It stops on pointerdown or wheel on the canvas and starts again only when the start screen comes back after a match. It is off with `?view`, with reduced motion, and in the sandbox. Each frame moves its clock by at most 0.1 s, so a hidden page, which draws nothing, comes back where it was.
- **Island cards** come from `src/net/levels.js`, which gained `title` and `blurb` next to `label`, plus `levelPicture()` and `levelOf()`. With two or more levels a tap on a card moves the page to that island (`moveTo`, the loading screen of task 09) and remembers it (`tanky.level`).
- **Pictures:** `tools/level_pictures.mjs` renders `assets/levels/<name>.jpg` (640 x 360, about 28 KB) through `tools/screenshot.mjs`. It uses the sandbox at the level's middle with all interface and tanks hidden; it does not run Blender and writes nothing in `levels/`. `tools/screenshot.mjs` now writes a JPEG when the name ends in .jpg.
- **No flash:** no frame is drawn (`requestRender` is gated) until the start screen is ready; the loading screen fades out at the first frame. That waits up to 3 s for the card pictures to decode and for the two faces the start screen uses late (Caveat Brush, Space Mono). Both new modules are modulepreloaded.
- **Into the match:** when a seated welcome arrives while the start screen is up, the camera glides (1.6 s ease-out, focus and width) to the own base or tanks. The opening banner of task 08 shows at the same time (shot 11). Measured after the tap on Play (focus x, z, view width in m): 0.2 s 247.2, 99.9, 173.2; 0.6 s 159.5, 122.8, 148.4; 1.2 s 102.3, 137.8, 132.3; 2.0 s 94.0, 140.0, 130.0 (the west base). It glides; it does not jump.
- **A match that is gone** (lobby reset, no seat, Leave match) also clears placement mode, the building ghosts, the selection and the open building menu, so nothing of it stays on the start screen.
- **Leave match:** `src/ui/leave_match.js` adds a row in the settings sheet, shown only while the page holds a seat. It asks first ("Leave this match?" [Stay] [Leave]); offline it says so and stays.
- **Debug hook:** `tanky.lobby.show({...})` sets the overlay to any state. Also `tanky.lobby.drift` and `tanky.lobby.stopDrift()`.
- Docs: README "Playing online", the `server/lobby.js` header, `docs/cost-log.md` (and the wiki's Cost-Log).

## Acceptance criteria

- [x] First visit: loading screen, then start screen over the drifting island, then a match, with no unstyled flash. Checked at `ready`: the picture is decoded (640 px) and both late faces are loaded. The panel enters with `kit-enter`. Evidence: shots 02 and 11. A real-phone look is still the owner's check.
- [x] Each card shows its own picture (`assets/levels/island_03.jpg`; the test checks the file exists for every live level). Choosing is remembered as before (`writeLevelChoice`). With one live level there is nothing to choose, so the move-on-choose path is covered by the model tests only.
- [x] Every lobby state has a screenshot at phone (844 x 390) and laptop (1600 x 900) size: `task-13-shots/01` to `13`.
- [x] The second player sees which island and cannot change it: shots 06 and 07, and the test "the island cards…".
- [x] Leave match returns to the start screen (shots 12 and 13). What the other player sees is above, and tested in `tests/lobby_leave.test.js`.
- [x] Frame rate on the start screen measured on the phone preset and recorded in `docs/cost-log.md`.
- [x] `npm test` passes: 1339 / 1339. The overlay model tests are extended. New: `tests/drift.test.js`, `tests/lobby_leave.test.js`.

## Frame rate

Phone preset (medium), 844 x 390 at DPR 3 drawn at 2x, in headless Chrome on the Mac: **60.0 fps** with the drift as the only thing asking for frames (median 16.7 ms, p95 17.5 ms; vsync-bound). WebGL render is 4.16 ms. After a touch it drops to 20 frames a second (only the sea). Laptop (high): 60.0 fps, render 8.05 ms. This is not a real phone; the owner should check the iPhone 16 and the OnePlus 7. Nothing had to be lowered. The adaptive resolution sees the drift's frames and would cut the pixel ratio if 30 fps were missed.

## Screenshots (`task-13-shots/`, each at `-laptop` and `-phone`)

01 connecting, 02 idle (one island, the game today), 03 idle with three made-up islands (the fit check), 04 joining, 05 waiting, 06 island chosen by the other player, 07 the same with three islands, 08 loading another island (the model's state; in the real flow the loading screen covers it), 09 a third visitor ("On air"), 10 reconnecting, 11 the match starting (glide and opening banner, the real flow with `?bot=now`), 12 Leave match asking, 13 after leaving (start screen again, real flow), and 14 the `?kit` lobby stages. States 01, 03-10 are the live page set by `tanky.lobby.show`, because they do not hold still; 02, 11, 12 and 13 are the real flow.

## Risks and notes

- `style.css` has one new contiguous block after the lobby block, one Leave-match block, and the kit-stage mirror lines; `tests/kit_tokens.test.js` now expects 4 short-screen blocks. #32 touches the buy panel, HUD, end card and How to play strings, not these.
- The kit's sticker sits above the stage edge on the `?kit` stages (cosmetic, kit only).
- Hidden-page behaviour is tested in Node (the drift clock clamp) and follows from requestAnimationFrame. It was not observed in a real background tab.
