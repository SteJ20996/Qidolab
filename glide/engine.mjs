// Don't Land Butt-First: world generation and flight model.
// No DOM and no WebGL here. The browser game and the Node checks run this same code.
//
// World axes: x to the pilot's right when facing down the canyon, y up, z down the canyon.
// Heights are metres above the landing zone. Heading 0 looks along +z; a positive heading or
// bank is a right turn.

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const G = 9.81;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smax = (a, b, k) => { const h = clamp(0.5 + 0.5 * (a - b) / k, 0, 1); return lerp(b, a, h) + k * h * (1 - h); };

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Noise

export function makeNoise(seed) {
  const rnd = mulberry32(seed);
  const perm = new Uint8Array(514), gx = new Float32Array(256), gz = new Float32Array(256);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
  for (let i = 0; i < 514; i++) perm[i] = p[i & 255];
  for (let i = 0; i < 256; i++) { const a = rnd() * TAU; gx[i] = Math.cos(a); gz[i] = Math.sin(a); }
  function noise(x, z) {
    const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = zf * zf * zf * (zf * (zf * 6 - 15) + 10);
    const X = xi & 255, Z = zi & 255;
    const a = perm[X + perm[Z]], b = perm[X + 1 + perm[Z]], c = perm[X + perm[Z + 1]], d = perm[X + 1 + perm[Z + 1]];
    const n00 = gx[a] * xf + gz[a] * zf, n10 = gx[b] * (xf - 1) + gz[b] * zf;
    const n01 = gx[c] * xf + gz[c] * (zf - 1), n11 = gx[d] * (xf - 1) + gz[d] * (zf - 1);
    const top = n00 + (n10 - n00) * u, bottom = n01 + (n11 - n01) * u;
    return (top + (bottom - top) * v) * 1.5;
  }
  // `cell` is the local mesh spacing: octaves the mesh cannot carry are faded out.
  function fbm(x, z, wavelength, octaves, cell = 0) {
    let sum = 0, amp = 1, wl = wavelength;
    for (let o = 0; o < octaves; o++) {
      const keep = cell > 0 ? smoothstep(1.6 * cell, 4 * cell, wl) : 1;
      if (keep <= 0) break;
      sum += amp * keep * noise(x / wl + o * 19.7, z / wl - o * 7.3);
      amp *= 0.5; wl *= 0.5;
    }
    return sum / (2 - Math.pow(0.5, octaves - 1));
  }
  function ridged(x, z, wavelength, octaves, cell = 0) {
    let sum = 0, amp = 1, wl = wavelength, prev = 1;
    for (let o = 0; o < octaves; o++) {
      const keep = cell > 0 ? smoothstep(1.6 * cell, 4 * cell, wl) : 1;
      if (keep <= 0) break;
      let n = 1 - Math.abs(noise(x / wl - o * 11.3, z / wl + o * 5.9));
      n *= n;
      sum += amp * keep * n * prev;
      prev = n; amp *= 0.5; wl *= 0.5;
    }
    return sum / (2 - Math.pow(0.5, octaves - 1));
  }
  return { noise, fbm, ridged };
}

// ---------------------------------------------------------------------------------------------
// Glider and rules

export const GLIDER = {
  trim: 14.0,          // hands-off airspeed, m/s
  vDive: 30.0,         // airspeed the glider heads for with the nose fully down
  vSlow: 10.2,         // ... with the nose fully up
  vBrake: 8.5,         // ... with the brake fully on
  vBrakePull: 6.9,     // brake and nose up together: below the stall
  stall: 7.6,          // 1 g stall speed
  polarA: 3.893e-4,    // sink = A v^3 + C n^2 / v  (best glide 7.6 at 13 m/s)
  polarC: 11.12,
  mush: 2.2,           // extra sink close to the stall
  bankMax: 61 * DEG,
  diveMax: 28 * DEG,
  zoomMax: 14 * DEG,
  body: 1.5,           // collision radius of the pilot against trees
  feet: 1.3,           // pilot reference point above the lowest point of the harness
  eyeStand: 1.7,
  halfSpan: 4.3,
  wingUp: 0.55
};

export const LIMITS = {
  touchSpeed: 40 / 3.6,    // m/s over the ground: 40 km/h
  touchSink: 3.0,          // m/s into the ground
  touchAngle: 20 * DEG,
  touchBank: 26 * DEG,
  hard: 5.0,               // m/s into the ground: a crash rather than a landing
  slope: 30 * DEG,
  stallWarn: 1.10,         // the warning starts 10% above the stall: a straight, fully braked glide (8.5 m/s) stays clear of it
  speedWarn: 25.0,
  speedMax: 28.5,
  sinkWarn: 9.0,
  sinkMax: 13.0,
  loadWarn: 1.55,          // about 50 degrees of bank
  loadMax: 1.74,           // about 55 degrees
  nearRange: 6.0,
  gate: 150                // distance from the landing zone where remaining height is measured
};

export const SCORE = {
  landing: 500, heightPerMetre: 6, heightFloor: 15, heightMax: 500, speedMax: 300, softMax: 200,
  dropMax: 400, dropMin: 100, dropReach: 15,       // a supply pack: 400 at the middle of the target, 100 at its edge, nothing past it
  gate: 150, gateMissed: -100                      // each stone gate flown through, or missed
};

// Rising air: a thermal is a column `radius` metres wide with `strength` m/s at its core, fading towards its top.
export const THERMAL = { radius: 62, strength: 6.0, sinkRing: 0.9, ringWidth: 0.45 };
// A supply pack: a canvas bag with a little drag.
export const PACK = { drag: 0.018, below: 1.6 };

// Chapter 1 is the canyon (levels 1 to 5, one after another). Chapter 2 is the high country: it opens once
// level `after` is landed, and brings rising air, a supply drop and a line of stone gates.
export const LEVELS = [
  { id: 1, chapter: 1, key: 'meadow', course: 550, drop: 102, glide: 5.6, lzRadius: 30, seed: 4101, meander: 0.20, gorge: 0.0,
    groveStart: 0.36, clearGrove: 32, clearMeadow: 30, groveWidth: 150, density: 0.30, gorgeTrees: 0.10, clump: 0.80,
    lane: 30, weave: 0.16, gates: 2, gateGap: 9.5, wind: null, sunAz: 128, sunEl: 40, haze: 1.0, star2: 1000, star3: 1300 },
  { id: 2, chapter: 1, key: 'creek', course: 900, drop: 158, glide: 5.9, lzRadius: 24, seed: 4202, meander: 0.50, gorge: 0.45,
    groveStart: 0.37, clearGrove: 34, clearMeadow: 30, groveWidth: 140, density: 0.55, gorgeTrees: 0.14, clump: 0.50,
    lane: 24, weave: 0.42, gates: 4, gateGap: 8.0, wind: null, sunAz: 216, sunEl: 47, haze: 0.9, star2: 1100, star3: 1600 },
  { id: 3, chapter: 1, key: 'grove', course: 1100, drop: 203, glide: 6.1, lzRadius: 19, seed: 4303, meander: 0.70, gorge: 0.65,
    groveStart: 0.36, clearGrove: 35, clearMeadow: 30, groveWidth: 150, density: 0.80, gorgeTrees: 0.16, clump: 0.25,
    lane: 20, weave: 0.66, gates: 6, gateGap: 7.0, wind: null, sunAz: 150, sunEl: 55, haze: 1.0, star2: 1200, star3: 1900 },
  { id: 4, chapter: 1, key: 'narrows', course: 1500, drop: 273, glide: 6.3, lzRadius: 15, seed: 4404, meander: 0.88, gorge: 0.88,
    groveStart: 0.37, clearGrove: 36, clearMeadow: 30, groveWidth: 145, density: 0.92, gorgeTrees: 0.18, clump: 0.15,
    lane: 17, weave: 0.84, gates: 8, gateGap: 6.2, wind: { cross: 2.6, gust: 2.3, from: 0.50, side: 1 },
    sunAz: 232, sunEl: 38, haze: 1.25, star2: 1300, star3: 2300 },
  { id: 5, chapter: 1, key: 'crest', course: 1900, drop: 341, glide: 6.5, lzRadius: 12, seed: 4505, meander: 1.0, gorge: 1.0,
    groveStart: 0.36, clearGrove: 36, clearMeadow: 30, groveWidth: 150, density: 1.0, gorgeTrees: 0.2, clump: 0.1,
    lane: 15, weave: 1.0, gates: 11, gateGap: 5.4, wind: { cross: 3.2, gust: 2.9, from: 0.45, side: -1 },
    sunAz: 140, sunEl: 31, haze: 1.5, star2: 1400, star3: 2800 },
  // The high country: a glacial valley above the big trees, with a lake past the ring. The launch is too low to
  // reach the ring in one glide; each thermal on the way (`at` along the course, `off` from the open line) gives
  // back `gain` metres to whoever circles in it.
  { id: 6, chapter: 2, after: 3, biome: 'alpine', key: 'tarn', course: 1300, drop: 118, glide: 6.0, lzRadius: 22, seed: 4606, meander: 0.55, gorge: 0.25,
    groveStart: 0.2, clearGrove: 32, clearMeadow: 30, groveWidth: 165, density: 0.3, gorgeTrees: 0.08, clump: 0.85,
    lane: 30, weave: 0.3, gates: 0, gateGap: 9, wind: null, sunAz: 150, sunEl: 52, haze: 0.55, rimLift: 150,
    thermals: [{ at: 0.30, gain: 55, off: 36 }, { at: 0.58, gain: 55, off: -34 }], lake: { gap: 30, rx: 105, rz: 120 },
    star2: 1000, star3: 1180 },
  { id: 7, chapter: 2, after: 6, biome: 'alpine', key: 'supply', course: 1600, drop: 130, glide: 6.0, lzRadius: 17, seed: 4707, meander: 0.75, gorge: 0.4,
    groveStart: 0.18, clearGrove: 32, clearMeadow: 30, groveWidth: 160, density: 0.4, gorgeTrees: 0.1, clump: 0.75,
    lane: 26, weave: 0.5, gates: 0, gateGap: 8, wind: null, sunAz: 205, sunEl: 46, haze: 0.6, rimLift: 170,
    thermals: [{ at: 0.22, gain: 50, off: 32 }, { at: 0.45, gain: 58, off: -38 }, { at: 0.68, gain: 50, off: 30 }], drops: [{ at: 0.565, off: 52 }],
    lake: { gap: 30, rx: 95, rz: 130 }, star2: 1350, star3: 1560 },
  { id: 8, chapter: 2, after: 7, biome: 'alpine', key: 'arches', course: 1900, drop: 241, glide: 6.0, lzRadius: 14, seed: 4808, meander: 0.9, gorge: 0.55,
    groveStart: 0.18, clearGrove: 32, clearMeadow: 30, groveWidth: 160, density: 0.48, gorgeTrees: 0.12, clump: 0.65,
    lane: 24, weave: 0.7, gates: 0, gateGap: 8, wind: { cross: 1.8, gust: 1.6, from: 0.55, side: 1 },
    sunAz: 120, sunEl: 40, haze: 0.7, rimLift: 190,
    thermals: [{ at: 0.2, gain: 60, off: 40 }, { at: 0.42, gain: 58, off: -42 }],
    route: { from: 0.7, to: 0.93, count: 6, clear: 9, width: [19, 14], opening: 19 },
    lake: { gap: 32, rx: 100, rz: 120 }, star2: 1900, star3: 2100 }
];
export const CHAPTERS = [1, 2];

// The tutorial flight: a wide, calm valley with a few trees and a big ring, long enough to try every
// control before the approach. It sits outside LEVELS: it unlocks nothing and keeps no score.
export const TUTORIAL = { id: 0, key: 'lesson', course: 900, drop: 138, glide: 6.6, lzRadius: 40, seed: 4001, meander: 0.14, gorge: 0.0,
  groveStart: 0.26, clearGrove: 40, clearMeadow: 32, groveWidth: 190, density: 0.14, gorgeTrees: 0.04, clump: 0.9,
  lane: 42, weave: 0.08, gates: 0, gateGap: 12, open: 0.6, gorgeWidth: 150, wind: null, sunAz: 112, sunEl: 46, haze: 0.85, star2: 1000, star3: 1300 };

