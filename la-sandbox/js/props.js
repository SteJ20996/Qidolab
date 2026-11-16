// Close-range dressing, generated per tile near the camera: street lamps (night glow sprites),
// trees (mapped ones plus procedural street and yard trees) and flat ground features
// (swimming pools, sports pitches, parking lots).
import * as THREE from '../vendor/three.module.min.js';
import earcut from '../vendor/earcut.js';
import { COMMON } from './glsl.js';
import { decodeRoads, decodeDecals, decodeTrees } from './packs.js';

function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function disposeInst(geo, shared) { for (const k of shared) geo.deleteAttribute(k); geo.setIndex(null); geo.dispose(); }

// ------------------------------------------------------------------ lamps
const LAMP_VERT = /* glsl */`
attribute vec4 iL;        // x, y, z (tile-local), seed
uniform vec2 uRes;
uniform float uProj;      // pixels per metre at 1 m distance
uniform float uRange;
uniform float uNight;
varying vec2 vQ;
varying vec3 vCol;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(iL.xyz, 1.0);
  float d = max(-mv.z, 0.1);
  float want = 2.6 * uProj / d;                 // glow diameter in pixels
  float px = max(want, 2.2);
  vec4 clip = projectionMatrix * mv;
  clip.xy += position.xy * px / uRes * clip.w;
  vQ = position.xy;
  float s = fract(iL.w * 7.31);
  vCol = s < 0.55 ? vec3(1.0, 0.80, 0.52) : (s < 0.86 ? vec3(1.0, 0.58, 0.24) : vec3(0.84, 0.92, 1.0));
  float fade = 1.0 - smoothstep(uRange * 0.75, uRange, d);
  vA = uNight * fade * min(1.0, 0.55 + want / 5.0) * (0.85 + 0.15 * fract(iL.w * 3.7));
  gl_Position = uNight < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : clip;
}
`;
const LAMP_FRAG = /* glsl */`
varying vec2 vQ;
varying vec3 vCol;
varying float vA;
void main() {
  float r2 = dot(vQ, vQ);
  if (r2 > 1.0) discard;
  float g = exp(-r2 * 5.5) * 1.9 + exp(-r2 * 28.0) * 4.0;
  gl_FragColor = vec4(vCol * g * vA, 1.0);
}
`;

// ------------------------------------------------------------------ trees
const TREE_VERT = /* glsl */`
attribute vec4 iT;       // x, y, z (tile-local), height
attribute vec4 iU;       // seed, crown radius, kind (0 broadleaf, 1 palm, 2 conifer), tint
attribute vec3 aCol;     // x: 0 trunk / 1 foliage, y: sway weight, z: shade
uniform float uRange;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vC;
void main() {
  float H = iT.w, R = iU.y;
  vec3 p = position;
  // unit model: y in 0..1, crown radius 1
  p.xz *= (aCol.x > 0.5 ? R : R * 0.5 + H * 0.012);
  p.y *= H;
  float a = iU.x * 6.2831;
  float ca = cos(a), sa = sin(a);
  p.xz = vec2(p.x * ca - p.z * sa, p.x * sa + p.z * ca);
  vec3 n = normal; n.xz = vec2(n.x * ca - n.z * sa, n.x * sa + n.z * ca);
  float sway = aCol.y * (0.05 + 0.012 * H);
  p.x += sin(uTime * 1.3 + iT.x * 0.05 + iU.x * 20.0) * sway;
  p.z += cos(uTime * 1.1 + iT.z * 0.05 + iU.x * 31.0) * sway * 0.7;
  vec3 lp = iT.xyz + p;
  vec4 wp = modelMatrix * vec4(lp, 1.0);
  float fade = 1.0 - smoothstep(uRange * 0.8, uRange, distance(wp.xyz, cameraPosition));
  lp = iT.xyz + p * fade;
  wp = modelMatrix * vec4(lp, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * n);
  vC = vec4(aCol.x, aCol.z, iU.w, iU.z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(lp, 1.0);
}
`;
const TREE_FRAG = /* glsl */`
${COMMON}
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vC;
uniform float uSeason;    // 1 in late spring: jacarandas flower
void main() {
#ifdef DEPTH_ONLY
  gl_FragColor = vec4(1.0);
#else
  vec3 n = normalize(vN);
  float tint = vC.z, kind = vC.w;
  vec3 leaf = mix(vec3(0.060, 0.135, 0.040), vec3(0.125, 0.200, 0.055), tint);
  if (kind > 0.5 && kind < 1.5) leaf = mix(vec3(0.075, 0.150, 0.045), vec3(0.150, 0.190, 0.060), tint);
  if (kind > 1.5) leaf = mix(vec3(0.035, 0.085, 0.045), vec3(0.060, 0.120, 0.055), tint);
  if (kind < 0.5 && tint > 0.9) leaf = mix(leaf, vec3(0.30, 0.20, 0.52), uSeason);     // jacaranda bloom
  vec3 trunk = kind > 0.5 && kind < 1.5 ? vec3(0.30, 0.25, 0.20) : vec3(0.16, 0.12, 0.09);
  float clump = vnoise(vWorld.xz * 1.9 + vWorld.y * 1.3) * 0.6 + vnoise(vWorld.xz * 6.5 - vWorld.y * 4.0) * 0.4;
  vec3 alb = mix(trunk, leaf * (0.72 + 0.56 * clump), vC.x) * (0.55 + 0.6 * vC.y);
  float ndl = dot(n, uLightDir);
  float wrap = max((ndl + 0.45) / 1.45, 0.0);
  float sh = shadowAt(vWorld + n * 0.4, max(ndl, 0.0));
  vec3 col = alb * (uLightCol * wrap * mix(0.45, 1.0, sh) + ambientLight(n) * 0.9);
  col += alb * vec3(1.0, 0.62, 0.3) * 0.10 * uNight;
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
#endif
}
`;

