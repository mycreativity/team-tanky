# Deliverables of a unit or building

Taken from the commits that added the Lynx, Beetle, Scorpion, Hare, Workshop and turrets. `node tools/check_unit.mjs <id>` prints the line numbers; rows marked * it cannot check. Prefer this list and the checker over old plans: those name files and numbers that have moved.

## Both

| Deliverable | Where |
|---|---|
| Design page, block-out, finished look, each approved * | wiki `Spec-<date>-<name>-design`, the issue |
| Four models, two masks | `assets/models/{units,buildings}/<id>/` |
| Third match level declared twice | `LOD3` in `src/render/model_files.js` and in `tools/blender/kit/model_files.py` |
| Buy picture, 160 x 100 | `assets/ui/{units,buildings}/<id>.png` |
| Sculta source with its GLB beside it | `tools/sculta/{units,buildings}/<id>/` |
| Kit builder with a triangle limit per level | `tools/blender/kit/tanks.py`, `buildings.py` or `power_buildings.py`; mask marks in `paint_mask.py` |
| File sizes for the loading bar | `node tools/write_sizes.mjs` writes `assets/sizes.json` |
| A limit and an admin text for every number in the rules | `LIMITS` in `src/sim/rules_limits.js`, `src/admin/groups.js` |
| Sight | `RULES.vision` |
| Names and help text | `src/ui/names.js`, `src/ui/help.js` |
| Roles card, news lines and messages that name things * | `src/ui/how_to_play.js`, `src/ui/moments.js`, `src/ui/battle_log.js`, `src/ui/match_hud.js` |
| Its shot or working sound, with a title and a licence | `tools/audio/sounds.json`, `tools/audio/catalogue.mjs`, `node tools/audio/sounds.mjs`, `art/sources/README.md` |
| What the computer does with it, and against it * | see "The computer" |
| A test of its own; the lists that tests spell out | `tests/<name>.test.js`; the checker names the lists |
| Player text | `README.md`; wiki `Game-Overview`, `Art-Model-Files` |

## A unit

| Deliverable | Where |
|---|---|
| Kind: name of its gun, shot, engine, where it is bought, track stamp `code` (1 to 15, its own) | `KINDS` in `src/sim/kinds.js` |
| Numbers, cost, build time | `RULES.<id>`, `RULES.cost`, `RULES.buildTime` in `src/sim/rules.js` |
| Wreck value, repair rate, stealth, size | `wreckOwn`, `wreckEnemy`, `repairRate`, `stealth`, `size` in `RULES.<id>` |
| A `LIMITS` block of its own if it has no `gun` (the shared block covers only gun units) | `src/sim/rules_limits.js` |
| Camouflage or a paint of its own, the same in game and kit | `CAMO_KINDS` or `KIND_PAINT` in `src/ui/sides.js`; `CAMO_KINDS` in `tanks.py` |
| Sizes measured from the finished model, not guessed: stand-in box, track marks, health bar height, muzzle | `HULL_DIMS` in `src/render/tank_view.js`; `GAUGE`, `BAND`, `LENGTH` in `src/render/wear_stamp.js`; `BAR_ABOVE` in `src/ui/health_bars.js`; `muzzleForward`, `muzzleHeight` in the rules |
| A gun node with a mesh of its own (a crane, a launcher) | `POD_KINDS` in `src/render/tank_view.js` |
| Movement of the body and its parts * | `src/render/tank_pose.js` |
| Muzzle flash, smoke, projectile * | `src/render/combat_fx.js`, `src/render/combat_view.js` |
| Engine top speed, engine loops | `ENGINE_TOP` in `src/audio/ambience.js`, the manifest |
| Number and logo plates large enough and not covered by a part * | `TEXCOORD_1` in the kit; look at the near sheet |
| A deployed unit at rest lets the match sleep * | `matchBusy` in `src/sim/combat.js` |
| Counted in the balance run; duels measured | `tools/balance.mjs` |

## A building

| Deliverable | Where |
|---|---|
| Kind with size, height, doors, gun, where it may stand | `STRUCTURES` in `src/sim/structures.js` |
| Ruin, near and far (#255) | `assets/models/buildings/<id>/`, names in `RUIN` of `tools/check_unit.mjs` |
| Folder of the kind | `STRUCTURE_MODEL` in `src/render/model_files.js` |
| Health, cost, build time | `RULES.structure.<kind>` |
| Weapon type and shot, if it has a gun | `STRUCTURE_WEAPON`, `STRUCTURE_SHOTS` in `src/sim/kinds.js`; `src/sim/hq_defence.js` |
| Its own drawing branch, mask, shadow nodes, being built, ruin * | `src/render/structure_view.js` |
| Its own admin group (else it lands under "Workshop") | `groupOf` in `src/admin/groups.js` |
| Build card, placing, menu * | `src/ui/build_mode.js`, `src/ui/sandbox_build.js`, `src/ui/options_bar.js` |
| A working sound and light for each state it has * | the manifest, the view |

The placing ghost is a box of the size in `STRUCTURES`: set that size from the model.

## Nothing to do: derived, or one model for all

- **A unit's wreck, a remembered unit or building, the shadow:** no files. The game draws the same models burnt, faded or as a shadow. So check their look at every level. (A building's ruin does have its own files.)
- **Buy buttons, How to play cards, stats, the buy message, the track code table, force count:** from `KINDS`.
- **Rank value:** from the cost. **Neutral scrap:** has kinds of its own.

## The computer

The trained model (`ai/rts_bot.onnx`) can buy only what it has an action for. While base building runs (until #251) new kinds get hand-written rules in `src/sim/bot.js` or `src/sim/bot_build.js`, and the checker's rows about the model's action, inputs and teacher stay open: name #251 behind them.

To put a kind in the model: append the action and the inputs `own_<id>`, `afford_<id>` at the end of the lists in `src/sim/bot_brain.js`, raise `SCHEMA_VERSION`, run `node tools/ai/schema.mjs`, add a rule to `tools/ai/teacher.mjs` and the kind to `tools/ai/record.mjs`, record, train (README, "Training"), and commit `ai/rts_bot.onnx` with `ai/ai_schema.json`. Never put an entry in the middle: the trained weights count on the places.
