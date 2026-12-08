# 13 Barrels, fog rubble, bay height, hidden-unit outline

Owner, 8 December 2026:
- "de turret schieten niet uit de loop, maar uit de turret zelf. raar. De richting van de loop bepaalt waarheen geschoten wordt, en dan komt de munitie + vlam uit die loop/barrel. Dat geldt ook voor tanks etc. Of rocket loop/barrel."
- "ik zag dat er nog wat steentjes van de ontplofte turret 'bovenop' de fog of war lag."
- "HQ, als ik een unit bouw en die klaar is, komt deze uit het gebouw gereden, echter is het gebouw te klein en steken de units er met bijv. antennes bovenuit. Dit kan niet."
- "als units achter bomen staan kun je ze niet zien nu. Kunnen we misschien omlijning laten zien dan? in bijv 'ongeveer' de kleur van de bomen of objecten waar het achter staat"

## Acceptance
1. Shell start, flash and smoke leave the barrel tip along the head's direction: tanks (already: RULES muzzleForward along the turret), the Badger (`muzzleForward` 3.5), the Hornet turret and the HQ Hornet (2.3, `hq_defence.js` offsets `from` along the head). A turret fires only within AIM_TOLERANCE of its target (sim), the view follows the sim's `turret`. Test: `tests/tanks_kit.test.js` checks the model barrel tips against the rules.
2. Ruin rubble and the yard scaffold use the haze (fog) material: they darken with the fog like the ground.
3. HQ and Workshop fit the tallest unit (Mule jib 4.4 m, Jackal / Bison antennas 3.9 m): HQ block and bay raised (roof 4.6 m, bay roof 4.7 to 5.0 m), HQ door 4.4 m; Workshop eaves 4.9 m, doors 4.6 m.
4. A visible own or enemy unit behind trees, rocks or buildings shows a light ring on a faint fill in about the occluder's tone (leaf green; stone grey within 10 m of a base). Occluded-only (GreaterDepth), boxes round the parts so the unit never ghosts on itself, near LOD only, units only (wrecks, fogged units are not drawn), off with shadows:off (the low-end switch).

## Notes
- HQ `muzzleHeight` stays 6 m (the launcher pivot moved up with the raised roof, so the view is about 1 m above the sim's start; kept so the seeded bot bars hold).
- BASE_HQ collider height stays 3.6 m (sight); the model is taller.
- The Hornet's pitch is not added to the muzzle point (tips 0.3 rad: about 0.7 m high at the mouths).
