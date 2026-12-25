"""The three tanks, the same for both sides: a heavy tracked battle tank, a light eight-wheeled
armoured car and a salvage truck (the Mule), after the owner's reference sheets
(art/references/tanks/heavy_tracked_sheet.jpg, light_wheeled_sheet.jpg; original models in their
spirit, not replicas of a real vehicle); the salvage tank has no sheet of its own. The kinds in
PLAIN_KINDS are built in the smooth shape from shapes.py's blocks (bevelled plates, lofted shells,
round wheels, linked tracks: smooth normals where the real thing is curved, crisp edges where
plates meet, a narrow soft chamfer on the edges that catch the light); every kind is in it now.
Small surface detail that neither changes the silhouette nor casts a visible shadow (grille slats,
panel seams, hatch outlines, bolt rows) is painted in the kind's mask (paint_mask.py), not modelled.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/tanks.py

Build and render ONE kind at a time, for example the salvage tank:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/tanks.py -- --only tank_salvage

This is the documented way to get the
buy pictures (assets/ui/units/<id>.png; render_ui renders every kind it is given). A full run (no
--only) renders every kind's check images and buy picture in one headless Blender: after that many
renders the EEVEE state went bad and the salvage check images came out solid magenta and
assets/ui/units/light.png was spoiled (issue #59). A full run therefore prints a warning at the
buy pictures; look at them before keeping them (git checkout assets/ui to drop a spoiled set).

Options after `--` as for props.py: `--no-render` skips the check images, `--only tank_light`
(or a comma list) builds just those kinds; `--hub-only` only their hub models (the match's files stay as they are); `--hub-checks` renders only the hub models' check images (with
`--no-render`; a full render run already includes them); `--save-blend <path>` also saves the built tanks (near
and far, side 0 paint, vertex colours shown) to a .blend. The helpers (geometry, shading, export, the GLB
reader, the check scene) come from props.py, imported as a module. The files live in one folder per unit
(model_files.py, issue #197; the kit's kind `tank_heavy` is the id `heavy`); props.py cleans only the flat files of assets/models,
so it never touches them.

Output (assets/models/units/<id>/, only these files are written; <id>_lod1.glb is the match model, <id>_lod2.glb the far one):
    lod1 + lod2: light, heavy, salvage, mortar (the Beetle, issue #139),
    lynx (the Lynx, issue #140),
    artillery (the Scorpion, story 01:
    nodes hull, turret (turntable), gun (the launcher pod, its pitch pivot), muzzle, and leg_fl/fr/rl/rr (children of hull at
    their hinges, folded straight up; deployed each turns LEG_SWING about the length axis, foot out and down onto the ground))
    <id>_lod1_mask.png: each kind's paint mask (paint_mask.py: 512 x 512 opaque RGB, R camo zone (the camo bands of
    CAMO_KINDS, the Mule's paint by place), G markings, B wear; the number and logo plates come
    from TEXCOORD_1), next to its GLBs, one mask for lod1 and lod2; the kinds in MASKED (every kind)
    heavy_lod0.glb, light_lod0.glb, lynx_lod0.glb and their _mask.png (#196, #198, #449): the Bison's, the Jackal's and the Lynx's hub level of detail (HUB_KINDS), for the screens
    before a match, where the tank is about 800 px wide on a turning camera: the same nodes, pivots, muzzle, plates and
    box as the near model (within 5 %: tow hooks, lamps and exhausts stand a little proud), more detail (see "Hub" below), at most HUB_LIMITS triangles, and its own 1024 x 1024 mask
    (paint_mask.HUB_REGION: the hub model alone; the near model's camo, finer markings, paint_mask.HUB_MARKS). Built,
    baked and exported after every match file, so those stay byte for byte what they were
    units/_shared/digits_lod1.png: the unit numbers' digit atlas (paint_mask.bake_digits: 256 x 32 greyscale, stencil digits 0-9; the
    shader draws a unit's two-digit number with it on the number plates, TEXCOORD_1 u 0..2), written with every build.
    units/_shared/digits_lod0.png (#196): the same atlas HUB_DIGITS_SCALE times larger (1024 x 128, the same layout), for the hub
    model's plates on the screens (a 256 px atlas blurs at hub size); written with the hub models
    The logos' emblem atlas (assets/models/units/_shared/emblems.png, #111) is not built here: tools/images/emblem_atlas.py makes
    it from the generated emblem art; the shader draws the side's logo with it on the logo plates (u 4..5)
    assets/ui/units/light.png, heavy.png, salvage.png, mortar.png, lynx.png, artillery.png: 160 px wide pictures for
    the buy buttons (transparent, a three-quarter view, in a neutral steel paint that suits both sides, with the mask's camo,
    markings and wear in steel tones and no number; rendered, so not byte-for-byte the same from run to run)
Check images go to shots/tanks/: per kind the sheet's six views (`<kind>_view1..6.png`, in the
side 0 paint; `<kind>_view1_side1.png` in the side 1 paint), near and far side by side, and the
game camera on a skirmish of both sides; per kind in MASKED the mask on the models in two check
tints (`<kind>_mask_check_west.png`, `_east.png`, `_rear.png`) and its channels side by side
(`<kind>_mask_channels.png`, written with every build).

Conventions (props.py's): Blender Z-up exported as glTF Y-up, metres, one material, no textures,
attributes POSITION, NORMAL, COLOR_0 and _PART (the kinds in MASKED also TEXCOORD_0 into their mask
and TEXCOORD_1 on the number plates; see paint_mask.py; still no texture in the GLB); colours are direction-free (ambient occlusion,
darker undersides and feet), no sun side is baked in. Front is +X (Blender +X is glTF +X), so
heading 0 in the sim is the model as exported; the base is at y = 0 and the hull is centred on
the origin.

Nodes (near and far alike, the same pivots, so the renderer can swap them):
    hull    mesh; hull, tracks or wheels and everything fixed to them; at the origin
    turret  mesh, a child of hull; its origin is on the turret ring (the turret's yaw axis, on
            the deck)
    gun     mesh, a child of turret; its origin is at the mantlet (the elevation axis)
    muzzle  an empty, a child of gun, at the barrel's tip (shells and the flash start there)
Baked occlusion stays on its own side of the turret ring: the hull is shaded alone, turret and
gun together, so nothing the turret casts on the deck stays behind when it turns.

_PART (TANK_PARTS) and the side paint (src/ui/sides.js SIDES, applied by the tank shader in
src/render/tank_view.js, which multiplies the vertex colour by it):
    0 hull, 2 turret, 3 gun   paint: neutral (white times occlusion and grime), times the kind's
                              paint (sides.js paintOf: the camo kinds the side's scheme by the mask's R)
    1 tracks and wheels       own colours (rubber, track steel); mud goes there first
    4 fittings                stowage boxes, racks, jerrycans: neutral, times FITTINGS (canvas
                              khaki, every side)
    5 metal                   own colours: antennas, the sensor mast, grilles, lamps, hatch rims
    6 flag                    neutral, times the side's logo colour: the base's flag
                              and small accents (#111: no team-coloured panels or bands; the
                              teams show by the logo decals on the logo plates)

Sizes ("length" is the hull with its tracks or wheels; the gun overhangs the nose on top of it):
    light  about 5.6 m long and 3.0 m wide; a short autocannon on a small remote turret
    heavy  about 7.2 m long and 3.7 m wide; the long smooth-bore gun overhangs the nose by about
           1.2 m, so neighbours' guns stay out of each other in 8 m formation slots
The muzzles of light and heavy match src/sim/rules.js muzzleForward and muzzleHeight
(tests/tanks_kit.test.js). The Mule has no gun: its `turret` is the crane base, its `gun`
the crane jib and its `muzzle` the hook (above the hull, ahead of the turret ring).

Shape language:
    heavy  low and wide. The hull is one loft along x with a T-shaped section (the lower hull
           between the tracks, sponsons over them, the deck; the top edges chamfered 9 cm, soft),
           the deck running into a long sloped glacis and a short nose plate. Chamfered skirt
           plates (3.5 cm soft chamfer) hang from the sponsons over the upper third of seven
           rubber-tyred road wheels (11 sides); the front skirt plate is thicker, its top on the
           glacis line, its bottom raked up over the idler (8 sides). The rear drive sprocket has
           10 sides. The belt wraps the wheels (track_run), its links (pitch 0.33 m) only on the
           run below the skirts. The turret is one loft (an undercut foot, vertical sides, the
           wedge's roof sloping down to two tips beside the mantlet's recess, an 8 cm soft
           roof bevel), with a bevelled mantlet, a tall commander's sight left and a low gunner's
           sight right, two round hatches (12 sides), a stowage basket on the bustle and boxes on
           its sides, two whip antennas. The gun: a tapered root, a smooth 12-sided barrel, a fume
           extractor half way, a collar at the muzzle. Stowage boxes on the rear deck corners; number
           plates (one quad each, nmode "plate") on the glacis and the rear plate, logo plates on the turret's
           roof and sides. Painted in the mask, not modelled: the engine deck's two grilles, the rear plate's
           two, the turret roof's vent, the driver's hatch at the glacis top, panel seams, hatch rims,
           bolt rows along the skirts, a stencil and the chevron (paint_mask.py).
           Far: the same turret loft and hull loft (less its two small chamfer rings), plain skirt
           plates, a plain belt, every wheel only its outer face (an 8-sided disc: a full wheel
           costs 11 triangles per side, 14 of them more than the far budget), a plain two-step
           8-sided gun, no hatches, sights or lamps; the same number and logo plates.
    hub    (#196) the heavy at the hub level: the near model's hull and turret lofts, skirts, mantlet, boxes and plates, and
           detail that earns geometry at about 800 px wide, the new parts modelled in Sculta (tools/sculta/units/heavy/lod0/
           and the shared tools/sculta/units/_shared/lod0/, imported by hub_part; see "Hub detail parts"): road wheels of 22 sides (tyre, dished disc, hub and six
           bolts), a twelve-toothed sprocket, a five-spoked idler, the track as single links with guide horns all round
           (one each 0.33 m pitch on the near model's belt path); a 24-sided barrel, fume extractor and a muzzle open
           round a dark bore; the commander's cupola (periscopes, hinge, handle) and the loader's hatch, both sights with
           glass and hoods, two banks of four smoke dischargers, an open bar basket with stowage on the bustle,
           antennas on sprung bases; headlamps with guards, tow hooks front and rear, rear lamps, two exhaust
           silencers. Faces turned to the hull (a wheel's inner side, a fitting's foot) are left out. Its mask:
           paint_mask._heavy_hub_marks (half-width seams, twice the grille slats, bolt rows, weld beads, access panels).
    light  tall on eight big tyres (26 sides, rubber round a steel disc), four a side evenly
           spaced. The hull is one loft along x: a V-shaped lower hull (a flat keel, plates rising
           to the V's corners between the wheels), a ledge over the wheels, sides leaning in a
           little, the top edges chamfered 13 cm (soft); ahead of the deck the rings are skewed, so
           the belly runs on into a lower nose plate while the top slopes down a long glacis to a
           narrower nose. A round sensor mast with a box head behind the turret (left), two whip
           antennas at the rear, a rack of pouches and three boxes on the rear half of each side,
           bags on the rear corners, round headlamps, the driver's vision blocks, a frame standing
           proud round the front grille on the nose; number plates on the glacis, the sides and the
           rear door, logo plates on the rear deck, the weapon station's roof and its boxes. Painted in the mask, not modelled: the
           front grille's slats, the engine grille, the two-leaf rear door, the driver's hatch, two
           square and one round deck hatch, seams, a stencil and the chevron. The
           remote weapon station: a low drum on the ring (a collar round it), a small
           lofted body with a raked front and bevelled roof (turret paint), a bevelled box either
           side (fittings), a mantlet and a sight on the roof. The gun:
           a tapered sleeve, a thin 12-sided barrel, a muzzle brake.
           Far: the same hull loft, each tyre a plain 10-sided drum, boxes for racks, bags, mast
           and turret boxes, the body a two-ring loft, a two-step 6-sided gun; no hatches, lamps,
           door or collar; the same number plates.
           Hub (#198): the near model's lofts, boxes and plates, and Sculta's parts (tools/sculta/units/light/lod0/ and the
           shared _shared/lod0/, hub_part): tyres of 40 sides with 24 tread blocks and wheel nuts, in the wheel wells of a side skirt, a lip round each,
           the pouch racks, the sensor mast (coiled cable, head with glass), the sight with two windows, the vision blocks;
           the shared headlamps (stood on the glacis), rear lamps, tow hooks, tow eyes and antennas; a 36-sided drum, a
           20-sided gun with its muzzle brake open round a dark bore. Its mask: paint_mask._light_hub_marks.
    salvage  the Mule (#241), 6.2 m long and 3.2 m wide: a six-wheeled builder truck. Its shapes are Sculta's
           (tools/sculta/units/salvage/lod<N>/, one file per node and level); this file places them and adds
           the plates. An armoured cab with a raked two-pane windscreen, a bumper and wheel guards; a beacon bar, the exhaust and the torch's
           two gas bottles behind it; tool lockers between the wheels (the logo on their doors), a steel load bed, a cable reel in the
           bed's tail (node reel). The crane as it always was: ring, jib pin and hook at the same points (SPECS),
           so towing is unchanged; a slim housing with the logo on its roof, the number on the counterweight's sides. Two robot arms on the bed, a
           welding torch (left) and a gripper (right), each a chain of three nodes (mule_nodes; src/render/mule_pose.js moves them). The
           upgrade's pieces (#242: sturdier arms, a second beacon, two marks in the player's colour) are nodes
           named up_*, in every level, left out by the game until then. Painted in the mask: doors, the
           nose's grille, locker doors, plate seams, tread plate, bolts, hazard stripes. The player's colour (_PART 6): a hood over the
           windscreen, a band on the counterweight, the hook block.
    artillery  the Scorpion (story 01), about 7.3 m long and 3.26 m wide over the legs' foot pads: a six-wheeled rocket
           launcher truck (an original design, not a replica), its tyres (17 sides, rubber round a steel disc, their
           backs closed) on a steered axle under the cab and a tandem under the bed, mudguards bent round them. The
           cab and the bed are two lofts along x with one section: the narrow chassis between the tyres, the wide
           part over them, sides leaning in above the belt line, the top edges chamfered (soft). The armoured cab:
           a long roof rounded into a sloped windscreen (two panes), a short cowl, a narrower nose (its corners
           angled in plan) with round headlamps, a frame standing proud round the front grille and a heavy bumper;
           side windows, steps, mirrors, a lamp bar, a whip antenna, an exhaust stack behind
           it. A rack of crates on the bed behind the cab, fuel tanks and lockers under the deck plate. Number plates
           on the cab's roof and doors and the bed's rear plate, logo plates on the pod's top and sides; painted in the mask: the grille's slats, the
           roof hatch, the doors, two tread plates on the deck, seams on the pod and a chevron on its top. The
           turntable: a low round base with a band round it (the packed pod lies on it) and two cradle cheeks
           rounded over the trunnions. The launcher pod (`gun`, its pitch pivot at its rear end): a bevelled box, a
           frame round its front with six tube mouths in two rows (the tube walls standing proud, dark bores, the
           rockets' noses in them; the muzzle at the rims' centre), two ribs, lifting lugs, a rear hatch. Four stabiliser legs (leg_* nodes) on outrigger beams under
           the deck, folded straight up against housings on the bed's sides: a hinge, a sleeve, the inner leg and a
           round foot pad (its sole LEG_LEN from the hinge). The pod sweeps 1.92 m round the turntable above the
           deck: nothing on the bed stands in it.
           Far: each tyre a plain 8-sided drum, the cab and bed lofts without their chamfer rings, one windscreen
           pane, box mirrors, housings and bumper; an 8-sided turntable with the cheeks, the pod a box with a dark
           tube face; each leg a strut and a pad; no mudguards, lamps or rack.
    mortar  the Beetle (issue #139), about 5.5 m long and 2.6 m wide: a compact four-wheeled armoured truck (after
           art/references/tanks/mortar_wheeled_sheet.jpg; an original design), four big off-road tyres (20 sides, rubber round
           a steel disc, their backs closed) under flared wheel arches. The cab and the chassis under the bed are two lofts with
           the Scorpion's section (arty_section): a short flat roof rounded into a sloped armoured windscreen with two slit
           windows, a slit in each upper side, a short hood, a nose with round headlamps, a frame standing proud round the
           painted grille, a heavy bumper; the open bed with low side walls and a tailgate, a whip antenna at the cab's back
           corner, a fuel drum under each side between the axles, a step under each door, tail lamps and a tow hitch. On the
           bed: two bomb racks against the walls by the cab (a frame and six rounds upright), ammunition crates at the rear
           corners, all outside the turntable's sweep. The turret is a low round turntable on the hull's origin (so the sim's
           muzzle, turned about the unit's centre, is the tube's mouth at any heading) with the mortar's square baseplate; the
           gun (`gun`, its origin the breech pivot) a short fat tube (r 0.2 m, 1.9 m) raised 60 degrees toward the front: a
           rounded breech cap, a clamp collar, a flared mouth with a dark bore (the muzzle at its centre), a bipod down to the
           turntable and a sight; fixed in pitch (the view merges turret and gun into one part) and in the fittings' canvas
           olive, as the sheet's olive mortar, so it shows over the camo. Number plates on the cab roof, the bed walls' sides
           and the tailgate, logo plates on the cab roof and doors; painted in the mask: the grille's slats, the doors, the
           hood panel and a chevron, the walls' stakes and rail, the tailgate's hinge and latches, deck seams, the turntable's
           bolts. Far: the lofts without their chamfer rings, 8-sided tyre drums, plain box walls, crates and racks, no
           arches, lamps, steps or drums; an 8-sided turntable and baseplate, the tube an 8-sided turned shape, the bipod two
           bars.
    lynx   the Lynx (issue #140), about 5.1 m long and 2.64 m wide: a light tracked tank, the Bison's lighter cousin (after
           art/references/tanks/minibison_tracked_sheet.jpg; an original design). The turret ring stands on the origin (so
           the sim's muzzle, turned about the unit's centre, is the barrel's tip at any turret heading) and the hull is built
           LYNX_DX (0.25 m) forward of it, so the turret sits a little back. The hull is one loft along x with a slim
           T-shaped section: the narrow lower hull between the tracks, high off the ground (the belly 0.46 m up), thin
           fenders over the tracks, the upper hull's sides sloping in to the deck, the top edges chamfered 5 cm (soft); the
           flat deck runs into a long sloped glacis (one plane: the number plate lies on it) over a lower nose plate, the
           fenders dropping over the idler. No skirts: narrow tracks (0.42 m, links below the fenders) round four big road
           wheels a side (11 sides, rubber round a steel disc) on light steel trailing arms whose pivots show between the wheels,
           a raised front idler and the rear sprocket. Headlamps on the fenders' fronts, tail lamps, tow hooks and a towing
           bar. The turret is the Bison's (wedge_turret_shell: the same loft and angular wedge face) at 0.6 x 0.62 and 0.62
           m high, with a bevelled mantlet, a commander's cupola and a loader's hatch, a sight; an open mesh basket across
           the bustle (a floor, posts, a middle and a top rail: seen through) with one canvas bag in it, one whip antenna at
           the back left. The gun: a tapered root, a slim 10-sided barrel (r 0.068, about 0.6 of the Bison's), a fume
           extractor past half way, a collar at the muzzle. Number plates on the glacis and the rear plate, logo plates on
           the turret's roof and sides; painted in the mask: two engine-deck grilles and two on the rear plate, deck and
           glacis seams, the driver's hatch and a chevron on the glacis, the hatch rims, seams and a stencil on the sloped
           sides, a bolt row along the fenders. Far: the hull loft without two rings, plain belts, every wheel an 8-sided
           disc (face only), no arms or lamps; the same turret loft, a box mantlet, the basket a box with the bag on it; a
           two-step 6-sided gun; the same plates.
           Hub (#449): the near model's hull and turret lofts, mantlet and plates, and Sculta's parts (tools/sculta/units/lynx/lod0/
           and the shared ones): road wheels of 22 sides closed at the back (no skirts: the far side is seen from inside), a
           toothed sprocket, a spoked idler, three return rollers a side, single track links, trailing arms with their pivots;
           on the sloped sides a stowage box and tools (left), the exhaust and a tow cable (right); headlamps with guards, tow
           hooks, two spare links on the nose, a towing eye at the rear, mud flaps, the driver's hatch and vision blocks; on the turret a cupola with vision blocks, the
           loader's hatch, the sight, three smoke dischargers a side, the basket with its stowage;
           an 18-sided gun open at the muzzle. Its mask: paint_mask._lynx_hub_marks.

The script is deterministic: fixed seeds, sorted iteration, nothing depends on time; running it
twice gives byte-identical files.
"""

import math
import os
import re
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402  (helpers; props.py builds only when run as the main script)
import shapes  # noqa: E402  (bevelled boxes, lofts, wheels, track runs; `shapes.tube` is not this file's `tube`)
import paint_mask  # noqa: E402  (UVs and the paint mask PNG of the kinds in MASKED)
import model_files as mf  # noqa: E402  (where the files go: models/units/<id>/<id>_lod<N>.glb, issue #197)

Geo, add_hull, add_box, box_at, board = kit.Geo, kit.add_hull, kit.add_box, kit.box_at, kit.board
hexc, lerp, lerp3, mul3, smooth = kit.hexc, kit.lerp, kit.lerp3, kit.mul3, kit.smooth
TAU, UP = kit.TAU, kit.UP

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")


def lod_of(name):
    """The level of an exported name: `tank_x_hub` 0, `tank_x` 1, `tank_x_far` 2, `tank_x_far3` 3 (this file's own names; the files are
    models/units/<id>/<id>_lod<N>). A kind has a `_far3` only when it declares an lod3 (model_files.py LOD3; then `_far` is its medium model)."""
    return 0 if name.endswith("_hub") else 3 if name.endswith("_far3") else 2 if name.endswith("_far") else 1


def kind_of(name):
    return name[:-5] if name.endswith("_far3") else name[:-4] if name.endswith(("_hub", "_far")) else name


def unit_glb(name):
    """The .glb of an exported name (`tank_heavy`, `tank_heavy_far`, `tank_heavy_hub`)."""
    return mf.glb(mf.model_name(mf.UNITS, mf.unit_id(kind_of(name)), lod_of(name)))


KINDS = ["tank_light", "tank_heavy", "tank_salvage", "tank_mortar", "tank_lynx", "tank_artillery"]
HUB_KINDS = ["tank_light", "tank_heavy", "tank_lynx", "tank_mortar"]  # #196: kinds with a third, hub level of detail (<id>_lod0.glb and <id>_lod0_mask.png)
HUB_DIGITS_SCALE = 4  # #196: units/_shared/digits_lod0.png, the digit atlas 4 times larger (1024 x 128), for the hub screens
HUB_LIMITS = {"tank_heavy": 16000, "tank_light": 14000, "tank_lynx": 14000, "tank_mortar": 12000}  # triangles of the hub model per kind in HUB_KINDS (the owner, 14 Dec 2026: the Bison 16 000, was 12 000; 20 Dec 2026: the Jackal 14 000; #449: the Lynx as the Jackal; the Beetle 12 000, #201)
HUB_MASK_SIZE = 1024  # the hub mask's side in pixels: the hub model alone fills it (paint_mask.HUB_REGION)
LOD3_KINDS = [k for k in KINDS if mf.has_lod3(mf.UNITS, mf.unit_id(k))]  # #238: kinds with a third match level, `_far3` (its limit: model_files.py LOD3)
NAMES = KINDS + [k + "_far" for k in KINDS] + [k + "_far3" for k in LOD3_KINDS] + [k + "_hub" for k in HUB_KINDS]  # exported names (this file's; unit_glb gives the files)
# triangles (near, far) per kind (tests/tanks_kit.test.js KINDS); for a kind in LOD3_KINDS (#252) the second is the medium model's (lod2),
# and the far one (lod3) has its limit in model_files.py LOD3
LIMITS = {"tank_heavy": (4500, 1800), "tank_light": (4000, 1600), "tank_salvage": (5500, 2000), "tank_mortar": (3500, 1400),
          "tank_lynx": (4000, 1400), "tank_artillery": (4000, 1800)}
CAMO_KINDS = {"tank_heavy", "tank_light", "tank_artillery", "tank_mortar", "tank_lynx", "tank_airdefence", "tank_breaker", "tank_howitzer", "tank_superheavy", "tank_uav", "tank_atgm", "tank_laser", "tank_buggy", "tank_bomber", "tank_radar", "tank_raider", "tank_picket", "tank_airstrike"}  # the Bison, the Jackal, the Scorpion, the Beetle, the Lynx, the Mantis, the Rhino, the Heron, the Viper (tracked_units.py), the Kestrel (uav.py): the kinds with camo
# (owner, 10 December 2026); the others' masks have R 0 everywhere (the plain side paint), their markings, wear and plates stay
paint_mask.NO_CAMO.update(k for k in KINDS if k not in CAMO_KINDS)
MASKED = set(KINDS)  # kinds with a paint mask (assets/models/units/<id>/<id>_lod1_mask.png) and TEXCOORD_0/1 in their GLBs
PLAIN_KINDS = {"tank_heavy", "tank_light", "tank_salvage", "tank_mortar", "tank_lynx", "tank_artillery"}  # kinds in the smooth shape: no per-face colour jitter at all (unjitter)
TANK_PARTS = {"hull": 0, "tracks": 1, "turret": 2, "gun": 3, "fittings": 4, "metal": 5, "flag": 6}
P_HULL, P_TRACK, P_TURRET, P_GUN, P_FIT, P_METAL, P_FLAG = 0, 1, 2, 3, 4, 5, 6
PAINTED = (P_HULL, P_TURRET, P_GUN)

# Palette (sRGB). Paint and fittings are neutral here: the side colour comes at runtime.
NEUTRAL = hexc("#ececec")
GRIME = hexc("#9a958c")  # neutral grime low down (it takes the paint's hue)
TRACK = hexc("#3a3733")
TRACK_MUD = hexc("#5a4a3a")
TYRE = hexc("#2f2d2b")
HUB = hexc("#5a5852")
METAL = hexc("#43474a")
METAL_LIGHT = hexc("#6b6e6c")
GRILLE = hexc("#2c2f31")
WHEEL_DISC = hexc("#80837f")  # road wheels' steel discs
LAMP = hexc("#e8e2c8")
REAR_LAMP = hexc("#8a2a22")
GLASS = hexc("#2a3538")
CAGE = hexc("#262827")  # #111: dark powder-coated steel


def side_colours():
    """[(paint, fittings, accent)] per side for the check images, sRGB, read from src/ui/sides.js and src/ui/logos.js (the
    one source): the camo scheme's base tone, FITTINGS and the side's default logo colour (#111: the paint belongs to
    the kind; the check images show the camo kinds' base, the mask checks the tones; the logo colour is the pennant's)."""
    text = open(os.path.join(kit.ROOT, "src", "ui", "sides.js"), encoding="utf-8").read()
    logos = open(os.path.join(kit.ROOT, "src", "ui", "logos.js"), encoding="utf-8").read()
    camo = re.findall(r"\['(#[0-9a-f]{6})', '#[0-9a-f]{6}', '#[0-9a-f]{6}'\]", text.split("const CAMO = ")[1].split(";")[0])
    fit = re.search(r"export const FITTINGS = '(#[0-9a-fA-F]{6})'", text)
    palette = dict(re.findall(r"\{ id: '(\w+)',(?: name: '[^']*',)? hex: '(#[0-9a-f]{6})'", logos))
    picks = re.findall(r"\{ emblem: '\w+', colour: '(\w+)' \}", logos)
    if len(camo) != 2 or not fit or len(picks) != 2:
        raise SystemExit("tanks.py: src/ui/sides.js or logos.js: no two camo schemes, no FITTINGS or no two DEFAULT_LOGOS")
    return [(hexc(base), hexc(fit.group(1)), hexc(palette[pick])) for base, pick in zip(camo, picks)]


