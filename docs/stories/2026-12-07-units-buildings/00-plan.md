# Units and buildings: the plan (7 December 2026)

The owner asked for seven features on 7 December 2026 and said: "werk al deze functies uit, en kom met plan. Zorg dat je niet vergeet, ik wil markdown files met veel detail voor alle stories."

This folder holds one story per feature (01 to 07, in the owner's numbering) and three shared groundwork stories (08 to 10). Every story is sized for one agent and names the real files and functions to change. **Owner's words win** over every default here. On 7 December 2026 the owner answered the 20 open questions: the answers are in "Decisions (owner, 7 December 2026)" at the end, and every story now builds those decisions (no more proposals except the few items in "Still open").

Grounding: written against `feat/polish` at `daebe5e` (t47: hills block vision). Numbers are relative to `src/sim/rules.js`, not the README: the README has a few stale values (light damage, Hornet damage, salvage shares). The owner's earlier decisions in `docs/superpowers/specs/2026-12-06-salvage-economy-design.md` (placement on a phone, one factory, buildings with hp, a rocket tank with a minimum range) are reused where they still fit. Where the new words differ, the story says so.

## The stories

| # | Story | Owner's ask (short) | Size | Model |
|---|---|---|---|---|
| [01](01-himars.md) | HIMARS (Scorpion) | "een soort HIMARS eenheid"; volley; can hit the base | L | Opus |
| [02](02-marines.md) | Marines (Moles) | 3 soldiers, light machine gun, can be run over by tanks | L | Opus |
| [03](03-mines.md) | Mines (laid only by marines: 2 each, refill at the HQ for 20) | seen by the enemy "maar niet heel goed", sink into the ground, much damage | L | Opus |
| [04](04-recon-buggy.md) | Recon buggy (Hare) | cheap, fast, through water, quick uphill, light gun, dies fast | M | Sonnet |
| [05](05-turrets.md) | Turrets | place a rocket turret or a gun turret | M | Sonnet |
| [06](06-workshop.md) | Workshop (level 1 Bison, paid upgrade to level 2 for the HIMARS, visible on the building) | extra building near the base; needed for the big tank and the HIMARS; they come out and repair there | L | Opus |
| [07](07-manual-repair-only.md) | Manual repair only, repairing units costs money per hp, buildings cannot be repaired | "de automatic repair functie mag weg" | S | Sonnet |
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
5. **06 Workshop** (L). Level 1 gates the Bison (a balance change); the paid upgrade to level 2 (200, 20 s, visible on the model) gates the HIMARS.
6. **05 Turrets** (M). Only needs 09; after 06 so turrets may stand near the workshop too. Can swap with 06 if the owner wants turrets sooner.
7. **10 Splash** (S). Small, but needed by 01, 02 and 03. Can be built at any point after 07; put it right before 01.
8. **01 HIMARS** (L). Needs 06 (built there, Workshop level 2) and 10. The owner's first item, but it depends on the most.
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
| Buildings as targets: `targetOf`, `fireShell`, `land()` generalised from the HQ | 09 | workshop, turrets, the HIMARS hitting buildings (buildings are never repaired) |
| Repair costs money per hp: `repair.costShare`, `repairCostPerHp(kind)` | 07 | every repairable kind; the options bar price; the bot's rule |
| Cover for infantry: `marines.coverShare` on the hit chance and on `blast` damage, using combat.js `amongTrees` | 02 (10 reads it) | marines; mines' splash |
| Workshop level: `needLevel` on the kind, structure `level` and `upgrade`, `orderUpgrade` | 06 (08 table, 09 tuple) | the HIMARS lock |
| Vision sources beyond tanks and the HQ (`eachSource`, `visibleTo` on feat/polish) | 09 | workshop and turrets see; mines' spot rule (03) uses `visibleTo` |
| Build queue, doors, spawn spot and repair door per building, not per side | 06 | the workshop's own queue, door and repair door |
| One defence-gun loop (`stepHqDefence` → `stepDefences`) for the HQ and turrets | 05 | rocket turret = Hornet; gun turret |
| `blast()` area damage | 10 | HIMARS rockets, mines, splash against squads |
| Firing gates per weapon: stand-still + deploy, minimum range, side-vision targeting, volleys | 01 | HIMARS; the rocket turret's minimum range (05) |
| Soft bodies (vehicles ignore enemy infantry), crushing, weapon-vs-target shares | 02 | marines; the mines' "infantry do not trigger" rule (03) |
| A ground-tap mode armed from the options bar | 03 (09 has its own placement mode) | [Lay mine]; can later serve other targeted actions |
| Hidden world objects filtered per side on the server | 03 | mines; a pattern for anything else hidden later |

## Names (accepted by the owner, 7 December 2026)

In the style of Jackal, Bison, Mule and Hornet: short English animal names. `src/ui/names.js` is the one place they live. The owner accepted all proposals, and "HIMARS" is not shown on screen.

| Thing | Kind in code | Name | Alternatives | Why |
|---|---|---|---|---|
| Recon buggy | `buggy` | **Hare** | Ferret, Fox | fast, light, runs away |
| HIMARS | `artillery` | **Scorpion** | Rhino, Mantis | strikes from far with its tail; avoids the real name on screen |
| Marines (mine layers) | `marines` | **Moles** | Rats, Badgers | they dig mines into the ground |
| Gun turret | `gunTurret` | **Badger** | Mastiff | dug in, stubborn |
| Rocket turret | `rocketTurret` | **Hornet** | Wasp | the same weapon as the base's Hornet |
| Workshop | `workshop` | **Workshop** | Forge, Den | a building, plain word reads best on a button |
| Mine | (world object) | **Mine** | Tick | plain is clearer |

## Numbers at a glance

Existing for comparison: Jackal 100 money / 110 hp / range 30 / 10 dmg per 1.0 s / vision 70; Bison 250 / 200 / 55 / 50 per 2.6 s / 55; Mule 150 / 110 / no gun / 45; Hornet (HQ) range 35 / 20 per 2.5 s. Start 200 money, +2 a second, cap 8 units, match 15 min.

| | Cost | Build | HP | Range | Damage / rate | Vision | Speed (grass) |
|---|---|---|---|---|---|---|---|
| Hare (buggy) | 60 | 5 s | 50 | 25 | 4 per 0.5 s | 85 | about 12 m/s |
| Scorpion (HIMARS) | 300 | 20 s (Workshop level 2) | 90 | 25 to 110 | 6 x 22 per 18 s, splash 3.5 | 40 | about 6.3 m/s |
| Moles (3 marines) | 80 (incl. 2 mines) | 7 s | 90 (3 x 30); half hit chance and half splash among trees | 22 | 6 per 0.6 s (40 % vs armour) | 50 | about 3.2 m/s (walk only) |
| Mine | 20 per mine, paid at the HQ refill (2 per squad, 2 s each) | 3 s digging | | | 60 + splash 4 m | | |
| Gun turret (max 4 turrets, within 100 m of HQ or Workshop) | 150 | 15 s | 350 | 45 | 14 per 1.4 s | 50 | |
| Rocket turret | 200 | 18 s | 300 | 8 to 60 | 30 per 3.0 s, splash 2 | 60 | |
| Workshop (level 1) | 300 | 30 s | 900 | | | 40 | |
| Workshop upgrade (level 2) | 200 | 20 s | +200 (1100) | | | 40 | |

Buildings may stand within 100 m of the HQ. Repair of units costs `cost x 0.65 / hp` per hp (Jackal 0.59, Bison 0.81, Mule 0.89, Hare 0.78, Scorpion 2.17: a full repair is 65 percent of the price); buildings cannot be repaired. Marines are never repaired and lost men are never refilled.

## Risks

1. **The HIMARS against the base.** The HQ is always visible and shells at it always hit today. A 110 m launcher outranges the Hornet (35 m) by far. Defaults in 01 (half damage to buildings, a hit draw for rockets at buildings, 6 s reveal after a volley, 90 hp) bring one launcher to about 13 to 17 minutes for an HQ alone (depending on its distance). Needs a balance run (`tools/balance.mjs --bots`) and the owner's call.
2. **No Bison before the Workshop, no HIMARS before the upgrade.** Matches start with 200 money and no units. With a 300 Workshop the first Bison comes about two minutes in; the first Scorpion needs another 200 for the upgrade and 300 for itself, about minute 5. The opening changes: more Jackals and Hares. Watch the bot-vs-bot match length.
3. **Placement can break the island.** With the 100 m radius there are about twice as many hexes as with 70 m, so the checks run on a larger area. A building in a choke can cut the bases apart or trap units. 09 has a connectivity check on a scratch copy of the grid, run on the server for every placement. It must also keep `nav.baseSpeed` in step, or a wreck pick-up reopens the building's cells.
4. **Determinism.** Crushing, volleys, mines and building construction all run inside the step. Each story fixes its order (`match.tanks`, then HQs, then structures, then mines by id) and its rng draws. Each has a two-run determinism test.
5. **Fog leaks.** Mines must be filtered on the server (03); buildings are sent only once seen (09); the HIMARS reveal goes through `seesTank` (01). A faint drawing alone would leak through the messages.
6. **Phone UI crowding.** The buy panel grows from 3 to 6 buttons, plus [Build]. At 844 x 390 that is tight. 08/06 keep one buy panel with badges; if it does not fit, scroll the panel or group the buttons (HQ / Workshop tabs). Check with `tools/screenshot.sh --phone` in each story.
7. **Server cost.** Side-vision targeting (01), mine spotting (03) and `canPlace` (09) add per-step work on the server. Each story caches per side per step or per 0.25 s.
8. **Tiny infantry on a phone.** Soldiers are 1.8 m tall; at the widest phone zoom (350 m) they are specks. The selection ring and pips must stay readable; the tap radius is per squad (28 px as for tanks).
9. **Two tracks merging.** `protocol.js` tuple fields and `stepMatch` order are shared; append fields at the end in merge order and rebase before each merge.

## Decisions (owner, 7 December 2026)

The owner answered the 20 questions that stood here. "Neem verder alle standaarden over, die zijn prima" covers every question without its own answer below. Each story's own "Decisions" section repeats the ones that concern it. The numbers are the old question numbers.

**Balance and rules**
1. HIMARS and the base: default accepted (strength as proposed; one launcher alone about 13 to 17 minutes against an HQ). Balance run still reported. (01)
2. HIMARS fires at anything its side sees: accepted. (01)
3. HIMARS visible to the enemy 6 s after each volley: accepted. (01)
4. Splash does not hurt own units: accepted. (10)
5. No Bison until the Workshop stands: accepted. (06)
6. Level-2 factory upgrade: "ik wil die fabrieks upgrade wel, ik wil die upgrade trouwens wel visueel kunnen zien aan het gebouw." **Kept.** Workshop level 1 unlocks the Bison; a paid upgrade (200, 20 s, the Workshop keeps working) to level 2 unlocks the HIMARS; level 2 shows an annex bay, a rocket rack on the roof, a taller crane and a pennant, with scaffolding during the upgrade. (06, 01, 08, 09)
7. A Bison or HIMARS cannot be repaired when the Workshop is gone: accepted (no fall-back to the HQ door). (06)
8. Mines: seen from 30 m when fresh, 12 m once sunk, only while a unit is near: "akkoord". (03)
9. Mines: "Ik wil dat alleen mariniers mijnen kunnen leggen. 2x per unit, daarna moeten ze terug naar HQ voor refill (die kost geld 20 p/mijn). Mariniers kunnen alleen lopen, dus zijn traag en erg kwetsbaar in open veld. Door bossen etc. veel minder kwetsbaar." Plus "akkoord" to the rest: 60 damage plus splash, soldiers do not trigger mines, at most 10 mines per side. **Built as:** only marines lay mines; 2 carried per squad (the first two come with the 80 price); the refill at the HQ costs 20 per mine (a standing squad within 12 m of the HQ loads one mine every 2 s and waits when money runs out); marines only walk; among trees (combat.js `amongTrees`) hit chance and splash damage against a squad are halved on top of `treeCover`; in the open no protection. Dense woods are blocked for every unit by the grid, so vehicles cannot crush deep in a grove. (03, 02, 10)
10. Every enemy vehicle faster than a walk crushes infantry, buggy included: accepted. (02)
11. Lost men are not refilled ("no"). (02)
12. Hare dies from one Bison hit (hp 50): yes, "buggy fast but fragile". (04)
13. "Eenheden repareren kost zeker geld, relatief duur, maar zeker goedkoper dan nieuw natuurlijk. Betalen per gerepareerde hitpoint. Gebouwen repareren kan niet." **Built as:** repairing a unit costs money per hp repaired, `cost x 0.65 / hp` (`repair.costShare` 0.65, limit 0 to 0.95, so it is always cheaper than new); the repair pauses when money runs out; the bot repairs only when it can pay; marines are never repaired; **buildings cannot be repaired at all** (no button, no order, no message, no bot rule). (07, 09, 05, 06)

**Placement and buildings**
14. Distance: 100 m (buildings within 100 m of the HQ). `build.radius` 100. (09)
15. Enemy buildings hidden until seen once: accepted. (09)
16. Ruins block driving and sight forever: accepted. (09)
17. "max 4 turrets idd, maar je mag ze vrij plaatsen tot 100 meter afstand vanaf een gebouw." Max 4 per side, placed freely within 100 m of any own building (HQ, Workshop). (05)
18. Workshop needed only for the Bison and the HIMARS: "akkoord". (06)

**Names and look**
19. Names Hare, Scorpion, Moles, Badger, Hornet (turret), Workshop: accepted. (00)
20. "HIMARS" is not shown on screen: accepted. (01)

## Still open (new, small)

1. **Turrets as anchors.** "Vanaf een gebouw" was read as the HQ or the Workshop. If turrets also count as buildings, a line of turrets could creep 100 m further each time (max 4, so up to 400 m out). Default built: turrets are not anchors. (05, 09)
2. **Squad repair.** "Eenheden repareren" was read as vehicles only; a squad that lost men stays weaker for good (no refill, no repair), which matches "no refill". Default built: no repair for marines. (02, 07)
3. **Mines in the price.** The first two mines come free with the 80 price of the squad (refills cost 20 each). The owner may prefer an empty squad at birth. Default built: starts with 2. (02, 03)

## Done when

Every story's acceptance checklist is ticked, `npm test` is green, the README describes each feature, and a bot-vs-bot balance run with all units is reported to the owner with the base-kill share and the median match length.
