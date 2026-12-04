# Level selection report

Branch `feat/level-select` (from d482d21), worktree `/Users/jasper.steenweg/team-tanky/.claude/worktrees/agent-a89f270e13d464218`. Nothing is pushed or merged.

**Status: DONE_WITH_CONCERNS.** The concerns are listed at the end.

## Commits

- `b2555d0` Merge branch 'feat/tiny-island' into feat/level-select (conflicts in README.md and docs/cost-log.md; both sides kept)
- `a54689a` fix: island 02 ramps entered only at their feet: rock edges on the spur ramps
- `8d20d31` feat: level selection: the first Play chooses Large, Small or Tiny; the other phone follows
- final commit: `levelHref` keeps bare flags (`?debug` stays `?debug`), the cost-log prop count, and this report

## Step 0: island_03 merged, island_02's ramp hole closed

**`levels/island_02/build.py`**
- Each spur ramp now has a band of broken rock along its sides. The band runs 6.5 to 12 m from the ramp's centre line (`RAMP_EDGE`), at a rock share of 0.95. This is island_03's rule, painted last so that navigation blocks it.
- The band applies wherever the plateau raised the ground by more than 1 m.
- Island_02 needed one change from island_03's rule. The ground at the east ramp's foot stands about 3 m higher than at the west ramp's, so the east ramp rises less than 1 m above the ground along its lower half and the band was missing there. The rule now takes the larger rise of a node and its twin (`np.maximum(raised, raised[::-1, ::-1])`; the grid is symmetric node for node). Both ramps now close at the same places.
- Props went from 5,103 to 5,077 (detail props that stood on the new rock). The cost-log row says so.
- **Rebuild:** first I rebuilt the unchanged script, and it reproduced the committed files exactly. After the change, two builds in a row gave byte-identical output (shasum compared).

