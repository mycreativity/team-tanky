"""The three tanks, the same for both sides: a heavy tracked battle tank, a light eight-wheeled
armoured car and a tracked salvage (recovery) tank, after the owner's reference sheets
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
(or a comma list) builds just those kinds; `--hub-checks` renders only the hub models' check images (with
`--no-render`; a full render run already includes them); `--save-blend <path>` also saves the built tanks (near
and far, side 0 paint, vertex colours shown) to a .blend. The helpers (geometry, shading, export, the GLB
reader, the check scene) come from props.py, imported as a module. The files live in one folder per unit
(model_files.py, issue #197; the kit's kind `tank_heavy` is the id `heavy`); props.py cleans only the flat files of assets/models,
so it never touches them.

Output (assets/models/units/<id>/, only these files are written; <id>_lod1.glb is the match model, <id>_lod2.glb the far one):
    lod1 + lod2: light, heavy, salvage, buggy (the Hare, story 04), mortar (the Beetle, issue #139),
    lynx (the Lynx, issue #140),
    artillery (the Scorpion, story 01:
    nodes hull, turret (turntable), gun (the launcher pod, its pitch pivot), muzzle, and leg_fl/fr/rl/rr (children of hull at
    their hinges, folded straight up; deployed each turns LEG_SWING about the length axis, foot out and down onto the ground))
    <id>_lod1_mask.png: each kind's paint mask (paint_mask.py: 512 x 512 opaque RGB, R camo zone (the camo bands of
    CAMO_KINDS, the Mule's paint by place, the Hare's number boards), G markings, B wear; the number and logo plates come
    from TEXCOORD_1), next to its GLBs, one mask for lod1 and lod2; the kinds in MASKED (every kind)
    heavy_lod0.glb and heavy_lod0_mask.png (#196): the Bison's hub level of detail (HUB_KINDS), for the screens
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
    assets/ui/units/light.png, heavy.png, salvage.png, buggy.png, mortar.png, lynx.png, artillery.png: 160 px wide pictures for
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
    6 flag                    neutral, times the side's logo colour: the base's flag and the
                              Hare's pennant only (#111: no team-coloured panels or bands; the
                              teams show by the logo decals on the logo plates)

Sizes ("length" is the hull with its tracks or wheels; the gun overhangs the nose on top of it):
    light  about 5.6 m long and 3.0 m wide; a short autocannon on a small remote turret
    heavy  about 7.2 m long and 3.7 m wide; the long smooth-bore gun overhangs the nose by about
           1.2 m, so neighbours' guns stay out of each other in 8 m formation slots
The muzzles of light, heavy and buggy match src/sim/rules.js muzzleForward and muzzleHeight
(tests/tanks_kit.test.js). The salvage tank has no gun: its `turret` is the crane base, its `gun`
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
           detail that earns geometry at about 800 px wide, the new parts modelled in Sculta (tools/sculta/units/heavy/lod0/,
           imported by hub_part; see "Hub detail parts"): road wheels of 22 sides (tyre, dished disc, hub and six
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
    salvage  about 6.2 m long and 3.2 m wide: a tracked recovery chassis in the heavy's style. The
           hull is one loft along x with the heavy's T-shaped section (the top edges chamfered 8 cm,
           soft), a long flat deck, a short glacis and nose plate; two chamfered skirt panels a side
           and a thicker front panel raked up over the idler hang over five rubber-tyred road wheels
           (11 sides), the idler (8) and the rear sprocket (8), the linked belt wrapping them. The
           cab at the front is a slab across y through its side profile (a sloped lower front plate,
           the sloped windscreen in two panes, rounded roof edges, side edges chamfered 7 cm), side
           windows, a lamp bar and an amber beacon on the roof, an exhaust stack behind it. The rear winch drum is two wheels back to back (the cable coil their tread, the flanges
           their faces) between side frames, the cable led to a fairlead on the rear plate over the
           hitch; stowage boxes either side of the crane. The slewing crane: a slewing ring, a round
           housing (16 sides, a soft roof bevel) with a reinforcing band and a logo plate on its roof,
           a counterweight with a rounded back (above the stowage boxes, clear of them when it
           slews; number plates on its flat sides, more on the cab roof and the rear plate; logo plates on the cab doors), cheek plates either
           side of the jib's root and a work lamp. Painted in the mask: the engine deck's two grilles,
           the cab's roof hatch and doors, the housing's hatch, seams, bolt rows, a stencil and the
           chevrons. The lattice
           jib: four tapering chord tubes laced on the sides and across the top, a luffing ram under
           it, side plates and the sheave at its head, the cable dropping from the sheave's front
           edge to the hook block (the muzzle) and a hook below it.
           Far: the same hull loft (less its chamfer rings), one plain skirt plate and the front
           plate a side, a plain belt, every wheel an 8-sided disc (face only), the cab a two-ring
           slab, an 8-sided winch drum, box frames, counterweight and stowage, the housing two
           8-sided rings with the roof plate; the jib two square tubes, the sheave, cable and block.
    buggy  the Hare (story 04), about 3.9 m long and 2.2 m wide: a low desert raid buggy, its four big tyres
           (16 sides, rubber round a steel disc, their backs closed) pushed out to the corners. The tub is one loft
           along x: a belly, chines, sides leaning in a little, the top edges chamfered 7 cm (soft); a crowned
           deck behind the seats, the cockpit's sides cut low between two bucket seats, a raised scuttle, then a
           long tapered nose with a bumper tube round its tip. Long-travel suspension, all open: double A-arms
           and a coilover laid back to the A-pillar's foot in front, long trailing arms and a coilover up to the
           main hoop behind (the springs dark steel). The roll cage is bent tube (smooth bends): raked
           A-pillars from the cowl, the roof rails, the main hoop's legs, rear stays down to the raked tail,
           cross tubes at the roof's front, under the gun ring and at the hoop; a light bar on the front one.
           The engine sits open on the tail (a block, an air filter, two exhausts curving out at the back), a
           spare tyre raked back behind it, a whip antenna with a pennant. The gun ring on the cage: a drum
           with a dark collar, a curved splash shield, an ammunition box, the
           pintle; the light machine gun: a receiver with spade grips and a feed, a cooling jacket, the barrel
           and a flash hider at the muzzle. Number plates on the scuttle (on a dark board) and the cockpit's
           sides, logo plates on the nose's top and the cockpit's sides; painted in
           the mask: the front grille on the nose's top, an access panel, seams, a stencil and a chevron.
           Far: each tyre a plain 8-sided drum, the tub without chamfers or cockpit, the cage in 4-sided tubes
           (one cross tube), a 5-sided spare drum and the whip; the drum, a box receiver
           and a 6-sided barrel; no suspension, seats, engine or light bar.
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


KINDS = ["tank_light", "tank_heavy", "tank_salvage", "tank_buggy", "tank_mortar", "tank_lynx", "tank_artillery"]
HUB_KINDS = ["tank_heavy"]  # #196: kinds with a third, hub level of detail (<id>_lod0.glb and <id>_lod0_mask.png)
HUB_DIGITS_SCALE = 4  # #196: units/_shared/digits_lod0.png, the digit atlas 4 times larger (1024 x 128), for the hub screens
HUB_LIMITS = {"tank_heavy": 16000}  # triangles of the hub model per kind in HUB_KINDS (the owner, 14 Dec 2026: 16 000, was 12 000)
HUB_MASK_SIZE = 1024  # the hub mask's side in pixels: the hub model alone fills it (paint_mask.HUB_REGION)
LOD3_KINDS = [k for k in KINDS if mf.has_lod3(mf.UNITS, mf.unit_id(k))]  # #238: kinds with a third match level, `_far3` (its limit: model_files.py LOD3)
NAMES = KINDS + [k + "_far" for k in KINDS] + [k + "_far3" for k in LOD3_KINDS] + [k + "_hub" for k in HUB_KINDS]  # exported names (this file's; unit_glb gives the files)
# triangles (near, far) per kind (tests/tanks_kit.test.js KINDS); for a kind in LOD3_KINDS (#252) the second is the medium model's (lod2),
# and the far one (lod3) has its limit in model_files.py LOD3
LIMITS = {"tank_heavy": (4500, 1800), "tank_light": (4000, 1600), "tank_salvage": (4000, 800), "tank_buggy": (2500, 1200), "tank_mortar": (3500, 1400),
          "tank_lynx": (4000, 1400), "tank_artillery": (4000, 1800)}
CAMO_KINDS = {"tank_heavy", "tank_light", "tank_artillery", "tank_mortar", "tank_lynx"}  # the Bison, the Jackal, the Scorpion, the Beetle, the Lynx: the kinds with camo
# (owner, 10 December 2026); the others' masks have R 0 everywhere (the plain side paint), their markings, wear and plates stay
paint_mask.NO_CAMO.update(k for k in KINDS if k not in CAMO_KINDS)
MASKED = set(KINDS)  # kinds with a paint mask (assets/models/units/<id>/<id>_lod1_mask.png) and TEXCOORD_0/1 in their GLBs
PLAIN_KINDS = {"tank_heavy", "tank_light", "tank_salvage", "tank_buggy", "tank_mortar", "tank_lynx", "tank_artillery"}  # kinds in the smooth shape: no per-face colour jitter at all (unjitter)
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
CAGE = hexc("#262827")  # #111: the Hare's roll cage, springs and gun collar: dark powder-coated steel


def side_colours():
    """[(paint, fittings, accent)] per side for the check images, sRGB, read from src/ui/sides.js and src/ui/logos.js (the
    one source): the camo scheme's base tone, FITTINGS and the side's default logo colour (#111: the paint belongs to
    the kind; the check images show the camo kinds' base, the mask checks the tones; the logo colour is the pennant's)."""
    text = open(os.path.join(kit.ROOT, "src", "ui", "sides.js"), encoding="utf-8").read()
    logos = open(os.path.join(kit.ROOT, "src", "ui", "logos.js"), encoding="utf-8").read()
    camo = re.findall(r"\['(#[0-9a-f]{6})', '#[0-9a-f]{6}', '#[0-9a-f]{6}'\]", text.split("const CAMO = ")[1].split(";")[0])
    fit = re.search(r"export const FITTINGS = '(#[0-9a-fA-F]{6})'", text)
    palette = dict(re.findall(r"\{ id: '(\w+)', name: '[^']*', hex: '(#[0-9a-f]{6})'", logos))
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
    # the recon buggy "Hare" (story 04): the gun ring stands on the roll cage, the muzzle at (0.4, 2.1) as RULES.buggy says
    "tank_buggy": {
        "length": 3.6, "width": 2.0, "deck": 1.75,
        "turret_x": -0.45, "turret_h": 0.55, "gun_x": 0.2, "gun_z": 0.35, "barrel": 0.65,
        "antenna": 1.2,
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
# Sculta-Pipe (tools/sculta/units/heavy/lod0/<part>.sculta, re-exported to <part>.glb next to it by tools/sculta/build.sh; Sculta
# is needed only to edit a part, never to build the tanks). Each part sits at its own origin in metres (Z-up; the GLB is
# Y-up, turned back here). Its materials' names say what a face is: "p<_PART>_<tone>", e.g. "p1_rubber" (tracks and
# wheels, the tyre's colour), "p0_paint" (painted hull), "p5_glass". HUB_TONES maps the tone to the kit's direction-free
# shader; the mask, the baked occlusion and the normals come from the kit as for every other face (each GLB vertex one
# kit vertex, the faces "smooth": a vertex Sculta split along a sharp edge stays split, so its smoothing groups hold).
SCULTA_DIR = os.path.join(kit.ROOT, "tools", "sculta", "units", "heavy", "lod0")  # <part>.sculta + <part>.glb of the Bison's LOD0
HUB_TONES = {
    "paint": paint(), "paintclean": paint(grime=0.0, ao_lo=0.5), "canvas": paint(grime=0.0, ao_lo=0.5),
    "rubber": wheel_shader(TYRE), "hub": wheel_shader(HUB), "track": track_shader, "wheelsteel": wheel_shader(METAL),
    "roadwheel": wheel_shader(WHEEL_DISC),  # each road wheel's copy gets its own road_wheel_shader (tyre and disc by radius)
    "steel": metal(METAL), "steellight": metal(METAL_LIGHT), "grille": metal(GRILLE), "dark": metal(CAGE),
    "glass": glow(GLASS), "lamp": glow(LAMP), "rearlamp": glow(REAR_LAMP),
}
_SCULTA = {}
_Y_UP_TO_Z_UP = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def sculta_part(name, folder=SCULTA_DIR):
    """The triangles of <folder>/<name>.glb (tools/sculta/units/heavy/lod0/): [(material name, [Vector corners (Blender axes)], [(a, b, c)])]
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


