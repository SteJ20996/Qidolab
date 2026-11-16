import sys
import duckdb, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import remote_duck
con=remote_duck()
B='https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/2026-10-21.0/theme=base/type=land/'
# every land file whose bbox can touch the outer region (from the STAC listing: parts 1, 2, 11)
hits=json.load(open('work/stac_hits.json'))
urls=[a['aws'] for c,h,b,a in hits if '/base/land/' in c]
X0,Y0,X1,Y1=-120.6,32.35,-115.9,35.65
lst=','.join("'"+u+"'" for u in urls)
t=time.time()
con.execute(f"COPY (SELECT id, subtype, class, names, geometry, bbox FROM read_parquet([{lst}]) WHERE subtype='land' AND bbox.xmax>{X0} AND bbox.xmin<{X1} AND bbox.ymax>{Y0} AND bbox.ymin<{Y1}) TO 'raw/overture/land_outer.parquet' (FORMAT parquet)")
print(con.execute("select class, count(*), sum(ST_NPoints(geometry)) from 'raw/overture/land_outer.parquet' group by 1").fetchall(), time.time()-t)
