# 11 Win only when every building is down

**Size:** M. **Model:** Opus (the win rule, what a side without an HQ can still do, and the bot's goal after the HQ).
**Depends on:** 06 (the Workshop), 09 (structures). **Touches:** 05 turrets (they opt out of the rule).

## Goal

Owner (8 December 2026): "ik wil dat je alleen kunt winnen als alle gebouwen kapot zijn."

Decisions (8 December 2026):

- A side wins early only when **all enemy production buildings** are destroyed: the HQ **and** every Workshop (story 06).
- Turrets (story 05) do **not** count. The rule is data-driven: `STRUCTURES[kind].vital` (`src/sim/structures.js`); the workshop has `vital: true`, every other kind (turrets, the tests' kinds) leaves it out.
- At the 15-minute limit: owner, "wie het meest schade heeft gedaan, wint". The damage to **every vital building** counts (review, 8 December 2026): `result.js damageTaken` = the HQ's lost hp plus, per vital structure, what it lacks of the health its build progress gives it (a ruin: its whole health). The side whose buildings took more damage loses (`'damage'`); equal damage is a draw on the clock, `{winner: null, reason: 'damage'}`. The reason `'draw'` is only the mutual wipe, so the result card reads the reason, never the time.
- A destroyed HQ no longer ends the match while a vital building stands.

## The rule (`src/sim/result.js`, `structures.js standing`)

A side is **standing** while its HQ has hp left or it has a vital structure that is not a ruin. A Workshop still rising counts (it is not destroyed). After every step: both sides not standing: a draw (`'draw'`); one side not standing: the other wins, reason `'base'` (the key stays, so the game log and the admin insights keep counting old and new matches alike). Then the clock (above).

No stalling: a new building needs an own live anchor near it (`near: ['hq']`), so a side without an HQ can place nothing; it can only defend what stands.

## A side without an HQ

- **Income:** `RULES.income` keeps coming (it was "always"). Money buys at the Workshop only.
- **HQ build queue:** cleared when the HQ falls, as a fallen Workshop's: the unit in progress is lost, the queued ones not started and those ready but not out are refunded. A unit driving out keeps driving.
- **Buying:** an HQ kind (light, salvage, buggy) is refused `'locked'`; the buy panel shows it locked with "Needs HQ". Workshop kinds can still be bought.
- **Repair door:** gone. [Repair] on an HQ kind is refused `'invalid'` (as a Bison's without a Workshop); a tank inside the HQ's repair door is put out; one queuing for it gives up.
- **Salvage:** the salvage door is a ruin; a Mule drops its load at the ruin instead (`deliverRadius` of the HQ, as on a level without a base building), so salvage still pays.
- **HQ defence gun and base vision:** gone (they already needed hp > 0).
- **Placing:** impossible (no live anchor).
- **The enemy is shown the rest:** when an HQ falls, the enemy sees every vital building of that side at once (`seen` set), so "destroy the Workshop" is something a player (and the bot) can act on.

## Player-facing

- Moments lines when an HQ falls and the match goes on: "Enemy HQ destroyed: destroy the Workshop to win" (the winner of the HQ fight), "Your HQ is destroyed: defend the Workshop" (the loser).
- Result card: 'base' reads "Every enemy building is destroyed." / "Every building of yours is destroyed."; 'draw' (always the wipe, also in the clock's last step) "Both sides lost their last building at the same moment."; 'damage' "Time ran out; the enemy buildings had taken more damage." / "... your buildings ...", with no winner "Time ran out with equal damage on both sides."; the play overlay "A side lost every building." and "Time is up: the side whose buildings took less damage wins.".
- HUD meters: with a side's HQ down and a Workshop standing, that side's meter shows the Workshop's health, outlined in the danger colour (aria "Your Workshop" / "Enemy Workshop"); `match_hud.js workshopLeftInto`.
- Hint `base`: "Destroy the enemy HQ and Workshop to win". How to play and the opening goal: "Destroy the enemy HQ and Workshop."
- README "Winning" updated.

## Stats and log

`stats[side].hqLostAt`: match seconds when the side's HQ fell (null if never); in the game log beside `workshopAt`.

## Bot

- The strike goes on after the enemy HQ falls: its goal becomes the enemy's standing vital building (the nearest to its muster).
- `STRIKE_WORKSHOP_SHARE` tuned to 1 (the Workshop first when seen and on the way). island_03 bot duels, seeds 1-24, ending by destruction: 0 gave 8, 0.3 5, 0.5 8, 0.7 8, 1 gave 9 (wins 16 / 8). The test bar is 0.3 N of 24 (7).
- With its own HQ down it buys only Workshop kinds, sends only Workshop kinds for repair and does not save for a new Workshop.

## Acceptance

1. HQ down and a Workshop up (finished or rising): no result; the match goes on.
2. HQ and every Workshop down: the other side wins, reason 'base'; both sides in the same step: a draw.
3. No Workshop ever built: the HQ down wins at once (as before).
4. A non-vital structure (a test kind, later the turrets) does not keep a side in the match.
5. At the clock: the damage to every vital building decides (a ruin counts its whole health, a rising Workshop only what it lost); equal is `{winner: null, reason: 'damage'}`; 'draw' always reads as the wipe.
10. The HUD meter shows the Workshop left once the side's HQ fell.
6. Without an HQ: the HQ queue is refunded but for the unit in progress, HQ kinds are refused 'locked', repair at the HQ is refused, salvage still pays at the ruin.
7. The enemy sees the remaining Workshop when the HQ falls.
8. Bot: goes for the Workshop after the HQ; bot-vs-bot on island_03 (24 seeds) still ends by destruction in at least 0.3 of the duels; no invalid orders.
9. Determinism kept (`tests/kinds_determinism.test.js`).