def hub_part(g, name, at=(0.0, 0.0, 0.0), rot=None, scale=None, tones=None, hide=None):
    """Add one copy of the Sculta part `name` to `g`: turned by the 3 x 3 Matrix `rot` (default none), scaled by `scale`
    (a number or (sx, sy, sz)), then moved to `at`. Each material "p<k>_<tone>" gives its faces _PART k and the shader
    HUB_TONES[tone] (`tones` may override a tone's shader for this copy, e.g. a road wheel's own position-bound
    shader). `hide`: a direction (model frame); the faces turned straight that way (within 18 degrees) are left out:
    the sides of wheels and links that face the hull, which no camera sees (a Sculta part is closed, watertight).
    Returns the triangles added."""
    m = rot if rot is not None else Matrix.Identity(3)
    if scale is not None:
        sc = (scale, scale, scale) if isinstance(scale, (int, float)) else scale
        m = m @ Matrix.Diagonal(sc)
    c = Vector(at)
    mirror = m.determinant() < 0.0  # a mirrored copy: its triangles wound the other way round
    count = 0
    for mat, pos, tris in sculta_part(name):
        part_s, _, tone = mat.partition("_")
        part = int(part_s[1:])
        shader = (tones or {}).get(tone) or HUB_TONES[tone]
        world = [c + m @ p for p in pos]
        ids = [g.vert(p, part) for p in world]
        for a, b, d in tris:
            if mirror:
                b, d = d, b
            if hide is not None:
                fn = (world[b] - world[a]).cross(world[d] - world[a])
                if fn.length > 1e-12 and fn.normalized().dot(Vector(hide)) > 0.95:
                    continue
            g.tri(ids[a], ids[b], ids[d], shader, "smooth")
            count += 1
    return count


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
        heavy_hub_running_gear(g)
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
    # camera and read from the rear (the barrel crosses it between the digits)
    number_plate(g, (2.4, 0.0, 1.272), (0.29, 0.0, 1.0), 0.6, P_HULL, pt, right=(0.0, -1.0, 0.0))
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


def heavy_hub_running_gear(g):
    """#196: the hub model's running gear, both sides: seven road wheels (Sculta road_wheel: the tyre and the dished
    disc coloured by road_wheel_shader, a hub with bolts), the front idler with spokes, the toothed rear sprocket, and
    the track as single links (Sculta track_link: a shoe and a guide horn) all round the near model's belt path, one every
    pitch (HEAVY_LINK_PITCH, stretched to fit the path a whole number of times), each square to the run."""
    path = convex_path([HEAVY_IDLER, HEAVY_SPROCKET] + HEAVY_ROAD, TAU / 24)
    pts = [Vector((x, 0.0, z)) for x, z in path]
    n = len(pts)
    area = sum(pts[i].x * pts[(i + 1) % n].z - pts[(i + 1) % n].x * pts[i].z for i in range(n))
    turn = 1.0 if area > 0.0 else -1.0
    seg = [(pts[(i + 1) % n] - pts[i]).length for i in range(n)]
    total = sum(seg)
    links = int(round(total / HEAVY_LINK_PITCH))
    step = total / links

    def at_length(d):
        """The point `d` metres round the path from its first point."""
        d %= total
        i = 0
        while d > seg[i]:
            d -= seg[i]
            i += 1
        return pts[i] + (pts[(i + 1) % n] - pts[i]) * (d / seg[i])

    for side in (1, -1):
        y = side * HEAVY_TRACK_Y
        face = None if side > 0 else _FACE_BACK
        inward = (0.0, -side, 0.0)  # the faces turned to the hull: no one sees them
        for x, z, r in HEAVY_ROAD:  # the tyre from the rim's lip out (0.81-0.82 r: tools/sculta/units/heavy/lod0/road_wheel)
            hub_part(g, "road_wheel", (x, y, z), face, tones={"roadwheel": road_wheel_shader(x, z, r, WHEEL_DISC, edge=(0.81, 0.82))},
                     hide=inward)
        x, z, r = HEAVY_IDLER
        hub_part(g, "idler", (x, y, z), face, hide=inward)
        x, z, r = HEAVY_SPROCKET
        hub_part(g, "sprocket", (x, y, z), face, hide=inward)
        for k in range(links):
            # the link spans the chord between the path's points half a pitch either side of its middle: on a bend
            # it cuts the corner, as a real link does, and its ground face never dips below the ground
            a, b = at_length(k * step), at_length((k + 1) * step)
            t = (b - a).normalized()
            out = Vector((t.z, 0.0, -t.x)) * turn  # the run's outward normal in the side plane
            p = (a + b) / 2
            # the link's X along the run, Y across, Z outward (Y x Z: always right-handed)
            m = Matrix(((out.z, 0.0, out.x), (0.0, 1.0, 0.0), (-out.x, 0.0, out.z)))
            hub_part(g, "track_link", (p.x, y, p.z), m, scale=(step / HEAVY_LINK_PITCH, 1.0, 1.0), hide=inward)


def heavy_hub_hull_fittings(g):
    """#196: the hub model's fittings on the hull (Sculta parts), in place of the near model's lamp boxes and towing bar:
    a headlamp with its guard on each nose corner, two tow hooks on the nose and two heavy towing eyes (tow_eye, #206) on the rear plate, a rear lamp each
    side and an exhaust silencer either side under the rear grilles; the near model's stowage boxes on the rear deck."""
    down, fore, aft = (0.0, 0.0, -1.0), (1.0, 0.0, 0.0), (-1.0, 0.0, 0.0)  # `hide`: the faces against the hull
    for side in (1, -1):
        hub_part(g, "headlamp", (3.36, side * 1.38, 0.99), hide=down)
        hub_part(g, "tow_hook", (3.56, side * 0.62, 0.86), hide=aft)
        hub_part(g, "tow_eye", (-3.58, side * 0.42, 0.78), _FACE_BACK, hide=fore)  # #206: the heavy towing eye on the rear points
        hub_part(g, "rear_lamp", (-3.58, side * 1.48, 1.2), _FACE_BACK, hide=fore)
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
            hub_part(g, "antenna", (tx - 1.55, side * 0.95, z1), hide=(0.0, 0.0, -1.0))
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


def light_hull_sections():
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
    sections = []
    for (xl, xm, xt), zb, kw, vw, zv, zl, ws, zs, zt in rows:
        half = [(xl, kw, zb + 0.03), (xl, vw, zv), (xm, ws, zl), (xt, ws - 0.05, zs), (xt, ws - 0.05 - b, zt)]
        ring = [(xl, 0.0, zb)] + half + [(xt, 0.0, zt)] + [(x, -y, z) for x, y, z in reversed(half)]
        sections.append([Vector(p) for p in ring])
    # ring vertices: 0 keel centre, 1-5 the +y half, 6 the top centre, 7-11 the -y half; the top
    # chamfer bands (4-5, 7-8) round, every other lengthwise edge sharp
    crease = {0, 1, 2, 3, 6, 9, 10, 11}
    return sections, crease


