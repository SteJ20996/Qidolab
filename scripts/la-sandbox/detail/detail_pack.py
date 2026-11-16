"""Pack the Pointer Drive detail block: terrain patch, true-ortho ground texture, rebuilt houses, trees.

usage (cwd = work root): python3 -I detail_pack.py <app data dir>
Writes <data>/detail/pointer.bin, <data>/detail/pointer.webp and <data>/detail/index.json
"""
import os, sys, json, math
import numpy as np
from PIL import Image
import shapely
from shapely.geometry import Polygon, Point, LineString
from shapely.affinity import translate
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import roofs, detail_recon, detail_photo, detail_terrain, detail_trees
from detail_base import X0, Z0, EX, EZ
from bundle import write_bundle

FLOOR_H = 2.75          # floor to floor
FLOOR_UP = 0.15         # finished floor above the pad
MAT = {'wall': 0, 'roof': 1, 'soffit': 2, 'trim': 3, 'window': 4, 'door': 5, 'garage': 6, 'slider': 7, 'chimney': 8}
HINTS = json.load(open(os.path.join(HERE, 'detail_hints.json')))


class Mesh:
    def __init__(self):
        self.key = {}; self.pos = []; self.nrm = []; self.uv = []; self.col = []; self.dim = []; self.mat = []; self.idx = []

    def vert(self, p, n, uv, col, dim, mat, house):
        k = (round(p[0] * 100), round(p[1] * 100), round(p[2] * 100), round(n[0] * 60), round(n[1] * 60), round(n[2] * 60),
             round(uv[0] * 50), round(uv[1] * 50), mat, col, house, round(dim[0] * 20), round(dim[1] * 20))
        i = self.key.get(k)
        if i is None:
            i = len(self.pos); self.key[k] = i
            self.pos.append(p); self.nrm.append(n); self.uv.append(uv); self.col.append(col); self.dim.append((dim[0], dim[1], house)); self.mat.append(mat)
        return i

    def tri(self, a, b, c, n, uva, uvb, uvc, col, dim, mat, house):
        g = np.cross(np.subtract(b, a), np.subtract(c, a))
        if g @ np.asarray(n) < 0:
            b, c, uvb, uvc = c, b, uvc, uvb
        self.idx += [self.vert(a, n, uva, col, dim, mat, house), self.vert(b, n, uvb, col, dim, mat, house), self.vert(c, n, uvc, col, dim, mat, house)]

    def quad(self, p0, p1, p2, p3, n, uv0, uv1, uv2, uv3, col, dim, mat, house, dims=None):
        d = dims or (dim, dim, dim, dim)
        self.tri3(p0, p1, p2, n, uv0, uv1, uv2, col, d[0], d[1], d[2], mat, house)
        self.tri3(p0, p2, p3, n, uv0, uv2, uv3, col, d[0], d[2], d[3], mat, house)

    def tri3(self, a, b, c, n, uva, uvb, uvc, col, da, db, dc, mat, house):
        g = np.cross(np.subtract(b, a), np.subtract(c, a))
        if g @ np.asarray(n) < 0:
            b, c, uvb, uvc, db, dc = c, b, uvc, uvb, dc, db
        self.idx += [self.vert(a, n, uva, col, da, mat, house), self.vert(b, n, uvb, col, db, mat, house), self.vert(c, n, uvc, col, dc, mat, house)]

    def box(self, c, hx, hz, y0, y1, ang, col, mat, house, seed=0):
        ca, sa = math.cos(ang), math.sin(ang)
        cs = [(c[0] + dx * hx * ca - dz * hz * sa, c[1] + dx * hx * sa + dz * hz * ca) for dx, dz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        colr = col[:3] + (seed,)
        for i in range(4):
            a, b = cs[i], cs[(i + 1) % 4]
            n = np.array([b[1] - a[1], 0, -(b[0] - a[0])]); n = n / np.linalg.norm(n)
            mid = ((a[0] + b[0]) / 2 - c[0], (a[1] + b[1]) / 2 - c[1])
            if n[0] * mid[0] + n[2] * mid[1] < 0:
                n = -n
            L = math.hypot(b[0] - a[0], b[1] - a[1])
            self.quad((a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1]), tuple(n), (0, 0), (L, 0), (L, y1 - y0), (0, y1 - y0), colr, (0, 0), mat, house)
        self.quad((cs[0][0], y1, cs[0][1]), (cs[1][0], y1, cs[1][1]), (cs[2][0], y1, cs[2][1]), (cs[3][0], y1, cs[3][1]), (0, 1, 0), (0, 0), (0, 0), (0, 0), (0, 0), colr, (0, 0), mat, house)


