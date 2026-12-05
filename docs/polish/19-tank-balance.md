# 19 Balance between the light and the heavy tank

**Model:** Opus 5.5. A measuring tool, then tuning of `RULES`, with the bot and the tests following.

**Story:** As a player, I want both tanks to be worth buying, so that choosing what to buy is a real decision and not "always heavy".

**Owner's request (5 December 2026):** "kun je ook de damage tussen verschillende tanks balanceren?" Then: "die lichte tanks gaan wel heel snel kapot. het zou ook mooi zijn als tanks minder makkelijk geraakt kunnen worden als ze rijden."

**Today** (`src/sim/rules.js`, prices from task 17):

| | Light (100) | Heavy (250) |
|---|---|---|
| Health | 100 | 260 |
| Damage | 15 every 1.5 s, 10/s | 50 every 3 s, 16.7/s |
| Range | 30 m | 55 m (+30 % from height) |
| Shots to kill the other kind | 18 on a heavy | 2 on a light |

For equal money (5 light against 2 heavy), the heavy wins almost always. It kills a light in 2 shots and fires from 25 m further away. The light's only edge is speed.

**Read first:**
- `docs/polish/README.md`;
- `src/sim/rules.js`, `src/sim/combat.js` (hit chance by distance, tree cover, height bonus, line of sight from task 18) and `src/sim/drive.js` (speed, slopes);
- `src/sim/bot.js` (its buy mix from task 17);
- `tests/combat.test.js` and `tests/bot.test.js`.

## Goal: the roles (the controller's; the values are the builder's to find)

- **Heavy:** the anchor. It wins at range and holds a point. It beats lights that charge it head-on across open ground.
- **Light:** the raider. It is fast, takes small points first, and wins when it reaches a heavy from the side or up close in a group. It must not be useless against heavies: a light's gun has to matter.
- **Equal money, open ground, start 50 m apart:** about even (40-60 % wins for either side over the seeds).
- **Equal money, start 25 m apart (the lights already close):** the lights win clearly (over 60 %).
- **Equal money, start 70 m apart on open ground with the heavies standing still:** the heavies win clearly (over 60 %).
- **Time to kill:** no tank dies in under 3 s from one enemy. A 1-on-1 between the same kinds takes 8–20 s, so the player has time to react.
- **Lights last longer (owner).** A light survives at least 3 heavy hits, where today it survives 2. Fix this with health, the heavy's damage, or the moving-target rule below.
- **A moving target is harder to hit (owner).** The hit chance falls with the target's speed: `hit *= 1 - MOVING_DODGE * min(1, speed / DODGE_SPEED)`. Starting values: `MOVING_DODGE = 0.35`, and `DODGE_SPEED` the light's top speed on open ground. A light at full speed is then 35 % harder to hit, and a heavy at its top speed about 20 %.
  - It stacks with tree cover and distance. The hit chance is never below 10 %.
  - The shooter's own speed does not matter: tanks fire on the move as today.
  - Moving is the light's defence, so a charging group of lights survives the approach better than one standing still.
  - Values go in `RULES`. The debug panel shows the hit chance of a selected tank's target.

## Method

1. **A measuring tool:** `tools/balance.mjs`. It runs seeded fights in the real sim, with no bot strategy: both groups attack the nearest enemy.
   - Cases: the three equal-money set-ups above; 1-on-1 for each pair of kinds; and 3 light + 1 heavy against the same mix.
   - Each case runs on an open fixture (flat, no trees) and on island_01's open ground.
   - Use 20 or more seeds per case. Print a table: win % per side, the value left (money worth of surviving tanks), and the mean fight length.
2. **The moving-target rule first** (above, in `combat.js`, with a Node test: the same shot hits less often at speed, deterministically per seed). Then measure again.
3. **Tuning.** Change only these, in this order of preference:
   - damage, reload and health per kind;
   - range;
   - a light-gun-against-heavy-armour factor, only if the others cannot reach the goal: one number, `RULES.armour`.
   - Keep the prices (100/250), the speeds and the capture times as they are, unless the table shows the goal cannot be met without them; then say so.
4. **Bot-against-bot on all three islands,** before and after (8+ seeds each): both sides still buy both kinds, and no side wins nearly all the seeds. The bot's buy mix may follow the new values.
5. **The tests follow:** `combat.test.js` cases that encode old numbers are updated to the new ones, and a new `tests/balance.test.js` runs a small version of the tool (few seeds, fast) that guards the three equal-money goals.

## Acceptance criteria

- [ ] `tools/balance.mjs` prints the table. The report shows it before and after, with the chosen values and why.
- [ ] The moving-target rule is in the sim, with a test. The table shows its effect on its own before the other tuning.
- [ ] The goals above are met, or the report says which one cannot be met and what it would take.
- [ ] Bot-against-bot results on all three islands, before and after, are in the report.
- [ ] How to play (task 06) and the README state the roles in one line each ("Heavy: long range, holds ground. Light: fast, strikes up close and from the side.").
- [ ] `npm test` passes.

**Depends on:** 18 (line of sight and slopes change every fight). Run it after 18 is merged.
