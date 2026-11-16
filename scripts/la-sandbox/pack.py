"""Assemble streaming packs (4x4 tiles), the skyline bundle and the major-road bundle."""
import sys, time, pickle, os, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
from bundle import write_bundle
t0 = time.time()
ZMIN = -NMAX
PACK = 4
B = pickle.load(open('work/bld_tiles.pkl', 'rb')); btiles, sky = B['tiles'], B['sky']
RD = pickle.load(open('work/road_tiles.pkl', 'rb')); rtiles, major = RD['tiles'], RD['major']
mtiles = pickle.load(open('work/misc_tiles.pkl', 'rb'))
def morton(x, z):
    def spread(v):
        v = v.astype(np.uint64) & 0xffff
        v = (v | (v << 8)) & 0x00FF00FF; v = (v | (v << 4)) & 0x0F0F0F0F; v = (v | (v << 2)) & 0x33333333; v = (v | (v << 1)) & 0x55555555
        return v
    return spread(x >> 3) | (spread(z >> 3) << 1)
def delta_rings(rings):
    """list of int (N,2) arrays -> concatenated int16 with first vertex absolute, rest deltas."""
    out = []
    for r in rings:
        r = r.astype(np.int32); d = r.copy(); d[1:] -= r[:-1]
        assert np.abs(d).max() < 32768
        out.append(d.astype(np.int16))
    return np.concatenate(out) if out else np.zeros((0, 2), np.int16)
class Acc:
    def __init__(self):
        self.a = {}
    def add(self, k, v):
        self.a.setdefault(k, []).append(np.asarray(v))
    def done(self):
        return {k: np.concatenate(v) for k, v in self.a.items() if len(v)}
def enc_simple(acc, s):
    area = (s['hw'].astype(np.float32)/4.0)*(s['hl'].astype(np.float32)/4.0)
    s = s[area >= 40.0]
    x = (s['x'] >> 3).astype(np.int32); z = (s['z'] >> 3).astype(np.int32)       # 1/4 m
    o = np.argsort(morton(x.astype(np.uint16), z.astype(np.uint16)), kind='stable'); s = s[o]; x = x[o]; z = z[o]
    dx = x.copy(); dx[1:] -= x[:-1]; dz = z.copy(); dz[1:] -= z[:-1]              # deltas along the Morton order
    a = s['ang'].astype(np.int32); a90 = a & 127; swap = (a >> 7).astype(np.uint8)
    da = a90.copy(); da[1:] = (a90[1:]-a90[:-1]) & 127
    acc.add('s_x', dx.astype(np.int16)); acc.add('s_z', dz.astype(np.int16))
    acc.add('s_hw', (s['hw']+1) >> 1); acc.add('s_hl', (s['hl']+1) >> 1); acc.add('s_ang', da.astype(np.uint8)); acc.add('s_h', (s['h']+1) >> 1)
    acc.add('s_cls', s['cls'] | (swap << 6))
    return len(s)
def enc_polys(acc, polys):
    names = []; nr = 0; nv = 0
    for i, (rings, h, base, cls, name, roof, roof_h, cont) in enumerate(polys):
        acc.add('p_rn', np.array([len(rings)], np.uint8)); acc.add('p_vn', np.array([len(r) for r in rings], np.uint8))
        acc.add('p_h', np.array([min(65535, round(h*10))], np.uint16)); acc.add('p_b', np.array([min(65535, round(base*10))], np.uint16))
        acc.add('p_c', np.array([cls | (roof << 4) | (cont << 6)], np.uint8)); acc.add('p_rh', np.array([min(255, round(roof_h*2))], np.uint8))
        acc.add('p_v', delta_rings(rings).ravel()); nr += len(rings); nv += sum(len(r) for r in rings)
        if name: names.append([i, name])
    return len(polys), nr, nv, names
def enc_roads(acc, chains, ox, oz):
    names = []; idx = {}; nv = 0
    chains = sorted(chains, key=lambda c: (c['cls'], c['name'] or ''))
    for c in chains:
        q = np.empty((len(c['pts']), 2), np.int32); q[:, 0] = np.rint((c['pts'][:, 0]-ox)*4); q[:, 1] = np.rint((c['pts'][:, 1]-oz)*4)
        keep = np.ones(len(q), bool); keep[1:] = np.any(q[1:] != q[:-1], 1)
        fl = c['fl'].copy(); dl = c['dl']
        if not keep.all():        # fold flags of dropped duplicates into the kept neighbour
            for i in np.nonzero(~keep)[0]: fl[i-1] |= fl[i] & 1
            q = q[keep]; fl = fl[keep]; dl = dl[keep]
        if len(q) < 2 or np.abs(q).max() > 32000: continue
        ni = 0
        if c['name']:
            ni = idx.get(c['name'])
            if ni is None: names.append(c['name']); ni = idx[c['name']] = len(names)
        acc.add('r_c', np.array([c['cls']], np.uint8)); acc.add('r_o', np.array([c['ow']], np.uint8)); acc.add('r_w', np.array([round(c['w']*4)], np.uint8))
        acc.add('r_n', np.array([len(q)], np.uint16)); acc.add('r_nm', np.array([ni], np.uint16))
        acc.add('r_v', delta_rings([q]).ravel()); acc.add('r_d', np.clip(np.rint(dl*4), 0, 255).astype(np.uint8)); acc.add('r_f', fl.astype(np.uint8))
        nv += len(q)
    return len(acc.a.get('r_c', [])), nv, names
