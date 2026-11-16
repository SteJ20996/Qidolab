// Small buildings (houses, garages, small shops): one instanced parametric mesh per tile.
// Each instance is an oriented box with a hip, gable or flat roof built in the vertex shader.
import * as THREE from '../vendor/three.module.min.js';
import { COMMON } from './glsl.js';

const VERT = /* glsl */`
attribute vec4 iA;      // x, ground y, z (tile-local), angle
attribute vec4 iB;      // half width, half length, height, roof + 4 * class
attribute vec2 aW;      // x: 0 wall / 1 roof, y: wall runs along 0 = long axis, 1 = short axis
uniform float uRange;
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vWall;     // u (m), v (m above ground), wall half length, part
varying vec4 vInfo;     // seed, class, roof type, eave height

float hash12v(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main() {
  float hw = iB.x, hl = iB.y, H = iB.z;
  float roofT = mod(iB.w, 4.0), cls = floor(iB.w / 4.0);
  float rise = roofT > 0.5 ? min(hw * 0.42, 2.3) : 0.0;
  float eave = max(H - rise, 2.2);
  float r = roofT > 0.5 && roofT < 1.5 ? max(1.0 - hw / hl, 0.0) : 1.0;
  vec3 centre = (modelMatrix * vec4(iA.x, iA.y, iA.z, 1.0)).xyz;
  float fade = 1.0 - smoothstep(uRange * 0.8, uRange, distance(centre, cameraPosition));
  vec3 p, n;
  if (aW.x < 0.5) {
    bool top = position.y > 0.5;
    p = vec3(position.x * hl, top ? eave * fade : -3.0, position.z * hw);
    n = normal;
    vWall = vec4(aW.y < 0.5 ? position.x * hl : position.z * hw, top ? eave : -3.0, aW.y < 0.5 ? hl : hw, 0.0);
  } else {
    bool ridge = position.y > 0.5;
    float ov = roofT > 0.5 ? 0.45 : 0.0;
    p = vec3(ridge ? position.x * r * hl : position.x * (hl + ov), (eave + (ridge ? rise : (roofT > 0.5 ? -0.14 : 0.0))) * fade, ridge ? 0.0 : position.z * (hw + ov));
    if (abs(normal.z) > 0.5) n = normalize(vec3(0.0, hw + ov, sign(normal.z) * rise));
    else n = normalize(vec3(sign(normal.x) * rise, max(hl * (1.0 - r) + ov, 1e-3), 0.0));
    if (rise < 0.01) n = vec3(0.0, 1.0, 0.0);
    vWall = vec4(p.x, p.z, hl, 1.0);
  }
  float ca = cos(iA.w), sa = sin(iA.w);
  vec3 lp = vec3(iA.x + p.x * ca - p.z * sa, iA.y + p.y, iA.z + p.x * sa + p.z * ca);
  vN = normalize(mat3(modelMatrix) * vec3(n.x * ca - n.z * sa, n.y, n.x * sa + n.z * ca));
  vec4 wp = modelMatrix * vec4(lp, 1.0);
  vWorld = wp.xyz;
  vInfo = vec4(hash12v(iA.xz * 1.37 + iA.w), cls, roofT, eave);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(lp, 1.0);
}
`;

