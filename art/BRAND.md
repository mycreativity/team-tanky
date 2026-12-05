# Brand: Team Tanky

> **Factions are paused in the game (owner, 5 December 2026):** both sides drive the same two tanks and have the same base, told apart by colour (side 0 green / dark blue, side 1 red / brown; `src/ui/sides.js`). The faction names, tanks and art below stay here for later; the game's text does not use them (polish task 16).

> **Confirmed by the owner on 4 December 2026** ("ja, merk is goed, ga door"). Tasks 11, 12 and 13 build from this document.
>
> **How it got here (polish task 10):** round 1 showed three calm directions for the island; round 2 added the owner's wish for an alien invasion, dystopian and cheerful, in three new directions; in round 3 the owner picked a mix (E's colours, F's glow, D's rounded shapes, more hand-made, the island as the arena); in round 4 the owner kept the name Team Tanky and asked for three playable teams with their own tanks, clearly different from each other. The page `art/brand/index.html` shows every round.

This document is the source for everything around the island: the name, the three teams, colours, type, the interface rules and the voice. `art/LOOK_AND_FEEL.md` still rules the island and the tanks. Where the two conflict (see "What this brand bends"), the owner's choice here wins. The look is the round-3 mix (studio black glass, show lime, a soft glow, rounded shapes, worn hand-made lettering, stickers and scribbles); round 4 changes the name back to Team Tanky and turns two sides into three teams.

## The idea in one paragraph

The invasion came, and then it turned into something stranger: a show. A floating eye nobody admits to building, **the Host**, fenced off the island, set up its cameras and declared it the arena. **The island is the arena; that is where we fight.** Three teams fight there for the crowd. The **Bluejackets** are the people of the island, in tanks grown from today's. The **Brood** are the invaders, in tanks they grew instead of built. The **Strays** are the machines the first wave left behind, who woke up, patched themselves together and joined in. Together, on the poster, they are **Team Tanky**.

The tone is dystopian and cheerful at once. It is dystopian because it all started with an invasion, and cheerful because everybody is on television and everybody wants to win. The interface is friendly and a little rough, never cute and never grim.

## Name

**Team Tanky**, the owner's choice. The title fits the story: on the poster the three rival teams pose together as one team. Close names exist ("Tanky Tanks", "Tanky.io"); nobody has checked a trademark register.

## The three teams

Every player picks a team. Each team has mostly tanks, its own tanks, and at most two units that are not tanks. A match is any pair of the three. The owner asked for teams that are **clearly different**, so they differ on every axis at once:

| | Bluejackets | Brood | Strays |
|---|---|---|---|
| Who | the people of the island | alien invaders from another planet, aggressive and spreading | machines the first wave left behind, who adopted each other |
| Shape | long, low hull, round turret, straight barrel | domed shell, no turret, legs, a glowing mouth | round ball body, crooked barrel, odd wheels |
| Material | painted steel, rivets, brass | glossy wet chitin, glowing seams | white plastic shell, scrap patches, stickers |
| Lightness in the art | mid: cobalt `#2f6db5` | dark: chitin `#1d2b2e`, lit by orange `#ff6a1f` | light: bone `#ece6d6`, violet `#bf7cff` |
| Team colour on screen | `--team-blue` `#8aa4bd` | `--team-brood` `#ff7a3d` | `--team-strays` `#bf7cff` |
| Pip shape | round | diamond | square |
| Emblem | a rounded anchor | three eyes: dots in a triangle | a round shell with one eye and an antenna |
| Movement | tracks: steady, heavy | legs and hover: twitchy, fast | wobble and roll: bouncy, clumsy |
| Crew | people in navy jackets | four-armed teal aliens | child-sized robots |

The lightness row matters most: dark Brood, mid Bluejackets and light Strays still tell apart in grey, at phone size and for colour-blind players.

### Bluejackets

- **Tanks:** today's blue naval tanks, a few years on. Low, rounded ship-steel hulls, rivets and brass, extra welded plates, an antenna with a small dish, a drone rack on the rear deck. Near-future, no chrome. At phone size: a rounded hull with a round turret.
  - **Skipper** (light, fast), **Anchor** (heavy, long gun), **Lifeboat** (repair, crane arm).
