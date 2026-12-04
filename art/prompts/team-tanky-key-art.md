# Prompts: Team Tanky, the three teams and the key art (brand round 4)

## Zo gebruik je dit (Nederlands)

1. Open Gemini en begin **voor elke prompt een nieuwe chat**. Dan lekt er niets uit een vorige afbeelding mee.
2. **Voeg de referentie toe** als bijlage: `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg` (de stijl van het eiland). Bij de tank-prompts van de Bluejackets ook `art/boards/r4-B-tanks-vloot.jpeg`. Bij prompt 9 en 10 het logo: open `art/brand/mark.svg` of `art/brand/wordmark-dark.svg` in de browser, maak een schermafbeelding en voeg die toe.
3. Plak eerst het **vaste blok** (hieronder, "Consistency block"), daarna één prompt uit een genummerde sectie. Elke prompt werkt ook los, maar met het blok erbij lijken de plaatjes meer op elkaar.
4. Vraag om een **breed beeld** (16:9), zo groot als het kan. Prompt 8 (startscherm) wil 21:9; daarna snijd je bij tot 844 x 390.
5. Maak per prompt **twee varianten** en bewaar ze als PNG in `art/boards/` met de bestandsnaam bij de prompt (voorvoegsel `r9-`).
6. **Gaat het mis?** Kijk bij "When Gemini gets it wrong" onderaan de Engelse uitleg: tekst in het beeld, rare handen en kapotte rupsbanden zijn de bekende fouten, met een zin die je kunt nasturen.
7. **Afgekeurd** is een beeld als: de drie teams op elkaar lijken, het een plastic speelgoed- of kinderboekstijl is, het nacht of neon is, er tekst of letters in staan, of iets aan de rand is afgesneden.

**Team-emblemen (prompt 11 tot en met 14).** Dit zijn de vette logo's die de platte icoontjes op de teamkaarten vervangen. Gemini kan meestal geen echte doorzichtige achtergrond maken (soms tekent het een nep-schaakbord). Daarom vragen de prompts om een **effen felgroene achtergrond (#00ff00)**, die je daarna weghaalt:
- makkelijk: upload het plaatje naar remove.bg of open het in Photopea (gratis, in de browser), toverstaf op het groen, Delete, exporteer als PNG;
- of in de terminal: `magick in.png -fuzz 20% -transparent "#00ff00" uit.png` (ImageMagick).
Het witte sticker-randje om elk embleem zorgt dat het uitknippen netjes blijft. Bewaar ze als `art/brand/factions/bluejackets.png`, `brood.png` en `strays.png`, vierkant en minstens 1024 x 1024. Maak eerst prompt 14 (alle drie naast elkaar) als je wilt zien of ze bij elkaar passen, en gebruik dat plaatje daarna als extra bijlage bij 11, 12 en 13.

Het eigenlijke logo en app-icoon blijven de SVG-bestanden in `art/brand/`. Wat Gemini maakt bij 9 en 10 is alleen sfeer-referentie (bijvoorbeeld voor een store-afbeelding), geen vervanging.

---

These prompts show the three playable teams of the round-4 brand (`art/brand/index.html`, `art/BRAND.md`): the **Bluejackets** (the people of the island), the **Brood** (the alien invaders) and the **Strays** (the machines the invasion left behind). None of it is in the game yet: today the game has two tank sides, the blue tanks are the Bluejackets and the rust tanks stand in for the Brood.

The owner's two wishes drive every prompt: **the factions must be clearly different** (shape, material, lightness, movement and colour all at once), and **the visuals matter**, so the key art should feel like a game poster, not a diagram.

## What sets the three teams apart

