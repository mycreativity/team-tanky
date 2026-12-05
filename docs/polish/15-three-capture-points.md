# 15 Three capture points

**Model:** Opus 5.5. A rule change that crosses the sim, the protocol, the bot, the view, the HUD and the level data.

**Story:** As a player, I want three places worth holding instead of one, so that a match is no longer one race to the middle with every tank.

**Owner's request (5 December 2026):** "er is nu 1 plek die je moet veroveren, dat is te weinig. het is nu 1 race naar het midden met alle tanks. beter om 3 plekken te hebben (grote en 2 kleinere?) en je moet er minimaal 2 in bezit hebben". The owner then left the details to the builder ("los het zelf op"). The decisions below are the controller's; they are starting values for a playtest.

**Read first:** `docs/polish/README.md`, `src/sim/capture.js` (its header is the current rule), `src/sim/rules.js`, `src/sim/match.js`, `src/sim/bot.js`, `src/sim/stats.js`, `src/net/protocol.js`, `src/net/online_view.js`, `src/render/combat_view.js` (the capture ring), `src/ui/match_hud.js`, `src/ui/awareness.js`, `src/ui/hints.js`, `src/audio/cues.js`, and the reports of tasks 05, 07 and 08 in `.superpowers/sdd/2026-12-04-polish/`.

## Today

- Each level has one site of kind `capture` (r 12.5 m) on the central plateau. One bar, one owner.
- At 10:00 the plateau owner wins; otherwise the side with the most total health; otherwise a draw.
- Both sides send every tank to the middle.

## Decisions

1. **Three points.** The existing central site stays and becomes the **big point** (r 12.5, `captureTime` 15 s). Two **small points** (r 8, capture time 10 s) are added, one on each flank of the centre line (north and south of it), far enough from the centre that a group cannot hold two at once.
2. **Fairness.** The two small points are a pair mirrored between the bases: each small point has the same route length from base 0 as its partner has from base 1 (within 5 %), and the two small points together are equally far from both bases. The big point stays where it is.
3. **The score meter.** Owner's clarification (5 December 2026): "het gaat erom dat de geldmeter pas gaat lopen als je 2 vlakken in bezit hebt", and asked whether that means a meter to win or real money: "beide". So each side has a **score meter** (0 to `RULES.scoreTarget`, starting value 180 s). It runs only while that side owns **at least 2 of the 3 points**: +1 per second held (as SIM_DT steps). It never drains. Owning one point or none: it stands still.
4. **The win rules,** in order:
   1. a side without live tanks loses ('eliminated'; both at once: a draw), as today;
   2. a side whose meter reaches `scoreTarget` wins at once, reason `'points'` (an early win, before the clock);
   3. at the end of the clock, the side with the higher meter wins, reason `'points'`;
   4. otherwise (equal meters) the side with the most total health wins ('health');
   5. otherwise a draw.
   Each point keeps today's bar behaviour (fills only with one side alone in the ring, stands still when contested or empty, must cross 0 before the other side fills it; `captured` and `lost` events now carry the point's index). Add events for the meter starting and stopping (`scoring` on/off per side) so the HUD, the lines and the cues can follow it.
   **Later, not in this task:** in milestone 3 (the mini-RTS with money, HQs and buying), owning at least 2 points also earns money. Build the meter as its own small pure module with a "runs while the side holds >= 2" rule, so milestone 3 can reuse the same condition for income.
5. **Where the small points come from.** Levels are not rebuilt and their exported files are not changed (README constraint). A Node script, `tools/capture_points.mjs`, picks the two small points per level from the nav grid (reachable from both bases, open ground with no blocked cells inside the ring, not in water, not on a ramp, gentle slope) and writes them to `levels/<name>/capture_points.json` next to the level files: `{"points": [{"x", "z", "r", "size": "small"}, ...]}`. The game loads that file with the level when it exists; a level with no such file keeps the single point and the old rule (the test levels and the sandbox fixtures keep working). The script prints the route lengths it measured. The owner may move a point by editing the JSON.
6. **The computer opponent** contests points, not just the middle: it splits its force to take and hold two points, prefers the two it can reach first, and still fights tanks in range. It stays unannounced.

## Scope

- **Sim:** the score meters `match.score = [s0, s1]` in their own pure module; `match.capture` becomes a list of three bars `[{owner, progress}, ...]` in the order big, small north, small south (or keep the old shape for single-point levels behind one code path; one shape for both is better). Rules for all three; per-point capture time in `RULES` (`captureTime` big, `captureTimeSmall` small). `duelResult` per the decisions. `stats.js` (task 08's end statistics, if it counts plateau time) counts time holding points.
- **Protocol and online view:** the snapshot carries the three bars; the welcome or full state carries the point positions. Old clients are not supported (both phones load the same page version).
- **View:** three rings on the ground, the big one as today, the small ones smaller, each in its owner's colour, with the progress shown as today.
- **HUD:** the single capture bar becomes three point marks under the clock (big centre, small either side, each filled by owner colour and progress) plus the two score meters (yours and the enemy's, filling towards `scoreTarget`, visibly running or standing still). Readable at a glance on a phone at 844 x 390. Keep task 07's force pips and task 08's lines working; the end card shows both meters.
- **Awareness and moments:** task 07's "plateau being taken" edge marker works per point. Task 08's lines and task 05's cues follow the new rule ("You hold 2 points", "The enemy holds 2 points", per point taken or lost, without flooding: at most one line at a time, as task 08 defines).
- **Hints:** task 06's plateau hint becomes "Hold 2 of the 3 points to win on time" (or the brand's wording in `art/BRAND.md`).
- **How to play** (task 06) and the README describe the new rule.
- **Bot:** decision 6.

## Acceptance criteria

- [ ] Each of island_01, island_02 and island_03 has `capture_points.json` with two small points that pass the script's checks; the script's route lengths are in the report.
- [ ] Node tests: three bars move independently; contested and empty points stand still; `captured`/`lost` carry the index; a meter runs only with >= 2 points, never drains; reaching `scoreTarget` wins at once; at the clock's end the higher meter wins, equal meters go to health, then a draw; a level without `capture_points.json` keeps the old single-point rule.
- [ ] Bot-against-bot runs (seeded) show both sides taking small points, and no match where one side's whole force sits in the middle ring all match.
- [ ] Online: two pages in a match see the same three bars; a reconnect restores them.
- [ ] Screenshots at phone and laptop size: the HUD with three point marks in a mixed state, the three rings on the ground, the end card after a points win (early and on time).
- [ ] `npm test` passes.

**Depends on:** 05, 06, 07, 08 (it changes what they show). Run it after 08.
