"""Georeference of the Pointer Drive detail rasters.

The ArcGIS image servers widen the requested box to the aspect ratio of the requested size, so the extent that
comes back (reported by f=json) is not the one asked for. These are the extents actually returned.
"""
LON0, LON1 = -117.8605, -117.8530
LAT_TOP, LAT_BOT = 33.982744692374354, 33.976255307625649        # NAIP export, 2308 x 1997
DEM_TOP, DEM_BOT = 33.982746026011569, 33.976253973988442        # 3DEP export, 692 x 599
W, H = 2308, 1997
DW, DH = 692, 599
MLAT, MLON, LAT0, LONC = 110923.29916531483, 92330.58996171257, 34.05, -118.25
PXM, PYM = (LON1 - LON0) * MLON / W, (LAT_TOP - LAT_BOT) * MLAT / H     # metres per image pixel (x, y)


def px(lon, lat):
    return (lon - LON0) / (LON1 - LON0) * W, (LAT_TOP - lat) / (LAT_TOP - LAT_BOT) * H


def px_to_lonlat(x, y):
    return LON0 + x / W * (LON1 - LON0), LAT_TOP - y / H * (LAT_TOP - LAT_BOT)


def px_to_scene(x, y):
    lon, lat = px_to_lonlat(x, y)
    return (lon - LONC) * MLON, -(lat - LAT0) * MLAT


def scene_to_px(sx, sz):
    return px(sx / MLON + LONC, LAT0 - sz / MLAT)