| | Bluejackets | Brood | Strays |
|---|---|---|---|
| Shape | long, low hull, round turret, straight barrel | domed shell, no turret, legs, a glowing mouth | round ball body, crooked barrel, odd wheels |
| Material | painted steel, rivets, brass fittings | glossy wet chitin, glowing seams | white plastic shell, scrap patches, stickers |
| Lightness | mid: cobalt blue #2f6db5 | dark: chitin #1d2b2e, lit by blazing orange #ff6a1f | light: bone white #ece6d6, violet #bf7cff |
| Movement | tracks: steady, heavy | legs and hover: twitchy, fast | wobble and roll: bouncy, clumsy |
| Crew | people in navy jackets | four-armed teal aliens | child-sized robots |
| Not a tank | Gull drone | Saucer, Skitter | Puff drone |

The lightness row is the important one: dark Brood, mid Bluejackets, light Strays still tell apart in a grey photo and for colour-blind players. Keep it in every image.

## Consistency block (paste before every prompt)

```
Use the attached image as the style and colour reference: the same stylised-realistic painted look, simplified faceted shapes with soft bevels, the same warm low sun and the same earthy island colours (dry grass #9c937b, olive earth #675b39, dark rock shadow #181b16, warm granite boulders, pine trees, a turquoise sea edge). The new image must look like it comes from the same video game.
Lighting: late afternoon, a low warm sun from the right about 22 degrees above the horizon, golden rim light on the edges, soft cool blue-grey shadows. Daylight, never night.
The world of the game: Team Tanky. An alien invasion turned into a television show; a floating camera-eye called the Host fenced off an island and made it the arena. Three teams fight there for the crowd, and they are proud of it. Dystopian setting, cheerful mood.
The three teams always look completely different from each other:
- Bluejackets (humans): mid-tone cobalt-blue painted steel tanks (#2f6db5) with brass fittings, rivets, hatches, antennae; crews in navy padded jackets.
- Brood (alien invaders): dark glossy teal-black chitin (#1d2b2e) shaped like beetles and grubs, legs instead of tracks, blazing hot orange glow (#ff6a1f) in seams and mouths; crews are four-armed teal-grey aliens.
- Strays (left-behind machines): light bone-white round plastic shells (#ece6d6) with dark seams, one violet glowing eye (#bf7cff), mismatched salvaged wheels, patches and stickers; crews are small round robots.
Absolutely no text, letters, numbers, logos, labels or watermarks anywhere in the image.
```

## When Gemini gets it wrong

- **Text in the image.** Gemini likes to paint a title, signs or numbers on hulls. Every prompt forbids it; if it still happens, reply: *"Same image, but remove every letter, number and sign. Plain surfaces only."* Never ask Gemini for the words "Team Tanky": the title is added later from `art/brand/wordmark-dark.svg`.
- **Hands.** Extra or melted fingers, especially on the four-armed Brood. Ask for *"mitten-like gloves"* on humans, *"three thick fingers per hand"* on the Brood, and *"simple round stubby hands"* on the Strays. In the team photo, keep hands on hips, on hatches or waving with an open palm. If one is broken: *"Same image, fix the hands: each hand has the stated number of fingers, clearly separated."*
- **Tank tracks.** Tracks come out as loose wheels, melted rubber or track belts that float. Say *"continuous track belts that wrap around the road wheels, touching the ground along their full length"*. For the Brood say *"no wheels and no tracks at all, only legs"*, otherwise Gemini adds tracks to everything. For the Strays say *"each wheel is different: one spoked, one balloon tyre, one small track unit"*.
- **The teams merge.** Gemini averages styles: blue aliens, orange people, robots with tracks. Repeat the three-team list from the consistency block and add: *"The three teams must not share colours, shapes or materials."*
- **Toy or cartoon look.** Add *"painted, stylised-realistic, like a high-end strategy game, not a toy, not a children's book"*.
- **Neon.** The orange and violet glow is like embers or a lamp in daylight: *"the glow is warm and soft in daylight, not neon, not cyberpunk"*. The one exception is the Brood Saucer, which may be loud.
- **Everything cut off at the edge.** Add *"leave a clear margin on all sides, nothing touches the frame"*.

---

## 1. Bluejackets: character sheet — `r9-1-bluejackets-crew.png`

