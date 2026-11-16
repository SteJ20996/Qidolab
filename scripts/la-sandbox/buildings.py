import os
"""Buildings -> per-tile simple boxes (oriented rectangles) and polygon footprints."""
import sys, time, pickle, zlib, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
import duckdb, shapely
t0 = time.time()
ZMIN = -NMAX
SKY_H = 30.0
con = load_ext(duckdb.connect(), 'spatial')
R = 'raw/overture/'
CLS = {}
def reg(code, *names):
    for n in names: CLS[n] = code
reg(1, 'house', 'detached', 'semidetached_house', 'terrace', 'static_caravan', 'bungalow', 'cabin', 'hut', 'houseboat', 'farm')
reg(2, 'apartments', 'residential', 'dormitory', 'nursing_home')
reg(3, 'retail', 'commercial', 'supermarket', 'kiosk', 'service', 'restaurant')
reg(4, 'office')
reg(5, 'industrial', 'warehouse', 'factory', 'manufacture', 'hangar')
reg(6, 'civic', 'government', 'public', 'school', 'college', 'university', 'hospital', 'library', 'fire_station', 'police', 'kindergarten', 'post_office', 'military', 'toilets', 'clinic')
reg(7, 'church', 'cathedral', 'mosque', 'synagogue', 'temple', 'chapel', 'religious', 'shrine', 'monastery')
reg(8, 'hotel')
reg(9, 'parking')
reg(10, 'stadium', 'grandstand', 'sports_centre', 'sports_hall', 'theatre', 'cinema', 'pavilion', 'museum')
reg(11, 'shed', 'garage', 'garages', 'roof', 'carport', 'greenhouse', 'farm_auxiliary', 'shelter', 'stable', 'barn', 'outbuilding', 'cowshed', 'sty', 'allotment_house', 'boathouse')
reg(12, 'train_station', 'transportation', 'station', 'terminal')
SUB = {'residential': 2, 'commercial': 3, 'industrial': 5, 'education': 6, 'civic': 6, 'medical': 6, 'religious': 7, 'entertainment': 10,
       'transportation': 12, 'outbuilding': 11, 'agricultural': 11, 'service': 3, 'military': 6}
def proj(c):
    out = np.empty_like(c[:, :2]); out[:, 0] = (c[:, 0]-LON0)*MLON; out[:, 1] = (c[:, 1]-LAT0)*MLAT; return out
def hash01(ids):
    return np.array([(zlib.crc32(i.encode()) & 0xffff)/65535.0 for i in ids])

# ---------------------------------------------------------------- parts
prow = con.execute(f"SELECT building_id, ST_AsWKB(geometry), height, min_height, roof_shape, roof_height, num_floors, min_floor FROM '{R}building_part.parquet'").fetchall()
parts = {}
for bid, wkb, h, mh, rs, rh, nf, mf in prow:
    if bid is None: continue
    if h is None and nf is not None: h = nf*3.4
    if mh is None and mf is not None: mh = mf*3.4
    parts.setdefault(bid, []).append((bytes(wkb), h, mh, rs, rh))
print('parts for', len(parts), 'buildings')

tbl = con.execute(f"""SELECT id, ST_AsWKB(geometry) g, height, num_floors, class, subtype, names.primary nm, has_parts, roof_shape, roof_height, is_underground
                      FROM '{R}building.parquet'""").fetchnumpy()