def light_hull(s, far, mid=False):
    """`mid` (#252, medium): the near hull with plain 14-sided drums for tyres, boxes for the pouches and the mast head, no door lamps
    or grille frame (painted in the mask or too small)."""
    g = Geo()
    deck = s["deck"]
    pt = paint()
    fit = paint(grime=0.0, ao_lo=0.5)
    # eight big tyres, four a side evenly spaced (far: each a plain 10-sided drum, its tread and
    # faces only: the budget has room, and a flat disc alone reads as a sticker beside the hull)
    r, n = LIGHT_WHEEL_R, 10 if far else 14 if mid else LIGHT_TYRE_SIDES
    for side in (1, -1):
        z = wheel_lift(r, n, side)
        for x in LIGHT_WHEELS_X:
            y, sh = side * LIGHT_WHEEL_Y, tyre_shader(x, z, r, 0.62)
            if far or mid:
                hw = side * LIGHT_WHEEL_W / 2
                shapes.tube(g, (x, y - hw, z), (x, y + hw, z), r, n, P_TRACK, sh)
            else:
                shapes.wheel(g, (x, y, z), Vector((0.0, side, 0.0)), r, LIGHT_WHEEL_W, n, P_TRACK, sh, rim=0.62, hub=0.3)
    sections, crease = light_hull_sections()
    loft_bands(g, sections, P_HULL, pt, soft=() if far else (0,), crease=crease)
    w = LIGHT_SIDE
    # stowage on the rear half of each side: a long rack of pouches high up, boxes under it; bags
    # on the rear corners
    for side in (1, -1):
        if far:
            box_at(g, (-1.2, side * (w + 0.03), 1.5), (2.0, 0.14, 0.44), P_FIT, fit)
        elif mid:
            box_at(g, (-1.2, side * (w + 0.02), 1.62), (2.0, 0.12, 0.2), P_FIT, fit)
            for k in range(3):
                box_at(g, (-2.0 + 0.62 * k, side * (w + 0.04), 1.34), (0.56, 0.13, 0.26), P_FIT, fit)
        else:
            shapes.bevel_box(g, (-1.2, side * (w + 0.02), 1.62), (2.0, 0.12, 0.2), P_FIT, fit, bevel=0.03)
            for k in range(3):
                shapes.bevel_box(g, (-2.0 + 0.62 * k, side * (w + 0.04), 1.34), (0.56, 0.13, 0.26), P_FIT, fit, bevel=0.03)
        (box_at if far or mid else shapes.bevel_box)(g, (-2.55, side * (w + 0.06), 1.46), (0.42, 0.12, 0.5), P_FIT, fit,
                                                     **({} if far or mid else {"bevel": 0.04}))
    # the sensor mast on the deck behind the turret, left: a round post with a box head
    mx, my, mh = s["turret_x"] - 0.95, 0.78, s["mast"]
    head_z = deck + 0.1 + mh + 0.15
    mast_sh = metal(METAL_LIGHT, ao_lo=0.85)  # a thin post: the occlusion floor raised, or it reads black
    if far:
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
        whip(g, -2.4, side * 0.98, deck, s["antenna"])
    # the number plates: on the rear door, and on each side's front half (the side leans in 5 cm
    # from the ledge at z 0.95 to its top at 1.75: the plate leans with it)
    number_plate(g, (-2.8, 0.0, 1.3), (-1.0, 0.0, 0.0), 0.36, P_HULL, pt)
    zp = 1.42
    for side in (1, -1):
        number_plate(g, (0.75, side * (w - 0.05 * (zp - 0.95) / 0.8), zp), (0.0, side * 0.8, 0.05), 0.44, P_HULL, pt)
    # #111: the side's logo big on the rear deck (the weapon station is too small for a big one; it carries its own,
    # light_turret), the tactical number on the "bonnet", the glacis ahead of the turret, facing up and read from the
    # rear (the owner); both kept on the far model
    logo_plate(g, (-1.8, 0.0, deck), UP, 1.3, P_HULL, pt, right=(0.0, -1.0, 0.0))  # #174: 1.0 m before
    number_plate(g, (1.7, 0.0, 1.805), (0.322, 0.0, 1.0), 0.6, P_HULL, pt, right=(0.0, -1.0, 0.0))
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
    for side in (1, -1):
        box_at(g, (-2.82, side * 1.0, 1.66), (0.04, 0.12, 0.12), P_METAL, glow(REAR_LAMP))
        cyl(g, (2.5, side * 0.82, 1.6), (2.62, side * 0.82, 1.6), 0.085, 0.085, 8, P_METAL, glow(LAMP), "round")
    # the vision blocks at the driver's hatch (front left of the deck)
    for y in (0.4, 0.6, 0.8):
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


def light_turret(s, far, ring_p, mid=False):
    """The remote weapon station: a low drum on the turret ring, a small body with a raked front
    and bevelled roof, a box either side (fittings), the mantlet and a sight on the roof."""
    g = Geo()
    tx, deck, h = ring_p.x, s["deck"], s["turret_h"]
    pt = paint(grime=0.0, ao_lo=0.5)
    fit = paint(grime=0.0, ao_lo=0.5)
    _, gun_p, _ = pivots(s)
    shapes.tube(g, (tx, 0.0, deck), (tx, 0.0, deck + 0.1), 0.62, 10 if far else 14 if mid else 20, P_TURRET, pt)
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
        [Vector((tx + 0.635 * math.cos(TAU * i / 20), 0.635 * math.sin(TAU * i / 20), zc)) for i in range(20)] for zc in (deck + 0.03, deck + 0.08))],
        P_TURRET, pt, close_ends=False, crease=set())
    # the sight on the roof, its glass to the front
    shapes.bevel_box(g, (tx + 0.04, 0.0, z1 + 0.11), (0.3, 0.26, 0.22), P_TURRET, pt, bevel=0.04)
    box_at(g, (tx + 0.195, 0.0, z1 + 0.13), (0.02, 0.18, 0.1), P_METAL, glow(GLASS))
    return g


def light_gun(s, far, gun_p, mid=False):
    """A short autocannon: a sleeve out of the mantlet, a thin barrel, a muzzle brake at the tip."""
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.55)
    z = gun_p.z
    x0 = gun_p.x - 0.05
    tip = gun_p.x + s["barrel"]
    if far:
        shapes.tube(g, (x0, 0.0, z), (x0 + 0.6, 0.0, z), 0.08, 6, P_GUN, pt)
        shapes.tube(g, (x0 + 0.6, 0.0, z), (tip, 0.0, z), 0.05, 6, P_GUN, pt)
        return g
    n = 8 if mid else 12

    def rings(x_r):
        return [[Vector((x, math.cos(TAU * i / n) * r, z + math.sin(TAU * i / n) * r)) for i in range(n)] for x, r in x_r]

    shapes.loft(g, rings([(x0, 0.1), (x0 + 0.5, 0.09), (x0 + 0.62, 0.06)]), P_GUN, pt, crease=set())
    shapes.tube(g, (x0 + 0.6, 0.0, z), (tip - 0.24, 0.0, z), 0.042, n, P_GUN, pt)
    shapes.loft(g, rings([(tip - 0.26, 0.045), (tip - 0.22, 0.065), (tip, 0.065)]), P_GUN, pt, crease=set())
    return g


# ---------------------------------------------------------------------------
# Buggy: the "Hare", a low, wide desert raid buggy: four big tyres out at the corners on long-travel
# suspension (A-arms in front, trailing arms behind, coilovers), a slim tub with a tapered nose, a tubular roll
# cage carrying the gun ring, the engine open on the raked tail with a spare tyre behind it
# ---------------------------------------------------------------------------

BUGGY_WHEEL_R, BUGGY_WHEEL_W = 0.46, 0.36
BUGGY_WHEEL_X = (1.28, -1.28)  # front and rear axle
BUGGY_WHEEL_Y = 0.9  # the tyres' centre line (|y|): their outer faces at 1.08
BUGGY_RIM = 0.1  # the tub's wall at the cockpit
# the tub, rear to nose: (x, side half width, belly z, chine z, top z, cockpit floor z or None for a deck)
BUGGY_BODY = [
    (-1.66, 0.40, 0.58, 0.62, 0.76, None),  # the raked tail: the belly rises
    (-1.50, 0.47, 0.44, 0.52, 0.84, None),
    (-0.86, 0.56, 0.31, 0.42, 0.84, None),  # the firewall behind the seats
    (-0.80, 0.58, 0.31, 0.42, 0.76, 0.48),  # the cockpit: its sides cut low
    (0.30, 0.58, 0.31, 0.42, 0.8, 0.48),
    (0.50, 0.56, 0.31, 0.42, 0.94, None),  # the scuttle
    (1.05, 0.44, 0.34, 0.44, 0.82, None),
    (1.62, 0.32, 0.42, 0.48, 0.64, None),
    (1.86, 0.22, 0.5, 0.53, 0.58, None),  # the nose
]
BUGGY_BODY_FAR = [0, 2, 5, 6, 7, 8]  # the far tub: these rows, no cockpit


def fillet(pts, rad, seg):
    """A polyline with each inner corner replaced by a curve (`seg` steps, a quadratic Bezier
    between the points `rad`-ish from the corner): a bent tube's centre line."""
    pts = [Vector(p) for p in pts]
    out = [pts[0]]
    for a, b, c in zip(pts, pts[1:], pts[2:]):
        d1, d2 = a - b, c - b
        ang = d1.angle(d2)
        if ang > math.pi - 1e-3:
            out.append(b)
            continue
        t = min(rad / math.tan(ang / 2), 0.45 * d1.length, 0.45 * d2.length)
        p0, p1 = b + d1.normalized() * t, b + d2.normalized() * t
        out += [(1 - s) ** 2 * p0 + 2 * (1 - s) * s * b + s * s * p1 for s in (k / seg for k in range(seg + 1))]
    out.append(pts[-1])
    return out


