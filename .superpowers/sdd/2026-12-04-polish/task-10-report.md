# Task 10 report: brand directions (scope items 1 to 3)

Date: 4 December 2026. Branch `feat/polish-brand`. Status: **waiting for the owner's choice.** `art/BRAND.md` and the final SVG files (item 4) come after that choice.

## Owner page

`/Users/jaspersteenweg/Projects/team-tanky-brand/art/brand/index.html`

Open it directly (double-click; checked over `file://` in headless Chrome: all six font faces report `loaded`) or through a static server: `cd art/brand && python3 -m http.server 8791`, then `http://127.0.0.1:8791/`.

## Screenshots to show the owner

- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/01-side-by-side.png`: the start screen, match and end card of A, B and C side by side.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/02-direction-a-field-issue.png`: direction A in full.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/03-direction-b-tide-and-tor.png`: direction B in full.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/04-direction-c-tableland.png`: direction C in full.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/05-recommendation.png`: the recommendation.

## What was built

The first session left the page text, `directions.css`, the fonts and the screenshots. That state was usable, so this session continued from it.

- **`art/brand/directions.js`** (new): fills the `#compare` element and the voice table side by side. For each direction it also fills:
  - the name candidates, two or three, each with one line of reasoning;
  - the faction names;
  - five mockups at 844 x 390 over real screenshots: the start screen, the match from the fleet seat (plateau line, edge marker), the match from the mountain seat (yours is rust, opening banner), the end card, and the loading screen;
  - the wordmark as SVG text and the mark as SVG, each at 180 px and 32 px on a light and a dark ground;
  - the palette, with contrast against the panel and against the island's lightest (`#9c937b`) and darkest (`#181b16`) ground, plus each side colour's hue against `SIDE_COLOR` in `src/ui/sides.js`;
  - a type specimen with licences;
  - the interface character and its icon set;
  - the voice table.
- **`directions.css`**: styles for the new parts. Corner items moved inside the safe area: 48 px from the sides and 21 px from the bottom.
- **`index.html`**: the recommendation was checked against the rendered mockups and its risks were updated. The notes now cover the safe area and which mockup parts come from tasks 07 and 08.
- **`docs/polish/10-brand-directions.md`**: the progress section was updated.

## What was measured

Clock digits were measured in the page at the HUD size:
- Saira Stencil One (A) has proportional digits, 9.7 to 15.8 px.
- Marcellus (B) has proportional digits, 5.6 to 15.3 px.
- Archivo (C) has equal digits, 11.2 px each.

So the clocks of A and B need a fixed-width box per digit in task 11. The page says so. Marcellus's zero is also round like a capital O ("07:42" can read as "O7:42"); the page offers Source Sans 3 with tabular figures for B's clock as the alternative.

Contrast, WCAG 2, rounded down:
- **Side colours as small text:** they fail on A's panel (Highlanders 3.1) and on B's paper (Tidewardens 3.7). A and B now have text tints that keep the hue: A `#9fb3c6` 6.3 and `#d98a5f` 5.0; B `#445d75` and `#8a4322`, both above 4.5. These are used for the side names and the banners. The hue shift against the game's side colours is 0 to 2 degrees everywhere (largest: B's `#8a4322` at 19° against `#ad5f36` at 21°).
- **Text straight over the island:** A's cream measures 2.4 against the light ground and C's light text 2.7. The wordmarks and taglines over the picture therefore rely on a dark shadow. All other text sits on a panel.
- **B:** paper measures 2.5 against the light ground, so each card keeps an ink line and a shadow. Brass measures 2.6 on paper, so it is used only as a rim and ornament, never as text.
- **C:** light text on the 90 % panel over the lightest ground stays above 12.

Other checks:
- **Safe area and targets:** all buttons, and B's "How to play" link, have a hit area of at least 44 px. The corner buttons sit inside the iPhone landscape safe area.
- **Marks at 32 px:** the A tank was redrawn because the first version read as a bar chart. It now has a muzzle brake, continuous tracks and a wider hull. B's roundel reads, but the waves thin out. C's split hill reads best. C's dark tile merges with a dark ground, which is normal for an app icon.

## What the owner must judge