- **Not a tank:** **Gull**, a small quadcopter scout drone.
- **Crew:** ordinary people of the island, every age and kind: padded navy jackets with brass buttons, knitted caps, headsets, rolled sleeves, stickers on helmets. Tired, stubborn, quick to grin. A ship's cat rides along.
- **Today:** the game's blue tanks are the Bluejackets.

### Brood

- **Tanks:** grown, not built. Ridged chitin shells on segmented legs, no rivets, no straight lines, no wheels or tracks, hot orange light in the seams and one glowing mouth that is the gun. At phone size: a domed shell with legs and a bright mouth.
  - **Grubber** (light, a low beetle shell, fast), **Behemaw** (heavy, a swollen shell with a maw cannon that spits glowing blobs), **Spitter** (artillery, a tall sac that lobs).
- **Not tanks:** **Saucer**, a small flying saucer in loud hot orange (`#ff6a1f`) with a glowing ring underneath, the brightest thing on the island on purpose (the owner: "a flying saucer may stand out in colour"); it scouts and blinds. **Skitter**, a crab-like six-legged scout.
- **Crew:** stocky four-armed aliens about 1.6 m tall: smooth deep teal-grey skin with glowing orange freckles, big glossy black eyes with orange irises, a wide grin of small teeth, a head crest that lights up when they get excited. Chitin plates and harness straps. Loud, competitive, sure they will win.
- **Today:** the rust tanks stand in for the Brood until the Brood units exist.

### Strays

- **Tanks:** patchwork. Round bone-white shells from the first wave on mismatched wheels and half-tracks salvaged from all sides, crooked barrels, welded patches, paint and stickers. At phone size: a round body on uneven wheels with one violet eye.
  - **Junkbug** (light, a round shell on three odd wheels), **Bigshell** (heavy, a huge rolled-up shell on tracks), **Hoover** (support, a magnet crane that drags wrecks).
- **Not a tank:** **Puff**, a floating scout drone that sleeps with its shell shut.
- **Crew:** round little robots the size of a child: bone-white shells with dark seams, one big violet eye-screen that shows their mood, stubby arms, an antenna, covered in stickers and patches from both other teams. Cheerful, curious, a bit chaotic.
- **Not boulders:** the island's boulders are also rounded with pale tops (around `#a89c86`). The dark seams, the violet eye and the wheels keep the Strays apart.

All units are a game-design step; nothing is built yet. The image prompts are in `art/prompts/team-tanky-key-art.md` (character sheets, tank line-ups, the team photo and the start-screen art). The older round-3 unit prompts in `art/prompts/arena-factions.md` are superseded where they differ.

## The arena

None of these objects is built yet. The prompts are in `art/prompts/alien-leftovers.md` (section E).

- **The Podium:** a black glass monolith on the plateau. Its ring of light glows in the colour of the team holding it. The plateau rule becomes the arena's rule: hold the Podium. (Task 15: the Podium is now the big one of three capture points; player text calls them "points" and keeps "the Podium" for the big one.)
- **Broadcast pylons:** black masts on the ridges and the coast, each with one lime lens. They mark the edge of the arena.
- **The Host:** a floating eye the size of a car (`art/brand/host.svg`). In the interface it speaks in a bubble, with its eye as the avatar. It belongs to no team.

## Colour

All values are sRGB. The interface sits on studio black glass; the island keeps its own warm colours.

