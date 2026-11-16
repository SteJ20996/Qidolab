import os
import sys, numpy as np, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
t=time.time()
mos, px0, py0 = load_mosaic('usgs', 13, 'jpg')
print('mosaic', mos.shape, time.time()-t)
img = reproject(mos, px0, py0, 13, XMIN, XMAX, NMIN, NMAX, 16.0)
np.save('work/img16.npy', img)
Image.fromarray(img[::4, ::4]).save('work/preview_img_inner.jpg', quality=85)
del mos
mos, px0, py0 = load_mosaic('usgs', 10, 'jpg')
imo = reproject(mos, px0, py0, 10, OXMIN, OXMAX, ONMIN, ONMAX, 200.0)
np.save('work/img_outer200.npy', imo)
Image.fromarray(imo).save('work/preview_img_outer.jpg', quality=85)
print('done', img.shape, imo.shape, time.time()-t)