1. Choose A, B or C, or a mix. For example, B's name and factions with C's interface.
2. Choose the name from the chosen direction's candidates.
3. Say whether task 11 should start now with the reduced scope in the doc's "For task 11" section, because task 01 may not be done.

**Recommendation: B, Tide & Tor.** It is the only direction that gives the game a world. Its light cards read over both sand and forest. It is the least like other tank games.

## Not done / caveats

- Name checks were done by web search only, with no trademark check. These are from the first session.
- The wordmarks are live text, not outlines. Outlining happens in item 4, after the choice.
- The mockups show parts from tasks 07 and 08 that are not in the game yet: force pips, the plateau line, the opening banner, the edge marker and the end-card statistics. The page says so.
- No game source was changed. `npm test` was not run, because nothing it covers was touched.

## Korte samenvatting voor de eigenaar (Nederlands)

- **A, Field Issue:** legerstijl, stencilletters op geverfde stalen platen, alles in hoofdletters. De naam "Team Tanky" blijft. De facties heten The Fleet en The Highlanders. Je ziet meteen dat het een tankspel is.
- **B, Tide & Tor:** zeekaart en messing, met lichte papieren kaarten, een schreefletter en een eigen wereld. De naam bestaat uit de twee facties, The Tidewardens (zee) en The Torfolk (heuvels).
- **C, Tableland:** rustige, donkere, moderne panelen. Het eiland voert het woord. De facties heten Coast en Crag. Dit verandert het minst en is het goedkoopst om te bouwen.
- **Mijn advies is B.** Het geeft het spel een eigen wereld. De lichte kaarten zijn goed leesbaar boven zand én bos. Het lijkt het minst op andere tankspellen.
- **Risico's van B:** de kaarten bedekken meer van het beeld, dus de HUD moet één smalle strook blijven. De klok heeft vaste cijfervakjes nodig.
- Mengen kan ook, bijvoorbeeld de naam van B met de interface van C.

---

# Round 2: the visitors left

The owner chose none of A, B and C. They asked for more: "today it is tanks and a pretty landscape". They want something futuristic added, dystopian and cheerful at once, as if Earth was invaded by aliens who already left things behind. Status: **waiting for the owner's choice again.** Item 4 (`art/BRAND.md` and the final SVGs) has not started.

## Owner page

Same page, now led by round 2: `/Users/jaspersteenweg/Projects/team-tanky-brand/art/brand/index.html`. It opens directly in a browser or through `python3 -m http.server`. Its order:
1. The brief.
2. Today.
3. D, E and F side by side, with a voice table.
4. The recommendation.
5. D, E and F in full.
6. A smaller "First round" section: A, B and C side by side, the old recommendation, and the full A, B and C sections in a collapsed `<details>`.
7. Notes.

## Screenshots to show the owner

- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/11-round2-side-by-side.png`: start, match and end card of D, E and F.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/12-direction-d-saucer-island.png`: D in full.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/13-direction-e-prize-island.png`: E in full.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/14-direction-f-strange-light.png`: F in full.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/15-round2-recommendation.png`: the recommendation.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/16-first-round-small.png`: A, B and C in the smaller first-round section.

## The three directions

