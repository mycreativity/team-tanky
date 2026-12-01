# Cost log

Frame cost of every quality layer, measured with `?debug` on the owner's Mac. Add a row whenever an effect or layer is added or changed.

| Layer | Level | Frame ms (Mac, 1600 x 900) | Scene | Date |
|---|---|---|---|---|
| Ground: camera-following grid + baked-visibility shading (Task 5), shadows high | detail high (128 x 128 quads per ring, 4 rings, 107 k triangles) | 16.7 (vsync-capped, 60 fps in the panel); GPU about 5-6 ms at 3200 x 1800 | test_patch default view, empty shadow map | 2026-12-01 |
| Ground grid | detail low (27.6 k triangles) / off (7.6 k) | GPU about 5-6 ms at 3200 x 1800, the same as high: fragment-bound | test_patch default view | 2026-12-01 |
| Ground, overview | detail high | GPU about 5.4 ms at 3200 x 1800 | test_patch overview | 2026-12-01 |

Task 5 numbers are from headless Chrome on the owner's Mac (Apple M3 Pro through ANGLE Metal, not SwiftShader), driven over the DevTools protocol: the panel shows the rAF interval, which vsync caps at 16.7 ms, so the GPU column times 100 renders each followed by `gl.finish()` and a 1-pixel read-back (includes the sync overhead). Indicative only; re-measure in a real Chrome window.
