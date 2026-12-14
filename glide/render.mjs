// WebGL2 renderer for the canyon: terrain, sky, sequoias and the glider around the pilot.
// Everything is generated here; there are no image or model files.

import { TAU, TREE_STRIDE, TREE_ARCHETYPES, ROCK_STRIDE, LOG_STRIDE, PLANT_STRIDE, archetypeIndex, crownProfile, clamp, lerp, smoothstep, mulberry32 } from './engine.mjs';
import * as GLSL from './shaders.mjs';
import { createSeaRenderer, SEA_NEAR, SEA_FAR } from './searender.mjs';

const LAND_NEAR = 0.4, LAND_FAR = 18000;
const NEAR_TREES = [300, 210, 150];          // within this distance a tree gets its full crown, by type
const LAST_TREES = [1e9, 4600, 2400];        // beyond this it is not drawn
const INSTANCE_FLOATS = 12;
// Ground cover: how far each kind is drawn (at full detail) and the size of the chunks it is kept in.
const COVER = { rocks: { reach: 900, cell: 64 }, logs: { reach: 650, cell: 64 }, plants: { reach: 165, cell: 24 } };

// ---------------------------------------------------------------------------------------------
// GL helpers

function program(gl, vs, fs, samplers = []) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Program: ' + gl.getProgramInfoLog(p));
  const cache = new Map();
  const u = name => { let l = cache.get(name); if (l === undefined) { l = gl.getUniformLocation(p, name); cache.set(name, l); } return l; };
  gl.useProgram(p);
  samplers.forEach((name, unit) => gl.uniform1i(u(name), unit));
  return { p, u };
}

function buffer(gl, target, data, usage = gl.STATIC_DRAW) {
  const b = gl.createBuffer();
  gl.bindBuffer(target, b);
  gl.bufferData(target, data, usage);
  return b;
}

// ---------------------------------------------------------------------------------------------
// Generated textures

/** Tiling noise: broad fbm, a second fbm, ridges, fine grain. */
function noisePixels(size) {
  const rnd = mulberry32(9001), G = 64, table = G * G * 4;
  const gx = new Float32Array(table), gy = new Float32Array(table);
  for (let i = 0; i < table; i++) { const a = rnd() * TAU; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  const pn = (x, y, per, ch) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const x0 = xi % per, x1 = (x0 + 1) % per, y0 = yi % per, y1 = (y0 + 1) % per;
    const i00 = (y0 * G + x0) * 4 + ch, i10 = (y0 * G + x1) * 4 + ch, i01 = (y1 * G + x0) * 4 + ch, i11 = (y1 * G + x1) * 4 + ch;
    const a = gx[i00] * xf + gy[i00] * yf, b = gx[i10] * (xf - 1) + gy[i10] * yf;
    const c = gx[i01] * xf + gy[i01] * (yf - 1), d = gx[i11] * (xf - 1) + gy[i11] * (yf - 1);
    const top = a + (b - a) * u;
    return (top + (c + (d - c) * u - top) * v) * 1.5;
  };
  const fbm = (fx, fy, base, octaves, ch) => {
    let sum = 0, amp = 1, norm = 0;
    for (let o = 0, per = base; o < octaves; o++, per *= 2) { sum += amp * pn(fx * per, fy * per, per, ch); norm += amp; amp *= 0.5; }
    return sum / norm;
  };
  const ridged = (fx, fy, base, octaves, ch) => {
    let sum = 0, amp = 1, norm = 0;
    for (let o = 0, per = base; o < octaves; o++, per *= 2) { const n = 1 - Math.abs(pn(fx * per, fy * per, per, ch)); sum += amp * n * n; norm += amp; amp *= 0.5; }
    return sum / norm;
  };
  const px = new Uint8Array(size * size * 4), byte = v => Math.round(255 * clamp(v, 0, 1));
  for (let j = 0, o = 0; j < size; j++) {
    for (let i = 0; i < size; i++, o += 4) {
      const fx = i / size, fy = j / size;
      px[o] = byte(0.5 + 1.15 * fbm(fx, fy, 4, 5, 0));
      px[o + 1] = byte(0.5 + 1.15 * fbm(fx, fy, 8, 4, 1));
      px[o + 2] = byte(ridged(fx, fy, 4, 4, 2));
      px[o + 3] = byte(0.5 + 1.25 * fbm(fx, fy, 16, 3, 3));
    }
  }
  return px;
}

/**
 * Foliage clumps painted as data rather than colour: red is variation, green is light from above,
 * blue is how far forward the tuft sits. Cells: two sequoia clumps, a conifer bough, a tree top.
 */
function foliageCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d'), cell = size / 2, m = cell / 2, rnd = mulberry32(31337);
  g.lineCap = 'round';
  const tuft = (cx, cy, r, depth, droop) => {
    const strokes = Math.round(r * 2.4), tone = 0.25 + 0.6 * rnd();
    for (let i = 0; i < strokes; i++) {
      const a = rnd() * TAU, len = r * (0.4 + 0.6 * rnd());
      const sx = cx + (rnd() - 0.5) * r * 0.4, sy = cy + (rnd() - 0.5) * r * 0.4;
      const ex = cx + Math.cos(a) * len, ey = cy + Math.sin(a) * len * 0.8 + droop * len;
      const top = clamp(0.5 - (ey - cy) / (1.7 * r), 0, 1);
      const red = Math.round(255 * clamp(tone + 0.3 * (rnd() - 0.5), 0, 1)), green = Math.round(255 * clamp(0.05 + 0.95 * top * top + 0.16 * (rnd() - 0.5), 0, 1));
      g.strokeStyle = `rgb(${red},${green},${Math.round(255 * depth)})`;
      g.lineWidth = (1.6 + rnd() * 2.6) * size / 512;
      g.beginPath();
      g.moveTo(sx, sy);
      g.quadraticCurveTo((sx + ex) / 2 + (rnd() - 0.5) * r * 0.3, (sy + ey) / 2 - r * 0.12, ex, ey);
      g.stroke();
    }
  };
  const paint = (index, shape) => {
    const ox = (index % 2) * cell, oy = Math.floor(index / 2) * cell, tufts = [];
    if (shape === 'round') {
      // a few lobes with gaps between them, so the clump keeps a broken outline when it is small
      const lobes = [];
      for (let i = 0; i < 4; i++) { const a = (i + rnd()) / 4 * TAU, d = 0.3 + 0.2 * rnd(); lobes.push([Math.cos(a) * d, Math.sin(a) * d * 0.9]); }
      lobes.push([0, 0]);
      for (const lobe of lobes) for (let i = 0; i < 5; i++) tufts.push([lobe[0] + (rnd() - 0.5) * 0.36, lobe[1] + (rnd() - 0.5) * 0.3, 0.1 + 0.1 * rnd()]);
    } else if (shape === 'bough') {
      for (let i = 0; i < 13; i++) { const u = (i + rnd()) / 13 * 2 - 1; tufts.push([u * 0.66, Math.pow(Math.abs(u), 1.5) * 0.42 + (rnd() - 0.5) * 0.3 - 0.2, (0.2 + 0.14 * rnd()) * (1.12 - 0.4 * Math.abs(u))]); }
      for (let i = 0; i < 5; i++) tufts.push([(rnd() - 0.5) * 0.7, -0.1 + rnd() * 0.35, 0.2 + 0.1 * rnd()]);
    } else {
      for (let i = 0; i < 13; i++) { const v = (i + rnd()) / 13; tufts.push([(rnd() - 0.5) * 0.72 * v, -0.72 + 1.42 * v, 0.1 + 0.19 * v]); }
    }
    for (let i = tufts.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [tufts[i], tufts[j]] = [tufts[j], tufts[i]]; }
    g.save();
    g.beginPath(); g.rect(ox + 2, oy + 2, cell - 4, cell - 4); g.clip();
    tufts.forEach((t, i) => tuft(ox + m + t[0] * m, oy + m + t[1] * m, t[2] * m, 0.2 + 0.8 * i / (tufts.length - 1), shape === 'bough' ? 0.5 : 0.14));
    g.restore();
  };
  paint(0, 'round'); paint(1, 'round'); paint(2, 'bough'); paint(3, 'spire');
  return canvas;
}