NEUTRAL_SIDE = (hexc("#6f7578"), hexc("#857a55"), hexc("#d0d0d0"))  # the buy-button pictures (#111: canvas fittings, a grey flag)


# ---------------------------------------------------------------------------
# Shaders (direction-free)
# ---------------------------------------------------------------------------


def paint(tone=NEUTRAL, grime=0.25, ao_lo=0.45):
    """Painted plate: the tone, dark in occlusion and on undersides, a little grime low down."""

    def sh(c):
        f = lerp(ao_lo, 1.04, smooth(0.08, 0.6, c.ao))
        if c.fn.z < -0.45:
            f *= 0.72
        col = mul3(tone, f)
        if grime > 0.0:
            col = lerp3(col, mul3(GRIME, f), grime * (1.0 - smooth(0.2, 1.3, c.p.z)))
        return col

    return sh


def metal(tone, ao_lo=0.5):
    def sh(c):
        f = lerp(ao_lo, 1.06, smooth(0.08, 0.6, c.ao))
        if c.fn.z < -0.45:
            f *= 0.8
        return mul3(tone, f)

    return sh


def track_shader(c):
    col = lerp3(TRACK_MUD, TRACK, smooth(0.1, 0.8, c.p.z))
    return mul3(col, lerp(0.55, 1.0, smooth(0.08, 0.6, c.ao)))


def wheel_shader(tone):
    """Wheels and tyres: mud caked on the lower half."""

    def sh(c):
        col = lerp3(TRACK_MUD, tone, smooth(0.15, 0.8, c.p.z))
        return mul3(col, lerp(0.55, 1.04, smooth(0.08, 0.6, c.ao)))

    return sh


def road_wheel_shader(x, z, r, disc, tyre=TYRE, edge=(0.8, 0.95)):
    """A road wheel on an axle along y through (x, z): a rubber tyre round a steel disc (the tyre from `edge`[0] r to
    `edge`[1] r out), mud caked on the lower half."""

    def sh(c):
        d = math.hypot(c.p.x - x, c.p.z - z)
        col = lerp3(disc, tyre, smooth(edge[0] * r, edge[1] * r, d))
        col = lerp3(TRACK_MUD, col, smooth(0.05, 0.4, c.p.z))
        return mul3(col, lerp(0.7, 1.08, smooth(0.08, 0.6, c.ao)))

    return sh


def glow(tone):
    def sh(c):
        return mul3(tone, lerp(0.85, 1.0, c.ao))

    return sh


# ---------------------------------------------------------------------------
# Shape helpers
# ---------------------------------------------------------------------------


def basis(t):
    t = Vector(t).normalized()
    ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
    u = t.cross(ref).normalized()
    v = u.cross(t).normalized()
    return t, u, v


def ring(centre, axis, r, n, phase=0.0):
    _, u, v = basis(axis)
    c = Vector(centre)
    return [c + u * (math.cos(phase + TAU * i / n) * r) + v * (math.sin(phase + TAU * i / n) * r) for i in range(n)]


def cyl(geo, a, b, ra, rb, n, part, shader, nmode="flat", phase=0.0):
    """A closed cylinder or cone from a to b (convex)."""
    a, b = Vector(a), Vector(b)
    return add_hull(geo, ring(a, b - a, ra, n, phase) + ring(b, b - a, rb, n, phase), part, shader, nmode)


def strip(geo, rows, part, shader, centre, close=False, nmode="flat"):
    """Quads between consecutive point rows, faced away from `centre` (a point or a function of
    the quad's midpoint)."""
    for r in range(len(rows) - 1):
        a_row, b_row = rows[r], rows[r + 1]
        m = len(a_row) if close else len(a_row) - 1
        for i in range(m):
            j = (i + 1) % len(a_row)
            q = [a_row[i], a_row[j], b_row[j], b_row[i]]
            ids = [geo.vert(p, part) for p in q]
            mid = sum(q, Vector((0, 0, 0))) / 4
            c = centre(mid) if callable(centre) else Vector(centre)
            geo.tri(ids[0], ids[1], ids[2], shader, nmode, outward=mid - c)
            geo.tri(ids[0], ids[2], ids[3], shader, nmode, outward=mid - c)


def tube(g, x_r, y, z, n, part, shader, nmode="round"):
    """A closed tube along +X through (y, z): rings at (x, r) in order, capped at both ends."""
    rings = [[Vector((x, y + math.cos(TAU * i / n) * r, z + math.sin(TAU * i / n) * r)) for i in range(n)] for x, r in x_r]
    strip(g, rings, part, shader, lambda m: Vector((m.x, y, z)), close=True, nmode=nmode)
    for ring_pts, sgn in ((rings[0], -1.0), (rings[-1], 1.0)):
        c = sum(ring_pts, Vector((0, 0, 0))) / n
        ci = g.vert(c, part)
        ids = [g.vert(p, part) for p in ring_pts]
        for i in range(n):
            g.tri(ci, ids[i], ids[(i + 1) % n], shader, "flat", outward=Vector((sgn, 0, 0)))


def prism_xz(geo, profile, y0, y1, part, shader, nmode="flat"):
    """A convex profile in the x-z plane extruded from y0 to y1."""
    return add_hull(geo, [Vector((x, y0, z)) for x, z in profile] + [Vector((x, y1, z)) for x, z in profile], part, shader, nmode)


def mirrored(pts):
    """Points given for +y, with their mirror images at -y."""
    out = []
    for x, y, z in pts:
        out.append(Vector((x, y, z)))
        out.append(Vector((x, -y, z)))
    return out


def wheel(geo, x, y, z, r, w, side, n, tone, hub=True):
    """A wheel on an axle along y at (x, y, z), `w` wide, its outer face at y + side * w / 2."""
    y_in, y_out = y - side * w / 2, y + side * w / 2
    cyl(geo, (x, y_in, z), (x, y_out, z), r, r * 0.93, n, P_TRACK, wheel_shader(tone), "round", phase=TAU / (2 * n))
    if hub:
        cyl(geo, (x, y_out - side * 0.01, z), (x, y_out + side * 0.035, z), r * 0.45, r * 0.4, 6, P_TRACK, wheel_shader(HUB))


DIGIT_ASPECT = 0.8  # a digit cell's width over its height (paint_mask.DIGITS_SIZE: 25.6 x 32 px)


def plate_quad(geo, centre, normal, right, w, h, part, shader, u0, slots, crown=0.0):
    """One quad `w` x `h` 6 mm proud of `centre` (a point on the face) along `normal`, `right` its reading direction
    (made square to the normal), 2 triangles, nmode "plate", with its own TEXCOORD_1: u from `u0` to `u0 + slots`
    left to right as read, v 0..1 from its bottom edge up (paint_mask._plates keeps it). `crown` (m) bends it over a
    crowned deck: two quads, their shared middle line lifted `crown` along the normal (4 triangles)."""
    n = Vector(normal).normalized()
    r = Vector(right)
    r = (r - n * r.dot(n)).normalized()
    up = n.cross(r)
    face = Vector(centre) + n * 0.006
    cols = (-1, 0, 1) if crown else (-1, 1)
    tris = 0
    for sa, sb in zip(cols, cols[1:]):
        corners = ((sa, -1), (sb, -1), (sb, 1), (sa, 1))
        ids = [geo.vert(face + r * (sx * w / 2) + up * (sz * h / 2) + n * (crown * (1 - abs(sx))), part)
               for sx, sz in corners]
        uv = [(u0 + slots * (sx + 1) / 2.0, (sz + 1) / 2.0) for sx, sz in corners]
        geo.tri(ids[0], ids[1], ids[2], shader, "plate", outward=n, uv2=(uv[0], uv[1], uv[2]))
        geo.tri(ids[0], ids[2], ids[3], shader, "plate", outward=n, uv2=(uv[0], uv[2], uv[3]))
        tris += 2
    return tris


def number_plate(geo, centre, normal, h, part, shader, right=None, crown=0.0):
    """A tactical number plate (#111: two digits, off-white in the game's shader) `h` high and two digit cells wide on a
    face, `normal` its outward direction (level, or leaning a little: the plate leans with the face); on a level
    face it reads left to right as seen from in front, on a roof (`right` given: its reading direction) from the
    side `right` x `normal` points away from. `part` must be a painted part (0, 2 or 3): the shader draws the number
    only there. TEXCOORD_1 u 0..2 (the two slots), v 0..1."""
    n = Vector(normal).normalized()
    if right is None:
        right = (-n).cross(UP)
    return plate_quad(geo, centre, n, right, 2 * DIGIT_ASPECT * h, h, part, shader, 0.0, 2, crown)


def logo_plate(geo, centre, normal, size, part, shader, right=None, crown=0.0):
    """A logo plate (#111): a square `size` on a face for the side's logo, which the game's shader draws from the emblem
    atlas (src/ui/logos.js, assets/models/units/_shared/emblems.png) in the side's logo colour with a keyline, and discards
    around it (a decal: the face's own paint shows round the emblem). `part` must be a painted part (0, 2 or 3); the
    mask under it is the face's camo (paint_mask.py). TEXCOORD_1 u 4..5, v 0..1; `right` as for number_plate (on a
    roof: the reading direction, the vehicle's front up)."""
    n = Vector(normal).normalized()
    if right is None:
        right = (-n).cross(UP)
    return plate_quad(geo, centre, n, right, size, size, part, shader, 4.0, 1, crown)


def whip(geo, x, y, z0, h, mast_sides=0):
    """A whip antenna: a base block and a thin mast (a square bar, or an open `mast_sides`-sided tube: 3 is the cheapest)."""
    box_at(geo, (x, y, z0 + 0.06), (0.12, 0.12, 0.12), P_METAL, metal(METAL))
    if mast_sides:
        shapes.revolve(geo, (x, y, z0 + 0.12), UP, [(0.02, 0.0), (0.02, h)], mast_sides, P_METAL, metal(METAL),
                       cap_top=False)  # no caps: the foot sits in the block, the tip is 4 cm across
    else:
        box_at(geo, (x, y, z0 + 0.12 + h / 2), (0.035, 0.035, h), P_METAL, metal(METAL))


# ---------------------------------------------------------------------------
# Specs (near and far share them: the same box and pivots)
# ---------------------------------------------------------------------------

MORT_TUBE = (1.9, 0.2, math.radians(60))  # the Beetle's mortar tube: length (breech pivot to mouth), radius, elevation

SPECS = {
    "tank_heavy": {
        "length": 7.2, "width": 3.7, "deck": 1.42,
        "turret_x": -0.35, "turret_h": 0.8, "gun_x": 1.55, "gun_z": 0.4, "barrel": 3.6,
        "antenna": 1.55,
    },
    "tank_light": {
        "length": 5.6, "width": 3.0, "deck": 1.95,
        "turret_x": 0.25, "turret_h": 0.42, "gun_x": 0.42, "gun_z": 0.3, "barrel": 2.35,
        "antenna": 1.45, "mast": 1.45,
    },
    # the rocket launcher "Scorpion" (story 01): `gun` is the launcher pod, pitching about its rear end on the turntable; packed
    # the sim turns the turret to face back (heading + PI) so the pod lies along the bed; the muzzle is the tube mouths' centre
    "tank_artillery": {
        "length": 7.0, "width": 3.0, "deck": 1.35,
        "turret_x": -1.4, "turret_h": 0.22, "gun_x": -1.0, "gun_z": 0.42, "barrel": 2.76, "rise": 0.2,
    },
    # the mortar truck "Beetle" (issue #139): the turntable on the origin, `gun` the mortar tube from its breech pivot on the
    # baseplate, raised MORT_TUBE's elevation toward the front (fixed: it turns with the turret, never pitches on its own); the
    # muzzle is the mouth's centre
    "tank_mortar": {
        "length": 5.5, "width": 2.56, "deck": 1.36,
        "turret_x": 0.0, "turret_h": 0.1, "gun_x": -0.22, "gun_z": 0.32,
        "barrel": MORT_TUBE[0] * math.cos(MORT_TUBE[2]), "rise": MORT_TUBE[0] * math.sin(MORT_TUBE[2]), "antenna": 1.3,
    },
    # the light tank "Lynx" (issue #140): the turret ring on the origin (the hull built LYNX_DX forward of it), so the sim's muzzle
    # (muzzleForward along the turret from the unit's centre) is the barrel's tip at any turret heading
    "tank_lynx": {
        "length": 5.0, "width": 2.64, "deck": 1.32,
        "turret_x": 0.0, "turret_h": 0.62, "gun_x": 0.93, "gun_z": 0.32, "barrel": 2.75,
        "antenna": 1.3,
    },
    # the crane: the jib's hook (the muzzle) hangs `rise` above the mantlet, `barrel` ahead of it
    "tank_salvage": {
        "length": 6.2, "width": 3.2, "deck": 1.3,
        "turret_x": -1.25, "turret_h": 0.9, "gun_x": 0.3, "gun_z": 0.55, "barrel": 2.95, "rise": 1.35, "jib_up": 1.0,
    },
}


def pivots(s):
    """(turret ring, gun mantlet, muzzle) in model space (Blender axes)."""
    ring_p = Vector((s["turret_x"], 0.0, s["deck"]))
    gun_p = ring_p + Vector((s["gun_x"], 0.0, s["gun_z"]))
    tip = gun_p + Vector((s["barrel"], 0.0, s.get("rise", 0.0)))
    return ring_p, gun_p, tip


def convex_path(circles, step):
    """The belt's inner face round wheels: the convex outline of `circles` ((x, z, r) in the side
    plane), sampled every `step` radians on each circle, collinear points dropped."""
    pts = []
    k_max = int(round(TAU / step))
    for cx, cz, r in circles:
        pts += [(cx + math.cos(k * step) * r, cz + math.sin(k * step) * r) for k in range(k_max)]
    pts = sorted(set((round(x, 9), round(z, 9)) for x, z in pts))

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 1e-9:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 1e-9:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def offset2d(pts, d):
    """A closed polygon's vertices moved `d` outward (mitred; negative: inward)."""
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    turn = 1.0 if area > 0.0 else -1.0
    normals = []
    for i in range(n):
        dx, dy = pts[(i + 1) % n][0] - pts[i][0], pts[(i + 1) % n][1] - pts[i][1]
        k = math.hypot(dx, dy)
        normals.append((turn * dy / k, -turn * dx / k))
    out = []
    for i in range(n):
        a, c = normals[i - 1], normals[i]
        m = (a[0] + c[0], a[1] + c[1])
        k = math.hypot(*m)
        m = (m[0] / k, m[1] / k)
        s = d / max(0.3, m[0] * c[0] + m[1] * c[1])
        out.append((pts[i][0] + m[0] * s, pts[i][1] + m[1] * s))
    return out


def side_plate(geo, profile, y_face, thick, bevel, part, shader, far=False):
    """A plate along a side: `profile` ((x, z), a convex outline in the side plane) from its outer
    face at `y_face` (the sign says the side) `thick` inwards, the outer face's edges chamfered
    `bevel` wide (soft) unless `far`. 24 triangles for a four-sided plate (16 far)."""
    side = 1.0 if y_face > 0.0 else -1.0
    y_in = y_face - side * thick

    def ring(pts, y):
        return [Vector((x, y, z)) for x, z in pts]

    if far:
        return shapes.loft(geo, [ring(profile, y_in), ring(profile, y_face)], part, shader)
    sections = [ring(profile, y_in), ring(profile, y_face - side * bevel), ring(offset2d(profile, -bevel), y_face)]
    return loft_bands(geo, sections, part, shader, soft=(1,))


def soften(geo, first, last, nmode="soft"):
    """Give the faces first..last-1 of `geo` another normal mode (a loft's bevel band)."""
    for i in range(first, last):
        geo.nmode[i] = nmode


def loft_bands(geo, sections, part, shader, soft=(), close_ends=True, crease=None):
    """shapes.loft, with the bands between rings k and k + 1 for k in `soft` shaded "soft" (bevel
    bands across the loft, which shapes.loft leaves flat)."""
    first = len(geo.f)
    n = shapes.loft(geo, sections, part, shader, close_ends=close_ends, crease=crease)
    m = 2 * len(sections[0])
    for k in soft:
        soften(geo, first + k * m, first + (k + 1) * m)
    return n


# ---------------------------------------------------------------------------
# Hub detail parts (#196): modelled in Sculta, imported here
# ---------------------------------------------------------------------------

# The hub model's new detail parts (road wheel, sprocket, idler, track link, hatch, ...) are modelled one part each in
# Sculta-Pipe (tools/sculta/units/<id>/lod0/<part>.sculta, re-exported to <part>.glb next to it by tools/sculta/build.sh; Sculta
# is needed only to edit a part, never to build the tanks). Each part sits at its own origin in metres (Z-up; the GLB is
# Y-up, turned back here). Its materials' names say what a face is: "p<_PART>_<tone>", e.g. "p1_rubber" (tracks and
# wheels, the tyre's colour), "p0_paint" (painted hull), "p5_glass". HUB_TONES maps the tone to the kit's direction-free
# shader; the mask, the baked occlusion and the normals come from the kit as for every other face (each GLB vertex one
# kit vertex, the faces "smooth": a vertex Sculta split along a sharp edge stays split, so its smoothing groups hold).
# One folder of hub parts per unit; the parts more than one unit uses (headlamp, tow hook, tow eye, rear lamp, antenna) are in
# the shared folder (#198, the owner, 14 Dec 2026): hub_part(..., unit=SHARED).
SHARED = "_shared"


def hub_folder(unit):
    """The folder of `unit`'s hub parts: tools/sculta/units/<unit>/lod0/ (SHARED: the parts more than one unit uses)."""
    return os.path.join(kit.ROOT, "tools", "sculta", "units", unit, "lod0")


SCULTA_DIR = hub_folder("heavy")  # <part>.sculta + <part>.glb of the Bison's LOD0
HUB_TONES = {
    "paint": paint(), "paintclean": paint(grime=0.0, ao_lo=0.5), "canvas": paint(grime=0.0, ao_lo=0.5),
    "rubber": wheel_shader(TYRE), "hub": wheel_shader(HUB), "track": track_shader, "wheelsteel": wheel_shader(METAL),
    "roadwheel": wheel_shader(WHEEL_DISC),  # each road wheel's copy gets its own road_wheel_shader (tyre and disc by radius)
    "steel": metal(METAL), "steellight": metal(METAL_LIGHT), "grille": metal(GRILLE), "dark": metal(CAGE),
    "glass": glow(GLASS), "lamp": glow(LAMP), "rearlamp": glow(REAR_LAMP),
    "round": metal(hexc("#8a8770"), ao_lo=0.6),  # #201: the Beetle's mortar rounds
    "armsteel": metal(METAL_LIGHT, ao_lo=0.7), "rust": metal(hexc("#5b463a")),  # #449: the Lynx's suspension arms, its exhaust
}
_SCULTA = {}
_Y_UP_TO_Z_UP = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def sculta_part(name, folder=SCULTA_DIR):
    """The triangles of <folder>/<name>.glb (default tools/sculta/units/heavy/lod0/): [(material name, [Vector corners (Blender axes)], [(a, b, c)])]
    per primitive, every node's transform applied (Sculta's inst() copies are nodes sharing a mesh). Read once."""
    if (folder, name) in _SCULTA:
        return _SCULTA[folder, name]
    js, binc = kit.read_glb(os.path.join(folder, name + ".glb"))
    nodes = js["nodes"]

    def local(nd):
        if "matrix" in nd:
            m = nd["matrix"]
            return Matrix([[m[c * 4 + r] for c in range(4)] for r in range(4)])
        t = Matrix.Translation(Vector(nd.get("translation", (0, 0, 0))))
        qx, qy, qz, qw = nd.get("rotation", (0, 0, 0, 1))
        r = Quaternion((qw, qx, qy, qz)).to_matrix().to_4x4()
        sx, sy, sz = nd.get("scale", (1, 1, 1))
        sc = Matrix.Diagonal((sx, sy, sz, 1.0))
        return t @ r @ sc

    out = []

    def walk(i, parent):
        m = parent @ local(nodes[i])
        if "mesh" in nodes[i]:
            for prim in js["meshes"][nodes[i]["mesh"]]["primitives"]:
                mat = js["materials"][prim["material"]]["name"]
                pos = [(m @ Vector(p)) for p in kit.accessor_values(js, binc, prim["attributes"]["POSITION"])]
                if "indices" in prim:
                    idx = [v[0] for v in kit.accessor_values(js, binc, prim["indices"])]
                else:
                    idx = list(range(len(pos)))
                out.append((mat, pos, [tuple(idx[k:k + 3]) for k in range(0, len(idx), 3)]))
        for c in nodes[i].get("children", []):
            walk(c, m)

    for i in js["scenes"][js.get("scene", 0)]["nodes"]:
        walk(i, _Y_UP_TO_Z_UP)
    _SCULTA[folder, name] = out
    return out


def hub_part(g, name, at=(0.0, 0.0, 0.0), rot=None, scale=None, tones=None, hide=None, unit="heavy", drop=None):
    """Add one copy of the Sculta part `name` (from `unit`'s folder, hub_folder; SHARED for a shared part) to `g`: turned by the 3 x 3 Matrix `rot` (default none), scaled by `scale`
    (a number or (sx, sy, sz)), then moved to `at`. Each material "p<k>_<tone>" gives its faces _PART k and the shader
    HUB_TONES[tone] (`tones` may override a tone's shader for this copy, e.g. a road wheel's own position-bound
    shader). `hide`: a direction (model frame); the faces turned straight that way (within 18 degrees) are left out:
    the sides of wheels and links that face the hull, which no camera sees (a Sculta part is closed, watertight).
    `drop`: a function of a face's middle and its normal, both in the part's own frame; the faces it is true for are left out.
    Returns the triangles added."""
    m = rot if rot is not None else Matrix.Identity(3)
    if scale is not None:
        sc = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
        m = m @ Matrix.Diagonal(sc)
    c = Vector(at)
    mirror = m.determinant() < 0.0  # a mirrored copy: its triangles wound the other way round
    count = 0
    for mat, pos, tris in sculta_part(name, hub_folder(unit)):
        part_s, _, tone = mat.partition("_")
        part = int(part_s[1:])
        shader = (tones or {}).get(tone) or HUB_TONES[tone]
        world = [c + m @ p for p in pos]
        ids = [g.vert(p, part) for p in world]
        for a, b, d in tris:
            if drop is not None:
                fn = (pos[b] - pos[a]).cross(pos[d] - pos[a])
                if fn.length > 1e-12 and drop((pos[a] + pos[b] + pos[d]) / 3.0, fn.normalized()):
                    continue
            if mirror:
                b, d = d, b
            if hide is not None:
                fn = (world[b] - world[a]).cross(world[d] - world[a])
                if fn.length > 1e-12 and fn.normalized().dot(Vector(hide)) > 0.95:
                    continue
            g.tri(ids[a], ids[b], ids[d], shader, "smooth")
            count += 1
    return count


def wheel_tone(tone, dust, lo=0.5):
    """A tone of a hub model's wheels: `tone` with `dust` on the lower half, dark where the occlusion is deep."""
    return lambda c: mul3(kit.lerp3(tone, TRACK_MUD, dust * (1.0 - kit.smooth(0.1, 0.9, c.p.z))), kit.lerp(lo, 1.06, kit.smooth(0.08, 0.6, c.ao)))


HUB_WHEEL_SCALE = 0.9  # the wheel part has a radius of 0.6 m
HUB_WHEEL_TONES = {  # the tones of bomber_wheel_lod0, for every truck that has it
    "tyre": wheel_tone(hexc("#34322f"), 0.45), "tread": wheel_tone(hexc("#3b3935"), 0.55, 0.7), "rim": wheel_tone(hexc("#7b7f66"), 0.3, 0.6),
    "nut": wheel_tone(hexc("#a3a495"), 0.2, 0.75), "hole": wheel_tone(hexc("#1a1a18"), 0.0),
}


def _closed(q, tone):
    """A corner of the wheel part, moved so that nothing gapes where faces are left out, for no extra triangles: the inner tread blocks slope down to
    the tyre at the truck's side, the rim's lip lies level with the tyre's bead."""
    if tone == "tread" and q.y < -0.18:
        r = math.hypot(q.x, q.z)
        k = min(1.0, 0.571 / r)
        return Vector((q.x * k, max(q.y, -0.195), q.z * k))
    if tone == "rim" and q.y > 0.2125:
        return Vector((q.x, 0.2125, q.z))
    return q


def truck_wheels(geo, places, wheel_y, tones=HUB_WHEEL_TONES, scale=HUB_WHEEL_SCALE, closed=False):
    """A hub model's truck wheels (bomber_wheel_lod0) at `places` (x, height, ..), both sides, `wheel_y` out, without the faces inside them: the blocks'
    and nuts' undersides, the blocks' ends at the tyre's middle and on the truck's side, the rim's back in the tyre. The tyre's back stays (#479). `closed`: see _closed."""
    for mat, pos, tris in sculta_part("bomber_wheel_lod0", os.path.join(kit.ROOT, "tools", "sculta", "units", "bomber", "lod0")):
        tone = mat.partition("_")[2]
        keep = []
        for a, b, c in tris:
            n = (pos[b] - pos[a]).cross(pos[c] - pos[a])
            if n.length < 1e-9:
                continue
            n.normalize()
            m = (pos[a] + pos[b] + pos[c]) / 3.0
            r = math.hypot(m.x, m.z)
            out = (n.x * m.x + n.z * m.z) / max(r, 1e-6)  # 1: away from the axle
            inside = {"tread": out < -0.7 or n.y < -0.7 or n.y > 0.7 and m.y < 0.1, "nut": n.y < -0.7, "hole": n.y < 0.7, "rim": n.y < -0.7 or out > 0.7 and r > 0.36,
                      "tyre": out < -0.7 and r < 0.4 or n.y > 0.7 and r < 0.37}[tone]
            if not inside:
                keep.append((a, b, c))
        if closed:
            pos = [_closed(q, tone) for q in pos]
        for x, z, _r in places:
            for s in (1, -1):
                ids = [geo.vert(Vector((x + s * scale * q.x, s * (wheel_y + scale * q.y), z + scale * q.z)), 1) for q in pos]
                for a, b, c in keep:
                    geo.tri(ids[a], ids[b], ids[c], tones[tone], "smooth")


