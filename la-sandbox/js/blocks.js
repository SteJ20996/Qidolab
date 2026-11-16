// Larger buildings from real footprints: instanced wall quads with a procedural facade,
// plus a merged roof mesh per tile. Building parts (podiums, setbacks, crowns) stack by base height.
import * as THREE from '../vendor/three.module.min.js';
import earcut from '../vendor/earcut.js';
import { COMMON } from './glsl.js';

const WALL_VERT = /* glsl */`
attribute vec4 iP;   // x0, z0, x1, z1 (tile-local)
attribute vec4 iH;   // y bottom, y top, u offset along the perimeter, ground reference
attribute vec4 iS;   // seed, class, building height, part base above ground
uniform float uRange;
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vUV;
varying vec4 vS;
void main() {
  vec2 a = iP.xy, b = iP.zw;
  vec2 xz = mix(a, b, position.x);
  float y0 = mix(iH.x, iH.y, position.y);
  vec3 wc = (modelMatrix * vec4(xz.x, iH.w, xz.y, 1.0)).xyz;
  float fade = 1.0 - smoothstep(uRange * 0.84, uRange, distance(wc, cameraPosition));
  float y = iH.w + (y0 - iH.w) * (y0 > iH.w ? fade : 1.0);
  vec2 d = b - a;
  float len = max(length(d), 1e-4);
  vN = normalize(mat3(modelMatrix) * vec3(d.y, 0.0, -d.x));
  vUV = vec2(iH.z + position.x * len, y0 - iH.w);
  vS = iS;
  vec3 lp = vec3(xz.x, y, xz.y);
  vWorld = (modelMatrix * vec4(lp, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(lp, 1.0);
}
`;

