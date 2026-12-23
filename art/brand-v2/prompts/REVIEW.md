# Image prompts: review before sending (issue #94)

Checked against Google's prompting guidance for Gemini image models (narrative scene, numbered
references with a role each and what not to take, aspect stated in the prompt as well as in
image_config, quiet zones named, blank surfaces described positively plus one short exclusion line).

| Prompt | Refs (in order) | Size | Expected result | Risks and what was done about them |
|---|---|---|---|---|
| a-keyart | heavy_tracked_sheet, bg-wide | 21:9 1K | Drone photo of a tank column on the island road, muted olive/teal, grain, menu space left | Could add HUD crosshairs ("reconnaissance"): a sentence says plain photograph without overlays. Tank count may differ from four: acceptable. |
| b-keyart | heavy_tracked_sheet, bg-fight | 21:9 1K | Low-angle cinematic of our wedge-turret tank out of smoke, enemies rust-red in the haze | The first test (no tank sheet) gave a WW2 tank: now image 1 is the tank sheet with shape named. Paint might come out grey: image 2 named only for colours. |
| c-keyart | heavy_tracked_sheet, light_wheeled_sheet | 21:9 1K | B&W 35 mm documentary photo, vehicles and wreck in the left half | May centre the subject: the right 45 % is named as covered by a text column. May colourise: "black-and-white" stated once, no colour words elsewhere. |
| textures-sheet | none | 1:1 2K | 2×2 materials on magenta gutters: gunmetal, scorched steel, contour lines, paper | Cells may be uneven or bleed: cut by finding the magenta gutters, not fixed quarters. Heat tint changed from "rainbow" to brown-blue so nothing is near the key colour. Contour maps usually carry numbers: asked for unlabelled lines. |

Expected cost: 3 × $0.039 + one 2K sheet (about $0.07) ≈ $0.19.

## avatars-sheet (3:2, 1K, 1 reference: b-keyart)

Predicted: six painterly crew portraits in a 3×2 grid on magenta gutters, each about 380 px square, same uniform colour. Use: cut each cell, show at 24–40 px in the match bar and lobby.
Risks: cells may not be exact squares (cut to the centre square); patches may get fake text (asked for blank patches); the model may echo the key-art scene behind heads (asked for a plain olive-grey ground, take only style from image 1); faces may drift towards one look (each is described by age, hair and headgear).

## appicon-sheet (1:1, 1K, 2 references: heavy_tracked_sheet, b-keyart)

Predicted: four 470 px concepts: smoke close-up, yellow silhouette, top-down, steel badge. Concepts only; the chosen one is redone at 2K.
Risks: the model may round corners or add a frame (asked for full-bleed, sharp corners); the badge may grow fake lettering (stated blank); the silhouette needs one clean, flat background to read at 60 px.

## avatars-sheet-2 (1:1, 1K, 2 references: b-keyart, avatars-sheet)

Owner on round 1: the avatars look too alike; wants tougher and more extreme characters, maybe colour, so players stand apart.
Predicted: nine bold portraits, each on its own flat colour (red, mustard, teal, orange, cobalt, violet, green, hazard yellow, slate), about 320 px a cell. The colour field is what separates players at 28 px; the silhouette (mask, mohawk, beard, dog) separates them at 48 px.
Risks: a coloured ground near magenta could confuse the gutter cut (no pink or magenta grounds; violet is deep); the skull balaclava or the war paint may tip towards gore (described as a printed pattern and a paint stripe); image 2 may pull every face back to the same uniform (asked to take only the painting style).

## Round 4 (10 December 2026): key art pool, victory and defeat, avatars 3

Owner: "ja alles 3". Six calls at 1K, about $0.25.

