import os
"""Clip the TINs into render sections, add skirts, write data/terrain.bin."""
import sys, time, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
from bundle import write_bundle
t0 = time.time()
HQ, HOFF = 0.0625, 500.0          # height quantum (m) and offset
NSX, NSZ = 8, 5                    # inner sections
def load_tin(name):
    W, H = map(int, open(f'work/{name}.txt').read().split())
    g = np.fromfile(f'work/{name}.f32', np.float32).reshape(H, W)
    c = np.fromfile(f'work/{name}.coords.u32', np.uint32).reshape(-1, 2).astype(np.int64)
    t = np.fromfile(f'work/{name}.tris.u32', np.uint32).reshape(-1, 3).astype(np.int64)
    h = g[c[:, 1], c[:, 0]].astype(np.float64)
    return W, H, c.astype(np.float64), t, h
def clip_poly(poly, axis, val, keep_less):
    out = []; n = len(poly)
    for i in range(n):
        P = poly[i]; Q = poly[(i+1) % n]
        pin = (P[axis] <= val) if keep_less else (P[axis] >= val)
        qin = (Q[axis] <= val) if keep_less else (Q[axis] >= val)
        if pin: out.append(P)
        if pin != qin:
            A, B = (P, Q) if (P[0], P[1]) < (Q[0], Q[1]) else (Q, P)
            t = (val - A[axis])/(B[axis]-A[axis])
            I = [A[0]+t*(B[0]-A[0]), A[1]+t*(B[1]-A[1]), A[2]+t*(B[2]-A[2])]
            I[axis] = val
            I = tuple(I)
            if not out or out[-1] != I: out.append(I)
    if len(out) > 1 and out[0] == out[-1]: out.pop()
    return out
def clip_rect(poly, x0, x1, y0, y1):
    for axis, val, less in ((0, x0, False), (0, x1, True), (1, y0, False), (1, y1, True)):
        poly = clip_poly(poly, axis, val, less)
        if len(poly) < 3: return []
    return poly
def fan(poly, out):
    for i in range(1, len(poly)-1):
        a, b, c = poly[0], poly[i], poly[i+1]
        if abs((b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])) > 1e-9:
            out.append((a, b, c))
def build_mesh(soup, unit_scale, skirt_edges_fn, skirt_drop):
    """soup: float array (T,3,3) of (x,z,h) in section-local metres. Returns verts(uint16 N,3), tris."""
    xq = np.rint(soup[:, :, 0]*unit_scale).astype(np.int64); zq = np.rint(soup[:, :, 1]*unit_scale).astype(np.int64)
    hq = np.clip(np.rint((soup[:, :, 2]+HOFF)/HQ), 0, 65535).astype(np.int64)
    assert xq.min() >= 0 and zq.min() >= 0 and xq.max() < 65536 and zq.max() < 65536, (xq.min(), xq.max(), zq.min(), zq.max())
    key = (zq << 16 | xq).ravel()
    uk, first, inv = np.unique(key, return_index=True, return_inverse=True)
    verts = np.stack([xq.ravel()[first], zq.ravel()[first], hq.ravel()[first]], 1)
    tris = inv.reshape(-1, 3)
    ok = (tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 2])
    tris = tris[ok]
    tris = tris[np.argsort(tris.min(1), kind='stable')]
    # skirts
    extra_v = []; extra_t = []
    if skirt_edges_fn is not None:
        e = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
        m = skirt_edges_fn(verts[e[:, 0]], verts[e[:, 1]])
        e = e[m]
        if len(e):
            ids = np.unique(e); remap = {int(i): len(verts)+k for k, i in enumerate(ids)}
            sv = verts[ids].copy(); sv[:, 2] = np.maximum(0, sv[:, 2] - int(skirt_drop/HQ)); extra_v = sv
            for a, b in e:
                a = int(a); b = int(b); a2 = remap[a]; b2 = remap[b]
                extra_t += [(a, b, b2), (a, b2, a2), (b, a, a2), (b, a2, b2)]
    if len(extra_v):
        verts = np.concatenate([verts, extra_v]); tris = np.concatenate([tris, np.asarray(extra_t, np.int64)])
    return verts.astype(np.uint16), tris
arrays = {}; meta = {'hq': HQ, 'hoff': HOFF, 'sections': []}
# ------------------------------------------------------------------ inner
W, H, c, t, h = load_tin('tin_inner'); RES = 32.0
SXN, SYN = (W-1)//NSX, (H-1)//NSZ
print('inner grid', W, H, 'section nodes', SXN, SYN, 'tris', len(t))
tx = c[t, 0]; ty = c[t, 1]
sx0 = np.floor(tx.min(1)/SXN).astype(int); sx1 = np.ceil(tx.max(1)/SXN).astype(int)-1
sy0 = np.floor(ty.min(1)/SYN).astype(int); sy1 = np.ceil(ty.max(1)/SYN).astype(int)-1
sx0 = np.clip(sx0, 0, NSX-1); sx1 = np.clip(sx1, 0, NSX-1); sy0 = np.clip(sy0, 0, NSZ-1); sy1 = np.clip(sy1, 0, NSZ-1)
single = (sx0 == sx1) & (sy0 == sy1)
print('straddlers', int((~single).sum()))
clipped = {}
for ti in np.nonzero(~single)[0]:
    tri = t[ti]; poly = [(c[v, 0], c[v, 1], h[v]) for v in tri]
    for sx in range(sx0[ti], sx1[ti]+1):
        for sy in range(sy0[ti], sy1[ti]+1):
            p = clip_rect(poly, sx*SXN, (sx+1)*SXN, sy*SYN, (sy+1)*SYN)
            if len(p) >= 3: fan(p, clipped.setdefault((sx, sy), []))
