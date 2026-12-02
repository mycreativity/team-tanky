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
| Kit props + contact blobs + detail (Task 8), shadows high, cached shadow map | shadows high, detail high | 3.74 ms vs 3.48 ms with props and detail hidden (+0.3 ms); 33 calls (4 without), +118 k triangles | kit_showcase default view at the tall pines (470, 105) | 2026-12-02 |
| Same, frame that redraws the sun's shadow map (4096²) | shadows high | 5.00 ms (+1.3 ms over a cached frame); happens only after a pan of a quarter window (about one screen width), a 20 % zoom or a prop change | same view | 2026-12-02 |
| Shadows | low (2048², only trees and rock piles cast) | cached 3.89 ms, redraw 3.95 ms | same view | 2026-12-02 |
| Shadows | off | 3.64 ms (no shadow lookups) | same view | 2026-12-02 |
| Detail | high / low / off (also sets the ground grid) | 3.74 / 2.94 / 2.38 ms; detail props drawn 713 / 363 / 0; detail props alone cost about 0.05 ms at high (3.79 ms with only the detail hidden; within noise) | same view | 2026-12-02 |
| Props at the massif (tors, boulders, lee grove) | shadows high, detail high | cached 3.73 ms, redraw 4.45 ms, props hidden 3.55 ms; 40 calls | kit_showcase (660, 100), default view | 2026-12-02 |
| Props zoomed out (near and far LOD, 2586 detail props in range) | shadows high, detail high | cached 5.42 ms vs 4.50 ms hidden (+0.9 ms); 101 calls | kit_showcase (480, 140), 400 m wide | 2026-12-02 |
| Props, overview (shadows off beyond a 500 m view radius, far LOD, no detail) | shadows high, detail high | 4.72 ms vs 3.96 ms hidden (+0.8 ms); 133 calls | kit_showcase overview | 2026-12-02 |

Task 8 numbers: headless Chrome on the M3 Pro (ANGLE Metal) at 1600 x 900, DPR 1, each the median of 5 x 40 renders with a 1-pixel read-back per render, timed in the page with `tools/screenshot.sh ... --eval` (one run per configuration, so about ±0.2 ms noise). "Redraw" forces `sun.shadow.needsUpdate` on every render. Memory: the 4096² shadow map is an RGBA8 target plus depth (about 128 MB at high, 32 MB at low); the movers' map (1024²) exists only while something moves. Draw calls: one per kind, part and LOD per 128 m sector, so the overview's 133 calls grow with the island (phase 2: merge kinds per sector or use larger sectors for small props).
| Task 8 re-measure after the part-mask fix (every crown part drawn; the submitted triangles are unchanged) | shadows high, detail high | default view: cached +0.27 ms over props hidden, redraw +0.85 ms over cached; massif +0.3 / +1.1 ms; 400 m wide +0.7 ms; overview +0.9 ms. Absolute times were about 1.5 ms higher in this run for every configuration, props hidden included (the machine was busy), so only the differences are comparable | same views | 2026-12-02 |
| Path texture along the path (path-direction map, two fixed turns blended where the path channel is one of the two strongest) | textures high | GPU 8.72 / 8.78 ms with the map vs 10.40 / 10.43 ms with the same level and no map (interleaved runs at 3200 x 1800): no measurable cost; the map was even faster in this setup (texture-cache effects of the turned fetches, not understood) | kit_showcase (240, 158), 60 m wide, a path junction filling the frame | 2026-12-02 |