```
Create a character sheet for a video game on one wide 16:9 image, plain light warm-grey background (#e9e6df), evenly spaced, a clear margin around everything, nothing cut off.
Style: stylised-realistic painted 3D look like a high-end strategy game, simplified shapes with soft bevels, warm low sun from the right with golden rim light and soft cool shadows. Not a toy, not a cartoon, not a children's book.
Subject: the Bluejackets, the human team of Team Tanky. Ordinary people of a rugged island who defend it in blue tanks a few years more advanced than today's. Every age, body type and skin tone. They wear padded navy jackets (#1f3550) with brass buttons (#c9a24a), knitted caps or simple tank helmets with a few stickers, headsets with a small boom microphone, rolled-up sleeves, sturdy boots. Tired, stubborn, quick to grin: proud underdogs.
Show five figures, full body, front three-quarter view, all standing on the same line: (1) a young tank commander with goggles pushed up, one hand on her hip; (2) a big older driver with a grey beard and grease on his jacket, arms crossed; (3) a skinny gunner holding a mug, laughing; (4) a mechanic in blue overalls with a large wrench over the shoulder; (5) a ship's cat in a tiny knitted jumper sitting on an ammunition crate.
Also show, smaller, along the bottom: a close-up of the anchor emblem as a painted patch on a jacket sleeve (a simple rounded anchor shape, no letters), and the back of a jacket.
Palette: navy #1f3550, cobalt blue #2f6db5, brass #c9a24a, warm skin tones, cream #f2f2ec. No orange and no violet on the humans.
Hands: mitten-like work gloves or simple clear hands with five fingers.
Avoid: any text, letters, numbers or logos; military camouflage; modern special-forces gear; weapons in hands other than the wrench; night; neon.
```

## 2. Brood: character sheet — `r9-2-brood-crew.png`

```
Create a character sheet for a video game on one wide 16:9 image, plain light warm-grey background (#e9e6df), evenly spaced, a clear margin around everything, nothing cut off.
Style: stylised-realistic painted 3D look like a high-end strategy game, simplified shapes with soft bevels, warm low sun from the right with golden rim light and soft cool shadows. Not a toy, not horror, no gore.
Subject: the Brood, the alien invaders of Team Tanky. They came from another planet, and they are loud, aggressive, competitive and very sure they will win, but they are on television and love it. Stocky aliens about 1.6 metres tall with four arms: two strong upper arms and two smaller lower arms. Smooth deep teal-grey skin (#2e4a4f) speckled with small glowing orange freckles (#ff6a1f). Big glossy black eyes with bright orange irises, a wide grin of many small teeth, a fan-shaped head crest that glows orange when they are excited. They wear dark glossy chitin plates (#1d2b2e) on shoulders and chest, held by leather-like harness straps. Three thick fingers per hand.
Show five figures, full body, front three-quarter view, on the same line: (1) a pilot with a glowing crest, upper arms raised in triumph, lower arms on its belly; (2) a heavy brute with extra chitin armour, leaning forward and roaring; (3) a small quick scout crouching, grinning, crest flat; (4) a grub-handler holding a glowing orange larva in its lower hands; (5) a youngster pointing at the viewer and laughing.
Also show, smaller, along the bottom: a close-up of a face (eyes, teeth, crest) and the Brood emblem painted on a chitin plate: three orange dots in a triangle.
Palette: teal-grey skin #2e4a4f, chitin #1d2b2e, glowing orange #ff6a1f, a touch of deep magenta in the mouth. No blue and no violet on the Brood. They must be clearly darker than the humans.
Avoid: any text, letters, numbers or logos; slime and gore; human clothes; tentacle faces; more or fewer than four arms; night; neon cyberpunk.
```

## 3. Strays: character sheet — `r9-3-strays-crew.png`

