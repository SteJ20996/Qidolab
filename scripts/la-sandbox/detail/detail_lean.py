"""Estimate the relief displacement ('lean') of roofs in the NAIP orthophoto.

The orthophoto is rectified to the ground, so a roof H metres above it is drawn H * t away from where it stands.
t (horizontal metres per metre of height) is found per building by sliding the lidar roof outline over the photo's
edge map, then one smooth model is fitted over the block.
"""
import os, sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import roofs, detail_recon

PR = 0.25


def edge_map():
    im = np.asarray(Image.open('work/d_rgb.png').convert('RGB')).astype(np.float32)
    lum = im @ np.array([0.3, 0.5, 0.2], np.float32)
    lum = ndi.gaussian_filter(lum, 1.2)
    gx = ndi.sobel(lum, 1); gy = ndi.sobel(lum, 0)
    return ndi.gaussian_filter(np.hypot(gx, gy), 1.0)


def outline_samples(h):
    """Points along every part outline with the roof height above the pad there."""
    res = h['res']; fr = res['frame']
    P, Hh = [], []
    for p in res['parts']:
        for rg, _ in roofs.rings_of(p['outline']):
            m = len(rg)
            for e in range(m):
                a0, a1 = rg[e], rg[(e + 1) % m]
                ln = float(np.hypot(*(a1 - a0)))
                if ln < 0.5:
                    continue
                s = np.arange(0.125, ln, 0.25)
                q = a0[None] + (a1 - a0)[None] * (s / ln)[:, None]
                z = roofs.bilin(p['z'], q[:, 0], q[:, 1])
                x, y = fr.back(q[:, 0], q[:, 1])
                P.append(np.column_stack([x, y])); Hh.append(z - res['pad'])
    return np.concatenate(P), np.concatenate(Hh)


def estimate(G, h, rng=0.6, step=0.02):
    P, H = outline_samples(h)
    ts = np.arange(-rng, rng + 1e-9, step)
    best, bt, scores = -1, (0, 0), np.zeros((len(ts), len(ts)))
    for i, tz in enumerate(ts):
        for j, tx in enumerate(ts):
            x = (P[:, 0] + tx * H) / PR; y = (P[:, 1] + tz * H) / PR
            xi = np.clip(x.astype(int), 0, G.shape[1] - 1); yi = np.clip(y.astype(int), 0, G.shape[0] - 1)
            scores[i, j] = G[yi, xi].mean()
    i, j = np.unravel_index(np.argmax(scores), scores.shape)
    contrast = (scores[i, j] - np.median(scores)) / (scores.std() + 1e-9)
    return ts[j], ts[i], float(contrast), float(np.median(H))


if __name__ == '__main__':
    G = edge_map()
    hs = detail_recon.load()
    rows = []
    for h in hs:
        tx, tz, c, H = estimate(G, h)
        c0 = np.asarray(h['res']['E'].centroid.coords)[0]
        rows.append((c0[0], c0[1], tx, tz, c, H, h['addr'] or '#%d' % h['bi']))
    rows.sort(key=lambda r: -r[4])
    for r in rows[:50]:
        print('%6.0f %6.0f  t=(%+.2f, %+.2f)  contrast %.1f  H %.1f  %s' % r)
    a = np.array([r[:6] for r in rows], float)
    good = a[:, 4] > 3.0
    print('n good', good.sum(), 'median t', np.median(a[good, 2]), np.median(a[good, 3]), 'iqr', np.percentile(a[good, 2], [25, 75]), np.percentile(a[good, 3], [25, 75]))
    json.dump([list(map(float, r[:6])) for r in rows], open('work/detail_lean.json', 'w'))