const FRAG = /* glsl */`
${COMMON}
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vWall;
varying vec4 vInfo;

vec3 pick8(float s, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e, vec3 f, vec3 g, vec3 h) {
  float k = floor(s * 8.0);
  return k < 1.0 ? a : k < 2.0 ? b : k < 3.0 ? c : k < 4.0 ? d : k < 5.0 ? e : k < 6.0 ? f : k < 7.0 ? g : h;
}

void main() {
#ifdef DEPTH_ONLY
  gl_FragColor = vec4(1.0);
#else
  float seed = vInfo.x, cls = vInfo.y, roofT = vInfo.z, eave = vInfo.w;
  vec3 n = normalize(vN);
  float s2 = fract(seed * 17.31), s3 = fract(seed * 5.77);
  vec3 alb, emis = vec3(0.0);
  bool house = cls < 2.5 || cls > 10.5;
  if (vWall.w < 0.5) {
    // stucco and siding
    vec3 wallC = house
      ? pick8(seed, vec3(0.66, 0.63, 0.56), vec3(0.60, 0.54, 0.44), vec3(0.72, 0.71, 0.68), vec3(0.54, 0.52, 0.49),
              vec3(0.64, 0.57, 0.43), vec3(0.47, 0.53, 0.56), vec3(0.62, 0.47, 0.39), vec3(0.51, 0.55, 0.45))
      : pick8(seed, vec3(0.62, 0.60, 0.56), vec3(0.53, 0.52, 0.50), vec3(0.58, 0.53, 0.44), vec3(0.44, 0.43, 0.41),
              vec3(0.68, 0.67, 0.65), vec3(0.42, 0.29, 0.23), vec3(0.55, 0.51, 0.43), vec3(0.47, 0.49, 0.51));
    float u = vWall.x + vWall.z, v = vWall.y;
    float L = vWall.z * 2.0;
    float glass = 0.0;
    float aa = clamp(1.0 - fwidth(u) * 0.9, 0.0, 1.0);
    if (cls > 10.5) {
      glass = 0.0;                                   // garages, sheds
    } else if (house || cls < 2.5) {
      float bay = 3.3;
      float nb = max(1.0, floor(L / bay));
      float w = L / nb;
      float fu = fract(u / w), iu = floor(u / w);
      float fl = floor(v / 2.9), fv = v - fl * 2.9;
      float ok = step((fl + 1.0) * 2.9, eave + 0.5) * step(0.0, v);
      glass = step(0.28, fu) * step(fu, 0.72) * step(0.95, fv) * step(fv, 2.15) * ok * step(2.4, L);
      // white trim around each opening, and a front door on the first bay of the long wall
      float trim = step(0.24, fu) * step(fu, 0.76) * step(0.86, fv) * step(fv, 2.24) * ok * step(2.4, L) * (1.0 - glass);
      float door = step(abs(u - w * 0.5), 0.5) * step(0.05, v) * step(v, 2.1) * step(iu, 0.5) * step(fl, 0.5) * step(vWall.z, vWall.z) * step(0.5, s3);
      wallC = mix(wallC, vec3(0.74, 0.73, 0.70), trim * aa);
      wallC = mix(wallC, mix(vec3(0.20, 0.10, 0.07), vec3(0.10, 0.16, 0.22), s2), door * aa);
      glass *= 1.0 - door;
      float lit = step(hash12(vec2(iu + fl * 7.0, seed * 91.0)), uWinLit * 1.15);
      emis = vec3(1.0, 0.72, 0.42) * glass * lit * 0.8 * uNight;
    } else {
      // small commercial: storefront band along longer walls
      float fu = fract(u / 3.6);
      glass = step(0.45, v) * step(v, 2.7) * step(0.06, fu) * step(fu, 0.94) * step(9.0, L) * step(0.25, s3);
      float lit = step(hash12(vec2(floor(u / 3.6), seed * 53.0)), uWinLit * 0.9 + 0.1);
      emis = mix(vec3(1.0, 0.86, 0.66), vec3(0.8, 0.9, 1.0), s2) * glass * lit * 0.9 * uNight;
    }
    glass *= aa;
    vec3 glassC = mix(vec3(0.035, 0.045, 0.06), skyColor(reflect(normalize(vWorld - cameraPosition), n)) * 0.4, 0.38);
    alb = mix(wallC, glassC, glass);
    alb *= 0.9 + 0.1 * smoothstep(0.0, 0.5, v);            // grounded base
  } else {
    if (roofT > 0.5) {
      // shingles and clay tile
      alb = pick8(s2, vec3(0.20, 0.195, 0.19), vec3(0.25, 0.23, 0.21), vec3(0.16, 0.16, 0.17), vec3(0.30, 0.27, 0.23),
                  vec3(0.36, 0.18, 0.12), vec3(0.23, 0.21, 0.19), vec3(0.31, 0.30, 0.29), vec3(0.40, 0.21, 0.14));
      alb *= 0.9 + 0.2 * vnoise(vWall.xy * 2.5 + seed * 40.0);
    } else {
      alb = pick8(s2, vec3(0.44, 0.43, 0.42), vec3(0.55, 0.54, 0.53), vec3(0.28, 0.27, 0.27), vec3(0.39, 0.37, 0.33),
                  vec3(0.62, 0.62, 0.61), vec3(0.33, 0.32, 0.32), vec3(0.47, 0.45, 0.41), vec3(0.23, 0.23, 0.24));
      alb *= 0.88 + 0.24 * vnoise(vWall.xy * 0.6 + seed * 40.0);
    }
  }
  float ndl = max(dot(n, uLightDir), 0.0);
  float sh = shadowAt(vWorld + n * 0.15, ndl);
  vec3 col = alb * (uLightCol * ndl * sh + ambientLight(n)) + emis;
  // street light spill on the lower walls
  col += alb * vec3(1.0, 0.62, 0.3) * 0.03 * uNight * (1.0 - smoothstep(0.0, 6.0, vWall.y)) * (1.0 - vWall.w);
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
#endif
}
`;

