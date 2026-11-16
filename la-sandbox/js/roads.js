// Roads and rails as terrain-draped ribbons. Lane markings, sidewalks, traffic and rail ties are all
// drawn procedurally from (across, along) coordinates, so they stay crisp at any zoom.
import * as THREE from '../vendor/three.module.min.js';
import { COMMON } from './glsl.js';

const VERT = /* glsl */`
attribute vec4 aRoad;   // across (m, + = right of travel), along (m), half width, code
attribute float aJ;     // distance along the chain to the nearest junction
uniform float uRange;
varying vec3 vWorld;
varying vec4 vRoad;
varying float vJ;
void main() {
  vRoad = aRoad; vJ = aJ;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */`
${COMMON}
uniform float uTraffic;
uniform float uRange;
varying vec3 vWorld;
varying vec4 vRoad;
varying float vJ;

float lineAA(float x, float c, float hw, float px) { return 1.0 - smoothstep(hw - px, hw + px, abs(x - c)); }

void main() {
  float code = vRoad.w;
  float cls = mod(code, 16.0);
  float ow = mod(floor(code / 16.0), 2.0);
  float layer = mod(floor(code / 32.0), 2.0);
  float side = mod(floor(code / 64.0), 2.0);
  float x = vRoad.x, s = vRoad.y, hw = vRoad.z;
  float px = max(fwidth(x), 1e-4), ps = max(fwidth(s), 1e-4);
  float dist = length(vWorld - cameraPosition);
  vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 alb, emis = vec3(0.0);
  float alpha = 1.0 - smoothstep(uRange * 0.85, uRange, dist);
  if (alpha < 0.01 || inZone(vWorld.xz, 4.0)) discard;
  float fine = 1.0 - smoothstep(0.25, 0.9, px);          // 1 when markings are resolvable

  if (side > 0.5) {
    alb = vec3(0.46, 0.45, 0.43);
    n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  } else if (layer > 0.5) {
    // sidewalk: concrete flags and a darker curb
    float joint = step(fract(s / 1.6), 0.035) * fine;
    alb = vec3(0.50, 0.49, 0.46) * (1.0 - 0.14 * joint) * (0.93 + 0.1 * vnoise(vec2(x, s) * 0.7));
    alb = mix(alb, vec3(0.36, 0.36, 0.35), (1.0 - smoothstep(0.0, 0.35, abs(abs(x) - (hw - 2.25)))) * fine);
  } else if (cls > 9.5) {
    // railway: ballast, sleepers, two rails
    alb = vec3(0.33, 0.30, 0.27) * (0.8 + 0.4 * vnoise(vec2(x * 3.0, s * 3.0)));
    float tie = step(fract(s / 0.62), 0.38) * step(abs(x), 1.3) * (1.0 - smoothstep(0.08, 0.3, ps));
    alb = mix(alb, vec3(0.20, 0.17, 0.15), tie * 0.85);
    float rail = max(lineAA(x, 0.72, 0.05, px), lineAA(x, -0.72, 0.05, px)) * (1.0 - smoothstep(0.1, 0.5, px));
    alb = mix(alb, vec3(0.55, 0.56, 0.58), rail);
  } else {
    bool freeway = cls < 1.5;
    vec3 base = freeway ? vec3(0.40, 0.395, 0.38) : vec3(0.098, 0.100, 0.106);
    if (cls > 5.5 && cls < 6.5) base = vec3(0.125, 0.126, 0.13);
    // wear: darker wheel paths, patchy resurfacing
    float wear = vnoise(vec2(x * 1.7, s * 0.06)) * 0.5 + vnoise(vec2(x * 0.3, s * 0.011) + 9.0) * 0.5;
    base *= 0.84 + 0.3 * wear;
    alb = base;
    float W = hw * 2.0;
    float mark = 0.0; vec3 mc = vec3(0.82);
    float dash = step(fract(s / 12.0), 0.26);
    float jf = freeway ? 1.0 : smoothstep(7.0, 14.0, vJ);
    float laneW, nl;
    if (freeway) {
      float ls = cls < 0.5 ? 1.3 : 0.6, rs = cls < 0.5 ? 2.8 : 1.2;
      nl = max(1.0, floor((W - ls - rs) / 3.66 + 0.5));
      laneW = (W - ls - rs) / nl;
      float x0 = -hw + ls;
      float edgeL = lineAA(x, x0, 0.08, px), edgeR = lineAA(x, x0 + nl * laneW, 0.08, px);
      float t = (x - x0) / laneW;
      float lane = (1.0 - smoothstep(0.07 / laneW - px / laneW, 0.07 / laneW + px / laneW, abs(fract(t + 0.5) - 0.5))) * step(0.5, t) * step(t, nl - 0.5);
      mark = max(edgeR, lane * dash);
      alb = mix(alb, vec3(0.78, 0.62, 0.12), edgeL * fine);
    } else if (cls < 5.5 || cls > 6.5) {
      nl = max(1.0, floor(W / 3.4 + 0.5));
      if (ow < 0.5 && nl > 1.5) nl = floor(nl / 2.0 + 0.5) * 2.0;
      laneW = W / nl;
      float t = (x + hw) / laneW;
      float lane = (1.0 - smoothstep(0.06 / laneW - px / laneW, 0.06 / laneW + px / laneW, abs(fract(t + 0.5) - 0.5))) * step(0.5, t) * step(t, nl - 0.5);
      if (ow < 0.5) {
        // double yellow centre line
        float c = max(lineAA(x, 0.14, 0.05, px), lineAA(x, -0.14, 0.05, px));
        float centre = step(abs(x), laneW * 0.5);
        alb = mix(alb, vec3(0.80, 0.62, 0.10), c * fine * jf * step(1.5, nl));
        mark = lane * dash * (1.0 - centre);
      } else mark = lane * dash;
      if (cls > 6.5) mark = 0.0;
    } else {
      nl = 2.0; laneW = W / 2.0;
    }
    alb = mix(alb, mc, mark * fine * jf);

    // ---- traffic: deterministic cars streaming along each lane
    if (cls < 5.5 && uTraffic > 0.0) {
      float x0 = freeway ? (-hw + (cls < 0.5 ? 1.3 : 0.6)) : -hw;
      float t = (x - x0) / laneW;
      float li = floor(t);
      if (li >= 0.0 && li < nl) {
        float dir = ow > 0.5 ? 1.0 : (x > 0.0 ? 1.0 : -1.0);
        float lr = hash12(vec2(li, cls));
        float speed = (freeway ? 26.0 : (cls < 3.5 ? 15.0 : 11.0)) * (0.82 + 0.36 * lr);
        float spacing = freeway ? 34.0 : 46.0;
        float sc = (s * dir - uTime * speed) / spacing + lr * 17.0;
        float ci = floor(sc), cf = fract(sc);
        float r = hash12(vec2(ci, li * 7.0 + cls * 3.0));
        float dens = uTraffic * (freeway ? 0.85 : (cls < 3.5 ? 0.6 : 0.4));
        if (r < dens) {
          float off = 0.25 + 0.5 * fract(r * 57.0);
          float along = (cf - off) * spacing;                    // + = ahead of the car centre
          float lat = (fract(t) - 0.5) * laneW;
          float big = step(0.93, fract(r * 23.0));               // trucks
          float halfL = mix(2.25, 7.0, big), halfW = mix(0.92, 1.25, big);
          float body = (1.0 - smoothstep(halfL - ps, halfL + ps, abs(along))) * (1.0 - smoothstep(halfW - px, halfW + px, abs(lat)));
          float nearFade = smoothstep(90.0, 220.0, dist);        // real car meshes take over up close
          vec3 paint = mix(vec3(0.80), 0.5 + 0.5 * cos(6.2832 * (fract(r * 91.0) + vec3(0.0, 0.33, 0.67))), step(0.72, fract(r * 13.0)) * 0.7);
          paint = mix(paint, vec3(0.05), step(fract(r * 7.0), 0.22));
          paint = mix(paint, vec3(0.85, 0.85, 0.83), big);
          float cabin = (1.0 - smoothstep(1.0, 1.2, abs(along + 0.25))) * (1.0 - big);
          vec3 carC = mix(paint, vec3(0.06, 0.07, 0.09), cabin * 0.8);
          float vis = body * nearFade * (1.0 - smoothstep(1.2, 4.0, px));
          alb = mix(alb, carC, vis);
          // lights: white where traffic approaches the viewer, red where it recedes
          if (uNight > 0.001) {
            vec2 tng = normalize(dFdx(vWorld.xz) * dFdx(s) + dFdy(vWorld.xz) * dFdy(s) + 1e-6);
            float facing = dot(normalize(cameraPosition.xz - vWorld.xz), tng * dir);
            vec3 lc = facing > 0.0 ? vec3(1.0, 0.95, 0.82) : vec3(1.0, 0.07, 0.03);
            float tip = facing > 0.0 ? along - halfL : -along - halfL;      // distance beyond the lit end
            float spot = exp(-tip * tip * 0.9) * (1.0 - smoothstep(halfW, halfW + 0.6, abs(lat)));
            float pool = (1.0 - smoothstep(0.0, 14.0, along - halfL)) * step(halfL, along) * (1.0 - smoothstep(0.6, 1.6, abs(lat)));
            float farGlow = smoothstep(0.6, 3.0, px);
            float e = mix(spot * 2.2, facing > 0.0 ? 0.20 : 0.10, farGlow);
            emis += lc * e * uNight * nearFade + vec3(1.0, 0.9, 0.75) * pool * 0.10 * uNight * (1.0 - farGlow) * nearFade;
          }
        }
      }
    }
  }

  float ndl = max(dot(n, uLightDir), 0.0);
  float sh = shadowAt(vWorld, ndl);
  vec3 col = alb * (uLightCol * ndl * sh + ambientLight(n)) + emis;
  // street lighting pools along urban streets
  if (uNight > 0.001 && cls > 1.5 && cls < 9.5) {
    float pool = 0.5 + 0.5 * cos(s * 0.1496);
    col += alb * vec3(1.0, 0.64, 0.32) * (0.07 + 0.34 * pool * pool) * uNight;
  } else if (uNight > 0.001 && cls < 1.5) {
    col += alb * vec3(1.0, 0.7, 0.4) * 0.04 * uNight;
  }
  gl_FragColor = vec4(applyFog(col, vWorld), alpha);
}
`;

const SUB = 18;            // max ground segment length before a ribbon is re-draped
const LIFT_ROAD = 0.24, LIFT_WALK = 0.13, LIFT_RAIL = 0.2;

export class RoadLayer {
  constructor(env) {
    this.uniforms = { ...env.uniforms, uTraffic: { value: 0.6 }, uRange: { value: 1e9 } };
    this.materials = new Map();
  }
  // One material per draw range so each LOD ring fades at its own distance.
  material(range) {
    let m = this.materials.get(range);
    if (!m) {
      m = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...this.uniforms, uRange: { value: range } },
        extensions: { derivatives: true }, transparent: range < 1e8, depthWrite: true, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -40,
      });
      this.materials.set(range, m);
    }
    return m;
  }

  // sets: [{ data: decodeRoads() output, ox, oz: that tile's centre }]; filter(cls) selects chains; (cx, cz) is the mesh origin.
  build(sets, cx, cz, terrain, filter, range) {
    const P = [], R = [], J = [], I = [];
    let ymin = Infinity, ymax = -Infinity, any = false, xmin = Infinity, xmax = -Infinity, zmin = Infinity, zmax = -Infinity;
    const X = [], Z = [], S = [], F = [], D = [];
    for (const st of sets) {
    if (!st.data) continue;
    const { n, start, pts, fl, dl, cls, ow, w } = st.data;
    const dx = st.ox - cx, dz = st.oz - cz;
    for (let c = 0; c < n; c++) {
      if (!filter(cls[c])) continue;
      const a = start[c], b = start[c + 1];
      if (b - a < 2) continue;
      any = true;
      // ---- resample: split long draped segments so the ribbon follows the ground
      X.length = Z.length = S.length = F.length = D.length = 0;
      let s = 0;
      for (let i = a; i < b; i++) {
        const x = pts[2 * i] + dx, z = pts[2 * i + 1] + dz;
        X.push(x); Z.push(z); S.push(s); F.push(fl[i]); D.push(dl[i]);
        if (x < xmin) xmin = x; if (x > xmax) xmax = x; if (z < zmin) zmin = z; if (z > zmax) zmax = z;
        if (i + 1 < b) {
          const nx = pts[2 * i + 2] + dx, nz = pts[2 * i + 3] + dz;
          const len = Math.hypot(nx - x, nz - z);
          if (!(fl[i] & 2) && len > SUB) {
            const k = Math.ceil(len / SUB);
            for (let j = 1; j < k; j++) { const t = j / k; X.push(x + (nx - x) * t); Z.push(z + (nz - z) * t); S.push(s + len * t); F.push(0); D.push(0); }
          }
          s += len;
        }
      }
      const m = X.length;
      const klass = cls[c], hw = w[c] / 2, rail = klass >= 10;
      const hasWalk = klass >= 3 && klass <= 7;
      // ---- heights
      const yc = new Float32Array(m), deck = new Uint8Array(m);
      for (let i = 0; i < m; i++) {
        deck[i] = ((F[i] & 2) || (i > 0 && (F[i - 1] & 2))) ? 1 : 0;
        if (!(F[i] & 4)) yc[i] = terrain.height(cx + X[i], cz + Z[i]) + D[i];
      }
      for (let i = 0; i < m; i++) {
        if (!(F[i] & 4)) continue;
        let p = i - 1; while (p > 0 && (F[p] & 4)) p--;
        let q = i + 1; while (q < m - 1 && (F[q] & 4)) q++;
        const t = (S[i] - S[p]) / Math.max(1e-3, S[q] - S[p]);
        yc[i] = yc[p] + (yc[q] - yc[p]) * t;
      }
      // ---- distance to the nearest junction along the chain
      const jd = new Float32Array(m).fill(1e4);
      let last = -1e9;
      for (let i = 0; i < m; i++) { if (F[i] & 1) last = S[i]; jd[i] = Math.min(jd[i], S[i] - last); }
      last = 1e9;
      for (let i = m - 1; i >= 0; i--) { if (F[i] & 1) last = S[i]; jd[i] = Math.min(jd[i], last - S[i]); }
      // ---- emit ribbons
      const lift = rail ? LIFT_RAIL : LIFT_ROAD;
      const layers = hasWalk ? [[hw + 2.4, LIFT_WALK, 32], [hw, lift, 0]] : [[hw, lift, 0]];
      for (const [half, lf, lcode] of layers) {
        const base = P.length / 3;
        for (let i = 0; i < m; i++) {
          const i0 = Math.max(0, i - 1), i1 = Math.min(m - 1, i + 1);
          let tx = X[i1] - X[i0], tz = Z[i1] - Z[i0];
          const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          // mitre: widen at bends so the ribbon keeps its width
          let mit = 1;
          if (i > 0 && i < m - 1) {
            const ax = X[i] - X[i - 1], az = Z[i] - Z[i - 1], bx = X[i + 1] - X[i], bz = Z[i + 1] - Z[i];
            const al = Math.hypot(ax, az) || 1, bl = Math.hypot(bx, bz) || 1;
            const cosA = (ax * bx + az * bz) / (al * bl);
            mit = Math.min(1.5, 1 / Math.sqrt(Math.max(0.2, (1 + cosA) / 2)));
          }
          const rx = -tz * half * mit, rz = tx * half * mit;
          for (let sgn = -1; sgn <= 1; sgn += 2) {
            const px = X[i] + rx * sgn, pz = Z[i] + rz * sgn;
            const y = (deck[i] ? yc[i] : terrain.height(cx + px, cz + pz)) + lf;
            P.push(px, y, pz);
            R.push(half * sgn, S[i], hw, klass + 16 * ow[c] + lcode);
            J.push(jd[i]);
            if (y < ymin) ymin = y; if (y > ymax) ymax = y;
          }
          if (i > 0) { const o = base + 2 * i; I.push(o - 2, o - 1, o, o - 1, o + 1, o); }
        }
      }
      // ---- deck edges so bridges read as slabs rather than paper
      for (let i = 0; i < m - 1; i++) {
        if (!(F[i] & 2)) continue;
        if (yc[i] - terrain.height(cx + X[i], cz + Z[i]) < 1.2 && yc[i + 1] - terrain.height(cx + X[i + 1], cz + Z[i + 1]) < 1.2) continue;
        const half = hasWalk ? hw + 2.4 : hw;
        let tx = X[i + 1] - X[i], tz = Z[i + 1] - Z[i];
        const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        for (let sgn = -1; sgn <= 1; sgn += 2) {
          const rx = -tz * half * sgn, rz = tx * half * sgn;
          const base = P.length / 3;
          const y0 = yc[i] + (hasWalk ? LIFT_WALK : lift), y1 = yc[i + 1] + (hasWalk ? LIFT_WALK : lift);
          P.push(X[i] + rx, y0, Z[i] + rz, X[i + 1] + rx, y1, Z[i + 1] + rz, X[i + 1] + rx, y1 - 1.5, Z[i + 1] + rz, X[i] + rx, y0 - 1.5, Z[i] + rz);
          for (let k = 0; k < 4; k++) { R.push(0, S[i], hw, klass + 64); J.push(1e4); }
          if (sgn > 0) I.push(base, base + 1, base + 2, base, base + 2, base + 3); else I.push(base, base + 2, base + 1, base, base + 3, base + 2);
          // underside
          if (sgn > 0) {
            const b2 = P.length / 3;
            P.push(X[i] - rx, y0 - 1.5, Z[i] - rz, X[i + 1] - rx, y1 - 1.5, Z[i + 1] - rz, X[i + 1] + rx, y1 - 1.5, Z[i + 1] + rz, X[i] + rx, y0 - 1.5, Z[i] + rz);
            for (let k = 0; k < 4; k++) { R.push(0, S[i], hw, klass + 64); J.push(1e4); }
            I.push(b2, b2 + 1, b2 + 2, b2, b2 + 2, b2 + 3);
          }
        }
      }
    }
    }
    if (!any || !I.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('aRoad', new THREE.Float32BufferAttribute(R, 4));
    geo.setAttribute('aJ', new THREE.Float32BufferAttribute(J, 1));
    geo.setIndex(P.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3((xmin + xmax) / 2, (ymin + ymax) / 2, (zmin + zmax) / 2), Math.hypot((xmax - xmin) / 2, (ymax - ymin) / 2, (zmax - zmin) / 2) + 40);
    const mesh = new THREE.Mesh(geo, this.material(range));
    mesh.position.set(cx, 0, cz);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.renderOrder = 2;
    return { mesh, geo };
  }
}
