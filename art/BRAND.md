# Brand: Arena Island

> **Draft: owner to confirm the name and the look on the page** (`art/brand/index.html`, "Round 3, the chosen mix").
> Written on 4 December 2026 from the owner's round-3 choice in polish task 10. Tasks 11, 12 and 13 build from this document once the owner says yes. Until then, treat the name and every value here as a proposal.

This document is the source for everything around the island: the name, the factions, colours, type, the interface rules and the voice. `art/LOOK_AND_FEEL.md` still rules the island and the tanks. Where the two conflict (see "What this brand bends"), the owner's choice here wins.

## The idea in one paragraph

They came from another planet, and they did not leave. The invaders fenced off the island, set up their cameras and turned it into an arena: the war for Earth, broadcast home as a show. **The island is the arena; that is where we fight.** The Host, the invaders' polite floating eye, presents the fight to both sides in the same cheerful voice. It does not care who wins, only that the crowd keeps watching. The humans are the **Home Team**: ordinary people whose machines grew better over the years, fighting for their own ground. The invaders are the **Away Team**. Between them roam **the Strays**: machines and creatures the first wave left behind, gone feral, asleep on the salvage until somebody comes close.

The tone is dystopian and cheerful at once. It is dystopian because the invasion is real, and cheerful because everybody is on television. The interface is friendly and a little rough, never cute and never grim.

## Name

**Arena Island** (recommended). The owner confirms the name.

| Candidate | Why |
|---|---|
| **Arena Island** | Says the owner's idea in two words: the island is the arena. Web search on 4 December 2026 found nothing under this exact title; "Tank Islands" and "Arenas of Tanks" exist nearby. |
| Prize Island | From round 2. The island itself is the prize. Cheerful on the poster, sinister underneath. Nothing found. |
| Home Ground | The humans' side of the story: defending home ground against the Away Team. Not checked. |

The names were checked by web search only. Nobody has checked a trademark register.

## Factions

The game today has **two tank sides**: the blue-grey fleet tanks and the rust mountain tanks. Until the alien units exist, the Away Team is drawn as the rust tanks and wears the Away colour. The brand must work on today's screens as they are.

| Faction | Who | Side | Colour token |
|---|---|---|---|
| **Home Team** | Humans. Today's blue tanks, a few years further on: extra armour plates, antennas, a drone rack. Near-future, no chrome. They move on tracks. | west bay | `--side-home` |
| **Away Team** | Alien invaders from another planet: aggressive and spreading. Organic machines that walk, scuttle and lob, with hot orange light in their seams. They leave scorch and creep behind them, not tracks. | east massif | `--side-away` |
| **The Strays** | Feral leftovers of the first alien wave: round, almost cute, with bone-white shells and one big eye. They sleep on the salvage caches and turn nasty when woken. They attack whoever woke them. In a duel they are the hazard around the prize. | neutral | `--stray` |

The Strays must never read as the island's boulders, which are also rounded with pale tops (around `#a89c86`). Three things keep them apart: dark seams across the shell, the one eye (a dark slit when asleep, open when awake), and a clear shadow gap under the Puff's hover.

The future unit types are a game-design step. Nothing is built yet. The prompts are in `art/prompts/arena-factions.md`.

- **Away Team:**
  - **Skitter** (light): a low six-legged crab-like walker. At phone size it reads as a spiky oval with legs.
  - **Lobber** (heavy): a tall bulb on three legs that lobs glowing blobs in an arc. At phone size it reads as a tall drop with a bright tip.
  - **Creeper** (support): a sliding slug that leaves creep and heals invaders standing on it. At phone size it reads as a long slab with a glowing trail.
- **Strays:**
  - **Puff**: a floating drone the size of a sheep. When asleep its shell is shut; when awake it opens one eye, puts out spikes and zaps.
  - **Trundle**: a pill-bug crawler. It sleeps rolled into a ball and rams when it unrolls.

The names Home Team and Away Team come from the show. They say at once who is defending and who invaded. In the HUD they shorten to **HOME** and **AWAY**.

## What the visitors brought and left (the arena)

None of these objects is built yet. The prompts are in `art/prompts/alien-leftovers.md` (section E) and `art/prompts/arena-factions.md`.

- **The Podium:** a black glass monolith on the plateau. Its ring of light glows in the colour of the side holding it. The plateau rule becomes the arena's rule: hold the Podium.
- **Broadcast pylons:** black masts on the ridges and the coast, each with one lime lens. They mark the edge of the arena.
- **The Host:** a floating eye the size of a car. In the interface it speaks in a bubble, with its eye as the avatar.
- **Salvage caches:** half-buried crates and pods, each guarded by sleeping Strays. This is a future game-design step.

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
  /* factions */
  --side-home: #8aa4bd;             /* Home Team: bar, pips, names, marks */
  --side-away: #ff7a3d;             /* Away Team: bar, pips, names, marks, alien glow */
  --stray: #ece6d6;                 /* the Strays and their markers (future) */
}
```

Contrast is measured in the page (WCAG 2). The island's lightest ground is `#9c937b`, its darkest `#181b16`, and its median `#675b39`.