// ---------------------------------------------------------------------------------------------
// Trees: shared by collision, placement and the renderer's meshes.

export const TREE_STRIDE = 12;   // x, y, z, height, trunk radius, crown radius, type, variant, yaw, tint, sun, ground sun
export const TREE_TYPES = [
  { name: 'giant', crownBase: [0.42, 0.50, 0.36], spacing: 7.0 },
  { name: 'mid', crownBase: [0.24, 0.30], spacing: 3.4 },
  { name: 'young', crownBase: [0.08, 0.12], spacing: 1.9 }
];
export const TREE_ARCHETYPES = TREE_TYPES.flatMap((type, t) => type.crownBase.map((crownBase, v) => ({ type: t, variant: v, crownBase })));
export const archetypeIndex = (type, variant) => (type === 0 ? variant : type === 1 ? 3 + variant : 5 + variant);
const CROWN_SOLID = 0.8;         // the outer fringe of foliage can be brushed
const TREE_RATE = [0.14, 0.235, 0.3];   // chance per 5.5 m plot, by type, where the forest is densest

/** Crown radius as a fraction of the tree's crown radius; s runs from the crown base (0) to the tip (1). */
export function crownProfile(type, s) {
  if (s <= 0 || s >= 1) return 0;
  if (type === 0) return Math.pow(Math.sin(Math.PI * Math.pow(s, 0.78)), 0.55);
  return Math.pow(1 - s, 0.9) * smoothstep(0, 0.1, s);
}
/** Trunk radius as a fraction of the base radius; t runs from the ground (0) to the tip (1). */
export function trunkProfile(t) {
  return t >= 1 ? 0 : (1 - 0.72 * t) * (1 + 0.4 * Math.exp(-t / 0.035));
}
/** Solid radius of tree `o` (an offset into the tree array) at `rel` metres above its base. */
export function treeRadius(T, o, rel) {
  const H = T[o + 3], t = rel / H, type = T[o + 6];
  const cb = TREE_TYPES[type].crownBase[T[o + 7]];
  const trunk = T[o + 4] * trunkProfile(t);
  const crown = t > cb ? CROWN_SOLID * T[o + 5] * crownProfile(type, (t - cb) / (1 - cb)) : 0;
  return trunk > crown ? trunk : crown;
}

// ---------------------------------------------------------------------------------------------
// Level profiles: everything that varies along the canyon, tabulated per metre.

const FLOOR_CURVE = 0.0011;
const LZ_FLAT = 6, LZ_BLEND = 16;
const PEAK_Z = -3;

function curve(points) {             // smooth interpolation through [z, value] pairs
  return z => {
    if (z <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      if (z <= points[i][0]) return lerp(points[i - 1][1], points[i][1], smoothstep(points[i - 1][0], points[i][0], z));
    }
    return points[points.length - 1][1];
  };
}

function deriveLevel(L) {
  const Lc = L.course, GR = L.glide;
  const zF = L.groveStart * Lc;                       // the grove starts here
  const meadowSlope = 0.012;
  const zM = Lc - L.clearMeadow / (1 / GR - meadowSlope);   // the meadow starts here
  return { Lc, GR, zF, zM, meadowSlope, lzSide: L.id % 2 ? 1 : -1, lzOff: L.lzRadius + 26 };
}

function makeProfiles(L, D, N, rnd) {
  const { Lc, GR, zF, zM } = D;
  const z0 = -900, z1 = Lc + 3600, n = z1 - z0 + 1;
  const tab = fn => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = fn(z0 + i); return a; };
  const S = (a, z) => {
    const f = z - z0;
    if (f <= 0) return a[0];
    if (f >= n - 1) return a[n - 1];
    const i = f | 0;
    return a[i] + (a[i + 1] - a[i]) * (f - i);
  };

  // Canyon axis: two slow bends, plus a closing bend past the landing zone that hides the far end.
  const A1 = 105 * L.meander, A2 = 34 * L.meander;
  const k1 = TAU / (1080 + 300 * rnd()), k2 = TAU / (450 + 110 * rnd());
  const p1 = rnd() * TAU, p2 = rnd() * TAU;
  const bendSign = rnd() < 0.5 ? -1 : 1;
  const axis = z => A1 * Math.sin(k1 * z + p1) + A2 * Math.sin(k2 * z + p2);
  const axis0 = axis(0);
  const cx = tab(z => {
    const b = Math.max(0, z - (Lc + 300));
    const bend = b < 900 ? b * b / 1800 : 450 + (b - 900);
    return axis(z) - axis0 + bendSign * bend * 0.9;
  });

  // The line the forest leaves open, weaving across the grove and ending at the landing zone.
  const lzX = S(cx, Lc) + D.lzSide * D.lzOff;
  const wl = 360 - 60 * L.weave, pw1 = rnd() * TAU, pw2 = rnd() * TAU;
  const weaveAmp = 0.3 * L.weave * L.groveWidth;
  const line = tab(z => {
    const env = smoothstep(zF - 60, zF + 130, z) * (1 - smoothstep(zM - 170, zM + 10, z));
    const wave = 0.76 * Math.sin(TAU * z / wl + pw1) + 0.24 * Math.sin(TAU * z / (wl * 0.53) + pw2);
    return S(cx, z) + weaveAmp * wave * env + D.lzSide * D.lzOff * smoothstep(zM - 130, Lc - 140, z);
  });
  // Height along that line: a steady glide measured along the path actually flown.
  const arc = new Float32Array(n);
  for (let i = 1; i < n; i++) arc[i] = arc[i - 1] + Math.hypot(1, line[i] - line[i - 1]);
  const arcAt = z => S(arc, z) - S(arc, 0);
  // Each thermal ahead gives back the height it lets a pilot climb, so the launch is that much lower than one glide
  // would need: the line to fly drops in a steady glide and jumps up again at every thermal.
  const lifts = (L.thermals || []).map(th => ({ z: th.at * Lc, gain: th.gain }));
  const gainAhead = z => { let g = 0; for (const th of lifts) if (th.z > z) g += th.gain; return g; };
  const pathLength = arcAt(Lc), startH = pathLength / GR - gainAhead(0);
  const path = z => (pathLength - arcAt(z)) / GR - gainAhead(z);
  const zH = 26 + 0.22 * startH;                      // the canyon floor starts here, in front of the peak
  const c0 = Math.min(0.42 * startH + 4, L.clearGrove + path(zH) - path(zF) - 0.022 * (zF - zH));
  Object.assign(D, { startH, zH, c0, pathLength, summitY: startH - GLIDER.eyeStand });

  // Floor: that glide path minus a planned clearance.
  const route = L.route ? { z0: L.route.from * Lc, z1: L.route.to * Lc } : null;
  const clearance = z => {
    let c;
    if (z <= zF) c = lerp(c0, L.clearGrove, clamp((z - zH) / (zF - zH), 0, 1));
    else if (z <= zM) c = lerp(L.clearGrove, L.clearMeadow, (z - zF) / (zM - zF));
    else c = L.clearMeadow * Math.max(0, (Lc - z) / (Lc - zM));
    // the line of stone gates runs low over the floor
    if (route) c = Math.min(c, lerp(c, L.route.clear, smoothstep(route.z0 - 190, route.z0 - 20, z)));
    return c;
  };
  const lzRise = FLOOR_CURVE * D.lzOff * D.lzOff;
  const floorRaw = tab(z => {
    if (z <= zH) return path(zH) - c0 - lzRise;
    if (z <= Lc) return path(z) - clearance(z) - lzRise;
    return -lzRise - D.meadowSlope * (z - Lc);
  });
  // Where the line jumps up at a thermal, or comes down to the gates, the floor does not rise to follow it:
  // the valley keeps running downhill, and the pilot who did not climb meets the ground.
  if (lifts.length || route) {
    for (let i = 1; i < n; i++) if (z0 + i > zH + 30) floorRaw[i] = Math.min(floorRaw[i], floorRaw[i - 1] - 0.008);
  }
  const floor = floorRaw.slice();
  for (let pass = 0; pass < 2; pass++) {               // soften the corners of the profile
    const src = floor.slice(), r = 28;
    for (let i = 0; i < n; i++) {
      const z = z0 + i;
      if (z < zH + 30) continue;
      let sum = 0, count = 0;
      for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) { sum += src[k]; count++; }
      floor[i] = lerp(src[i], sum / count, smoothstep(zH + 30, zH + 90, z));
    }
  }

  // Floor half-width, rim height and wall character for each side.
  const head = 55 + 0.2 * c0, gorgeW = L.gorgeWidth ?? lerp(88, 40, L.gorge);
  const meadowW = Math.max(L.groveWidth, D.lzOff + L.lzRadius + 78);
  const widthBase = curve([[zH, head], [zH + 0.3 * (zF - zH), gorgeW], [zF - 0.18 * (zF - zH), gorgeW], [zF + 60, L.groveWidth],
    [zM - 40, L.groveWidth], [zM + 90, meadowW], [Lc + 180, meadowW], [Lc + 520, 135]]);
  const rimLift = L.rimLift ?? clamp(0.2 * D.startH, 24, 62);
  const rimBase = curve([[-60, D.startH - 46], [0.34 * Lc, D.startH + rimLift], [Lc + 800, D.startH + rimLift * 0.6]]);
  const gorgeZone = z => smoothstep(zH, zH + 0.3 * (zF - zH), z) * (1 - smoothstep(zF - 0.18 * (zF - zH), zF + 60, z));
  const side = lane => ({
    w: tab(z => widthBase(z) * (1 + 0.17 * N.noise(z / 190, lane) + 0.07 * N.noise(z / 61, lane + 4.4))),
    rim: tab(z => rimBase(z) + 0.13 * D.startH * N.noise(z / 430, lane + 9.1) + 0.05 * D.startH * N.noise(z / 140, lane + 2.7)),
    cliff: tab(z => clamp(0.3 + 0.55 * gorgeZone(z) * L.gorge + 0.3 * N.noise(z / 270, lane + 6.6), 0.06, 0.95))
  });
  const left = side(13.7), right = side(41.3);

  // Creek, wider where the meadow opens: the gravel channel cut into the floor.
  const river = tab(curve([[zH, 2.8], [zF, 4.2], [zM, 5.0], [zM + 110, 8.5], [Lc + 600, 9.5]]));
  // How the channel bends (1: hard towards +x) and which way it runs (dx/dz).
  const bend = tab(z => clamp((S(cx, z + 12) - 2 * S(cx, z) + S(cx, z - 12)) / 144 * 160, -1, 1));
  const drift = tab(z => (S(cx, z + 3) - S(cx, z - 3)) / 6);
  // The water itself is narrower than the channel and wanders in it: towards the outside of each bend, and from
  // side to side between them, so gravel shows on one bank and then the other. It is the water a landing ends in.
  const unit = v => clamp(v, -1, 1);
  const waterHalf = tab(z => S(river, z) * (0.55 + 0.15 * (1 + unit(N.noise(z / 37 + 5.1, 2.3)))) * smoothstep(zH + 8, zH + 46, z));
  const waterShift = tab(z => {
    const room = Math.max(0, 1.05 * S(river, z) - S(waterHalf, z));
    return clamp(room * (0.75 * unit(N.noise(z / 52 + 1.7, 8.9)) - 0.6 * S(bend, z)), -room, room);
  });

  const lineY = tab(z => Math.max(0, path(z)));

  // A lake past the ring, dammed where the valley floor falls away beyond it. Its shore is an ellipse with a slow
  // wobble; the shader draws the same outline.
  let lake = null;
  if (L.lake) {
    const zc = Lc + L.lzRadius + L.lake.gap + L.lake.rz;
    lake = { x: S(cx, zc), z: zc, rx: L.lake.rx, rz: L.lake.rz, a: rnd() * TAU, b: rnd() * TAU };
    lake.level = S(floor, zc - L.lake.rz) - 0.6;
  }

  return {
    z0, z1, cx: z => S(cx, z), floor: z => S(floor, z), river: z => S(river, z),
    waterX: z => S(cx, z) + S(waterShift, z), waterHalf: z => S(waterHalf, z), bend: z => S(bend, z), drift: z => S(drift, z),
    width: (z, r) => S(r ? right.w : left.w, z), rim: (z, r) => S(r ? right.rim : left.rim, z), cliff: (z, r) => S(r ? right.cliff : left.cliff, z),
    lineX: z => S(line, z), lineY: z => S(lineY, z), lifts, route, lake,
    lzX, gorgeZone
  };
}

