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
- The page, like everything on disk, is in English. Talk with the owner in Dutch.

## Acceptance criteria

- [ ] Three directions that a person would not confuse with each other, each with every part listed above.
- [ ] Four mockups per direction at phone size, over a real screenshot of the game.
- [ ] Each mark shown at 180 px and 32 px, on a light and a dark ground.
- [ ] Contrast numbers for text and for the side colours in every palette.
- [ ] A clear recommendation, and the owner's choice recorded.
- [ ] `art/BRAND.md` and the final SVG files exist after the choice.

**Depends on:** nothing. Run it early; tasks 11, 12 and 13 wait for the owner's choice.

---

## Progress on 4 December 2026 (stopped part-way; continue from here)

**Update, second session (4 December 2026): scope items 1 to 3 are done; waiting for the owner's choice.** `art/brand/directions.js` now fills the page: per direction the name candidates, factions, five mockups (start, match from the fleet seat, match from the mountain seat with the opening banner, end card, loading), the wordmark and the mark at 180 and 32 px on a light and a dark ground, the palette with contrast computed in the page, a type specimen with a measured clock-digit check, the interface character with its icon set, and the voice table. The page sets `<html data-state="ready">` after the fonts and pictures load. Changes against the design table below: A and B gained side-colour text tints (A `#9fb3c6` / `#d98a5f`, B `#445d75` / `#8a4322`) because the side colours fail as small text on their panels; corner items moved inside the safe area (48 px from the sides, 21 px from the bottom); the A mark was redrawn so the tank reads at 32 px. Finding: Saira Stencil One and Marcellus have proportional digits, so A's and B's clocks need a fixed-width box per digit; Archivo's tabular figures pass. The recommendation (B) was checked against the rendered mockups and holds. Report: `.superpowers/sdd/2026-12-04-polish/task-10-report.md`. Next: the owner's choice, then step 3 below (`art/BRAND.md` and the outlined SVGs).

**Update, round 3 (4 December 2026): the owner chose a mix, and the draft is written.** The mix takes E's colours, F's glow and D's rounded shapes, adds hand-made touches, and makes the island the arena. Its factions are the Home Team (humans, the blue tanks), the Away Team (alien invaders with their own future units, drawn as the rust tanks for now) and the Strays (neutral feral leftovers). The page shows it at the top as "Round 3, the chosen mix: Arena Island"; rounds 2 and 1 follow, smaller. `art/BRAND.md` and the SVGs in `art/brand/` (`mark.svg`, `mark-glyph.svg`, `wordmark-dark.svg`, `wordmark-light.svg`, regenerated by `make_svgs.py`) are written as a draft, marked "owner to confirm the name and the look on the page". Unit and Stray prompts are in `art/prompts/arena-factions.md`. All thirteen font families stay while the page shows every round. Remaining: the owner's yes on the name (Arena Island recommended) and the look. Then tasks 11 to 13 can start.

**Update, round 4 (4 December 2026): Team Tanky, three teams.** The owner kept the name Team Tanky and asked for three playable factions with their own tanks, clearly different from each other. The round-3 look stays. The teams are the Bluejackets (humans, blue naval tanks grown from today's), the Brood (alien invaders, grown chitin tanks on legs, plus a loud orange flying Saucer) and the Strays (left-behind patchwork machines). Team colours on screen: blue `#8aa4bd`, orange `#ff7a3d`, violet `#bf7cff`, measured for colour vision, with one pip shape per team; a bolder blue was measured and dropped because it falls together with the violet for red-green colour blindness, so the art carries the extra contrast (dark, mid and light teams). The page shows round 4 at the top, round 3 compact below. `art/BRAND.md` and the SVGs (`mark.svg` is now a tank, `host.svg` keeps the Host's eye, the wordmark reads TEAM TANKY) are rewritten as a draft. Gemini prompts for character sheets, tank line-ups, the team photo and the start screen are in `art/prompts/team-tanky-key-art.md`, with a Dutch how-to at the top. Remaining: the owner's yes on the look and the teams, and the images. Then tasks 11 to 13 can start.

**Update, round 4 final (4 December 2026): confirmed.** The owner said "ja, merk is goed, ga door". `art/BRAND.md` is no longer a draft. The owner also asked for bold team emblems instead of the flat icons; prompts 11 to 14 in `art/prompts/team-tanky-key-art.md` cover them, and `BRAND.md` ("Team emblems") says where the images go (`art/brand/factions/`, later optimised copies in `assets/ui/`) and that the SVG icons stay as the fallback. Task 10 is done; tasks 11 to 13 can start.

