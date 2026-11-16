"""Night-light raster (from roads + building volume), vegetation mask, coast distance into the normal map, manifest."""
import sys, time, pickle, os, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
Image.MAX_IMAGE_PIXELS = None
t0 = time.time(); ZMIN = -NMAX
OUT = 'out/data/ground/'
RES = 32.0; W, H = int((XMAX-XMIN)/RES), int((NMAX-NMIN)/RES)
RD = pickle.load(open('work/road_tiles.pkl', 'rb'))
WT = {0: 0.95, 1: 0.6, 2: 0.9, 3: 1.0, 4: 0.8, 5: 0.62, 6: 0.40, 7: 0.6}
layers = {}
def draw(c):
    w = WT.get(c['cls'])
    if w is None: return
    k = (c['cls'] in (0, 2, 3))
    if k not in layers:
        im = Image.new('L', (W, H), 0); layers[k] = (im, ImageDraw.Draw(im))
    p = c['pts']; xy = list(zip(((p[:, 0]-XMIN)/RES).tolist(), ((p[:, 1]-ZMIN)/RES).tolist()))
    layers[k][1].line(xy, fill=int(w*255), width=1)
for cs in RD['tiles'].values():
    for c in cs: draw(c)
for c in RD['major']: draw(c)
road = np.zeros((H, W), np.float32)
for k, (im, _) in layers.items():
    a = np.asarray(im, np.float32)/255.0
    road = np.maximum(road, ndi.gaussian_filter(a, 0.55)*(1.9 if k else 1.6))
vol = np.load('work/bld_volume.npy'); den = np.load('work/bld_density.npy')        # 64 m cells
glow = np.clip(vol/(64*64)/22.0, 0, 1)**0.8*0.85 + np.clip(den/(64*64), 0, 1)*0.22
glow = np.asarray(Image.fromarray(glow.astype(np.float32)).resize((W, H), Image.BILINEAR))
glow = ndi.gaussian_filter(glow, 1.2)
lights = np.clip(np.maximum(road, 0)*0.85 + glow, 0, 1)
land = np.load('work/land16.npy').reshape(H, 2, W, 2).mean((1, 3))
lights *= np.clip(land*1.5, 0, 1)
Image.fromarray((lights*255).astype(np.uint8)).save(OUT+'lights.webp', quality=82, method=6)
Image.fromarray((lights[::2, ::2]*255).astype(np.uint8)).save('work/preview_lights.png')
print('lights', os.path.getsize(OUT+'lights.webp'), lights.mean(), time.time()-t0)
# vegetation (64 m) for CPU-side tree scattering
veg = np.load('work/veg32.npy'); veg64 = veg.reshape(H//2, 2, W//2, 2).mean((1, 3)) if H % 2 == 0 else veg[:H-H % 2].reshape(H//2, 2, W//2, 2).mean((1, 3))
Image.fromarray(np.clip(veg64*255, 0, 255).astype(np.uint8)).save(OUT+'veg.webp', quality=80, method=6)
print('veg', veg64.shape, os.path.getsize(OUT+'veg.webp'))
# coast distance into the blue channel of the normal maps
def add_coast(path, coast, scale):
    n = np.asarray(Image.open(path)).copy()
    c = np.asarray(Image.fromarray(coast.astype(np.float32)).resize((n.shape[1], n.shape[0]), Image.BILINEAR))
    n[..., 2] = np.clip(128.0 + c/scale, 1, 255).astype(np.uint8)
    Image.fromarray(n).save(path, quality=88, subsampling=0, optimize=True); print(path, os.path.getsize(path))
add_coast(OUT+'normal.jpg', np.load('work/coastdist16.npy'), 8.0)
lo = np.load('work/land_outer250.npy')
do = np.where(lo, -ndi.distance_transform_edt(lo), ndi.distance_transform_edt(~lo))*250.0
add_coast(OUT+'outer_n.jpg', do, 100.0)
