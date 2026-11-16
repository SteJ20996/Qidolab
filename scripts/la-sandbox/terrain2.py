import os
"""Per-node error tolerance for the weighted TIN."""
import sys, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
from scipy import ndimage as ndi
def smoothstep(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)
def tol_grid(name, res, coast, flat_tol, steep_tol, coast_tol, s0, s1):
    W, H = map(int, open(f'work/{name}.txt').read().split())
    g = np.fromfile(f'work/{name}.f32', np.float32).reshape(H, W)
    gy, gx = np.gradient(g, res)
    slope = ndi.gaussian_filter(np.hypot(gx, gy), 3.0)
    tol = flat_tol + (steep_tol-flat_tol)*smoothstep(s0, s1, slope)
    # coast: node-registered |distance to shoreline|
    p = np.pad(np.abs(coast), 1, mode='edge'); c = (p[:-1, :-1]+p[1:, :-1]+p[:-1, 1:]+p[1:, 1:])*0.25
    step = (c.shape[0]-1)//(H-1); c = c[::step, ::step]
    near = 1.0 - smoothstep(60.0, 400.0, c)
    tol = tol*(1-near) + np.minimum(tol, coast_tol)*near
    sea = g < -3.0
    tol = np.where(sea, np.maximum(tol, 6.0), tol)
    w = (1.0/tol).astype(np.float32)
    w.tofile(f'work/{name}.w32'); print(name, 'tol pct', np.percentile(tol, [1, 25, 50, 75, 99]))
tol_grid('tin_inner', 32.0, np.load('work/coastdist16.npy'), float(sys.argv[1]), float(sys.argv[2]), 0.3, 0.03, 0.40)
lo = np.load('work/land_outer250.npy')
do = np.where(lo, -ndi.distance_transform_edt(lo), ndi.distance_transform_edt(~lo))*250.0
tol_grid('tin_outer', 250.0, do.astype(np.float32), 18.0, 80.0, 5.0, 0.03, 0.35)