/** Metres from the lake's shore: negative on the water. The terrain shader works out the same outline. */
export function lakeDistance(lake, x, z) {
  const dx = (x - lake.x) / lake.rx, dz = (z - lake.z) / lake.rz, r = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
  const edge = 1 + 0.08 * Math.sin(3 * a + lake.a) + 0.05 * Math.sin(5 * a + lake.b);
  return (r - edge) * Math.min(lake.rx, lake.rz);
}

// ---------------------------------------------------------------------------------------------
// Terrain height

function makeTerrain(L, D, P, N) {
  const { Lc, zH, summitY } = D, lzR = L.lzRadius, lzX = P.lzX;
  const frontSlope = clamp(D.c0 / (zH * 0.8), 1.0, 2.2);
  function height(x, z, cell = 0) {
    const u = x - P.cx(z), au = Math.abs(u), right = u >= 0;
    const W = P.width(z, right), rim = P.rim(z, right), cliff = P.cliff(z, right), wr = P.river(z);
    const fe = Math.min(au, W * 1.15);
    const floorY = P.floor(z) + FLOOR_CURVE * fe * fe;

    // Distance beyond the edge of the floor. A slow warp pushes spurs in and opens alcoves.
    let warp = 0;
    const edge = smoothstep(0.45 * W, W, au);
    if (edge > 0) {
      const keep = wl => (cell > 0 ? smoothstep(1.6 * cell, 4 * cell, wl) : 1);
      warp = 44 * keep(310) * N.noise(x / 310, z / 310);
      warp += 17 * keep(117) * N.noise(x / 117 + 5.2, z / 117 + 9.1);
      // Buttresses and gullies: ribs drawn out down the fall line and set close together along the wall.
      const lane = right ? 0 : 61.7, rib = 1 - Math.abs(N.noise(au / 230 + lane, z / 52));
      warp += 10 * keep(52) * (rib * rib - 0.45) + 4.5 * keep(28) * N.noise(au / 150 - lane, z / 28 + 3.1);
      warp *= edge;
    }
    const du = au - W + warp, dzh = zH - z;
    const d = dzh > 0 ? (du > 0 ? Math.hypot(du, dzh) : dzh) : du;

    let h, rough = 0;
    if (d <= 0) {
      h = floorY;
    } else {
      const Hw = Math.max(rim - floorY, 8), Dw = Math.max(Hw * lerp(0.98, 0.6, cliff), 30), t = d / Dw;
      rough = smoothstep(0, 0.22, t);
      if (t < 1) {
        const U = t * t * (3 - 2 * t), C = 1 - Math.pow(1 - t, 3.2);
        let T = lerp(U, C, cliff);
        T += 0.035 * Math.sin(TAU * 2.3 * t + 4 * N.noise(z / 240, right ? 3.3 : 8.8)) * Math.sin(Math.PI * t);
        h = floorY + Hw * T;
      } else {
        const e = d - Dw;                                   // out on the plateau: rising to distant ranges
        h = rim + 0.05 * e + 26 * smoothstep(0, 160, e) * N.fbm(x, z, 420, 3, cell);
        h += 420 * smoothstep(250, 5200, e) + 1050 * smoothstep(350, 4200, e) * (N.ridged(x, z, 2300, 5, cell) - 0.25);
      }
      h += rough * (25 * (N.ridged(x, z, 170, 5, cell) - 0.42) + 5 * N.fbm(x + 300, z - 200, 46, 3, cell));
    }
    // Hummocky floor, calm beside the creek, and the creek channel itself.
    if (rough < 1 && (cell === 0 || cell < 14)) h += 1.3 * (1 - rough) * smoothstep(wr * 1.2, wr * 3.5, au) * N.fbm(x, z, 38, 3, cell);
    const q = u / (wr * 1.3);
    if (q * q < 12 && z > zH - 12) h -= (1.25 + 0.12 * wr) * Math.exp(-q * q) * (1 - rough) * smoothstep(zH - 12, zH + 30, z);

    // The lake: a level sheet of water, a gentle beach, and a low moraine holding it in where the floor falls away.
    const lake = P.lake;
    if (lake && Math.abs(z - lake.z) < lake.rz * 1.3 + 90 && Math.abs(x - lake.x) < lake.rx * 1.3 + 90) {
      const sd = lakeDistance(lake, x, z), lv = lake.level;
      if (sd <= 0) h = lv;
      else if (sd < 14) h = lerp(lv + 0.06 * sd, Math.max(h, lv + 0.84), smoothstep(0, 14, sd));
      else h = Math.max(h, lv + 0.84 - 0.05 * (sd - 14));
    }

    // Close the bowl at the edge of the world.
    const far = Math.max(Math.abs(x), Math.abs(z - Lc * 0.5) - Lc * 0.5);
    if (far > 5200) h += 520 * smoothstep(5200, 7400, far);

    // The launch peak: a prow at the head of the canyon with a short ridge behind it.
    const pz = z - PEAK_Z, qd = Math.hypot(x, pz < 0 ? pz * 0.5 : pz);
    if (qd < 360) {
      const crag = cell === 0 || cell < 20 ? N.fbm(x + 77, z + 33, 30, 3, cell) * smoothstep(8, 40, qd) : 0;
      h = smax(summitY - frontSlope * Math.max(0, qd - 4.5) * (1 + 0.22 * crag), h, 5);
    }

    // The landing zone is level.
    const r = Math.hypot(x - lzX, z - Lc);
    if (r < lzR + LZ_BLEND) h = lerp(0, h, smoothstep(lzR + LZ_FLAT, lzR + LZ_BLEND, r));
    return h;
  }
  return height;
}

// ---------------------------------------------------------------------------------------------
// Mesh grid: uniform over the playable canyon, stretching outwards to the horizon.

function makeAxis(c0, c1, d, reach) {
  const core = Math.round((c1 - c0) / d), ext = [];
  let step = d, pos = 0;
  while (pos < reach) { step = Math.min(step * 1.085, 240); pos += step; ext.push(pos); }
  const v = new Float32Array(ext.length * 2 + core + 1);
  let k = 0;
  for (let i = ext.length - 1; i >= 0; i--) v[k++] = c0 - ext[i];
  for (let i = 0; i <= core; i++) v[k++] = c0 + i * d;
  for (let i = 0; i < ext.length; i++) v[k++] = c1 + ext[i];
  return { v, n: v.length, coreStart: ext.length, coreCount: core + 1, d, c0, c1: c0 + core * d };
}
function axisPos(ax, value) {
  const a = ax.v, n = ax.n;
  if (value <= a[0]) return 0;
  if (value >= a[n - 1]) return n - 1 - 1e-4;
  if (value >= ax.c0 && value < ax.c1) return ax.coreStart + (value - ax.c0) / ax.d;
  let lo, hi;
  if (value < ax.c0) { lo = 0; hi = ax.coreStart; } else { lo = ax.coreStart + ax.coreCount - 1; hi = n - 1; }
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= value) lo = m; else hi = m; }
  return lo + (value - a[lo]) / (a[hi] - a[lo]);
}

const pause = () => new Promise(resolve => setTimeout(resolve, 0));

// ---------------------------------------------------------------------------------------------
// Ground cover: granite boulders, fallen logs and the undergrowth. Boulders and logs are solid;
// the undergrowth is only seen.

export const ROCK_STRIDE = 8;    // x, base y, z, yaw, radius, height above the base, sun, sky
export const LOG_STRIDE = 12;    // x, y, z (middle of the axis), yaw, length, radius, pitch, kind (0 sequoia, 1 pine), sun, sky, tint, -
export const PLANT_STRIDE = 8;   // x, y, z, seed, size, kind, sun, sky
export const PLANT_KINDS = ['fern', 'shrub', 'grass', 'flowers'];

