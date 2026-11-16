import sys
import duckdb, os, time, json, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import remote_duck
con=remote_duck()
con.execute("SET threads=4")
X0,Y0,X1,Y1=-118.97,33.56,-117.58,34.40
hits=json.load(open('work/stac_hits.json'))
files={}
for coll,h,b,assets in hits:
    theme,typ=coll.split('/')[-3:-1]
    files.setdefault(typ,[]).append(assets['aws'] if 'aws' in assets else list(assets.values())[0])
only=sys.argv[1:] 
os.makedirs('raw/overture',exist_ok=True)
W=f"bbox.xmax>{X0} AND bbox.xmin<{X1} AND bbox.ymax>{Y0} AND bbox.ymin<{Y1}"
for typ,urls in files.items():
    if only and typ not in only: continue
    if typ in ('address','connector','bathymetry','division_boundary'): continue
    out=f'raw/overture/{typ}.parquet'
    if os.path.exists(out): print('skip',typ); continue
    t=time.time()
    lst=','.join("'"+u+"'" for u in urls)
    extra=''
    if typ=='place': extra=" AND confidence>0.6"
    q=f"COPY (SELECT * EXCLUDE(sources) FROM read_parquet([{lst}], union_by_name=true) WHERE {W}{extra}) TO '{out}.tmp' (FORMAT parquet, COMPRESSION zstd)"
    try:
        con.execute(q)
        os.rename(out+'.tmp',out)
        n=con.execute(f"select count(*) from read_parquet('{out}')").fetchone()[0]
        print(typ, n, 'rows', round(os.path.getsize(out)/1e6,1),'MB', round(time.time()-t,1),'s', flush=True)
    except Exception as e:
        print('ERR',typ,str(e)[:400], flush=True)
