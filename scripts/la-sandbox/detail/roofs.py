"""Roof reconstruction from the USGS lidar point cloud for the houses of the Pointer Drive block.

For every mapped roof outline: segment the roof points into planes (region growing), snap them to the common pitch and
to the axes of the house, rasterise the plane labels in a frame aligned with the house, sharpen ridges / hips / valleys
analytically (lower or upper envelope of the two planes that meet), split the roof into parts wherever the surface
steps (two-storey block over a one-storey wing), then turn every face into a polygon whose edges lie on the exact
intersections of the planes.

Everything is in the local frame of detail_base.py: X east, Y(=Z south) and height in metres NAVD88.
"""
import os, sys, json, math
import numpy as np
import shapely
from shapely.geometry import Polygon, MultiPolygon, box
from shapely.geometry.polygon import orient
from scipy.spatial import cKDTree
from scipy import ndimage as ndi

CELL = 0.125          # label / height raster, metres
MARGIN = 2.0          # raster margin around the outline
OVERHANG = 0.45       # eave depth: walls stand this far inside the roof outline
SLAB = 0.14           # roof build-up thickness
LR = 0.5              # resolution of the DEM grid in lidar_grid.npz

_L = np.load('work/lidar_local.npz')
PX, PY, PZ, NRET, RET = _L['x'].astype(np.float64), _L['y'].astype(np.float64), _L['z'].astype(np.float64), _L['nret'], _L['ret']
DEM = np.load('work/lidar_grid.npz')['dem'].astype(np.float64)


def dem_at(x, y):
    fx, fy = np.asarray(x) / LR - 0.5, np.asarray(y) / LR - 0.5
    x0 = np.clip(np.floor(fx).astype(int), 0, DEM.shape[1] - 2); y0 = np.clip(np.floor(fy).astype(int), 0, DEM.shape[0] - 2)
    tx, ty = np.clip(fx - x0, 0, 1), np.clip(fy - y0, 0, 1)
    return DEM[y0, x0] * (1 - tx) * (1 - ty) + DEM[y0, x0 + 1] * tx * (1 - ty) + DEM[y0 + 1, x0] * (1 - tx) * ty + DEM[y0 + 1, x0 + 1] * tx * ty


class Frame:
    """House-aligned frame: a along the long axis, b across."""

    def __init__(self, ring):
        p = np.asarray(ring, float)
        d = np.diff(p, axis=0); ln = np.hypot(d[:, 0], d[:, 1]); ang = np.arctan2(d[:, 1], d[:, 0])
        th = math.atan2(np.sum(ln * np.sin(4 * ang)), np.sum(ln * np.cos(4 * ang))) / 4
        c, s = math.cos(th), math.sin(th)
        a, b = p[:, 0] * c + p[:, 1] * s, -p[:, 0] * s + p[:, 1] * c
        if np.ptp(b) > np.ptp(a):
            th += math.pi / 2
            c, s = math.cos(th), math.sin(th)
            a, b = p[:, 0] * c + p[:, 1] * s, -p[:, 0] * s + p[:, 1] * c
        self.th, self.c, self.s = th, c, s
        self.a0, self.b0 = a.min() - MARGIN, b.min() - MARGIN
        self.na = int(math.ceil((np.ptp(a) + 2 * MARGIN) / CELL)); self.nb = int(math.ceil((np.ptp(b) + 2 * MARGIN) / CELL))

    def to(self, x, y):
        x, y = np.asarray(x, float), np.asarray(y, float)
        return x * self.c + y * self.s - self.a0, -x * self.s + y * self.c - self.b0

    def back(self, a, b):
        a, b = np.asarray(a, float) + self.a0, np.asarray(b, float) + self.b0
        return a * self.c - b * self.s, a * self.s + b * self.c

    def poly_to(self, g):
        return shapely.transform(g, lambda q: np.column_stack(self.to(q[:, 0], q[:, 1])))

    def poly_back(self, g):
        return shapely.transform(g, lambda q: np.column_stack(self.back(q[:, 0], q[:, 1])))

    def centres(self):
        return np.meshgrid((np.arange(self.na) + 0.5) * CELL, (np.arange(self.nb) + 0.5) * CELL)


def fit_plane(p):
    """Least-squares z = al*a + be*b + ga."""
    A = np.column_stack([p[:, 0], p[:, 1], np.ones(len(p))])
    sol, *_ = np.linalg.lstsq(A, p[:, 2], rcond=None)
    return sol


