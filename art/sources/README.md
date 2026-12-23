# Source assets

Third-party assets that tools read to build game files. The files themselves are not in git:
`tools/blender/kit/fetch_scans.py` downloads them into `art/sources/polyhaven/` (git-ignored)
and checks the sha256 of every file against the hash recorded in the script.

## Poly Haven photo scans (rocks and cliff pieces)

All Poly Haven assets are **CC0** (public domain, no attribution required):
https://polyhaven.com/license. Authors are listed as a courtesy.

`tools/blender/kit/rocks.py` reads only the vertex positions, triangle indices and texture
coordinates of each scan's 1k glTF (with its full-resolution mesh `.bin`) and the albedo and
AO textures, decimates the mesh into a faceted low-poly boulder and bakes a low-passed
luminance/AO into vertex colours graded to the board's palette. No scan geometry at full
resolution, UVs, materials or textures reach the exported GLBs.

| Asset | URL | Licence | Authors | Used for |
|---|---|---|---|---|
| Namaqualand Boulder 03 | https://polyhaven.com/a/namaqualand_boulder_03 | CC0 | Jenelle van Heerden, Dario Barresi | pile, coast and dome boulders |
| Namaqualand Boulder 04 | https://polyhaven.com/a/namaqualand_boulder_04 | CC0 | Jenelle van Heerden | the large boulders, the overgrown dome |
| Namaqualand Boulder 06 | https://polyhaven.com/a/namaqualand_boulder_06 | CC0 | Greg Zaal, Jenelle van Heerden | the tall middle boulder of rock_tor_a, boulder_b |
| Namaqualand Boulders 01 | https://polyhaven.com/a/namaqualand_boulders_01 | CC0 | Greg Zaal, Jenelle van Heerden | stone_a, stone_b, foot stones |
| Rock 07 | https://polyhaven.com/a/rock_07 | CC0 | Jenelle van Heerden | stone_c, foot stones |
| Rock Moss Set 01 | https://polyhaven.com/a/rock_moss_set_01 | CC0 | Kless Gyzen | pile and coast boulders, boulder_a |
| Rock Moss Set 02 | https://polyhaven.com/a/rock_moss_set_02 | CC0 | Kless Gyzen | pile and coast boulders, foot stones |
| Namaqualand Cliff 01 | https://polyhaven.com/a/namaqualand_cliff_01 | CC0 | Jenelle van Heerden, Rico Cilliers | the wall masses of cliff_a and cliff_c |

Files per asset (exact URLs and hashes in `fetch_scans.py`): the 1k `.gltf`, the mesh `.bin`,
`*_diff_1k.jpg` (albedo) and, where the asset has one, `*_arm_1k.jpg` (AO in red). Downloaded
2 December 2026 from `https://dl.polyhaven.org/file/ph-assets/Models/`.

## Faction tanks (nothing downloaded)

The four tank models (`assets/models/tank_{fleet,mountain}_{light,heavy}.glb` and their `_far`
models) are scripted from scratch by `tools/blender/kit/tanks.py`, in the style of the boards
`art/boards/r4-B-tanks-vloot.jpeg` and `art/boards/r6-A-tanks-berg-eigen-vormen.jpeg`. No
third-party geometry, texture or scan goes into them.

## Sounds (`assets/audio/`)

