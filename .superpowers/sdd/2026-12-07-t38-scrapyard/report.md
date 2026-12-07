# t38 scrapyard: report

Screenshots (844 x 390 phone, sandbox, `island_03`, interface hidden):
- `yard_phone.png`: the scrapyard north of the plateau, road kept clear between its two halves (3 heaps, cars, bar bundles).
- `tow_phone.png`: a salvage tank mid-lift on a heap (cable out, heap rising).
- `tow2_phone.png`: the same tank towing a scrap car behind it (front lifted).

Models: `tools/blender/kit/scrap.py` (Blender headless, 492 / 372 / 612 triangles); check render in `shots/scrap/` (git-ignored).

Fairness (`node tools/scrap_layout.mjs --check`, salvage tank route time from the point in front of each salvage door):
yard items 1.8 to 4.8 %, pairs 0.4 to 4.5 % (limit 5 %); the base-to-base route is unchanged (43.4 s) with all scrap blocking.
Round trips (tow back at 0.6 speed) differ more for one scouting pair (18 %): uphill makes out and back unequal.