def sweep(g, pts, r, n, part, shader, bend=0.0, seg=2, caps=(True, True), nmode="smooth"):
    """A round tube of radius `r` (n sides) along the polyline `pts`, its corners bent (fillet,
    `bend` the bend radius) and mitred, one shell with smooth sides (a roll cage, an exhaust, a
    suspension arm); `caps` closes the start and end. Returns the triangles added."""
    path = fillet(pts, bend, seg) if bend > 0.0 else [Vector(p) for p in pts]
    m = len(path)
    d = [(path[i + 1] - path[i]).normalized() for i in range(m - 1)]
    tang = [d[0]] + [(d[i - 1] + d[i]).normalized() for i in range(1, m - 1)] + [d[-1]]
    _, u, _ = shapes._basis(tang[0])
    rings = []
    for i in range(m):
        if i > 0:  # carry the frame along without twisting it
            u = tang[i - 1].rotation_difference(tang[i]) @ u
            u = (u - tang[i] * u.dot(tang[i])).normalized()
        w = tang[i].cross(u)
        pts_i = [u * math.cos(TAU * k / n) * r + w * math.sin(TAU * k / n) * r for k in range(n)]
        if 0 < i < m - 1:  # mitre: stretch the ring across the bend so the tube keeps its radius
            bd = d[i] - d[i - 1]
            bd -= tang[i] * bd.dot(tang[i])
            if bd.length > 1e-6:
                bd.normalize()
                k = 1.0 / max(0.5, d[i].dot(tang[i]))
                pts_i = [v + bd * (v.dot(bd) * (k - 1.0)) for v in pts_i]
        rings.append([path[i] + v for v in pts_i])
    ids = [[g.vert(p, part) for p in ring_pts] for ring_pts in rings]
    count = 0
    for i in range(m - 1):
        mid = (path[i] + path[i + 1]) / 2
        out = [(rings[i][k] + rings[i][(k + 1) % n] + rings[i + 1][k] + rings[i + 1][(k + 1) % n]) / 4 - mid for k in range(n)]
        count += shapes._strip(g, ids[i], ids[i + 1], shader, [nmode] * n, out)
    for at, ring_pts, t, on in ((path[0], rings[0], -tang[0], caps[0]), (path[-1], rings[-1], tang[-1], caps[1])):
        if on:
            count += shapes._fan(g, [g.vert(p, part) for p in ring_pts], at, part, shader, t)
    return count


def buggy_body_sections(far):
    """The tub as one loft along x, rear to nose. Near: a belly, chines, sides, the top edges
    chamfered (soft), then either a slightly crowned deck or, between the cockpit's rings, the rim
    and the cockpit floor. Ring vertices: 0 belly centre, 1-6 the +y half, 7 the top (or floor)
    centre, 8-13 the -y half. Far: no chamfer and no cockpit (10 vertices)."""
    sections = []
    for i, (x, w, zb, zc, zt, zf) in enumerate(BUGGY_BODY):
        if far and i not in BUGGY_BODY_FAR:
            continue
        b = min(0.07, 0.25 * (zt - zc))
        kw, wt = w - 0.12, w - 0.05  # the belly's edge; the sides lean in to the top
        if far:
            half = [(kw, zb), (w, zc), (wt, zt), (0.45 * wt, zt + 0.03)]
            top = zt + 0.04
        elif zf is None:
            half = [(kw, zb), (w, zc), (wt, zt - b), (wt - b, zt), (wt - BUGGY_RIM, zt + 0.01), (0.45 * (wt - BUGGY_RIM), zt + 0.03)]
            top = zt + 0.04
        else:
            half = [(kw, zb), (w, zc), (wt, zt - b), (wt - b, zt), (wt - BUGGY_RIM, zt), (wt - BUGGY_RIM, zf)]
            top = zf
        ring = [(0.0, zb - 0.02)] + half + [(0.0, top)] + [(-y, z) for y, z in reversed(half)]
        sections.append([Vector((x, y, z)) for y, z in ring])
    crease = None if far else {0, 1, 2, 6, 7, 8, 12, 13}
    return sections, crease


def buggy_wheel(g, x, side, far, spare=False, mid=False):
    """One tyre (a rubber band round a steel disc) with its back closed; far: a plain 8-sided drum, medium (#252) a 10-sided one."""
    r, w = BUGGY_WHEEL_R, BUGGY_WHEEL_W
    n = 8 if far else 10 if mid else 16
    z = wheel_lift(r, n, side)
    y = side * BUGGY_WHEEL_Y
    sh = tyre_shader(x, z, r, 0.6, disc=WHEEL_DISC)
    if far or mid:
        return shapes.tube(g, (x, y - side * w / 2, z), (x, y + side * w / 2, z), r, n, P_TRACK, sh)
    count = shapes.wheel(g, (x, y, z), Vector((0.0, side, 0.0)), r, w, n, P_TRACK, sh, rim=0.6, hub=0.28, bolts=0)
    # the back (inner) face: an open buggy shows the far tyres' backs between the arms
    count += shapes.wheel(g, (x, y, z), Vector((0.0, -side, 0.0)), r, w, n, P_TRACK, sh, face_only=True)
    return count


def buggy_coilover(g, lo, hi, steel, mid=False):
    """A coil-over damper from `lo` (on the arm) to `hi` (on the body): a thin shaft, the spring
    round its upper part (dark steel since #111: the bonnet is the Hare's only coloured panel). `mid` (#252): the spring alone, 4-sided."""
    if mid:  # a plain 3-sided spring: it is one dark line at 130 m
        sweep(g, [lo, hi], 0.04, 3, P_METAL, metal(CAGE, ao_lo=0.8), caps=(True, False))
        return
    sweep(g, [lo, lo.lerp(hi, 0.3)], 0.02, 6, P_METAL, steel, caps=(False, False))
    sweep(g, [lo.lerp(hi, 0.25), hi], 0.048, 8, P_METAL, metal(CAGE, ao_lo=0.8), caps=(True, False))