def cull(geo, node, reach=0.4, solid=0):
    """Drop the faces no one ever sees (atgm.py's rule): every ray from several points of the face hits the same node within `reach`; the
    wheels' inner sides; the undersides of small parts. Large undersides stay: the shadow pass draws the back faces. The first `solid` faces all stay: a body whose
    small undersides a low camera sees through."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    keep, dirs = [], kit._ao_dirs()
    for i, f in enumerate(geo.f):
        if i < solid:
            keep.append(i)
            continue
        n = paint_mask._face_normal(geo, i)
        p = [geo.v[k] for k in f]
        c = (p[0] + p[1] + p[2]) / 3.0
        area = (p[1] - p[0]).cross(p[2] - p[0]).length / 2
        part = int(round(geo.part[f[0]]))
        if part == 1 and node == "hull" and n.y * (1 if c.y > 0 else -1) < -0.9:
            continue
        if node == "hull" and n.z < -0.9 and area < 0.1 and c.z > 0.1:
            continue
        rot = n.to_track_quat("Z", "Y").to_matrix()
        spots = [c] + [c.lerp(q, t) for q in p for t in (0.5, 0.96)] + [p[a].lerp(p[(a + 1) % 3], 0.5).lerp(c, 0.04) for a in range(3)]
        if any(bvh.ray_cast(s + n * 0.004, rot @ d, reach)[0] is None for s in spots for d in dirs[::2]):
            keep.append(i)
    for name, per in (("f", 1), ("shader", 1), ("nmode", 1), ("cid", 1), ("uv", 3), ("uv2", 3)):
        old = getattr(geo, name)
        setattr(geo, name, [old[i * per + k] for i in keep for k in range(per)])
    used = sorted({k for f in geo.f for k in f})
    new = {k: i for i, k in enumerate(used)}
    geo.v, geo.part = [geo.v[k] for k in used], [geo.part[k] for k in used]
    geo.f = [tuple(new[k] for k in f) for f in geo.f]


# ---------------------------------------------------------------------------
# Heavy: a tracked battle tank
# ---------------------------------------------------------------------------

# running gear (x, z, r in the side plane): seven road wheels, the raised front idler, the rear
# drive sprocket; the belt's inner face wraps them, its pads touch the ground (z = 0)
HEAVY_BELT_Z = shapes.TRACK_THICK + shapes.TRACK_PAD  # the inner face of the bottom run
HEAVY_ROAD_R = 0.35
HEAVY_ROAD_SIDES = 11  # the road wheels' sides (near)
HEAVY_ROAD = [(2.45 - 4.9 * i / 6, HEAVY_BELT_Z + HEAVY_ROAD_R, HEAVY_ROAD_R) for i in range(7)]
HEAVY_IDLER = (3.2, 0.64, 0.27)
HEAVY_SPROCKET = (-3.18, 0.68, 0.31)
HEAVY_TRACK_W, HEAVY_TRACK_Y = 0.6, 1.44  # belt width, centre line (|y|)
HEAVY_SKIRT_LO, HEAVY_SKIRT_HI = 0.7, 1.36  # skirt bottom and top


def heavy_hull_sections(s):
    """The hull as one loft along x: a T-shaped section (the narrow lower hull between the
    tracks, the sponsons over them, the deck), the top edges chamfered. Rings rear to nose:
    (x, belly z, sponson underside z, top z, half width)."""
    hw_low, b = 1.1, 0.09
    rows = [
        (-3.58, 0.68, 1.1, 1.32, 1.7),   # the rear plate's top edge
        (-3.5, 0.62, 1.06, 1.42, 1.78),
        (-2.9, 0.36, 1.06, 1.42, 1.78),  # the belly rises to the rear plate
        (1.9, 0.36, 1.06, 1.42, 1.78),   # the deck's front edge
        (2.02, 0.36, 1.05, 1.38, 1.78),  # chamfer into the glacis
        (2.75, 0.38, 1.02, 1.17, 1.78),
        (3.4, 0.7, 0.96, 1.0, 1.76),     # the glacis meets the nose plate
        (3.58, 0.8, 0.88, 0.93, 1.7),    # the nose
    ]
    sections = []
    for x, z_lo, z_sp, z_top, w in rows:
        half = [(hw_low, z_lo), (hw_low, z_sp), (w, z_sp), (w, z_top - b), (w - b, z_top)]
        ring = [(0.0, z_lo)] + half + [(0.0, z_top)] + [(-y, z) for y, z in reversed(half)]
        sections.append([Vector((x, y, z)) for y, z in ring])
    # ring vertices: 0 belly centre, 1-5 the +y half, 6 the top centre, 7-11 the -y half; the
    # chamfer bands (4-5, 7-8) are round, every other lengthwise edge sharp
    crease = {0, 1, 2, 3, 6, 9, 10, 11}
    return sections, crease


def heavy_hull(s, far, hub=False, mid=False):
    """`mid` (#252, the medium level): the near hull without what is under two pixels at 80 to 140 m: no pads on the belts, each wheel its
    outer face only, one skirt plate a side, a box for each lamp, no tow bar."""
    g = Geo()
    pt = paint()
    hw = s["width"] / 2
    sections, crease = heavy_hull_sections(s)
    if far:  # without the chamfer rings at the rear plate's top and the glacis' top
        sections = [sections[k] for k in (1, 2, 3, 5, 6, 7)]
    loft_bands(g, sections, P_HULL, pt, soft=() if far else (0, 3, 4), crease=crease)
    if hub:  # #196: the hub's running gear: Sculta's wheels and a track of single links all round
        heavy_hub_running_gear(g, closed=True, trim=True)
    else:
        # the tracks: a belt round the wheels; links on the run that shows under the skirts
        circles = [HEAVY_IDLER, HEAVY_SPROCKET] + HEAVY_ROAD
        if far or mid:
            drop = shapes.TRACK_PAD  # no pads: the belt itself stands on the ground
            circles = [(x, z - drop, r) for x, z, r in circles]
        path = convex_path(circles, TAU / (6 if far else 10 if mid else 12))
        for side in (1, -1):
            y = side * HEAVY_TRACK_Y
            shapes.track_run(g, path, HEAVY_TRACK_W, 0.33, P_TRACK, track_shader, links=not (far or mid), y=y,
                             pads_below=HEAVY_SKIRT_LO - 0.15)
            # far, medium: each wheel just its outer face, a disc (far 8 sides, medium 10)
            ax = Vector((0.0, side, 0.0))
            idler, sprocket, road = circles[0], circles[1], circles[2:]
            for x, z, r in road:
                shapes.wheel(g, (x, y, z), ax, r, 0.46, 8 if far else 10 if mid else HEAVY_ROAD_SIDES, P_TRACK, road_wheel_shader(x, z, r, WHEEL_DISC), rim=0.78,
                             hub=0.32, face_only=far or mid)
            x, z, r = idler
            shapes.wheel(g, (x, y, z), ax, r, 0.44, 8, P_TRACK, wheel_shader(METAL), rim=0.6, hub=0.35, face_only=far or mid)
            x, z, r = sprocket
            shapes.wheel(g, (x, y, z), ax, r, 0.44, 8 if far else 10, P_TRACK, wheel_shader(METAL), rim=0.85, hub=0.4, face_only=far or mid)
    # side skirts in panels hung from the sponsons, their tops along the hull's edge; the front
    # panel thicker (add-on armour), its top following the glacis, its bottom raked up over the idler
    lo, hi = HEAVY_SKIRT_LO, HEAVY_SKIRT_HI
    xs = [-3.52, -2.15, -0.78, 0.59, 1.96]
    for side in (1, -1):
        for i in range(len(xs) - 1):
            if (far or mid) and i:
                continue  # one plate the length of the four panels
            xa, xb = xs[i] + (0.0 if i == 0 else 0.02), (xs[-1] if far or mid else xs[i + 1]) - 0.02
            side_plate(g, [(xa, lo), (xb, lo), (xb, hi), (xa, hi)], side * hw, 0.07, 0.035, P_HULL, pt, far)
        side_plate(g, [(1.98, lo), (3.42, lo + 0.14), (3.42, 0.95), (2.75, 1.11), (2.02, 1.32), (1.98, 1.32)],
                   side * hw, 0.13, 0.045, P_HULL, pt, far)
    # the number plate on the rear plate; the engine deck's and the rear plate's grilles, the
    # driver's hatch, panel seams and bolt rows are painted in the mask (paint_mask.HEAVY_GRILLES,
    # _heavy_marks), not modelled
    number_plate(g, (-3.5 if far else -3.58, 0.0, 1.0), (-1.0, 0.0, 0.0), 0.34, P_HULL, pt)  # far: no rear chamfer ring
    # #111 (the owner): the big tactical number on the "bonnet", the glacis ahead of the turret, facing up for the game
    # camera (the barrel crosses it between the digits); read from the front on lod0 to lod2 (#198, the owner, 14 Dec 2026),
    # still from the rear on the lod3 (`far`; the owner, 20 Dec 2026)
    number_plate(g, (2.4, 0.0, 1.272), (0.29, 0.0, 1.0), 0.6, P_HULL, pt, right=(0.0, -1.0 if far else 1.0, 0.0))
    if far:
        return g
    if hub:
        heavy_hub_hull_fittings(g)
        return g
    fit = paint(grime=0.0)
    if mid:  # the lamps (they are bright dots), the stowage boxes on the rear deck corners (they are in the outline); no towing bar
        for side in (1, -1):
            box_at(g, (3.43, side * 1.38, 1.05), (0.16, 0.22, 0.14), P_METAL, glow(LAMP))
            box_at(g, (-3.6, side * 1.48, 1.22), (0.05, 0.18, 0.1), P_METAL, glow(REAR_LAMP))
            box_at(g, (-3.0, side * 1.5, 1.58), (0.9, 0.42, 0.32), P_FIT, fit)
        return g
    # lamps: front on the nose corners, rear on the rear plate; a towing bar
    for side in (1, -1):
        box_at(g, (3.43, side * 1.38, 1.05), (0.16, 0.22, 0.14), P_METAL, glow(LAMP))
        box_at(g, (-3.6, side * 1.48, 1.22), (0.05, 0.18, 0.1), P_METAL, glow(REAR_LAMP))
    box_at(g, (-3.62, 0.0, 0.74), (0.1, 1.2, 0.12), P_METAL, metal(METAL))
    # stowage boxes on the rear deck corners
    for side in (1, -1):
        shapes.bevel_box(g, (-3.0, side * 1.5, 1.58), (0.9, 0.42, 0.32), P_FIT, fit, bevel=0.04)
    return g


HEAVY_LINK_PITCH = 0.33  # the track's pitch (the near model's pads'); the hub's links are tools/sculta/units/heavy/lod0/track_link
_FACE_BACK = Matrix.Rotation(math.pi, 3, "Z")  # a Sculta part facing +X (or +Y) turned to face -X (-Y)


def track_places(circles, pitch):
    """Where the single links of a hub track lie: ([(middle, 3 x 3 Matrix)], step), all round the belt path about `circles`, one
    every `pitch` stretched to `step`, so that a whole number fits. A link's X runs along the track, Y across, Z outward."""
    path = convex_path(circles, TAU / 24)
    pts = [Vector((x, 0.0, z)) for x, z in path]
    n = len(pts)
    area = sum(pts[i].x * pts[(i + 1) % n].z - pts[(i + 1) % n].x * pts[i].z for i in range(n))
    turn = 1.0 if area > 0.0 else -1.0
    seg = [(pts[(i + 1) % n] - pts[i]).length for i in range(n)]
    total = sum(seg)
    links = int(round(total / pitch))
    step = total / links

    def at_length(d):
        """The point `d` metres round the path from its first point."""
        d %= total
        i = 0
        while d > seg[i]:
            d -= seg[i]
            i += 1
        return pts[i] + (pts[(i + 1) % n] - pts[i]) * (d / seg[i])

    out_ = []
    for k in range(links):
        # the link spans the chord between the path's points half a pitch either side of its middle: on a bend
        # it cuts the corner, as a real link does, and its ground face never dips below the ground
        a, b = at_length(k * step), at_length((k + 1) * step)
        t = (b - a).normalized()
        out = Vector((t.z, 0.0, -t.x)) * turn  # the run's outward normal in the side plane
        # the link's X along the run, Y across, Z outward (Y x Z: always right-handed)
        out_.append(((a + b) / 2, Matrix(((out.z, 0.0, out.x), (0.0, 1.0, 0.0), (-out.x, 0.0, out.z)))))
    return out_, step


def heavy_hub_running_gear(g, road=HEAVY_ROAD, idler=HEAVY_IDLER, sprocket=HEAVY_SPROCKET, track_y=HEAVY_TRACK_Y, track_w=HEAVY_TRACK_W, pitch=HEAVY_LINK_PITCH, closed=False, trim=False):
    """#196: the hub model's running gear, both sides: seven road wheels (Sculta road_wheel: the tyre and the dished
    disc coloured by road_wheel_shader, a hub with bolts), the front idler with spokes, the toothed rear sprocket, and
    the track as single links (Sculta track_link: a shoe and a guide horn) all round the near model's belt path, one every
    pitch (HEAVY_LINK_PITCH, stretched to fit the path a whole number of times), each square to the run. Another unit's gear
    (the Viper on the Lynx's, #326: atgm.py): its own circles, track and pitch, the same parts scaled to them.
    `closed` (#458, the Viper; #479, the Bison and
    the Gecko: they show their gear from inside): keep the faces turned to the hull too. `trim`: leave out those buried inside a wheel, for a
    builder that culls none itself (the Bison)."""
    wide = track_w / HEAVY_TRACK_W

    def fit(r, own):  # a wheel part of radius `own` scaled to r
        return (r / own, wide, r / own)

    def buried(behind, ring=None):  # the backs inside the wheel: turned to the hull, in front of `behind` (the part's own y), not the toothed ring's at `ring`
        return (lambda p, n: n.y < -0.9 and p.y > behind and (ring is None or abs(p.y - ring) > 0.005)) if trim else None

    places, step = track_places([idler, sprocket] + road, pitch)
    for side in (1, -1):
        y = side * track_y
        face = None if side > 0 else _FACE_BACK
        inward = None if closed else (0.0, -side, 0.0)  # the faces turned to the hull: no one sees them
        for x, z, r in road:  # the tyre from the rim's lip out (0.81-0.82 r: tools/sculta/units/heavy/lod0/road_wheel)
            hub_part(g, "road_wheel", (x, y, z), face, fit(r, HEAVY_ROAD_R), tones={"roadwheel": road_wheel_shader(x, z, r, WHEEL_DISC, edge=(0.81, 0.82))},
                     hide=inward, drop=buried(-0.2))
        x, z, r = idler
        hub_part(g, "idler", (x, y, z), face, fit(r, HEAVY_IDLER[2]), hide=inward, drop=buried(-0.05))
        x, z, r = sprocket
        hub_part(g, "sprocket", (x, y, z), face, fit(r, HEAVY_SPROCKET[2]), hide=inward, drop=buried(-0.17, ring=0.14))
        for p, m in places:
            hub_part(g, "track_link", (p.x, y, p.z), m, scale=(step / HEAVY_LINK_PITCH, wide, 1.0), hide=inward)


def heavy_hub_hull_fittings(g):
    """#196: the hub model's fittings on the hull (Sculta parts), in place of the near model's lamp boxes and towing bar:
    a headlamp with its guard on each nose corner, two tow hooks on the nose and two heavy towing eyes (tow_eye, #206) on the rear plate, a rear lamp each
    side and an exhaust silencer either side under the rear grilles; the near model's stowage boxes on the rear deck."""
    down, fore, aft = (0.0, 0.0, -1.0), (1.0, 0.0, 0.0), (-1.0, 0.0, 0.0)  # `hide`: the faces against the hull
    for side in (1, -1):
        hub_part(g, "headlamp", (3.36, side * 1.38, 0.99), hide=down, unit=SHARED)
        hub_part(g, "tow_hook", (3.56, side * 0.62, 0.86), hide=aft, unit=SHARED)
        hub_part(g, "tow_eye", (-3.58, side * 0.42, 0.78), _FACE_BACK, hide=fore, unit=SHARED)  # #206: the heavy towing eye on the rear points
        hub_part(g, "rear_lamp", (-3.58, side * 1.48, 1.2), _FACE_BACK, hide=fore, unit=SHARED)
        hub_part(g, "exhaust", (-3.58, side * 0.84, 0.79), _FACE_BACK, scale=(1.0, 1.0, 0.8), hide=fore)
    fit = paint(grime=0.0)
    for side in (1, -1):
        shapes.bevel_box(g, (-3.0, side * 1.5, 1.58), (0.9, 0.42, 0.32), P_FIT, fit, bevel=0.04)


def heavy_turret_outline():
    """The turret seen from above, (x, y) from the turret ring, counter-clockwise from the front
    centre: a recess for the mantlet between two wedge plates, the cheeks raked back, long sides,
    the bustle's chamfered corners."""
    half = [(1.32, 0.36), (1.98, 0.44), (0.95, 1.3), (-1.4, 1.34), (-1.86, 1.08)]
    return [(1.32, 0.0)] + half + [(-1.94, 0.0)] + [(x, -y) for x, y in reversed(half)]


def wedge_turret_shell(g, tx, z0, z1, b, pt, sx=1.0, sy=1.0):
    """The Bison's turret (heavy_turret_outline scaled `sx` along x and `sy` along y, about the ring at x `tx`) as one loft
    from `z0` to `z1`: an undercut foot, the vertical sides, the wedge's roof sloping down to two tips beside the mantlet's
    recess (its front pulled back 0.98 sx at the tips), the roof and the foot bevelled `b` (soft). Shared by the Bison and
    the Lynx (its smaller cousin, the same angular face). Returns the scaled outline."""
    outline = [(sx * x, sy * y) for x, y in heavy_turret_outline()]
    x_w, span = 0.9 * sx, 1.08 * sx  # the wedge plates start at x_w, reach their tips span further on

    def plan(wedge):
        """The outline with the wedge's front pulled back by `wedge` at its tips (its roof slopes
        down to them)."""
        return [(x - wedge * (x - x_w) / span if x > x_w else x, y) for x, y in outline]

    def ring(z, pts, grow=0.0):
        return [Vector((tx + x, y, z)) for x, y in offset2d(pts, grow)]

    flat, top = plan(0.0), plan(0.98 * sx)
    sections = [ring(z0, flat, -b), ring(z0 + b, flat), ring(z1 - b, top, -0.02), ring(z1, top, -b - 0.02)]
    loft_bands(g, sections, P_TURRET, pt, soft=(0, 2))
    return outline


def wedge_side_logos(g, tx, outline, z0, z1, b, xl, zc, size, pt):
    """A logo plate `size` square on both long sides of a wedge_turret_shell (from its `outline`), centred `xl` from the
    ring along x and `zc` up: the side's face there is the outline's long edge, leaning in 2 cm from the foot's ring to the
    roof's."""
    (ax, ay), (bx, by) = outline[3], outline[4]
    lean = 0.02 / (z1 - z0 - 2 * b)
    y_face = ay + (by - ay) * (xl - ax) / (bx - ax) - 0.02 * (zc - z0 - b) / (z1 - z0 - 2 * b)
    for side in (1, -1):
        # the face's normal: off +-y by the outline edge's angle in plan, tilted up by the lean
        logo_plate(g, (tx + xl, side * y_face, zc), ((by - ay) / (ax - bx), side, lean), size, P_TURRET, pt)


def heavy_turret(s, far, ring_p, hub=False, mid=False):
    g = Geo()
    tx, deck, h = ring_p.x, s["deck"], s["turret_h"]
    pt = paint(grime=0.0, ao_lo=0.5)
    z0, z1 = deck + 0.02, deck + h
    b = 0.08  # the bevel round the roof and the foot
    # one loft: an undercut foot, the vertical sides, the wedge's sloping roof, the bevelled roof
    outline = wedge_turret_shell(g, tx, z0, z1, b, pt)
    _, gun_p, _ = pivots(s)
    # the mantlet in the wedge's recess, round the gun's root
    if far or mid:
        box_at(g, (gun_p.x + 0.12, 0.0, gun_p.z), (0.56, 0.66, 0.52), P_TURRET, pt)
    else:
        shapes.bevel_box(g, (gun_p.x + 0.12, 0.0, gun_p.z), (0.56, 0.66, 0.52), P_TURRET, pt, bevel=0.07)
    # stowage round the back: a basket across the bustle, long boxes on the rear sides
    fit = paint(grime=0.0, ao_lo=0.5)
    bx = tx - 2.1
    if hub:  # #196: an open basket of bars with the stowage in it, hung off the bustle's rear face (x -1.94 from the ring)
        hub_part(g, "bustle_basket", (tx - 1.94, 0.0, z0 + 0.06), hide=(1.0, 0.0, 0.0))
        for side in (1, -1):
            shapes.bevel_box(g, (tx - 1.1, side * 1.43, z0 + 0.38), (1.0, 0.2, 0.42), P_FIT, fit, bevel=0.03)
    elif far or mid:
        box_at(g, (bx, 0.0, z0 + 0.32), (0.32, 1.9, 0.52), P_FIT, fit)
        if mid:
            for side in (1, -1):
                box_at(g, (tx - 1.1, side * 1.43, z0 + 0.38), (1.0, 0.2, 0.42), P_FIT, fit)
    else:
        shapes.bevel_box(g, (bx, 0.0, z0 + 0.32), (0.32, 1.9, 0.52), P_FIT, fit, bevel=0.05)
        for side in (1, -1):
            box_at(g, (tx - 1.1, side * 1.43, z0 + 0.38), (1.0, 0.2, 0.42), P_FIT, fit)
    # two whip antennas at the back corners (kept on the far model: they set its height)
    for side in (1, -1):
        if hub:  # #196: a round base with a spring, the mast as tall as the near model's (Sculta antenna)
            hub_part(g, "antenna", (tx - 1.55, side * 0.95, z1), hide=(0.0, 0.0, -1.0), unit=SHARED)
        else:
            whip(g, tx - 1.55, side * 0.95, z1, s["antenna"])
    # #111 (the owner): the side's logo big on the turret: on the roof behind the hatches (kept on the far model) and on
    # both sides between the side boxes and the cheeks; the number is on the glacis (heavy_hull)
    logo_plate(g, (tx - 1.1, 0.0, z1), UP, 1.35, P_TURRET, pt, right=(0.0, -1.0, 0.0))  # #174: 1.1 m before
    wedge_side_logos(g, tx, outline, z0, z1, b, 0.18, z0 + 0.4, 0.58, pt)
    if far:
        return g
    if mid:  # the sights as plain boxes; the hatches (24 cm across at 6 px a metre) are painted in the mask, as lines
        box_at(g, (tx + 0.45, 0.72, z1 + 0.2), (0.42, 0.34, 0.4), P_TURRET, pt)
        box_at(g, (tx + 0.7, -0.75, z1 + 0.06), (0.4, 0.3, 0.16), P_TURRET, pt)
        box_at(g, (tx + 0.665, 0.72, z1 + 0.27), (0.02, 0.26, 0.14), P_METAL, glow(GLASS))
        box_at(g, (tx + 0.905, -0.75, z1 + 0.08), (0.02, 0.22, 0.08), P_METAL, glow(GLASS))
        for y in (0.4, -0.38):  # the hatches: a ten-sided drum each
            shapes.tube(g, (tx - 0.1, y, z1), (tx - 0.1, y, z1 + 0.08), 0.3, 10, P_TURRET, pt)
        return g
    if hub:  # #196: the sights, the hatches and the smoke dischargers as Sculta parts, on the near model's places
        down = (0.0, 0.0, -1.0)  # `hide`: the faces on the roof
        hub_part(g, "sight_commander", (tx + 0.45, 0.72, z1), hide=down)
        hub_part(g, "sight_gunner", (tx + 0.7, -0.75, z1), hide=down)
        hub_part(g, "hatch_commander", (tx - 0.1, 0.4, z1), hide=down)
        hub_part(g, "hatch_loader", (tx - 0.1, -0.38, z1), hide=down)
        for side in (1, -1):  # a bank of four each side of the roof's front, pointing forward and out
            hub_part(g, "smoke_discharger", (tx + 0.75, side * 1.05, z1), Matrix.Rotation(side * math.radians(50), 3, "Z"), hide=down)
        return g
    # the commander's sight (a tall box, front left), the gunner's sight (right), two hatches
    shapes.bevel_box(g, (tx + 0.45, 0.72, z1 + 0.2), (0.42, 0.34, 0.4), P_TURRET, pt, bevel=0.05)
    box_at(g, (tx + 0.665, 0.72, z1 + 0.27), (0.02, 0.26, 0.14), P_METAL, glow(GLASS))
    shapes.bevel_box(g, (tx + 0.7, -0.75, z1 + 0.06), (0.4, 0.3, 0.16), P_TURRET, pt, bevel=0.04)
    box_at(g, (tx + 0.905, -0.75, z1 + 0.08), (0.02, 0.22, 0.08), P_METAL, glow(GLASS))
    for y in (0.4, -0.38):  # #174: 25 cm further forward than before, for the bigger logo behind them
        shapes.wheel(g, (tx - 0.1, y, z1 + 0.04), UP, 0.3, 0.08, 12, P_TURRET, pt, rim=0.82, hub=0.45)
    return g  # the roof's vent grille is painted in the mask (paint_mask.HEAVY_GRILLES)


def heavy_gun(s, far, gun_p, hub=False, mid=False):
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.55)
    n = 8 if far else 24 if hub else 10 if mid else 12
    z = gun_p.z
    x0 = gun_p.x - 0.05
    tip = gun_p.x + s["barrel"]

    def rings(x_r):
        return [[Vector((x, math.cos(TAU * i / n) * r, z + math.sin(TAU * i / n) * r)) for i in range(n)] for x, r in x_r]

    # the barrel: a thick root out of the mantlet, tapering into the long tube
    if far:
        shapes.tube(g, (x0, 0.0, z), (x0 + 0.6, 0.0, z), 0.18, n, P_GUN, pt)
        shapes.tube(g, (x0 + 0.6, 0.0, z), (tip, 0.0, z), 0.12, n, P_GUN, pt)
        return g
    shapes.loft(g, rings([(x0, 0.19), (x0 + 0.55, 0.17), (x0 + 0.7, 0.125)]), P_GUN, pt, crease=set())
    shapes.tube(g, (x0 + 0.68, 0.0, z), (tip - 0.16 if hub else tip, 0.0, z), 0.115, n, P_GUN, pt)  # hub: short of the bore
    # the fume extractor a little past half way, and a muzzle reference collar at the tip
    fume = x0 + (tip - x0) * 0.5
    shapes.loft(g, rings([(fume - 0.3, 0.118), (fume - 0.18, 0.165), (fume + 0.18, 0.165), (fume + 0.28, 0.118)]), P_GUN, pt,
                close_ends=False, crease=set())
    if hub:  # #196: the muzzle collar open at the tip: a rim round a dark bore (the muzzle point is the bore's centre)
        shapes.loft(g, rings([(tip - 0.22, 0.118), (tip - 0.2, 0.13), (tip, 0.13), (tip, 0.062), (tip - 0.15, 0.062)]),
                    P_GUN, pt, close_ends=False, crease=set())
        shapes.revolve(g, (tip - 0.15, 0.0, z), (1.0, 0.0, 0.0), [(0.062, 0.0), (0.0, 0.0)], n, P_METAL, metal(CAGE), cap_top=False)
        return g
    shapes.loft(g, rings([(tip - 0.22, 0.118), (tip - 0.18, 0.13), (tip, 0.13)]), P_GUN, pt, crease=set())
    return g


# ---------------------------------------------------------------------------
# Light: an eight-wheeled armoured car
# ---------------------------------------------------------------------------

LIGHT_WHEEL_R, LIGHT_WHEEL_W = 0.5, 0.36
LIGHT_WHEEL_Y = 1.24  # the wheels' centre line (|y|): outer faces at 1.42, flush with the hull side
LIGHT_WHEELS_X = tuple(-1.74 + 1.16 * i for i in range(4))  # four axles evenly spaced, as on the sheet
LIGHT_SIDE = 1.42  # the upper hull's half width at the ledge, covering the wheels (seen from above)
LIGHT_TYRE_SIDES = 26  # the tyres' sides (near): the triangles freed by painting the small detail
LIGHT_GRILLE = ((2.78, 0.0, 1.26), (0.04, 1.2, 0.18))  # the front grille on the nose plate: centre, size (paint_mask)
# #198: the hub's side skirt (Sculta side_skirt): its inner face's |y|, its top z (the hub hull side's bottom edge), its wells'
# axle z, and how far the near side leans in from z 0.95 to its top (0.05 * 0.25 / 0.8): its outer face (y 1.404) is flush with it
LIGHT_HUB_SKIRT = (1.0, 1.2, 0.5, 0.015625)
LIGHT_HUB_SKIRT_FRONT = 2.27  # the x where the skirt and the hub hull's bottom edge start to narrow to the nose (x 2.78)
LIGHT_HUB_ANTENNA = (0.12 + 1.45) / (0.27 + 1.4)  # #198: the shared antenna (1.67 m) scaled to the near whip's height
LIGHT_GLACIS_LEAN = math.atan(0.322)  # #198: the glacis' slope (its number plate's normal (0.322, 0, 1))


