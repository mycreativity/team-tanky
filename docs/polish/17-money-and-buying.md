# 17 Money and buying tanks

**Model:** Opus 5.5. A rule change across the sim, the protocol, the bot, the HUD and the base from task 16.

**Story:** As a player, I want to earn money and spend it on new tanks at my base, so that holding points pays off and a lost tank is not the end.

**Owner's request (5 December 2026):**

> "geld verdienen door de vakken te bezetten, bij twee vakken krijg je extra geld. Teams ontvangen sowieso standaard geld per seconde. Hiervan kun je dan tanks bijkopen. Die moet je kunnen selecteren."

And then:

> "je moet kunnen zien hoeveel geld je hebt. en welke tanks je kunt kiezen, wat ze kosten en wanneer je ze kunt 'kopen', ofwel genoeg geld hebt. Kopen kan via op knop drukken met mini afbeelding van de tank erop + prijs. Als je hem koopt wordt die gespawned bij je homebase."

This is milestone 3 of `docs/superpowers/specs/2026-12-03-gameplay-demo-design.md`, brought forward in part. Where the owner's words above differ from that spec, his words win. Its starting values are used where he said nothing.

**Read first:**
- `docs/polish/README.md`;
- the milestone 3 parts of the gameplay-demo spec (scope "B", the value tables, "Spawning", the screen sketch with the buy buttons bottom right);
- `src/sim/rules.js`, `src/sim/match.js`, `src/sim/score.js` (its "holds 2 or more" condition was built for income), `src/sim/capture.js` and `src/sim/bot.js`;
- `src/net/protocol.js` and the server's order handling in `server/`;
- `src/net/online_view.js`, `src/ui/match_hud.js` and `src/input/selection.js`;
- task 16's report, for the base position (`.superpowers/sdd/2026-12-05-tanks-economy/task-16-report.md`).

## Decisions (the controller's; starting values for a playtest)

1. **Money per side, `match.money = [m0, m1]`, in its own small pure module.**
   - Income per second: a base income of **5** that always runs, plus **2** for each point the side owns, plus a **bonus of 5** while the side owns at least 2 of the 3 points. So: 5 with no point, 7 with one, 14 with two, 16 with all three. A level with one point gives 5, plus 2 when the side owns it.
   - It is credited every SIM_DT step and is deterministic.
   - Starting money: **300**.
2. **Prices:** light **100**, heavy **250** (the spec's table). The values go in `RULES` (`income`, `incomePerPoint`, `incomeBonus2`, `startMoney`, `cost`, `unitCap`).
3. **Start and cap.** Each side starts with **2 light + 1 heavy** (the spec's starting tanks) and may have at most **8** live tanks. Wrecks do not count.
4. **Buying.**
   - A buy is an order: `{type: 'buy', kind}`.
   - The sim accepts it when the side has the money, is under the cap, and a spawn spot is free. It then takes the money and spawns the tank at once.
   - Spawn spot: the spec's "Spawning" rule, just in front of the side's base building (task 16's `base_sites.json`), on the side facing the island centre, at the nearest free drivable spot. On a level without a base building, use the side's start point.
   - The new tank stands there and waits.
   - A refused buy gives a reason (`money`, `cap`, `blocked`) and the refused cue.
   - Events: `bought {side, kind, id}`.
5. **The new tank is a full unit:** selectable by tap, by double-tap on its kind and by [All], in the sim and in the online view. It is not auto-selected. It shows in task 07's force pips and in task 08's end statistics, which add "tanks bought".
6. **Winning stays as task 15 built it,** with one change from the spec: a side with no live tanks is eliminated only when it also has too little money for a light tank. As long as it can buy one, play goes on.
7. **The HUD.**
   - The money stays visible top left beside the menu button, as in the spec sketch: the amount and its rate, for example "340 · +14/s". When the bonus starts, the rate pulses once.
   - Bottom right, within thumb reach, there are two buy buttons, each with:
     - a mini picture of the tank, from task 16's check render of the new model, cropped to a small PNG or WebP in `assets/ui/`, side colour if cheap, else neutral;
     - its price;
     - a disabled look while the side cannot afford it, with a fill that shows how close the money is, so you see when it becomes buyable;
     - a "full" state at the cap (8/8).
   - A tap buys one; holding is not needed. Use the shared tap-size token. Do not cover the force pips, the hints or the [All] button. Use the interface cue for a buy, and haptics per task 05.
   - Readable on a phone at 844 x 390.
8. **The bot buys too.** When it can afford one, and keeps a small reserve after the first minute, it buys. The mix is about 2 lights for each heavy, more heavies when it is losing a fight. Bought tanks join the group that needs them: the hold group first, then the lights' point. It stays unannounced.
9. **Online.**
   - The full state and the snapshot carry both sides' money and rates.
   - The server validates the buy message (kind, rate limit as for orders) and ignores it from onlookers.
   - Tank ids for new tanks stay unique across the match.
   - A reconnect restores money and tanks.

## Acceptance criteria

- [ ] Node tests:
  - income with 0, 1, 2 and 3 points (5, 7, 14, 16 a second) and with a single point;
  - a buy takes the money and spawns in front of the base;
  - refusals for money, cap and a blocked spot;
  - the cap counts live tanks only;
  - elimination waits while a light tank is affordable;
  - a bought tank takes orders.
- [ ] Bot-against-bot runs (seeded) show both sides buying tanks, and no orders refused or invalid.
- [ ] Online: two pages see the same money; a buy on one page shows the tank on both; a reconnect restores the state; onlookers cannot buy.
- [ ] Screenshots at phone and laptop size:
  - the HUD with money and rate;
  - the buy buttons affordable, unaffordable (with the fill) and full;
  - a tank just bought at the base.
- [ ] How to play (task 06) and the README describe money and buying.
- [ ] `npm test` passes.

**Depends on:** 16 (the base building and the new tank models).