Every sound file in `assets/audio/` is built by `tools/audio/sounds.mjs` from the recipes in
`tools/audio/sounds.json`, which cut, layer and process the freesound.org sounds below. All are
**CC0 1.0** (public domain, no attribution required; each sound page shows the CC0 licence, checked
4 December 2026; the unit, building and HQ blasts of #355 on 22 December 2026). Authors are listed as a courtesy. The files used are freesound's high-quality
previews (128 kbps MP3, `url` and `sha256` per source in `sounds.json`), because the original
uploads need a login; the script downloads them into `art/sources/freesound/` (git-ignored) and
checks each hash. Several of qubodup's sounds are extracted from US Government (US Army) videos,
public domain, as his pages explain.

The files are named `<sound>_<letter><n>.m4a`: candidate `shot_light/b` is `shot_light_b1.m4a`
to `shot_light_b3.m4a`, and `assets/audio/candidates.json` lists every file of every candidate.
Only the candidates the owner keeps after the sound board (`?sounds`) stay; the "Used in" column
names the candidate (`sound/letter`, `assets/audio/candidates.json`). When candidates are removed,
remove the sources nobody uses any more, here and in `sounds.json`.

Task 04 (ambience and engines): the owner's picks (sea/b, wind/b, bed/b, the engines/b) remain: loops of 20 to 26 s cut from long recordings and crossfaded into seamless loops (`loop` in `sounds.json`), the engines pitch-shifted per tank kind from the same recordings.

The interface cues (`cue_*`, task 05) are synthesised by `tools/audio/synth.mjs` from sine tones and seeded noise: no third-party material, nothing to credit. The same holds for the Gecko's beam sounds (`beam_*`, #349). The Condor's (#375): `bomber_howl` and `bomber_rail` are synthesised whole, `bomber_prop` and `bomber_launch` in part; the rest of them and `bomb_blast` are cut from sources that were here already.

| Sound | Page | Licence | Author | Used in |
|---|---|---|---|---|
| M406 HE shell explosion on gravel | https://freesound.org/s/151076/ | CC0 1.0 | vabadus | miss_land/a |
| Cannon Shot | https://freesound.org/s/187767/ | CC0 1.0 | qubodup | shot_heavy/b, shot_howitzer/a, shot_breaker/a |
| Metal Boom | https://freesound.org/s/209772/ | CC0 1.0 | Johnnyfarmer | hit_armour/a, bomber_loaded/a |
| Bang/Explosion Metallic | https://freesound.org/s/244394/ | CC0 1.0 | Werra | hit_wreck/b |
| ANI Big Pipe Hit | https://freesound.org/s/244983/ | CC0 1.0 | ani_music | hit_armour/a |
| Dynamite explosion in the mountain | https://freesound.org/s/251401/ | CC0 1.0 | felix.blume | destroyed/a, shot_howitzer/a, bomb_blast/a |
| Anvil Hit 2 | https://freesound.org/s/270588/ | CC0 1.0 | michorvath | hit_armour/a |
| Big Water Splash | https://freesound.org/s/442773/ | CC0 1.0 | qubodup | miss_water/a |
| BODY FALL - V HVY - DIRT | https://freesound.org/s/504626/ | CC0 1.0 | leonelmail | miss_land/a, shot_breaker/a |
| Water Explosion | https://freesound.org/s/519008/ | CC0 1.0 | Sheyvan | miss_water/a |
| Metal Impact | https://freesound.org/s/530486/ | CC0 1.0 | Rickplayer | hit_armour/a |
| Explosion_Debris_Short_Stereo.wav | https://freesound.org/s/560510/ | CC0 1.0 | Nox_Sound | hit_armour/a |
| S20-48 A squad firing 37mm anti tank guns.wav | https://freesound.org/s/675587/ | CC0 1.0 | craigsmith | shot_light/b, shot_rocket/a, bomber_launch/a |
| Big falling debris (crash) | https://freesound.org/s/703247/ | CC0 1.0 | xkeril | miss_land/a, shot_breaker/a, destroyed/a, destroyed_building/a, hq_blast/a |
| Gentle Ocean Waves Loop | https://freesound.org/s/852826/ | CC0 1.0 | kkenny101 | sea/b |
| WindThroughPinesApril62013.wav | https://freesound.org/s/184277/ | CC0 1.0 | kvgarlic | wind/b |
| Strong Wind Through Spruce With Birds | https://freesound.org/s/679753/ | CC0 1.0 | Sotiris_Laskaris | bed/b |
| AMX-13 Engine.wav | https://freesound.org/s/702456/ | CC0 1.0 | AdamHarvester | engine_drive_heavy/b, engine_drive_light/b, engine_idle_heavy/b, engine_idle_light/b, bomber_prop/a |
| Battle Mech walks (fast & slow sequence) | https://freesound.org/s/557594/ | CC0 1.0 | Breviceps | deploy_servo/a, bomber_loaded/a |
| Sci-Fi Mechanical Door | https://freesound.org/s/739197/ | CC0 1.0 | CheatinSloth | deploy_servo/b, bomber_launch/a |
| Tank Explosion | https://freesound.org/s/231765/ | CC0 1.0 | unfa | destroyed/a, hq_blast/a, bomb_blast/a |
| Explosive 1 v1 [DOD 130303].flac | https://freesound.org/s/182432/ | CC0 1.0 | qubodup | destroyed/a, destroyed_building/a |
| S17-28 Large explosion with debris.wav | https://freesound.org/s/674899/ | CC0 1.0 | craigsmith | destroyed_building/a |
| Building Collapse | https://freesound.org/s/845932/ | CC0 1.0 | craigsmith | destroyed_building/a, hq_blast/a |
| Bakers house collapse | https://freesound.org/s/721600/ | CC0 1.0 | DasWaff | destroyed_building/a |
| Explosion with debris - authentic. 4kg TNT | https://freesound.org/s/165808/ | CC0 1.0 | sidohzen | hq_blast/a, bomb_blast/a |
| R30-01-Large Explosions with Debris.wav | https://freesound.org/s/483292/ | CC0 1.0 | craigsmith | hq_blast/a |
| massive explosion | https://freesound.org/s/177556/ | CC0 1.0 | Hugofski | hq_blast/a |

## Typefaces for the brand directions (`art/brand/fonts/`)

Downloaded 4 December 2026 from `https://github.com/google/fonts` (folder `ofl/<family>/`), for the
mockups of polish task 10. All are under the SIL Open Font License 1.1; each family's licence text
is stored next to the files as `OFL-<family>.txt`. They are not loaded by the game yet. The owner chose round 3, so only its four families stay; the
fonts of the other rounds (Saira Stencil One, Barlow Condensed, Marcellus, Source Sans 3, Archivo,
Unbounded, Space Grotesk, Syne, IBM Plex Sans) were removed in #55 and are in the git history.

Added for round 2 of task 10 (the alien directions D, E and F). These were downloaded on 4 December 2026 from the same repository and are under the same licence:

| Family | Files | Authors | Used in direction |
|---|---|---|---|
| Nunito | `Nunito-VF.ttf` (variable weight) | The Nunito Project Authors | D: text |
| Space Mono | `SpaceMono-Bold.ttf` | The Space Mono Project Authors (Colophon) | E: clock and numbers |

Added for round 3 of task 10 (Arena Island, the chosen mix; draft in `wiki Art-Brand`). Downloaded on 4 December 2026 from the same repository and under the same licence:

| Family | Files | Authors | Used in |
|---|---|---|---|
| Rubik Dirt | `RubikDirt-Regular.ttf` | The Rubik Filtered Project Authors (NaN) | Round 3: wordmark, titles, primary button; outlined into `art/brand/wordmark-*.svg` |
| Caveat Brush | `CaveatBrush-Regular.ttf` | Google Inc. (Impallari Type) | Round 3: handwritten notes and stickers |

Round 3 also uses Nunito and Space Mono from round 2. Only these four families stay in `art/brand/fonts/`.

## Fonts in the game (polish task 11)

The game loads brand B's three families (issue #105) from `assets/fonts/`, as WOFF2 subsets of the variable fonts in `art/brand-v2/fonts/` (SIL Open Font License 1.1; no Reserved Font Name, so the subsets keep the family names). Each licence text is beside its font.

| File | From | Glyphs kept | Size | Licence text |
|---|---|---|---|---|
| `BigShouldersDisplay-VF.woff2` (weight 100 to 900) | `BigShouldersDisplay-VF.ttf` | Basic Latin, Latin-1 letters, `· × – — ‘ ’ “ ” … • ↑ ↓` | 24 KB | `OFL-bigshouldersdisplay.txt` |
| `Chivo-VF.woff2` (weight 100 to 900) | `Chivo-VF.ttf` | the same | 22 KB | `OFL-chivo.txt` |
| `ChivoMono-VF.woff2` (weight 100 to 900) | `ChivoMono-VF.ttf` | Basic Latin, `· × – — …` | 16 KB | `OFL-chivomono.txt` |

Made with fontTools 4 (`pip install fonttools brotli`), for example:

```sh
pyftsubset art/brand-v2/fonts/Chivo-VF.ttf --unicodes="U+0020-007E,U+00A0,U+00A9,U+00B7,U+00C0-00FF,U+00D7,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2022,U+2026,U+2191,U+2193" --flavor=woff2 --layout-features=kern,liga,tnum,lnum --output-file=assets/fonts/Chivo-VF.woff2
```

The mark (`assets/ui/mark.svg`) and the app icons (`assets/icons/`) are written by `python3 art/brand-v2/make_game_marks.py`; the icons in `src/ui/icons.js` by `python3 art/brand-v2/solid_icons.py` (run in `art/brand-v2`) and then `node art/brand-v2/make_game_icons.mjs`. `assets/ui/host.svg` is a copy of `art/brand/host.svg` (made by `art/brand/make_svgs.py`); `assets/ui/kit-light.jpg` and `kit-dark.jpg` are the game's own screenshots of island_03 (the `?kit` page's grounds).
