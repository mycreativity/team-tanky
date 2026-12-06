# 21 Box select and one tank counter

**Model:** Sonnet. Input and HUD only; no sim change.

**Owner (6 December 2026):** a button bottom left held with the left thumb while the right hand drags a rectangle selects several tanks. One maximum number of tanks, whatever the kind.

## Design (approved)

1. **Box button** bottom left, clear of the force pips, the hints and the [All] button; the shared tap-size token.
2. While the button is held, a drag with another finger draws a rectangle instead of panning the camera. Release selects every live own tank whose screen centre lies in the rectangle, any kind. An empty rectangle leaves the selection as it was. Releasing the button mid-drag ends the box.
3. **Desktop:** Shift + mouse drag does the same.
4. The rectangle is drawn on screen (thin line in the player's side colour, faint fill).
5. Use the select cue and haptics of a normal selection.
6. **Online:** the same; selection is local only (`src/net/online_game.js`).
7. **One tank counter.** The cap is already one total (`RULES.unitCap`, `liveCount` in `src/sim/match.js`), but each buy button shows "8/8" when full, which reads as per kind. Remove that from the buttons. Show one counter beside the money, e.g. "5/8", always. At the cap both buy buttons are greyed (state 'full').
8. Double-tap already selects only the tanks of a kind on screen (`visibleIds`); leave it.

## Acceptance

- [ ] Node tests: the rectangle logic in `src/input/selection.js` (own live tanks inside; enemies, wrecks and tanks outside are ignored; an empty box keeps the selection; works with a rectangle dragged in any direction).
- [ ] Screenshots at 844 x 390 and laptop size: the button, a rectangle being dragged, the result, and the counter at 5/8 and 8/8.
- [ ] How to play and the README mention the box select in one line.
- [ ] `npm test` passes.
