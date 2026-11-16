// Terrain: adaptive triangle meshes (inner sections + low-detail outer ring), imagery streaming,
// and exact height queries against the rendered surface.
import * as THREE from '../vendor/three.module.min.js';
import { GEO } from './config.js';
import { loadBundle, loadBitmap } from './data.js';
import { COMMON } from './glsl.js';

const VERT = /* glsl */`
varying vec3 vWorld;
#ifdef PATCH
varying vec3 vNrm;
#endif
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
#ifdef PATCH
  vNrm = normal;
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */`
${COMMON}
varying vec3 vWorld;
uniform sampler2D uColorL0;
uniform sampler2D uTile;
uniform sampler2D uNormalMap;
uniform sampler2D uLights;
uniform vec4 uRect;      // texture rect of this mesh: x0, z0, 1/w, 1/d
uniform vec4 uSecRect;   // section rect for the 16 m tile
uniform float uTileOn;
uniform float uGain;
uniform float uCoastScale;
#ifdef PATCH
// a detail zone: lidar ground under a rectified aerial photo, feathered into the base terrain at its rim
varying vec3 vNrm;
uniform sampler2D uDetail;
uniform vec4 uPatchRect;   // x0, z0, 1/w, 1/d
#endif

void main() {
#if !defined(OUTER) && !defined(PATCH)
  if (inZone(vWorld.xz, 3.0)) discard;        // the patch of a detail zone covers this ground
#endif
  vec2 ug = (vWorld.xz - uRect.xy) * uRect.zw;
  vec3 base = texture2D(uColorL0, ug).rgb;
#ifndef OUTER
  if (uTileOn > 0.001) {
    vec2 ul = (vWorld.xz - uSecRect.xy) * uSecRect.zw;
    base = mix(base, texture2D(uTile, ul).rgb, uTileOn);
  }
#endif
  float rim = 0.0;
#ifdef PATCH
  vec2 up = (vWorld.xz - uPatchRect.xy) * uPatchRect.zw;
  vec2 toRim = min(up, 1.0 - up) / uPatchRect.zw;
  rim = smoothstep(8.0, 46.0, min(toRim.x, toRim.y));
  base = mix(base, texture2D(uDetail, up).rgb, rim);
#endif
  vec4 nm = texture2D(uNormalMap, ug);
  vec3 n;
  n.xz = nm.rg * 2.0 - 1.0;
  n.y = sqrt(max(1.0 - dot(n.xz, n.xz), 0.04));
  n = normalize(n);
#ifdef PATCH
  n = normalize(mix(n, normalize(vNrm), rim));
#endif
  float coast = (nm.b * 255.0 - 128.0) * uCoastScale;   // metres offshore (+) or inland (-)

  // imagery is treated as albedo; lift it slightly and add fine grain where the photo runs out of pixels
  float dist = length(vWorld - cameraPosition);
  vec3 alb = base * uGain;
  float l = luma(alb);
  alb = mix(vec3(l), alb, 1.28);
#ifndef OUTER
  float nearK = 1.0 - smoothstep(40.0, 1400.0, dist);
  if (nearK > 0.0) {
    float g0 = vnoise(vWorld.xz * 5.0), g1 = vnoise(vWorld.xz * 1.3), g2 = vnoise(vWorld.xz * 0.21), g3 = vnoise(vWorld.xz * 0.045);
    float grain = (g0 * 0.25 + g1 * 0.3 + g2 * 0.25 + g3 * 0.2) - 0.5;
    // where the photo reads green, bring in a lawn tone up close; elsewhere keep the pavement / soil grain
    float green = smoothstep(0.004, 0.03, base.g - max(base.r, base.b));
    float closeK = 1.0 - smoothstep(20.0, 420.0, dist);
    alb = mix(alb, vec3(0.085, 0.16, 0.045) * (0.7 + 0.7 * g1), green * closeK * 0.7 * (1.0 - 0.85 * rim));
    alb *= 1.0 + grain * 0.5 * nearK * (1.0 - 0.45 * rim);
  }
#endif
#ifdef PATCH
  // what a photo taken from the air cannot resolve: aggregate in paving, blades in a lawn, litter on bare soil
  float closeP = (1.0 - smoothstep(5.0, 80.0, dist)) * rim;
  if (closeP > 0.0) {
    float lawnK = smoothstep(0.004, 0.03, base.g - max(base.r, base.b));
    float f1 = vnoise(vWorld.xz * 23.0), f2 = vnoise(vWorld.xz * 71.0), f3 = vnoise(vWorld.xz * 7.0);
    float paving = (f2 - 0.5) * 0.26 + (f1 - 0.5) * 0.12;
    float lawn = (vnoise(vec2(vWorld.x * 64.0 + f3 * 3.0, vWorld.z * 11.0)) - 0.5) * 0.4 + (f3 - 0.5) * 0.22;
    alb *= 1.0 + mix(paving, lawn, lawnK) * closeP;
  }
#endif
  float ndl = dot(n, uLightDir);
  float wrap = max((ndl + 0.22) / 1.22, 0.0);
  float sh = shadowAt(vWorld, max(ndl, 0.0));
  vec3 col = alb * (uLightCol * wrap * sh + ambientLight(n));

#ifndef OUTER
  // city lights: baked from the street network and building volume, tinted sodium / LED per block
  if (uNight > 0.001) {
    float L = texture2D(uLights, ug).r * step(coast, 30.0);
    float r = vnoise(vWorld.xz / 420.0);
    vec3 lamp = mix(vec3(1.0, 0.62, 0.30), vec3(0.90, 0.94, 1.0), smoothstep(0.55, 0.75, r) * 0.6);
    float far = smoothstep(2200.0, 9000.0, dist);
    // near: lamps light the ground they stand on; far: unresolved lamps merge into a glow
    col += alb * mix(lamp, vec3(1.0, 0.82, 0.62), 0.5) * L * 0.42 * uNight * (1.0 - far * 0.6);
    col += lamp * (L * L * 0.62 * far) * uNight;
  }
#endif
  col = applyFog(col, vWorld);
#ifdef OUTER
  // dissolve the edge of the model into the horizon haze
  vec2 q = abs(vWorld.xz - vec2(0.0, 5000.0)) / vec2(210000.0, 175000.0);
  float edge = smoothstep(0.72, 1.0, max(q.x, q.y));
  vec3 v = vWorld - cameraPosition;
  col = mix(col, skyColor(normalize(vec3(v.x, 0.0, v.z))), edge);
#endif
  gl_FragColor = vec4(col, 1.0);
}
`;

function makeTexture(image, { srgb = false, mip = true, format = null } = {}) {
  const t = new THREE.Texture(image);
  t.flipY = false;
  t.premultiplyAlpha = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = mip;
  t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  if (format) t.format = format;
  t.needsUpdate = true;
  return t;
}

export class Terrain {
  constructor(env, quality) {
    this.env = env;
    this.quality = quality;
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    this.sections = [];
    this.tileQueue = [];
    this.tileLoading = 0;
    this.tileClock = 0;
    this.ready = false;
    this.patches = [];
  }

  // A detail zone replaces the ground inside its rectangle: 1 m lidar terrain (already blended into this terrain at the
  // rim) under a rectified aerial photo. verts: uint16 triples (column, row, quantised height) on a 1 m grid.
  addPatch({ origin, size, hmin, hq, verts, tris, image }) {
    const n = verts.length / 3, pos = new Float32Array(n * 3);
    let ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < n; i++) {
      const y = hmin + verts[3 * i + 2] * hq;
      pos[3 * i] = verts[3 * i]; pos[3 * i + 1] = y; pos[3 * i + 2] = verts[3 * i + 1];
      if (y < ymin) ymin = y; if (y > ymax) ymax = y;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(tris, 1));
    geo.computeVertexNormals();
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(0, ymin, 0), new THREE.Vector3(size[0], ymax, size[1]));
    geo.boundingSphere = new THREE.Sphere(); geo.boundingBox.getBoundingSphere(geo.boundingSphere);
    const [x0, z0] = origin, x1 = x0 + size[0], z1 = z0 + size[1];
    const sec = this.sections.find((s) => x0 >= s.x0 && x1 <= s.x0 + s.w && z0 >= s.z0 && z1 <= s.z0 + s.d);
    if (!sec) throw new Error('detail zone straddles terrain sections');
    const tex = makeTexture(image, { srgb: true });
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, defines: { PATCH: 1 },
      // the section's own uniform objects, so its streamed imagery shows through at the rim
      uniforms: { ...sec.mat.uniforms, uDetail: { value: tex }, uPatchRect: { value: new THREE.Vector4(x0, z0, 1 / size[0], 1 / size[1]) } },
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x0, 0, z0);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.name = 'terrain-patch';
    this.group.add(mesh);
    const index = new HeightIndex(x0, z0, size[0], size[1], 8);
    index.build([{ pos, idx: tris, ox: x0, oz: z0 }]);
    const patch = { x0, z0, x1, z1, index, mesh, tex, m: 3 };
    this.patches.push(patch);
    this.env.uniforms.uZone.value.set(x0, z0, x1, z1);
    return patch;
  }
  _patchHeight(x, z) {
    for (const p of this.patches) {
      if (x > p.x0 + p.m && x < p.x1 - p.m && z > p.z0 + p.m && z < p.z1 - p.m) {
        const h = p.index.height(x, z);
        if (h > 0) return h;
      }
    }
    return NaN;
  }

  async load(onProgress) {
    const [bundle, l0, nrm, lights, outer, outerN] = await Promise.all([
      loadBundle('terrain.bin', (p) => onProgress && onProgress(p)),
      loadBitmap('ground/L0.webp'),
      loadBitmap('ground/normal.jpg', this.quality.halfMaps ? 0.5 : 1),
      loadBitmap('ground/lights.webp', this.quality.halfMaps ? 0.5 : 1),
      loadBitmap('ground/outer.webp'),
      loadBitmap('ground/outer_n.jpg'),
    ]);
    const { meta, arrays } = bundle;
    this.meta = meta;
    const HQ = meta.hq, HOFF = meta.hoff;
    const texL0 = makeTexture(l0, { srgb: true });
    const texN = makeTexture(nrm);
    const texLights = makeTexture(lights);
    const texOuter = makeTexture(outer, { srgb: true });
    const texOuterN = makeTexture(outerN);
    this.textures = { texL0, texN, texLights, texOuter, texOuterN };
    const dummy = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    dummy.needsUpdate = true;
    this.dummy = dummy;

    const inner = meta.inner;
    const innerRect = new THREE.Vector4(inner.xmin, inner.zmin, 1 / (inner.xmax - inner.xmin), 1 / (inner.zmax - inner.zmin));
    const index = new HeightIndex(inner.xmin, inner.zmin, inner.xmax - inner.xmin, inner.zmax - inner.zmin, 80);
    const soup = [];

    for (const s of meta.sections) {
      const v = arrays[s.k + 'v'], idx = arrays[s.k + 'i'];
      const n = v.length / 3;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        pos[3 * i] = v[3 * i] * s.unit;
        pos[3 * i + 1] = v[3 * i + 2] * HQ - HOFF;
        pos[3 * i + 2] = v[3 * i + 1] * s.unit;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.boundingBox = new THREE.Box3(new THREE.Vector3(0, s.ymin - 400, 0), new THREE.Vector3(s.w, s.ymax, s.d));
      geo.boundingSphere = new THREE.Sphere();
      geo.boundingBox.getBoundingSphere(geo.boundingSphere);
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG,
        uniforms: {
          ...this.env.uniforms,
          uColorL0: { value: texL0 }, uTile: { value: dummy }, uNormalMap: { value: texN }, uLights: { value: texLights },
          uRect: { value: innerRect }, uSecRect: { value: new THREE.Vector4(s.x0, s.z0, 1 / s.w, 1 / s.d) },
          uTileOn: { value: 0 }, uGain: { value: 1.25 }, uCoastScale: { value: 8 },
        },
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(s.x0, 0, s.z0);
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      mesh.name = 'terrain-' + s.k;
      this.group.add(mesh);
      const sec = { ...s, mesh, mat, tile: null, state: 0, used: 0, box: new THREE.Box3(new THREE.Vector3(s.x0, s.ymin, s.z0), new THREE.Vector3(s.x0 + s.w, s.ymax, s.z0 + s.d)) };
      this.sections.push(sec);
      soup.push({ pos, idx, ox: s.x0, oz: s.z0 });
    }
    index.build(soup);
    this.index = index;

    // outer ring
    {
      const o = meta.outer, v = arrays.outerv, idx = arrays.outeri;
      const n = v.length / 3, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { pos[3 * i] = v[3 * i] * o.unit; pos[3 * i + 1] = v[3 * i + 2] * HQ - HOFF; pos[3 * i + 2] = v[3 * i + 1] * o.unit; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      const mat = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, defines: { OUTER: 1 },
        uniforms: {
          ...this.env.uniforms,
          uColorL0: { value: texOuter }, uTile: { value: dummy }, uNormalMap: { value: texOuterN }, uLights: { value: dummy },
          uRect: { value: new THREE.Vector4(o.x0, o.z0, 1 / o.w, 1 / o.d) }, uSecRect: { value: new THREE.Vector4(0, 0, 1, 1) },
          uTileOn: { value: 0 }, uGain: { value: 1.25 }, uCoastScale: { value: 100 },
        },
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(o.x0, 0, o.z0);
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      mesh.frustumCulled = false;
      mesh.name = 'terrain-outer';
      this.group.add(mesh);
      this.outer = mesh;
    }
    this.ready = true;
  }

  // Height of the rendered surface (metres). Returns sea level where the seabed is below water.
  height(x, z) {
    if (this.patches.length) { const hp = this._patchHeight(x, z); if (hp === hp) return hp; }
    const h = this.index.height(x, z);
    return h < 0 ? 0 : h;
  }
  rawHeight(x, z) {
    if (this.patches.length) { const hp = this._patchHeight(x, z); if (hp === hp) return hp; }
    return this.index.height(x, z);
  }
  inBounds(x, z) { return x >= GEO.XMIN && x <= GEO.XMAX && z >= GEO.ZMIN && z <= GEO.ZMAX; }

  // First intersection of a ray with the surface (or sea level). Returns distance or -1.
  raycast(origin, dir, maxDist = 400000) {
    let t = 0, prevT = 0;
    const p = new THREE.Vector3();
    let step = 4;
    for (let i = 0; i < 700 && t < maxDist; i++) {
      p.copy(dir).multiplyScalar(t).add(origin);
      const inside = this.inBounds(p.x, p.z);
      const h = inside ? this.height(p.x, p.z) : 0;
      if (p.y <= h) {
        // bisect between prevT and t
        let a = prevT, b = t;
        for (let k = 0; k < 18; k++) {
          const m = (a + b) / 2;
          p.copy(dir).multiplyScalar(m).add(origin);
          const hm = this.inBounds(p.x, p.z) ? this.height(p.x, p.z) : 0;
          if (p.y <= hm) b = m; else a = m;
        }
        return b;
      }
      prevT = t;
      // step proportional to clearance, never so large that a ridge is skipped
      const clear = p.y - h;
      step = Math.max(3, Math.min(clear * 0.5 + 2, 2500));
      if (dir.y >= 0 && p.y > 3500) return -1;
      t += step;
    }
    return -1;
  }

  // Stream 16 m imagery for sections that need it; drop the least recently needed ones.
  update(camera, focus, viewportH) {
    this.tileClock++;
    const fovK = 2 * Math.tan((camera.fov * Math.PI / 180) / 2) / Math.max(400, viewportH);
    const cp = camera.position;
    const want = [];
    for (const s of this.sections) {
      const d = Math.sqrt(s.box.distanceToPoint(cp) ** 2);
      const mpp = Math.max(d, 50) * fovK;
      const need = mpp < 44;
      if (need) { s.used = this.tileClock; if (s.state === 0) want.push([d, s]); }
      // fade in once resident
      const target = s.state === 2 ? 1 : 0;
      const u = s.mat.uniforms.uTileOn;
      if (u.value !== target) u.value = Math.min(1, Math.max(0, u.value + (target > u.value ? 0.08 : -0.2)));
    }
    want.sort((a, b) => a[0] - b[0]);
    while (this.tileLoading < 3 && want.length) {
      const s = want.shift()[1];
      s.state = 1; this.tileLoading++;
      loadBitmap(`ground/c_${s.sx}_${s.sz}.webp`).then((bmp) => {
        s.tile = makeTexture(bmp, { srgb: true });
        s.mat.uniforms.uTile.value = s.tile;
        s.state = 2;
      }).catch(() => { s.state = 0; }).finally(() => { this.tileLoading--; });
    }
    // eviction
    const resident = this.sections.filter((s) => s.state === 2);
    if (resident.length > this.quality.tex) {
      resident.sort((a, b) => a.used - b.used);
      for (let i = 0; i < resident.length - this.quality.tex; i++) {
        const s = resident[i];
        if (s.used === this.tileClock) continue;
        s.mat.uniforms.uTile.value = this.dummy; s.mat.uniforms.uTileOn.value = 0;
        if (s.tile) { if (s.tile.image && s.tile.image.close) s.tile.image.close(); s.tile.dispose(); s.tile = null; }
        s.state = 0;
      }
    }
  }
}

// Uniform grid over the inner region listing the triangles that overlap each cell (CSR layout).
class HeightIndex {
  constructor(xmin, zmin, w, d, cell) {
    this.xmin = xmin; this.zmin = zmin; this.cell = cell;
    this.nx = Math.ceil(w / cell); this.nz = Math.ceil(d / cell);
    this.last = -1;
  }
  build(soup) {
    let nv = 0, nt = 0;
    for (const s of soup) { nv += s.pos.length / 3; nt += s.idx.length / 3; }
    const VX = new Float32Array(nv), VY = new Float32Array(nv), VZ = new Float32Array(nv);
    const TRI = new Uint32Array(nt * 3);
    let vo = 0, to = 0;
    for (const s of soup) {
      const n = s.pos.length / 3;
      for (let i = 0; i < n; i++) { VX[vo + i] = s.pos[3 * i] + s.ox; VY[vo + i] = s.pos[3 * i + 1]; VZ[vo + i] = s.pos[3 * i + 2] + s.oz; }
      const idx = s.idx;
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i] + vo, b = idx[i + 1] + vo, c = idx[i + 2] + vo;
        // skip skirts (no footprint) and triangles that are entirely seabed
        const area = (VX[b] - VX[a]) * (VZ[c] - VZ[a]) - (VX[c] - VX[a]) * (VZ[b] - VZ[a]);
        if (Math.abs(area) < 1e-3) continue;
        if (VY[a] < -0.3 && VY[b] < -0.3 && VY[c] < -0.3) continue;
        TRI[to++] = a; TRI[to++] = b; TRI[to++] = c;
      }
      vo += n;
    }
    nt = to / 3;
    const { nx, nz, cell, xmin, zmin } = this;
    const count = new Uint32Array(nx * nz + 1);
    const range = (t) => {
      const a = TRI[3 * t], b = TRI[3 * t + 1], c = TRI[3 * t + 2];
      const x0 = Math.min(VX[a], VX[b], VX[c]), x1 = Math.max(VX[a], VX[b], VX[c]);
      const z0 = Math.min(VZ[a], VZ[b], VZ[c]), z1 = Math.max(VZ[a], VZ[b], VZ[c]);
      return [
        Math.max(0, Math.floor((x0 - xmin) / cell)), Math.min(nx - 1, Math.floor((x1 - xmin) / cell)),
        Math.max(0, Math.floor((z0 - zmin) / cell)), Math.min(nz - 1, Math.floor((z1 - zmin) / cell)),
      ];
    };
    for (let t = 0; t < nt; t++) {
      const r = range(t);
      for (let j = r[2]; j <= r[3]; j++) for (let i = r[0]; i <= r[1]; i++) count[j * nx + i + 1]++;
    }
    for (let i = 0; i < nx * nz; i++) count[i + 1] += count[i];
    const list = new Uint32Array(count[nx * nz]);
    const fill = new Uint32Array(nx * nz);
    for (let t = 0; t < nt; t++) {
      const r = range(t);
      for (let j = r[2]; j <= r[3]; j++) for (let i = r[0]; i <= r[1]; i++) { const c = j * nx + i; list[count[c] + fill[c]++] = t; }
    }
    this.VX = VX; this.VY = VY; this.VZ = VZ; this.TRI = TRI; this.start = count; this.list = list;
  }
  _try(t, x, z) {
    const { VX, VY, VZ, TRI } = this;
    const a = TRI[3 * t], b = TRI[3 * t + 1], c = TRI[3 * t + 2];
    const ax = VX[a], az = VZ[a], bx = VX[b], bz = VZ[b], cx = VX[c], cz = VZ[c];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (d === 0) return NaN;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) return NaN;
    return l1 * VY[a] + l2 * VY[b] + l3 * VY[c];
  }
  height(x, z) {
    if (this.last >= 0) { const h = this._try(this.last, x, z); if (h === h) return h; }
    const i = Math.floor((x - this.xmin) / this.cell), j = Math.floor((z - this.zmin) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return 0;
    const c = j * this.nx + i;
    for (let k = this.start[c]; k < this.start[c + 1]; k++) {
      const t = this.list[k];
      const h = this._try(t, x, z);
      if (h === h) { this.last = t; return h; }
    }
    return -1; // seabed
  }
}
