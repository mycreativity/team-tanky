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
