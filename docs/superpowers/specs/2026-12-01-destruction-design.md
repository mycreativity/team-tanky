# Design: destruction (step 2 of the game)

Date: 1 December 2026

## Why this step, and why now

The owner wants the island to be destructible and wants this to get a lot of attention: "it should be fun for the player just to break things, without even playing the game." Trees fall when a tank drives into them. A shell that lands nearby leaves a crater and breaks the trees around it: some lose branches, some snap, some are gone. All damage stays for the whole game, so a long fight can leave the whole island in ruins.

This step comes directly after the island (step 1) and before sight and combat. It adds no opponent and no shooting tank. To make destruction playable on its own, it adds a bomb button: tap a spot and a shell lands there.

The reference for how damage looks is `art/boards/r4-A-na-gevecht.jpeg`.

## What gets built

A destruction system: rules that decide what breaks, how, and what it leaves behind; the visuals and sound that play that out; and a sandbox to try it.

### Goals

- Breaking things is fun by itself. Every hit gives an immediate, readable, satisfying result: something flies, something falls, something stays changed.
- No two hits look the same: the result depends on distance, direction, what was already broken, and the seed.
- A screenshot after a few minutes of bombing and driving shows the same kind of battlefield as the reference board: craters with scorched centres and raised rims, splintered stumps, fallen trees, bare standing trunks, rubble, crossing tracks.
- Everything that breaks stays broken and stays visible for the whole game. Nothing fades, heals or is cleaned up.
- A fully ruined island runs as fast as a fresh one: at least 30 frames per second on the OnePlus 7.
- Driving through trees always works and always costs time. Slowness is the price; in this game slowness is weakness.
- The rules are deterministic, so two players and a computer opponent will later see exactly the same destruction.

### Not in this step

Damage to tanks, wrecks, shooting from the tank, an opponent, bases, fire that spreads, weather, and destructible buildings. The bomb button is a sandbox tool; real weapons come with combat.

### What it must not become

- A physics toy that stutters on a phone.
- Destruction that looks the same every time.
- Trees that vanish or pop into a different model without anything happening in between.
- A game where a tree stops the tank, or needs a second run-up. This is a point-and-click game: the player gives a destination and the tank gets there.
- Damage that disappears, or a limit on how much can be destroyed.
- Cartoonish effects: no comic flashes, no bouncing debris.

## Approaches considered

1. **A real physics engine** (rigid bodies for every tree, branch and stone). Each crash would play out differently for free, but it is heavy for a phone, it conflicts with "all damage stays" because thousands of pieces would keep being simulated, and it is hard to keep identical between two players. Rejected.
2. **An own destruction system with rules and played animations (chosen by the owner).** The rules decide what breaks and into which state. The picture plays a short animation with loose debris, after which the result lies still in the landscape as ordinary static scenery. Runs on a phone, costs nothing once it has settled, and is identical for every player. The price is that every kind of damage has to be designed and made to look good by hand.
3. **Ground decals only** (craters and scorch marks as pictures, trees disappear). Cheap, but not fun. Rejected.

## Principles of the system

- **Rules and picture are separate.** The game state knows, for every tree, bush and rock, what state it is in, and holds the list of craters and of debris that has come to rest. The picture can always be rebuilt from that state alone.
- **Decide at once, show over time.** When something breaks, the rules decide the complete outcome in that same step: which way the tree falls, where it will lie, where each piece of debris lands. The animation that follows is only picture. Nothing in the rules waits for an animation.
- **Settle into scenery.** When an animation ends, what remains is static: a stump, a trunk on the ground, stones, a changed ground surface. Static remains are drawn like any other scenery, in batches, and only when in view.
- **No limit.** There is no maximum number of craters, fallen trees or debris, and nothing expires.
- **Seeded.** Every random choice comes from the seed and the event, never from the clock.

## Trees

A tree is in one of these states. It only ever moves down the list.

