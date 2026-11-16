"""Side elevations of the lidar points of one building (frame a-z and b-z), coloured by plane label."""
import sys, json, os
import numpy as np
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import roofs
from shapely.geometry import Polygon, Point

def pick(tag):
    F = json.load(open('work/detail_fp.json'))
    for b in F['b']:
        P = Polygon(b['ring']).buffer(8)
        for a in F['a']:
            if tag in a['n'] and P.contains(Point(a['x'], a['z'])):
                return b
    raise SystemExit('not found')

if __name__ == '__main__':
    tag = sys.argv[1]
    b = pick(tag)
    res, info = roofs.reconstruct(b['ring'])
    pts, label, pad = res['pts'], res['label'], res['pad']
    low = res['low']
    S = 26
    rng = np.random.default_rng(7); pal = (rng.random((256, 3)) * 200 + 55).astype(np.uint8)
    amax, bmax = pts[:, 0].max() + 2, pts[:, 1].max() + 2
    H = int(12 * S)
    out = []
    for ax, mx in ((0, amax), (1, bmax)):
        im = Image.new('RGB', (int(mx * S), H), (20, 20, 20)); d = ImageDraw.Draw(im)
        for h in range(0, 12):
            y = H - int((h + 1) * S)
            d.line([(0, y), (im.width, y)], fill=(60, 60, 60)); d.text((2, y - 10), f'{h}m', fill=(140, 140, 140))
        for q in low:
            x, y = q[ax] * S, H - (q[2] - pad + 1) * S
            d.point((x, y), fill=(90, 90, 90))
        for q, l in zip(pts, label):
            x, y = q[ax] * S, H - (q[2] - pad + 1) * S
            c = tuple(int(v) for v in pal[(l * 7 + 3) % 256]) if l >= 0 else (255, 255, 255)
            d.rectangle((x - 1, y - 1, x + 1, y + 1), fill=c)
        out.append(im)
    W = max(i.width for i in out)
    im = Image.new('RGB', (W, 2 * H + 8), (0, 0, 0))
    im.paste(out[0], (0, 0)); im.paste(out[1], (0, H + 8))
    im.save(f'work/side_{tag.split()[0]}.png'); print(im.size, info.get('plane_tab'))
    for i, pl in enumerate(res['planes']):
        print(i, np.round(pl, 3))
