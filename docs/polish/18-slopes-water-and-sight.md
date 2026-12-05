# 18 Slopes, mud pools and line of sight

**Model:** Opus 5.5. Changes to the sim's driving, the nav grid, the router and combat. The bot and the hints follow.

**Story:** As a player, I want the ground to matter: hills slow tanks down, a mud pool can be crossed slowly, and a tank cannot hit what it cannot see. Then where I fight becomes a choice.

**Owner's request (5 December 2026):**

> "tanks moeten langzamer rijden als ze omhoog gaan. Afhankelijk van de stijlheid vertraagd de tank. Tanks moeten ook door het water in de modderpoel kunnen rijden, ook hier vertragen ze. Tanks moeten wel line of sight hebben om een andere tank te kunnen raken. line of sight in 3d."

**Read first:**
- `docs/polish/README.md`;
- `src/world/navgrid.js` (its header is the current ground rule: water bodies, deep and shallow, standing water in mud, `MAX_SLOPE_TAN`);
- `src/sim/drive.js` (speed per step);
- `src/sim/navpath.js` (route cost);
- `src/sim/combat.js` (its header says "There is no line of sight");
- `src/world/level.js` (`sampleHeight`, the prop colliders);
- `src/sim/bot.js`;
- the base footprints from task 16.

## Decisions (the controller's; starting values for a playtest)

1. **Uphill is slower, by steepness.**
   - A tank's speed is multiplied by a slope factor from the ground's grade along its heading: the rise per metre in the direction of travel, from `sampleHeight` over about the hull's length.
   - Uphill: `factor = max(UPHILL_MIN, 1 - UPHILL_K * grade)`, starting values `UPHILL_K = 1.6` and `UPHILL_MIN = 0.35`. A 20 % grade drives at about 68 %. Near `MAX_SLOPE_TAN` the tank crawls at 35 %.
   - Flat ground and downhill: 1. A small downhill boost, at most 1.1, is allowed if it reads well; otherwise leave it out.
   - Heavies feel it more: `UPHILL_K` × 1.25 for the heavy.
   - The values go in `RULES`.
2. **The router knows it.** Route cost uses the same factor per step direction, so a route over a hill costs more than one around it when that is quicker. Keep the router's estimate admissible, so it never overestimates. Keep the cost bot routes measure within the existing performance tests (`think()` well under 1 ms on average; base to base found quickly).
3. **Mud pools can be crossed.**
   - Find out why a tank cannot drive into the water of the mud pools today. Likely suspects: a pool classified as a deep body, the "too steep" rule at its banks, or rock weight.
   - Make every inland body of water that is not sea or connected to the sea drivable. Its speed falls with depth: standing water in mud at `STANDING_WATER_SPEED` (2 m/s) as today, and deeper inland water down to 1.2 m/s.
   - The sea and water joined to the sea stay blocked.
   - A tank in it gets muddy and throws spray, as standing water does today.
   - Do not change the exported level files. The level check (`level_check.js`, water depth) and its tests follow the new rule.
   - Report which pools on island_01, island_02 and island_03 change, with a screenshot of a tank crossing one.
4. **Line of sight in 3D.**
   - A tank can fire at a target, and a shell can hit it, only when a straight line from the shooter's muzzle (muzzleHeight) to the target's hull centre is clear of:
     - the terrain: sample `sampleHeight` along the line every 1 m, and the line must stay above the ground;
     - blocking rock formations and structures, including the base buildings, using the props' collider circles with a height;
     - wrecks, if cheap.
   - Trees do not block. They keep giving cover (the −40 % hit chance), so a fight at the edge of a wood is still possible. (Ruling, cheap to change: making trees block is one flag.)
   - Auto-fire picks only targets in sight.
   - An attack order on a target out of sight: the tanks drive towards it until they see it, then fire, as with a target out of range today.
   - High ground now matters twice: more range (the existing bonus) and a view over crests.
   - The check is cheap: done when a target is chosen and at most a few times a second per tank, never every frame on the page. Measure it, and keep the sim step within today's budget on the server.
5. **The bot follows the same rules,** so it does not shoot through hills. It prefers a firing spot with sight when it holds a point.
6. **Hints and How to play** say it briefly: "Hills slow you down", "You can only hit what you can see". Use the brand wording if `art/BRAND.md` has it. The selection or target ring shows "no sight" in a way the player can read: the tank turns its turret but does not fire, and the attack ring is amber dashed instead of solid.

## Acceptance criteria

- [ ] Node tests:
  - speed on flat ground, uphill at 10 %, 20 % and 40 %, and downhill;
  - heavy against light;
  - the router picks a detour around a steep hill when that is quicker;
  - a mud pool is crossed at reduced speed and the sea is not;
  - line of sight is blocked by a ridge between two tanks and clear over flat ground;
  - a shooter on a hill sees over a crest that blocks one below;
  - a rock formation blocks; a tree does not;
  - auto-fire ignores a target out of sight;
  - an attack order on a hidden target makes the tank drive until it sees it.
- [ ] Bot-against-bot runs (seeded) still end with fights, and no orders refused or invalid; the existing capture-point and duel tests pass.
- [ ] Performance: the server's sim step and `think()` stay within the existing tests, with the numbers in the report.
- [ ] Screenshots: a tank slowing on a hill (speed shown in the debug panel), a tank in a mud pool, and an attack held for lack of sight.
- [ ] `npm test` passes.

**Depends on:** 16 (the base footprint blocks sight). It can run before or after 17.