tot = {'packs': 0, 'bytes': 0, 'simple': 0, 'poly': 0, 'chains': 0, 'decals': 0, 'trees': 0}
allkeys = set(btiles) | set(rtiles) | set(mtiles)
packs = {}
for k in allkeys: packs.setdefault((k[0]//PACK, k[1]//PACK), []).append(k)
index = {}
for (px, pz), keys in sorted(packs.items()):
    acc = Acc(); tmeta = []
    for (tx, tz) in sorted(keys, key=lambda k: (k[1], k[0])):
        ox, oz = XMIN+tx*TILE+TILE/2, ZMIN+tz*TILE+TILE/2
        m = {'x': tx, 'z': tz}
        b = btiles.get((tx, tz))
        m['s'] = enc_simple(acc, b['s']) if b and b['s'] is not None else 0
        if b and b['p']:
            n, nr, nv, names = enc_polys(acc, b['p']); m['p'] = [n, nr, nv]
            if names: m['bn'] = names
        r0 = len(acc.a.get('r_c', []))
        if (tx, tz) in rtiles:
            _, nv, names = enc_roads(acc, rtiles[(tx, tz)], ox, oz); m['r'] = [len(acc.a.get('r_c', []))-r0, nv]
            if names: m['rn'] = names
        mt = mtiles.get((tx, tz))
        if mt and mt['d']:
            for kind, a in mt['d']:
                acc.add('d_k', np.array([kind], np.uint8)); acc.add('d_n', np.array([len(a)], np.uint8)); acc.add('d_v', delta_rings([a]).ravel())
            m['d'] = [len(mt['d']), sum(len(a) for _, a in mt['d'])]
        if mt and mt['t']:
            t = np.array(mt['t'], np.int32); t = t[np.lexsort((t[:, 0], t[:, 1]))]
            acc.add('t_x', np.clip(t[:, 0], 0, 15999).astype(np.uint16)); acc.add('t_z', np.clip(t[:, 1], 0, 15999).astype(np.uint16)); acc.add('t_k', t[:, 2].astype(np.uint8)); m['t'] = len(t)
        tot['simple'] += m['s']; tot['poly'] += m.get('p', [0])[0]; tot['chains'] += m.get('r', [0])[0]; tot['decals'] += m.get('d', [0])[0]; tot['trees'] += m.get('t', 0)
        tmeta.append(m)
    p = f'out/data/packs/p_{px}_{pz}.bin'
    write_bundle(p, {'px': px, 'pz': pz, 'tiles': tmeta}, acc.done(), split=('s_x','s_z','p_v','r_v','d_v','p_h','t_x','t_z','r_n','r_nm'))
    sz = os.path.getsize(p); tot['packs'] += 1; tot['bytes'] += sz
    index[f'{px}_{pz}'] = sz
print('packs', tot, 'max', max(index.values()), time.time()-t0)
# ---- skyline
acc = Acc(); tmeta = []; n = 0
for (tx, tz), v in sorted(sky.items(), key=lambda kv: (kv[0][1], kv[0][0])):
    k, nr, nv, names = enc_polys(acc, v['p']); m = {'x': tx, 'z': tz, 'p': [k, nr, nv]}
    if names: m['bn'] = names
    tmeta.append(m); n += k
write_bundle('out/data/skyline.bin', {'tiles': tmeta}, acc.done(), split=('s_x','s_z','p_v','r_v','d_v','p_h','t_x','t_z','r_n','r_nm')); print('skyline polys', n, os.path.getsize('out/data/skyline.bin'))
# ---- major roads
acc = Acc(); tmeta = []; bt = {}
for c in major: bt.setdefault(c['tile'], []).append(c)
for (tx, tz), cs in sorted(bt.items(), key=lambda kv: (kv[0][1], kv[0][0])):
    r0 = len(acc.a.get('r_c', []))
    _, nv, names = enc_roads(acc, cs, XMIN+tx*TILE+TILE/2, ZMIN+tz*TILE+TILE/2)
    m = {'x': tx, 'z': tz, 'r': [len(acc.a.get('r_c', []))-r0, nv]}
    if names: m['rn'] = names
    tmeta.append(m)
write_bundle('out/data/roads_major.bin', {'tiles': tmeta}, acc.done(), split=('s_x','s_z','p_v','r_v','d_v','p_h','t_x','t_z','r_n','r_nm')); print('major roads', len(major), os.path.getsize('out/data/roads_major.bin'))
json.dump({'pack': PACK, 'tile': TILE, 'ntx': NTX, 'ntz': NTZ, 'xmin': XMIN, 'zmin': ZMIN, 'packs': index}, open('work/pack_index.json', 'w'))
