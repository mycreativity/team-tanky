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

- [x] `ai/ai_schema.json` with version, observation list, action list; equal to the constants in `bot_brain.js`; per-kind entries follow `UNIT_KINDS`.
- [x] `tools/ai/record.mjs`, `ai/train_and_export.py`, `ai/requirements.txt`, `tools/ai/.venv` gitignored; `ai/rts_bot.onnx` committed (opset 17, `observation` / `action_probs`, batch 1).
- [x] `src/sim/onnx.js` matches onnxruntime-node to 1e-5 on random inputs (test).
- [x] The bot builds the observation every 1.5 s, masks, samples with temperature from RULES `bot.*`, maps the action to orderBuy / orderPlace (pickSite) / orderUpgrade / strike / defend / scout. The scripted macro rules (incl. the interim turret rule) are gone from `bot.js`; fallback only when the model fails to load (logged once).
- [x] Tests: evaluator parity, schema length and order, action masking, same seed twice gives the same match, the model is the one playing (no silent fallback).
- [x] Bot vs bot island_03 (coordinator, 8 December 2026: 48 seeds; destruction wins >= the old rule bot's 18 minus 3, and the model no more than 3 behind its teacher; the per-side check dropped, the side split is a level / rules fairness task of its own).
- [x] Server serves `ai/` and the Docker image contains the model; the sandbox fetches it.
- [x] `ai/web/aiWorker.js`, `ai/web/BotController.js` (optional onnxruntime-web path), `ai/unity/UnityBotController.cs`.
- [x] README section.

## Built (8 December 2026)

- `src/sim/bot_brain.js` (schema lists, observation, mask, sampling, model loading), `src/sim/onnx.js` (protobuf reader, Gemm / MatMul / Add / Relu / Softmax / Identity / Constant), `src/sim/bot.js` (macroFacts, act; the scripted buy / build / turret / strike-start / defence-trigger rules removed), `tools/ai/teacher.mjs`, `tools/ai/record.mjs`, `tools/ai/schema.mjs`, `ai/train_and_export.py`, `ai/requirements.txt` (torch 2.2.2 on Python 3.12: the last wheel for an Intel Mac), `ai/rts_bot.onnx` (37 KB), `ai/ai_schema.json`, `ai/web/*`, `ai/unity/UnityBotController.cs`, RULES `bot.easy / normal / hard` = 1.2 / 0.5 / 0.2.
- The observation is 53 facts plus the 11 `valid_*` bits of the mask (64 inputs): with the mask as input the model does not have to learn the mask's rules (it is trained on all logits, so invalid actions get near-zero probability by themselves, which keeps float32 runtimes safe).
- Data: teacher-played duels (island_03 seeds 1001-1090 with the tests' old opening, 1001-1040 with the game's rules, island_01/02 1001-1020), each macro tick plus 3 varied copies (money, army, threat, hits, time, ... drawn at random, labelled by the teacher) so states the duels rarely reach still get the teacher's answer. Holdout accuracy 0.998 (every action 0.986 or more).
- Where the teacher differs from the old rule bot on purpose: one action per macro tick (a buy can wait 1.5 s behind a strike start); the defence (`defend_base`) needs a raider in sight and lasts DEFEND_FOR from the last hit (as before, each hit extends it); a new scout waits at home until `scout`; the macro tick sees `fighting` after the retreat step.
- Tests changed: `tests/bot.test.js` `nextThink` (and the buying test's `nextBuy`, 3 ticks) wait for the macro tick; the turret, buying and repair-money tests play the teacher as the bot's policy (states no duel reaches: no units with 5000 money, a raised unitCap); `SALVAGE_AFTER`, `STRIKE_MIN` come from the teacher; `tests/kinds_determinism.test.js` re-recorded. New: `tests/bot_brain.test.js` (schema, model I/O, onnxruntime-node parity 1e-5, unknown op refused, mask, sampling, observe range, the model plays and the same seed gives the same duel, the model agrees with the teacher on 1595/1595 macro ticks of two island_03 duels).
- Known deviation: in a rich state with no units at all (5000 money, t = 100 s), the model picks a gun turret about 30% of the time where the teacher buys a light.

### Numbers (island_03, bot vs bot, old opening)

| bot | seeds 1-24: wins side 0 / 1, destruction wins | seeds 1001-1050 |
|---|---|---|
| the old rule bot (before this story) | 17 / 7, 10 | 43 / 7, 21 |
| the teacher on the 1.5 s tick | 22 / 2, 8 | 34 / 16, 20 |
| the model (normal, T 0.5) | 21 / 3, 8 | 35 / 15, 19 |

The model plays like its teacher; on fresh seeds both are better balanced than the old rule bot (which would fail "each side at least N/4" on 1001-1050). The bar test (seeds 1-24) passes the destruction bar (8 >= 7) but **fails "each side at least 6"** (side 1 wins 3): island_03 favours side 0 for every version of the bot, and 7 for the old bot on these seeds was luck. Left unchanged for the owner to decide (proposal: a bar relative to the rule bot's baseline over a wider seed set, e.g. 48 seeds).

### The bar test after the coordinator's decision (8 December 2026)

Seeds 1-48, old opening: the old rule bot (12c2501) 38 / 10, 18 by destruction; the teacher 42 / 6, 19; the model 39 / 9, 19. The test asserts model >= 18 - 3 and model >= teacher - 3; no per-side check (fairness task).

### Review fixes (8 December 2026)

onnx.js: the skipped fixed32 field (wire type 5) is read again (it had slipped into a comment); every read is bounds-checked (varints at most 10 bytes, lengths within the message, tensor shapes, value counts, Gemm / Add shapes, unknown tensor names), tested with truncated, corrupted and random files. The sandbox fetch checks the response, times out, busts the cache with version.txt and logs once. The mask also holds back a scout buy during the replacement cooldown and a placement while one is on its way. The server serves only ai/rts_bot.onnx and ai/ai_schema.json; .dockerignore keeps the rest of ai/ out of the image. The bar test stores the old bot's (18) and the teacher's (19) results; BOT_TEACHER=1 re-runs the teacher. bot_brain.js RESERVE is now SPARE (bot.js keeps REPAIR_RESERVE). Retrained: model on seeds 1-48 39 / 9, 18 by destruction.
