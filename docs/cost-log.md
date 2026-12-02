# Cost log

Frame cost of every quality layer, measured with `?debug` on the owner's Mac. Add a row whenever an effect or layer is added or changed.

| Layer | Level | Frame ms (Mac, 1600 x 900) | Scene | Date |
|---|---|---|---|---|
| Ground: camera-following grid + baked-visibility shading (Task 5), shadows high | detail high (128 x 128 quads per ring, 4 rings, 107 k triangles) | 16.7 (vsync-capped, 60 fps in the panel); GPU about 5-6 ms at 3200 x 1800 | test_patch default view, empty shadow map | 2026-12-01 |
| Ground grid | detail low (27.6 k triangles) / off (7.6 k) | GPU about 5-6 ms at 3200 x 1800, the same as high: fragment-bound | test_patch default view | 2026-12-01 |
| Ground, overview | detail high | GPU about 5.4 ms at 3200 x 1800 | test_patch overview | 2026-12-01 |

Task 5 numbers are from headless Chrome on the owner's Mac (Apple M3 Pro through ANGLE Metal, not SwiftShader), driven over the DevTools protocol: the panel shows the rAF interval, which vsync caps at 16.7 ms, so the GPU column times 100 renders each followed by `gl.finish()` and a 1-pixel read-back (includes the sync overhead). Indicative only; re-measure in a real Chrome window.
| Ground grid, detail high now 0.5 m out to 128 m (Task 11 carry-forward: 2 rings, 526 k vertices, 917 k triangles) | detail high vs low (the Task 5 grid) | GPU 3.22 ms vs 2.97 ms at 3200 x 1800 with flat colours; with painted ground 6.7 ms vs 5.9 ms | kit_showcase default view | 2026-12-02 |
| Painted ground + decals (Task 11) | textures high vs low | GPU 6.72 ms vs 3.23 ms at 3200 x 1800 (+3.5 ms); 1.8-3.2 ms vs 1.73 ms at 1600 x 900 (noisy) | kit_showcase default view, 99 decals | 2026-12-02 |
| Painted ground + decals, overview | textures high vs low | GPU 5.00 ms vs 3.09 ms at 3200 x 1800; 3.55 ms vs 1.55 ms at 1600 x 900 | kit_showcase overview | 2026-12-02 |

Task 11 numbers: headless Chrome on the M3 Pro (ANGLE Metal) over the DevTools protocol, each the median of 5 x 60 renders with a 1-pixel read-back per render, three interleaved runs per configuration at 3200 x 1800 (they agreed within 0.3 ms); the 1600 x 900 runs varied more between runs. The painted ground costs about 3.5 ms at DPR 2: per pixel 4 to 8 array fetches (two channels, two offsets each, a variant where its noise blends) plus the paint, bake and 4 height taps. Memory: ground array 15 x 1024² RGBA with mips (about 84 MB), decal atlas 2048² with mips (about 22 MB).
| Painted ground + standing water in mud (Task 11 fix round 1) | textures high vs low | GPU 3.35 ms vs 1.61 ms at 1600 x 900 (two runs each, via `tools/screenshot.sh ... --time`) | kit_showcase default view | 2026-12-02 |
