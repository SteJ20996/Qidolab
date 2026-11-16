import os
"""Decals (pools, pitches, parking), trees, water, piers, airport surfaces, places."""
import sys, time, pickle, json, re, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
from bundle import write_bundle
import duckdb, shapely
t0 = time.time()
ZMIN = -NMAX; ZMAX = ZMIN+NTZ*TILE
con = load_ext(duckdb.connect(), 'spatial')
con.execute("SET geometry_always_xy = true")
R = 'raw/overture/'
dem = np.load('work/dem16f.npy')
def ground(x, z):
    return sample_bilinear(dem, (np.asarray(x, float)-XMIN)/16.0, (np.asarray(z, float)-ZMIN)/16.0)
def proj(c):
    out = np.empty_like(c[:, :2]); out[:, 0] = (c[:, 0]-LON0)*MLON; out[:, 1] = -(c[:, 1]-LAT0)*MLAT; return out   # scene x,z
def geoms(sql):
    rows = con.execute(sql).fetchall()
    g = shapely.transform(shapely.from_wkb(np.array([bytes(r[0]) for r in rows], dtype=object)), proj)
    return g, rows
def polys_of(g):
    if g.geom_type == 'Polygon': return [g]
    if g.geom_type == 'MultiPolygon': return list(g.geoms)
    return []
