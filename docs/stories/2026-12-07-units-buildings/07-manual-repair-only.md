# 07 Manual repair only: remove Auto repair

**Size:** S. **Model:** Sonnet (a careful removal across many files; no new mechanics).
**Depends on:** nothing. Build it first: it shrinks the code the later stories touch (tank tuple, options bar, `repair.js`).

## Goal

Owner (7 December 2026): "de automatic repair functie mag weg. Repareren doet de speler altijd handmatig."

The [Auto repair] toggle and everything behind it goes. A damaged unit is mended only after the player taps [Repair] (or, for the computer, the bot's own manual Repair order). The repair door, the queue, the rate and the refusals stay as they are (t40), with two decisions of the owner (7 December 2026):

- "Eenheden repareren kost zeker geld, relatief duur, maar zeker goedkoper dan nieuw natuurlijk. Betalen per gerepareerde hitpoint." **Repair of units costs money, paid per hp repaired.**
- "Gebouwen repareren kan niet." **Buildings cannot be repaired at all** (stories 09, 05, 06).

## Player-facing behaviour

- The options bar no longer shows [Auto repair] for any selection. [Repair] keeps showing for selected damaged units that are not on their way, in a door or loaded (unchanged rule in `src/ui/options_bar.js`).
- A unit never leaves a fight for the repair door by itself.
- The repair line (`Repair queue: 2`, `Repairing 45 %`) and the blue progress bar stay.
- **Cost per hp.** The button reads "Repair · 65" (the price of mending the selected units to full, rounded). While a unit is repaired, its money leaves the account in step with the hp it gets back (a fraction carried per step, as the income is credited). When the money runs out the repair **pauses**: the unit stays in the bay holding its place, the line reads "Repair paused: no money", and it continues when money is there again (income is 2 a second). A move order cancels it; the hp already mended stays.
- **Refusal:** `orderRepair` is refused `'money'` when the side cannot pay for one second of repair (`rate x costPerHp`), so nobody queues with an empty purse.
- Infantry (story 02) are never repaired (no repair door for them); buildings are never repaired.
- How to play and hints: no text mentions Auto repair today (checked: `src/ui/how_to_play.js`, `src/ui/hints.js` have no hits). Nothing to change there.
- Sounds and haptics: unchanged (the [Repair] tap keeps the `move` cue).

## RULES

`RULES.repair` changes from `{ rate, autoBelow, quietTime, grace }` to `{ rate, costShare }`.

| Path | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `repair.rate` | 5 | more than 0 (unchanged) | Repair | unchanged |
| `repair.costShare` | 0.65 | 0 to 0.95 | Repair | Share of a unit's price that a repair from nothing to full costs. 0.65: a full repair of a Bison costs 162 against 250 new. Per hp it is `cost[kind] x costShare / hp[kind]`, so every kind scales with its own price. The limit stays below 1 so repairing is always cheaper than buying new. 0: repairs are free. |
| `repair.autoBelow` | removed | removed | | |
| `repair.quietTime` | removed | removed | | |
| `repair.grace` | removed | removed | | |

Cost per hp and per full repair with the defaults (one formula, no per-kind table in RULES): Jackal 0.59 per hp (65 full), Bison 0.81 (162), Mule 0.89 (98), Hare 0.78 (39), Scorpion 2.17 (195). Builder's helper `repairCostPerHp(kind)` in `src/sim/repair.js`, used by the sim, the options bar label and the bot.

The bot still needs a "hurt enough to go home" share. It moves into `src/sim/bot.js` as a builder's constant: `const REPAIR_BELOW = 0.4; // health share below which a retreated tank is sent for repair (was RULES.repair.autoBelow)`.

**Stored rules history.** `applyDiff` (src/sim/rules_diff.js) skips unknown paths, so a published version that still holds `repair.autoBelow` loads and applies fine. But [Revert to this] and [Load into form] on such an old version publish it again through `validateDiff`, which refuses it with `unknown rule repair.autoBelow`. Fix in `src/admin/admin_page.js` (the [Load into form] and [Revert to this] buttons, line ~221): pass old diffs through `checkDiff` and keep its cleaned `diff`, and show the dropped paths in the status line ("2 old rules left out: repair.autoBelow, repair.grace"). Add a test.

## Sim changes

- `src/sim/rules.js`: `repair: { rate: 5, costShare: 0.65 }`; rewrite the comment above it (no Auto repair, repair costs money per hp).
- `src/sim/rules_limits.js`: drop `'repair.autoBelow'`, `'repair.quietTime'`, `'repair.grace'`; add `'repair.costShare'` (0 to 0.95).
- `src/admin/groups.js`: drop the three `EXPLAIN` entries (lines about Auto repair); add the `repair.costShare` entry.
- `src/sim/repair.js`:
  - remove `orderAutoRepair`, the Auto repair branch of `stepRepair` (the `if (t.autoRepair)` block with `tank.quiet`, `repairAt`, `RETRY_AFTER`), and `enemyInRange` if nothing else uses it;
  - rewrite the header: orders are `orderRepair` only;
  - **pay per hp:** in the step where a unit in the repair bay gains `rate x SIM_DT` hp, first compute `dHp = min(gain, maxHp - hp)` and `cost = dHp x repairCostPerHp(kind)`. If `match.money[side] < cost` the unit gains nothing this step (paused, flag `t.repair.paused = true` for the line); else subtract the cost and add the hp. No rng. Money may not go below 0;
  - `orderRepair` refuses `'money'` (see above), after `'invalid'` and before queueing.
- `src/sim/drive.js` `createTank`: drop `autoRepair: false` and `quiet: 0`; keep `repair: null`. Update the comment on that line.
- Cancelling a trip: `match.js` `endOrders`, `combat.js` `orderAttack` (line ~194) and `salvage.js` (line ~142) set `t.repairAt = match.time + RULES.repair.grace`. Change all three to `t.repair = null` only.
- `src/sim/combat.js` `matchBusy` (line ~572): drop the `t.autoRepair && t.hp < RULES.repair.autoBelow * ...` term.
- `src/sim/bot.js`: replace `RULES.repair.autoBelow` (header comment and line ~270) with `REPAIR_BELOW`. Behaviour stays the same. The bot's own `const repairAt = new Map()` (line ~190, the `REPAIR_RETRY` memory) is unrelated to `tank.repairAt` and **must stay**: rename it `repairRetryAt` so the grep below is clean.

## Protocol

- Client message `{type: 'autoRepair', ids, on}` goes: remove it from the header and from `parseClientMessage` in `src/net/protocol.js`. An old page that still sends it gets `null` (ignored), which is the documented behaviour for unknown messages.
- Tank tuple: today `[id, side, kind, x, z, heading, turret, hp, mud, tow, auto, exit, autoRepair, repair]`. Drop `autoRepair` (index 12); `repair` moves from 13 to 12. The paused state needs no field: the page shows "Repair paused" when the tank is in the bay (its `repair` field is set) and own money is below one second of repair cost. Update the tuple writer (line ~172), `decodeTank` (line ~309) and the header comment.
- `src/net/interp.js` (line ~161): drop `autoRepair`.
- `server/lobby.js`: drop the `autoRepair` branch of `carryOut` (line ~344) and `'autoRepair'` from the accepted order types (line ~378).
- `src/net/online_game.js`: drop `autoRepair(ids, on)` (line ~355).
- `src/main.js`: drop the `'autoRepair'` option handler (line ~580) and the sandbox `autoRepair` hook (line ~1103).
- The page and the server deploy together; the page reloads on a redeploy (README "Server redeploy"), so no version shim is needed.

## Rendering

Nothing. The blue repair bar reads `repair` from the tuple; check its index after the shift.

## Audio

Nothing.

## Bot behaviour

Unchanged, plus money: a retreated tank below `REPAIR_BELOW` of its hp with no enemy near (as last seen) gets `{type: 'repair'}`, not asked again for `REPAIR_RETRY` s, **only when the bot's money is at least the price of repairing that tank to full plus `RESERVE`** (so it never parks a unit in the bay waiting for money; a tank it cannot afford to repair simply stays out). This was always a manual order, so the owner's rule holds for the computer too.

## Fog / vision

Nothing.

## Salvage

A salvage tank's Automatic mode (wreck fetching) is not Auto repair and stays. A loaded salvage tank still cannot be sent for repair.

## Repair

Where: the HQ's repair door, as today. Story 06 adds a second repair door on the Workshop. What: money per hp (above). Buildings cannot be repaired: there is no building repair order anywhere.

## Damage visuals

Nothing.

## Game log / dashboard

Per side: `repairSpent` (money paid for repairs). The dashboard shows it per match next to the money spent on buying. (No Auto repair field was logged.)

## Tests

- `tests/repair.test.js`: delete the Auto repair test (line ~138) and the grace test (line ~225); `RULES.repair` deep-equals `{ rate: 5, costShare: 0.65 }`; keep queue, rate, refusals, determinism and wire tests, with the tuple index shifted. New: a repair takes `costPerHp x hp` from the side's money (a Bison from 100 to 200 hp costs 81); a full repair of every kind costs `costShare x price`; with money 0 the repair pauses (no hp, no money) and resumes when income comes; `'money'` refusal; infantry are refused `'invalid'`; the cost never exceeds the price of a new unit (`costShare` limit).
- `tests/options_bar.test.js`: `optionButtons([light(1), light(2)])` is `[]`; a damaged tank gives `['repair']` only; drop the `autoRepair: true` case.
- `tests/protocol.test.js` / `tests/online_view.test.js`: tuple without `autoRepair`; `parseClientMessage({type: 'autoRepair', ...})` is `null`.
- `tests/bot.test.js`: the repair case still passes with `REPAIR_BELOW`.
- New: admin revert of a version holding a removed path publishes the cleaned diff and names the dropped paths.
- `tests/admin_explain.test.js` and `tests/rules_publish.test.js` pass (every RULES number has an explanation and a limit).

## Acceptance criteria

- [ ] `grep -rn "autoRepair\|Auto repair\|autoBelow\|quietTime\|repair.grace\|repairAt" src server tests` finds nothing (the bot's map is renamed `repairRetryAt`; `REPAIR_BELOW` does not match).
- [ ] Selecting any unit never shows [Auto repair].
- [ ] A tank at 10 % hp standing alone at the base for a minute does not go for repair.
- [ ] [Repair] still works end to end, online and in `?sandbox` (queue, door, rate, drive-out).
- [ ] The bot still repairs retreated tanks, only when it can pay.
- [ ] A repair costs money per hp (a full Bison repair about 162), pauses when money runs out, and the options bar shows the price.
- [ ] No building can be repaired.
- [ ] An old rules version with `repair.autoBelow` can be reverted to from the admin page.
- [ ] README's Repair paragraph no longer mentions Auto repair; `npm test` is green.

## Dependencies

None. Build it first.

## Out of scope

- Repair anywhere else than a door (Workshop door: story 06). Repairing buildings (the owner said no).

## Open questions (none left)

None. Decided by the owner on 7 December 2026: repair of units costs money per hp (`costShare` 0.65 proposed, so a full repair is about two thirds of the price); buildings cannot be repaired.
