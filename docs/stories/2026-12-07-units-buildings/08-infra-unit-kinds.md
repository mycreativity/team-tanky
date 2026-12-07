# 08 Infra: one table of unit kinds

**Size:** M. **Model:** Sonnet (a behaviour-preserving refactor with a checklist test).
**Depends on:** 07 (so the tank tuple and `createTank` are already slimmer).
**Needed by:** 04 Buggy, 01 HIMARS, 02 Marines, 06 Workshop (buy location per kind).

## Goal

Today three kinds (`light`, `heavy`, `salvage`) are spelled out by hand in about twenty places. Five stories add kinds. Each would have to find every list again, and missing one fails quietly (a kind without a stamp code leaves no tracks, a kind missing from `stats.boughtBy` throws on buy). This story puts the kinds in one table and makes a test fail when a kind lacks any of its entries. **Nothing a player sees changes.**

No owner quote: this is shared groundwork for stories 01, 02, 04 and 06.

## Player-facing behaviour

None. Same buttons, same numbers, same match for the same seed.

## The table

New file `src/sim/kinds.js` (pure data, no DOM):

```js
// class: 'vehicle' (crushes infantry, triggers mines, uses repair doors) | 'infantry' (story 02)
// gun:   'cannon' | 'mg' | 'rockets' | null (salvage)
// buyAt: 'hq' | 'workshop' (story 06; until then everything is 'hq')
// needLevel: Workshop level that unlocks a kind bought there (story 06: heavy 1, artillery 2); 1 for 'hq' kinds, unused
// code:  track stamp code (1..15), never reused
export const KINDS = {
  light:   { class: 'vehicle', gun: 'cannon', buyAt: 'hq', needLevel: 1, code: 1, engine: 'light', shot: 'light' },
  heavy:   { class: 'vehicle', gun: 'cannon', buyAt: 'hq', needLevel: 1, code: 2, engine: 'heavy', shot: 'heavy' },
  salvage: { class: 'vehicle', gun: null,     buyAt: 'hq', needLevel: 1, code: 3, engine: 'salvage', shot: null }, // no loop exists: see soundscape row
};
export const UNIT_KINDS = Object.keys(KINDS);
export const isVehicle = (kind) => KINDS[kind]?.class === 'vehicle';
export const isInfantry = (kind) => KINDS[kind]?.class === 'infantry';
```

The order of `UNIT_KINDS` is the buy-button order and the admin group order.

## Places that switch to the table