**Update, round 2 (4 December 2026):** the owner chose none of A, B and C and asked for something futuristic, dystopian and cheerful at once: Earth invaded by aliens who already left things behind. This overrides `art/LOOK_AND_FEEL.md` where they conflict. Three new directions are on the page, each with every part listed in scope item 1 plus a story, the alien leftovers and the look-and-feel rules it bends: D Saucer Island (cheerful salvage race), E Prize Island (an alien Host runs the duel as a TV show) and F Strange Light (a light on the plateau changed the hill people). A, B and C stay on the page in a smaller "First round" section. Six new OFL families are in `art/brand/fonts/` and recorded in `art/sources/README.md`. Image prompts for the alien objects are in `art/prompts/alien-leftovers.md`. The recommendation is E. Waiting for the owner's choice; item 4 has not started.

The first session was stopped before the page was finished.

### What exists in `art/brand/`

- `index.html`: the page's text and structure (intro, "Today", "Side by side", the recommendation, notes). It loads `directions.js`, **which is not written yet**, so the page shows no mockups. The script must fill `#compare` (the three start screens side by side at a small scale) and `#directions` (each direction in full).
- `directions.css`: the page styles and the complete mockup styles for the three directions, scoped as `.a`, `.b` and `.c`. A mockup is a `.fit` box (scale in `--s`) around a `.screen` of 844 x 390 px whose children are absolutely placed.
- `fonts/`: the five typefaces as TTF with their OFL texts, recorded in `art/sources/README.md`.
- `img/`: screenshots as JPG at 1688 x 780. `now-play`, `now-match`, `now-end`: the current screens. `bg-wide` (the small island from far out), `bg-base` (the west base, all tanks selected), `bg-fight` (a firefight on the plateau with both factions in view) and `bg-after` (the same spot after the fight, wrecks smoking): backgrounds without interface.

### Still to do

1. Write `directions.js`: for each direction the four mockups (start over `bg-wide`, match over `bg-fight`, end card over `bg-after`, loading on a flat ground), the match screen a second time from the mountain seat ("yours" is then rust), the name candidates, the faction names, the wordmark and the mark at 180 px and 32 px on a light and a dark ground, the palette with contrast numbers computed in the page, a type specimen, the interface character and the voice table.
2. Have the page set `<html data-state="ready">` after `document.fonts.ready`, shoot every mockup, and compare the three at thumbnail size: they must not be confused with each other.
3. Show the owner, record the choice, then write `art/BRAND.md` and the outlined SVG files (fontTools is installed; Archivo needs an instance at its width and weight before outlining).
4. Write the report and copy the screenshots to `.superpowers/sdd/2026-12-04-polish/`.

### The three directions as designed

Side hues are fixed by the tank paint: blue-grey for the fleet, rust for the mountain faction. A direction may shift the tint, not the hue.

| | A: Field Issue | B: Tide & Tor | C: Tableland |
|---|---|---|---|
| Idea | Army issue: stencil lettering on painted steel plates | A sea chart and its brass instruments | Quiet modern panels; the island does the talking |
| Name | Team Tanky (kept); alternative: Tanky | Tide & Tor; alternative: The Tableland | Tableland; alternative: Highground |
| Factions | The Fleet, The Highlanders | The Tidewardens, The Torfolk | Coast, Crag |
| Typefaces | Saira Stencil One (wordmark, clock), Barlow Condensed 500 and 600 (text), all capitals with wide spacing | Marcellus (titles, buttons, clock), Source Sans 3 (text) | Archivo: width 125 and weight 800 for the wordmark and titles, width 92 and weight 600 for text |
| Shapes and material | Rectangular plates with two cut corners, dark olive, a thin cream inner line; the primary button is a cream plate | Light paper cards with an ink line and a brass outer line, 3 px corners; the HUD is one paper strip; round paper buttons | Dark solid panels with 16 px corners and no lines; pill buttons; a segmented control for the island |
| Palette | panel `#2b2f24`, on-panel `#ece4cf`, accent `#d9a441`, alert `#d9483b`, fleet `#7189a0`, mountain `#b5633a` | paper `#efe6cf`, ink `#2a2620`, brass `#b08a3e`, sea green `#2f5a5a` (primary button), alert `#b3372c`, fleet `#5d7791`, mountain `#a4532c` | panel `#171b1e`, on-panel `#f3f1ea`, accent `#e9c46a`, alert `#e5533d`, fleet `#7a93ab`, mountain `#c26a3c` |
| Motion | Snaps in within 120 ms, no easing | A 200 ms fade, as a card laid on the table | A 200 ms fade with a short slide up |
| Mark | A tank seen from above, cut as a stencil (two tracks, hull, turret ring, barrel), cream on a dark olive square with cut corners | A paper roundel with a brass ring: a flat-topped hill in ink over two wave lines in sea green, a small four-pointed star above | A flat-topped hill split down the middle, the left half rounded and blue-grey, the right half angular and rust, on a dark rounded square |
| Start screen | Wordmark top left; bottom left a column: "Sector" with three plates, then a wide "Deploy" plate; small plates bottom right for the field manual and settings | Title centred at the top with a spaced line under it; a paper card low in the middle with three island tiles and "Set out"; text links in the corners | Wordmark large at the bottom left with a tagline; bottom right the segmented island control and a "Play" pill; no card |
| Match HUD | One plate at the top centre: stencil clock, a bar with tick marks, side labels, force pips as small bars | One paper strip: serif clock, a brass-framed bar, faction names, force pips as dots | No panel: a clock pill, a slim bar, and a chip per side with a colour dot and a count |
| End card | A plate with a stencil title in the accent colour, a three-row table, the rematch plate and the sector row | A paper card with a serif title, a ruled table, "Play again" and the island tiles | A wide panel with the title, three large numbers side by side, a "Rematch" pill and the segmented control |
| Loading | Dark olive ground, the wordmark, a bar of twelve blocks | Paper ground, the title in ink, a thin brass bar | Dark ground, the wordmark, a 4 px bar |