- **keyart-convoy** (21:9; refs heavy_tracked_sheet, light_wheeled_sheet, b-keyart). Predicted: three vehicles on a cliff road in gold dawn, right half; misty sea left. Risks: the car may lose its eight wheels (named, and image 2); the sea may brighten the left side too much for white text (asked for mist and a dim sky).
- **keyart-scorpion** (21:9; refs assets/ui/units/artillery.png, b-keyart). Predicted: a launcher truck at night, pod up, rocket trails to the upper left. Risks: the 160 px sprite is a weak shape reference, so the truck may drift towards a generic launcher (described in words too); the trails may cross the calm left side (asked for thin fading trails only).
- **keyart-salvage** (21:9; refs assets/ui/units/salvage.png, heavy_tracked_sheet, b-keyart). Predicted: a crane tank towing a scorched wreck through rain. Risks: the tow link may be missing or odd; rain may wash out contrast.
- **end-victory** (21:9; refs heavy_tracked_sheet, b-keyart). Predicted: a lone tank on a hilltop at sunrise, right quarter; wrecks in the valley left. Risk: the tank may land in the middle, under the card (asked for the right quarter and a calm middle).
- **end-defeat** (21:9; refs img/bg-base.jpg, heavy_tracked_sheet, b-keyart). Predicted: the teal HQ burning at dusk, enemy silhouettes left. Risks: the screenshot's top-down view may pull the camera overhead (asked for its shape and colour only); the building may come out as a generic house.
- **avatars-sheet-3** (1:1; ref avatars-sheet-2). Predicted: nine new characters on nine new colours, no repeats of sheet 2's grounds. Risks: the cat may come out cartoonish (style from image 1); "fur hat" may turn into a uniform cap with a badge (asked for plain gear, no insignia, no steel helmets).

## commander-real-sheet (#190)
- Call: 3:2, 1K, 1 reference (img/commander-current.png, the J03a commander exported from FigCraft).
- Goal: the same commander, a little less "game", more natural/realistic; 6 treatments to choose from, then one final.
- Prediction: 3x2 grid of the same eye-patched veteran with arms crossed; cells range from photo to painted. Likely drift: face changes between cells, eye patch may switch sides, cap may grow a badge.
- Guards: identity, clothing and pose fixed by image 1 with a "take only" line; plain dark grey backgrounds for cutout; "plain cap with no badge"; no magenta or pink in cells (dark grey and olive only).

## commander-final (#190)
- Owner picked commander-real-2. Call: 9:16, 1K, 2 references (1: img/commander-current.png for framing and pose; 2: img/commander-real-2.jpg for style and light).
- Prediction: one full figure, cap to below the knees, arms crossed, painted film-still look with warm left light, on flat magenta.
- Risks guarded: haze and rim glow tinting the background (said "no haze, no glow spilling"); pink in the image (said none on the man); cropping at the top (said "nothing cut off"); a badge on the cap.

## commander-final-b (#190)
- commander-final came out in the cartoon style of the old commander (outlines, flat colour) and cut off at the thighs: reference 1 (commander-current) pulled the style.
- Retry: 9:16, 1K, only commander-real-2 as reference; framing (cap to knees, belt, cargo trousers) in words; "no outlines" stated.
- Prediction: the painted film-still look of #2, full figure to the knees on flat magenta. Risk: legs invented differently from the old figure; magenta tint on the rim light edge.

## stickers-sheet (#190)
- Owner: ~30 stickers on one image, numbered so they can pick which go in the game; clear, few colours, little detail, simple ones for the start and cooler ones later, readable from a distance, using the space.
- Call: 5:4, 1K, no references. Numbers are added in FigCraft, not in the image (no text in images).
- Prediction: 6x5 die-cut stickers with white borders on charcoal, rows getting richer; row 5 most detailed.
- Risks: thin detail creeping in on row 5; letters on the tank or shield; cells not square (5:4 sheet with 6x5 cells is nearly square); a pink tint in reds.

