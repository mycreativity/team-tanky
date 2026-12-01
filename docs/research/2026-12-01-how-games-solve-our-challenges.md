# How shipped games solve our challenges

Date: 1 December 2026. Research note for the hand-built island (`docs/superpowers/specs/2026-12-01-hand-built-world-design.md`) and destruction (`docs/superpowers/specs/2026-12-01-destruction-design.md`).

## How to read this

Every claim carries a label:

- **[read]**: I opened the source (fetched page, or text extracted from the PDF slides) and the claim is in it.
- **[snippet]**: the claim comes from a search-result summary only. I did not read the page itself.
- **[memory]**: my own knowledge, not looked up in this session. Treat it as plausible but unverified.
- **[estimate]**: my own arithmetic or engineering judgement for *this* project.
- **[code]**: checked in this repository (vendored Three.js r160, `src/`).

Where I found nothing, I say so. I did **not** find technical write-ups of the terrain or foam internals of Bad North, Townscaper, Northgard, Age of Empires IV, Warcraft III Reforged, Diablo IV, Wind Waker or Rime, nor of how World of Tanks fells trees. Those games appear below only as look references, not as sources of technique.

### Facts about our build that the numbers below use [code]

- Heightfield cell `HF_CELL = 2` m (`src/world/heightfield.js`), terrain chunks of 64 m (`CHUNK_CELLS = 32`).
- Sun direction `SUN_DIR = (0.62, 0.40, -0.67)`: elevation is about **23.7°**, so shadows are about **2.3×** the height of the caster. A 15 m pine throws a shadow about 34 m long.
- One 2048² PCF shadow map (radius 3), re-centred on the view and snapped to texels (`src/render/stage.js`). `MAX_PIXEL_RATIO = 2`.
- Directional haze (warm towards the sun, cool away) already exists in `stage.js`.
- Three.js r160 has `BatchedMesh` (with `addGeometry`, `setMatrixAt`, `setVisibleAt`, `perObjectFrustumCulled`) and uses `WEBGL_multi_draw` when present. It has **no** `addInstance` (one geometry = one item), and per-light `shadow.autoUpdate` / `shadow.needsUpdate` exist.
- Working assumption for memory maths: land area about **1024 × 640 m** [estimate].
- Default view about 130 m wide. At pixel ratio 2 on a phone in landscape, the drawing buffer is about 1500–1600 px wide, so about **12 px per metre** [estimate].

---

## 1. Painted terrain at RTS distance that does not look tiled

### What shipped games do

- **Frostbite / Battlefield 3** [read, GDC 2012 slides]. Terrain shading is "procedural shader splatting": arbitrary shaders are splatted by painted masks. On top of that sits a **colormap used as an overlay**: a low-resolution, cheap (DXT1, 0.5 byte per sample) world-space colour map. DICE deliberately put detail such as occlusion into this colormap "to hide blurry heightfield/normal map". The splatted result is cached in a procedural virtual texture at **32 samples per metre**. Detail splatting adds sharpness up to **500–1000 samples/m**, but only within **50–100 m**. Splatting directly every frame cost 10–20 ms on PS3, which is why they cached it. Source: https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/gdc12-terrain-in-battlefield3.pdf
- **World of Tanks 1.0** [read, 80.lv]. Separate tile sets for near and medium range, plus one global texture for far range. Up to 8 tiles per terrain chunk, and detail plus macro plus global plus wetness layers add up to "18 materials in one pixel". Tile blending is **modified by a height map**, not a plain weight blend. Everything is pre-blended into a virtual texture. https://80.lv/articles/world-of-tanks-graphical-update-technical-overview/
- **Anno 117** (and procedurally already in Anno 1800) [read, Anno Union devblog]. Splat maps are generated together with the terrain by simulating "erosion, thermal weathering, deposition, terrain wear". Artists then hand-adjust textures and add decals, rocks and vegetation. Splat resolution was quadrupled over Anno 1800. The blog calls the old manual texturing "manual, elaborate but somewhat repetitive". https://www.anno-union.com/devblog-island-creation-in-anno-117-pax-romana
- **Height-based blending** [snippet]. Each layer stores a height in its alpha channel. The blend keeps the layer whose (height + weight) is highest, within a small depth band. Sand then sinks between cobbles instead of cross-fading. https://gamedev.net/articles/programming/graphics/advanced-terrain-texture-splatting-r3287 and https://blog.innogames.com/?p=338
- **Anti-tiling** [read, Inigo Quilez]. Three variants:
  - **Per-tile random offset**: 4 fetches.
  - **Smooth Voronoi of offset copies**: 9 fetches.
  - **"Virtual pattern" variant**: a low-frequency noise index selects between about 8 constant UV offsets of the same texture, blending two at a time. **2 fetches**. It needs explicit derivatives (`textureGrad`) to avoid mip seams.

  https://iquilezles.org/articles/texturerepetition/
