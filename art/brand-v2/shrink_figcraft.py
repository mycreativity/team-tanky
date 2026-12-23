#!/usr/bin/env python3
# Makes the design file smaller (#442): the PNGs in it become JPEG (opaque) or WebP (transparent), as many pixels as before, where that is smaller.
#
#   python3 art/brand-v2/shrink_figcraft.py [file.figcraft]        the real file when none is given
#
# Run it after a change that puts PNGs in the file, and after taking main's file in a merge. A second run changes nothing. FigCraft itself is not
# needed: a .figcraft is a zip, a picture in it is images/<sha256 of its bytes>, and the layers name it by that hash.
import hashlib, io, os, re, sys, zipfile
from concurrent.futures import ProcessPoolExecutor

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SMALLER = 0.9  # a picture is replaced when the new one is at most this share of it


def smaller(data):
    """The picture `data` as JPEG or WebP, or None: it is no PNG, moves, or would not be clearly smaller."""
    if not data.startswith(b'\x89PNG'): return None
    im = Image.open(io.BytesIO(data))
    if getattr(im, 'n_frames', 1) > 1 or im.mode.startswith('I'): return None
    clear = im.has_transparency_data and im.convert('RGBA').getchannel('A').getextrema()[0] < 255
    out, icc = io.BytesIO(), im.info.get('icc_profile')
    if clear: im.convert('RGBA').save(out, 'WEBP', quality=92, alpha_quality=100, method=6, icc_profile=icc)
    else: im.convert('RGB').save(out, 'JPEG', quality=90, subsampling=0, optimize=True, icc_profile=icc)
    return out.getvalue() if len(out.getvalue()) <= SMALLER * len(data) else None


def main(path):
    with zipfile.ZipFile(path) as z: parts = [(i, z.read(i)) for i in z.infolist()]
    pictures = [n for n, (i, _) in enumerate(parts) if i.filename.startswith('images/')]
    for n in pictures: assert parts[n][0].filename == 'images/' + hashlib.sha256(parts[n][1]).hexdigest(), parts[n][0].filename
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) // 2)) as pool: made = list(pool.map(smaller, [parts[n][1] for n in pictures], chunksize=4))
    renamed, taken = {}, {parts[n][0].filename for n in pictures}
    for n, data in zip(pictures, made):
        if data is None: continue
        name = hashlib.sha256(data).hexdigest()
        if 'images/' + name in taken: continue  # two pictures would become one
        taken.add('images/' + name)
        renamed[parts[n][0].filename[7:]] = name
        parts[n][0].filename, parts[n] = 'images/' + name, (parts[n][0], data)
    if not renamed: return print('nothing to make smaller')
    before = os.path.getsize(path)
    word = re.compile(rb'[0-9a-f]{64}')
    names = {old.encode(): new.encode() for old, new in renamed.items()}
    tmp = path + '.tmp'
    with zipfile.ZipFile(tmp, 'w') as z:
        for info, data in parts:
            if info.filename.endswith('.json'): data = word.sub(lambda m: names.get(m.group(), m.group()), data)
            entry = zipfile.ZipInfo(info.filename, info.date_time)
            entry.compress_type, entry.external_attr = info.compress_type, info.external_attr
            z.writestr(entry, data, compresslevel=9)
    os.replace(tmp, path)
    print(f'{len(renamed)} of {len(pictures)} pictures smaller: {before / 1e6:.1f} MB is now {os.path.getsize(path) / 1e6:.1f} MB')


if __name__ == '__main__':
    main(os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(HERE, 'figcraft', 'team-tanky-brand-v2.figcraft'))