// ---------------------------------------------------------------------------------------------
// Tree meshes

/** Foliage clumps of one kind of tree: [x, s, z, half-size, aspect, cell, random] in crown units. */
function crownSprites(arch, far) {
  const { type, variant } = arch, rnd = mulberry32(700 + type * 97 + variant * 13 + (far ? 5 : 0)), list = [];
  const add = (angle, rho, s, size, aspect, cell) => list.push([Math.cos(angle) * rho, s, Math.sin(angle) * rho, size, aspect, cell, rnd()]);
  if (type === 0) {
    const rows = far ? 4 : 10;
    for (let r = 0; r < rows; r++) {
      const s = (r + 0.5) / rows, prof = crownProfile(0, s), n = far ? (prof > 0.6 ? 3 : 2) : Math.round(3 + 3 * prof);
      for (let k = 0; k < n; k++) {
        const out = rnd();                               // some boughs reach out, some hang back
        add((k + rnd()) / n * TAU + r * 2.4, (0.3 + 0.3 * out) * prof, s + (rnd() - 0.5) * 0.7 / rows,
          (far ? 0.64 : 0.4) * (0.5 + 0.5 * prof) * (0.75 + 0.5 * rnd()), 1, rnd() < 0.5 ? 0 : 1);
      }
      if (!far && r % 2 === 1) add(rnd() * TAU, 0.08, s, 0.46 * (0.5 + 0.5 * prof), 1, 1);      // the heart of the crown
    }
    add(0, 0, 0.965, far ? 0.44 : 0.3, 1, 0);
  } else {
    const rows = far ? 4 : type === 1 ? 10 : 6;
    for (let r = 0; r < rows; r++) {
      const s = 0.03 + 0.85 * (r + 0.3) / rows, prof = crownProfile(1, s), n = far ? 3 : prof > 0.5 ? 6 : prof > 0.28 ? 5 : 4;
      for (let k = 0; k < n; k++) {
        add((k + rnd()) / n * TAU + r * 1.9, 0.46 * prof, s + (rnd() - 0.5) * 0.3 / rows, (far ? 0.86 : 0.66) * (prof + 0.14) * (0.88 + 0.24 * rnd()), 0.8, 2);
      }
    }
    add(0, 0, 0.9, far ? 0.34 : 0.27, 1.7, 3);
  }
  return list;
}

function crownVertices(sprites) {
  const corners = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1], v = new Float32Array(sprites.length * 6 * 9);
  let o = 0;
  for (const s of sprites) {
    for (let c = 0; c < 6; c++) {
      v[o++] = s[0]; v[o++] = s[1]; v[o++] = s[2];
      v[o++] = corners[c * 2]; v[o++] = corners[c * 2 + 1];
      v[o++] = s[3]; v[o++] = s[4]; v[o++] = s[5]; v[o++] = s[6];
    }
  }
  return v;
}

function trunkVertices(rings, sides) {
  const v = [];
  for (let r = 0; r < rings.length - 1; r++) {
    for (let k = 0; k < sides; k++) {
      const a0 = k / sides * TAU, a1 = (k + 1) / sides * TAU, t0 = rings[r], t1 = rings[r + 1];
      v.push(a0, t0, a1, t0, a1, t1, a0, t0, a1, t1, a0, t1);
    }
  }
  return new Float32Array(v);
}

// ---------------------------------------------------------------------------------------------
// Ground cover meshes and the undergrowth atlas

/** A boulder's starting shape: an icosahedron split once, as points on the unit sphere, three per face. */
function rockVertices() {
  const t = (1 + Math.sqrt(5)) / 2, unit = v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
  const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const mid = (a, b) => unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]), out = [];
  for (const [i, j, k] of F) {
    const a = V[i], b = V[j], c = V[k], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    for (const tri of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) for (const p of tri) out.push(...p);
  }
  return new Float32Array(out);
}

/** A log: bark all round between its two ends, and the two cut ends. */
function logVertices(sides) {
  const v = [];
  for (let k = 0; k < sides; k++) {
    const a0 = k / sides * TAU, a1 = (k + 1) / sides * TAU;
    v.push(a0, -1, 1, 0, a1, -1, 1, 0, a1, 1, 1, 0, a0, -1, 1, 0, a1, 1, 1, 0, a0, 1, 1, 0);
    for (const e of [-1, 1]) v.push(0, e, 0, 1, a0, e, 1, 1, a1, e, 1, 1);
  }
  return new Float32Array(v);
}

/** Six cards a plant, each in two strips so that a frond can bend: card, across, up, -. */
function plantVertices() {
  const v = [];
  for (let card = 0; card < 6; card++) {
    for (const [v0, v1] of [[0, 0.5], [0.5, 1]]) v.push(card, -1, v0, 0, card, 1, v0, 0, card, 1, v1, 0, card, -1, v0, 0, card, 1, v1, 0, card, -1, v1, 0);
  }
  return new Float32Array(v);
}