```
Create a character sheet for a video game on one wide 16:9 image, plain light warm-grey background (#d9d5cc, a little darker so the white robots stand out), evenly spaced, a clear margin around everything, nothing cut off.
Style: stylised-realistic painted 3D look like a high-end strategy game, simplified shapes with soft bevels, warm low sun from the right with golden rim light and soft cool shadows. Not a toy, not a cartoon.
Subject: the Strays, the third team of Team Tanky. Small machines the first alien wave left behind on the island. They woke up, patched themselves together with scrap from both sides, adopted each other and joined the show. Round little robots the size of a ten-year-old child: egg-shaped bone-white shells (#ece6d6) with clear dark seams (#3a3a40), one big round eye-screen that glows violet (#bf7cff) and shows a simple mood (a curve for happy, a line for bored), stubby arms with simple round hands, short legs or a single wheel, one antenna. Each one is patched differently: a blue-painted steel plate from a human tank, a piece of dark alien chitin, tape, rivets and lots of colourful stickers. Cheerful, curious, a bit chaotic.
Show six figures, full body, front three-quarter view, on the same line: (1) a classic Stray waving with both arms, happy eye; (2) a tall thin one on one wheel, leaning to the side; (3) a dented one with a bandage of tape over a crack, giving a thumbs-up with its round hand; (4) a tiny one riding on top of (5) a large heavy one with a welded shovel arm; (6) a Stray rolled up into a ball, only the violet eye peeking out.
Also show, smaller, along the bottom: a close-up of the eye-screen with three moods, and the Strays emblem: a small round shell with one eye and an antenna, in violet.
Palette: bone white #ece6d6, dark seams #3a3a40, violet glow #bf7cff, and small patches of the other teams' blue #2f6db5 and dark chitin #1d2b2e. They must be clearly the lightest of the three teams.
Avoid: any text, letters, numbers or logos (stickers are simple shapes, stars and hearts only); humanoid faces with mouths; chrome sci-fi robots; night; neon.
```

## 4. Bluejackets: tank line-up — `r9-4-bluejackets-tanks.png`

```
Create a vehicle line-up for a video game on one wide 16:9 image, plain light neutral-grey background (#e4e2dc), a small patch of island ground (dry grass and earth) under each vehicle, evenly spaced, a clear margin around everything, nothing cut off.
Camera: the game camera, about 50 degrees from above, slightly from the front-left, every vehicle at the same angle and scale.
Style and light: stylised-realistic painted 3D look of the attached reference, simplified faceted shapes with soft bevels, low warm sun from the right about 22 degrees above the horizon, golden rim light, soft cool shadows cast onto the ground patch.
Subject: the tanks of the Bluejackets, the human team. Today's naval blue tanks, a few years on: low, rounded ship-steel hulls painted cobalt blue (#2f6db5) with lighter worn edges (#5a8fcc), rivets, brass fittings (#c9a24a), extra welded plates, an antenna with a small dish, a drone rack on the rear deck. Proper continuous track belts that wrap around the road wheels and touch the ground along their full length.
Show four vehicles in a row, left to right, from small to large: (1) Skipper, a light fast tank, 5 m long, small round turret and short barrel; (2) Anchor, a heavy tank, 8 m long, broad rounded turret and a long straight gun; (3) Lifeboat, a repair tank, 6.5 m long, no gun, a folding brass crane arm and a spare-parts rack; (4) Gull, a small quadcopter scout drone in the same blue paint, hovering above its own shadow.
Every vehicle must read as one bold silhouette from high above at phone size: a long low hull, a round turret, nothing fussy.
Avoid: any text, numbers, markings or logos on the hulls (the only marking is a plain rounded anchor shape); camouflage; orange or violet; crews; night; neon; loose or floating tracks.
```

## 5. Brood: tank line-up — `r9-5-brood-tanks.png`

