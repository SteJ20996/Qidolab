import os
"""Road + rail segments -> attribute-uniform pieces -> bridge deck heights -> merged chains per tile."""
import sys, time, pickle, math, heapq, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
import duckdb, shapely
t0 = time.time()
ZMIN = -NMAX
con = load_ext(duckdb.connect(), 'spatial')
R = 'raw/overture/'
ROADC = {'motorway': 0, 'trunk': 2, 'primary': 3, 'secondary': 4, 'tertiary': 5, 'residential': 6, 'unclassified': 6, 'living_street': 6}
RAILC = {'standard_gauge': 10, 'unknown': 10, 'narrow_gauge': 10, 'light_rail': 11, 'subway': 12, 'tram': 13, 'monorail': 13, 'funicular': 13}
rows = con.execute(f"""SELECT subtype, class, subclass, names.primary, ST_AsWKB(geometry), road_flags, rail_flags, level_rules, access_restrictions
    FROM '{R}segment.parquet'
    WHERE (subtype='road' AND class IN ('motorway','trunk','primary','secondary','tertiary','residential','unclassified','living_street')) OR subtype='rail'""").fetchall()
print('segments', len(rows), time.time()-t0)
dem = np.load('work/dem16f.npy'); DH, DW = dem.shape
def ground(x, z):
    fx = (np.asarray(x)-XMIN)/16.0; fy = (np.asarray(z)-ZMIN)/16.0
    return sample_bilinear(dem, fx, fy)

def intervals(rules, pred):
    out = []
    for r in rules or []:
        if pred(r):
            b = r.get('between'); out.append((0.0, 1.0) if not b else (float(b[0]), float(b[1])))
    return out
def inside(iv, t):
    return any(a-1e-9 <= t <= b+1e-9 for a, b in iv)
def cut(pts, cum, a, b):
    """Sub-polyline between length fractions a..b."""
    L = cum[-1]; la, lb = a*L, b*L
    out = []
    def at(l):
        i = min(max(np.searchsorted(cum, l, side='right')-1, 0), len(pts)-2)
        d = cum[i+1]-cum[i]; t = 0.0 if d <= 0 else (l-cum[i])/d
        return pts[i]+(pts[i+1]-pts[i])*t
    out.append(at(la))
    for i in range(1, len(pts)-1):
        if la+0.05 < cum[i] < lb-0.05: out.append(pts[i])
    out.append(at(lb))
    return np.asarray(out)

