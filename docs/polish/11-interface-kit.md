# 11 Interface kit and reskin

**Model:** Fable 5.2. Every screen changes at once and the result is judged by eye, so it needs visual judgement and care across many states.

**Story:** As a player, I want every button, card and readout to belong to the same game as the island, so that it looks made, not assembled.

**Read first:** `docs/polish/README.md`, `art/BRAND.md` (the chosen direction from task 10), `art/LOOK_AND_FEEL.md`, `style.css`, everything in `src/ui/`, and the header of `src/ui/play_overlay.js` for the list of lobby states.

## Scope

1. **Tokens.** Set the `:root` tokens in `style.css` to the brand's values: colours, radii, spacing, type scale, shadows, durations and easings.
2. **Typeface.** Self-host the chosen font files in `assets/fonts/` as WOFF2, subset to the characters the game uses plus Latin basics, with `font-display: swap` and a preload for the one used on the first screen. Record the licence in `art/sources/README.md`. The clock keeps tabular numerals.
3. **Components,** each in every state (rest, pressed, disabled, selected, focus):
   - the primary button (Play, Rematch) and the secondary button (island choice, sheet rows);
   - the card and the sheet; the banner; the hint line;
   - the match HUD: the clock, the last-minute state, the plateau bar and its labels, the force count;
   - the bottom controls ([All], the sandbox's side switch);
   - health bars; edge markers;
   - sliders and switches in the settings sheet;
   - the loading bar and the rotate-your-device screen.
4. **Icons** as inline SVG in one module, in one stroke weight: menu, close, fullscreen, sound, the clock, light tank, heavy tank, plateau, alert. Replace the gear and fullscreen characters that are drawn as text today.
5. **Factions in the interface.** Where the interface says West and East or You and Enemy, use the brand's faction names and marks where that helps, and keep "You" where it is clearer. The player's own colour is always the one the brand assigns to "yours".
6. **Motion.** One short, consistent way for cards and banners to enter and leave, and a pressed state on every button that answers within a frame. Respect `prefers-reduced-motion`.
7. **Text.** Replace the strings with the brand's string table.
8. **A kit page,** opened with `?kit`: every component in every state on one page over a still of the island, for review and for later regressions.

## Constraints

- Restyle; do not change behaviour. The models in `src/ui/` and their tests stay as they are unless a string changes.
- Readability first: check every component over the island's brightest sand and darkest forest, at 844 x 390.
- Backgrounds that blur what is behind them cost frame time on phones over a WebGL canvas. Measure before using `backdrop-filter`, and prefer a solid or textured fill.
- Touch targets stay at least 44 CSS px. Nothing moves into the notch or the home indicator's area.

## Acceptance criteria

- [ ] No literal colour, radius or font is left outside the token block in `style.css`.
- [ ] Every lobby state listed in `play_overlay.js`, the match HUD, the end card for win, lose and draw, the settings sheet, the hints, the edge markers and the loading screen are restyled, with a screenshot of each at phone and laptop size, next to the brand's mockup.
- [ ] `?kit` shows every component in every state.
- [ ] Text contrast is at least 4.5:1 on its own ground, and the two side colours stay distinguishable for red-green colour blindness (state how you checked).
- [ ] The frame time during a match is not worse than before, measured on a phone preset and recorded in `docs/cost-log.md`.
- [ ] `npm test` passes.

**Depends on:** 10 (the owner's choice). Best after 06 to 09, so their interface is restyled in the same pass; anything that lands later must use the kit.
