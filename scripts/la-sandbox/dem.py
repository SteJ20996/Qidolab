import os
import sys, numpy as np, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
from PIL import Image
t=time.time()
mos, px0, py0 = load_mosaic('dem', 13, 'png', decode=terrarium)
print('mosaic', mos.shape, mos.min(), mos.max(), time.time()-t)
dem16 = reproject(mos, px0, py0, 13, XMIN, XMAX, NMIN, NMAX, 16.0)
np.save('work/dem16.npy', dem16)
print('dem16', dem16.shape, dem16.min(), dem16.max(), time.time()-t)
del mos
mos, px0, py0 = load_mosaic('dem', 10, 'png', decode=terrarium)
demo = reproject(mos, px0, py0, 10, OXMIN, OXMAX, ONMIN, ONMAX, 250.0)
np.save('work/dem_outer250.npy', demo)
print('outer', demo.shape, demo.min(), demo.max(), time.time()-t)
def shade(d, res, zf=1.0):
    gy, gx = np.gradient(d, res)
    nx, ny, nz = -gx*zf, gy*zf, np.ones_like(d)
    l = np.sqrt(nx*nx+ny*ny+nz*nz); nx/=l; ny/=l; nz/=l
    L = np.array([-0.5, 0.5, 0.7]); L/=np.linalg.norm(L)
    s = np.clip(nx*L[0]+ny*L[1]+nz*L[2], 0, 1)
    return s
s = shade(dem16[::4, ::4], 64.0, 2.0)
im = (s*255).astype(np.uint8); im[dem16[::4, ::4] <= 0.0] //= 3
Image.fromarray(im).save('work/preview_dem_inner.png')
s = shade(demo, 250.0, 3.0); im=(s*255).astype(np.uint8); im[demo<=0]//=3
Image.fromarray(im).save('work/preview_dem_outer.png')