// fine: a rounder, lumpier crown for trees that are seen from close by (detail zones)
function treeGeometry(palm, fine = false) {
  const pos = [], nrm = [], col = [], idx = [];
  const tri = (a, b, c) => idx.push(a, b, c);
  if (!palm) {
    // trunk: 5-sided, up to 0.42 H
    const n = 5, th = 0.42;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, x = Math.cos(a) * 0.09, z = Math.sin(a) * 0.09;
      pos.push(x, 0, z, x * 0.7, th, z * 0.7); nrm.push(Math.cos(a), 0, Math.sin(a), Math.cos(a), 0, Math.sin(a)); col.push(0, 0, 0.9, 0, 0.1, 1.0);
    }
    for (let i = 0; i < n; i++) { const a = 2 * i, b = 2 * ((i + 1) % n); tri(a, a + 1, b); tri(b, a + 1, b + 1); }
    // crown: squashed, slightly lumpy icosphere centred at 0.68 H
    const t = (1 + Math.sqrt(5)) / 2;
    const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const base = pos.length / 3;
    if (fine) {
      // two rounds of subdivision, then boughs pushed out and hollows pulled in
      let vs = v.map((p) => { const l = Math.hypot(...p); return [p[0] / l, p[1] / l, p[2] / l]; }), fs = f;
      for (let r = 0; r < 2; r++) {
        const mid = new Map(), nf = [];
        const m = (a, b) => {
          const k = a < b ? a * 4096 + b : b * 4096 + a;
          if (!mid.has(k)) { const p = [vs[a][0] + vs[b][0], vs[a][1] + vs[b][1], vs[a][2] + vs[b][2]], l = Math.hypot(...p); vs.push([p[0] / l, p[1] / l, p[2] / l]); mid.set(k, vs.length - 1); }
          return mid.get(k);
        };
        for (const [a, b, c] of fs) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
        fs = nf;
      }
      const lumpAt = (x, y, z) => 0.80 + 0.17 * (Math.sin(x * 4.3 + 1.1) * Math.sin(y * 5.1 + 0.4) * Math.sin(z * 4.7 + 2.3) + 1) + 0.09 * Math.sin(x * 9.1 + y * 7.3 - z * 8.2);
      for (const [nx, ny, nz] of vs) {
        const lump = lumpAt(nx, ny, nz);
        // flatter underneath, as a grazed or pruned canopy is
        const sy = ny < 0 ? 0.24 : 0.36;
        pos.push(nx * lump, 0.66 + ny * sy * lump, nz * lump);
        nrm.push(nx, ny * 1.2, nz);
        col.push(1, 0.55 + 0.45 * (ny * 0.5 + 0.5), 0.42 + 0.58 * (ny * 0.5 + 0.5) * (0.75 + 0.25 * (lump - 0.8) / 0.34));
      }
      for (const [a, b, c] of fs) tri(base + a, base + b, base + c);
    } else {
      v.forEach((p, i) => {
        const l = Math.hypot(...p), nx = p[0] / l, ny = p[1] / l, nz = p[2] / l;
        const lump = 0.86 + 0.28 * hash(i * 3.1 + 1.7);
        pos.push(nx * lump, 0.68 + ny * 0.34 * lump, nz * lump);
        nrm.push(nx, ny * 1.2, nz);
        col.push(1, 0.6 + 0.4 * (ny * 0.5 + 0.5), 0.55 + 0.45 * (ny * 0.5 + 0.5));
      });
      for (const [a, b, c] of f) tri(base + a, base + b, base + c);
    }
  } else {
    // palm: slim trunk to full height, a drooping star of fronds on top
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
      pos.push(x * 0.5, 0, z * 0.5, x * 0.36, 0.95, z * 0.36); nrm.push(x, 0, z, x, 0, z); col.push(0, 0, 0.9, 0, 0.35, 1.0);
    }
    for (let i = 0; i < n; i++) { const a = 2 * i, b = 2 * ((i + 1) % n); tri(a, a + 1, b); tri(b, a + 1, b + 1); }
    const fr = 9;
    for (let i = 0; i < fr; i++) {
      const a = (i / fr) * Math.PI * 2 + hash(i) * 0.4, x = Math.cos(a), z = Math.sin(a), px = -z, pz = x;
      const b = pos.length / 3;
      const w = 0.16;
      // root, mid (raised), tip (drooping): two quads
      const pts = [[0.02, 0.955], [0.5, 1.0 - 0.02 * hash(i + 9)], [1.0, 0.91 - 0.05 * hash(i + 5)]];
      pts.forEach(([r, y], k) => {
        const ww = w * (k === 2 ? 0.35 : 1);
        pos.push(x * r + px * ww, y, z * r + pz * ww, x * r - px * ww, y, z * r - pz * ww);
        nrm.push(x * 0.3, 1, z * 0.3, x * 0.3, 1, z * 0.3);
        col.push(1, 0.4 + 0.6 * r, 0.6 + 0.4 * (1 - r), 1, 0.4 + 0.6 * r, 0.6 + 0.4 * (1 - r));
      });
      tri(b, b + 2, b + 1); tri(b + 1, b + 2, b + 3); tri(b + 2, b + 4, b + 3); tri(b + 3, b + 4, b + 5);
    }
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col), idx: new Uint16Array(idx) };
}

