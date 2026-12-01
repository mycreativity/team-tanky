#!/usr/bin/env python3
"""Prepare the ground textures and the decal atlas (developer tool, Task 10).

Ground textures
  The owner's Gemini textures (art/textures/source/) are not seamless. Each one is
  made tileable by quilting it onto itself: the last 252 columns overlap the first
  252, a minimum-error cut through that overlap (dynamic programming on the
  difference of the brushwork) decides where the end hands over to the start, and
  the two are merged with a multi-band (Laplacian stack) blend, so brushwork stays
  crisp while tone differences fade over a wider band. Then the same in y, with a
  cut that closes on itself so the x wrap is kept. Every source pixel is used once
  (nothing repeats inside a tile); the 1796 px tile is upscaled to 2048 with a
  periodic Lanczos filter. Where a cut must cross long strokes (vertical strokes in
  path and wet sand, horizontal ripples in sand) it uses a soft, contrast-keeping
  cross-fade instead of a sharp switch. Height maps get exactly the same cuts and
  blends as their albedo (the cut cost uses both).

  grass_dry is one period (512 px) of the owner's 2 x 2 dry grass image
  (art/textures/source/grass_dry.png), started where the wrap is smoothest; its
  repeated bare patch is healed with mirrored grass from the same tile, it is
  quilted with its true continuation from the neighbouring quadrants and upscaled
  4x with a periodic Lanczos filter. Its height map, which has no source, is
  derived from the healed tile's luminance.

Decal atlas
  Decals are cut from art/decals/source/ above the blurred bands, alpha keyed from
  magenta (foam: from brightness over the blue background) with colour unmixing and
  despill (edge colours lean on the nearby paint, magenta-tinted strokes take the
  nearby paint's hue); the owner's mask is used (min with the keyed alpha) where
  its IoU with the keyed mask is at least 0.9. Strips are cropped to their
  full-coverage length and made seamless end to end with the same min-cut blend. Colours under
  transparent pixels are filled from the nearest opaque colour so filtering never
  pulls magenta in. Output: assets/decals/atlas.png (4096 x 4096 RGBA) and
  assets/decals/atlas.json, kind -> {x, y, w, h, strip}.

Usage
  python3 tools/textures/prepare.py [--only textures|decals] [--preview DIR]

The script ends with a seam test: the mean wrap difference across each edge must
be no larger than 1.2 x the mean difference between neighbouring pixels in the
same direction, on the 8-bit pixels handed to the encoder, and on the decoded JPEG
measured against the file's own internal 8 px block-boundary pairs (the wrap edge
of a 2048 JPEG always lies on a block boundary). Strips are tested end to end. It
prints a table and exits non-zero on a failure. No randomness: running it twice
gives byte-identical files. Needs numpy, Pillow and OpenCV (cv2).
"""

import argparse
import json
import os
import sys

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TEX_SRC = os.path.join(ROOT, 'art', 'textures', 'source')
DEC_SRC = os.path.join(ROOT, 'art', 'decals', 'source')
TEX_OUT = os.path.join(ROOT, 'assets', 'textures')
DEC_OUT = os.path.join(ROOT, 'assets', 'decals')

SIZE = 2048
JPEG_QUALITY = 90
SEAM_LIMIT = 1.2

# channel -> (albedo, height, variant) source names in art/textures/source/
CHANNELS = [
    ('grass', 'grass', 'grass_height', 'grass_2'),
    ('grass_dry', None, None, None),          # special: cut from grass_dry.png
    ('earth', 'earth', 'earth_height', 'earth_2'),
    ('path', 'path', 'path_height', 'path_2'),
    ('mud', 'mud', 'mud_height', 'mud_2'),
    ('sand', 'sand', 'sand_height', 'sand_2'),
    ('sand_wet', 'sand_wet', 'sand_wet_height', 'sand_wet_2'),
    ('rock', 'rock', 'rock_height', 'rock_warm'),
]


# ----------------------------------------------------------------------------
# Image helpers
# ----------------------------------------------------------------------------

def load_rgb(path):
    return np.asarray(Image.open(path).convert('RGB'), dtype=np.float32)


def load_grey(path):
    return np.asarray(Image.open(path).convert('L'), dtype=np.float32)


def to_u8(a):
    return np.clip(np.rint(a), 0, 255).astype(np.uint8)


def save_jpeg(a, path):
    im = Image.fromarray(to_u8(a))
    im.save(path, 'JPEG', quality=JPEG_QUALITY, subsampling=0, optimize=True)


def gauss_fft_blur(a, sigma, axes=(0, 1)):
    """Periodic Gaussian blur (the FFT wraps), for 2D or HxWxC arrays."""
    if sigma <= 0:
        return a.copy()
    h, w = a.shape[0], a.shape[1]
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    tf = np.exp(-2.0 * (np.pi ** 2) * (sigma ** 2) * (fx * fx + fy * fy)).astype(np.float32)
    if a.ndim == 3:
        tf = tf[:, :, None]
    f = np.fft.rfft2(a, axes=(0, 1))
    return np.fft.irfft2(f * tf, s=(h, w), axes=(0, 1)).astype(np.float32)


def resize_periodic(a, size):
    """Lanczos resize that keeps the wrap: pad periodically, resize, crop."""
    n = a.shape[0]
    pad = 16
    scale = size / n
    p = np.pad(a, ((pad, pad), (pad, pad), (0, 0)) if a.ndim == 3 else ((pad, pad), (pad, pad)), mode='wrap')
    big = int(round((n + 2 * pad) * scale))
    chans = [p] if a.ndim == 2 else [p[:, :, c] for c in range(a.shape[2])]
    out = []
    for ch in chans:
        im = Image.fromarray(ch.astype(np.float32), mode='F').resize((big, big), Image.LANCZOS)
        out.append(np.asarray(im, dtype=np.float32))
    r = out[0] if a.ndim == 2 else np.stack(out, axis=2)
    o = int(round(pad * scale))
    return r[o:o + size, o:o + size]


# ----------------------------------------------------------------------------
# Min-cut paths and multi-band blending
# ----------------------------------------------------------------------------