| State | What you see | Effect on the tank |
|---|---|---|
| Standing | The whole tree | Slow to push over (see below) |
| Stripped | Standing, but missing clumps of foliage on the side of the blast, scorched | Same as standing |
| Bare | A standing trunk with a few bare branch stubs, blackened | Same as standing |
| Fallen | A splintered stump, and the trunk with what is left of its crown lying on the ground | Bumpy and slow to cross |
| Crushed | The fallen crown broken flat, the trunk pressed into the ground | A little slow |
| Shattered | Only a splintered stump and scattered splinters | Free |

### Driving into trees

- The tank never stops for a tree and never needs a second attempt. It pushes on at a crawl (about 1.5 m/s) while the tree bends, cracks and goes over in the driving direction. A larger tree takes longer: about half a second for the smallest, about one and a half for the largest.
- The fallen tree lies ahead of the tank. Driving over it is slow (about 3 m/s) and bumpy: the tank visibly pitches and rolls over the trunk. Driving over it crushes it.
- Route finding knows this. Trees are no longer closed ground but very slow ground, so the tank goes around a forest when that is faster and through it when the destination is inside or the detour is long. The player can see the cost before committing: the route line shows where the tank will plough through.
- A falling tree that lands on another tree strips it; it topples it only if the other tree is clearly smaller. A chain never runs further than two trees.
- Bushes are simply flattened when driven over and cost almost nothing.

### Trees and blasts

Measured from the centre of a blast, in multiples of the crater radius:

- **Inside the crater and just beyond (up to 1.2):** shattered. The stump is thrown clear or splintered to the ground.
- **Close (up to 2.5):** the tree snaps and falls away from the blast. Its crown loses most of its clumps.
- **Further (up to 4):** stripped. It loses clumps on the side facing the blast, more of them the closer it stands, and that side is scorched. A tree that is stripped again may become bare.
- **Beyond that:** untouched.

Every tree is made of separate clumps of foliage, so stripping removes individual clumps and no two damaged trees look alike. Clumps and branches that come off fly away from the blast, land, and stay on the ground.

## Ground

- **Craters.** A blast lowers the ground into a bowl and throws up a rim. A small shell leaves a crater about 5 m across and 0.8 m deep; a large one about 10 m across and 1.8 m deep, which matches the reference (one to one and a half tank lengths).
- **Craters on craters.** They add up, to at most 3 m below the original ground. A crater that reaches below sea level fills with sea water.
- **Scorch and bare earth.** The centre is burnt black, fading outwards through dark earth to a lighter ring of thrown-up soil. Grass, tufts and small stones inside are gone. Tank tracks inside the crater are wiped out.
- **Ejecta.** Clods and stones are thrown out and stay as specks and small stones around the crater, densest near the rim.
- **Mud.** In muddy ground the bottom of a crater is wet and holds a puddle.
- **Effect on the tank.** Crater ground is slow (half speed). A crater never traps a tank and never closes a route.

## Rocks and small things

- **Rock formations** take damage per hit. After enough hits a formation cracks: boulders shift apart and one or two break off. After more it collapses into a field of rubble that stays, like the stone field in the reference. A large shell does this faster than a small one.
- **Rubble** is slow ground, not closed ground. Rock that is part of the terrain itself (cliffs, rocky hexes) is not removed in this step; only its surface gets scorched and scattered with stones.
- **Loose stones** are thrown around by a nearby blast and stay where they land.
- **Bushes** inside the close radius are gone; further out they are burnt bare.

## The moment itself

A hit has to feel good. From the first frame to the last wisp of smoke:

- **Incoming:** a shell falls for about half a second, with a small growing shadow on the ground and a falling whistle.
- **Impact:** a short bright flash, a burst of earth thrown up and outwards, a ring of dust racing over the ground, and a brief shake of the camera that is stronger when zoomed in close and weaker when far.
- **Follow-through:** clods and splinters rain down for a second or two, trees crack and fall one after another rather than all at once, needles drift down.
- **Aftermath:** a column of smoke that thins over about ten seconds, then a faint haze over the crater for about a minute. The smoke is the only thing that goes away; everything on the ground stays.
- **Driving into a tree:** the tree shudders and leans, the trunk cracks with splinters at the break, the crown whips down, dust and needles puff up where it lands.

## Sound