## plates-sheet (#190)
- Owner: the hangar plates (profile, money, Into battle) may carry detail: plating, rust, bullet holes, weathered; they should feel part of the hangar, yet read as tappable UI.
- Call: 4:3, 1K, no references. Three wide rows (about 4:1 each): two blue-grey steel plates (profile, money), one yellow (battle).
- Prediction: three bolted plates with bevelled rims; damage at the ends, calm middles for text. Likely drift: the model fills the middle with damage anyway; stencil numbers or hazard stripes on the yellow plate; slight perspective.
- Guards: "middle half stays calmer" with the reason; "no stencils, no hazard stripes"; "seen straight on"; no pink in the rust (said none).

## hangar-parts-sheet (#190)
- Owner: transparent pieces welcome; anything that makes the plates feel part of the hangar and read as tappable.
- Call: 3:2, 1K, no references. Six cut-outs on magenta: avatar frame (open centre), caged amber lamp, bolt-on chevron, corner bracket, hazard-stripe plate, bullet-hole decal (open centre).
- Prediction: six pieces in the plates-sheet style. Risks: open centres filled with steel instead of magenta; the lamp glow spilling into the magenta and tinting it orange; the chevron drawn as two strokes; hazard stripes vertical.
- Guards: "shows the flat magenta background straight through" for both openings; "glow stays tight"; "thick chevron shape"; "wide diagonal".

## rookie-sheet (#193)
- Owner: a new first rank, Rookie, in the style of the current commander; first 6 explorations, owner picks one, then the final.
- Call: 3:2, 1K, 1 reference (img/raw/commander-final-b.png, style and light only).
- Prediction: six waist-up young recruits, painted film-still look, warm left light, dark grey backgrounds. Likely drift: they inherit the commander's age, eye patch or leather jacket; helmets grow badges; a WW2 German-looking steel helmet.
- Guards: "take only the style and the light, not the man, not his age"; padded tanker helmets or soft caps only; "blank and unmarked"; magenta only in gutters.

## rookie-final (#193)
- Owner's pick: none of the six as is. Wanted: a soldier wearing a helmet, skin tone between light and dark; closest are cell 6 (helmet) and cell 2 (pose).
- Call: 9:16, 1K, 2 references (1: img/raw/commander-final-b.png, style, light and framing only; 2: img/rookie-6.jpg, helmet only).
- Choices made here, not by the owner: a young man, no goggles, arms relaxed (the commander has his crossed).
- Prediction: a young recruit in a ribbed padded helmet, helmet to below the knees, painted film-still look, on flat magenta. Likely drift: cell 6's moustache comes along; goggles return; the commander's crossed arms or worn leather leak in; cut off at the thighs (as commander-final was); a magenta tint on the rim light.
- Guards: each reference has a "take only" line with the things to leave out; belt and trousers named down to below the knees; "not a steel helmet"; "blank and unmarked".
- Result: as predicted. No moustache, goggles or badges; arms relaxed; cut just below the knees; the light matches the commander. Different from the prompt: the jacket and trousers carry light wear and a few stains, not brand-new kit. Not yet seen by the owner.
- Cut with `tools/images/key_figure.py` (no pink or green edge) to `img/rookie-final.png`; avatar crops `img/rookie-avatar-l.jpg` (72 px) and `img/rookie-avatar-s.jpg` (28 and 52 px). The commander was cut again the same way (`img/commander-final-b-2.png`, crops `img/commander-avatar-l.jpg` and `-s.jpg`), because its first cut has a pink edge.

## ranks-mean-sheet (#193)
- Owner on the Rookie and the Commander: "it can all be meaner, more realistic still, but not necessarily darker". Read as: both rank figures.
- Call: 3:2, 1K, 2 references (1: img/raw/rookie-final.png; 2: img/raw/commander-final-b.png; the man and his clothes only). One sheet, so the owner picks the direction before two finals are paid for.
- Prediction: the same two men in three steps from painted to photo, harder faces, light at least as open as now. Likely drift: the columns come out too alike; the references pull the look back to painted; "mean" turns into dark, dirty or bloody; the rookie ages; a badge on the cap.
- Guards: "not its painted rendering" per reference; the light described as open daylight with readable faces; "the mood comes from the men, not from darkness"; "young"; "blank and unmarked".
- Result: the right column is clearly more real (skin, canvas) and lighter; left and middle stay close to the old painted look, as feared. The rookie is meaner in all three, most in the right one, but his skin is a little lighter there. The veteran's expression hardly changed: the final needs a stronger description of it. Waiting for the owner's pick.

