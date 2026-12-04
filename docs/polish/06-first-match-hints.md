# 06 First-match hints and How to play

**Model:** Sonnet 5.5. A small state machine with a pure model and a thin view.

**Story:** As a new player, I want the game to show me what to tap during my first match, so that I can play without anyone explaining it.

**Read first:** `docs/polish/README.md`, the README's description of the controls under `?sandbox`, `src/input/selection.js`, `src/ui/hud.js`, `src/ui/match_hud.js`, `src/ui/play_overlay.js` (the pattern to follow: a pure model, and a view that writes the DOM only on change).

## Today

Nothing on screen explains the controls. A player must know that a tap selects a tank, a second tap deselects it, a double-tap selects every tank of that kind in view, [All] selects everything, a tap on the ground orders a move, a tap on an enemy orders an attack, that a pale, amber or red ring means accepted, attack or refused, and that holding the central plateau wins when time runs out.

## Scope

1. **Hints in the match.** One short line at a time, at the bottom centre above the buttons, each shown until the player has done the thing or a time has passed:
   1. "Tap one of your tanks to select it" (until a tank is selected);
   2. "Tap the ground to send it there" (until a move order);
   3. "Tap an enemy to attack it" (when an enemy first comes into view, until an attack order);
   4. "Hold the plateau in the middle to win on time" (when the capture bar first moves, or after two minutes);
   5. "[All] selects every tank; a double tap selects one kind" (after the third single selection).
   Each hint is shown once per device and remembered. A hint never covers a tank the player has selected and never catches taps.
2. **Pure model** `src/ui/hints.js`: from the events (selected, ordered, enemy in view, capture moved, time) and what has been seen, which hint to show. Node tests.
3. **How to play.** A row in the settings sheet opens a single card that shows the same things with small diagrams drawn as inline SVG (a tap on a tank, a tap on the ground, the three ring colours, the plateau bar). It is also reachable from the Play card. A "Show hints again" switch resets the seen list (the `hints` setting).
4. **Ring legend.** The first time a red ring appears, a line says "No route there".

## Constraints

- Hints are text and simple line drawings, in the interface's tokens. No mascot, no arrows that bounce.
- The text is short enough for a phone in landscape: one line of at most about 45 characters.
- Hints must not appear for a third visitor who only watches, and they work the same in the sandbox.

## Acceptance criteria

- [ ] A first match on a fresh device walks through hints 1 to 3 as the player acts, each disappearing at once when done.
- [ ] A second match on the same device shows none of the hints already seen.
- [ ] "Show hints again" brings them back.
- [ ] The How to play card fits a 844 x 390 screen without scrolling and closes with a tap outside it.
- [ ] Node tests cover the order of the hints, the once-only rule and the reset.
- [ ] Screenshots: each hint in place, and the How to play card, at phone and laptop size.

**Depends on:** 01 (tokens, the settings store and the sheet).
