"""Write the prompt of one insignia sheet (#329): 5 columns x 2 rows from art/insignia/insignia.json.

    python3 art/insignia/prompt.py patch|stencil <sheet-name> <id> x10   ->  art/insignia/prompts/<sheet-name>.txt
The patch sheet takes image 1 = the approved patch style (img/raw/patch-sheet.png). The stencil sheet takes image 1 = the patch sheet of
the same ids, so each stencil is the same subject and pose as its patch."""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ACCENTS = ['signal red', 'blaze orange', 'amber yellow', 'bone white', 'steel blue', 'crimson', 'rust orange', 'ice blue', 'brass yellow', 'blood red']
EDGE = {1: 'a dark charcoal merrowed edge', 2: 'a thick black merrowed edge', 3: 'a thick black merrowed edge with one thin line of silver metallic thread just inside it',
        4: 'a thick black merrowed edge with a line of shining gold metallic thread just inside it, and gold thread highlights inside the design'}
ORDER = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']

kind, name, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
assert len(ids) in (5, 10)
items = {o['id']: dict(o, i=i) for i, o in enumerate(json.load(open(os.path.join(HERE, 'insignia.json'))))}
cells = [items[i] for i in ids]
grid = (f'The sheet has 5 columns and {len(ids) // 5} row{"s" if len(ids) > 5 else ""} of equal cells; each cell is flat pure green (#00FF00) with one design centred in it, '
        'filling about 75 percent of the cell. The cells are separated by flat pure magenta (#FF00FF) gutters and a magenta margin around the sheet. '
        'Nothing crosses a gutter.')
if kind == 'patch':
    lines = [f"Cell {k + 1} ({'top' if k < 5 else 'bottom'} row): {o['subject']}; accent thread {ACCENTS[(o['i'] * 3) % len(ACCENTS)]}; {EDGE[o['tier']]}."
             for k, o in enumerate(cells)]
    text = f"""A 21:9 wide sheet of {len(ids)} embroidered military morale patches for a tough, stylised tank game, each seen straight from the front. {grid}

The cells in reading order, left to right, top row first:
{chr(10).join(lines)}

Image 1 shows the style: take only its embroidery look from image 1 (satin-stitch thread with visible direction, a raised merrowed edge that follows the silhouette, a very slight raised thickness), not its subjects. Each patch is a die-cut shape that follows its own subject's silhouette, and each silhouette is clearly different from the others. The designs are serious, realistic and fierce, like real elite army unit patches: realistically drawn animals with natural anatomy, fur and feathers, never cartoon mascots, never wearing clothes, helmets or gear; vehicles and weapons as accurate, detailed silhouettes. Strong dark outlines and high contrast, readable at a small size. The outermost edge of every patch is the black or charcoal merrowed edge: the accent colour, blue, gold or any light colour never forms the outer rim; no white, cream, light blue or light grey rim around any patch. The palette is military: charcoal, black, gunmetal grey, dark khaki and bright bone white, plus the one bold accent thread named for each cell, used generously so every patch stands out on olive or sand camouflage. Avoid any green or olive thread. Soft even light from the front, no cast shadow, no background texture.

No text, no lettering, no numbers, no logos, no flags, no national symbols, no watermark, no interface."""
else:
    text = f"""A 21:9 wide sheet of {len(ids)} painted stencil insignia for armoured vehicles in a tough, stylised tank game. {grid}

Image 1 is a sheet of embroidered patches in the same layout. Each cell here shows the same subject in the same pose and silhouette as the patch in the same position in image 1. Take only the subject, its pose and its colours from image 1, not the embroidery, not the thread texture and not the stitched edge.

The style: an insignia spray-painted onto armour through a stencil. Flat solid colour shapes with crisp stencil edges, two to four colours: charcoal, bone white and the patch's own accent colour (gold or silver become flat yellow ochre or light grey). No gradients, no gloss, no outline border around the shape. The paint is lightly weathered with tiny chips and worn specks at the edges. Each insignia is a clean single silhouette on the flat green, with no shadow and no background texture. The outermost edge of every insignia is the dark charcoal outline: no white, cream or light rim and no sticker border around any shape. The drawing is realistic and serious, as in image 1. Avoid any green paint.

No text, no lettering, no numbers, no logos, no flags, no national symbols, no watermark, no interface, no border."""
open(os.path.join(HERE, 'prompts', f'{name}.txt'), 'w').write(text + '\n')
