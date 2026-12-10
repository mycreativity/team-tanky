# sheet.py fall.json out.png: the fall.js crops as a sheet, one row per moment, one column per tree.
import base64, io, json, sys
from PIL import Image, ImageDraw
d = json.load(open(sys.argv[1]))
rows = [[Image.open(io.BytesIO(base64.b64decode(s.split(',')[1]))).convert('RGB') for s in f['shots']] for f in d['frames']]
S = rows[0][0].width; L = 190
out = Image.new('RGB', (L + len(rows[0]) * (S + 4), len(rows) * (S + 4) + 20), (255, 255, 255))
dr = ImageDraw.Draw(out)
dr.text((4, 4), f"impostor switch {d['impostorDistance']:.0f} m; trees at {d['dist']} m (ids {d['ids']})", fill=(0, 0, 0))
for r, (f, imgs) in enumerate(zip(d['frames'], rows)):
    y = 20 + r * (S + 4)
    dr.text((4, y + S // 2), f['label'], fill=(0, 0, 0))
    for c, im in enumerate(imgs): out.paste(im, (L + c * (S + 4), y))
out.save(sys.argv[2])