```
Create a vehicle line-up for a video game on one wide 16:9 image, plain light neutral-grey background (#e4e2dc), a small patch of island ground (dry grass and earth) under each vehicle, evenly spaced, a clear margin around everything, nothing cut off.
Camera: the game camera, about 50 degrees from above, slightly from the front-left, every vehicle at the same angle and scale.
Style and light: stylised-realistic painted 3D look of the attached reference, simplified faceted shapes with soft bevels, low warm sun from the right about 22 degrees above the horizon, golden rim light, soft cool shadows cast onto the ground patch.
Subject: the war-beasts of the Brood, the alien invaders. They are grown, not built: living armoured creatures that serve as tanks. Ridged domed shells of dark glossy chitin (#1d2b2e, wet highlights towards #3f6266), no rivets, no straight lines, no turrets, no wheels and no tracks at all, only legs. Blazing hot orange light (#ff6a1f) glows in the seams between the plates, in rows of small eyes and in one big mouth at the front that is also the gun.
Show five units in a row, left to right: (1) Grubber, light, 5 m long, a low flat beetle shell on six quick legs; (2) Behemaw, heavy, 8 m long, a swollen armoured shell on four thick legs with a huge glowing maw cannon, a glowing orange blob forming in its mouth; (3) Spitter, artillery, 6 m high, a tall bulb-shaped sac on three short legs, open at the top, glowing inside; (4) Skitter, a small crab-like six-legged scout, 3 m wide; (5) Saucer, a small alien flying saucer, 4 m across, hovering 3 m above its shadow: a smooth glossy shell in loud hot orange (#ff6a1f) with a dark chitin rim and a ring of bright glowing light underneath. The Saucer is the loudest, brightest object in the whole image and should pop out against the island colours.
They must look dangerous and alive, and clearly darker than the human tanks, with the orange as the only bright colour.
Avoid: any text, numbers, markings or logos; wheels; tracks; metal panels with bolts; blue or violet; gore and slime; night; neon cyberpunk.
```

## 6. Strays: tank line-up — `r9-6-strays-tanks.png`

```
Create a vehicle line-up for a video game on one wide 16:9 image, plain light neutral-grey background (#d9d5cc, a little darker so the white shells stand out), a small patch of island ground (dry grass and earth) under each vehicle, evenly spaced, a clear margin around everything, nothing cut off.
Camera: the game camera, about 50 degrees from above, slightly from the front-left, every vehicle at the same angle and scale.
Style and light: stylised-realistic painted 3D look of the attached reference, simplified faceted shapes with soft bevels, low warm sun from the right about 22 degrees above the horizon, golden rim light, soft cool shadows cast onto the ground patch.
Subject: the tanks of the Strays, the machines the alien invasion left behind, who patched themselves together. Round, almost cute patchwork vehicles: egg- and ball-shaped bone-white plastic shells (#ece6d6) with clear dark seams (#3a3a40), one big round glowing violet eye (#bf7cff) at the front, crooked salvaged barrels, welded patches of blue human steel and dark alien chitin, tape and colourful stickers (stars and hearts only). Each wheel is different: one spoked, one balloon tyre, one small track unit, so every vehicle leans a little.
Show four vehicles in a row, left to right: (1) Junkbug, light, 4.5 m long, a round shell on three odd wheels, bouncing with one wheel in the air; (2) Bigshell, heavy, 7 m long, a huge rolled-up shell on a pair of salvaged tracks with a crooked long barrel; (3) Hoover, support, 6 m long, a round body with a big magnet crane arm dragging a piece of wreck; (4) Puff, a floating scout drone the size of a sheep, a round shell half-open like an eyelid around the violet eye, hovering above its shadow.
They must be clearly the lightest of the three teams and must never be mistaken for the granite boulders: dark seams, the violet eye and the wheels keep them apart.
Avoid: any text, numbers or logos; chrome sci-fi; orange; night; neon.
```

## 7. Key art: the team photo — `r9-7-team-photo.png`

