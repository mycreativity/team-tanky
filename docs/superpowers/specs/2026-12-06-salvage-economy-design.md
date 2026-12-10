# Salvage economy and base destruction (design)

**Date:** 6 December 2026. **Owner's words win** over every proposal marked "controller's call".

## Why

The owner (6 December 2026): the capture rings are "wat simpel, mist uitdaging". He wants money from harvesting, tank salvaging and building/evolving, and a win by destroying the enemy base. The game must stay **original**: not a clone of a known RTS. The classic harvester + ore field + refinery + build-anywhere loop is the thing to avoid as a whole.

**Success:** every minute holds real choices: where to get money, what to risk to get it, when to attack. Getting money always means risking something.

## Goals

- No capture rings, no score meter, no income from points.
- Money comes from:
  - a small base income;
  - **salvage**: wrecks and washed-up crates, towed home by a dedicated salvage tank.
- Buildings: one HQ per side from the start, and a **tank factory** the player places himself and can upgrade.
- Three combat tanks: light, heavy, rocket. Plus the salvage tank.
- The win: destroy the enemy HQ.
- The bot plays all of it, and stays unannounced in the UI text.
- Phone first (844 x 390), as today.

## Non-goals

- Free construction of many building types, walls or towers.
- Separate harvester and refinery units, and resource fields that are mined out.
- A tech tree beyond the factory's two levels.
- Factions (paused; see memory and `art/BRAND.md`).

## Anti-goals (failure even if it works)

- It reads as a Command & Conquer clone.
- Money flows without any risk taken, as the rings' income did.
- The phone controls get fiddly: building placement needs more than a tap or two.

## Constraints

- Levels are not rebuilt and their exported files are not changed. New per-level data (beach spawn lines and so on) goes next to the level as JSON, the way `capture_points.json` and `base_sites.json` do. It loads through `buildLevel` on both the page and the server.
- The sim stays pure and deterministic, with a seeded rng. The server is authoritative online.
- Every new value goes in `RULES`, so the admin page (task 22) shows it.
- Blender kit models, near + `_far`, in the existing low-poly style and runtime side paint.
- Keep everything in this repo. Deploy is a push to main.

## Approaches (picked: B)

- **A. All at once.** Nothing is playable for a long time, and one failure blocks everything.
- **B. Three playable steps, each live:** (1) rings out, HQ with HP, the base-kill win, the salvage tank with wrecks; (2) washed-up crates; (3) the tank factory with placement, upgrade and the rocket tank. The owner tunes each step with the admin page. **Picked by the owner.**
- **C. All models first, then the rules.** It looks good early, but we would learn late whether it plays well.

## Decided by the owner

- The game starts with **2 light tanks** per side.
- **Salvage tank:**
  - a tank with a crane, **no weapon**;
  - bought at the HQ, without the factory;
  - not part of the starting force;
  - tows wrecks and picks up washed-up items, and brings them back to the base.
- **Tank factory:** a separate building the player places himself, at most about **a quarter of the island** from his HQ. Level 1 unlocks the heavy. An **upgrade** to level 2 unlocks the rocket tank.
- **Rocket tank:** expensive, fires rockets at long range.
- The heavy's range goes down a little.
- **One cap** for the total number of tanks, whatever the kind (`RULES.unitCap`, already so).
- The win is destroying the enemy base.
- **Time limit (6 December 2026):** a match lasts 15 minutes (`RULES.matchTime` 900). If both HQs still stand then, the side whose HQ has taken the most damage loses. An exact tie is a draw.
- **Wreck value:** a share of the tank's price: an own wreck 30 %, an enemy wreck 50 % (`RULES.salvage.ownShare`, `enemyShare`). So a heavy wreck is worth more than a light one.
- **One factory** per side at most.
- **The battlefield keeps every trace (owner).** After 15 minutes the island is a real battlefield.
  - A tank that explodes leaves a permanent black soot mark on the ground, stamped into the wear map (`src/render/wear_stamp.js`, as the craters are). The mark stays when its wreck is salvaged.
  - A destroyed building leaves its ruin and a large scorch.
  - Tracks and craters are already permanent; nothing of it fades during a match.
  - Online, a reconnect restamps the marks (`restampAll`, as for craters). The marks also need to be in the full state.
- **Placing on a phone:**
  1. Tap "Bouw".
  2. The grid shows.
  3. Tap a green hex: a ghost of the building shows there.
  4. Tap ✓ to build or ✗ to cancel.
