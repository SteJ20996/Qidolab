// Hand-built models for things the footprint data cannot express: the Hollywood Sign, observatory domes,
// stadium bowls, the pier and its Ferris wheel, the airport's runways and aircraft, suspension bridges.
import * as THREE from '../vendor/three.module.min.js';
import earcut from '../vendor/earcut.js';
import { lonLatToXZ } from './config.js';
import { COMMON } from './glsl.js';

const VERT = /* glsl */`
attribute vec4 aCol;     // rgb + emissive weight
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vCol;
void main() {
  vCol = aCol;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FRAG = /* glsl */`
${COMMON}
uniform vec3 uGlow;       // colour of the night illumination
uniform float uGlowDay;   // emissive strength that stays on in daylight
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vCol;
void main() {
#ifdef DEPTH_ONLY
  gl_FragColor = vec4(1.0);
#else
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  float ndl = max(dot(n, uLightDir), 0.0);
  float sh = shadowAt(vWorld + n * 0.3, ndl);
  vec3 col = vCol.rgb * (uLightCol * ndl * sh + ambientLight(n));
  col += uGlow * vCol.a * (uNight + uGlowDay);
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
#endif
}
`;

// Accumulates simple solids into one geometry.
class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  quad(a, b, c, d, col) {
    const base = this.p.length / 3;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const q of [a, b, c, d]) { this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2], col[3] || 0); }
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  // Box from a centre, half sizes and a yaw (radians, about +Y).
  box(cx, cy, cz, hx, hy, hz, yaw, col) {
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    const P = (x, y, z) => [cx + x * ca - z * sa, cy + y, cz + x * sa + z * ca];
    const v = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz), P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)];
    this.quad(v[4], v[5], v[6], v[7], col); this.quad(v[1], v[0], v[3], v[2], col);
    this.quad(v[5], v[1], v[2], v[6], col); this.quad(v[0], v[4], v[7], v[3], col);
    this.quad(v[7], v[6], v[2], v[3], col); this.quad(v[0], v[1], v[5], v[4], col);
  }
  // Beam between two points with a square section.
  beam(a, b, w, col) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1;
    const t = [d[0] / L, d[1] / L, d[2] / L];
    let u = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let s = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    const sl = Math.hypot(...s); s = s.map((x) => x / sl * w);
    u = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]];
    const c = (p, i, j) => [p[0] + s[0] * i + u[0] * j, p[1] + s[1] * i + u[1] * j, p[2] + s[2] * i + u[2] * j];
    const A = [c(a, -1, -1), c(a, 1, -1), c(a, 1, 1), c(a, -1, 1)], B = [c(b, -1, -1), c(b, 1, -1), c(b, 1, 1), c(b, -1, 1)];
    for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4; this.quad(A[k], A[k2], B[k2], B[k], col); }
  }
  // Surface of revolution about +Y through (cx, cz); profile: [[radius, y], ...] bottom to top.
  lathe(cx, cz, profile, seg, col, squashX = 1, yaw = 0) {
    const base = this.p.length / 3, m = profile.length;
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    for (let j = 0; j < m; j++) {
      const [r, y] = profile[j];
      const pj = profile[Math.max(0, j - 1)], nj = profile[Math.min(m - 1, j + 1)];
      const dr = nj[0] - pj[0], dy = nj[1] - pj[1], dl = Math.hypot(dr, dy) || 1;
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2, x = Math.cos(a) * squashX, z = Math.sin(a);
        const lx = x * r, lz = z * r;
        this.p.push(cx + lx * ca - lz * sa, y, cz + lx * sa + lz * ca);
        const nx = Math.cos(a) * dy / dl, nz = Math.sin(a) * dy / dl;
        this.n.push(nx * ca - nz * sa, -dr / dl, nx * sa + nz * ca);
        this.c.push(col[0], col[1], col[2], col[3] || 0);
      }
    }
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < seg; i++) {
      const a = base + j * (seg + 1) + i, b = a + 1, c = a + seg + 1, d = c + 1;
      this.i.push(a, c, b, b, c, d);
    }
  }
  mesh(mat, depthMat, origin) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    geo.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 4));
    geo.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    geo.computeBoundingSphere();
    const mk = (m) => { const o = new THREE.Mesh(geo, m); o.position.set(origin[0], origin[1], origin[2]); o.updateMatrix(); o.matrixAutoUpdate = false; return o; };
    return { mesh: mk(mat), shadow: depthMat ? mk(depthMat) : null };
  }
}

// Stencil letters for the sign, as rectangles in a unit cell (x right, y up).
const GLYPH = {
  H: [[0, 0, 0.24, 1], [0.76, 0, 1, 1], [0.24, 0.39, 0.76, 0.61]],
  O: [[0, 0, 0.24, 1], [0.76, 0, 1, 1], [0.24, 0, 0.76, 0.2], [0.24, 0.8, 0.76, 1]],
  L: [[0, 0, 0.24, 1], [0.24, 0, 1, 0.2]],
  Y: [[0.38, 0, 0.62, 0.5], [0, 0.76, 0.24, 1], [0.76, 0.76, 1, 1], [0.14, 0.5, 0.4, 0.78], [0.6, 0.5, 0.86, 0.78]],
  W: [[0, 0, 0.2, 1], [0.8, 0, 1, 1], [0.4, 0, 0.6, 0.62], [0.2, 0, 0.4, 0.2], [0.6, 0, 0.8, 0.2]],
  D: [[0, 0, 0.24, 1], [0.24, 0, 0.7, 0.2], [0.24, 0.8, 0.7, 1], [0.76, 0.17, 1, 0.83], [0.64, 0.06, 0.86, 0.2], [0.64, 0.8, 0.86, 0.94]],
};

export class Landmarks3D {
  constructor(app) {
    this.app = app;
    const env = app.env;
    this.terrain = app.terrain;
    this.group = new THREE.Group(); this.group.name = 'landmarks3d';
    this.shadowGroup = new THREE.Group();
    const mk = (glow, day, defines) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, defines: defines || {},
      uniforms: { ...env.uniforms, uGlow: { value: new THREE.Color(...glow) }, uGlowDay: { value: day } },
    });
    this.mat = mk([1.0, 0.85, 0.6], 0);
    this.matWhiteGlow = mk([1.0, 0.97, 0.9], 0);
    this.matWheel = mk([1, 0.3, 0.6], 0);
    this.matPlane = mk([1.0, 0.95, 0.85], 0.25);
    this.matPaved = mk([1.0, 0.9, 0.7], 0);
    this.matPaved.polygonOffset = true; this.matPaved.polygonOffsetFactor = -1; this.matPaved.polygonOffsetUnits = -30;
    this.depth = mk([0, 0, 0], 0, { DEPTH_ONLY: 1 });
    this.anim = [];
  }
  add(b, origin, mat, shadow = true) {
    const r = b.mesh(mat || this.mat, shadow ? this.depth : null, origin);
    this.group.add(r.mesh);
    if (r.shadow) this.shadowGroup.add(r.shadow);
    return r.mesh;
  }
  ground(x, z) { return this.terrain.height(x, z); }

  build(world, city) {
    this.hollywoodSign();
    this.observatory();
    this.stadiums();
    this.piers(world);
    this.ferrisWheel();
    this.airport(world);
    this.themeBuilding();
    this.oddities();
    this.crowns(city);
  }

  hollywoodSign() {
    const [cx, cz] = lonLatToXZ(-118.3215, 34.1341);
    const b = new Builder();
    const text = 'HOLLYWOOD', H = 13.7, W = 9.6, gap = 2.6;
    const total = text.length * W + (text.length - 1) * gap;
    const yaw = 12 * Math.PI / 180;                    // the row faces slightly west of south
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    const white = [0.86, 0.86, 0.84, 0.55];
    for (let k = 0; k < text.length; k++) {
      const off = -total / 2 + k * (W + gap);
      // letters step with the slope, like the real ones
      const mx = (off + W / 2) * ca, mz = (off + W / 2) * sa;
      const gy = this.ground(cx + mx, cz + mz) + 1.2;
      for (const [x0, y0, x1, y1] of GLYPH[text[k]]) {
        const lx = off + (x0 + x1) / 2 * W, hx = (x1 - x0) / 2 * W;
        b.box(lx * ca, gy + (y0 + y1) / 2 * H, lx * sa, hx, (y1 - y0) / 2 * H, 0.35, yaw, white);
      }
      // support posts behind
      b.box((off + W * 0.2) * ca + sa * 1.2, gy + H * 0.4, (off + W * 0.2) * sa - ca * 1.2, 0.25, H * 0.42, 0.25, yaw, [0.25, 0.25, 0.26, 0]);
      b.box((off + W * 0.8) * ca + sa * 1.2, gy + H * 0.4, (off + W * 0.8) * sa - ca * 1.2, 0.25, H * 0.42, 0.25, yaw, [0.25, 0.25, 0.26, 0]);
    }
    this.add(b, [cx, 0, cz], this.matWhiteGlow);
  }

  observatory() {
    const [cx, cz] = lonLatToXZ(-118.3003, 34.1184);
    const y = this.ground(cx, cz);
    const b = new Builder();
    const stone = [0.74, 0.73, 0.69, 0.3], copper = [0.15, 0.19, 0.17, 0.02];
    const dome = (r, squash = 1) => { const p = []; for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; p.push([Math.cos(a) * r, Math.sin(a) * r * squash]); } return p; };
    // east-west wings, a taller central rotunda with the planetarium dome, telescope domes on the end pavilions
    b.box(0, y + 4.5, 0, 36, 5.5, 7.5, 0, stone);
    b.box(0, y + 6, -3, 14, 7, 14, 0, stone);
    b.lathe(0, -3, [[12.6, y + 13], [12.6, y + 16]], 28, stone);
    b.lathe(0, -3, dome(12.4, 0.74).map(([r, h]) => [r, y + 16 + h]), 28, copper);
    for (const sx of [-37, 37]) {
      b.box(sx, y + 5.5, 0, 7.5, 6.5, 8.5, 0, stone);
      b.lathe(sx, 0, [[5.6, y + 12], [5.6, y + 14]], 18, stone);
      b.lathe(sx, 0, dome(5.4).map(([r, h]) => [r, y + 14 + h]), 18, copper);
    }
    this.add(b, [cx, 0, cz], this.matWhiteGlow);
  }

  // Seating bowls: outer rim high, inner edge low, optional gap, green pitch.
  bowl({ lon, lat, a, b: bb, H, yaw = 0, inner = 0.55, gap = null, seat = [0.36, 0.40, 0.48], wall = [0.62, 0.61, 0.58], field = [0.09, 0.24, 0.07], roof = null }) {
    const [cx, cz] = lonLatToXZ(lon, lat);
    const y = this.ground(cx, cz);
    const B = new Builder();
    const seg = 72, ca = Math.cos(yaw), sa = Math.sin(yaw);
    const P = (ang, r, h) => { const x = Math.cos(ang) * a * r, z = Math.sin(ang) * bb * r; return [x * ca - z * sa, y + h, x * sa + z * ca]; };
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const mid = ((a0 + a1) / 2) * 180 / Math.PI;
      let h = H;
      if (gap) { let d = Math.abs(((mid - gap[0] + 540) % 360) - 180); if (d < gap[1] / 2) h = Math.max(3, H * (gap[2] || 0.2)); else if (d < gap[1] / 2 + 12) h = H * (0.2 + 0.8 * (d - gap[1] / 2) / 12); }
      // stands (two shades for a tier line), outer wall, concourse cap
      const tier = [seat[0] * 0.8, seat[1] * 0.8, seat[2] * 0.8, 0.06];
      B.quad(P(a0, inner, 1.5), P(a1, inner, 1.5), P(a1, (inner + 1) / 2, h * 0.5), P(a0, (inner + 1) / 2, h * 0.5), [...seat, 0.06]);
      B.quad(P(a0, (inner + 1) / 2, h * 0.5 + 1.2), P(a1, (inner + 1) / 2, h * 0.5 + 1.2), P(a1, 0.97, h), P(a0, 0.97, h), tier);
      B.quad(P(a0, (inner + 1) / 2, h * 0.5), P(a1, (inner + 1) / 2, h * 0.5), P(a1, (inner + 1) / 2, h * 0.5 + 1.2), P(a0, (inner + 1) / 2, h * 0.5 + 1.2), [...wall, 0]);
      B.quad(P(a1, 1, -2), P(a0, 1, -2), P(a0, 1, h), P(a1, 1, h), [...wall, 0.1]);
      B.quad(P(a0, 0.97, h), P(a1, 0.97, h), P(a1, 1, h), P(a0, 1, h), [...wall, 0]);
    }
    // pitch
    const base = B.p.length / 3;
    B.p.push(0, y + 1.2, 0); B.n.push(0, 1, 0); B.c.push(field[0], field[1], field[2], 0.12);
    for (let i = 0; i <= seg; i++) { const q = P((i / seg) * Math.PI * 2, inner, 1.2); B.p.push(...q); B.n.push(0, 1, 0); B.c.push(field[0], field[1], field[2], 0.12); }
    for (let i = 0; i < seg; i++) B.i.push(base, base + 2 + i, base + 1 + i);
    if (roof) {
      // translucent-looking canopy: a shallow shell over the whole bowl
      const prof = []; for (let i = 0; i <= 7; i++) { const t = (i / 7) * Math.PI / 2; prof.push([Math.cos(t) * a * 1.08, y + H + Math.sin(t) * roof]); }
      B.lathe(0, 0, prof, 64, [0.78, 0.80, 0.82, 0.28], 1, 0);
      // lathe is circular: stretch it to the ellipse and turn it
      const n0 = (B.p.length / 3) - 8 * 65;
      for (let i = n0; i < B.p.length / 3; i++) { const x = B.p[3 * i], z = B.p[3 * i + 2] * (bb / a); B.p[3 * i] = x * ca - z * sa; B.p[3 * i + 2] = x * sa + z * ca; }
    }
    this.add(B, [cx, 0, cz], this.matWhiteGlow);
  }
  stadiums() {
    const D = Math.PI / 180;
    this.bowl({ lon: -118.2400, lat: 34.0739, a: 128, b: 128, H: 30, inner: 0.5, gap: [-55, 115, 0.22], seat: [0.30, 0.42, 0.55] });            // Dodger Stadium, open to the outfield (north-east)
    this.bowl({ lon: -118.1676, lat: 34.1613, a: 122, b: 150, H: 24, inner: 0.52, seat: [0.42, 0.40, 0.40], yaw: 2 * D });                   // Rose Bowl
    this.bowl({ lon: -118.2879, lat: 34.0141, a: 168, b: 125, H: 26, inner: 0.55, gap: [0, 34, 0.45], seat: [0.50, 0.16, 0.14], yaw: 0 });  // Coliseum, peristyle at the east end
    this.bowl({ lon: -118.3392, lat: 33.9535, a: 185, b: 150, H: 34, inner: 0.5, seat: [0.24, 0.30, 0.42], roof: 26, yaw: 78 * D });         // SoFi with its canopy
  }

  piers(world) {
    const A = world.arrays;
    const wood = [0.36, 0.30, 0.23, 0], conc = [0.50, 0.49, 0.46, 0];
    // group into 8 km blocks for precision and culling
    const blocks = new Map();
    const blk = (x, z) => { const k = Math.floor(x / 8000) + ',' + Math.floor(z / 8000); if (!blocks.has(k)) blocks.set(k, { b: new Builder(), ox: Math.floor(x / 8000) * 8000 + 4000, oz: Math.floor(z / 8000) * 8000 + 4000 }); return blocks.get(k); };
    let off = 0;
    for (let i = 0; i < A.pierl_n.length; i++) {
      const n = A.pierl_n[i], w = A.pierl_w[i] / 2, y = A.pierl_y[i];
      const g = blk(A.pierl_p[2 * off] * 0.1, A.pierl_p[2 * off + 1] * 0.1);
      const col = y > 3 ? wood : conc;
      for (let k = 0; k < n - 1; k++) {
        const ax = A.pierl_p[2 * (off + k)] * 0.1 - g.ox, az = A.pierl_p[2 * (off + k) + 1] * 0.1 - g.oz, bx = A.pierl_p[2 * (off + k + 1)] * 0.1 - g.ox, bz = A.pierl_p[2 * (off + k + 1) + 1] * 0.1 - g.oz;
        const len = Math.hypot(bx - ax, bz - az); if (len < 0.3) continue;
        const yaw = Math.atan2(bz - az, bx - ax);
        g.b.box((ax + bx) / 2, y - 0.3, (az + bz) / 2, len / 2 + w * 0.3, 0.3, w, yaw, col);
        if (y > 3) for (let s = 6; s < len; s += 12) {      // piles
          const t = s / len; g.b.box(ax + (bx - ax) * t, y / 2 - 1.5, az + (bz - az) * t, 0.35, y / 2 + 1.5, w * 0.8, yaw, [0.22, 0.19, 0.16, 0]);
        }
      }
      off += n;
    }
    off = 0;
    for (let i = 0; i < A.pierp_n.length; i++) {
      const n = A.pierp_n[i], y = A.pierp_y[i];
      const flat = [];
      const g = blk(A.pierp_p[2 * off] * 0.1, A.pierp_p[2 * off + 1] * 0.1);
      for (let k = 0; k < n; k++) flat.push(A.pierp_p[2 * (off + k)] * 0.1 - g.ox, A.pierp_p[2 * (off + k) + 1] * 0.1 - g.oz);
      off += n;
      const tris = earcut(flat), B = g.b, base = B.p.length / 3, col = y > 3 ? wood : conc;
      for (let k = 0; k < n; k++) { B.p.push(flat[2 * k], y, flat[2 * k + 1]); B.n.push(0, 1, 0); B.c.push(col[0], col[1], col[2], 0); }
      for (let k = 0; k < tris.length; k += 3) B.i.push(base + tris[k], base + tris[k + 2], base + tris[k + 1]);
      for (let k = 0; k < n; k++) {                          // fascia
        const j = (k + 1) % n;
        B.quad([flat[2 * k], y, flat[2 * k + 1]], [flat[2 * j], y, flat[2 * j + 1]], [flat[2 * j], y - (y > 3 ? 2 : 1.2), flat[2 * j + 1]], [flat[2 * k], y - (y > 3 ? 2 : 1.2), flat[2 * k + 1]], [col[0] * 0.6, col[1] * 0.6, col[2] * 0.6, 0]);
      }
    }
    for (const g of blocks.values()) if (g.b.i.length) this.add(g.b, [g.ox, 0, g.oz], this.mat);
  }

  ferrisWheel() {
    const [cx, cz] = lonLatToXZ(-118.49876, 34.00826);
    const yaw = 40 * Math.PI / 180, deck = 6, R = 12.2, hub = deck + R + 3.2;
    const st = new Builder();
    const steel = [0.82, 0.82, 0.84, 0.05];
    for (const s of [-1, 1]) for (const f of [-1, 1]) st.beam([f * 7, deck, s * 2.2], [0, hub, s * 1.1], 0.22, steel);
    st.beam([0, hub, -1.4], [0, hub, 1.4], 0.4, steel);
    const base = this.add(st, [cx, 0, cz], this.mat);
    base.rotation.y = -yaw; base.updateMatrix();
    const w = new Builder();
    const N = 20;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, a2 = ((i + 1) / N) * Math.PI * 2;
      const p = [Math.cos(a) * R, Math.sin(a) * R, 0], q = [Math.cos(a2) * R, Math.sin(a2) * R, 0];
      w.beam([0, 0, 0], p, 0.09, [0.9, 0.9, 0.92, 1]);
      w.beam(p, q, 0.12, [0.9, 0.9, 0.92, 1]);
      w.beam([Math.cos(a) * R * 0.55, Math.sin(a) * R * 0.55, 0], [Math.cos(a2) * R * 0.55, Math.sin(a2) * R * 0.55, 0], 0.07, [0.9, 0.9, 0.92, 0.8]);
    }
    const wheel = this.add(w, [cx, hub, cz], this.matWheel, false);
    wheel.matrixAutoUpdate = true;
    wheel.rotation.order = 'YXZ'; wheel.rotation.y = -yaw;
    // gondolas hang level, so they are positioned each frame
    const gb = new Builder();
    gb.box(0, -1.1, 0, 0.9, 0.75, 0.8, 0, [0.80, 0.16, 0.14, 0.15]);
    gb.box(0, -0.25, 0, 1.0, 0.08, 0.9, 0, [0.9, 0.82, 0.3, 0.2]);
    const gond = [];
    for (let i = 0; i < N; i++) { const m = this.add(gb, [cx, hub, cz], this.mat, false); m.matrixAutoUpdate = true; m.rotation.y = -yaw; gond.push(m); }
    const glow = this.matWheel.uniforms.uGlow.value;
    this.anim.push((t) => {
      const ang = t * 0.12;
      wheel.rotation.z = ang;
      for (let i = 0; i < N; i++) {
        const a = ang + (i / N) * Math.PI * 2, lx = Math.cos(a) * R, ly = Math.sin(a) * R;
        gond[i].position.set(cx + lx * Math.cos(yaw), hub + ly, cz + lx * Math.sin(yaw));
      }
      // the LED show drifts through the spectrum
      glow.setHSL((t * 0.03) % 1, 0.85, 0.55).multiplyScalar(3.2);
    });
  }

  themeBuilding() {
    const [cx, cz] = lonLatToXZ(-118.4025, 33.9441);
    const y = this.ground(cx, cz);
    const b = new Builder();
    const white = [0.84, 0.84, 0.82, 0.35];
    // two crossed parabolic arches, 41 m at the crown
    for (const yaw of [Math.PI / 4, -Math.PI / 4]) {
      const ca = Math.cos(yaw), sa = Math.sin(yaw), S = 50, Hh = 41, n = 18;
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const t = (i / n) * 2 - 1, r = t * S, h = Hh * (1 - t * t);
        const p = [r * ca, y + h, r * sa];
        if (prev) b.beam(prev, p, 1.5 - 0.6 * (1 - Math.abs(t)), white);
        prev = p;
      }
    }
    // the saucer and its stalk
    b.lathe(0, 0, [[5, y], [5, y + 20]], 20, white);
    b.lathe(0, 0, [[6, y + 20], [17.5, y + 22], [18.5, y + 23.5], [17.5, y + 25.5], [9, y + 27], [0.1, y + 27.5]], 32, [0.80, 0.82, 0.84, 0.55]);
    this.add(b, [cx, 0, cz], this.matWhiteGlow);
    // control tower
    const [tx, tz] = lonLatToXZ(-118.4011, 33.9430);
    const ty = this.ground(tx, tz), tb = new Builder();
    tb.lathe(0, 0, [[4.2, ty], [3.4, ty + 68]], 14, [0.78, 0.78, 0.76, 0.2]);
    tb.lathe(0, 0, [[4, ty + 68], [9, ty + 72], [9.5, ty + 78], [7, ty + 82], [0.2, ty + 84]], 16, [0.35, 0.45, 0.5, 0.5]);
    this.add(tb, [tx, 0, tz], this.matWhiteGlow);
  }

  airport(world) {
    const A = world.arrays, T = this.terrain;
    // paved surfaces as slightly raised ribbons / polygons
    const blocks = new Map();
    const blk = (x, z) => { const k = Math.floor(x / 8000) + ',' + Math.floor(z / 8000); if (!blocks.has(k)) blocks.set(k, { b: new Builder(), ox: Math.floor(x / 8000) * 8000 + 4000, oz: Math.floor(z / 8000) * 8000 + 4000 }); return blocks.get(k); };
    let off = 0;
    const runways = [];
    for (let i = 0; i < A.airl_n.length; i++) {
      const n = A.airl_n[i], w = A.airl_w[i] / 2, kind = A.airl_k[i];
      const pts = [];
      for (let k = 0; k < n; k++) pts.push([A.airl_p[2 * (off + k)] * 0.1, A.airl_p[2 * (off + k) + 1] * 0.1]);
      off += n;
      const g = blk(pts[0][0], pts[0][1]);
      const col = kind === 0 ? [0.075, 0.075, 0.08, 0] : [0.15, 0.15, 0.155, 0];
      const lift = kind === 0 ? 0.42 : 0.32;
      for (let k = 0; k < n - 1; k++) {
        const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
        const len = Math.hypot(bx - ax, bz - az); if (len < 1) continue;
        const tx = (bx - ax) / len, tz = (bz - az) / len, steps = Math.max(1, Math.ceil(len / 60));
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps, t1 = (s + 1) / steps;
          const c = (t, sd) => { const x = ax + (bx - ax) * t - tz * w * sd, z = az + (bz - az) * t + tx * w * sd; return [x - g.ox, T.height(x, z) + lift, z - g.oz]; };
          g.b.quad(c(t0, -1), c(t0, 1), c(t1, 1), c(t1, -1), col);
          if (kind === 0) {
            // centre line dashes and edge lines, painted as thin raised strips
            const cl = (t, sd, ww) => { const x = ax + (bx - ax) * t - tz * ww * sd, z = az + (bz - az) * t + tx * ww * sd; return [x - g.ox, T.height(x, z) + lift + 0.05, z - g.oz]; };
            if (s % 2 === 0) g.b.quad(cl(t0, -1, 0.5), cl(t0, 1, 0.5), cl((t0 + t1) / 2, 1, 0.5), cl((t0 + t1) / 2, -1, 0.5), [0.8, 0.8, 0.78, 0.25]);
            for (const sd of [-1, 1]) g.b.quad(cl(t0, sd, w - 1.2), cl(t0, sd, w - 0.3), cl(t1, sd, w - 0.3), cl(t1, sd, w - 1.2), [0.8, 0.8, 0.78, 0.25]);
          }
        }
      }
      if (kind === 0 && n >= 2) { const a = pts[0], b = pts[n - 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 2400) runways.push({ a, b, L }); }
    }
    off = 0;
    for (let i = 0; i < A.airp_n.length; i++) {
      const n = A.airp_n[i], flat = [];
      const g = blk(A.airp_p[2 * off] * 0.1, A.airp_p[2 * off + 1] * 0.1);
      for (let k = 0; k < n; k++) flat.push(A.airp_p[2 * (off + k)] * 0.1, A.airp_p[2 * (off + k) + 1] * 0.1);
      off += n;
      const tris = earcut(flat), B = g.b, base = B.p.length / 3;
      for (let k = 0; k < n; k++) { B.p.push(flat[2 * k] - g.ox, T.height(flat[2 * k], flat[2 * k + 1]) + 0.22, flat[2 * k + 1] - g.oz); B.n.push(0, 1, 0); B.c.push(0.27, 0.27, 0.265, 0); }
      for (let k = 0; k < tris.length; k += 3) B.i.push(base + tris[k], base + tris[k + 2], base + tris[k + 1]);
    }
    for (const g of blocks.values()) if (g.b.i.length) { const m = this.add(g.b, [g.ox, 0, g.oz], this.matPaved, false); m.renderOrder = 1; }
    this.aircraft(runways);
  }

  // A few airliners on final approach to the LAX runways (they land towards the west).
  aircraft(runways) {
    const [lx, lz] = lonLatToXZ(-118.4081, 33.9425);
    const lax = runways.filter((r) => Math.hypot((r.a[0] + r.b[0]) / 2 - lx, (r.a[1] + r.b[1]) / 2 - lz) < 3500);
    if (!lax.length) return;
    const b = new Builder();
    const body = [0.86, 0.87, 0.88, 0.0], wing = [0.70, 0.71, 0.73, 0];
    // nose towards -x (west); about 60 m long
    b.lathe(0, 0, [[0.1, -30], [1.6, -27], [2.9, -20], [3.0, 14], [2.2, 24], [0.5, 30]], 12, body);
    // lathe axis is +Y: lay the fuselage along X
    for (let i = 0; i < b.p.length; i += 3) { const x = b.p[i], y = b.p[i + 1]; b.p[i] = y; b.p[i + 1] = x; const nx = b.n[i], ny = b.n[i + 1]; b.n[i] = ny; b.n[i + 1] = nx; }
    for (const s of [-1, 1]) {
      b.quad([-6, -0.6, s * 2.5], [6, -0.6, s * 2.5], [12, 1.4, s * 30], [8, 1.4, s * 30], wing);
      b.quad([20, 0.8, s * 1.5], [26, 0.8, s * 1.5], [28.5, 1.4, s * 11], [25.5, 1.4, s * 11], wing);
      b.box(1, -2.4, s * 10, 2.6, 1.3, 1.3, 0, [0.4, 0.4, 0.42, 0]);
      b.box(-9, 0.4, s * 5, 0.5, 0.5, 0.5, 0, [1, 1, 1, 12]);          // landing lights
    }
    b.quad([20, 2.6, 0], [27, 2.6, 0], [30, 12.5, 0], [26.5, 12.5, 0], [0.18, 0.30, 0.55, 0]);
    b.box(29, 11.5, 0, 0.4, 0.4, 0.4, 0, [1, 0.2, 0.2, 8]);
    const planes = [];
    for (let i = 0; i < 4; i++) { const m = this.add(b, [0, -1000, 0], this.matPlane, false); m.matrixAutoUpdate = true; m.frustumCulled = false; planes.push({ m, rw: lax[i % lax.length], phase: i / 4 }); }
    const T = this.terrain;
    this.anim.push((t) => {
      for (const p of planes) {
        // touchdown at the eastern threshold, rolling west
        const east = p.rw.a[0] > p.rw.b[0] ? p.rw.a : p.rw.b, west = east === p.rw.a ? p.rw.b : p.rw.a;
        const dx = (west[0] - east[0]) / p.rw.L, dz = (west[1] - east[1]) / p.rw.L;
        const cycle = 150, u = ((t / cycle + p.phase) % 1) * cycle;           // seconds into this approach
        const speed = 72;
        const s = (u - 110) * speed;                                           // metres past the threshold
        const along = Math.min(s, p.rw.L * 0.82);
        const x = east[0] + dx * along, z = east[1] + dz * along;
        const gy = T.inBounds(x, z) ? T.height(x, z) : 30;
        const alt = s < 0 ? -s * Math.tan(3 * Math.PI / 180) : 0;
        p.m.position.set(x, gy + 4.2 + alt, z);
        p.m.rotation.set(0, Math.atan2(-dz, dx) + Math.PI, s < 0 ? -0.05 : 0, 'YXZ');
        p.m.visible = s < p.rw.L * 0.8;
      }
    });
  }

  // The open data stops at the Wilshire Grand's 248 m roof deck; add the glass sail and the spire (335 m).
  crowns(city) {
    for (const st of city.skyData || []) {
      const p = st.data;
      for (const [i, nm] of p.names) {
        if (nm !== 'Wilshire Grand Building') continue;
        let best = i, e = i;
        do { if (p.h[e] > p.h[best]) best = e; e++; } while (e < p.n && p.group[e]);
        const r0 = p.ringStart[best];
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
        for (let k = p.vertStart[r0]; k < p.vertStart[r0 + 1]; k++) { x0 = Math.min(x0, p.verts[2 * k]); x1 = Math.max(x1, p.verts[2 * k]); z0 = Math.min(z0, p.verts[2 * k + 1]); z1 = Math.max(z1, p.verts[2 * k + 1]); }
        const cx = st.ox + (x0 + x1) / 2, cz = st.oz + (z0 + z1) / 2;
        const y = (p.ground ? p.ground[best] : this.ground(cx, cz)) + p.h[best];
        const b = new Builder(), glass = [0.20, 0.30, 0.38, 0.1];
        const hx = (x1 - x0) / 2 * 0.72, hz = (z1 - z0) / 2 * 0.72;
        // sail: a wedge rising to one side
        b.quad([-hx, y, hz], [hx, y, hz], [hx, y + 12, hz], [-hx, y + 38, hz], glass);
        b.quad([hx, y, -hz], [-hx, y, -hz], [-hx, y + 38, -hz], [hx, y + 12, -hz], glass);
        b.quad([-hx, y, -hz], [-hx, y, hz], [-hx, y + 38, hz], [-hx, y + 38, -hz], glass);
        b.quad([hx, y, hz], [hx, y, -hz], [hx, y + 12, -hz], [hx, y + 12, hz], glass);
        b.quad([-hx, y + 38, hz], [hx, y + 12, hz], [hx, y + 12, -hz], [-hx, y + 38, -hz], [0.62, 0.66, 0.70, 0.08]);
        b.lathe(-hx * 0.55, 0, [[1.6, y + 30], [0.9, y + 60], [0.25, y + 87]], 8, [0.80, 0.82, 0.86, 1.2]);
        this.add(b, [cx, 0, cz], this.matWhiteGlow);
        return;
      }
    }
  }

  oddities() {
    // Randy's Donuts: the rooftop doughnut
    {
      const [cx, cz] = lonLatToXZ(-118.3704, 33.9617);
      const y = this.ground(cx, cz) + 4.4, b = new Builder();
      const R = 3.4, r = 1.55, seg = 24, tube = 12, base = 0;
      for (let i = 0; i <= seg; i++) for (let j = 0; j <= tube; j++) {
        const a = (i / seg) * Math.PI * 2, t = (j / tube) * Math.PI * 2;
        const cxr = Math.cos(a) * (R + Math.cos(t) * r), cyr = Math.sin(a) * (R + Math.cos(t) * r);
        b.p.push(cxr, y + R + r + cyr, Math.sin(t) * r);
        b.n.push(Math.cos(a) * Math.cos(t), Math.sin(a) * Math.cos(t), Math.sin(t));
        b.c.push(0.62, 0.42, 0.24, 0.3);
      }
      for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) { const a = base + i * (tube + 1) + j, c = a + tube + 1; b.i.push(a, c, a + 1, a + 1, c, c + 1); }
      const m = this.add(b, [cx, 0, cz], this.mat);
      m.rotation.y = 0.35; m.updateMatrix();
    }
    // Watts Towers: three tall openwork spires
    {
      const [cx, cz] = lonLatToXZ(-118.2410, 33.9388);
      const y = this.ground(cx, cz), b = new Builder();
      for (const [ox, oz, h] of [[-6, 0, 30.2], [3, 1, 29.7], [10, -1, 16.8], [-13, 2, 12]]) {
        b.lathe(ox, oz, [[2.2, y], [1.5, y + h * 0.4], [0.7, y + h * 0.8], [0.05, y + h]], 8, [0.42, 0.38, 0.34, 0.1]);
      }
      this.add(b, [cx, 0, cz], this.mat);
    }
  }

  update(t) { for (const f of this.anim) f(t); }
}
