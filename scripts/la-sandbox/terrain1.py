import os
"""Land/ocean mask, cleaned DEMs and raw height grids for the TIN step."""
import sys, time, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
import duckdb, shapely
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
Image.MAX_IMAGE_PIXELS = None
t0 = time.time()
con = load_ext(duckdb.connect(), 'spatial')
rows = con.execute("SELECT class, ST_AsWKB(geometry) FROM 'raw/overture/land_outer.parquet' WHERE class IN ('land','island','islet')").fetchall()
geoms = [shapely.from_wkb(bytes(r[1])) for r in rows]
print('land polys', len(geoms))

def rasterize(geoms, xmin, nmax, res, W, H):
    im = Image.new('L', (W, H), 0); dr = ImageDraw.Draw(im)
    def ring(r, v):
        c = np.asarray(r.coords); x, n = ll2xy(c[:, 0], c[:, 1])
        px = (x - xmin)/res; py = (nmax - n)/res
        if px.max() < 0 or px.min() > W or py.max() < 0 or py.min() > H: return
        dr.polygon(list(zip(px.tolist(), py.tolist())), fill=v)
    for g in geoms:
        polys = [g] if g.geom_type == 'Polygon' else list(g.geoms) if g.geom_type == 'MultiPolygon' else []
        for p in polys:
            ring(p.exterior, 255)
        for p in polys:
            for h in p.interiors: ring(h, 0)
    return np.asarray(im) > 0

def fix(dem, land, res):
    dw = ndi.distance_transform_edt(land) * res        # land px: distance to water
    dl = ndi.distance_transform_edt(~land) * res       # water px: distance to land
    out = dem.copy()
    floor = 0.45 + np.minimum(dw, 40.0)*0.035
    out = np.where(land, np.maximum(np.where(dem > -50, dem, 0.0), floor), 0.0)
    depth = -(0.5 + 0.02*dl + 6.0*(dl/2500.0)**1.5)
    out = np.where(land, out, np.maximum(depth, -260.0))
    return out.astype(np.float32), dl.astype(np.float32), dw.astype(np.float32)

# ---- inner, 16 m
dem = np.load('work/dem16.npy'); H, W = dem.shape
land = rasterize(geoms, XMIN, NMAX, 16.0, W, H)
print('inner land frac', land.mean(), time.time()-t0)
# land pixels that the DEM calls deep water are suspicious; report
print('land px with dem<-5:', int((land & (dem < -5)).sum()), ' water px with dem>5:', int((~land & (dem > 5)).sum()))
demf, dl, dw = fix(dem, land, 16.0)
np.save('work/dem16f.npy', demf); np.save('work/land16.npy', land); np.save('work/coastdist16.npy', np.where(land, -dw, dl).astype(np.float32))
print('inner fixed', demf.min(), demf.max(), time.time()-t0)
# 32 m grid for the TIN: (H/2+1, W/2+1) node samples covering the rect edge to edge
def nodes(d, step):
    """Node-registered grid: sample at pixel corners by averaging the 4 neighbours."""
    p = np.pad(d, 1, mode='edge')
    c = (p[:-1, :-1] + p[1:, :-1] + p[:-1, 1:] + p[1:, 1:]) * 0.25     # corners, (H+1, W+1)
    return c[::step, ::step].copy()
g32 = nodes(demf, 2); print('g32', g32.shape)
g32.astype(np.float32).tofile('work/tin_inner.f32'); open('work/tin_inner.txt', 'w').write(f'{g32.shape[1]} {g32.shape[0]}')
# ---- outer, 250 m
demo = np.load('work/dem_outer250.npy'); Ho, Wo = demo.shape
lando = rasterize(geoms, OXMIN, ONMAX, 250.0, Wo, Ho)
demof, dlo, dwo = fix(demo, lando, 250.0)
np.save('work/dem_outer250f.npy', demof); np.save('work/land_outer250.npy', lando)
go = nodes(demof, 1); print('outer nodes', go.shape, demof.min(), demof.max())
go.astype(np.float32).tofile('work/tin_outer.f32'); open('work/tin_outer.txt', 'w').write(f'{go.shape[1]} {go.shape[0]}')
Image.fromarray((land[::4, ::4]*255).astype(np.uint8)).save('work/preview_land.png')
Image.fromarray((lando*255).astype(np.uint8)).save('work/preview_land_outer.png')
print('done', time.time()-t0)
