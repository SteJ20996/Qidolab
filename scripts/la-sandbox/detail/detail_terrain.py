"""1 m lidar terrain patch for the Pointer Drive block, blended into the sandbox terrain at its rim."""
import os, sys, json, gzip, struct, subprocess
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import detail_geo as G
from detail_base import X0, Z0, EX, EZ

NODE = os.environ.get('LA_NODE_DIR', os.path.join(os.path.dirname(HERE), 'node'))     # tinw.mjs and its node_modules
NX, NZ = int(EX) + 1, int(EZ) + 1            # nodes every metre


def read_bundle(path):
    raw = gzip.decompress(open(path, 'rb').read())
    assert raw[:4] == b'LAS1'
    n = struct.unpack('<I', raw[4:8])[0]
    head = json.loads(raw[8:8 + n]); base = 8 + n
    arrays = {}
    for name, e in head['arrays'].items():
        dt = np.dtype(e['type']); nb = e['len'] * dt.itemsize
        b = np.frombuffer(raw, np.uint8, nb, base + e['off'])
        if e.get('split'):
            b = np.stack([b[:e['len']], b[e['len']:]], 1).reshape(-1)
        arrays[name] = np.frombuffer(b.tobytes(), dt)
    return head, arrays


def base_surface(app_data):
    """The sandbox terrain (its rendered triangles) sampled at the patch nodes."""
    head, arr = read_bundle(os.path.join(app_data, 'terrain.bin'))
    out = np.full((NZ, NX), np.nan)
    for s in head['sections']:
        if s['x0'] > X0 + EX or s['x0'] + s['w'] < X0 or s['z0'] > Z0 + EZ or s['z0'] + s['d'] < Z0:
            continue
        v = arr[s['k'] + 'v'].reshape(-1, 3).astype(np.float64); idx = arr[s['k'] + 'i'].reshape(-1, 3)
        x = s['x0'] + v[:, 0] * s['unit'] - X0; z = s['z0'] + v[:, 1] * s['unit'] - Z0; y = v[:, 2] * head['hq'] - head['hoff']
        tx, tz = x[idx], z[idx]
        sel = (tx.max(1) >= 0) & (tx.min(1) <= EX) & (tz.max(1) >= 0) & (tz.min(1) <= EZ)
        for a, b, c in idx[sel]:
            ax, az, bx, bz, cx, cz = x[a], z[a], x[b], z[b], x[c], z[c]
            den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
            if abs(den) < 1e-9:
                continue                                      # skirt
            i0, i1 = max(0, int(np.floor(min(ax, bx, cx)))), min(NX - 1, int(np.ceil(max(ax, bx, cx))))
            j0, j1 = max(0, int(np.floor(min(az, bz, cz)))), min(NZ - 1, int(np.ceil(max(az, bz, cz))))
            if i1 < i0 or j1 < j0:
                continue
            jj, ii = np.mgrid[j0:j1 + 1, i0:i1 + 1]
            l1 = ((bz - cz) * (ii - cx) + (cx - bx) * (jj - cz)) / den
            l2 = ((cz - az) * (ii - cx) + (ax - cx) * (jj - cz)) / den
            l3 = 1 - l1 - l2
            m = (l1 >= -1e-6) & (l2 >= -1e-6) & (l3 >= -1e-6)
            sub = out[j0:j1 + 1, i0:i1 + 1]
            sub[m] = (l1 * y[a] + l2 * y[b] + l3 * y[c])[m]
    assert not np.isnan(out).any(), 'base terrain does not cover the patch'
    return out


