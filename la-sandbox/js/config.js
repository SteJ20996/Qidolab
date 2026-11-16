// Projection and region constants. They mirror scripts/la-sandbox/geo.py; change both together.
// Scene axes: +X east, +Y up, +Z south (z = -north), units are metres from the origin below.
export const GEO = {
  LAT0: 34.05,
  LON0: -118.25,
  MLAT: 110923.29916531483,
  MLON: 92330.58996171257,
  // inner (detailed) region
  XMIN: -66000, XMAX: 62000, ZMIN: -38000, ZMAX: 54000,
  // outer (context) region
  OXMIN: -210000, OXMAX: 210000, OZMIN: -170000, OZMAX: 180000,
  TILE: 2000, NTX: 64, NTZ: 46, PACK: 4,
  TZ_STD: -8, // Pacific Standard Time
};

export function lonLatToXZ(lon, lat) {
  return [(lon - GEO.LON0) * GEO.MLON, -(lat - GEO.LAT0) * GEO.MLAT];
}
export function xzToLonLat(x, z) {
  return [GEO.LON0 + x / GEO.MLON, GEO.LAT0 - z / GEO.MLAT];
}

// Quality tiers. Radii are metres from the camera; "tex" caps how many 16 m ground tiles stay resident.
export const QUALITY = {
  low: { dpr: 1, msaa: 0, bloom: true, shadow: 1024, house: 2600, block: 7000, roadMinor: 2400, roadMid: 6000, decal: 1400, tree: 700, lamp: 1500, tex: 6, halfMaps: true, buildMs: 5 },
  medium: { dpr: 1.25, msaa: 4, bloom: true, shadow: 2048, house: 4200, block: 11000, roadMinor: 3800, roadMid: 9000, decal: 2400, tree: 1200, lamp: 2600, tex: 16, halfMaps: false, buildMs: 7 },
  high: { dpr: 2, msaa: 4, bloom: true, shadow: 4096, house: 6000, block: 15000, roadMinor: 5200, roadMid: 12000, decal: 3200, tree: 1700, lamp: 3600, tex: 40, halfMaps: false, buildMs: 8 },
};

export function pickQuality() {
  const ua = navigator.userAgent || '';
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
  const mem = navigator.deviceMemory || 8;
  if (mobile || mem <= 4) return 'low';
  if (mem >= 8 && (navigator.hardwareConcurrency || 4) >= 8) return 'high';
  return 'medium';
}