def LIGHT_GLACIS_Z(x):
    """#198: the glacis' top at `x` (the deck's front edge x 1.25 at z 1.95, sloping 0.322 down to the nose)."""
    return 1.95 - 0.322 * (x - 1.25)


def wheel_lift(r, n, side):
    """The axle height that sets the lowest vertex of an n-sided shapes.wheel (axle along side * y)
    on the ground."""
    _, u, w = shapes._basis(Vector((0.0, side, 0.0)))
    return r * max(-(u.z * math.cos(TAU * i / n) + w.z * math.sin(TAU * i / n)) for i in range(n))


def tyre_shader(x, z, r, rim, disc=HUB):
    """A tyre on an axle along y through (x, z): rubber down to `rim` * r, a steel wheel disc
    inside, mud caked on the lower half."""

    def sh(c):
        d = math.hypot(c.p.x - x, c.p.z - z)
        col = lerp3(disc, TYRE, smooth(0.9 * rim * r, 1.02 * rim * r, d))
        col = lerp3(TRACK_MUD, col, smooth(0.05, 0.45, c.p.z))
        return mul3(col, lerp(0.7, 1.08, smooth(0.08, 0.6, c.ao)))

    return sh


def light_tyre_buried(p, n):
    """#441: a face of Sculta's `tyre` buried in its turned shape: under a tread block, behind a wheel nut or behind the drum."""
    d = math.hypot(p.x, p.z)
    under_block = 0.44 < d < 0.462 and (n.x * p.x + n.z * p.z) / d < -0.95
    behind_nut = n.y < -0.95 and d < 0.2 and p.y > 0.0
    behind_drum = n.y > 0.95 and p.y < -0.15 and d < 0.3
    return under_block or behind_nut or behind_drum


def light_tyre_shader(x, z, r, rim):
    """#441: tyre_shader for the hub's tyre, whose inner side is all rubber (its steel is the drum on it)."""
    sh = tyre_shader(x, z, r, rim)
    inner = tyre_shader(x, z, r, rim, disc=TYRE)
    return lambda c: (inner if abs(c.p.y) < LIGHT_WHEEL_Y - 0.17 else sh)(c)


def light_hull_sections(hub=False):
    """The hull as one loft along x, rear to nose: a V-shaped lower hull between the wheels (a
    flat keel, plates rising to the V's corners), a ledge over the wheels, sides leaning in a
    little, the top edges chamfered (soft). Ahead of the deck the rings are skewed: the belly
    still runs on (the lower nose plate rises from it), the top already slopes down the long
    glacis to a narrower nose. Rows: (x of the lower, ledge and upper vertices, belly z, keel half
    width, V corner half width and z, ledge z, side half width, side top z, top z)."""
    b = 0.13  # the top chamfer
    w = LIGHT_SIDE
    rows = [
        ((-2.8, -2.8, -2.8), 0.8, 0.5, 0.97, 1.0, 1.0, w - 0.05, 1.7, 1.9),  # the rear plate's chamfer ring
        ((-2.74, -2.74, -2.74), 0.74, 0.5, 1.0, 0.96, 0.97, w, 1.75, 1.95),
        ((-2.25, -2.25, -2.25), 0.48, 0.5, 1.0, 0.92, 0.95, w, 1.75, 1.95),  # the belly drops behind the rear wheels
        ((1.25, 1.25, 1.25), 0.48, 0.5, 1.0, 0.92, 0.95, w, 1.75, 1.95),  # the deck's front edge
        ((1.75, 2.0, 2.15), 0.48, 0.5, 1.0, 0.92, 0.95, w, 1.46, 1.66),  # the belly ends, the glacis runs on
        ((2.78, 2.78, 2.78), 1.1, 0.45, 0.8, 1.14, 1.18, 1.05, 1.38, 1.46),  # the nose
    ]
    if hub:  # #198: the side's bottom edge up at the side skirt's top, the V corner under it: the skirt (its wheel wells) fills below
        rows = [r[:4] + ((LIGHT_HUB_SKIRT[1] - 0.05, LIGHT_HUB_SKIRT[1]) if k < 5 else r[4:6]) + r[6:] for k, r in enumerate(rows)]
        # the bottom edge full width past the front wheel's lip (x 2.25), then in to the nose: the skirt's front follows it
        rows[4] = ((rows[4][0][0], LIGHT_HUB_SKIRT_FRONT, rows[4][0][2]),) + rows[4][1:]
    sections = []
    for k, ((xl, xm, xt), zb, kw, vw, zv, zl, ws, zs, zt) in enumerate(rows):
        # hub: the side's bottom edge on the near side's plane (it leans in 5 cm from z 0.95 to 1.75), so its plates fit
        wl = ws - (LIGHT_HUB_SKIRT[3] if hub and k < 5 else 0.0)
        half = [(xl, kw, zb + 0.03), (xl, vw, zv), (xm, wl, zl), (xt, ws - 0.05, zs), (xt, ws - 0.05 - b, zt)]
        ring = [(xl, 0.0, zb)] + half + [(xt, 0.0, zt)] + [(x, -y, z) for x, y, z in reversed(half)]
        sections.append([Vector(p) for p in ring])
    # ring vertices: 0 keel centre, 1-5 the +y half, 6 the top centre, 7-11 the -y half; the top
    # chamfer bands (4-5, 7-8) round, every other lengthwise edge sharp
    crease = {0, 1, 2, 3, 6, 9, 10, 11}
    return sections, crease


def light_hub_tyre_z():
    """#198: the hub tyre's axle height: its lowest point (a tread block) on the ground."""
    return -min(p.z for _, pos, _ in sculta_part("tyre", hub_folder("light")) for p in pos)


def light_hull(s, far, mid=False, hub=False):
    """`mid` (#252, medium): the near hull with plain 14-sided drums for tyres, boxes for the pouches and the mast head, no door lamps
    or grille frame (painted in the mask or too small). `hub` (#198): the hub level, the near hull with Sculta's parts
    (tools/sculta/units/light/lod0/ and the shared ones) in place of the tyres, the pouch racks, the mast, the antennas, the
    lamps and the vision blocks, a side skirt with a wheel well over each tyre, tow hooks on the nose and tow eyes on the rear plate."""
    g = Geo()
    deck = s["deck"]
    pt = paint()
    fit = paint(grime=0.0, ao_lo=0.5)
    # eight big tyres, four a side evenly spaced (far: each a plain 10-sided drum, its tread and
    # faces only: the budget has room, and a flat disc alone reads as a sticker beside the hull)
    r, n = LIGHT_WHEEL_R, 10 if far else 14 if mid else LIGHT_TYRE_SIDES
    for side in (1, -1):
        z = wheel_lift(r, n, side)
        if hub:  # #198: Sculta's tyre (40 sides, tread blocks, wheel nuts) in a wheel well of the side skirt, a lip round each
            z = light_hub_tyre_z()
            yi, _, zw, _ = LIGHT_HUB_SKIRT
            hub_part(g, "side_skirt", (0.0, side * yi, 0.0), None if side > 0 else Matrix.Diagonal((1.0, -1.0, 1.0)), unit="light")
            for x in LIGHT_WHEELS_X:
                hub_part(g, "tyre", (x, side * LIGHT_WHEEL_Y, z), None if side > 0 else _FACE_BACK,
                         tones={"tyre": light_tyre_shader(x, z, r, 0.64)}, unit="light", drop=light_tyre_buried)
                hub_part(g, "wheel_arch", (x, side * (LIGHT_SIDE - LIGHT_HUB_SKIRT[3]), zw), hide=(0.0, -side, 0.0), unit="light")
            continue
        for x in LIGHT_WHEELS_X:
            y, sh = side * LIGHT_WHEEL_Y, tyre_shader(x, z, r, 0.62)
            if far or mid:
                hw = side * LIGHT_WHEEL_W / 2
                shapes.tube(g, (x, y - hw, z), (x, y + hw, z), r, n, P_TRACK, sh)
            else:
                shapes.wheel(g, (x, y, z), Vector((0.0, side, 0.0)), r, LIGHT_WHEEL_W, n, P_TRACK, sh, rim=0.62, hub=0.3)
    sections, crease = light_hull_sections(hub)
    loft_bands(g, sections, P_HULL, pt, soft=() if far else (0,), crease=crease)
    w = LIGHT_SIDE
    # stowage on the rear half of each side: a long rack of pouches high up, boxes under it; bags
    # on the rear corners
    for side in (1, -1):
        if hub:  # #198: the rack of seven pouches with flaps (Sculta pouch_rack), the boxes under it
            hub_part(g, "pouch_rack", (-1.2, side * w, 1.62), None if side > 0 else _FACE_BACK, hide=(0.0, -side, 0.0), unit="light")
        if far:
            box_at(g, (-1.2, side * (w + 0.03), 1.5), (2.0, 0.14, 0.44), P_FIT, fit)
        elif mid:
            box_at(g, (-1.2, side * (w + 0.02), 1.62), (2.0, 0.12, 0.2), P_FIT, fit)
            for k in range(3):
                box_at(g, (-2.0 + 0.62 * k, side * (w + 0.04), 1.34), (0.56, 0.13, 0.26), P_FIT, fit)
        else:
            if not hub:
                shapes.bevel_box(g, (-1.2, side * (w + 0.02), 1.62), (2.0, 0.12, 0.2), P_FIT, fit, bevel=0.03)
            for k in range(3):
                shapes.bevel_box(g, (-2.0 + 0.62 * k, side * (w + 0.04), 1.34), (0.56, 0.13, 0.26), P_FIT, fit, bevel=0.03)
        (box_at if far or mid else shapes.bevel_box)(g, (-2.55, side * (w + 0.06), 1.46), (0.42, 0.12, 0.5), P_FIT, fit,
                                                     **({} if far or mid else {"bevel": 0.04}))
    # the sensor mast on the deck behind the turret, left: a round post with a box head
    mx, my, mh = s["turret_x"] - 0.95, 0.78, s["mast"]
    head_z = deck + 0.1 + mh + 0.15
    mast_sh = metal(METAL_LIGHT, ao_lo=0.85)  # a thin post: the occlusion floor raised, or it reads black
    if hub:  # #198: Sculta's sensor_mast (base, two posts, a clamp, a coiled cable, the head with glass, hood and cap)
        hub_part(g, "sensor_mast", (mx, my, deck), hide=-UP, unit="light")
    elif far:
        box_at(g, (mx, my, deck + 0.1 + mh / 2), (0.12, 0.12, mh + 0.2), P_METAL, mast_sh)
        box_at(g, (mx, my, head_z), (0.34, 0.34, 0.3), P_METAL, mast_sh)
    elif mid:
        shapes.tube(g, (mx, my, deck + 0.1), (mx, my, head_z), 0.06, 6, P_METAL, mast_sh)
        box_at(g, (mx, my, head_z), (0.34, 0.34, 0.3), P_METAL, mast_sh)
    else:
        shapes.bevel_box(g, (mx, my, deck + 0.06), (0.32, 0.32, 0.12), P_METAL, metal(METAL), bevel=0.03)
        shapes.tube(g, (mx, my, deck + 0.1), (mx, my, head_z), 0.06, 10, P_METAL, mast_sh)
        shapes.tube(g, (mx, my, deck + 0.1 + mh * 0.55), (mx, my, deck + 0.1 + mh * 0.62), 0.09, 10, P_METAL, metal(METAL))
        shapes.bevel_box(g, (mx, my, head_z), (0.34, 0.34, 0.3), P_METAL, mast_sh, bevel=0.05)
    # whip antennas at the rear corners
    for side in (1, -1):
        if hub:  # #198: the shared antenna on its sprung base, as tall as the near whip
            hub_part(g, "antenna", (-2.4, side * 0.98, deck), scale=(1.0, 1.0, LIGHT_HUB_ANTENNA), hide=-UP, unit=SHARED)
        else:
            whip(g, -2.4, side * 0.98, deck, s["antenna"])
    # the number plates: on the rear door, and on each side's front half (the side leans in 5 cm
    # from the ledge at z 0.95 to its top at 1.75: the plate leans with it)
    number_plate(g, (-2.8, 0.0, 1.3), (-1.0, 0.0, 0.0), 0.36, P_HULL, pt)
    zp = 1.42
    for side in (1, -1):
        number_plate(g, (0.75, side * (w - 0.05 * (zp - 0.95) / 0.8), zp), (0.0, side * 0.8, 0.05), 0.44, P_HULL, pt)
    # #111: the side's logo big on the rear deck (the weapon station is too small for a big one; it carries its own,
    # light_turret), the tactical number on the "bonnet", the glacis ahead of the turret, facing up and read from the
    # front on lod0 to lod2 (#198, the owner, 14 Dec 2026), from the rear on the lod3 (`far`; the owner, 20 Dec 2026, as #111);
    # both kept on the far model
    logo_plate(g, (-1.8, 0.0, deck), UP, 1.3, P_HULL, pt, right=(0.0, -1.0, 0.0))  # #174: 1.0 m before
    number_plate(g, (1.7, 0.0, 1.805), (0.322, 0.0, 1.0), 0.6, P_HULL, pt, right=(0.0, -1.0 if far else 1.0, 0.0))
    if far:
        return g
    if mid:  # the lamps as boxes, bright dots; the vision blocks and the grille's frame are too small
        for side in (1, -1):
            box_at(g, (-2.82, side * 1.0, 1.66), (0.04, 0.12, 0.12), P_METAL, glow(REAR_LAMP))
            box_at(g, (2.56, side * 0.82, 1.6), (0.12, 0.17, 0.17), P_METAL, glow(LAMP))
        return g
    # red lamps on the rear plate, round headlamps on the glacis' corners. Painted in the mask, not
    # modelled (paint_mask._light_marks): the rear door (two leaves, handles), the driver's hatch, the
    # engine grille on the deck, the rear deck's hatches, panel seams, the front grille on the nose
    if hub:  # #198: the shared fittings, the driver's vision blocks (Sculta), the grille's frame below
        lean = Matrix.Rotation(LIGHT_GLACIS_LEAN, 3, "Y")  # stood on the glacis, square to it
        for side in (1, -1):
            hub_part(g, "headlamp", (2.45, side * 0.78, LIGHT_GLACIS_Z(2.45)), lean, hide=lean @ -UP, unit=SHARED)
            hub_part(g, "rear_lamp", (-2.8, side * 1.0, 1.66), _FACE_BACK, hide=(1.0, 0.0, 0.0), unit=SHARED)
            hub_part(g, "tow_hook", (2.78, side * 0.82, 1.25), hide=(-1.0, 0.0, 0.0), unit=SHARED)
            hub_part(g, "tow_eye", (-2.8, side * 0.42, 0.94), _FACE_BACK, hide=(1.0, 0.0, 0.0), unit=SHARED)
        for y in (0.4, 0.6, 0.8):
            hub_part(g, "vision_block", (1.24, y, deck - 0.01), hide=-UP, unit="light")
    for side in (1, -1) if not hub else ():
        box_at(g, (-2.82, side * 1.0, 1.66), (0.04, 0.12, 0.12), P_METAL, glow(REAR_LAMP))
        cyl(g, (2.5, side * 0.82, 1.6), (2.62, side * 0.82, 1.6), 0.085, 0.085, 8, P_METAL, glow(LAMP), "round")
    # the vision blocks at the driver's hatch (front left of the deck)
    for y in (0.4, 0.6, 0.8) if not hub else ():
        box_at(g, (1.27, y, deck + 0.05), (0.06, 0.14, 0.1), P_METAL, glow(GLASS))
    # the front grille's surround: a frame standing 3 cm proud of the nose plate round the painted slats
    # (LIGHT_GRILLE), so they read as a recessed panel
    gx, (gy, gz), (sy, sz) = 2.78, (0.0, LIGHT_GRILLE[0][2]), (LIGHT_GRILLE[1][1], LIGHT_GRILLE[1][2])
    for zz in (gz - sz / 2 - 0.02, gz + sz / 2 + 0.02):
        box_at(g, (gx + 0.015, gy, zz), (0.03, sy + 0.08, 0.04), P_HULL, pt)
    for yy in (gy - sy / 2 - 0.02, gy + sy / 2 + 0.02):
        box_at(g, (gx + 0.015, yy, gz), (0.03, 0.04, sz), P_HULL, pt)
    return g


def light_turret_outline():
    """The weapon station's body seen from above, (x, y) from the turret ring, counter-clockwise
    from the front centre: a cradle in front, straight sides, the back corners cut."""
    half = [(0.42, 0.2), (0.3, 0.32), (-0.42, 0.32), (-0.55, 0.2)]
    return [(0.42, 0.0)] + half + [(-0.55, 0.0)] + [(x, -y) for x, y in reversed(half)]


def light_turret(s, far, ring_p, mid=False, hub=False):
    """The remote weapon station: a low drum on the turret ring, a small body with a raked front
    and bevelled roof, a box either side (fittings), the mantlet and a sight on the roof. `hub` (#198): the drum and its
    collar 36-sided, the sight Sculta's rws_sight (two windows in a frame under a hood)."""
    g = Geo()
    tx, deck, h = ring_p.x, s["deck"], s["turret_h"]
    pt = paint(grime=0.0, ao_lo=0.5)
    fit = paint(grime=0.0, ao_lo=0.5)
    _, gun_p, _ = pivots(s)
    drum = 10 if far else 14 if mid else 36 if hub else 20
    shapes.tube(g, (tx, 0.0, deck), (tx, 0.0, deck + 0.1), 0.62, drum, P_TURRET, pt)
    z0, z1 = deck + 0.1, deck + h + 0.08
    outline, b = light_turret_outline(), 0.05

    def ring(z, rake, grow=0.0):
        pts = [(x - rake * x / 0.42 if x > 0.0 else x, y) for x, y in outline]
        return [Vector((tx + x, y, z)) for x, y in offset2d(pts, grow)]

    if far:
        shapes.loft(g, [ring(z0, 0.0), ring(z1, 0.16)], P_TURRET, pt)
    else:
        sections = [ring(z0, 0.0, -0.03), ring(z0 + 0.05, 0.0), ring(z1 - b, 0.14), ring(z1, 0.16, -b)]
        loft_bands(g, sections, P_TURRET, pt, soft=(0, 2))
    # the boxes either side (ammunition and electronics)
    zb = z0 + 0.22
    for side in (1, -1):
        if far or mid:
            box_at(g, (tx - 0.05, side * 0.53, zb), (0.92, 0.38, 0.44), P_FIT, fit)
        else:
            shapes.bevel_box(g, (tx - 0.05, side * 0.53, zb), (0.92, 0.38, 0.44), P_FIT, fit, bevel=0.06)
        box_at(g, (tx - 0.08, side * 0.53, zb + 0.225), (0.68, 0.24, 0.02), P_FIT, fit)
        # #111: the side's logo on the box's outer face (a painted part: the shader draws the logo there, a decal on
        # the box's canvas khaki)
        logo_plate(g, (tx - 0.05, side * 0.72, zb), (0.0, side, 0.0), 0.4, P_TURRET, pt)
    # #111: the logo on the weapon station's roof too, behind the sight
    logo_plate(g, (tx - 0.31, 0.0, z1), UP, 0.36, P_TURRET, pt, right=(0.0, -1.0, 0.0))
    # the mantlet round the gun's root
    (box_at if far or mid else shapes.bevel_box)(g, (gun_p.x - 0.02, 0.0, gun_p.z), (0.24, 0.3, 0.24), P_TURRET, pt,
                                                **({} if far or mid else {"bevel": 0.04}))
    if far:
        return g
    if mid:  # no collar; the sight as boxes
        box_at(g, (tx + 0.04, 0.0, z1 + 0.11), (0.3, 0.26, 0.22), P_TURRET, pt)
        box_at(g, (tx + 0.195, 0.0, z1 + 0.13), (0.02, 0.18, 0.1), P_METAL, glow(GLASS))
        return g
    # a collar round the drum
    shapes.loft(g, [ring_pts for ring_pts in (
        [Vector((tx + 0.635 * math.cos(TAU * i / drum), 0.635 * math.sin(TAU * i / drum), zc)) for i in range(drum)] for zc in (deck + 0.03, deck + 0.08))],
        P_TURRET, pt, close_ends=False, crease=set())
    if hub:
        hub_part(g, "rws_sight", (tx + 0.04, 0.0, z1), hide=-UP, unit="light")
        return g
    # the sight on the roof, its glass to the front
    shapes.bevel_box(g, (tx + 0.04, 0.0, z1 + 0.11), (0.3, 0.26, 0.22), P_TURRET, pt, bevel=0.04)
    box_at(g, (tx + 0.195, 0.0, z1 + 0.13), (0.02, 0.18, 0.1), P_METAL, glow(GLASS))
    return g


def light_gun(s, far, gun_p, mid=False, hub=False):
    """A short autocannon: a sleeve out of the mantlet, a thin barrel, a muzzle brake at the tip. `hub` (#198): 20-sided,
    the muzzle brake open round a dark bore (the muzzle point is the bore's centre)."""
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.55)
    z = gun_p.z
    x0 = gun_p.x - 0.05
    tip = gun_p.x + s["barrel"]
    if far:
        shapes.tube(g, (x0, 0.0, z), (x0 + 0.6, 0.0, z), 0.08, 6, P_GUN, pt)
        shapes.tube(g, (x0 + 0.6, 0.0, z), (tip, 0.0, z), 0.05, 6, P_GUN, pt)
        return g
    n = 8 if mid else 20 if hub else 12

    def rings(x_r):
        return [[Vector((x, math.cos(TAU * i / n) * r, z + math.sin(TAU * i / n) * r)) for i in range(n)] for x, r in x_r]

    shapes.loft(g, rings([(x0, 0.1), (x0 + 0.5, 0.09), (x0 + 0.62, 0.06)]), P_GUN, pt, crease=set())
    shapes.tube(g, (x0 + 0.6, 0.0, z), (tip - 0.24, 0.0, z), 0.042, n, P_GUN, pt)
    if hub:  # the brake's rim round a dark bore, a collar where it meets the barrel
        shapes.loft(g, rings([(tip - 0.26, 0.045), (tip - 0.25, 0.058), (tip - 0.22, 0.065), (tip, 0.065), (tip, 0.03), (tip - 0.08, 0.03)]),
                    P_GUN, pt, close_ends=False, crease=set())
        shapes.revolve(g, (tip - 0.08, 0.0, z), (1.0, 0.0, 0.0), [(0.03, 0.0), (0.0, 0.0)], n, P_METAL, metal(CAGE), cap_top=False)
        return g
    shapes.loft(g, rings([(tip - 0.26, 0.045), (tip - 0.22, 0.065), (tip, 0.065)]), P_GUN, pt, crease=set())
    return g


# ---------------------------------------------------------------------------
# Artillery: the "Scorpion" (story 01), a six-wheeled rocket launcher truck: an armoured cab in front, a launcher pod
# with six tube mouths on a turntable on the bed, four stabiliser legs folded up along the sides by the wheels
# ---------------------------------------------------------------------------

# The legs (story 01): each a strut on a hinge at the bed's side (pivot LEG_PIVOT_Z above the ground), folded straight up against
# a housing; deployed it swings out and down about the hull's length axis by LEG_SWING rad so its foot pad rests on the ground.
ARTY_LEGS = {"leg_fl": (0.62, 1), "leg_fr": (0.62, -1), "leg_rl": (-3.12, 1), "leg_rr": (-3.12, -1)}  # name: (x, side)
LEG_PIVOT_Z, LEG_LEN, LEG_Y = 1.0, 1.18, 1.43
LEG_SWING = math.pi - math.acos(LEG_PIVOT_Z / LEG_LEN)  # the foot (LEG_LEN from the pivot) on the ground: printed by verify
ARTY_LAUNCH_PITCH = 0.7  # rad the pod rises to fire (src/render/artillery_pose.js LAUNCH_PITCH): the deployed check view


def deploy_pose(objs, yaw_back=True):
    """Poses a placed Scorpion (make_tank's objects) as deployed: legs out, the pod turned back and raised (check images)."""
    for o in objs:
        if o.name.endswith(("leg_fl", "leg_rl")):
            o.rotation_euler = (-LEG_SWING, 0.0, 0.0)
        elif o.name.endswith(("leg_fr", "leg_rr")):
            o.rotation_euler = (LEG_SWING, 0.0, 0.0)
        elif o.name.endswith("turret") and yaw_back:
            o.rotation_euler = (0.0, 0.0, math.pi * 0.85)
        elif o.name.endswith("gun"):
            o.rotation_euler = (0.0, -ARTY_LAUNCH_PITCH, 0.0)
    bpy.context.view_layer.update()


ARTY_WHEEL_R, ARTY_WHEEL_W, ARTY_WHEEL_Y = 0.55, 0.46, 1.27  # the tyres: radius, width, centre line (|y|)
ARTY_TYRE_SIDES = 17  # the tyres' sides (near): the triangles freed by painting the small detail
ARTY_WHEELS_X = (2.3, -0.95, -2.25)  # the steered front axle under the cab, the rear tandem under the bed
ARTY_GRILLE = ((3.57, 0.0, 1.25), (0.04, 1.1, 0.36))  # the front grille on the cab's nose: centre, size (paint_mask)
ARTY_BED_W = 1.36  # the bed's and the cab's half width (the deck plates over the tyres)
ARTY_LOW_W, ARTY_LOW_Z = 0.92, 1.14  # the narrow lower body between the tyres: half width, the wide part's underside


def arty_section(x, z_lo, w_low, z_mid, w, z_belt, w_top, z_top, b):
    """A ring across the cab or the bed at x: a narrow lower body between the tyres (down to z_lo), the wide part from z_mid,
    a vertical lower side up to the belt line z_belt, the upper side leaning in to w_top, the top edge chamfered b. 14
    vertices: 0 the belly's centre, 1-6 the +y half, 7 the top's centre, 8-13 the -y half (14 - k mirrors k)."""
    half = [(w_low, z_lo), (w_low, z_mid), (w, z_mid), (w, z_belt), (w_top, z_top - b), (w_top - b, z_top)]
    ring = [(0.0, z_lo)] + half + [(0.0, z_top)] + [(-y, z) for y, z in reversed(half)]
    return [Vector((x, y, z)) for y, z in ring]


ARTY_CREASE = {0, 1, 2, 3, 4, 7, 10, 11, 12, 13}  # every lengthwise edge sharp but the top chamfer's (bands 5-6 and 8-9 round)


def arty_cab_sections(far):
    """The armoured cab as one loft along x, back to nose: a chamfer ring at the back wall, the long roof, a rounded edge
    into the sloped windscreen, a short cowl below it, the nose (narrower: its corners angled in plan) and its chamfer
    ring. Far: without the three chamfer rings."""
    rows = [  # (x, belly z, low half width, wide part's underside, side half width, belt line, top half width, top z, chamfer)
        (1.55, 0.86, 0.88, 1.17, 1.3, 1.72, 1.16, 2.48, 0.12),  # the back wall's chamfer ring
        (1.62, 0.82, ARTY_LOW_W, ARTY_LOW_Z, ARTY_BED_W, 1.72, 1.22, 2.55, 0.15),
        (2.68, 0.82, ARTY_LOW_W, ARTY_LOW_Z, ARTY_BED_W, 1.72, 1.22, 2.55, 0.15),  # the roof's front edge
        (2.84, 0.82, ARTY_LOW_W, ARTY_LOW_Z, ARTY_BED_W, 1.72, 1.22, 2.47, 0.12),  # rounded into the windscreen
        (3.28, 0.82, ARTY_LOW_W, ARTY_LOW_Z, 1.35, 1.72, 1.32, 1.9, 0.08),         # the windscreen's foot
        (3.5, 0.84, 0.9, ARTY_LOW_Z, 1.26, 1.72, 1.23, 1.84, 0.08),                # the nose: corners angled in plan
        (3.57, 0.88, 0.86, 1.16, 1.16, 1.7, 1.13, 1.78, 0.06),                     # the nose's chamfer ring
    ]
    if far:
        rows = [rows[k] for k in (1, 2, 4, 5)]
    return [arty_section(*r) for r in rows]