function baseGeometry() {
  const pos = [], nrm = [], aw = [], idx = [];
  const quad = (v, n, part, axis) => {
    const b = pos.length / 3;
    for (const p of v) { pos.push(...p); nrm.push(...n); aw.push(part, axis); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const tri = (v, n, part) => {
    const b = pos.length / 3;
    for (const p of v) { pos.push(...p); nrm.push(...n); aw.push(part, 0); }
    idx.push(b, b + 1, b + 2);
  };
  // walls (outward faces, counter-clockwise from outside)
  quad([[-1, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1]], [0, 0, 1], 0, 0);
  quad([[1, 0, -1], [-1, 0, -1], [-1, 1, -1], [1, 1, -1]], [0, 0, -1], 0, 0);
  quad([[1, 0, 1], [1, 0, -1], [1, 1, -1], [1, 1, 1]], [1, 0, 0], 0, 1);
  quad([[-1, 0, -1], [-1, 0, 1], [-1, 1, 1], [-1, 1, -1]], [-1, 0, 0], 0, 1);
  // roof: two long slopes and two ends (y = 1 marks ridge vertices)
  quad([[-1, 0, 1], [1, 0, 1], [1, 1, 0], [-1, 1, 0]], [0, 1, 1], 1, 0);
  quad([[1, 0, -1], [-1, 0, -1], [-1, 1, 0], [1, 1, 0]], [0, 1, -1], 1, 0);
  tri([[1, 0, 1], [1, 0, -1], [1, 1, 0]], [1, 1, 0], 1);
  tri([[-1, 0, -1], [-1, 0, 1], [-1, 1, 0]], [-1, 1, 0], 1);
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), aw: new Float32Array(aw), idx: new Uint16Array(idx) };
}

export class HouseLayer {
  constructor(env) {
    this.base = baseGeometry();
    this.uniforms = { ...env.uniforms, uRange: { value: 4000 } };
    this.material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms });
    this.depthMaterial = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, defines: { DEPTH_ONLY: 1 } });
    this.basePos = new THREE.BufferAttribute(this.base.pos, 3);
    this.baseNrm = new THREE.BufferAttribute(this.base.nrm, 3);
    this.baseAw = new THREE.BufferAttribute(this.base.aw, 2);
    this.baseIdx = new THREE.BufferAttribute(this.base.idx, 1);
  }
  setRange(r) { this.uniforms.uRange.value = r; }

  // simple: decoded boxes; (ox, oz): tile corner; terrain: height lookup. Returns { mesh, shadow }.
  build(simple, ox, oz, terrain) {
    const n = simple.n;
    if (!n) return null;
    const iA = new Float32Array(n * 4), iB = new Float32Array(n * 4);
    let ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = simple.x[i], z = simple.z[i];
      const y = terrain.height(ox + x, oz + z);
      iA[4 * i] = x; iA[4 * i + 1] = y; iA[4 * i + 2] = z; iA[4 * i + 3] = simple.ang[i];
      iB[4 * i] = simple.hw[i]; iB[4 * i + 1] = simple.hl[i]; iB[4 * i + 2] = simple.h[i]; iB[4 * i + 3] = simple.roof[i] + 4 * simple.cls[i];
      if (y < ymin) ymin = y;
      if (y + simple.h[i] > ymax) ymax = y + simple.h[i];
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', this.basePos);
    geo.setAttribute('normal', this.baseNrm);
    geo.setAttribute('aW', this.baseAw);
    geo.setIndex(this.baseIdx);
    geo.setAttribute('iA', new THREE.InstancedBufferAttribute(iA, 4));
    geo.setAttribute('iB', new THREE.InstancedBufferAttribute(iB, 4));
    geo.instanceCount = n;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(1000, (ymin + ymax) / 2, 1000), Math.hypot(1450, (ymax - ymin) / 2 + 10));
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(ox, 0, oz);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    const shadow = new THREE.Mesh(geo, this.depthMaterial);
    shadow.position.copy(mesh.position);
    shadow.matrixAutoUpdate = false; shadow.updateMatrix();
    return { mesh, shadow, geo, ground: iA };
  }
}