| | D: Saucer Island | E: Prize Island | F: Strange Light |
|---|---|---|---|
| Tone | cheerful 70 / dystopian 30 | 50 / 50 | cheerful 30 / dystopian 70 |
| Story | The visitors left in a hurry, and their stuff is worth a fortune. Two salvage crews race for it; a crashed saucer lies on the plateau. | The visitors left the Host behind, a polite floating eye that runs the duel as a TV show and pays the winner in alien tech. Nobody chose to play. | The visitors left a light on the plateau. The hill people came back from it changed; the fleet holds out. |
| Factions | The Beachcombers, The Magpies | Team Blue, Team Rust (the Host's names, after the paint) | The Holdouts, The Kindled |
| Plateau becomes | the saucer | the Podium (a black monolith) | the light |
| Look | cream enamel cards, pills, a mint glow button | studio black glass, acid lime, TV lower thirds, the Host's eye as avatar | night-blue panels with teal corner ticks, alien glyph ornaments, cut corners |
| Type (OFL) | Unbounded, Nunito | Space Grotesk, Space Mono Bold | Syne 800, IBM Plex Sans |
| Win / lose | Finders keepers! / Losers weepers. | A winner! / Eliminated | The light is ours / The light is theirs |

Each direction has every part the brief lists. The page also adds for each one:
- a story;
- what the visitors left;
- which `LOOK_AND_FEEL.md` rules it bends, and which rules it keeps.

## What was built

- **`art/brand/directions.js`:** the round-2 data, and mockup builders `D`, `E` and `F`. The `compare()` function is now generic and runs once per round. The specimen, the wordmark ink and the icon style are looked up per direction. F's glyphs are SVG.
- **`directions.css`:** the `.d`, `.e` and `.f` styles and six new `@font-face` rules.
- **`index.html`:** rewritten for round 2. The round-1 content is kept in its own section.
- **`art/brand/fonts/`:** six new families, each with its OFL text. They are recorded in `art/sources/README.md`.
- **`art/prompts/alien-leftovers.md`** (new): image prompts for the owner to generate the alien objects. Each direction has two object sheets and one scene, in the style of the existing prompts.

No game source was changed. No level and no 3D was touched.

## What was measured

All of this was rendered in headless Chrome.

- **Rendering:** 48 mockups, and every font face reports `loaded`.
- **Clock digits:**

  | Direction | Typeface | Digit widths at HUD size |
  |---|---|---|
  | D | Unbounded | equal, 14.8 px |
  | E | Space Mono | equal, 12.9 px |
  | F | IBM Plex Sans | equal, 12.0 px |

  None of the new clocks shifts.
- **Contrast, text on its own panel:**
  - All pass: D plum on cream is 13.5, E text on glass 17.1, F text on night 15.2.
  - Button text: plum on mint is 8.5, black on lime 14.7, teal on night 12.4.
  - D needed darker ink tints of the side colours for side names on cream: `#46627d` measures 5.7 and `#8c4220` 6.5.
  - E and F use the side colours directly as text: 5.3 to 7.4.
  - With the panels at 90 to 92 % over the lightest ground, text still measures 13.3 (F) and 15.7 (E).
  - Side hues stay within 2° of `SIDE_COLOR`.
- **Fixed after looking:** F's display type, Syne 800, was too wide at first. The title ran under the corner buttons and the end-card title wrapped onto two lines. I reduced the size and letter-spacing.

## Recommendation: E, Prize Island

- It is the one where every line is dystopian and cheerful at once, which is what the owner asked for. D leans cheerful and F leans dark.
- It fits the game unchanged. The plateau rule becomes the show's rule, and the team names come from the existing paint, so no tank model changes. D and E each put one object on the plateau (the saucer, the Podium); F also needs teal lanterns on the mountain tanks.
- The dark glass reads over sand and forest alike. The HUD is one strip, and events arrive at the bottom as lower thirds, away from the fight.
- The Host gives the game a memorable character.

Risks of E:
- Black and lime can look like an esports or tech product.
- The Host must speak rarely, or it becomes tiresome.
- Space Grotesk is common.

Possible mix: E's story and voice with C's quiet panels or B's paper cards.

## What the owner must judge

1. D, E, F, a mix, or a mix with a first-round look.
2. The name, from the chosen direction's candidates.
3. Optionally, generate the prompts in `art/prompts/alien-leftovers.md` for the direction in question, to see the leftovers in the world.

## Caveats

- **Names** were checked by web search only, on 4 December 2026:
  - Nothing found for "Saucer Island" or "Prize Island".
  - "Glowfall" is taken several times and was dropped.
  - "Finders Keepers" is a 1985 game.
  - "Strange Light" is close to "The Strange Lights", a 2026 horror game.
  - "Kindled", "The Host's Game" and "The Light on the Hill" were not checked.
- **Mockup parts from tasks 07 and 08** (force pips, plateau lines, opening banner, edge marker, end-card statistics) are still not in the game.
- **Fonts:** the font folder now holds eleven families. Only the chosen ones stay after item 4.

## Korte samenvatting voor de eigenaar (Nederlands), ronde 2

- **D, Saucer Island (vrolijk):** de buitenaardsen vertrokken halsoverkop en hun spullen zijn goud waard. Twee bergingsploegen, de Beachcombers en de Magpies, strijden om een neergestorte schotel op het plateau. Crème emaille, mintgroene gloed, ronde vormen.
- **E, Prize Island (half om half):** de bezoekers lieten één machine achter, de Host. Dat is een beleefd zwevend oog dat het duel als tv-show presenteert ("A winner!", "Eliminated"). Het noemt de facties naar hun verf: Team Blue en Team Rust. Zwart glas, zuurgroen, ondertitelbalken zoals op tv.
- **F, Strange Light (donker):** er kwam een lichtstraal neer op het plateau, die nooit meer uitging. Het bergvolk kwam er veranderd van terug, als de Kindled; de vloot houdt stand, als de Holdouts. Nachtblauwe panelen, een turquoise gloed en buitenaardse tekens.
- **Mijn advies is E.** Daar is elke zin tegelijk vrolijk en dystopisch, precies wat je vroeg. Het past op het spel zonder iets aan tanks of regels te veranderen: het plateau wordt het Podium. Het blijft goed leesbaar boven zand en bos.
- **Risico's van E:** zwart met zuurgroen kan als esports ogen. De Host moet spaarzaam praten.
- A, B en C staan kleiner onderaan de pagina. Mengen kan, bijvoorbeeld het verhaal van E met de rustige panelen van C.
- Voor de buitenaardse objecten (schotel, Podium, lichtstraal) staan beeldprompts klaar in `art/prompts/alien-leftovers.md`.

---

# Round 3: the chosen mix, Arena Island (draft BRAND.md written)

The owner's mix had these parts:
- E's colours;
- F's glow;
- D's somewhat rounded shapes;
- "more visual, less perfect": not everything set in a perfect font;
- the island becomes the arena where the fight happens.

A second message changed the factions: the humans in the blue tanks against aggressive alien invaders with their own kinds of units, plus a third faction for the controller to invent. The controller proposed the Strays.

Status: **the draft is written; the owner confirms the name and the look on the page.**

## Owner page and files

- **Page:** `/Users/jaspersteenweg/Projects/team-tanky-brand/art/brand/index.html`. Round 3 is at the top. Rounds 2 and 1 follow, smaller: side by side, their recommendation, and the full sections in collapsed `<details>`.
- **Draft brand document:** `/Users/jaspersteenweg/Projects/team-tanky-brand/art/BRAND.md`. It is marked "Draft: owner to confirm the name and the look on the page".
- **Draft SVGs:** in `/Users/jaspersteenweg/Projects/team-tanky-brand/art/brand/`:
  - `mark.svg`
  - `mark-glyph.svg`
  - `wordmark-dark.svg`
  - `wordmark-light.svg`
  - `make_svgs.py`, which regenerates the four files with fontTools.
- **Prompts:** `/Users/jaspersteenweg/Projects/team-tanky-brand/art/prompts/arena-factions.md`, with image prompts for:
  - the alien units Skitter, Lobber and Creeper;
  - the Strays, Puff and Trundle;
  - a salvage cache scene;
  - the improved Home Team tank.

## Screenshots to show the owner

- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/20-round3-intro.png`: the brief as understood.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/21-round3-mockups.png`: the five mockups at 100 %. They are the start screen, the match from the Home seat, the match from the Away seat, the end card and the loading screen.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/22-round3-in-full.png`: the whole round-3 section.
- `/Users/jaspersteenweg/Projects/team-tanky-brand/.superpowers/sdd/2026-12-04-polish/task-10-shots/23-round3-final-files.png`: the draft SVG files as rendered.

## The mix

- **Name:** Arena Island (recommended). The other candidates are Prize Island and Home Ground. A web search found nothing under "Arena Island"; "Home Ground" was not checked.
- **Story:** the invaders stayed and turned the island into an arena, broadcasting the war home as a show. The Host, their floating eye, presents it cheerfully to both sides.
- **Factions:**
  - **Home Team:** humans, the blue tanks, improved over the years.
  - **Away Team:** alien invaders. Their units are the Skitter, the Lobber and the Creeper. On today's screens they are drawn as the rust tanks.
  - **The Strays:** neutral feral leftovers. They are round and almost cute, sleep on the salvage, and turn nasty when woken. I kept the controller's name: a stray belongs to nobody and is cute until it bites. Wildcards, Ferals and Leftovers were considered and dropped.
- **Colour:**
  - E's black glass and show lime, with lime reserved for the show.
  - Home Team `#8aa4bd`. Away Team `#ff7a3d`: the rust hue heated up, 2° from the tank paint.
  - Strays `#ece6d6`, a near-white.
  - Alert `#ff5c8a`.
- **Why the aliens are orange, not lime:**
  - Blue against orange stays apart for protanopia, deuteranopia and tritanopia. The page simulates all three.
  - Today's rust tanks already carry that hue.
  - Lime stays the show's colour, so a lime button never means "enemy".
  - Home and Away have equal lightness, so the brand rules say they are never told apart by colour alone.
- **Type, all OFL:**
  - Rubik Dirt for titles and the wordmark: rounded, heavy, worn.
  - Caveat Brush for handwritten notes and stickers.
  - Nunito for text.
  - Space Mono Bold for the clock and numbers.
- **Look:**
  - Rounded glass, 16 to 26 px corners.
  - A lime glow on the primary button and the end card, and side-coloured glows.
  - Hand-made touches: a marker circle around the selected island, "ooh!" and "results!" notes, a "live from the arena" sticker. These never touch HUD numbers or labels.
- **Voice:** the Host speaks: "Enter the arena", "A winner!", "Knocked out", "You hold the Podium! The crowd goes wild." `BRAND.md` has the full string table.

## What was measured

- **Rendering:** 53 mockups, over both http and `file://`. Every font loads, and all four SVG files load in the page.
- **Clock:** Space Mono digits are all 12.9 px wide, so the clock does not shift.
- **Contrast on glass:**

  | Colour | Ratio |
  |---|---|
  | Text | 17.1 |
  | Lime | 14.6 |
  | Home | 7.4 |
  | Away | 7.4 |
  | Strays | 15.4 |
  | Alert | 6.5 |
  | Black on lime | 14.7 |
  | Wordmark-light accent `#56700a` on `#efece4` | 4.8 |

- **Marks on the terrain:** these are weak for every candidate against the light ground (1.1 to 1.3). `BRAND.md` leaves the ring colours to task 11.
- **Wordmark SVG:** I outlined it from Rubik Dirt. Outlined, the font's dirt texture looked noisier than the browser's text rendering, so the script drops the smallest dirt holes. The file is about 94 KB.

## Fonts

I did not drop any font. The page still renders all three rounds, and every family is used by at least one round. That is thirteen families in `art/brand/fonts/`, two of them new: Rubik Dirt and Caveat Brush. `BRAND.md` lists the four the mix uses. The rest can go when the page no longer has to show the old rounds.

## Caveats

- The names were checked by web search only. Nobody has checked a trademark register.
- The alien units, the Strays, the salvage caches and the Podium object are a future game-design step. Nothing in the game or the levels changed.
- `BRAND.md`'s voice table now covers every on-screen string in `src/ui/` and `index.html`: all the end reasons, the connection states, [All], the sandbox switch and the rotate screen. Developer tools stay unbranded. The owner should check that the new wording fits.
- `mark-glyph.svg` now honours `currentColor`. I checked `mark.svg` itself at 32 px on light and dark grounds. The Strays rule in `BRAND.md` and the arena-factions prompts now say how Strays stay distinct from the granite boulders.

## Korte samenvatting voor de eigenaar (Nederlands), ronde 3

- **De mix heet Arena Island.** Dat is mijn advies; de andere opties zijn Prize Island en Home Ground. Het eiland is de arena: de buitenaardsen bleven en zenden de oorlog als show uit naar huis. De Host, hun zwevende oog, presenteert vrolijk.
- **Facties:** het Home Team zijn de mensen in de blauwe tanks. Het Away Team zijn agressieve aliens met eigen eenheden (Skitter, Lobber, Creeper); vandaag tekenen we ze nog als de roestbruine tanks. De Strays zijn verwilderde, schattige maar gevaarlijke achterblijvers die op de buit slapen.
- **De kleuren komen van E.** De aliens worden oranje, niet groen: blauw tegen oranje blijft ook voor kleurenblinden goed te onderscheiden, en groen blijft de kleur van de show.
- **Gloed van F, ronde vormen van D, en meer met de hand gemaakt:** stoere, verweerde letters, krabbels en stickers. De klok en de cijfers blijven strak leesbaar.
- `art/BRAND.md` en de SVG's staan klaar als concept. Zeg ja tegen de naam en de look, dan kunnen taken 11 tot en met 13 beginnen.

# Round 4: Team Tanky, three teams

Owner's answer, verbatim: "naam blijft team tanky. iedere user kiest factie en heeft grotendeels tanks, verschillend voor alle facties. voor visuals geef prompts dan maak ik die met gemini. denk aan hoe de mensen aliens eruit zien. alle 3 de facties bij elkaar als blij team, ik noem maar wat. het is een game, visuals zijn belangrijk. geef me prompts en ik maak het". Added mid-round: "ik wil dat de facties lekker verschillend zijn. vliegende schotel mag bijv. lekker afsteken kwa kleur".

## What changed

- **Name and marks:** Team Tanky in the round-3 look. `mark.svg` is a rounded tank seen from the front, its gun looking at you like an eye, with a pennant and a marker underline, in lime on black glass. `mark-glyph.svg` is the same tank in `currentColor`. `host.svg` keeps the round-3 Host eye. The wordmarks read TEAM TANKY (TANKY in lime, or `#56700a` on light). `make_svgs.py` writes all five.
- **Three teams:** Bluejackets (humans, blue naval tanks grown from today's: Skipper, Anchor, Lifeboat, plus the Gull drone), Brood (alien invaders, grown chitin tanks on legs: Grubber, Behemaw, Spitter, plus the loud orange flying Saucer and the Skitter) and Strays (left-behind patchwork machines on odd wheels: Junkbug, Bigshell, Hoover, plus the Puff drone). Each has a crew look, an emblem and a pip shape.
- **Clearly different:** per the owner's addition, the teams differ in shape, material, lightness, movement and crew at once. The page and `BRAND.md` have a table for it.
- **Mockups:** start screen with three team cards and "Pick your team, contestant!"; match HUD for Bluejackets against Brood and for Strays against Bluejackets (with the opening banner); end card; loading screen with the tank mark. Round 3 is now three thumbnails with its full section folded away.
- **Prompts:** `art/prompts/team-tanky-key-art.md`, Dutch how-to at the top, then a consistency block, Gemini failure notes (text, hands, tracks, merging teams, toy look, neon, cut-off edges) and ten prompts: three character sheets, three tank line-ups, the team photo, the start/loading art (21:9, cropped to 844 x 390, left 45 % kept calm for the title), and app icon and logo references. Every prompt carries its own style, light, hex palette, composition and avoid list. File names use the prefix `r9-`.
- **`art/BRAND.md`:** rewritten for Team Tanky, still "Draft: owner to confirm". Tokens are now `--team-blue`, `--team-brood` and `--team-strays`; the voice table keeps every string and uses team names instead of Home and Away.

## Checked

- Rendered at http://127.0.0.1:8791 in headless Chrome: 61 mockups, all fonts loaded, page state `ready`. Marks at 180 and 32 px on light and dark: at 32 px the four wheels and the gun eye still read.
- **Colour vision** (Machado 2009, CIELAB difference): blue against orange at least 64 in every simulation; violet `#bf7cff` at least 33 from blue and 58 from orange. On glass the team colours measure 7.5, 7.4 and 6.9.
- **A louder screen blue** (`#4da3ff`, `#5ea8ff`, `#6f9fe0`, `#7fa6d6`) falls together with the violet for red-green colour blindness (difference 1 to 32), so the screen colours stay. The extra contrast lives in the art: dark Brood (`#1d2b2e` with `#ff6a1f`), mid Bluejackets (`#2f6db5`), light Strays (`#ece6d6`). The hot orange Saucer measures at least 40 from all three island ground samples in every simulation.
- No game source changed. Only my own files were staged.

## Concerns

- The Gemini prompts are untested; the failure notes come from known Gemini habits, not from runs on these prompts.
- The team choice, the Brood and Strays units and the Saucer are game design, not polish. Today's game still has two tank sides; the rust tanks stand in for the Brood.
- The round-3 unit prompts in `art/prompts/arena-factions.md` are superseded where they differ; I left the file as it was.

Screenshots: `task-10-shots/31-round4-screens.png`, `32-round4-marks.png`, `33-round4-teams.png`.

## Korte samenvatting voor de eigenaar (Nederlands), ronde 4

- **De naam blijft Team Tanky**, in de look van ronde 3. Het nieuwe logo is een vrolijke ronde tank die je met zijn loop aankijkt; het oog van de Host blijft als apart icoon.
- **Drie teams, elk met eigen tanks:** de Bluejackets (mensen, blauwe marinetanks van straks), de Brood (agressieve aliens met gegroeide tanks op poten en een knaloranje vliegende schotel) en de Strays (achtergelaten robotjes in lapjestanks op scheve wielen).
- **Ze lijken nergens op elkaar:** andere vorm, ander materiaal, andere manier van bewegen, en donker (Brood), midden (Bluejackets) en licht (Strays). Dat werkt ook in grijs en voor kleurenblinden.
- **Kleur gemeten:** een fellere blauwe schermkleur viel samen met het paars voor kleurenblinden, dus het felle contrast zit in de plaatjes zelf. De vliegende schotel steekt wel lekker af.
- **Prompts voor Gemini** staan in `art/prompts/team-tanky-key-art.md`, met bovenaan een Nederlandse uitleg: karakterbladen, tank-line-ups, een vrolijke teamfoto en een startscherm met ruimte voor de titel.
- `art/BRAND.md` en de SVG's staan klaar als concept. Zeg ja tegen de look en de teams, dan kunnen taken 11 tot en met 13 beginnen.

# Round 4 final

The owner confirmed the brand on 4 December 2026 ("ja, merk is goed, ga door") and asked for bold team emblems instead of the flat icons ("de factions mogen eruit spatten").

- `art/BRAND.md` is no longer a draft: it records the owner's confirmation, the date and the history of rounds 1 to 4 in one paragraph. The page header says the same.
- New section "Team emblems" in `BRAND.md`: the masters go to `art/brand/factions/{bluejackets,brood,strays}.png` (square, transparent, at least 1024 px); tasks 11 and 13 write optimised copies to `assets/ui/`; the flat SVG emblems stay as the fallback until the images exist.
- `art/prompts/team-tanky-key-art.md` has prompts 11 to 14: one sticker-like emblem per team (the Saucer bursts out of the Brood badge) and one with all three side by side for consistency. They ask for a flat `#00ff00` key background, with steps to remove it (remove.bg, Photopea or ImageMagick), in English and in the Dutch how-to.
- Not checked: the prompts in Gemini itself.

**Nederlands:** het merk is bevestigd en geen concept meer. Voor de vette team-emblemen staan vier nieuwe prompts klaar (11 tot en met 14), met uitleg hoe je de groene achtergrond weghaalt. Zet de plaatjes in `art/brand/factions/`; tot ze er zijn blijven de platte icoontjes staan.

# Fix round (task review)

- **`mark-glyph.svg` was invalid XML** (a duplicate `stroke` attribute in the mask), so browsers refused it. `make_svgs.py` no longer patches the mask string; `tank('none', '#000')` already sets every stroke once. The script now parses every SVG it writes with `xml.etree.ElementTree` and fails on invalid output. All five files regenerated; `xmllint --noout` passes on all of them.
- **`BRAND.md`:**
  - Task 11 copies only the four used font files and their four `OFL-*.txt` licences, which are now named, never the whole folder.
  - The `:root` block gained font stacks with fallbacks and radius and motion tokens matching the rules in prose.
  - The button-text line now says glass `#0d0e11` on lime measures 14.7 (pure black: 16.0). The page draws button text in `#0d0e11`, so 14.7 was right but the wording was wrong.