def arty_bed_sections(far):
    """The bed (the chassis between the tyres, the deck plate over them) as one loft along x, from a chamfer ring at the
    rear into the cab's back wall."""
    deck = SPECS["tank_artillery"]["deck"]
    z_side = (ARTY_LOW_Z + deck - 0.06) / 2
    rows = [
        (-3.56, 0.9, 0.86, ARTY_LOW_Z + 0.03, ARTY_BED_W - 0.05, z_side, ARTY_BED_W - 0.05, deck - 0.05, 0.05),
        (-3.5, 0.84, ARTY_LOW_W, ARTY_LOW_Z, ARTY_BED_W, z_side, ARTY_BED_W, deck, 0.06),
        (1.58, 0.84, ARTY_LOW_W, ARTY_LOW_Z, ARTY_BED_W, z_side, ARTY_BED_W, deck, 0.06),
    ]
    if far:
        rows = rows[1:]
    return [arty_section(*r) for r in rows]


def arty_wheel(g, x, side, far, mid=False):
    """One tyre (rubber round a steel disc, 16 sides) with its back closed (the far side's backs show under the chassis);
    far: a plain 8-sided drum, medium (#252) a 10-sided one."""
    r, w = ARTY_WHEEL_R, ARTY_WHEEL_W
    n = 8 if far else 10 if mid else ARTY_TYRE_SIDES
    z = wheel_lift(r, n, side)
    y = side * ARTY_WHEEL_Y
    sh = tyre_shader(x, z, r, 0.62, disc=WHEEL_DISC)
    if far or mid:
        return shapes.tube(g, (x, y - side * w / 2, z), (x, y + side * w / 2, z), r, n, P_TRACK, sh)
    count = shapes.wheel(g, (x, y, z), Vector((0.0, side, 0.0)), r, w, n, P_TRACK, sh, rim=0.62, hub=0.3)
    count += shapes.wheel(g, (x, y, z), Vector((0.0, -side, 0.0)), r, w, n, P_TRACK, sh, face_only=True)
    return count


def arty_fender(g, x, side, part, shader, a0=0.25, a1=math.pi - 0.25, segs=3):
    """A mudguard over a tyre: a thin plate bent round it (an arc from a0 to a1 about the axle, seen from the side), its top
    tucked under the deck plate."""
    zc = wheel_lift(ARTY_WHEEL_R, ARTY_TYRE_SIDES, side)
    r0, r1 = ARTY_WHEEL_R + 0.05, ARTY_WHEEL_R + 0.09
    y0, y1 = side * (ARTY_WHEEL_Y - ARTY_WHEEL_W / 2 - 0.03), side * (ARTY_WHEEL_Y + ARTY_WHEEL_W / 2 + 0.03)
    sections = []
    for k in range(segs + 1):
        a = a0 + (a1 - a0) * k / segs
        c, s = math.cos(a), math.sin(a)
        sections.append([Vector((x + c * r, y, zc + s * r)) for r, y in ((r0, y0), (r0, y1), (r1, y1), (r1, y0))])
    first = len(g.f)
    n = shapes.loft(g, sections, part, shader)
    soften(g, first, first + 8 * segs)
    return n


def tilted_pane(g, x0, x1, z0, z1, side, shader):
    """A side window on the cab's upper side (leaning in from the belt line), standing a little proud of it."""
    (ya, za), (yb, zb) = (ARTY_BED_W, 1.72), (1.22, 2.4)  # the cab's upper side, from the belt line to the roof chamfer
    ny, nz = zb - za, -(yb - ya)
    k = math.hypot(ny, nz)
    ny, nz = ny / k, nz / k

    def y_at(z):
        return ya + (yb - ya) * (z - za) / (zb - za)

    pts = [Vector((x, side * (y_at(z) + o * ny), z + o * nz)) for x in (x0, x1) for z in (z0, z1) for o in (-0.01, 0.012)]
    return add_hull(g, pts, P_METAL, shader)


def arty_hull(s, far, mid=False):
    """`mid` (#252, medium): the near cab and bed; drum tyres, boxes for the crates, mounts and lamps, mudguards in two segments, no steps,
    mirror arms or grille frame."""
    g = Geo()
    deck = s["deck"]
    pt = paint()
    fit = paint(grime=0.0, ao_lo=0.5)
    steel = metal(METAL)
    glass = glow(GLASS)
    # six tyres: the steered axle under the cab, the tandem under the bed
    for side in (1, -1):
        for x in ARTY_WHEELS_X:
            arty_wheel(g, x, side, far, mid=mid)
    # the cab and the bed: two lofts with the same section (the narrow chassis between the tyres, the wide part over them)
    loft_bands(g, arty_cab_sections(far), P_HULL, pt, soft=() if far else (0, 2, 5), crease=ARTY_CREASE)
    loft_bands(g, arty_bed_sections(far), P_HULL, pt, soft=() if far else (0,), crease=ARTY_CREASE)
    # the windscreen (two panes, one far) on the sloped band between the roof's rounded edge and the cowl
    (x0, z0), (x1, z1) = ((2.84 + 0.44 * f, 2.47 - 0.57 * f) for f in (0.06, 0.92))
    nx, nz = (z0 - z1), (x1 - x0)
    k = math.hypot(nx, nz)
    nx, nz = nx / k, nz / k
    for ya, yb in ([(-1.05, 1.05)] if far else [(-1.05, -0.05), (0.05, 1.05)]):
        pts = [Vector((x + o * nx, y, z + o * nz)) for x, z in ((x0, z0), (x1, z1)) for y in (ya, yb) for o in (-0.01, 0.015)]
        add_hull(g, pts, P_METAL, glass)
    # #111: the tactical number on the cab's roof, the front of the truck, read from the game camera (kept far)
    number_plate(g, (2.1, -0.08, 2.55), UP, 0.55, P_HULL, pt, right=(0.0, -1.0, 0.0))
    # the bumper and the rear hitch (they set the length), the mirrors (on the far model they stand in for the near legs'
    # foot pads, which set the width), the whip (it sets the height)
    (box_at if far or mid else shapes.bevel_box)(g, (3.58, 0.0, 0.84), (0.22, 2.5, 0.3), P_METAL, steel, **({} if far or mid else {"bevel": 0.05}))
    box_at(g, (-3.57, 0.0, 0.76), (0.14, 0.5, 0.16), P_METAL, steel)
    for side in (1, -1):
        box_at(g, (3.12, side * 1.56, 2.08), (0.07, 0.1, 0.38), P_METAL, steel)
    whip(g, 1.75, 0.95, 2.55, 1.3)
    # the leg mounts: an outrigger beam out under the deck to each hinge, a housing plate the folded leg stands against;
    # the rear ones stay clear of the pod's sweep (1.92 m round the turntable)
    # the number plates: on the cab's doors (the lower side, under the windows) and the bed's rear plate
    for side in (1, -1):
        number_plate(g, (2.12, side * ARTY_BED_W, 1.45), (0.0, side, 0.0), 0.4, P_HULL, pt)
    number_plate(g, (-3.5 if far else -3.56, 0.0, 1.1), (-1.0, 0.0, 0.0), 0.34, P_HULL, pt)
    for x, side in ARTY_LEGS.values():
        if far:
            box_at(g, (x, side * 1.31, 1.62), (0.5, 0.06, 0.72), P_HULL, pt)
            continue
        box_at(g, (x, side * 1.13, 1.0), (0.3, 0.46, 0.2), P_HULL, pt)
        (box_at if mid else shapes.bevel_box)(g, (x, side * 1.3, 1.62), (0.5, 0.08, 0.72), P_HULL, pt, **({} if mid else {"bevel": 0.03}))
    if far:
        return g
    # mudguards bent round the tyres
    for side in (1, -1):
        for x in ARTY_WHEELS_X:
            arty_fender(g, x, side, P_HULL, pt, segs=2 if mid else 3)
    # the cab's side windows and steps; headlamps and a grille on the nose
    for side in (1, -1):
        tilted_pane(g, 1.9, 2.6, 1.86, 2.27, side, glass)
        if mid:  # the lamp a box: a bright dot; no step, no mirror arm
            box_at(g, (3.575, side * 0.92, 1.3), (0.05, 0.2, 0.2), P_METAL, glow(LAMP))
            continue
        box_at(g, (1.64, side * 1.24, 0.7), (0.16, 0.3, 0.05), P_METAL, metal(METAL_LIGHT))
        shapes.tube(g, (3.55, side * 0.92, 1.3), (3.6, side * 0.92, 1.3), 0.11, 8, P_METAL, glow(LAMP))
        board(g, (3.0, side * 1.3, 2.3), (3.12, side * 1.54, 2.24), 0.04, 0.03, UP, P_METAL, steel)  # the mirror's arm
    # the front grille's surround: a frame standing 3 cm proud of the nose round the painted slats
    # (ARTY_GRILLE), so they read as a recessed panel
    (gx, gy, gz), (_, sy, sz) = ARTY_GRILLE
    for zz in () if mid else (gz - sz / 2 - 0.02, gz + sz / 2 + 0.02):
        box_at(g, (gx + 0.015, gy, zz), (0.03, sy + 0.08, 0.04), P_HULL, pt)
    for yy in () if mid else (gy - sy / 2 - 0.02, gy + sy / 2 + 0.02):
        box_at(g, (gx + 0.015, yy, gz), (0.03, 0.04, sz), P_HULL, pt)
    # a lamp bar at the roof's front edge (the roof hatch, the doors, the grille and the deck's tread
    # plates are painted in the mask: paint_mask._arty_marks)
    box_at(g, (2.58, 0.0, 2.59), (0.1, 1.1, 0.07), P_METAL, steel)
    for y in (-0.35, 0.35):
        box_at(g, (2.635, y, 2.59), (0.02, 0.26, 0.05), P_METAL, glow(LAMP))
    # behind the cab: an exhaust stack, a rack of crates on the bed
    shapes.tube(g, (1.45, -1.18, 1.2), (1.45, -1.18, 2.8), 0.08, 6 if mid else 8, P_METAL, steel)
    (box_at if mid else shapes.bevel_box)(g, (1.22, 0.0, deck + 0.26), (0.42, 1.9, 0.52), P_FIT, fit, **({} if mid else {"bevel": 0.04}))
    # under the deck plate: a fuel tank a side behind the cab, a locker ahead of the tandem
    for side in (1, -1):
        shapes.tube(g, (0.98, side * 1.12, 0.8), (1.52, side * 1.12, 0.8), 0.24, 8 if mid else 10, P_METAL, metal(METAL_LIGHT))
        box_at(g, (-0.02, side * 1.16, 0.85), (0.6, 0.4, 0.42), P_FIT, fit)
        box_at(g, (-3.57, side * 1.1, 1.2), (0.04, 0.2, 0.12), P_METAL, glow(REAR_LAMP))
    return g


def arty_turntable(s, far, ring_p, mid=False):
    """The turntable: a low round base on the bed (a soft bevel round its top, a band round it; the packed pod lies
    on it) and two cradle cheeks either side of the pod's pivot with the trunnions."""
    g = Geo()
    tx, deck = ring_p.x, s["deck"]
    pt = paint(grime=0.0, ao_lo=0.5)
    _, gun_p, _ = pivots(s)
    n = 8 if far else 12 if mid else 16

    def ring(z, r):
        return [Vector((tx + math.cos(TAU * i / n) * r, math.sin(TAU * i / n) * r, z)) for i in range(n)]

    if far:
        shapes.loft(g, [ring(deck, 0.95), ring(deck + 0.1, 0.95)], P_TURRET, pt)
    else:
        loft_bands(g, [ring(deck, 0.95), ring(deck + 0.06, 0.95), ring(deck + 0.1, 0.9)], P_TURRET, pt, soft=(1,), crease=set())
        if not mid:
            shapes.loft(g, [ring(deck + 0.015, 0.965), ring(deck + 0.065, 0.965)], P_TURRET, pt, close_ends=False, crease=set())
    # the cradle's cheeks: plates either side of the pod, rounded over the trunnion
    prof = [(gun_p.x - 0.3, deck + 0.02), (gun_p.x + 0.62, deck + 0.02), (gun_p.x + 0.26, gun_p.z + 0.1),
            (gun_p.x + 0.05, gun_p.z + 0.17), (gun_p.x - 0.18, gun_p.z + 0.12), (gun_p.x - 0.3, gun_p.z - 0.05)]
    for side in (1, -1):
        side_plate(g, prof, side * 0.95, 0.12, 0.03, P_TURRET, pt, far)
        if not far and not mid:
            shapes.tube(g, (gun_p.x, side * 0.94, gun_p.z), (gun_p.x, side * 1.0, gun_p.z), 0.11, 8, P_METAL, metal(METAL))
    return g


def arty_mouth(g, x_face, tip_x, y, z, r_out, r_in, n, nose=True):
    """One tube mouth in the pod's front: the tube's wall standing proud of the face to tip_x (painted), a lip, the bore going
    back dark and a rocket's nose cone in it."""
    ax = Vector((1.0, 0.0, 0.0))
    _, u, w = shapes._basis(ax)
    c_face, c_tip = Vector((x_face, y, z)), Vector((tip_x, y, z))
    c_in = Vector((x_face + 0.005, y, z))  # the bore's bottom, just ahead of the face (which would hide anything behind it)
    gun_sh, dark = paint(grime=0.0, ao_lo=0.5), glow(GRILLE)

    def ring(c, r):
        return [g.vert(c + (u * math.cos(TAU * i / n) + w * math.sin(TAU * i / n)) * r, P_GUN) for i in range(n)]

    def radial(i, sgn=1.0):
        a = TAU * (i + 0.5) / n
        return (u * math.cos(a) + w * math.sin(a)) * sgn

    count = shapes._strip(g, ring(c_face, r_out), ring(c_tip, r_out), gun_sh, ["smooth"] * n, [radial(i) for i in range(n)])
    if nose:  # (medium, #252: no lip: the wall's rim is 4 cm)
        count += shapes._strip(g, ring(c_tip, r_out), ring(c_tip, r_in), gun_sh, ["flat"] * n, [ax] * n)
    bore_o = [g.vert(c_tip + (u * math.cos(TAU * i / n) + w * math.sin(TAU * i / n)) * r_in, P_METAL) for i in range(n)]
    bore_i = [g.vert(c_in + (u * math.cos(TAU * i / n) + w * math.sin(TAU * i / n)) * r_in, P_METAL) for i in range(n)]
    count += shapes._strip(g, bore_o, bore_i, dark, ["smooth"] * n, [radial(i, -1.0) for i in range(n)])
    if not nose:  # medium (#252): the bore's bottom a dark plate in place of the rocket's nose
        count += shapes._fan(g, [g.vert(c_in + (u * math.cos(TAU * i / n) + w * math.sin(TAU * i / n)) * r_in, P_METAL) for i in range(n)], c_in, P_METAL, dark, ax)
        return count
    base = [g.vert(c_in + (u * math.cos(TAU * i / n) + w * math.sin(TAU * i / n)) * r_in, P_METAL) for i in range(n)]
    apex = g.vert(c_in + ax * 0.06, P_METAL)
    nose = metal(METAL_LIGHT, ao_lo=0.7)
    for i in range(n):
        g.tri(apex, base[i], base[(i + 1) % n], nose, "smooth", outward=ax + radial(i) * 2.0)
        count += 1
    return count


def arty_pod(s, far, gun_p, mid=False):
    """The launcher pod: a bevelled box from the pivot along +X (the turret's frame), a frame round its front with six tube
    mouths in it (two rows of three, recessed bores with the rockets' noses), two ribs round it (the logo plates on its
    top and sides), lifting lugs and a rear hatch; the muzzle (the tubes' centre) is at the mouths' rims."""
    g = Geo()
    pt = paint(grime=0.1, ao_lo=0.5)
    _, _, tip = pivots(s)
    w, h0, h1 = 1.5, -0.32, 0.72
    x0, xf = gun_p.x - 0.04, tip.x - 0.1  # the pod's back, its front face (the tube walls stand proud of it to tip.x)
    zc = gun_p.z + (h0 + h1) / 2
    bev = box_at if far or mid else shapes.bevel_box
    kw = {} if far or mid else {"bevel": 0.07}
    bev(g, ((x0 + xf) / 2, 0.0, zc), (xf - x0, w, h1 - h0), P_GUN, pt, **kw)
    # #111: the side's logo big on the pod (the Scorpion's turret): on its top for the camera and on both sides between
    # the ribs
    for side in (1, -1):
        logo_plate(g, (x0 + 1.33, side * w / 2, gun_p.z + 0.2), (0.0, side, 0.0), 0.84, P_GUN, pt)  # #174: 0.66 m before
    logo_plate(g, (x0 + 1.33, 0.0, gun_p.z + h1), UP, 1.3, P_GUN, pt, right=(0.0, -1.0, 0.0))  # #174: 1.2 m before
    if far:  # the tube face, a dark plate reaching the mouths' rims (the muzzle is at it)
        box_at(g, (tip.x - 0.05, 0.0, gun_p.z + s["rise"]), (0.1, 1.3, 0.7), P_METAL, glow(GRILLE))
        return g
    # the front frame and two ribs round the pod
    (box_at if mid else shapes.bevel_box)(g, (xf - 0.05, 0.0, zc), (0.1, w + 0.06, h1 - h0 + 0.06), P_GUN, pt, **({} if mid else {"bevel": 0.03}))
    for xr in (x0 + 0.42, x0 + 2.25):
        box_at(g, (xr, 0.0, zc), (0.12, w + 0.05, h1 - h0 + 0.05), P_GUN, pt)
    # the six tube mouths
    mz = gun_p.z + s["rise"]
    for row in (-1, 1):
        for col in (-1, 0, 1):
            arty_mouth(g, xf, tip.x, col * 0.46, mz + row * 0.25, 0.2, 0.16, 6 if mid else 10, nose=not mid)
    # lifting lugs on the top corners, the rear hatch
    for side in (1, -1):
        for xl in () if mid else (x0 + 0.75, x0 + 1.95):
            box_at(g, (xl, side * (w / 2 - 0.1), gun_p.z + h1 + 0.05), (0.14, 0.05, 0.1), P_METAL, metal(METAL))
    box_at(g, (x0 - 0.02, 0.0, zc), (0.06, w - 0.3, h1 - h0 - 0.3), P_GUN, pt)
    return g


def arty_leg(x, side, far, mid=False):
    """One stabiliser leg in its folded pose, straight up from the hinge: the hinge, an outer sleeve, the inner leg sliding
    out of it and a round foot pad whose sole is LEG_LEN from the hinge (on the ground when out)."""
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.5)
    steel = metal(METAL_LIGHT, ao_lo=0.7)
    y, z = side * LEG_Y, LEG_PIVOT_Z
    top = z + LEG_LEN
    if far:
        box_at(g, (x, y, z + (LEG_LEN - 0.1) / 2), (0.2, 0.16, LEG_LEN - 0.1), P_FIT, pt)
        box_at(g, (x, y, top - 0.05), (0.38, 0.22, 0.1), P_METAL, steel)
        return g
    if mid:
        box_at(g, (x, y, z), (0.28, 0.2, 0.2), P_METAL, metal(METAL))  # the hinge
    else:
        shapes.tube(g, (x - 0.14, y, z), (x + 0.14, y, z), 0.1, 8, P_METAL, metal(METAL))  # the hinge
    (box_at if mid else shapes.bevel_box)(g, (x, y, z + 0.4), (0.2, 0.17, 0.72), P_FIT, pt, **({} if mid else {"bevel": 0.03}))  # the sleeve
    shapes.tube(g, (x, y, z + 0.7), (x, y, top - 0.08), 0.065, 4 if mid else 6, P_METAL, steel)  # the inner leg
    shapes.tube(g, (x, y, top - 0.08), (x, y, top), 0.2, 6 if mid else 10, P_METAL, steel)  # the foot pad (its sole up when folded)
    return g


# ---------------------------------------------------------------------------
# Mortar: the "Beetle" (issue #139), a small four-wheeled armoured truck with a fat mortar tube on a turntable on its open bed
# ---------------------------------------------------------------------------

# The turntable stands on the hull's origin (turret_x 0), so the sim's muzzle (RULES.mortar muzzleForward along the turret from
# the unit's centre) is the tube's mouth at every turret heading; the truck is built 0.25 m forward of it (the test allows 0.3).
MORT_WHEEL_R, MORT_WHEEL_W, MORT_WHEEL_Y = 0.6, 0.46, 1.02  # the big off-road tyres: radius, width, centre line (|y|)
MORT_TYRE_SIDES = 20  # the tyres' sides (near)
MORT_WHEELS_X = (1.95, -1.45)  # the front axle under the cab's nose, the rear one under the bed
MORT_GRILLE = ((2.885, 0.0, 1.32), (0.04, 0.9, 0.26))  # the front grille on the nose plate: centre, size (paint_mask)
MORT_W = 1.2  # the cab's and the bed's half width over the tyres
MORT_LOW_W, MORT_LOW_Z = 0.7, 1.26  # the narrow chassis between the tyres: half width, the wide part's underside
MORT_WALL = (-2.36, 0.95, 0.42, 0.07)  # the bed's low side walls: x from, x to, height above the deck, thickness


def mort_cab_sections(far):
    """The armoured cab as one loft along x, back to nose (arty_section's ring): a chamfer ring at the back wall, the short flat
    roof, a rounded edge into the sloped armoured windscreen, the hood, the nose (its corners angled in plan) and its chamfer
    ring. Far: without the three chamfer rings."""
    lw, lz = MORT_LOW_W, MORT_LOW_Z
    rows = [  # (x, belly z, low half width, wide part's underside, side half width, belt line, top half width, top z, chamfer)
        (0.95, 0.74, 0.66, lz + 0.03, 1.15, 1.74, 0.96, 2.45, 0.1),  # the back wall's chamfer ring
        (1.0, 0.7, lw, lz, MORT_W, 1.76, 1.0, 2.5, 0.13),
        (1.92, 0.7, lw, lz, MORT_W, 1.76, 1.0, 2.5, 0.13),  # the roof's front edge
        (2.04, 0.7, lw, lz, MORT_W, 1.76, 1.03, 2.43, 0.11),  # rounded into the windscreen
        (2.42, 0.7, lw, lz, MORT_W, 1.76, 1.13, 1.97, 0.08),  # the windscreen's foot, the hood's back
        (2.8, 0.72, lw, lz, 1.14, 1.72, 1.08, 1.88, 0.07),  # the nose: corners angled in plan
        (2.88, 0.77, 0.66, lz - 0.02, 1.06, 1.69, 1.01, 1.83, 0.05),  # the nose's chamfer ring
    ]
    if far:
        rows = [rows[k] for k in (1, 2, 4, 5)]
    return [arty_section(*r) for r in rows]


def mort_bed_sections(far):
    """The chassis under the bed (narrow between the tyres, the deck plate over them) as one loft along x, from a chamfer ring
    at the rear into the cab's back wall."""
    deck = SPECS["tank_mortar"]["deck"]
    lz = MORT_LOW_Z
    z_side = (lz + deck) / 2
    rows = [
        (-2.42, 0.78, 0.64, lz + 0.03, MORT_W - 0.05, z_side, MORT_W - 0.05, deck - 0.04, 0.04),
        (-2.36, 0.74, MORT_LOW_W, lz, MORT_W, z_side, MORT_W, deck, 0.05),
        (0.98, 0.74, MORT_LOW_W, lz, MORT_W, z_side, MORT_W, deck, 0.05),
    ]
    if far:
        rows = rows[1:]
    return [arty_section(*r) for r in rows]


def mort_wheel(g, x, side, far, mid=False):
    """One big off-road tyre (rubber round a steel disc) with its back closed; far: a plain 8-sided drum, medium (#252) a 12-sided one."""
    r, w = MORT_WHEEL_R, MORT_WHEEL_W
    n = 8 if far else 12 if mid else MORT_TYRE_SIDES
    z = wheel_lift(r, n, side)
    y = side * MORT_WHEEL_Y
    sh = tyre_shader(x, z, r, 0.55, disc=WHEEL_DISC)
    if far or mid:
        return shapes.tube(g, (x, y - side * w / 2, z), (x, y + side * w / 2, z), r, n, P_TRACK, sh)
    count = shapes.wheel(g, (x, y, z), Vector((0.0, side, 0.0)), r, w, n, P_TRACK, sh, rim=0.55, hub=0.28)
    count += shapes.wheel(g, (x, y, z), Vector((0.0, -side, 0.0)), r, w, n, P_TRACK, sh, face_only=True)
    return count


def mort_hub_fittings(g):
    """#201: the hub model's parts on the cab and the bed (tools/sculta/units/mortar/lod0/ and the shared ones)."""
    fore, aft, down = (1.0, 0.0, 0.0), (-1.0, 0.0, 0.0), (0.0, 0.0, -1.0)
    for name in ("mortar_cab_lod0", "mortar_bed_lod0"):
        hub_part(g, name, unit="mortar")
    for side in (1, -1):
        hub_part(g, "tow_hook", (2.995, side * 0.62, 0.84), scale=0.75, hide=aft, unit=SHARED)
        hub_part(g, "tow_hook", (-2.41, side * 0.42, 0.9), _FACE_BACK, scale=0.65, hide=fore, unit=SHARED)
        hub_part(g, "rear_lamp", (MORT_WALL[0] - MORT_WALL[3], side * 0.95, 1.2), _FACE_BACK, scale=0.95, hide=fore, unit=SHARED)
    hub_part(g, "antenna", (1.12, -0.8, 2.5), scale=0.85, hide=down, unit=SHARED)


def mort_fender(g, x, side, part, shader, segs=4):
    """A flared wheel arch over a tyre: a plate bent round it (seen from the side, an arc about the axle), standing a little
    out from the body (the sheet's arches)."""
    zc = wheel_lift(MORT_WHEEL_R, MORT_TYRE_SIDES, side)
    r0, r1 = MORT_WHEEL_R + 0.06, MORT_WHEEL_R + 0.11
    y0, y1 = side * (MORT_WHEEL_Y - MORT_WHEEL_W / 2 - 0.02), side * (MORT_WHEEL_Y + MORT_WHEEL_W / 2 + 0.05)
    a0, a1 = 0.32, math.pi - 0.32
    sections = []
    for k in range(segs + 1):
        a = a0 + (a1 - a0) * k / segs
        c, s = math.cos(a), math.sin(a)
        sections.append([Vector((x + c * r, y, zc + s * r)) for r, y in ((r0, y0), (r0, y1), (r1, y1), (r1, y0))])
    first = len(g.f)
    n = shapes.loft(g, sections, part, shader)
    soften(g, first, first + 8 * segs)
    return n


def slit(g, a, b, normal, h, shader):
    """A slit window: a thin dark pane `h` high from a to b (its long edge, on the face), standing a little proud along
    `normal`; `normal` x (b - a) points up the face."""
    a, b, n = Vector(a), Vector(b), Vector(normal).normalized()
    up = n.cross(b - a).normalized()
    pts = [p + up * t + n * o for p in (a, b) for t in (0.0, h) for o in (-0.01, 0.012)]
    return add_hull(g, pts, P_METAL, shader)