def dp_path(cost, cyclic=False, stride=4):
    """Minimum-cost top-to-bottom path through cost (H x W), one column per row,
    moving at most one column per row. With cyclic=True the path's last column is
    within one of its first, so the path closes when the image wraps in y."""
    h, w = cost.shape
    if not cyclic:
        c = cost[0].astype(np.float64).copy()
        back = np.zeros((h, w), dtype=np.int8)
        for y in range(1, h):
            left = np.concatenate(([np.inf], c[:-1]))
            right = np.concatenate((c[1:], [np.inf]))
            st = np.stack((left, c, right))
            k = np.argmin(st, axis=0)
            back[y] = (k - 1).astype(np.int8)
            c = st[k, np.arange(w)] + cost[y]
        x = int(np.argmin(c))
        path = np.zeros(h, dtype=np.int64)
        for y in range(h - 1, -1, -1):
            path[y] = x
            x += int(back[y, x])
        return path
    starts = np.arange(1, w - 1, stride)
    n = len(starts)
    c = np.full((n, w), np.inf)
    c[np.arange(n), starts] = cost[0, starts]
    back = np.zeros((h, n, w), dtype=np.int8)
    inf_col = np.full((n, 1), np.inf)
    for y in range(1, h):
        left = np.concatenate((inf_col, c[:, :-1]), axis=1)
        right = np.concatenate((c[:, 1:], inf_col), axis=1)
        st = np.stack((left, c, right))
        k = np.argmin(st, axis=0)
        back[y] = (k - 1).astype(np.int8)
        c = np.take_along_axis(st, k[None], axis=0)[0] + cost[y][None, :]
    best = None
    for i, s in enumerate(starts):
        for e in (s - 1, s, s + 1):
            v = c[i, e]
            if best is None or v < best[0]:
                best = (v, i, e)
    _, i, x = best
    path = np.zeros(h, dtype=np.int64)
    for y in range(h - 1, -1, -1):
        path[y] = x
        x += int(back[y, i, x])
    return path


def blur_strip(a, sigma, wrap0):
    """Gaussian blur of a strip: axis 0 wraps (wrap0) or reflects, axis 1 reflects."""
    if sigma <= 0:
        return a.copy()
    import cv2
    p = int(np.ceil(3 * sigma)) + 1
    pad0 = 'wrap' if wrap0 else 'reflect'
    widths = ((p, p), (0, 0)) + (((0, 0),) if a.ndim == 3 else ())
    q = np.pad(a, widths, mode=pad0)
    widths = ((0, 0), (p, p)) + (((0, 0),) if a.ndim == 3 else ())
    q = np.pad(q, widths, mode='reflect')
    r = cv2.GaussianBlur(q.astype(np.float32), (0, 0), sigmaX=sigma, sigmaY=sigma,
                         borderType=cv2.BORDER_REFLECT)
    r = r.reshape(q.shape)
    return r[p:-p, p:-p]


def strip_blend(a, b, m, wrap0, smax, soft=0.0):
    """Laplacian-stack blend of strip a (where m = 1) and strip b (where m = 0):
    fine detail switches within a few pixels of the cut, tone over up to ~2 smax.
    With soft > 0 no band switches faster than a Gaussian of that sigma, and the
    detail bands are rescaled by 1 / sqrt(m^2 + (1 - m)^2) so the cross-fade keeps
    its contrast (strokes overlap instead of turning into a blurry stripe). Used
    where a cut has to cross long brush strokes: the strokes then fade out along
    their length like a painted stroke end, instead of ending on one line."""
    sigmas = [1.5]
    s = 2.0
    while s <= smax:
        sigmas.append(s)
        s *= 2
    # b + sum_k mk * band_k(d) is the plain multi-band blend; the contrast-keeping
    # form needs the bands of a and b separately: out = sum_k (mk ak + (1-mk) bk) / n_k.
    ga_prev, gb_prev = a, b
    out = np.zeros_like(a)
    for k, sg in enumerate(sigmas):
        mk = blur_strip(m, max(sg, soft), wrap0)[:, :, None]
        if k + 1 == len(sigmas):
            out += mk * ga_prev + (1 - mk) * gb_prev
        else:
            ga = blur_strip(a, sigmas[k + 1], wrap0)
            gb = blur_strip(b, sigmas[k + 1], wrap0)
            norm = 1.0 / np.sqrt(mk * mk + (1 - mk) * (1 - mk)) if soft > 0 else 1.0
            out += (mk * (ga_prev - ga) + (1 - mk) * (gb_prev - gb)) * norm
            ga_prev, gb_prev = ga, gb
    return out