```css
:root {
  /* surfaces */
  --glass: rgba(13, 14, 17, 0.92);  /* #0d0e11 at 92 %: panels, bubbles, the HUD */
  --glass-solid: #0d0e11;           /* loading screen, app icon ground */
  --on-glass: #f2f2ec;              /* all text on glass */
  --on-glass-dim: rgba(242, 242, 236, 0.7);
  /* the show */
  --lime: #c8f03c;                  /* the Host, primary button, glow, scribbles, live values */
  --lime-on-light: #56700a;         /* lime when it must sit on a light ground (wordmark-light) */
  --lime-glow: 0 0 0 1.5px rgba(200, 240, 60, 0.75), 0 0 18px rgba(200, 240, 60, 0.35);
  --hairline: inset 0 0 0 1px rgba(200, 240, 60, 0.35);
  --alert: #ff5c8a;                 /* losses and the live dot, always with words */
  /* teams: bar, pips, names, marks, banners; the art uses the material colours in "The three teams" */
  --team-blue: #8aa4bd;             /* Bluejackets, round pips */
  --team-brood: #ff7a3d;            /* Brood, diamond pips */
  --team-strays: #bf7cff;           /* Strays, square pips */
  /* type: self-hosted families first, then system fallbacks */
  --font-display: "Rubik Dirt", "Arial Black", system-ui, sans-serif;
  --font-hand: "Caveat Brush", "Comic Sans MS", cursive;
  --font-body: "Nunito", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-mono: "Space Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  /* shape and motion (see "Interface rules") */
  --radius-panel: 16px;
  --radius-bubble: 24px;            /* bubbles and the end card, 22 to 26 px */
  --radius-tile: 14px;
  --radius-pill: 999px;             /* buttons and the island choice */
  --enter: 200ms ease-out;          /* cards and bubbles: fade with an 8 px rise */
  --glow-settle: 400ms ease-out;    /* glows appear once and settle, never loop */
}
```

Contrast is measured in the page (WCAG 2). The island's lightest ground is `#9c937b`, its darkest `#181b16`, and its median `#675b39`.

| Token | Value | On glass | On the light ground | On the dark ground |
|---|---|---|---|---|
| `--on-glass` | `#f2f2ec` | 17.1 | 2.7 | 15.4 |
| `--lime` | `#c8f03c` | 14.6 | 2.3 | 13.2 |
| `--alert` | `#ff5c8a` | 6.5 | 1.0 | 5.9 |
| `--team-blue` | `#8aa4bd` | 7.5 | 1.2 | 6.7 |
| `--team-brood` | `#ff7a3d` | 7.4 | 1.2 | 6.7 |
| `--team-strays` | `#bf7cff` | 6.9 | 1.1 | 6.2 |

More measurements:
- **Glass over the lightest ground:** at 92 % it becomes `#181919`, and text on it measures 15.7.
- **Button text:** glass `#0d0e11` on lime measures 14.7 (pure black would measure 16.0).
- **Wordmark on light:** `#56700a` on `#efece4` measures 4.8.

Rules:
- **Text** sits on glass, never straight on the island. The one exception is the start screen's wordmark and tagline, which carry a dark shadow, because light text on the light ground measures only 2.7.
- **Lime belongs to the show** and never marks a team. It is used for the primary action, the Host, glows and scribbles.
- **Three team colours, measured for colour vision.** The page simulates protanopia, deuteranopia and tritanopia (Machado 2009) and measures the CIELAB difference. Blue against orange stays at least 64 apart in every simulation; the violet keeps at least 33 from blue and 58 from orange, and stays clear of lime and the text colour. The violet was chosen from pink, mint, peach, pale yellow, bone white and several violets; bone white, the round-3 Strays colour, fell together with the text colour.
- **A bolder blue was tried and dropped:** `#4da3ff`, `#5ea8ff`, `#6f9fe0` and `#7fa6d6` all fall together with the violet for red-green colour blindness (difference 1 to 32). The owner's wish for loud differences is met in the art instead (dark, mid and light teams; the hot orange Saucer), not by the screen colours.
- **Never by colour alone.** Blue and orange have the same lightness, so each team has its own pip shape (round, diamond, square), your own team is always on the left of the HUD, and team names are written out.
- **Hue against the tank paint:** `--team-blue` is 209°, the same hue as `SIDE_COLOR[0]` (`#6d8398`). `--team-brood` is 19°, against `SIDE_COLOR[1]` (`#ad5f36`) at 21°, so it is the rust hue heated up. `--team-strays` is 271°; no tank wears it yet.
- **Marks on the terrain** (capture ring, selection) keep today's `SIDE_COLOR` values until task 11 measures them. Every candidate is weak against the light ground (`#ff7a3d` measures 1.2, `#6d8398` 1.3). The rings must keep relying on thickness and an outline.

