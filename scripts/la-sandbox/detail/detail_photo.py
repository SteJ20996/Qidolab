"""True-ortho ground texture for the Pointer Drive block.

NAIP is rectified to the terrain, so every roof is drawn 0.32 m east (and 0.06 m north) per metre of height. Roof
pixels are pulled back over their outlines, the strip of ground that the leaning roof hid is filled from its
surroundings, and the colours are matched to the base imagery of the sandbox so the patch does not stand out.
"""
import os, sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import roofs, detail_recon
import detail_geo as G
from detail_base import X0, Z0

LEAN = (0.32, -0.06)
PR = 0.25
OUT_RES = 0.375


def height_map(hs, shape):
    """Roof height above the pad (0 off the buildings) and building index, on the 0.25 m photo grid."""
    H = np.zeros(shape, np.float32); B = np.full(shape, -1, np.int32)
    for k, h in enumerate(hs):
        res = h['res']; fr = res['frame']
        x0, y0, x1, y1 = res['E'].bounds
        i0, i1 = max(0, int(y0 / PR) - 2), min(shape[0], int(y1 / PR) + 3)
        j0, j1 = max(0, int(x0 / PR) - 2), min(shape[1], int(x1 / PR) + 3)
        jj, ii = np.meshgrid(np.arange(j0, j1), np.arange(i0, i1))
        a, b = fr.to((jj + 0.5) * PR, (ii + 0.5) * PR)
        ia = np.clip((b / roofs.CELL).astype(int), 0, fr.nb - 1); ja = np.clip((a / roofs.CELL).astype(int), 0, fr.na - 1)
        z = res['zroof'][ia, ja]
        ok = (z > -1e8) & res['inside'][ia, ja]
        sub = H[i0:i1, j0:j1]; sb = B[i0:i1, j0:j1]
        hh = np.clip(z - res['pad'], 0, 40)
        take = ok & (hh > sub)
        sub[take] = hh[take]; sb[take] = k
    return H, B


def bil(img, x, y):
    x0 = np.clip(np.floor(x).astype(int), 0, img.shape[1] - 2); y0 = np.clip(np.floor(y).astype(int), 0, img.shape[0] - 2)
    fx = np.clip(x - x0, 0, 1)[..., None]; fy = np.clip(y - y0, 0, 1)[..., None]
    return img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy) + img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy


def build(hs, app_data):
    src = np.asarray(Image.open('work/d_rgb.png').convert('RGB')).astype(np.float32)
    shape = src.shape[:2]
    H, B = height_map(hs, shape)
    ii, jj = np.mgrid[0:shape[0], 0:shape[1]]
    out = src.copy()
    roof = B >= 0
    sx = jj[roof] + LEAN[0] * H[roof] / PR; sy = ii[roof] + LEAN[1] * H[roof] / PR
    out[roof] = bil(src, sx, sy)
    # ground hidden behind the leaning roofs: forward-splat the roof pixels and take what lands off the buildings
    hit = np.zeros(shape, bool)
    for frac in (0.5, 0.75, 1.0):
        tx = np.clip(np.rint(jj[roof] + LEAN[0] * H[roof] * frac / PR).astype(int), 0, shape[1] - 1)
        ty = np.clip(np.rint(ii[roof] + LEAN[1] * H[roof] * frac / PR).astype(int), 0, shape[0] - 1)
        hit[ty, tx] = True
    hit = ndi.binary_dilation(hit, np.ones((3, 3), bool), iterations=2) & ~roof
    if hit.any():
        idx = ndi.distance_transform_edt(hit | roof, return_distances=False, return_indices=True)
        filled = out[idx[0], idx[1]]
        soft = ndi.gaussian_filter(np.where((hit | roof)[..., None], filled, out), (3, 3, 0))
        out[hit] = soft[hit]
    # match the base imagery of the sandbox (16 m per pixel) so the patch blends in
    gain, off = np.ones(3), np.zeros(3)
    try:
        base = np.asarray(Image.open(os.path.join(app_data, 'ground', 'c_6_2.webp')).convert('RGB')).astype(np.float32)
        sx0, sz0, sw, sd = 30000.0, -1200.0, 16000.0, 18400.0
        px0 = (X0 - sx0) / sw * base.shape[1]; px1 = (X0 + shape[1] * PR - sx0) / sw * base.shape[1]
        py0 = (Z0 - sz0) / sd * base.shape[0]; py1 = (Z0 + shape[0] * PR - sz0) / sd * base.shape[0]
        ref = base[int(py0):int(py1) + 1, int(px0):int(px1) + 1]
        k = max(1, int(round((sw / base.shape[1]) / PR)))
        low = out[:shape[0] // k * k, :shape[1] // k * k].reshape(shape[0] // k, k, shape[1] // k, k, 3).mean((1, 3))
        n0, n1 = min(ref.shape[0], low.shape[0]), min(ref.shape[1], low.shape[1])
        # white balance and overall level only: a regression would flatten the contrast (the two images are of
        # different dates, so pixel-wise they correlate poorly)
        for c in range(3):
            gain[c] = np.clip(ref[:n0, :n1, c].mean() / max(low[:n0, :n1, c].mean(), 1.0), 0.6, 1.6)
        print('colour match gain', np.round(gain, 3), 'photo mean', np.round(low[:n0, :n1].mean((0, 1)), 1), 'base mean', np.round(ref[:n0, :n1].mean((0, 1)), 1))
    except FileNotFoundError:
        print('base imagery not found, colours left as they are')
    out = np.clip(out * gain + off, 0, 255)
    np.save('work/detail_ortho.npy', out.astype(np.uint8))
    W, Hh = int(round(shape[1] * PR / OUT_RES)), int(round(shape[0] * PR / OUT_RES))
    im = Image.fromarray(out.astype(np.uint8)).resize((W, Hh), Image.LANCZOS)
    return im, H, B


if __name__ == '__main__':
    hs = detail_recon.load()
    im, H, B = build(hs, '/home/user/Qidolab/la-sandbox/data')
    im.save('work/detail_ortho.webp', quality=82, method=6)
    np.savez_compressed('work/detail_hmap.npz', H=H, B=B)
    print(im.size, os.path.getsize('work/detail_ortho.webp'))
    im.crop((int(300 / OUT_RES), int(300 / OUT_RES), int(480 / OUT_RES), int(430 / OUT_RES))).resize((1440, 1040), Image.BICUBIC).save('work/ortho_check.png')
