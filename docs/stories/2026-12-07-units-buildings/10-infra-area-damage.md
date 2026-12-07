# 10 Infra: area damage (splash)

**Size:** S. **Model:** Sonnet (one pure helper in combat.js and its tests).
**Depends on:** 07. Uses structures when 09 is in (works without them). **Needed by:** 01 HIMARS (rocket volley), 03 Mines (the blast), 02 Marines (rockets and shells against a squad of three).

## Goal

No owner quote of its own. Today every shell damages exactly one target (`combat.js` `land()`). A rocket volley that "can hit the base" (story 01) and a mine that does "relatief veel schade" (story 03) both need damage round a point. One helper serves both.

## Player-facing behaviour

- A weapon with splash hurts every **enemy** unit and building within its splash radius of where it lands, less the farther away. Hit or miss.
- The explosion is drawn bigger for a bigger radius (the existing kill blast, scaled).
- Nothing changes for today's guns: their splash is 0.

## RULES

Two optional numbers per weapon rule (a unit kind, `hq.defence`, a turret kind, a mine):

| Path (pattern) | Default | Limit | Admin group | Explanation |
|---|---|---|---|---|
| `<weapon>.splash` | 0 | 0 or more | the weapon's group | Radius in metres round the landing point in which enemies take damage too. 0: only the target. |
| `<weapon>.splashShare` | 0.5 | 0 to 1 | the weapon's group | Share of the damage a unit right at the landing point takes from the splash; it falls to 0 at the edge of the radius. |
| `splashFriendly` | 0 | 0 to 1 | Damage | Share of splash damage own units take (0: no friendly fire). |

This story adds only `splashFriendly` and the code. `splash`/`splashShare` arrive with the weapons that use them (01, 03), each with its limits and explanations.

## Sim changes

`src/sim/combat.js`:

```js
/**
 * Damage round (x, z): every live unit and finished-or-building structure (and HQ) of the side
 * opposite `side` within `r` metres takes dmg * share * (1 - d / r), d the distance to its body
 * edge (bodyRadius) or footprint (baseDistance); own units take splashFriendly of that.
 * `skip` is the id that already took the direct hit. Destroyed units go on `dead`. No rng.
 */
export function blast(match, x, z, r, dmg, share, side, by, skip, dead)
```

- Called from `land()` when `s.splash > 0`, on **every** branch: `land()` today returns early after an HQ hit and after a tank hit or wreck strike, so the call must sit in each of the three hit branches as well as the miss path (or restructure `land()` to fall through to one blast call at the end) (copy `rule.splash` and `rule.splashShare` onto the shell in `fireShell`, as `damage` and `crater` are, since the shooter may be gone).
- Order: `match.tanks` order, then `match.hqs`, then `match.structures` (by id). Deterministic, no rng.
- Each damaged unit gets a `'hit'` event with `splash: true` and the same fields as a direct hit (`dx, dz` pointing away from the blast centre, for the soot mark on the hull).
- A unit killed by splash goes on `dead` with `by` (the shooter), so `stepCombat` turns it into a wreck and stats credit the shooter's side. The kill credit works as today.
- A unit inside a door (`exit && !exit.arrived`) takes nothing (as for shells).
- Buildings: `damageHq` / `damageStructure` (story 09).
- Mines (story 03) call `blast` directly with their own numbers; they are not shells.
- Infantry (story 02) take splash per squad (the squad's hp pool), which is why splash is strong against them. **Cover:** a squad among trees (`amongTrees`, combat.js) takes its splash damage times `RULES.marines.coverShare` (0.5): splash has no hit draw, so the cover works on the damage instead (owner: marines are much less vulnerable in forests). Other kinds take the full amount.

## Protocol

No new fields: a splash is a set of `'hit'` events with `splash: true`. `src/sim/vision.js` `eventVisibleTo` already passes a `'hit'` by its position. `roundDeep` keeps `splash`.

## Rendering

`src/render/combat_view.js`: a hit event with `splash: true` draws only sparks on the hull (no second fireball). The landing explosion of a splash shell is scaled by `splash` (the shell carries it; add `splash` to the shell tuple, see below). Craters: unchanged (the shell's `crater`).

Shell tuple: `[id, fromX, fromY, fromZ, toX, toY, toZ, t0, flight, arc]` gets `splash` at the end (0 for plain shells), so the view can size the blast before the events arrive.

## Audio

A splash landing uses `miss_land` / `hit_armour` as today. The louder, deeper variant for a big crater already exists (`miss_land` is louder for the heavy gun's crater); scale by `splash` too.

## Bot behaviour

None in this story. Story 01's bot spreads its units against enemy artillery (see there).

## Fog / vision

No change: splash hits are `'hit'` events filtered by position.

## Salvage

A wreck in the splash takes nothing (wrecks have no hp).

## Repair

No change.

## Damage visuals

Hull soot marks (`tank_view.js` from hit events) come from `dx, dz`; a splash hit points away from the blast.

## Game log / dashboard

None. Stats count a splash hit as a hit only if it was the shell's direct target (keep `hits <= shots`).

## Tests

- `tests/combat.test.js` (or a new `tests/blast.test.js`): three enemy tanks at 0, 2 and 5 m from a point, r = 4: damages `share * dmg`, `share * dmg * (1 - edge/4)`, 0. An own tank at 1 m takes nothing with `splashFriendly` 0, and the right share with 0.5.
- A kill by splash makes a wreck and credits the shooter in stats; `hits` does not grow from splash.
- A unit in a door takes nothing.
- A squad among trees takes `coverShare` (0.5) of the splash damage of the same blast that does full damage in the open (needs story 02's `marines.coverShare`; without it the factor is 1).
- A squad among trees takes `coverShare` (0.5) of the splash damage of the same blast that does full damage in the open (needs story 02's `marines.coverShare`; without it the factor is 1).
- An HQ and a structure in range take damage.
- Determinism: the event order is the same on two runs.

## Acceptance criteria

- [ ] `blast()` exists, is pure and deterministic, and is used by `land()` for shells with `splash > 0`.
- [ ] No existing weapon changes (all splash 0); `tests/balance.test.js` unchanged.
- [ ] Splash hits show as sparks; the landing blast scales with the radius.

## Dependencies

07.

## Out of scope

- Splash that damages the ground, trees or props.
- Damage types or armour classes.

## Decisions (owner, 7 December 2026)

1. **Friendly fire:** off (`splashFriendly` 0): splash does not hurt own units (default accepted).