const WALL_FRAG = /* glsl */`
${COMMON}
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vUV;
varying vec4 vS;

vec3 pick6(float s, vec3 a, vec3 b, vec3 c, vec3 d, vec3 e, vec3 f) {
  float k = floor(s * 6.0);
  return k < 1.0 ? a : k < 2.0 ? b : k < 3.0 ? c : k < 4.0 ? d : k < 5.0 ? e : f;
}

void main() {
#ifdef DEPTH_ONLY
  gl_FragColor = vec4(1.0);
#else
  float seed = vS.x, cls = vS.y, H = vS.z;
  float s2 = fract(seed * 13.37), s3 = fract(seed * 7.13), s4 = fract(seed * 29.7);
  vec3 n = normalize(vN);
  vec3 V = normalize(cameraPosition - vWorld);
  float u = vUV.x, v = vUV.y;
  float px = fwidth(u) + fwidth(v);              // metres per pixel on the wall

  // ---- choose a facade family from use, height and a per-building seed
  float style;
  if (cls > 4.5 && cls < 5.5) style = 3.0;                       // industrial / warehouse
  else if (cls > 8.5 && cls < 9.5) style = 5.0;                  // parking structure
  else if (cls > 9.5 && cls < 10.5) style = 6.0;                 // arenas, grandstands
  else if (H > 42.0) style = seed < 0.58 ? 0.0 : (seed < 0.84 ? 2.0 : 1.0);
  else if (H > 13.5) style = (cls > 1.5 && cls < 2.5) || (cls > 7.5 && cls < 8.5) ? 1.0 : (seed < 0.36 ? 0.0 : (seed < 0.68 ? 2.0 : 1.0));
  else style = (cls > 2.5 && cls < 3.5) ? 4.0 : ((cls > 0.5 && cls < 2.5) || (cls > 5.5 && cls < 7.5) ? 1.0 : (seed < 0.45 ? 4.0 : 3.0));

  vec3 wallC = pick6(s2, vec3(0.58, 0.56, 0.52), vec3(0.48, 0.47, 0.45), vec3(0.66, 0.64, 0.60), vec3(0.54, 0.49, 0.40), vec3(0.40, 0.39, 0.38), vec3(0.44, 0.28, 0.22));
  vec3 glassTint = pick6(s3, vec3(0.10, 0.17, 0.24), vec3(0.09, 0.16, 0.15), vec3(0.17, 0.13, 0.09), vec3(0.045, 0.055, 0.065), vec3(0.20, 0.27, 0.33), vec3(0.12, 0.20, 0.27));
  float glass = 0.0;        // share of the pixel that is glazing
  float frame = 0.0;        // mullions / dark trim
  vec2 cell = vec2(0.0);    // window id for night lighting
  float litBias = 0.0;
  float flh = 3.3;
  vec3 signC = vec3(0.0);

  if (style < 0.5) {
    // curtain wall
    flh = 3.9;
    float bay = 1.5;
    float fl = floor(v / flh), fv = fract(v / flh), fu = fract(u / bay);
    float spandrel = step(fv, 0.2);
    float mull = max(step(fu, 0.055), step(0.945, fu)) * (1.0 - smoothstep(0.25, 1.2, px));
    glass = 1.0 - spandrel * 0.55;
    frame = mull * 0.7;
    wallC = glassTint * 1.4 + 0.04;
    cell = vec2(floor(u / 3.0), fl);
    litBias = (hash12(vec2(fl, seed * 77.0)) - 0.5) * 0.5;     // whole floors tend to be on or off
    if (v < 5.2) { glass = 0.85; frame = max(frame, step(fract(u / 6.0), 0.08)); cell = vec2(floor(u / 6.0), -1.0); litBias = 0.35; }
  } else if (style < 1.5) {
    // punched windows in a solid wall
    flh = H > 40.0 ? 3.4 : 3.1;
    float bay = 3.1 + s4 * 0.9;
    float fl = floor(v / flh), fv = fract(v / flh), fu = fract(u / bay);
    float w = smoothstep(0.22, 0.26, fu) * smoothstep(0.78, 0.74, fu) * smoothstep(0.26, 0.31, fv) * smoothstep(0.80, 0.75, fv);
    glass = w * step(0.3, v);
    cell = vec2(floor(u / bay), fl);
    // balcony line on residential blocks
    if (cls > 1.5 && cls < 2.5 && s4 > 0.5) frame = step(0.2, fv) * step(fv, 0.26) * step(0.15, fu) * step(fu, 0.85) * 0.5;
  } else if (style < 2.5) {
    // ribbon windows
    flh = 3.7;
    float fl = floor(v / flh), fv = fract(v / flh), fu = fract(u / 1.6);
    glass = smoothstep(0.30, 0.33, fv) * smoothstep(0.80, 0.77, fv);
    frame = glass * max(step(fu, 0.05), step(0.95, fu)) * 0.6 * (1.0 - smoothstep(0.3, 1.2, px));
    wallC = mix(wallC, vec3(0.30, 0.30, 0.31), step(0.7, s4));
    cell = vec2(floor(u / 3.2), fl);
    litBias = (hash12(vec2(fl, seed * 77.0)) - 0.5) * 0.4;
    if (v < 4.6) { glass = step(0.5, v) * 0.9; cell = vec2(floor(u / 5.0), -1.0); litBias = 0.3; }
  } else if (style < 3.5) {
    // tilt-up concrete and metal sheds
    wallC = pick6(s2, vec3(0.62, 0.61, 0.58), vec3(0.54, 0.54, 0.53), vec3(0.58, 0.54, 0.47), vec3(0.70, 0.70, 0.69), vec3(0.46, 0.48, 0.50), vec3(0.52, 0.49, 0.43));
    float joint = step(fract(u / 7.5), 0.012) * (1.0 - smoothstep(0.2, 0.8, px));
    float band = step(H - 0.9, v) * 0.5 + step(v, 0.8) * 0.35;
    float dock = step(v, 4.2) * step(0.6, v) * step(0.42, fract(u / 13.0)) * step(fract(u / 13.0), 0.72) * step(0.55, hash12(vec2(floor(u / 13.0), seed * 31.0)));
    frame = max(joint * 0.5, max(band * 0.35, dock * 0.75));
    cell = vec2(floor(u / 13.0), 0.0);
    glass = 0.0;
  } else if (style < 4.5) {
    // shopfronts with a sign band
    float fu = fract(u / 2.6);
    glass = step(0.45, v) * step(v, 3.0) * smoothstep(0.03, 0.06, fu) * smoothstep(0.97, 0.94, fu);
    cell = vec2(floor(u / 5.2), 0.0);
    litBias = 0.3;
    float sg = step(3.35, v) * step(v, 4.5) * step(4.9, H);
    float sid = floor(u / 9.0);
    float on = step(0.66, hash12(vec2(sid, seed * 19.0))) * step(0.22, fract(u / 9.0)) * step(fract(u / 9.0), 0.78);
    vec3 sc = 0.5 + 0.5 * cos(6.2832 * (hash12(vec2(sid, seed * 3.0)) + vec3(0.0, 0.33, 0.67)));
    signC = mix(vec3(0.55), sc * 0.7, 0.45) * sg * on;
  } else if (style < 5.5) {
    // parking decks: open slots between spandrels
    flh = 3.2;
    float fv = fract(v / flh);
    float slot = smoothstep(0.42, 0.46, fv) * smoothstep(0.94, 0.90, fv) * step(fract(u / 8.5), 0.94);
    frame = slot * 0.82;
    wallC = vec3(0.52, 0.51, 0.49);
    cell = vec2(floor(u / 8.5), floor(v / flh));
    glass = 0.0;
    signC = vec3(0.75, 0.85, 1.0) * slot * 0.10;      // deck lighting
  } else {
    wallC = pick6(s2, vec3(0.60, 0.60, 0.59), vec3(0.52, 0.53, 0.54), vec3(0.64, 0.62, 0.58), vec3(0.47, 0.49, 0.53), vec3(0.56, 0.56, 0.56), vec3(0.68, 0.68, 0.68));
    frame = step(fract(v / 6.0), 0.06) * 0.25;
  }

  // distance LOD: collapse the pattern to its average once windows are sub-pixel
  float lod = smoothstep(0.6, 2.4, px);
  float gAvg = style < 0.5 ? 0.85 : (style < 1.5 ? 0.25 : (style < 2.5 ? 0.45 : (style < 4.5 && style > 3.5 ? 0.3 : 0.0)));
  glass = mix(glass, gAvg, lod);
  frame *= 1.0 - lod;

  // ---- shading
  float ndl = max(dot(n, uLightDir), 0.0);
  float sh = shadowAt(vWorld + n * 0.25, ndl);
  vec3 light = uLightCol * ndl * sh + ambientLight(n);
  vec3 R = reflect(-V, n);
  R.y = max(R.y, -0.08);
  float fres = 0.06 + 0.94 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  vec3 refl = skyColor(normalize(R));
  vec3 gl = glassTint * light * 0.5 + refl * (0.16 + 0.62 * fres);
  // sun glint on glass
  vec3 Hh = normalize(V + uLightDir);
  gl += uLightCol * pow(max(dot(n, Hh), 0.0), 180.0) * 1.6 * sh * step(0.0, uLightDir.y);
  vec3 wall = wallC * (0.93 + 0.07 * vnoise(vec2(u * 0.35, v * 0.35) + seed * 50.0)) * light;
  vec3 col = mix(wall, gl, glass);
  col = mix(col, col * 0.25, frame);

  // ---- night: lit windows, shop signs
  if (uNight > 0.001) {
    float r = hash12(cell + seed * 113.0);
    float p = clamp(uWinLit * (style < 2.5 && cls > 2.5 ? 0.85 : 1.0) + litBias * uWinLit * 1.6, 0.0, 1.0);
    float lit = step(r, p);
    float tone = hash12(cell.yx + seed * 7.0);
    vec3 lc = mix(vec3(1.0, 0.74, 0.44), vec3(0.86, 0.93, 1.0), step(0.55, tone) * (cls > 2.5 ? 1.0 : 0.25));
    // once windows are sub-pixel, settle to a dim, gently uneven glow rather than a hard pattern
    float uneven = 0.35 + 0.9 * vnoise(vec2(u / 11.0, v / (flh * 2.5)) + seed * 37.0);
    float amt = mix(lit, p * 0.55 * uneven, lod);
    col += lc * glass * amt * (0.72 - 0.22 * lod) * uNight;
    col += signC * (0.5 + 1.1 * uNight) * (1.0 - lod * 0.6);
    // lamps wash the street-level walls
    col += wallC * vec3(1.0, 0.62, 0.3) * 0.035 * uNight * (1.0 - smoothstep(0.0, 8.0, v)) * (1.0 - glass);
  } else {
    col += signC * light * 0.55;
  }
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
#endif
}
`;