- **The salvage tank drives back to the base by itself** once it has picked up a wreck or a crate, and delivers it. After delivery it waits at the base for the next order (controller's call).
- **Auto mode:** a salvage tank can be set to automatic. A player may have **several salvage tanks**; they count towards `RULES.unitCap`.
  - **Option buttons (owner):** selecting a salvage tank shows a row of option buttons; "Automatic" is one, a toggle. With several salvage tanks selected it applies to all of them (shown as on when all are on).
  - (Controller's call) The row is one shared "options" bar for anything selected: a salvage tank shows "Automatic"; later the factory shows "Upgrade" and its buy buttons, and the HQ its own. It sits bottom centre, clear of the buy panel (bottom right), the box button and [All] (bottom left), within thumb reach at 844 x 390, and uses the shared tap size.
  - In auto mode it picks the nearest unclaimed wreck or crate. Two salvage tanks never claim the same one.
  - It skips loads within `RULES.salvage.dangerRange` of an enemy tank it can see.
  - It tows the load home, delivers it, and goes for the next.
  - A manual order switches auto mode off. Tapping "Auto" again switches it back on at any time (owner); the button shows its state.
  - With nothing to fetch it waits at the base.
  - The bot uses the same auto mode.

## Controller's calls (proposals the owner did not object to; the builder may refine them)

1. **Placement on the honeycomb.** While placing the factory, the existing debug hex overlay (`src/world/hexgrid.js`, `src/render/grid_overlay.js`) shows round the base. A hex is green where building is allowed: within the quarter-island limit, on flat, open, dry ground with no blocked nav cell under the footprint, and clear of other buildings. Elsewhere it is red. The building snaps to a hex centre, so one tap places it. Rotation faces the island centre.
2. **Quarter of the island:** `RULES.buildRadius` = 0.25 × the island's longest extent, measured from the HQ centre. The builder computes the extent from the level bounds.
3. **Salvage:**
   - one load at a time;
   - a wreck is towed: the salvage tank drives at `RULES.salvage.towSpeedFactor`;
   - a crate is carried;
   - money is credited on delivery inside a delivery zone at the own HQ (or the factory, if cheap);
   - an enemy wreck is worth more than an own wreck;
   - a salvage tank killed while loaded drops the load where it dies; a dropped wreck stays a wreck.
4. **A towed wreck** leaves `match.wrecks` while it is carried, so it blocks neither sight nor driving. Dropped or delivered, it is a wreck again where it lies (dropped) or is gone (delivered).
5. **Wrecks stay until salvaged** (owner: every trace of the battle stays). They keep blocking sight as today.
6. **Washed-up crates (step 2):**
   - they appear on beach cells at a seeded random time and place, along per-level beach lines;
   - a new tool, `tools/beach_lines.mjs`, writes those lines to `levels/<name>/beach_lines.json` from the coastline;
   - there is a cap on crates lying at once, and the value per crate is in `RULES`;
   - a crate shows on the edge markers when it lands, so players see where to go.
7. **Buildings have HP and are targets.**
   - Shells hit a building on its footprint (`baseDistance` for the HQ box), and line of sight to it counts as for a tank. There is no cover bonus.
   - The HQ has a lot of HP. **(Owner, 6 December 2026)** It has a small rocket launcher for defence, with low damage: it fires on its own at the nearest enemy tank it can see within `RULES.hq.defence.range`. It slows an attack down; it does not stop a group.
   - A destroyed factory is gone; rebuilding starts from level 1.
   - While the factory upgrades, it cannot build.
   - Tanks attack buildings with the normal attack order (a tap on the building).
8. **A small base income stays** (`RULES.income`, now 2500/s, shown as 2.5K; issue #32: every money amount x1000) so a side is never fully stuck. Elimination: a side whose HQ is destroyed loses. The old "no tanks and no money" rule goes; the HQ is the life.
9. **Rocket tank:**
   - long range, about 70 m (the old capture-ring range limit goes with the rings);
   - slow reload, high damage, weak up close: a minimum range of about 15 m inside which it cannot fire;
   - it needs line of sight like every tank.
10. **Heavy range:** 55 m down to about 45 m.
11. **Buy buttons:** the HQ sells light and salvage; the factory sells heavy (level 1) and rocket (level 2). Locked buttons show a lock and the building they need. Bought tanks spawn at the building that sold them.
12. **The bot:**
    - buys a salvage tank early and salvages wrecks away from fights;
    - places a factory within the limit towards the island centre, and upgrades it once it can afford to;
    - attacks the enemy HQ with a group;
    - defends its own buildings when they are hit.
13. **HUD:** HP bars on buildings when damaged or selected. An alert when an own building is under attack, with an edge marker.

## Step 1: rings out, base kill, salvage of wrecks

- Remove capture points, score and point income: the code, the HUD, the hints, How to play, and the bot's point logic. `capture_points.json` files may stay on disk unused, or go; the builder decides and says which.
- The HQ gets HP and can be attacked and destroyed. Destroying it ends the match.
- The salvage tank: model, buy, tow wrecks, deliver, money.
- The start force is 2 light.
- The bot follows.
- Tests and screenshots as in earlier tasks. `tools/balance.mjs` still runs.

## Step 2: washed-up crates

`tools/beach_lines.mjs`, crate spawns, pick-up and carry, edge markers, and the bot.

## Step 3: tank factory and rocket tank

The factory model with two levels (the level-2 look visibly upgraded), hex placement, build time, upgrade, buy buttons per building, the rocket tank (model, rockets with a visible arc and trail), the heavy's range, and the bot.

## Controller's calls after the builder check (minor)

- The salvage tank costs about 150K (150 before issue #32 made every money amount x1000), has light-like HP, a speed between the light's and the heavy's, and no gun. Target picking and `effectiveRange` must handle a unit without a gun. It counts towards `RULES.unitCap`.
- The delivery zone is a circle of about 12 m round the HQ.
- The capture code, `tools/capture_points.mjs` and the `capture_points.json` files are removed in step 1; the result function moves wherever the base-kill win lives.
- The tank spawn uses `spawnSpot` per building: bought at the HQ spawns at the HQ, bought at the factory spawns at the factory.
- Both sides see a crate land on the edge markers.
- `tools/beach_lines.mjs` writes plain JSON, so the owner may edit it by hand.
- "A quarter of the island" is a circle: 0.25 × the longest side of the level bounds, round the HQ.

## Later (owner idea, 6 December 2026, not in steps 1-3)

Automations for other units too, through the same options bar. Candidates (controller's proposal, to pick with the owner after step 1): "Guard base" (return and defend when the HQ is hit), "Hold position" (do not chase), "Patrol" (between two points). Step 1 builds the options bar so a unit kind can add buttons without changing the bar.

**Approved by the owner on 6 December 2026.**

## Left to the builder

The exact numbers (all in `RULES`, tuned with the admin page), the model details, the order of work inside a step, and the file layout.
