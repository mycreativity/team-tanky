# Backlog: owner requests not yet built (kept up to date by the controller)

Each item has the owner's words or decision and the date. When an item starts, it gets its own story file in this folder and moves to "In progress"; when shipped, to "Done".

## In progress (8 December 2026)

- **16 Mule reverse pickup** (t67): the Mule reverses the last bit to scrap or a wreck, lifts it with the crane over the back, then drives off forward; the lifted load hangs from and moves with the crane hook.
- **17 Island fairness** (t68): island_03 favours side 0 (old rule bot 38 / 10 wins on seeds 1-48; t51 had 48 % ± 5). Find the cause, fix it, restore the per-side check in the bot bar test.
- **18 Room to place buildings** (t69): "ik kan het bijgebouw maar op weinig plekken neerzetten? die honingraat overlay mag wel iets minder heftig ook".
- **19 Selection look** (t70): yellow selection rings and route lines, hatched fill, lines draped on the island, building selection along its footprint, the panel × centred.

## Queued, in this order

1. **Money x1000 with K** (8 Dec): "het geld met factor 1000 verhogen ... afkorting K (100K = 100.000) ... van 2000 per sec. naar 2500 per seconde". All prices, start money, repair per hp, salvage, upgrades and admin limits x1000; shown with K (2.5K where a decimal is needed); income 2500 per second (a 25 % balance change). The ONNX bot's money inputs are rescaled, the model is retrained and the bot matches re-measured.
2. **Destructible trees** (8 Dec, owner agreed to these defaults):
   - only heavy tanks (Bison) knock over single or sparse trees; dense woods stay blocked for everyone;
   - only when it is a significant shortcut: the router gives tree cells a high extra cost for heavies, so they normally go round;
   - the tree falls in the tank's driving direction, and the tank is held until it is fully down (a real delay, also in the router cost);
   - a falling tree can knock over trees in its fall line ("mogelijk kan een boom ook andere bomen meenemen?");
   - a missed shell can fell a tree;
   - a fallen trunk blocks no sight, gives no cover and can be driven over;
   - scripted and deterministic, no physics engine.
3. **Narrow beach paths** (8 Dec): "ik wil ook bij smalle paadjes bij het strand kunnen rijden". Check nav clearance (`TANK_RADIUS`), shore depth and slope; open strips where a unit truly fits. Waiting on the owner: which map and where.
4. **Story 01 Scorpion (HIMARS)** with the owner decisions of 8 December in `01-himars.md`: manual aim on a ground point anywhere on the island, a 2-rocket volley (3 after a Workshop upgrade), a long reload, deploy with legs and a raised pod before firing, small sight.
5. **Story 02 Moles (marines)**.
6. **Story 03 Mines**.

## Done (7-8 December 2026)

07 manual repair, 08 unit kinds, 04 Hare (+ visuals), 09 structures, 06 Workshop, 10 splash, 11 win only when all vital buildings are gone, tanks auto-target buildings + HQ target lock + chase (t61), 05 turrets, 12 ONNX macro bot, 14 fog memory, 13 barrel-tip shots / fogged rubble / taller bays / hidden-unit outline, 15 context menus + tooltips + repair stays + auto Mule + double-tap deselect.
