"""Side-by-side photo / lidar views of the Pointer Drive block in local metres (X east, Z south).
usage: dview.py out.png X0 Z0 X1 Z1 scale(px per m) [mode=both|photo|lidar|aspect] [grid=5]
"""
import os, sys, json
import numpy as np
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import detail_geo as G
from detail_base import X0 as OX, Z0 as OZ, PR, LR

_cache = {}


def footprints():
    if 'fp' not in _cache:
        _cache['fp'] = json.load(open('work/detail_fp.json'))          # written by detail_fetch.py
    return _cache['fp']


def lidar_rgb(mode='lidar'):
    key = 'L' + mode
    if key in _cache:
        return _cache[key]
    d = np.load('work/lidar_grid.npz')
    dsm, dem, frac = d['dsm'], d['dem'], d['frac']
    nd = np.clip(dsm - dem, 0, None)
    gy, gx = np.gradient(dsm, LR)
    if mode == 'aspect':
        slope = np.sqrt(gx * gx + gy * gy)
        asp = (np.arctan2(-gy, -gx) + np.pi) / (2 * np.pi)          # downhill direction as hue
        s = np.clip(slope / 0.6, 0, 1) * (nd > 2.0)
        hch = asp * 6
        c = np.stack([np.clip(np.abs(hch - 3) - 1, 0, 1), np.clip(2 - np.abs(hch - 2), 0, 1), np.clip(2 - np.abs(hch - 4), 0, 1)], -1)
        base = 0.35 + 0.5 * np.clip(nd / 9.0, 0, 1)
        rgb = (1 - s[..., None]) * base[..., None] + s[..., None] * c
        rgb *= np.where(frac > 0.45, 0.45, 1.0)[..., None]
    else:
        nx, ny, nz = -gx, -gy, np.ones_like(gx)
        ln = np.sqrt(nx * nx + ny * ny + nz * nz)
        sh = np.clip((nx * -0.55 + ny * -0.55 + nz * 0.63) / ln, 0, 1)
        h = np.clip(nd / 10.0, 0, 1)
        veg = np.clip((frac - 0.15) * 2.5, 0, 1) * (nd > 1.0)
        bld = np.stack([0.25 + 0.75 * h, 0.22 + 0.55 * h, 0.20 + 0.15 * h], -1)
        grn = np.stack([0.10 + 0.2 * h, 0.30 + 0.5 * h, 0.12 + 0.1 * h], -1)
        rgb = bld * (1 - veg[..., None]) + grn * veg[..., None]
        rgb *= (0.35 + 1.0 * sh)[..., None]
    _cache[key] = np.clip(rgb, 0, 1)
    return _cache[key]


def panel(kind, x0, z0, x1, z1, s):
    w, h = int(round((x1 - x0) * s)), int(round((z1 - z0) * s))
    if kind == 'photo' or kind == 'nrg':
        im = Image.open('work/d_rgb.png' if kind == 'photo' else 'work/d_nrg.png')
        c = im.crop((int(x0 / PR), int(z0 / PR), int(x1 / PR), int(z1 / PR))).resize((w, h), Image.BICUBIC)
    else:
        a = lidar_rgb(kind)
        c = Image.fromarray((a[int(z0 / LR):int(z1 / LR), int(x0 / LR):int(x1 / LR)] * 255).astype(np.uint8)).resize((w, h), Image.NEAREST)
    return c.convert('RGB')


def decorate(c, x0, z0, x1, z1, s, grid=5, fp=True, extra=None):
    d = ImageDraw.Draw(c, 'RGBA')
    g = grid
    for gx in range(int(np.ceil(x0 / g)) * g, int(x1) + 1, g):
        X = (gx - x0) * s; major = gx % (g * 2) == 0
        d.line([(X, 0), (X, c.height)], fill=(255, 255, 255, 120 if major else 45), width=1)
        if major: d.text((X + 2, 2), str(gx), fill=(255, 255, 0, 255))
    for gz in range(int(np.ceil(z0 / g)) * g, int(z1) + 1, g):
        Y = (gz - z0) * s; major = gz % (g * 2) == 0
        d.line([(0, Y), (c.width, Y)], fill=(255, 255, 255, 120 if major else 45), width=1)
        if major: d.text((2, Y + 2), str(gz), fill=(255, 255, 0, 255))
    if fp:
        F = footprints()
        for b in F['b']:
            pts = [((x - x0) * s, (z - z0) * s) for x, z in b['ring']]
            d.line(pts, fill=(255, 225, 0, 235), width=2)
        for a in F['a']:
            X, Y = (a['x'] - x0) * s, (a['z'] - z0) * s
            if 0 <= X < c.width and 0 <= Y < c.height:
                d.ellipse((X - 3, Y - 3, X + 3, Y + 3), outline=(0, 255, 255, 255), width=2)
                d.text((X + 5, Y - 12), a['n'].replace(' Drive', '').replace(' Court', ' Ct'), fill=(0, 255, 255, 255))
    if extra:
        extra(d, lambda X, Z: ((X - x0) * s, (Z - z0) * s))
    return c


def view(name, x0, z0, x1, z1, s, mode='both', grid=5, fp=True, extra=None):
    kinds = {'both': ['photo', 'lidar'], 'three': ['photo', 'lidar', 'aspect'], 'photo': ['photo'], 'lidar': ['lidar'], 'aspect': ['aspect'], 'nrg': ['nrg']}[mode]
    ps = [decorate(panel(k, x0, z0, x1, z1, s), x0, z0, x1, z1, s, grid, fp, extra) for k in kinds]
    W = sum(p.width for p in ps) + 6 * (len(ps) - 1)
    out = Image.new('RGB', (W, ps[0].height), (0, 0, 0))
    X = 0
    for p in ps:
        out.paste(p, (X, 0)); X += p.width + 6
    out.save(name); print(name, out.size)


if __name__ == '__main__':
    a = sys.argv
    view(a[1], float(a[2]), float(a[3]), float(a[4]), float(a[5]), float(a[6]), a[7] if len(a) > 7 else 'both', int(a[8]) if len(a) > 8 else 5)