def inreg(x, z): return XMIN <= x < XMAX and ZMIN <= z < ZMAX
tiles = {}
def T(x, z):
    tx, tz = int((x-XMIN)//TILE), int((z-ZMIN)//TILE)
    return tiles.setdefault((tx, tz), {'d': [], 't': []}), XMIN+tx*TILE+TILE/2, ZMIN+tz*TILE+TILE/2
def add_decal(g, kind, tol):
    n = 0
    for p in polys_of(g):
        p = p.simplify(tol, preserve_topology=True)
        if p.is_empty or p.geom_type != 'Polygon' or p.area < 8: continue
        c = p.centroid
        if not inreg(c.x, c.y): continue
        t, ox, oz = T(c.x, c.y)
        r = np.asarray(p.exterior.coords)[:-1]
        if len(r) < 3 or len(r) > 250: continue
        a = np.empty((len(r), 2), np.int32); a[:, 0] = np.rint((r[:, 0]-ox)*8); a[:, 1] = np.rint((r[:, 1]-oz)*8)
        if np.abs(a).max() > 32000: continue
        t['d'].append((kind, a.astype(np.int16))); n += 1
    return n
# ---------------- pools
g, rows = geoms(f"SELECT ST_AsWKB(geometry) FROM '{R}water.parquet' WHERE class='swimming_pool' AND ST_GeometryType(geometry) IN ('POLYGON','MULTIPOLYGON')")
n = sum(add_decal(x, 1, 0.25) for x in g if x.area >= 10); print('pools', n, time.time()-t0)
# ---------------- pitches
SPORT = {'tennis': 10, 'pickleball': 10, 'basketball': 11, 'volleyball': 11, 'american_handball': 11, 'baseball': 12, 'softball': 12, 'soccer': 13, 'american_football': 13,
         'athletics': 14, 'running': 14, 'beachvolleyball': 15, 'equestrian': 15}
g, rows = geoms(f"SELECT ST_AsWKB(geometry), source_tags['sport'], class FROM '{R}land_use.parquet' WHERE class IN ('pitch','track') AND ST_GeometryType(geometry) IN ('POLYGON','MULTIPOLYGON')")
n = 0
for x, r in zip(g, rows):
    if x.area < 60: continue
    k = 14 if r[2] == 'track' else SPORT.get((r[1] or '').split(';')[0], 16)
    n += add_decal(x, k, 0.6)
print('pitches', n, time.time()-t0)
# ---------------- parking lots
g, rows = geoms(f"SELECT ST_AsWKB(geometry) FROM '{R}infrastructure.parquet' WHERE class='parking' AND ST_GeometryType(geometry) IN ('POLYGON','MULTIPOLYGON')")
n = sum(add_decal(x, 2, 1.4) for x in g if x.area >= 500); print('parking', n, time.time()-t0)
# ---------------- trees
rows = con.execute(f"SELECT ST_X(geometry), ST_Y(geometry), source_tags['leaf_type'], source_tags['genus'] FROM '{R}land.parquet' WHERE class='tree' AND ST_GeometryType(geometry)='POINT'").fetchall()
PALM = ('phoenix', 'washingtonia', 'archontophoenix', 'syagrus', 'brahea', 'trachycarpus')
n = 0
for lon, lat, leaf, genus in rows:
    x = (lon-LON0)*MLON; z = -(lat-LAT0)*MLAT
    if not inreg(x, z): continue
    kind = 1 if (leaf == 'palm' or (genus or '').lower() in PALM) else 2 if leaf == 'needleleaved' else 0
    t, ox, oz = T(x, z)
    t['t'].append((int(round((x-ox+TILE/2)*8)), int(round((z-oz+TILE/2)*8)), kind)); n += 1
print('trees', n, time.time()-t0)
pickle.dump(tiles, open('work/misc_tiles.pkl', 'wb'), protocol=4)
# ================================================================= world bundle
arrays = {}; meta = {}
def pack_rings(name, rings, attrs):
    """rings: list of float (N,2) arrays in scene metres -> int32 decimetres, concatenated."""
    cnt = np.array([len(r) for r in rings], np.uint32)
    pts = np.rint(np.concatenate(rings)*10).astype(np.int32) if rings else np.zeros((0, 2), np.int32)
    arrays[name+'_n'] = cnt; arrays[name+'_p'] = pts
    for k, v in attrs.items(): arrays[name+'_'+k] = np.asarray(v)
# ---------------- inland water
g, rows = geoms(f"""SELECT ST_AsWKB(geometry), subtype, class, names.primary FROM '{R}water.parquet'
    WHERE ST_GeometryType(geometry) IN ('POLYGON','MULTIPOLYGON') AND
    (subtype IN ('lake','pond') OR (subtype='reservoir' AND class='reservoir') OR (subtype='water' AND class='water') OR subtype='canal')""")
land = np.load('work/land16.npy')
rings = []; holes_of = []; wnames = []
for x, r in zip(g, rows):
    for p in polys_of(x):
        if p.area < 1200: continue
        p = p.simplify(1.5, preserve_topology=True)
        if p.is_empty or p.geom_type != 'Polygon': continue
        c = p.representative_point()
        if not inreg(c.x, c.y): continue
        # skip polygons that are really sea (outside the land mask)
        if not land[min(land.shape[0]-1, int((c.y-ZMIN)/16)), min(land.shape[1]-1, int((c.x-XMIN)/16))]: continue
        ext = np.asarray(p.exterior.coords)[:-1]
        hs = [np.asarray(h.coords)[:-1] for h in p.interiors if shapely.Polygon(h).area > 300][:20]
        rings.append(ext); holes_of.append(len(hs)); rings += hs
        if r[3] and p.area > 30000: wnames.append({'n': r[3], 'x': round(c.x), 'z': round(c.y), 'a': round(p.area)})
# layout: for each polygon -> exterior ring then its holes; water_h = number of holes per polygon
pack_rings('water', rings, {'h': np.array(holes_of, np.uint8)})
meta['waterNames'] = wnames
print('water polys', len(holes_of), 'rings', len(rings), 'pts', sum(len(r) for r in rings), time.time()-t0)
# ---------------- piers
g, rows = geoms(f"SELECT ST_AsWKB(geometry), names.primary FROM '{R}infrastructure.parquet' WHERE subtype='pier'")
lines = []; lw = []; lh = []; prings = []; ph = []
for x, r in zip(g, rows):
    nm = (r[1] or '')
    if x.geom_type == 'LineString':
        if x.length < 6: continue
        c = np.asarray(x.simplify(0.3).coords)
        m = c.mean(0)
        if not inreg(m[0], m[1]): continue
        big = x.length > 230 or bool(re.search(r'\bPier\b', nm)) and x.length > 120
        lines.append(c); lw.append(7.0 if big else 2.2 if x.length < 60 else 2.8); lh.append(6.0 if big else 0.9)
    else:
        for p in polys_of(x):
            if p.area < 30: continue
            p = p.simplify(0.4, preserve_topology=True)
            c = p.centroid
            if p.geom_type != 'Polygon' or not inreg(c.x, c.y): continue
            prings.append(np.asarray(p.exterior.coords)[:-1]); ph.append(6.0 if p.area > 2500 else 1.2)
pack_rings('pierl', lines, {'w': np.array(lw, np.float32), 'y': np.array(lh, np.float32)})
pack_rings('pierp', prings, {'y': np.array(ph, np.float32)})
print('pier lines', len(lines), 'polys', len(prings), time.time()-t0)
# ---------------- airports
g, rows = geoms(f"SELECT ST_AsWKB(geometry), class, source_tags['width'], source_tags['ref'] FROM '{R}infrastructure.parquet' WHERE subtype='airport' AND class IN ('runway','taxiway','taxilane','apron','stopway')")
def num(s, d):
    try:
        v = float(re.sub(r"[^0-9.]", '', s))
        return v*0.3048 if "'" in s else v
    except Exception: return d
al = []; aw = []; ak = []; ap = []; refs = []
for x, r in zip(g, rows):
    if x.geom_type == 'LineString':
        c = np.asarray(x.simplify(0.3).coords); m = c.mean(0)
        if not inreg(m[0], m[1]): continue
        kind = {'runway': 0, 'stopway': 0, 'taxiway': 1, 'taxilane': 2}[r[1]]
        w = num(r[2], 45.0) if (kind == 0 and r[2]) else (45.0 if kind == 0 else 23.0 if kind == 1 else 12.0)
        if kind == 0: w = min(max(w, 18.0), 70.0); refs.append({'ref': r[3], 'len': round(x.length), 'x': round(m[0]), 'z': round(m[1])})
        al.append(c); aw.append(w); ak.append(kind)
    elif r[1] in ('apron', 'runway'):
        for p in polys_of(x):
            p = p.simplify(1.0, preserve_topology=True); c = p.centroid
            if p.geom_type == 'Polygon' and p.area > 400 and inreg(c.x, c.y): ap.append(np.asarray(p.exterior.coords)[:-1])
pack_rings('airl', al, {'w': np.array(aw, np.float32), 'k': np.array(ak, np.uint8)})
pack_rings('airp', ap, {})
meta['runways'] = refs
print('airport lines', len(al), 'aprons', len(ap), time.time()-t0)
raw = write_bundle('out/data/world.bin', meta, arrays)
import os; print('world.bin', raw, os.path.getsize('out/data/world.bin'))
# ================================================================= places
rows = con.execute(f"""SELECT a.names.primary, ST_AsWKB(a.geometry), d.population, d.class, ST_X(d.geometry), ST_Y(d.geometry), d.names.common['zh-Hant'], d.names.common['zh'], d.wikidata
    FROM '{R}division_area.parquet' a LEFT JOIN '{R}division.parquet' d ON a.division_id=d.id WHERE a.subtype='locality' AND a.class='land'""").fetchall()
cities = []
for nm, wkb, pop, cl, lon, lat, zht, zh, wd in rows:
    gm = shapely.transform(shapely.from_wkb(bytes(wkb)), proj)
    clip = gm.intersection(shapely.box(XMIN-200, ZMIN-200, XMAX+200, ZMAX+200))
    if clip.is_empty or clip.area < 0.25*gm.area and clip.area < 3e6: continue
    s = gm.simplify(18.0, preserve_topology=True)
    rs = []
    for p in polys_of(s):
        if p.area < 4e4: continue
        rs.append(np.rint(np.asarray(p.exterior.coords)).astype(int).ravel().tolist())
        for h in p.interiors:
            if shapely.Polygon(h).area > 4e4: rs.append(np.rint(np.asarray(h.coords)).astype(int).ravel().tolist())
    if lon is None:
        c = gm.representative_point(); lx, lz = c.x, c.y
    else:
        lx, lz = (lon-LON0)*MLON, -(lat-LAT0)*MLAT
    if not inreg(lx, lz):
        c = clip.representative_point(); lx, lz = c.x, c.y
    cities.append({'n': nm, 'zh': zht or None, 'zh2': zh, 'pop': pop, 'cls': cl, 'x': round(lx), 'z': round(lz), 'area': round(gm.area/1e6, 1), 'rings': rs, 'wd': wd})
cities.sort(key=lambda c: -(c['pop'] or 0))
print('cities', len(cities), 'ring pts', sum(len(r)//2 for c in cities for r in c['rings']))
rows = con.execute(f"SELECT names.primary, ST_AsWKB(geometry) FROM '{R}division_area.parquet' WHERE subtype='county' AND class='land'").fetchall()
counties = []
for nm, wkb in rows:
    gm = shapely.transform(shapely.from_wkb(bytes(wkb)), proj).simplify(40.0)
    b = gm.boundary.intersection(shapely.box(XMIN, ZMIN, XMAX, ZMAX))
    ls = [b] if b.geom_type == 'LineString' else list(getattr(b, 'geoms', []))
    counties.append({'n': nm, 'lines': [np.rint(np.asarray(l.coords)).astype(int).ravel().tolist() for l in ls if l.geom_type == 'LineString' and l.length > 300]})
rows = con.execute(f"SELECT names.primary, elevation, ST_X(geometry), ST_Y(geometry) FROM '{R}land.parquet' WHERE class='peak' AND names.primary IS NOT NULL").fetchall()
peaks = []
for nm, el, lon, lat in rows:
    x = (lon-LON0)*MLON; z = -(lat-LAT0)*MLAT
    if inreg(x, z): peaks.append({'n': nm, 'ele': el if el else round(float(ground(x, z))), 'x': round(x), 'z': round(z)})
rows = con.execute(f"SELECT names.primary, subtype, ST_X(geometry), ST_Y(geometry), population FROM '{R}division.parquet' WHERE subtype IN ('neighborhood','macrohood')").fetchall()
hoods = []
for nm, st, lon, lat, pop in rows:
    x = (lon-LON0)*MLON; z = -(lat-LAT0)*MLAT
    if inreg(x, z): hoods.append({'n': nm, 't': st, 'x': round(x), 'z': round(z)})
g, rows = geoms(f"SELECT ST_AsWKB(geometry), names.primary FROM '{R}land.parquet' WHERE class='beach' AND names.primary IS NOT NULL AND ST_GeometryType(geometry) IN ('POLYGON','MULTIPOLYGON')")
beaches = []
for x, r in zip(g, rows):
    c = x.representative_point()
    if inreg(c.x, c.y) and x.area > 20000: beaches.append({'n': r[1], 'x': round(c.x), 'z': round(c.y), 'a': round(x.area)})
json.dump({'cities': cities, 'counties': counties, 'peaks': peaks, 'hoods': hoods, 'beaches': beaches}, open('work/places_raw.json', 'w'), ensure_ascii=False)
print('places', len(cities), len(counties), len(peaks), len(hoods), len(beaches), os.path.getsize('work/places_raw.json'), time.time()-t0)
print('decal tiles', len(tiles), 'decals', sum(len(t['d']) for t in tiles.values()))