def srgb_stats(img, poly, step=0.25):
    x0, y0, x1, y1 = poly.bounds
    xs = np.arange(x0, x1, step); ys = np.arange(y0, y1, step)
    if len(xs) < 2 or len(ys) < 2:
        return np.zeros((0, 3))
    X, Y = np.meshgrid(xs, ys)
    m = shapely.contains_xy(poly, X, Y)
    return img[np.clip((Y[m] / 0.25).astype(int), 0, img.shape[0] - 1), np.clip((X[m] / 0.25).astype(int), 0, img.shape[1] - 1)].astype(np.float32)


def house_colours(h, src, ortho, rng):
    """Roof tone from the rectified photo; wall tone from the strip of facade the oblique view exposes west of the roof."""
    res = h['res']; E = res['E']
    roof = srgb_stats(ortho, E.buffer(-0.8))
    roof_rgb = np.median(roof, 0) if len(roof) else np.array([120, 115, 110.0])
    warm = roof_rgb[0] - roof_rgb[2]
    heave = max(2.2, h['info']['eave'])
    cres = E.difference(translate(E, detail_photo.LEAN[0] * heave, detail_photo.LEAN[1] * heave)).buffer(-0.2)
    wall = None
    if not cres.is_empty:
        px = srgb_stats(src, cres)
        if len(px) >= 30:
            lum = px @ np.array([0.3, 0.5, 0.2])
            sel = px[(lum >= np.percentile(lum, 55)) & (lum <= np.percentile(lum, 92))]
            c = sel.mean(0)
            green = c[1] - (c[0] + c[2]) / 2
            if green < 6:                                        # not foliage in front of the wall
                wall = c
    if wall is None:
        wall = np.array([214, 204, 186.0]) if warm > 28 else np.array([208, 205, 198.0])
    # the strip is mostly in the eave shadow: bring it up to a lit stucco level and keep the hue restrained
    lum = wall @ np.array([0.3, 0.5, 0.2])
    target = float(np.clip(lum * 1.35, 168, 214))
    wall = wall * target / max(lum, 1)
    g = wall.mean(); wall = g + (wall - g) * 0.75
    trim_dark = warm > 30 and rng.random() < 0.6
    trim = np.array([92, 66, 48.0]) if trim_dark else np.array([226, 222, 212.0])
    return np.clip(roof_rgb, 0, 255), np.clip(wall, 0, 255), trim


def chimneys(h):
    """Compact clusters of last returns standing above the roof planes."""
    res = h['res']
    pts, lab = res['pts'], res['label']
    cand = pts[lab < 0]
    if not len(cand):
        return []
    ia = np.clip((cand[:, 1] / roofs.CELL).astype(int), 0, res['zroof'].shape[0] - 1); ja = np.clip((cand[:, 0] / roofs.CELL).astype(int), 0, res['zroof'].shape[1] - 1)
    zr = res['zroof'][ia, ja]
    up = cand[(zr > -1e8) & (cand[:, 2] - zr > 0.45) & (cand[:, 2] - zr < 3.2)]
    zr_up = zr[(zr > -1e8) & (cand[:, 2] - zr > 0.45) & (cand[:, 2] - zr < 3.2)]
    if len(up) < 3:
        return []
    tree = cKDTree(up[:, :2])
    seen = np.zeros(len(up), bool); out = []
    for s in range(len(up)):
        if seen[s]:
            continue
        comp = [s]; seen[s] = True; q = [s]
        while q:
            for j in tree.query_ball_point(up[q.pop(), :2], 0.75):
                if not seen[j]:
                    seen[j] = True; comp.append(j); q.append(j)
        c = up[comp]
        ea, eb = np.ptp(c[:, 0]), np.ptp(c[:, 1])
        if len(c) < 3 or ea > 1.9 or eb > 1.9 or c[:, 2].std() > 0.4:
            continue
        if len(c) / max((ea + 0.4) * (eb + 0.4), 0.3) < 2.2:
            continue
        out.append({'a': float(c[:, 0].mean()), 'b': float(c[:, 1].mean()), 'ha': float(np.clip(ea / 2 + 0.2, 0.32, 0.8)), 'hb': float(np.clip(eb / 2 + 0.2, 0.32, 0.8)),
                    'top': float(np.percentile(c[:, 2], 90)) + 0.05, 'base': float(zr_up[comp].min()) - 0.4})
    return out[:3]


