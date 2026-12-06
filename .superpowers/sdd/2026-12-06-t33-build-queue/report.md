# t33 build queue: report

Phone landscape 844 x 390 (`--phone`), sandbox page (`?sandbox&debug`), side 0's base on island_03, camera 22 m wide on the bay. Taken with `tools/screenshot.sh` and `--eval` (`tanky.sandbox.skip(s)` steps the match; the door rolls in real time).

| file | what it shows |
| --- | --- |
| `11-door-shut.png` | garage door shut, nothing in the bay (money counter 0/8) |
| `12-door-open-unit-in-bay.png` | match time 1.8 s: door open, the first unit still inside the bay |
| `13-unit-rolling-out.png` | the unit has rolled out of the bay across the apron |
| `14-door-closing.png` | the unit has cleared the door, which is rolling down again (scale 0.52) |
| `15-queue-buttons.png` | three units queued (x2 light, x1 heavy), the thin amber bar on the light button, counter 3/8 |
| `16-queue-full.png` | five queued: all buttons greyed, note "Build queue full", counter 5/8 |

What to judge:

- From the default camera the bay faces sideways to the view (base 0 faces east, the camera looks along the apron's width), so the door is seen edge-on: a thin dark-teal strip at the bay mouth. The motion is visible as the unit appearing and the strip vanishing, but the door is not a prominent object from this angle. Its thickness is 0.25 m.
- The door is a separate mesh made in `src/render/base_view.js` (side paint colour, rolls up into the lintel); the base model and levels are untouched.
- The tank stands on the building's floor while inside the footprint (`tank_view.js` heightAt).