| Token | Value | On glass | On the light ground | On the dark ground |
|---|---|---|---|---|
| `--on-glass` | `#f2f2ec` | 17.1 | 2.7 | 15.4 |
| `--lime` | `#c8f03c` | 14.6 | 2.3 | 13.2 |
| `--alert` | `#ff5c8a` | 6.5 | 1.0 | 5.9 |
| `--side-home` | `#8aa4bd` | 7.4 | 1.1 | 6.7 |
| `--side-away` | `#ff7a3d` | 7.4 | 1.1 | 6.7 |
| `--stray` | `#ece6d6` | 15.4 | 2.4 | 13.9 |

More measurements:
- **Glass over the lightest ground:** at 92 % it becomes `#181919`, and text on it measures 15.7.
- **Button text:** black on lime measures 14.7.
- **Wordmark on light:** `#56700a` on `#efece4` measures 4.8.

Rules:
- **Text** sits on glass, never straight on the island. The one exception is the start screen's wordmark and tagline, which carry a dark shadow, because light text on the light ground measures only 2.7.
- **Lime belongs to the show** and never marks a side. It is used for the primary action, the Host, glows and scribbles.
- **Home against Away is blue against orange.** This pair stays apart for every common colour-vision deficiency; the page simulates protanopia, deuteranopia and tritanopia. The two have the same lightness (1.0 : 1), so they are never told apart by colour alone. Home is always on the left of the HUD, its marks are round, and the future alien units have their own shapes.
- **The Strays are near-white**, so they differ from both sides by lightness as well as hue.
- **Hue against the tank paint:** `--side-home` is 209°, the same hue as `SIDE_COLOR[0]` (`#6d8398`). `--side-away` is 19°, against `SIDE_COLOR[1]` (`#ad5f36`) at 21°, so it is the rust hue heated up.
- **Marks on the terrain** (capture ring, selection) keep today's `SIDE_COLOR` values until task 11 measures them. Every candidate is weak against the light ground (`#ff7a3d` measures 1.2, `#6d8398` 1.3). The rings must keep relying on thickness and an outline.

## Type

All four families are self-hosted. The font files and their licence texts are in `art/brand/fonts/`. For the game, task 11 copies them to `assets/fonts/`, because the server serves only `assets/`, `src/`, `vendor/` and `levels/`.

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
| HUD side labels | 12 px in capitals with 0.08 em tracking |

## Marks (draft files in `art/brand/`)

| File | What | Use |
|---|---|---|
| `mark.svg` | The Host's eye, drawn by hand in lime: a marker ring that overshoots its start, a pupil and a smile. It sits on a black rounded square (radius 40 on 180) with a soft glow. | App icon (task 12), loading screen, the Host's avatar |
| `mark-glyph.svg` | The eye alone, in `currentColor`. | Favicon, small UI, monochrome use |
| `wordmark-dark.svg` | "ARENA ISLAND" outlined from Rubik Dirt: on-glass white, with ISLAND in lime. | On dark grounds |
| `wordmark-light.svg` | The same in glass black, with ISLAND in `#56700a`. | On light grounds |

`art/brand/make_svgs.py` writes all four, using fontTools. The wordmark leaves out the smallest dirt holes (`MIN_SPECK`), so it stays a solid shape at small sizes. The mark was checked at 180 px and 32 px on light and dark grounds, both as drawn in the page and as the file `mark.svg` itself; the glow does not blur the ring at 32 px.

## Interface rules

- **Shape:**
  - Panels: rounded glass with 16 px corners.
  - Bubbles and the end card: 22 to 26 px.
  - Buttons and the island choice: pills.
  - Icon tiles: 14 px.
  - No sharp rectangles and no cut corners.
- **Glass:** `--glass`, with a faint lime hairline (`--hairline`) on the HUD. A panel never covers more than the HUD strip at the top and one bubble at the bottom during a match.
- **Glow:** the primary button and the active end card glow in lime (`--lime-glow`). Side elements (the bar fill, pips, edge markers, the opening banner) glow softly in their side colour. Glows appear once and settle over 400 ms. They never pulse, blink or loop.
- **Hand-made touches:** the owner asked for "more visual, less perfect". Use them sparingly; one or two per screen is enough.
  - Allowed: titles in Rubik Dirt; Caveat Brush notes in lime; a marker circle around the selected island; a paper sticker ("live from the arena", "results!") tilted 3 to 6 degrees.
  - Never on HUD numbers, side names, the timer, buttons' small text or anything that must be read in a hurry.
- **HUD:** one rounded glass strip at the top centre, laid out as HOME and pips, the clock, then pips and AWAY. A soft bar with a glowing lime centre tick sits underneath. Your own side is always on the left.
  - Plateau events: the Host speaks in a bubble at the bottom centre.
  - The menu button sits top left. [All] sits bottom left; fullscreen sits bottom right.
  - Edge markers are glass pills with a side-coloured dot and a count.
