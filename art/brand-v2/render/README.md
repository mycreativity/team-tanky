# Hub hangar stills (#244)

Made with `tools/blender/render/render_unit.py` of `feat/t208-turntable` (39f0ae0) with `render_unit-park.patch` on top
(`--park`, `--no-unit`), and the lod0 models of `feat/t200-hare-hub`. The plate is `hangar-4.jpg` of `feat/t207-hangar-light`.

The bays on the plate, in the tool's floor metres (x right, y into the hall): x 11.4 to 20.4; bay 1 y 20.3 to 26,
bay 2 y 13.4 to 19.7, bay 3 y 7.2 to 12.4, bay 4 up to y 5.4 (cut by the picture's right edge). Turntable: 5.3, 9.6.

    Blender -b --factory-startup -P tools/blender/render/render_unit.py -- --unit heavy --lod 0 --mode hangar --turntable \
      --samples 192 --plate hangar-4.jpg --out out <options>

| Picture | Screen | Options |
|---|---|---|
| `hub-hangar-parked-returning.jpg` | J03b | `--spin -10 --turret -14 --park salvage:1:17.6,22.2,180:0:14 --park artillery:1:16.8,15.8,180:0:52 --park light:0:15.4,9.8,180:12:07 --park lynx:1:13.9,4.3,180:0:31` |
| `hub-hangar-parked-new.jpg` | J03a | `--spin -10 --turret -14 --park salvage:1:17.2,15.8,180:0:14 --park light:0:15.4,9.8,180:12:07 --park buggy:0:13.6,4.5,180:0:31` |
| `hub-hangar-arrival-2.jpg` | J03d | `--no-unit --park heavy:0:5.3,22,-90:-8:23`, then the parked units of J03a |

All are 2532 x 1074, cropped to 844:390 at the right edge. `hub-hangar-turntable.jpg`, `hub-hangar-parked.jpg` and
`hub-hangar-arrival.jpg` are earlier versions, no longer on a screen.