// ------------------------------------------------------------------ ground features
const DECAL_VERT = /* glsl */`
attribute vec4 aD;       // kind, u, v (metres in the polygon's own frame), seed
uniform float uRange;
varying vec3 vWorld;
varying vec4 vD;
void main() {
  vD = aD;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const DECAL_FRAG = /* glsl */`
${COMMON}
uniform float uRange;
varying vec3 vWorld;
varying vec4 vD;
void main() {
  float kind = vD.x, seed = vD.w;
  vec2 q = vD.yz;
  float dist = length(vWorld - cameraPosition);
  float alpha = 1.0 - smoothstep(uRange * 0.8, uRange, dist);
  if (alpha < 0.01 || inZone(vWorld.xz, 4.0)) discard;
  float px = fwidth(q.x) + fwidth(q.y);
  vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 alb, emis = vec3(0.0);
  float spec = 0.0;
  if (kind < 1.5) {
    // swimming pool
    float w = vnoise(q * 1.6 + uTime * 0.6) * 0.5 + vnoise(q * 3.7 - uTime * 0.4) * 0.5;
    alb = mix(vec3(0.05, 0.36, 0.44), vec3(0.16, 0.56, 0.62), w);
    spec = 0.6;
    emis = vec3(0.10, 0.42, 0.50) * 0.35 * uNight * step(0.55, fract(seed * 7.7));
  } else if (kind < 2.5) {
    // parking lot: bays every 2.7 m in double rows, some occupied
    alb = vec3(0.115, 0.115, 0.12) * (0.85 + 0.3 * vnoise(q * 0.2));
    float row = q.y / 17.0, fr = fract(row);
    float inBay = step(fr, 0.62);                         // two bays back to back, then an aisle
    float bx = q.x / 2.7;
    float line = step(abs(fract(bx + 0.5) - 0.5), 0.035) * inBay * (1.0 - smoothstep(0.15, 0.6, px));
    alb = mix(alb, vec3(0.75), line * 0.8);
    float bay = floor(bx), second = step(0.31, fr);
    float r = hash12(vec2(bay, floor(row) * 2.0 + second) + seed * 91.0);
    float occ = step(r, 0.52) * inBay;
    vec2 c = vec2(fract(bx) - 0.5, (fr - (second > 0.5 ? 0.465 : 0.155)) / 0.31);
    float car = (1.0 - smoothstep(0.34, 0.37, abs(c.x))) * (1.0 - smoothstep(0.40, 0.43, abs(c.y)));
    vec3 paint = mix(vec3(0.78), 0.5 + 0.5 * cos(6.2832 * (fract(r * 91.0) + vec3(0.0, 0.33, 0.67))), step(0.7, fract(r * 13.0)) * 0.7);
    paint = mix(paint, vec3(0.05), step(fract(r * 7.0), 0.24));
    float cabin = 1.0 - smoothstep(0.16, 0.2, abs(c.y + 0.04));
    float vis = car * occ * smoothstep(60.0, 160.0, dist) * (1.0 - smoothstep(0.8, 3.0, px));
    alb = mix(alb, mix(paint, vec3(0.06, 0.07, 0.09), cabin * 0.75), vis);
  } else if (kind < 10.5) {
    alb = mix(vec3(0.10, 0.30, 0.42), vec3(0.13, 0.36, 0.24), step(0.5, fract(seed * 5.3)));       // tennis
    alb = mix(alb, vec3(0.8), step(abs(abs(q.x) - 5.4), 0.06) * (1.0 - smoothstep(0.1, 0.4, px)) * 0.8);
  } else if (kind < 11.5) {
    alb = mix(vec3(0.36, 0.37, 0.39), vec3(0.42, 0.24, 0.18), step(0.6, fract(seed * 3.1)));       // hard courts
  } else if (kind < 13.5) {
    float mow = step(0.5, fract(q.y / 11.0));
    alb = mix(vec3(0.085, 0.215, 0.055), vec3(0.105, 0.255, 0.065), mow);                          // turf
    alb *= 0.9 + 0.2 * vnoise(q * 0.4);
  } else if (kind < 14.5) {
    alb = vec3(0.45, 0.17, 0.11);                                                                   // running track
  } else if (kind < 15.5) {
    alb = vec3(0.56, 0.50, 0.37);                                                                   // sand
  } else {
    alb = vec3(0.10, 0.23, 0.07) * (0.9 + 0.2 * vnoise(q * 0.3));
  }
  float ndl = max(dot(n, uLightDir), 0.0);
  float sh = shadowAt(vWorld, ndl);
  vec3 col = alb * (uLightCol * ndl * sh + ambientLight(n)) + emis;
  if (spec > 0.0) {
    vec3 V = normalize(cameraPosition - vWorld);
    col = mix(col, skyColor(reflect(-V, n)), 0.22 + 0.6 * pow(1.0 - max(V.y, 0.0), 4.0));
    col += uLightCol * pow(max(dot(n, normalize(V + uLightDir)), 0.0), 240.0) * 3.0 * sh;
  }
  col += alb * vec3(1.0, 0.64, 0.32) * 0.12 * uNight * step(1.5, kind);
  gl_FragColor = vec4(applyFog(col, vWorld), alpha);
}
`;

export class Props {
  constructor(app, city) {
    this.app = app; this.city = city; this.terrain = app.terrain;
    const env = app.env, q = app.state.quality;
    this.q = q;
    this.res = new THREE.Vector2(1, 1);
    // lamps
    this.lampU = { uRes: { value: this.res }, uProj: { value: 1000 }, uRange: { value: q.lamp }, uNight: env.uniforms.uNight };
    this.lampMat = new THREE.ShaderMaterial({ vertexShader: LAMP_VERT, fragmentShader: LAMP_FRAG, uniforms: this.lampU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.quadPos = new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3);
    this.quadIdx = new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1);
    // trees
    this.treeU = { ...env.uniforms, uRange: { value: q.tree }, uSeason: { value: 0 } };
    this.treeMat = new THREE.ShaderMaterial({ vertexShader: TREE_VERT, fragmentShader: TREE_FRAG, uniforms: this.treeU, side: THREE.DoubleSide });
    this.treeDepth = new THREE.ShaderMaterial({ vertexShader: TREE_VERT, fragmentShader: TREE_FRAG, uniforms: this.treeU, defines: { DEPTH_ONLY: 1 }, side: THREE.DoubleSide });
    this.treeBase = [treeGeometry(false), treeGeometry(true), treeGeometry(false, true)].map((g) => ({
      pos: new THREE.BufferAttribute(g.pos, 3), nrm: new THREE.BufferAttribute(g.nrm, 3), col: new THREE.BufferAttribute(g.col, 3), idx: new THREE.BufferAttribute(g.idx, 1),
    }));
    // decals
    this.decalU = { ...env.uniforms, uRange: { value: q.decal } };
    this.decalMat = new THREE.ShaderMaterial({ vertexShader: DECAL_VERT, fragmentShader: DECAL_FRAG, uniforms: this.decalU, extensions: { derivatives: true }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -20 });
    this.veg = null;
    const self = this;
    this.layers = [
      { name: 'lamps', range: q.lamp, ready: () => true, build: (t) => self.buildLamps(t), drop: (t, b) => self.dropInst(b, ['position']) },
      { name: 'decals', range: q.decal, ready: () => true, build: (t) => self.buildDecals(t), drop: (t, b) => { if (b.mesh) { city.group.remove(b.mesh); b.geo.dispose(); } } },
      { name: 'trees', range: q.tree, ready: (t) => !!t.L.houses && !!self.veg, build: (t) => self.buildTrees(t), drop: (t, b) => self.dropTrees(b) },
    ];
    for (const l of this.layers) l.update = null;
    this.layers[0].update = () => this.update();
  }
  update() {
    const cv = this.app.renderer.domElement, cam = this.app.camera;
    this.res.set(cv.width, cv.height);
    this.lampU.uProj.value = cv.height / (2 * Math.tan(cam.fov * Math.PI / 360));
    const d = this.app.env.date, doy = d.getMonth() * 30.4 + d.getDate();
    this.treeU.uSeason.value = Math.max(0, 1 - Math.abs(doy - 150) / 35);
  }
  dropInst(b, shared) { if (b && b.mesh) { this.city.group.remove(b.mesh); disposeInst(b.geo, shared); } }

  roadsOf(t) { return t.dec.roads || (t.dec.roads = decodeRoads(t.rec)); }

  // ---------------------------------------------------------------- lamps
  buildLamps(t) {
    const roads = this.roadsOf(t);
    if (!roads) return true;
    const out = [];
    const T = this.terrain;
    for (let c = 0; c < roads.n; c++) {
      const k = roads.cls[c];
      if (k < 3 || k > 7) continue;
      const hw = roads.w[c] / 2 + 1.4;
      const step = k === 6 ? 46 : 38;
      let acc = step * hash(c * 1.7 + t.tx * 31 + t.tz * 17), side = hash(c + 0.5) > 0.5 ? 1 : -1;
      for (let i = roads.start[c]; i < roads.start[c + 1] - 1; i++) {
        const ax = roads.pts[2 * i], az = roads.pts[2 * i + 1], bx = roads.pts[2 * i + 2], bz = roads.pts[2 * i + 3];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        const tx = (bx - ax) / len, tz = (bz - az) / len;
        while (acc < len) {
          const px = ax + tx * acc - tz * hw * side, pz = az + tz * acc + tx * hw * side;
          const lift = Math.max(roads.dl[i], roads.dl[i + 1]);
          out.push(px, T.height(t.cx + px, t.cz + pz) + 8.2 + lift, pz, hash(out.length * 0.37 + c));
          acc += step; side = -side;
        }
        acc -= len;
      }
    }
    if (!out.length) return true;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', this.quadPos); geo.setIndex(this.quadIdx);
    geo.setAttribute('iL', new THREE.InstancedBufferAttribute(new Float32Array(out), 4));
    geo.instanceCount = out.length / 4;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, t.y, 0), 4200);
    const mesh = new THREE.Mesh(geo, this.lampMat);
    mesh.position.set(t.cx, 0, t.cz); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.renderOrder = 6;
    this.city.group.add(mesh);
    return { mesh, geo };
  }

  // ---------------------------------------------------------------- decals
  buildDecals(t) {
    const d = t.dec.decals || (t.dec.decals = decodeDecals(t.rec));
    if (!d || !d.n) return true;
    const T = this.terrain, P = [], D = [], I = [];
    for (let i = 0; i < d.n; i++) {
      const s = d.start[i], e = d.start[i + 1], n = e - s;
      if (n < 3) continue;
      // frame: origin at the centroid, u along the longest edge
      let cx = 0, cz = 0, best = 0, ux = 1, uz = 0;
      for (let k = s; k < e; k++) {
        cx += d.pts[2 * k]; cz += d.pts[2 * k + 1];
        const j = k + 1 < e ? k + 1 : s, ex = d.pts[2 * j] - d.pts[2 * k], ez = d.pts[2 * j + 1] - d.pts[2 * k + 1], l = Math.hypot(ex, ez);
        if (l > best) { best = l; ux = ex / l; uz = ez / l; }
      }
      cx /= n; cz /= n;
      const flat = [];
      for (let k = s; k < e; k++) flat.push(d.pts[2 * k], d.pts[2 * k + 1]);
      const tris = earcut(flat);
      const base = P.length / 3, seed = hash(i * 1.31 + t.tx * 7 + t.tz * 13), kind = d.kind[i];
      const lift = kind === 1 ? 0.2 : 0.11;
      for (let k = 0; k < n; k++) {
        const x = flat[2 * k], z = flat[2 * k + 1];
        P.push(x, T.height(t.cx + x, t.cz + z) + lift, z);
        const rx = x - cx, rz = z - cz;
        D.push(kind, rx * ux + rz * uz, -rx * uz + rz * ux, seed);
      }
      for (let k = 0; k < tris.length; k += 3) {
        const a = tris[k], b = tris[k + 1], c = tris[k + 2];
        const ny = (flat[2 * b + 1] - flat[2 * a + 1]) * (flat[2 * c] - flat[2 * a]) - (flat[2 * b] - flat[2 * a]) * (flat[2 * c + 1] - flat[2 * a + 1]);
        if (ny >= 0) I.push(base + a, base + b, base + c); else I.push(base + a, base + c, base + b);
      }
    }
    if (!I.length) return true;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('aD', new THREE.Float32BufferAttribute(D, 4));
    geo.setIndex(P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, t.y, 0), 2400);
    const mesh = new THREE.Mesh(geo, this.decalMat);
    mesh.position.set(t.cx, 0, t.cz); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.renderOrder = 1;
    this.city.group.add(mesh);
    return { mesh, geo };
  }

  // ---------------------------------------------------------------- trees
  buildTrees(t) {
    const T = this.terrain, veg = this.veg;
    const simple = this.city.simpleOf(t);
    const zones = this.city.zones;
    const zone = zones && zones.touches(t.ox, t.oz, 2000);
    // coarse occupancy (4 m cells over the tile) so trees keep off roofs and carriageways
    const G = 500, occ = new Uint8Array(G * G);
    const mark = (x, z, r) => {
      const i0 = Math.max(0, Math.floor((x - r) / 4)), i1 = Math.min(G - 1, Math.floor((x + r) / 4)), j0 = Math.max(0, Math.floor((z - r) / 4)), j1 = Math.min(G - 1, Math.floor((z + r) / 4));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) occ[j * G + i] = 1;
    };
    if (simple) for (let i = 0; i < simple.n; i++) mark(simple.x[i], simple.z[i], simple.hl[i] * 0.85 + 1.5);
    const polys = t.dec.polys;
    if (polys) for (let b = 0; b < polys.n; b++) {
      if (polys.skip && polys.skip[b]) continue;
      const r0 = polys.ringStart[b];
      for (let i = polys.vertStart[r0]; i < polys.vertStart[r0 + 1]; i++) mark(polys.verts[2 * i] + 1000, polys.verts[2 * i + 1] + 1000, 5);
      // interior: sample the bounding box coarsely
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let i = polys.vertStart[r0]; i < polys.vertStart[r0 + 1]; i++) { x0 = Math.min(x0, polys.verts[2 * i]); x1 = Math.max(x1, polys.verts[2 * i]); z0 = Math.min(z0, polys.verts[2 * i + 1]); z1 = Math.max(z1, polys.verts[2 * i + 1]); }
      if ((x1 - x0) * (z1 - z0) < 40000) for (let z = z0 + 6; z < z1 - 4; z += 8) for (let x = x0 + 6; x < x1 - 4; x += 8) mark(x + 1000, z + 1000, 4);
    }
    const roads = this.roadsOf(t);
    const free = (x, z) => { const i = Math.floor(x / 4), j = Math.floor(z / 4); return i >= 0 && j >= 0 && i < G && j < G && !occ[j * G + i]; };
    const vegAt = (wx, wz) => {
      if (!veg) return 0.3;
      const i = Math.min(veg.w - 1, Math.max(0, Math.floor((wx - this.city.xmin) / 64))), j = Math.min(veg.h - 1, Math.max(0, Math.floor((wz - this.city.zmin) / 64)));
      return veg.data[j * veg.w + i] / 255;
    };
    const lists = [[], [], []];  // [broadleaf+conifer], [palm], [measured broadleaf, fine crown]; each tree = x, y, z, H, seed, R, kind, tint
    const put = (lx, lz, kind, seed, big) => {
      const wx = t.ox + lx, wz = t.oz + lz;
      if (zone && zone.covers(wx, wz, 2)) return;                 // measured trees stand here instead
      const gy = T.rawHeight(wx, wz);
      if (gy < 0.3) return;
      const H = kind === 1 ? 11 + 12 * hash(seed * 3.3) : kind === 2 ? 9 + 9 * hash(seed * 3.3) : (5.5 + 6.5 * hash(seed * 3.3)) * (big ? 1.25 : 1);
      const R = kind === 1 ? 2.3 + 1.4 * hash(seed * 5.1) : kind === 2 ? H * 0.2 : H * (0.36 + 0.16 * hash(seed * 5.1));
      lists[kind === 1 ? 1 : 0].push(lx - 1000, gy - 0.2, lz - 1000, H, seed, R, kind, hash(seed * 9.7));
      mark(lx, lz, 1.5);
    };
    // 1. mapped trees
    const mapped = t.dec.trees || (t.dec.trees = decodeTrees(t.rec));
    if (mapped) for (let i = 0; i < mapped.n; i++) put(mapped.x[i], mapped.z[i], mapped.kind[i], hash(i * 0.731 + 0.2), false);
    // 2. street trees along local streets; one species per street
    if (roads) for (let c = 0; c < roads.n; c++) {
      const k = roads.cls[c];
      if (k < 4 || k > 6) continue;
      const cs = hash(c * 2.9 + t.tx * 3.1 + t.tz * 1.3);
      const kind = cs < 0.13 ? 1 : cs > 0.95 ? 2 : 0;
      const off = roads.w[c] / 2 + (k === 6 ? 3.0 : 3.6);
      for (let i = roads.start[c]; i < roads.start[c + 1] - 1; i++) {
        if (roads.fl[i] & 2) continue;
        const ax = roads.pts[2 * i] + 1000, az = roads.pts[2 * i + 1] + 1000, bx = roads.pts[2 * i + 2] + 1000, bz = roads.pts[2 * i + 3] + 1000;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 14) continue;
        const tx = (bx - ax) / len, tz = (bz - az) / len;
        const v = vegAt(t.ox + (ax + bx) / 2, t.oz + (az + bz) / 2);
        const gap = kind === 1 ? 13 : 10 + 20 * (1 - Math.min(1, v * 2.4 + 0.35));
        for (let s = 9 + gap * hash(i * 1.1 + c); s < len - 9; s += gap * (0.8 + 0.4 * hash(s + i))) {
          for (let sd = -1; sd <= 1; sd += 2) {
            if (hash(s * 0.37 + sd + c) < 0.22) continue;
            const lx = ax + tx * s - tz * off * sd, lz = az + tz * s + tx * off * sd;
            if (lx < 0 || lz < 0 || lx >= 2000 || lz >= 2000 || !free(lx, lz)) continue;
            put(lx, lz, kind, hash(s * 0.91 + i * 3.3 + sd + c * 0.17), false);
          }
        }
      }
    }
    // 3. gardens and parks: density follows the greenness measured from the aerial imagery
    for (let cz = 0; cz < 2000; cz += 50) for (let cx = 0; cx < 2000; cx += 50) {
      const v = vegAt(t.ox + cx + 25, t.oz + cz + 25);
      const n = Math.floor(v * 14 + hash(cx * 0.13 + cz * 0.71 + t.tx) * 2.2);
      for (let k = 0; k < n; k++) {
        const s = hash(cx * 0.031 + cz * 0.017 + k * 1.37 + t.tz * 0.3);
        const lx = cx + 50 * hash(s * 11.3), lz = cz + 50 * hash(s * 17.9);
        if (!free(lx, lz)) continue;
        put(lx, lz, s > 0.93 ? 2 : s < 0.05 ? 1 : 0, s, v > 0.6);
      }
    }
    // 4. a detail zone: one tree per crown found in the lidar canopy model, with its measured height and spread
    if (zone && zone.trees) {
      const tr = zone.trees;
      for (let i = 0; i < tr.length; i += 6) {
        const lx = tr[i] - t.ox, lz = tr[i + 1] - t.oz;
        if (lx < 0 || lz < 0 || lx >= 2000 || lz >= 2000 || !zone.covers(tr[i], tr[i + 1], 2)) continue;
        const kind = tr[i + 4], H = tr[i + 2];
        const R = kind === 1 ? Math.min(tr[i + 3], 3.2) : kind === 2 ? Math.max(tr[i + 3], H * 0.14) : tr[i + 3];
        lists[kind === 1 ? 1 : kind === 2 ? 0 : 2].push(lx - 1000, T.height(tr[i], tr[i + 1]) - 0.2, lz - 1000, H, hash(i * 0.618 + 0.11), R, kind, tr[i + 5]);
      }
    }
    const out = { meshes: [], geos: [], shadows: [] };
    lists.forEach((L, li) => {
      if (!L.length) return;
      const n = L.length / 8, iT = new Float32Array(n * 4), iU = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { iT.set(L.slice(8 * i, 8 * i + 4), 4 * i); iU.set(L.slice(8 * i + 4, 8 * i + 8), 4 * i); }
      const base = this.treeBase[li];
      const geo = new THREE.InstancedBufferGeometry();
      geo.setAttribute('position', base.pos); geo.setAttribute('normal', base.nrm); geo.setAttribute('aCol', base.col); geo.setIndex(base.idx);
      geo.setAttribute('iT', new THREE.InstancedBufferAttribute(iT, 4)); geo.setAttribute('iU', new THREE.InstancedBufferAttribute(iU, 4));
      geo.instanceCount = n;
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, t.y, 0), 1700);
      const mk = (mat) => { const m = new THREE.Mesh(geo, mat); m.position.set(t.cx, 0, t.cz); m.matrixAutoUpdate = false; m.updateMatrix(); return m; };
      const mesh = mk(this.treeMat), sh = mk(this.treeDepth);
      this.city.group.add(mesh); this.city.shadowScene.add(sh);
      out.meshes.push(mesh); out.shadows.push(sh); out.geos.push(geo);
    });
    this.city.version++;
    return out;
  }
  dropTrees(b) {
    if (!b || !b.meshes) return;
    for (const m of b.meshes) this.city.group.remove(m);
    for (const m of b.shadows) this.city.shadowScene.remove(m);
    for (const g of b.geos) disposeInst(g, ['position', 'normal', 'aCol']);
    this.city.version++;
  }
}