// `breathe(share)` is awaited every few rows so a page can stay responsive; the random streams do not depend on it.
async function placeGroundCover(c, breathe) {
  const { L, D, P, N, heightAt, normalAt, gridAt, groundSun, riverAt, lakeAt, clearOf, lz, laneHalf, treeBuckets, hashCell, halfX, zT0, zT1 } = c;
  const alpine = L.biome === 'alpine';
  let rows = 0;
  const row = async (every, share) => { if (++rows % every === 0) await breathe(share); };
  const { Lc } = D, nrm = [0, 1, 0];
  const hx0 = -halfX, hw = Math.ceil(2 * halfX / hashCell) + 1, hh = Math.ceil((zT1 - zT0) / hashCell) + 1;
  const bucketIndex = (x, z) => clamp(Math.floor((z - zT0) / hashCell), 0, hh - 1) * hw + clamp(Math.floor((x - hx0) / hashCell), 0, hw - 1);
  // true as soon as `test` holds for something in the cells within `reach` of x, z
  const around = (list, x, z, reach, test) => {
    const i0 = Math.max(0, Math.floor((x - reach - hx0) / hashCell)), i1 = Math.min(hw - 1, Math.floor((x + reach - hx0) / hashCell));
    const j0 = Math.max(0, Math.floor((z - reach - zT0) / hashCell)), j1 = Math.min(hh - 1, Math.floor((z + reach - zT0) / hashCell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const o of list[j * hw + i]) if (test(o)) return true;
    return false;
  };
  const sunAt = (x, z) => gridAt(x, z, 0) * groundSun(x, z);

  // Nothing solid at the launch, on the way into the ring or in it, or on the open line wherever it runs low.
  const blocked = (x, z, r) => {
    if (Math.hypot(x, z - PEAK_Z) < 60 + r || !clearOf(x, z, r)) return true;
    const ex = (x - lz.x) / (lz.r + 42 + r), ez = (z - (Lc - 45)) / ((z < Lc - 45 ? lz.r + 190 : lz.r + 95) + r);
    if (ex * ex + ez * ez < 1.3) return true;
    return z > D.zH && Math.abs(x - P.lineX(z)) < laneHalf(z) + r + 5 && P.lineY(z) - heightAt(P.lineX(z), z) < 28;
  };
  const nearTrunk = (x, z, r) => around(treeBuckets, x, z, r + 6, t => (t.x - x) ** 2 + (t.z - z) ** 2 < (r + 1.15 * t.rT + 0.6) ** 2);

  // --- boulders: talus under the walls, a scatter on the floor and the rims, cobbles in the creek
  const rr = mulberry32(L.seed * 53 + 11), rocks = [], rockBuckets = Array.from({ length: hw * hh }, () => []);
  const RG = 6;
  for (let z = zT0; z < zT1; z += RG) {
    await row(48, 0.25 * (z - zT0) / (zT1 - zT0));
    for (let x = -halfX + 4; x < halfX - 4; x += RG) {
      const px = x + rr() * RG, pz = z + rr() * RG, roll = rr(), size = rr(), shape = rr(), yaw = rr() * TAU;
      const ny = normalAt(px, pz, nrm)[1];
      if (ny < 0.6 || lakeAt(px, pz, 2)) continue;
      const cx = P.cx(pz), au = Math.abs(px - cx), W = P.width(pz, px >= cx);
      const ground = heightAt(px, pz), rel = ground - P.floor(pz), creek = pz > D.zH + 8 && au < P.river(pz) + 2.5;
      let p, r0, r1;
      if (creek) { p = 0.1; r0 = 0.35; r1 = 1.3; }
      else if (au > W - 10 && rel < 120) { p = 0.05 + 0.33 * smoothstep(0.62, 0.74, ny) * (1 - smoothstep(0.95, 0.99, ny)) * (1 - smoothstep(70, 120, rel)); r0 = 0.7; r1 = 5.5; }
      // the high valley is strewn with boulders the ice left behind
      else if (au <= W - 10) { p = (alpine ? 0.05 : 0.028) + 0.05 * P.gorgeZone(pz); r0 = 0.45; r1 = alpine ? 2.8 : 2.2; }
      else { p = 0.035; r0 = 0.8; r1 = 3.4; }
      if (roll > p) continue;
      const r = lerp(r0, r1, size * size);
      if (blocked(px, pz, r) || nearTrunk(px, pz, r)) continue;
      if (around(rockBuckets, px, pz, r + 5, o => (o.x - px) ** 2 + (o.z - pz) ** 2 < (0.85 * (r + o.r)) ** 2)) continue;
      // set down on the lowest ground under it, so that it never hangs over a drop
      let low = ground;
      for (let k = 0; k < 4; k++) low = Math.min(low, heightAt(px + Math.cos(yaw + k * TAU / 4) * r * 0.75, pz + Math.sin(yaw + k * TAU / 4) * r * 0.75));
      const rise = r * (creek ? 0.45 : 0.55 + 0.35 * shape);
      const o = { x: px, y: low - 0.12 * rise, z: pz, yaw, r, ht: rise + (ground - low) };
      rocks.push(o); rockBuckets[bucketIndex(px, pz)].push(o);
    }
  }

  // --- fallen logs on the forest floor: old sequoias in the grove, pines and firs everywhere
  const lr = mulberry32(L.seed * 61 + 3), logs = [];
  const LG = 16;
  await breathe(0.3);
  for (let z = zT0; z < zT1; z += LG) {
    for (let x = -halfX + 10; x < halfX - 10; x += LG) {
      const px = x + lr() * LG, pz = z + lr() * LG, roll = lr(), pick = lr(), a = lr(), b = lr(), yaw = lr() * TAU;
      const f = gridAt(px, pz, 2);
      if (f < 0.2 || roll > 0.5 * f) continue;
      const giant = pick < 0.4 * smoothstep(D.zF - 150, D.zF + 40, pz);
      const len = giant ? 24 + 30 * a : 9 + 15 * a, rad = giant ? 1.1 + 1.1 * b : 0.3 + 0.35 * b;
      const dx = Math.cos(yaw) * len / 2, dz = Math.sin(yaw) * len / 2;
      const y1 = heightAt(px - dx, pz - dz) + rad * 0.72, y2 = heightAt(px + dx, pz + dz) + rad * 0.72;
      let ok = !logs.some(o => Math.hypot(o.x - px, o.z - pz) < (o.len + len) / 2 + 2);
      for (let k = 0; k <= 8 && ok; k++) {
        const u = k / 8, qx = px - dx + 2 * dx * u, qz = pz - dz + 2 * dz * u, g = heightAt(qx, qz), bottom = lerp(y1, y2, u) - rad;
        // neither bridging a hollow nor buried in a rise
        if (bottom - g > 0.5 || g - bottom > 1.3 * rad) ok = false;
        else if (normalAt(qx, qz, nrm)[1] < 0.88 || riverAt(qx, qz) || lakeAt(qx, qz, 2) || blocked(qx, qz, rad + 1) || nearTrunk(qx, qz, rad)) ok = false;
        else if (around(rockBuckets, qx, qz, rad + 5, o => (o.x - qx) ** 2 + (o.z - qz) ** 2 < (rad + o.r + 0.3) ** 2)) ok = false;
      }
      // the length kept is along the log's own axis, from one end to the other
      if (ok) logs.push({ x: px, y: (y1 + y2) / 2, z: pz, yaw, len: Math.hypot(len, y2 - y1), rad, pitch: Math.atan2(y2 - y1, len), kind: giant ? 0 : 1, tint: lr() });
    }
  }

  // --- undergrowth: bracken in the grove, grass and flowers on the open floor, shrubs on the slopes
  const pr = mulberry32(L.seed * 71 + 5), plants = [];
  const PG = 3.2;
  await breathe(0.45);
  for (let z = zT0; z < zT1; z += PG) {
    await row(48, 0.45 + 0.5 * (z - zT0) / (zT1 - zT0));
    const cz = P.cx(z), x0 = Math.max(-halfX + 2, cz - P.width(z, false) - 150), x1 = Math.min(halfX - 2, cz + P.width(z, true) + 150);
    for (let x = x0; x < x1; x += PG) {
      const px = x + pr() * PG, pz = z + pr() * PG, roll = pr(), pick = pr(), size = pr(), seed = pr();
      const ny = normalAt(px, pz, nrm)[1];
      if (ny < 0.62 || lakeAt(px, pz, 1.5)) continue;
      const f = gridAt(px, pz, 2), m = gridAt(px, pz, 3), cx = P.cx(pz), onFloor = Math.abs(px - cx) < P.width(pz, px >= cx) * 1.02;
      let fern = 0, shrub = 0, grass = 0, flowers = 0;
      if (f > 0.1) { fern = 0.82 * smoothstep(0.1, 0.45, f); shrub = 0.08; grass = 0.04; }
      else if (onFloor) {
        const grove = smoothstep(D.zF - 150, D.zF + 40, pz) * (1 - smoothstep(D.zM - 120, D.zM + 20, pz));
        grass = 0.3 + 0.25 * m; fern = 0.22 * grove; shrub = 0.03 * (1 - grove);
        flowers = 0.2 * m * smoothstep(0.15, 0.45, N.noise(px / 46 + 3.3, pz / 46 - 1.7));
      } else { shrub = 0.1 * smoothstep(0.62, 0.78, ny); grass = 0.12 * smoothstep(0.75, 0.9, ny); }
      // no bracken above the big trees: heather and grass instead
      if (alpine) { shrub += 0.5 * fern; grass += 0.3 * fern; fern *= 0.1; }
      const total = fern + shrub + grass + flowers;
      if (roll >= total) continue;
      const k = pick * total;
      let kind = k < fern ? 0 : k < fern + shrub ? 1 : k < fern + shrub + grass ? 2 : 3;
      // clear of the water with room for its edge to wander, and thinner on the gravel of the channel
      const wet = pz > D.zH + 8 && Math.abs(px - P.waterX(pz)) < P.waterHalf(pz) + 1.2;
      if (wet || Math.hypot(px - lz.x, pz - lz.z) < lz.r + 2.5 || (pz > D.zH + 8 && Math.abs(px - cx) < P.river(pz) && roll > 0.35 * total)) continue;
      if (kind === 1 && blocked(px, pz, 1)) kind = 2;
      const reach = kind === 0 ? 0.8 + 1.1 * size : kind === 1 ? 0.7 + 1.4 * size * size : kind === 2 ? 0.3 + 0.35 * size : 0.28 + 0.25 * size;
      if (nearTrunk(px, pz, 0.3 * reach)) continue;
      plants.push(px, heightAt(px, pz) - 0.05, pz, seed, reach, kind, sunAt(px, pz), gridAt(px, pz, 1));
    }
  }

  const rockData = new Float32Array(rocks.length * ROCK_STRIDE);
  rocks.forEach((o, i) => rockData.set([o.x, o.y, o.z, o.yaw, o.r, o.ht, sunAt(o.x, o.z), gridAt(o.x, o.z, 1)], i * ROCK_STRIDE));
  const logData = new Float32Array(logs.length * LOG_STRIDE);
  logs.forEach((o, i) => logData.set([o.x, o.y, o.z, o.yaw, o.len, o.rad, o.pitch, o.kind, sunAt(o.x, o.z), gridAt(o.x, o.z, 1), o.tint, 0], i * LOG_STRIDE));
  return { rocks: rockData, rockCount: rocks.length, logs: logData, logCount: logs.length, plants: new Float32Array(plants), plantCount: plants.length / PLANT_STRIDE };
}

/** Indexes points for lookups near a position: items of each cell, row by row. */
function pointHash(count, X, Z, cell, x0, z0, width, depth) {
  const w = Math.ceil(width / cell) + 1, h = Math.ceil(depth / cell) + 1;
  const start = new Int32Array(w * h + 1), cellOf = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    cellOf[i] = clamp(Math.floor((Z(i) - z0) / cell), 0, h - 1) * w + clamp(Math.floor((X(i) - x0) / cell), 0, w - 1);
    start[cellOf[i] + 1]++;
  }
  for (let i = 0; i < w * h; i++) start[i + 1] += start[i];
  const items = new Int32Array(count), fill = start.slice(0, w * h);
  for (let i = 0; i < count; i++) items[fill[cellOf[i]]++] = i;
  return { cell, x0, z0, w, h, start, items };
}

/**
 * Builds one level: terrain mesh data, baked light, trees and the rules that depend on them.
 * `progress(fraction)` is called between stages; when `yieldToUI` is set the build lets the page breathe.
 */
