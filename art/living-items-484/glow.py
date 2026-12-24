"""img/web/: every sprite as WebP (400 px high at most; `*-glow`: only what burns or shines, for a layer whose opacity moves), and the game's
own explosion (assets/effects/explosion.png, film 'fuel') in colour as img/web/boom.webp, 6 x 3 cells of 160 px. Prints the bytes. Needs Pillow and numpy."""
import glob, os, json, numpy as np
from PIL import Image, ImageFilter
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs('img/web', exist_ok=True)
total = {}
for f in sorted(glob.glob('img/cut/*.png')):
    n = os.path.basename(f)[:-4]; im = Image.open(f)
    late = n[-1] in '67' or 'late' in n or 'roar' in n
    im.thumbnail((620, 400 if late else 300), Image.LANCZOS)
    im.save(f'img/web/{n}.webp', quality=74, method=4); size = os.path.getsize(f'img/web/{n}.webp')
    if n.split('-')[0] in ('beast', 'iron', 'dragon'):
        a = np.array(im).astype(np.float32) / 255; r, g, b, al = [a[..., i] for i in range(4)]
        k = {'beast': (r > .75) & (r - b > .4), 'iron': ((b > .8) & (b - r > .2)) | ((r > .85) & (g > .65) & (r - b > .35)), 'dragon': (r > .93) & (g > .85)}[n.split('-')[0]]
        m = np.where(k & (al > .5), 1., 0); out = np.dstack([r, g, b, m])
        im2 = Image.fromarray((out * 255).astype(np.uint8), 'RGBA').resize((im.width // 2, im.height // 2), Image.BILINEAR)
        pre = np.array(im2).astype(np.float32); pre[..., :3] *= pre[..., 3:] / 255
        bl = np.stack([np.array(Image.fromarray(np.pad(pre[..., i], 0).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))) for i in range(4)], -1).astype(np.float32)
        c = bl[..., :3] / np.maximum(bl[..., 3:], 1) * 255; c = np.clip(c, 0, 255)
        Image.fromarray(np.dstack([c, np.clip(bl[..., 3] * 1.6, 0, 255)]).astype(np.uint8), 'RGBA').save(f'img/web/{n}-glow.webp', quality=60, method=4)
        size += os.path.getsize(f'img/web/{n}-glow.webp')
    total[n] = round(size / 1024, 1)
A = '../../assets/effects/'; film = json.load(open(A + 'explosion.json'))['films']['fuel']; c = film['cell']
px = np.array(Image.open(A + 'explosion.png').convert('RGBA').crop((film['x'], film['y'], film['x'] + 6 * c, film['y'] + 3 * c))).astype(np.float32) / 255
light, fire, al = np.maximum(px[..., 0], px[..., 2] * .8), px[..., 1] ** 2, px[..., 3]
smoke = light[..., None] * np.array([.42, .36, .32]) + .05
hot = np.stack([np.clip(fire * 3.2, 0, 1), np.clip(fire * 1.7 - .05, 0, 1), np.clip(fire * .9 - .22, 0, 1)], -1)
out = np.dstack([np.clip(smoke * al[..., None] + hot, 0, 1), np.clip(np.maximum(al, hot.max(-1)), 0, 1)]); out[..., :3] /= np.maximum(out[..., 3:], .02)
Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8), 'RGBA').resize((576, 288), Image.LANCZOS).save('img/web/boom.webp', quality=80, method=4); total['boom'] = round(os.path.getsize('img/web/boom.webp') / 1024, 1)
print(total)