pieces = []      # dict(cls, name, ow, bridge, level, pts)
stat = {'tunnel': 0, 'dropped': 0, 'bridge': 0}
for sub, cl, subc, nm, wkb, rflags, railflags, lvl, acc in rows:
    g = shapely.from_wkb(bytes(wkb))
    if g.geom_type != 'LineString': continue
    c = np.asarray(g.coords)
    pts = np.empty((len(c), 2)); pts[:, 0] = (c[:, 0]-LON0)*MLON; pts[:, 1] = -(c[:, 1]-LAT0)*MLAT
    flags = rflags if sub == 'road' else railflags
    def has(f): return lambda r: f in (r.get('values') or [])
    dead = intervals(flags, lambda r: any(v in ('is_abandoned', 'is_disused', 'is_under_construction') for v in (r.get('values') or [])))
    if sub == 'rail':
        if cl not in RAILC: continue
        code = RAILC[cl]
        if cl == 'unknown' and not nm: continue
    else:
        code = ROADC[cl]
        if subc == 'link': code = 1 if cl == 'motorway' else 7
        elif subc not in (None, 'link'): continue
    ow = 0
    for a in acc or []:
        w = a.get('when') or {}
        if a.get('access_type') == 'denied' and w.get('heading') in ('backward', 'forward') and not w.get('mode') and not w.get('using') and not a.get('between'):
            ow = 1 if w['heading'] == 'backward' else -1
    if code in (0, 1): ow = ow or 1
    br = intervals(flags, has('is_bridge')); tu = intervals(flags, has('is_tunnel'))
    lv = [(float((r.get('between') or [0, 1])[0]), float((r.get('between') or [0, 1])[1]), int(r['value'])) for r in (lvl or []) if r.get('value') is not None]
    seg = np.hypot(np.diff(pts[:, 0]), np.diff(pts[:, 1])); cum = np.concatenate([[0], np.cumsum(seg)])
    if cum[-1] < 0.5: continue
    cuts = {0.0, 1.0}
    for iv in br+tu+dead: cuts.update(iv)
    for a, b, v in lv: cuts.update((a, b))
    cuts = sorted(x for x in cuts if 0 <= x <= 1)
    for a, b in zip(cuts[:-1], cuts[1:]):
        if (b-a)*cum[-1] < 0.3: continue
        mid = (a+b)/2
        if inside(dead, mid): stat['dropped'] += 1; continue
        if inside(tu, mid): stat['tunnel'] += 1; continue
        level = 0
        for la, lb, v in lv:
            if la-1e-9 <= mid <= lb+1e-9: level = v
        isb = inside(br, mid)
        if level < 0 and not isb and code in (11, 12): stat['tunnel'] += 1; continue      # buried rail
        p = pts if (a == 0.0 and b == 1.0) else cut(pts, cum, a, b)
        if ow == -1: p = p[::-1]
        if isb: stat['bridge'] += 1
        pieces.append({'cls': code, 'name': nm, 'ow': 1 if ow else 0, 'bridge': isb, 'level': max(level, 1) if isb else 0, 'pts': p})
print('pieces', len(pieces), stat, time.time()-t0)
del rows
# ---- simplify
TOL = {0: 0.5, 1: 0.5, 2: 0.5, 3: 0.6, 4: 0.6, 5: 0.7, 6: 0.8, 7: 0.6, 10: 0.5, 11: 0.5, 12: 0.5, 13: 0.4}
ls = shapely.linestrings(np.concatenate([p['pts'] for p in pieces]), indices=np.repeat(np.arange(len(pieces)), [len(p['pts']) for p in pieces]))
tol = np.array([TOL[p['cls']] for p in pieces])
ls = shapely.simplify(ls, tol, preserve_topology=False)
for p, l in zip(pieces, ls):
    c = np.asarray(l.coords)
    if len(c) >= 2: p['pts'] = c
# keep pieces touching the inner region
def inreg(p):
    m = p['pts'].mean(0); return XMIN <= m[0] < XMAX and ZMIN <= m[1] < ZMIN+NTZ*TILE
pieces = [p for p in pieces if inreg(p)]
print('simplified', len(pieces), 'verts', sum(len(p['pts']) for p in pieces), time.time()-t0)
# ---- node graph
def key(pt): return (int(round(pt[0]*4)), int(round(pt[1]*4)))
node_id = {}; node_inc = []; node_xy = []
def nid(pt):
    k = key(pt)
    i = node_id.get(k)
    if i is None:
        i = len(node_inc); node_id[k] = i; node_inc.append([]); node_xy.append((pt[0], pt[1]))
    return i
for si, p in enumerate(pieces):
    a = nid(p['pts'][0]); b = nid(p['pts'][-1]); p['a'] = a; p['b'] = b
    node_inc[a].append((si, 0)); node_inc[b].append((si, 1))
    d = np.hypot(np.diff(p['pts'][:, 0]), np.diff(p['pts'][:, 1])); p['len'] = float(d.sum())
NN = len(node_inc); node_xy = np.asarray(node_xy)
print('nodes', NN, time.time()-t0)
# ---- bridge deck heights (projected Gauss-Seidel on the bridge sub-graph)
gz = ground(node_xy[:, 0], node_xy[:, 1]).astype(np.float64)
bridge_only = np.zeros(NN, bool); nlevel = np.zeros(NN)
for i, inc in enumerate(node_inc):
    if len(inc) >= 2 and all(pieces[s]['bridge'] for s, _ in inc):
        bridge_only[i] = True; nlevel[i] = max(pieces[s]['level'] for s, _ in inc)