def mort_upper_side(z):
    """The cab's upper side (from the belt line leaning in to the roof chamfer): (|y| at z, the outward normal's (y, z))."""
    (ya, za), (yb, zb) = (MORT_W, 1.76), (1.0, 2.37)
    ny, nz = zb - za, -(yb - ya)
    k = math.hypot(ny, nz)
    return ya + (yb - ya) * (z - za) / (zb - za), (ny / k, nz / k)


def mort_rack(g, x, side, far, mid=False):
    """A bomb rack against a bed wall by the cab: a low steel frame holding two rows of three rounds upright (their fins in
    it, their noses out of it). Far: the frame and the noses' top as one box."""
    deck = SPECS["tank_mortar"]["deck"]
    y = side * 0.83
    steel = metal(METAL_LIGHT, ao_lo=0.6)
    if far or mid:  # the frame and the noses' top as one box (the rounds are 12 cm across: under a pixel)
        box_at(g, (x, y, deck + 0.21), (0.44, 0.32, 0.42), P_FIT, paint(grime=0.0, ao_lo=0.5))
        return
    shapes.bevel_box(g, (x, y, deck + 0.14), (0.46, 0.34, 0.28), P_FIT, paint(grime=0.0, ao_lo=0.5), bevel=0.025)
    rnd = metal(hexc("#8a8770"), ao_lo=0.6)  # the rounds' bodies, a dull brass-olive, any side
    for i in (-1, 0, 1):
        for j in (-1, 1):
            base = (x + i * 0.14, y + j * 0.08, deck + 0.28)
            shapes.revolve(g, base, UP, [(0.058, 0.0), (0.058, 0.12), (0.0, 0.25)], 6, P_METAL, rnd, cap_top=False)
    box_at(g, (x, y, deck + 0.3), (0.5, 0.04, 0.04), P_METAL, steel)  # the strap across the noses


def mort_slits(g, glass):
    """The slit windows' panes."""
    # the slit windows: two in the armoured windscreen, one in each upper side (kept far: they make it a cab)
    (wx0, wz0), (wx1, wz1) = (2.04, 2.43), (2.42, 1.97)
    nx, nz = wz0 - wz1, wx1 - wx0
    k = math.hypot(nx, nz)
    nx, nz = nx / k, nz / k
    f = 0.32  # the slits' foot, this share up the windscreen from its top
    fx, fz = wx0 + (wx1 - wx0) * (1 - f), wz0 + (wz1 - wz0) * (1 - f)
    for ya, yb in ((0.12, 0.78), (-0.78, -0.12)):
        slit(g, (fx, ya, fz), (fx, yb, fz), (nx, 0.0, nz), 0.12, glass)
    for side in (1, -1):
        yy, (ny, nz2) = mort_upper_side(2.08)
        a, b = (1.25, side * yy, 2.08), (1.85, side * yy, 2.08)
        if side > 0:  # the slit's long edge runs so that normal x edge points up the face
            a, b = b, a
        slit(g, a, b, (0.0, side * ny, nz2), 0.11, glass)


def mort_plates(g, deck, pt):
    """The number and logo plates."""
    x0, x1, wh, wt = MORT_WALL
    # #111: the tactical number big on the cab's roof (read from the rear) beside the side's logo, the number on the bed walls'
    # sides and the tailgate, the logo on the doors
    number_plate(g, (1.46, -0.38, 2.5), UP, 0.5, P_HULL, pt, right=(0.0, -1.0, 0.0))
    logo_plate(g, (1.46, 0.52, 2.5), UP, 0.58, P_HULL, pt, right=(0.0, -1.0, 0.0))  # #174: 0.5 m before
    for side in (1, -1):
        number_plate(g, (-1.25, side * MORT_W, deck + wh / 2), (0.0, side, 0.0), 0.3, P_HULL, pt)
        logo_plate(g, (1.47, side * MORT_W, 1.51), (0.0, side, 0.0), 0.42, P_HULL, pt)
    number_plate(g, (x0 - wt, 0.0, deck + wh / 2 - 0.01), (-1.0, 0.0, 0.0), 0.3, P_HULL, pt)


def mort_grille_frame(g, pt):
    """The frame standing proud round the painted grille."""
    (gx, gy, gz), (_, sy, sz) = MORT_GRILLE
    for zz in (gz - sz / 2 - 0.02, gz + sz / 2 + 0.02):
        box_at(g, (gx + 0.015, gy, zz), (0.03, sy + 0.08, 0.04), P_HULL, pt)
    for yy in (gy - sy / 2 - 0.02, gy + sy / 2 + 0.02):
        box_at(g, (gx + 0.015, yy, gz), (0.03, 0.04, sz), P_HULL, pt)


def mort_hull(s, far, mid=False, hub=False):
    """`mid` (#252, medium): the near cab and bed; 12-sided drum tyres, boxes for walls, crates, racks and lamps, the wheel arches in
    two segments, no door steps or grille frame. `hub` (#201): the hub level: the near cab, bed, walls and (rounder) arches, all else Sculta's
    parts (mort_hub_fittings), the wheels the trucks' shared one (truck_wheels), its faces no one sees left out (cull)."""
    g = Geo()
    deck = s["deck"]
    pt = paint()
    fit = paint(grime=0.0, ao_lo=0.5)
    steel = metal(METAL)
    glass = glow(GLASS)
    for side in (1, -1):
        for x in MORT_WHEELS_X if not hub else ():
            mort_wheel(g, x, side, far, mid=mid)
    loft_bands(g, mort_cab_sections(far), P_HULL, pt, soft=() if far else (0, 2, 5), crease=ARTY_CREASE)
    loft_bands(g, mort_bed_sections(far), P_HULL, pt, soft=() if far else (0,), crease=ARTY_CREASE)
    # the bed's low walls (the sides and the tailgate): plates on the deck's edges
    x0, x1, wh, wt = MORT_WALL
    wall = box_at if far or mid else shapes.bevel_box
    kw = {} if far or mid else {"bevel": 0.02}
    for side in (1, -1):
        wall(g, ((x0 + x1) / 2, side * (MORT_W - wt / 2), deck + wh / 2), (x1 - x0, wt, wh), P_HULL, pt, **kw)
    wall(g, (x0 - wt / 2, 0.0, deck + (wh - 0.02) / 2), (wt, 2 * MORT_W, wh + 0.02), P_HULL, pt, **kw)
    if hub:
        for side in (1, -1):
            for x in MORT_WHEELS_X:
                mort_fender(g, x, side, P_HULL, pt, segs=9)
        body = len(g.f)
        mort_grille_frame(g, pt)
        mort_hub_fittings(g)
        cull(g, "hull", solid=body)
        truck_wheels(g, [(x, MORT_WHEEL_R, MORT_WHEEL_R) for x in MORT_WHEELS_X], MORT_WHEEL_Y, scale=1.0, closed=True)
        mort_slits(g, glass)
        mort_plates(g, deck, pt)
        return g
    # the bumper (it sets the front) and the tow hitch (the rear), the whip at the cab's back corner (the height)
    (box_at if far or mid else shapes.bevel_box)(g, (2.92, 0.0, 0.86), (0.16, 2.3, 0.3), P_METAL, steel, **({} if far or mid else {"bevel": 0.04}))
    box_at(g, (x0 - wt - 0.035, 0.0, 0.86), (0.07, 0.4, 0.14), P_METAL, steel)
    whip(g, 1.12, -0.8, 2.5, 1.3)
    mort_slits(g, glass)
    mort_plates(g, deck, pt)
    # behind the bed, on the walls by the cab: two bomb racks; at the rear corners: ammunition crates (all off the turntable's
    # sweep: the tube, its bipod and baseplate turn within 0.75 m of the origin)
    for side in (1, -1):
        mort_rack(g, 0.62, side, far, mid=mid)
    crate = box_at if far or mid else shapes.bevel_box
    ck = {} if far or mid else {"bevel": 0.03}
    crate(g, (-1.82, 0.68, deck + 0.19), (0.62, 0.42, 0.38), P_FIT, fit, **ck)
    crate(g, (-1.82, -0.7, deck + 0.17), (0.5, 0.38, 0.34), P_FIT, fit, **ck)
    if not far:
        crate(g, (-1.78, 0.66, deck + 0.38 + 0.13), (0.42, 0.32, 0.26), P_FIT, fit, **ck)
        crate(g, (-1.2, -0.78, deck + 0.13), (0.36, 0.26, 0.26), P_FIT, fit, **ck)
    if far:
        return g
    # wheel arches; a step under each door; headlamps and the grille's surround on the nose; tail lamps
    for side in (1, -1):
        for x in MORT_WHEELS_X:
            mort_fender(g, x, side, P_HULL, pt, segs=3 if mid else 4)
        if mid:  # the lamps as boxes: bright dots; no steps
            box_at(g, (2.885, side * 0.8, 1.44), (0.07, 0.17, 0.17), P_METAL, glow(LAMP))
            box_at(g, (x0 - wt - 0.01, side * 0.95, 1.16), (0.03, 0.18, 0.1), P_METAL, glow(REAR_LAMP))
            continue
        box_at(g, (1.18, side * 1.08, 0.78), (0.26, 0.28, 0.05), P_METAL, metal(METAL_LIGHT))
        shapes.tube(g, (2.86, side * 0.8, 1.44), (2.91, side * 0.8, 1.44), 0.1, 8, P_METAL, glow(LAMP))
        box_at(g, (x0 - wt - 0.01, side * 0.95, 1.16), (0.03, 0.18, 0.1), P_METAL, glow(REAR_LAMP))
    if not mid:
        mort_grille_frame(g, pt)
    # a fuel tank under each side of the bed between the axles (the sheet's green drums)
    for side in (1, -1):
        shapes.tube(g, (-0.62, side * 0.98, 0.88), (0.62, side * 0.98, 0.88), 0.2, 8 if mid else 10, P_FIT, fit)
    return g


def mort_turntable(s, far, ring_p, mid=False, hub=False):
    """The turntable: a low round base on the bed (a soft bevel round its top, a band round it) and the mortar's square
    baseplate on it under the breech."""
    g = Geo()
    deck = s["deck"]
    pt = paint(grime=0.0, ao_lo=0.5)
    _, gun_p, _ = pivots(s)
    n = 8 if far else 12 if mid else 24 if hub else 16

    def ring(z, r):
        return [Vector((ring_p.x + math.cos(TAU * i / n) * r, math.sin(TAU * i / n) * r, z)) for i in range(n)]

    if far:
        shapes.loft(g, [ring(deck, 0.66), ring(deck + 0.1, 0.66)], P_TURRET, pt)
        box_at(g, (gun_p.x, 0.0, deck + 0.135), (0.64, 0.64, 0.07), P_TURRET, pt)
        return g
    loft_bands(g, [ring(deck, 0.66), ring(deck + 0.06, 0.66), ring(deck + 0.1, 0.62)], P_TURRET, pt, soft=(1,), crease=set())
    if mid:  # no band; the baseplate a plain box
        box_at(g, (gun_p.x, 0.0, deck + 0.135), (0.64, 0.64, 0.07), P_TURRET, pt)
        return g
    band = [ring(deck + 0.01, 0.655), ring(deck + 0.018, 0.675), ring(deck + 0.062, 0.675), ring(deck + 0.07, 0.655)] if hub else [ring(deck + 0.015, 0.675), ring(deck + 0.065, 0.675)]
    shapes.loft(g, band, P_TURRET, pt, close_ends=False, crease=set())
    if hub:  # #201: Sculta's baseplate, ribbed, with its cup, clamps and grips
        hub_part(g, "mortar_plate_lod0", (gun_p.x, 0.0, deck + 0.1), hide=-UP, unit="mortar")
        cull(g, "turret")
        return g
    shapes.bevel_box(g, (gun_p.x, 0.0, deck + 0.135), (0.64, 0.64, 0.07), P_TURRET, pt, bevel=0.025)
    return g


def mort_gun(s, far, gun_p, mid=False, hub=False):
    """The mortar (its origin the breech pivot on the baseplate): a short fat tube raised MORT_TUBE's elevation toward the
    front, a rounded breech cap, a clamp collar, a flared mouth with a dark bore (the muzzle at the mouth's centre), a bipod
    from the collar down to the turntable ahead of the breech and a sight on the collar's left. It turns with the turret and
    never pitches on its own (the view draws turret and gun as one part). The tube is in the fittings' canvas olive (as the
    sheet's olive mortar on the grey truck, any side): a light stroke over the camo that still reads at the widest zoom."""
    g = Geo()
    L, r, el = MORT_TUBE
    deck = s["deck"]
    pt = paint(grime=0.0, ao_lo=0.55)
    d = Vector((math.cos(el), 0.0, math.sin(el)))
    dark = glow(GRILLE)
    if hub:  # #201: Sculta's tube (along +X, turned up here) and bipod
        hub_part(g, "mortar_tube_lod0", gun_p, Matrix.Rotation(-el, 3, "Y"), unit="mortar")
        hub_part(g, "mortar_bipod_lod0", gun_p, unit="mortar")
        cull(g, "gun")
        return g
    if far:
        shapes.revolve(g, gun_p, d, [(0.15, -0.16), (r + 0.03, -0.06, True), (r, 0.0), (r, L - 0.2, True), (r + 0.03, L - 0.2), (r + 0.03, L)],
                       8, P_FIT, pt, cap_bottom=True, cap_top=False)
        shapes.revolve(g, gun_p, d, [(r - 0.005, L - 0.001), (0.0, L - 0.001)], 8, P_METAL, dark, cap_top=False)
        for side in (1, -1):
            board(g, gun_p + d * 0.96, (gun_p.x + 0.72, side * 0.42, deck + 0.12), 0.06, 0.06, (1.0, 0.0, 0.0), P_METAL, metal(METAL_LIGHT))
        return g
    n = 8 if mid else 14
    prof = [(0.11, -0.2), (r, -0.16), (r + 0.035, -0.08), (r + 0.035, 0.04), (r, 0.12, True), (r, 0.86, True), (r + 0.035, 0.88),
            (r + 0.035, 1.04), (r, 1.06, True), (r, L - 0.22, True), (r + 0.03, L - 0.19), (r + 0.035, L - 0.02), (r - 0.025, L)]
    shapes.revolve(g, gun_p, d, prof, n, P_FIT, pt, cap_bottom=True, cap_top=False)
    shapes.revolve(g, gun_p, d, [(r - 0.025, L), (r - 0.025, L - 0.16), (0.0, L - 0.16)], n, P_METAL, dark, cap_top=False)
    # the bipod: two legs from the collar splayed out and down to feet on the turntable, a cross screw between them
    leg = metal(METAL_LIGHT, ao_lo=0.6)
    top = gun_p + d * 0.96
    feet = [Vector((gun_p.x + 0.72, side * 0.42, deck + 0.12)) for side in (1, -1)]
    for f in feet:
        shapes.tube(g, top, f, 0.032, 4 if mid else 6, P_METAL, leg)
        box_at(g, f - Vector((0.0, 0.0, 0.01)), (0.14, 0.1, 0.04), P_METAL, leg)
    if not mid:  # the cross screw
        a, b = (top + (feet[0] - top) * 0.55), (top + (feet[1] - top) * 0.55)
        shapes.tube(g, a, b, 0.025, 6, P_METAL, leg)
    # the sight on the collar's left, a small box leaning with the tube
    rot = Matrix.Rotation(-el, 3, "Y")
    box_at(g, gun_p + d * 1.0 + Vector((0.0, r + 0.08, 0.0)), (0.16, 0.08, 0.1), P_METAL, metal(METAL), rot=rot)
    return g


# ---------------------------------------------------------------------------
# Lynx: a light tracked tank, the Bison's lighter cousin (issue #140)
# ---------------------------------------------------------------------------

# The turret ring stands on the origin (the sim turns the muzzle about the unit's centre, so the flame leaves the barrel's
# tip at any turret heading) and the hull is built LYNX_DX forward of it: the turret sits a little back on the hull, as on
# the sheet. Running gear (x, z, r in the side plane): four road wheels on trailing arms, the raised front idler, the rear
# drive sprocket; the belt's inner face wraps them, its pads touch the ground (z = 0)
LYNX_DX = 0.25
LYNX_BELT_Z = shapes.TRACK_THICK + shapes.TRACK_PAD
LYNX_ROAD_R = 0.3
LYNX_ROAD_SIDES = 11  # the road wheels' sides (near)
LYNX_ROAD = [(LYNX_DX + 1.35 - 0.9 * i, LYNX_BELT_Z + LYNX_ROAD_R, LYNX_ROAD_R) for i in range(4)]
LYNX_IDLER = (LYNX_DX + 2.1, 0.55, 0.18)
LYNX_SPROCKET = (LYNX_DX - 2.08, 0.62, 0.24)
LYNX_TRACK_W, LYNX_TRACK_Y = 0.42, 1.07  # belt width, centre line (|y|): narrow tracks
LYNX_LOW_W = 0.78  # the lower hull's half width between the tracks
LYNX_ARM_Y = 0.84  # the suspension arms' centre plane (|y|), between the lower hull and the road wheels' inner faces
LYNX_GLACIS = ((1.45, 1.29), (2.3, 0.98))  # hull-relative (x, top z) where the glacis starts (after its chamfer) and ends
LYNX_BASKET = (-1.12, -1.5, 0.68, 0.14, 0.5)  # the turret's rear basket: x from, x to (from the ring), half width, floor and rail z above the turret foot


def lynx_glacis_z(x):
    """The glacis' top z at hull-relative x (one plane from LYNX_GLACIS's first point to its second)."""
    (xa, za), (xb, zb) = LYNX_GLACIS
    return za + (zb - za) * (x - xa) / (xb - xa)


def lynx_hull_sections(far):
    """The hull as one loft along x (rear to nose, hull-relative x; built LYNX_DX forward): a slim T-shaped section (the narrow
    lower hull between the tracks, high off the ground; thin fenders over the tracks; the upper hull's sides sloping in to the
    deck; the top edges chamfered 5 cm), a short chamfer ring at the rear plate's top, the belly rising to the rear plate,
    the flat deck, a chamfer into the long glacis (one plane), the belly rising to the nose under it, and the fenders
    dropping over the idler. Rows: (x, belly z, fender underside z, fender top z, top z, fender half width, deck half
    width). Far: without the rear chamfer ring and the ring where the belly starts to rise."""
    hw_low, b = LYNX_LOW_W, 0.05
    rows = [
        (-2.46, 0.62, 0.98, 1.04, 1.25, 1.28, 1.06),  # the rear plate's top edge
        (-2.4, 0.56, 0.98, 1.04, 1.32, 1.32, 1.1),
        (-1.95, 0.46, 0.98, 1.04, 1.32, 1.32, 1.1),   # the belly rises to the rear plate
        (1.33, 0.46, 0.98, 1.04, 1.32, 1.32, 1.1),    # the deck's front edge
        (LYNX_GLACIS[0][0], 0.46, 0.98, 1.04, LYNX_GLACIS[0][1], 1.32, 1.1),  # chamfer into the glacis
        (1.85, 0.46, 0.93, 0.98, lynx_glacis_z(1.85), 1.32, 1.09),  # the belly starts to rise to the nose
        (LYNX_GLACIS[1][0], 0.6, 0.84, 0.89, LYNX_GLACIS[1][1], 1.32, 1.08),  # the glacis meets the nose plate
        (2.5, 0.74, 0.84, 0.885, 0.94, 1.26, 1.02),   # the nose
    ]
    if far:
        rows = [rows[k] for k in (1, 2, 3, 4, 6, 7)]
    sections = []
    for x, z_lo, z_sp, z_f, z_top, w, wt in rows:
        half = [(hw_low, z_lo), (hw_low, z_sp), (w, z_sp), (w, z_f), (wt, z_top - b), (wt - b, z_top)]
        ring_ = [(0.0, z_lo)] + half + [(0.0, z_top)] + [(-y, z) for y, z in reversed(half)]
        sections.append([Vector((LYNX_DX + x, y, z)) for y, z in ring_])
    # ring vertices: 0 belly centre, 1-6 the +y half, 7 the top centre, 8-13 the -y half; the chamfer bands (5-6, 8-9)
    # round, every other lengthwise edge sharp
    return sections, {0, 1, 2, 3, 4, 7, 10, 11, 12, 13}


def lynx_hull(s, far, mid=False, hub=False):
    """`mid` (#252, medium): the near hull; belts without pads, wheels as discs, one rod for each suspension arm, boxes for the lamps.
    `hub` (#449): the near hull and plates with Sculta's running gear and fittings (lynx_hub_running_gear, lynx_hub_hull_fittings)."""
    g = Geo()
    pt = paint()
    dx = LYNX_DX
    sections, crease = lynx_hull_sections(far)
    loft_bands(g, sections, P_HULL, pt, soft=() if far else (0, 3), crease=crease)
    if hub:
        lynx_hub_running_gear(g)
    else:
        # the tracks: a narrow belt round the wheels, open to the side (no skirts: the wheels, the arms and the belly's height
        # show); links on the run below the fenders
        circles = [LYNX_IDLER, LYNX_SPROCKET] + LYNX_ROAD
        if far or mid:
            drop = shapes.TRACK_PAD  # no pads: the belt itself stands on the ground
            circles = [(x, z - drop, r) for x, z, r in circles]
        path = convex_path(circles, TAU / (6 if far else 8 if mid else 10))
        for side in (1, -1):
            y = side * LYNX_TRACK_Y
            shapes.track_run(g, path, LYNX_TRACK_W, 0.28, P_TRACK, track_shader, links=not (far or mid), y=y, pads_below=0.5)
            ax = Vector((0.0, side, 0.0))
            idler, sprocket, road = circles[0], circles[1], circles[2:]
            for x, z, r in road:  # far, medium: each wheel just its outer face, a disc (8 sides far, 10 medium)
                shapes.wheel(g, (x, y, z), ax, r, 0.3, 8 if far else 10 if mid else LYNX_ROAD_SIDES, P_TRACK, road_wheel_shader(x, z, r, METAL_LIGHT),
                             rim=0.78, hub=0.3, face_only=far or mid)
            x, z, r = idler
            shapes.wheel(g, (x, y, z), ax, r, 0.3, 8, P_TRACK, wheel_shader(METAL), rim=0.6, hub=0.35, face_only=far or mid)
            x, z, r = sprocket
            shapes.wheel(g, (x, y, z), ax, r, 0.3, 8, P_TRACK, wheel_shader(METAL), rim=0.85, hub=0.4, face_only=far or mid)
    # #111: the tactical number big on the glacis (read from the rear, facing up for the game camera) and on the rear plate
    gx = 1.88
    nrm = (LYNX_GLACIS[0][1] - LYNX_GLACIS[1][1], 0.0, LYNX_GLACIS[1][0] - LYNX_GLACIS[0][0])
    number_plate(g, (dx + gx, 0.0, lynx_glacis_z(gx)), nrm, 0.42, P_HULL, pt, right=(0.0, -1.0, 0.0))
    number_plate(g, (dx + (-2.4 if far else -2.46), 0.0, 0.94), (-1.0, 0.0, 0.0), 0.26, P_HULL, pt)  # far: no rear chamfer ring
    if far:
        return g
    if hub:
        lynx_hub_hull_fittings(g, s["deck"])
        return g
    # the suspension: a trailing arm (light steel, so it shows against the dark lower hull) from a pivot on the lower hull,
    # ahead of each road wheel, back down to its hub (the sheet's arms, seen between the wheels), a dark pivot boss
    steel = metal(METAL)
    for side in (1, -1):
        y = side * LYNX_ARM_Y
        for x, z, r in LYNX_ROAD:
            pivot = (x + 0.45, y, z + 0.25)
            board(g, (x, y, z), pivot, 0.13, 0.07, (0.0, 1.0, 0.0), P_TRACK, metal(METAL_LIGHT, ao_lo=0.7))
            if not mid:
                box_at(g, (pivot[0], y + side * 0.01, pivot[2]), (0.13, 0.1, 0.13), P_TRACK, steel)
    # lamps: headlamps on the fenders' fronts, red lamps on the rear plate; tow hooks on the nose, a towing bar at the rear
    for side in (1, -1):
        box_at(g, (dx + 2.34, side * 1.16, 0.94), (0.14, 0.16, 0.11), P_METAL, glow(LAMP))
        box_at(g, (dx - 2.475, side * 1.0, 1.12), (0.04, 0.16, 0.08), P_METAL, glow(REAR_LAMP))
        if not mid:
            box_at(g, (dx + 2.53, side * 0.55, 0.82), (0.08, 0.1, 0.12), P_METAL, steel)
    if not mid:
        box_at(g, (dx - 2.5, 0.0, 0.7), (0.08, 0.9, 0.1), P_METAL, steel)
    return g


LYNX_LINK_PITCH = 0.22  # the hub track's pitch (tools/sculta/units/lynx/lod0/lynx_link)
_MIRROR_Y = Matrix.Diagonal((1.0, -1.0, 1.0))  # a Sculta part made for the left side (outer face +Y), for the right one


def lynx_hub_running_gear(g):
    """#449: the hub model's running gear, both sides, on the near model's circles. Closed parts: the Lynx has no skirts and a high
    belly, so the far side's wheels and links are seen from inside. Left out are only faces that lie on another part or on
    the ground, and the guide horns of the top run, which hides them under the fender."""
    places, step = track_places([LYNX_IDLER, LYNX_SPROCKET] + LYNX_ROAD, LYNX_LINK_PITCH)

    def on_wheel(p, n):  # the backs of the hub cap and the nuts
        return n.y < -0.9 and p.y > 0.0

    def on_sprocket(p, n):  # the backs of the drum, the hub cap and the bolts (not the toothed ring's, y 0.08)
        return n.y < -0.9 and p.y > -0.11 and abs(p.y - 0.08) > 0.005

    def on_link(top, ground):
        def drop(p, n):
            if abs(p.y) < 0.04 and p.z < 0.012:  # the horn: its foot, and all of it on the top run
                return top or n.z > 0.9
            return n.y < -0.9 and p.y > 0.15 or ground and n.z > 0.9 and p.z > 0.09
        return drop

    (xi, zi, ri), (xs, zs, rs) = LYNX_IDLER, LYNX_SPROCKET
    for side in (1, -1):
        y = side * LYNX_TRACK_Y
        face = None if side > 0 else _FACE_BACK
        for x, z, r in LYNX_ROAD:
            hub_part(g, "lynx_wheel", (x, y, z), face, tones={"roadwheel": road_wheel_shader(x, z, r, WHEEL_DISC, edge=(0.785, 0.795))},
                     unit="lynx", drop=on_wheel)
            hub_part(g, "lynx_arm", (x, side * LYNX_ARM_Y, z), None if side > 0 else _MIRROR_Y, unit="lynx")
        hub_part(g, "lynx_idler", (xi, y, zi), face, unit="lynx", drop=lambda p, n: n.y < -0.9 and p.y > -0.05)
        hub_part(g, "lynx_sprocket", (xs, y, zs), face, unit="lynx", drop=on_sprocket)
        for x in (0.9, 0.0, -0.9):  # the return rollers, between the road wheels, under the top run
            x += LYNX_DX
            z = zs + rs + (zi + ri - zs - rs) * (x - xs) / (xi - xs) - 0.07
            hub_part(g, "lynx_roller", (x, y, z), face, unit="lynx", drop=lambda p, n: n.y < -0.9 and p.y > 0.0)
        for p, m in places:
            hub_part(g, "lynx_link", (p.x, y, p.z), m if side > 0 else m @ _FACE_BACK, scale=(step / LYNX_LINK_PITCH, 1.0, 1.0), unit="lynx",
                     drop=on_link(top=m[2][2] > 0.95, ground=p.z < LYNX_BELT_Z + 0.001))