## Type

All four families are self-hosted. The font files and their licence texts are in `art/brand/fonts/`. For the game, task 11 copies them to `assets/fonts/`, because the server serves only `assets/`, `src/`, `vendor/` and `levels/`. Copy only these eight files, never the whole folder (it still holds the other rounds' fonts): `RubikDirt-Regular.ttf`, `CaveatBrush-Regular.ttf`, `Nunito-VF.ttf`, `SpaceMono-Bold.ttf`, and their licences `OFL-rubikdirt.txt`, `OFL-caveatbrush.txt`, `OFL-nunito.txt`, `OFL-spacemono.txt`.

| Family | File | Licence | Role |
|---|---|---|---|
| Rubik Dirt | `RubikDirt-Regular.ttf` | SIL OFL 1.1 | Wordmark, titles, the primary button: rounded, heavy, worn. Capitals only. At least 20 px. |
| Caveat Brush | `CaveatBrush-Regular.ttf` | SIL OFL 1.1 | Handwritten notes and stickers: the show crew's scribbles ("ooh!", "results!", "live from the arena"). At least 18 px, never more than about six words. |
| Nunito | `Nunito-VF.ttf` (variable weight) | SIL OFL 1.1 | All other text: weight 700 for the body, 800 for small capitals labels. At least 12 px. |
| Space Mono Bold | `SpaceMono-Bold.ttf` | SIL OFL 1.1 | The clock and every number. Monospaced: all ten digits measure 12.9 px at the HUD size, so the clock never shifts. |

Sizes at 844 x 390:

| Element | Size |
|---|---|
| Start-screen wordmark | 54 px |
| End-card title | 44 px |
| Opening banner | 24 px |
| Primary button | 20 to 22 px |
| HUD clock | 21 px |
| Body | 14 to 15 px |
| HUD team labels | 12 px in capitals with 0.08 em tracking |

## Marks (files in `art/brand/`)

| File | What | Use |
|---|---|---|
| `mark.svg` | A rounded friendly tank seen from the front, its round gun looking at you like an eye, a pennant on the antenna and a marker underline, in lime on a black rounded square (radius 40 on 180) with a soft glow. | App icon (task 12), loading screen |
| `mark-glyph.svg` | The tank alone, in `currentColor`, with the wheels and gun cut out. | Favicon, small UI, monochrome use |
| `host.svg` | The Host's eye, drawn by hand in lime: a marker ring that overshoots its start, a pupil and a smile. It was the round-3 mark. | The Host's avatar in bubbles |
| `wordmark-dark.svg` | "TEAM TANKY" outlined from Rubik Dirt: on-glass white, with TANKY in lime. | On dark grounds |
| `wordmark-light.svg` | The same in glass black, with TANKY in `#56700a`. | On light grounds |

`art/brand/make_svgs.py` writes all five, using fontTools. The wordmark leaves out the smallest dirt holes (`MIN_SPECK`), so it stays a solid shape at small sizes. The tank shapes are the same as `TANK_MARK` in `art/brand/directions.js`. The mark was checked at 180 px and 32 px on light and dark grounds; at 32 px the four wheels and the gun eye still read.

## Team emblems

The owner asked for bold emblems that burst off the screen ("de factions mogen eruit spatten") instead of the flat team icons. The owner makes them with Gemini from `art/prompts/team-tanky-key-art.md`, prompts 11 to 14.

- **Source images:** `art/brand/factions/bluejackets.png`, `art/brand/factions/brood.png` and `art/brand/factions/strays.png`. Square, transparent background, at least 1024 x 1024 px. They are the masters; do not edit them in place.
- **In the game:** when task 11 or 13 uses them, it writes optimised copies to `assets/ui/` (for example `assets/ui/faction-bluejackets.webp`, 256 x 256 px, with a 128 px version for the HUD), because the server serves only `assets/`, `src/`, `vendor/` and `levels/`. The team cards on the start screen show them at about 64 to 96 px.
- **Fallback:** until the images exist, the flat SVG emblems and silhouettes in `art/brand/directions.js` (`EMBLEM`, `SILHOUETTE`) stay in use, in the team colour. The game must keep working if an image is missing.
- **Never by colour alone:** the emblem never replaces the written team name or the pip shape.

## Interface rules

- **Shape:**
  - Panels: rounded glass with 16 px corners.
  - Bubbles and the end card: 22 to 26 px.
  - Buttons and the island choice: pills.
  - Icon tiles: 14 px.
  - No sharp rectangles and no cut corners.
- **Glass:** `--glass`, with a faint lime hairline (`--hairline`) on the HUD. A panel never covers more than the HUD strip at the top and one bubble at the bottom during a match.
- **Glow:** the primary button and the active end card glow in lime (`--lime-glow`). Team elements (the bar fill, pips, edge markers, the opening banner) glow softly in their team colour. Glows appear once and settle over 400 ms. They never pulse, blink or loop.
- **Hand-made touches:** the owner asked for "more visual, less perfect". Use them sparingly; one or two per screen is enough.
  - Allowed: titles in Rubik Dirt; Caveat Brush notes in lime; a marker circle around the selected island; a paper sticker ("live from the arena", "results!") tilted 3 to 6 degrees.
  - Never on HUD numbers, team names, the timer, buttons' small text or anything that must be read in a hurry.
- **HUD:** one rounded glass strip at the top centre, laid out as your team's name and pips, the clock, then pips and the other team's name. A soft bar with a glowing lime centre tick sits underneath. Your own team is always on the left.
  - Plateau events: the Host speaks in a bubble at the bottom centre.
  - The menu button sits top left. [All] sits bottom left; fullscreen sits bottom right.
  - Edge markers are glass pills with a team-coloured dot and a count.
- **Targets and safe area:** every target is at least 44 px. Corner items sit 48 px from the sides and 21 px from the bottom at 844 x 390.
- **Motion:**
  - Cards and bubbles: a 200 ms fade with a short 8 px rise.
  - Stickers and scribbles arrive with their card and do not animate on their own.
  - No bouncing, no elastic motion and no comic flashes. Interface motion is CSS only and never forces canvas frames.
- **Icons:** 2 px strokes with round ends, in lime on glass tiles.

## Voice

The Host speaks: cheerful, polite, a little too pleased. It talks the same way to every team. It never jokes about the player's loss. The irony comes from its enthusiasm, not from mockery. Short sentences, an exclamation mark at most once per screen, and no emoji.

| Key | Today | Team Tanky |
|---|---|---|
| team choice | (new) | Pick your team, contestant! |
| play | Play | Enter the arena |
| sizes | Large / Small / Tiny | Arena: Large / Small / Tiny |
| waiting | Waiting for the other player… | Finding you an opponent… the crowd is restless. |
| win | You win | A winner! |
| lose | You lose | Knocked out |
| draw | Draw | Nobody wins tonight |
| reason, all destroyed | Every enemy tank is destroyed. | Every rival tank is out of the arena. |
| reason, own destroyed | All your tanks are destroyed. | Your last unit is out of the arena. |
| reason, points early (won / lost) | Your score filled: you held 2 of the 3 points long enough. / The enemy's score filled: they held 2 of the 3 points long enough. | (task 15; no brand line yet) |
| reason, points on time (won / lost) | Time ran out with your score ahead. / Time ran out with the enemy's score ahead. | (task 15; no brand line yet) |
| reason, plateau (won / lost; a level with one point) | Time ran out with you / the enemy holding the point. | Time! You held the Podium. / Time! They held the Podium. |
| reason, health (won) | Time ran out with equal scores, and your tanks had more health left. | Time! Nobody held the Podium, and your units had more fight left. (to rewrite for three points) |
| reason, health (lost) | Time ran out with equal scores, and the enemy's tanks had more health left. | Time! Nobody held the Podium, and their units had more fight left. (to rewrite for three points) |
| reason, draw on time | Time ran out with equal scores and equal health on both sides. | Time! Nobody held the Podium, and it is dead even. (to rewrite for three points) |
| reason, both destroyed at once | The last tanks of both sides were destroyed at the same moment. | Both sides went down at the same moment. What a finish. |
| reason, other | The match is over. | That's the show. |
| reason short (play overlay): eliminated / points / plateau / health / draw / ended | Every tank of one side was destroyed. / A score meter filled, or was ahead when the time ran out. / The point was held when the time ran out. / Time is up: the side with more armour left wins. / Nobody came out ahead. / The match was ended. | Knocked out. / (task 15; none yet) / The Podium was held at the bell. / Time! More fight left wins. / Nobody came out ahead. / The show was stopped. |
| connecting | Connecting… | Tuning in… |
| joining | Joining… | Taking your seat… |
| reconnecting | Reconnecting… | Lost the signal. Tuning back in… |
| match in progress | Match in progress | On air |
| rematch, waiting | Waiting… | Waiting for the other team… |
| island size label | Island size | Arena |
| [All] button | All (title: Select all your tanks) | All (title: Select all your units) |
| sandbox side switch | West / East (title: Side you order) | the two team names (title: Team you order) |
| rotate screen | Rotate your device | Turn your phone sideways. The arena is wide. |
| fullscreen button title | Fullscreen | unchanged |
| debug panel | Debug panel, frame-rate line | unchanged (developer tools, not branded) |
| page title | team-tanky / Team Tanky | Team Tanky |
| plateau taken (the big point, the Podium) | (new) | You hold the Podium! The crowd goes wild. |
| plateau lost (the big point, the Podium) | (new) | The Podium changes hands! |
| small point taken / lost (task 15) | You took a point / The enemy took a point | (none yet) |
| 2 points held (task 15) | You hold 2 points: your score runs / The enemy holds 2 points: their score runs | (none yet) |
| first-match hint, points (task 15) | Hold 2 of the 3 points to win on time | (none yet) |
| rematch | Rematch | Rematch! |
| loading | Loading the island… | Building the arena… |
| opening, west | (task 08) | team name · west bay (for example Bluejackets · west bay) |
| opening, east | (task 08) | team name · east massif (for example Strays · east massif) |
| goal | Destroy the enemy or hold 2 of the 3 points (task 15) | Knock them out, or hold 2 of the 3 points. (task 15; with one point: Knock them out, or hold the Podium.) |
| side labels | You / Enemy | the two team names in capitals, for example BLUEJACKETS / BROOD (your own on the left) |
| tagline | (none) | The island is the arena. |
| loading aside | (none) | Stay tuned. |
| live sticker | (none) | live from the arena |

## What this brand bends in `art/LOOK_AND_FEEL.md`

- **"Serious, but a game; not playful":** bent. The Host's voice is a game show, the shapes are rounded and friendly, and there are scribbles and stickers.
- **"Stylised realism", in the interface:** bent. Titles use worn lettering and some notes are handwritten. HUD numbers and small text stay clean.
- **"Interface colours drawn from the island":** broken on purpose. Studio black and show lime are the arena's colours.
- **"The two factions":** replaced by three playable teams.
  - The fleet tanks become the Bluejackets.
  - The rust mountain tanks stand in for the Brood until the Brood units exist.
  - The Strays are new.
- **"The fort is from the same era as the tanks":** the Podium, the pylons, the Host and the alien units come from elsewhere.
- **Kept:** the warm sunlit island, stylised realism in the world, the low sun, no comic flashes, and a quiet HUD that frames the battle.

## Next

- **Key art and emblems:** the owner makes the images from `art/prompts/team-tanky-key-art.md` with Gemini; key art goes into `art/boards/` (prefix `r9-`), the emblems into `art/brand/factions/`.
- **Fonts:** remove the families no longer used. While `art/brand/index.html` shows every round, all thirteen are in use.
- **Task 11:** add the tokens to `style.css` and restyle today's screens with them.
- **Task 12:** render `mark.svg` to the app icons.
- **Task 13:** build the start screen, including the team choice.
- **Game design:** the team choice, the Brood and Strays units, and the Podium object. These are not polish tasks.
