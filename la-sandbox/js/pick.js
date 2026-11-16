// CPU picking and collision against the decoded building data of the tiles that are currently loaded.

function rayBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1, tmax) {
  let t0 = 0, t1 = tmax;
  const slab = (o, d, a, b) => {
    if (Math.abs(d) < 1e-9) return o >= a && o <= b;
    let ta = (a - o) / d, tb = (b - o) / d;
    if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
    return t0 <= t1;
  };
  return slab(ox, dx, x0, x1) && slab(oy, dy, y0, y1) && slab(oz, dz, z0, z1) ? t0 : -1;
}

function inRings(p, b, x, z) {
  let inside = false;
  for (let r = p.ringStart[b]; r < p.ringStart[b + 1]; r++) {
    const s = p.vertStart[r], e = p.vertStart[r + 1];
    for (let i = s, j = e - 1; i < e; j = i++) {
      const xi = p.verts[2 * i], zi = p.verts[2 * i + 1], xj = p.verts[2 * j], zj = p.verts[2 * j + 1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
  }
  return inside;
}

// Bounding circles for polygon buildings, cached on the decoded data.
function bounds(p) {
  if (p.bc) return p.bc;
  const bc = new Float32Array(p.n * 3);
  for (let b = 0; b < p.n; b++) {
    const r0 = p.ringStart[b], s = p.vertStart[r0], e = p.vertStart[r0 + 1];
    let cx = 0, cz = 0;
    for (let i = s; i < e; i++) { cx += p.verts[2 * i]; cz += p.verts[2 * i + 1]; }
    cx /= e - s; cz /= e - s;
    let rad = 0;
    for (let i = s; i < e; i++) rad = Math.max(rad, Math.hypot(p.verts[2 * i] - cx, p.verts[2 * i + 1] - cz));
    bc[3 * b] = cx; bc[3 * b + 1] = cz; bc[3 * b + 2] = rad;
  }
  p.bc = bc;
  return bc;
}

function polyArea(p, b) {
  let a = 0;
  for (let r = p.ringStart[b]; r < p.ringStart[b + 1]; r++) {
    const s = p.vertStart[r], e = p.vertStart[r + 1];
    let ra = 0;
    for (let i = s, j = e - 1; i < e; j = i++) ra += p.verts[2 * j] * p.verts[2 * i + 1] - p.verts[2 * i] * p.verts[2 * j + 1];
    a += (r === p.ringStart[b] ? 1 : -1) * Math.abs(ra / 2);
  }
  return a;
}

function pickPolys(p, cx, cz, o, d, best, terrain) {
  if (!p || !p.n) return;
  const bc = bounds(p);
  const ox = o.x - cx, oz = o.z - cz;
  const dl2 = d.x * d.x + d.z * d.z;
  for (let b = 0; b < p.n; b++) {
    if (p.skip && p.skip[b]) continue;
    const mx = bc[3 * b] - ox, mz = bc[3 * b + 1] - oz, rad = bc[3 * b + 2];
    // distance from the building centre to the ray in plan
    let tc = dl2 > 1e-9 ? (mx * d.x + mz * d.z) / dl2 : 0;
    if (tc < 0) tc = 0;
    const ex = mx - d.x * tc, ez = mz - d.z * tc;
    if (ex * ex + ez * ez > rad * rad) continue;
    const g = p.ground ? p.ground[b] : terrain.height(cx + bc[3 * b], cz + bc[3 * b + 1]);
    const top = g + p.h[b], bot = p.base[b] > 0.2 ? g + p.base[b] : g - 3;
    let t = Infinity;
    if (d.y < -1e-6) {
      const tt = (top - o.y) / d.y;
      if (tt > 0 && tt < best.t && inRings(p, b, ox + d.x * tt, oz + d.z * tt)) t = tt;
    }
    for (let r = p.ringStart[b]; r < p.ringStart[b + 1]; r++) {
      const s = p.vertStart[r], e = p.vertStart[r + 1];
      for (let i = s, j = e - 1; i < e; j = i++) {
        const ax = p.verts[2 * j] - ox, az = p.verts[2 * j + 1] - oz, bx = p.verts[2 * i] - ox, bz = p.verts[2 * i + 1] - oz;
        const sx = bx - ax, sz = bz - az;
        const den = d.x * sz - d.z * sx;
        if (Math.abs(den) < 1e-9) continue;
        const tt = (ax * sz - az * sx) / den, u = (ax * d.z - az * d.x) / den;
        if (tt <= 0 || tt >= t || u < 0 || u > 1) continue;
        const y = o.y + d.y * tt;
        if (y >= bot && y <= top) t = tt;
      }
    }
    if (t < best.t) { best.t = t; best.kind = 'poly'; best.data = p; best.index = b; best.cx = cx; best.cz = cz; best.ground = g; }
  }
}

function pickSimple(s, ox0, oz0, o, d, best, terrain, groundArr) {
  if (!s || !s.n) return;
  const ox = o.x - ox0, oz = o.z - oz0;
  const dl2 = d.x * d.x + d.z * d.z;
  for (let i = 0; i < s.n; i++) {
    const mx = s.x[i] - ox, mz = s.z[i] - oz, rad = s.hl[i] + 1.5;
    let tc = dl2 > 1e-9 ? (mx * d.x + mz * d.z) / dl2 : 0;
    if (tc < 0) tc = 0;
    const ex = mx - d.x * tc, ez = mz - d.z * tc;
    if (ex * ex + ez * ez > rad * rad) continue;
    const g = groundArr ? groundArr[4 * i + 1] : terrain.height(ox0 + s.x[i], oz0 + s.z[i]);
    const ca = Math.cos(s.ang[i]), sa = Math.sin(s.ang[i]);
    // into the box frame (long axis along local x)
    const lx = -mx * ca - mz * sa, lz = mx * sa - mz * ca;
    const ldx = d.x * ca + d.z * sa, ldz = -d.x * sa + d.z * ca;
    const t = rayBox(lx, o.y, lz, ldx, d.y, ldz, -s.hl[i], g - 1, -s.hw[i], s.hl[i], g + s.h[i], s.hw[i], best.t);
    if (t >= 0 && t < best.t) { best.t = t; best.kind = 'house'; best.data = s; best.index = i; best.cx = ox0; best.cz = oz0; best.ground = g; }
  }
}

// Nearest building hit by a ray, or null. `maxT` is usually the terrain hit distance.
export function pickBuilding(city, terrain, o, d, maxT) {
  const best = { t: maxT, kind: null };
  for (const t of city.tiles.values()) {
    if (!t.dec.simple && !t.dec.polys) continue;
    if (rayBox(o.x, o.y, o.z, d.x, d.y, d.z, t.ox - 250, t.y - 200, t.oz - 250, t.ox + 2250, t.y + 500, t.oz + 2250, best.t) < 0) continue;
    if (t.L.houses && t.dec.simple) pickSimple(t.dec.simple, t.ox, t.oz, o, d, best, terrain, t.L.houses !== true ? t.L.houses.ground : null);
    if (t.L.blocks && t.dec.polys) pickPolys(t.dec.polys, t.cx, t.cz, o, d, best, terrain);
  }
  for (const st of city.skyData || []) {
    if (rayBox(o.x, o.y, o.z, d.x, d.y, d.z, st.ox - 1400, -50, st.oz - 1400, st.ox + 1400, 900, st.oz + 1400, best.t) < 0) continue;
    pickPolys(st.data, st.ox, st.oz, o, d, best, terrain);
  }
  if (city.zones) city.zones.pick(o, d, best);
  if (!best.kind) return null;
  if (best.kind === 'detail') {
    const h = best.house;
    return { t: best.t, kind: 'detail', name: h.a || '未編址建築', house: h, x: h.c[0], z: h.c[1], height: h.ridge, area: h.area, cls: 1, ground: h.pad };
  }
  if (best.kind === 'poly') {
    const p = best.data, b = best.index;
    // walk back to the first part of a multi-part building for its name
    let b0 = b; while (b0 > 0 && p.group[b0]) b0--;
    let hmax = 0, e = b0; do { hmax = Math.max(hmax, p.h[e]); e++; } while (e < p.n && p.group[e]);
    const bc = bounds(p);
    return { t: best.t, kind: 'poly', name: p.names.get(b0) || p.names.get(b) || null, cls: p.cls[b], height: hmax, area: polyArea(p, b0), x: best.cx + bc[3 * b0], z: best.cz + bc[3 * b0 + 1], ground: best.ground };
  }
  const s = best.data, i = best.index;
  return { t: best.t, kind: 'house', name: null, cls: s.cls[i], height: s.h[i], area: 4 * s.hw[i] * s.hl[i], x: best.cx + s.x[i], z: best.cz + s.z[i], ground: best.ground };
}

// Is the walker's position inside a building footprint? Used for first-person collision.
export function insideBuilding(city, terrain, x, z, pad = 0.6) {
  if (city.zones && city.zones.houseAt(x, z, pad)) return true;
  const tx = Math.floor((x - city.xmin) / 2000), tz = Math.floor((z - city.zmin) / 2000);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const t = city.tiles.get((tx + dx) + ',' + (tz + dz));
    if (!t) continue;
    const s = t.dec.simple;
    if (s && t.L.houses && Math.abs(x - t.cx) < 1045 && Math.abs(z - t.cz) < 1045) {
      const lx0 = x - t.ox, lz0 = z - t.oz;
      for (let i = 0; i < s.n; i++) {
        const mx = lx0 - s.x[i], mz = lz0 - s.z[i];
        if (Math.abs(mx) > 40 || Math.abs(mz) > 40) continue;
        const ca = Math.cos(s.ang[i]), sa = Math.sin(s.ang[i]);
        const lx = mx * ca + mz * sa, lz = -mx * sa + mz * ca;
        if (Math.abs(lx) < s.hl[i] + pad && Math.abs(lz) < s.hw[i] + pad) return true;
      }
    }
    const p = t.dec.polys;
    if (p && t.L.blocks) {
      const bc = bounds(p), px = x - t.cx, pz = z - t.cz;
      for (let b = 0; b < p.n; b++) {
        if (p.base[b] > 2.5 || (p.skip && p.skip[b])) continue;
        const ex = bc[3 * b] - px, ez = bc[3 * b + 1] - pz, rad = bc[3 * b + 2] + pad;
        if (ex * ex + ez * ez > rad * rad) continue;
        if (inRings(p, b, px, pz)) return true;
      }
    }
  }
  for (const st of city.skyData || []) {
    if (Math.abs(st.ox - x) > 1400 || Math.abs(st.oz - z) > 1400) continue;
    const p = st.data, bc = bounds(p), px = x - st.ox, pz = z - st.oz;
    for (let b = 0; b < p.n; b++) {
      if (p.base[b] > 2.5) continue;
      const ex = bc[3 * b] - px, ez = bc[3 * b + 1] - pz, rad = bc[3 * b + 2] + pad;
      if (ex * ex + ez * ez > rad * rad) continue;
      if (inRings(p, b, px, pz)) return true;
    }
  }
  return false;
}

// Name of the nearest street within `max` metres (first-person HUD).
export function streetNear(city, x, z, max = 28) {
  let best = null, bd = max;
  const scan = (roads, cx, cz) => {
    if (!roads) return;
    const px = x - cx, pz = z - cz;
    for (let c = 0; c < roads.n; c++) {
      const ni = roads.nameIdx[c];
      if (!ni) continue;
      for (let i = roads.start[c]; i < roads.start[c + 1] - 1; i++) {
        const ax = roads.pts[2 * i], az = roads.pts[2 * i + 1], bx = roads.pts[2 * i + 2], bz = roads.pts[2 * i + 3];
        if (Math.min(ax, bx) - bd > px || Math.max(ax, bx) + bd < px || Math.min(az, bz) - bd > pz || Math.max(az, bz) + bd < pz) continue;
        const sx = bx - ax, sz = bz - az, l2 = sx * sx + sz * sz;
        const u = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * sx + (pz - az) * sz) / l2)) : 0;
        const d = Math.hypot(px - ax - sx * u, pz - az - sz * u);
        if (d < bd) { bd = d; best = roads.names[ni - 1]; }
      }
    }
  };
  const tx = Math.floor((x - city.xmin) / 2000), tz = Math.floor((z - city.zmin) / 2000);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const t = city.tiles.get((tx + dx) + ',' + (tz + dz));
    if (t && t.dec.roads) scan(t.dec.roads, t.cx, t.cz);
  }
  for (const st of city.majorData || []) {
    if (Math.abs(st.ox - x) > 4500 || Math.abs(st.oz - z) > 4500) continue;
    scan(st.data, st.ox, st.oz);
  }
  return best;
}
