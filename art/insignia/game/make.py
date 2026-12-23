"""The insignia only this game can have (#472): their list, the reference sheets and the prompts. Not in the game yet.

    python3 art/insignia/game/make.py      ->  game/ref-<sheet>.png (the game's own pictures, in the cells' order), prompts/game-<sheet>.txt

List: insignia-game.json beside this file. Then, as the other insignia: tools/images/gen_image.py --dir art/insignia game-patch-<n> ... with
image 1 = img/raw/patch-set-8.png (style only) and image 2 = game/ref-<sheet>.png (shapes only)."""
import json, os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ART, ROOT = os.path.dirname(HERE), os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
items = json.load(open(os.path.join(HERE, 'insignia-game.json')))
W, H, G = 300, 300, 12
for sheet in sorted({o['sheet'] for o in items}):
    cells = [o for o in items if o['sheet'] == sheet]
    ref = Image.new('RGB', (5 * W + 6 * G, 2 * H + 3 * G), (255, 0, 255))
    for k, o in enumerate(cells):
        cell = Image.new('RGB', (W, H), (200, 200, 200))
        if o.get('ref'):
            im = Image.open(os.path.join(ROOT, o['ref'])).convert('RGBA')
            s = min(270 / im.width, 270 / im.height)
            im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
            cell.paste(im, ((W - im.width) // 2, (H - im.height) // 2), im)
        ref.paste(cell, (G + k % 5 * (W + G), G + k // 5 * (H + G)))
    ref.save(os.path.join(HERE, f'ref-{sheet}.png'))
    lines = [f"Cell {k + 1} ({'top' if k < 5 else 'bottom'} row): {o['subject']}; accent thread {o['accent']}." for k, o in enumerate(cells)]
    text = f"""A 21:9 wide sheet of ten embroidered military morale patches for a tough, stylised tank game, each seen straight from the front. The sheet has 5 columns and 2 rows of equal cells; each cell is flat pure green (#00FF00) with one design centred in it, filling about 75 percent of the cell. The cells are separated by flat pure magenta (#FF00FF) gutters and a magenta margin around the sheet. Nothing crosses a gutter.

The cells in reading order, left to right, top row first:
{chr(10).join(lines)}

Image 1 shows the style: take only its embroidery look from image 1 (satin-stitch thread with visible direction, a raised black merrowed edge that follows the silhouette), not its subjects. Image 2 shows the game's own vehicles and buildings in the same cell order: take only the shape of the machine from it, for the machine part of the patch in the same cell, not its colours and not its grey background; a cell that is empty grey in image 2 has no machine to copy.

Each design is one single bold emblem that joins an animal and a war machine, or shows one moment of battle: a compact silhouette with large simple shapes, few details and strong contrast, so that it is still readable at 30 pixels. Each patch is a die-cut shape that follows its own silhouette, clearly different from the others. The designs are serious, realistic and fierce, like real elite unit patches: animals with natural anatomy, never cartoon mascots, never wearing clothes or helmets. There are no people. The outermost edge of every patch is a thick black merrowed edge; no light or coloured rim. The palette is charcoal, black, gunmetal grey, dark khaki and bright bone white, plus the one bold accent thread named for each cell, used generously. Avoid any green or olive thread. Soft even light from the front, no cast shadow, no background texture.

Blank, unmarked surfaces everywhere: no text, no lettering, no numbers, no logos, no flags, no national symbols, no watermark, no interface."""
    open(os.path.join(ART, 'prompts', f'game-patch-{sheet}.txt'), 'w').write(text + '\n')
print(len(items))