- **Targets and safe area:** every target is at least 44 px. Corner items sit 48 px from the sides and 21 px from the bottom at 844 x 390.
- **Motion:**
  - Cards and bubbles: a 200 ms fade with a short 8 px rise.
  - Stickers and scribbles arrive with their card and do not animate on their own.
  - No bouncing, no elastic motion and no comic flashes. Interface motion is CSS only and never forces canvas frames.
- **Icons:** 2 px strokes with round ends, in lime on glass tiles.

## Voice

The Host speaks: cheerful, polite, a little too pleased. It talks the same way to both sides. It never jokes about the player's loss. The irony comes from its enthusiasm, not from mockery. Short sentences, an exclamation mark at most once per screen, and no emoji.

| Key | Today | Arena Island |
|---|---|---|
| play | Play | Enter the arena |
| sizes | Large / Small / Tiny | Arena: Large / Small / Tiny |
| waiting | Waiting for the other player… | Finding you an opponent… the crowd is restless. |
| win | You win | A winner! |
| lose | You lose | Knocked out |
| draw | Draw | Nobody wins tonight |
| reason, all destroyed | Every enemy tank is destroyed. | Every rival unit is out of the arena. |
| reason, own destroyed | All your tanks are destroyed. | Your last unit is out of the arena. |
| reason, plateau (won / lost) | Time ran out with you / the enemy holding the plateau. | Time! You held the Podium. / Time! They held the Podium. |
| reason, health (won) | Time ran out with nobody holding the plateau, and your tanks had more health left. | Time! Nobody held the Podium, and your units had more fight left. |
| reason, health (lost) | Time ran out with nobody holding the plateau, and the enemy's tanks had more health left. | Time! Nobody held the Podium, and their units had more fight left. |
| reason, draw on time | Time ran out with nobody holding the plateau and equal health on both sides. | Time! Nobody held the Podium, and it is dead even. |
| reason, both destroyed at once | The last tanks of both sides were destroyed at the same moment. | Both sides went down at the same moment. What a finish. |
| reason, other | The match is over. | That's the show. |
| reason short (play overlay): eliminated / plateau / health / draw / ended | Every tank of one side was destroyed. / The plateau was held when the time ran out. / Time is up: the side with more armour left wins. / Nobody came out ahead. / The match was ended. | Knocked out. / The Podium was held at the bell. / Time! More fight left wins. / Nobody came out ahead. / The show was stopped. |
| connecting | Connecting… | Tuning in… |
| joining | Joining… | Taking your seat… |
| reconnecting | Reconnecting… | Lost the signal. Tuning back in… |
| match in progress | Match in progress | On air |
| rematch, waiting | Waiting… | Waiting for the other side… |
| island size label | Island size | Arena |
| [All] button | All (title: Select all your tanks) | All (title: Select all your units) |
| sandbox side switch | West / East (title: Side you order) | Home / Away (title: Side you order) |
| rotate screen | Rotate your device | Turn your phone sideways. The arena is wide. |
| fullscreen button title | Fullscreen | unchanged |
| debug panel | Debug panel, frame-rate line | unchanged (developer tools, not branded) |
| page title | team-tanky / Team Tanky | Arena Island |
| plateau taken | (new) | You hold the Podium! The crowd goes wild. |
| plateau lost | (new) | The Podium changes hands! |
| rematch | Rematch | Rematch! |
| loading | Loading the island… | Building the arena… |
| opening, Home | (task 08) | Home Team · west bay |
| opening, Away | (task 08) | Away Team · east massif |
| goal | Destroy the enemy or hold the plateau | Knock them out, or hold the Podium. |
| side labels | You / Enemy | HOME / AWAY (your own on the left) |
| Strays awake | (future) | Strays are awake! Mind the salvage. |
| tagline | (none) | The island is the arena. |
| loading aside | (none) | Stay tuned. |
| live sticker | (none) | live from the arena |

## What this brand bends in `art/LOOK_AND_FEEL.md`

- **"Serious, but a game; not playful":** bent. The Host's voice is a game show, the shapes are rounded and friendly, and there are scribbles and stickers.
- **"Stylised realism", in the interface:** bent. Titles use worn lettering and some notes are handwritten. HUD numbers and small text stay clean.
- **"Interface colours drawn from the island":** broken on purpose. Studio black and show lime are the arena's colours.
- **"The two factions":** replaced.
  - The fleet becomes the Home Team: humans, still the blue tanks.
  - The mountain faction becomes the Away Team: alien invaders, with their own units later.
  - The Strays are added as a third, neutral faction.
- **"The fort is from the same era as the tanks":** the Podium, the pylons, the Host and the alien units come from elsewhere.
- **Kept:** the warm sunlit island, stylised realism in the world, the low sun, no comic flashes, and a quiet HUD that frames the battle.

## Open after the owner's yes

- **Name:** confirm Arena Island, or one of the other candidates.
- **Fonts:** remove the families no longer used. While `art/brand/index.html` shows every round, all thirteen are in use.
- **Task 11:** add the tokens to `style.css` and restyle today's screens with them.
- **Task 12:** render `mark.svg` to the app icons.
- **Task 13:** build the start screen.
- **Game design:** the alien units, the Strays, salvage caches and the Podium object. These are not polish tasks.