bn = np.nonzero(bridge_only)[0]
print('bridge-only nodes', len(bn))
adj = {int(i): [] for i in bn}
for si, p in enumerate(pieces):
    if not p['bridge']: continue
    for u, v in ((p['a'], p['b']), (p['b'], p['a'])):
        if u in adj: adj[u].append((v, max(p['len'], 0.5)))
# distance to the nearest anchor (ground node) along bridges
dist = {i: math.inf for i in adj}; pq = []
for i in adj:
    for v, l in adj[i]:
        if not bridge_only[v] and l < dist[i]: dist[i] = l
    if dist[i] < math.inf: heapq.heappush(pq, (dist[i], i))
while pq:
    d, i = heapq.heappop(pq)
    if d > dist[i]: continue
    for v, l in adj[i]:
        if v in dist and d+l < dist[v]: dist[v] = d+l; heapq.heappush(pq, (dist[v], v))
u = gz.copy(); lb = gz.copy()
for i in adj:
    clear = max(0.0, nlevel[i]*6.0-1.0)
    d = dist[i] if dist[i] < math.inf else 1e9
    lb[i] = gz[i] + min(clear, 0.6+0.075*d)
    u[i] = lb[i]
for it in range(400):
    mx = 0.0
    for i in adj:
        sw = 0.0; sv = 0.0
        for v, l in adj[i]:
            w = 1.0/l; sw += w; sv += w*u[v]
        nv = max(lb[i], sv/sw) if sw > 0 else lb[i]
        mx = max(mx, abs(nv-u[i])); u[i] = nv
    if mx < 0.01: break
delta = np.clip(u-gz, 0.0, 63.0)
print('deck solve iters', it, 'max delta', delta.max(), 'mean', delta[bn].mean() if len(bn) else 0, time.time()-t0)
# ---- chains
deg = np.array([len(x) for x in node_inc])
def out_dir(p, end):
    pts = p['pts']
    v = (pts[1]-pts[0]) if end == 0 else (pts[-2]-pts[-1])
    n = np.hypot(v[0], v[1]); return v/n if n > 0 else v
GROUP = {0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 10: 10, 11: 11, 12: 12, 13: 13}
nxt = {}       # (seg, end) -> (seg2, end2)  : leaving seg via `end` continues into seg2 entering at end2
for i, inc in enumerate(node_inc):
    if len(inc) < 2: continue
    best = {}
    for a, (sa, ea) in enumerate(inc):
        pa = pieces[sa]; da = out_dir(pa, ea); cand = None; cb = 0.82      # cos(35 deg)
        for b, (sb, eb) in enumerate(inc):
            if a == b or sa == sb: continue
            pb = pieces[sb]
            if pb['cls'] != pa['cls'] or pb['name'] != pa['name'] or pb['ow'] != pa['ow']: continue
            if pa['ow'] and ea == eb: continue          # one-way: head must meet tail
            dbv = out_dir(pb, eb); cs = -(da[0]*dbv[0]+da[1]*dbv[1])
            if cs > cb: cb = cs; cand = b
        best[a] = cand
    for a, b in best.items():
        if b is not None and best.get(b) == a and a < b:
            nxt[inc[a]] = inc[b]; nxt[inc[b]] = inc[a]
used = np.zeros(len(pieces), bool); chains = []
MAXLEN = 2400.0
def walk(si, enter_end):
    """Collect pieces starting at si, travelling from enter_end to the other end."""
    seq = []; L = 0.0
    while True:
        used[si] = True; seq.append((si, enter_end)); L += pieces[si]['len']
        ex = 1-enter_end
        n = nxt.get((si, ex))
        if n is None or used[n[0]] or L > MAXLEN: break
        si, enter_end = n
    return seq
