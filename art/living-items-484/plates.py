"""The second and third plate need an outline of their own (at 70 px high on a phone they looked like the first): img/cut/iron-2b.png leans over
with a shell stuck in it, iron-3b.png has shells and a torn patch sticking out. Made of cut pieces; prints width/height for mock.html (AR)."""
import os
from PIL import Image
os.chdir(os.path.dirname(os.path.abspath(__file__))); C = 'img/cut/'
def bit(n, h, deg, flip=False):
    a = Image.open(f'{C}{n}.png'); a = a.resize((round(a.width * h / a.height), h), Image.LANCZOS)
    if flip: a = a.transpose(Image.FLIP_LEFT_RIGHT)
    return a.rotate(deg, Image.BICUBIC, expand=True)
def make(base, lean, behind, front, out):
    b = Image.open(f'{C}{base}.png').rotate(lean, Image.BICUBIC, expand=True); c = Image.new('RGBA', (b.width + 500, b.height + 400))
    put = lambda a, x, y: c.alpha_composite(a, (round(250 + x * b.width - a.width / 2), round(300 + y * b.height - a.height / 2)))
    for a, x, y in behind: put(a, x, y)
    c.alpha_composite(b, (250, 300))
    for a, x, y in front: put(a, x, y)
    c = c.crop(c.getbbox()); c.save(f'{C}{out}.png'); print(out, c.size)
make('iron-2', 11, [], [(bit('bit-shell', 190, 200), .87, .17)], 'iron-2b')
make('iron-3', -4, [(bit('bit-patch', 300, 18), .93, .1), (bit('bit-barrel', 330, 95), .12, .02), (bit('bit-shell', 230, 120), .0, .5)], [(bit('bit-shell', 200, 235), .93, .56)], 'iron-3b')
