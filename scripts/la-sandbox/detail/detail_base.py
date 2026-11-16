"""Resample photo + lidar of the Pointer Drive block onto one local metric grid.

Local frame: X east, Z south, origin at scene (X0, Z0); photo at 0.25 m, lidar at 0.5 m.
"""
import os, sys
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import detail_geo as G

X0, Z0, EX, EZ = 35960.0, 7460.0, 696.0, 720.0
PR, LR = 0.25, 0.5
PW, PH = int(EX / PR), int(EZ / PR)
LW, LH = int(EX / LR), int(EZ / LR)


def bilinear(img, sx, sy):
    h, w = img.shape[:2]
    x0 = np.clip(np.floor(sx).astype(int), 0, w - 2); y0 = np.clip(np.floor(sy).astype(int), 0, h - 2)
    fx = np.clip(sx - x0, 0, 1); fy = np.clip(sy - y0, 0, 1)
    if img.ndim == 3:
        fx = fx[..., None]; fy = fy[..., None]
    return img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy) + img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy


def photo(src, dst):
    im = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
    zz, xx = np.mgrid[0:PH, 0:PW]
    sx, sz = X0 + (xx + 0.5) * PR, Z0 + (zz + 0.5) * PR
    lon, lat = sx / G.MLON + G.LONC, G.LAT0 - sz / G.MLAT
    px = (lon - G.LON0) / (G.LON1 - G.LON0) * G.W - 0.5
    py = (G.LAT_TOP - lat) / (G.LAT_TOP - G.LAT_BOT) * G.H - 0.5
    out = bilinear(im, px, py)
    Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(dst)
    return out


def lidar():
    d = np.load('work/lidar_pointer.npz')
    lon, lat, z, cls, ret, nret, inten = d['lon'], d['lat'], d['z'], d['cls'], d['ret'], d['nret'], d['inten']
    x = (lon - G.LONC) * G.MLON - X0
    y = -(lat - G.LAT0) * G.MLAT - Z0
    ok = (cls != 7) & (cls != 18) & (x >= 0) & (x < EX) & (y >= 0) & (y < EZ)
    x, y, z, cls, ret, nret, inten = x[ok], y[ok], z[ok], cls[ok], ret[ok], nret[ok], inten[ok]
    np.savez_compressed('work/lidar_local.npz', x=x.astype(np.float32), y=y.astype(np.float32), z=z, cls=cls, ret=ret, nret=nret, inten=inten)
    idx = (y / LR).astype(np.int32) * LW + (x / LR).astype(np.int32)

    def agg(mask, vals, fn):
        out = np.full(LW * LH, np.nan, np.float32)
        i, v = idx[mask], vals[mask]
        if fn == 'count':
            return np.bincount(i, minlength=LW * LH).astype(np.float32).reshape(LH, LW)
        o = np.argsort(v if fn == 'max' else -v)
        out[i[o]] = v[o]
        return out.reshape(LH, LW)

    dsm = agg(ret == 1, z, 'max')
    low = agg(np.ones(len(z), bool), z, 'min')
    cnt = agg(np.ones(len(z), bool), z, 'count')
    multi = agg(nret > 1, z, 'count')
    it = agg(ret == 1, inten.astype(np.float32), 'max')
    dem = np.array(Image.open('raw/detail/dem1m.tif')).astype(np.float32)
    zz, xx = np.mgrid[0:LH, 0:LW]
    sx, sz = X0 + (xx + 0.5) * LR, Z0 + (zz + 0.5) * LR
    lon_, lat_ = sx / G.MLON + G.LONC, G.LAT0 - sz / G.MLAT
    dx = (lon_ - G.LON0) / (G.LON1 - G.LON0) * G.DW - 0.5
    dy = (G.DEM_TOP - lat_) / (G.DEM_TOP - G.DEM_BOT) * G.DH - 0.5
    demg = bilinear(dem, dx, dy)
    gnd = agg(cls == 2, z, 'min')
    m = ~np.isnan(gnd)
    dz = (gnd - demg)[m]
    print('ground-class z minus 3DEP DEM: median %.3f, p5 %.2f, p95 %.2f' % (np.median(dz), *np.percentile(dz, [5, 95])))
    for _ in range(3):
        mk = np.isnan(dsm)
        if not mk.any():
            break
        pad = np.pad(dsm, 1, constant_values=np.nan)
        st = np.stack([pad[1 + a:LH + 1 + a, 1 + b:LW + 1 + b] for a in (-1, 0, 1) for b in (-1, 0, 1)])
        with np.errstate(all='ignore'):
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                f = np.nanmax(st, axis=0)
        dsm[mk] = f[mk]
    dsm = np.where(np.isnan(dsm), demg, dsm)
    low = np.where(np.isnan(low), demg, low)
    np.savez_compressed('work/lidar_grid.npz', dsm=dsm, dem=demg, low=low, cnt=cnt, frac=multi / np.maximum(cnt, 1), inten=np.nan_to_num(it))
    print('lidar grid', LW, LH, 'density %.1f /m2' % (len(z) / (EX * EZ)), 'ndsm max %.1f' % float((dsm - demg).max()))


if __name__ == '__main__':
    photo('raw/detail/img/naip_rgb.png', 'work/d_rgb.png')
    photo('raw/detail/img/naip_nrg.png', 'work/d_nrg.png')
    lidar()