LYNX_HUB_ANTENNA = (0.12 + 1.3) / 1.67  # the shared antenna (1.67 m) scaled to the near whip's height


def lynx_slope(x, side):
    """(at, rot) of a Sculta part on the upper hull's sloped side at hull-relative x: its X along the hull, Y up the slope, Z out."""
    (ya, za), (yb, zb) = (1.32, 1.04), (1.1, 1.27)  # lynx_hull_sections: the fender's edge, the deck's chamfer
    k = math.hypot(ya - yb, zb - za)
    up, out = Vector((0.0, side * (yb - ya) / k, (zb - za) / k)), Vector((0.0, side * (zb - za) / k, (ya - yb) / k))
    return (LYNX_DX + x, side * (ya + yb) / 2, (za + zb) / 2), Matrix(((1.0, 0.0, 0.0), (0.0, up.y, out.y), (0.0, up.z, out.z)))


def lynx_hub_hull_fittings(g, deck):
    """#449: the hub model's fittings on the hull (Sculta parts). The two sides differ: a stowage box and tools on the left, the exhaust
    and a tow cable on the right. All of it lies under the turret's sweep (z 1.34)."""
    dx, down, fore, aft = LYNX_DX, (0.0, 0.0, -1.0), (1.0, 0.0, 0.0), (-1.0, 0.0, 0.0)

    def on_slope(p, n):
        return n.z < -0.9 and p.z < 0.02

    for name, x, side in (("lynx_bin", -1.55, 1), ("lynx_tools", 0.05, 1), ("lynx_exhaust", -1.7, -1), ("lynx_cable", -0.2, -1)):
        at, rot = lynx_slope(x, side)
        hub_part(g, name, at, rot, unit="lynx", drop=on_slope)
    for side in (1, -1):
        hub_part(g, "headlamp", (dx + 2.3, side * 1.17, 0.895), scale=0.85, hide=down, unit=SHARED)
        hub_part(g, "rear_lamp", (dx - 2.46, side * 0.98, 1.12), _FACE_BACK, scale=0.85, hide=fore, unit=SHARED)
        hub_part(g, "tow_hook", (dx + 2.5, side * 0.6, 0.84), scale=0.85, hide=aft, unit=SHARED)
        hub_part(g, "tow_hook", (dx - 2.46, side * 0.7, 0.66), _FACE_BACK, scale=0.75, hide=fore, unit=SHARED)
        hub_part(g, "lynx_flap", (dx - 2.44, side * LYNX_TRACK_Y, 0.98), unit="lynx")
        # two spare links on the nose plate, their ground side out
        hub_part(g, "lynx_link", (dx + 2.5, side * 0.22, 0.84), Matrix(((0.0, 0.0, 1.0), (0.0, -1.0, 0.0), (1.0, 0.0, 0.0))), scale=(0.85, 1.0, 0.7),
                 unit="lynx", drop=lambda p, n: p.z < 0.005 and n.z < 0.9)
    hub_part(g, "tow_eye", (dx - 2.46, 0.0, 0.7), _FACE_BACK, scale=0.75, hide=fore, unit=SHARED)  # the towing eye under the rear number
    # the driver's hatch, on the place of the near model's painted one, in the glacis' plane
    (xa, za), (xb, zb) = LYNX_GLACIS
    k = math.hypot(xb - xa, zb - za)
    c, sn = (xb - xa) / k, (za - zb) / k
    hub_part(g, "lynx_driver", (dx + 1.68, -0.64, lynx_glacis_z(1.68)), Matrix(((c, 0.0, sn), (0.0, 1.0, 0.0), (-sn, 0.0, c))), unit="lynx",
             drop=lambda p, n: n.z < -0.9)
    hub_part(g, "lynx_vision", (dx + 1.27, -0.64, deck), hide=down, unit="lynx")  # his periscopes on the deck's front edge, clear of the glacis' sticker


def lynx_turret(s, far, ring_p, mid=False, hub=False):
    """The Bison's turret smaller (wedge_turret_shell at 0.6 x 0.62): low, the same wedge face; a mantlet; a commander's
    cupola and a loader's hatch, a sight; a mesh basket on the rear with one bag in it; one whip antenna. `hub` (#449): the same shell, mantlet and plates,
    the rest Sculta's parts on the near model's places."""
    g = Geo()
    tx, deck, h = ring_p.x, s["deck"], s["turret_h"]
    pt = paint(grime=0.0, ao_lo=0.5)
    z0, z1 = deck + 0.02, deck + h
    b = 0.06
    outline = wedge_turret_shell(g, tx, z0, z1, b, pt, sx=0.6, sy=0.62)
    _, gun_p, _ = pivots(s)
    if far or mid:
        box_at(g, (gun_p.x + 0.07, 0.0, gun_p.z), (0.36, 0.42, 0.3), P_TURRET, pt)
    else:
        shapes.bevel_box(g, (gun_p.x + 0.07, 0.0, gun_p.z), (0.36, 0.42, 0.3), P_TURRET, pt, bevel=0.05)
    if hub:
        logo_plate(g, (tx - 0.76, -0.06, z1), UP, 0.6, P_TURRET, pt, right=(0.0, -1.0, 0.0))
        wedge_side_logos(g, tx, outline, z0, z1, b, -0.12, z0 + 0.3, 0.34, pt)
        down = (0.0, 0.0, -1.0)
        hub_part(g, "lynx_mantlet", (gun_p.x + 0.25, 0.0, gun_p.z), hide=(-1.0, 0.0, 0.0), unit="lynx")
        hub_part(g, "lynx_basket", (tx + LYNX_BASKET[0], 0.0, z0 + LYNX_BASKET[3]), unit="lynx")
        hub_part(g, "lynx_cupola", (tx - 0.22, 0.32, z1), hide=down, unit="lynx")
        hub_part(g, "lynx_hatch", (tx - 0.22, -0.32, z1), hide=down, unit="lynx")
        hub_part(g, "lynx_sight", (tx + 0.3, 0.5, z1), hide=down, unit="lynx")
        hub_part(g, "antenna", (tx - 0.86, 0.56, z1), scale=(0.85, 0.85, LYNX_HUB_ANTENNA), hide=down, unit=SHARED)
        for side in (1, -1):  # the part's X out of the side, -Y to the front; behind them the side stays clear for a look's sticker (tank_view.js STICKERS_AT)
            hub_part(g, "lynx_smoke", (tx + 0.33, side * 0.795, z0 + 0.36), Matrix(((0.0, -1.0, 0.0), (side, 0.0, 0.0), (0.0, 0.0, 1.0))),
                     hide=(0.0, -side, 0.0), unit="lynx")
        return g
    # the mesh basket across the bustle: a floor, dark mesh walls (back and sides) and lighter top rails, open at the top;
    # one canvas bag in it, standing a little above the rails
    xa, xb, hw, zf, zr = LYNX_BASKET
    fit = paint(grime=0.0, ao_lo=0.5)
    mesh = metal(hexc("#4e5354"), ao_lo=0.6)
    rail = metal(METAL_LIGHT, ao_lo=0.6)
    xm, xl = tx + (xa + xb) / 2, xa - xb
    if far:
        box_at(g, (xm, 0.0, z0 + (zf + zr) / 2), (xl, 2 * hw, zr - zf), P_METAL, mesh)
        box_at(g, (xm + 0.02, 0.12, z0 + zr + 0.03), (0.26, 0.62, 0.06), P_FIT, fit)
    else:
        # the floor; the walls open: posts (seven across the back, two more along each side), a rail half way up and
        # one round the top (seen through, so it reads as a basket, not a box). Medium: the floor, three posts across the back,
        # the top rails and no rail half way up
        box_at(g, (xm, 0.0, z0 + zf), (xl, 2 * hw, 0.03), P_METAL, mesh)
        wall, xr = zr - zf, tx + xb + 0.0125
        for k in (0, 3, 6) if mid else range(7):
            box_at(g, (xr, -hw + 0.0125 + k * (2 * hw - 0.025) / 6, z0 + zf + wall / 2), (0.025, 0.025, wall), P_METAL, mesh)
        for side in (1, -1):
            for k in () if mid else (1, 2):
                box_at(g, (tx + xb + k * xl / 3, side * (hw - 0.0125), z0 + zf + wall / 2), (0.025, 0.025, wall), P_METAL, mesh)
            for zz, th in ((zr, 0.035),) if mid else ((zf + wall / 2, 0.025), (zr, 0.035)):
                box_at(g, (xm, side * (hw - 0.0125), z0 + zz), (xl + 0.03, th, th), P_METAL, rail if th > 0.03 else mesh)
        for zz, th in ((zr, 0.035),) if mid else ((zf + wall / 2, 0.025), (zr, 0.035)):
            box_at(g, (xr, 0.0, z0 + zz), (th, 2 * hw, th), P_METAL, rail if th > 0.03 else mesh)
        (box_at if mid else shapes.bevel_box)(g, (xm + 0.02, 0.12, z0 + zf + 0.2), (0.3, 0.68, 0.4), P_FIT, fit, **({} if mid else {"bevel": 0.08}))
    # one whip antenna at the back left corner (kept on the far model: it sets its height)
    whip(g, tx - 0.86, 0.56, z1, s["antenna"])
    # #111: the side's logo on the roof behind the hatches (kept far) and on both sides; the number is on the glacis
    logo_plate(g, (tx - 0.76, -0.06, z1), UP, 0.6, P_TURRET, pt, right=(0.0, -1.0, 0.0))  # #174: 0.5 m before
    wedge_side_logos(g, tx, outline, z0, z1, b, -0.12, z0 + 0.3, 0.34, pt)
    if far:
        return g
    # the commander's cupola (left) and the loader's flat hatch (right), a sight box at the front left
    if mid:  # the cupola a drum, the sight a box; the flat hatch is a ring in the mask
        shapes.tube(g, (tx - 0.22, 0.32, z1), (tx - 0.22, 0.32, z1 + 0.1), 0.22, 8, P_TURRET, pt)
    else:
        shapes.wheel(g, (tx - 0.22, 0.32, z1 + 0.05), UP, 0.22, 0.1, 10, P_TURRET, pt, rim=0.8, hub=0.45)
        shapes.wheel(g, (tx - 0.22, -0.32, z1 + 0.02), UP, 0.18, 0.04, 10, P_TURRET, pt, rim=0.82, hub=0.45)
    (box_at if mid else shapes.bevel_box)(g, (tx + 0.3, 0.5, z1 + 0.08), (0.24, 0.18, 0.16), P_TURRET, pt, **({} if mid else {"bevel": 0.03}))
    box_at(g, (tx + 0.425, 0.5, z1 + 0.1), (0.02, 0.12, 0.06), P_METAL, glow(GLASS))
    return g  # the hatch rims are painted in the mask (paint_mask._lynx_marks)


def lynx_gun(s, far, gun_p, mid=False, hub=False):
    """A slim medium gun: a tapered root out of the mantlet, a thin barrel (about 0.6 of the Bison's), a fume extractor past
    half way and a collar at the muzzle. `hub` (#449): 18-sided, two clamps round the barrel, the collar open round a dark bore."""
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.55)
    z = gun_p.z
    x0 = gun_p.x - 0.05
    tip = gun_p.x + s["barrel"]
    if far:
        shapes.tube(g, (x0, 0.0, z), (x0 + 0.42, 0.0, z), 0.1, 6, P_GUN, pt)
        shapes.tube(g, (x0 + 0.42, 0.0, z), (tip, 0.0, z), 0.075, 6, P_GUN, pt)
        return g
    n = 8 if mid else 18 if hub else 10

    def rings(x_r):
        return [[Vector((x, math.cos(TAU * i / n) * r, z + math.sin(TAU * i / n) * r)) for i in range(n)] for x, r in x_r]

    if hub:
        fume = x0 + (tip - x0) * 0.55
        bore = 0.045  # the muzzle point is the bore's centre
        for x_r in ([(x0 + 0.2, 0.115), (x0 + 0.34, 0.1), (x0 + 0.45, 0.075), (x0 + 0.46, 0.068), (tip - 0.15, 0.068)],
                    [(x0 + 0.72, 0.068), (x0 + 0.725, 0.082), (x0 + 0.765, 0.082), (x0 + 0.77, 0.068)],  # a clamp round the sleeve
                    [(fume - 0.2, 0.068), (fume - 0.13, 0.1), (fume + 0.13, 0.1), (fume + 0.2, 0.068)],
                    [(tip - 0.5, 0.068), (tip - 0.495, 0.08), (tip - 0.46, 0.08), (tip - 0.455, 0.068)],
                    [(tip - 0.16, 0.068), (tip - 0.14, 0.086), (tip, 0.086), (tip, bore)]):
            shapes.loft(g, rings(x_r), P_GUN, pt, close_ends=False, crease=set())
        # the bore's wall, seen from inside, and its floor: dark metal, not paint (the mask's wear would make them light)
        strip(g, rings([(tip, bore), (tip - 0.12, bore)]), P_METAL, metal(CAGE), lambda m: 2 * m - Vector((m.x, 0.0, z)), close=True, nmode="round")
        floor, dark = rings([(tip - 0.12, bore)])[0], hexc("#0e0f0f")
        ids, mid = [g.vert(p, P_METAL) for p in floor], g.vert((tip - 0.12, 0.0, z), P_METAL)
        for i in range(n):
            g.tri(ids[i], ids[(i + 1) % n], mid, metal(dark), "flat", outward=Vector((1.0, 0.0, 0.0)))
        return g

    shapes.loft(g, rings([(x0, 0.115), (x0 + 0.34, 0.1), (x0 + 0.45, 0.075)]), P_GUN, pt, crease=set())
    shapes.tube(g, (x0 + 0.43, 0.0, z), (tip, 0.0, z), 0.068, n, P_GUN, pt)
    fume = x0 + (tip - x0) * 0.55
    shapes.loft(g, rings([(fume - 0.2, 0.07), (fume - 0.12, 0.1), (fume + 0.12, 0.1), (fume + 0.18, 0.07)]), P_GUN, pt,
                close_ends=False, crease=set())
    shapes.loft(g, rings([(tip - 0.16, 0.07), (tip - 0.13, 0.083), (tip, 0.083)]), P_GUN, pt, crease=set())
    return g


# ---------------------------------------------------------------------------
# Salvage: the Mule, a six-wheeled builder truck with a crane, two robot arms and a cable reel (#241)
# ---------------------------------------------------------------------------

# Every shape comes from Sculta: tools/sculta/units/salvage/lod<N>/salvage_<part>[_lod<N>].sculta, each at its node's own origin
# (lod0/ is free for the hub model, #199). This file adds the number and logo plates, _PART, the occlusion, the mask and the node tree.
MULE_PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", "salvage")
MULE_ARM_Y = 1.15  # the arms' feet, left and right of the centre line
MULE_SHOULDER, MULE_ELBOW = 0.42, (0.2, 1.01)  # the shoulder over the foot; the elbow from the shoulder at rest (x, z)
MULE_REEL = (-2.54, 0.0, 1.28)  # the cable reel's axle


def worn_accent(c):
    """The player's colour (_PART 6) as worn paint: a little darker than the flag's (power_buildings.py accent)."""
    return mul3((0.8, 0.8, 0.8), lerp(0.6, 1.0, smooth(0.08, 0.6, c.ao)))


MULE_WHEELS = (2.1, -0.95, -2.25)  # the axles; a wheel's radius and its centre's height are 0.56


def mule_dust(c, share):
    """How much dried mud lies on a wheel here: most at the ground and in the corners, ragged, none over the axle."""
    n = kit.hash01(int(math.floor(c.p.x * 9)), int(math.floor(c.p.z * 9)), 5)
    return share * (1.0 - smooth(0.02, 0.62, c.p.z)) * (0.6 + 0.6 * n)


def mule_tyre(c):
    """Dark rubber, the shoulder a little lighter, some dried mud low down."""
    x = min(MULE_WHEELS, key=lambda w: abs(w - c.p.x))
    d = math.hypot(c.p.x - x, c.p.z - 0.56) / 0.56
    tone = lerp3(hexc("#262524"), hexc("#3a3835"), smooth(0.8, 0.98, d) if abs(c.fn.y) > 0.3 else 0.6)
    return mul3(lerp3(tone, TRACK_MUD, mule_dust(c, 0.4)), lerp(0.6, 1.06, smooth(0.08, 0.6, c.ao)))


def mule_rim(c):
    """The pressed steel rim, olive grey (_PART 7: its bolts, its holes and the wear are the mask's), the dish darker than the lip and the hub."""
    x = min(MULE_WHEELS, key=lambda w: abs(w - c.p.x))
    d = math.hypot(c.p.x - x, c.p.z - 0.56)
    tone = hexc("#8d8a78") if d > 0.3 or d < 0.135 else hexc("#74725f")
    return mul3(lerp3(tone, TRACK_MUD, mule_dust(c, 0.35)), lerp(0.62, 1.06, smooth(0.08, 0.6, c.ao)))


MULE_TONES = {
    "paint": paint(), "bed": paint(grime=0.1), "crane": paint(grime=0.0, ao_lo=0.5), "arm": paint(grime=0.0, ao_lo=0.55), "canvas": paint(grime=0.0, ao_lo=0.5),
    "rubber": mule_tyre, "rim": mule_rim, "galv": metal(hexc("#82867f")), "cable": metal(hexc("#26282a"), 0.6), "steel": metal(METAL), "dark": metal(hexc("#1d1f20"), 0.8),
    "tool": metal(hexc("#8b8a80")), "reel": metal(hexc("#858379")), "bottlered": metal(hexc("#7a463a")), "bottlegrey": metal(hexc("#757d7b")),
    "glass": glow(GLASS), "lamp": glow(LAMP), "rearlamp": glow(REAR_LAMP), "amber": glow(hexc("#d8902a")), "accent": worn_accent,
}


def mule_part(g, name, far, at=(0.0, 0.0, 0.0)):
    """Add the Mule's Sculta part `name` of the level `far` asks for (False near, True lod2, 3 lod3) to `g`, its origin at `at`."""
    lod = 3 if far == 3 else 2 if far else 1
    part = "salvage_%s%s" % (name, "" if lod == 1 else "_lod%d" % lod)
    at = Vector(at)
    for mat, pos, tris in sculta_part(part, os.path.join(MULE_PARTS, "lod%d" % lod)):
        k, _, tone = mat.partition("_")
        ids = [g.vert(at + p, int(k[1:])) for p in pos]
        for a, b, c in tris:
            if (g.v[ids[b]] - g.v[ids[a]]).cross(g.v[ids[c]] - g.v[ids[a]]).length > 1e-7:
                g.tri(ids[a], ids[b], ids[c], MULE_TONES[tone], "smooth")  # Sculta splits the vertices along its sharp edges
    return g


def salvage_hull(s, far):
    """Cab, load bed, lockers, wheels. The tactical number on the cab's roof (the front, for the camera) and on the tail, the side's logo on the lockers."""
    g = mule_part(Geo(), "hull", far)
    paint_mask.cull_buried(g)
    pt = MULE_TONES["paint"]
    number_plate(g, (1.69, 0.0, 2.56), UP, 0.5, P_HULL, pt, right=(0.0, -1.0, 0.0))
    number_plate(g, (-3.09, 1.13, 1.09), (-1.0, 0.0, 0.0), 0.28, P_HULL, pt)
    for side in (1, -1):
        logo_plate(g, (0.98, side * 1.56, 0.78), (0.0, side, 0.0), 0.6, P_HULL, pt)
    return g


def salvage_crane(s, far, ring_p):
    """The crane's base: the number on the counterweight's sides, the logo on the housing's roof (the Mule's turret), for the camera."""
    g = mule_part(Geo(), "crane", far, ring_p)
    paint_mask.cull_buried(g)
    pt = MULE_TONES["crane"]
    for side in (1, -1):
        number_plate(g, ring_p + Vector((-0.495, side * 0.58, 0.915)), (0.0, side, 0.0), 0.32, P_TURRET, pt)
    logo_plate(g, ring_p + Vector((-0.08, 0.0, 1.14)), UP, 0.6, P_TURRET, pt, right=(0.0, -1.0, 0.0))
    return g


def salvage_jib(s, far, gun_p):
    g = mule_part(Geo(), "jib", far, gun_p)
    paint_mask.cull_buried(g)
    return g


def mule_node(name):
    """A builder for EXTRA: the Sculta part `name` as a node of its own."""
    def build(far, at):
        g = mule_part(Geo(), name, far, at)
        paint_mask.cull_buried(g)
        return g
    return build


def mule_nodes():
    """The Mule's nodes besides hull, turret, gun and muzzle: the reel; each arm as a chain foot (turns about z), upper and fore (both pitch about y); and the
    upgrade's (#242), named up_*, which the game leaves out until the Mule is upgraded (src/render/mule_pose.js): a sturdier sleeve on every arm part,
    a second beacon on the counterweight, two rank bars in the player's colour."""
    ring = Vector((SPECS["tank_salvage"]["turret_x"], 0.0, SPECS["tank_salvage"]["deck"]))
    out = {"reel": ("hull", Vector(MULE_REEL), mule_node("reel"))}
    for tool, y in (("torch", MULE_ARM_Y), ("gripper", -MULE_ARM_Y)):
        foot = Vector((0.4, y, SPECS["tank_salvage"]["deck"]))
        shoulder = foot + Vector((0.0, 0.0, MULE_SHOULDER))
        elbow = shoulder + Vector((MULE_ELBOW[0], 0.0, MULE_ELBOW[1]))
        arm = "arm_" + tool
        out[arm] = ("hull", foot, mule_node("arm_foot"))
        out[arm + "_upper"] = (arm, shoulder, mule_node("arm_upper"))
        out[arm + "_fore"] = (arm + "_upper", elbow, mule_node("arm_%s_fore" % tool))
        out["up_%s_upper" % tool] = (arm + "_upper", shoulder, mule_node("up_upper"))
        out["up_%s_fore" % tool] = (arm + "_fore", elbow, mule_node("up_fore"))
    out["up_beacon"] = ("turret", ring, mule_node("up_beacon"))
    out["up_mark"] = ("hull", Vector((0.0, 0.0, 0.0)), mule_node("up_mark"))
    return out


# ---------------------------------------------------------------------------
# Build, export, check
# ---------------------------------------------------------------------------

BUILDERS = {
    "tank_heavy": (heavy_hull, heavy_turret, heavy_gun),
    "tank_light": (light_hull, light_turret, light_gun),
    "tank_salvage": (salvage_hull, salvage_crane, salvage_jib),
    "tank_mortar": (mort_hull, mort_turntable, mort_gun),
    "tank_lynx": (lynx_hull, lynx_turret, lynx_gun),
    "tank_artillery": (arty_hull, arty_turntable, arty_pod),
}


def arty_nodes():
    """The Scorpion's legs: children of hull at their hinges."""
    return {name: ("hull", Vector((x, side * LEG_Y, LEG_PIVOT_Z)), lambda far, at, x=x, side=side, **kw: arty_leg(x, side, far, **kw))
            for name, (x, side) in sorted(ARTY_LEGS.items())}


# kinds with more nodes: name -> (parent node, pivot in the model's frame, builder(far, pivot)), a parent before its children
EXTRA = {"tank_artillery": arty_nodes(), "tank_salvage": mule_nodes()}


def build_kind(kind, far, hub=False):
    """[(name, geo, origin)] for hull, turret and gun, shading finalized, plus the muzzle point. `hub` (a kind in
    HUB_KINDS only, `far` False): the hub level of detail (#196), the near builders with hub=True."""
    s = SPECS[kind]
    ring_p, gun_p, tip = pivots(s)
    hb, tb, gb = BUILDERS[kind]
    # #252: a kind in LOD3_KINDS has a medium model (lod2, `far` True): its builders take `mid` and build their near shape with
    # the reductions of the medium level; `far` 3 is today's far shape, the lod3. A kind without an lod3 reads any true `far` as far.
    # The Mule's levels are Sculta files of their own (#241): its builders take `far` as it is, True (lod2) or 3 (lod3).
    mid = bool(far is True and kind in LOD3_KINDS and kind != "tank_salvage")
    if mid:
        far = False
    elif far and kind != "tank_salvage":
        far = True
    kw = {"mid": True} if mid else {}
    if hub:
        hull, turret, gun = hb(s, False, hub=True), tb(s, False, ring_p, hub=True), gb(s, False, gun_p, hub=True)
    else:
        hull, turret, gun = hb(s, far, **kw), tb(s, far, ring_p, **kw), gb(s, far, gun_p, **kw)
    extra = [(name, build(far, at, **kw), at) for name, (_, at, build) in EXTRA.get(kind, {}).items()]
    # occlusion stays on its side of the turret ring: the hull alone on the ground, the turret
    # and gun together on a plane at the deck (a leg, an arm and the reel are shaded alone: they move)
    kit.finalize([hull], 0.0, 1.2)
    kit.finalize([turret, gun], s["deck"] - 0.01, 0.8)
    for _, geo, _ in extra:
        kit.finalize([geo], None, 0.5)
    for geo in [hull, turret, gun] + [e[1] for e in extra]:
        unjitter(geo, every=kind in PLAIN_KINDS)
    return [("hull", hull, Vector((0, 0, 0))), ("turret", turret, ring_p), ("gun", gun, gun_p)] + extra, tip


def unjitter(geo, every=False):
    """props.finalize varies each face's colour by a few per cent (faceted rock and wood);
    curved steel (smooth, round, soft normals) reads cleaner without it, and with `every` (the
    kinds in PLAIN_KINDS) flat plates too, which would otherwise split into their triangles."""
    n = len(geo.f)
    for i, nm in enumerate(geo.nmode):
        if every or nm in ("smooth", "round", "soft"):
            j = kit.face_jitter(i, 0.035, n)
            for k in range(3):
                geo.colours[3 * i + k] = mul3(geo.colours[3 * i + k], 1.0 / j)


def side_painted(geo, colours):
    """The colours of `geo` as the game draws them for one side: painted parts times the paint,
    fittings times the fittings colour, the flag times the accent (sRGB multiply; check images only)."""
    paint_c, fit_c, accent_c = colours
    out = []
    for i, f in enumerate(geo.f):
        p = int(round(geo.part[f[0]]))
        k = paint_c if p in PAINTED else fit_c if p == P_FIT else accent_c if p == P_FLAG else None
        for j in range(3):
            c = geo.colours[3 * i + j]
            out.append(c if k is None else (c[0] * k[0], c[1] * k[1], c[2] * k[2]))
    return out


def make_object_painted(name, geo, origin, colours=None):
    """kit.make_object, with the side's colours applied when `colours` is given."""
    if colours is None:
        return kit.make_object(name, geo, origin)
    keep = geo.colours
    geo.colours = side_painted(geo, colours)
    try:
        return kit.make_object(name, geo, origin)
    finally:
        geo.colours = keep


_BUILT = {}