N = len(tbl['id']); print('rows', N, time.time()-t0)
tiles = {}        # (tx,tz) -> {'s': [arrays...], 'p': [poly records]}
sky = {}          # same structure for tall buildings
def tile_of(x, z):
    return int((x-XMIN)//TILE), int((z-ZMIN)//TILE)
ROOF = {'flat': 0, 'pyramidal': 1, 'hipped': 1, 'gabled': 1, 'dome': 2, 'onion': 2, 'round': 2, 'skillion': 0, 'half_hipped': 1, 'saltbox': 1}
LAST_GID = {}
def add_poly(store, geom, h, base, cls, name, roof=0, roof_h=0.0, gid=None):
    """geom: shapely Polygon in (x, north). Stored in scene coords (x, z=-north)."""
    if geom.is_empty or geom.geom_type != 'Polygon': return 0
    tol = 0.35 if h >= SKY_H else 0.6 if h >= 13 else 0.9
    g = geom.simplify(tol, preserve_topology=True)
    while max([len(g.exterior.coords)] + [len(r.coords) for r in g.interiors]) > 250 and tol < 6:
        tol *= 2; g = geom.simplify(tol, preserve_topology=True)
    if g.is_empty or g.geom_type != 'Polygon' or g.area < 8: return 0
    rings = [np.asarray(g.exterior.coords)[:-1]] + [np.asarray(r.coords)[:-1] for r in g.interiors if shapely.Polygon(r).area > 50.0]
    rings = [r for r in rings if len(r) >= 3][:8]
    if not rings or len(rings[0]) > 255: return 0
    c = g.centroid; cx, cz = c.x, -c.y
    if not (XMIN <= cx < XMAX and ZMIN <= cz < ZMIN+NTZ*TILE): return 0
    tx, tz = tile_of(cx, cz)
    ox, oz = XMIN+tx*TILE+TILE/2, ZMIN+tz*TILE+TILE/2
    q = []
    for r in rings:
        a = np.empty((len(r), 2), np.int32); a[:, 0] = np.rint((r[:, 0]-ox)*8); a[:, 1] = np.rint((-r[:, 1]-oz)*8)
        keep = np.ones(len(a), bool); keep[1:] = np.any(a[1:] != a[:-1], 1)
        if len(a) > 1 and np.all(a[0] == a[-1]): keep[-1] = False
        a = a[keep]
        if len(a) < 3 or np.abs(a).max() > 32000: return 0
        q.append(a.astype(np.int16))
    lk = (id(store), tx, tz); cont = 1 if (gid is not None and LAST_GID.get(lk) == gid) else 0; LAST_GID[lk] = gid
    store.setdefault((tx, tz), {'s': [], 'p': []})['p'].append((q, float(h), float(base), int(cls), name, int(roof), float(roof_h), cont))
    return 1
CH = 300000
stat = {'simple': 0, 'poly': 0, 'sky': 0, 'drop_small': 0, 'drop_out': 0, 'parts': 0}
dens = np.zeros((int((NMAX-NMIN)/64), int((XMAX-XMIN)/64)), np.float32); vol = np.zeros_like(dens)
for s in range(0, N, CH):
    e = min(N, s+CH)
    ids = tbl['id'][s:e]
    g = shapely.from_wkb(np.array([bytes(b) for b in tbl['g'][s:e]], dtype=object)); g = shapely.transform(g, proj)
    # MultiPolygons: keep the largest member
    mp = np.nonzero(shapely.get_type_id(g) == 6)[0]
    for i in mp:
        ps = list(g[i].geoms); g[i] = max(ps, key=lambda p: p.area)
    area = shapely.area(g)
    cen = shapely.get_coordinates(shapely.centroid(g)); cx = cen[:, 0]; cz = -cen[:, 1]
    hh = np.asarray(tbl['height'][s:e], np.float64); nf = np.asarray(tbl['num_floors'][s:e], np.float64)
    hmask = np.ma.getmaskarray(tbl['height'][s:e]); fmask = np.ma.getmaskarray(tbl['num_floors'][s:e])
    hh = np.where(hmask, np.nan, hh); nf = np.where(fmask, np.nan, nf)
    cls_s = tbl['class'][s:e]; sub_s = tbl['subtype'][s:e]; nm_s = tbl['nm'][s:e]
    cmask = np.ma.getmaskarray(cls_s); smask = np.ma.getmaskarray(sub_s); nmask = np.ma.getmaskarray(nm_s)
    cls = np.zeros(e-s, np.uint8)
    for i in range(e-s):
        c = None if cmask[i] else cls_s[i]
        if c in CLS: cls[i] = CLS[c]
        elif not smask[i] and sub_s[i] in SUB: cls[i] = SUB[sub_s[i]]
    cls = np.where((cls == 2) & (area < 330) & (np.nan_to_num(hh, nan=5) < 8.5), 1, cls)      # small "residential" = house
    cls = np.where((cls == 11) & (area > 400), 5, cls)
    r01 = hash01(ids)
    # ---- heights
    est = np.where(cls == 1, 4.2+1.8*r01, np.where(cls == 11, 2.8+0.6*r01, np.where(cls == 5, 7.0+3.0*r01, np.where(area > 1500, 7.5+2*r01, 4.6+2.2*r01))))
    h = np.where(np.isnan(hh), np.where(np.isnan(nf), est, nf*3.3+1.0), hh)
    h = np.where(((cls == 1) | (cls == 11)) & (h > 16), est, h)
    h = np.clip(h, 2.4, 400.0)
    under = np.asarray(np.ma.filled(tbl['is_underground'][s:e], False), bool)
    hasp = np.asarray(np.ma.filled(tbl['has_parts'][s:e], False), bool)
    inreg = (cx >= XMIN) & (cx < XMAX) & (cz >= ZMIN) & (cz < ZMIN+NTZ*TILE)
    ok = inreg & ~under & (area >= 28.0)
    stat['drop_out'] += int((~inreg).sum()); stat['drop_small'] += int((inreg & (area < 28)).sum())
    named = ~nmask
    is_poly = ok & ((area >= 600) | (h >= 13.0) | (named & (area >= 120)) | (cls == 10) & (area >= 300))
    is_simple = ok & ~is_poly
    # density rasters (for night lights / urban mask)
    di = np.clip(((NMAX+cz)/64).astype(int), 0, dens.shape[0]-1); dj = np.clip(((cx-XMIN)/64).astype(int), 0, dens.shape[1]-1); m = ok
    np.add.at(dens, (di[m], dj[m]), area[m]); np.add.at(vol, (di[m], dj[m]), (area*h)[m])
    # ---- simple tier
    idx = np.nonzero(is_simple)[0]
    env = shapely.oriented_envelope(g[idx])
    isp = shapely.get_type_id(env) == 3
    idx = idx[isp]; env = env[isp]
    ec = shapely.get_coordinates(env).reshape(-1, 5, 2)
    e1 = ec[:, 1]-ec[:, 0]; e2 = ec[:, 2]-ec[:, 1]
    l1 = np.hypot(e1[:, 0], e1[:, 1]); l2 = np.hypot(e2[:, 0], e2[:, 1])
    longer = l1 >= l2
    ax = np.where(longer[:, None], e1, e2)
    hl = np.maximum(l1, l2)/2; hw = np.minimum(l1, l2)/2
    sc = np.clip(np.sqrt(area[idx]/np.maximum(l1*l2, 1e-6)), 0.72, 1.0); hl *= sc; hw *= sc
    ang = np.mod(np.arctan2(-ax[:, 1], ax[:, 0]), np.pi)          # scene coords: z = -north
    ocx = (ec[:, 0, 0]+ec[:, 2, 0])/2; ocz = -(ec[:, 0, 1]+ec[:, 2, 1])/2
    good = (hw >= 1.6) & (hl <= 31.8) & (ocx >= XMIN) & (ocx < XMAX) & (ocz >= ZMIN) & (ocz < ZMIN+NTZ*TILE)
    # oversized boxes fall back to polygons
    for i in idx[~good & (hw >= 1.6)]:
        stat['poly'] += add_poly(tiles, g[i], h[i], 0.0, cls[i], None)
    idx = idx[good]; hl = hl[good]; hw = hw[good]; ang = ang[good]; ocx = ocx[good]; ocz = ocz[good]
    c = cls[idx]; a = area[idx]; hs = np.minimum(h[idx], 31.5); rr = r01[idx]
    roof = np.zeros(len(idx), np.uint8)
    housey = (c == 1) | ((c == 0) & (a >= 70) & (a <= 450) & (hs <= 8.5) & (hl/hw < 2.6))
    roof = np.where(housey, np.where(rr < 0.68, 1, 2), roof)
    roof = np.where((c == 2) & (a < 600) & (hs <= 10) & (rr < 0.45), 1, roof)
    roof = np.where((c == 11) & (a < 90) & (rr < 0.6), 2, roof)
    txs = ((ocx-XMIN)//TILE).astype(np.int32); tzs = ((ocz-ZMIN)//TILE).astype(np.int32)
    lx = np.clip(np.rint((ocx-(XMIN+txs*TILE))*32), 0, 63999).astype(np.uint16); lz = np.clip(np.rint((ocz-(ZMIN+tzs*TILE))*32), 0, 63999).astype(np.uint16)
    rec = np.zeros(len(idx), dtype=[('tx', 'i2'), ('tz', 'i2'), ('x', 'u2'), ('z', 'u2'), ('hw', 'u1'), ('hl', 'u1'), ('ang', 'u1'), ('h', 'u1'), ('cls', 'u1'), ('seed', 'u1')])
    rec['tx'] = txs; rec['tz'] = tzs; rec['x'] = lx; rec['z'] = lz
    rec['hw'] = np.clip(np.rint(hw*8), 1, 255); rec['hl'] = np.clip(np.rint(hl*8), 1, 255)
    rec['ang'] = np.rint(ang/np.pi*256).astype(np.int32) % 256; rec['h'] = np.clip(np.rint(hs*8), 1, 255)
    rec['cls'] = c | (roof << 4); rec['seed'] = (rr*255).astype(np.uint8)
    key = rec['tz'].astype(np.int64)*1000+rec['tx']; order = np.argsort(key, kind='stable'); rec = rec[order]; key = key[order]
    cuts = np.nonzero(np.diff(key))[0]+1
    for part in np.split(rec, cuts):
        tiles.setdefault((int(part['tx'][0]), int(part['tz'][0])), {'s': [], 'p': []})['s'].append(part)
    stat['simple'] += len(idx)
    # ---- polygon tier
    for i in np.nonzero(is_poly)[0]:
        name = None if nmask[i] else str(nm_s[i])
        bid = ids[i]
        if hasp[i] and bid in parts and any(p[1] is not None for p in parts[bid]):
            pl = parts[bid]; tall = max((p[1] or 0) for p in pl) >= SKY_H or h[i] >= SKY_H
            first = True
            for wkb, ph, pmh, rs, rh in pl:
                pg = shapely.transform(shapely.from_wkb(wkb), proj)
                ph = h[i] if ph is None else ph; pmh = 0.0 if pmh is None else pmh
                if ph <= pmh+0.5: continue
                for pp in (list(pg.geoms) if pg.geom_type == 'MultiPolygon' else [pg]):
                    k = add_poly(sky if tall else tiles, pp, ph, pmh, cls[i], name if first else None, ROOF.get(rs, 0), rh or 0.0, gid=bid)
                    stat['parts'] += k; first = first and not k
            continue
        rs = None if np.ma.getmaskarray(tbl['roof_shape'][s:e])[i] else tbl['roof_shape'][s:e][i]
        rh = tbl['roof_height'][s:e][i]; rh = 0.0 if (rh is None or np.ma.is_masked(rh) or np.isnan(float(rh))) else float(rh)
        if h[i] >= SKY_H: stat['sky'] += add_poly(sky, g[i], h[i], 0.0, cls[i], name, ROOF.get(rs, 0), rh)
        else: stat['poly'] += add_poly(tiles, g[i], h[i], 0.0, cls[i], name, ROOF.get(rs, 0), rh)
    print(f'{e}/{N}', stat, round(time.time()-t0), 's', flush=True)
for k, v in tiles.items():
    v['s'] = np.concatenate(v['s']) if v['s'] else None
pickle.dump({'tiles': tiles, 'sky': sky}, open('work/bld_tiles.pkl', 'wb'), protocol=4)
np.save('work/bld_density.npy', dens); np.save('work/bld_volume.npy', vol)
print('tiles', len(tiles), 'sky tiles', len(sky), stat, time.time()-t0)
