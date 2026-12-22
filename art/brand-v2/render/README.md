# Hub and loadout hangar stills (#244, #247, #248)

Made with `tools/blender/render/render_unit.py` of `feat/t208-turntable` (39f0ae0) with `render_unit-park.patch` on top
(`--park`, `--no-unit`, `--camo`, `--logo`, `--flag`, `--flag-at`, `--unit-light`, `--lift`, `--table-r`, `--back`), and the lod0 models of `feat/t200-hare-hub`. The plate is `hangar-4.jpg` of `feat/t207-hangar-light`.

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

The three pictures above have no player look and are no longer on a screen. The ones on the screens now (#247, #248) all add
the player's look, with `--samples 160`:

    --camo "#4a5a3e,#3f4c51,#21282a" --logo "#f1ece2:0" --flag art/brand-v2/img/flag-anchor.png --unit-light 1.8 --table-r 4.6

| Picture | Screen | Options |
|---|---|---|
| `hub-parked-returning-look.jpg` | J03b | as `hub-hangar-parked-returning.jpg`, `--back 0.42` |
| `hub-parked-new-look.jpg` | none since #258 | as `hub-hangar-parked-new.jpg`, `--back 0.42` |
| `hub-arrival-look.jpg` | none since #258 | as `hub-hangar-arrival-2.jpg` |
| `loadout-bison.jpg` | J04e, J04f | `--unit heavy --lod 0 --back 0.42 --spin 0 --turret 0` |
| `loadout-beetle.jpg` | none since #258 | `--unit mortar --lod 1 --spin 10 --number 64` |
| `loadout-beetle-rear.jpg` | J04g | `--unit mortar --lod 1 --spin 145 --number 64` |
| `loadout-hare-rear.jpg` | none since 2/2/2 | `--unit buggy --lod 0 --spin 140 --number 31` |
| `loadout-lift.jpg` | J04h | `--unit heavy --lod 0 --back 0.42 --spin 0 --turret 0 --lift 1.5` |
| `loadout-scorpion.jpg` | J04i | `--unit artillery --lod 1 --spin 15 --number 52` |
| `look-jackal.jpg` | J02b | `--unit light --lod 0 --spin 28 --turret -10 --number 12`, 128 samples |
| `look-wolf.jpg` | J05a, J05c | `--unit heavy --lod 0 --back 0.42 --spin 12 --turret 0 --logo "#f1ece2:3" --flag art/brand-v2/img/flag-wolf.png`, 128 samples |
| `look-desert.jpg` | J05b | as look-wolf with `--camo "#b09a6e,#8d7148,#5f4c36" --logo "#f1ece2:0"` and the anchor flag, 128 samples |
| `hub-parked-new-b.jpg` | J03a | `--unit light --lod 0 --spin 28 --turret -10 --number 12 --park salvage:1:17.2,15.8,180:0:14 --park mortar:1:15.4,9.8,180:0:64 --park lynx:1:13.9,4.3,180:0:31`, 128 samples |
| `hub-arrival-b.jpg` | J03d | `--unit light --lod 0 --no-unit --park light:0:5.3,22,-90:-8:12` and the same parked units, 128 samples |

Since #320 the look screens J05a to c, e and f show the live hangar instead: screenshots of the game's stage (`stageOnly({ frame: 'look', show, look })` in `src/journey/debug/states.js`, `tools/screenshot.sh --phone`), because the Cycles script does not know the large stickers and the camo shapes. `look-wolf.jpg` and `look-desert.jpg` are no longer used there.

The unit cards (J04, J05, J08d, J10d) are cutouts from the same stage code: the lod1 model without the hall, lit from the front left instead of by the hangar, on a transparent background. The card draws the grey or light background itself. The game is to draw them live.

The loadout pictures are cut from x 611, y 194, 1905 x 880 (1.22 x closer than the hub); the Hare 1.3 x closer again.

The platform's radius is 4.60 m instead of the model's 4.22 (#208): the Bison's gun reaches 4.80 m from the hull's middle.
Standing 0.42 m back, the whole tank turns within 4.40 m and can go down through the hole with 0.20 m to spare.

## Pictures of the battle (#259)

`match-*.jpg` (J06 to J09) are screenshots of the real game, 1688 x 780, without the HUD, from branch `feat/t235-placing-screen`
with the building models of `feat/t246-mantis-model`. They show the valley and base building before both are live.
`match-hq-tile.jpg` is cut from `match-mule.jpg`. `camo-1..15.jpg` are `camo-woodland.png` in other tones (13 to 15: #311).
