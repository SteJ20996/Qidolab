"""Tile downloader: python3 tiles.py <kind> <zoom> <lon0> <lat0> <lon1> <lat1>"""
import sys, os, math, urllib.request, concurrent.futures as cf, time
KINDS={
 'dem':('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png','png',8),
 'usgs':('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}','jpg',6),
}
def lonlat2tile(lon,lat,z):
    n=2**z
    x=(lon+180)/360*n
    y=(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n
    return x,y
def main():
    kind,z=sys.argv[1],int(sys.argv[2]); lon0,lat0,lon1,lat1=map(float,sys.argv[3:7])
    tpl,ext,nthreads=KINDS[kind]
    x0,y1=lonlat2tile(lon0,lat0,z); x1,y0=lonlat2tile(lon1,lat1,z)
    xs=range(int(x0),int(x1)+1); ys=range(int(y0),int(y1)+1)
    d=f'raw/{kind}/{z}'; os.makedirs(d,exist_ok=True)
    jobs=[(x,y) for x in xs for y in ys]
    print(kind,z,'tiles',len(xs),'x',len(ys),'=',len(jobs), 'x',xs[0],xs[-1],'y',ys[0],ys[-1], flush=True)
    def get(j):
        x,y=j; p=f'{d}/{x}_{y}.{ext}'
        if os.path.exists(p) and os.path.getsize(p)>0: return 0
        u=tpl.format(z=z,x=x,y=y)
        for a in range(6):
            try:
                req=urllib.request.Request(u,headers={'User-Agent':'tile-fetch/1.0'})
                with urllib.request.urlopen(req,timeout=60) as r: b=r.read()
                open(p+'.tmp','wb').write(b); os.rename(p+'.tmp',p); return len(b)
            except Exception as e:
                time.sleep(1.5*(a+1)); err=e
        print('FAIL',x,y,err, flush=True); return -1
    tot=0; fail=0
    with cf.ThreadPoolExecutor(nthreads) as ex:
        for r in ex.map(get,jobs):
            if r<0: fail+=1
            else: tot+=r
    print('done bytes',tot,'fail',fail, flush=True)
main()
