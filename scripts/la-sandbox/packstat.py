import gzip, json, struct, sys, glob, zlib, numpy as np
tot = {}
for f in sorted(glob.glob('out/data/packs/*.bin')):
    raw = gzip.decompress(open(f,'rb').read())
    hl = struct.unpack('<I', raw[4:8])[0]; head = json.loads(raw[8:8+hl]); base = 8+hl
    names = sorted(head['arrays'].items(), key=lambda kv: kv[1]['off'])
    for i,(k,a) in enumerate(names):
        end = names[i+1][1]['off'] if i+1 < len(names) else len(raw)-base
        b = raw[base+a['off']:base+end]
        t = tot.setdefault(k, [0,0,0]); t[0]+=len(b); t[1]+=len(zlib.compress(b,9)); t[2]+=a['len']
    t = tot.setdefault('header', [0,0,0]); t[0]+=hl; t[1]+=len(zlib.compress(raw[8:8+hl],9))
print(f"{'array':8} {'raw MB':>8} {'gz MB':>8} {'count':>10}")
for k,(r,g,n) in sorted(tot.items(), key=lambda kv:-kv[1][1]): print(f"{k:8} {r/1e6:8.2f} {g/1e6:8.2f} {n:10d}")
print('sum gz', sum(v[1] for v in tot.values())/1e6)