def quilt_pass_x(src, period, ov, weights, cyclic, soft=0.0):
    """Make src (H x W x C, W >= period + ov) tileable in x with the given period.
    Columns [0, ov) and [period, period + ov) show different content that should be
    the same pixels once the image wraps; a minimum-error vertical cut through that
    overlap decides where the end of the image (left of the cut) hands over to the
    start (right of the cut), and the two are merged with a multi-band blend. Every
    other column is used once, so nothing repeats inside the tile. With cyclic=True
    the cut closes on itself (needed when axis 0 already wraps)."""
    a = src[:, :ov]
    b = src[:, period:period + ov]
    # The multi-band blend evens out tone, so the cut mainly looks for places where
    # the brushwork itself matches: high-pass difference plus some low-pass difference.
    la, lb = blur_strip(a, 8.0, cyclic), blur_strip(b, 8.0, cyclic)
    ha, hb = blur_strip(a, 1.0, cyclic) - la, blur_strip(b, 1.0, cyclic) - lb
    d = (np.abs(ha - hb) + CUT_LOW_WEIGHT * np.abs(la - lb)) / 255.0
    cost = (d * np.asarray(weights, dtype=np.float32)[None, None, :]).sum(axis=2) + 0.002
    # a soft cut stays further from the overlap ends so its wide fade fits inside
    lo, hi = (ov // 3, ov - ov // 3) if soft > 0 else (ov // 4, ov - ov // 4)
    path = dp_path(cost[:, lo:hi], cyclic=cyclic) + lo
    m = (np.arange(ov)[None, :] >= path[:, None]).astype(np.float32)
    strip = strip_blend(a, b, m, cyclic, smax=ov / 16, soft=soft)
    return np.concatenate([strip, src[:, ov:period]], axis=1), path


def make_tileable(src, period, ov, weights, soft=(0.0, 0.0)):
    """Tileable in both axes: an X pass, then a Y pass on the transposed result with
    a cut that closes on itself so the X wrap is kept. Returns the tile (period x
    period) and the cut positions (column of the X cut per row, row of the Y cut per
    column) for previews."""
    x1, px = quilt_pass_x(src, period, ov, weights, cyclic=False, soft=soft[0])
    t = np.ascontiguousarray(np.transpose(x1, (1, 0, 2)))
    y1, py = quilt_pass_x(t, period, ov, weights, cyclic=True, soft=soft[1])
    return np.ascontiguousarray(np.transpose(y1, (1, 0, 2))), (px[:period], py)


CUT_LOW_WEIGHT = 0.35
SOFT_SIGMA = 20.0
# Cuts that cross long strokes get the soft, contrast-keeping cross-fade:
# (X cut, Y cut). Vertical strokes (path, wet sand) are crossed by the Y cut,
# horizontal ripples (sand) by the X cut.
SOFT_CUTS = {
    'path': (0.0, SOFT_SIGMA), 'path_2': (0.0, SOFT_SIGMA),
    'sand_wet': (0.0, SOFT_SIGMA), 'sand_wet_2': (0.0, SOFT_SIGMA),
    'sand': (SOFT_SIGMA, 0.0), 'sand_2': (SOFT_SIGMA, 0.0),
}
OVERLAP = 252   # source overlap for the 2048 textures (period 1796, not on the 8 px JPEG grid)


def tileable_2048(img, weights, soft=(0.0, 0.0)):
    """2048 source -> seamless 2048 tile: quilt to a 1796 period, then a periodic
    Lanczos upscale back to 2048 (factor 1.14)."""
    n = img.shape[0]
    period = n - OVERLAP
    tile, (px, py) = make_tileable(img, period, OVERLAP, weights, soft)
    k = SIZE / period
    return resize_periodic(tile, SIZE), (int(px[period // 2] * k), int(py[period // 2] * k))


# ----------------------------------------------------------------------------
# Seam test
# ----------------------------------------------------------------------------

def seam_ratios(a):
    """(x ratio, y ratio): mean wrap difference across the left/right (top/bottom)
    edge over the mean difference between horizontal (vertical) neighbours."""
    a = a.astype(np.float32)
    if a.ndim == 2:
        a = a[:, :, None]
    inner_x = np.abs(a[:, 1:] - a[:, :-1]).mean()
    inner_y = np.abs(a[1:] - a[:-1]).mean()
    wrap_x = np.abs(a[:, 0] - a[:, -1]).mean()
    wrap_y = np.abs(a[0] - a[-1]).mean()
    return wrap_x / max(inner_x, 1e-6), wrap_y / max(inner_y, 1e-6)


def seam_ratio_x(a):
    a = a.astype(np.float32)
    inner = np.abs(a[:, 1:] - a[:, :-1]).mean()
    return np.abs(a[:, 0] - a[:, -1]).mean() / max(inner, 1e-6)


# ----------------------------------------------------------------------------
# Ground textures
# ----------------------------------------------------------------------------

def tile3(a, tile=512):
    im = Image.fromarray(to_u8(a)).resize((tile, tile), Image.LANCZOS)
    a8 = np.asarray(im)
    return np.tile(a8, (3, 3, 1) if a8.ndim == 3 else (3, 3))


GRASS_DRY_OVERLAP = 64


def grass_dry_tile():
    """One period of the owner's 2 x 2 dry grass image (period measured, 512 in both
    axes), top-left quadrant, bare patch healed. The quadrants differ by a few levels
    of noise, so the tile is quilted with the true continuation from the neighbouring
    quadrants as overlap: no resampling, no duplicated content."""
    src = load_rgb(os.path.join(TEX_SRC, 'grass_dry.png'))
    h, w = src.shape[:2]
    g = src.mean(axis=2)
    py, px = find_period(g, h // 2), find_period(g.T, w // 2)
    assert px == py, 'grass_dry: expected a square period'
    p, ov = px, GRASS_DRY_OVERLAP
    quads = [src[:p, :p], src[:p, p:2 * p], src[p:2 * p, :p], src[p:2 * p, p:2 * p]]
    diffs = [float(np.abs(quads[0] - q).mean()) for q in quads[1:]]
    print(f'grass_dry: period {px} x {py}, quadrant differences {", ".join(f"{d:.2f}" for d in diffs)}')
    before = seam_ratios(quads[0])
    # Start the tile where the wrap pair (start + p - 1, start + p) is most continuous.
    ox = int(np.argmin([np.abs(src[:, o + p - 1] - src[:, o + p]).mean() for o in range(ov)]))
    oy = int(np.argmin([np.abs(src[o + p - 1] - src[o + p]).mean() for o in range(ov)]))
    print(f'grass_dry: tile starts at x {ox}, y {oy}')
    work = src[oy:oy + p + ov, ox:ox + p + ov].copy()
    healed, mask = heal_bare_patch(work[:p, :p].copy())
    assert mask[:ov].max() < 0.01 and mask[:, :ov].max() < 0.01, 'bare patch reaches the overlap'
    work[:p, :p] = healed
    tile, (cx, cy) = make_tileable(work, p, ov, [1, 1, 1])
    return tile, before, (int(cx[p // 2]), int(cy[p // 2]))


def find_period(g, guess, search=12):
    best = None
    for p in range(guess - search, guess + search + 1):
        d = float(np.abs(g[:g.shape[0] - p] - g[p:]).mean())
        if best is None or d < best[0]:
            best = (d, p)
    return best[1]


def bare_mask(tile):
    """Soft mask of the brown bare patch in the dry grass tile (1 = bare)."""
    r, g, b = tile[:, :, 0], tile[:, :, 1], tile[:, :, 2]
    # straw is yellow, the bare patch is brown: (g - b) / (r - b) is lower on it
    hue = gauss_fft_blur(((g - b) / (r - b + 1e-3)).astype(np.float32), 8.0)
    m = (hue < 0.655).astype(np.float32)
    # keep the big component only (the patch), then close and dilate
    import cv2
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
    if n > 1:
        big = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        m = (lab == big).astype(np.float32)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, k)
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
    return m


HEAL_SHIFT = (256, 256)   # where the healing grass comes from (dy, dx)


def heal_bare_patch(tile):
    """Replace the bare patch with grass from elsewhere in the same tile (rolled and
    mirrored so it does not read as a copy), merged with the multi-band blend."""
    m = bare_mask(tile)
    donor = np.roll(tile[:, ::-1], HEAL_SHIFT, axis=(0, 1))
    md = np.roll(m[:, ::-1], HEAL_SHIFT, axis=(0, 1))
    overlap = float((m * md).sum() / max(m.sum(), 1))
    print(f'grass_dry: bare patch {m.mean() * 100:.1f}% of the tile, donor overlap {overlap * 100:.1f}%')
    healed = strip_blend(donor, tile, m, True, smax=32)
    return healed, m


def derive_height(albedo):
    """Height for grass_dry (no source): luminance, high-passed with a periodic blur,
    stretched to the typical range of the owner's height maps."""
    lum = albedo @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    hp = lum - gauss_fft_blur(lum, 48.0)
    lo, hi = np.percentile(hp, [1, 99])
    h = (hp - lo) / max(hi - lo, 1e-6)
    return np.clip(40 + h * 175, 0, 255)


def prepare_textures(preview):
    os.makedirs(TEX_OUT, exist_ok=True)
    rows = []
    for ch, alb, hgt, var in CHANNELS:
        if ch == 'grass_dry':
            tile, before, (cx, cy) = grass_dry_tile()
            k = SIZE // tile.shape[0]
            albedo = resize_periodic(tile, SIZE)
            height = derive_height(albedo)
            outputs = [(f'{ch}.jpg', albedo, before, (cx * k, cy * k)),
                       (f'{ch}_height.jpg', height, None, (cx * k, cy * k))]
        else:
            a = load_rgb(os.path.join(TEX_SRC, alb + '.jpeg'))
            h = load_grey(os.path.join(TEX_SRC, hgt + '.jpeg'))
            stack = np.concatenate([a, h[:, :, None]], axis=2)
            res, cuts = tileable_2048(stack, [1, 1, 1, 1.5], SOFT_CUTS.get(alb, (0.0, 0.0)))
            outputs = [(f'{ch}.jpg', res[:, :, :3], seam_ratios(a), cuts),
                       (f'{ch}_height.jpg', res[:, :, 3], seam_ratios(h), cuts)]
            if var:
                v = load_rgb(os.path.join(TEX_SRC, var + '.jpeg'))
                vres, vcuts = tileable_2048(v, [1, 1, 1], SOFT_CUTS.get(var, (0.0, 0.0)))
                outputs.append((f'{ch}_2.jpg', vres, seam_ratios(v), vcuts))
        for name, img, before, masks in outputs:
            path = os.path.join(TEX_OUT, name)
            save_jpeg(img, path)
            rows.append((name, before, seam_ratios(to_u8(img))))
            print(f'  wrote assets/textures/{name}')
            if preview:
                dec = np.asarray(Image.open(path))
                Image.fromarray(tile3(dec)).save(os.path.join(preview, name.replace('.jpg', '_3x3.jpg')), quality=88)
                if masks is not None:
                    save_cut_crops(dec, masks, os.path.join(preview, name.replace('.jpg', '')))
    return rows


def save_cut_crops(img, cuts, base):
    """1:1 crops (512 px) centred on the X cut, on the Y cut and on the corner where
    four tiles meet, for checking that brushwork stays crisp across them."""
    cx, cy = cuts
    n = img.shape[0]
    s = 512
    c1 = np.roll(img, (s // 2 - n // 2, s // 2 - cx), axis=(0, 1))[:s, :s]
    c2 = np.roll(img, (s // 2 - cy, s // 2 - n // 2), axis=(0, 1))[:s, :s]
    c3 = np.roll(img, (s // 2, s // 2), axis=(0, 1))[:s, :s]
    Image.fromarray(np.concatenate([c1, c2, c3], axis=1).astype(np.uint8)).save(base + '_cuts.png')


# ----------------------------------------------------------------------------
# Decal atlas
# ----------------------------------------------------------------------------

ATLAS_SIZE = 4096
GUTTER = 16
IOU_MIN = 0.9
STRIP_COVERAGE = 0.75   # strip length: columns with at least this share of the typical coverage

# sheet -> (kind prefix, strip, rows below band_y are a blurred band and dropped,
#           names for strips in reading order or None)
DECAL_SHEETS = [
    ('puddles', 'puddle', False, None, None),
    ('bare_patches', 'bare', False, None, None),
    ('eroded_bank', 'bank', False, None, None),
    ('mud_moss', 'moss', False, 1300, None),
    ('pebbles', 'pebbles', False, 1500, None),
    ('path_edge', 'path_edge', True, 1300, None),
    ('earth_edge', 'earth_edge', True, 1305, None),
    ('foam', 'foam', True, 1250, None),
    ('track_tread', 'tread', True, 1765, ['tread_dry', 'tread_wet']),
]


def masked_blur(img, w, sigma):
    """Normalised convolution: blur of img over the pixels where w > 0."""
    import cv2
    num = cv2.GaussianBlur((img * w[:, :, None]).astype(np.float32), (0, 0), sigma)
    den = cv2.GaussianBlur(w.astype(np.float32), (0, 0), sigma)
    return num, den


def key_magenta(p):
    """Alpha and unmixed colour for a sheet on magenta. The background is estimated
    locally (it darkens and greys towards the blurred bands and under a few smears),
    alpha = 1 - magenta-ness relative to the local background, colour is unmixed
    from that background and any remaining magenta cast is removed (despill)."""
    m = np.minimum(p[:, :, 0], p[:, :, 2]) - p[:, :, 1]
    k_glob = np.median(p[m > 200], axis=0)
    mk_glob = min(k_glob[0], k_glob[2]) - k_glob[1]
    bg = (m > 0.45 * mk_glob).astype(np.float32)
    num, den = masked_blur(p, bg, 24.0)
    t = np.clip(den / 0.05, 0, 1)[:, :, None]
    k = (num / np.maximum(den, 1e-6)[:, :, None]) * t + k_glob[None, None, :] * (1 - t)
    mk = np.maximum(np.minimum(k[:, :, 0], k[:, :, 2]) - k[:, :, 1], 60.0)
    a = np.clip((mk - m) / mk, 0, 1)
    a = np.clip((a - 0.08) / 0.84, 0, 1)          # clean faint haze, keep solid paint at 1
    a, f = refine_alpha(p, a, k)
    rgb = unmix(p, a, k)
    s = np.minimum(rgb[:, :, 0], rgb[:, :, 2]) - rgb[:, :, 1]
    s = np.maximum(s, 0)
    rgb[:, :, 0] -= s
    rgb[:, :, 2] -= s
    # semi-transparent edge pixels lean on the nearby paint colour: unmixing a thin
    # edge is noisy and is where any pink would survive
    w = np.where(a < 0.97, a * a, 1.0)[:, :, None]
    rgb = f * (1 - w) + rgb * w
    return a, np.clip(remove_pink(rgb, a), 0, 255)


def remove_pink(rgb, a):
    """The generator let the magenta seep into the paint near the edges: dark
    red-violet and salmon strokes (red above green, blue above 0.8 green) that read
    as a pink fringe over the ground. None of the decals has such a hue on purpose
    (earth and dirt have blue well below green, water has red below green, stones
    are neutral), so those pixels get the
    hue of the nearby untinted paint at their own brightness."""
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    wp = np.clip((b - 0.8 * g + 2) / 10.0, 0, 1) * np.clip((r - g - 8) / 8.0, 0, 1)
    clean = ((a > 0.5) & (wp == 0)).astype(np.float32)
    num, den = masked_blur(rgb, clean, 16.0)
    num2, den2 = masked_blur(rgb, clean, 64.0)
    f = np.where((den > 0.05)[:, :, None], num / np.maximum(den, 1e-6)[:, :, None],
                 num2 / np.maximum(den2, 1e-6)[:, :, None])
    lum_w = np.array([0.299, 0.587, 0.114], dtype=np.float32)
    repl = f * ((rgb @ lum_w) / np.maximum(f @ lum_w, 1.0))[:, :, None]
    t = wp[:, :, None]
    return rgb * (1 - t) + repl * t


def refine_alpha(p, a, k):
    """Edge pixels are a mix of the nearby paint colour F and the background K:
    alpha = (P - K).(F - K) / |F - K|^2, with F estimated from the solid paint close
    by. The magenta-ness estimate alone takes the paint as neutral and leaves a pink
    rim around brown or green paint."""
    solid = (a > 0.97).astype(np.float32)
    num, den = masked_blur(p, solid, 8.0)
    num2, den2 = masked_blur(p, solid, 32.0)
    f = np.where((den > 0.02)[:, :, None], num / np.maximum(den, 1e-6)[:, :, None],
                 num2 / np.maximum(den2, 1e-6)[:, :, None])
    d = f - k
    a2 = ((p - k) * d).sum(axis=2) / np.maximum((d * d).sum(axis=2), 1.0)
    a2 = np.clip(a2, 0, 1)
    edge = (a > 0) & (a <= 0.97) & (den2 > 1e-3)
    return np.where(edge, a2, a).astype(np.float32), np.clip(f, 0, 255)


def key_foam(p):
    """Foam on blue water: alpha from brightness over a locally estimated background."""
    lum = p.mean(axis=2)
    bg = (lum < np.percentile(lum, 60) + 12).astype(np.float32)
    num, den = masked_blur(p, bg, 32.0)
    k = num / np.maximum(den, 1e-6)[:, :, None]
    lk = k.mean(axis=2)
    white = np.percentile(lum[lum > lk + 60], 95) if np.any(lum > lk + 60) else 245.0
    a = np.clip((lum - lk - 6) / np.maximum(white - lk - 6, 1), 0, 1)
    rgb = unmix(p, a, k)
    return a, np.clip(rgb, 0, 255)


def unmix(p, a, k):
    aa = np.maximum(a, 0.05)[:, :, None]
    rgb = (p - (1 - aa) * k) / aa
    return np.where(a[:, :, None] > 0.02, rgb, p)


def group_decals(a, band_y, join=41, strip=False):
    """Connected groups of solid paint (islands within join/2 px join their parent);
    faint pixels go to the nearest group if they are within 40 px of its paint.
    Groups that reach into the blurred band, or are tiny, are dropped."""
    import cv2
    solid = (a > 0.8).astype(np.uint8)
    in_band = None
    if band_y is not None:
        # anything whose paint runs on into the band is part of the band
        _, full_lab = cv2.connectedComponents(
            cv2.dilate(solid, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (join, join))), connectivity=8)
        in_band = np.isin(full_lab, np.unique(full_lab[band_y:])[1:] if full_lab[band_y:].max() else [])
        in_band &= full_lab > 0
        solid[band_y - 8:] = 0
    joined = cv2.dilate(solid, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (join, join)))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(joined, connectivity=8)
    groups = []
    for i in range(1, n):
        core = (lab == i) & (solid > 0)
        if core.sum() < 4000:
            continue
        ys, xs = np.nonzero(core)
        if band_y is not None and not strip and (ys.max() >= band_y - 30 or in_band[ys, xs].any()):
            continue
        groups.append((i, xs.min(), ys.min(), xs.max() - xs.min() + 1, ys.max() - ys.min() + 1))
    keep = np.zeros_like(lab)
    for gi, (i, *_rest) in enumerate(groups):
        keep[(lab == i) & (solid > 0)] = gi + 1
    owner = assign_nearest(keep)
    near = cv2.dilate((keep > 0).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (81, 81)))
    owner[near == 0] = 0
    if band_y is not None:
        owner[band_y:] = 0
    # reading order: rows (by vertical centre), then left to right
    order = sorted(range(len(groups)), key=lambda g: (groups[g][2] + groups[g][4] / 2, groups[g][1]))
    rows, out = [], []
    for g in order:
        cy = groups[g][2] + groups[g][4] / 2
        if rows and abs(cy - rows[-1][0]) < 0.35 * groups[g][4]:
            rows[-1][1].append(g)
        else:
            rows.append([cy, [g]])
    for _, gs in rows:
        out.extend(sorted(gs, key=lambda g: groups[g][1]))
    return [(owner == g + 1) for g in out]


def assign_nearest(keep):
    import cv2
    inv = (keep == 0).astype(np.uint8)
    _, labels = cv2.distanceTransformWithLabels(inv, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    # map each Voronoi label to the group id of its seed pixel
    seed_ids = np.zeros(labels.max() + 1, dtype=keep.dtype)
    ys, xs = np.nonzero(keep)
    seed_ids[labels[ys, xs]] = keep[ys, xs]
    return seed_ids[labels]


def bbox(mask, margin, shape):
    ys, xs = np.nonzero(mask)
    y0, y1 = max(ys.min() - margin, 0), min(ys.max() + margin + 1, shape[0])
    x0, x1 = max(xs.min() - margin, 0), min(xs.max() + margin + 1, shape[1])
    return y0, y1, x0, x1


def bleed_fill(rgb, a):
    """Colour under (nearly) transparent pixels from the nearest visible colour, by
    a pull-push of the alpha-weighted colour, so filtering never pulls in magenta."""
    import cv2
    w = (a > 0.02).astype(np.float32)
    out = rgb.copy()
    filled = w.copy()
    for sigma in (2, 4, 8, 16, 32, 64, 128):
        num = cv2.GaussianBlur((out * filled[:, :, None]).astype(np.float32), (0, 0), sigma)
        den = cv2.GaussianBlur(filled, (0, 0), sigma)
        hole = (filled == 0) & (den > 1e-3)
        out[hole] = num[hole] / den[hole][:, None]
        filled = np.where(hole, 1.0, filled).astype(np.float32)
    return out


def strip_period(lum_profile, lo=20, hi=200):
    """Period of a repeating pattern along a 1D profile (autocorrelation peak)."""
    x = lum_profile - gauss_1d(lum_profile, 40)
    best = None
    for p in range(lo, hi):
        c = float(np.corrcoef(x[:-p], x[p:])[0, 1])
        if best is None or c > best[0]:
            best = (c, p)
    return best[1], best[0]


def gauss_1d(v, sigma):
    r = int(3 * sigma)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    return np.convolve(np.pad(v, r, mode='reflect'), k, mode='valid')


def make_strip(rgb, a, name, periodic):
    """Crop a strip to its full-coverage length and make it repeat end to end.
    Returns (rgb, alpha, seam ratio before, seam ratio after, info)."""
    cov = gauss_1d(a.sum(axis=0), 48)
    ref = np.median(cov[cov > 0.2 * cov.max()])
    good = cov >= STRIP_COVERAGE * ref
    # longest run of good columns
    best, start = (0, 0, 0), None
    for x, g in enumerate(list(good) + [False]):
        if g and start is None:
            start = x
        elif not g and start is not None:
            if x - start > best[0]:
                best = (x - start, start, x)
            start = None
    _, x0, x1 = best
    x0, x1 = x0 + 8, x1 - 8
    rows = np.nonzero(a[:, x0:x1].max(axis=1) > 0.02)[0]
    y0, y1 = max(rows.min() - 8, 0), min(rows.max() + 9, a.shape[0])
    c_rgb, c_a = rgb[y0:y1, x0:x1], a[y0:y1, x0:x1]
    prem = np.concatenate([c_rgb * c_a[:, :, None], c_a[:, :, None] * 255], axis=2)
    before = seam_ratio_x(prem)
    w = prem.shape[1]
    info = ''
    if periodic:
        # repeating cleats: the period must land on the pattern, so pick the length
        # (overlap 128 to 400 px) whose overlap matches the start best
        lum = (c_rgb.mean(axis=2) * c_a).sum(axis=0) / np.maximum(c_a.sum(axis=0), 1e-3)
        t, corr = strip_period(lum)
        cands = range(w - 400, w - 128)
        # (plus the new wrap pair (q - 1, q), which should not sit on a cleat edge)
        diffs = [float(np.abs(prem[:, :96] - prem[:, q:q + 96]).mean())
                 + float(np.abs(prem[:, q - 1] - prem[:, q]).mean()) for q in cands]
        period = cands[int(np.argmin(diffs))]
        info = f'cleat period {t} px (corr {corr:.2f}), length {period} px = {period / t:.2f} cleats'
    else:
        period = w - min(256, w // 5)
    ov = w - period
    out, _ = quilt_pass_x(prem, period, ov, [1, 1, 1, 1], cyclic=False)
    # The strip now repeats, so where it starts is free: start it on the calmest
    # column pair (between two cleats for the treads), away from any stroke edge.
    pair = gauss_1d(np.abs(out - np.roll(out, 1, axis=1)).mean(axis=(0, 2)), 2)
    out = np.roll(out, -int(np.argmin(pair)), axis=1)
    after = seam_ratio_x(out)
    oa = np.clip(out[:, :, 3] / 255.0, 0, 1)
    orgb = out[:, :, :3] / np.maximum(oa, 1e-3)[:, :, None]
    orgb = np.where(oa[:, :, None] > 0.004, orgb, 0)
    return np.clip(orgb, 0, 255), oa, before, after, info


def mask_iou(a, b):
    inter = np.logical_and(a, b).sum()
    union = np.logical_or(a, b).sum()
    return inter / max(union, 1)


def extract_decals(log):
    items, strips = [], []
    for sheet, prefix, is_strip, band_y, names in DECAL_SHEETS:
        p = load_rgb(os.path.join(DEC_SRC, sheet + '.png'))
        owner_mask = load_grey(os.path.join(DEC_SRC, sheet + '_mask.png')) / 255.0
        a, rgb = key_foam(p) if sheet == 'foam' else key_magenta(p)
        groups = group_decals(a, band_y, join=15 if is_strip else 41, strip=is_strip)
        if band_y is not None:
            fade = np.clip((band_y - np.arange(a.shape[0])) / 48.0, 0, 1)
            a = a * fade[:, None]
        for gi, g in enumerate(groups):
            kind = names[gi] if names else f'{prefix}_{gi + 1}'
            ga = a * g
            iou = mask_iou(ga > 0.5, (owner_mask > 0.5) & g)
            use_owner = iou >= IOU_MIN and sheet != 'foam'
            if use_owner:
                ga = np.minimum(ga, owner_mask * g)
            y0, y1, x0, x1 = bbox(ga > 0.02, 4, a.shape)
            c_rgb, c_a = rgb[y0:y1, x0:x1].copy(), ga[y0:y1, x0:x1].copy()
            entry = {'kind': kind, 'sheet': sheet, 'iou': iou, 'owner_mask': use_owner,
                     'src': (x0, y0, x1 - x0, y1 - y0), 'strip': is_strip}
            if is_strip:
                c_rgb, c_a, before, after, info = make_strip(c_rgb, c_a, kind, prefix == 'tread')
                entry.update(seam_before=before, seam_after=after, info=info)
                strips.append((kind, before, after))
            entry['rgb'], entry['a'] = c_rgb, c_a
            items.append(entry)
            log.append(entry)
    return items, strips


def pack(items, size, scale):
    """Shelf packing of items scaled by `scale`, each with a gutter. Returns
    placements [(item, x, y, w, h)] or None if they do not fit."""
    boxes = []
    for it in items:
        h, w = it['a'].shape
        boxes.append((it, max(1, int(round(w * scale))), max(1, int(round(h * scale)))))
    boxes.sort(key=lambda b: (-b[2], -b[1], b[0]['kind']))
    x = y = shelf_h = 0
    out = []
    for it, w, h in boxes:
        cw, ch = w + 2 * GUTTER, h + 2 * GUTTER
        if x + cw > size:
            x, y = 0, y + shelf_h
            shelf_h = 0
        if y + ch > size or cw > size:
            return None
        out.append((it, x + GUTTER, y + GUTTER, w, h))
        x += cw
        shelf_h = max(shelf_h, ch)
    return out


def resize_rgba(rgb, a, w, h, wrap_x):
    def rs(ch):
        im = Image.fromarray(ch.astype(np.float32), mode='F')
        return np.asarray(im.resize((w, h), Image.LANCZOS), dtype=np.float32)
    if wrap_x:
        pad = 16
        sx = w / rgb.shape[1]
        prgb = np.pad(rgb, ((0, 0), (pad, pad), (0, 0)), mode='wrap')
        pa = np.pad(a, ((0, 0), (pad, pad)), mode='wrap')
        bw = int(round(prgb.shape[1] * sx))
        prem = [rs(prgb[:, :, c] * pa) for c in range(3)]
        al = rs(pa)
        o = int(round(pad * sx))
        prem = [c_[:, o:o + w] for c_ in prem] if bw else prem
        al = al[:, o:o + w]
        prem = [np.asarray(Image.fromarray(c_, mode='F'), dtype=np.float32) for c_ in prem]
    else:
        prem = [rs(rgb[:, :, c] * a) for c in range(3)]
        al = rs(a)
    al = np.clip(al, 0, 1)
    out = np.stack(prem, axis=2) / np.maximum(al, 1e-3)[:, :, None]
    return np.clip(out, 0, 255), al


def build_atlas(items):
    scale = 1.0
    placed = pack(items, ATLAS_SIZE, scale)
    while placed is None:
        scale = round(scale - 0.01, 2)
        placed = pack(items, ATLAS_SIZE, scale)
    atlas_rgb = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.float32)
    atlas_a = np.zeros((ATLAS_SIZE, ATLAS_SIZE), dtype=np.float32)
    atlas_w = np.zeros((ATLAS_SIZE, ATLAS_SIZE), dtype=np.float32)
    table = {}
    for it, x, y, w, h in sorted(placed, key=lambda p: (p[2], p[1])):
        if it['strip']:
            # strips repeat along x: resize the period exactly to w (periodic Lanczos)
            rgb, a = resize_rgba_wrap(it['rgb'], it['a'], w, h)
        else:
            rgb, a = resize_rgba(it['rgb'], it['a'], w, h, False)
        rgb = bleed_fill(rgb, a)
        g = GUTTER
        if it['strip']:
            # gutter left/right holds the strip's own continuation (it wraps)
            rgb_p = np.pad(rgb, ((0, 0), (g, g), (0, 0)), mode='wrap')
            a_p = np.pad(a, ((0, 0), (g, g)), mode='wrap')
            rgb_p = np.pad(rgb_p, ((g, g), (0, 0), (0, 0)), mode='edge')
            a_p = np.pad(a_p, ((g, g), (0, 0)), mode='constant')
        else:
            rgb_p = np.pad(rgb, ((g, g), (g, g), (0, 0)), mode='edge')
            a_p = np.pad(a, ((g, g), (g, g)), mode='constant')
        atlas_rgb[y - g:y + h + g, x - g:x + w + g] = rgb_p
        atlas_a[y - g:y + h + g, x - g:x + w + g] = a_p
        atlas_w[y - g:y + h + g, x - g:x + w + g] = 1
        table[it['kind']] = {'x': int(x), 'y': int(y), 'w': int(w), 'h': int(h), 'strip': bool(it['strip'])}
    # colour of the unused area: nearest cell colour (keeps mip levels clean)
    atlas_rgb = bleed_fill(atlas_rgb, atlas_w)
    return atlas_rgb, atlas_a, table, scale


def resize_rgba_wrap(rgb, a, w, h):
    """Resize a strip that repeats along x to exactly w x h, keeping the period:
    pad by wrapping and resample a source box of exactly W + 2 pw / sx columns, so
    the scale is exactly w / W (no rounding drift at the ends)."""
    src_w, src_h = rgb.shape[1], rgb.shape[0]
    sx = w / src_w
    pad, pw = 32, 8
    prem = np.concatenate([rgb * a[:, :, None], a[:, :, None]], axis=2)
    p = np.pad(prem, ((0, 0), (pad, pad), (0, 0)), mode='wrap')
    box = (pad - pw / sx, 0.0, pad + src_w + pw / sx, float(src_h))
    chans = []
    for c in range(4):
        im = Image.fromarray(p[:, :, c].astype(np.float32), mode='F')
        chans.append(np.asarray(im.resize((w + 2 * pw, h), Image.LANCZOS, box=box), dtype=np.float32))
    r = np.stack(chans, axis=2)[:, pw:pw + w]
    al = np.clip(r[:, :, 3], 0, 1)
    out = r[:, :, :3] / np.maximum(al, 1e-3)[:, :, None]
    return np.clip(out, 0, 255), al


def prepare_decals(preview):
    os.makedirs(DEC_OUT, exist_ok=True)
    log = []
    items, strips = extract_decals(log)
    atlas_rgb, atlas_a, table, scale = build_atlas(items)
    rgba = np.concatenate([to_u8(atlas_rgb), to_u8(atlas_a * 255)[:, :, None]], axis=2)
    Image.fromarray(rgba, 'RGBA').save(os.path.join(DEC_OUT, 'atlas.png'), optimize=True)
    with open(os.path.join(DEC_OUT, 'atlas.json'), 'w') as f:
        json.dump(table, f, indent=2, sort_keys=True)
        f.write('\n')
    print(f'\ndecal atlas: {len(table)} decals, scale {scale:.2f}, {ATLAS_SIZE} x {ATLAS_SIZE}')
    print(f'{"kind":14s} {"sheet":13s} {"IoU":>5s}  mask   source x,y,w,h        atlas w x h  note')
    for e in log:
        t = table[e['kind']]
        sx, sy, sw, sh = e['src']
        print(f'{e["kind"]:14s} {e["sheet"]:13s} {e["iou"]:5.2f}  {"owner" if e["owner_mask"] else "keyed"}  '
              f'{sx:4d},{sy:4d},{sw:4d},{sh:4d}   {t["w"]:4d} x {t["h"]:4d}  {e.get("info", "")}')
    if preview:
        save_atlas_previews(rgba, table, preview)
    # the seam test checks the strips as shipped: read back from the atlas pixels
    shipped = []
    for kind, before, _quilted in strips:
        t = table[kind]
        cell = rgba[t['y']:t['y'] + t['h'], t['x']:t['x'] + t['w']].astype(np.float32)
        prem = np.concatenate([cell[:, :, :3] * cell[:, :, 3:4] / 255.0, cell[:, :, 3:4]], axis=2)
        shipped.append((kind, before, seam_ratio_x(prem)))
    return shipped


def save_atlas_previews(rgba, table, preview):
    a = rgba[:, :, 3:4].astype(np.float32) / 255.0
    rgb = rgba[:, :, :3].astype(np.float32)
    for name, bgc in (('grey', (128, 128, 128)), ('black', (0, 0, 0))):
        comp = rgb * a + np.array(bgc, dtype=np.float32) * (1 - a)
        Image.fromarray(to_u8(comp)).save(os.path.join(preview, f'atlas_on_{name}.png'))
    small = Image.fromarray(to_u8(rgb * a + 128 * (1 - a))).resize((2048, 2048), Image.LANCZOS)
    small.save(os.path.join(preview, 'atlas_preview.jpg'), quality=90)
    # strips tiled three times end to end, to check the repeat
    for kind, t in table.items():
        if t['strip']:
            s = rgba[t['y']:t['y'] + t['h'], t['x']:t['x'] + t['w']]
            s3 = np.tile(s, (1, 3, 1)).astype(np.float32)
            sa = s3[:, :, 3:4] / 255.0
            comp = s3[:, :, :3] * sa + 128 * (1 - sa)
            Image.fromarray(to_u8(comp)).save(os.path.join(preview, f'strip_{kind}_x3.png'))


# ----------------------------------------------------------------------------
# Main
# ----------------------------------------------------------------------------

def block_seam_ratios(a, block=8):
    """JPEG-aware seam ratios of a decoded file: the wrap pair is always on an 8 px
    block boundary (2048 is a multiple of 8), so it is compared with the file's own
    internal block-boundary pairs, columns (8k - 1, 8k) and rows likewise."""
    a = a.astype(np.float32)
    if a.ndim == 2:
        a = a[:, :, None]
    n = a.shape[1]
    ks = np.arange(block, n, block)
    inner_x = np.abs(a[:, ks - 1] - a[:, ks]).mean()
    inner_y = np.abs(a[ks - 1] - a[ks]).mean()
    wrap_x = np.abs(a[:, 0] - a[:, -1]).mean()
    wrap_y = np.abs(a[0] - a[-1]).mean()
    return wrap_x / max(inner_x, 1e-6), wrap_y / max(inner_y, 1e-6)


def seam_test(tex_rows, strip_rows):
    """Two checks, both must pass for every file:
      pixels  the brief's test on the 8-bit pixels handed to the encoder;
      file    the decoded JPEG, wrap pair against internal block-boundary pairs.
    The naive ratio of the decoded file (wrap against all neighbour pairs) is printed
    for information: on a q90 JPEG it is dominated by the 8 px block grid."""
    print()
    print(f'{"file":24s} {"source x/y":>11s} {"pixels x/y":>11s} {"file x/y":>11s} {"naive x/y":>11s}  result')
    failed = False

    def f2(r):
        return '    -/-    ' if r is None else f'{r[0]:5.2f}/{r[1]:<5.2f}'

    for name, before, strict in tex_rows:
        dec = np.asarray(Image.open(os.path.join(TEX_OUT, name)), dtype=np.float32)
        blk = block_seam_ratios(dec)
        naive = seam_ratios(dec)
        ok = max(strict) <= SEAM_LIMIT and max(blk) <= SEAM_LIMIT
        failed |= not ok
        print(f'{name:24s} {f2(before)} {f2(strict)} {f2(blk)} {f2(naive)}  {"ok" if ok else "FAIL"}')
    for kind, before, after in strip_rows:
        ok = after <= SEAM_LIMIT
        failed |= not ok
        print(f'{"atlas " + kind:24s} {before:5.2f}/-     {after:5.2f}/-     {"":11s} {"":11s}  {"ok" if ok else "FAIL"}')
    return not failed


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--only', choices=['textures', 'decals'])
    ap.add_argument('--preview', help='directory for 3 x 3 tilings and cut crops')
    args = ap.parse_args()
    if args.preview:
        os.makedirs(args.preview, exist_ok=True)
    tex_rows, strip_rows = [], []
    if args.only in (None, 'textures'):
        tex_rows = prepare_textures(args.preview)
    if args.only in (None, 'decals'):
        strip_rows = prepare_decals(args.preview)
    ok = seam_test(tex_rows, strip_rows)
    print('\nseam test:', 'passed' if ok else 'FAILED')
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