**`tests/island_02.test.js`**
- New constant `TREADS`: the built tread lines (the build's `table["ramps"]`, one node in four). The east tread lies up to 1.2 m off the west tread's twin, which is enough for a 6 m test circle to miss the tread.
- New check: the other ramp's mouth is closed, then the tread is closed with a 6 m circle at every point from 3 m above its foot to the bend onto the top. Each such cut must cut the top off from both bases. That is at least 10 cut points per ramp.
- This check **fails on the old level** at (263, 205.2).
- What it leaves out:
  - Below about 2.6 m of rise (the first ~28 m of each ramp), a tank can still come onto the ramp from the side. That is the same on island_03 (open below 1.5 m rise there). That stretch counts as the ramp's foot, so the 3 m threshold is not tuned to make the test pass.
  - Past the bend, the tread widens into the top's mouth. The existing mouth check (`RAMP_CUTS`) covers it.
- The fairness test still passes: own ramp foot 19.0 s for the bay and 18.9 s for the massif.

## Step 1: level selection

### Design

- **`src/net/levels.js`** (new, pure) holds the one shared list:
  - `LEVELS`: island_01 Large, island_02 Small, island_03 Tiny; `DEFAULT_LEVEL` is island_02;
  - `readLevelChoice` / `writeLevelChoice`: localStorage `tanky.level`, in try/catch;
  - `pageLevel(params, storage, sandboxDefault)`: `?level` first; then island_01 for `?sandbox`; then the device's last choice; then Small;
  - `levelHref`: the same address with `?level=`, without `?view`, and bare flags kept bare.
- **Protocol:**
  - `play` and `playBot` take an optional `level`. A level that is not in `LEVELS` is dropped, which gives the server's default.
  - `welcome` always carries `level`: null until somebody taps Play, and it also goes to connections without a seat.
  - `full` carries `level` too.
  - `rematch` takes no level.
- **Lobby** (`createLobby({..., defaultLevel, hasLevel})`):
  - The Play that takes side 0 sets `level`.
  - The second player, the bot (after the wait or with `playBot`), a takeover and every rematch play that level. A later Play's level is ignored.
  - The level is cleared only together with the seats (both players gone 120 s, or a lone waiting player gone 120 s). Then the next first Play chooses again.
  - Each match is built with `createMatch(level)`.
- **Server:**
  - `startServer` loads every level in `LEVELS` (`loadLevels`) unless `levels` (a Map) or a single `level` is passed in.
  - `makeMatch(name)` builds a fresh nav per match on that level.
  - `LEVEL` (default now island_02) is only the default; an unknown default is refused at start.
  - The start log names the levels. `server.levels` is exposed for tests.
  - **Not every folder in `levels/` is loaded.** The brief said "all levels in levels/". I loaded only the three playable islands: `kit_showcase`, `test_patch` and `vignette` are dev levels (test_patch and vignette have no sites), and loading them would cost about 30 MB more. Adding a level means one line in `LEVELS`.
- **Client (`client.js`):**
  - The page passes `level` (the folder it loaded).
  - When a welcome or full names another level, `onLevel(name)` runs once. The welcome's token is stored first, so the reload keeps the identity.
  - From then on nothing is handed to the page (welcome, full, snap or refused). This is the "client on the wrong level is moved" mechanism.
- **Page (`online_game.js`):**
  - `onLevel` shows the card "Loading the island…", then reloads with `location.replace(levelHref(...))`.
  - I chose a reload over loading in place. Every view in `main.js` is built from the level (terrain, water, props, decals, wear, detail), and another agent is editing `main.js`. A reload took 1.2 to 1.4 s on loopback.
  - The choice starts on the page's island when that is one of the three, else on the last choice. A tap remembers it, and Play sends it.
  - This one rule also covers the first player: if they chose an island other than the one behind the card, their Play's welcome moves the page there, and they arrive seated and waiting.
- **Overlay:**
  - `overlayModel` gets `levels`, `choice`, `locked` and `loading`.
  - Choices are shown only in `idle` while no level is set. They are greyed while joining or offline.
  - The `loading` card says "Loading the island…".
  - Three buttons sit under [Play], each 79 x 44 CSS px on an 844 x 390 phone (style.css `.level-choice`, `aria-pressed`).
- **`main.js` changes (small):**
  - two imports;
  - `levelName = pageLevel(params, defaultStorage(), DEFAULT_LEVEL)`;
  - `levelName` passed to `createOnline`;
  - the header comment for `?level`.
  - Nothing in the camera or focus code was touched.
- `index.html` modulepreloads `levels.js`. The README covers the server levels, the Playing online text and the `?level` row.

### Memory (Node 26, real `startServer`, after GC)

| | retained (arrayBuffers / external) | RSS after start |
|---|---|---|
| island_01 only (before) | 42 MB / 46 MB | 237 MB |
| all three levels | 67 MB / 71 MB | 297 MB |

- Start-up with all three levels takes about 0.25 s.
- Nav per match: island_01 43 ms, island_02 19 ms, island_03 40 ms.

## Tests

- `npm test`: **619 / 619 pass**. Before this task: 606 after the merge.
- `tests/level_select.test.js` (new, 10 tests):
  - the level list, storage in try/catch, `pageLevel`, `levelHref`;
  - the protocol;
  - the lobby: choosing and joining, the default, the bot (wait and playBot), takeover, rematch (two players and the bot), reconnect, and reset-then-choose-again;
  - a real server with fixture levels under the three names, where client.js over `ws` checks that:
    - the chooser's and the joiner's pages are moved;
    - the tokens are kept;
    - the reloaded pages are seated and the match runs on island_03;
    - a late visitor on the wrong level is moved and gets no welcome, full or snap;
    - a rematch keeps island_03;
  - LEVEL as default only, and a bad default refused.
- `tests/client.test.js`: a wrong-level welcome or full calls `onLevel` once, keeps the token and hands nothing on; a level of null or a page without a level never moves.
- `tests/play_overlay.test.js`: the choice model (shown, greyed, hidden when locked, the loading card).
- `tests/bot.test.js`: 3 seeded bot-against-bot duels each on island_02 and island_03. All end in eliminations, with no refused or invalid order. Side wins: 1/2 and 2/1. Offline runs had 8 and 6 duels of the same kind, all ending in eliminations with 0 refused orders.
- Updated for the new `level` field: `tests/lobby_bot.test.js` (its exact-keys check now includes `level`, the same in bot and human matches) and `tests/server_match.test.js`.

## End to end

- **Script:** `/private/tmp/claude-501/-Users-jasper-steenweg-team-tanky/4bb189e5-0d30-4c80-b744-84b06edf171c/scratchpad/levelsel/e2e.mjs`
- **Log:** `.../scratchpad/levelsel/run2.log`
- **Result: 18 / 19 PASS.**
- **Setup:**
  - Two headless Chromes (separate profiles), phone emulation 844 x 390 at DPR 2 with touch, `?debug&preset=low`.
  - The server is the worktree's `startServer` running in-process with the real three levels.
  - No other headless Chrome was running before or after (0 and 0). Both Chromes were killed by PID, the second one right after the two-player part.
  - Both servers were closed. No ports 8000 or 8200 were used.

**Part 1: A picks Tiny, B joins and lands on Tiny (two Chromes)**
- A's page opened on Small, with Large / Small / Tiny under [Play] and Small pressed.
- A tapped Tiny: it was pressed and stored.
- A tapped Play:
  - A's page reloaded to `?debug&preset=low&level=island_03` and A was seated and waiting;
  - the server's level was island_03;
  - B's page followed to island_03 by itself, with [Play] and no choice buttons; B's stored choice was untouched.
- B tapped Play:
  - the server's match ran on island_03 (450 x 280);
  - A was side 0 and B side 1;
  - each camera was at its own tanks by its own base: A at (112, 141) beside the bay base (94, 140), B at (338, 139) beside the massif base (356, 140).
- Orders by taps ([All], then a ground tap) from both phones: 5/5 destinations on the server for each side, and both sides drove.

**Part 2: A alone picks Large and gets the computer (one Chrome)**
- A fresh server (BOT_WAIT 15) offered the choice again.
- A picked Large and tapped Play. The page moved to island_01 and was waiting 1.4 s after the tap.
- The computer took side 1 15.1 s after Play, on island_01.
- A's camera was at its own tanks at (160, 299), and the computer's tanks drove.

**The FAIL**
- The brief "Loading the island…" card was not caught in the browser. The loopback reload is too quick, and the script's polling did not catch it even with 1.5 s of emulated latency on B.
- The card's model is covered by the overlay test, but it has not been seen on a screen.

**Screenshots**, in `/Users/jasper.steenweg/team-tanky/.claude/worktrees/agent-a89f270e13d464218/shots/level-select/` (git-ignored):
- `01-a-choice.png` (the choice, Small pressed)
- `02-a-tiny.png` (Tiny pressed)
- `04-a-waiting-tiny.png`
- `05-b-joins-tiny.png` ([Play] without a choice)
- `06-a-playing-tiny.png`, `07-b-playing-tiny.png`
- `08-a-orders.png`, `09-b-orders.png`
- `10-a-large.png`
- `11-a-waiting-large.png`
- `12-a-vs-computer-large.png`
- `results.json`

## Concerns

1. **Players on the end screen cannot change island.** The level is open again only once the lobby is cleared, and today that happens only after both players have been gone for 120 s. Two players at the end screen, or one player against the computer, must close the page and wait 2 minutes to pick another island. A "leave" or "change island" action is a design decision for the controller.
2. **Reload, not load in place.** A moved phone reloads the page. It is about 1.3 s on loopback; on a phone it is a few seconds, since the files are cached by ETag and the level files are fetched again. During the reload the "Loading the island…" card has not been seen in a browser (the e2e FAIL above).
3. **Only the islands in `LEVELS` are loaded**, not every folder in `levels/`; see Design.
4. **The server's default changed** from island_01 to island_02 (`LEVEL` still overrides it). The sandbox's default stays island_01.
5. **No real-phone test**, and the camera agent's `main.js` changes still have to merge. Mine are small and separate: the imports, the `levelName` line and the option passed to `createOnline`.
6. **Island_02's ramps:** the lowest ~2.6 m of each ramp can still be entered from the side, as on island_03. Island_02's prop count changed (5,077), and the island_03 report's comparison table still says 5,103.

## Round 2: change island at the rematch (controller ruling)

Commits: `292a3e5` merge of main 8be94ee (camera fix) into feat/level-select; it merged without conflicts (the camera agent's main.js edits and mine touch different lines; `levelName`/`pageLevel` lines intact), then `bc2f304` (below).

- **Protocol:** `rematch` takes an optional `level` (one of LEVELS; otherwise dropped = the same level). The `ended` welcome now also carries `nextLevel` (null until somebody asked).
- **Lobby:** the first rematch ask on the end screen sets `nextLevel` (its level, or the current one); the other player's ask joins it (its level ignored). `startMatch` switches `level` to `nextLevel`, so the rematch's welcome and full name the new level and a page on the old island moves there with the existing client rule (reload with `?level=`, seated again by its token). The ended match keeps its level until then, so nobody's page moves while the end screen is up. Against the computer the human's ask starts the next match at once on the level it names. Cleared on reset.
- **Page:** the Large / Small / Tiny row sits under [Rematch]: on Task 7's end card (`syncEndChoice` appends a `.level-choice` row to `#match-end .match-end-card`), or on the overlay's own end card (`endChoices` in `overlayModel`). The current level is pressed when the end screen appears; once somebody asked, the row shows `nextLevel` greyed. [Rematch] sends `{type: 'rematch', level}`; a tap is remembered as the device's choice.
- **Tests** (npm test **640/640**): lobby: rematch on the same level (and with no level), rematch with a new level by both humans (the first ask decides, the other's is ignored, the other end screen sees `nextLevel`, welcome/full of the rematch name it, a reconnect lands in the new match), vs the computer (new level at once, then the same again); real server: a rematch on another level moves both pages (client.js `onLevel`), nobody moves before the rematch starts, reloaded pages are seated and playing on island_03; overlay: the end choice model; protocol: rematch with a level.
- **E2E** (two headless Chrome profiles, phone emulation, killed by PID; 0 headless Chrome before and after): **6/6 PASS** — a match on Small; end staged by setting the match clock to 0.1 s before the end (the rules end it with their own 'ended' event: "Draw"); both end screens show Large / Small / Tiny under [Rematch] with Small pressed; A picks Tiny and taps Rematch; B's end screen shows Tiny pressed and greyed (server `nextLevel` island_03); B taps Rematch; both pages reload onto `?debug&preset=low&level=island_03`, seated 0 and 1, playing, the server's match on island_03, cameras on their own tanks. Script `/private/tmp/claude-501/-Users-jasper-steenweg-team-tanky/4bb189e5-0d30-4c80-b744-84b06edf171c/scratchpad/levelsel/e2e_rematch.mjs`, log `run_rematch.log` beside it. Screenshots: `shots/level-select/20-a-end-tiny.png`, `21-b-end-sees-tiny.png`, `22-a-rematch-tiny.png`, `23-b-rematch-tiny.png`.
- **Concerns:** on a level change the rematch starts while both pages reload (on a phone a few seconds of the new match pass with the tanks standing at their bases; the bot may already move). The first concern of round 1 (no way to change island after a match) is resolved.

## Round 3: review fixes (level-select-review.md)

1. **Level-change hold** (`server/lobby.js`, `LEVEL_GRACE` = 8 s).
   - The hello now carries the page's level (`{type: 'hello', token?, level?}`).
   - When a match starts while a seated player's page shows another level, the match is held. That covers a rematch on a new island, and a first player whose page is moving to the island it chose.
   - While held there are no orders (the queues are dropped), no bot, no clock and no snaps.
   - The hold ends when every seated player has a connection on the match's level, or after 8 s by `now()`.
   - The rule is the same against a person and against the computer, so the pause tells nothing. A page that names no level (an old client) is never held for.
   - `lobby.held` is a getter for tests.
   - Lobby tests cover:
     - a bot rematch to Tiny, released by the page's new hello, and released by the 8 s grace: during the hold, 60 steps leave `match.time` 0, the bot at 0 thinks, and no snaps;
     - two people: one page back is not enough;
     - the same level: no hold;
     - a first player whose page moves: held;
     - old clients: not held.
   - Mutant check: with the hold disabled, 2 tests fail.
2. **Dead page** (`client.js`).
   - `onLevel` returns false when it cannot move: an unknown level, or `moveTo` throwing. A throwing `onLevel` counts the same.
   - The client then clears `moved` and remembers that level as unmovable. Welcomes reach the page again, so the lobby screens work. That level's full and snaps stay away, and `onLevel` is not called again for it.
   - In `online_game.js`, a failed `moveTo` puts away the loading card.
   - Test added. Mutant check: the test fails without the reset.
3. **Token without storage.** I picked carrying the token in the URL hash, which keeps the reload working.
   - The client keeps the last welcome's token in memory for reconnects, and passes `onLevel(name, {token, stored})`.
   - When storage refused the token, `levelHref` writes it into the hash (`#moved&t=<token>`).
   - The new page reads it with `arrival()` and hands it to `connectGame({token})`, which uses it when storage has none.
   - `history.replaceState` takes the hash out of the address at once.
   - Tests cover: no storage (reconnect keeps the identity; `onLevel` gets `stored: false`; a carried token is used in the hello), and `arrival()` parsing.
4. **Remember only taps.** `onPlay` and `askRematch` no longer write the device's choice; only `chooseLevel` (a tap) does.
   - After a move (`#moved`), the page also removes `?level` from its address, so a later refresh opens on the device's own choice.
   - A `?level` the user typed (no `#moved`) stays.
5. **Tests added:**
   - `levelHref` idempotence, also on an address it made, and moving on from a moved address equals moving from the first; `pageLevel` reads the level back;
   - `nextLevel` with an invalid level reaching the lobby directly (the same level);
   - an asker who leaves and comes back keeps the ask;
   - the abandon clears `nextLevel` and `level`;
   - the protocol's hello with a level.
6. **Startup.**
   - `loadLevels` still fails the start, but now says which folder: "The level folder levels/island_09 (one of src/net/levels.js LEVELS) could not be loaded, so the server does not start: …". Tested.
   - `makeMatch` throws on an unknown name instead of falling back.

**Tests:** `npm test` passes 645 / 645.

**E2E** (one headless Chrome, `?bot=now`; 0 headless Chrome before and after; killed by PID): **6 / 6 PASS**.
- Script: `/private/tmp/claude-501/-Users-jasper-steenweg-team-tanky/4bb189e5-0d30-4c80-b744-84b06edf171c/scratchpad/levelsel/e2e_hold.mjs`; log `run_hold.log` beside it.
- Steps:
  - a match against the computer on Small;
  - end staged by setting the clock to 0.1 s before the end;
  - A taps Tiny under [Rematch], then Rematch;
  - the server is held for 710 ms while the page reloads: match time 0, the computer's tanks moved 0.00 m, 0 thinks;
  - the page comes back on Tiny, seated, its address `?debug&preset=low&bot=now` with no `?level` and no hash;
  - the hold is released by the page's hello, not by the grace;
  - then the clock runs (5.1 s) and the computer drives;
  - Tiny is remembered (it was tapped).
- Screenshots: `shots/level-select/30-a-end-tiny-vs-computer.png`, `31-a-rematch-tiny-vs-computer.png`.

**Concern:** with 300 ms of emulated latency, the page took about 8 s to load, because the module imports load one after another. The 8 s grace then ran out just before the page was back: the match started with 0.1 s to spare, and the computer could have moved first. On a slow phone network a longer `LEVEL_GRACE` (12 to 15 s) may be worth it, and the waiting player costs only seconds.