| File | Today | After |
|---|---|---|
| `src/sim/drive.js` | `KIND_CODE = {light: 1, heavy: 2, salvage: 3}`, `STAMP_PIVOT = 4`, decoded with `flags & 3` | `KIND_CODE` from `KINDS[k].code`; **re-encode the flags**: code in bits 0-3 (`flags & 15`), `STAMP_PIVOT = 16`. With 3 codes and `& 3`, a fourth kind would collide with the pivot bit. |
| `src/render/wear_stamp.js` | `KIND_NAMES[flags & 3]` | `KIND_NAMES` built from `KINDS` by code, `flags & 15`. Per-kind track width stays in this file (a wheeled buggy leaves two thin tyre lines, story 04). |
| `src/sim/match.js` `orderBuy` | `kind !== 'light' && kind !== 'heavy' && kind !== 'salvage'` | `!KINDS[kind]` |
| `src/net/protocol.js` `parseClientMessage` 'buy' | the same three names | `KINDS[m.kind]` (an own-property check) |
| `src/sim/stats.js` `createStats` | `boughtBy`/`lostBy` objects with three keys | built from `UNIT_KINDS` |
| `src/sim/rules_limits.js` | `['light', 'heavy']` gun-tank generator, salvage by hand | generator over `UNIT_KINDS` with `KINDS[k].gun ? GUN_TANK : NO_GUN`, plus per-kind extras (salvage's tow numbers stay a hand list) |
| `src/admin/groups.js` | `GROUPS = {light, heavy, salvage, hq}`, `kind === 'salvage'` | `GROUPS` from `UNIT_KINDS` and `UNIT_NAMES`; per-kind explanation overrides as a map `{salvage: SALVAGE}` |
| `src/ui/names.js` | `UNIT_NAMES` | unchanged file; the test checks every kind has a name |
| `src/ui/buy_panel.js` | `BUY_KINDS`, `BUY_IMAGE` | `BUY_KINDS = UNIT_KINDS`, `BUY_IMAGE[k] = assets/ui/tank_${k}.png` (same files) |
| `src/audio/mix.js` `eventSound` | `kindOf(e.id) === 'heavy' ? 'shot_heavy' : 'shot_light'` | `shot_${KINDS[kind]?.shot ?? 'light'}`, so story 04 can add `shot_mg` with one table entry |
| `src/audio/soundscape.js`, `src/audio/ambience.js` | `SOUND_NAMES.idle/drive` keyed `light`/`heavy`; `ENGINE_TOP = {light: 9, heavy: 6, salvage: 7}` | `KINDS[kind].engine` picks the loop pair. **Found while writing:** `ENGINE_TOP` has `salvage`, so an engine slot keeps kind `'salvage'`, but `SOUND_NAMES` has no salvage loop, so `audio.loop(names.idle['salvage'])` gets `undefined`: the Mule probably plays no engine. Keep today's behaviour in this refactor and report it; fixing it (the Mule on the heavy pair, `engine: 'heavy'`) is a one-line follow-up the owner can approve. |
| `src/render/combat_view.js` line ~406 | `kindOf(e.id) === 'heavy'` for the shot flash size | a size table keyed by `KINDS[kind].shot` |
| `src/render/tank_view.js` | placeholder sizes `kind === 'heavy'`, `kind === 'salvage'` | a small per-kind table in the file; the model name stays `tank_${kind}` |
| `src/ui/force_count.js` | `kind === 'light'` pip ordering | pip size and order from a per-kind table in the file |
| `src/ui/health_bars.js` | per-kind max hp via RULES | check it reads `RULES[kind].hp` and needs no list |
| `src/sim/bot.js` | `t.kind === 'heavy'` counts, `kind === 'salvage'` | leave the bot's own logic; only replace the hard "is it a gun tank" tests with `hasGun` (already in combat.js) |
| `src/admin/insights.js`, `src/admin/dashboard_section.js` | per-kind columns for bought/lost | iterate the keys present in the records, so older log lines (three kinds) and newer ones both show |
| `server/game_log.js` | `bought`/`lost` per kind from stats | unchanged code; it copies `boughtBy`/`lostBy` whole |

`salvage.js`'s `t.kind === 'salvage'` tests stay: they are about the salvage role, not a kind list.

## RULES

No new numbers. No changed numbers.

## Sim changes

Only the table look-ups above. Determinism: identical (no new rng draws, same order of `match.tanks`).

## Protocol

No field changes. The track stamp `flags` value changes encoding (pivot bit 4 becomes 16). Stamps ride in the full state and snaps as numbers and both ends read `drive.js`, so page and server agree after one deploy. An old page talking to a new server mis-draws pivot stamps until it reloads, and it reloads on a redeploy.

## Rendering

Unchanged output.

## Audio

The `?sounds` board still lists the same sounds.

## Bot behaviour

Unchanged.

## Fog / vision

Unchanged. `RULES.vision[kind]` stays the per-kind vision table (each new kind adds a key there).

## Salvage

Unchanged: wreck value stays `RULES.cost[kind] x share`, so a new kind gets its value from its price.

## Repair

Unchanged. `isVehicle` is what story 02 uses to keep infantry out of repair doors. (Repair now costs money per hp, a formula over `RULES.cost[kind]` and `RULES[kind].hp`: story 07; no new kind needs a repair entry.)

## Damage visuals

Unchanged.

## Game log / dashboard

Unchanged records. The dashboard tolerates kinds it has not seen before.

## The checklist test

New `tests/kinds.test.js`. For every kind in `KINDS`:

- `RULES[kind]` exists with `hp`, `speedFactor`, `bodyRadius`, `uphillK`; `RULES.cost[kind]`, `RULES.buildTime[kind]`, `RULES.vision[kind]` exist;
- every number of `RULES[kind]` has a `LIMITS` entry and an `EXPLAIN` entry (also covered by the existing tests, but name the kind in the message);
- `UNIT_NAMES[kind]` exists;
- `KINDS[kind].code` is unique and in 1..15;
- `assets/models/tank_${kind}.glb`, `tank_${kind}_far.glb` and `assets/ui/tank_${kind}.png` exist (skipped for a kind marked `model: false`, so a story can land its sim before its model);
- `createStats()[0].boughtBy[kind] === 0`.

This test is the "adding a kind" checklist. Each later story adds its kind to `KINDS` and makes the test green.

## Tests

- `tests/kinds.test.js` (above).
- Existing suites stay green unchanged: `tests/balance.test.js` (same seeded results), `tests/bot.test.js`, `tests/protocol.test.js`, the wear-stamp tests (update the expected `flags` for pivot stamps from `code + 4` to `code + 16`).
- A determinism check: a seeded bot-vs-bot match gives the same `stats` and final hp list before and after the refactor (record the numbers in the test from the current main).

## Acceptance criteria

- [ ] `grep -rn "'light', 'heavy'\|=== 'light' ||\|kind !== 'light'" src server` finds no kind list outside `kinds.js` (role tests like `kind === 'salvage'` in salvage.js are fine).
- [ ] `tests/kinds.test.js` passes, and fails with a clear message when a kind entry is removed from any one place.
- [ ] Same seeded match result as before (determinism test).
- [ ] Tracks still draw, and pivot turns still draw as pivot marks.
- [ ] `npm test` green; README "Where things are" mentions `src/sim/kinds.js`.

## Dependencies

07.

## Out of scope

- Any new kind (stories 01, 02, 04).
- Structures (story 09 has its own table, `STRUCTURES`).

## Open questions

None: this is internal. (Owner decisions that touch the table: only the Bison and the HIMARS are bought at the Workshop, the HIMARS needs level 2: `needLevel`. Marines, buggy and Mule are bought at the HQ.)