def street_dir(E, roads):
    c = np.asarray(E.centroid.coords)[0]
    best, bp = 1e9, None
    for r in roads:
        d = r.distance(E.centroid)
        if d < best:
            best = d; bp = r.interpolate(r.project(E.centroid))
    if bp is None:
        return np.array([1.0, 0.0])
    v = np.array([bp.x - c[0], bp.y - c[1]]); n = np.linalg.norm(v)
    return v / n if n > 1e-6 else np.array([1.0, 0.0])


def floor_levels(h):
    """Finished floor levels, top storey first. The top floor hangs 2.6 m under the eave of the main roof; further floors
    follow 2.75 m apart for as long as the ground beside the house still leaves them in daylight (hillside lots)."""
    res = h['res']; fr = res['frame']
    main = max(res['parts'], key=lambda p: p['outline'].area)
    oc = np.asarray(main['outline'].exterior.coords)
    eave = float(np.percentile(roofs.bilin(main['z'], oc[:, 0], oc[:, 1]), 25))
    ring = np.asarray(res['E'].buffer(1.0).exterior.coords)
    g = roofs.dem_at(ring[:, 0], ring[:, 1])
    gmin, gmax = float(np.percentile(g, 4)), float(np.percentile(g, 96))
    top = eave - 2.6
    # an ordinary house on a level pad: sit the floor on the pad rather than on a rule of thumb
    if abs(top - gmax) < 0.55:
        top = gmax + FLOOR_UP
    floors = [top]
    while floors[-1] - FLOOR_H > gmin - 0.45 and len(floors) < 3:
        floors.append(floors[-1] - FLOOR_H)
    return floors, eave, gmin, gmax