```
Create the key art for a video game called Team Tanky as one wide 16:9 image, as large as possible.
Style and light: stylised-realistic painted 3D look of the attached reference, like the cover of a high-end strategy game, simplified shapes with soft bevels; late afternoon, a low warm sun from the right, golden rim light, long soft cool shadows, a clear sky with a few warm clouds.
Scene: a group photo on a rugged island arena after a match, as if all three teams pose together for the television show. A grassy plateau with warm granite boulders and a few pine trees, the turquoise sea and a rocky coast behind. Above the group floats the Host: a round camera-eye drone with a glowing lime ring (#c8f03c), like a photographer.
The three teams stand together as one cheerful team, friendly rivals, arms around shoulders, waving, grinning, a few making victory signs:
- Left: the Bluejackets, humans in navy padded jackets with brass buttons, knitted caps and headsets, in front of a cobalt-blue (#2f6db5) rounded naval tank with brass fittings and continuous tracks; the commander sits on the turret.
- Middle: the Brood, stocky four-armed aliens with teal-grey skin, glowing orange freckles and big black eyes with orange irises, crests glowing with excitement, in front of a dark glossy chitin beetle-tank on legs with an orange glowing mouth; a hot orange (#ff6a1f) flying saucer hovers just above them.
- Right: the Strays, small round bone-white robots (#ece6d6) with violet eye-screens (#bf7cff) and stickers, some riding on a round patchwork tank on mismatched wheels.
Mix them: a Stray sits on a Brood's shoulder, a human and an alien do a high-five, the ship's cat sits on a Stray's head. Everybody is clearly visible, full body or knee-up, no one cut off by the frame; the tanks are a little behind the crews.
Keep the three teams completely different: mid-tone blue humans, dark aliens with orange light, light white robots with violet.
Hands: hands on hips, on shoulders or waving with open palms; humans five fingers, Brood three thick fingers, Strays round stubby hands.
Avoid: any text, title, letters, numbers, signs or logos anywhere; night; neon; horror; gore; weapons pointed at anyone; a crowd so big that faces become tiny.
```

## 8. Key art: start and loading screen — `r9-8-start-wide.png`

```
Create a very wide background image for a video game start screen, 21:9 landscape, as large as possible. It will be cropped to 844 x 390 pixels for a phone held sideways.
Style and light: stylised-realistic painted 3D look of the attached reference, simplified shapes with soft bevels; late afternoon, a low warm sun from the right, golden rim light, long soft cool shadows.
Composition: the LEFT 45 percent of the image is calm and fairly dark, for a title and buttons placed on top later: soft sky and the shadowed slope of a hill, with no people, no vehicles and no bright detail there. All the action is in the RIGHT 55 percent.
Scene on the right: the island arena seen from a slightly raised angle, a sunny grassy plateau with granite boulders and pine trees, the turquoise sea behind. One tank of each team rolls towards the viewer side by side, friendly rivals racing: a cobalt-blue (#2f6db5) rounded human tank with brass fittings and a commander waving from the hatch; a dark glossy chitin alien beetle-tank on legs with an orange glowing mouth (#ff6a1f), a four-armed teal alien riding on top; a round bone-white (#ece6d6) Stray tank on mismatched wheels with a violet eye (#bf7cff), bouncing with one wheel in the air. A hot orange flying saucer swoops overhead. High in the corner the Host, a round camera-eye drone with a glowing lime ring (#c8f03c), films them.
Keep the three teams completely different in shape, material and lightness. Dust and grass fly up behind the vehicles.
Avoid: any text, title, letters, numbers, signs or logos; anything important in the left 45 percent; night; neon; vehicles cut off at the right edge or the bottom.
```

Crop: keep the full height of the right side; if the left side is too bright, darken it under the title rather than asking Gemini again. The title itself comes from `art/brand/wordmark-dark.svg`.

## 9. App icon reference — `r9-9-app-icon.png`

Attach a screenshot of `art/brand/mark.svg` as well as the reference board.

```
Create a square 1:1 app icon illustration for a video game, as large as possible, based on the attached icon: a rounded friendly tank seen from the front, its round gun looking straight at the viewer, a small pennant on the antenna.
Turn it into a painted 3D game icon: the tank in stylised-realistic painted style with soft bevels, glowing lime-green (#c8f03c) with a soft lime glow around it, on a nearly black rounded square (#0d0e11), lit from the upper right with a warm rim light.
Keep the shape bold and simple so it still reads at 32 x 32 pixels: one big tank shape, the round gun eye, four round wheels, nothing else. Centred, with a clear margin.
Avoid: any text, letters or numbers; extra background scenery; other colours than lime, black and a little warm white; thin details.
```

