# 25 Automations for other units

**Model:** Opus. It touches the sim (orders), the bot-like behaviour per unit and the options bar.

**Owner (6 December 2026):** "wellicht kunnen we andere eenheden ook nog voorzien van automations?"

**Depends on:** salvage step 1 (`docs/superpowers/plans/2026-12-06-salvage-step1.md`), task 5, which builds the shared options bar (`src/ui/options_bar.js`) and the `orderAuto` order. Step 1 makes the bar so that a unit kind can add buttons without changing the bar.

## Open: owner decision first

The spec (`docs/superpowers/specs/2026-12-06-salvage-economy-design.md`, section "Later") lists the candidates. They are the controller's proposal, and the owner has not chosen yet:

- **Guard base:** the tank goes back and defends when the HQ is hit.
- **Hold position:** the tank does not chase targets. It fires only at what comes in range.
- **Patrol:** the tank drives between two points the player sets.

Before building, ask the owner which of these they want, and for which tanks (light, heavy).

## Design notes

- Each automation is a flag on the unit, set through `match.js` orders. The page, the server and the bot all use that one path, the same as salvage `orderAuto`.
- A manual move or attack order turns the automation off for that tank, the same as with salvage.
- The sim stays pure and deterministic. Automatic behaviour must not search the whole map every step. Plan at most every `THINK_EVERY`, the same as the bot.
- Every new tunable value goes in `RULES` and in the admin page groups.
- The full state and the snapshots carry the flags, so they survive a reconnect.

## Acceptance

- [ ] The owner chose the automations.
- [ ] Each chosen automation has sim tests: it turns on, it does its behaviour, a manual order turns it off, and it survives a reconnect.
- [ ] The options bar shows the chosen buttons for a selection of that kind. In a mixed selection, a button changes only the units it applies to.
- [ ] Phone screenshot (844 x 390) with the bar for a combat tank.
- [ ] `npm test` passes.
