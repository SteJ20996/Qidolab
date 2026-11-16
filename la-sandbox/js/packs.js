// Streaming packs: each file holds a 4x4 block of 2 km tiles. This module fetches a pack once and
// decodes its tiles on demand into plain typed arrays the layer builders consume.
import { GEO } from './config.js';
import { loadBundle } from './data.js';

export function tileOrigin(tx, tz) {
  return [GEO.XMIN + tx * GEO.TILE, GEO.ZMIN + tz * GEO.TILE];
}

// Prefix sums over a pack's tile list so each tile knows where its slices start.
export function indexTiles(bundle) {
  const out = new Map();
  let s = 0, p = 0, pr = 0, pv = 0, r = 0, rv = 0, d = 0, dv = 0, t = 0;
  for (const m of bundle.meta.tiles) {
    const rec = { tx: m.x, tz: m.z, meta: m, bundle, sOff: s, pOff: p, prOff: pr, pvOff: pv, rOff: r, rvOff: rv, dOff: d, dvOff: dv, tOff: t };
    s += m.s || 0;
    if (m.p) { p += m.p[0]; pr += m.p[1]; pv += m.p[2]; }
    if (m.r) { r += m.r[0]; rv += m.r[1]; }
    if (m.d) { d += m.d[0]; dv += m.d[1]; }
    t += m.t || 0;
    out.set(m.x + ',' + m.z, rec);
  }
  return out;
}

// Small boxes: { n, x, z (metres from tile corner), hw, hl, ang, h, cls, roof }
export function decodeSimple(rec) {
  const n = rec.meta.s || 0, A = rec.bundle.arrays, o = rec.sOff;
  const x = new Float32Array(n), z = new Float32Array(n), hw = new Float32Array(n), hl = new Float32Array(n);
  const ang = new Float32Array(n), h = new Float32Array(n), cls = new Uint8Array(n), roof = new Uint8Array(n);
  let cx = 0, cz = 0, ca = 0;
  for (let i = 0; i < n; i++) {
    cx += A.s_x[o + i]; cz += A.s_z[o + i];
    ca = i === 0 ? A.s_ang[o] : (ca + A.s_ang[o + i]) & 127;
    const c = A.s_cls[o + i];
    x[i] = cx * 0.25; z[i] = cz * 0.25;
    hw[i] = A.s_hw[o + i] * 0.25; hl[i] = A.s_hl[o + i] * 0.25;
    ang[i] = (ca + ((c >> 6) & 1) * 128) / 256 * Math.PI;
    h[i] = A.s_h[o + i] * 0.25;
    cls[i] = c & 15; roof[i] = (c >> 4) & 3;
  }
  return { n, x, z, hw, hl, ang, h, cls, roof };
}

// Polygon footprints. Coordinates are metres relative to the tile centre.
// Returns { n, ringStart[n+1], ringLen[], verts(Float32 pairs), vertStart[rings+1], h, base, cls, roof, roofH, names }
export function decodePolys(rec) {
  const m = rec.meta.p;
  if (!m) return null;
  const [n, nr, nv] = m, A = rec.bundle.arrays;
  const ringStart = new Uint32Array(n + 1), vertStart = new Uint32Array(nr + 1);
  const verts = new Float32Array(nv * 2);
  const h = new Float32Array(n), base = new Float32Array(n), cls = new Uint8Array(n), roof = new Uint8Array(n), roofH = new Float32Array(n);
  const group = new Uint8Array(n);        // 1 = another part of the previous building
  let r = 0, v = 0;
  for (let i = 0; i < n; i++) {
    ringStart[i] = r;
    const rn = A.p_rn[rec.pOff + i];
    for (let k = 0; k < rn; k++) {
      vertStart[r] = v;
      const len = A.p_vn[rec.prOff + r];
      let x = 0, z = 0;
      for (let j = 0; j < len; j++) {
        const q = 2 * (rec.pvOff + v);
        x += A.p_v[q]; z += A.p_v[q + 1];
        verts[2 * v] = x * 0.125; verts[2 * v + 1] = z * 0.125;
        v++;
      }
      r++;
    }
    h[i] = A.p_h[rec.pOff + i] * 0.1; base[i] = A.p_b[rec.pOff + i] * 0.1;
    const c = A.p_c[rec.pOff + i];
    cls[i] = c & 15; roof[i] = (c >> 4) & 3; group[i] = (c >> 6) & 1; roofH[i] = A.p_rh[rec.pOff + i] * 0.5;
  }
  ringStart[n] = r; vertStart[nr] = v;
  const names = new Map();
  for (const [i, nm] of rec.meta.bn || []) names.set(i, nm);
  return { n, ringStart, vertStart, verts, h, base, cls, roof, roofH, group, names };
}