const ROOF_VERT = /* glsl */`
attribute vec4 aInfo;   // ground reference, seed, class, kind
uniform float uRange;
varying vec3 vWorld;
varying vec4 vInfo;
varying vec2 vLocal;
void main() {
  vec3 wc = (modelMatrix * vec4(position.x, aInfo.x, position.z, 1.0)).xyz;
  float fade = 1.0 - smoothstep(uRange * 0.84, uRange, distance(wc, cameraPosition));
  vec3 lp = vec3(position.x, aInfo.x + (position.y - aInfo.x) * fade, position.z);
  vWorld = (modelMatrix * vec4(lp, 1.0)).xyz;
  vInfo = aInfo;
  vLocal = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(lp, 1.0);
}
`;

const ROOF_FRAG = /* glsl */`
${COMMON}
varying vec3 vWorld;
varying vec4 vInfo;
varying vec2 vLocal;
void main() {
#ifdef DEPTH_ONLY
  gl_FragColor = vec4(1.0);
#else
  float seed = vInfo.y, cls = vInfo.z;
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (n.y < 0.0) n = -n;
  float s2 = fract(seed * 13.37);
  // membrane, gravel and cap-sheet roofs; warehouses skew pale
  vec3 alb = mix(vec3(0.20, 0.20, 0.21), vec3(0.58, 0.58, 0.57), smoothstep(0.15, 0.85, s2));
  if (cls > 4.5 && cls < 5.5) alb = mix(alb, vec3(0.66, 0.66, 0.64), 0.5);
  alb = mix(alb, vec3(0.36, 0.33, 0.28), step(0.86, fract(seed * 3.3)));
  if (vInfo.w > 1.5) alb = mix(vec3(0.42, 0.52, 0.50), vec3(0.62, 0.36, 0.26), step(0.5, s2));     // domes, pitched crowns
  // plant, skylights and stains
  float dist = length(vWorld - cameraPosition);
  float k = 1.0 - smoothstep(600.0, 5000.0, dist);
  vec2 q = vLocal * 0.16 + seed * 30.0;
  vec2 ip = floor(q), fp = fract(q);
  float unit = step(0.80, hash12(ip)) * step(0.2, fp.x) * step(fp.x, 0.7) * step(0.25, fp.y) * step(fp.y, 0.75) * step(n.y, 1.5) * step(0.9, n.y);
  alb = mix(alb, vec3(0.20, 0.21, 0.22), unit * 0.7 * k);
  alb *= 0.86 + 0.28 * vnoise(vLocal * 0.09 + seed * 9.0);
  float ndl = max(dot(n, uLightDir), 0.0);
  float sh = shadowAt(vWorld + n * 0.3, ndl);
  vec3 col = alb * (uLightCol * ndl * sh + ambientLight(n));
  // a little upward spill from the streets at night
  col += alb * vec3(1.0, 0.7, 0.45) * 0.012 * uNight;
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
#endif
}
`;