/** Undergrowth in colour: a bracken frond, a shrub, a grass tuft and grass in flower, each growing up from the bottom of its cell. */
function plantCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d'), cell = size / 2, rnd = mulberry32(4242), k = size / 512;
  g.lineCap = 'round';
  const rgb = (r, gg, b, jitter = 0.08) => { const j = 1 + (rnd() - 0.5) * 2 * jitter; return `rgb(${Math.round(clamp(r * j, 0, 1) * 255)},${Math.round(clamp(gg * j, 0, 1) * 255)},${Math.round(clamp(b * j, 0, 1) * 255)})`; };
  const inCell = (index, draw) => {
    const ox = (index % 2) * cell, oy = Math.floor(index / 2) * cell;
    g.save(); g.beginPath(); g.rect(ox + 3, oy + 3, cell - 6, cell - 6); g.clip(); g.translate(ox, oy); draw(); g.restore();
  };
  const blade = (x0, y0, x1, y1, bend, width, colour) => {
    g.strokeStyle = colour; g.lineWidth = width;
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + bend, (y0 + y1) / 2, x1, y1); g.stroke();
  };
  // bracken: a stem up the middle and pinnae that shorten towards the tip
  inCell(0, () => {
    const cx = cell / 2, base = cell - 6, top = 10 * k;
    blade(cx, base, cx + 4 * k, top, 6 * k, 3 * k, rgb(0.33, 0.42, 0.16));
    for (let i = 0; i < 17; i++) {
      const f = (i + 0.5) / 17, y = base - (base - top) * (0.12 + 0.86 * f), x = cx + 4 * k * f, len = (cell * 0.47) * Math.sin(Math.PI * (0.15 + 0.85 * (1 - f)) * 0.62 + 0.25) * (1 - 0.7 * f);
      for (const side of [-1, 1]) {
        const tone = rgb(0.23 + 0.1 * rnd(), 0.36 + 0.1 * rnd(), 0.10 + 0.05 * rnd());
        for (let j = 0; j < 6; j++) {
          const u = (j + 0.5) / 6, px = x + side * len * u, py = y - len * 0.22 * u, r = (8 - 4.5 * u) * k * (1 - 0.45 * f);
          g.fillStyle = tone; g.beginPath(); g.ellipse(px, py - r * 0.3, r * 1.3, r * 0.8, side * -0.5, 0, TAU); g.fill();
        }
      }
    }
  });
  // shrub: reddish stems and a dome of small leaves, darker underneath
  inCell(1, () => {
    const cx = cell / 2, base = cell - 6;
    for (let i = 0; i < 9; i++) blade(cx + (rnd() - 0.5) * 30 * k, base, cx + (rnd() - 0.5) * cell * 0.8, base - cell * (0.35 + 0.35 * rnd()), (rnd() - 0.5) * 30 * k, 4 * k, rgb(0.36, 0.17, 0.10));
    for (let i = 0; i < 900; i++) {
      const a = rnd() * Math.PI, rr = Math.sqrt(rnd()), x = cx + Math.cos(a) * rr * cell * 0.46, y = base - Math.sin(a) * rr * cell * 0.82;
      const light = clamp((base - y) / (cell * 0.8), 0, 1);
      g.fillStyle = rgb(0.08 + 0.11 * light, 0.174 + 0.174 * light, 0.052 + 0.044 * light, 0.15);
      g.beginPath(); g.ellipse(x, y, 5 * k, 3 * k, rnd() * Math.PI, 0, TAU); g.fill();
    }
  });
  // grass: blades from a tight base, green with dry tips, a shade deeper than the meadow under them
  const tuft = (count, dry) => {
    const cx = cell / 2, base = cell - 6;
    for (let i = 0; i < count; i++) {
      const sx = cx + (rnd() - 0.5) * 50 * k, ex = cx + (rnd() - 0.5) * cell * 0.9, ey = base - cell * (0.45 + 0.5 * rnd());
      const d = dry * rnd();
      blade(sx, base, ex, ey, (rnd() - 0.5) * 40 * k, (2 + 1.5 * rnd()) * k, rgb(0.24 + 0.18 * d, 0.35 + 0.07 * d, 0.096 + 0.06 * d, 0.12));
    }
  };
  inCell(2, () => tuft(70, 0.6));
  // grass in flower: lupine blue, yellow and white heads above the blades
  inCell(3, () => {
    tuft(40, 0.4);
    const colours = [[0.42, 0.40, 0.82], [0.95, 0.80, 0.22], [0.92, 0.92, 0.86]];
    for (let i = 0; i < 26; i++) {
      const c = colours[Math.floor(rnd() * 3)], x = cell / 2 + (rnd() - 0.5) * cell * 0.75, y = cell * (0.08 + 0.45 * rnd());
      blade(x, y + 30 * k, x, y, 0, 2 * k, rgb(0.35, 0.45, 0.15));
      g.fillStyle = rgb(c[0], c[1], c[2], 0.1);
      for (let j = 0; j < 5; j++) { g.beginPath(); g.arc(x + (rnd() - 0.5) * 8 * k, y + j * 4 * k, 4 * k, 0, TAU); g.fill(); }
    }
  });
  return canvas;
}

// ---------------------------------------------------------------------------------------------
// The glider as the pilot sees it. Coordinates are metres from the middle of the control bar:
// x right, y up, z forward.