export async function buildWorld(L, { progress = () => {}, yieldToUI = false } = {}) {
  const step = async f => { progress(f); if (yieldToUI) await pause(); };
  const D = deriveLevel(L), rnd = mulberry32(L.seed), N = makeNoise(L.seed * 7 + 3);
  const P = makeProfiles(L, D, N, rnd);
  const height = makeTerrain(L, D, P, N);
  const { Lc } = D;
  await step(0.04);

  // --- grid
  const d = Lc <= 1150 ? 4 : 5;
  let swing = 0;
  for (let z = -220; z <= Lc + 560; z += 20) swing = Math.max(swing, Math.abs(P.cx(z)));
  const halfX = Math.ceil((300 + 0.3 * D.startH + swing) / (d * 8)) * d * 8;
  const ax = makeAxis(-halfX, halfX, d, 7000), az = makeAxis(-220, Math.ceil((Lc + 560) / d) * d, d, 7000);
  const nx = ax.n, nz = az.n, xs = ax.v, zs = az.v;
  const h = new Float32Array(nx * nz);
  const cellX = new Float32Array(nx), cellZ = new Float32Array(nz);
  for (let i = 0; i < nx; i++) cellX[i] = Math.max(xs[Math.min(i + 1, nx - 1)] - xs[i], xs[i] - xs[Math.max(i - 1, 0)]);
  for (let j = 0; j < nz; j++) cellZ[j] = Math.max(zs[Math.min(j + 1, nz - 1)] - zs[j], zs[j] - zs[Math.max(j - 1, 0)]);
  for (let j = 0; j < nz; j++) {
    const z = zs[j], cz = cellZ[j];
    for (let i = 0; i < nx; i++) {
      const cell = Math.max(cellX[i], cz);
      h[j * nx + i] = height(xs[i], z, cell > d * 1.01 ? cell : 0);
    }
    if (yieldToUI && j % 96 === 95) await step(0.04 + 0.36 * j / nz);
  }
  const heightAt = (x, z) => {
    const px = axisPos(ax, x), pz = axisPos(az, z);
    const i = px | 0, j = pz | 0, fx = px - i, fz = pz - j, k = j * nx + i;
    const a = h[k], b = h[k + 1], c = h[k + nx], e = h[k + nx + 1];
    // Each cell is split along the diagonal whose ends are closer in height, so ridges and gullies keep their line.
    if (Math.abs(b - c) <= Math.abs(a - e)) return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : e + (c - e) * (1 - fx) + (b - e) * (1 - fz);
    return fx >= fz ? a + (b - a) * fx + (e - b) * fz : a + (e - c) * fx + (c - a) * fz;
  };
  const normalAt = (x, z, out = [0, 1, 0]) => {
    const e = 2, nxv = heightAt(x - e, z) - heightAt(x + e, z), nzv = heightAt(x, z - e) - heightAt(x, z + e);
    const len = Math.hypot(nxv, 2 * e, nzv);
    out[0] = nxv / len; out[1] = 2 * e / len; out[2] = nzv / len;
    return out;
  };
  await step(0.42);

  // --- normals
  const normals = new Int8Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) {
    const j0 = Math.max(j - 1, 0), j1 = Math.min(j + 1, nz - 1), dz = zs[j1] - zs[j0];
    for (let i = 0; i < nx; i++) {
      const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, nx - 1);
      const sx = (h[j * nx + i1] - h[j * nx + i0]) / (xs[i1] - xs[i0]), sz = (h[j1 * nx + i] - h[j0 * nx + i]) / dz;
      const len = Math.hypot(sx, 1, sz), o = (j * nx + i) * 4;
      normals[o] = Math.round(-sx / len * 127); normals[o + 1] = Math.round(127 / len); normals[o + 2] = Math.round(-sz / len * 127);
    }
  }

  // --- sun and sky light reaching each vertex
  const az0 = L.sunAz * DEG, el = L.sunEl * DEG;
  const sun = [Math.sin(az0) * Math.cos(el), Math.sin(el), Math.cos(az0) * Math.cos(el)];
  const sunVisible = (x, y, z, steps = 54) => {
    let t = 4, vis = 1;
    for (let i = 0; i < steps; i++) {
      const m = (y + sun[1] * t - heightAt(x + sun[0] * t, z + sun[2] * t)) / t;
      if (m < -0.02) return 0;
      const s = m * 24 + 0.48;
      if (s < vis) vis = s;
      t = t * 1.11 + 2.5;
      if (t > 3600) break;
    }
    return clamp(vis, 0, 1);
  };
  const DIRS = 6, dirX = [], dirZ = [];
  for (let k = 0; k < DIRS; k++) { dirX.push(Math.cos(k * TAU / DIRS + 0.4)); dirZ.push(Math.sin(k * TAU / DIRS + 0.4)); }
  const REACH = [9, 22, 48, 105, 230, 500, 950];
  const skyVisible = (x, y, z, near) => {
    let sum = 0;
    const first = near ? 0 : 2, dirs = near ? DIRS : 3;
    for (let k = 0; k < dirs; k++) {
      const kk = near ? k : k * 2;
      let top = 0;
      for (let r = first; r < REACH.length; r++) {
        const tan = (heightAt(x + dirX[kk] * REACH[r], z + dirZ[kk] * REACH[r]) - y) / REACH[r];
        if (tan > top) top = tan;
      }
      sum += 1 - top / Math.sqrt(1 + top * top);
    }
    return sum / dirs;
  };
  const light = new Uint8Array(nx * nz * 4);      // sun, sky, forest, meadow
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i, near = Math.max(cellX[i], cellZ[j]) < 30;
      light[k * 4] = Math.round(255 * sunVisible(xs[i], h[k] + 0.6, zs[j], near ? 54 : 26));
      light[k * 4 + 1] = Math.round(255 * Math.pow(skyVisible(xs[i], h[k], zs[j], near), 0.85));
    }
    if (yieldToUI && j % 64 === 63) await step(0.42 + 0.36 * j / nz);
  }
  // A shadow edge that crosses a cliff would show every grid cell as a tooth; soften it over a few cells.
  {
    const row = new Float32Array(Math.max(nx, nz));
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) row[i] = light[(j * nx + i) * 4];
        for (let i = 1; i < nx - 1; i++) light[(j * nx + i) * 4] = Math.round((row[i - 1] + 2 * row[i] + row[i + 1]) / 4);
      }
      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < nz; j++) row[j] = light[(j * nx + i) * 4];
        for (let j = 1; j < nz - 1; j++) light[(j * nx + i) * 4] = Math.round((row[j - 1] + 2 * row[j] + row[j + 1]) / 4);
      }
    }
  }
  await step(0.8);

  // --- forest
  const lz = { x: P.lzX, y: 0, z: Lc, r: L.lzRadius };
  const riverAt = (x, z) => z > D.zH + 8 && Math.abs(x - P.waterX(z)) < P.waterHalf(z);
  const lake = P.lake;
  const lakeAt = (x, z, margin = 0) => !!lake && lakeDistance(lake, x, z) < margin;
  const laneHalf = z => lerp(L.lane + 9, L.lane, smoothstep(D.zF - 120, D.zF + 40, z));
  const alpine = L.biome === 'alpine';
  // Heights of the snow and the last trees on the walls: far above the canyon, low in the high country.
  const lines = alpine ? { snow: D.startH + 105, tree: D.startH + 35 } : { snow: D.startH + 760, tree: D.startH + 520 };

  // --- rising air, the camp to supply and the stone gates: placed before the forest, which keeps clear of them
  const thermals = P.lifts.map((lift, k) => {
    const x = P.lineX(lift.z) + L.thermals[k].off;
    // the column tops out a little above the line the pilot rejoins past it
    return { x, z: lift.z, r: THERMAL.radius, w: THERMAL.strength, top: P.lineY(lift.z + 1) + 12, base: heightAt(x, lift.z), gain: lift.gain };
  });
  const camps = (L.drops || []).map(spec => {
    const z = spec.at * Lc, side = Math.sign(spec.off);
    let x = P.lineX(z) + spec.off;
    // on open, level ground, well clear of the creek
    for (let k = 0; k < 30 && Math.abs(x - P.cx(z)) < P.river(z) + 22; k++) x += 4 * side;
    for (let k = 0; k < 30 && normalAt(x, z)[1] < 0.985; k++) x -= 4 * side;
    return { x, z, y: heightAt(x, z), r: SCORE.dropReach };
  });
  const arches = [];
  if (L.route) {
    const { count, width, opening } = L.route, { z0, z1 } = P.route;
    for (let g = 0; g < count; g++) {
      const u = count > 1 ? g / (count - 1) : 0.5, z = lerp(z0, z1, u), x = P.lineX(z);
      const yaw = Math.atan2(P.lineX(z + 4) - P.lineX(z - 4), 8), half = lerp(width[0], width[1], u) / 2;
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      let ground = heightAt(x, z);
      for (const s of [-1, 1]) ground = Math.max(ground, heightAt(x + s * rx * (half + 3), z + s * rz * (half + 3)));
      arches.push({ index: g, x, z, yaw, half, bottom: heightAt(x, z), top: Math.max(ground + 14, P.lineY(z) + opening - L.route.clear), ground });
    }
  }
  const keepClear = [...camps.map(c => ({ x: c.x, z: c.z, r: c.r + 14 })), ...arches.map(a => ({ x: a.x, z: a.z, r: a.half + 14 }))];
  const clearOf = (x, z, extra) => { for (const c of keepClear) if (Math.hypot(x - c.x, z - c.z) < c.r + extra) return false; return true; };

  const forest = (x, z, ny) => {
    const au = Math.abs(x - P.cx(z)), right = x >= P.cx(z), W = P.width(z, right), wr = P.river(z);
    const slope = smoothstep(0.80, 0.93, ny);
    if (slope <= 0) return 0;
    const onFloor = au < W * 1.04, grove = smoothstep(D.zF - 150, D.zF + 40, z);
    const reach = z < 260 ? 200 : 0;
    let p = onFloor ? lerp(L.gorgeTrees, L.density, grove) : (0.3 * L.density + 0.08) * (1 - smoothstep(W + 250 + reach, W + 400 + reach, au));
    const clump = 0.5 + 0.5 * N.noise(x / 85 + 11, z / 85 - 4);
    p *= lerp(1, 1.5 * smoothstep(0.38, 0.62, clump), L.clump);
    p *= smoothstep(wr + 3, wr + 9, au);
    // A meadow with a few scattered trees around the landing zone; none on the way into it.
    const mx = (x - lz.x) / (lz.r + 88), mz = (z - (Lc - 60)) / (z < Lc - 60 ? lz.r + 205 : lz.r + 135);
    p *= lerp(0.07, 1, smoothstep(0.72, 1.25, mx * mx + mz * mz));
    const ex = (x - lz.x) / (lz.r + 36), ez = (z - (Lc - 45)) / (z < Lc - 45 ? lz.r + 160 : lz.r + 80);
    p *= smoothstep(1.0, 1.35, ex * ex + ez * ez);
    p *= smoothstep(22, 60, Math.hypot(x, z - PEAK_Z));
    // The open line is a strip of grass and fern through the grove.
    if (onFloor) p *= smoothstep(0.55, 1.15, Math.abs(x - P.lineX(z)) / laneHalf(z));
    // The tutorial keeps the middle of the floor clear, so a wandering student finds no tree in the way.
    if (onFloor && L.open) p *= smoothstep(L.open * W, L.open * W + 30, au);
    // High up, the trees give out below the snow; none stand in the lake, at the camp, in the gates, or where a pilot circles in a thermal.
    if (alpine) p *= 1 - smoothstep(lines.tree - 70, lines.tree, heightAt(x, z) + 40 * N.noise(x / 160 + 7.7, z / 160));
    if (lake) p *= smoothstep(6, 30, lakeDistance(lake, x, z));
    for (const c of keepClear) { const d = Math.hypot(x - c.x, z - c.z); if (d < c.r + 20) p *= smoothstep(c.r, c.r + 20, d); }
    for (const th of thermals) { const d = Math.hypot(x - th.x, z - th.z); if (d < th.r * 1.3) p *= smoothstep(th.r * 0.95, th.r * 1.3, d); }
    return clamp(p * slope, 0, 1);
  };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = xs[i], z = zs[j], ny = normals[k * 4 + 1] / 127;
      const f = forest(x, z, ny), au = Math.abs(x - P.cx(z));
      const floor = 1 - smoothstep(0.9, 1.25, au / P.width(z, x >= P.cx(z)));
      light[k * 4 + 2] = Math.round(255 * f);
      light[k * 4 + 3] = Math.round(255 * floor * (1 - 0.85 * smoothstep(0.15, 0.6, f)) * smoothstep(0.84, 0.95, ny));
    }
  }

  const zT0 = -220, zT1 = Lc + 1120;
  const made = [];
  const hashCell = 16, hx0 = -halfX, hw = Math.ceil(2 * halfX / hashCell) + 1, hh = Math.ceil((zT1 - zT0) / hashCell) + 1;
  const buckets = Array.from({ length: hw * hh }, () => []);
  const bucketOf = (x, z) => clamp(Math.floor((z - zT0) / hashCell), 0, hh - 1) * hw + clamp(Math.floor((x - hx0) / hashCell), 0, hw - 1);
  const crowded = (x, z, spacing) => {
    const bx = Math.floor((x - hx0) / hashCell), bz = Math.floor((z - zT0) / hashCell);
    for (let jz = Math.max(bz - 1, 0); jz <= Math.min(bz + 1, hh - 1); jz++) {
      for (let ix = Math.max(bx - 1, 0); ix <= Math.min(bx + 1, hw - 1); ix++) {
        for (const t of buckets[jz * hw + ix]) {
          const need = spacing + TREE_TYPES[t.type].spacing;
          if ((t.x - x) * (t.x - x) + (t.z - z) * (t.z - z) < need * need) return true;
        }
      }
    }
    return false;
  };
  const shape = (type, r) => {
    if (type === 0) return { H: 54 + 26 * r(), rT: 2.3 + 1.3 * r(), rC: 7.6 + 3.2 * r(), variant: Math.floor(r() * 3) };
    // up high the pines are shorter and stouter for their height
    if (type === 1) return alpine ? { H: 16 + 12 * r(), rT: 0.5 + 0.3 * r(), rC: 3.2 + 1.4 * r(), variant: Math.floor(r() * 2) }
      : { H: 27 + 17 * r(), rT: 0.75 + 0.5 * r(), rC: 4.3 + 2.0 * r(), variant: Math.floor(r() * 2) };
    return { H: 8.5 + 9 * r(), rT: 0.22 + 0.22 * r(), rC: 2.1 + 1.3 * r(), variant: Math.floor(r() * 2) };
  };
  const solidRadius = (t, rel) => {
    const f = rel / t.H, cb = TREE_TYPES[t.type].crownBase[t.variant];
    const trunk = t.rT * trunkProfile(f), crown = f > cb ? CROWN_SOLID * t.rC * crownProfile(t.type, (f - cb) / (1 - cb)) : 0;
    return Math.max(trunk, crown);
  };
  // Widest solid part of a tree inside the band of heights a pilot on the open line flies through.
  const bandRadius = (t, ground, z, below, above) => {
    const rel = P.lineY(z) - ground, lo = Math.max(rel - below, 0), hi = Math.min(rel + above, t.H);
    let R = 0;
    if (hi > lo) for (let k = 0; k <= 6; k++) R = Math.max(R, solidRadius(t, lerp(lo, hi, k / 6)));
    else if (rel + above > 0 && rel - below < t.H + 4) R = 0.5;
    return R;
  };
  const add = t => { t.index = made.length; made.push(t); buckets[bucketOf(t.x, t.z)].push(t); };

  const tr = mulberry32(L.seed * 31 + 7), grid = 5.5;
  for (let z = zT0; z < zT1; z += grid) {
    for (let x = -halfX + 6; x < halfX - 6; x += grid) {
      const px = x + tr() * grid, pz = z + tr() * grid, roll = tr(), pick = tr();
      const ny = normalAt(px, pz)[1], p = forest(px, pz, ny);
      if (p <= 0) continue;
      const au = Math.abs(px - P.cx(pz)), onFloor = au < P.width(pz, px >= P.cx(pz)) * 1.04;
      const giantShare = onFloor && !alpine ? 0.36 * smoothstep(D.zF - 150, D.zF + 40, pz) + 0.05 : 0;
      const type = pick < giantShare ? 0 : pick < giantShare + (onFloor ? 0.3 : 0.42) ? 1 : 2;
      if (roll > p * TREE_RATE[type]) continue;
      const t = { x: px, z: pz, type, ...shape(type, tr) };
      const ground = heightAt(px, pz);
      if (Math.abs(px - P.lineX(pz)) < laneHalf(pz) + bandRadius(t, ground, pz, 16, 15)) continue;
      if (crowded(px, pz, TREE_TYPES[type].spacing)) continue;
      t.y = ground - 0.35;
      add(t);
    }
  }
  // Gate trees: giants set just off the open line, alternating sides, for those who fly close.
  for (let g = 0; g < L.gates; g++) {
    const span = D.zM - 70 - (D.zF + 90);
    for (let attempt = 0; attempt < 6; attempt++) {
      const z = D.zF + 90 + span * (g + 0.5 + (tr() - 0.5) * 0.5) / L.gates + attempt * 9;
      const t = { z, type: 0, ...shape(0, tr), gate: true };
      t.H = Math.max(t.H, 62);
      const sideSign = (g % 2 ? 1 : -1), probe = P.lineX(z) + sideSign * (L.gateGap + 9);
      const ground = heightAt(probe, z);
      t.x = P.lineX(z) + sideSign * (L.gateGap + GLIDER.body + Math.max(bandRadius(t, ground, z, 4, 4), t.rT));
      if (riverAt(t.x, z) || Math.abs(t.x - P.cx(z)) < P.river(z) + 5 || normalAt(t.x, z)[1] < 0.9) continue;
      const keep = [];
      for (const other of made) {
        const need = TREE_TYPES[0].spacing + TREE_TYPES[other.type].spacing;
        if ((other.x - t.x) ** 2 + (other.z - t.z) ** 2 >= need * need) keep.push(other);
      }
      if (keep.length !== made.length) {
        made.length = 0; for (const b of buckets) b.length = 0;
        for (const other of keep) add(other);
      }
      t.y = heightAt(t.x, z) - 0.35;
      add(t);
      break;
    }
  }
  await step(0.86);

  const count = made.length, trees = new Float32Array(count * TREE_STRIDE);
  for (let i = 0; i < count; i++) {
    const t = made[i], o = i * TREE_STRIDE;
    trees[o] = t.x; trees[o + 1] = t.y; trees[o + 2] = t.z; trees[o + 3] = t.H; trees[o + 4] = t.rT; trees[o + 5] = t.rC;
    trees[o + 6] = t.type; trees[o + 7] = t.variant; trees[o + 8] = tr() * TAU; trees[o + 9] = tr();
    trees[o + 10] = sunVisible(t.x, t.y + t.H * 0.72, t.z, 30); trees[o + 11] = 1;
  }
  // Spatial hash for collision.
  const cell = 24, tw = Math.ceil(2 * halfX / cell) + 1, th = Math.ceil((zT1 - zT0) / cell) + 1;
  const start = new Int32Array(tw * th + 1), cellOf = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * TREE_STRIDE;
    cellOf[i] = clamp(Math.floor((trees[o + 2] - zT0) / cell), 0, th - 1) * tw + clamp(Math.floor((trees[o] + halfX) / cell), 0, tw - 1);
    start[cellOf[i] + 1]++;
  }
  for (let i = 0; i < tw * th; i++) start[i + 1] += start[i];
  const items = new Int32Array(count), fill = start.slice(0, tw * th);
  for (let i = 0; i < count; i++) items[fill[cellOf[i]]++] = i;
  const treeHash = { cell, x0: -halfX, z0: zT0, w: tw, h: th, start, items };

  // --- tree shadows and shade on the ground, 2 m texels
  const res = 2, lw = Math.ceil(2 * halfX / res), lh = Math.ceil((zT1 - zT0) / res);
  const shadow = new Float32Array(lw * lh).fill(1), shade = new Float32Array(lw * lh).fill(1);
  const cot = sun[1] > 0.05 ? Math.hypot(sun[0], sun[2]) / sun[1] : 12;
  const sh = Math.hypot(sun[0], sun[2]) || 1, sdx = sun[0] / sh, sdz = sun[2] / sh;
  const splat = (target, cxw, czw, along, across, strength, floorValue) => {
    const reach = Math.max(along, across) + res;
    const i0 = Math.max(0, Math.floor((cxw - reach + halfX) / res)), i1 = Math.min(lw - 1, Math.ceil((cxw + reach + halfX) / res));
    const j0 = Math.max(0, Math.floor((czw - reach - zT0) / res)), j1 = Math.min(lh - 1, Math.ceil((czw + reach - zT0) / res));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const ox = -halfX + (i + 0.5) * res - cxw, oz = zT0 + (j + 0.5) * res - czw;
        const a = (ox * sdx + oz * sdz) / along, b = (ox * -sdz + oz * sdx) / across, r2 = a * a + b * b;
        if (r2 >= 1.2) continue;
        const k = j * lw + i;
        target[k] = Math.max(floorValue, target[k] * (1 - strength * (1 - smoothstep(0.45, 1.2, r2))));
      }
    }
  };
  for (let i = 0; i < count; i++) {
    const t = made[i], cb = TREE_TYPES[t.type].crownBase[t.variant], hc = t.H * (cb + (1 - cb) * 0.5), hv = t.H * (1 - cb) * 0.5;
    const sx = -sdx * hc * cot, sz = -sdz * hc * cot;
    splat(shadow, t.x + sx, t.z + sz, Math.hypot(t.rC, hv * cot), t.rC * 0.95, t.type === 2 ? 0.6 : 0.8, 0.1);
    if (t.type < 2) {
      const steps = Math.ceil(hc * cot / (t.rT * 1.4 + 1));
      for (let k = 1; k < steps; k++) splat(shadow, t.x + sx * k / steps, t.z + sz * k / steps, t.rT * 1.5 + 1, t.rT * 1.1 + 0.6, 0.55, 0.1);
    }
    splat(shade, t.x, t.z, t.rC * 1.5, t.rC * 1.5, t.type === 0 ? 0.42 : 0.3, 0.3);
  }
  const lightmap = new Uint8Array(lw * lh * 2);
  for (let k = 0; k < lw * lh; k++) { lightmap[k * 2] = Math.round(shadow[k] * 255); lightmap[k * 2 + 1] = Math.round(shade[k] * 255); }
  const groundSun = (x, z) => {
    const i = clamp(Math.floor((x + halfX) / res), 0, lw - 1), j = clamp(Math.floor((z - zT0) / res), 0, lh - 1);
    return shadow[j * lw + i];
  };
  for (let i = 0; i < count; i++) trees[i * TREE_STRIDE + 11] = groundSun(trees[i * TREE_STRIDE], trees[i * TREE_STRIDE + 2]);
  await step(0.93);

  // --- boulders, fallen logs and undergrowth
  const gridAt = (x, z, ch) => {
    const px = axisPos(ax, x), pz = axisPos(az, z);
    const i = px | 0, j = pz | 0, fx = px - i, fz = pz - j, k = (j * nx + i) * 4 + ch, kn = k + nx * 4;
    return ((light[k] + (light[k + 4] - light[k]) * fx) * (1 - fz) + (light[kn] + (light[kn + 4] - light[kn]) * fx) * fz) / 255;
  };
  const cover = await placeGroundCover({ L, D, P, N, heightAt, normalAt, gridAt, groundSun, riverAt, lakeAt, clearOf, lz, laneHalf, treeBuckets: buckets, hashCell, halfX, zT0, zT1 }, share => step(0.93 + 0.04 * share));
  // --- the stone gates: a tower of stacked granite either side, and a granite beam laid across their tops
  if (arches.length) {
    const sr = mulberry32(L.seed * 83 + 1), rocks = [], beams = [];
    const sunAt = (x, z) => gridAt(x, z, 0) * groundSun(x, z);
    for (const a of arches) {
      const rx = Math.cos(a.yaw), rz = -Math.sin(a.yaw);
      for (const side of [-1, 1]) {
        const R0 = 3.3 + 0.5 * sr(), px = a.x + side * rx * (a.half + R0 * 0.8), pz = a.z + side * rz * (a.half + R0 * 0.8);
        const ground = heightAt(px, pz), rise = a.top + 0.6 - ground, n = Math.max(2, Math.ceil(rise / 6.5)), step = rise / n;
        for (let k = 0; k < n; k++) {
          const r = lerp(R0, R0 * 0.72, k / (n - 1)), y = ground - 0.4 + k * step;
          rocks.push(px + (sr() - 0.5) * 0.6, y, pz + (sr() - 0.5) * 0.6, sr() * TAU, r, step / 0.8, sunAt(px, pz), gridAt(px, pz, 1));
        }
      }
      const span = 2 * (a.half + 3.3 * 1.6) + 2, rad = 1.25;
      beams.push(a.x, a.top + rad, a.z, -a.yaw, span, rad, 0, 2, sunAt(a.x, a.z), 1, sr(), 0);
    }
    const join = (a, b) => { const out = new Float32Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };
    cover.rocks = join(cover.rocks, new Float32Array(rocks)); cover.rockCount += rocks.length / ROCK_STRIDE;
    cover.logs = join(cover.logs, new Float32Array(beams)); cover.logCount += beams.length / LOG_STRIDE;
  }
  const R = cover.rocks;
  cover.rockHash = pointHash(cover.rockCount, i => R[i * ROCK_STRIDE], i => R[i * ROCK_STRIDE + 2], 24, -halfX, zT0, 2 * halfX, zT1 - zT0);
  await step(0.97);

  // --- wind
  const windSpec = L.wind, w1 = rnd() * TAU, w2 = rnd() * TAU, w3 = rnd() * TAU;
  const gustAt = t => smoothstep(0.55, 0.92, 0.5 + 0.5 * (0.62 * Math.sin(0.41 * t + w1) + 0.28 * Math.sin(0.97 * t + w2) + 0.10 * Math.sin(2.3 * t + w3)));
  const wind = (x, z, agl, t, out = [0, 0, 0]) => {
    if (!windSpec) { out[0] = out[1] = out[2] = 0; return out; }
    const ramp = smoothstep(windSpec.from * Lc - 80, windSpec.from * Lc + 120, z) * (0.4 + 0.6 * smoothstep(3, 40, agl));
    const gust = gustAt(t);
    const m = (windSpec.cross * (0.82 + 0.18 * Math.sin(0.23 * t + w1)) + windSpec.gust * gust) * ramp * windSpec.side;
    const th = Math.atan((P.cx(z + 4) - P.cx(z - 4)) / 8);
    out[0] = m * Math.cos(th); out[1] = -m * Math.sin(th); out[2] = gust * ramp;
    return out;
  };

  // --- rising air: strongest in the middle of each column, gone at its top, and a ring of sinking air round it
  const ringOut = THERMAL.radius * (1 + THERMAL.ringWidth);
  const liftAt = (x, y, z, t) => {
    let w = 0;
    for (const th of thermals) {
      const dx = x - th.x, dz = z - th.z, d2 = dx * dx + dz * dz;
      if (d2 > ringOut * ringOut) continue;
      const d = Math.sqrt(d2), vert = smoothstep(th.top + 6, th.top - 26, y) * smoothstep(th.base - 4, th.base + 9, y);
      if (d < th.r) { const q = d / th.r; w += th.w * (1 - q * q) * (0.9 + 0.1 * Math.sin(0.7 * t + th.z)) * vert; }
      else w -= THERMAL.sinkRing * Math.sin(Math.PI * (d - th.r) / (ringOut - th.r)) * vert;
    }
    return w;
  };

  await step(1);
  return {
    level: L, derived: D, sun, lz, start: { x: 0, y: D.summitY + GLIDER.eyeStand, z: 0.5, heading: 0 },
    biome: alpine ? 'alpine' : 'canyon', lines, lake, lakeAt, waterAt: (x, z) => riverAt(x, z) || lakeAt(x, z),
    thermals, liftAt, camps, arches,
    grid: { nx, nz, xs, zs, h, normals, light, core: { x0: ax.coreStart, x1: ax.coreStart + ax.coreCount - 1, z0: az.coreStart, z1: az.coreStart + az.coreCount - 1, d } },
    heightAt, normalAt, sunVisible, riverAt,
    river: { cx: P.cx, half: P.river, floor: P.floor, waterX: P.waterX, waterHalf: P.waterHalf, bend: P.bend, drift: P.drift },
    line: { x: P.lineX, y: P.lineY, half: laneHalf },
    trees, treeCount: count, treeHash, gates: made.filter(t => t.gate).map(t => t.index),
    ...cover,
    lightmap: { data: lightmap, w: lw, h: lh, x0: -halfX, z0: zT0, res },
    wind, gustAt, hasWind: !!windSpec,
    bounds: { halfX, zMin: -210, zMax: Lc + 520 }
  };
}

