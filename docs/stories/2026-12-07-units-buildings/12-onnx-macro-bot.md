# 12 A learned macro policy for the computer player (ONNX)

**Size:** L. **Model:** Opus (the bot's decisions, determinism, a new file format reader).
**Depends on:** 05, 06, 11 (the actions it chooses between exist). Stories 01/02/03 add actions and inputs later (see Extending).

## Goal

Owner (8 December 2026): "ik wil geen scripted computer speler". The bot's **macro** decisions (what to buy, build, upgrade, when to strike, defend, scout) come from a small learned policy stored as an ONNX file, so the same `.onnx` runs here now and later 1:1 in Unity (Sentis). The owner chose "macro model everywhere": the server bot, the sandbox `?vsbot` bot and later Unity use the same file.

Micro (driving, aiming, focus fire, chase, retreat, repair trips, the scout's tour, the strike's target choice) stays code.

## Decisions

1. **Data contract** `ai/ai_schema.json` (engine independent): a `version`, the ordered `observation` vector (floats 0..1, each with a name and how it is computed) and the ordered discrete `actions`. `src/sim/bot_brain.js` holds the same lists as constants (the sim stays synchronous, no JSON import); a test asserts both are equal and that the per-kind entries follow `src/sim/kinds.js` `UNIT_KINDS`.
2. **Actions** (this game): `wait`, `buy_light`, `buy_heavy`, `buy_salvage`, `buy_buggy`, `place_workshop`, `upgrade_workshop`, `place_gun_turret`, `place_rocket_turret`, `defend_base`, `attack_enemy`, `scout`.
   - `attack_enemy` starts the strike (it goes on while 2 combat units are left; the target, Workshop on the way or HQ, then the last building, stays code).
   - `defend_base` makes every fighting unit attack the raider nearest the building last hit, for `DEFEND_FOR` s.
   - `scout` sends the scouts that wait at home on their watch tour (a new buggy waits until then).
3. **One decision every 1.5 s** (the macro tick, on its own seeded rng stream), micro keeps its own think rate.
4. **Masking** before sampling (invalid = impossible or a no-op): can't afford (money minus what the repair bay owes), build queue busy or unit cap reached, Workshop level too low, HQ down (only the Workshop builds), salvage/scout cap, no Workshop to upgrade or no kind needs level 2, turret cap, a placement retry pending, strike already on or fewer than 2 fighting units, no raider near the base, no waiting scout. `wait` is always valid. A placement whose site search finds nothing counts as `wait`.
5. **Sampling:** `log(p) / T`, masked, renormalised, drawn with the bot's seeded rng. `T` per difficulty from RULES `bot.easy`, `bot.normal`, `bot.hard` (admin group "Computer player"); the default bot is normal.
6. **Model:** MLP observation → 64 → 64 → actions, ReLU, Softmax output, trained by imitation of the rule bot this story replaces. The rule bot lives on only as the teacher in `tools/ai/teacher.mjs` (recording, never in the game). `tools/ai/record.mjs` plays seeded bot-vs-bot matches (seeds disjoint from the tests) and logs (observation, mask, teacher action) per macro tick; `ai/train_and_export.py` trains (class weights against the many `wait`s) and exports `ai/rts_bot.onnx`: opset 17, input `observation` [1, N], output `action_probs` [1, A], fixed batch 1. Python in `tools/ai/.venv` (gitignored), pinned in `ai/requirements.txt`. The `.onnx` is committed.
7. **Running it, synchronously and deterministically:** `src/sim/onnx.js` is a small pure-JS reader (protobuf: initializers + the graph) and forward pass (Gemm, MatMul, Add, Relu, Softmax and the few shape ops the export emits; anything else throws at load). Node loads the file at import (fs); the sandbox fetches the same file before the computer starts. No async runtime in the sim. `onnxruntime-node` is a devDependency only, for the parity test.
8. **Fallback:** if the model fails to load, the bot logs once and plays a tiny fallback (strike when it can, else buy a light, else wait). No scripted macro rules remain in `src/sim/bot.js`.
9. **Optional browser runtime:** `ai/web/aiWorker.js` + `ai/web/BotController.js` run the model with onnxruntime-web (wasm) in a worker, for non-sim use; documented as not used by the deterministic sim.
10. **Unity:** `ai/unity/UnityBotController.cs`, a Sentis example: loads `rts_bot.onnx`, builds the observation in schema order, masks and samples with temperature.

## Extending (stories 01, 02, 03)

Add the kind to `kinds.js` (a `buy_<kind>` action and own/enemy count entries appear in the schema at the end of their block), add any new action at the end of `ACTIONS`, bump `version`, re-record, retrain, commit the new `.onnx`. The schema test fails until the JSON matches.

## Acceptance

- [ ] `ai/ai_schema.json` with version, observation list, action list; equal to the constants in `bot_brain.js`; per-kind entries follow `UNIT_KINDS`.
- [ ] `tools/ai/record.mjs`, `ai/train_and_export.py`, `ai/requirements.txt`, `tools/ai/.venv` gitignored; `ai/rts_bot.onnx` committed (opset 17, `observation` / `action_probs`, batch 1).
- [ ] `src/sim/onnx.js` matches onnxruntime-node to 1e-5 on random inputs (test).
- [ ] The bot builds the observation every 1.5 s, masks, samples with temperature from RULES `bot.*`, maps the action to orderBuy / orderPlace (pickSite) / orderUpgrade / strike / defend / scout. The scripted macro rules (incl. the interim turret rule) are gone from `bot.js`; fallback only when the model fails to load (logged once).
- [ ] Tests: evaluator parity, schema length and order, action masking, same seed twice gives the same match, the model is the one playing (no silent fallback).
- [ ] Bot vs bot island_03 seeds 1-24: at least 7 destruction wins, each side at least 6 wins; numbers reported (and if the model is weaker than the rule bot, by how much).
- [ ] Server serves `ai/` and the Docker image contains the model; the sandbox fetches it.
- [ ] `ai/web/aiWorker.js`, `ai/web/BotController.js` (optional onnxruntime-web path), `ai/unity/UnityBotController.cs`.
- [ ] README section.
