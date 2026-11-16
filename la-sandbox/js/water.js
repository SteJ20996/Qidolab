// Ocean (a camera-centred disc so wave coordinates stay precise) and inland lakes.
import * as THREE from '../vendor/three.module.min.js';
import earcut from '../vendor/earcut.js';
import { GEO } from './config.js';
import { COMMON } from './glsl.js';

const VERT = /* glsl */`
uniform vec2 uCenter;
varying vec3 vLocal;
varying vec3 vWorld;
void main() {
  vLocal = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */`
${COMMON}
varying vec3 vLocal;
varying vec3 vWorld;
uniform vec2 uWaveOrigin;     // world xz of the mesh origin, wrapped to keep wave phases precise
uniform sampler2D uCoastIn;
uniform sampler2D uCoastOut;
uniform vec4 uRectIn;
uniform vec4 uRectOut;
uniform float uCalm;

vec2 waveGrad(vec2 p, float t, float detail) {
  vec2 g = vec2(0.0);
  // a few travelling swells
  vec2 d1 = normalize(vec2(0.8, 0.6)), d2 = normalize(vec2(-0.35, 0.94)), d3 = normalize(vec2(0.97, -0.24));
  g += d1 * cos(dot(p, d1) * 0.052 + t * 0.62) * 0.55;
  g += d2 * cos(dot(p, d2) * 0.117 + t * 0.93) * 0.40;
  g += d3 * cos(dot(p, d3) * 0.290 + t * 1.45) * 0.30;
  // chop from noise derivatives
  float e = 0.35;
  vec2 q = p * 0.55 + vec2(t * 0.35, t * 0.21);
  float n0 = vnoise(q), nx = vnoise(q + vec2(e, 0.0)), nz = vnoise(q + vec2(0.0, e));
  g += vec2(nx - n0, nz - n0) / e * 0.9 * detail;
  vec2 q2 = p * 0.13 - vec2(t * 0.11, t * 0.17);
  float m0 = vnoise(q2), mx = vnoise(q2 + vec2(e, 0.0)), mz = vnoise(q2 + vec2(0.0, e));
  g += vec2(mx - m0, mz - m0) / e * 1.4;
  return g;
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 wp = vLocal.xz + uWaveOrigin;

  float coast = 60.0;
#ifndef LAKE
  vec2 ui = (vWorld.xz - uRectIn.xy) * uRectIn.zw;
  if (ui.x > 0.0 && ui.x < 1.0 && ui.y > 0.0 && ui.y < 1.0) coast = (texture2D(uCoastIn, ui).b * 255.0 - 128.0) * 8.0;
  else {
    vec2 uo = (vWorld.xz - uRectOut.xy) * uRectOut.zw;
    coast = (texture2D(uCoastOut, clamp(uo, 0.0, 1.0)).b * 255.0 - 128.0) * 100.0;
  }
#endif

  float detail = 1.0 / (1.0 + dist * 0.0025);
  float amp = (0.085 * uCalm) * (0.35 + 0.65 / (1.0 + dist * 0.00012));
  vec2 g = waveGrad(wp, uTime, detail);
  vec3 n = normalize(vec3(-g.x * amp, 1.0, -g.y * amp));

  float ndv = max(dot(n, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, n);
  R.y = abs(R.y) + 0.02;
  vec3 refl = skyColor(normalize(R));

  // body colour: turquoise over the shelf, deep navy offshore
  float shallow = 1.0 - smoothstep(0.0, 420.0, coast);
  vec3 body = mix(vec3(0.010, 0.050, 0.090), vec3(0.045, 0.200, 0.215), shallow * shallow);
  vec3 lightIn = uLightCol * (0.30 * max(uLightDir.y, 0.0)) + uAmbTop * 0.85;
  vec3 col = mix(body * lightIn, refl, fres);

  // sun / moon glitter
  vec3 H = normalize(V + uLightDir);
  float ndh = max(dot(n, H), 0.0);
  float spec = pow(ndh, 260.0) * 9.0 + pow(ndh, 40.0) * 0.20;
  col += uLightCol * spec * step(0.0, uLightDir.y);

#ifndef LAKE
  // surf line
  float f = vnoise(wp * 0.22 + vec2(uTime * 0.25, 0.0)) * 0.6 + vnoise(wp * 0.9 - vec2(0.0, uTime * 0.4)) * 0.4;
  float surf = (1.0 - smoothstep(2.0, 34.0, coast + (f - 0.5) * 26.0 + 6.0 * sin(uTime * 0.5 + wp.x * 0.01))) * smoothstep(-14.0, 2.0, coast);
  vec3 foam = vec3(0.86, 0.90, 0.92) * (uLightCol * 0.28 * max(uLightDir.y, 0.05) + uAmbTop * 1.1);
  col = mix(col, foam, clamp(surf * (0.35 + 0.65 * f), 0.0, 1.0) * 0.85);
  // city glow on the water close to shore
  col += vec3(1.0, 0.62, 0.3) * 0.012 * uNight * (1.0 - smoothstep(0.0, 900.0, coast));
#endif

  col = applyFog(col, vWorld);
  float alpha = 1.0;
#ifndef LAKE
  alpha = smoothstep(-10.0, 9.0, coast) * 0.985 + 0.015;
#endif
  gl_FragColor = vec4(col, alpha);
}
`;

export class Water {
  constructor(env, terrain) {
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.group.name = 'water';
    // polar disc: dense near the camera, sparse to the horizon
    const rings = 56, segs = 96, pos = [], idx = [];
    pos.push(0, 0, 0);
    for (let r = 1; r <= rings; r++) {
      const rad = 30 * Math.pow(1.21, r - 1) + (r === rings ? 200000 : 0);
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        pos.push(Math.cos(a) * rad, 0, Math.sin(a) * rad);
      }
    }
    for (let s = 0; s < segs; s++) idx.push(0, 1 + ((s + 1) % segs), 1 + s);
    for (let r = 1; r < rings; r++) {
      const a0 = 1 + (r - 1) * segs, b0 = 1 + r * segs;
      for (let s = 0; s < segs; s++) {
        const s1 = (s + 1) % segs;
        idx.push(a0 + s, a0 + s1, b0 + s1, a0 + s, b0 + s1, b0 + s);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const inner = terrain.meta.inner, o = terrain.meta.outer;
    this.uniforms = {
      ...env.uniforms,
      uWaveOrigin: { value: new THREE.Vector2() },
      uCoastIn: { value: terrain.textures.texN }, uCoastOut: { value: terrain.textures.texOuterN },
      uRectIn: { value: new THREE.Vector4(inner.xmin, inner.zmin, 1 / (inner.xmax - inner.xmin), 1 / (inner.zmax - inner.zmin)) },
      uRectOut: { value: new THREE.Vector4(o.x0, o.z0, 1 / o.w, 1 / o.d) },
      uCalm: { value: 1 },
    };
    this.material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: true });
    this.ocean = new THREE.Mesh(geo, this.material);
    this.ocean.frustumCulled = false;
    this.ocean.renderOrder = 5;
    this.ocean.name = 'ocean';
    this.group.add(this.ocean);
    this.lakeMaterial = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, defines: { LAKE: 1 },
      uniforms: { ...this.uniforms, uWaveOrigin: { value: new THREE.Vector2() }, uCalm: { value: 0.45 } },
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
  }

  // Lakes and reservoirs from the world bundle: one mesh per 16 km block, draped on the terrain.
  addLakes(world) {
    const n = world.arrays.water_n, p = world.arrays.water_p, holes = world.arrays.water_h;
    const buckets = new Map();
    let ring = 0, off = 0;
    for (let poly = 0; poly < holes.length; poly++) {
      const flat = [], holeIdx = [];
      let cx = 0, cz = 0, cnt = 0;
      for (let k = 0; k <= holes[poly]; k++) {
        const len = n[ring++];
        if (k > 0) holeIdx.push(flat.length / 2);
        for (let i = 0; i < len; i++) { const x = p[2 * (off + i)] * 0.1, z = p[2 * (off + i) + 1] * 0.1; flat.push(x, z); if (k === 0) { cx += x; cz += z; cnt++; } }
        off += len;
      }
      cx /= cnt; cz /= cnt;
      const tris = earcut(flat, holeIdx.length ? holeIdx : null);
      // the surface sits at the lowest shore point so sloping banks never poke through
      let y = Infinity;
      for (let i = 0; i < flat.length; i += 2) y = Math.min(y, this.terrain.height(flat[i], flat[i + 1]));
      y += 0.35;
      const key = Math.floor(cx / 16000) + ',' + Math.floor(cz / 16000);
      let b = buckets.get(key);
      if (!b) { b = { pos: [], idx: [], ox: Math.floor(cx / 16000) * 16000, oz: Math.floor(cz / 16000) * 16000 }; buckets.set(key, b); }
      const base = b.pos.length / 3;
      for (let i = 0; i < flat.length; i += 2) b.pos.push(flat[i] - b.ox, y, flat[i + 1] - b.oz);
      for (let i = 0; i < tris.length; i += 3) b.idx.push(base + tris[i], base + tris[i + 2], base + tris[i + 1]);
    }
    for (const b of buckets.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setIndex(b.idx);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, this.lakeMaterial);
      mesh.position.set(b.ox, 0, b.oz);
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      mesh.renderOrder = 4;
      this.group.add(mesh);
    }
  }

  update(camera) {
    // the disc follows the camera in whole steps so its vertices never swim against the waves
    const sx = Math.round(camera.position.x / 64) * 64, sz = Math.round(camera.position.z / 64) * 64;
    this.ocean.position.set(sx, 0, sz);
    this.ocean.updateMatrixWorld();
    this.uniforms.uWaveOrigin.value.set(sx, sz);
  }
}

void GEO;