def buggy_hull(s, far, mid=False):
    """`mid` (#252, medium): the near tub and cage; drum tyres, plain 4-sided tubes, one tube for each spring, boxes for the seats."""
    g = Geo()
    pt = paint()
    steel = metal(METAL_LIGHT, ao_lo=0.8)
    dark = metal(METAL, ao_lo=0.7)
    ac = paint(grime=0.0, ao_lo=0.75)  # the pennant (_part 6: the side's flag colour in the game's shader)
    for x in BUGGY_WHEEL_X:
        for side in (1, -1):
            buggy_wheel(g, x, side, far, mid=mid)
    sections, crease = buggy_body_sections(far)
    loft_bands(g, sections, P_HULL, pt, crease=crease)
    # the roll cage: per side one bent tube (the raked A-pillar from the cowl, the roof rail, the
    # main hoop's leg down to the tub), a rear stay down to the tail; cross tubes at the roof's
    # front, under the gun ring and at the hoop
    roof = s["deck"] - 0.05
    tr = 0.04
    cn, cb = (4, 0.0) if far else (3, 0.14) if mid else (6, 0.14)
    cage = metal(CAGE, ao_lo=0.85)  # #111: the roll cage in a dark powder coat, not team coloured
    for side in (1, -1):
        y = side * 0.5
        sweep(g, [(0.8, side * 0.5, 0.92), (0.22, y, roof), (-0.82, y, roof), (-0.92, side * 0.56, 0.9)], tr, cn, P_METAL, cage,
              bend=cb, seg=1 if mid else 2, caps=(False, False))
        sweep(g, [(-0.82, y, roof - 0.04), (-1.56, side * 0.42, 0.8)], tr * 0.85, cn, P_METAL, cage, caps=(False, False))
        if not far:  # the side bar from the A-pillar to the main hoop, over the cockpit's low side
            sweep(g, [(0.73, y, 1.0), (-0.905, side * 0.55, 1.0)], tr * 0.85, cn, P_METAL, cage, caps=(False, False))
    for x in ((0.22, -0.45, -0.82) if not far else (-0.45,)):
        sweep(g, [(x, 0.5, roof), (x, -0.5, roof)], tr, cn, P_METAL, cage, caps=(False, False))
    # the number plates: on the cockpit's sides between the wheels (the side leans in 5 cm from the
    # chine at z 0.42 to the top chamfer at 0.69: the plate leans with it), and on the scuttle's slope for the camera; on a
    # dark board (paint_mask.PLATE_R: the bare steel is too light for the off-white digits)
    # #111: the side's logo on the cockpit's sides (a decal on the bare steel)
    zp = 0.57
    lean, inset = (0.021, 0.013) if far else (0.05, 0.0)  # the far tub (fewer sections, no chamfer): its sides stand straighter here
    for side in (1, -1):
        number_plate(g, (-0.25, side * (0.585 - inset - 0.05 * (zp - 0.42) / 0.27), zp), (0.0, side * 0.27, lean), 0.26, P_HULL, pt)
        logo_plate(g, (0.3, side * (0.583 - inset - 0.05 * (zp - 0.42) / 0.27), zp), (0.0, side * 0.27, lean), 0.27, P_HULL, pt)
    # the bonnet's two slopes (BUGGY_BODY: the scuttle at x 0.5 to 1.05, the nose's top on to 1.62), their centre line
    bonnet = [(0.5, 0.98), (1.05, 0.86), (1.62, 0.68)]

    def slope(xa, xb):
        (x0, z0), (x1, z1) = (bonnet[0], bonnet[1]) if xb <= 1.05 else (bonnet[1], bonnet[2])
        k = (z1 - z0) / (x1 - x0)
        xc = (xa + xb) / 2
        return Vector((xc, 0.0, z0 + k * (xc - x0))), Vector((-k, 0.0, 1.0)).normalized()

    c, n = slope(0.56, 1.0)
    # the deck is crowned: the plates bend over it (their middle line lifted), their edges on it
    number_plate(g, c - n * (0.017 if far else 0.020), n, 0.34, P_HULL, pt, right=(0.0, -1.0, 0.0), crown=0.02)
    # #111: the side's logo on the nose's top (the bonnet)
    c, n = slope(1.1, 1.56)
    logo_plate(g, c - n * (0.018 if far else 0.022), n, 0.46, P_HULL, pt, right=(0.0, -1.0, 0.0), crown=0.024)
    if far:
        # the tail's spare tyre and the whip with its pennant set the box: kept, plain
        shapes.tube(g, (-1.72, 0.0, 1.06), (-1.87, 0.0, 1.0), 0.36, 4, P_TRACK, tyre_shader(-1.8, 1.03, 0.36, 0.6, disc=WHEEL_DISC))  # 4 sides: room for the logos (#111)
        whip(g, -1.5, -0.5, 0.82, s["antenna"], mast_sides=3)  # 3 sides: room for the bent bonnet plates (#111)
        box_at(g, (-1.5 - 0.17, -0.5, 0.82 + 0.12 + s["antenna"] - 0.1), (0.34, 0.02, 0.2), P_FLAG, ac)
        return g
    # long-travel suspension. Front: double A-arms from the tub to the upright, a coilover laid
    # back from the lower arm to the A-pillar's foot (its spring dark steel)
    sn = 4 if mid else 5  # sides of the arms
    for side in (1, -1):
        x, z = BUGGY_WHEEL_X[0], wheel_lift(BUGGY_WHEEL_R, 16 if not mid else 10, side)
        yu = side * (BUGGY_WHEEL_Y - BUGGY_WHEEL_W / 2 - 0.05)
        box_at(g, (x, yu, z), (0.1, 0.07, 0.3), P_METAL, dark)  # the upright
        for zo, zi in ((z - 0.11, 0.36), (z + 0.12, 0.64))[:1 if mid else 2]:  # medium: the lower arm only
            sweep(g, [(x - 0.28, side * 0.3, zi), (x, yu, zo), (x + 0.22, side * 0.28, zi)], 0.022, sn, P_METAL, steel,
                  caps=(False, False))
        buggy_coilover(g, Vector((x - 0.04, side * 0.64, z - 0.06)), Vector((0.76, side * 0.52, 1.0)), steel, mid=mid)
    # rear: a long trailing arm from under the cockpit to the hub, a coilover up to the main hoop
    for side in (1, -1):
        x, z = BUGGY_WHEEL_X[1], wheel_lift(BUGGY_WHEEL_R, 16 if not mid else 10, side)
        yu = side * (BUGGY_WHEEL_Y - BUGGY_WHEEL_W / 2 - 0.05)
        box_at(g, (x, yu, z), (0.16, 0.07, 0.22), P_METAL, dark)
        sweep(g, [(-0.4, side * 0.56, 0.4), (x + 0.1, yu, z + 0.02)], 0.045, 4 if mid else 6, P_METAL, steel, caps=(True, False))
        buggy_coilover(g, Vector((x + 0.08, side * 0.64, z + 0.02)), Vector((-0.88, side * 0.6, 1.12)), steel, mid=mid)
    # two bucket seats (fittings): a cushion and a raked back
    lean = Matrix.Rotation(math.radians(-14), 3, "Y")
    for side in (1, -1):
        box_at(g, (-0.3, side * 0.25, 0.56), (0.42, 0.36, 0.12), P_FIT, paint(grime=0.0, ao_lo=0.5))
        if mid:
            box_at(g, (-0.6, side * 0.25, 0.86), (0.1, 0.38, 0.62), P_FIT, paint(grime=0.0, ao_lo=0.5), rot=lean)
        else:
            shapes.bevel_box(g, (-0.6, side * 0.25, 0.86), (0.1, 0.38, 0.62), P_FIT, paint(grime=0.0, ao_lo=0.5), bevel=0.04, rot=lean)
    # the light bar on the roof's front tube: a housing, its lamps
    box_at(g, (0.2, 0.0, roof + 0.09), (0.12, 0.86, 0.12), P_METAL, dark)
    box_at(g, (0.265, 0.0, roof + 0.09), (0.02, 0.74, 0.07), P_METAL, glow(LAMP))
    # the open engine on the tail: a block, an air filter, two exhausts curving out at the back
    (box_at if mid else shapes.bevel_box)(g, (-1.18, 0.0, 1.0), (0.48, 0.46, 0.24), P_METAL, dark, **({} if mid else {"bevel": 0.04}))
    shapes.tube(g, (-1.1, 0.0, 1.12), (-1.1, 0.0, 1.26), 0.12, 6 if mid else 8, P_METAL, steel)
    for side in (1, -1):
        sweep(g, [(-1.3, side * 0.2, 0.96), (-1.55, side * 0.3, 0.9), (-1.7, side * 0.3, 1.02)], 0.035, 3 if mid else 5, P_METAL, steel,
              bend=0.0 if mid else 0.08, seg=1, caps=(False, True))
    # the spare tyre raked back behind the engine
    rake = Vector((-1.0, 0.0, -0.35)).normalized()
    if mid:  # a plain 8-sided drum
        shapes.tube(g, Vector((-1.79, 0.0, 1.03)) - rake * 0.1, Vector((-1.79, 0.0, 1.03)) + rake * 0.1, 0.36, 8, P_TRACK,
                    tyre_shader(-1.8, 1.03, 0.36, 0.6, disc=WHEEL_DISC))
    else:
        shapes.wheel(g, (-1.79, 0.0, 1.03), rake, 0.36, 0.2, 10, P_TRACK, tyre_shader(-1.8, 1.03, 0.36, 0.6, disc=WHEEL_DISC),
                     rim=0.6, hub=0.3)
        shapes.wheel(g, (-1.79, 0.0, 1.03), -rake, 0.36, 0.2, 10, P_TRACK, tyre_shader(-1.8, 1.03, 0.36, 0.6), face_only=True)
    # the whip antenna and its pennant at the rear right
    whip(g, -1.5, -0.5, 0.82, s["antenna"])
    box_at(g, (-1.5 - 0.17, -0.5, 0.82 + 0.12 + s["antenna"] - 0.1), (0.34, 0.02, 0.2), P_FLAG, ac)
    # a bumper tube round the nose's tip; red lamps at the tail
    sweep(g, [(1.62, 0.3, 0.5), (1.9, 0.18, 0.5), (1.9, -0.18, 0.5), (1.62, -0.3, 0.5)], 0.03, 4 if mid else 5, P_METAL, steel, bend=0.1,
          seg=1 if mid else 2, caps=(False, False))
    for side in (1, -1):
        box_at(g, (-1.665, side * 0.33, 0.7), (0.02, 0.08, 0.06), P_METAL, glow(REAR_LAMP))
    return g


def buggy_turret(s, far, ring_p, mid=False):
    """The gun ring on the cage: a drum (a dark collar round it), the pintle post up to the gun,
    a curved splash shield under the gun and an ammunition box beside it."""
    g = Geo()
    tx, deck = ring_p.x, s["deck"]
    pt = paint(grime=0.0, ao_lo=0.5)
    fit = paint(grime=0.0, ao_lo=0.5)
    _, gun_p, _ = pivots(s)
    n = 8 if far else 12 if mid else 16
    # the drum
    shapes.tube(g, (tx, 0.0, deck), (tx, 0.0, deck + 0.08), 0.3, n, P_TURRET, pt)
    # the shield: a plate bent round the front of the ring under the gun, leaning out at the top
    arc = [math.radians(a) for a in range(-60, 61, 60 if far else 30 if mid else 20)]
    rs, th = 0.3, 0.025
    z0, z1 = deck + 0.08, gun_p.z - 0.08
    prof = [(rs, z0), (rs + 0.06, z1), (rs + 0.06 - th, z1), (rs - th, z0)]
    first = len(g.f)
    shapes.loft(g, [[Vector((tx + rr * math.cos(a), rr * math.sin(a), zz)) for rr, zz in prof] for a in arc], P_TURRET, pt)
    if not far:
        soften(g, first, first + 8 * (len(arc) - 1), "round")
    # the ammunition box on the left
    (box_at if far or mid else shapes.bevel_box)(g, (tx - 0.08, 0.2, deck + 0.18), (0.26, 0.16, 0.2), P_FIT, fit,
                                                **({} if far or mid else {"bevel": 0.03}))
    if far:
        box_at(g, (gun_p.x, 0.0, (deck + gun_p.z) / 2), (0.07, 0.07, gun_p.z - deck), P_METAL, metal(METAL))
        return g
    if not mid:  # medium: no lid on the box
        box_at(g, (tx - 0.08, 0.2, deck + 0.285), (0.2, 0.12, 0.012), P_FIT, fit)
    shapes.tube(g, (gun_p.x, 0.0, deck + 0.08), (gun_p.x, 0.0, gun_p.z - 0.05), 0.035, 4 if mid else 6, P_METAL, metal(METAL))
    if mid:  # no collar
        return g
    shapes.loft(g, [[Vector((tx + 0.305 * math.cos(TAU * i / n), 0.305 * math.sin(TAU * i / n), zc)) for i in range(n)]
                    for zc in (deck + 0.015, deck + 0.065)], P_METAL, metal(CAGE, ao_lo=0.8), close_ends=False, crease=set())
    return g


def buggy_gun(s, far, gun_p, mid=False):
    """A light machine gun on the pintle: a receiver with spade grips and a feed box, a cooling
    jacket, the barrel and a flash hider that ends at the muzzle."""
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.55)
    z = gun_p.z
    x0 = gun_p.x
    tip = gun_p.x + s["barrel"]
    if far:
        box_at(g, (x0 - 0.12, 0.0, z), (0.34, 0.1, 0.12), P_GUN, pt)
        shapes.tube(g, (x0 + 0.05, 0.0, z), (tip, 0.0, z), 0.035, 6, P_GUN, pt)
        return g
    (box_at if mid else shapes.bevel_box)(g, (x0 - 0.12, 0.0, z), (0.36, 0.1, 0.13), P_GUN, pt, **({} if mid else {"bevel": 0.025}))
    box_at(g, (x0 - 0.33, 0.0, z - 0.02), (0.06, 0.16, 0.1), P_METAL, metal(METAL))  # spade grips
    box_at(g, (x0 - 0.1, -0.1, z + 0.01), (0.14, 0.1, 0.1), P_METAL, metal(METAL))  # the feed
    n = 6 if mid else 8
    sweep(g, [(x0 + 0.05, 0.0, z), (x0 + 0.32, 0.0, z)], 0.045, n, P_GUN, pt, caps=(False, True))  # the jacket
    sweep(g, [(x0 + 0.32, 0.0, z), (tip - 0.08, 0.0, z)], 0.024, n, P_GUN, pt, caps=(False, False))
    shapes.tube(g, (tip - 0.09, 0.0, z), (tip, 0.0, z), 0.036, n, P_GUN, pt)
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