order = sorted(range(len(pieces)), key=lambda s: -pieces[s]['len'])
for si in range(len(pieces)):
    if used[si]: continue
    p = pieces[si]
    # find a chain start: walk backwards until no predecessor
    s, e = si, 0; seen = {si}; steps = 0
    while steps < 400:
        n = nxt.get((s, e))
        if n is None or used[n[0]] or n[0] in seen: break
        s, e = n[0], 1-n[1]; seen.add(s); steps += 1
    start_seg, start_end = s, e
    if p['ow']: start_end = 0 if nxt.get((s, 0)) is None or True else 0
    seq = walk(start_seg, start_end)
    while seq:
        chains.append(seq); break
# any leftovers (cycles)
print('chains', len(chains), 'from pieces', len(pieces), time.time()-t0)
out = {}; major = []
WIDTH = {0: (18.0, 18.0), 1: (7.5, 7.5), 2: (11.0, 16.0), 3: (10.5, 19.0), 4: (8.5, 15.0), 5: (7.0, 12.0), 6: (6.5, 9.5), 7: (6.5, 6.5), 10: (3.4, 3.4), 11: (3.4, 3.4), 12: (3.4, 3.4), 13: (2.6, 2.6)}
tot_v = 0; names = {}
for seq in chains:
    P = []; F = []; D = []
    for k, (si, ein) in enumerate(seq):
        p = pieces[si]; pts = p['pts'] if ein == 0 else p['pts'][::-1]
        na, nb = (p['a'], p['b']) if ein == 0 else (p['b'], p['a'])
        n = len(pts)
        fl = np.zeros(n, np.uint8); dl = np.zeros(n, np.float64)
        if p['bridge']:
            fl[:-1] |= 2                      # edge to next vertex is a deck
            fl[1:-1] |= 4                     # interior: interpolate between span ends
        dl[0] = delta[na]; dl[-1] = delta[nb]
        if deg[na] >= 3: fl[0] |= 1
        if deg[nb] >= 3: fl[-1] |= 1
        if k > 0:
            # merge shared vertex: keep junction/deck flags from both
            F[-1][-1] |= fl[0] & 1; F[-1][-1] |= fl[0] & 2
            pts = pts[1:]; fl = fl[1:]; dl = dl[1:]
        P.append(pts); F.append(fl); D.append(dl)
    P = np.concatenate(P); F = np.concatenate(F); D = np.concatenate(D)
    p0 = pieces[seq[0][0]]
    w = WIDTH[p0['cls']][0 if p0['ow'] else 1]
    rec = {'cls': p0['cls'], 'ow': p0['ow'], 'w': w, 'name': p0['name'], 'pts': P, 'fl': F, 'dl': D}
    tot_v += len(P)
    mid = P[len(P)//2]
    if not (XMIN <= mid[0] < XMAX and ZMIN <= mid[1] < ZMIN+NTZ*TILE): continue
    tx, tz = int((mid[0]-XMIN)//TILE), int((mid[1]-ZMIN)//TILE)
    if p0['cls'] in (0, 1, 2): major.append(rec); rec['tile'] = (tx, tz)
    else: out.setdefault((tx, tz), []).append(rec)
pickle.dump({'tiles': out, 'major': major}, open('work/road_tiles.pkl', 'wb'), protocol=4)
print('chain verts', tot_v, 'tiles', len(out), 'major chains', len(major), time.time()-t0)
bycls = {}
for seq in chains:
    c = pieces[seq[0][0]]['cls']; bycls.setdefault(c, [0, 0.0]); bycls[c][0] += 1; bycls[c][1] += sum(pieces[s]['len'] for s, _ in seq)
print({k: (v[0], round(v[1]/1000)) for k, v in sorted(bycls.items())})
