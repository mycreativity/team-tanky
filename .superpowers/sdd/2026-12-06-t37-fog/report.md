# t37 fog of war

Vision: `src/sim/vision.js` (RULES.vision light 70 / heavy 55 / salvage 45 / base 80, radius only). Server filters tanks, shells, events per side (`protocol.js`, full and snap, so reconnects too). Sandbox hides enemies on the page. View: fog texture sampled in the shared haze chunk of `applyHaze` (terrain, props, water, decals, wrecks, bases, tanks), no extra pass.

Why in the haze chunk, not a composite pass: it already has the world position and runs in every island shader, so the cost is one bilinear fetch, with no render target, depth read or full-screen pass (phones).

Measured (desktop Chrome, `?sandbox&debug`, 844x390 phone emulation at dpr 3, `--time`): 43.9 ms per render with fog, 43.3 ms with the fog amount set to 0 (the branch is skipped): about +0.6 ms (1.4 %). The grid update (113 x 70 cells on island_03) and the 2-channel upload run at most 4 times a second. Most samplers in one fragment program: 13 of 16 units.

Screenshots: `fog-hidden-*` (enemy 100 m away: gone, fog edge round own tank), `fog-seen-*` (enemy 50 m away: shown), at 844x390 and 1440x900.

Not done or to judge: no terrain occlusion; the bot is omniscient; enemy track stamps in the fog still leak through the wear map; the fade is a dither (no blending); fog strength constant `FOG_STRENGTH` in `fog_view.js` plus the colours in `stage.js` need the owner's eye; no on-phone measurement.

Review fixes (2026-12-07): findings 1 to 9 done (see the README section Fog of war). Samplers measured after the merge with feat/polish (headless Chrome, `?sandbox&debug&q=textures:<level>`, debug panel line `samplers`, vertex stage counted too): low 9, lite 12, medium 12, high 12, of 16.