def mort_hull(s, far, mid=False):
    """`mid` (#252, medium): the near cab and bed; 12-sided drum tyres, boxes for walls, crates, racks and lamps, the wheel arches in
    two segments, no door steps or grille frame."""
    g = Geo()
    deck = s["deck"]
    pt = paint()
    fit = paint(grime=0.0, ao_lo=0.5)
    steel = metal(METAL)
    glass = glow(GLASS)
    for side in (1, -1):
        for x in MORT_WHEELS_X:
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
    # the bumper (it sets the front) and the tow hitch (the rear), the whip at the cab's back corner (the height)
    (box_at if far or mid else shapes.bevel_box)(g, (2.92, 0.0, 0.86), (0.16, 2.3, 0.3), P_METAL, steel, **({} if far or mid else {"bevel": 0.04}))
    box_at(g, (x0 - wt - 0.035, 0.0, 0.86), (0.07, 0.4, 0.14), P_METAL, steel)
    whip(g, 1.12, -0.8, 2.5, 1.3)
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
    # #111: the tactical number big on the cab's roof (read from the rear) beside the side's logo, the number on the bed walls'
    # sides and the tailgate, the logo on the doors
    number_plate(g, (1.46, -0.38, 2.5), UP, 0.5, P_HULL, pt, right=(0.0, -1.0, 0.0))
    logo_plate(g, (1.46, 0.52, 2.5), UP, 0.58, P_HULL, pt, right=(0.0, -1.0, 0.0))  # #174: 0.5 m before
    for side in (1, -1):
        number_plate(g, (-1.25, side * MORT_W, deck + wh / 2), (0.0, side, 0.0), 0.3, P_HULL, pt)
        logo_plate(g, (1.47, side * MORT_W, 1.51), (0.0, side, 0.0), 0.42, P_HULL, pt)
    number_plate(g, (x0 - wt, 0.0, deck + wh / 2 - 0.01), (-1.0, 0.0, 0.0), 0.3, P_HULL, pt)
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
    (gx, gy, gz), (_, sy, sz) = MORT_GRILLE
    for zz in (gz - sz / 2 - 0.02, gz + sz / 2 + 0.02) if not mid else ():
        box_at(g, (gx + 0.015, gy, zz), (0.03, sy + 0.08, 0.04), P_HULL, pt)
    for yy in (gy - sy / 2 - 0.02, gy + sy / 2 + 0.02) if not mid else ():
        box_at(g, (gx + 0.015, yy, gz), (0.03, 0.04, sz), P_HULL, pt)
    # a fuel tank under each side of the bed between the axles (the sheet's green drums)
    for side in (1, -1):
        shapes.tube(g, (-0.62, side * 0.98, 0.88), (0.62, side * 0.98, 0.88), 0.2, 8 if mid else 10, P_FIT, fit)
    return g


def mort_turntable(s, far, ring_p, mid=False):
    """The turntable: a low round base on the bed (a soft bevel round its top, a band round it) and the mortar's square
    baseplate on it under the breech."""
    g = Geo()
    deck = s["deck"]
    pt = paint(grime=0.0, ao_lo=0.5)
    _, gun_p, _ = pivots(s)
    n = 8 if far else 12 if mid else 16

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
    shapes.loft(g, [ring(deck + 0.015, 0.675), ring(deck + 0.065, 0.675)], P_TURRET, pt, close_ends=False, crease=set())
    shapes.bevel_box(g, (gun_p.x, 0.0, deck + 0.135), (0.64, 0.64, 0.07), P_TURRET, pt, bevel=0.025)
    return g


def mort_gun(s, far, gun_p, mid=False):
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


def lynx_hull(s, far, mid=False):
    """`mid` (#252, medium): the near hull; belts without pads, wheels as discs, one rod for each suspension arm, boxes for the lamps."""
    g = Geo()
    pt = paint()
    dx = LYNX_DX
    sections, crease = lynx_hull_sections(far)
    loft_bands(g, sections, P_HULL, pt, soft=() if far else (0, 3), crease=crease)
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


def lynx_turret(s, far, ring_p, mid=False):
    """The Bison's turret smaller (wedge_turret_shell at 0.6 x 0.62): low, the same wedge face; a mantlet; a commander's
    cupola and a loader's hatch, a sight; a mesh basket on the rear with one bag in it; one whip antenna."""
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


def lynx_gun(s, far, gun_p, mid=False):
    """A slim medium gun: a tapered root out of the mantlet, a thin barrel (about 0.6 of the Bison's), a fume extractor past
    half way and a collar at the muzzle."""
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.55)
    z = gun_p.z
    x0 = gun_p.x - 0.05
    tip = gun_p.x + s["barrel"]
    if far:
        shapes.tube(g, (x0, 0.0, z), (x0 + 0.42, 0.0, z), 0.1, 6, P_GUN, pt)
        shapes.tube(g, (x0 + 0.42, 0.0, z), (tip, 0.0, z), 0.075, 6, P_GUN, pt)
        return g
    n = 8 if mid else 10

    def rings(x_r):
        return [[Vector((x, math.cos(TAU * i / n) * r, z + math.sin(TAU * i / n) * r)) for i in range(n)] for x, r in x_r]

    shapes.loft(g, rings([(x0, 0.115), (x0 + 0.34, 0.1), (x0 + 0.45, 0.075)]), P_GUN, pt, crease=set())
    shapes.tube(g, (x0 + 0.43, 0.0, z), (tip, 0.0, z), 0.068, n, P_GUN, pt)
    fume = x0 + (tip - x0) * 0.55
    shapes.loft(g, rings([(fume - 0.2, 0.07), (fume - 0.12, 0.1), (fume + 0.12, 0.1), (fume + 0.18, 0.07)]), P_GUN, pt,
                close_ends=False, crease=set())
    shapes.loft(g, rings([(tip - 0.16, 0.07), (tip - 0.13, 0.083), (tip, 0.083)]), P_GUN, pt, crease=set())
    return g


# ---------------------------------------------------------------------------
# Salvage: a tracked recovery tank with a crane
# ---------------------------------------------------------------------------


# running gear (x, z, r in the side plane): five road wheels, the raised front idler, the rear
# drive sprocket; the belt's inner face wraps them, its pads touch the ground (z = 0)
SALV_BELT_Z = shapes.TRACK_THICK + shapes.TRACK_PAD  # the inner face of the bottom run
SALV_ROAD_R = 0.34
SALV_ROAD_SIDES = 11  # the road wheels' sides (near)
SALV_ROAD = [(1.9 - 3.8 * i / 4, SALV_BELT_Z + SALV_ROAD_R, SALV_ROAD_R) for i in range(5)]
SALV_IDLER = (2.72, 0.55, 0.24)
SALV_SPROCKET = (-2.7, 0.64, 0.29)
SALV_TRACK_W, SALV_TRACK_Y = 0.56, 1.2  # belt width, centre line (|y|)
SALV_SKIRT_LO, SALV_SKIRT_HI = 0.66, 1.24  # skirt bottom and top
SALV_SIDE = 1.53  # the sponsons' half width (the skirts' inner face)
SALV_CAB_W = 1.12  # the cab's half width
BEACON = hexc("#d8902a")  # the recovery vehicle's amber roof beacon


def winch_shader(x, z, r):
    """The winch drum on an axle along y through (x, z): dark wound cable on the drum, a lighter
    steel flange ring round its outer faces, mud low down."""

    def sh(c):
        d = math.hypot(c.p.x - x, c.p.z - z)
        col = METAL_LIGHT if d > 0.84 * r and abs(c.fn.y) > 0.5 else METAL
        return mul3(col, lerp(0.55, 1.05, smooth(0.08, 0.6, c.ao)))

    return sh


def salvage_hull_sections():
    """The hull as one loft along x, the heavy's T-shaped section (the lower hull between the
    tracks, the sponsons over them, the deck; the top edges chamfered), rear to nose: a short
    chamfer ring at the rear plate's top, the belly rising to the rear plate, the long flat deck,
    a chamfer into the glacis, the glacis down to a short nose plate. Rows: (x, belly z, sponson
    underside z, top z, half width)."""
    hw_low, b = 0.86, 0.08
    w = SALV_SIDE
    rows = [
        (-3.06, 0.62, 1.0, 1.21, w - 0.07),  # the rear plate's top edge
        (-3.0, 0.56, 1.0, 1.3, w),
        (-2.45, 0.32, 1.0, 1.3, w),          # the belly rises to the rear plate
        (1.95, 0.32, 1.0, 1.3, w),           # the deck's front edge
        (2.08, 0.32, 0.99, 1.26, w),         # chamfer into the glacis
        (2.85, 0.45, 0.9, 1.04, w),          # the glacis meets the nose plate
        (3.02, 0.66, 0.84, 0.95, w - 0.06),  # the nose
    ]
    sections = []
    for x, z_lo, z_sp, z_top, ww in rows:
        half = [(hw_low, z_lo), (hw_low, z_sp), (ww, z_sp), (ww, z_top - b), (ww - b, z_top)]
        ring = [(0.0, z_lo)] + half + [(0.0, z_top)] + [(-y, z) for y, z in reversed(half)]
        sections.append([Vector((x, y, z)) for y, z in ring])
    # ring vertices: 0 belly centre, 1-5 the +y half, 6 the top centre, 7-11 the -y half; the
    # chamfer bands (4-5, 7-8) are round, every other lengthwise edge sharp
    crease = {0, 1, 2, 3, 6, 9, 10, 11}
    return sections, crease


def salvage_cab_profile():
    """The cab seen from the side, (x, z), counter-clockwise from its foot at the back (sunk into
    the deck): the foot, a sloped lower front plate over the glacis, the sloped windscreen, a
    rounded roof edge, the flat roof, a rounded back edge, the back wall. Vertices 4-7 are the
    rounded edges (their bands round, every other edge sharp)."""
    return [(0.32, 1.2), (2.25, 1.08), (2.64, 1.62), (2.66, 1.84), (2.16, 2.48), (2.02, 2.58), (0.5, 2.6),
            (0.37, 2.55), (0.32, 2.44)]


