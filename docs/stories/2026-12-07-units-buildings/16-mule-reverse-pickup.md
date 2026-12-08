# 16 - Mule reverses to the load

Owner, 2026-12-08: "de Mule pakt schroot op, maar dat is raar bij het oppakken. De kraan pakt het schroot en draait dan de kraan naar achteren, tijdens dat draaien hangt het schroot aan de kraan maar beweegt niet. Heel raar, en onnatuurlijk. Beter om de Mule als hij arriveert bij het schroot het laatste stukje achteruit naar het schroot te laten rijden, en zo het oppakken met de kraan. Kan die gelijk vooruit wegrijden ook, veel beter."

## Acceptance

1. Sim (src/sim/salvage.js): a Mule fetching a wreck or scrap pile stops BACK_RUN m short of the tow distance, turns in place until its back faces the load, reverses (BACK_SPEED) until the load sits at the tow point, lifts it with the crane (already pointing back: combat.js aims it at `t.back`), then drives off forward on the normal delivery route.
2. Works for tank wrecks and neutral scrap. Deterministic (no randomness). A new order ends the reverse.
3. Blocked approach (ground behind not drivable, or BACK_TIMEOUT s without arriving): falls back to the old front pick-up (`backTried`).
4. View (src/render/tank_view.js): the lifted and towed load hangs from the crane hook and follows every crane motion (slew, lift, lower); nothing stays frozen while the crane turns.
5. The bot uses the same sim path. tests/kinds_determinism.test.js re-recorded; island_03 bot bar not changed.
6. Tests: tests/mule_reverse_pickup.test.js (reverses, ends facing away from the pile, crane back, deterministic, fallback).