- **League of Legends, Summoner's Rift update** [snippet]. Hand-painted, graphic style. Painted elements define edges and hide low-poly tech. The environment sits deliberately last in the visual hierarchy, with muted saturation and detail. The 2017 snow post says the update replaced "copy-pasted textures with hand-painted pixels". https://archive.runeterra.net/na/riot-official/5E5saupc , https://nexus.leagueoflegends.com/en-us/2017/01/melting-barriers-bringing-snow-back-to-the-rift/
- **Age of Empires IV** [snippet]. Saturation is reserved for gameplay-relevant objects, and "painterly" detail goes on buildings more than on units. No terrain-tech source found.
- **Triplanar or biplanar for cliffs** [memory]. Ben Golus, "Normal Mapping for a Triplanar Shader" (https://bgolus.medium.com/normal-mapping-for-a-triplanar-shader-10bf39dca05a). Inigo Quilez's *biplanar* mapping uses 2 fetches instead of 3 (https://iquilezles.org/articles/biplanar/).

### What fits our constraints

- Virtual texturing is too heavy for WebGL on a phone, and pointless for a single 130 m view. The parts worth copying are the cheap ones:
  1. A **world-space macro colour map** that carries the painting's large-scale hue variation. This is BF3's colormap trick.
  2. **Height-blended** detail layers, so borders get painterly, ragged shapes instead of soft cross-fades.
  3. **Two-fetch anti-tiling** on the dominant layer.
  4. **Splat maps generated by rules and simulation** in Blender after stamping. This is the Anno 117 approach, and it is what removes stamp seams (see §8).
- The camera has a fixed 50° tilt and never rotates, so cliffs facing away from the camera are never seen. **Full triplanar is wasted**. A single planar projection along the camera-facing axis (or biplanar) is enough for steep faces [estimate].
- Grass "brush strokes" have a direction on the board, and painters keep stroke direction consistent. So anti-tiling must use **offsets only, never rotation**, for the grass layers [estimate].

### Recommendation

- **Layers.** 8 ground materials (grass, dry grass, earth, path, mud, sand, wet sand, rock) in one `DataArrayTexture` / `CompressedArrayTexture`. Each layer is 1024² painted albedo with height in alpha. No per-layer normal maps: lighting comes from the heightfield normal plus the bake, which suits "painted, not photographed".
- **Paint map.** Two RGBA8 weight maps at **1 m/texel** (1024 × 640 × 2 = 2.6 MB), static and exported from Blender. In the shader, pick the **top two** weights per pixel, branchless, and sample only those two array layers. This keeps fetch count constant no matter how many materials exist.
- **Height blend** between the two picked layers:

  ```
  w_i' = max(h_i + w_i - max(h_a + w_a, h_b + w_b) + d, 0)
  ```

  with `d` about 0.1–0.2. Add a world-space noise warp of the paint lookup (we already warp by up to 4.5 m, `WARP_METRES`).
- **Anti-tiling.** Quilez technique 3 (two fetches, noise index at about 40–80 m frequency) on the dominant layer only. For the second layer, a plain fetch is enough.
- **Macro colour map.** RGB at **1 m/texel**, baked in Blender from low-frequency noise plus the stamps' "dryness" and "earth" attributes. It carries yellow-olive versus deep green, ochre patches, and darker wet rims. Multiply it over the layers with a strength of about 0.3–0.6. This is the single most effective anti-repetition tool, and it is nearly free. Size: about 2 MB, or less when compressed.
- **Steep faces.** If slope > about 0.9, sample the rock layer with a projection on the world plane facing the camera (the XY plane, given the camera's yaw). Blend by slope with the height blend above.
- **Cost** [estimate]:
  - Fetches: 2 weight + 2–3 layer + 1 macro + 1 bake + 1 wear + 2–4 for normals (see §2/§3) + shadow.
  - That is about **10–14 fetches per ground pixel** before shadows, at about 1.1 M pixels. This is fine on A640 at 30 fps. Bandwidth is the real limit, which is why the static textures should be compressed (§9).
  - Memory: about 11 MB for 8 × 1024² layers in ASTC/ETC2 with mips, against about 45 MB as RGBA8 [estimate].

### Risks

- Top-two selection can pop where three materials meet. Mitigate by keeping at most 2–3 overlapping materials in the authoring rules, or take the top three on the high tier.
- Height-blend contrast depends on the painted height channels. Each texture needs a hand-checked height map, so a generated grayscale is not enough.
- Anti-tiling with `textureGrad` costs more on old Adreno drivers than plain `texture` [memory]. Measure it.

---

## 2. Baked terrain light combined with destruction and craters

### What shipped games do

- **Battlefield 3** [read]. Frostbite 2 keeps a **destruction depth map** that "controls crater depth around static models", and a physics material map for "crater depth and width". The virtual texture tiles are composited on the GPU with low latency, which enables "dynamic updates: destruction, realtime editing". The VT layout reserves a "Smoothness/Destruction" channel. Terrain is generated as 16×16-quad patches with "projected triangle size roughly constant – support destruction everywhere". For lighting, BF3 used **Enlighten real-time radiosity** (GDC 2011 "Lighting you up in Battlefield 3") [snippet]. From memory, and uncertain: Enlighten precomputes visibility on *static* geometry and updates only the lighting at runtime, so it does not by itself make destroyed geometry relight correctly. https://www.ea.com/frostbite/news/lighting-you-up-in-battlefield-3
- **Company of Heroes 2** [read, KGC 2013 slides]. Ambient occlusion for outdoors came from the **top-down height map with GPU ray casting**, precomputed for static objects. Deformation and track maps are separate top-down textures. Daniel Barrero, https://www.slideshare.net/proyZ/daniel-barrero-coh2renderingtech
- **Unity mixed lighting** [read, URP source and docs]. Two models:
  - **Subtractive**: the sun is baked into the lightmap. For dynamic shadows the shader *estimates* the sun's Lambert contribution, subtracts it where a realtime shadow falls, clamps to a "realtime shadow colour" floor, then returns **min(baked, adjusted)**. Taking the minimum is what prevents double darkening where a baked shadow and a live shadow overlap.
  - **Shadowmask**: bakes **sun occlusion separately** (a mask per light) and keeps direct sun lighting realtime. It composites static and dynamic shadows automatically.

  https://raw.githubusercontent.com/Unity-Technologies/Graphics/master/Packages/com.unity.render-pipelines.universal/ShaderLibrary/GlobalIllumination.hlsl (function `SubtractDirectMainLightFromLightmap`), https://docs.unity3d.com/2018.3/Documentation/Manual/LightMode-Mixed-DistanceShadowmask.html , https://docs.unity3d.com/2020.2/Documentation/Manual/LightMode-Mixed-Subtractive.html
- **World of Tanks** [read]. GI through a non-uniform **spherical-harmonics probe grid**, denser where height varies. Lighting is from captured HDR sky. WoT Blitz (mobile) says "dynamic shadows" since 7.0, with no detail on the mix [read].
- **Teardown, Red Faction, Rainbow Six Siege**: I did not look these up. From memory, Teardown computes lighting on voxels at runtime and does not bake. Treat that as not sourced.

### What fits our constraints

The spec says "ground colour = painted textures × baked ground light, plus the live sun shadows of props". If "baked ground light" means **final irradiance including the sun**, three things go wrong:

1. **Craters.** A crater dug into baked light keeps the pre-crater light: no lit rim on the sun side and no shadowed inner wall. That fails D1 ("a lit side and a shadow side").
2. **Double darkening.** A live prop shadow multiplied onto ground that is already baked dark (in a hill's shadow) goes darker than any shadow should.
3. **Double sun.** If the scene's `DirectionalLight` also lights the ground, the sun is counted twice.

The Unity Shadowmask split solves all three. Bake **occlusion**, not light, and keep the sun's angle term live.

### Recommendation (contradicts the current spec wording; see Top 10, item 1)

- **Bake visibility channels**, not one lit colour. Use RGBA8 at **0.5 m/texel** (2048 × 1280 ≈ 10.5 MB; RG8 = 5.2 MB if only the first two are used). It stays uncompressed because it gets patched.
  - **R = sun visibility** (0–1): the soft terrain shadow from hills and cliffs, baked from the same `SUN_DIR`.
  - **G = sky visibility / AO**: hemisphere visibility, darker in hollows and creases.
  - **B = shadow-clear height** for props (see "Props inside hill shadows" below).
  - Warm bounce: keep it as a constant tint, or add it as a fourth channel.
- **Ground shading at runtime.** N comes from the live height texture(s), so craters change it:

  ```
  sunTerm = sunColor * saturate(dot(N, L)) * min(bakedSunVis, liveShadow)
  skyTerm = mix(coolShadowColor, skyColor, N.y*0.5+0.5) * bakedSkyVis
  colour  = albedo * (sunTerm + skyTerm)
  ```

  Taking the **minimum** of baked and live sun visibility is the Unity rule, so overlapping shadows never double. Shadows are cool because `skyTerm` is blue and `sunTerm` is warm; that is the board's "warm light / cool shadow" (L2), created by the light split rather than by painting. The terrain mesh does **not** cast into the shadow map (`castShadow = false`), because the bake carries terrain shadows. That also makes the shadow pass cheaper.
- **Craters re-bake locally on the CPU.** `heightfield.js` already ray-marches towards the sun (`RAY_STEP`, `BISECT_STEPS`).
  - After a blast, recompute sun visibility for the crater footprint plus its shadow reach. At 23.7° the reach is about 2.3 × (depth + rim). For a 10 m / 1.8 m crater that is about 5 m, so a 20 × 20 m region, or 40 × 40 texels at 0.5 m.
  - Recompute sky visibility with a cheap 8-direction horizon test over the same region. CoH2 did its outdoor AO the same way, by ray-casting the top-down height map.
  - Upload the region as a partial update (staging texture + `copyTextureToTexture`, mips off; see §3).
  - **Cost** [estimate]: 1600 texels × (about 10 march steps for sun + 8 × 6 for horizon) ≈ 100 k height samples, about 1–2 ms in JS on a OnePlus 7. That fits the 8 ms blast budget.
  - The soft penumbra from Blender's bake will not match exactly. Blur the patch edges for 2–3 texels, and use the same softening radius in both.
- **Props inside hill shadows.** Keep the spec's idea that props sample the bake, but sampling `bakedSunVis` at the vertex XZ is **not** enough: crown vertices sit at nearly the same XZ as the trunk base, so the whole tree gets the ground's value. Add a third 8-bit channel instead:
  - **B = shadow-clear height**: for each XZ, how many metres above the ground the sun ray clears the terrain. Visibility only increases with height, so one number per column is exact.
  - The existing ray-march in `heightfield.js` can compute it, at bake time and in the local crater re-bake.
  - Props and the tank use `lit = smoothstep(H - s, H + s, worldY - groundY)` per vertex (s about 0.5–1 m for softness). A 15 m pine at the edge of a hill shadow then has its trunk in shade and its crown in sun. The ground keeps its soft `sunVis`.
  - Cost: one channel, so the bake becomes RGB8 or RGBA8 (about 7.8–10.5 MB at 0.5 m), plus one vertex fetch [estimate].

### Risks

- The bake now has to be authored in Blender as "visibility": a sun-only shadow pass and an AO/sky pass baked separately. It is *not* a Combined bake. Bounce light and colour bleeding are lost unless a small bounce channel is added. The board's warmth then has to come from the colours in the shading model.
- Live N·L on a 2 m heightfield looks smoother than the Blender bake on its fine mesh. Use a 0.5 m deform/height texture for normals (§3) and let the macro map carry fine occlusion (BF3 trick).
- Blender bake and runtime sun must use exactly the same direction. Export `SUN_DIR` from one place.

---

## 3. Persistent tracks, craters and scorch with no limit and constant cost

### What shipped games do

- **Company of Heroes 2** [read]. Moving objects are rendered into a **Track Map** from a top-down camera with an additive shader. It is visual only: bump on D3D10, tessellation on D3D11. A "muck map" uses track depth to reveal mud. Listed downsides: it "requires a high texel density per terrain area", it persists across frames, and it needs a high frame rate for smooth vehicle tracks. CoH2 infantry footprints are persistent for the whole match [snippet, SemiAccurate/press].
- **Spintires / MudRunner** [read, Game Developer article by the lead developer]:
  - Maps up to 1 × 1 km, split into **16 × 16 m blocks**.
  - Each block has a 25 × 25 RGBA8 base texture (packed height, grass/dirt mix, tint, mud-replaced flag). Only the alpha is updated dynamically.
  - A **128 × 128 RGBA8 mud texture is allocated only for blocks that have mud**: 0.125 m/texel, holding mud height, offset and track blend.
  - The CPU draws wheel primitives into the mud texture.
  - Wheel tracks are trapezoid strips rendered into their own Z-buffer, newer tracks pushed towards the camera, then drawn with parallax.

  https://www.gamedeveloper.com/programming/mud-and-water-of-spintires-mudrunner
- **World of Tanks 1.0** [read]. Decals are baked into the terrain virtual texture, "which allows almost unlimited number of decals". Decals can carry height that "replaces terrain's height or adds to it".
- **Battlefield 3** [read]. Destruction depth is packed to **4 bits** and RLE-compressed. Crater updates raise the update priority of that terrain node.
- **Far Cry 4** [snippet, GDC 2015 abstract]. Adaptive virtual texture at about 10 texels/cm across a 10 km world, rendering "a massive amount of decals" baked into the VT. https://gdcvault.com/play/1021761/Adaptive-Virtual-Texture-Rendering-in

The common pattern: **write damage into a persistent texture, then draw the ground once.** Cost is then independent of the number of events. Decal meshes grow without bound, so nobody keeps them as geometry when "unlimited" is a requirement.

### What fits our constraints

- **The heightfield is far too coarse for craters.** `HF_CELL = 2` m puts a 5 m crater across 2.5 cells, so a bowl with a raised rim cannot be represented. Navigation can stay at 2 m; the *picture* needs about 0.5 m.
- **WebGL context loss.** iOS Safari and Android Chrome can drop the GL context when the page is backgrounded or memory is tight [memory]. Anything that exists only in a GPU render target is then gone, which breaks "nothing fades". So the authoritative copy must live on the CPU, or be replayable.
- **Determinism and tests.** The rules must rebuild the picture from state. A CPU-side map is deterministic and testable headless. A GPU render target is neither.

### Recommendation

- **CPU-authoritative damage maps, uploaded as dirty rectangles.** Stamp brushes into typed arrays in JS, then upload only the changed rectangle once per frame. No render targets, no ping-pong, and nothing is lost on context loss: re-upload the arrays.
  - **How to upload partially in r160 [code]:** do **not** set `needsUpdate = true` on the big `DataTexture`, because that re-uploads the *whole* texture. Instead:
    1. copy the dirty rectangle into a small staging `DataTexture` (or a few fixed-size staging textures, for example 64² and 128²);
    2. call `renderer.copyTextureToTexture(position, staging, bigTexture)`. In r160 this is a `texSubImage2D` of only the staging size.
    3. Set `bigTexture.generateMipmaps = false` (with `minFilter = LinearFilter`) on the wear, deform and bake textures, because r160's `copyTextureToTexture` calls `generateMipmap` on the *whole* destination texture when level 0 is copied and `generateMipmaps` is true. That would turn every patch into a 42 MB mip rebuild.

    The default view magnifies these maps (about 3 px per texel), so no mips are needed there. If zoom-out aliasing shows, build mip patches on the CPU and copy them with the `level` argument.
  - The big `DataTexture`'s own `image.data` *is* the CPU mirror. No second copy is needed, so the memory figures below count GPU + one CPU copy.
  - **Deform map** (crater height offset): R8 at **0.5 m/texel**, encoding 0…−3 m plus a small rim range (about 1.4 cm steps), so 2048 × 1280 = **2.6 MB**. Or R16F at 5.2 MB for headroom. Craters stack by addition with a clamp at −3 m, as the destruction spec requires.
  - **Wear map**: RGBA8 at **0.25 m/texel** (4096 × 2560 ≈ **42 MB GPU + 42 MB CPU**), or RG8 (21 + 21 MB) if memory is tight. Channels:
    - R = churned/bare earth + rut strength. The fragment shader takes a bump from its gradient, so ruts read under the low sun.
    - G = scorch.
    - B = ejecta/speckle density.
    - A = wetness (puddles in ruts and craters on mud).
  - A 0.25 m texel is about 3 px in the default view. Track edges stay soft. Crispness comes from **height-blending the wear against a tiling "churned mud" layer** that has high-frequency detail, so the map only needs to say *where*. That suits the painted look.
- **Brushes.** Tank tracks: two oriented capsules, about 0.6 m wide, stamped every 0.25 m of travel; with MAX blend, overlapping ruts saturate instead of exploding. Crater: a radial profile with noise, written as bowl + rim into the deform map, scorch gradient into G, ejecta speckle into B, and the R channel wiped inside the bowl (the spec says tracks in a crater are erased).
  - **Cost** [estimate]: a large crater touches 40² deform + 80² wear texels: well under 1 ms. Upload is a few tens of KB.
- **Sparse option, if 42 MB is too much on the OnePlus 7.** Use MudRunner-style blocks: 32 m blocks of 128² wear texels, allocated on first damage in a 2048² atlas (256 blocks ≈ 0.26 km²), growing to 4096 × 2048 when full. An indirection texture of 32 × 20 texels says which block lives where. Cost is one extra fetch and more code. The *worst case* (whole island ruined) uses the same memory as the dense map, so this only helps the average case. Start dense; go sparse only if the memory test fails.
- **Rendering the terrain at constant cost.** Replace the per-chunk CPU meshes with a **camera-following grid**, a "geometry clipmap lite":
  - One grid whose extent is sized from the camera frustum's ground footprint: a trapezoid at 50° tilt, plus a pan margin. At the default view that is roughly 160 × 160 m. At 0.5 m spacing that means about 320 × 320 vertices (about 100 k), or a two-ring layout: 0.5 m in the centre and 1 m at the edges. The spacing is chosen from zoom (coarser when zoomed out), and the grid is snapped to its own spacing so it does not swim.
  - The vertex shader displaces it by `baseHeight(R16F, 2 m) + deform(0.5 m)`. Normals come in the fragment shader from 4 taps of the same two textures.
  - A crater is then a small partial texture upload and nothing else: no mesh rebuild, constant vertex count, cost independent of how ruined the island is.
  - WebGL2 supports vertex texture fetch, and R16F is filterable [memory].
- **Persistence and replay.** The arrays *are* the state. Save and load them with the level state. Keep the event list for multiplayer replay, but do not rely on replay to restore the picture: its cost grows without limit, so it is fine for "rebuild on load" but not for "rebuild every context loss" [estimate].

### Risks

- 42 + 42 MB for the dense wear map is the biggest single memory item in the design. Test it on the OnePlus 7 early. RG8 at 0.25 m, or RGBA8 at 0.33 m (about 24 MB), are the fallbacks.
- R8 crater depth has visible steps on very shallow slopes. Use R16F if it bands.
- The geometry-clipmap swap touches `terrain_view.js` and navigation rendering hooks. It is the right long-term structure, but it is a refactor.

---

## 4. Pines that read from above, are cheap, and break

### What shipped games do

- **Stylised foliage practice** [snippet, artist write-ups and forums]. Build crowns from **clumps** (blob meshes or card clusters) and **transfer normals from a sphere or ellipsoid** around the crown (Blender Data Transfer or Normal Edit modifier). Lighting then reads as soft volumes rather than noisy cards. Add baked vertex AO so the interior goes dark. https://forums.unrealengine.com/t/stylized-fluffy-tree-style/625736 , https://www.patreon.com/posts/stylized-tree-25192376 , https://nthompson.artstation.com/projects/8BWDQG , https://www.artstation.com/marketplace/p/npm21/blender-addon-foliage-normals
- **Alpha cost on Adreno** [snippet, Qualcomm best practices]. Avoid `discard` in fragment shaders. If you must, draw such geometry after opaque objects. Adreno renders Z-only (shadow) passes at about 2× rate. https://developer.qualcomm.com/sites/default/files/docs/adreno-gpu/snapdragon-game-toolkit/gdg/gpu/best_practices_shaders.html , https://developer.qualcomm.com/sites/default/files/docs/adreno-gpu/snapdragon-game-toolkit/gdg/gpu/gpu.html
- **Impostors** [snippet]. Octahedral impostors (Ryan Brucks, Fortnite, shaderbits.com [memory for the original]). A three.js forest demo uses mesh LOD from 15–100 units and impostors beyond. https://discourse.threejs.org/t/a-forest-of-octahedral-impostors/85735
- **Breakable trees** [snippet]:
  - CryEngine's breakable-tree setup controls fall speed with an "obstruct volume". https://www.cryengine.com/docs/static/engines/cryengine-3/categories/1114113/pages/1310904
  - Wargaming admitted in the WoT 1.0 diary that their trees "don't fall as naturally" and that physics and animation work was still ahead. https://worldoftanks.com/en/news/general-news/update-1-0-remastered-graphics-3/
  - I found no source for how Company of Heroes, Battlefield, Far Cry or Arma animate felling. The usual approach, from memory, is a pre-split trunk rotated about a hinge, sometimes handed to physics.
- **Genshin, Breath of the Wild, Sea of Thieves trees**: I found no technical source. Look references only.

### What fits our constraints

- The camera never rotates and the tilt is fixed, so **impostors with several view angles are unnecessary**. If impostors are ever needed (zoomed out), one pre-rendered view per variant is enough [estimate].
- Opaque **clump geometry beats alpha cards** for us on every count:
  - no `discard`, so early-Z stays on and the shadow pass is cheap;
  - the destruction spec already requires "a numbered clump of foliage for every part of the crown";
  - a dappled shadow (L3) comes free from the gaps between opaque clumps;
  - a ragged silhouette comes from clump displacement, not from alpha.
- **Baked sun in vertex colours breaks with random yaw.** If a tree variant is placed rotated, its baked lit side rotates with it. Bake only **direction-free terms** (AO, interior darkness, thickness) into vertex colour, and compute the sun term live per vertex: wrap-lit Lambert with sphere normals. This is a small change to "props get their own baked shading in vertex colours (as now)" [estimate].

### Recommendation

- **Clump kit.** Four to six clump meshes (noise-displaced icospheres or flattened ellipsoids, **24–60 triangles** each), plus trunk and stump meshes and a break-cap mesh. Both pine families are *assemblies* of clumps (position, scale, tint per clump) generated by the Blender script.
  - "Tall slender pine": a few large clumps high on a bare trunk.
  - "Dense conifer": many clumps from low on the trunk, tiered.

  Per-clump normals: transfer from the *whole crown's* ellipsoid, not each clump's own sphere, so the crown shades as one volume and each clump still gets a lit top and a dark underside (T1).
- **Rendering by instancing clumps, not trees.** One `InstancedMesh` per clump shape per **128 m sector** [estimate], with per-instance matrix + colour (tint, scorch).
  - Stripping a clump means swap it with the last instance and decrement `count`, or set its scale to 0.
  - A falling tree updates the matrices of its own clumps each frame during the fall only, then settles.
  - Draw calls ≈ clump shapes × visible sectors (about 5 × 5 = 25). The shadow pass is cached (§9). That number is **independent of how many trees are damaged**.
- **Budget** [estimate]. About 20 clumps × 40 triangles + 60 for the trunk ≈ 900 triangles per tree. 300 visible trees ≈ 270 k triangles, plus about the same in the shadow pass. Acceptable on A640 if the rest of the scene stays modest (see §9).
- **Felling animation.** The rules decide the fall direction and resting pose. The picture rotates the upper part about the break hinge with a falling-rod approximation:

  ```
  θ'' = (3g / 2L) · sin θ   (uniform rod pivoting at its base)
  ```

  Start from a push angle, clamp at the resting angle given by the ground, add one small 3–5° rebound with damping, then freeze the instances [memory, standard rigid-body result]. For L = 12 m (ω² = 3g/2L ≈ 1.23 s⁻²) the fall from rest takes roughly 3 s from a 3° push and roughly 2 s from 10° [estimate, small-angle integration]. Real felling is slow at first, so a snapped tree should start with an initial angular velocity from the blast, and a pushed tree starts from the tilt the tank has already given it. The design's 0.5–1.5 s is the *push* phase, before the free fall. Debris clumps fly on ballistic arcs computed when the event happens, as the spec requires.
- **LOD.** At the default view all trees are close enough for full clumps. When zoomed out past about 300 m view width, switch sectors to a merged "far" clump set: about 6 big clumps per tree from the same instancing path [estimate]. Skip impostors until profiling shows they are needed.

### Risks

- Instances per sector must be rebuilt (compacted) when many clumps are removed. Use swap-remove so this is O(1) per clump.
- The InstancedMesh bounding sphere must be recomputed when a tree falls outside it (r160 `InstancedMesh.computeBoundingSphere`) [code: present in r160].
- Opaque clumps can look "blobby" (the spec's failure mode "blobs for rocks/cones for trees"). The fix is silhouette work in the kit: more, smaller clumps at the edge, a few spiky tip clumps. Alpha is not the fix.

---

## 5. Rounded granite piles with grass on top, reusable without repetition

### What shipped games do

- **World-aligned (top-down) blending** [snippet]:
  - Unreal's *World Aligned Blend*: a mask from `dot(normalWS, up)` with sharpness and bias. Users fixed stretching by feeding the **vertex normal** instead of the pixel normal.
  - Unreal's own **stylised landscape showcase** uses World Aligned Blend with **a tighter second pass to draw a darker outline between rock and grass**: a painterly edge.

  https://forums.unrealengine.com/t/up-vector-based-snow-moss-material-how-to/308798 , https://docs.unrealengine.com/4.26/ko/Resources/Showcases/Stylized/Landscape , https://cremuss.artstation.com/projects/ea12aJ
- **WoT** [read]. "Object-to-terrain blending" gives seamless transitions between modelled rocks and ground textures.
- **CryEngine "layered moss"** [snippet]: the same world-up idea. https://www.cryengine.com/docs/static/engines/cryengine-3/categories/1114113/pages/15749298

### What fits our constraints

- A **world-space** top mask works for any rotation and scale, so one boulder mesh can be reused rotated in all axes and still gets grass on whatever ends up on top. This is the key to reuse.
- The destruction spec already wants formations "built from numbered boulders" with a rubble version. So formations should be **assemblies of a small boulder kit**, instanced. That is the same pattern as tree clumps.

### Recommendation

- **Boulder kit.** 6–10 rounded, softly faceted boulder meshes: low poly, flat-ish facets plus a smoothed normal blend, **150–400 triangles** each. Add 4–6 small stones for rubble and K4. The Blender script stacks them into formations with physics-free settling (simple rules or a quick Blender rigid-body bake at authoring time). Each formation gets random non-uniform scale (0.8–1.3 per axis), random full rotation, and partial burial of 10–30 % into the terrain.
- **Shading.**
  - Bake only **AO and cavity** into vertex colour (direction-free, so rotation-safe). Deep cracks between boulders come from per-formation AO baked at authoring.
  - Do the sun live: wrap Lambert with a **warm-lit / blue-grey shadow ramp** (K2).
  - **Top grass:**

    ```
    m = smoothstep(a, b, normalWS.y + noise(worldPos * 0.3) * 0.25)
    ```

    using the *vertex* normal. A second, tighter threshold gives a darker rim line. The grass colour comes from the ground's grass layer and macro map sampled at the same world XZ, so the rock top matches the lawn around it (K3).
  - **Ground contact:** sample the base height texture in the vertex shader, and fade to earth colour plus darker AO where `worldY - terrainY < 0.4 m`. This hides the intersection line. Same idea as WoT object-to-terrain blending.
- **Instancing.** One `InstancedMesh` per boulder shape per sector, as for clumps. Cracking or collapse means moving or removing instances and adding rubble instances. Draw calls stay constant.
- **Anti-repetition.** Never place a formation as a whole prefab. The script composes each one from boulders with seeded randomness. World-space grass, world-space macro tint and burial depth add variation for free.

### Risks

- Live-lit faceted rocks can look plastic without the painted micro-variation. Add a tiling painted "granite" detail texture in world-space triplanar on rocks only. Rocks are small on screen, so 1–2 fetches are affordable.
- Top grass on rubble pieces that end up upside down after a collapse will show bare undersides. That is correct, but check that it reads well.

---

## 6. Foam lines along an arbitrary shoreline and shallow-water colour

### What shipped games do

- **Sea of Thieves** [read, SIGGRAPH 2018 talk paper]. Water colour blends deep and sub-surface colour by view angle, sun direction and a wave-peak mask. Foam forms at wave peaks, and around intersecting objects "within a camera-centred window using depth buffer comparisons", then is "progressively blurred with feedback". The mask is combined with artist-authored textures for the stylised look. https://history.siggraph.org/wp-content/uploads/2022/09/2018-Talks-Ang_The-Technical-Art-of-Sea-of-Thieves.pdf
- **Assassin's Creed III** [snippet, forum claim]: a **512 × 512 shoreline mask texture**. https://forums.unrealengine.com/t/shore-detection-for-water-surfaces/64505/29
- **Distance-field foam** [snippet, UE forums]. Distance to the nearest surface drives foam bands and flow. Real-time distance-field queries were called too slow by some developers; a *baked* distance field avoids that.
- **Stylised water write-ups** [snippet]. Foam lines are white lines around shores and rocks, wider where the slope is shallow (Nimue on 80.lv). Depth-difference foam is the common cheap trick in engines with a depth texture. https://80.lv/articles/how-to-build-stylized-water-shader-design-implementation-for-nimue
- **Townscaper, Bad North, Wind Waker, Rime, Overwatch**: no technical source found. Look references only.

### What fits our constraints

- A depth-buffer comparison needs a depth pre-pass or depth texture, an extra full-screen cost. Feedback blur is a render target per frame. Neither is mobile-cheap for us.
- Our shoreline is **static apart from craters**, and craters below sea level fill with water. The exporter knows the waterline exactly, so a **baked signed distance field** is the obvious fit: one texture sample.

### Recommendation

- **Export a shore SDF from Blender.** Signed distance to the waterline (positive at sea), clamped to 0…48 m, R8 at **0.5–1 m/texel** over the coastal band. A whole-island texture is fine: 1024 × 640 at 1 m ≈ 0.65 MB.
- **Foam bands in the sea shader:**

  ```
  d     = sdf(xz)                       // metres from the waterline
  phase = d / spacing + time * speed    // bands travel towards shore
  band  = smoothstep(0.0, w, fract(phase)) * (1.0 - smoothstep(w, 2.0*w, fract(phase)))
  foam  = band * smoothstep(maxD, 0.0, d) * step(noise(xz*0.15 + time*0.02), breakup)
  foam  = max(foam, smoothstep(1.5, 0.0, d))   // a solid wash line right at the waterline
  ```

  Start values: spacing 4–6 m, speed −0.3 to −0.6 bands/s (towards shore), w about 0.12, maxD 20–25 m, breakup 0.55–0.7 to get the board's "broken" lines (S2). Make the time phase differ along the coast (`+ noise(xz*0.02)`) so the bands do not move in lockstep.
- **Shallow colour.** `depth = seaLevel - terrainHeight(xz)`, already sampled from our height texture. Mix seabed albedo → shallow green → deep blue over 0–1.6 m and 1.6–8 m. Fade the seabed's visibility with depth (S3). It costs one fetch.
- **Wet sand.** Darken the sand where `0 < -d < 1.5 m`. Add a thin wash that slides up and down with `sin(time)` (S1).
- **Rocks in the water (K5).** Do *not* bake them into the SDF, or a destroyed rock leaves its foam ring behind. Give coastal rocks a **foam rim in their own shader** (white band where `|worldY - seaLevel| < 0.15 m`, broken by noise), plus an optional small instanced foam-ring quad that belongs to the prop and dies with it.
- **Crater lakes.** If the sea plane extends under the whole island, any crater below sea level shows water automatically, because the terrain no longer occludes the plane. No foam is needed there.
- **Sparkle (S5).** A high-exponent specular from the sun on a scrolling two-octave normal, thresholded into a few bright dots, stronger towards the sun.
- **Cost** [estimate]: about 4–6 fetches per sea pixel, with no extra pass.

### Risks

- An SDF bake follows the *terrain* waterline. Where a crater cuts the coast, the bands will not follow the new shape. Accept this (craters on the beach are rare and small), or re-run a local distance transform on the CPU for the patch, as in §2.
- The 8-bit `HEIGHT_TEX` range (−3…1 m) is too narrow for depth colour beyond 3 m. Widen it or add a second channel.

---

## 7. Tilt-shift and haze towards the sun without a full-screen pass

### What shipped games do

- Tilt-shift is normally a **post effect**: a Gaussian blur weighted by screen Y. Three.js and PlayCanvas ship it as two passes [snippet]. A depth-based variant reads a mip of the screen colour [snippet]. https://threejs.org/docs/pages/module-VerticalTiltShiftShader.html , https://godotshaders.com/shader/depth-based-tilt-shift/
- **Haze**: Unreal's Exponential Height Fog has a **two-hemisphere colour plus "directional inscattering"** towards the sun [snippet]. That is the same model our `stage.js` haze uses. https://dev.epicgames.com/documentation/unreal-engine/exponential-height-fog-in-unreal-engine

### What fits our constraints

There is no full-screen pass, so true blur of silhouettes is impossible. What we can do:

1. **Texture blur per material.** Sample the ground and sea textures with an LOD bias that grows towards the top and bottom of the screen: `texture(map, uv, bias)` with `bias = k * smoothstep(0.7, 1.0, abs(ndcY))`, k about 2–3. This softens painted detail, which carries most of the "blur" impression in the board's crops. Silhouettes stay sharp. One reported caveat: bias "can be expensive on GPU" on some devices [snippet, Defold forum]. Measure it. A bias has no effect on `textureGrad` lookups, such as the anti-tiling path in §1. There, multiply the gradients by `exp2(bias)` instead.
2. **Contrast and detail fade.** In the same bands, lerp props and ground towards the local haze colour by 10–25 % and reduce the specular and detail maps. The eye reads lower contrast as depth [estimate].
3. **Vignette (L6) in CSS.** A `radial-gradient` overlay `div` above the canvas is free in WebGL terms (the compositor blends it) [estimate]. It must have `pointer-events: none`, or it swallows the touch gestures. The same trick works for a subtle warm sun-glow gradient in the upper-right corner (L4).
4. **Optional, needs owner sign-off: strip blur.** Blur only the top and bottom 12 % of the screen at quarter resolution. That is about 24 % of the screen at 1/16 the pixels, a small fraction of a full pass, but it **is** a post pass. Flag it as a decision, not a default.
5. CSS `backdrop-filter: blur()` over the canvas strips works in browsers, but the compositor's cost on mobile is unknown to me and probably similar to a pass. Do not use it without profiling.

### Recommendation

- Keep the existing directional haze, and add a **screen-space corner term** so the upper-right always gets the warm veil the board shows, even at short distances: `haze += cornerStrength * smoothstep(0.4, 1.0, dot(ndc.xy, normalize(vec2(1,1))))`.
- Implement 1 + 2 + 3 (cost close to zero). Ask the owner about 4.

### Risks

- An LOD bias alone gives a "smeared texture" look if overdone. Keep k ≤ 2 at the edge, and use it together with the contrast fade.

---

## 8. Reusable kit and stamp pipelines without repetition

### What shipped games do

- **Anno 117 / Anno 1800** [read]:
  1. World Machine concepts ("dozens of island concepts relatively quickly").
  2. Blockout in the Anno editor.
  3. The procedural base is the start of visual design: splat maps from simulated erosion, weathering, deposition and wear. Artists then adjust textures and add rocks, vegetation, decals, particles and water.
  4. Polish.

  Vegetation is scattered with Houdini. The old manual texturing was "somewhat repetitive", which is why they moved to procedural splat maps.
- **Battlefield 3** [read]. "Terrain decoration": automatic distribution of meshes (trees, rocks, grass) from masks, with scattering rules, heightfield clamping and orientation. Shaders may modify the masks. Also **spline and quad decals** for roads and details.
- **WoT** [read]. A road tool distributes decals between control points. "Inverse decals" replace arrays of small objects at distance.
- **Bad North** [snippet]. Islands are procedurally generated, with readability as the core art value. No pipeline details found.

### What fits our constraints

Our spec already chooses the Anno 117 pattern in spirit: hand placement plus a reusable kit. The missing piece is the **global simulation pass after stamping**. Stamps alone look like stamps however good each one is. A whole-island erosion, deposition and wear pass, followed by rule-based paint, is what welds them into one landscape.

### Recommendation (pipeline in Blender Python)

1. **Stamp layer.** Each landform stamp is a height image plus attribute images (earth, mud, rock, dryness). It has parameters for scale, rotation, *non-uniform* stretch, domain-warp amount and seed, and a blend mode (add, max, or smooth-max with a radius). Every placement must pass at least rotation + stretch + warp. No stamp is ever placed "raw".
2. **Global pass.** Run over the combined heightfield at 0.5–1 m:
   - a few iterations of thermal erosion (for banks and talus);
   - a cheap hydraulic or flow-accumulation pass, so mud collects in lows and creeks form;
   - a final smoothing at 2 m for navigation.

   Blender has no built-in erosion. A small NumPy implementation of thermal plus flow accumulation is about 100–200 lines and fast enough at 2048² [estimate].
3. **Rule-based paint.** Derive the ground-type weights from slope, curvature, flow accumulation, height above sea, distance to shore (the shore SDF from §6) and stamp attributes, then add noise. Examples: rock on slope > 45°; earth on convex steep flanks (R3); mud where flow > threshold and the ground is concave (R4); wet sand where the SDF is under 1.5 m; dry grass on convex south-facing tops.
4. **Paths as splines.** A path tool lays decals or paint between control points (the WoT approach). It writes path weight with a soft, noisy edge, and grass tufts along the edges (G3, C2).
5. **Scatter by rules.** Seeded Poisson-disk scatter with **cluster rules**: groups of 5–20 trees, taller in the middle, bushes and young trees at the edge (T5); bushes near trees and rocks (C1); stones around formations (K4). Use masks from step 3, BF3-style. Record a stable id per prop (needed by destruction).
6. **Bake (§2).** Sun visibility, sky visibility, macro colour, shore SDF.
7. **Checks.** Both the crop comparison (spec) and a *repetition check*: compute the autocorrelation of the final albedo/macro map at the default-view scale and flag peaks [estimate, cheap NumPy].

### Risks

- An erosion pass can move stamped features away from what was intended. Keep it weak (3–10 iterations) and mask it per stamp where a precise shape matters, such as base sites and routes.
- Make the global pass deterministic: a fixed iteration count and no randomness without a seed.

---

## 9. Mobile WebGL budgets and Three.js techniques

### What I found

- **Draw calls** [snippet]: no Adreno 640 number exists publicly. A PlayCanvas/Arm mobile talk mentions a team keeping **draw calls under 150**. A general WebGL guide suggests under 500 on GLES. https://community.arm.com/cfs-file/__key/telligent-evolution-components-attachments/01-2066-00-00-00-00-95-89/Performance-Optimiszation-and-Debug-Tools-for-mobile-games-with-Pl.pdf
- **Shadow pass** [snippet]. Adreno writes Z-only at about 2× rate. A Firefox bug showed a **−78 %** hit from a redundant colour attachment in a WebGL shadow pass, so the depth pass must stay depth-only. https://bugzilla.mozilla.org/show_bug.cgi?id=1247756
- **Instancing** [snippet]. A WebKit bug notes an Adreno driver regression for instanced draws on Android R that was later fixed. Measure on the real device. https://bugs.webkit.org/show_bug.cgi?id=218949
- **`WEBGL_multi_draw`** (needed for an efficient `BatchedMesh`) [snippet]: Chrome/Android since 86, Safari/iOS since 15, not in Firefox. https://web-platform-dx.github.io/web-features-explorer/features/webgl-multi-draw
- **BatchedMesh in r160** [code]: one geometry = one drawable item (no `addInstance`); per-object frustum culling and sorting are available. Fine for "many different static objects", weak for "thousands of copies of one clump".
- **Shadow caching** [code + snippet]. r160 honours `light.shadow.autoUpdate = false` plus `shadow.needsUpdate = true`, and `renderer.shadowMap.autoUpdate`. Unity HDRP ("On Demand"), CryEngine ("Cached Shadows") and Godot all re-render static shadows only on change. https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@12.1/manual/shadow-update-mode.html , https://www.cryengine.com/docs/static/engines/cryengine-3/categories/1114113/pages/21267738
- **KTX2 / Basis** [memory]. `KTX2Loader` transcodes to ASTC on Apple A-series and Adreno 6xx. ETC1S suits colour maps; UASTC suits maps with fine detail. It needs `KTX2Loader.js` plus `basis_transcoder.js/.wasm` added to `vendor/`. That works without a build step, but it is a new vendored dependency (only `GLTFLoader` and `BufferGeometryUtils` are vendored today [code]).

### Recommendation: frame budget for the OnePlus 7 at 30 fps (33 ms)

| Item | Target [estimate] | Notes |
|---|---|---|
| Render resolution | Pixel ratio **1.5** on Adreno 640 (2 on A18), plus a dynamic-resolution fallback to 1.25 when frame time > 30 ms | The game is fill-bound. Ground covers 100 % of the screen with a 10–14-fetch shader. |
| Draw calls | **≤ 120** main; shadow pass mostly 0 when cached | See the reconciliation below. Terrain is one grid; sea is one mesh. |
| Triangles | ≤ 500 k main + ≤ 350 k shadow | About 300 trees × 900 tris dominates. |
| Shadow map | 2048², depth-only, **cached** | See below. Terrain does not cast. |
| Texture memory | ≤ 120 MB total | Ground array about 11 MB (compressed); weights 2.6 MB; bake 8–10.5 MB; macro about 2 MB; deform 2.6 MB; wear 21–42 MB; props atlas about 8 MB; sea about 2 MB. |
| Blast update | < 8 ms | Stamps about 1 ms; local re-bake 1–2 ms; partial uploads via `copyTextureToTexture` with mips off; instance edits. |

**Draw-call reconciliation** [estimate]. Naive "every kit shape × every visible sector" overshoots. About 30 shapes (clumps, trunks, stumps, break caps, boulders, stones, bushes, tufts) × 4–6 visible 128 m sectors comes to 120–180 calls. Ways to get under 120:

- **Fewer meshes, more variation per instance:**
  - 4–5 clump shapes (not 8) with non-uniform scale and tint;
  - 5–6 boulder shapes;
  - one trunk mesh scaled per tree;
  - stump and break cap merged into one mesh.
- **Larger sectors for small props:** stones, tufts and ejecta specks can use **one island-wide InstancedMesh per shape**. They are cheap to over-draw against the frustum, and their count only grows slowly.
- **Per-sector meshes only for trees and rocks**, which have most of the triangles.

That gives roughly 12 shapes × 5 sectors + about 10 island-wide meshes + terrain, sea and tanks ≈ 75–90 calls. The shadow pass matters little once it is cached (below). It only costs while it re-renders, and then roughly equals the tree and rock part of the main pass.

**Shadow caching (the biggest single perf win).** The sun is fixed, the camera never rotates, and settled props are static. So:

- Set `sun.shadow.autoUpdate = false`.
- Set `sun.shadow.needsUpdate = true` only when one of these happens:
  1. the shadow window has moved (snap the window centre to **coarse steps of about 24–32 m**, not to every texel, and size the window with that margin);
  2. a destruction animation is playing;
  3. a prop instance changed.
- **Moving things (tanks, falling trees, debris) need their own path.** Two options:
  - **(a) Cheapest: projected silhouette.** Because the sun is fixed, a soft pre-rendered silhouette of the hull, rotated with the hull's heading and stretched along the sun direction, lies on the ground as a decal. Many RTS games do unit shadows this way [memory]. **This contradicts the spec**, which says the tank gets live sun shadows: with (a), the tank's shadow falls on the ground only, not on rocks, bushes or trees.
  - **(b) Keeps true tank shadows.** The static cached map plus a **small second dynamic shadow map** (for example 512–1024²), fitted tightly around the moving objects (tanks within view). Re-render it every frame, with only those objects as casters. Receivers sample both maps and take the minimum. The cost is a small per-frame depth pass (a few draw calls, a few thousand triangles) and one extra shadow lookup per receiving pixel.

  Recommendation: start with (b) because it keeps the spec intact, and fall back to (a) only if profiling forces it.
- Result: the *static* shadow pass costs **zero** draw calls in most frames. The total shadow cost is near zero only with option (a). With (b) it is the small dynamic pass [estimate].
- Optional further step: when the cache updates, resolve it once into a pre-blurred world-space shadow-mask texture. The ground then does one bilinear tap instead of PCF radius 3 (about 9–17 taps) per pixel [estimate]. Props would still use the regular map.

**Other techniques:**

- Use **`InstancedMesh` per kit piece per sector** for clumps, boulders, stones, bushes and grass tufts.
- Use `BatchedMesh` only for unique static pieces (stumps of various shapes, fallen trunks after they settle, if they get merged meshes), and test it on Safari 15+.
- Compress the static textures as KTX2 (ground layers, weights, macro, prop atlases). Keep the dynamic ones (bake patches, deform, wear) uncompressed, because compressed formats cannot be patched with arbitrary `texSubImage2D` regions.

### Risks

- Every number in the table is an estimate. The first job after the kit's first pieces exist is a **stress scene on the OnePlus 7**: 300 trees, full wear map, cached shadows on and off.
- Mobile Safari's WebGL memory ceiling is not documented. Test the 42 MB wear map on the iPhone too.

---

## Top 10 recommendations that change our design

Ranked by impact on reaching the board at 30 fps with unlimited destruction.

1. **Bake visibility, not light, and use min() for shadows.** Bake *sun visibility* and *sky visibility/AO* as separate channels. Compute N·L live from the (deformable) height. Combine shadows as `min(bakedSunVis, liveShadow)`, and keep the terrain out of the shadow map. **This contradicts the current spec wording** ("ground colour = painted ground textures × baked ground light, plus the live sun shadows"). It *keeps* approach C (ground baked, props live), but what gets baked changes. Without it, craters cannot get a lit and a shadow side (D1), and live prop shadows double-darken baked hill shadows.
2. **Shadow-map caching.** Set `shadow.autoUpdate = false`. Re-render the static map only when the coarse-snapped window moves, a prop changes, or an animation plays. Moving tanks go into a small dynamic map fitted around them (keeps the spec's live tank shadows). Consistent with approach C, but **changes the current `stage.js` design**, which re-centres per texel every frame. **Partly contradicts the spec** if the cheaper fallback is chosen: a projected silhouette for the tank means its shadow no longer falls on rocks, bushes or trees.
3. **CPU-authoritative damage maps, uploaded as dirty rectangles.** A deform map (0.5 m, R8 or R16F) and a wear map (0.25 m, RGBA8 or RG8) are stamped in JS and uploaded as small partial updates: a staging `DataTexture` plus `renderer.copyTextureToTexture`, with `generateMipmaps = false`, because r160 otherwise re-uploads or re-mips the whole texture. No GPU render targets: this survives context loss, stays deterministic and testable, and costs the same at 1 or 10 000 events.
4. **Craters re-bake locally.** After a blast, recompute sun visibility (ray-march, already in `heightfield.js`) and horizon AO for the affected region (about 20 × 20 m) on the CPU, then upload. About 1–2 ms. This keeps "baked ground light" consistent with permanent terrain change.
5. **Constant-cost terrain mesh.** A camera-following, vertex-shader-displaced grid (base height 2 m + deform 0.5 m) replaces per-chunk CPU meshes. `HF_CELL = 2` stays for navigation, because it is too coarse to show a 5 m crater. **Changes `terrain_view.js` structurally.**
6. **Instance kit pieces, not whole props.** One `InstancedMesh` per clump, boulder and stone shape per sector. Stripping, felling and collapse are matrix edits and count changes. Draw calls stay flat as the island is ruined.
7. **Opaque clump pines with crown-ellipsoid normals.** No alpha cards and no `discard`. Vertex colour holds only direction-free AO; the sun is computed live per vertex. **Slightly contradicts** "props get their own baked shading in their vertex colours (as now)": baked *sun* direction breaks under random yaw, while baked AO stays.
8. **Generated macro colour map plus height-blended top-two splat with 2-fetch anti-tiling.** BF3's colormap overlay plus IQ technique 3. Use offsets only (no rotation) on grass to keep the brush-stroke direction.
9. **Global erosion, flow and wear pass plus rule-based paint after stamping** (the Anno 117 approach), and seeded cluster scatter. This is what makes a stamp kit stop looking like stamps.
10. **Baked shore SDF for travelling foam bands; foam on rocks belongs to the rock.** One fetch, no depth pass. Rock foam dies with the rock, so destruction stays correct.

Honourable mentions: pixel ratio 1.5 with dynamic resolution on Adreno 640; vignette and warm sun-corner glow as CSS overlays; screen-Y LOD bias for a tilt-shift impression (a real blur strip needs the owner's approval because it is a partial post pass); KTX2 for static textures (a new vendored transcoder).

## Sources

Read (opened or extracted):
- DICE, *Terrain in Battlefield 3* (GDC 2012): https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/gdc12-terrain-in-battlefield3.pdf
- D. Barrero, *Company of Heroes 2 Rendering Tech* (KGC 2013): https://www.slideshare.net/proyZ/daniel-barrero-coh2renderingtech
- P. Zagrebelnyy, *Mud and water of Spintires: MudRunner*: https://www.gamedeveloper.com/programming/mud-and-water-of-spintires-mudrunner
- 80.lv, *World of Tanks graphical update technical overview*: https://80.lv/articles/world-of-tanks-graphical-update-technical-overview/
- 80.lv, *Making graphics more realistic in World of Tanks Blitz*: https://80.lv/articles/making-graphics-more-realistic-in-world-of-tanks-blitz/?amp=1
- Anno Union, *Island creation in Anno 117*: https://www.anno-union.com/devblog-island-creation-in-anno-117-pax-romana
- I. Quilez, *Texture repetition*: https://iquilezles.org/articles/texturerepetition/
- N. Ang et al., *The Technical Art of Sea of Thieves* (SIGGRAPH 2018): https://history.siggraph.org/wp-content/uploads/2022/09/2018-Talks-Ang_The-Technical-Art-of-Sea-of-Thieves.pdf
- Unity URP `GlobalIllumination.hlsl` (`SubtractDirectMainLightFromLightmap`): https://raw.githubusercontent.com/Unity-Technologies/Graphics/master/Packages/com.unity.render-pipelines.universal/ShaderLibrary/GlobalIllumination.hlsl

Snippet only (search summaries):
- Epic, *Exponential Height Fog*: https://dev.epicgames.com/documentation/unreal-engine/exponential-height-fog-in-unreal-engine
- Unity Distance Shadowmask / Subtractive docs: https://docs.unity3d.com/2018.3/Documentation/Manual/LightMode-Mixed-DistanceShadowmask.html , https://docs.unity3d.com/2020.2/Documentation/Manual/LightMode-Mixed-Subtractive.html
- Height-based splatting: https://gamedev.net/articles/programming/graphics/advanced-terrain-texture-splatting-r3287 , https://blog.innogames.com/?p=338
- DICE, *Lighting you up in Battlefield 3* (Enlighten): https://www.ea.com/frostbite/news/lighting-you-up-in-battlefield-3
- Ka Chen, *Adaptive Virtual Texture Rendering in Far Cry 4*: https://gdcvault.com/play/1021761/Adaptive-Virtual-Texture-Rendering-in
- Riot, *Defining the Rift's Visual Style*: https://archive.runeterra.net/na/riot-official/5E5saupc ; snow post: https://nexus.leagueoflegends.com/en-us/2017/01/melting-barriers-bringing-snow-back-to-the-rift/
- WoT 1.0 graphics part 3 (trees): https://worldoftanks.com/en/news/general-news/update-1-0-remastered-graphics-3/
- Shoreline foam forum threads: https://forums.unrealengine.com/t/shore-detection-for-water-surfaces/64505/29 , https://forums.unrealengine.com/t/stylised-shoreline-effect/57830?page=2 ; Nimue: https://80.lv/articles/how-to-build-stylized-water-shader-design-implementation-for-nimue
- Stylised foliage normals: https://forums.unrealengine.com/t/stylized-fluffy-tree-style/625736 , https://www.patreon.com/posts/stylized-tree-25192376 , https://nthompson.artstation.com/projects/8BWDQG
- World-aligned moss / stylised landscape: https://forums.unrealengine.com/t/up-vector-based-snow-moss-material-how-to/308798 , https://docs.unrealengine.com/4.26/ko/Resources/Showcases/Stylized/Landscape
- CryEngine breakable trees / cached shadows / layered moss: https://www.cryengine.com/docs/static/engines/cryengine-3/categories/1114113/pages/1310904 , https://www.cryengine.com/docs/static/engines/cryengine-3/categories/1114113/pages/21267738 , https://www.cryengine.com/docs/static/engines/cryengine-3/categories/1114113/pages/15749298
- Unity HDRP shadow update mode: https://docs.unity3d.com/Packages/com.unity.render-pipelines.high-definition@12.1/manual/shadow-update-mode.html
- Qualcomm Adreno best practices: https://developer.qualcomm.com/sites/default/files/docs/adreno-gpu/snapdragon-game-toolkit/gdg/gpu/best_practices_shaders.html
- Firefox shadow-pass bug: https://bugzilla.mozilla.org/show_bug.cgi?id=1247756 ; WebKit instancing bug: https://bugs.webkit.org/show_bug.cgi?id=218949
- `WEBGL_multi_draw` support: https://web-platform-dx.github.io/web-features-explorer/features/webgl-multi-draw
- Octahedral impostors in three.js: https://discourse.threejs.org/t/a-forest-of-octahedral-impostors/85735
- Tilt-shift implementations: https://threejs.org/docs/pages/module-VerticalTiltShiftShader.html , https://godotshaders.com/shader/depth-based-tilt-shift/
- PlayCanvas/Arm mobile talk (draw calls < 150): https://community.arm.com/cfs-file/__key/telligent-evolution-components-attachments/01-2066-00-00-00-00-95-89/Performance-Optimiszation-and-Debug-Tools-for-mobile-games-with-Pl.pdf

From memory (not opened in this session): Ben Golus triplanar normal mapping (https://bgolus.medium.com/normal-mapping-for-a-triplanar-shader-10bf39dca05a), Quilez biplanar mapping (https://iquilezles.org/articles/biplanar/), Brucks octahedral impostors (shaderbits.com), Three.js `KTX2Loader` behaviour, WebGL context-loss behaviour on mobile browsers, the rigid-rod falling equation, Teardown's runtime voxel lighting, and BatchedMesh `addInstance` arriving after r160.