// Road / rail chains. Coordinates are metres relative to the tile centre.
export function decodeRoads(rec) {
  const m = rec.meta.r;
  if (!m) return null;
  const [n, nv] = m, A = rec.bundle.arrays;
  const start = new Uint32Array(n + 1);
  const pts = new Float32Array(nv * 2), fl = new Uint8Array(nv), dl = new Float32Array(nv);
  const cls = new Uint8Array(n), ow = new Uint8Array(n), w = new Float32Array(n), nameIdx = new Uint16Array(n);
  let v = 0;
  for (let i = 0; i < n; i++) {
    start[i] = v;
    const len = A.r_n[rec.rOff + i];
    let x = 0, z = 0;
    for (let j = 0; j < len; j++) {
      const q = rec.rvOff + v;
      x += A.r_v[2 * q]; z += A.r_v[2 * q + 1];
      pts[2 * v] = x * 0.25; pts[2 * v + 1] = z * 0.25;
      fl[v] = A.r_f[q]; dl[v] = A.r_d[q] * 0.25;
      v++;
    }
    cls[i] = A.r_c[rec.rOff + i]; ow[i] = A.r_o[rec.rOff + i]; w[i] = A.r_w[rec.rOff + i] * 0.25; nameIdx[i] = A.r_nm[rec.rOff + i];
  }
  start[n] = v;
  return { n, start, pts, fl, dl, cls, ow, w, nameIdx, names: rec.meta.rn || [] };
}

// Flat ground polygons (pools, pitches, parking). Metres relative to the tile centre.
export function decodeDecals(rec) {
  const m = rec.meta.d;
  if (!m) return null;
  const [n, nv] = m, A = rec.bundle.arrays;
  const start = new Uint32Array(n + 1), pts = new Float32Array(nv * 2), kind = new Uint8Array(n);
  let v = 0;
  for (let i = 0; i < n; i++) {
    start[i] = v;
    const len = A.d_n[rec.dOff + i];
    let x = 0, z = 0;
    for (let j = 0; j < len; j++) {
      const q = 2 * (rec.dvOff + v);
      x += A.d_v[q]; z += A.d_v[q + 1];
      pts[2 * v] = x * 0.125; pts[2 * v + 1] = z * 0.125;
      v++;
    }
    kind[i] = A.d_k[rec.dOff + i];
  }
  start[n] = v;
  return { n, start, pts, kind };
}

// Mapped trees: metres from the tile corner.
export function decodeTrees(rec) {
  const n = rec.meta.t || 0;
  if (!n) return null;
  const A = rec.bundle.arrays;
  const x = new Float32Array(n), z = new Float32Array(n), kind = new Uint8Array(n);
  for (let i = 0; i < n; i++) { x[i] = A.t_x[rec.tOff + i] * 0.125; z[i] = A.t_z[rec.tOff + i] * 0.125; kind[i] = A.t_k[rec.tOff + i]; }
  return { n, x, z, kind };
}

export class PackStore {
  constructor(index) {
    this.available = index;      // Set of "px_pz"
    this.packs = new Map();      // key -> { state, tiles: Map, promise }
    this.loading = 0;
  }
  key(tx, tz) { return Math.floor(tx / GEO.PACK) + '_' + Math.floor(tz / GEO.PACK); }
  has(tx, tz) { return this.available.has(this.key(tx, tz)); }
  // Returns the tile record if its pack is resident; otherwise starts the fetch and returns null.
  tile(tx, tz) {
    const k = this.key(tx, tz);
    if (!this.available.has(k)) return undefined;
    let p = this.packs.get(k);
    if (!p) {
      if (this.loading >= 4) return null;
      p = { state: 0, tiles: null };
      this.packs.set(k, p);
      this.loading++;
      loadBundle(`packs/p_${k}.bin`).then((b) => { p.tiles = indexTiles(b); p.state = 1; })
        .catch((e) => { console.warn('pack', k, e); this.packs.delete(k); })
        .finally(() => { this.loading--; });
      return null;
    }
    if (p.state !== 1) return null;
    return p.tiles.get(tx + ',' + tz);
  }
}
