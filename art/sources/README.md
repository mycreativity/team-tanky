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

## Typefaces for the brand directions (`art/brand/fonts/`)

Downloaded 4 December 2026 from `https://github.com/google/fonts` (folder `ofl/<family>/`), for the
mockups of polish task 10. All are under the SIL Open Font License 1.1; each family's licence text
is stored next to the files as `OFL-<family>.txt`. They are not loaded by the game yet. After the
owner chose a direction, keep only the chosen families.

| Family | Files | Authors | Used in direction |
|---|---|---|---|
| Saira Stencil One | `SairaStencilOne-Regular.ttf` | The Saira Stencil Project Authors (Omnibus-Type) | A: wordmark, clock |
| Barlow Condensed | `BarlowCondensed-Medium.ttf`, `-SemiBold.ttf` | The Barlow Project Authors | A: text |
| Marcellus | `Marcellus-Regular.ttf` | Brian J. Bonislawsky (Astigmatic) | B: titles |
| Source Sans 3 | `SourceSans3-VF.ttf` (variable weight) | Adobe | B: text |
| Archivo | `Archivo-VF.ttf` (variable weight and width) | The Archivo Project Authors (Omnibus-Type) | C: everything |

Added for round 2 of task 10 (the alien directions D, E and F). These were downloaded on 4 December 2026 from the same repository and are under the same licence:

| Family | Files | Authors | Used in direction |
|---|---|---|---|
| Unbounded | `Unbounded-VF.ttf` (variable weight) | The Unbounded Project Authors | D: wordmark, titles, clock |
| Nunito | `Nunito-VF.ttf` (variable weight) | The Nunito Project Authors | D: text |
| Space Grotesk | `SpaceGrotesk-VF.ttf` (variable weight) | The Space Grotesk Project Authors (Florian Karsten) | E: wordmark, titles, text |
| Space Mono | `SpaceMono-Bold.ttf` | The Space Mono Project Authors (Colophon) | E: clock and numbers |
| Syne | `Syne-VF.ttf` (variable weight) | The Syne Project Authors (Bonjour Monde) | F: wordmark, titles |
| IBM Plex Sans | `IBMPlexSans-VF.ttf` (variable width and weight) | IBM Corp. | F: text, clock |

Added for round 3 of task 10 (Arena Island, the chosen mix; draft in `art/BRAND.md`). Downloaded on 4 December 2026 from the same repository and under the same licence:

| Family | Files | Authors | Used in |
|---|---|---|---|
| Rubik Dirt | `RubikDirt-Regular.ttf` | The Rubik Filtered Project Authors (NaN) | Round 3: wordmark, titles, primary button; outlined into `art/brand/wordmark-*.svg` |
| Caveat Brush | `CaveatBrush-Regular.ttf` | Google Inc. (Impallari Type) | Round 3: handwritten notes and stickers |

Round 3 also uses Nunito and Space Mono from round 2. All thirteen families stay while `art/brand/index.html` shows every round.