## rookie-final-b and commander-final-c (#193)
- Owner picked the right column (photo) of ranks-mean-sheet, with one change: not angry at the viewer, more serious.
- Calls: 2 times 9:16, 1K, 1 reference each (img/ranks-mean-3.jpg; img/ranks-mean-6.jpg). The older full figures are left out as references: they would pull the look back to painted (as commander-current did). Framing is in words.
- Prediction: the same two men as photographs, helmet or cap to below the knees, on flat magenta, calm and serious. Likely drift: cut off at the thighs; the frown stays; "serious" turns sad or blank; the rookie's skin stays too light; a new face because the reference is only 413 px; magenta light on skin or leather.
- Guards: the expression described positively and by what it is not; skin tone stated against image 1; belt and trousers down to below the knees; one flat background without spill.
- Result: both are photographs now, but not finals. The rookie still frowns (the one thing the owner asked to change). The commander's face and trousers are real, his jacket is still painted and his eye looks past the viewer. Both end above the knees; that is fine, the hub shows them to the thighs.

## rookie-final-c and commander-final-d (#193)
- Edits of the two results above, 9:16, 1K, 1 reference each (the raw image itself): the rookie's expression only; the commander's jacket surface and gaze only.
- Prediction: near-identical pictures with the named change. Risks: the expression changes too little, or turns into a smile; the face drifts; the jacket gets a new cut or patches; the magenta shifts.
- Guards: "keep everything exactly"; the expression described feature by feature (forehead, eyebrows, eyelids, jaw, mouth corners) instead of with a mood word; the jacket's faults named as what to replace.
- Result: as predicted. The rookie's brow is smooth and level, serious and not angry, with the in-between skin tone; the commander's jacket is real leather and his look is calm. Same men, same poses. In use: cut to `img/rookie-final-c.png` and `img/commander-final-d.png`, avatar crops `img/rookie-avatar-{l,s}-2.jpg` and `img/commander-avatar-{l,s}-2.jpg`.

## loadout-plates-sheet (#248)
- Owner: the flat black Loadout tile falls outside the set; give it another type of metal that fits the whole. The wall lamp is liked: dress the hub a little more, not too much.
- Call: 3:2, 1K, 1 reference (img/raw/plates-sheet.png; bolts, rims, wear and light only). One sheet: three metals to compare on the screen, three small props of which one or two are used.
- Prediction: three square plates that differ clearly in metal, calm in the middle, and three props in the lamp's style. Likely drift: the reference pulls all plates to blue-grey; the tread pattern covers the middle; the dog tags grow stamped text; the chain is cropped or crosses a gutter; the violet heat tint confuses the magenta key.
- Guards: the colour of the reference excluded for the top row; "middle two thirds smooth, dark and calm" with the reason; "blank, smooth, unmarked" tags; heat tint "faint" and in one corner.
- Not sent: OpenRouter refused the call (HTTP 402, the key needs $1.00 of balance, $0.81 left; nothing charged). The Loadout plate was made from `img/plate-steel-a.png` instead: its ends joined, the blue paint graded away to bare steel (`img/plate-gunmetal.png`). The prompt stays ready for the small props.

