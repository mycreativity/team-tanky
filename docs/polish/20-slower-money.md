# 20 Slower money and a smaller start

**Model:** Opus 5.5. A change to the starting values. The bot, the tests and the text follow.

**Owner's request (5 December 2026):** "het geld loopt te snel op automatisch ook. het is te makkelijk vanaf de start. begin met 1 kleine, 1 grote tank"

## Values (the controller's; already applied in `src/sim/rules.js`)

- `duelStart`: 1 light + 1 heavy per side (was 2 + 1).
- `income`: 2 a second (was 5). Points pay as before: +2 for each point and +5 while holding 2 or more. So the rate is 2 / 4 / 11 / 13 with 0 to 3 points.
- `startMoney`: 0 (was 300).
- Prices, cap, the per-point income and the bonus stay.

Elimination stays as task 17 built it: no live tanks and less money than a light costs. With 0 starting money, a side that loses both tanks early is out unless it has 100.

## Work

1. Update the tests that encode the old values. Use `RULES` values where a test can, instead of new literal numbers. Keep each test's intent:
   - money: income, crediting, buy, refusals, elimination, a bought tank takes orders;
   - match orderAttack;
   - the bot tests: buying mix, joining groups, bot against bot on every level, three points, against an idle player;
   - the online buy test.
   A test that needs money to buy sets `m.money` itself.
2. **The bot with less money.** Check its buy rule (its reserve after the first minute, and saving for a heavy) still makes sense at 2 a second. Check bot-against-bot on all three islands still ends with fights, both sides buy both kinds, and no side wins nearly all seeds. Adjust the bot's reserve or timing only if needed.
3. `tools/balance.mjs` and `tests/balance.test.js` (task 19) use equal money, not the start force. Check they still pass. Do not retune the tanks.
4. Text: How to play, the README and any HUD or banner copy that states the old numbers (5 a second, 300, two lights).
5. `npm test` passes.

Report the bot-against-bot results before and after: wins per side, tanks bought per kind, and the mean match length.
