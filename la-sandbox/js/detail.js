// Detail zones: blocks rebuilt house by house from the lidar point cloud. A zone brings its own 1 m terrain patch,
// a rectified aerial photo as ground texture, roofs reconstructed as planar faces, walls with openings, and the
// trees that the canopy model shows. It is loaded when the camera comes near and replaces the generic boxes there.
import * as THREE from '../vendor/three.module.min.js';
import { loadBundle, loadJSON, loadBitmap } from './data.js';
import { COMMON } from './glsl.js';

const VERT = /* glsl */`
attribute vec2 aUV;      // metres along the wall / up from the floor, or across an opening
attribute vec4 aCol;     // base colour (sRGB), seed
attribute vec4 aInfo;    // opening width, height (m), material, house index
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vUV;
varying vec4 vCol;
varying vec4 vInfo;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normal;
  vUV = aUV; vCol = aCol; vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */`
${COMMON}
varying vec3 vWorld;
varying vec3 vN;
varying vec2 vUV;
varying vec4 vCol;
varying vec4 vInfo;
uniform sampler2D uDetail;
uniform vec4 uPatchRect;   // x0, z0, 1/w, 1/d
uniform float uSel;        // index of the selected house, -1 for none
uniform float uGain;

vec3 toLinear(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }

// glass with a frame and glazing bars; returns albedo and adds reflection / lamplight to emis
vec3 glazing(vec2 q, float w, float h, float fr, float bars, float seed, vec3 frameC, vec3 n, vec3 V, inout vec3 emis) {
  float inside = step(fr, q.x) * step(q.x, w - fr) * step(fr, q.y) * step(q.y, h - fr);
  float nx = max(1.0, floor(w / 0.85 + 0.5));
  float cell = (w - 2.0 * fr) / nx;
  float fx = fract((q.x - fr) / cell) * cell;
  float bar = step(fx, 0.022) + step(cell - fx, 0.022);
  bar += step(abs(q.y - h * 0.5), 0.022) * bars;
  float glass = inside * (1.0 - clamp(bar, 0.0, 1.0));
  vec3 R = reflect(-V, n);
  vec3 sky = skyColor(normalize(vec3(R.x, abs(R.y) + 0.06, R.z)));
  float fres = 0.07 + 0.55 * pow(1.0 - max(dot(V, n), 0.0), 3.0);
  float curtain = step(0.5, hash12(vec2(seed * 91.0, 3.0)));
  vec3 room = mix(vec3(0.028, 0.032, 0.038), vec3(0.20, 0.19, 0.17), curtain * 0.75 * smoothstep(h * 0.1, h * 0.9, q.y));
  float lit = step(hash12(vec2(seed * 57.0, 11.0)), uWinLit * 1.7 + 0.04) * uNight;
  vec3 lamp = mix(vec3(1.0, 0.68, 0.38), vec3(1.0, 0.86, 0.66), hash12(vec2(seed * 13.0, 5.0)));
  emis += glass * (sky * fres * (1.0 - 0.7 * lit) + lamp * lit * (0.5 + 0.4 * curtain));
  vec3 alb = mix(frameC, room, glass);
  return alb * (1.0 - 0.4 * glass * smoothstep(h - 0.26, h - fr, q.y));      // the head shades the top of the pane
}

