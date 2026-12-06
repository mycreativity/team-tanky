# t29 ground perf (OnePlus 7 / Adreno 640)

## Blue ground: cause (verified, any GPU)
With `textures:low` the ground fragment program did not compile: `'gWet' : undeclared identifier`
(wearAlbedo, sandbox/wear path, uses `gWet`; it was declared only in TEXTURE_PARS, the painted path).
No terrain drawn, so the sea/clear colour showed. Fix: gWet, gRutShare, gMpp are declared next to
`uGroundColors` (FLAT_PARS, included for both paths). Not Android specific; before-low.png vs after-low.png.

## Samples per ground pixel, painted path (per pixel)
- Fixed: height x4 (normal), groundA, groundB, bake, water = 8 plain fetches; wear map/soot/decals on top when tracks exist (not counted).
- Array fetches (textureGrad, 2D array, in non-uniform branches): tileFetch = 2 per tile (offset blend).
  layerFetch = 1 tile, or 2 where the variant mix is active (vm between 0.001 and 0.999). Two channels:
  typical 4 (flat areas), 8 where variants mix; path x2 turns (up to 16), rock biplanar (up to 16).
- Costly ops: 2 dFdx/dFdy pairs, ~15 tNoise (each 4 hashes), 3 data-dependent loops over w[8] (dynamic array
  indexing), uniform arrays indexed by a runtime int (uTexScale, uBalance...), nested branches around the
  textureGrad calls, atan in pathTurns on path pixels. All highp (Adreno: full precision, no cheap mediump path here).
- Likely Adreno killers: 4-16 textureGrad array fetches under divergent branches (explicit gradients disable
  its fast path and prevent prefetch), dynamic indexing of uniform arrays, noise ALU.

## Change
New `textures:lite` level (between low and medium; same 512 layer/atlas size as medium): `#define GROUND_LITE`
makes tileFetch return a single fetch (no second offset, no blend). Array fetches halve (typical 4 -> 2, worst 16 -> 8).
The `_2` variants and the macro/height blend stay, so the repeat is still broken. high and medium are untouched.
Presets are unchanged.

## Expected effect
Fewer array samples, not a guaranteed 60 fps; unknown until measured. Look: slightly more tile repeat at
about 23 m scale and no height-biased tile seam blend. Compare after-medium.png vs after-lite.png.
The screenshots were taken on a desktop GPU (unverified on device).

## Measure on the OnePlus (port/host as deployed)
- `?q=textures:low` (should now show brown/olive ground, ~60 fps expected, was blue)
- `?q=textures:lite`
- `?q=textures:medium` (baseline, ~7 fps)
- If lite is still slow: try `?q=textures:lite,effects:off`, and `?q=textures:lite,tracks:low`.
