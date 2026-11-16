"""Reconstruct every building of the block once and cache the result (work/detail_recon.pkl)."""
import os, sys, json, pickle
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import roofs
from shapely.geometry import Polygon, Point

EX, EZ, EDGE = 696.0, 720.0, 48.0        # block extent; houses stay clear of the rim where the patch ground is blended into the base terrain


def build():
    F = json.load(open('work/detail_fp.json'))
    out = []
    for bi, b in enumerate(F['b']):
        P = Polygon(b['ring'])
        if not P.is_valid:
            P = P.buffer(0)
        x0, y0, x1, y1 = P.bounds
        if x0 < EDGE or y0 < EDGE or x1 > EX - EDGE or y1 > EZ - EDGE or P.area < 45:
            continue
        c = P.centroid; Pb = P.buffer(8)
        addr = sorted(((Point(a['x'], a['z']).distance(P), a['n']) for a in F['a']
                       if abs(a['x'] - c.x) < 60 and abs(a['z'] - c.y) < 60 and Pb.contains(Point(a['x'], a['z']))))
        res, info = roofs.reconstruct(b['ring'])
        if res is None:
            print('no roof', bi, addr[:1], info); continue
        out.append({'bi': bi, 'id': b['id'], 'osm_h': b['h'], 'addr': addr[0][1] if addr else None, 'ring': b['ring'], 'res': res, 'info': info})
    # one address per building: if two outlines claim the same address the larger keeps it
    seen = {}
    for h in sorted(out, key=lambda h: -h['info']['area']):
        if h['addr'] in seen:
            h['addr'] = None
        elif h['addr']:
            seen[h['addr']] = 1
    pickle.dump(out, open('work/detail_recon.pkl', 'wb'))
    print('buildings', len(out), 'with address', sum(1 for h in out if h['addr']))
    return out


def load():
    return pickle.load(open('work/detail_recon.pkl', 'rb'))


if __name__ == '__main__':
    build()