void main() {
#ifdef DEPTH_ONLY
  gl_FragColor = vec4(1.0);
#else
  vec3 n = normalize(vN);
  bool back = !gl_FrontFacing;
  if (back) n = -n;
  float mat = floor(vInfo.z + 0.5);
  float seed = vCol.a;
  vec3 base = toLinear(vCol.rgb);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 alb = base, emis = vec3(0.0);
  float w = vInfo.x, h = vInfo.y;
  vec2 q = vUV;
  if (mat < 0.5 || mat > 7.5) {
    // stucco: fine grain, a few rain streaks, and a darker foot where it meets the ground
    vec2 st = vec2(vUV.x, vWorld.y);
    float g = vnoise(st * 9.0) * 0.6 + vnoise(st * 1.7) * 0.4;
    alb *= 0.9 + 0.16 * g;
    alb *= 1.0 - 0.07 * smoothstep(0.55, 0.9, vnoise(vec2(vUV.x * 3.0, vWorld.y * 0.35)));
    if (mat < 0.5) alb *= mix(0.66, 1.0, smoothstep(0.0, 0.75, w));     // w: metres below the eave
  } else if (mat < 1.5) {
    if (back) {
      alb = vec3(0.50, 0.48, 0.45);                              // soffit
    } else {
      vec2 up = (vWorld.xz - uPatchRect.xy) * uPatchRect.zw;
      vec3 ph = texture2D(uDetail, up).rgb;
      alb = mix(vec3(luma(ph)), ph, 1.25) * uGain;
      // courses of tile run across the fall of each face; the photo gives the colour, this the texture up close
      float hl = length(n.xz);
      if (hl > 0.05) {
        vec2 down = n.xz / hl;
        float along = dot(vWorld.xz, down) / max(n.y, 0.35);
        float across = dot(vWorld.xz, vec2(-down.y, down.x));
        float warm = smoothstep(0.015, 0.09, ph.r - ph.b);        // clay barrel tile against flat concrete tile
        float row = along / mix(0.345, 0.40, warm);
        float fr = fract(row), ir = floor(row);
        float colm = across / mix(0.30, 0.235, warm) + 0.5 * mod(ir, 2.0);
        float aa = clamp(1.0 - fwidth(row) * 1.5, 0.0, 1.0);
        float lap = smoothstep(0.0, 0.14, fr);
        float barrel = mix(1.0, 0.70 + 0.30 * sin(fract(colm) * 3.14159), warm);
        float tone = 0.86 + 0.28 * hash12(vec2(floor(colm), ir));
        alb *= mix(1.0, mix(0.58, 1.0, lap) * barrel * tone * 1.14, aa);
      }
    }
  } else if (mat < 3.5) {
    alb *= 0.94 + 0.1 * vnoise(vWorld.xz * 6.0 + vWorld.y * 3.0);
  } else if (mat < 4.5) {
    alb = glazing(q, w, h, 0.065, step(0.5, seed), seed, base, n, V, emis);
  } else if (mat < 5.5) {
    // panelled entrance door in its frame, a lamp over it after dark
    float fr = 0.07;
    float leaf = step(fr, q.x) * step(q.x, w - fr) * step(q.y, h - fr);
    vec3 doorC = seed < 0.3 ? vec3(0.16, 0.085, 0.05) : seed < 0.55 ? vec3(0.06, 0.09, 0.13) : seed < 0.75 ? vec3(0.27, 0.05, 0.04) : vec3(0.42, 0.40, 0.36);
    vec2 pq = vec2(fract((q.x - fr) / ((w - 2.0 * fr) * 0.5)), fract(q.y / ((h - fr) * 0.34)));
    float panel = smoothstep(0.12, 0.17, pq.x) * smoothstep(0.88, 0.83, pq.x) * smoothstep(0.10, 0.14, pq.y) * smoothstep(0.90, 0.86, pq.y);
    alb = mix(base, doorC * (0.78 + 0.22 * panel), leaf);
    emis += vec3(1.0, 0.74, 0.46) * 0.10 * uNight * smoothstep(h * 0.35, h, q.y);
  } else if (mat < 6.5) {
    // sectional garage door: four sections of raised panels
    float sect = fract(q.y / (h / 4.0));
    float cols = max(2.0, floor(w / 1.2 + 0.5));
    float fx = fract(q.x / (w / cols));
    float joint = smoothstep(0.0, 0.04, sect) * smoothstep(1.0, 0.96, sect);
    float raised = smoothstep(0.07, 0.11, fx) * smoothstep(0.93, 0.89, fx) * smoothstep(0.16, 0.24, sect) * smoothstep(0.84, 0.76, sect);
    float edge = step(0.04, q.x) * step(q.x, w - 0.04) * step(q.y, h - 0.05);
    alb = mix(base * 0.55, base * (0.80 + 0.14 * raised) * mix(0.55, 1.0, joint), edge);
  } else {
    alb = glazing(q, w, h, 0.05, 0.0, seed, base * 0.5, n, V, emis);
  }
  if (mat < 0.5 || mat > 2.5) alb *= 0.84 + 0.16 * smoothstep(-0.1, 0.5, vUV.y + step(3.5, mat) * 9.0);
  float ndl = max(dot(n, uLightDir), 0.0);
  float sh = shadowAt(vWorld + n * 0.12, ndl);
  vec3 col = alb * (uLightCol * ndl * sh + ambientLight(n)) + emis;
  if (mat < 0.5 || mat > 2.5) col += alb * vec3(1.0, 0.62, 0.3) * 0.03 * uNight * (1.0 - smoothstep(0.0, 6.0, vUV.y));
  if (abs(vInfo.w - uSel) < 0.5) col = mix(col, vec3(1.0, 0.70, 0.28) * (0.22 + luma(col)), 0.2 + 0.06 * sin(uTime * 3.0));
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
#endif
}
`;

function inRing(r, x, z) {
  let inside = false;
  for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) {
    const xi = r[2 * i], zi = r[2 * i + 1], xj = r[2 * j], zj = r[2 * j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

class Zone {
  constructor(entry) {
    this.entry = entry;
    [this.x0, this.z0, this.x1, this.z1] = entry.rect;
    this.state = 0;            // 0 idle, 1 loading, 2 ready, -1 failed
    this.houses = [];
    this.trees = null;
  }
  covers(x, z, m = 0) { return this.state === 2 && x > this.x0 + m && x < this.x1 - m && z > this.z0 + m && z < this.z1 - m; }
}

export class DetailZones {
  constructor(app, city) {
    this.app = app; this.city = city;
    this.zones = [];
    this.selected = null;
  }

  async init() {
    let index;
    try { index = await loadJSON('detail/index.json'); } catch { return this; }
    this.zones = (index.zones || []).map((z) => new Zone(z));
    return this;
  }

  // Load a zone before the camera is close enough to see the boxes it replaces.
  update() {
    const cam = this.app.camera.position, tgt = this.app.controls.target;
    for (const z of this.zones) {
      if (z.state !== 0) continue;
      const [cx, cz] = z.entry.centre;
      if (Math.min(Math.hypot(cam.x - cx, cam.z - cz), Math.hypot(tgt.x - cx, tgt.z - cz)) < 9000) this._load(z);
    }
  }

  async _load(z) {
    z.state = 1;
    try {
      const [bundle, image] = await Promise.all([loadBundle(z.entry.bundle), loadBitmap(z.entry.bundle.replace(/\.bin$/, '.webp'))]);
      this._build(z, bundle, image);
      z.state = 2;
      this.city.invalidate(z.x0, z.z0, z.x1, z.z1);
    } catch (e) {
      z.state = -1;
      console.warn('detail zone failed to load', z.entry.name, e);
    }
  }

  _build(z, bundle, image) {
    const { meta, arrays } = bundle;
    const { app, city } = this;
    const [X0, Z0] = meta.origin;
    const patch = app.terrain.addPatch({ origin: meta.origin, size: meta.size, hmin: meta.terrain.hmin, hq: meta.terrain.hq, verts: arrays.tv, tris: arrays.ti, image });
    // ---- houses: one mesh for the whole zone
    const M = meta.mesh, hp = arrays.hp, hn = arrays.hn, hu = arrays.hu, hc = arrays.hc, hd = arrays.hd;
    const n = hp.length / 3;
    const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), info = new Float32Array(n * 4), nrm = new Int8Array(n * 3);
    let ymin = Infinity, ymax = -Infinity;
    for (let i = 0; i < n; i++) {
      const y = M.ymin + hp[3 * i + 2] * M.y;
      pos[3 * i] = hp[3 * i] * M.xz; pos[3 * i + 1] = y; pos[3 * i + 2] = hp[3 * i + 1] * M.xz;
      if (y < ymin) ymin = y; if (y > ymax) ymax = y;
      nrm[3 * i] = hn[4 * i]; nrm[3 * i + 1] = hn[4 * i + 1]; nrm[3 * i + 2] = hn[4 * i + 2];
      uv[2 * i] = hu[2 * i] * M.uv; uv[2 * i + 1] = hu[2 * i + 1] * M.uv;
      info[4 * i] = hd[4 * i] * M.dim; info[4 * i + 1] = hd[4 * i + 1] * M.dim; info[4 * i + 2] = hn[4 * i + 3]; info[4 * i + 3] = hd[4 * i + 2] + 256 * hd[4 * i + 3];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
    geo.setAttribute('aUV', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('aCol', new THREE.BufferAttribute(hc, 4, true));
    geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
    geo.setIndex(new THREE.BufferAttribute(arrays.hi, 1));
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(0, ymin, 0), new THREE.Vector3(meta.size[0], ymax, meta.size[1]));
    geo.boundingSphere = new THREE.Sphere(); geo.boundingBox.getBoundingSphere(geo.boundingSphere);
    z.uniforms = {
      ...app.env.uniforms, uDetail: { value: patch.tex }, uPatchRect: { value: new THREE.Vector4(X0, Z0, 1 / meta.size[0], 1 / meta.size[1]) },
      uSel: { value: -1 }, uGain: { value: 1.25 },
    };
    const mk = (defines) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: z.uniforms, defines, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mk({})), shadow = new THREE.Mesh(geo, mk({ DEPTH_ONLY: 1 }));
    for (const m of [mesh, shadow]) { m.position.set(X0, 0, Z0); m.matrixAutoUpdate = false; m.updateMatrix(); }
    mesh.name = 'detail-' + meta.name;
    city.group.add(mesh); city.shadowScene.add(shadow); city.version++;
    z.mesh = mesh; z.meta = meta;
    z.houses = meta.houses.map((h, i) => ({ ...h, i, zone: z }));
    // ---- trees, kept in world metres for the tile builders
    const T = meta.trees, tr = arrays.tr, nt = T.n;
    const trees = new Float32Array(nt * 6);
    for (let i = 0; i < nt; i++) {
      trees[6 * i] = X0 + tr[6 * i] * T.xz; trees[6 * i + 1] = Z0 + tr[6 * i + 1] * T.xz;
      trees[6 * i + 2] = tr[6 * i + 2] * T.h; trees[6 * i + 3] = tr[6 * i + 3] * T.h; trees[6 * i + 4] = tr[6 * i + 4]; trees[6 * i + 5] = tr[6 * i + 5] / 255;
    }
    z.trees = trees;
  }

  zoneAt(x, z, m = 0) { for (const zn of this.zones) if (zn.covers(x, z, m)) return zn; return null; }
  // Does a tile (given by its corner) touch a loaded zone?
  touches(ox, oz, size) { for (const z of this.zones) if (z.state === 2 && ox < z.x1 && ox + size > z.x0 && oz < z.z1 && oz + size > z.z0) return z; return null; }

  // The rebuilt house whose outline contains (x, z), widened by pad.
  houseAt(x, z, pad = 0) {
    for (const zn of this.zones) {
      if (!zn.covers(x, z)) continue;
      for (const h of zn.houses) {
        const dx = x - h.c[0], dz = z - h.c[1];
        if (dx * dx + dz * dz > (h.r + pad) * (h.r + pad)) continue;
        if (inRing(h.ring, x, z)) return h;
        if (pad > 0) {
          const r = h.ring;
          for (let i = 0, k = r.length / 2, j = k - 1; i < k; j = i++) {
            const ax = r[2 * j], az = r[2 * j + 1], sx = r[2 * i] - ax, sz = r[2 * i + 1] - az, l2 = sx * sx + sz * sz;
            const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / l2)) : 0;
            if (Math.hypot(x - ax - sx * u, z - az - sz * u) < pad) return h;
          }
        }
      }
    }
    return null;
  }

  // Ray against the prisms of the rebuilt houses (outline, from the ground to the ridge). best: { t, ... } is updated.
  pick(o, d, best) {
    for (const zn of this.zones) {
      if (zn.state !== 2) continue;
      const dl2 = d.x * d.x + d.z * d.z;
      for (const h of zn.houses) {
        const mx = h.c[0] - o.x, mz = h.c[1] - o.z;
        let tc = dl2 > 1e-9 ? (mx * d.x + mz * d.z) / dl2 : 0;
        if (tc < 0) tc = 0;
        const ex = mx - d.x * tc, ez = mz - d.z * tc;
        if (ex * ex + ez * ez > h.r * h.r) continue;
        const top = h.pad + (h.eave + h.ridge) / 2, bot = h.g[0] - 1;
        let t = Infinity;
        if (d.y < -1e-6) {
          const tt = (top - o.y) / d.y;
          if (tt > 0 && tt < best.t && inRing(h.ring, o.x + d.x * tt, o.z + d.z * tt)) t = tt;
        }
        const r = h.ring;
        for (let i = 0, k = r.length / 2, j = k - 1; i < k; j = i++) {
          const ax = r[2 * j] - o.x, az = r[2 * j + 1] - o.z, sx = r[2 * i] - r[2 * j], sz = r[2 * i + 1] - r[2 * j + 1];
          const den = d.x * sz - d.z * sx;
          if (Math.abs(den) < 1e-9) continue;
          const tt = (ax * sz - az * sx) / den, u = (ax * d.z - az * d.x) / den;
          if (tt <= 0 || tt >= t || u < 0 || u > 1) continue;
          const y = o.y + d.y * tt;
          if (y >= bot && y <= top) t = tt;
        }
        if (t < best.t) { best.t = t; best.kind = 'detail'; best.house = h; }
      }
    }
  }

  select(h) {
    this.selected = h || null;
    for (const z of this.zones) if (z.uniforms) z.uniforms.uSel.value = h && h.zone === z ? h.i : -1;
  }
}
