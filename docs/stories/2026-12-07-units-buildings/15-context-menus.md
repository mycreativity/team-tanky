# 15 Context menus, repair stays, salvage auto, double tap, no [All], long-press help

**Size:** M. **Depends on:** 06 (Workshop), 07 (manual repair), 09 (placement).

## Owner words (8 December 2026)

- "het menu is nu kut. teveel knoppen voor tanks etc. ze liggen over elkaar heen, niet de juiste volgorde, etc. Ik wil op HQ kunnen klikken en dan kunnen kiezen wat ik ga bouwen, contextuele menu's dus. Idem voor bijgebouwen."
- "Unit repair knop, stuurt de unit terug voor reparatie, als die reparatie klaar is dan blijft die daar."
- "Salvage tank moet standaard op automatisch gaan als die is gebouwd."
- "double tap op het scherm voor deselectie"
- "de 'ALL' knop mag weg"
- "ik wil ook bij elke knop in menu een long-press waardoor tooltip verschijnt met beschrijving wat het is en wat het doet/kan. dat kan eenheden zijn, repair actie, builden etc. elke knop. On mobile long-press, en desktop ook."

## Acceptance

### 1. Context menus

- The always-visible buy buttons and the [Build] button with its sheet are gone. The money line (top left) stays.
- Tap your own HQ: the HQ menu opens at the bottom right. Units row: the kinds bought at the HQ (Hare, Jackal, Mule, ...), cheap to expensive. Buildings row: Workshop and the turrets, cheap to expensive. Each item shows its picture, name and price; its queue count and build bar; a dimmed look while the money is short; locked items say why ("Needs Workshop", "Max 2").
- Tap your own Workshop: the Workshop menu. Its units (Bison, Scorpion), cheap to expensive, locked ones say why ("Needs Workshop upgrade"); [Upgrade] and its line ("Building: Bison 60 %", "Upgrading 40 %") in the menu header.
- Tap a unit: the options bar (unchanged). A turret: its line (unchanged).
- One menu at a time. A tap on the ground, a unit, the menu's [✕] or Escape closes it. Picking a building starts placement (line, hexes, [✓] [✗], unchanged) and closes the menu.
- Keyboard: H opens the HQ menu, W the Workshop menu (when you have one), Escape closes; focus moves into the menu when it opens; every item is a button with an aria label.
- No overlapping buttons on a phone (844x390) and on desktop. Online and in the sandbox (`?sandbox&vsbot`).
- How to play and the hints say how to buy and build.

### 2. Repair stays

- [Repair] sends the unit to the repair door (queue, cost per hp, unchanged). When it is full it drives out of the door and stays there: it does not drive back to where it was. Sim: `src/sim/repair.js`. Test: `tests/repair.test.js`.

### 3. Salvage starts automatic

- A newly built Mule (salvage) leaves the bay in automatic mode (`tank.auto`, the [Automatic] toggle shows on). The opening units leave the bay the same way, so an opening Mule starts in Automatic too. Sim: `src/sim/build.js` `startExit`; it makes its first decision AUTO_EVERY (0.5 s) after it has left the bay (`src/sim/salvage.js`). The bot is a controller and drives its Mules as before: once a new Mule is out, its driver switches Automatic off with the player's own order (`orderAuto`), and its think turns it on when it wants, as it always did (`src/sim/bot.js` createBotDriver). Test: `tests/build_queue.test.js`.

### 4. Double tap deselects

- Two taps on empty ground within the double-tap time (350 ms) and close together (about 30 px) clear the selection and close any open menu. A double tap on an own unit still selects every own unit of that kind on screen.
- Known behaviour: with units selected, the first tap of the double tap is a plain tap and still orders the move; the second one clears the selection. (Waiting to see whether a second tap comes would delay every move order.)

### 5. No [All]

- The [All] button is gone (page, CSS, hints, How to play). Selecting several units: [Box] and drag, or a double tap on a unit for its kind.

### 6. Long-press help

- Every button in the building menus and the options bar (units, buildings, [Upgrade], [Repair], [Automatic], [✕]) shows a tooltip after a press of 450 ms (touch or mouse) or the mouse resting on it for 450 ms: what it is and what it does. Units: role, cost, hp, range, damage, speed; buildings: role, cost, hp, range, damage, build time; Repair: what happens and the cost per hp; a locked item adds its reason.
- A press that showed the tooltip does not click the button; letting go closes it. No phone context menu on a long press.
- The numbers come from RULES (they follow the admin's rules). The texts live in one place: `src/ui/help.js`. Each button's text is also its `aria-describedby`. Test: `tests/help.test.js` (every button key has a text).