## ranks-ladder-sheet (#259)
- Needed: portraits for the ranks between Rookie and Commander, for the ladder on the profile (J05c) and the rank-up screen. One sheet instead of six calls; the figures that stand full size on a screen are made from these cells afterwards.
- Call: 3:2, 1K, 2 references (1: img/raw/rookie-final-c.png; 2: img/raw/commander-final-d.png; realism, light, framing and mood only).
- Choices made here, not by the owner: ranks are men and women of different ages and backgrounds, so a player sees that a rank is a figure and not one ageing man.
- Prediction: six clearly different people in the photographic style of the Rookie. Likely drift: the references' faces return (the eye patch, the Rookie's face); badges on caps; a smile on the women; the same age for all.
- Guards: "Do not repeat these two men"; ages and features named per cell; brow and mouth described; "blank and unmarked", "no medals".
- Result: photographic, serious and clearly different people, as asked. Not as predicted: a grid of 4 x 2 with eight people instead of 3 x 2 with six (a second version of cells 4 and 6). In use: 1 Corporal, 2 Sergeant, 3 Lieutenant, 5 Captain, 6 Major, 7 Colonel. Cells 4 and 8 are spare.

## sergeant-final and lieutenant-final (#259)
- Needed: full figures for the screens: the Sergeant is the returning player (J03b, J07, J10), the Lieutenant is the rank-up (J10c) and the opponent on J07.
- Calls: 2 times 9:16, 1K, 2 references each (1: the cell of ranks-ladder-sheet, the person; 2: img/raw/rookie-final-c.png, framing, pose and light only).
- Prediction: the same two faces full length at the Rookie's size. Likely drift: the Rookie's face or jacket leaks in; cut off at the thighs; red hair mixes with magenta at the edge; a holster or pistol on the belt.
- Guards: one role per reference; "no weapons"; flat background without spill; belt and trousers named.
- Result: both as predicted: the right faces, full length, the Rookie's size and light, no weapons. The Sergeant's trousers and belt are close to the Rookie's, which fits: the same kit.

## ranks-special-sheet (#259)
- Owner: the ladder goes up to General, so people get neater step by step; some more exciting ranks may be in it, such as a spy or a marine.
- The ladder made from that: Rookie, Corporal, Sergeant, Marine, Commander, Lieutenant, Captain, Spy, Colonel, General.
- Call: 1:1, 1K, 1 reference (img/raw/ranks-ladder-sheet.png; realism, light, background and framing only).
- Prediction: four distinct portraits in the same series. Likely drift: an emblem on the general's cap or medals on the chest; the spy in sunglasses or a hat; the marine in a helmet with a flag; more than four cells, as the last sheet had.
- Guards: "every band, button and collar is plain"; the clothes named piece by piece; "2 columns and 2 rows".
- Result: as predicted and no badge anywhere; four cells as asked. The marine frowns a little under the paint.

