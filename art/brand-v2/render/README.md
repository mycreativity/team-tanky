# Hub hangar stills (#244)

`img/hub-hangar-parked.jpg` and `img/hub-hangar-arrival.jpg` come from `tools/blender/render/render_unit.py` of
`feat/t208-turntable` (39f0ae0) with `render_unit-park.patch` on top (`--park`, `--no-unit`), and the lod0 models of
`feat/t200-hare-hub`. The plate is `hangar-4.jpg` of `feat/t207-hangar-light`.

The bays on the plate, in the tool's floor metres (x right, y into the hall): x 11.4 to 20.4;
bay 1 y 20.3 to 26, bay 2 y 13.4 to 19.7, bay 3 y 7.2 to 12.4. Turntable: 5.3, 9.6.

    Blender -b --factory-startup -P tools/blender/render/render_unit.py -- --unit heavy --lod 0 --mode hangar --turntable \
      --samples 192 --plate hangar-4.jpg --out out \
      --park salvage:1:17.2,15.8,180:0:14 --park light:0:15.4,9.8,180:12:07 --turret -8
    arrival: the same, with --no-unit --park heavy:0:5.3,22,-90:-8:23 instead of --turret -8

Both are 2532 x 1074, cropped to 844:390 from x 150.
