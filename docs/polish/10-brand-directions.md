# 10 Brand directions

**Model:** Fable 5.2. Taste and judgement decide this task, and the brief cannot spell the answer out.

**Story:** As the owner, I want to see three distinct identities for the game side by side, so that I can choose a name, a tone and a look for everything around the island.

**Read first:** `docs/polish/README.md`, `art/LOOK_AND_FEEL.md` and every board in `art/boards/` (the reference is `r2-B-gestileerd-warm_REFERENTIE.jpeg`), `src/ui/sides.js` (the two side colours), `style.css`, and the current screens (take screenshots of the Play card, the match HUD and the end card first).

## Today

- The title is "Team Tanky" as plain text in the system font. There is no logo, no icon and no palette beyond the values in `style.css`.
- The name comes from the first concept, which was playful. The look document now says: serious, but a game; stylised realism.
- The two factions have working names only: the fleet and the mountain faction.

## Scope

This task ends with a choice by the owner. It builds nothing in the game.

1. **Three directions,** clearly different from each other, each one a complete proposal:
   - **Name:** keep "Team Tanky" with a tone that fits, or a new name. Give two or three candidates per direction with one line of reasoning each.
   - **Faction names** for the fleet and the mountain people.
   - **Wordmark** as SVG, and a mark that works as an app icon at 180 px and still reads at 32 px.
   - **Palette:** interface colours drawn from the island's own (warm grass, ochre earth, grey rock, blue-green sea), the two side colours and an alert colour, each with its contrast measured against the island's lightest and darkest ground.
   - **Type:** one or two open-licence typefaces that can be self-hosted, with numerals that suit a clock. Name the licence.
   - **Interface character:** how buttons, cards and the HUD are shaped and what they are made of (for example painted metal, canvas and stencil, engraved brass), how they move, and the icon style.
   - **Voice:** how the game speaks, shown on the real strings: Play, Waiting for the other player, You win, You lose, the plateau lines.
2. **Mockups per direction** of the same four screens, at 844 x 390 over a real screenshot of the island: the start screen with the Play card, the match HUD with the plateau bar and buttons, the end card, and the loading screen. Build them as static HTML and CSS so they are honest about what the browser can draw.
3. **One page for the owner** that shows the three directions side by side and each one in full, published as an artifact or as a static page under `art/brand/`. Say which direction you recommend and why.
4. **After the owner chose:** write `art/BRAND.md` with the chosen direction in full (name, faction names, palette as token values, type with files and licences, the interface rules, the voice with a string table) and put the final SVG files in `art/brand/`. That document is what tasks 11, 12 and 13 build from.

## Constraints

- The interface must stay quiet next to the island: it frames the battle and does not compete with it.
- Everything must read on a 6 inch phone in sunlight, over both bright sand and dark forest.
- No generated raster art is needed for this task. If a direction would gain from key art, write the image prompt in the style of `art/prompts/` for the owner to generate, and do not block on it.
- The owner writes in Dutch and the game is in English: present the page in Dutch, with all names and game strings in English.

## Acceptance criteria

- [ ] Three directions that a person would not confuse with each other, each with every part listed above.
- [ ] Four mockups per direction at phone size, over a real screenshot of the game.
- [ ] Each mark shown at 180 px and 32 px, on a light and a dark ground.
- [ ] Contrast numbers for text and for the side colours in every palette.
- [ ] A clear recommendation, and the owner's choice recorded.
- [ ] `art/BRAND.md` and the final SVG files exist after the choice.

**Depends on:** nothing. Run it early; tasks 11, 12 and 13 wait for the owner's choice.
