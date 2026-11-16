"""Individual trees of the Pointer Drive block from the lidar canopy height model.

Tree tops are local maxima of the smoothed canopy surface, the crown is the canopy that is nearer to that top than to
any other, palms and columnar trees are told apart by how the returns are spread along the stem, and the leaf tone is
read from the aerial photo at the place where the lifted crown is drawn (the same 0.32 m/m lean as the roofs).
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
from detail_photo import LEAN

LR = 0.5


def disc(r):
    k = int(np.ceil(r / LR)); y, x = np.mgrid[-k:k + 1, -k:k + 1]
    return (x * x + y * y) <= (r / LR) ** 2


def build():
    g = np.load('work/lidar_grid.npz')
    dsm, dem, frac = g['dsm'].astype(np.float64), g['dem'].astype(np.float64), g['frac']
    chm = np.clip(dsm - dem, 0, 45)
    B = np.load('work/detail_hmap.npz')['B']
    bm = (B[::2, ::2] >= 0)[:chm.shape[0], :chm.shape[1]]
    bmask = np.zeros(chm.shape, bool); bmask[:bm.shape[0], :bm.shape[1]] = bm
    bmask = ndi.binary_dilation(bmask, disc(1.0))
    nrg = np.asarray(Image.open('work/d_nrg.png').convert('RGB')).astype(np.float32)
    rgb = np.asarray(Image.open('work/d_rgb.png').convert('RGB')).astype(np.float32)
    ii, jj = np.mgrid[0:chm.shape[0], 0:chm.shape[1]]
    # photo pixel of each canopy cell, displaced by its height
    px = np.clip(((jj + 0.5) * LR + LEAN[0] * chm) / 0.25, 0, nrg.shape[1] - 1).astype(int)
    py = np.clip(((ii + 0.5) * LR + LEAN[1] * chm) / 0.25, 0, nrg.shape[0] - 1).astype(int)
    nir, red = nrg[py, px, 0], nrg[py, px, 1]
    ndvi = (nir - red) / np.maximum(nir + red, 1)
    fr_s = ndi.gaussian_filter(frac.astype(np.float32), 1.5)
    veg = (chm > 2.0) & ~bmask & ((fr_s > 0.14) | (ndvi > 0.10))
    veg = ndi.binary_opening(veg, np.ones((2, 2), bool))
    sm = ndi.gaussian_filter(np.where(veg, chm, 0), 1.5)
    tops = np.zeros(chm.shape, bool)
    for lo, hi, r in ((2.5, 6, 2.0), (6, 12, 2.7), (12, 99, 3.5)):
        mx = ndi.maximum_filter(sm, footprint=disc(r))
        tops |= (sm == mx) & veg & (sm >= lo * 0.8) & (chm >= lo) & (chm < hi)
    # one top per plateau
    lab, n = ndi.label(tops)
    cy, cx = np.array(ndi.center_of_mass(tops, lab, np.arange(1, n + 1))).T if n else (np.zeros(0), np.zeros(0))
    tx, tz = (cx + 0.5) * LR, (cy + 0.5) * LR
    kt = cKDTree(np.column_stack([tx, tz]))
    vi, vj = np.where(veg)
    d, idx = kt.query(np.column_stack([(vj + 0.5) * LR, (vi + 0.5) * LR]), distance_upper_bound=6.5)
    ok = np.isfinite(d)
    area = np.bincount(idx[ok], minlength=n) * LR * LR
    hmax = np.zeros(n); np.maximum.at(hmax, idx[ok], chm[vi[ok], vj[ok]])
    R = np.clip(np.sqrt(area / np.pi), 0.9, 6.0)
    H = np.clip(hmax, 2.5, 40)
    # vertical structure from the raw points
    L = np.load('work/lidar_local.npz')
    X, Y, Z = L['x'], L['y'], L['z']
    gi = np.clip((Y / LR).astype(int), 0, chm.shape[0] - 1); gj = np.clip((X / LR).astype(int), 0, chm.shape[1] - 1)
    hag = Z - dem[gi, gj]
    vp = (hag > 1.0) & veg[gi, gj]
    dp, ip = kt.query(np.column_stack([X[vp], Y[vp]]), distance_upper_bound=2.0)
    okp = np.isfinite(dp)
    tot = np.bincount(ip[okp], minlength=n).astype(float)
    lowc = np.bincount(ip[okp], weights=(hag[vp][okp] < 0.55 * H[ip[okp]]).astype(float), minlength=n)
    flow = lowc / np.maximum(tot, 1)
    kind = np.zeros(n, np.uint8)
    kind[(H >= 7.5) & (R <= 2.4) & (flow < 0.10) & (tot >= 6)] = 1            # palm: a tuft on a bare stem
    kind[(H >= 5.5) & (R <= 1.7) & (flow >= 0.28) & (kind == 0)] = 2           # columnar (cypress and the like)
    # leaf tone
    cpx = np.clip((tx + LEAN[0] * H * 0.85) / 0.25, 0, rgb.shape[1] - 1).astype(int)
    cpy = np.clip((tz + LEAN[1] * H * 0.85) / 0.25, 0, rgb.shape[0] - 1).astype(int)
    blur = ndi.uniform_filter(rgb, (9, 9, 1))
    c = blur[cpy, cpx]
    lum = c @ np.array([0.3, 0.5, 0.2])
    tint = np.clip((lum - 45) / 110, 0.02, 0.6)        # oaks and eucalyptus here are dark; keep clear of the jacaranda range
    keep = (area >= 1.5) & (tx > 2) & (tz > 2) & (tx < chm.shape[1] * LR - 2) & (tz < chm.shape[0] * LR - 2)
    out = np.column_stack([tx, tz, H, R, kind, tint])[keep].astype(np.float32)
    print('trees', len(out), 'palms', int((out[:, 4] == 1).sum()), 'columnar', int((out[:, 4] == 2).sum()),
          'height median %.1f max %.1f' % (np.median(out[:, 2]), out[:, 2].max()), 'crown median %.1f' % np.median(out[:, 3]))
    np.save('work/detail_trees.npy', out)
    return out


if __name__ == '__main__':
    t = build()
    # check image: tops over the photo
    from PIL import ImageDraw
    im = Image.open('work/d_rgb.png').convert('RGB').crop((1200, 1200, 1920, 1720)).resize((1440, 1040), Image.BICUBIC)
    d = ImageDraw.Draw(im)
    for x, z, H, R, k, ti in t:
        X, Y = (x / 0.25 - 1200) * 2, (z / 0.25 - 1200) * 2
        if 0 <= X < 1440 and 0 <= Y < 1040:
            r = R / 0.25 * 2
            d.ellipse((X - r, Y - r, X + r, Y + r), outline=(255, 255, 0) if k == 0 else (255, 60, 255) if k == 1 else (0, 255, 255))
            d.text((X - 6, Y - 5), '%d' % round(H), fill=(255, 255, 255))
    im.save('work/trees_check.png')
