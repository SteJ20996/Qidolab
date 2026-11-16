// Map overlays that are not part of the physical model: city boundary lines and place lookups.
import * as THREE from '../vendor/three.module.min.js';

const LINE_VERT = /* glsl */`
attribute vec3 aOther;
attribute vec2 aSide;      // x: -1 / +1 across the line, y: 0 at the segment start, 1 at its end
uniform vec2 uRes;
uniform float uWidth;
varying float vDist;
void main() {
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 q = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
  vec2 a = p.xy / max(p.w, 1e-4), b = q.xy / max(q.w, 1e-4);
  vec2 d = (b - a) * uRes;
  float l = length(d);
  d = l > 1e-5 ? d / l : vec2(1.0, 0.0);
  if (aSide.y > 0.5) d = -d;
  vec2 n = vec2(-d.y, d.x) * aSide.x;
  p.xy += n * (uWidth / uRes) * p.w;
  vDist = p.w;
  gl_Position = p;
}
`;
const LINE_FRAG = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
uniform float uFade;
varying float vDist;
void main() {
  float a = uOpacity * (1.0 - smoothstep(uFade * 0.6, uFade, vDist));
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

// rings: array of flat [x, z, x, z, ...]; draped on the terrain in steps of at most `step` metres.
function buildLines(rings, terrain, lift, step, closed) {
  const pos = [], other = [], side = [], idx = [];
  const push = (ax, ay, az, bx, by, bz) => {
    const b = pos.length / 3;
    pos.push(ax, ay, az, ax, ay, az, bx, by, bz, bx, by, bz);
    other.push(bx, by, bz, bx, by, bz, ax, ay, az, ax, ay, az);
    side.push(-1, 0, 1, 0, 1, 1, -1, 1);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  };
  for (const r of rings) {
    const n = r.length / 2;
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const x0 = r[2 * i], z0 = r[2 * i + 1], x1 = r[2 * ((i + 1) % n)], z1 = r[2 * ((i + 1) % n) + 1];
      if (!terrain.inBounds(x0, z0) && !terrain.inBounds(x1, z1)) continue;
      const len = Math.hypot(x1 - x0, z1 - z0), k = Math.max(1, Math.ceil(len / step));
      let px = x0, pz = z0, py = terrain.height(x0, z0) + lift, pw = terrain.rawHeight(x0, z0) < 0;
      for (let j = 1; j <= k; j++) {
        const t = j / k, qx = x0 + (x1 - x0) * t, qz = z0 + (z1 - z0) * t, qy = terrain.height(qx, qz) + lift;
        const qw = terrain.rawHeight(qx, qz) < 0;
        if (!(pw && qw)) push(px, py, pz, qx, qy, qz);        // municipal limits out at sea are not drawn
        px = qx; py = qy; pz = qz; pw = qw;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aOther', new THREE.Float32BufferAttribute(other, 3));
  geo.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 2));
  geo.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  return geo;
}

export class Borders {
  constructor(places, terrain) {
    this.places = places; this.terrain = terrain;
    this.group = new THREE.Group(); this.group.name = 'borders';
    this.res = new THREE.Vector2(1, 1);
    const mk = (color, width, opacity) => new THREE.ShaderMaterial({
      vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uRes: { value: this.res }, uWidth: { value: width }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uFade: { value: 260000 } },
    });
    this.matAll = mk(0xfff3da, 1.3, 0.42);
    this.matCounty = mk(0xffffff, 2.2, 0.5);
    this.matSel = mk(0xf2a84a, 3.2, 0.95);
    const all = [];
    for (const c of places.cities) for (const r of c.rings) all.push(r);
    this.all = new THREE.Mesh(buildLines(all, terrain, 14, 220, true), this.matAll);
    const cl = [];
    for (const c of places.counties) for (const l of c.lines) cl.push(l);
    this.county = new THREE.Mesh(buildLines(cl, terrain, 16, 300, false), this.matCounty);
    for (const m of [this.all, this.county]) { m.renderOrder = 8; m.frustumCulled = false; this.group.add(m); }
    this.sel = null;
  }
  setSize(w, h) { this.res.set(w, h); }
  select(city) {
    if (this.sel) { this.group.remove(this.sel); this.sel.geometry.dispose(); this.sel = null; }
    if (!city) return;
    this.sel = new THREE.Mesh(buildLines(city.rings, this.terrain, 20, 120, true), this.matSel);
    this.sel.renderOrder = 9; this.sel.frustumCulled = false;
    this.group.add(this.sel);
  }
  // thin out as the camera closes in, where the lines would cut through streets
  update(dist, show, night = 0) {
    const k = Math.min(1, Math.max(0, (dist - 2500) / 9000)) * (1 - 0.55 * night);
    this.all.visible = show && k > 0.01; this.county.visible = show && k > 0.01;
    this.matAll.uniforms.uOpacity.value = 0.42 * k; this.matCounty.uniforms.uOpacity.value = 0.5 * k;
    if (this.sel) this.sel.visible = dist > 1500;
  }
}

// Point-in-polygon lookups for "which city is this?".
export class Gazetteer {
  constructor(places) {
    this.cities = places.cities.map((c) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const r of c.rings) for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
      return { c, x0, x1, z0, z1 };
    });
    this.hoods = places.hoods;
    this.last = null;
  }
  static inside(rings, x, z) {
    let inside = false;
    for (const r of rings) {
      const n = r.length / 2;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = r[2 * i], zi = r[2 * i + 1], xj = r[2 * j], zj = r[2 * j + 1];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
      }
    }
    return inside;
  }
  cityAt(x, z) {
    const L = this.last;
    if (L && x >= L.x0 && x <= L.x1 && z >= L.z0 && z <= L.z1 && Gazetteer.inside(L.c.rings, x, z)) return L.c;
    for (const e of this.cities) {
      if (x < e.x0 || x > e.x1 || z < e.z0 || z > e.z1) continue;
      if (Gazetteer.inside(e.c.rings, x, z)) { this.last = e; return e.c; }
    }
    return null;
  }
  hoodNear(x, z, max = 3200) {
    let best = null, bd = max;
    for (const h of this.hoods) { const d = Math.hypot(h.x - x, h.z - z); if (d < bd) { bd = d; best = h; } }
    return best;
  }
  // Human-readable place line, e.g. "洛杉磯 · 好萊塢".
  describe(x, z) {
    const c = this.cityAt(x, z);
    const h = c && c.n === 'Los Angeles' ? this.hoodNear(x, z) : null;
    if (c && h) return `${c.zh || c.n} · ${h.zh}`;
    if (c) return c.zh ? `${c.zh} ${c.n}` : c.n;
    return null;
  }
}
