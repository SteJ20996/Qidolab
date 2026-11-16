"""Ground colour tiles, normal maps and vegetation estimate from imagery."""
import sys, time, os, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
from PIL import Image
from scipy import ndimage as ndi
Image.MAX_IMAGE_PIXELS = None
t0 = time.time()
OUT = 'out/data/ground/'
def smoothstep(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)
def fill_nearest(img, invalid):
    idx = ndi.distance_transform_edt(invalid, return_distances=False, return_indices=True)
    return img[idx[0], idx[1]]
def sea_fill(img, land, coast, res):
    """Replace non-land pixels: shore colour bleeding into sand, then deep water tone."""
    bad = (img.astype(np.int32).sum(2) < 30) | (img.min(2) > 246)
    bad = ndi.binary_dilation(bad, iterations=2)
    src = fill_nearest(img, bad | ~land).astype(np.float32)
    k = max(1.0, 60.0/res)
    for ch in range(3): src[..., ch] = np.where(land, src[..., ch], ndi.gaussian_filter(src[..., ch], k))
    d = np.maximum(coast, 0.0)                      # metres offshore
    sand = np.array([168, 156, 124], np.float32); deep = np.array([22, 52, 66], np.float32)
    a = smoothstep(20.0, 160.0, d)[..., None]; b = smoothstep(120.0, 900.0, d)[..., None]
    sea = (src*(1-a) + sand*a)*(1-b) + deep*b
    out = np.where(land[..., None], src, sea)
    return np.clip(out+0.5, 0, 255).astype(np.uint8)
# ---------------- inner colour
img = np.load('work/img16.npy'); land = np.load('work/land16.npy'); coast = np.load('work/coastdist16.npy')
col = sea_fill(img, land, coast, 16.0)
np.save('work/col16.npy', col)
H, W = col.shape[:2]; NSX, NSZ = 8, 5; sw, sh = W//NSX, H//NSZ
tot = 0
for sz in range(NSZ):
    for sx in range(NSX):
        p = f'{OUT}c_{sx}_{sz}.webp'
        Image.fromarray(col[sz*sh:(sz+1)*sh, sx*sw:(sx+1)*sw]).save(p, quality=80, method=6); tot += os.path.getsize(p)
l0 = Image.fromarray(col).resize((W//4, H//4), Image.LANCZOS); l0.save(OUT+'L0.webp', quality=78, method=6)
print('inner colour tiles', tot, 'L0', os.path.getsize(OUT+'L0.webp'), time.time()-t0)
l0.save('work/preview_col.jpg', quality=85)
# ---------------- vegetation estimate (excess green), 32 m
f = col.astype(np.float32); r, g, b = f[..., 0], f[..., 1], f[..., 2]
exg = (2*g-r-b)/(r+g+b+1.0)
lum = (r+g+b)/3.0
veg = smoothstep(0.035, 0.16, exg) * (1.0-smoothstep(150, 215, lum)) * land
veg32 = veg.reshape(H//2, 2, W//2, 2).mean((1, 3))
np.save('work/veg32.npy', veg32.astype(np.float32))
Image.fromarray((veg32[::2, ::2]*255).astype(np.uint8)).save('work/preview_veg.png')
print('veg mean', veg.mean(), time.time()-t0)
# ---------------- inner normal map (32 m), x/z packed in R/G, JPEG 4:4:4
dem = np.load('work/dem16f.npy')
d32 = dem.reshape(H//2, 2, W//2, 2).mean((1, 3))
d32 = np.where(d32 < 0, 0.0, d32)                 # flat sea
gy, gx = np.gradient(d32, 32.0)                    # gy: d/d(row) = d/d(south) = d/dz ; gx = d/dx(east)
nx, ny, nz = -gx, np.ones_like(gx), -gy
l = np.sqrt(nx*nx+ny*ny+nz*nz); nx /= l; nz /= l
nrm = np.stack([nx*0.5+0.5, nz*0.5+0.5, np.full_like(nx, 0.5)], 2)
Image.fromarray(np.clip(nrm*255+0.5, 0, 255).astype(np.uint8)).save(OUT+'normal.jpg', quality=88, subsampling=0, optimize=True)
print('normal', os.path.getsize(OUT+'normal.jpg'), time.time()-t0)
# ---------------- outer
imo = np.load('work/img_outer200.npy'); lando = np.load('work/land_outer250.npy'); demo = np.load('work/dem_outer250f.npy')
Ho, Wo = imo.shape[:2]
lm = np.asarray(Image.fromarray((lando*255).astype(np.uint8)).resize((Wo, Ho), Image.BILINEAR)) > 127
co = np.where(lm, -ndi.distance_transform_edt(lm), ndi.distance_transform_edt(~lm))*200.0
colo = sea_fill(imo, lm, co.astype(np.float32), 200.0)
Image.fromarray(colo).save(OUT+'outer.webp', quality=80, method=6)
Image.fromarray(colo).save('work/preview_outer_col.jpg', quality=85)
do = np.where(demo < 0, 0.0, demo); gy, gx = np.gradient(do, 250.0)
nx, ny, nz = -gx, np.ones_like(gx), -gy; l = np.sqrt(nx*nx+ny*ny+nz*nz); nx /= l; nz /= l
nrm = np.stack([nx*0.5+0.5, nz*0.5+0.5, np.full_like(nx, 0.5)], 2)
Image.fromarray(np.clip(nrm*255+0.5, 0, 255).astype(np.uint8)).save(OUT+'outer_n.jpg', quality=88, subsampling=0, optimize=True)
print('outer', os.path.getsize(OUT+'outer.webp'), os.path.getsize(OUT+'outer_n.jpg'), time.time()-t0)
