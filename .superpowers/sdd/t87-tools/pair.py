# pair.py before.png after.png out.png [x0 y0 x1 y1] [scale]: before (left) and after (right) side by side, optionally a crop, labelled.
import sys
from PIL import Image, ImageDraw
b, a = Image.open(sys.argv[1]).convert('RGB'), Image.open(sys.argv[2]).convert('RGB')
if len(sys.argv) >= 8:
    box = tuple(int(v) for v in sys.argv[4:8]); b, a = b.crop(box), a.crop(box)
s = float(sys.argv[8]) if len(sys.argv) >= 9 else 1
if s != 1:
    b = b.resize((int(b.width * s), int(b.height * s)), Image.LANCZOS if s < 1 else Image.NEAREST)
    a = a.resize((int(a.width * s), int(a.height * s)), Image.LANCZOS if s < 1 else Image.NEAREST)
out = Image.new('RGB', (b.width * 2 + 8, b.height), (255, 255, 255))
out.paste(b, (0, 0)); out.paste(a, (b.width + 8, 0))
d = ImageDraw.Draw(out)
for x, t in ((6, 'before (models)'), (b.width + 14, 'after (impostors)')):
    d.rectangle((x - 3, 3, x + 8 * len(t), 18), fill=(0, 0, 0)); d.text((x, 5), t, fill=(255, 255, 255))
out.save(sys.argv[3])