// Footprints replaced by hand-built models (see landmarks3d.js).
export const HIDDEN = new Set(['Theme Building', 'Griffith Observatory']);

function ringArea(v, s, e) {
  let a = 0;
  for (let i = s, j = e - 1; i < e; j = i++) a += v[2 * j] * v[2 * i + 1] - v[2 * i] * v[2 * j + 1];
  return a / 2;
}

export class BlockLayer {
  constructor(env) {
    this.uniforms = { ...env.uniforms, uRange: { value: 12000 } };
    const ext = { derivatives: true };
    this.wallMat = new THREE.ShaderMaterial({ vertexShader: WALL_VERT, fragmentShader: WALL_FRAG, uniforms: this.uniforms, extensions: ext });
    this.wallDepth = new THREE.ShaderMaterial({ vertexShader: WALL_VERT, fragmentShader: WALL_FRAG, uniforms: this.uniforms, defines: { DEPTH_ONLY: 1 }, side: THREE.DoubleSide });
    this.roofMat = new THREE.ShaderMaterial({ vertexShader: ROOF_VERT, fragmentShader: ROOF_FRAG, uniforms: this.uniforms, extensions: ext });
    this.roofDepth = new THREE.ShaderMaterial({ vertexShader: ROOF_VERT, fragmentShader: ROOF_FRAG, uniforms: this.uniforms, defines: { DEPTH_ONLY: 1 }, side: THREE.DoubleSide });
    this.quadPos = new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3);
    this.quadIdx = new THREE.BufferAttribute(new Uint16Array([0, 2, 1, 0, 3, 2]), 1);
  }
  // Variant with its own range uniform (the always-on skyline never fades).
  static always(env) { const l = new BlockLayer(env); l.uniforms.uRange.value = 1e9; return l; }
  setRange(r) { this.uniforms.uRange.value = r; }

  // sets: [{ data: decodePolys() output, ox, oz: that tile's centre }]; (cx, cz): mesh origin in world metres.
  build(sets, cx, cz, terrain) {
    let nv = 0, nb = 0;
    for (const st of sets) if (st.data) { nv += st.data.verts.length / 2; nb += st.data.n; }
    if (!nb) return null;
    const iP = new Float32Array(nv * 4), iH = new Float32Array(nv * 4), iS = new Float32Array(nv * 4);
    const rp = [], ri = [], rinfo = [];
    let w = 0, ymin = Infinity, ymax = -Infinity, xmin = Infinity, xmax = -Infinity, zmin = Infinity, zmax = -Infinity;
    for (const st of sets) {
      if (!st.data || !st.data.n) continue;
      const { n, ringStart, vertStart, verts, h, base, cls, roof, roofH, group } = st.data;
      const dx = st.ox - cx, dz = st.oz - cz;
      const ground = st.data.ground || (st.data.ground = new Float32Array(n));
      // parts of one building share a ground reference so podiums and towers line up
      let gStart = 0;
      while (gStart < n) {
        let gEnd = gStart + 1;
        while (gEnd < n && group[gEnd]) gEnd++;
        const gname = st.data.names && st.data.names.get(gStart);
        if ((gname && HIDDEN.has(gname)) || (st.data.skip && st.data.skip[gStart])) { gStart = gEnd; continue; }
        let sum = 0, cnt = 0, lo = Infinity, hmax = 0;
        for (let b = gStart; b < gEnd; b++) {
          const r0 = ringStart[b];
          for (let i = vertStart[r0]; i < vertStart[r0 + 1]; i++) {
            const y = terrain.height(st.ox + verts[2 * i], st.oz + verts[2 * i + 1]);
            sum += y; cnt++; if (y < lo) lo = y;
          }
          if (h[b] > hmax) hmax = h[b];
        }
        const yG = cnt ? sum / cnt : 0;
        const v0 = vertStart[ringStart[gStart]];
        const seed = ((Math.sin((st.ox + verts[2 * v0]) * 12.9898 + (st.oz + verts[2 * v0 + 1]) * 78.233) * 43758.5453) % 1 + 1) % 1;
        for (let b = gStart; b < gEnd; b++) {
          ground[b] = yG;
          const yBot = base[b] > 0.2 ? yG + base[b] : lo - 2.5;
          const yTop = yG + h[b];
          if (yBot < ymin) ymin = yBot;
          const flat = [], holes = [];
          let u = 0;
          for (let r = ringStart[b]; r < ringStart[b + 1]; r++) {
            const s = vertStart[r], e = vertStart[r + 1];
            const outer = r === ringStart[b];
            const area = ringArea(verts, s, e);
            // outer rings run with positive area, holes negative, so the wall normal (dz, -dx) points outdoors
            const rev = outer ? area < 0 : area > 0;
            if (!outer) holes.push(flat.length / 2);
            const m = e - s;
            for (let k = 0; k < m; k++) {
              const i0 = rev ? e - 1 - k : s + k, i1 = rev ? e - 1 - ((k + 1) % m) : s + ((k + 1) % m);
              const x0 = verts[2 * i0] + dx, z0 = verts[2 * i0 + 1] + dz, x1 = verts[2 * i1] + dx, z1 = verts[2 * i1 + 1] + dz;
              iP[4 * w] = x0; iP[4 * w + 1] = z0; iP[4 * w + 2] = x1; iP[4 * w + 3] = z1;
              iH[4 * w] = yBot; iH[4 * w + 1] = yTop; iH[4 * w + 2] = u; iH[4 * w + 3] = yG;
              iS[4 * w] = seed; iS[4 * w + 1] = cls[b]; iS[4 * w + 2] = hmax; iS[4 * w + 3] = base[b];
              u += Math.hypot(x1 - x0, z1 - z0);
              w++;
              flat.push(x0, z0);
              if (x0 < xmin) xmin = x0; if (x0 > xmax) xmax = x0; if (z0 < zmin) zmin = z0; if (z0 > zmax) zmax = z0;
            }
          }
          // roof
          const rk = roof[b];
          let rh = roofH[b];
          const vb = rp.length / 3;
          const nOuter = holes.length ? holes[0] : flat.length / 2;
          if (rk > 0 && holes.length === 0 && nOuter >= 3) {
            // pyramid (one level) or dome (several levels shrinking towards the centroid)
            let mx = 0, mz = 0;
            for (let i = 0; i < nOuter; i++) { mx += flat[2 * i]; mz += flat[2 * i + 1]; }
            mx /= nOuter; mz /= nOuter;
            let rad = 0;
            for (let i = 0; i < nOuter; i++) rad = Math.max(rad, Math.hypot(flat[2 * i] - mx, flat[2 * i + 1] - mz));
            if (!(rh > 0)) rh = rk === 2 ? rad * 0.8 : Math.min(rad * 0.7, 12);
            const levels = rk === 2 ? 5 : 1;
            for (let l = 0; l <= levels; l++) {
              const t = l / levels;
              const sc = rk === 2 ? Math.cos(t * Math.PI / 2) : 1 - t;
              const y = yTop + rh * (rk === 2 ? Math.sin(t * Math.PI / 2) : t);
              for (let i = 0; i < nOuter; i++) { rp.push(mx + (flat[2 * i] - mx) * sc, y, mz + (flat[2 * i + 1] - mz) * sc); rinfo.push(yG, seed, cls[b], 2); }
              if (y > ymax) ymax = y;
            }
            for (let l = 0; l < levels; l++) for (let i = 0; i < nOuter; i++) {
              const a = vb + l * nOuter + i, bq = vb + l * nOuter + (i + 1) % nOuter, c = a + nOuter, d = bq + nOuter;
              ri.push(a, c, bq, bq, c, d);
            }
          } else {
            const tris = earcut(flat, holes.length ? holes : null);
            for (let i = 0; i < flat.length; i += 2) { rp.push(flat[i], yTop, flat[i + 1]); rinfo.push(yG, seed, cls[b], 1); }
            for (let i = 0; i < tris.length; i += 3) {
              const a = tris[i], bq = tris[i + 1], c = tris[i + 2];
              const ny = (flat[2 * bq + 1] - flat[2 * a + 1]) * (flat[2 * c] - flat[2 * a]) - (flat[2 * bq] - flat[2 * a]) * (flat[2 * c + 1] - flat[2 * a + 1]);
              if (ny >= 0) ri.push(vb + a, vb + bq, vb + c); else ri.push(vb + a, vb + c, vb + bq);
            }
            if (yTop > ymax) ymax = yTop;
          }
        }
        gStart = gEnd;
      }
    }
    const sphere = new THREE.Sphere(new THREE.Vector3((xmin + xmax) / 2, (ymin + ymax) / 2, (zmin + zmax) / 2), Math.hypot((xmax - xmin) / 2, (ymax - ymin) / 2, (zmax - zmin) / 2) + 20);
    const wg = new THREE.InstancedBufferGeometry();
    wg.setAttribute('position', this.quadPos);
    wg.setIndex(this.quadIdx);
    wg.setAttribute('iP', new THREE.InstancedBufferAttribute(iP.subarray(0, w * 4), 4));
    wg.setAttribute('iH', new THREE.InstancedBufferAttribute(iH.subarray(0, w * 4), 4));
    wg.setAttribute('iS', new THREE.InstancedBufferAttribute(iS.subarray(0, w * 4), 4));
    wg.instanceCount = w;
    wg.boundingSphere = sphere;
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    rg.setAttribute('aInfo', new THREE.Float32BufferAttribute(rinfo, 4));
    rg.setIndex(rp.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(ri, 1) : new THREE.Uint16BufferAttribute(ri, 1));
    rg.boundingSphere = sphere;
    const mk = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.position.set(cx, 0, cz); m.matrixAutoUpdate = false; m.updateMatrix(); return m; };
    return {
      walls: mk(wg, this.wallMat), roofs: mk(rg, this.roofMat),
      shadowWalls: mk(wg, this.wallDepth), shadowRoofs: mk(rg, this.roofDepth),
      wallGeo: wg, roofGeo: rg,
    };
  }
}