## corporal-, marine-, captain-, spy-, colonel- and general-final (#259)
- Needed: a full figure per rank: the hub shows the figure of the player's rank, so without them eight of the ten ranks have no hub.
- Calls: 6 times 9:16, 1K, 2 references each (1: the person's cell; 2: img/raw/rookie-final-c.png, framing, pose and light only). Same text for all, one paragraph about the person.
- Prediction: the same faces at the Rookie's size. Likely drift: the spy's coat cut off at the knees; the white gloves or hair take a pink tint; the rope crosses the frame's edge; a holster on the marine.
- Guards: as for the Sergeant; hands and the lower half described per person.
- Result: all six as predicted: the right faces, full length, no badges, no weapons, no pink in the gloves. The final ladder uses cell 6 of ranks-ladder-sheet for the Captain and ranks-special-sheet for the Marine, Spy, Colonel and General.

## hangar-outside (#406)

- Call: 21:9, 1K, one reference (`art/hub/img/hangar-4.jpg`: only the seaside through the door and the painting style).
- Predicted: a bright, soft coast with a level horizon in the middle, islands on it, an empty concrete plain below. It stands 120 m behind the modelled door as a backdrop, seen through a 10 m opening, so only parts of it show at a time.
- Guarded against: the hangar itself coming along from the reference ("take only"), a tilted or low horizon (the 3D camera needs it level and in the middle), ships and flags, too much contrast behind the units.

## The hangar's light (#451)
- Measured on the live hangar scene (J03b, 844 x 390, `medium`, headless Chrome on the laptop), with the figure hidden, and read from `src/journey/stage/materials.js`.
- From where: the open door stands behind the figure, to its right on the screen (x 165 to 320 of 844; the figure covers x 24 to 233), so it gives an edge of light on the viewer's right. Lamps and roof windows stand above. Two weak walls of light fill the front, a little warm on the left.
- Colour: neutral. Open door (153, 152, 150), floor where the figure stands (123, 120, 116), left wall (73, 70, 64); the lights in the code are (0.93, 0.97, 1.0) for the door and (4.2, 4.4, 4.6) for the lamps, so slightly cool.
- Strength: soft and even. The floor is brightness 119, the wall behind the head 68, the door 150 of 255.
- The present figures have a warm, low light from the LEFT: the commander's left half is (78, 69, 58) and his right half (64, 57, 47). Wrong side and too warm: this is half of why they look pasted in.

## ranks-style-a, ranks-style-b and ranks-style-c (#451)
- Owner on the photographic figures: too real, cringe; more like a game, fitting ours: realistic, destruction; the light must match the hangar.
- Calls: 3 times 3:2, 1K, 2 references each (1: img/b-keyart.jpg, paint only; 2: img/ranks-face-rookie-ref.jpg, the Rookie's face only). One sheet per step of style, so the steps cannot bleed into each other; three full figures per sheet, so they can be cut out and stood in the hangar without another call.
- The same three people and references in each; only the paragraph on style changes. The reference board is not sent: it looks down from above and has the warm low sun that must go. b goes first, because a fault in the shared text would cost three calls.
- The hub shows a figure to just under the belt and always 209 px wide: what makes a rank special sits at chest height or above, and bags and coats stay close to the body.
- Prediction: a is a loose, realistic painting close to the key art; b has heavier shapes and planes; c has larger heads and hands and few details. Likely drift: a and b come out too alike; the face reference pulls the Rookie back to a photo; c turns into a cute toy; the key art's orange light or smoke comes along; the General's cap grows a badge or a red band; the greatcoat looks like a real army's; the edge of light turns pink on the magenta; a figure is cut off at the thighs.
- Guards: the face reference is a 380 px crop, blurred with a median filter on purpose so that it carries no skin or cloth; none of the old full figures is sent (they pulled the look back twice in #193); "no black contour lines" (commander-current pulled there); the light's side and colour spelled out; "low soft crown", "plain gold band", "undecorated jackets".
- Result of b: as hoped: planes and brush strokes, no contour lines, no photo, the light even with a neutral edge, no badges. Different from the prediction: the Rookie's expression is blank, not eager; the edge of light is on both sides; the General's gold-edged coat and riding boots look nineteenth-century; the figures end lower than the knees, so the heads are a little small. The shared text is good enough, so a and c go with the same words and stay comparable; the General and the framing are corrected in the line-up.
- Result of a and c: good figures and the right light, but the three sheets are nearly one style: the same smooth digital illustration. a is not more real than b, c is hardly more stylised (heads and hands barely larger). As feared for a and b, and worse. The owner cannot choose from this.

## ranks-style-a-2 and ranks-style-c-2 (#451)
- Why the first round fell together: the same reference, the same long text about people, and three style paragraphs that all said "painted, planes, strokes".
- Calls: 2 times 3:2, 1K, 2 references. a-2: img/b-keyart.jpg and the Rookie's face. c-2: img/ranks-tank-hangar-ref.jpg (the real 3D tank in the hangar, cut from our own screenshot: how things are built, not its shape) and the Rookie's face; the key art is left out.
- a-2 names another medium (thick oil paint, real proportions, lost edges), c-2 another one (a sculpted 3D character, five heads tall), so b stays the middle.
- Also changed in both: the General without gold edges on the coat and with an open collar and tie (b's looked nineteenth-century), the Rookie's face described by its features, figures to just above the knees so that heads are larger.
- Prediction: a-2 is visibly thick paint and the most real; c-2 looks like a 3D game model with big hands. Risks: a-2 gets lost edges that eat the outline when it is cut from the magenta, or a pink cast in the strokes; c-2 turns cute or plastic; the tank's red anchor turns up on clothing.
- Guards: "edges inside the figure" dissolve, the background stays flat; "adult, tough, never cute, no toy plastic"; "do not take its red picture".
- Result of a-2 and c-2: three clear steps now. a-2 has real brush strokes and real proportions; the best General. c-2 is a 3D game character with big heads and hands, close to a cartoon film. Faults: a rifle barrel grew behind a-2's Marine (asked: no guns); a-2's strokes fray into the magenta at the bottom edge (off the screen in the hub); the Rookie is frightened instead of keen in both; c-2 drew whole legs.
- Judged in the real hangar (the live page, the figure's own place and size, medium): the light fits in all three and no pink edge shows. b keeps its outline best at 209 px and stands best beside the tank; a is the closest second; c breaks with the plates and the key art. The line-up is made in b.

## ranks-line-up-1, -2 and -3 (#451)
- Calls: 3 times 21:9, 1K, 2 references each (1: img/raw/ranks-style-b.png, the way of painting, plus the Marine in 2 and the General's face in 3; 2: img/ranks-faces-ref-N.jpg, blurred face crops of the people who stay).
- Goal: all 15 designs in one style and scale, five to a sheet in the order of the ladder, so neighbours are designed against each other. Designs, not finals.
- Each rank has its own headgear, arms and one object at chest height. The padded helmet stays with the Rookie only. Colour helps too: mustard Demolisher, sand and blue-grey Corporal, cream Ace and Brigadier, charcoal Spy.
- Prediction: 15 clearly different people in b's style. Likely drift: figures overlap or six appear instead of five; faces go to the wrong figure; the beret or the peaked caps grow a badge; the Brigadier's sash and the General's look like a real parade uniform; the Demolisher's charges carry text; the poses fall back to arms hanging.
- Guards: numbered figures and grid; face reference mapped figure by figure; "without any badge"; charges and shell "plain"; "low soft crown"; no red bands.
- Result: five clearly different people on each sheet, the right faces, one style, no numbers or text. The Rookie is keen at last. The Gunner, Corporal, Sergeant, Demolisher and Ace are the best of the set.
- Faults: figures 2 to 5 of sheet 1 touch, as do the Ace's scarf and the Captain (no gap as asked; harmless for designs, a final is made one by one); the Commander's headset covers both ears; the Captain with beret, black moustache and olive kit looks like a real dictator, which must not be; the Major's suit buttoned to the neck and round glasses remind of Mao's China; the Colonel's cap floats beside his arm and has a badge; the General's fur, sash and closed collar make him a marshal from a nineteenth-century empire.

## ranks-line-up-4 (#451)
- Call: 21:9, 1K, 2 references (1: img/raw/ranks-line-up-3.png: style, scale, the Major's, Colonel's and General's faces; 2: img/raw/ranks-style-a-2.png: the General's clothes).
- Goal: the Captain, the Major, the Colonel and the General again, without the four faults.
- Prediction: the same three people in new clothes and a new, fair-haired Captain. Risks: the old outfits come along from image 1; a-2's Rookie and Marine leak in; the Colonel's cap keeps its badge; the four become more alike in green.
- Guards: which figure is who is spelled out; clothes described anew; "a smooth, empty front"; other colours for the Captain (navy) and the Major (sand).
- Result: the dictator, Mao and old-empire looks are gone; the same three people; the Captain in navy wool and the Major in sand break up the green. Left for the finals: the Colonel's cap still floats beside his arm and still has a badge (take the cap away or put it on his head: asking twice did not help); the Captain's spread arm makes him too wide for the hub's 209 px; the Major's scarf and waistcoat look a little like a scout leader, not senior enough; the Sergeant's outline is plain without colour.
- The line-up in use: sheet 1 (Rookie, Gunner, Corporal, Sergeant, Demolisher), sheet 2 (Marine, Commander, Lieutenant, Ace), sheet 3 (Spy, Brigadier), sheet 4 (Captain, Major, Colonel, General). Cut to `img/ranks-line-up-<rank>.png` by hand-drawn lines where figures touch, so the Rookie's, Corporal's and Demolisher's elbows are clipped: designs only, not for the game.
- For the finals: one figure per call, 9:16, reference = the figure cut from its own sheet plus `ranks-style-b.png` for the paint; the light text unchanged.

## ranks-final-<rank>, 15 calls (#451, stage 2)
- Direction b was chosen by the orchestrator while the owner was away; the owner has not seen the finals.
- Calls: 15 times 9:16, 1K, 1 reference each (img/ranks-design-<rank>-ref.png: the person's cell of the line-up on magenta, with 4 px taken off all round, so the pale edge is not sent along). Same text on style, light and frame for all; one paragraph on the person; three levels of wear (low ranks dusty, middle used, top spotless).
- Changed designs: Sergeant (cable high on the shoulder, tow hook, fist on hip), Lieutenant (field cap, map wide), Captain (field jacket, telephone box held close), Spy (brimmed hat, case), Major (officer's jacket and tie), Colonel (cap on, hands behind his back, no coat), Brigadier (plain pale jacket, no sash or cape), General (bigger, gold lining, two rows of buttons).
- Order: Rookie, Colonel and Sergeant first, to test the shared text; then the rest.
- Prediction: the same people, larger and with more strokes. Likely drift: the light edge comes back; the face gets smooth or photographic at this size; figures too wide for the hub (209 px wide, so a wide one is drawn smaller); a badge on the Colonel's cap; the General's gold lining too rich; text on the Lieutenant's map.
- Guards: "the whole left side ends in its own darker shadow colour, painted right up to the background"; "less than half as wide as the figure is high"; "smooth empty caps"; the map "only soft patches".
- Result of the first three: as hoped, one hand with the line-up, whole arms, no pale edge, the Colonel's cap on his head and empty. The Rookie has hard blue-white light patches on his cheek and mouth ("broken highlight" was taken literally): the line on light now says "dim cool-grey, on shoulder and arm; the face is lit evenly". ranks-final-rookie-2 is the retry with that line.
- Result of the other 12 and rookie-2: the same people, one hand, no pale edge, no badges, no gun, the map without text. The new outlines (Sergeant, Lieutenant, Spy, Major, Colonel, Brigadier) all work. Two retries:
  - ace-2: her scarf ran out of the frame and has magenta strokes in it; now both ends hang down.
  - general-2: his head is the smallest of the set, so he looks slighter than the Colonel; now drawn to the thighs, head and chest larger. Risk: he is cut at another height than the others; the hub hides that part.
- Result of ace-2 and general-2: both as asked. The Ace's elbow comes to 4 px from the frame's edge, whole. The General is the largest of the set, his lining shows on one side only. In use: rookie-2, ace-2, general-2, the first version of the other twelve. Small things left: a soft blue tint on the Marine's and the Captain's right arm; the Marine's camouflage is still close to a common woodland pattern; the Captain's telephone cable does not reach the box.
- In use: `tools/images/rank_pictures.py` holds the 15 finals with the crop of each portrait; the design (`rank_pictures_451.py`) and the game (`journey_assets.py`) both take them from there. The owner has not seen the finals yet.
- After the finals: the door's light had washed the Rookie's right arm, hip and leg with pale blue, and the Marine's arm; in the hub the Rookie looked half transparent. Repaired without a paid call by `tools/images/soften_door_light.py`: the washed part takes the colours and contrast of the same material on the good side of the same figure, a thin cool edge stays; the magenta tint in the Marine's hat netting is olive now. In use: `ranks-final-rookie-3.png`, `ranks-final-marine-2.png`. For a next series: ask for an "edge of light", and never let the words "daylight touches the right arm" stand alone.