def segment(pts, dist_tol=0.11, cos_tol=math.cos(math.radians(20)), min_pts=10):
    """Region growing on local normals. pts: (N,3). Returns labels (N,) with -1 for unassigned, and plane list."""
    n = len(pts)
    if n < min_pts:
        return np.full(n, -1), []
    tree = cKDTree(pts)
    k = min(10, n)
    dd, ii = tree.query(pts, k=k, distance_upper_bound=1.3)
    ok = np.isfinite(dd)
    ii = np.where(ok, ii, np.arange(n)[:, None])
    q = pts[ii]
    w = ok[..., None].astype(float)
    cnt = ok.sum(1)
    mu = (q * w).sum(1) / np.maximum(cnt, 1)[:, None]
    qc = (q - mu[:, None, :]) * w
    C = np.einsum('nki,nkj->nij', qc, qc)
    ev, evec = np.linalg.eigh(C)
    nrm = evec[:, :, 0]
    nrm *= np.sign(nrm[:, 2:3] + 1e-12)
    curv = ev[:, 0] / np.maximum(ev.sum(1), 1e-12)
    curv[cnt < 5] = 1.0
    nb2 = cKDTree(pts[:, :2]).query_ball_point(pts[:, :2], r=0.95)
    label = np.full(n, -1)
    cur = 0
    for s in np.argsort(curv):
        if label[s] != -1 or curv[s] > 0.035:
            continue
        nv = nrm[s].copy(); d0 = float(nv @ pts[s])
        region = [s]; label[s] = cur; queue = [s]; refit = 12
        while queue:
            p = queue.pop()
            for j in nb2[p]:
                if label[j] != -1:
                    continue
                if abs(nv @ pts[j] - d0) > dist_tol or abs(nrm[j] @ nv) < cos_tol:
                    continue
                label[j] = cur; region.append(j); queue.append(j)
            if len(region) >= refit:
                rp = pts[region]; m = rp.mean(0)
                _, vv = np.linalg.eigh((rp - m).T @ (rp - m))
                nv = vv[:, 0] * (1 if vv[2, 0] >= 0 else -1); d0 = float(nv @ m); refit = len(region) * 2
        if len(region) < min_pts or abs(nv[2]) < 0.5:
            label[region] = -2
        else:
            cur += 1
    label[label == -2] = -1
    planes = [fit_plane(pts[label == i]) for i in range(cur)]

    def zres(i, idx):
        pl = planes[i]
        return pts[idx, 2] - (pl[0] * pts[idx, 0] + pl[1] * pts[idx, 1] + pl[2])

    # pick up the points next to a grown region that fit its plane (crease points have blended normals)
    for _ in range(3):
        todo = np.where(label == -1)[0]
        got = 0
        for p in todo:
            best, bl = 0.13, -1
            for l in {label[j] for j in nb2[p] if label[j] >= 0}:
                r = abs(float(zres(l, np.array([p]))[0]))
                if r < best:
                    best, bl = r, l
            if bl >= 0:
                label[p] = bl; got += 1
        if not got:
            break
    # merge neighbouring regions that are one plane
    parent = list(range(cur))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    adj = set()
    for p in range(n):
        if label[p] < 0:
            continue
        for j in nb2[p]:
            if label[j] >= 0 and label[j] != label[p]:
                adj.add((min(label[p], label[j]), max(label[p], label[j])))
    for a, b in sorted(adj):
        ia, ib = np.where(label == a)[0], np.where(label == b)[0]
        if np.sqrt(np.mean(zres(a, ib) ** 2)) < 0.07 and np.sqrt(np.mean(zres(b, ia) ** 2)) < 0.07:
            parent[find(a)] = find(b)
    roots = sorted({find(i) for i in range(cur)})
    remap = {r: k for k, r in enumerate(roots)}
    label = np.array([remap[find(l)] if l >= 0 else -1 for l in label])
    planes = [fit_plane(pts[label == i]) for i in range(len(roots))]
    return label, planes


def regularise(pts, label, planes):
    """Houses are built with one roof pitch and faces square to the plan: snap the fitted planes onto that.

    A plane within 3.5 degrees of the dominant pitch and 16 degrees of a house axis is replaced by the ideal one
    (offset refitted) when that still fits its points; small planes that cannot be explained this way are noise.
    """
    slope = np.array([math.degrees(math.atan(math.hypot(pl[0], pl[1]))) for pl in planes])
    asp = np.array([math.degrees(math.atan2(pl[1], pl[0])) % 360 for pl in planes])
    cnt = np.array([(label == i).sum() for i in range(len(planes))])
    pitched = (slope > 9) & (slope < 50)
    pitch = None
    if pitched.any():
        o = np.argsort(slope[pitched]); cs = np.cumsum(cnt[pitched][o])
        pitch = float(slope[pitched][o][np.searchsorted(cs, cs[-1] / 2)])
    out, keep = [], []
    for i, pl in enumerate(planes):
        sel = label == i
        p = pts[sel]
        rms0 = float(np.sqrt(np.mean((p[:, 2] - plane_z(pl, p[:, 0], p[:, 1])) ** 2)))
        snapped = None
        if slope[i] < 4.0:                                   # flat roof
            cand = np.array([0.0, 0.0, 0.0])
        elif pitch is not None and abs(slope[i] - pitch) < 3.5:
            k = round(asp[i] / 90.0) % 4
            if abs(((asp[i] - k * 90 + 180) % 360) - 180) < 16:
                t = math.tan(math.radians(pitch)); ang = math.radians(k * 90)
                cand = np.array([t * math.cos(ang), t * math.sin(ang), 0.0])
            else:
                cand = None
        else:
            cand = None
        if cand is not None:
            cand[2] = float(np.median(p[:, 2] - (cand[0] * p[:, 0] + cand[1] * p[:, 1])))
            rms1 = float(np.sqrt(np.mean((p[:, 2] - plane_z(cand, p[:, 0], p[:, 1])) ** 2)))
            if rms1 < max(0.075, rms0 * 1.8):
                snapped = cand
        if snapped is None and cnt[i] < 22:
            continue                                         # too small to stand on its own
        out.append(snapped if snapped is not None else pl); keep.append(i)
    remap = {o: k for k, o in enumerate(keep)}
    label = np.array([remap.get(l, -1) for l in label])
    # a plane that is not square to the house and whose points sit on its regular neighbours is the average of two
    # faces across a valley or hip, not a face of its own: hand its points back
    reg = [i for i in range(len(out)) if abs(math.hypot(out[i][0], out[i][1]) - (math.tan(math.radians(pitch)) if pitch else -9)) < 1e-6
           or (out[i][0] == 0 and out[i][1] == 0)]
    if reg and len(reg) < len(out):
        tr_all = cKDTree(pts[:, :2])
        drop = []
        for i in range(len(out)):
            if i in reg:
                continue
            idx = np.where(label == i)[0]
            best = np.full(len(idx), 9.0); bl = np.full(len(idx), -1)
            for k_, p_ in enumerate(idx):
                for j in tr_all.query_ball_point(pts[p_, :2], 1.6):
                    l = label[j]
                    if l in reg:
                        r = abs(pts[p_, 2] - plane_z(out[l], pts[p_, 0], pts[p_, 1]))
                        if r < best[k_]:
                            best[k_], bl[k_] = r, l
            if (best < 0.16).mean() > 0.7:
                label[idx] = np.where(best < 0.16, bl, -1); drop.append(i)
        if drop:
            keep2 = [i for i in range(len(out)) if i not in drop]
            rm2 = {o: k for k, o in enumerate(keep2)}
            label = np.array([rm2.get(l, -1) for l in label]); out = [out[i] for i in keep2]
    # planes that became identical and touch are one plane
    n = len(out)
    parent = list(range(n))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    if n > 1:
        lp = label >= 0
        tr = cKDTree(pts[lp][:, :2]); ll = label[lp]
        prs = tr.query_pairs(0.9, output_type='ndarray')
        adj = {(min(a, b), max(a, b)) for a, b in zip(ll[prs[:, 0]], ll[prs[:, 1]]) if a != b}
        for a, b in adj:
            if abs(out[a][0] - out[b][0]) < 1e-6 and abs(out[a][1] - out[b][1]) < 1e-6 and abs(out[a][2] - out[b][2]) < 0.07:
                parent[find(a)] = find(b)
    roots = sorted({find(i) for i in range(n)})
    rm = {r: k for k, r in enumerate(roots)}
    label = np.array([rm[find(l)] if l >= 0 else -1 for l in label])
    final = []
    for r in roots:
        pl = np.array(out[r], float)
        p = pts[label == rm[r]]
        pl[2] = float(np.median(p[:, 2] - (pl[0] * p[:, 0] + pl[1] * p[:, 1])))
        final.append(pl)
    return label, final, pitch