// ---------------------------------------------------------------------------------------------
// Flight

export function createFlight(world) {
  const s = world.start;
  return {
    phase: 'ready', t: 0,
    x: s.x, y: s.y, z: s.z, psi: s.heading, phi: 0, v: 0, vy: 0, gamma: 0,
    gvx: 0, gvz: 0, wx: 0, wz: 0, gust: 0,
    brake: 0, pitch: 0, hold: 0, load: 1, agl: GLIDER.eyeStand - GLIDER.feet, dLZ: Math.hypot(world.lz.x - s.x, world.lz.z - s.z),
    upset: null, immune: 0, tStall: 0, tBank: 0, tFast: 0, tSink: 0,
    warn: { stall: false, speed: false, sink: false, bank: false },
    near: new Map(), done: new Uint8Array(world.treeCount), combo: 0, lastNear: -99,
    lift: 0, thermal: -1, topped: -1, cargo: (world.camps || []).length, packs: [], dropHeld: false, nextArch: 0,
    stats: { time: 0, distance: 0, maxSpeed: 0, minAgl: Infinity, near: 0, nearPoints: 0, bestNear: Infinity, upsets: 0, gateHeight: null,
      climbed: 0, thermals: 0, dropPoints: 0, packs: [], arches: 0, archesMissed: 0, routePoints: 0 },
    events: [], result: null
  };
}