function frameVertices({ pilot = false } = {}) {
  const out = [];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const push = (p, n, mat, u = 0, v = 0) => out.push(p[0], p[1], p[2], n[0], n[1], n[2], mat, u, v);
  const tube = (a, b, r, mat, sides = 8) => {
    const ax = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const u = unit(cross(ax, Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(ax, u);
    for (let k = 0; k < sides; k++) {
      const a0 = k / sides * TAU, a1 = (k + 1) / sides * TAU;
      const n0 = [0, 1, 2].map(i => u[i] * Math.cos(a0) + v[i] * Math.sin(a0)), n1 = [0, 1, 2].map(i => u[i] * Math.cos(a1) + v[i] * Math.sin(a1));
      const p = (base, n) => [base[0] + n[0] * r, base[1] + n[1] * r, base[2] + n[2] * r];
      push(p(a, n0), n0, mat); push(p(b, n0), n0, mat); push(p(b, n1), n1, mat);
      push(p(a, n0), n0, mat); push(p(b, n1), n1, mat); push(p(a, n1), n1, mat);
    }
  };
  const blob = (c, rx, ry, rz, mat) => {
    const at = (i, j) => {
      const th = i / 8 * TAU, ph = (j / 6 - 0.5) * Math.PI, n = [Math.cos(ph) * Math.cos(th), Math.sin(ph), Math.cos(ph) * Math.sin(th)];
      return [[c[0] + n[0] * rx, c[1] + n[1] * ry, c[2] + n[2] * rz], unit([n[0] / rx, n[1] / ry, n[2] / rz])];
    };
    for (let j = 0; j < 6; j++) {
      for (let i = 0; i < 8; i++) {
        const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        for (const k of [0, 1, 2, 0, 2, 3]) push(q[k][0], q[k][1], mat);
      }
    }
  };
  const W = 0.78, apex = [0, 1.62, -0.42], nose = [0, 1.5, 2.6], tail = [0, 1.62, -2.2];
  tube([-W, 0, 0], [W, 0, 0], 0.017, 0, 10);
  for (const s of [-1, 1]) {
    const tip = [s * 4.6, 1.42, -1.9];
    tube([s * W, 0, 0], apex, 0.021, 0);
    tube([s * 0.5, 0, 0], [s * 0.22, 0, 0], 0.0215, 1, 10);
    blob([s * W, 0, 0], 0.03, 0.03, 0.03, 1);
    tube(nose, tip, 0.036, 1);
    // sail, one panel a side: u runs from the keel to the tip, v from the leading edge back
    const n = [0, -1, 0];
    push(nose, n, 2, 0, 0); push(tip, n, 2, 1, 0); push(tail, n, 2, 0, 1);
  }
  tube(nose, tail, 0.03, 0);
  if (pilot) {
    // prone in the harness behind the bar: head, body and legs, hung from the apex
    blob([0, 0.28, -0.62], 0.13, 0.14, 0.15, 3);
    blob([0, 0.2, -1.3], 0.24, 0.19, 0.62, 3);
    blob([0, 0.18, -2.15], 0.17, 0.13, 0.4, 3);
    tube([0, 0.3, -1.1], apex, 0.012, 4, 4);
    for (const s of [-1, 1]) tube([s * 0.2, 0.28, -0.9], [s * 0.45, 0, 0], 0.05, 3, 6);
  }
  return new Float32Array(out);
}

// ---------------------------------------------------------------------------------------------
// The thermals' birds, the camp and the supply packs.

// A soaring bird seen from below: body, tail, and wings crooked at the wrist. aWing: across, along, out.
function birdVertices() {
  const out = [], tri = (...v) => v.forEach(p => out.push(p[0], p[1], Math.abs(p[0])));
  tri([0, 0.42], [-0.07, -0.12], [0.07, -0.12]);
  tri([-0.05, -0.1], [0.05, -0.1], [0.14, -0.42]); tri([-0.05, -0.1], [0.14, -0.42], [-0.14, -0.42]);
  for (const s of [-1, 1]) {
    const root = [[s * 0.06, 0.14], [s * 0.06, -0.16]], wrist = [[s * 0.5, 0.16], [s * 0.5, -0.12]], tip = [s, -0.06];
    tri(root[0], wrist[0], wrist[1]); tri(root[0], wrist[1], root[1]);
    tri(wrist[0], tip, wrist[1]);
  }
  return new Float32Array(out);
}

// Lit shapes: position, normal, colour and how far the cloth swings. Each face is flat-shaded.
function propVertices(kind) {
  const out = [];
  const face = (pts, color, sway = () => 0) => {
    const [a, b, c] = pts, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
    for (let k = 1; k + 1 < pts.length; k++) for (const q of [pts[0], pts[k], pts[k + 1]]) out.push(...q, n[0] / l, n[1] / l, n[2] / l, ...color, sway(q));
  };
  const box = (x0, y0, z0, x1, y1, z1, color) => {
    const P = (i, j, k) => [i ? x1 : x0, j ? y1 : y0, k ? z1 : z0];
    face([P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)], color); face([P(1, 0, 0), P(0, 0, 0), P(0, 1, 0), P(1, 1, 0)], color);
    face([P(1, 0, 1), P(1, 0, 0), P(1, 1, 0), P(1, 1, 1)], color); face([P(0, 0, 0), P(0, 0, 1), P(0, 1, 1), P(0, 1, 0)], color);
    face([P(0, 1, 1), P(1, 1, 1), P(1, 1, 0), P(0, 1, 0)], color); face([P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)], color);
  };
  if (kind === 'tent') {
    // a ridge tent, 2.4 m long: two sloping sides, a closed back and a dark doorway at the front
    const W = 1.2, H = 1.5, Lh = 1.5, fly = [0.75, 0.24, 0.035], dark = [0.05, 0.035, 0.03];
    for (const s of [-1, 1]) face([[s * W, 0, -Lh], [s * W, 0, Lh], [0, H, Lh], [0, H, -Lh]], fly);
    face([[-W, 0, -Lh], [0, H, -Lh], [W, 0, -Lh]], fly);
    face([[-W, 0, Lh], [W, 0, Lh], [0, H, Lh]], fly);
    face([[-0.55, 0, Lh + 0.01], [0.55, 0, Lh + 0.01], [0, 0.9, Lh + 0.01]], dark);
  } else if (kind === 'flag') {
    // a 7 m pole with a red flag that streams out along +z
    box(-0.05, 0, -0.05, 0.05, 7.2, 0.05, [0.35, 0.35, 0.34]);
    const flag = [0.7, 0.05, 0.03];
    face([[0, 7.1, 0.05], [0, 7.1, 2.2], [0, 5.8, 2.2], [0, 5.8, 0.05]], flag, q => (q[2] / 2.2) ** 1.5);
  } else {
    // a supply pack: an orange bag with a white band round it
    box(-0.32, -0.22, -0.28, 0.32, 0.22, 0.28, [0.62, 0.16, 0.03]);
    box(-0.33, -0.23, -0.06, 0.33, 0.23, 0.06, [0.7, 0.7, 0.68]);
  }
  return new Float32Array(out);
}

// ---------------------------------------------------------------------------------------------

