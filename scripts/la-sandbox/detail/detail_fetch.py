"""Download everything the Pointer Drive detail block is built from (cwd = work root).

  raw/detail/img/naip_rgb.png, naip_nrg.png   USGS NAIP image service (bands R,G,B and NIR,R,G), 0.3 m sampling
  raw/detail/dem1m.tif                        USGS 3DEP 1 m bare-earth elevation
  raw/detail/address.parquet                  Overture address points
  work/lidar_pointer.npz                      USGS 3DEP lidar point cloud (ept_fetch.py)
  work/detail_fp.json                         roof outlines, address points and road centre lines in local metres

Every request is made by bounding box only. The image services widen the requested box to the aspect ratio of the
requested size, so the extent they really return is asked for first (f=json) and compared with detail_geo.py; a
mismatch stops the build, because all later steps georeference the rasters with those numbers.
"""
import os, sys, json, time, subprocess, urllib.request, urllib.parse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import detail_geo as G
from detail_base import X0, Z0

BOX = (-117.8605, 33.9768, -117.8530, 33.9822)           # the box asked for; the services return a taller one
NAIP = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage'
DEM = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage'


def fetch(url, timeout):
    """GET with a few retries: the national map services answer 502 now and then."""
    for attempt in range(5):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as r:
                return r.read()
        except OSError as e:
            err = e
            time.sleep(3 * (attempt + 1))
    raise SystemExit(f'{url.split("?")[0]}: {err}')


def export(url, params, path, top, bot):
    q = dict(bbox=','.join(map(str, BOX)), bboxSR=4326, imageSR=4326, interpolation='RSP_BilinearInterpolation', **params)
    ext = json.loads(fetch(url + '?' + urllib.parse.urlencode({**q, 'f': 'json'}), 120))['extent']
    if abs(ext['ymax'] - top) > 2e-7 or abs(ext['ymin'] - bot) > 2e-7 or abs(ext['xmin'] - G.LON0) > 2e-7 or abs(ext['xmax'] - G.LON1) > 2e-7:
        raise SystemExit(f'{os.path.basename(path)}: the service returned {ext}, detail_geo.py expects lat {bot}..{top}')
    if os.path.exists(path) and os.path.getsize(path) > 0:
        print('have', path); return
    data = fetch(url + '?' + urllib.parse.urlencode({**q, 'f': 'image'}), 300)
    with open(path, 'wb') as f:
        f.write(data)
    print('wrote', path, len(data))


def addresses():
    path = 'raw/detail/address.parquet'
    if os.path.exists(path):
        print('have', path); return
    from geo import remote_duck
    con = remote_duck(); con.execute('SET geometry_always_xy = true')
    hits = json.load(open('work/stac_hits.json'))                        # from stac_list.py
    urls = [a['aws'] for c, h, b, a in hits if '/addresses/address/' in c]
    lst = ','.join("'" + u + "'" for u in urls)
    x0, y0, x1, y1 = G.LON0 - 0.002, G.LAT_BOT - 0.004, G.LON1 + 0.0015, G.LAT_TOP
    con.execute(f"COPY (SELECT * EXCLUDE(sources) FROM read_parquet([{lst}], union_by_name=true) WHERE bbox.xmin>{x0} AND bbox.xmax<{x1} "
                f"AND bbox.ymin>{y0} AND bbox.ymax<{y1}) TO '{path}' (FORMAT parquet)")
    print('wrote', path)


def footprints():
    """Outlines (Overture buildings, here all from OpenStreetMap), addresses and roads in the local frame."""
    import duckdb, shapely
    from geo import load_ext
    con = load_ext(duckdb.connect(), 'spatial')
    lo0, la0, lo1, la1 = G.LON0 - 0.0005, G.LAT_BOT - 0.0005, G.LON1 + 0.0005, G.LAT_TOP + 0.0005
    loc = lambda x, y: [(x - G.LONC) * G.MLON - X0, -(y - G.LAT0) * G.MLAT - Z0]
    out = {'b': [], 'a': [], 'r': []}
    where = f"bbox.xmax>{lo0} AND bbox.xmin<{lo1} AND bbox.ymax>{la0} AND bbox.ymin<{la1}"
    for wkb, h, bid, nf in con.execute(f"SELECT ST_AsWKB(geometry), height, id, num_floors FROM 'raw/overture/building.parquet' WHERE {where}").fetchall():
        g = shapely.from_wkb(bytes(wkb))
        for q in ([g] if g.geom_type == 'Polygon' else list(g.geoms)):
            out['b'].append({'id': bid, 'h': h, 'nf': nf, 'ring': [loc(x, y) for x, y in q.exterior.coords]})
    for num, st, lon, lat in con.execute("SELECT number, street, ST_X(geometry), ST_Y(geometry) FROM 'raw/detail/address.parquet'").fetchall():
        x, z = loc(lon, lat)
        out['a'].append({'n': f'{num} {st}', 'x': x, 'z': z})
    for wkb, cl, nm in con.execute(f"SELECT ST_AsWKB(geometry), class, names.primary FROM 'raw/overture/segment.parquet' WHERE {where} AND subtype='road'").fetchall():
        g = shapely.from_wkb(bytes(wkb))
        out['r'].append({'c': cl, 'n': nm, 'pts': [loc(x, y) for x, y in g.coords]})
    json.dump(out, open('work/detail_fp.json', 'w'))
    print('work/detail_fp.json', len(out['b']), 'outlines', len(out['a']), 'addresses', len(out['r']), 'road segments')


if __name__ == '__main__':
    os.makedirs('raw/detail/img', exist_ok=True); os.makedirs('work', exist_ok=True)
    size = f'{G.W},{G.H}'
    export(NAIP, dict(size=size, format='png', pixelType='U8', bandIds='0,1,2'), 'raw/detail/img/naip_rgb.png', G.LAT_TOP, G.LAT_BOT)
    export(NAIP, dict(size=size, format='png', pixelType='U8', bandIds='3,0,1'), 'raw/detail/img/naip_nrg.png', G.LAT_TOP, G.LAT_BOT)
    export(DEM, dict(size=f'{G.DW},{G.DH}', format='tiff', pixelType='F32'), 'raw/detail/dem1m.tif', G.DEM_TOP, G.DEM_BOT)
    addresses()
    footprints()
    if not os.path.exists('work/lidar_pointer.npz'):
        subprocess.run([sys.executable, '-I', os.path.join(HERE, 'ept_fetch.py'), 'work/lidar_pointer.npz',
                        str(G.LON0 - 0.0002), str(G.LAT_BOT - 0.00006), str(G.LON1 + 0.0002), str(G.LAT_TOP + 0.00006)], check=True)