def built(kind, far=False, hub=False):
    """build_kind, once per (kind, far); a kind in MASKED is built near and far together and
    unwrapped into its mask's two regions (paint_mask.unwrap). `far` 3 (#238, a kind in LOD3_KINDS): the lod3, built with `far` 3 (the
    builders read any true `far` as far, so until a builder checks `far == 3` it is the lod2 shape; their limit says whether it is
    small enough) and unwrapped into its own half of the far region (paint_mask.split_far; lod2 gets the other half), so lod3 reads lod1's mask with its own marks. `hub` (a kind in HUB_KINDS): the hub model, built on
    its own and unwrapped into the whole of its own mask (paint_mask.HUB_REGION, HUB_MASK_SIZE px)."""
    if hub:
        if (kind, "hub") not in _BUILT:
            _BUILT[(kind, "hub")] = build_kind(kind, False, hub=True)
            paint_mask.unwrap([geo for _, geo, _ in _BUILT[(kind, "hub")][0]], paint_mask.HUB_REGION, HUB_MASK_SIZE,
                              pack=paint_mask.pack_skyline)
        return _BUILT[(kind, "hub")]
    if far == 3 and kind not in LOD3_KINDS:
        raise ValueError("%s declares no lod3 (model_files.py LOD3)" % kind)
    if (kind, far) not in _BUILT:
        if kind in MASKED:
            far_region, far3_region = paint_mask.split_far(paint_mask.FAR_REGION) if kind in LOD3_KINDS else (paint_mask.FAR_REGION, None)
            for f, region in ((False, paint_mask.NEAR_REGION), (True, far_region), *(((3, far3_region),) if kind in LOD3_KINDS else ())):
                _BUILT[(kind, f)] = build_kind(kind, f)
                paint_mask.unwrap([geo for _, geo, _ in _BUILT[(kind, f)][0]], region)
        else:
            _BUILT[(kind, far)] = build_kind(kind, far)
    return _BUILT[(kind, far)]


def mask_path(kind, hub=False):
    return mf.mask_png(mf.UNITS, mf.unit_id(kind), 0 if hub else 1)  # one mask serves lod1 and lod2


def bake_hub_mask(kind):
    """The hub model's paint mask (assets/models/units/<id>/<id>_lod0_mask.png, HUB_MASK_SIZE px, the hub model alone; the camo
    of `kind`, so it matches the near model's, and the hub's own finer markings, paint_mask.HUB_MARKS), and its
    channels side by side (shots/tanks/<kind>_hub_mask_channels.png)."""
    geos = [geo for _, geo, _ in built(kind, hub=True)[0]]
    img = paint_mask.bake_mask(geos, [], kind, mask_path(kind, hub=True), size=HUB_MASK_SIZE, marks=paint_mask.HUB_MARKS.get(kind))
    os.makedirs(SHOT_DIR, exist_ok=True)
    paint_mask.write_preview(os.path.join(SHOT_DIR, kind + "_hub_mask_channels.png"), img, size=HUB_MASK_SIZE)


def bake_masks(kinds):
    """The paint mask of every kind in `kinds` that is in MASKED (assets/models/units/<id>/<id>_lod1_mask.png),
    and its channels side by side for a look (shots/tanks/<kind>_mask_channels.png)."""
    for kind in kinds:
        if kind not in MASKED:
            continue
        near, far = ([geo for _, geo, _ in built(kind, f)[0]] for f in (False, True))
        far3 = [geo for _, geo, _ in built(kind, 3)[0]] if kind in LOD3_KINDS else ()  # #238: its own half of the far region
        img = paint_mask.bake_mask(near, far, kind, mask_path(kind), far3=far3)
        os.makedirs(SHOT_DIR, exist_ok=True)
        paint_mask.write_preview(os.path.join(SHOT_DIR, kind + "_mask_channels.png"), img)


def make_tank(kind, far=False, prefix="", colours=None, hub=False):  # far: False near, True lod2, 3 lod3 (#238)
    """Blender objects for one tank: hull, turret (child of hull), gun (child of turret), muzzle
    (an empty, child of gun). `colours` paints it for a side (check images only); `hub` the hub model. Returns (root, objects)."""
    parts, tip = built(kind, far, hub)
    objs = {}
    for name, geo, origin in parts:
        objs[name] = make_object_painted(prefix + name, geo, origin, colours)
    objs["turret"].parent = objs["hull"]
    objs["turret"].location = parts[1][2] - parts[0][2]
    objs["gun"].parent = objs["turret"]
    objs["gun"].location = parts[2][2] - parts[1][2]
    mz = bpy.data.objects.new(prefix + "muzzle", None)
    mz.empty_display_type = "PLAIN_AXES"
    mz.empty_display_size = 0.3
    bpy.context.scene.collection.objects.link(mz)
    mz.parent = objs["gun"]
    mz.location = tip - parts[2][2]
    out = [objs["hull"], objs["turret"], objs["gun"], mz]
    at = {name: origin for name, _, origin in parts}
    for name, _, origin in parts[3:]:  # EXTRA: each on its parent at its pivot
        parent = EXTRA[kind][name][0]
        objs[name].parent = objs[parent]
        objs[name].location = origin - at[parent]
        out.append(objs[name])
    bpy.context.view_layer.update()
    return objs["hull"], out


def remove_tank(objs):
    meshes = [o for o in objs if o.type == "MESH"]
    for o in objs:
        if o.type == "EMPTY":
            bpy.data.objects.remove(o, do_unlink=True)
    kit.remove_objects(meshes)


def limit_of(name):
    """The triangle limit of an exported name: the hub's, the lod3's (model_files.py LOD3), or LIMITS' near or far."""
    kind, lod = kind_of(name), lod_of(name)
    if lod == 0:
        return HUB_LIMITS[kind]
    if lod == 3:
        return mf.lod3_limit(mf.UNITS, mf.unit_id(kind))
    return LIMITS[kind][1 if lod == 2 else 0]


def verify(names):
    print("\n%-22s %6s %6s  %s" % ("file", "tris", "limit", "size (glTF x, y, z) / nodes"))
    ok = True
    for name in names:
        hub = name.endswith("_hub")
        js, _ = kit.read_glb(unit_glb(name))
        info = kit.inspect_glb(unit_glb(name))
        problems = []
        lim = limit_of(name)
        if info["tris"] > lim:
            problems.append("over triangle limit")
        if info["materials"] != 1:
            problems.append("materials=%d" % info["materials"])
        if info["textures"]:
            problems.append("has textures")
        names_ = sorted(n.get("name") for n in js["nodes"])
        kind = kind_of(name)
        if names_ != sorted(["gun", "hull", "muzzle", "turret"] + list(EXTRA.get(kind, {}))):
            problems.append("nodes %s" % names_)
        for mname, mi in sorted(info["meshes"].items()):
            want = {"POSITION", "NORMAL", "COLOR_0", "_PART"} | ({"TEXCOORD_0", "TEXCOORD_1"} if kind in MASKED else set())
            if mi["attrs"] != want:
                problems.append("%s attributes %s" % (mname, sorted(mi["attrs"])))
            if mi["bad_normals"]:
                problems.append("%s has %d non-unit normals" % (mname, mi["bad_normals"]))
        print("%-22s %6d %6d  ymax %.2f  %s%s" % (name, info["tris"], lim, info["ymax"],
                                                  ", ".join("%s %d" % (k, m["tris"]) for k, m in sorted(info["meshes"].items())),
                                                  ("  !! " + ", ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("artillery legs: pivot %.2f m up, %.2f m long, LEG_SWING %.4f rad" % (LEG_PIVOT_Z, LEG_LEN, LEG_SWING))
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


# ---------------------------------------------------------------------------
# Check renders
# ---------------------------------------------------------------------------

# The sheets' six views: (yaw of the tank, camera elevation in degrees). The camera looks north
# (+Y) from the south; yaw 0 points the gun east (to the right). The heavy's sheet shows its side
# and top with the gun to the left, the light's side view with the gun to the right.
SHEET_VIEWS = {
    "tank_heavy": [(212, 30), (180, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_light": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_salvage": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_mortar": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_lynx": [(212, 30), (180, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_artillery": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
}


def place(kind, loc, yaw=0.0, far=False, prefix="", colours=None, hub=False):
    root, objs = make_tank(kind, far, prefix, colours, hub)
    ups = [o for o in objs if o.name.startswith(prefix + "up_")]  # the upgrade's nodes (#242) are in the files, never in the pictures
    objs = [o for o in objs if o not in ups]
    remove_tank(ups)
    root.matrix_world = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(yaw, 4, "Z")
    bpy.context.view_layer.update()
    return objs


def render_checks(cam, kinds):
    os.makedirs(SHOT_DIR, exist_ok=True)
    sides = side_colours()
    for kind in kinds:
        for i, (yaw, el) in enumerate(SHEET_VIEWS[kind]):
            objs = place(kind, (0, 0, 0), math.radians(yaw), prefix="v_", colours=sides[0])
            kit.frame_camera(cam, objs, elevation=el, res=(900, 600), margin=1.12)
            kit.render(os.path.join(SHOT_DIR, "%s_view%d.png" % (kind, i + 1)))
            remove_tank(objs)
        objs = place(kind, (0, 0, 0), math.radians(212), prefix="v_", colours=sides[1])
        kit.frame_camera(cam, objs, elevation=30, res=(900, 600), margin=1.12)
        kit.render(os.path.join(SHOT_DIR, "%s_view1_side1.png" % kind))
        remove_tank(objs)
        if kind == "tank_artillery":  # deployed: legs out, pod turned and raised
            for i, (yaw, el) in enumerate([(212, 30), (0, 4)]):
                objs = place(kind, (0, 0, 0), math.radians(yaw), prefix="d_", colours=sides[0])
                deploy_pose(objs)
                kit.frame_camera(cam, objs, elevation=el, res=(900, 600), margin=1.12)
                kit.render(os.path.join(SHOT_DIR, "%s_deployed%d.png" % (kind, i + 1)))
                remove_tank(objs)
            # packed as the sim carries it: the turret at its rest heading (+ PI), the pod facing back over the bed
            objs = place(kind, (0, 0, 0), math.radians(212), prefix="p_", colours=sides[0])
            for o in objs:
                if o.name.endswith("turret"):
                    o.rotation_euler = (0.0, 0.0, math.pi)
            bpy.context.view_layer.update()
            kit.frame_camera(cam, objs, elevation=30, res=(900, 600), margin=1.12)
            kit.render(os.path.join(SHOT_DIR, "%s_packed.png" % kind))
            remove_tank(objs)
        objs = (place(kind, (-5, 0, 0), math.radians(212), prefix="n_", colours=sides[0])
                + place(kind, (5, 0, 0), math.radians(212), far=True, prefix="f_", colours=sides[0]))
        kit.frame_camera(cam, objs, elevation=40.0, res=(1600, 800), margin=1.08)
        kit.render(os.path.join(SHOT_DIR, kind + "_near_far.png"))
        remove_tank(objs)
    for kind in kinds:
        if kind in MASKED:
            render_mask_check(cam, kind)
        if kind in HUB_KINDS:
            render_hub_checks(cam, kind)
    render_ui(cam, kinds)
    if set(kinds) != set(KINDS):
        return
    # the game camera on a phone (844 x 390 at DPR 2): a skirmish of both sides on grass, at the
    # near zoom, the default view, a medium zoom and the overview
    layout = [("tank_light", -16, -6, 0.3), ("tank_light", -19, 3, 0.1), ("tank_heavy", -10, -1, 0.2),
              ("tank_light", -13, 9, -0.2), ("tank_heavy", -22, -11, 0.4),
              ("tank_light", 9, -4, math.pi - 0.25), ("tank_light", 14, 5, math.pi + 0.1),
              ("tank_heavy", 4, 6, math.pi - 0.1), ("tank_light", 17, -9, math.pi + 0.3), ("tank_heavy", 21, 1, math.pi),
              ("tank_salvage", -6, 4, 0.5), ("tank_salvage", 12, -2, math.pi + 0.4),
              ("tank_artillery", -1, -2, 0.15), ("tank_artillery", 15, 13, math.pi - 0.2),
              ("tank_mortar", -9, 12, 0.3), ("tank_mortar", 22, -12, math.pi + 0.2),
              ("tank_lynx", -24, 8, 0.2), ("tank_lynx", 8, -12, math.pi - 0.3)]
    for far in (False, True):
        objs = []
        for i, (kind, x, y, yaw) in enumerate(layout):
            objs += place(kind, (x, y, 0), yaw, far=far, prefix="g%d_" % i, colours=sides[0 if x < 0 else 1])
        for width in (40, 130, 300) if not far else (300, 1100):
            kit.game_camera(cam, (0.0, 0.0, 0.0), float(width), res=(1688, 780))
            kit.render(os.path.join(SHOT_DIR, "game_w%d%s.png" % (width, "_far" if far else "")))
        remove_tank(objs)


# check tints for the mask (not the game's sides): (paint, second tone, third tone)
def kind_tones(kind, side=0):
    """The three tones (sRGB, as hexc) R picks for `kind` on side `side`, read from src/ui/sides.js (#111): a camo kind the
    side's scheme (SIDES camo), a kind in KIND_PAINT its own, anything else (a building) BUILDING_PAINT."""
    text = open(os.path.join(kit.ROOT, "src", "ui", "sides.js"), encoding="utf-8").read()
    short = kind.replace("tank_", "")
    m = re.search(r"\s%s: \[(\[[^\]]*\]), (\[[^\]]*\])\]" % short, text)  # per side (#174): [[west], [east]]
    if m and short not in ("heavy", "light", "artillery", "mortar", "lynx"):
        return tuple(hexc(h) for h in re.findall(r"'(#[0-9a-f]{6})'", m.group(side + 1)))
    if kind in CAMO_KINDS:
        rows = re.findall(r"\['(#[0-9a-f]{6})', '(#[0-9a-f]{6})', '(#[0-9a-f]{6})'\]", text.split("const CAMO = ")[1].split(";")[0])
        return tuple(hexc(h) for h in rows[side])
    b = hexc(re.search(r"BUILDING_PAINT = '(#[0-9a-f]{6})'", text).group(1))
    return (b, b, b)


# The check tints by name: "west" and "east" the sides' tones (kind_tones), "steel" the buy pictures' (the west tones: the
# paint belongs to the kind since #111, so a buy picture shows the kind as it drives)
MASK_TINTS = {"west": 0, "east": 1, "steel": 0}


def mask_material(kind, tint, plates=True, hub=False):
    """A check material (never exported): the vertex colour, times the camo tone R picks on the
    painted parts (_PART 0, 2, 3), darker or lighter by G, towards bare steel by B, the plates (TEXCOORD_1 u >= 0)
    a light grey unless not `plates` (the buy pictures: no number), the fittings and the accent in the side's colours. Roughly what
    src/render/tank_view.js draws (Task 8)."""
    name = "mask_%s%s_%s%s" % (kind, "_hub" if hub else "", tint, "" if plates else "_noplate")
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    img = bpy.data.images.load(mask_path(kind, hub), check_existing=True)
    img.colorspace_settings.name = "Non-Color"
    img.alpha_mode = "NONE"  # an opaque RGB mask (paint_mask.py)
    mat = bpy.data.materials.new(name)
    if getattr(mat, "node_tree", None) is None:
        mat.use_nodes = True
    nt = mat.node_tree
    nodes, link = nt.nodes, nt.links.new
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 1.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.0
    uv = nodes.new("ShaderNodeUVMap")
    uv.uv_map = "UVMap"
    tex = nodes.new("ShaderNodeTexImage")
    tex.image, tex.interpolation = img, "Linear"
    link(uv.outputs["UV"], tex.inputs["Vector"])
    sep = nodes.new("ShaderNodeSeparateColor")
    link(tex.outputs["Color"], sep.inputs["Color"])
    vc = nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    part = nodes.new("ShaderNodeAttribute")
    part.attribute_name = "_PART"

    def math_node(op, a, b):
        m = nodes.new("ShaderNodeMath")
        m.operation = op
        for k, v in enumerate((a, b)):
            if isinstance(v, float):
                m.inputs[k].default_value = v
            else:
                link(v, m.inputs[k])
        return m.outputs[0]

    def mix(fac, a, b, blend="MIX"):
        m = nodes.new("ShaderNodeMix")
        m.data_type, m.blend_type = "RGBA", blend
        for sock, v in ((m.inputs[0], fac), (m.inputs[6], a), (m.inputs[7], b)):
            if isinstance(v, (float, tuple)):
                sock.default_value = v if isinstance(v, float) else tuple(kit.to_linear(c) for c in v) + (1.0,)
            else:
                link(v, sock)
        return m.outputs[2]

    base, second, third = kind_tones(kind, MASK_TINTS[tint])
    tone = mix(math_node("GREATER_THAN", sep.outputs["Red"], 0.25), base, second)
    tone = mix(math_node("GREATER_THAN", sep.outputs["Red"], 0.75), tone, third)
    gk = math_node("ADD", math_node("MULTIPLY", math_node("SUBTRACT", sep.outputs["Green"], 0.5), 1.6), 1.0)
    marked = nodes.new("ShaderNodeVectorMath")
    marked.operation = "SCALE"
    link(tone, marked.inputs[0])
    link(gk, marked.inputs["Scale"])
    worn = mix(math_node("MULTIPLY", sep.outputs["Blue"], 0.8), marked.outputs[0], hexc("#b4b2aa"))
    # the plates stay in the paint under them (#111: no blank light rectangles; the numbers and logos are the game's
    # shader's, see the in-game shots)
    plated = worn
    painted = math_node("ADD", math_node("LESS_THAN", part.outputs["Fac"], 0.5),
                        math_node("MULTIPLY", math_node("GREATER_THAN", part.outputs["Fac"], 1.5), math_node("LESS_THAN", part.outputs["Fac"], 3.5)))
    lit = mix(1.0, vc.outputs["Color"], plated, "MULTIPLY")
    # #111: the fittings in FITTINGS and the pennant (_PART 6) in the side's logo colour, as in the game
    # (the buy pictures, "steel": a grey flag, no side)
    fit_c, accent_c = NEUTRAL_SIDE[1:] if tint == "steel" else side_colours()[MASK_TINTS[tint]][1:]
    is_part = lambda k: math_node("MULTIPLY", math_node("GREATER_THAN", part.outputs["Fac"], k - 0.5), math_node("LESS_THAN", part.outputs["Fac"], k + 0.5))
    unpainted = mix(is_part(P_FIT), vc.outputs["Color"], mix(1.0, vc.outputs["Color"], fit_c, "MULTIPLY"))
    unpainted = mix(is_part(P_FLAG), unpainted, mix(1.0, vc.outputs["Color"], accent_c, "MULTIPLY"))
    out = mix(painted, unpainted, lit)
    # the buildings' marked metal (_PART 7, paint_mask.MARKED_PART): its own colour darker or lighter by G, worn by B
    own = nodes.new("ShaderNodeVectorMath")
    own.operation = "SCALE"
    link(vc.outputs["Color"], own.inputs[0])
    link(gk, own.inputs["Scale"])
    metal_worn = mix(math_node("MULTIPLY", sep.outputs["Blue"], 0.8), own.outputs[0], hexc("#b4b2aa"))
    link(mix(math_node("GREATER_THAN", part.outputs["Fac"], 6.5), out, metal_worn), bsdf.inputs["Base Color"])
    return mat


def render_mask_check(cam, kind):
    """The mask on the models, near (left) and far (right), in the two check tints, a
    three-quarter front view and one from the back: shots/tanks/<kind>_mask_check_<tint>.png and
    <kind>_mask_check_rear.png."""
    for tint, yaw, suffix in (("west", 212, "west"), ("east", 212, "east"), ("west", 32, "rear")):
        objs = (place(kind, (-5, 0, 0), math.radians(yaw), prefix="m_")
                + place(kind, (5, 0, 0), math.radians(yaw), far=True, prefix="mf_"))
        mat = mask_material(kind, tint)
        for o in objs:
            if o.type == "MESH":
                o.data.materials[0] = mat
        kit.frame_camera(cam, objs, elevation=35.0, res=(1800, 900), margin=1.06)
        kit.render(os.path.join(SHOT_DIR, "%s_mask_check_%s.png" % (kind, suffix)))
        remove_tank(objs)


def render_hub_checks(cam, kind):
    """#196: the hub model (right) next to the near one (left), each with its own mask in the west check tint, from the
    sheet's six views (shots/tanks/<kind>_hub_view1..6.png, 1800 x 800: each tank about 800 px wide, the hub's size),
    and the hub model alone from the three-quarter front at 1600 x 1000 (<kind>_hub_close.png)."""
    os.makedirs(SHOT_DIR, exist_ok=True)
    tint = ((1.0, 1.0, 1.0),) + side_colours()[0][1:]  # the mask paints the painted parts

    def masked(objs, hub):
        mat = mask_material(kind, "west", hub=hub)
        for o in objs:
            if o.type == "MESH":
                o.data.materials[0] = mat
        return objs

    for i, (yaw, el) in enumerate(SHEET_VIEWS[kind]):
        # side by side across the view: the offset turns with the camera (it looks along +Y)
        objs = (masked(place(kind, (-4.6, 0, 0), math.radians(yaw), prefix="hn_", colours=tint), False)
                + masked(place(kind, (4.6, 0, 0), math.radians(yaw), prefix="hh_", colours=tint, hub=True), True))
        kit.frame_camera(cam, objs, elevation=el, res=(1800, 800), margin=1.06)
        kit.render(os.path.join(SHOT_DIR, "%s_hub_view%d.png" % (kind, i + 1)))
        remove_tank(objs)
    objs = masked(place(kind, (0, 0, 0), math.radians(212), prefix="hc_", colours=tint, hub=True), True)
    kit.frame_camera(cam, objs, elevation=25, res=(1600, 1000), margin=1.08)
    kit.render(os.path.join(SHOT_DIR, "%s_hub_close.png" % kind))
    remove_tank(objs)


def render_ui(cam, kinds=KINDS):
    """The buy buttons' pictures: assets/ui/units/<id>.png, 160 x 100, transparent, the three-quarter
    view, in the neutral steel paint; a kind in MASKED with its camo, markings and wear from the
    mask in steel tones (MASK_TINTS "steel"), no number."""
    if len(kinds) > 1:
        print("tanks.py: WARNING: rendering %d buy pictures in one run; a long headless EEVEE session has "
              "spoiled renders (magenta, a wrecked assets/ui/units/light.png). Prefer --only <kind>, one kind per run, "
              "and check assets/ui/ afterwards." % len(kinds))
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    if ground is not None:
        ground.hide_render = True
    try:
        for kind in kinds:
            if kind in MASKED:  # the paint comes from the mask material: the painted parts stay neutral here
                objs = place(kind, (0, 0, 0), math.radians(212), prefix="u_", colours=((1.0, 1.0, 1.0),) + NEUTRAL_SIDE[1:])
                for o in objs:
                    if o.type == "MESH":
                        o.data.materials[0] = mask_material(kind, "steel", plates=False)
            else:
                objs = place(kind, (0, 0, 0), math.radians(212), prefix="u_", colours=NEUTRAL_SIDE)
            kit.frame_camera(cam, objs, elevation=30, res=(160, 100), margin=1.04)
            kit.render(mf.buy_picture(mf.UNITS, mf.unit_id(kind)))
            remove_tank(objs)
    finally:
        sc.render.film_transparent = False
        sc.render.image_settings.color_mode = "RGB"
        if ground is not None:
            ground.hide_render = False


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def run(kinds, cam=None, render=None):
    """Build, export and check `kinds` (near and far); renders the check images unless `render`
    is False (default: props.py's --no-render). True when the checks pass."""
    render = kit.RENDER if render is None else render
    os.makedirs(OUT_DIR, exist_ok=True)
    if "props" in bpy.data.materials:
        kit._MATS.setdefault("props", bpy.data.materials["props"])
    names = []
    match = [] if "--hub-only" in kit.ARGS else kinds  # -- --hub-only: the hub models alone, the match's files stay as they are
    if match:
        paint_mask.bake_digits(mf.shared_png("digits_lod1.png"))
        bake_masks(match)
    for far in (False, True):
        for kind in match:
            name = kind + ("_far" if far else "")
            _, objs = make_tank(kind, far)
            kit.export(objs, unit_glb(name), texcoords=kind in MASKED)
            remove_tank(objs)
            names.append(name)
    for kind in match:  # #238: the third match level of the kinds that declare one
        if kind in LOD3_KINDS:
            _, objs = make_tank(kind, 3)
            kit.export(objs, unit_glb(kind + "_far3"), texcoords=kind in MASKED)
            remove_tank(objs)
            names.append(kind + "_far3")
    # #196: the hub models last, after every match file, so nothing they add changes those
    if any(kind in HUB_KINDS for kind in kinds):
        paint_mask.bake_digits(mf.shared_png("digits_lod0.png"), scale=HUB_DIGITS_SCALE)
    for kind in kinds:
        if kind in HUB_KINDS:
            bake_hub_mask(kind)
            _, objs = make_tank(kind, hub=True)
            kit.export(objs, unit_glb(kind + "_hub"), texcoords=True)
            remove_tank(objs)
            names.append(kind + "_hub")
    ok = verify(names)
    if render:
        render_checks(cam if cam is not None else kit.setup_scene(), kinds)
    return ok


def save_blend(path, kinds, cam=None):
    """A .blend of `kinds` for a look in Blender: per kind the near model (left) and the far one
    (right) in the side 0 paint, a row per kind, the 3D views in solid shading with the vertex
    colours shown. With `cam`, a render of the step next to it (the same name, .png): the kinds
    near (left) and far (right) with their mask applied (the west check tint) from the
    three-quarter front, a row per kind."""
    sides = side_colours()
    if cam is not None:
        objs = []
        for i, kind in enumerate(kinds):
            tint = ((1.0, 1.0, 1.0),) + sides[0][1:] if kind in MASKED else sides[0]  # the mask paints the painted parts
            row = (place(kind, (-5, i * 9, 0), math.radians(212), prefix="r%d_" % i, colours=tint)
                   + place(kind, (5, i * 9, 0), math.radians(212), far=True, prefix="rf%d_" % i, colours=tint))
            if kind in MASKED:
                for o in row:
                    if o.type == "MESH":
                        o.data.materials[0] = mask_material(kind, "west")
            if kind in LOD3_KINDS:  # #238: the lod3 beside the far one, with the same mask
                l3 = place(kind, (15, i * 9, 0), math.radians(212), far=3, prefix="rl3%d_" % i, colours=tint)
                for o in l3:
                    if o.type == "MESH":
                        o.data.materials[0] = mask_material(kind, "west")
                row += l3
            if kind in HUB_KINDS:  # #196: the hub model at the row's right end, with its own mask
                hub_row = place(kind, (25 if kind in LOD3_KINDS else 15, i * 9, 0), math.radians(212), prefix="rh%d_" % i, colours=tint, hub=True)
                for o in hub_row:
                    if o.type == "MESH":
                        o.data.materials[0] = mask_material(kind, "west", hub=True)
                row += hub_row
            objs += row
        kit.frame_camera(cam, objs, elevation=35.0, res=(1800, 900 * max(1, len(kinds))), margin=1.06)
        kit.render(os.path.splitext(os.path.abspath(path))[0] + ".png")
        remove_tank(objs)
    for i, kind in enumerate(kinds):
        place(kind, (-5, i * 9, 0), 0.0, prefix=kind + "_near_", colours=sides[0])
        place(kind, (5, i * 9, 0), 0.0, far=True, prefix=kind + "_far_", colours=sides[0])
        if kind in HUB_KINDS:
            place(kind, (15, i * 9, 0), 0.0, prefix=kind + "_hub_", colours=sides[0], hub=True)
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == "VIEW_3D":
                    space.shading.type = "SOLID"
                    space.shading.color_type = "VERTEX"
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


def main():
    kinds = [k for k in KINDS if not kit.ONLY or k in kit.ONLY]
    if not kinds:
        raise SystemExit("tanks.py: --only names none of %s" % ", ".join(KINDS))
    cam = kit.setup_scene()
    ok = run(kinds, cam)
    if "--hub-checks" in kit.ARGS and not kit.RENDER:  # -- --no-render --hub-checks: only the hub's check images (a render run has them)
        for kind in kinds:
            if kind in HUB_KINDS:
                render_hub_checks(cam, kind)
    if "--save-blend" in kit.ARGS:  # -- --save-blend <path>: the built tanks in a .blend
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], kinds, cam)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