def drop_specks(lab, n, valid, min_cells=64):
    out = lab.copy()
    for l in range(n):
        cc, k = ndi.label(lab == l)
        if k <= 1:
            continue
        sizes = ndi.sum_labels(np.ones_like(cc), cc, np.arange(1, k + 1))
        for j in np.where(sizes < min_cells)[0]:
            out[cc == j + 1] = -1
    have = (out >= 0)
    return np.where(valid, fill_nearest(out, have), lab) if have.any() else lab


def mode_filter(lab, n, valid, size=3):
    best = np.zeros(lab.shape, np.float32); out = lab.copy()
    for l in range(n):
        c = ndi.uniform_filter((lab == l).astype(np.float32), size=size, mode='nearest')
        m = c > best
        best[m] = c[m]; out[m] = l
    return np.where(valid, out, lab)


def fill_nearest(lab, have):
    """Give every cell the label of the nearest cell in `have`."""
    if have.all():
        return lab
    idx = ndi.distance_transform_edt(~have, return_distances=False, return_indices=True)
    return lab[idx[0], idx[1]]


def mask_polygon(mask):
    """Rectilinear polygon(s) of a boolean raster (frame coordinates)."""
    boxes = []
    for i in range(mask.shape[0]):
        row = mask[i]
        if not row.any():
            continue
        d = np.diff(np.concatenate([[0], row.view(np.int8), [0]]))
        for s, e in zip(np.where(d == 1)[0], np.where(d == -1)[0]):
            boxes.append(box(s * CELL, i * CELL, e * CELL, (i + 1) * CELL))
    if not boxes:
        return Polygon()
    return shapely.union_all(boxes).simplify(1e-4)


def plane_z(pl, a, b):
    return pl[0] * a + pl[1] * b + pl[2]


