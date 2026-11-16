"""Shared projection + region constants for the LA sandbox pipeline."""
import math, os, glob
import numpy as np
LAT0, LON0 = 34.05, -118.25
_phi = math.radians(LAT0)
MLAT = 111132.954 - 559.822*math.cos(2*_phi) + 1.175*math.cos(4*_phi)
MLON = 111412.84*math.cos(_phi) - 93.5*math.cos(3*_phi) + 0.118*math.cos(5*_phi)
# Inner (detailed) region, metres east / north of the origin
XMIN, XMAX = -66000.0, 62000.0
NMIN, NMAX = -54000.0, 38000.0
TILE = 2000.0
NTX, NTZ = int((XMAX-XMIN)/TILE), int((NMAX-NMIN)/TILE)
# Outer (context) region
OXMIN, OXMAX = -210000.0, 210000.0
ONMIN, ONMAX = -180000.0, 170000.0
def ll2xy(lon, lat):
    return (np.asarray(lon)-LON0)*MLON, (np.asarray(lat)-LAT0)*MLAT
def xy2ll(x, n):
    return LON0 + np.asarray(x)/MLON, LAT0 + np.asarray(n)/MLAT
def merc_px(lon, lat, z):
    """Fractional global pixel coords (256px tiles) in Web Mercator."""
    s = 256.0 * 2**z
    x = (np.asarray(lon)+180.0)/360.0*s
    y = (1.0 - np.arcsinh(np.tan(np.radians(lat)))/math.pi)/2.0*s
    return x, y
def load_mosaic(kind, z, ext, decode=None, channels=3):
    """Stitch every tile in raw/<kind>/<z> into one array. Returns (arr, x0px, y0px)."""
    from PIL import Image
    files = glob.glob(f'raw/{kind}/{z}/*.{ext}')
    xs = sorted({int(os.path.basename(f).split('_')[0]) for f in files})
    ys = sorted({int(os.path.basename(f).split('_')[1].split('.')[0]) for f in files})
    W, H = (xs[-1]-xs[0]+1)*256, (ys[-1]-ys[0]+1)*256
    if decode: out = np.zeros((H, W), np.float32)
    else: out = np.zeros((H, W, channels), np.uint8)
    for f in files:
        b = os.path.basename(f); tx = int(b.split('_')[0]); ty = int(b.split('_')[1].split('.')[0])
        im = np.asarray(Image.open(f).convert('RGB'))
        if im.shape[0] != 256:
            im = np.asarray(Image.fromarray(im).resize((256, 256)))
        px, py = (tx-xs[0])*256, (ty-ys[0])*256
        out[py:py+256, px:px+256] = decode(im) if decode else im
    return out, xs[0]*256, ys[0]*256
def terrarium(im):
    im = im.astype(np.float32)
    return im[..., 0]*256.0 + im[..., 1] + im[..., 2]/256.0 - 32768.0
def sample_bilinear(arr, fx, fy):
    """arr[H,W(,C)], fx/fy float pixel-centre coords (pixel i covers [i,i+1))."""
    fx = fx - 0.5; fy = fy - 0.5
    H, W = arr.shape[:2]
    x0 = np.clip(np.floor(fx).astype(np.int32), 0, W-2); y0 = np.clip(np.floor(fy).astype(np.int32), 0, H-2)
    tx = np.clip(fx - x0, 0, 1).astype(np.float32); ty = np.clip(fy - y0, 0, 1).astype(np.float32)
    if arr.ndim == 3: tx = tx[..., None]; ty = ty[..., None]
    a = arr[y0, x0]*(1-tx) + arr[y0, x0+1]*tx
    b = arr[y0+1, x0]*(1-tx) + arr[y0+1, x0+1]*tx
    return a*(1-ty) + b*ty
def grid_lonlat(xmin, xmax, nmin, nmax, res):
    """Pixel-centre lon/lat for a north-up raster (row 0 = north)."""
    W = int(round((xmax-xmin)/res)); H = int(round((nmax-nmin)/res))
    xs = xmin + (np.arange(W)+0.5)*res
    ns = nmax - (np.arange(H)+0.5)*res
    lon = LON0 + xs/MLON; lat = LAT0 + ns/MLAT
    return W, H, lon, lat
def reproject(mos, px0, py0, z, xmin, xmax, nmin, nmax, res, chunk=512):
    W, H, lon, lat = grid_lonlat(xmin, xmax, nmin, nmax, res)
    gx, _ = merc_px(lon, 0*lon+LAT0, z); _, gy = merc_px(0*lat+LON0, lat, z)
    gx = (gx - px0).astype(np.float64); gy = (gy - py0).astype(np.float64)
    shape = (H, W) if mos.ndim == 2 else (H, W, mos.shape[2])
    out = np.zeros(shape, np.float32 if mos.ndim == 2 else np.uint8)
    for r in range(0, H, chunk):
        fy = np.repeat(gy[r:r+chunk, None], W, 1); fx = np.repeat(gx[None, :], fy.shape[0], 0)
        v = sample_bilinear(mos, fx, fy)
        out[r:r+chunk] = v if mos.ndim == 2 else np.clip(v+0.5, 0, 255).astype(np.uint8)
    return out
def load_ext(con, *names):
    """Load DuckDB extensions, preferring files pre-downloaded to work/duckext (useful behind a proxy)."""
    for ext in names:
        local = f'work/duckext/{ext}.duckdb_extension'
        con.execute(f"INSTALL '{local}'" if os.path.exists(local) else f"INSTALL {ext}")
        con.execute(f"LOAD {ext}")
    return con
def remote_duck():
    """Connection able to read Overture's public parquet over HTTPS, honouring HTTPS_PROXY / SSL_CERT_FILE."""
    import duckdb
    con = load_ext(duckdb.connect(), 'httpfs', 'spatial')
    proxy = os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy')
    if proxy: con.execute(f"SET http_proxy='{proxy.split('://')[-1]}'")
    ca = os.environ.get('SSL_CERT_FILE') or os.environ.get('REQUESTS_CA_BUNDLE')
    if ca:
        con.execute(f"SET ca_cert_file='{ca}'"); con.execute("SET enable_server_cert_verification=true")
    con.execute("SET http_retries=8"); con.execute("SET http_timeout=120000")
    return con
if __name__ == '__main__':
    print('MLAT', MLAT, 'MLON', MLON, 'tiles', NTX, NTZ)
    print('inner lon/lat', xy2ll(XMIN, NMIN), xy2ll(XMAX, NMAX))
    print('outer lon/lat', xy2ll(OXMIN, ONMIN), xy2ll(OXMAX, ONMAX))
