# 08 Match start and end moments

**Model:** Opus 5.5. It crosses the rules, the protocol and the page, and reconnects must keep working.

**Story:** As a player, I want a match to open and close with a moment, so that I know which side I am when it starts and can see how it went when it ends.

**Read first:** `docs/polish/README.md`, `src/sim/match.js`, `src/sim/combat.js`, `src/sim/capture.js`, `src/net/protocol.js` (the full state and the snapshot), `server/lobby.js` (how a match starts, and the hold while pages move to another island), `src/ui/match_hud.js` (the end card and its 0.7 s arming), `src/ui/play_overlay.js`, `src/net/online_game.js`.

## Today

- A match starts the moment the second player joins. The plateau bar's labels show which colour is yours, but nothing names your faction or your side of the island; the camera is simply at your base.
- The end card says "You win", "You lose" or "Draw", one line with the reason, and [Rematch] with the island choice.

## Scope

1. **The opening.** When a match starts, a banner for about three seconds: your faction's name and side in your colour ("The Fleet · west bay" or "The Mountain · east massif"; the faction names are working names from `art/LOOK_AND_FEEL.md` until task 10 settles them), and under it "Destroy the enemy or hold the plateau". The match itself starts as it does today; the banner does not block orders. A player who reconnects mid-match does not see it again.
2. **Turns of the match,** as a short line under the clock that fades after a few seconds: "You hold the plateau", "The enemy holds the plateau", "One minute left". At most one at a time; a newer one replaces the older.
3. **Match statistics in the rules.** `src/sim/match.js` keeps per side: tanks destroyed, tanks lost, shots fired and hits, and seconds holding the plateau. They are part of the match state, sent in the full state and with the result, so a player who reconnects at the end sees the same numbers. Pure and tested.
4. **The end card.** Under the title and the reason, a small table: you against the enemy for tanks destroyed, hit rate and time on the plateau. The card appears a moment after the last blast rather than over it, and the 0.7 s arming of [Rematch] stays. The battlefield stays visible around the card, and the camera can still be moved to look at it.
5. **Waiting screen.** While waiting for the other player, the card shows a quiet progress mark (CSS) and the text as today. It must not say or imply when or whether a computer opponent will join.

## Constraints

- The protocol stays backward tolerant within one deploy: the page reloads when the server is redeployed, so a version mismatch need not be handled beyond not crashing.
- The statistics must be identical for both players and in the sandbox.
- Banners are DOM and CSS and never force canvas frames.

## Acceptance criteria

- [ ] Both players see their own faction and side in the opening banner, also against the computer opponent and after a rematch on another island.
- [ ] A reconnect in the middle of a match shows no opening banner and the right statistics at the end.
- [ ] The statistics add up: one side's tanks destroyed equals the other's tanks lost; hits never exceed shots; plateau seconds of both sides are at most the match time.
- [ ] Node tests cover the statistics through a scripted match, their encoding in the protocol, and the banner model (which line shows when).
- [ ] The end card fits a 844 x 390 screen with the island choice, without scrolling.
- [ ] Screenshots: the opening banner for each side, each turn line, and the end card for win, lose and draw.

**Depends on:** 01 (tokens) and 07, which changes the same match HUD (`src/ui/match_hud.js`) and must land first. Task 05 adds the sounds for these moments.