export function launch(s) {
  if (s.phase !== 'ready') return;
  s.phase = 'fly'; s.v = 11; s.vy = -0.4; s.t = 0;
  s.events.push({ type: 'launch' });
}

const windOut = [0, 0, 0], normalOut = [0, 1, 0];

/** Advances the flight by dt seconds. `input` is { steer: -1..1, pitch: -1 (nose down)..1 (nose up), brake: 0..1 }. */
export function stepFlight(world, s, input, dt) {
  if (s.phase !== 'fly') return;
  const K = GLIDER;
  s.t += dt;

  // Controls
  const upset = s.upset, authority = upset ? 0.22 : 1;
  s.brake += clamp((upset ? 0 : clamp(input.brake || 0, 0, 1)) - s.brake, -3.4 * dt, 2.0 * dt);
  s.pitch += clamp(clamp(input.pitch || 0, -1, 1) * authority - s.pitch, -3.5 * dt, 3.5 * dt);
  const steer = clamp(input.steer || 0, -1, 1), mag = Math.abs(steer);
  // A turn that is held hard keeps tightening.
  s.hold = mag > 0.985 ? Math.min(s.hold + dt, 4) : Math.max(0, s.hold - 2.5 * dt);
  let bankTarget = Math.sign(steer) * mag * (0.72 + 0.28 * smoothstep(1.1, 2.4, s.hold)) * K.bankMax * authority;
  let vTarget = K.trim + (s.pitch < 0 ? -s.pitch * (K.vDive - K.trim) : -s.pitch * (K.trim - K.vSlow));
  vTarget = lerp(vTarget, Math.min(vTarget, lerp(K.vBrake, K.vBrakePull, clamp(s.pitch, 0, 1))), s.brake);
  let dive = K.diveMax, zoom = K.zoomMax, tau = lerp(1.6, 1.1, s.brake), extraSink = 0, spin = 0;
  if (upset) {
    upset.t += dt;
    const k = upset.t / upset.duration;
    if (upset.cause === 'stall') {
      vTarget = 15; dive = 42 * DEG; tau = 0.9; bankTarget += upset.dir * 58 * DEG * (1 - smoothstep(0.45, 1, k)); spin = upset.dir * 0.55 * (1 - k);
    } else if (upset.cause === 'spiral') {
      vTarget = 23; dive = 36 * DEG; bankTarget += upset.dir * 66 * DEG * (1 - smoothstep(0.65, 1, k));
    } else {
      vTarget = 15; zoom = 8 * DEG; extraSink = 6 * (1 - k); bankTarget += 28 * DEG * Math.sin(upset.t * 13) * (1 - k);
    }
    if (upset.t >= upset.duration) {
      s.upset = null; s.immune = 1.6; s.tStall = s.tBank = s.tFast = s.tSink = 0;
      s.events.push({ type: 'recover' });
    }
  }
  const rollMax = 95 * DEG * clamp(0.45 + 0.55 * s.v / K.trim, 0.5, 1.25);
  s.phi += clamp((bankTarget - s.phi) * 3.8, -rollMax, rollMax) * dt;

  // Quasi-steady sink for this airspeed and load, then trade speed against height.
  const n = 1 / Math.max(Math.cos(s.phi), 0.38), v = s.v, vStall = K.stall * Math.sqrt(n);
  s.load = n;
  let sink = K.polarA * v * v * v + K.polarC * n * n / v + extraSink;
  const vMush = vStall * 1.38;
  if (v < vMush) { const m = (vMush - v) / (vMush - vStall); sink += K.mush * m * m; }
  vTarget *= Math.pow(n, 0.25);
  let vdot = (vTarget - v) / tau;
  vdot = Math.min(vdot, G * Math.sin(dive) - G * sink / v);
  const vdotZoom = -G * Math.sin(zoom) - G * sink / v;
  if (vdot < vdotZoom) vdot = Math.max(vdot, vdotZoom - 5.5 * s.brake);
  let hdot = Math.min(-sink - v * vdot / G, v * Math.sin(zoom));
  if (s.brake > 0) hdot = Math.min(hdot, lerp(v * Math.sin(zoom), -0.35, smoothstep(0, 0.7, s.brake)));

  // Wind: steady drift, and gusts that also shift the airspeed for a moment.
  const ground = world.heightAt(s.x, s.z);
  world.wind(s.x, s.z, s.y - ground, s.t, windOut);
  const sinP = Math.sin(s.psi), cosP = Math.cos(s.psi);
  const gustShift = (windOut[0] - s.wx) * sinP + (windOut[1] - s.wz) * cosP;
  s.wx = windOut[0]; s.wz = windOut[1]; s.gust = windOut[2];

  // Rising air lifts the glider without changing how it flies through the air.
  const lift = world.liftAt ? world.liftAt(s.x, s.y, s.z, s.t) : 0;
  s.lift = lift;
  s.v = clamp(v + vdot * dt - 0.8 * gustShift, 4, 42);
  s.vy += (hdot + lift - s.vy) * Math.min(1, dt * 9);
  s.gamma = Math.asin(clamp((s.vy - lift) / s.v, -0.95, 0.95));
  const vh = s.v * Math.cos(s.gamma);
  s.psi += (G * Math.tan(s.phi) / Math.max(s.v, 7) + spin) * dt;
  if (s.psi > Math.PI) s.psi -= TAU; else if (s.psi < -Math.PI) s.psi += TAU;
  s.gvx = sinP * vh + s.wx; s.gvz = cosP * vh + s.wz;
  const x0 = s.x, z0 = s.z;
  s.x += s.gvx * dt; s.z += s.gvz * dt; s.y += s.vy * dt;
  airStep(world, s, input, dt, x0, z0);

  // Flight envelope
  const sinkRate = -s.vy;
  s.warn.stall = s.v < vStall * LIMITS.stallWarn;
  s.warn.speed = s.v > LIMITS.speedWarn;
  s.warn.sink = sinkRate > LIMITS.sinkWarn;
  s.warn.bank = n > LIMITS.loadWarn;
  s.immune = Math.max(0, s.immune - dt);
  if (!s.upset && s.immune <= 0 && s.t > 1.5) {
    s.tStall = s.v < vStall * 0.985 ? s.tStall + dt : Math.max(0, s.tStall - 2 * dt);
    s.tBank = n > LIMITS.loadMax ? s.tBank + dt : Math.max(0, s.tBank - 1.5 * dt);
    s.tFast = s.v > LIMITS.speedMax ? s.tFast + dt : Math.max(0, s.tFast - 1.5 * dt);
    s.tSink = sinkRate > LIMITS.sinkMax ? s.tSink + dt : Math.max(0, s.tSink - 1.5 * dt);
    const cause = s.tStall > 0.25 ? 'stall' : s.tBank > 1.3 ? 'spiral' : s.tFast > 1.0 ? 'speed' : s.tSink > 0.9 ? 'sink' : null;
    if (cause) {
      s.upset = { cause, t: 0, duration: cause === 'spiral' ? 2.0 : cause === 'stall' ? 1.5 : 1.7, dir: Math.abs(s.phi) > 0.05 ? Math.sign(s.phi) : (Math.sin(s.t * 91.7) > 0 ? 1 : -1) };
      s.stats.upsets++;
      s.events.push({ type: 'upset', cause });
    }
  }

  // Bookkeeping
  const lz = world.lz, st = s.stats;
  s.dLZ = Math.hypot(s.x - lz.x, s.z - lz.z);
  st.time = s.t; st.distance += Math.hypot(s.gvx, s.gvz) * dt;
  if (s.v > st.maxSpeed) st.maxSpeed = s.v;
  if (st.gateHeight === null && s.dLZ < LIMITS.gate) st.gateHeight = s.y - K.feet - lz.y;

  // Trees, boulders, logs
  const hit = treeStep(world, s) || coverStep(world, s);
  if (hit) return finish(world, s, hit);

  // Ground, wingtips, bounds
  const groundNow = world.heightAt(s.x, s.z);
  s.agl = s.y - K.feet - groundNow;
  if (s.t > 3 && s.dLZ > lz.r + 70 && s.agl < st.minAgl) st.minAgl = s.agl;
  if (s.agl <= 0) return finish(world, s, touchdown(world, s, false));
  const sinB = Math.sin(s.phi), reach = K.halfSpan * Math.cos(s.phi);
  for (let sideSign = -1; sideSign <= 1; sideSign += 2) {
    const tx = s.x + cosP * reach * sideSign, tz = s.z - sinP * reach * sideSign;
    const ty = s.y + K.wingUp - sideSign * sinB * K.halfSpan;
    if (ty <= world.heightAt(tx, tz)) return finish(world, s, touchdown(world, s, true, tx, tz));
  }
  const b = world.bounds;
  if (s.z > b.zMax || s.z < b.zMin || Math.abs(s.x) > b.halfX - 12) return finish(world, s, { reason: 'off', away: true, distance: s.dLZ });
}