nv = nt = 0
for sy in range(NSZ):
    for sx in range(NSX):
        m = single & (sx0 == sx) & (sy0 == sy)
        tt = t[m]
        soup = np.stack([c[tt, 0], c[tt, 1], h[tt]], 2)            # (T,3,3) grid x, grid y, h
        if (sx, sy) in clipped: soup = np.concatenate([soup, np.asarray(clipped[(sx, sy)], np.float64)])
        soup = soup.copy(); soup[:, :, 0] = (soup[:, :, 0]-sx*SXN)*RES; soup[:, :, 1] = (soup[:, :, 1]-sy*SYN)*RES
        mx, mz = SXN*RES*2, SYN*RES*2      # quantised extents (0.5 m units)
        def edges(a, b, sx=sx, sy=sy, mx=mx, mz=mz):
            m = np.zeros(len(a), bool)
            if sx == 0: m |= (a[:, 0] == 0) & (b[:, 0] == 0)
            if sx == NSX-1: m |= (a[:, 0] == mx) & (b[:, 0] == mx)
            if sy == 0: m |= (a[:, 1] == 0) & (b[:, 1] == 0)
            if sy == NSZ-1: m |= (a[:, 1] == mz) & (b[:, 1] == mz)
            return m
        verts, tris = build_mesh(soup, 2.0, edges, 400.0)
        k = f's{sx}_{sy}'
        arrays[k+'v'] = verts
        arrays[k+'i'] = tris.astype(np.uint16 if len(verts) <= 65536 else np.uint32)
        hh = verts[:, 2]*HQ-HOFF
        meta['sections'].append({'k': k, 'sx': sx, 'sz': sy, 'x0': XMIN+sx*SXN*RES, 'z0': -NMAX+sy*SYN*RES, 'w': SXN*RES, 'd': SYN*RES,
                                 'unit': 0.5, 'ymin': float(hh.min()), 'ymax': float(hh.max())})
        nv += len(verts); nt += len(tris)
print('inner sections verts', nv, 'tris', nt, time.time()-t0)
# ------------------------------------------------------------------ outer
W, H, c, t, h = load_tin('tin_outer'); RES = 250.0
ix0, ix1 = (XMIN-OXMIN)/RES, (XMAX-OXMIN)/RES; iy0, iy1 = (ONMAX-NMAX)/RES, (ONMAX-NMIN)/RES
tx = c[t, 0]; ty = c[t, 1]
inside = (tx.min(1) >= ix0) & (tx.max(1) <= ix1) & (ty.min(1) >= iy0) & (ty.max(1) <= iy1)
outside = (tx.max(1) <= ix0) | (tx.min(1) >= ix1) | (ty.max(1) <= iy0) | (ty.min(1) >= iy1)
keep = t[outside]; soup = [np.stack([c[keep, 0], c[keep, 1], h[keep]], 2)]
cl = []
regions = [(0, ix0, 0, H-1), (ix1, W-1, 0, H-1), (ix0, ix1, 0, iy0), (ix0, ix1, iy1, H-1)]
for ti in np.nonzero(~inside & ~outside)[0]:
    poly = [(c[v, 0], c[v, 1], h[v]) for v in t[ti]]
    for (a, b, d, e) in regions:
        p = clip_rect(poly, a, b, d, e)
        if len(p) >= 3: fan(p, cl)
soup.append(np.asarray(cl, np.float64)); soup = np.concatenate(soup)
soup[:, :, 0] *= RES; soup[:, :, 1] *= RES
qx0, qx1, qy0, qy1 = [int(round(v*RES*0.1)) for v in (ix0, ix1, iy0, iy1)]
def oedges(a, b):
    inx = lambda v: (v[:, 0] >= qx0) & (v[:, 0] <= qx1); iny = lambda v: (v[:, 1] >= qy0) & (v[:, 1] <= qy1)
    m = ((a[:, 0] == qx0) & (b[:, 0] == qx0) | (a[:, 0] == qx1) & (b[:, 0] == qx1)) & iny(a) & iny(b)
    m |= ((a[:, 1] == qy0) & (b[:, 1] == qy0) | (a[:, 1] == qy1) & (b[:, 1] == qy1)) & inx(a) & inx(b)
    return m
verts, tris = build_mesh(soup, 0.1, oedges, 700.0)
arrays['outerv'] = verts; arrays['outeri'] = tris.astype(np.uint32)
hh = verts[:, 2]*HQ-HOFF
meta['outer'] = {'k': 'outer', 'x0': OXMIN, 'z0': -ONMAX, 'w': OXMAX-OXMIN, 'd': ONMAX-ONMIN, 'unit': 10.0, 'ymin': float(hh.min()), 'ymax': float(hh.max())}
meta['inner'] = {'xmin': XMIN, 'xmax': XMAX, 'zmin': -NMAX, 'zmax': -NMIN, 'nsx': NSX, 'nsz': NSZ}
print('outer verts', len(verts), 'tris', len(tris), time.time()-t0)
raw = write_bundle('out/data/terrain.bin', meta, arrays)
import os; print('terrain.bin raw', raw, 'gz', os.path.getsize('out/data/terrain.bin'))
