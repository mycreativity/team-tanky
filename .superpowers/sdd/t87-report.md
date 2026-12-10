# #87 Impostors for far trees: report

Branch `feat/t87-far-tree-impostors`, built on main 0bfe947. It merges cleanly with the current main (43bfff4, #59), checked with `git merge-tree`. It is not merged and not pushed.

## What was built

- **Quality layer `trees`** (`src/render/quality.js`) with two levels:
  - `models`: the default on **every preset** (owner's decision after review: phones zoom out to about 350 m, where the gain is small, against 3.1 MB of download and about 16 MB of GPU memory). This is today's look, pixel-identical to main. Checked at 1600 x 900 and at 844 x 390 DPR 3 with a still sea: 0 pixels differ. The atlas is not downloaded.
  - `impostors`: only through `?q=trees:impostors`, over any preset, so it can be measured on a real low-end phone later. The phone numbers below are medium and low with this switch on.
- **Switch distance by pixels on screen** (`src/render/impostor_layout.js` `impostorDistanceFor`, the same rule as `screenDistanceFor`):
  - On a drawing buffer 1800 px tall the switch is at 500 m. There a pine has no more pixels than its 128 px atlas cell, so an impostor is never magnified. A test checks every kind's frame against this.
  - Smaller buffers switch proportionally sooner, but never before 320 m (`LOD_DISTANCE + LOD_BAND`). The near, mid and far switches at 300 m are untouched.
  - In practice: phones at 320 m, the laptop at DPR 1 at 320 m, at DPR 2 at 500 m.
- **Impostors** (`src/render/props_view.js`, section "Far-tree impostors"):
  - **Drawing:** one `InstancedBufferGeometry` of camera-facing quads per 512 m sector, holding every pine kind (one call per atlas per sector). Each impostor is a pseudo-batch, so the existing culling, `setHidden` and falls handle it like any other level of detail.
  - **Shading:** per pixel, four views (two azimuths x two elevations) are blended continuously, so no view ever snaps. The pixel gets the atlas albedo, normal (turned by the tree's rotation) and depth. The props' light (`PROP_LIGHT`) is applied unchanged, with the per-tree tint and scale.
  - **Height above the foot:** taken from the surface point that the depth gives. That height drives the bake's hill shade (`bake.png` sun-clear height), the sky term and the darker foot band.
  - **Live shadow:** looked up at that surface point, not on the quad. Haze and fog of war apply as on every prop.
- **Cross-fade:** a new role `farT` makes the far pine fade out over 20 m, with the dither complementary to the impostor fading in. It reuses the mid model's two-sided program.
- **Shadows:** the far pines stay as before in the cached sun map (as far models, or near models for sectors close to the near range). A camera-facing quad in the sun pass would cast a wrong shape. Frames that redraw the sun map show the same saving as cached frames, so this choice costs nothing.
- **Destruction hand-over** (`props_view.js` `setPartMask`, exported):
  - A pine with any part hidden never shows an impostor.
  - **Felled (`tree_fall.js`):** `setHidden` hides its impostor in the same frame that its falling near model appears. There is no gap and no doubled tree; the fall sheets below show this.
  - **Broken, some parts left (#81):** it is "pinned". It stays its far model at any distance, with only those parts, and the refill keeps it in the list.
  - Clearing for buildings (`hidden_props.js`) goes through `setHidden` too.
- **Atlas** (`assets/models/pines_impostor_color.png`, `pines_impostor_normal.png`, `pines_impostor.json`, 3.1 MB on disk, 640 x 2304 each):
  - Made by `node tools/impostor_atlas.mjs`. The tool serves the repository itself and drives headless Chrome over DevTools, as `screenshot.mjs` does. Chrome draws with SwiftShader (CPU), so the bytes do not depend on the GPU.
  - Each view: the near model, 4 x 4 samples per atlas pixel, reduced and dilated, written by a PNG writer with no packages. The pure steps are in `tools/impostor_lib.mjs`; the page is `tools/impostors/bake.*`.
  - `--check` rebuilds in memory and compares byte for byte: all three files are the same.
  - The loading bar knows the three files (`write_sizes.mjs` was rerun; `progress.only` includes them when the layer is on).
- **Tests and docs:**
  - `tests/impostor_layout.test.js`: switch distance, no magnification, atlas files against the layout, view blend, octahedral normals, the atlas steps, PNG writer. The trees layer is added to `tests/quality.test.js`.
  - `npm test`: 1495 of 1495 pass.
  - README: the `?q=` row describes `trees`.
  - The wiki page Cost-Log has a new row (marked as not merged). `docs/cost-log.md` is not changed.

## Numbers (island_01, `.superpowers/sdd/t87-measure/*.json`, tools in `.superpowers/sdd/t87-tools/`)

**Method:**
- One page, three interleaved configurations per round:
  - `models`: impostor distance Infinity, which is today.
  - `impostors`.
  - `none`: impostors on but not drawn, which is the frame without far pines.
- 11 rounds of 20 renders through `tanky.effects.render()`, one read-back at the end. The table uses the minimum; medians are in the JSON.
- The machine was busy (load 5 to 8, other agents), so only differences of about 0.1 ms or more are real.
- **Far pines** = frame minus `none`.
- A cross-check against main on its own server agrees with the in-page `models` figures (laptop high w600: 7.11 against 7.04 ms; w900: 7.35 against 7.37 ms).

| Run | View | Far pines ms: before / after | Frame ms: before / after | Calls: before / after | Triangles: before / after |
|---|---|---|---|---|---|
| laptop 1600 x 900 DPR 1, high + `trees:impostors` | 300 m | 0.07 / 0.13 (no change) | 7.54 / 7.60 | 210 / 194 | 1.61 / 1.58 M |
| | 600 m | 0.50 / 0.31 | 7.04 / 6.85 | 310 / 188 | 1.61 / 1.36 M |
| | 900 m | 1.11 / 0.33 | 7.37 / 6.59 | 619 / 387 | 2.54 / 1.85 M |
| | overview | 0.65 / 0.15 | 6.29 / 5.79 | 676 / 429 | 2.60 / 1.90 M |
| laptop, medium | 600 / 900 / overview | 0.35 / 0.24, 0.84 / 0.28, 0.57 / 0.12 | 900 m: 5.16 / 4.60 | 123 / 96 at 900 m | 1.21 / 0.53 M at 900 m |
| laptop, low | 600 / 900 / overview | 0.33 / 0.23, 0.79 / 0.26, 0.58 / 0.10 | 900 m: 4.31 / 3.78 | | |
| phone 844 x 390, medium | 350 m | 0.06 / 0.07 (no change) | 2.22 / 2.23 | 127 / 125 | 0.62 / 0.59 M |
| | 600 m | 0.22 / 0.08 | 1.95 / 1.81 | 83 / 61 | 0.50 / 0.28 M |
| | 900 m | 0.69 / 0.10 | 2.60 / 2.01 | 123 / 96 | 1.21 / 0.53 M |
| | overview | 0.61 / 0.10 | 2.46 / 1.95 | 129 / 102 | 1.25 / 0.55 M |
| phone, low | 600 / 900 / overview | 0.21 / 0.07, 0.70 / 0.10, 0.61 / 0.07 | 900 m: 2.08 / 1.48 | | |
| phone, high + `trees:impostors` | 600 / 900 / overview | 0.33 / 0.31, 0.87 / 0.38, 0.78 / 0.24 | 900 m: 4.57 / 4.08 | 613 / 384 at 900 m | |

**Notes on the numbers:**
- **Sun-map redraw frames:** the same differences (laptop high w900: 8.32 / 7.72 ms).
- **Phone emulation:** the adaptive resolution drew the emulated phone at ratio 1 on medium and low, and 1.25 on high (buffers 844 x 390 and 1055 x 487). The page never draws ratio 3. The impostor distance uses the preset's maximum ratio, so it is still 320 m.
- **Real phones (island_03, max 350 m):** at the widest phone view about 156 pine instances are impostors, against 80 far and 140 mid models (lists include their small margins). So phones do use them, but the gain on the real island at 350 m is small. The large gains are at 600 m and beyond, which only the laptop reaches.
- **GPU memory:** the atlas is about 16 MB with mipmaps.

## What the owner must judge

1. **The look.**
   - Laptop side-by-sides (`t87-shots/laptop-{300,600,900}-pair.jpg`, DPR 2, high against high + `trees:impostors`, crops in `laptop-*-crop.png`).
   - Phone side-by-sides (`t87-shots/phone-{300,600,900}-pair.jpg`, 844 x 390 DPR 3, medium before against after).
   - At phone size I see no loss.
   - Up close on the laptop, the impostors are a little softer than the far models. The round-crowned "tall" pines read **fuller and a little lighter**, because the atlas is made from the near model, while the far model has sparser clumps. This is arguably closer to the designed look, but it is a visible change at 1:1 on a 3200 x 1800 screen.
2. **On or off by default.** Decided by the owner: off on every preset; `?q=trees:impostors` stays for measurements on a low-end phone.
3. **Pop when zooming.** This needs a live check (see below).

## Acceptance criteria

- **Far-tree cost drops measurably at 600 m and wider, numbers in the cost log: done, partly on target.**
  - Measurable at every wide view; the numbers are in the wiki Cost-Log.
  - At 900 m and the overview most of the cost goes (70 to 77 % on the laptop, 84 to 89 % on phone presets).
  - At 600 m on the laptop, 38 % goes (0.50 to 0.31 ms). The impostors' own fragment cost (eight atlas fetches per pixel) is what is left.
- **Side-by-side screenshots at 300, 600, 900 m, no visible loss on a phone-size screen: shots done, owner sign-off open.**
- **No visible pop when zooming slowly through the switch: no screen recording possible headless.** In its place:
  - Dense zoom sequences through the switch: laptop DPR 2, 400 to 600 m in 5 m steps, switch at 500 m; phone, 250 to 350 m in 2.5 m steps, switch at 320 m.
  - Each as a GIF (`zoom-*_impostors.gif`) and a strip of consecutive frames at the switch (`zoom-*-strip.png`).
  - Frame-to-frame change with impostors is never above the models' own (`zoom-*.txt`: max 5.77 against 5.79, and 5.37 against 5.37).
  - Inside the 20 m band the screen-door dither is visible at 1:1 on DPR 2, the same as the existing 300 m near-to-far band.
  - **The owner must check it live.**
- **Trees falling or breaking at the switch distance show no gap or doubled tree: done.**
  - `fall-laptop.png` (switch 500 m; pines at 517, 559 and 547 m) and `fall-phone.png` (switch 320 m; pines at 326, 364 and 351 m) show standing, five moments of the fall and rest. The phone sheet uses larger crops (16 % of the screen height, scaled up) so the 364 m pine is readable.
  - The third pine in each sheet is broken with `setPartMask` down to its trunk parts: the trunk stays drawn as the far model.
  - Note: in the phone sheet the middle crop (363 m) is so small and blurred that the tree is hard to see.
- **The atlas script rebuilds identical files: done** (`node tools/impostor_atlas.mjs --check`: all three "same").
- **`npm test` passes: done** (1495 of 1495).

## Not done, or for later

- **A screen recording:** not possible headless (see above).
- **Cheaper impostors:**
  - A cheaper impostor shader would take more of the 600 m cost, for example one view per pixel picked by a stable dither instead of blending four.
  - A half-size atlas would help on low (about 4 MB instead of 16 MB).
  - Neither is built.
- **Determinism:** "rebuilds identically" holds for the same Chrome version, because SwiftShader is part of Chrome.
- **Bushes:** they keep their far models. The issue asks for trees.
