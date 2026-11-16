"""Write data/manifest.json (pack list, sizes, provenance) and sync the built data into the app folder."""
import json, os, sys, shutil, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
dst = sys.argv[1]
idx = json.load(open('work/pack_index.json'))
files = {}
for root, _, fs in os.walk('out/data'):
    for f in fs:
        p = os.path.join(root, f); files[os.path.relpath(p, 'out/data')] = os.path.getsize(p)
man = {
    'version': 1,
    'generated': '2026-11-16',
    'sources': {
        'vector': 'Overture Maps Foundation release 2026-10-21.0 (buildings, transportation, base, divisions)',
        'elevation': 'Mapzen/AWS Terrain Tiles (Terrarium), USGS 3DEP within the US',
        'imagery': 'USGS The National Map: USGSImageryOnly (NAIP)',
        'detail': 'USGS 3DEP lidar point cloud (CA LosAngeles 2016) and 1 m DEM; USDA NAIP via the USGS image service',
    },
    'packs': sorted(idx['packs'].keys()),
    'bytes': sum(files.values()),
}
json.dump(man, open('out/data/manifest.json', 'w'), separators=(',', ':'))
if os.path.isdir(dst): shutil.rmtree(dst)
shutil.copytree('out/data', dst)
print('synced', len(files)+1, 'files', round(man['bytes']/1e6, 1), 'MB ->', dst)