function atmosphere(level) {
  const warm = 1 - smoothstep(22, 55, level.sunEl);
  return {
    sunColor: [3.0, lerp(2.85, 2.5, warm), lerp(2.6, 1.85, warm)],
    zenith: [0.060, 0.165, lerp(0.46, 0.40, warm)],
    horizon: [lerp(0.50, 0.62, warm), lerp(0.63, 0.63, warm), lerp(0.80, 0.66, warm)],
    ambient: [lerp(0.22, 0.25, warm), lerp(0.32, 0.31, warm), lerp(0.50, 0.44, warm)],
    fog: [0.00022 * level.haze, 0.0017, 0, 0.00006],
    exposure: 0.74
  };
}

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const coverage = gl.getParameter(gl.SAMPLES) > 1;
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');

  const prog = {
    terrain: program(gl, GLSL.TERRAIN_VS, GLSL.TERRAIN_FS, ['uNoise', 'uLightmap']),
    sky: program(gl, GLSL.SKY_VS, GLSL.SKY_FS, ['uNoise']),
    trunk: program(gl, GLSL.TRUNK_VS, GLSL.TRUNK_FS, ['uNoise']),
    crown: program(gl, GLSL.CROWN_VS, GLSL.CROWN_FS, ['uFoliage']),
    frame: program(gl, GLSL.FRAME_VS, GLSL.FRAME_FS),
    rock: program(gl, GLSL.ROCK_VS, GLSL.ROCK_FS, ['uNoise']),
    log: program(gl, GLSL.LOG_VS, GLSL.TRUNK_FS, ['uNoise']),
    plant: program(gl, GLSL.PLANT_VS, GLSL.PLANT_FS, ['uPlants']),
    bird: program(gl, GLSL.BIRD_VS, GLSL.BIRD_FS),
    mote: program(gl, GLSL.MOTE_VS, GLSL.MOTE_FS),
    prop: program(gl, GLSL.PROP_VS, GLSL.PROP_FS),
    ghost: program(gl, GLSL.GHOST_VS, GLSL.GHOST_FS),
    glow: program(gl, GLSL.GLOW_VS, GLSL.GLOW_FS)
  };

  // --- textures shared by every level
  const noiseTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, noiseTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noisePixels(256));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));

  const foliageTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, foliageTex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, foliageCanvas(512));
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const plantTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, plantTex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, plantCanvas(512));
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // --- meshes shared by every level
  const coverMeshes = {
    rocks: { data: rockVertices(), size: 3, attribs: 2 },
    logs: { data: logVertices(12), size: 4, attribs: 3 },
    plants: { data: plantVertices(), size: 4, attribs: 2 }
  };
  for (const mesh of Object.values(coverMeshes)) { mesh.buffer = buffer(gl, gl.ARRAY_BUFFER, mesh.data); mesh.count = mesh.data.length / mesh.size; }

  const instanceBuffer = gl.createBuffer();
  const instanced = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
    for (let a = 4; a <= 6; a++) { gl.enableVertexAttribArray(a); gl.vertexAttribDivisor(a, 1); }
  };
  const pointInstances = first => {
    const stride = INSTANCE_FLOATS * 4, base = first * stride;
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
    for (let a = 0; a < 3; a++) gl.vertexAttribPointer(4 + a, 4, gl.FLOAT, false, stride, base + a * 16);
  };

  const skyVAO = gl.createVertexArray();
  gl.bindVertexArray(skyVAO);
  buffer(gl, gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]));
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const trunkMesh = [[0, 0.012, 0.035, 0.08, 0.2, 0.45, 0.72, 1], 10], trunkFarMesh = [[0, 0.045, 0.4, 1], 5];
  const trunks = [trunkMesh, trunkFarMesh].map(([rings, sides]) => {
    const vao = gl.createVertexArray(), data = trunkVertices(rings, sides);
    gl.bindVertexArray(vao);
    buffer(gl, gl.ARRAY_BUFFER, data);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    instanced();
    return { vao, count: data.length / 2 };
  });
  // crowns[bucket]: buckets 0..6 are the full crowns by kind of tree, 7..13 the distant ones
  const crowns = [false, true].flatMap(far => TREE_ARCHETYPES.map(arch => {
    const vao = gl.createVertexArray(), data = crownVertices(crownSprites(arch, far));
    gl.bindVertexArray(vao);
    buffer(gl, gl.ARRAY_BUFFER, data);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 36, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 36, 20);
    instanced();
    return { vao, count: data.length / 9 };
  }));
  const BUCKETS = crowns.length, KINDS = TREE_ARCHETYPES.length;

  const frameVAO = gl.createVertexArray(), frameData = frameVertices();
  gl.bindVertexArray(frameVAO);
  buffer(gl, gl.ARRAY_BUFFER, frameData);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);

  const ghostVAO = gl.createVertexArray(), ghostData = frameVertices({ pilot: true });
  gl.bindVertexArray(ghostVAO);
  buffer(gl, gl.ARRAY_BUFFER, ghostData);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);

  // birds and props: one mesh each, with their instances streamed in every frame
  const propBuffer = gl.createBuffer();
  const birdVAO = gl.createVertexArray(), birdData = birdVertices();
  gl.bindVertexArray(birdVAO);
  buffer(gl, gl.ARRAY_BUFFER, birdData);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, propBuffer);
  for (const a of [4, 5]) { gl.enableVertexAttribArray(a); gl.vertexAttribDivisor(a, 1); gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 32, (a - 4) * 16); }
  const props = Object.fromEntries(['tent', 'flag', 'pack'].map(kind => {
    const vao = gl.createVertexArray(), data = propVertices(kind);
    gl.bindVertexArray(vao);
    buffer(gl, gl.ARRAY_BUFFER, data);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
    gl.bindBuffer(gl.ARRAY_BUFFER, propBuffer);
    for (const a of [4, 5]) { gl.enableVertexAttribArray(a); gl.vertexAttribDivisor(a, 1); gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 32, (a - 4) * 16); }
    return [kind, { vao, count: data.length / 10 }];
  }));
  const moteVAO = gl.createVertexArray();
  gl.bindVertexArray(null);
  const MOTES = 260;

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0.6, 0.7, 0.82, 1);

  let lv = null;                      // everything that belongs to the current level
  let inSea = false;                  // the sea has a picture of its own
  const sea = createSeaRenderer(gl, { program, buffer, noiseTex, screenVAO: skyVAO });
  const cam = { R: [1, 0, 0], U: [0, 1, 0], F: [0, 0, 1], eye: [0, 0, 0], fx: 1, fy: 1 };
  const viewProj = new Float32Array(16);
  let shade = 1;

  /**
   * Ground cover of one kind for one level: instances sorted into square chunks row by row, in one buffer
   * that never changes. Each frame draws the runs of neighbouring chunks that are in view.
   */
  function coverLayer(name, data, stride, count, world) {
    const { cell, reach } = COVER[name], mesh = coverMeshes[name], b = world.bounds;
    const x0 = -b.halfX, z0 = b.zMin - 40, w = Math.ceil(2 * b.halfX / cell) + 1, h = Math.ceil((b.zMax + 700 - z0) / cell) + 1;
    const start = new Int32Array(w * h + 1), of = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      of[i] = clamp(Math.floor((data[i * stride + 2] - z0) / cell), 0, h - 1) * w + clamp(Math.floor((data[i * stride] - x0) / cell), 0, w - 1);
      start[of[i] + 1]++;
    }
    for (let i = 0; i < w * h; i++) start[i + 1] += start[i];
    const sorted = new Float32Array(Math.max(count, 1) * stride), fill = start.slice(0, w * h);
    for (let i = 0; i < count; i++) sorted.set(data.subarray(i * stride, (i + 1) * stride), fill[of[i]]++ * stride);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, mesh.size, gl.FLOAT, false, 0, 0);
    const instances = buffer(gl, gl.ARRAY_BUFFER, sorted);
    for (let a = 0; a < mesh.attribs; a++) { gl.enableVertexAttribArray(4 + a); gl.vertexAttribDivisor(4 + a, 1); }
    gl.bindVertexArray(null);
    // how far a piece can reach out of its chunk: half a log's length, or a little more than a boulder's or a plant's size
    let margin = 0;
    const extent = name === 'logs' ? 0.5 : 1.6;
    for (let i = 0; i < count; i++) margin = Math.max(margin, data[i * stride + 4] * extent);
    return { name, vao, instances, mesh, stride, start, w, h, cell, x0, z0, reach, margin: margin + cell * 0.72, runs: [] };
  }

  // The runs of chunks within reach and inside the view's wedge on the ground.
  function coverRuns(layer, view, reach, tanLimit) {
    const { w, h, cell, x0, z0, start, margin, runs } = layer;
    runs.length = 0;
    const ex = view.x, ez = view.z, fx = Math.sin(view.yaw), fz = Math.cos(view.yaw);
    const i0 = Math.max(0, Math.floor((ex - reach - x0) / cell)), i1 = Math.min(w - 1, Math.floor((ex + reach - x0) / cell));
    const j0 = Math.max(0, Math.floor((ez - reach - z0) / cell)), j1 = Math.min(h - 1, Math.floor((ez + reach - z0) / cell));
    for (let j = j0; j <= j1; j++) {
      let first = -1, end = -1;
      for (let i = i0; i <= i1 + 1; i++) {
        let seen = false;
        if (i <= i1) {
          const dx = x0 + (i + 0.5) * cell - ex, dz = z0 + (j + 0.5) * cell - ez, f = dx * fx + dz * fz;
          seen = Math.hypot(dx, dz) - margin < reach && f > -margin - 12 && Math.abs(dx * fz - dz * fx) - margin < (f + margin + 12) * tanLimit;
        }
        const c = j * w + i;
        if (seen) { if (first < 0) first = start[c]; end = start[c + 1]; }
        else if (first >= 0) { if (end > first) runs.push(first, end - first); first = -1; }
      }
    }
    return runs;
  }

  const stats = { rocks: 0, logs: 0, plants: 0, trees: 0 };
  function drawCover(layer, pr, view, reach, tanLimit) {
    const runs = coverRuns(layer, view, reach, tanLimit);
    stats[layer.name] = 0;
    for (let r = 1; r < runs.length; r += 2) stats[layer.name] += runs[r];
    if (!runs.length) return;
    gl.uniform1f(pr.u('uReach'), reach);
    gl.bindVertexArray(layer.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.instances);
    const bytes = layer.stride * 4;
    for (let r = 0; r < runs.length; r += 2) {
      for (let a = 0; a < layer.mesh.attribs; a++) gl.vertexAttribPointer(4 + a, 4, gl.FLOAT, false, bytes, runs[r] * bytes + a * 16);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, layer.mesh.count, runs[r + 1]);
    }
  }

  function setWorld(world) {
    inSea = !!world.sea;
    if (inSea) { sea.setWorld(world); return; }
    sea.dispose();
    if (lv) {
      gl.deleteVertexArray(lv.vao);
      for (const b of lv.buffers) gl.deleteBuffer(b);
      gl.deleteTexture(lv.lightmap);
      for (const layer of lv.cover) { gl.deleteVertexArray(layer.vao); gl.deleteBuffer(layer.instances); }
    }
    const { nx, nz, xs, zs, h, normals, light } = world.grid, n = nx * nz, zH = world.derived.zH;
    // per vertex: position; the water (x from its middle, half-width), the creek's drift and bend; the channel
    // (x from its middle, half-width)
    const pos = new Float32Array(n * 9), R = world.river;
    for (let j = 0, k = 0; j < nz; j++) {
      const z = zs[j], cx = R.cx(z), half = R.half(z) * smoothstep(zH + 8, zH + 46, z), wx = R.waterX(z), wHalf = R.waterHalf(z);
      const drift = R.drift(z), bend = R.bend(z);
      for (let i = 0; i < nx; i++, k++) {
        const o = k * 9;
        pos[o] = xs[i]; pos[o + 1] = h[k]; pos[o + 2] = z;
        pos[o + 3] = half > 0 ? xs[i] - wx : 1e4; pos[o + 4] = wHalf; pos[o + 5] = drift; pos[o + 6] = bend;
        pos[o + 7] = half > 0 ? xs[i] - cx : 1e4; pos[o + 8] = half;
      }
    }
    const index = new Uint32Array((nx - 1) * (nz - 1) * 6);
    for (let j = 0, o = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, e = c + 1;
        // the same diagonal the collision code uses: the one whose ends are closer in height
        if (Math.abs(h[b] - h[c]) <= Math.abs(h[a] - h[e])) { index[o++] = a; index[o++] = b; index[o++] = c; index[o++] = b; index[o++] = e; index[o++] = c; }
        else { index[o++] = a; index[o++] = b; index[o++] = e; index[o++] = a; index[o++] = e; index[o++] = c; }
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffers = [buffer(gl, gl.ARRAY_BUFFER, pos)];
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 36, 12);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 36, 28);
    buffers.push(buffer(gl, gl.ARRAY_BUFFER, normals));
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 0, 0);
    buffers.push(buffer(gl, gl.ARRAY_BUFFER, light));
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    buffers.push(buffer(gl, gl.ELEMENT_ARRAY_BUFFER, index));
    gl.bindVertexArray(null);

    const lm = world.lightmap, lightmap = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, lightmap);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, lm.w, lm.h, 0, gl.RG, gl.UNSIGNED_BYTE, lm.data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // trees, already in the layout the shaders read
    const count = world.treeCount, T = world.trees;
    const inst = new Float32Array(count * INSTANCE_FLOATS), kind = new Uint8Array(count), type = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      const s = i * TREE_STRIDE, o = i * INSTANCE_FLOATS;
      type[i] = T[s + 6]; kind[i] = archetypeIndex(T[s + 6], T[s + 7]);
      inst[o] = T[s]; inst[o + 1] = T[s + 1]; inst[o + 2] = T[s + 2]; inst[o + 3] = T[s + 8];
      inst[o + 4] = T[s + 3]; inst[o + 5] = T[s + 5]; inst[o + 6] = T[s + 9]; inst[o + 7] = T[s + 10];
      inst[o + 8] = TREE_ARCHETYPES[kind[i]].crownBase; inst[o + 9] = T[s + 11]; inst[o + 10] = T[s + 6]; inst[o + 11] = T[s + 4];
    }
    const cover = [
      coverLayer('rocks', world.rocks, ROCK_STRIDE, world.rockCount, world),
      coverLayer('logs', world.logs, LOG_STRIDE, world.logCount, world),
      coverLayer('plants', world.plants, PLANT_STRIDE, world.plantCount, world)
    ];
    lv = {
      world, vao, buffers, lightmap, cover, indexCount: index.length, air: atmosphere(world.level),
      rect: [lm.x0, lm.z0, 1 / (lm.w * lm.res), 1 / (lm.h * lm.res)],
      lines: world.lines ? [world.lines.snow, world.lines.tree] : [world.derived.startH + 760, world.derived.startH + 520],
      biome: world.biome === 'alpine' ? [1, 90, 120, 0] : [0, 320, 420, 0],
      lake: world.lake ? [world.lake.x, world.lake.z, world.lake.rx, world.lake.rz] : [0, 0, 0, 0],
      lakeB: world.lake ? [world.lake.a, world.lake.b, 0, 0] : [0, 0, 0, 0],
      birds: birdsFor(world), camps: campProps(world),
      count, inst, kind, type, bucket: new Uint8Array(count), order: new Uint32Array(count), distance: new Float32Array(count),
      draw: new Float32Array(count * INSTANCE_FLOATS), counts: new Int32Array(BUCKETS), first: new Int32Array(BUCKETS + 1), fill: new Int32Array(BUCKETS)
    };
    shade = 1;
  }

  // Five or six birds in each thermal, circling the same way at different heights.
  function birdsFor(world) {
    const out = [], rnd = mulberry32(911);
    (world.thermals || []).forEach((th, k) => {
      const dir = k % 2 ? 1 : -1, n = 5 + (k % 2);
      for (let i = 0; i < n; i++) {
        out.push(th.x, th.base, th.z, 16 + 18 * rnd(), i / n * TAU + rnd(), dir, (th.top - th.base) * (0.3 + 0.6 * rnd()), 1.7 + 0.5 * rnd());
      }
    });
    return new Float32Array(out);
  }
  // Two tents and a flag beside each camp's drop zone.
  function campProps(world) {
    const tents = [], flags = [];
    for (const c of world.camps || []) {
      const away = c.x > world.line.x(c.z) ? 1 : -1;
      for (const [dx, dz, yaw, tint] of [[c.r + 6, -3, 2.1, [1, 1, 1]], [c.r + 9.5, 4, 2.6, [0.9, 1.9, 1.4]]]) {
        const x = c.x + away * dx, z = c.z + dz;
        tents.push(x, world.heightAt(x, z), z, yaw * away, ...tint, 0);
      }
      const fx = c.x - away * (c.r + 3), fz = c.z - 2;
      flags.push(fx, world.heightAt(fx, fz) - 0.2, fz, 0, 1, 1, 1, 0);
    }
    return { tents: new Float32Array(tents), flags: new Float32Array(flags) };
  }
  function drawProps(kind, data) {
    if (!data.length) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, propBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(kind === 'bird' ? birdVAO : props[kind].vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, kind === 'bird' ? birdData.length / 3 : props[kind].count, data.length / 8);
  }

  function common(pr) {
    const a = lv.air, sun = lv.world.sun;
    gl.useProgram(pr.p);
    gl.uniform3f(pr.u('uEye'), cam.eye[0], cam.eye[1], cam.eye[2]);
    gl.uniform3f(pr.u('uSun'), sun[0], sun[1], sun[2]);
    gl.uniform3fv(pr.u('uSunColor'), a.sunColor);
    gl.uniform3fv(pr.u('uZenith'), a.zenith);
    gl.uniform3fv(pr.u('uHorizon'), a.horizon);
    gl.uniform3fv(pr.u('uAmbient'), a.ambient);
    gl.uniform4fv(pr.u('uFog'), a.fog);
    gl.uniform1f(pr.u('uExposure'), a.exposure);
    gl.uniformMatrix4fv(pr.u('uViewProj'), false, viewProj);
  }

  // Sorts the trees in view into buckets, nearest first, and loads them as instances.
  function loadTrees(view, tanLimit) {
    const { inst, kind, type, bucket, order, distance, counts, first, fill, draw, count } = lv;
    const ex = view.x, ez = view.z, fx = Math.sin(view.yaw), fz = Math.cos(view.yaw);
    let near = 0;
    counts.fill(0);
    for (let i = 0; i < count; i++) {
      const o = i * INSTANCE_FLOATS, dx = inst[o] - ex, dz = inst[o + 2] - ez, f = dx * fx + dz * fz, R = inst[o + 5] + 6;
      let b = 255;
      if (f > -R - 12 && Math.abs(dx * fz - dz * fx) - R < (f + R + 12) * tanLimit) {
        const d = Math.sqrt(dx * dx + dz * dz), ty = type[i];
        if (d < LAST_TREES[ty]) {
          if (d < NEAR_TREES[ty]) { b = kind[i]; order[near++] = i; distance[i] = d; } else b = KINDS + kind[i];
          counts[b]++;
        }
      }
      bucket[i] = b;
    }
    order.subarray(0, near).sort((p, q) => distance[p] - distance[q]);
    first[0] = 0;
    for (let b = 0; b < BUCKETS; b++) { first[b + 1] = first[b] + counts[b]; fill[b] = first[b]; }
    const put = i => {
      const src = i * INSTANCE_FLOATS, dst = fill[bucket[i]]++ * INSTANCE_FLOATS;
      for (let k = 0; k < INSTANCE_FLOATS; k++) draw[dst + k] = inst[src + k];
    };
    for (let k = 0; k < near; k++) put(order[k]);
    for (let i = 0; i < count; i++) if (bucket[i] >= KINDS && bucket[i] !== 255) put(i);
    const total = first[BUCKETS];
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, draw.subarray(0, total * INSTANCE_FLOATS), gl.DYNAMIC_DRAW);
    return { near: first[KINDS], total };
  }

  /**
   * view: { x, y, z, yaw, pitch, roll, fov (vertical, radians), time, glow,
   *         frame: { roll, x, y, z, stretch } or null }
   */
  function render(view) {
    if ((!lv && !inSea) || gl.isContextLost()) return;
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, aspect = W / H;
    const NEAR = inSea ? SEA_NEAR : LAND_NEAR, FAR = inSea ? SEA_FAR : LAND_FAR;
    const tanV = Math.tan(view.fov / 2), fy = 1 / tanV, fx = fy / aspect;

    // camera basis
    const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch), cyw = Math.cos(view.yaw), syw = Math.sin(view.yaw);
    const F = [syw * cp, sp, cyw * cp], R0 = [cyw, 0, -syw];
    const U0 = [F[1] * R0[2] - F[2] * R0[1], F[2] * R0[0] - F[0] * R0[2], F[0] * R0[1] - F[1] * R0[0]];
    const cr = Math.cos(view.roll), sr = Math.sin(view.roll);
    const R = [R0[0] * cr - U0[0] * sr, R0[1] * cr - U0[1] * sr, R0[2] * cr - U0[2] * sr];
    const U = [U0[0] * cr + R0[0] * sr, U0[1] * cr + R0[1] * sr, U0[2] * cr + R0[2] * sr];
    const eye = [view.x, view.y, view.z], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const A = (FAR + NEAR) / (FAR - NEAR), B = -2 * FAR * NEAR / (FAR - NEAR);
    const m = viewProj, eR = dot(R, eye), eU = dot(U, eye), eF = dot(F, eye);
    m[0] = R[0] * fx; m[4] = R[1] * fx; m[8] = R[2] * fx; m[12] = -eR * fx;
    m[1] = U[0] * fy; m[5] = U[1] * fy; m[9] = U[2] * fy; m[13] = -eU * fy;
    m[2] = F[0] * A; m[6] = F[1] * A; m[10] = F[2] * A; m[14] = -eF * A + B;
    m[3] = F[0]; m[7] = F[1]; m[11] = F[2]; m[15] = -eF;
    Object.assign(cam, { R, U, F, eye, fx, fy });
    if (inSea) { sea.render(view, { viewProj, eye, R, U, F, fx, fy, W, H }); return; }
    const world = lv.world, sun = world.sun;

    gl.viewport(0, 0, W, H);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // the glider's own shadow on the ground
    const drop = h => Math.max(0, view.y - 1.2 - h);
    let agl = drop(world.heightAt(view.x, view.z)), sx = view.x, sz = view.z;
    for (let pass = 0; pass < 2; pass++) {
      sx = view.x - sun[0] / sun[1] * agl; sz = view.z - sun[2] / sun[1] * agl;
      agl = drop(world.heightAt(sx, sz));
    }
    const lit = world.sunVisible(view.x, view.y, view.z, 18);
    shade += (lit - shade) * 0.2;

    // --- terrain
    const tanLimit = Math.max(tanV, tanV * aspect) * 1.25 + 0.2, detail = 0.55 + 0.45 * clamp(view.detail ?? 1, 0, 1);
    let pr = prog.terrain;
    common(pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lv.lightmap);
    gl.uniform4fv(pr.u('uLightmapRect'), lv.rect);
    gl.uniform4f(pr.u('uLZ'), world.lz.x, world.lz.z, world.lz.r, view.glow || 0);
    gl.uniform4f(pr.u('uShadow'), sx, sz, view.shadowYaw ?? view.yaw, 0.14 + 0.03 * agl);
    gl.uniform1f(pr.u('uShadowStrength'), view.frame ? 0.85 * (1 - smoothstep(30, 120, agl)) * shade : 0);
    gl.uniform1f(pr.u('uTime'), view.time);
    gl.uniform2fv(pr.u('uLines'), lv.lines);
    gl.uniform4fv(pr.u('uBiome'), lv.biome);
    gl.uniform4fv(pr.u('uLake'), lv.lake);
    gl.uniform4fv(pr.u('uLakeB'), lv.lakeB);
    const camp = (world.camps || [])[0];
    gl.uniform4f(pr.u('uCamp'), camp ? camp.x : 0, camp ? camp.z : 0, camp ? camp.r : 0, 0);
    gl.uniform1f(pr.u('uUnder'), COVER.plants.reach * detail);
    gl.bindVertexArray(lv.vao);
    gl.drawElements(gl.TRIANGLES, lv.indexCount, gl.UNSIGNED_INT, 0);

    // --- boulders and fallen logs
    const [rocks, logs, plants] = lv.cover;
    pr = prog.rock;
    common(pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    drawCover(rocks, pr, view, rocks.reach * detail, tanLimit);
    pr = prog.log;
    common(pr);
    drawCover(logs, pr, view, logs.reach * detail, tanLimit);

    // --- trees
    const trees = loadTrees(view, tanLimit);
    stats.trees = trees.total;
    if (trees.total) {
      pr = prog.trunk;
      common(pr);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
      for (let far = 0; far < 2; far++) {
        const from = far ? trees.near : 0, n = far ? trees.total - trees.near : trees.near;
        if (!n) continue;
        gl.bindVertexArray(trunks[far].vao);
        pointInstances(from);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, trunks[far].count, n);
      }
      pr = prog.crown;
      common(pr);
      gl.bindTexture(gl.TEXTURE_2D, foliageTex);
      gl.uniform1f(pr.u('uCoverage'), coverage ? 1 : 0);
      if (coverage) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      for (let b = 0; b < BUCKETS; b++) {
        if (!lv.counts[b]) continue;
        gl.bindVertexArray(crowns[b].vao);
        pointInstances(lv.first[b]);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, crowns[b].count, lv.counts[b]);
      }
      if (coverage) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }

    // --- undergrowth
    pr = prog.plant;
    common(pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, plantTex);
    gl.uniform1f(pr.u('uCoverage'), coverage ? 1 : 0);
    gl.uniform1f(pr.u('uTime'), view.time);
    if (coverage) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    drawCover(plants, pr, view, plants.reach * detail, tanLimit);
    if (coverage) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

    // --- birds in the thermals, the camp, and supply packs in the air or on the ground
    if (lv.birds.length) {
      pr = prog.bird;
      common(pr);
      gl.uniform1f(pr.u('uTime'), view.time);
      drawProps('bird', lv.birds);
    }
    if (lv.camps.tents.length || (view.packs && view.packs.length)) {
      pr = prog.prop;
      common(pr);
      gl.uniform1f(pr.u('uTime'), view.time);
      drawProps('tent', lv.camps.tents);
      drawProps('flag', lv.camps.flags);
      if (view.packs && view.packs.length) {
        const packs = new Float32Array(view.packs.length * 8);
        view.packs.forEach((q, i) => packs.set([q.x, q.y + (q.done ? 0.2 : 0), q.z, q.spin, 1, 1, 1, q.done ? 0 : q.t * 4.5], i * 8));
        drawProps('pack', packs);
      }
    }

    // --- sky
    pr = prog.sky;
    common(pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.uniform3f(pr.u('uCamR'), R[0] * tanV * aspect, R[1] * tanV * aspect, R[2] * tanV * aspect);
    gl.uniform3f(pr.u('uCamU'), U[0] * tanV, U[1] * tanV, U[2] * tanV);
    gl.uniform3f(pr.u('uCamF'), F[0], F[1], F[2]);
    gl.uniform1f(pr.u('uTime'), view.time);
    gl.bindVertexArray(skyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // --- see-through things: the motes in the rising air, then the ghost
    const thermals = world.thermals || [];
    if (thermals.length) {
      pr = prog.mote;
      common(pr);
      gl.uniform1f(pr.u('uTime'), view.time);
      gl.uniform1f(pr.u('uPixels'), fy * H / 2);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      gl.bindVertexArray(moteVAO);
      for (const th of thermals) {
        if (Math.hypot(th.x - view.x, th.z - view.z) > 1000) continue;
        gl.uniform4f(pr.u('uThermal'), th.x, th.base, th.z, th.r);
        gl.uniform1f(pr.u('uTop'), th.top);
        gl.drawArrays(gl.POINTS, 0, MOTES);
      }
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    const g = view.ghost;
    if (g) {
      const d = Math.hypot(g.x - view.x, g.y - view.y, g.z - view.z), fade = smoothstep(5, 14, d);
      if (fade > 0) {
        pr = prog.ghost;
        common(pr);
        // the ghost's own frame: heading, then the climb or dive, then the bank
        const ch = Math.cos(g.psi), sh = Math.sin(g.psi), cg = Math.cos(g.gamma), sg = Math.sin(g.gamma), cb = Math.cos(g.phi), sb = Math.sin(g.phi);
        const fwd = [sh * cg, sg, ch * cg], r0 = [ch, 0, -sh], u0 = [-sh * sg, cg, -ch * sg];
        const right = r0.map((v, i) => v * cb - u0[i] * sb), up = u0.map((v, i) => v * cb + r0[i] * sb);
        gl.uniform3f(pr.u('uAt'), g.x, g.y, g.z);
        gl.uniform3fv(pr.u('uRight'), right);
        gl.uniform3fv(pr.u('uUp'), up);
        gl.uniform3fv(pr.u('uFwd'), fwd);
        gl.uniform3f(pr.u('uShift'), 0, -0.3, 0.7);
        gl.uniform1f(pr.u('uFade'), fade);
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
        gl.bindVertexArray(ghostVAO);
        gl.drawArrays(gl.TRIANGLES, 0, ghostData.length / 9);
        pr = prog.glow;
        common(pr);
        gl.uniform3f(pr.u('uAt'), g.x + up[0] * 0.8, g.y + up[1] * 0.8, g.z + up[2] * 0.8);
        gl.uniform1f(pr.u('uPixels'), fy * H / 2);
        gl.uniform1f(pr.u('uFade'), fade);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.bindVertexArray(moteVAO);
        gl.drawArrays(gl.POINTS, 0, 1);
        gl.depthMask(true); gl.disable(gl.BLEND);
      }
    }

    // --- the glider around the pilot
    if (view.frame) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      pr = prog.frame;
      gl.useProgram(pr.p);
      const n = 0.05, f = 40, a = lv.air;
      gl.uniform4f(pr.u('uProj'), fx, fy, (f + n) / (f - n), -2 * f * n / (f - n));
      gl.uniform4f(pr.u('uPose'), view.frame.x, view.frame.y, view.frame.z, view.frame.roll);
      gl.uniform1f(pr.u('uStretch'), view.frame.stretch || 1);
      gl.uniform3f(pr.u('uSunView'), dot(sun, R), dot(sun, U), dot(sun, F));
      gl.uniform3fv(pr.u('uSunColor'), a.sunColor);
      gl.uniform3fv(pr.u('uAmbient'), a.ambient);
      gl.uniform1f(pr.u('uExposure'), a.exposure);
      gl.uniform1f(pr.u('uShade'), shade);
      gl.bindVertexArray(frameVAO);
      gl.drawArrays(gl.TRIANGLES, 0, frameData.length / 9);
    }
    gl.bindVertexArray(null);
  }

  /** Where a point in the world falls on screen: x and y from -1 to 1, and whether it is in front. */
  function project(x, y, z) {
    const d = [x - cam.eye[0], y - cam.eye[1], z - cam.eye[2]];
    const depth = d[0] * cam.F[0] + d[1] * cam.F[1] + d[2] * cam.F[2];
    const w = Math.max(Math.abs(depth), 1e-3);
    return {
      x: (d[0] * cam.R[0] + d[1] * cam.R[1] + d[2] * cam.R[2]) * cam.fx / w,
      y: (d[0] * cam.U[0] + d[1] * cam.U[1] + d[2] * cam.U[2]) * cam.fy / w,
      front: depth > 0
    };
  }

  return { gl, canvas, setWorld, render, project, stats, get lost() { return gl.isContextLost(); } };
}
