# 24 Random side (west or east) at the start of a match

**Model:** Sonnet. Lobby rule plus the sandbox test start.

**Owner (6 December 2026):** "ik wil ook random de kant (east/west) verdelen. als ik nu spel start, ben ik altijd blauw"

## State

Most of the work exists uncommitted in `.worktrees/t24` (branch `feat/t24-random-side`, from `aa6c7af`). It was written by a session that was lost; its last `npm test` run hung and never reported a result. Review that diff first; do not start over.

What the diff does:
- `server/lobby.js`: the first Play takes a random seat (`random() < 0.5`: side 0, west; else side 1, east); the second player gets the other seat. Sides stay the same in a rematch. `createLobby` takes an injectable `random` (default `Math.random`). The bot wait checks whichever seat the lone player holds.
- `server/main.js`: `startServer` passes `random` through.
- `src/main.js`: `?vsbot` gives the page a random side and the bot the other; the plain sandbox stays west.
- Tests: `tests/lobby_bot.test.js`, `tests/server_match.test.js`, `tests/level_select.test.js` updated.

## To do

1. Rebase `feat/t24-random-side` on the current `feat/polish` (it is behind by the contrast merge and the salvage docs).
2. Run `npm test`. If it hangs, find the test with `node --test tests/<file>` per file. Fix it. A lobby test that waits on a timer or a seat that never fills is the likely cause.
3. Check that nothing else assumes the player is side 0 (camera start, HUD colours, the hints, edge markers, the end card). Run `grep -rn "side === 0\|side: 0\|sides\[0\]" src server`.
4. Screenshots: one match start as each side (phone, 844 x 390).

## Acceptance

- [ ] With `random` injected, a lone first player can sit on side 1, and the match starts when a second player joins side 0.
- [ ] The bot fills the empty seat on either side.
- [ ] A rematch keeps both sides.
- [ ] A reconnect gets its own side back.
- [ ] `npm test` passes (`ℹ fail 0`).