function treeStep(world, s) {
  const T = world.trees, H = world.treeHash, bx = s.x, by = s.y - 0.5, bz = s.z;
  const cx = Math.floor((bx - H.x0) / H.cell), cz = Math.floor((bz - H.z0) / H.cell);
  for (let jz = cz - 1; jz <= cz + 1; jz++) {
    if (jz < 0 || jz >= H.h) continue;
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      if (ix < 0 || ix >= H.w) continue;
      const c = jz * H.w + ix;
      for (let k = H.start[c]; k < H.start[c + 1]; k++) {
        const i = H.items[k], o = i * TREE_STRIDE, dx = T[o] - bx, dz = T[o + 2] - bz, d2 = dx * dx + dz * dz;
        if (d2 > 676) continue;
        const rel = by - T[o + 1], Ht = T[o + 3];
        if (rel < -2 || rel > Ht + 9) continue;
        const dist = Math.sqrt(d2);
        const clear = rel > Ht ? Math.hypot(dist, rel - Ht) - GLIDER.body : dist - treeRadius(T, o, Math.max(rel, 0)) - GLIDER.body;
        if (clear <= 0) {
          const cb = TREE_TYPES[T[o + 6]].crownBase[T[o + 7]];
          return { reason: 'tree', part: rel / Ht < cb ? 'trunk' : 'crown', tree: i };
        }
        if (clear < LIMITS.nearRange && !s.done[i]) { const prev = s.near.get(i); if (prev === undefined || clear < prev) s.near.set(i, clear); }
      }
    }
  }
  if (s.near.size) {
    const sinP = Math.sin(s.psi), cosP = Math.cos(s.psi);
    for (const [i, clear] of s.near) {
      const o = i * TREE_STRIDE, dx = T[o] - bx, dz = T[o + 2] - bz;
      if (dx * sinP + dz * cosP > -4 && dx * dx + dz * dz < 676) continue;
      s.near.delete(i); s.done[i] = 1;
      s.combo = s.t - s.lastNear < 3 ? Math.min(s.combo + 1, 5) : 1;
      s.lastNear = s.t;
      const points = Math.round((40 + 260 * Math.pow(1 - clear / LIMITS.nearRange, 1.5)) * (1 + 0.25 * (s.combo - 1)) / 10) * 10;
      const st = s.stats;
      st.near++; st.nearPoints += points; if (clear < st.bestNear) st.bestNear = clear;
      s.events.push({ type: 'near', points, clear, combo: s.combo, side: dx * cosP - dz * sinP > 0 ? 1 : -1 });
    }
  }
  return null;
}

// A boulder is the dome above its base; a log is a rod. The feet and the pilot's body are tested, each with its own margin.
function coverStep(world, s) {
  const feet = s.y - GLIDER.feet, body = s.y - 0.5, R = world.rocks, H = world.rockHash;
  if (R && H) {
    const cx = Math.floor((s.x - H.x0) / H.cell), cz = Math.floor((s.z - H.z0) / H.cell);
    for (let jz = Math.max(cz - 1, 0); jz <= Math.min(cz + 1, H.h - 1); jz++) {
      for (let ix = Math.max(cx - 1, 0); ix <= Math.min(cx + 1, H.w - 1); ix++) {
        const c = jz * H.w + ix;
        for (let k = H.start[c]; k < H.start[c + 1]; k++) {
          const o = H.items[k] * ROCK_STRIDE, dx = s.x - R[o], dz = s.z - R[o + 2], r = R[o + 4], ht = R[o + 5], d2 = dx * dx + dz * dz;
          if (d2 > (r + 2) * (r + 2)) continue;
          const inside = (dy, m) => d2 / ((r + m) * (r + m)) + (dy > 0 ? dy * dy / ((ht + m) * (ht + m)) : 0) < 1;
          if (inside(feet - R[o + 1], 0.3) || inside(body - R[o + 1], 0.9)) return { reason: 'rock' };
        }
      }
    }
  }
  const T = world.logs;
  for (let i = 0; T && i < world.logCount; i++) {
    const o = i * LOG_STRIDE, half = T[o + 4] / 2, rad = T[o + 5];
    const ux = Math.cos(T[o + 3]) * Math.cos(T[o + 6]), uy = Math.sin(T[o + 6]), uz = Math.sin(T[o + 3]) * Math.cos(T[o + 6]);
    const dx = s.x - T[o], dz = s.z - T[o + 2];
    if (dx * dx + dz * dz > (half + rad + 3) ** 2) continue;
    for (const [y, m] of [[feet, 0.3], [body, 0.9]]) {
      const dy = y - T[o + 1], along = clamp(dx * ux + dy * uy + dz * uz, -half, half);
      if (Math.hypot(dx - ux * along, dy - uy * along, dz - uz * along) < rad + m) return { reason: 'log' };
    }
  }
  return null;
}

// Thermals entered and topped out, the supply pack, and the stone gates.
function airStep(world, s, input, dt, x0, z0) {
  const st = s.stats;
  if (s.vy > 0) st.climbed += s.vy * dt;
  if (world.thermals && world.thermals.length) {
    // in a thermal once the air is clearly rising, out again once it is not
    let inside = -1;
    world.thermals.forEach((th, k) => { if ((s.x - th.x) ** 2 + (s.z - th.z) ** 2 < th.r * th.r) inside = k; });
    if (s.thermal < 0 && inside >= 0 && s.lift > 1.2) {
      s.thermal = inside; st.thermals++;
      s.events.push({ type: 'lift', index: inside, first: st.thermals === 1 });
    } else if (s.thermal >= 0 && (inside !== s.thermal || s.lift < 0.2)) {
      if (s.topped !== s.thermal && s.y > world.thermals[s.thermal].top - 14) s.topped = s.thermal;
      s.thermal = -1;
    }
    if (s.thermal >= 0 && s.topped !== s.thermal && s.y > world.thermals[s.thermal].top - 12) {
      s.topped = s.thermal;
      s.events.push({ type: 'top', index: s.thermal });
    }
  }
  // A pack goes on the press of the key, not while it is held.
  const want = !!input.drop;
  if (want && !s.dropHeld && s.cargo > 0) {
    s.cargo--;
    s.packs.push({ x: s.x, y: s.y - PACK.below, z: s.z, vx: s.gvx, vy: s.vy, vz: s.gvz, t: 0, done: false, spin: s.psi });
    s.events.push({ type: 'drop', left: s.cargo });
  }
  s.dropHeld = want;
  if (s.packs.length) packStep(world, s, dt);
  // The next stone gate: flown through between its towers and under its beam, or passed by.
  const A = world.arches;
  if (A && s.nextArch < A.length) {
    const a = A[s.nextArch], fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    const before = (x0 - a.x) * fx + (z0 - a.z) * fz, after = (s.x - a.x) * fx + (s.z - a.z) * fz;
    if (before < 0 && after >= 0) {
      const across = (s.x - a.x) * fz - (s.z - a.z) * fx;
      const through = Math.abs(across) < a.half - 0.7 && s.y - 0.5 < a.top;
      const points = through ? SCORE.gate : SCORE.gateMissed;
      if (through) st.arches++; else st.archesMissed++;
      st.routePoints += points;
      s.events.push({ type: 'arch', index: s.nextArch, through, points, of: A.length });
      s.nextArch++;
    }
  }
}

/** Supply packs fall with a little drag, and drift with the wind. Scored on where they come to rest. */
function packStep(world, s, dt) {
  for (const p of s.packs) {
    if (p.done) continue;
    p.t += dt;
    const ground = world.heightAt(p.x, p.z);
    world.wind(p.x, p.z, Math.max(0, p.y - ground), s.t, windOut);
    const rx = p.vx - windOut[0], rz = p.vz - windOut[1], speed = Math.hypot(rx, p.vy, rz), k = PACK.drag * speed;
    p.vx -= k * rx * dt; p.vz -= k * rz * dt; p.vy -= (G + k * p.vy) * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    const below = world.heightAt(p.x, p.z);
    if (p.y > below) continue;
    p.y = below; p.done = true;
    let best = null, distance = Infinity;
    for (const c of world.camps || []) { const d = Math.hypot(p.x - c.x, p.z - c.z); if (d < distance) { distance = d; best = c; } }
    const wet = world.waterAt ? world.waterAt(p.x, p.z) : false;
    const points = !wet && best && distance <= SCORE.dropReach
      ? Math.round((SCORE.dropMin + (SCORE.dropMax - SCORE.dropMin) * (1 - distance / SCORE.dropReach)) / 10) * 10 : 0;
    s.stats.dropPoints += points;
    s.stats.packs.push({ distance, points, wet });
    s.events.push({ type: 'pack', distance, points, wet });
  }
}

function touchdown(world, s, wingtip, tx = s.x, tz = s.z) {
  const lz = world.lz, n = world.normalAt(tx, tz, normalOut), slope = Math.acos(clamp(n[1], -1, 1));
  const into = -(s.gvx * n[0] + s.vy * n[1] + s.gvz * n[2]);
  const speed = Math.hypot(s.gvx, s.gvz), angle = Math.atan2(Math.max(into, 0), Math.max(speed, 0.1));
  const distance = Math.hypot(s.x - lz.x, s.z - lz.z), inside = distance <= lz.r;
  const info = { speed, sink: Math.max(into, 0), angle, distance, bank: Math.abs(s.phi), slope, upset: s.upset ? s.upset.cause : null };
  let reason = null;
  if (world.riverAt(tx, tz) && !inside) reason = 'water';
  else if (world.lakeAt && world.lakeAt(tx, tz) && !inside) reason = 'lake';
  // A wingtip into the hillside, or dug in during a hard turn away from the ring, is a crash and not a landing.
  else if (slope > LIMITS.slope || (into > LIMITS.hard && slope > 14 * DEG) || (wingtip && (s.agl > 2.5 || (!inside && Math.abs(s.phi) > LIMITS.touchBank)))) reason = 'slope';
  else if (into > LIMITS.hard) reason = 'hard';
  else if (!inside) reason = 'off';
  else if (speed > LIMITS.touchSpeed) reason = 'fast';
  else if (into > LIMITS.touchSink || angle > LIMITS.touchAngle) reason = 'steep';
  else if (wingtip || Math.abs(s.phi) > LIMITS.touchBank) reason = 'bank';
  return { reason, ...info };
}

function finish(world, s, outcome) {
  s.near.clear();
  for (let k = 0; k < 2400 && s.packs.some(p => !p.done); k++) packStep(world, s, 1 / 120);
  if (outcome.reason) {
    s.phase = 'crashed';
    s.result = { success: false, ...outcome };
    s.events.push({ type: 'crash', reason: outcome.reason });
  } else {
    s.phase = 'landed';
    s.result = { success: true, ...outcome, score: scoreLanding(world.level, s.stats, outcome) };
    s.events.push({ type: 'land' });
  }
}

/** Points for a safe landing: height kept in hand, speed control at touchdown, and near misses. */
export function scoreLanding(level, stats, touch) {
  const height = clamp(Math.round(((stats.gateHeight ?? 0) - SCORE.heightFloor) * SCORE.heightPerMetre), 0, SCORE.heightMax);
  const speed = Math.round(SCORE.speedMax * clamp((LIMITS.touchSpeed - touch.speed) / (LIMITS.touchSpeed - 7.5), 0, 1)
    + SCORE.softMax * clamp((LIMITS.touchSink - touch.sink) / (LIMITS.touchSink - 0.4), 0, 1));
  const near = stats.nearPoints, drop = stats.dropPoints || 0, route = Math.max(0, stats.routePoints || 0);
  const total = SCORE.landing + height + speed + near + drop + route;
  return { landing: SCORE.landing, height, speed, near, drop, route, total, stars: total >= level.star3 ? 3 : total >= level.star2 ? 2 : 1 };
}
