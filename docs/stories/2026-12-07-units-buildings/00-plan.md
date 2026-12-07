# Units and buildings: the plan (7 December 2026)

The owner asked for seven features on 7 December 2026 and said: "werk al deze functies uit, en kom met plan. Zorg dat je niet vergeet, ik wil markdown files met veel detail voor alle stories."

This folder holds one story per feature (01 to 07, in the owner's numbering) and three shared groundwork stories (08 to 10). Every story is sized for one agent and names the real files and functions to change. **Owner's words win** over every default here. A default is a proposal and shows up again under "Open questions".

Grounding: written against `feat/polish` at `daebe5e` (t47: hills block vision). Numbers are relative to `src/sim/rules.js`, not the README: the README has a few stale values (light damage, Hornet damage, salvage shares). The owner's earlier decisions in `docs/superpowers/specs/2026-12-06-salvage-economy-design.md` (placement on a phone, one factory, buildings with hp, a rocket tank with a minimum range) are reused where they still fit. Where the new words differ, the story says so.

## The stories

| # | Story | Owner's ask (short) | Size | Model |
|---|---|---|---|---|
| [01](01-himars.md) | HIMARS (proposed: Scorpion) | "een soort HIMARS eenheid"; volley; can hit the base | L | Opus |
| [02](02-marines.md) | Marines (proposed: Moles) | 3 soldiers, light machine gun, can be run over by tanks | L | Opus |
| [03](03-mines.md) | Mines | seen by the enemy "maar niet heel goed", sink into the ground, much damage | L | Opus |
| [04](04-recon-buggy.md) | Recon buggy (proposed: Hare) | cheap, fast, through water, quick uphill, light gun, dies fast | M | Sonnet |
| [05](05-turrets.md) | Turrets | place a rocket turret or a gun turret | M | Sonnet |
| [06](06-workshop.md) | Workshop | extra building near the base; needed for the big tank and the HIMARS; they come out and repair there | L | Opus |
| [07](07-manual-repair-only.md) | Manual repair only | "de automatic repair functie mag weg" | S | Sonnet |
| [08](08-infra-unit-kinds.md) | Infra: one table of unit kinds | (groundwork for 01, 02, 04, 06) | M | Sonnet |
| [09](09-infra-structures-placement.md) | Infra: placeable structures and the placement flow | (groundwork for 05, 06) | L | Opus |
| [10](10-infra-area-damage.md) | Infra: area damage (splash) | (groundwork for 01, 02, 03) | S | Sonnet |

Model choice: Opus where the sim changes in ways that can break determinism, the island's connectivity or fog fairness, or where the bot needs new tactics (09, 06, 01, 02, 03). Sonnet for features on existing rails (04, 05) and careful refactors with a checklist (07, 08, 10). Haiku only for a docs-only pass: each story updates the README itself; if one does not, a Haiku agent can sweep README, How to play and hints at the end (not a separate story).

## Build order

```
07 manual repair ─┬─ 08 unit kinds ── 04 buggy
                  │        │
                  │        └──────────────┐
                  ├─ 09 structures ── 06 workshop ── 05 turrets
                  │                        │
                  └─ 10 splash ────────────┴── 01 HIMARS
                         └──────── 02 marines ── 03 mines
```

1. **07 Manual repair only** (S). Smallest, the owner asked for it plainly, and it slims the tank tuple, `createTank` and the options bar before the others touch them.
2. **08 Unit kinds** (M). Before any new kind; otherwise five stories each hunt the same twenty lists.
3. **04 Recon buggy** (M). The first new kind proves 08. Cheap to build and immediately fun. Brings `shot_mg` and the per-kind water factor.
4. **09 Structures and placement** (L). Must come before the workshop and the turrets.
5. **06 Workshop** (L). Gates the Bison (a balance change) and the HIMARS.
6. **05 Turrets** (M). Only needs 09; after 06 so turrets may stand near the workshop too. Can swap with 06 if the owner wants turrets sooner.
7. **10 Splash** (S). Small, but needed by 01, 02 and 03. Can be built at any point after 07; put it right before 01.
8. **01 HIMARS** (L). Needs 06 (built there) and 10. The owner's first item, but it depends on the most.
9. **02 Marines** (L). Needs 08 and 10.
10. **03 Mines** (L). Needs 02 (the layers) and 10.

Parallel work is possible after step 2: track A (09 → 06 → 05) and track B (04, 10, then 02 → 03). 01 waits for both. Two agents in parallel worktrees will meet in `combat.js`, `match.js` `stepMatch`, `protocol.js` (tuple fields) and `bot.js`: merge one track's story before the other track's next story starts, and append tuple fields at the end in merge order.

Per the deploy memory (polish run): each reviewed story is fast-forwarded into main and pushed, one at a time.

## Shared refactors (where they live)

| Refactor | Story | Why it is shared |
|---|---|---|
| `src/sim/kinds.js`: one table of unit kinds (class, gun, buy building, stamp code, sounds) and a checklist test | 08 | every new unit (01, 02, 04) and the workshop's buy rule (06) |
| Track stamp flags re-encoded (kind code `& 15`, `STAMP_PIVOT` 16) | 08 | a 4th kind would collide with the pivot bit (`flags & 3` today) |
| Per-kind `waterFactor` in `drive.js` **and** `navpath.js` (router), `nav.water` / `nav.dry` arrays | 04 | without the router change the buggy still drives round ponds; later kinds get the rule for free |
| `src/sim/structures.js`: runtime buildings, `orderPlace`, pure `canPlace` (shared by page and server) | 09 | workshop (06), turrets (05) |
| Runtime nav blocking that also updates `nav.baseSpeed` (else `reblockWrecks` reopens buildings) plus a connectivity check | 09 | every placed building |
| Extra sight blockers passed to `lineClear`/`canSee`/`canSeeBase` (the static `sightBlockers` cache cannot hold runtime buildings) | 09 | buildings block shots; turrets and the HQ launcher use it |
| Id ranges: tanks/shells `nextId`, scrap 100000, structures 200000, mines 300000; `combat.js` `sightKey` rewritten for large ids | 09 (03 if earlier) | structures and mines as targets |
| Buildings as targets: `targetOf`, `fireShell`, `land()` generalised from the HQ | 09 | workshop, turrets, the HIMARS hitting buildings |
| Vision sources beyond tanks and the HQ (`eachSource`, `visibleTo` on feat/polish) | 09 | workshop and turrets see; mines' spot rule (03) uses `visibleTo` |
| Build queue, doors, spawn spot and repair door per building, not per side | 06 | the workshop's own queue, door and repair door |
| One defence-gun loop (`stepHqDefence` → `stepDefences`) for the HQ and turrets | 05 | rocket turret = Hornet; gun turret |
| `blast()` area damage | 10 | HIMARS rockets, mines, splash against squads |
| Firing gates per weapon: stand-still + deploy, minimum range, side-vision targeting, volleys | 01 | HIMARS; the rocket turret's minimum range (05) |
| Soft bodies (vehicles ignore enemy infantry), crushing, weapon-vs-target shares | 02 | marines; the mines' "infantry do not trigger" rule (03) |
| A ground-tap mode armed from the options bar | 03 (09 has its own placement mode) | [Lay mine]; can later serve other targeted actions |
| Hidden world objects filtered per side on the server | 03 | mines; a pattern for anything else hidden later |

## Proposed names (proposals: the owner picks)

In the style of Jackal, Bison, Mule and Hornet: short English animal names. `src/ui/names.js` is the one place they live.

| Thing | Kind in code | Proposal | Alternatives | Why |
|---|---|---|---|---|
| Recon buggy | `buggy` | **Hare** | Ferret, Fox | fast, light, runs away |
| HIMARS | `artillery` | **Scorpion** | Rhino, Mantis | strikes from far with its tail; avoids the real name on screen |
| Marines (mine layers) | `marines` | **Moles** | Rats, Badgers | they dig mines into the ground |
| Gun turret | `gunTurret` | **Badger** | Mastiff | dug in, stubborn |
| Rocket turret | `rocketTurret` | **Hornet** | Wasp | the same weapon as the base's Hornet |
| Workshop | `workshop` | **Workshop** | Forge, Den | a building, plain word reads best on a button |
| Mine | (world object) | **Mine** | Tick | plain is clearer |

## Proposed numbers at a glance

Existing for comparison: Jackal 100 money / 110 hp / range 30 / 10 dmg per 1.0 s / vision 70; Bison 250 / 200 / 55 / 50 per 2.6 s / 55; Mule 150 / 110 / no gun / 45; Hornet (HQ) range 35 / 20 per 2.5 s. Start 200 money, +2 a second, cap 8 units, match 15 min.

| | Cost | Build | HP | Range | Damage / rate | Vision | Speed (grass) |
|---|---|---|---|---|---|---|---|
| Hare (buggy) | 60 | 5 s | 50 | 25 | 4 per 0.5 s | 85 | about 12 m/s |
| Scorpion (HIMARS) | 300 | 20 s (Workshop) | 90 | 25 to 110 | 6 x 22 per 18 s, splash 3.5 | 40 | about 6.3 m/s |
| Moles (3 marines) | 80 | 7 s | 90 (3 x 30) | 22 | 6 per 0.6 s (40 % vs armour) | 50 | about 3.2 m/s |
| Mine | 20 | 3 s digging | | | 60 + splash 4 m | | |
| Gun turret | 150 | 15 s | 350 | 45 | 14 per 1.4 s | 50 | |
| Rocket turret | 200 | 18 s | 300 | 8 to 60 | 30 per 3.0 s, splash 2 | 60 | |
| Workshop | 300 | 30 s | 900 | | | 40 | |

## Risks

1. **The HIMARS against the base.** The HQ is always visible and shells at it always hit today. A 110 m launcher outranges the Hornet (35 m) by far. Defaults in 01 (half damage to buildings, a hit draw for rockets at buildings, 6 s reveal after a volley, 90 hp) bring one launcher to about 13 to 17 minutes for an HQ alone (depending on its distance). Needs a balance run (`tools/balance.mjs --bots`) and the owner's call.
2. **No Bison before the Workshop.** Matches start with 200 money and no units. With a 300 Workshop the first Bison comes about two minutes in. The opening changes: more Jackals and Hares. Watch the bot-vs-bot match length.
3. **Placement can break the island.** A building in a choke can cut the bases apart or trap units. 09 has a connectivity check on a scratch copy of the grid, run on the server for every placement. It must also keep `nav.baseSpeed` in step, or a wreck pick-up reopens the building's cells.
4. **Determinism.** Crushing, volleys, mines and building construction all run inside the step. Each story fixes its order (`match.tanks`, then HQs, then structures, then mines by id) and its rng draws. Each has a two-run determinism test.
5. **Fog leaks.** Mines must be filtered on the server (03); buildings are sent only once seen (09); the HIMARS reveal goes through `seesTank` (01). A faint drawing alone would leak through the messages.
6. **Phone UI crowding.** The buy panel grows from 3 to 6 buttons, plus [Build]. At 844 x 390 that is tight. 08/06 keep one buy panel with badges; if it does not fit, scroll the panel or group the buttons (HQ / Workshop tabs). Check with `tools/screenshot.sh --phone` in each story.
7. **Server cost.** Side-vision targeting (01), mine spotting (03) and `canPlace` (09) add per-step work on the server. Each story caches per side per step or per 0.25 s.
8. **Tiny infantry on a phone.** Soldiers are 1.8 m tall; at the widest phone zoom (350 m) they are specks. The selection ring and pips must stay readable; the tap radius is per squad (28 px as for tanks).
9. **Two tracks merging.** `protocol.js` tuple fields and `stepMatch` order are shared; append fields at the end in merge order and rebase before each merge.

## Consolidated open questions for the owner

Asked in Dutch-friendly short form; each story repeats its own. Defaults are what will be built if there is no answer.

**Balance and rules**
1. HIMARS and the base: one launcher needs about 13 to 17 minutes alone to kill an HQ with the defaults. Stronger? (01; default as proposed)
2. HIMARS fires at anything its side sees (needs scouts), not only what it sees itself. OK? (01; default yes)
3. HIMARS is visible to the enemy for 6 s after each volley. OK? (01; default yes)
4. Splash hurts own units? (10; default no)
5. No Bison until the Workshop stands (about minute 2). Or keep Bisons at the HQ at a higher price? (06; default Workshop only)
6. The old plan had a level-2 factory upgrade for the rocket unit. Drop it? (06; default dropped: one building unlocks both)
7. A Bison cannot be repaired when the Workshop is gone. Or fall back to the HQ's door? (06; default no repair)
8. Mines: seen from 30 m when fresh, 12 m once sunk, only while a unit is near. Is that "niet heel goed"? (03)
9. Mines: 60 damage plus splash; soldiers do not set them off; 20 money each, max 10. (03)
10. Who crushes infantry: every enemy vehicle moving faster than a walk, buggy included? (02; default yes)
11. Can a squad that lost men be refilled at the HQ? (02; default no)
12. Hare dies from one Bison hit (hp 50). OK? (04; default yes)
13. Repair stays free for units now that it is manual? Buildings cost money to repair (0.3 per hp)? (07, 09; default yes and yes)

**Placement and buildings**
14. How far from the base may buildings stand: 70 m from the HQ (default) or "a quarter of the island" (the old plan)? (09)
15. Are enemy buildings hidden until seen once (default) or always visible like the HQ? (09)
16. Do ruins block driving forever (default, every trace stays)? (09)
17. Turrets: max 4 per side, near the HQ or the Workshop? (05)
18. Which units need the Workshop: Bison and HIMARS only (default), or also marines / buggy? (06)

**Names and look**
19. The names: Hare, Scorpion, Moles, Badger, Hornet (turret), Workshop. (00)
20. Show "HIMARS" anywhere on screen? Default no: a made-up name avoids copying a real system. (01)

## Done when

Every story's acceptance checklist is ticked, `npm test` is green, the README describes each feature, and a bot-vs-bot balance run with all units is reported to the owner with the base-kill share and the median match length.