Step 1 had no sound. This step adds it, because half of the fun of breaking things is hearing it: the whistle and thump of a shell, earth pattering down, the crack and crash of a tree, the grind of a tank over a trunk, stone breaking. Sounds are generated in the browser rather than loaded as files, are quieter with distance from the camera's focus, and vary a little every time. A mute button is always visible. On a phone, sound starts after the first tap, as browsers require.

## The sandbox

- A small tool switch on screen: **Drive** (tap sends the tank) and **Bomb** (tap drops a shell), with a choice of small or large shell.
- Shells can be dropped as fast as the player taps.
- A **New island** button starts over with a fresh island, since nothing ever repairs itself.
- These controls are for this step. When combat arrives, the bomb tool moves behind `?debug`.

## Constraints

- Everything from step 1 holds: Three.js r160, no build step, no dependencies, rules separate from rendering and never touching the browser, fixed steps of 1/30 s, all randomness from the seed.
- **No physics engine.** Debris follows simple thrown arcs that are computed when the event happens.
- **Cost of a blast:** changing the ground, the navigation grid and the scenery for one large shell takes less than 8 ms on the OnePlus 7, so a hit never causes a visible hitch. Only the parts of the ground mesh that changed are rebuilt.
- **Cost of the aftermath:** static remains are batched per area and drawn only when in view. Moving effects (particles, falling debris, smoke) have a fixed budget; when many shells land at once, the oldest smoke thins first and the persistent results are never dropped.
- **Models are built for breaking.** Every tree model has a separate stump and upper part that hinges at the break, a splintered break surface that is hidden until it snaps, and a numbered clump of foliage for every part of the crown. Every rock formation is built from numbered boulders and has a rubble version. This requirement is added to step 1 so the models do not have to be rebuilt.
- **Prepared for combat:** the same blast function will be called by real weapons. Fallen trees and craters will matter for sight and cover in later steps.

## How we know it is done

- The rules have automated tests: tree states only move down the list; blast radii and directions; the tank always gets through a forest and takes longer than going around; craters never trap the tank or cut a route; the same events on the same seed give exactly the same world; rebuilding the picture from the state gives the same picture.
- A scripted run that destroys the whole island measures the frame rate against a fresh island.
- A screenshot after a scripted battle is placed next to the reference board and checked against the visual targets below.
- The owner plays with the sandbox on both phones and has the final say on whether it is fun.

## Visual targets from the reference board

- **D1 Craters.** Round but irregular bowls, one to one and a half tank lengths across. Black-brown scorched centre, a lighter raised rim of thrown-up earth, an outline broken by clods. Clearly lower than the ground around them, with a lit side and a shadow side.
- **D2 Ejecta.** Dark specks, clods and small stones scattered around each crater, thinning out over a few metres.
- **D3 Splintered stumps.** Stumps one to two metres high with a jagged top of pale, fresh wood that catches the light.
- **D4 Fallen trees.** Trunks lying flat with the crown still attached, pointing in clearly different directions, each with its stump nearby.
- **D5 Bare trunks.** Standing dead trees: a dark trunk with a few short bare branches, no foliage.
- **D6 Thinned groups.** A damaged group of trees is a mix: some whole, some thinned on one side, some bare, some down. Never all the same.
- **D7 Rubble.** A broken rock formation is a field of many grey stones of mixed sizes, spread over more ground than the formation covered.
- **D8 Churned ground.** Where tracks cross and turn, the ground is a mess of overlapping ruts with wet patches.
- **D9 The whole picture.** The battlefield still reads as the same warm, sunlit island. Damage is dark and earthy, not black and grey; grass and trees still dominate between the scars.

## Choices made by the builder, not the owner

These were not decided by the owner and can be changed:

- Sound is part of this step, generated in the browser.
- The sizes of small and large craters, and the blast radii for trees.
- A crater never traps the tank or closes a route; it only slows.
- Trees become very slow ground for route finding instead of closed ground.
- Chains of falling trees stop after two trees.
- Rock that is part of the terrain is not removed, only scorched.
- Smoke is the only thing that fades.
- The sandbox controls, and that the bomb tool moves behind `?debug` once combat exists.
- The detailed build plan for this step is written when step 1 is nearly finished, because it builds on code that does not exist yet. The stories carry the acceptance criteria until then.
