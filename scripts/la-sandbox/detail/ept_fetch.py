# Fetch the USGS 3DEP lidar point cloud (Entwine EPT on the AWS public dataset) for a small lon/lat box.
# usage (cwd = work root): python3 -I ept_fetch.py <out.npz> <lon0> <lat0> <lon1> <lat1> [dataset]
# needs laspy with the lazrs backend
import os, sys, json, math, io, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
try:
    import laspy
except ImportError:                       # pip install --target pydeps laspy lazrs
    sys.path.insert(0, os.path.abspath('pydeps'))
    import laspy

out, lon0, lat0, lon1, lat1 = sys.argv[1], *map(float, sys.argv[2:6])
DS = sys.argv[6] if len(sys.argv) > 6 else 'USGS_LPC_CA_LosAngeles_2016_LAS_2018'
ROOT = f'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{DS}'
CACHE = os.path.join('raw', 'lidar', DS)
os.makedirs(CACHE, exist_ok=True)
R = 6378137.0


def merc(lon, lat):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def get(rel, binary=True):
    p = os.path.join(CACHE, rel.replace('/', '_'))
    if os.path.exists(p) and os.path.getsize(p) > 0:
        return open(p, 'rb').read()
    for k in range(5):
        try:
            with urllib.request.urlopen(f'{ROOT}/{rel}', timeout=60) as r:
                b = r.read()
            with open(p + '.part', 'wb') as f:
                f.write(b)
            os.replace(p + '.part', p)
            return b
        except Exception as e:           # noqa: BLE001 - retried, then reported
            err = e
            time.sleep(1.5 * (k + 1))
    raise RuntimeError(f'{rel}: {err}')


ept = json.loads(get('ept.json'))
bx0, by0, bz0, bx1, by1, bz1 = ept['bounds']
size = bx1 - bx0
qx0, qy0 = merc(lon0, lat0)
qx1, qy1 = merc(lon1, lat1)
print('mercator box', round(qx0), round(qy0), round(qx1), round(qy1), 'span', ept['span'], 'srs', ept['srs'].get('horizontal'))


def node_box(d, x, y, z):
    s = size / (1 << d)
    return bx0 + x * s, by0 + y * s, bx0 + (x + 1) * s, by0 + (y + 1) * s


def hit(d, x, y, z):
    a, b, c, e = node_box(d, x, y, z)
    return not (c < qx0 or a > qx1 or e < qy0 or b > qy1)


nodes = []
hier = {}


def load_h(key):
    hier.update(json.loads(get(f'ept-hierarchy/{key}.json')))


load_h('0-0-0-0')
stack = [(0, 0, 0, 0)]
while stack:
    d, x, y, z = stack.pop()
    key = f'{d}-{x}-{y}-{z}'
    n = hier.get(key)
    if n is None or not hit(d, x, y, z):
        continue
    if n == -1:
        load_h(key)
        n = hier.get(key)
        if n is None or n == -1:
            continue
    if n > 0:
        nodes.append((key, n))
    for i in range(8):
        stack.append((d + 1, 2 * x + (i & 1), 2 * y + ((i >> 1) & 1), 2 * z + ((i >> 2) & 1)))
print('nodes', len(nodes), 'points in nodes', sum(n for _, n in nodes), 'max depth', max(int(k.split('-')[0]) for k, _ in nodes))


def fetch(item):
    key, n = item
    b = get(f'ept-data/{key}.laz')
    las = laspy.read(io.BytesIO(b))
    x, y, z = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)
    m = (x >= qx0) & (x <= qx1) & (y >= qy0) & (y <= qy1)
    if not m.any():
        return None
    return (x[m], y[m], z[m], np.asarray(las.classification)[m].astype(np.uint8), np.asarray(las.return_number)[m].astype(np.uint8),
            np.asarray(las.number_of_returns)[m].astype(np.uint8), np.asarray(las.intensity)[m].astype(np.uint16))


t = time.time()
with ThreadPoolExecutor(8) as ex:
    parts = [p for p in ex.map(fetch, nodes) if p is not None]
cols = [np.concatenate([p[i] for p in parts]) for i in range(7)]
lon = np.degrees(cols[0] / R)
lat = np.degrees(2 * np.arctan(np.exp(cols[1] / R)) - math.pi / 2)
np.savez_compressed(out, lon=lon, lat=lat, z=cols[2].astype(np.float32), cls=cols[3], ret=cols[4], nret=cols[5], inten=cols[6])
print('points', len(lon), 'z', float(cols[2].min()), float(cols[2].max()), 'classes', dict(zip(*map(lambda a: a.tolist(), np.unique(cols[3], return_counts=True)))), round(time.time() - t, 1), 's')