## 10. Logo mood reference — `r9-10-logo-mood.png`

Attach a screenshot of `art/brand/wordmark-dark.svg` and of `art/brand/mark.svg`.

```
Create a wide 16:9 image of a game logo lock-up on a dark background (#0d0e11), using the attached wordmark and icon exactly as they are; do not redraw or change the letters.
Around the logo, add a soft lime (#c8f03c) glow and, behind it, small painted heads of the three teams peeking over the top edge like a team photo: a human in a navy knitted cap and headset (left), a four-armed teal alien with big black eyes and a glowing orange crest (middle), and a small round bone-white robot with a violet eye-screen (right).
Style: stylised-realistic painted 3D, warm rim light from the right. Plenty of dark space around everything.
Avoid: changing, adding or misspelling letters; any other text; extra logos.
```

If Gemini changes the letters (it usually does), keep the image only for the faces and the mood and put the real wordmark from the SVG on top.

---

## Team emblems (prompts 11 to 14)

The owner: "voor deze logo's wil ik vette visuals als vervanging. de factions mogen eruit spatten". These replace the flat team icons on the team cards. They must read at 64 px on a phone and look gorgeous at 512 px.

**One shared frame for all three**, so they look like a set: a rounded shield-badge seen straight on, a thick white sticker outline around the whole emblem (about 4 % of the width), a dark inner outline, the signature vehicle or creature bursting out of the badge over its top edge, and the team colour exploding outwards behind it in a few big shapes. Light from the upper right, warm rim light. Each badge is built from its team's own material.

**Clean cut-out:** Gemini rarely makes a real transparent background and sometimes paints a fake checkerboard. Every prompt asks for a flat pure-green key background (`#00ff00`), a colour none of the teams use. Remove it afterwards with remove.bg, Photopea (magic wand, delete, export PNG) or ImageMagick: `magick in.png -fuzz 20% -transparent "#00ff00" out.png`. The white sticker outline keeps the edge clean. Then save as `art/brand/factions/<team>.png` (see `art/BRAND.md`, "Team emblems").

**Fails if:** the emblem has text or letters, it falls apart at 64 px (try it: shrink the image to 64 px wide), anything touches the image edge, the green leaks into the emblem as a glow or reflection, or two emblems could be swapped.

## 11. Bluejackets emblem — `art/brand/factions/bluejackets.png`

```
Create a bold game team emblem, square 1:1, as large as possible, centred with a wide margin, nothing touching the edges.
Background: one flat, even, pure green colour (#00ff00) everywhere, no gradient, no shadow on the background, no green reflections or glow on the emblem.
Style: a sticker-like badge in stylised-realistic painted 3D, thick simple shapes, soft bevels, light from the upper right with a warm golden rim light. A thick white sticker outline around the whole emblem and a dark navy inner outline. It must read clearly when shrunk to 64 pixels and look gorgeous at 512.
Frame: a rounded shield-badge made of cobalt-blue painted ship steel (#2f6db5) with a riveted brass rim (#c9a24a) and a simple rounded brass anchor shape in the middle.
Bursting out: a chunky cobalt-blue Bluejackets tank (rounded naval hull, round turret, brass fittings, continuous tracks) smashes out over the top edge of the badge towards the viewer, gun pointing slightly up, a little pennant on the antenna. Behind the badge, big bold bursts of blue (#2f6db5 and lighter #8aa4bd) and brass sparks explode outwards like a splash, in a few large shapes, no fine particles.
Mood: proud, tough, cheerful underdogs.
Avoid: any text, letters, numbers or banners with words; orange or violet; camouflage; thin details; anything touching the edge.
```

## 12. Brood emblem — `art/brand/factions/brood.png`