def side_slab(g, prof, w, bevel, crease, part, shader, far=False):
    """A slab across y (from -w to w) through a convex side profile ((x, z)), its two side faces'
    edges chamfered `bevel` wide (soft) unless `far`; `crease` as for shapes.loft (the profile's
    vertices whose edges stay sharp, the bands between the others round)."""

    def ring(pts, y):
        return [Vector((x, y, z)) for x, z in pts]

    if far:
        return shapes.loft(g, [ring(prof, -w), ring(prof, w)], part, shader, crease=crease)
    inner = offset2d(prof, -bevel)
    sections = [ring(inner, -w), ring(prof, -w + bevel), ring(prof, w - bevel), ring(inner, w)]
    return loft_bands(g, sections, part, shader, soft=(0, 2), crease=crease)


def salvage_cab(g, pt, far):
    """The cab: a slab across y through the side profile, its side edges chamfered (soft)."""
    return side_slab(g, salvage_cab_profile(), SALV_CAB_W, 0.07, {0, 1, 2, 3, 8}, P_HULL, pt, far)


def salvage_hull(s, far):
    g = Geo()
    pt = paint()
    fit = paint(grime=0.0, ao_lo=0.5)
    hw, deck = s["width"] / 2, s["deck"]
    sections, crease = salvage_hull_sections()
    if far:  # without the chamfer rings at the rear plate's top and the glacis' top
        sections = [sections[k] for k in (1, 2, 3, 5, 6)]
    loft_bands(g, sections, P_HULL, pt, soft=() if far else (0, 3, 4), crease=crease)
    # the tracks: a belt round the wheels, links on the run that shows under the skirts
    circles = [SALV_IDLER, SALV_SPROCKET] + SALV_ROAD
    if far:
        drop = shapes.TRACK_PAD  # no pads: the belt itself stands on the ground
        circles = [(x, z - drop, r) for x, z, r in circles]
    path = convex_path(circles, TAU / (6 if far else 8))
    for side in (1, -1):
        y = side * SALV_TRACK_Y
        shapes.track_run(g, path, SALV_TRACK_W, 0.38, P_TRACK, track_shader, links=not far, y=y,
                         pads_below=SALV_SKIRT_LO - 0.15)
        ax = Vector((0.0, side, 0.0))
        idler, sprocket, road = circles[0], circles[1], circles[2:]
        for x, z, r in road:  # far: each wheel just its outer face, an 8-sided disc
            shapes.wheel(g, (x, y, z), ax, r, 0.44, 8 if far else SALV_ROAD_SIDES, P_TRACK, road_wheel_shader(x, z, r, WHEEL_DISC), rim=0.78,
                         hub=0.32, face_only=far)
        x, z, r = idler
        shapes.wheel(g, (x, y, z), ax, r, 0.42, 8, P_TRACK, wheel_shader(METAL), rim=0.6, hub=0.35, face_only=far)
        x, z, r = sprocket
        shapes.wheel(g, (x, y, z), ax, r, 0.42, 8, P_TRACK, wheel_shader(METAL), rim=0.85, hub=0.4, face_only=far)
    # side skirts in two panels, the front panel thicker, its top on the glacis line, its bottom
    # raked up over the idler
    lo, hi = SALV_SKIRT_LO, SALV_SKIRT_HI
    xs = [-3.0, -0.52, 1.95]
    for side in (1, -1):
        for i in range(len(xs) - 1):
            if far and i:
                continue
            xa, xb = xs[i] + (0.0 if i == 0 else 0.02), (xs[-1] if far else xs[i + 1]) - 0.02
            side_plate(g, [(xa, lo), (xb, lo), (xb, hi), (xa, hi)], side * hw, 0.07, 0.035, P_HULL, pt, far)
        side_plate(g, [(1.97, lo), (2.92, lo + 0.16), (2.92, 0.98), (2.06, hi), (1.97, hi)],
                   side * hw, 0.12, 0.04, P_HULL, pt, far)
    # the cab at the front, its windscreen (two panes) and side windows
    salvage_cab(g, pt, far)
    glass = glow(GLASS)
    (x0, z0), (x1, z1) = (2.62, 1.9), (2.18, 2.44)  # the windscreen's lower and upper edge, just inside the cab's
    nx, nz = (z1 - z0), -(x1 - x0)
    k = math.hypot(nx, nz)
    nx, nz = nx / k * 0.02, nz / k * 0.02
    panes = [(-0.95, -0.05), (0.05, 0.95)] if not far else [(-0.95, 0.95)]
    for ya, yb in panes:
        pts = [Vector((x + o * nx, y, z + o * nz)) for x, z in ((x0, z0), (x1, z1)) for y in (ya, yb) for o in (-0.5, 1.0)]
        add_hull(g, pts, P_METAL, glass)
    for side in (1, -1):
        box_at(g, (1.35, side * (SALV_CAB_W + 0.005), 2.2), (1.1, 0.02, 0.44), P_METAL, glass)
    # the winch on the rear deck: the drum (two wheels back to back, the cable coil their tread,
    # the flanges their outer faces) between side frames; the hitch on the rear plate
    dx, dz = -2.42, 1.78
    if far:
        shapes.tube(g, (dx, -0.66, dz), (dx, 0.66, dz), 0.42, 8, P_METAL, metal(METAL_LIGHT))
    else:
        for side in (1, -1):
            shapes.wheel(g, (dx, side * 0.33, dz), Vector((0.0, side, 0.0)), 0.42, 0.66, 10, P_METAL, winch_shader(dx, dz, 0.42),
                         rim=0.86, hub=0.32)
    for side in (1, -1):
        if far:
            box_at(g, (-2.42, side * 0.8, 1.66), (0.8, 0.12, 0.72), P_HULL, pt)
        else:
            side_plate(g, [(-2.86, deck), (-1.98, deck), (-2.1, 1.88), (-2.42, 2.04), (-2.74, 1.88)], side * 0.86, 0.12, 0.03,
                       P_HULL, pt)
    box_at(g, (-3.12, 0.0, 0.78), (0.14, 1.0, 0.16), P_METAL, metal(METAL))
    # stowage boxes beside the crane's sweep (clear of the counterweight above them)
    for side in (1, -1):
        if far:
            box_at(g, (-1.25, side * 1.36, deck + 0.21), (1.5, 0.3, 0.42), P_FIT, fit)
        else:
            shapes.bevel_box(g, (-1.25, side * 1.36, deck + 0.21), (1.5, 0.3, 0.42), P_FIT, fit, bevel=0.04)
    # the number plate on the rear plate, between the hitch and the cable's fairlead
    number_plate(g, (-3.0 if far else -3.06, 0.0, 1.0), (-1.0, 0.0, 0.0), 0.3, P_HULL, pt)  # far: no rear chamfer ring
    # #111: the tactical number on the cab's roof (the front, for the camera; kept far), clear of the beacon and the lamp
    # bar; the side's logo on the cab's doors (and on the crane housing's roof, salvage_crane)
    number_plate(g, (1.0, -0.06, 2.6), UP, 0.55, P_HULL, pt, right=(0.0, -1.0, 0.0))
    for side in (1, -1):
        logo_plate(g, (1.25, side * SALV_CAB_W, 1.63), (0.0, side, 0.0), 0.6, P_HULL, pt)  # under the side window
    if far:
        return g
    for side in (1, -1):
        # lamps: headlamps on the nose, red lamps on the rear plate; tow eyes at the nose
        box_at(g, (2.93, side * 1.0, 1.0), (0.1, 0.18, 0.12), P_METAL, glow(LAMP))
        box_at(g, (-3.07, side * 1.3, 1.1), (0.05, 0.18, 0.1), P_METAL, glow(REAR_LAMP))
        box_at(g, (3.02, side * 0.45, 0.78), (0.1, 0.1, 0.14), P_METAL, metal(METAL))
    # the cable led back from the drum to a fairlead on the rear plate
    box_at(g, (-3.03, 0.0, 1.22), (0.1, 0.4, 0.16), P_METAL, metal(METAL))
    board(g, (-2.42, 0.0, dz - 0.38), (-3.0, 0.0, 1.22), 0.05, 0.05, UP, P_METAL, metal(METAL))
    # on the cab: a lamp bar and an amber beacon on the roof, an exhaust stack behind it. Painted in the
    # mask, not modelled (paint_mask._salvage_marks): the roof hatch, the doors, the engine deck's two
    # grilles between the cab and the crane, panel seams, a stencil and the chevron
    box_at(g, (1.75, 0.0, 2.64), (0.16, 1.0, 0.08), P_METAL, metal(METAL))
    for y in (-0.35, 0.35):
        box_at(g, (1.84, y, 2.64), (0.02, 0.22, 0.05), P_METAL, glow(LAMP))
    shapes.tube(g, (1.2, 0.75, 2.6), (1.2, 0.75, 2.72), 0.09, 8, P_METAL, glow(BEACON))
    shapes.tube(g, (0.18, 0.88, deck), (0.18, 0.88, 2.35), 0.08, 8, P_METAL, metal(METAL))
    return g