The voice on the real strings:

| String today | A | B | C |
|---|---|---|---|
| Play | DEPLOY | Set out | Play |
| Large / Small / Tiny | SECTOR: LARGE / SMALL / TINY | Large, long roads / Small, an even fight / Tiny, at close quarters | Large / Small / Tiny |
| Waiting for the other player… | AWAITING OPPONENT | Waiting for a rival to land… | Waiting for the other player… |
| You win / You lose / Draw | VICTORY / DEFEATED / STALEMATE | The island is yours / The island is lost / Neither side prevails | You win / You lose / Draw |
| Every enemy tank is destroyed. | ALL ENEMY ARMOUR DESTROYED | Every Torfolk tank lies burnt out. | Every enemy tank is destroyed. |
| Plateau taken / lost | PLATEAU SECURED / PLATEAU LOST | The Tableland is yours / The Tableland has fallen | You hold the plateau / The enemy holds the plateau |
| Rematch | REMATCH | Play again | Rematch |
| Loading the island… | LOADING TERRAIN | Charting the island… | Loading the island |
| Tagline | ISLAND DUEL · 2 PLAYERS | A duel for the Tableland | Hold the high ground. |

**Recommendation as drafted: B.** It is the only one that gives the game a world (the name is the two factions and the two ends of the island); light cards carry their own ground, so they read over bright sand and dark forest alike; and it is the least like other tank games. Its risk is that light cards cover more of the picture, so the match HUD must stay one small strip. A is the safe choice that keeps the name; C changes least and is cheapest to build. This recommendation was made before any mockup was rendered: check it against the rendered mockups before presenting it.

### Findings

- **Names, web search only (4 December 2026), no trademark check.** "Tanky Tanks" (a tank shooter on Steam and Switch) and "Tanky.io" (a browser tank game) sit close to "Team Tanky" and closer to "Tanky". "Iron Tides" (a strategy game) and "Tide of Iron" (a board wargame) exist, so "Iron Tide" was dropped. Nothing was found for "Tide & Tor" (nearest: the board game "Tide & Tangle") or for a video game called "Tableland". "The High Ground" is an unfinished tactics game on itch.io and "High Ground" a 1990 board wargame. "Holdfast" was dropped unchecked: "Holdfast: Nations at War" is a known game.
- **The island's ground, sampled from the screenshots:** darkest (2nd percentile by luminance) about `#181b16`, lightest (98th) about `#9c937b`, median about `#675b39`. Sea foam and sand highlights are lighter than that sample.
- **What the current screens show** (`img/now-*.jpg`): a dark brown translucent card with the title in the system font; the gear, the frame-rate line and a fullscreen button in the top corners; the HUD strip with "You" and "Enemy"; [All] bottom left; in the sandbox a West / East switch.
- **In the match mockups, force counts, the hint line, the turn line and the edge marker** come from tasks 06 to 08 and are not in the game yet. Say so on the page.

### Taking the screenshots

- `tools/screenshot.sh` builds the address as `http://localhost:<PORT>/?<query>`: give the query **without** a leading `?` (`"sandbox&level=island_02"`). With a `?` the first option is silently ignored.
- It can only shoot the game's own page. For `art/brand/index.html` use headless Chrome directly, or extend the tool.
- The sandbox with `debug` exposes `tanky.sandbox`: `selectAll()`, `fight(x, z, gap)` (both sides placed around a point and ordered to attack), `skip(seconds)` (steps the match; `skip(700)` after a fight reaches the end card) and `match`. On `island_02` the plateau is near (320, 190): `view=320,196,110` with `fight(320, 190, 40)` gives the firefight.
- To shoot the island without interface, inject through `--eval` a style that hides `#hud, #debug-button, #debug-panel, #controls, #match-hud, #fullscreen, #play-overlay, #match-end`.
- The Play card needs the game server (`PORT=8081 node server/main.js`, then `PORT=8081 tools/screenshot.sh ...`).

### For task 11

The owner asked for tasks 10 and 11 together. Task 11 as written builds on task 01's token block and on the screens of tasks 06 to 09, none of which exist yet. Doing 11 now would mean: add the token block itself and restyle only the screens that exist today (the Play card, the match HUD, the end card, the bottom buttons, health bars, the rotate screen). Confirm that scope with the owner before starting, because task 01 may be given to another agent.
