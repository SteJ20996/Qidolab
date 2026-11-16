import json, sys, urllib.request, concurrent.futures as cf
BASE='https://stac.overturemaps.org/2026-10-21.0/'
BBOX=(-118.98,33.56,-117.58,34.40)
def get(u):
    with urllib.request.urlopen(u, timeout=60) as r: return json.load(r)
root=get(BASE+'catalog.json')
out={}
def walk(url, depth=0):
    d=get(url)
    res=[]
    for l in d['links']:
        if l['rel'] in ('child','item'):
            href=urllib.parse.urljoin(url,l['href'])
            res.append((l['rel'],href))
    return d,res
import urllib.parse
themes=[urllib.parse.urljoin(BASE+'catalog.json',l['href']) for l in root['links'] if l['rel']=='child']
print(themes)
allitems=[]
for t in themes:
    d,res=walk(t)
    for rel,href in res:
        if rel=='child':
            d2,res2=walk(href)
            items=[h for r,h in res2 if r=='item']
            print(href, len(items), 'items')
            allitems += [(href,h) for h in items]
        else:
            allitems.append((t,href))
print('total items',len(allitems))
def chk(a):
    coll,h=a
    try:
        it=get(h)
    except Exception as e:
        return (coll,h,None,str(e))
    b=it.get('bbox')
    hit = b and not (b[2]<BBOX[0] or b[0]>BBOX[2] or b[3]<BBOX[1] or b[1]>BBOX[3])
    if hit:
        assets={k:v.get('href') for k,v in it['assets'].items()}
        return (coll,h,b,assets)
    return None
hits=[]
with cf.ThreadPoolExecutor(8) as ex:
    for r in ex.map(chk, allitems):
        if r: hits.append(r)
json.dump(hits, open('work/stac_hits.json','w'), indent=1)
for h in hits: print(h[0].split('/')[-3:-1], h[2], list(h[3].values()) if isinstance(h[3],dict) else h[3])