def salvage_crane(s, far, ring_p):
    """The crane base: a slewing ring, a round housing (tapering, a soft bevel round the roof), a
    counterweight at the back, cheek plates either side of the jib's root, a
    reinforcing band, the logo plate on the roof, a hatch and a work lamp."""
    g = Geo()
    tx, deck, h = ring_p.x, s["deck"], s["turret_h"]
    pt = paint(grime=0.0, ao_lo=0.5)
    n = 8 if far else 16
    top = deck + h

    def circle(r, z):
        return [Vector((tx + r * math.cos(TAU * i / n), r * math.sin(TAU * i / n), z)) for i in range(n)]

    shapes.tube(g, (tx, 0.0, deck), (tx, 0.0, deck + 0.12), 0.95, n if far else 12, P_TURRET, pt)  # the slewing ring
    if far:
        shapes.loft(g, [circle(0.86, deck + 0.12), circle(0.74, top)], P_TURRET, pt, crease=set())
    else:
        loft_bands(g, [circle(0.86, deck + 0.12), circle(0.78, top - 0.08), circle(0.7, top)],
                   P_TURRET, pt, soft=(1,), crease=set())
    # the counterweight at the back, above the stowage boxes
    f, b, lo, hi = tx - 0.5, tx - 1.24, deck + 0.5, deck + 1.0  # its back rounded, seen from the side (its front in the housing)
    prof = [(f, lo), (f, hi), (b + 0.15, hi), (b + 0.03, hi - 0.09), (b, (lo + hi) / 2), (b + 0.03, lo + 0.09), (b + 0.15, lo)]
    if far:
        box_at(g, ((f + b) / 2, 0.0, (lo + hi) / 2), (f - b, 1.5, hi - lo), P_TURRET, pt)
    else:
        side_slab(g, prof, 0.75, 0.06, {0, 1}, P_TURRET, pt)
    # the number plates on the counterweight's flat sides, behind the housing
    for side in (1, -1):
        number_plate(g, (tx - 0.88, side * 0.75, (lo + hi) / 2), (0.0, side, 0.0), 0.34, P_TURRET, pt)
    # #111: the side's logo on the housing's roof behind the jib's cheeks (the Mule's turret), for the camera (kept far)
    logo_plate(g, (tx - 0.29, 0.0, top), UP, 0.64, P_TURRET, pt, right=(0.0, -1.0, 0.0))  # #174: 0.6 m before
    if far:
        return g
    # cheek plates either side of the jib's root, on the roof's front
    for side in (1, -1):
        side_plate(g, [(tx - 0.2, top - 0.1), (tx + 0.82, top - 0.4), (tx + 0.9, top + 0.1), (tx + 0.62, top + 0.38),
                       (tx + 0.1, top + 0.3)], side * 0.36, 0.09, 0.03, P_TURRET, pt)
    # a band round the housing (a reinforcing ring)
    band = [circle(0.835, z) for z in (deck + 0.38, deck + 0.56)]
    shapes.loft(g, band, P_TURRET, pt, close_ends=False, crease=set())
    # a work lamp on the front of the housing (its roof hatch is painted in the mask)
    box_at(g, (tx + 0.79, -0.42, deck + 0.62), (0.12, 0.2, 0.14), P_METAL, metal(METAL))
    box_at(g, (tx + 0.855, -0.42, deck + 0.62), (0.02, 0.14, 0.08), P_METAL, glow(LAMP))
    return g


def salvage_jib(s, far, gun_p):
    """The lattice jib: four chord tubes rising forward from the mantlet to the sheave, tapering,
    laced on the sides and the top; a luffing ram under it; the sheave at the head, the cable and
    the hook block (the muzzle at its centre) with the hook below it."""
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.55)
    steel = metal(METAL)
    tip = gun_p + Vector((s["barrel"], 0.0, s["rise"]))
    rs = 0.2  # the sheave's radius: the cable drops from its front edge straight onto the hook block
    head = Vector((tip.x - rs, 0.0, tip.z + s["jib_up"]))
    d = (head - gun_p).normalized()
    up = Vector((-d.z, 0.0, d.x))  # at right angles to the jib, in its plane

    def chord(t, ys, zs):
        """A point on the chord at fraction t along the jib, ys/zs (+1 or -1) the corner."""
        wy, hz = lerp(0.26, 0.13, t), lerp(0.2, 0.12, t)
        return gun_p + (head - gun_p) * t + Vector((0.0, ys * wy, 0.0)) + up * (zs * hz)

    if far:
        for ys in (1, -1):
            shapes.tube(g, chord(0.0, ys, 0), chord(1.0, ys, 0), 0.09, 4, P_GUN, pt)
        shapes.tube(g, head + Vector((0.0, -0.12, 0.0)), head + Vector((0.0, 0.12, 0.0)), rs, 6, P_METAL, metal(METAL_LIGHT))
        box_at(g, (tip.x, 0.0, (head.z + tip.z) / 2), (0.05, 0.05, head.z - tip.z), P_METAL, steel)
        box_at(g, (tip.x, 0.0, tip.z), (0.26, 0.3, 0.3), P_METAL, metal(METAL_LIGHT))
        return g
    for ys in (1, -1):
        for zs in (1, -1):
            shapes.tube(g, chord(0.0, ys, zs), chord(1.0, ys, zs), 0.045, 5, P_GUN, pt)
    # the lacing (from where the jib leaves the housing): a zigzag on each side, struts across the top
    ts = [0.2 + 0.8 * k / 4 for k in range(5)]
    for k in range(4):
        for ys in (1, -1):
            a, b = (1, -1) if k % 2 else (-1, 1)
            shapes.tube(g, chord(ts[k], ys, a), chord(ts[k + 1], ys, b), 0.022, 3, P_GUN, pt)
        shapes.tube(g, chord(ts[k], 1, 1), chord(ts[k], -1, 1), 0.022, 3, P_GUN, pt)
    # the luffing ram: a cylinder from the housing's front up to the jib's underside
    foot = gun_p + Vector((0.42, 0.0, -0.08))
    joint = chord(0.42, 0, -1) - up * 0.06
    mid = foot + (joint - foot) * 0.55
    shapes.tube(g, foot, mid, 0.075, 6, P_GUN, pt)
    shapes.tube(g, mid - (joint - foot) * 0.05, joint, 0.045, 6, P_METAL, metal(METAL_LIGHT))
    # the head: side plates round the sheave, the sheave on its pin
    for ys in (1, -1):
        box_at(g, head + Vector((-0.06, ys * 0.15, 0.0)), (0.5, 0.04, 0.34), P_GUN, pt,
               rot=Matrix.Rotation(-math.atan2(d.z, d.x), 3, "Y"))
    shapes.tube(g, head + Vector((0.0, -0.09, 0.0)), head + Vector((0.0, 0.09, 0.0)), rs, 10, P_METAL, metal(METAL_LIGHT))
    shapes.tube(g, head + Vector((0.0, -0.2, 0.0)), head + Vector((0.0, 0.2, 0.0)), 0.04, 4, P_METAL, steel)
    # the cable and the hook block, a swivel and the hook below it
    shapes.tube(g, (tip.x, 0.0, head.z), (tip.x, 0.0, tip.z + 0.14), 0.022, 4, P_METAL, steel)
    shapes.bevel_box(g, tip, (0.26, 0.3, 0.3), P_METAL, metal(METAL_LIGHT), bevel=0.05)
    shapes.tube(g, (tip.x, 0.0, tip.z - 0.15), (tip.x, 0.0, tip.z - 0.24), 0.04, 4, P_METAL, steel)
    rh, hc = 0.09, Vector((tip.x, 0.0, tip.z - 0.33))  # the hook: from the swivel round the back and up the front
    arc = [hc + Vector((math.sin(math.radians(a)) * rh, 0.0, math.cos(math.radians(a)) * rh)) for a in (0, -75, -150, -225, -295)]
    for a, b in zip(arc, arc[1:]):
        shapes.tube(g, a, b, 0.03, 3, P_METAL, steel)
    return g


# ---------------------------------------------------------------------------
# Build, export, check
# ---------------------------------------------------------------------------

BUILDERS = {
    "tank_heavy": (heavy_hull, heavy_turret, heavy_gun),
    "tank_light": (light_hull, light_turret, light_gun),
    "tank_salvage": (salvage_hull, salvage_crane, salvage_jib),
    "tank_buggy": (buggy_hull, buggy_turret, buggy_gun),
    "tank_mortar": (mort_hull, mort_turntable, mort_gun),
    "tank_lynx": (lynx_hull, lynx_turret, lynx_gun),
    "tank_artillery": (arty_hull, arty_turntable, arty_pod),
}
EXTRA = {"tank_artillery": ARTY_LEGS}  # kinds with more nodes: name -> (x, side), children of hull (the legs)


def build_kind(kind, far, hub=False):
    """[(name, geo, origin)] for hull, turret and gun, shading finalized, plus the muzzle point. `hub` (a kind in
    HUB_KINDS only, `far` False): the hub level of detail (#196), the near builders with hub=True."""
    s = SPECS[kind]
    ring_p, gun_p, tip = pivots(s)
    hb, tb, gb = BUILDERS[kind]
    # #252: a kind in LOD3_KINDS has a medium model (lod2, `far` True): its builders take `mid` and build their near shape with
    # the reductions of the medium level; `far` 3 is today's far shape, the lod3. A kind without an lod3 reads any true `far` as far.
    mid = bool(far is True and kind in LOD3_KINDS)
    if mid:
        far = False
    elif far:
        far = True
    kw = {"mid": True} if mid else {}
    if hub:
        hull, turret, gun = hb(s, False, hub=True), tb(s, False, ring_p, hub=True), gb(s, False, gun_p, hub=True)
    else:
        hull, turret, gun = hb(s, far, **kw), tb(s, far, ring_p, **kw), gb(s, far, gun_p, **kw)
    extra = [(name, arty_leg(x, side, far, **kw), Vector((x, side * LEG_Y, LEG_PIVOT_Z))) for name, (x, side) in sorted(EXTRA.get(kind, {}).items())]
    # occlusion stays on its side of the turret ring: the hull alone on the ground, the turret
    # and gun together on a plane at the deck (a leg is shaded alone: it swings away from the hull)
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
    for name, _, origin in parts[3:]:  # the legs: children of hull at their hinges
        objs[name].parent = objs["hull"]
        objs[name].location = origin - parts[0][2]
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
    "tank_buggy": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_mortar": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_lynx": [(212, 30), (180, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_artillery": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
}


def place(kind, loc, yaw=0.0, far=False, prefix="", colours=None, hub=False):
    root, objs = make_tank(kind, far, prefix, colours, hub)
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
              ("tank_buggy", -4, -9, 0.7), ("tank_buggy", 6, 12, math.pi - 0.6),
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
    side's scheme (SIDES camo), the Mule and the Hare their side's KIND_PAINT, anything else (a building) BUILDING_PAINT."""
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
    paint_mask.bake_digits(mf.shared_png("digits_lod1.png"))
    bake_masks(kinds)
    for far in (False, True):
        for kind in kinds:
            name = kind + ("_far" if far else "")
            _, objs = make_tank(kind, far)
            kit.export(objs, unit_glb(name), texcoords=kind in MASKED)
            remove_tank(objs)
            names.append(name)
    for kind in kinds:  # #238: the third match level of the kinds that declare one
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