def lidar_surface():
    dem = np.array(Image.open('raw/detail/dem1m.tif')).astype(np.float64)
    jj, ii = np.mgrid[0:NZ, 0:NX]
    lon = (X0 + ii) / G.MLON + G.LONC; lat = G.LAT0 - (Z0 + jj) / G.MLAT
    dx = (lon - G.LON0) / (G.LON1 - G.LON0) * G.DW - 0.5
    dy = (G.DEM_TOP - lat) / (G.DEM_TOP - G.DEM_BOT) * G.DH - 0.5
    x0 = np.clip(np.floor(dx).astype(int), 0, G.DW - 2); y0 = np.clip(np.floor(dy).astype(int), 0, G.DH - 2)
    fx = np.clip(dx - x0, 0, 1); fy = np.clip(dy - y0, 0, 1)
    return dem[y0, x0] * (1 - fx) * (1 - fy) + dem[y0, x0 + 1] * fx * (1 - fy) + dem[y0 + 1, x0] * (1 - fx) * fy + dem[y0 + 1, x0 + 1] * fx * fy


def build(app_data, pads=None):
    base = base_surface(app_data)
    lid = lidar_surface()
    jj, ii = np.mgrid[0:NZ, 0:NX]
    edge = np.minimum(np.minimum(ii, NX - 1 - ii), np.minimum(jj, NZ - 1 - jj)).astype(np.float64)
    t = np.clip((edge - 6.0) / 40.0, 0, 1); w = t * t * (3 - 2 * t)
    # under each rebuilt house the ground is its pad (the lidar surface is interpolated across the building anyway)
    if pads is not None:
        H, B, padz = pads
        k = int(round(1.0 / 0.25))
        on = B[::k, ::k][:NZ, :NX] >= 0
        pz = padz[np.maximum(B[::k, ::k][:NZ, :NX], 0)]
        lid = lid.copy()
        m = np.zeros((NZ, NX), bool); m[:on.shape[0], :on.shape[1]] = on
        lid[m] = np.minimum(lid[m], pz[on])
    h = base * (1 - w) + lid * w
    print('base vs lidar inside the patch: median %.2f m, p5 %.2f, p95 %.2f' % (np.median((base - lid)[w > 0.99]), *np.percentile((base - lid)[w > 0.99], [5, 95])))
    # tolerance: 7 cm on graded ground and at the rim, relaxed on rough slopes where the bare-earth model is itself a guess
    gy, gx = np.gradient(lid)
    rough = ndi.gaussian_filter(np.abs(ndi.laplace(lid)), 2.0)
    tol = np.clip(0.07 + rough * 0.9, 0.07, 0.30)
    tol[w < 0.5] = 0.05
    name = 'tmp_patch'
    h.astype(np.float32).tofile(f'work/{name}.f32'); (1.0 / tol).astype(np.float32).tofile(f'work/{name}.w32')
    open(f'work/{name}.txt', 'w').write(f'{NX} {NZ}')
    r = subprocess.run(['node', os.path.join(NODE, 'tinw.mjs'), name], check=True, capture_output=True, text=True)
    print(r.stdout.strip())
    co = np.fromfile(f'work/{name}.coords.u32', np.uint32).reshape(-1, 2)
    tr = np.fromfile(f'work/{name}.tris.u32', np.uint32).reshape(-1, 3)
    hv = h[co[:, 1], co[:, 0]]
    hmin = float(np.floor(hv.min())) - 1.0
    q = np.clip(np.rint((hv - hmin) * 64), 0, 65535).astype(np.uint16)
    verts = np.column_stack([co[:, 0].astype(np.uint16), co[:, 1].astype(np.uint16), q]).ravel()
    np.save('work/detail_ground.npy', h.astype(np.float32))
    return {'verts': verts, 'tris': tr.astype(np.uint32).ravel(), 'hmin': hmin, 'hq': 1 / 64, 'nx': NX, 'nz': NZ}, h


if __name__ == '__main__':
    m, h = build('/home/user/Qidolab/la-sandbox/data')
    print('verts', len(m['verts']) // 3, 'tris', len(m['tris']) // 3, 'hmin', m['hmin'], 'range', float(h.min()), float(h.max()))