def simplify_profile(s, z, tol=0.02):
    """Douglas-Peucker on a height profile; returns indices kept."""
    keep = [0, len(s) - 1]
    stack = [(0, len(s) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        t = (s[i + 1:j] - s[i]) / max(s[j] - s[i], 1e-9)
        d = np.abs(z[i + 1:j] - (z[i] + t * (z[j] - z[i])))
        k = int(np.argmax(d))
        if d[k] > tol:
            k += i + 1
            keep.append(k); stack.append((i, k)); stack.append((k, j))
    return sorted(keep)


def bilin(grid, a, b):
    fa, fb = np.asarray(a) / CELL - 0.5, np.asarray(b) / CELL - 0.5
    j = np.clip(np.floor(fa).astype(int), 0, grid.shape[1] - 2); i = np.clip(np.floor(fb).astype(int), 0, grid.shape[0] - 2)
    ta, tb = np.clip(fa - j, 0, 1), np.clip(fb - i, 0, 1)
    return grid[i, j] * (1 - ta) * (1 - tb) + grid[i, j + 1] * ta * (1 - tb) + grid[i + 1, j] * (1 - ta) * tb + grid[i + 1, j + 1] * ta * tb


def rings_of(g):
    polys = [g] if g.geom_type == 'Polygon' else [q for q in getattr(g, 'geoms', []) if q.geom_type == 'Polygon']
    for q in polys:
        q = orient(q, 1.0)
        yield np.asarray(q.exterior.coords)[:-1], 1
        for h in q.interiors:
            yield np.asarray(h.coords)[:-1], -1


def part_faces(p, planes, T):
    """Roof faces of one part as polygons in the house frame: [(plane label, polygon)].

    The sharpened label raster is polygonised, its shared boundaries are simplified together (a valid coverage), then
    every vertex shared by faces that meet in a ridge, hip or valley is moved onto the true intersection of their
    planes, so adjoining faces agree in height and creases are straight.
    """
    outline = p['outline']; L = p['L']
    nb_, na_ = L.shape
    A, B = np.meshgrid((np.arange(na_) + 0.5) * CELL, (np.arange(nb_) + 0.5) * CELL)
    region = shapely.contains_xy(outline.buffer(0.5), A, B)
    if not region.any():
        return []
    Lc = np.where(region, L, -1)
    labs = [int(l) for l in np.unique(Lc) if l >= 0]
    # islands smaller than a quarter of a square metre are raster noise
    clean = Lc.copy()
    for l in labs:
        cc, k = ndi.label(Lc == l)
        if k > 1:
            sizes = ndi.sum_labels(np.ones_like(cc), cc, np.arange(1, k + 1))
            for j in np.where(sizes < 16)[0]:
                clean[cc == j + 1] = -1
    have = clean >= 0
    if not have.any():
        return []
    Lc = np.where(region, fill_nearest(clean, have), -1)
    polys, plab = [], []
    for l in [int(v) for v in np.unique(Lc) if v >= 0]:
        g = mask_polygon_raw(Lc == l)
        for q in (g.geoms if hasattr(g, 'geoms') else [g]):
            if q.geom_type == 'Polygon' and q.area > 0:
                polys.append(q); plab.append(l)
    if not polys:
        return []
    snap = lambda c: np.round(c / CELL) * CELL
    polys = [shapely.transform(shapely.segmentize(q, CELL), snap) for q in polys]
    try:
        simp = list(shapely.coverage_simplify(np.array(polys, dtype=object), 0.16))
    except Exception:                                            # noqa: BLE001 - keep the raster outlines
        simp = polys
    faces = []
    for l, q in zip(plab, simp):
        g = q.intersection(outline) if q.is_valid else q.buffer(0).intersection(outline)
        for piece in (g.geoms if hasattr(g, 'geoms') else [g]):
            if piece.geom_type == 'Polygon' and piece.area > 0.02:
                faces.append((l, orient(piece, 1.0)))
    if not faces:
        return []
    # which faces meet at each vertex
    key = lambda a, b: (round(float(a), 4), round(float(b), 4))
    inc = {}
    for l, q in faces:
        for rg, _ in rings_of(q):
            for a, b in rg:
                inc.setdefault(key(a, b), set()).add(l)
    ob = outline.boundary
    bc = np.asarray(outline.exterior.coords)
    moved = {}
    for k, ls in inc.items():
        if len(ls) < 2:
            continue
        ls = sorted(ls); lines = []
        for i in range(len(ls)):
            for j in range(i + 1, len(ls)):
                if T[ls[i], ls[j]] in (1, 2):
                    d = planes[ls[i]] - planes[ls[j]]
                    nn = math.hypot(d[0], d[1])
                    if nn > 0.08:
                        lines.append((d[0] / nn, d[1] / nn, d[2] / nn))
        if not lines:
            continue
        x = np.array(k)
        if ob.distance(shapely.Point(k)) < 1e-3:
            # stay on the roof edge: slide along it to the crease
            dseg = [shapely.LineString([bc[i], bc[i + 1]]).distance(shapely.Point(k)) for i in range(len(bc) - 1)]
            i = int(np.argmin(dseg)); t = bc[i + 1] - bc[i]; t = t / max(np.hypot(*t), 1e-9)
            n0 = lines[0]
            den = n0[0] * t[0] + n0[1] * t[1]
            if abs(den) > 0.25:
                sft = -(n0[0] * x[0] + n0[1] * x[1] + n0[2]) / den
                if abs(sft) < 0.6:
                    moved[k] = tuple(x + sft * t)
            continue
        Nn = np.array([[a_, b_] for a_, b_, _ in lines]); cc_ = np.array([c_ for _, _, c_ in lines])
        if len(lines) == 1:
            new = x - (Nn[0] @ x + cc_[0]) * Nn[0]
        else:
            M2 = Nn.T @ Nn
            if np.linalg.cond(M2) > 60:
                new = x - (Nn[0] @ x + cc_[0]) * Nn[0]
            else:
                new = np.linalg.solve(M2, -Nn.T @ cc_)
        if np.hypot(*(new - x)) < 0.6:
            moved[k] = (float(new[0]), float(new[1]))

    def remap(q, table):
        def f(c):
            out = c.copy()
            for i in range(len(c)):
                v = table.get(key(c[i, 0], c[i, 1]))
                if v is not None:
                    out[i] = v
            return out
        return shapely.transform(q, f)
    out = []
    bad = set()
    for l, q in faces:
        r = remap(q, moved)
        if not r.is_valid or r.area < 0.5 * q.area:
            for rg, _ in rings_of(q):
                for a, b in rg:
                    bad.add(key(a, b))
    if bad:
        for k in bad:
            moved.pop(k, None)
    for l, q in faces:
        r = remap(q, moved)
        if r.is_valid and r.area > 0.02:
            out.append((l, orient(r, 1.0)))
        elif q.is_valid:
            out.append((l, q))
    return out


def mask_polygon_raw(mask):
    """Union of the raster cells, vertices left on the grid lines."""
    boxes = []
    for i in range(mask.shape[0]):
        row = mask[i]
        if not row.any():
            continue
        d = np.diff(np.concatenate([[0], row.view(np.int8), [0]]))
        for s_, e_ in zip(np.where(d == 1)[0], np.where(d == -1)[0]):
            boxes.append(box(s_ * CELL, i * CELL, e_ * CELL, (i + 1) * CELL))
    return shapely.union_all(boxes) if boxes else Polygon()


def reconstruct(ring, debug=None):
    E = Polygon(ring)
    if not E.is_valid:
        E = E.buffer(0)
    fr = Frame(np.asarray(E.exterior.coords))
    Ef = fr.poly_to(E)
    # ---- points
    x0, y0, x1, y1 = E.bounds
    m = (PX > x0 - 3) & (PX < x1 + 3) & (PY > y0 - 3) & (PY < y1 + 3)
    px, py, pz, pn, pr = PX[m], PY[m], PZ[m], NRET[m], RET[m]
    near = shapely.contains_xy(E.buffer(1.5), px, py)
    px, py, pz, pn, pr = px[near], py[near], pz[near], pn[near], pr[near]
    hag = pz - dem_at(px, py)
    pa, pb = fr.to(px, py)
    # the roof is what the last return of each pulse hit; earlier returns are canopy over it
    high = (hag > 1.8) & (pr == pn)
    pts = np.column_stack([pa[high], pb[high], pz[high]])
    label, planes = segment(pts)
    A, B = fr.centres()
    inside = shapely.contains_xy(Ef, A, B)
    pad = float(np.median(dem_at(*fr.back(A[inside], B[inside])))) if inside.any() else float(dem_at(E.centroid.x, E.centroid.y))
    info = {'planes': len(planes), 'roof_pts': int(high.sum()), 'unassigned': int((label < 0).sum()), 'pad': pad}
    if not planes:
        return None, info
    # drop planes that are canopy rather than roof (mostly multi-return) or implausibly steep
    pnh = pn[high]
    keep = []
    for i, pl in enumerate(planes):
        sel = label == i
        slope = math.hypot(pl[0], pl[1])
        if sel.sum() < 10 or slope > 1.8 or (pnh[sel] > 1).mean() > 0.55:
            continue
        keep.append(i)
    remap = {o: k for k, o in enumerate(keep)}
    label = np.array([remap.get(l, -1) for l in label]); planes = [planes[i] for i in keep]
    if not planes:
        return None, info
    label, planes, pitch = regularise(pts, label, planes)
    info['pitch'] = pitch
    n = len(planes)
    if not n:
        return None, info
    # ---- label raster
    lp = label >= 0
    d, i = cKDTree(pts[lp][:, :2]).query(np.column_stack([A.ravel(), B.ravel()]), distance_upper_bound=0.8)
    lab = np.where(np.isfinite(d), label[lp][np.minimum(i, lp.sum() - 1)], -1).reshape(A.shape)
    lab[~inside] = -1
    # open ground inside the outline (courtyards, or an outline that no longer matches the building)
    low = hag < 0.8
    high_any = hag > 1.8
    if low.any():
        dl, _ = cKDTree(np.column_stack([pa[low], pb[low]])).query(np.column_stack([A.ravel(), B.ravel()]), distance_upper_bound=0.45)
        dh, _ = cKDTree(pts[:, :2]).query(np.column_stack([A.ravel(), B.ravel()]), distance_upper_bound=0.9)
        open_ground = (np.isfinite(dl) & ~np.isfinite(dh)).reshape(A.shape) & inside
    else:
        open_ground = np.zeros_like(inside)
    info['open_frac'] = float(open_ground.sum() / max(inside.sum(), 1))
    have = lab >= 0
    if not have.any():
        return None, info
    lab_in = fill_nearest(lab, have)
    lab_in = mode_filter(lab_in, n, inside, 3)
    lab_in = mode_filter(lab_in, n, inside, 3)
    lab_in = drop_specks(lab_in, n, np.ones_like(inside))
    labm = np.where(inside, lab_in, -1)
    # ---- how do neighbouring planes meet: 1 convex (ridge, hip), 2 concave (valley), 3 step, 0 unrelated
    Z = np.stack([plane_z(pl, A, B) for pl in planes])
    T = np.zeros((n, n), np.int8)
    pairs = {}
    for da, db in ((0, 1), (1, 0)):
        l0 = labm[:labm.shape[0] - db, :labm.shape[1] - da]; l1 = labm[db:, da:]
        mm = (l0 >= 0) & (l1 >= 0) & (l0 != l1)
        ii, jj = np.where(mm)
        for a_, b_, i_, j_ in zip(l0[mm], l1[mm], ii, jj):
            pairs.setdefault((min(a_, b_), max(a_, b_)), []).append((i_, j_))
    plog = []
    for (a_, b_), cells in pairs.items():
        if len(cells) < 4:
            continue
        ci = np.array(cells)
        dz = np.abs(Z[a_][ci[:, 0], ci[:, 1]] - Z[b_][ci[:, 0], ci[:, 1]])
        ma, mb = labm == a_, labm == b_
        st = np.ones((11, 11), bool)
        na_ = ma & ndi.binary_dilation(mb, st); nb_ = mb & ndi.binary_dilation(ma, st)
        sa = float(np.mean((Z[b_] - Z[a_])[na_])) if na_.any() else 0.0
        sb = float(np.mean((Z[a_] - Z[b_])[nb_])) if nb_.any() else 0.0
        if np.median(dz) > 0.4:
            T[a_, b_] = T[b_, a_] = 3
        elif sa > 0.04 and sb > 0.04:
            T[a_, b_] = T[b_, a_] = 1
        elif sa < -0.04 and sb < -0.04:
            T[a_, b_] = T[b_, a_] = 2
        elif np.median(dz) > 0.2:
            T[a_, b_] = T[b_, a_] = 3
        plog.append((int(a_), int(b_), len(cells), round(float(np.median(dz)), 2), round(sa, 2), round(sb, 2), int(T[a_, b_])))
    info['pairs'] = plog
    info['plane_tab'] = [(i, int((label == i).sum()), round(math.degrees(math.atan(math.hypot(pl[0], pl[1]))), 1),
                          round(math.degrees(math.atan2(pl[1], pl[0])) % 360), round(float(np.mean(pts[label == i][:, 2])) - pad, 2),
                          round(float(np.sqrt(np.mean((pts[label == i][:, 2] - plane_z(pl, pts[label == i][:, 0], pts[label == i][:, 1])) ** 2))), 3),
                          int((labm == i).sum() * CELL * CELL)) for i, pl in enumerate(planes)]
    # ---- parts: planes joined by a continuous crease
    parent = list(range(n))

    def find(a_):
        while parent[a_] != a_:
            parent[a_] = parent[parent[a_]]; a_ = parent[a_]
        return a_
    for (a_, b_), cells in pairs.items():
        if len(cells) >= 4 and T[a_, b_] != 3:
            parent[find(a_)] = find(b_)
    groups = {}
    for l in range(n):
        groups.setdefault(find(l), []).append(l)
    part_of = np.zeros(n, int)
    glist = []
    for k, (_, ls) in enumerate(sorted(groups.items(), key=lambda kv: -sum((labm == l).sum() for l in kv[1]))):
        for l in ls:
            part_of[l] = k
        glist.append(ls)
    pmap = np.where(labm >= 0, part_of[np.maximum(labm, 0)], -1)
    # parts ordered from the highest; tidy the stepped boundaries between them in the house axes
    heights = [float(np.mean(np.concatenate([Z[l][labm == l] for l in ls]))) if any((labm == l).any() for l in ls) else -1e9 for ls in glist]
    order = list(np.argsort(heights)[::-1])
    if len(glist) > 1:
        taken = np.zeros_like(inside); newp = np.full(pmap.shape, -1)
        st = np.ones((5, 5), bool)
        for k in order:
            mk = pmap == k
            mk = ndi.binary_closing(ndi.binary_opening(mk, st), st) & inside & ~taken
            newp[mk] = k; taken |= mk
        newp = fill_nearest(newp, newp >= 0) if (newp >= 0).any() else pmap
        pmap = np.where(inside, newp, -1)
    parts = []
    zroof = np.full(A.shape, -1e9)
    for k in order:
        ls = glist[k]
        mk = pmap == k
        area = mk.sum() * CELL * CELL
        if area < 2.0:
            continue
        # this part's planes extended over the whole raster, creases sharpened as envelopes
        own = np.isin(labm, ls) & mk
        if not own.any():
            continue
        Lp = fill_nearest(np.where(own, labm, -1), own)
        for _ in range(3):
            present = [l for l in ls if (Lp == l).any()]
            if len(present) < 2:
                break
            D = np.stack([ndi.distance_transform_edt(Lp != l) * CELL for l in present])
            idx = np.searchsorted(present, Lp)
            np.put_along_axis(D, idx[None], np.inf, 0)
            j = np.argmin(D, 0); dmin = np.take_along_axis(D, j[None], 0)[0]
            other = np.array(present)[j]
            zo = np.take_along_axis(Z, Lp[None], 0)[0]; zj = np.take_along_axis(Z, other[None], 0)[0]
            t = T[Lp, other]
            sw = (dmin < 1.5) & (((t == 1) & (zj < zo - 1e-4)) | ((t == 2) & (zj > zo + 1e-4)))
            if not sw.any():
                break
            Lp = np.where(sw, other, Lp)
        zf = np.take_along_axis(Z, Lp[None], 0)[0]
        # outline: the mapped roof edge where the part reaches it, raster steps inside
        if len(glist) == 1:
            outline = Ef
        else:
            grow = mk | (ndi.binary_dilation(mk, np.ones((5, 5), bool)) & ~inside)
            outline = mask_polygon(grow).intersection(Ef)
            higher = [p['outline'] for p in parts]
            if higher:
                under = outline.buffer(OVERHANG + 0.15, join_style='mitre').intersection(shapely.union_all(higher))
                outline = shapely.union_all([outline, under]).buffer(0)
        if outline.is_empty:
            continue
        if outline.geom_type != 'Polygon':
            outline = max(outline.geoms, key=lambda g_: g_.area) if hasattr(outline, 'geoms') else outline
        if len(glist) > 1:
            # raster steps of a few centimetres along the internal boundaries would become slivers of wall
            sm = outline.simplify(0.2, preserve_topology=True)
            if sm.is_valid and not sm.is_empty and sm.geom_type == 'Polygon':
                outline = sm
        parts.append({'k': int(k), 'labels': ls, 'outline': outline, 'z': zf, 'L': Lp, 'mask': mk})
        zroof = np.where(mk, np.maximum(zroof, zf), zroof)
    if not parts:
        return None, info
    # ---- meshes: one polygon per roof face, creases on the exact intersection of the two planes
    roof, risers, fascia, walls, edges = [], [], [], [], []
    for p in parts:
        shapely.prepare(p['outline'])
        p['faces'] = part_faces(p, planes, T)

    def covered(p, m_, z_):
        """Is this point of part p's edge buried under another part's roof?"""
        pt = shapely.Point(m_[0], m_[1])
        for o in parts:
            if o is p or not o['outline'].contains(pt):
                continue
            if o['outline'].exterior.distance(pt) > 0.1 and bilin(o['z'], m_[0], m_[1]) > z_ - 0.05:
                return True
        return False
    for p in parts:
        faces = p['faces']
        ptri = []
        ob = p['outline'].boundary
        edge_use = {}
        for l, poly in faces:
            pl = planes[l]
            for tt in shapely.constrained_delaunay_triangles(poly).geoms:
                c = np.asarray(tt.exterior.coords)[:3]
                ptri.append((l, np.column_stack([c, plane_z(pl, c[:, 0], c[:, 1])])))
            for rg, _ in rings_of(poly):
                m_ = len(rg)
                for e in range(m_):
                    a0, a1 = rg[e], rg[(e + 1) % m_]
                    ln = float(np.hypot(*(a1 - a0)))
                    if ln < 1e-4:
                        continue
                    k0, k1 = (round(a0[0], 3), round(a0[1], 3)), (round(a1[0], 3), round(a1[1], 3))
                    edge_use.setdefault((min(k0, k1), max(k0, k1)), []).append((l, a0, a1))
                    mid = (a0 + a1) / 2
                    if ln >= 0.12 and ob.distance(shapely.Point(mid[0], mid[1])) < 2e-3:
                        z0, z1 = plane_z(pl, a0[0], a0[1]), plane_z(pl, a1[0], a1[1])
                        if len(parts) > 1 and covered(p, mid, (z0 + z1) / 2 - 0.2):
                            continue
                        fascia.append((a0, a1, z0, z1, (a1 - a0)[1] / ln, -(a1 - a0)[0] / ln))
        # a vertical face wherever two roof faces meet at different heights
        for (k0, k1), use in edge_use.items():
            if len(use) != 2:
                continue
            (la, a0, a1), (lb, _, _) = use
            za = plane_z(planes[la], np.array([a0[0], a1[0]]), np.array([a0[1], a1[1]]))
            zb = plane_z(planes[lb], np.array([a0[0], a1[0]]), np.array([a0[1], a1[1]]))
            if np.abs(za - zb).max() < 0.05:
                continue
            ln = float(np.hypot(*(a1 - a0)))
            nx, ny = (a1 - a0)[1] / ln, -(a1 - a0)[0] / ln          # outward for face a (CCW ring): towards face b
            if (za - zb).mean() < 0:
                nx, ny = -nx, -ny                                   # the riser shows on the side of the lower face
            risers.append((a0, a1, np.minimum(za, zb), np.maximum(za, zb), nx, ny))
        p['ptri'] = ptri
        roof += ptri
        # walls: the outline pulled in by the eave depth; their tops follow the faces above them
        wp = p['outline'].buffer(-OVERHANG, join_style='mitre', mitre_limit=4)
        if wp.is_empty or wp.area < 1.0:
            wp = p['outline'].buffer(-0.08, join_style='mitre')
        for rg, sign in rings_of(wp):
            m_ = len(rg); run = 0.0
            for e in range(m_):
                a0, a1 = rg[e], rg[(e + 1) % m_]
                ln = float(np.hypot(*(a1 - a0)))
                if ln < 0.05:
                    continue
                t = (a1 - a0) / ln
                line = shapely.LineString([a0, a1])
                segs = []
                for l, poly in faces:
                    g = line.intersection(poly)
                    for q in (g.geoms if hasattr(g, 'geoms') else [g]):
                        if q.geom_type != 'LineString' or q.length < 1e-3:
                            continue
                        c = np.asarray(q.coords)
                        s0, s1 = float((c[0] - a0) @ t), float((c[-1] - a0) @ t)
                        if s0 > s1:
                            s0, s1 = s1, s0
                        segs.append((s0, s1, l))
                segs.sort()
                if not segs:                                        # numerical corner case: fall back to the raster
                    zz = bilin(p['z'], np.array([a0[0], a1[0]]), np.array([a0[1], a1[1]])) - SLAB
                    segs_z = [(0.0, ln, float(zz[0]), float(zz[1]))]
                else:
                    segs_z = []
                    for s0, s1, l in segs:
                        q0, q1 = a0 + t * s0, a0 + t * s1
                        segs_z.append((s0, s1, float(plane_z(planes[l], q0[0], q0[1])) - SLAB, float(plane_z(planes[l], q1[0], q1[1])) - SLAB))
                nx, ny = (a1 - a0)[1] / ln, -(a1 - a0)[0] / ln
                ss, tops = [], []
                for s0, s1, z0, z1 in segs_z:
                    ss += [s0, s1]; tops += [z0, z1]
                # join the pieces whose tops run on in one line, so a wall is a handful of quads
                prof = []                                           # runs of (s, z) without a jump
                for s0, s1, z0, z1 in segs_z:
                    if prof and abs(prof[-1][-1][0] - s0) < 0.02 and abs(prof[-1][-1][1] - z0) < 0.04:
                        prof[-1].append((s1, z1))
                    else:
                        prof.append([(s0, z0), (s1, z1)])
                for pr_ in prof:
                    sa = np.array([v[0] for v in pr_]); za = np.array([v[1] for v in pr_])
                    kp = simplify_profile(sa, za, 0.03)
                    for i0, i1 in zip(kp[:-1], kp[1:]):
                        if sa[i1] - sa[i0] < 0.02:
                            continue
                        q0, q1 = a0 + t * sa[i0], a0 + t * sa[i1]
                        if len(parts) > 1 and covered(p, (q0 + q1) / 2, max(za[i0], za[i1])):
                            continue
                        walls.append((q0, q1, float(za[i0]), float(za[i1]), nx, ny, run + float(sa[i0]), run + float(sa[i1])))
                edges.append({'part': p['k'], 'a0': a0.tolist(), 'a1': a1.tolist(), 'n': [nx, ny], 'len': ln, 'run': run, 's': ss, 'top': tops})
                run += ln
    eave = min(float(np.percentile(bilin(p['z'], *np.asarray(p['outline'].exterior.coords).T[:2]), 20)) for p in parts)
    ridge = max(float(p['z'][p['mask']].max()) for p in parts if p['mask'].any())
    info.update({'parts': len(parts), 'eave': eave - pad, 'ridge': ridge - pad, 'area': E.area,
                 'tris': len(roof), 'faces': int(sum(len(p['faces']) for p in parts))})
    res = {'frame': fr, 'E': E, 'Ef': Ef, 'parts': parts, 'planes': planes, 'roof': roof, 'risers': risers, 'fascia': fascia, 'walls': walls, 'edges': edges,
           'zroof': zroof, 'pad': pad, 'labm': labm, 'pmap': pmap, 'pts': pts, 'label': label, 'inside': inside,
           'low': np.column_stack([pa[low], pb[low], pz[low]]), 'T': T}
    return res, info


def debug_image(res, name, scale=6):
    from PIL import Image
    fr = res['frame']
    lab = res['labm']
    rng = np.random.default_rng(7)
    pal = (rng.random((256, 3)) * 200 + 55).astype(np.uint8)
    img = np.zeros(lab.shape + (3,), np.uint8) + 25
    # final labels of each part (after sharpening)
    for p in res['parts']:
        m_ = p['mask']
        img[m_] = pal[(p['L'][m_] * 7 + 3) % 256]
    z = res['zroof'].copy(); z[z < -1e8] = res['pad']
    gy, gx = np.gradient(z, CELL)
    sh = np.clip((gx * 0.5 + gy * 0.5 + 0.7) / np.sqrt(gx * gx + gy * gy + 1), 0, 1)
    hs = (np.clip(sh * 1.1, 0, 1) * 255).astype(np.uint8)
    hs = np.stack([hs, hs, hs], -1); hs[~res['inside']] = 25
    # raw points coloured by height
    raw = np.zeros_like(img) + 25
    pt = res['pts']
    ii = np.clip((pt[:, 1] / CELL).astype(int), 0, lab.shape[0] - 1); jj = np.clip((pt[:, 0] / CELL).astype(int), 0, lab.shape[1] - 1)
    t = np.clip((pt[:, 2] - res['pad'] - 2) / 7, 0, 1)
    colr = np.stack([255 * t, 255 * (1 - np.abs(t - 0.5) * 2), 255 * (1 - t)], -1).astype(np.uint8)
    colr[res['label'] < 0] = (255, 255, 255)
    for di in (0, 1):
        for dj in (0, 1):
            raw[np.clip(ii + di, 0, lab.shape[0] - 1), np.clip(jj + dj, 0, lab.shape[1] - 1)] = colr
    # the aerial photo in the same frame
    ph = np.asarray(Image.open('work/d_rgb.png').convert('RGB'))
    A, B = fr.centres()
    X, Y = fr.back(A, B)
    ph = ph[np.clip((Y / 0.25).astype(int), 0, ph.shape[0] - 1), np.clip((X / 0.25).astype(int), 0, ph.shape[1] - 1)]
    out = np.concatenate([ph, raw, img, hs], 1)
    im = Image.fromarray(out).resize((out.shape[1] * scale // 2, out.shape[0] * scale // 2), Image.NEAREST)
    from PIL import ImageDraw
    d = ImageDraw.Draw(im)
    k = scale / 2 / CELL
    for pn_ in range(4):
        ox = pn_ * lab.shape[1] * scale // 2
        for p in res['parts']:
            for rg, _ in rings_of(p['outline']):
                d.line([(ox + a * k, b * k) for a, b in np.vstack([rg, rg[:1]])], fill=(255, 230, 0) if pn_ < 2 else (0, 0, 0), width=1)
    ox = 3 * lab.shape[1] * scale // 2
    for p in res['parts']:
        for l, q in p.get('faces', []):
            for rg, _ in rings_of(q):
                d.line([(ox + a * k, b * k) for a, b in np.vstack([rg, rg[:1]])], fill=(255, 40, 40), width=1)
    im.save(name)


if __name__ == '__main__':
    F = json.load(open('work/detail_fp.json'))
    want = sys.argv[1:] or None
    for bi, b in enumerate(F['b']):
        ring = b['ring']
        P = Polygon(ring)
        Pb = P.buffer(8); shapely.prepare(Pb)
        addr = [a['n'] for a in F['a'] if abs(a['x'] - P.centroid.x) < 60 and abs(a['z'] - P.centroid.y) < 60 and Pb.contains(shapely.Point(a['x'], a['z']))]
        tag = addr[0] if addr else f'#{bi}'
        if want and not any(w in tag for w in want):
            continue
        res, info = reconstruct(ring)
        print(tag, {k: (round(v, 2) if isinstance(v, float) else v) for k, v in info.items() if k not in ('pairs', 'plane_tab')})
        if want:
            print(' planes (id, pts, slope, aspect, mean height, rms, cells m2):')
            for r in info.get('plane_tab', []): print('  ', r)
            print(' pairs (a, b, contact, median dz, sa, sb, type):')
            for r in info.get('pairs', []): print('  ', r)
        if res and want:
            debug_image(res, f"work/roof_{tag.split()[0]}{'_' + tag.split()[1][:3] if len(tag.split()) > 1 else ''}.png", scale=int(os.environ.get('SCALE', 6)))
