# Island 03: the tiny island

Date: 4 December 2026. The owner asked for "nog een level, dat 2/3 is van het klein level dat we nu al hebben": another level at two thirds of island 02.

## Size

About two thirds of island 02's length and width:

- land of about 370 × 195 m;
- a level of about 450 × 280 m, with sea around the land.

That is about 4/9 of island 02's area and about 1/9 of island 01's.

## Places

Keep island 02's design, smaller:

- the two bases: Fleet Bay in the west with the fisherman's hut, and the Massif in the east;
- a central plateau with the signal tower ruin and the capture site (r 12.5), about 70 × 55 m and 10–12 m high, with two twinned ramps (grade at most 16 %);
- a north route over a short gorge at the Old Bridge;
- a south route over a stream at the Ford;
- one small wood on each side, each with a single tree family and enough room to hide two or three tanks;
- a few shallow mud pools instead of the mire.

The home plateaus and extra fields go. Island 02 also has a woodcutter's hut in each wood; keep one hut only if it fits.

## Rules

- Half-turn symmetry about the centre, and fairness within 5 %, as in island 01 and island 02.
- Sites: one `capture`, one or two `build_pad` per base, and one `resource` per side.
- Water: the new navigation rule applies, with these margins:
  - mud pools shallow, with minimum ground at or above -0.1 m, and connected neither to the stream nor to the sea;
  - stream and gorge beds at or below -0.45 m;
  - the ford crest above 0.3 m.

  The level check's water-depth rule must pass.
- Pipeline, tests and look as in island 02: `levels/island_03/build.py`, `tests/island_03.test.js`, byte-identical rebuilds, and the board look.

The level is reachable with `?level=island_03` until level selection lands.
