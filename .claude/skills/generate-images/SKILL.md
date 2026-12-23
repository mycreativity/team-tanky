---
name: generate-images
description: Use when generating any image for Wolfram Valley with an image model (key art, backgrounds, textures, avatars, app icon or logo concepts, end-screen art), through OpenRouter's Nano Banana. Covers the rules the owner set (layers, no text, sheets, modest resolution, self-review before every paid call, cost log, never overwrite or delete), the scripts in tools/images, and the model's known habits.
---

# Generate images

Every call costs the owner money. Treat each one as a professional would: think the prompt through, predict the result, and only then send it.

## Before anything

- The work has a Forgejo issue (AGENTS.md rule 1). Image work for a design lives in its art folder, e.g. `art/brand-v2/`, with `prompts/`, `img/raw/`, `img/` and `img/cost-log.jsonl`.
- The key is in `~/.config/openrouter/key`. Never print it, never commit it, never send it anywhere but OpenRouter. If it is missing, ask the owner; do not look for another.
- OpenRouter refuses image output below $1.00 of balance. The script logs the credit left after each call.

## The owner's rules

1. **Layers, not baked-in compositions.** A logo goes over a background, not into it; UI never goes into an image. Generate the parts you will combine.
2. **No text in images.** No lettering, numbers, insignia, flags or logos. Text is set in the design file.
3. **Several pieces per call.** Put pieces on one sheet in a grid separated by flat pure magenta (#FF00FF) gutters, then cut them out. Never use magenta or pink inside a cell.
4. **Only the resolution you need.** 1K for concepts, textures, avatars and screen backgrounds; 2K only for a final that must be sharp large (an app icon at 1024 px).
5. **Review your own prompt before you send it.** Check it against the checklist below and write the prediction down first.
6. **Log the cost.** The script appends every call to `img/cost-log.jsonl`. Tell the owner the cost of each round and the running total.
7. **Never overwrite or delete a generated image**, not even a bad one. A retry gets a new name (`-2`, `-b`). Commit `img/raw/` and the cut files.

## Steps

1. **Write the prompt** to `prompts/<name>.txt` as a narrative scene, not a list of keywords:
   - say what it is for and the aspect ratio in the first sentence ("A cinematic 21:9 wide key-art image for…");
   - describe subject, place, light and composition; leave the space UI needs calm ("the left 40 percent is calm and dark, so a logo and menu can sit there"; "the middle half is calm, a card covers it");
   - number every reference image and give it one role: "The tank has the exact shape of the tank in image 1. Take only its shape from image 1, not the pale studio background.";
   - say things positively ("blank, unmarked plates") and end with one exclusion line: "No text, no lettering, no numbers, no logos, no insignia, no flags, no watermark, no interface, no border.";
   - for a sheet: the grid ("3 columns and 2 rows"), each cell's content in reading order, the magenta gutters and margin, "Nothing crosses a gutter".
2. **Review it** with the checklist, then append to `prompts/REVIEW.md`: the call (aspect, size, references), the predicted result and the risks you guarded against.
3. **Send it.** Independent calls may run in parallel:
   ```bash
   python3 tools/images/gen_image.py --dir art/<folder> <name> art/<folder>/prompts/<name>.txt \
     --aspect 21:9 --size 1K --ref art/references/tanks/heavy_tracked_sheet.jpg --ref art/<folder>/img/<style>.jpg
   ```
   Aspects: 1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9, 1:4, 4:1, 1:8, 8:1. Sizes: 1K, 2K, 4K. 21:9 at 1K is 1584 × 672.
4. **Look at every result** (open the PNG) and compare it with the prediction. Say plainly what came out differently.
5. **Cut sheets:** `python3 tools/images/cut_sheet.py --dir art/<folder> img/raw/<sheet>.png <prefix>` writes `img/<prefix>-1.jpg`… row by row. Convert a single image you will use to `img/<name>.jpg`; keep the PNG in `img/raw/`.
6. **Commit** raw, cut files, prompt, review and log together.

## Checklist (before each call)

- Is it one image the design really needs, at the smallest size that works? Could it share a sheet with another piece?
- Does every reference have a number, a role and a "take only…" line?
- Is the UI's space kept calm, and said where?
- Is anything likely to grow text (uniforms, armour, badges, signs, screens)? Say "blank" and "unmarked" for it.
- Could a colour fight the magenta gutters?
- Is the subject one of the game's own (tanks from `art/references/tanks/`, units from `assets/ui/*.png`, the island from `assets/levels/island_03.jpg`)? Use them as references rather than describing from memory.

## Known habits of the model (from issue #94)

- Berets and caps grow small badges even when told "no insignia"; a steel helmet can turn into a WW2 German one. Ask for "padded tanker helmets, no steel helmets".
- A top-down screenshot as a reference pulls the camera overhead; say "take only its shape and colour, not the camera angle". Buildings from screenshots come out generic.
- Small sprites (160 px) are weak shape references; describe the vehicle in words as well.
- Mist and sky can make the "calm" side bright; ask for a dim sky when white text sits on it.
- Square app-icon concepts: ask for full-bleed squares with sharp corners; the phone rounds them.
- No transparency on this model: cut on flat colour instead.
- Unit pictures for the UI are better rendered from the game itself than generated: the model invents details.
