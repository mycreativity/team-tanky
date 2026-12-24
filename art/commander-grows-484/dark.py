"""Repairs commander-dark.png by hand (img/cut/dark-repaired.png): the right man gets his eye patch back (from commander-colour) and his chest with one belt, so that the
round patch for the player's insignia is free (from the middle man, who is drawn on the same lines)."""
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFilter
d = Image.open('img/raw/commander-dark.png').convert('RGB'); c = Image.open('img/raw/commander-colour.png').convert('RGB').resize(d.size, Image.LANCZOS); A = np.asarray(d)
# where the middle man's belt and pouches lie on the right man
t = A[355:450, 670:800]; r = cv2.matchTemplate(A[335:475, 1100:1290], t, cv2.TM_CCOEFF_NORMED); _, v, _, (x, y) = cv2.minMaxLoc(r); dx, dy = 1100 + x - 670, 335 + y - 355; print('pouches', dx, dy, round(v, 3))
t = A[205:260, 740:775]; r = cv2.matchTemplate(A[190:280, 1180:1250], t, cv2.TM_CCOEFF_NORMED); _, v, _, (x, y) = cv2.minMaxLoc(r); print('belt', 1180 + x - 740, 190 + y - 205, round(v, 3))
sh = Image.new('RGB', d.size); sh.paste(d, (dx, dy))
P = lambda pts: [(1040 + a / 2, 190 + (b - 600) / 2) for a, b in pts]
m = Image.new('L', d.size); ImageDraw.Draw(m).polygon(P([(-14, 596), (78, 596), (92, 650), (150, 700), (210, 730), (265, 752), (300, 722), (318, 700), (395, 760), (408, 800), (408, 880), (418, 948), (180, 962), (170, 940), (-24, 985), (-24, 930), (60, 880), (60, 760), (-14, 660)]), fill=255)
o = Image.composite(sh, d, m.filter(ImageFilter.GaussianBlur(1.2)))
F = lambda pts: [(1080 + a / 3.3333, 60 + b / 3.3333) for a, b in pts]
e = Image.new('L', (d.width * 4, d.height * 4)); D = ImageDraw.Draw(e)
for pts in ([(76, 229), (170, 252), (170, 268), (76, 238)], [(166, 246), (196, 239), (250, 238), (272, 248), (274, 270), (262, 296), (238, 314), (212, 316), (190, 306), (172, 280)], [(268, 246), (334, 206), (344, 206), (272, 256)]): D.polygon([(a * 4, b * 4) for a, b in F(pts)], fill=255)
o.paste(c, (0, 0), e.resize(d.size, Image.LANCZOS)); o.save('img/cut/dark-repaired.png')
S = Image.new('RGB', (1500, 900)); S.paste(o.crop((1080, 60, 1230, 230)).resize((700, 793)), (0, 0)); S.paste(o.crop((980, 180, 1300, 460)).resize((800, 700)), (700, 0)); S.save('shots/dark-check.png')