```
Create a bold game team emblem, square 1:1, as large as possible, centred with a wide margin, nothing touching the edges.
Background: one flat, even, pure green colour (#00ff00) everywhere, no gradient, no shadow on the background, no green reflections or glow on the emblem.
Style: a sticker-like badge in stylised-realistic painted 3D, thick simple shapes, soft bevels, light from the upper right with a warm golden rim light. A thick white sticker outline around the whole emblem and a dark inner outline. It must read clearly when shrunk to 64 pixels and look gorgeous at 512.
Frame: a rounded shield-badge grown, not made: ridged dark glossy chitin (#1d2b2e, wet highlights #3f6266), cracked open, with blazing hot orange light (#ff6a1f) glowing out of the cracks, and three glowing orange eyes in a triangle in the middle.
Bursting out: a small alien flying saucer in loud glossy hot orange (#ff6a1f) with a dark chitin rim and a ring of bright light underneath swoops out over the top edge of the badge towards the viewer, tilted, the brightest thing in the image. A clawed chitin leg grips the side of the badge. Behind the badge, big bold bursts of hot orange and a touch of deep magenta explode outwards like a splash, in a few large shapes, no fine particles.
Mood: loud, aggressive, invading, but fun.
Avoid: any text, letters, numbers or banners with words; blue or violet; gore and slime; tentacles; thin details; anything touching the edge.
```

## 13. Strays emblem — `art/brand/factions/strays.png`

```
Create a bold game team emblem, square 1:1, as large as possible, centred with a wide margin, nothing touching the edges.
Background: one flat, even, pure green colour (#00ff00) everywhere, no gradient, no shadow on the background, no green reflections or glow on the emblem.
Style: a sticker-like badge in stylised-realistic painted 3D, thick simple shapes, soft bevels, light from the upper right with a warm golden rim light. A thick white sticker outline around the whole emblem and a dark grey inner outline (#3a3a40). It must read clearly when shrunk to 64 pixels and look gorgeous at 512.
Frame: a rounded shield-badge patched together from scrap: bone-white plastic shell (#ece6d6) with dark seams, a riveted patch of blue steel, a patch of dark alien chitin, tape, and a few simple stickers (stars and hearts only).
Bursting out: a round little Stray robot riding its round patchwork tank on mismatched wheels bounces out over the top edge of the badge towards the viewer, one wheel in the air, its big violet eye-screen (#bf7cff) showing a happy curve, one stubby arm waving. Behind the badge, big bold bursts of violet (#bf7cff) and soft white explode outwards like a splash, in a few large shapes, no fine particles.
Mood: cheerful, curious, a bit chaotic.
Avoid: any text, letters, numbers or banners with words; orange; chrome sci-fi; thin details; anything touching the edge.
```

## 14. All three emblems side by side — `art/boards/r9-14-emblems-set.png`

```
Create a wide 16:9 image showing three bold game team emblems side by side as one matching set, the same size, evenly spaced, each centred in its third, a wide margin around all of them, nothing touching the edges.
Background: one flat, even, pure green colour (#00ff00) everywhere, no gradient, no green reflections on the emblems.
Shared style for all three: sticker-like badges in stylised-realistic painted 3D, a rounded shield-badge seen straight on, a thick white sticker outline around each whole emblem, a dark inner outline, thick simple shapes, soft bevels, light from the upper right with a warm golden rim light; in each one the team's vehicle bursts out over the top edge and the team colour explodes outwards behind it. They must read at 64 pixels.
Left, Bluejackets: badge of cobalt-blue riveted ship steel (#2f6db5) with a brass rim (#c9a24a) and a brass anchor; a chunky blue naval tank with tracks bursts out; blue and brass splash.
Middle, Brood: badge of cracked dark glossy chitin (#1d2b2e) with hot orange light (#ff6a1f) in the cracks and three orange eyes; a loud glossy hot orange flying saucer swoops out; orange and deep magenta splash.
Right, Strays: badge patched from bone-white plastic (#ece6d6) with dark seams, blue and chitin patches and star stickers; a round little robot with a violet eye-screen (#bf7cff) bounces out on a patchwork tank with odd wheels; violet and white splash.
The three must be clearly different in material and colour but obviously one family in framing, outline weight, size and light.
Avoid: any text, letters, numbers or banners with words; thin details; anything touching the edge.
```