def openings(h, roads, rng):
    """Windows on every exposed wall, a front door, garage doors and a patio slider. Positions that cannot be seen from
    above come from hints (measured against the driveway apron and paths) or from the street side of the house."""
    res = h['res']; fr = res['frame']
    floors, eave, gmin, gmax = floor_levels(h)
    zr_all = res['zroof']; inside = res['inside']

    def roof_at(a, b):
        i, j = int(b / roofs.CELL), int(a / roofs.CELL)
        if 0 <= i < zr_all.shape[0] and 0 <= j < zr_all.shape[1] and inside[i, j]:
            return zr_all[i, j]
        return -1e9

    def ground_at(e, s, off=1.0):
        a0, a1, n = np.array(e['a0']), np.array(e['a1']), np.array(e['n'])
        p = a0 + (a1 - a0) * (s / e['len']) + n * off
        x, y = fr.back(p[0], p[1])
        return float(roofs.dem_at(x, y))

    def exposed(e, s, y0):
        a0, a1, n = np.array(e['a0']), np.array(e['a1']), np.array(e['n'])
        p = a0 + (a1 - a0) * (s / e['len'])
        for off in (0.55, 1.1):
            q = p + n * off
            if roof_at(q[0], q[1]) > y0 - 0.05:
                return False
        return ground_at(e, s) < y0 - 0.25

    def runs(e, y0, hgt, walk=None, step=0.25):
        """Stretches of wall where an opening from y0 to y0+hgt is in the open. walk: floor level that the ground
        outside has to meet (doors)."""
        ss = np.arange(step / 2, e['len'], step)
        ok = []
        for s in ss:
            v = np.interp(s, e['s'], e['top']) > y0 + hgt + 0.2
            if v and walk is None:
                v = exposed(e, s, y0)
            elif v:
                a0, a1, n = np.array(e['a0']), np.array(e['a1']), np.array(e['n'])
                p = a0 + (a1 - a0) * (s / e['len'])
                v = all(roof_at(*(p + n * off)) < walk + 0.3 for off in (0.55, 1.1)) and abs(ground_at(e, s) - walk) < 0.75 and abs(ground_at(e, s, 2.5) - walk) < 1.3
            ok.append(v)
        out = []; start = None
        for k, v in enumerate(ok):
            if v and start is None:
                start = ss[k] - step / 2
            if (not v or k == len(ok) - 1) and start is not None:
                end = ss[k] + step / 2 if v else ss[k] - step / 2
                if end - start >= 1.3:
                    out.append((start, end))
                start = None
        return out

    E = res['E']
    sd = street_dir(E, roads)
    sdf = np.array([sd[0] * fr.c + sd[1] * fr.s, -sd[0] * fr.s + sd[1] * fr.c])       # in the house frame
    edges = [e for e in res['edges'] if e['len'] >= 1.3]
    ground = []                                                    # (edge, s0, s1, floor level) where one can walk in
    for e in edges:
        for fl in floors:
            for s0, s1 in runs(e, fl, 2.2, walk=fl):
                ground.append((e, s0, s1, fl))
    out = []; reserved = {}

    def add(e, s, w, hgt, y0, kind, seed):
        a0, a1, n = np.array(e['a0']), np.array(e['a1']), np.array(e['n'])
        t = (a1 - a0) / e['len']
        c = a0 + t * s + n * 0.035
        out.append({'c': c, 't': t, 'n': n, 'w': w, 'h': hgt, 'y0': y0, 'kind': kind, 'seed': seed})
        reserved.setdefault(id(e), []).append((s - w / 2 - 0.35, s + w / 2 + 0.35, y0, y0 + hgt))

    def free(e, s, w, y0, y1):
        return all(not (s + w / 2 > r0 and s - w / 2 < r1 and y1 > ry0 and y0 < ry1) for r0, r1, ry0, ry1 in reserved.get(id(e), []))

    def nearest_run(pt, min_len):
        best, pick = 1e9, None
        pa, pb = fr.to(pt[0], pt[1])
        P = np.array([float(pa), float(pb)])
        for e, s0, s1, fl in ground:
            if s1 - s0 < min_len:
                continue
            a0, a1, n = np.array(e['a0']), np.array(e['a1']), np.array(e['n'])
            t = (a1 - a0) / e['len']
            s = float(np.clip((P - a0) @ t, s0, s1))
            q = a0 + t * s
            if (P - q) @ n <= 0:
                continue
            d = float(np.linalg.norm(P - q))
            if d < best:
                best, pick = d, (e, s0, s1, s, fl)
        return pick

    hint = HINTS.get(h['addr'] or '', {})
    # ---- garage
    gar = []
    if 'garage' in hint:
        for g in hint['garage']:
            r = nearest_run(g['at'], g.get('w', 4.9) + 0.4)
            if r:
                gar.append((r, g.get('w', 4.9)))
    else:
        cand = sorted(((np.array(e['n']) @ sdf + 0.03 * min(s1 - s0, 10) + (0.15 if fl == floors[0] else 0), e, s0, s1, fl) for e, s0, s1, fl in ground if s1 - s0 >= 5.6), key=lambda r: -r[0])
        if cand and cand[0][0] > -0.2:
            _, e, s0, s1, fl = cand[0]
            if s1 - s0 >= 9.0:
                gar.append(((e, s0, s1, s0 + 0.55 + 2.45, fl), 4.9)); gar.append(((e, s0, s1, s0 + 0.55 + 4.9 + 0.6 + 1.25, fl), 2.5))
            else:
                gar.append(((e, s0, s1, (s0 + s1) / 2, fl), 4.9))
    for (e, s0, s1, s, fl), w in gar:
        s = float(np.clip(s, s0 + w / 2 + 0.2, s1 - w / 2 - 0.2))
        if free(e, s, w, fl - 0.1, fl + 2.15):
            add(e, s, w, 2.15, fl - 0.1, 'garage', int(rng.integers(0, 255)))
    # ---- front door
    door = None
    if 'door' in hint:
        r = nearest_run(hint['door'], 1.6)
        if r:
            door = (r[0], float(np.clip(r[3], r[1] + 0.8, r[2] - 0.8)), r[4])
    else:
        cand = sorted(((np.array(e['n']) @ sdf + 0.02 * min(s1 - s0, 6) + (0.2 if fl == floors[0] else 0), e, s0, s1, fl) for e, s0, s1, fl in ground if s1 - s0 >= 1.8), key=lambda r: -r[0])
        for _, e, s0, s1, fl in cand:
            for s in (s0 + (s1 - s0) * f for f in (0.5, 0.3, 0.7, 0.15, 0.85)):
                if s - s0 >= 0.8 and s1 - s >= 0.8 and free(e, s, 1.1, fl, fl + 2.2):
                    door = (e, s, fl); break
            if door:
                break
    if door:
        add(door[0], door[1], 1.1, 2.2, door[2], 'door', int(rng.integers(0, 255)))
    # ---- patio slider on the garden side
    cand = sorted(((np.array(e['n']) @ sdf, e, s0, s1, fl) for e, s0, s1, fl in ground if s1 - s0 >= 3.4), key=lambda r: r[0])
    for _, e, s0, s1, fl in cand[:2]:
        s = (s0 + s1) / 2
        if free(e, s, 2.4, fl, fl + 2.1):
            add(e, s, 2.4, 2.08, fl + 0.02, 'slider', int(rng.integers(0, 255)))
    # ---- windows, storey by storey
    for e in edges:
        for level, fl in enumerate(floors):
            sill, hgt = (0.92, 1.25) if level == len(floors) - 1 else (0.95, 1.2)
            for s0, s1 in runs(e, fl + sill, hgt):
                usable = (s1 - s0) - 0.9
                if usable < 0.9:
                    continue
                n = max(1, int(usable // 2.9)); bay = usable / n
                for k in range(n):
                    s = s0 + 0.45 + bay * (k + 0.5)
                    opts = [w for w in (0.9, 1.2, 1.5, 1.8, 2.4) if w <= bay - 0.55]
                    if not opts or rng.random() < 0.1:
                        continue
                    w = opts[min(len(opts) - 1, int(rng.integers(max(0, len(opts) - 3), len(opts))))]
                    if not free(e, s, w, fl + sill, fl + sill + hgt):
                        continue
                    add(e, s, w, hgt, fl + sill, 'window', int(rng.integers(0, 255)))
    return out, floors, (gmin, gmax)


def build_house(M, hi, h, src, ortho, roads, rng):
    res = h['res']; fr = res['frame']; pad = res['pad']
    ops, floors, (gmin, gmax) = openings(h, roads, rng)
    floor = floors[-1]
    roof_rgb, wall_rgb, trim_rgb = house_colours(h, src, ortho, rng)
    wc = tuple(int(v) for v in wall_rgb); tc = tuple(int(v) for v in trim_rgb); rc = tuple(int(v) for v in roof_rgb)
    c, s = fr.c, fr.s

    def W(a, b, y):
        x, z = fr.back(a, b)
        return (float(x), float(y), float(z))

    def N(na, nb, ny=0.0):
        v = np.array([na * c - nb * s, ny, na * s + nb * c]); return tuple(v / np.linalg.norm(v))

    seed = int(rng.integers(0, 255))
    # roof faces: each triangle carries the normal of its plane
    for l, t in res['roof']:
        pl = res['planes'][l]
        g = N(-pl[0], -pl[1], 1.0)
        p = [W(q[0], q[1], q[2]) for q in t]
        M.tri(p[0], p[1], p[2], g, (0, 0), (0, 0), (0, 0), rc + (seed,), (0, 0), MAT['roof'], hi)
    for q0, q1, zlo, zhi, nx, ny in res['risers']:
        n = N(nx, ny)
        mat = MAT['wall'] if float((zhi - zlo).max()) > 0.35 else MAT['trim']
        colr = (wc if mat == MAT['wall'] else tc) + (seed,)
        L = float(np.hypot(*(q1 - q0)))
        M.quad(W(q0[0], q0[1], zlo[0]), W(q1[0], q1[1], zlo[1]), W(q1[0], q1[1], zhi[1]), W(q0[0], q0[1], zhi[0]), n, (0, 0.5), (L, 0.5), (L, 0.5 + zhi[1] - zlo[1]), (0, 0.5 + zhi[0] - zlo[0]), colr, (0, 0), mat, hi)
    # fascia
    for q0, q1, z0, z1, nx, ny in res['fascia']:
        n = N(nx, ny)
        o = np.array([nx, ny]) * 0.012
        a, b = q0 + o, q1 + o
        L = float(np.hypot(*(q1 - q0)))
        M.quad(W(a[0], a[1], z0 - 0.26), W(b[0], b[1], z1 - 0.26), W(b[0], b[1], z1 + 0.03), W(a[0], a[1], z0 + 0.03), n, (0, 0), (L, 0), (L, 0.29), (0, 0.29), tc + (seed,), (0, 0), MAT['trim'], hi)
    # walls down to below the lowest ground they meet
    ring = np.asarray(res['E'].exterior.coords)
    base = float(roofs.dem_at(ring[:, 0], ring[:, 1]).min()) - 0.9
    for q0, q1, z0, z1, nx, ny, u0, u1 in res['walls']:
        n = N(nx, ny)
        M.quad(W(q0[0], q0[1], base), W(q1[0], q1[1], base), W(q1[0], q1[1], z1), W(q0[0], q0[1], z0), n,
               (u0, base - floor), (u1, base - floor), (u1, z1 - floor), (u0, z0 - floor), wc + (seed,), (0, 0), MAT['wall'], hi,
               dims=((min(z0 - base, 12.0), 0), (min(z1 - base, 12.0), 0), (0, 0), (0, 0)))    # depth below the wall top, for the shade under the eaves
    # openings
    for o in ops:
        cpt, t, n = o['c'], o['t'], o['n']
        a = cpt - t * o['w'] / 2; b = cpt + t * o['w'] / 2
        y0, y1 = o['y0'], o['y0'] + o['h']
        dim = (o['w'], o['h'])
        if o['kind'] == 'garage':
            pickc = o['seed'] / 255.0
            gcol = np.array(wc) * 0.80 if pickc < 0.6 else np.array([78, 68, 60.0]) if pickc < 0.85 else np.array([124, 88, 58.0])
            col = tuple(int(v) for v in gcol) + (o['seed'],)
        else:
            col = tc + (o['seed'],)
        # the quad runs left to right as seen from outside, so the pattern in the shader is not mirrored
        nn = N(n[0], n[1])
        pa, pb = W(a[0], a[1], y0), W(b[0], b[1], y0)
        right = np.cross((0, 1, 0), nn)                      # +u direction for an observer facing the wall
        if np.subtract(pb, pa) @ right < 0:
            a, b = b, a
        M.quad(W(a[0], a[1], y0), W(b[0], b[1], y0), W(b[0], b[1], y1), W(a[0], a[1], y1), nn, (0, 0), (o['w'], 0), (o['w'], o['h']), (0, o['h']), col, dim, MAT[o['kind']], hi)
    # chimneys
    chs = chimneys(h)
    for ch in chs:
        x, z = fr.back(ch['a'], ch['b'])
        M.box((float(x), float(z)), ch['ha'], ch['hb'], ch['base'], ch['top'], fr.th, wc, MAT['chimney'], hi, seed)
        M.box((float(x), float(z)), ch['ha'] + 0.06, ch['hb'] + 0.06, ch['top'], ch['top'] + 0.1, fr.th, tuple(int(v * 0.55) for v in wc), MAT['chimney'], hi, seed)
    info = h['info']
    cx, cz = res['E'].centroid.x, res['E'].centroid.y
    kinds = {}
    for o in ops:
        kinds[o['kind']] = kinds.get(o['kind'], 0) + 1
    storeys = max(len(floors), 2 if info['ridge'] - (floors[0] - pad) >= 6.3 and info['parts'] > 1 else 1)
    return {
        'a': h['addr'], 'id': h['id'], 'c': [round(X0 + cx, 2), round(Z0 + cz, 2)],
        'r': round(float(np.hypot(ring[:, 0] - cx, ring[:, 1] - cz).max()) + 1.0, 1),
        'ring': [round(float(v), 2) for xy in ring[:-1] for v in (X0 + xy[0], Z0 + xy[1])],
        'pad': round(pad, 2), 'y1': round(pad + info['ridge'], 2), 'eave': round(info['eave'], 2), 'ridge': round(info['ridge'], 2),
        'pitch': round(info['pitch'], 1) if info.get('pitch') else None, 'area': round(info['area'], 1), 'parts': info['parts'],
        'planes': len(res['planes']), 'pts': info['roof_pts'], 'st': storeys, 'osm_h': h['osm_h'],
        'floors': [round(f, 2) for f in floors], 'g': [round(gmin, 2), round(gmax, 2)],
        'roof': list(rc), 'wall': list(wc), 'win': kinds.get('window', 0), 'gar': kinds.get('garage', 0), 'chim': len(chs),
        'hint': bool(HINTS.get(h['addr'] or '')),
    }


def main(app_data):
    os.makedirs(os.path.join(app_data, 'detail'), exist_ok=True)
    hs = detail_recon.load()
    rng = np.random.default_rng(2403)
    # ground texture first: the roofs are textured from it
    im, H, B = detail_photo.build(hs, app_data)
    im.save(os.path.join(app_data, 'detail', 'pointer.webp'), quality=82, method=6)
    np.savez_compressed('work/detail_hmap.npz', H=H, B=B)
    ortho = np.load('work/detail_ortho.npy')
    src = np.asarray(Image.open('work/d_rgb.png').convert('RGB'))
    padz = np.array([h['res']['pad'] for h in hs])
    patch, ground = detail_terrain.build(app_data)      # the bare-earth model as it is: hillside houses have no single pad
    trees = detail_trees.build()
    F = json.load(open('work/detail_fp.json'))
    roads = [LineString(r['pts']) for r in F['r'] if r['c'] in ('residential', 'tertiary', 'secondary', 'primary', 'unclassified', 'service') and len(r['pts']) >= 2]
    M = Mesh(); houses = []
    for hi, h in enumerate(hs):
        houses.append(build_house(M, hi, h, src, ortho, roads, rng))
    pos = np.array(M.pos, np.float64)
    ymin = float(np.floor(pos[:, 1].min())) - 1.0
    hp = np.column_stack([np.clip(np.rint(pos[:, 0] * 90), 0, 65535), np.clip(np.rint(pos[:, 2] * 90), 0, 65535), np.clip(np.rint((pos[:, 1] - ymin) * 128), 0, 65535)]).astype(np.uint16)
    hn = np.column_stack([np.clip(np.rint(np.array(M.nrm) * 127), -127, 127), np.array(M.mat)[:, None]]).astype(np.int8)
    hu = np.clip(np.rint(np.array(M.uv) * 100), -32767, 32767).astype(np.int16)
    hc = np.array(M.col, np.uint8)
    dm = np.array(M.dim, np.float64)
    hd = np.column_stack([np.clip(np.rint(dm[:, 0] * 20), 0, 255), np.clip(np.rint(dm[:, 1] * 20), 0, 255), dm[:, 2] % 256, dm[:, 2] // 256]).astype(np.uint8)
    idx = np.array(M.idx, np.uint32)
    tr = trees.copy()
    tq = np.column_stack([np.rint(tr[:, 0] * 90), np.rint(tr[:, 1] * 90), np.rint(tr[:, 2] * 100), np.rint(tr[:, 3] * 100), tr[:, 4], np.rint(tr[:, 5] * 255)]).astype(np.uint16)
    meta = {
        'name': 'pointer', 'title': 'Pointer Drive, Walnut', 'origin': [X0, Z0], 'size': [EX, EZ],
        'tex': {'file': 'detail/pointer.webp', 'w': im.size[0], 'h': im.size[1]},
        'terrain': {'nx': patch['nx'], 'nz': patch['nz'], 'hmin': patch['hmin'], 'hq': patch['hq'], 'blend': [6, 46]},
        'mesh': {'xz': 1 / 90, 'y': 1 / 128, 'ymin': ymin, 'uv': 0.01, 'dim': 0.05, 'mats': MAT},
        'trees': {'xz': 1 / 90, 'h': 0.01, 'n': int(len(tq))},
        'lean': list(detail_photo.LEAN), 'houses': houses,
        'sources': {'lidar': 'USGS 3DEP LPC CA LosAngeles 2016 (LARIAC4), ~5.8 pts/m2', 'dem': 'USGS 3DEP 1 m', 'photo': 'USDA NAIP via USGS, 0.6 m',
                    'outlines': 'OpenStreetMap contributors via Overture Maps (LA County building import)', 'addresses': 'Overture Maps addresses'},
    }
    arrays = {'tv': patch['verts'], 'ti': patch['tris'], 'hp': hp.ravel(), 'hn': hn.ravel(), 'hu': hu.ravel(), 'hc': hc.ravel(), 'hd': hd.ravel(), 'hi': idx, 'tr': tq.ravel()}
    out = os.path.join(app_data, 'detail', 'pointer.bin')
    raw = write_bundle(out, meta, arrays, split=('tv', 'hp', 'hu', 'tr'))
    me = [x for x in houses if x['a'] == '2403 Pointer Drive']
    cy = me[0]['pad'] + me[0]['ridge'] if me else 300.0
    index = {'zones': [{
        'name': 'pointer', 'title': 'Pointer Drive, Walnut', 'bundle': 'detail/pointer.bin', 'rect': [X0, Z0, X0 + EX, Z0 + EZ],
        'centre': [X0 + 349.0, Z0 + 362.0, round(cy, 1)], 'houses': len(houses),
        'zh': 'Pointer Drive 精細街區', 'en': '2403 Pointer Dr, Walnut · rebuilt from lidar', 'view': [330, 56, 35],
        'facts': [['範圍', '約 %d × %d 公尺' % (EX, EZ)], ['房屋', '%d 棟，逐棟由光達點雲重建' % len(houses)],
                  ['樹木', '{:,} 棵，位置、樹高與樹冠取自光達'.format(len(tq))],
                  ['資料', 'USGS 3DEP 光達（2016）、1 公尺高程、NAIP 航照、OpenStreetMap 屋頂輪廓']],
        'desc': '以 2403 Pointer Dr 為中心的山坡住宅區。郵遞地址屬 Walnut（91789），但依行政界資料，這一帶是洛杉磯郡的非建制地區，街區東緣已進入鑽石吧市。'
                '這裡的地形改用 1 公尺光達高程，每棟房屋的屋頂由每平方公尺約 6 點的點雲分割成屋面後重建，'
                '地表貼上校正過傾斜位移的航照，樹木逐棵取自樹冠高度模型。點選任一棟房屋可看量測到的屋脊高、屋頂斜度與地面標高；'
                '門窗與車庫的位置無法從空中判讀，屬於推定。',
    }]}
    json.dump(index, open(os.path.join(app_data, 'detail', 'index.json'), 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)
    print('houses', len(houses), 'verts', len(pos), 'tris', len(idx) // 3, 'trees', len(tq), 'terrain tris', len(patch['tris']) // 3)
    mats = np.array(M.mat); tm = mats[idx[::3]]
    print('per material (verts, tris):', {k: (int((mats == v).sum()), int((tm == v).sum())) for k, v in MAT.items()})
    print('bundle raw', raw, 'gz', os.path.getsize(out), 'texture', os.path.getsize(os.path.join(app_data, 'detail', 'pointer.webp')))
    print(json.dumps(me[0])[:900] if me else 'no 2403')


if __name__ == '__main__':
    main(sys.argv[1])
