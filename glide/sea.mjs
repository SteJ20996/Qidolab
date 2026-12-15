// Don't Land Butt-First, the sea: a kelp channel, the currents in it and a swimmer.
// No DOM and no WebGL here. The browser game and the Node checks run this same code.
//
// Axes as in the canyon: x to the swimmer's right when facing up the channel, y up, z along the channel.
// The surface is y = 0, so depths are negative. Heading 0 looks along +z; a positive heading is a right turn.

import { TAU, DEG, clamp, lerp, smoothstep, mulberry32, makeNoise } from './engine.mjs';

const pause = () => new Promise(resolve => setTimeout(resolve, 0));

// ---------------------------------------------------------------------------------------------
// The swimmer and the rules

export const SWIMMER = {
  cruise: 2.4, sprint: 4.0,          // m/s through the water: the steady kick, and the hard one
  accel: 3.2, ease: 2.4,             // m/s² gained when the kick asks for more, and lost when it asks for less
  turn: 1.0,                         // rad/s at full steer, once the turn is on
  turnIn: 0.18, turnOut: 0.06,       // seconds for a turn to come on, and to stop: a body in water swings round, it does not snap
  pitchMax: 42 * DEG, pitchRate: 1.25, levelRate: 0.85,
  pitchIn: 0.08, pitchPull: 3.1,     // the nose eases into the angle asked for (this lag, and this much of what is left each second) and does not pass it
  sprintFor: 7, recoverIn: 13,       // seconds of hard kicking in a full breath, and seconds to get it all back
  winded: 0.3,                       // once spent, this much has to come back before the next hard kick
  floor: 0.55, surface: 0.6          // kept this far off the seabed, and this far under the surface
};

export const SEA = {
  bottom: 0.3, bottomReach: 4.5,     // the stream at the seabed is this fraction of full, and full this far above it
  wall: 0.4, wallReach: 6.5,         // the same beside the channel's edge
  kelpCore: 0.36,                    // in the middle of a kelp stand the swimmer makes this fraction of their speed
  kelpClear: 0.8,                    // metres below a stand's top where its hold ends
  stun: 2.6, stunSpeed: 0.35,        // a jellyfish sting: seconds of it, and the fraction of speed left
  immune: 4.0,                       // seconds from one sting before the next can land
  tentacles: 3.0                     // how far below the bell they hang, in bell radii
};

export const SEA_SCORE = { arrive: 500, perSecond: 12, clean: 150 };
export const SLACK = 0.62;          // fish school where the water runs at no more than this fraction of the stream in mid-channel

/**
 * `course` metres from the start to the gold ring, `limit` seconds to swim it. `stream` is the current that runs
 * down the channel against the swimmer, in m/s where the channel is `width` metres wide; it runs faster where the
 * channel narrows. `jets` cross the channel, `eddies` turn, `surge` runs up and down the channel in turn, and
 * `wells` push up or down. Places are fractions of the course; `off` is a fraction of the half-width.
 */
export const SEA_LEVELS = [
  { id: 'S1', sea: true, n: 1, key: 'kelp', course: 230, limit: 150, seed: 7101, depth: 15, width: 30, meander: 0.55,
    stream: 1.25, narrows: [{ at: 0.58, width: 17 }],
    kelp: [{ from: 0.2, to: 0.46, cover: 0.7 }, { from: 0.66, to: 0.9, cover: 0.78 }],
    jets: [], eddies: [], wells: [], surge: null, pillars: 5,
    jellies: [],
    goalRadius: 7, star2: 25, star3: 50 },
  { id: 'S2', sea: true, n: 2, key: 'cross', after: 'S1', course: 290, limit: 190, seed: 7202, depth: 16, width: 32, meander: 0.8,
    stream: 1.35, narrows: [{ at: 0.86, width: 16 }],
    kelp: [{ from: 0.12, to: 0.24, cover: 0.7 }, { from: 0.4, to: 0.56, cover: 0.78 }, { from: 0.7, to: 0.82, cover: 0.7 }],
    jets: [{ at: 0.31, dir: 8, speed: 2.6, span: 11 }, { at: 0.63, dir: 172, speed: 3.0, span: 10 }],
    eddies: [{ at: 0.47, off: 0.1, r: 11, spin: 1, speed: 2.3 }],
    wells: [], surge: null, pillars: 9,
    jellies: [{ at: 0.34, count: 9, low: 0.2, high: 0.75 }, { at: 0.76, count: 12, low: 0.25, high: 0.8 }],
    goalRadius: 6.5, star2: 28, star3: 52 },
  { id: 'S3', sea: true, n: 3, key: 'surge', after: 'S2', course: 350, limit: 212, seed: 7303, depth: 17, width: 30, meander: 1.0,
    stream: 1.5, narrows: [{ at: 0.3, width: 13 }, { at: 0.72, width: 12 }],
    kelp: [{ from: 0.02, to: 0.125, cover: 0.75 }, { from: 0.235, to: 0.385, cover: 0.8 }, { from: 0.655, to: 0.83, cover: 0.75 }],
    jets: [{ at: 0.18, dir: 165, speed: 2.8, span: 10 }, { at: 0.44, dir: 20, speed: 3.2, span: 9 }, { at: 0.88, dir: 190, speed: 2.6, span: 9 }],
    eddies: [{ at: 0.6, off: -0.15, r: 10, spin: -1, speed: 2.6 }],
    wells: [{ at: 0.53, off: 0.2, r: 9, speed: 1.6 }, { at: 0.66, off: -0.1, r: 8, speed: -1.4 }],
    surge: { from: 0.24, to: 0.8, amp: 2.0, period: 7.5 }, pillars: 14,
    jellies: [{ at: 0.27, count: 10, low: 0.08, high: 0.6 }, { at: 0.5, count: 12, low: 0.1, high: 0.7 }, { at: 0.75, count: 14, low: 0.06, high: 0.7 }],
    goalRadius: 6, star2: 24, star3: 46 }
];

export const KELP_STRIDE = 8;       // x, y (the seabed), z, height, seed, the current it stands in (x, z: m/s), kind (0 kelp, 1 seagrass)
export const SEA_ROCK_STRIDE = 8;   // x, base y, z, yaw, radius, height, tint, -

/**
 * The shape a swimmer is kept out of round a rock, which is also the shape the picture keeps the rock inside
 * (less a skin, so the eye never comes through it). Above its middle a rock is a dome: an egg's for a boulder,
 * squarer for a stack. Below, it is a column going down into the sand. A boulder is widest half-way up and a
 * stack low down. `wide` and `off` make the radius it is kept out of from its own; `over` is added to its height.
 */
export const ROCK_KEEP = { wide: 1.15, off: 0.4, over: 0.5, middle: 0.3, column: 12, dome: 0.6, skin: 0.22 };

/** How much of a column a rock is, by its height over its radius: a boulder 0, a stack 1. The picture shapes it by the same measure. */
export const stackOf = (r, height) => smoothstep(1.5, 4, height / r);

/** The height of a rock's widest part: where its dome sits on its column. */
export const rockMiddle = rock => rock.y - 2 * rock.half * ROCK_KEEP.middle * (rock.stack || 0);

/** Where a point stands to a rock: under 1 inside the shape a swimmer is kept out of, 1 on it, and over 1 clear. */
export function rockReach(rock, x, y, z) {
  const K = ROCK_KEEP, k = rock.stack || 0, mid = rockMiddle(rock), dy = y - mid, low = dy < 0;
  const flat = Math.hypot(x - rock.x, z - rock.z) / (rock.r * K.wide + K.off);
  const tall = Math.abs(dy) / ((low ? mid - (rock.y - rock.half) : rock.y + rock.half - mid) + K.over);
  const p = low ? K.column : 2 + K.dome * k;
  return Math.pow(Math.pow(flat, p) + Math.pow(tall, p), 1 / p);
}
export const JELLY_STRIDE = 8;      // the middle of its drift (x, y, z), bell radius, drift radius, rate (rad/s), two phases
export const SCHOOL_STRIDE = 8;     // the middle of the school (x, y, z), its radius, how many fish, the current there (x, z: m/s), seed

/** Where a jellyfish is at time `t`: a slow circle, bobbing. The picture and the sting both use this. */
export function jellyAt(J, o, t, out = [0, 0, 0]) {
  const a = J[o + 4], w = J[o + 5], p = J[o + 6], q = J[o + 7];
  out[0] = J[o] + a * Math.sin(w * t + p);
  out[1] = J[o + 1] + 0.45 * a * Math.sin(0.7 * w * t + q);
  out[2] = J[o + 2] + a * Math.cos(w * t + p);
  return out;
}

// ---------------------------------------------------------------------------------------------
// The world

const CELL = 8;
function buckets() {
  const map = new Map(), key = (ix, iz) => (ix + 512) * 4096 + iz + 512;
  return {
    add(x, z, reach, item) {
      for (let ix = Math.floor((x - reach) / CELL); ix <= Math.floor((x + reach) / CELL); ix++) {
        for (let iz = Math.floor((z - reach) / CELL); iz <= Math.floor((z + reach) / CELL); iz++) {
          const k = key(ix, iz), list = map.get(k);
          if (list) list.push(item); else map.set(k, [item]);
        }
      }
    },
    at(x, z) { return map.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || NONE; }
  };
}
const NONE = [];

/**
 * Builds one stretch of sea from its level. `progress(fraction)` is called between stages; with `yieldToUI`
 * the build lets the page breathe.
 */
export async function buildSea(L, { progress = () => {}, yieldToUI = false } = {}) {
  const step = async f => { progress(f); if (yieldToUI) await pause(); };
  const rnd = mulberry32(L.seed), N = makeNoise(L.seed + 17), Lc = L.course;
  const ph = Array.from({ length: 8 }, () => rnd() * TAU);

  // --- the channel: where its middle runs, how wide it is, how deep
  const cx = z => L.meander * (11 * Math.sin(z / 61 + ph[0]) + 5 * Math.sin(z / 27 + ph[1]));
  const half = z => {
    let w = L.width * (1 + 0.16 * Math.sin(z / 41 + ph[2]));
    for (const n of L.narrows) w = lerp(w, n.width, Math.exp(-(((z - n.at * Lc) / (n.span || 16)) ** 2)));
    return (w + 10 * (Math.exp(-((z / 26) ** 2)) + Math.exp(-(((z - Lc) / 26) ** 2)))) / 2;
  };
  const bed = z => -(L.depth + 1.8 * Math.sin(z / 57 + ph[3]) + 0.9 * Math.sin(z / 19 + ph[4]));
  const tangent = z => Math.atan((cx(z + 2) - cx(z - 2)) / 4);
  // the line kept clear of kelp and rock: it wanders from side to side, and the stands close in around it
  const laneX = z => cx(z) + 0.45 * Math.sin(z / 31 + ph[5]) * Math.max(0, half(z) - 4);
  const zT0 = -44, zT1 = Lc + 46, halfX = 66, cell = 1;
  const edge = (x, z) => Math.max(Math.abs(x - cx(z)) - half(z), -30 - z, z - (Lc + 32));
  const shape = (x, z) => {
    const rise = smoothstep(-3, 12.5, edge(x, z) + 2.6 * N.fbm(x, z, 23, 3));
    const sand = 0.7 * N.fbm(x, z, 17, 3, cell) + 0.22 * N.fbm(x + 40, z, 5, 2, cell);
    // the reef's face: buttresses and gullies down it, broken into ledges
    const face = rise * (1 - rise) * (11 * N.ridged(x, z, 13, 3, cell) - 3) + rise * 1.4 * N.fbm(x, z, 6, 3, cell);
    const climb = rise * (L.depth + 5.5) + face, tread = 2.7, at = climb / tread, whole = Math.floor(at);
    const reef = lerp(climb, (whole + smoothstep(0.5, 0.95, at - whole)) * tread, 0.6 * smoothstep(0.03, 0.2, rise));
    return Math.min(bed(z) + sand + reef, 3.2 + 0.8 * N.fbm(x, z, 13, 2));
  };

  const nx = Math.round(2 * halfX / cell) + 1, nz = Math.round((zT1 - zT0) / cell) + 1;
  const xs = new Float32Array(nx), zs = new Float32Array(nz), h = new Float32Array(nx * nz);
  for (let i = 0; i < nx; i++) xs[i] = -halfX + i * cell;
  for (let j = 0; j < nz; j++) zs[j] = zT0 + j * cell;
  for (let j = 0, k = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++, k++) h[k] = shape(xs[i], zs[j]);
    if (yieldToUI && j % 96 === 95) await step(0.05 + 0.55 * j / nz);
  }
  const heightAt = (x, z) => {
    const fx = clamp((x + halfX) / cell, 0, nx - 1.001), fz = clamp((z - zT0) / cell, 0, nz - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * nx + i;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + nx] * (1 - u) + h[k + nx + 1] * u) * v;
  };
  const normals = new Int8Array(nx * nz * 4);
  for (let j = 0, k = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++, k++) {
      const sx = (h[j * nx + Math.min(i + 1, nx - 1)] - h[j * nx + Math.max(i - 1, 0)]) / (2 * cell);
      const sz = (h[Math.min(j + 1, nz - 1) * nx + i] - h[Math.max(j - 1, 0) * nx + i]) / (2 * cell);
      const len = Math.hypot(sx, 1, sz), o = k * 4;
      normals[o] = Math.round(-sx / len * 127); normals[o + 1] = Math.round(127 / len); normals[o + 2] = Math.round(-sz / len * 127);
    }
  }
  await step(0.64);

  const start = { x: cx(0), z: 0, y: 0, heading: tangent(0) };
  start.y = heightAt(start.x, 0) + 3.2;
  const goal = { x: laneX(Lc), z: Lc, y: 0, r: L.goalRadius };
  goal.y = heightAt(goal.x, goal.z);

  // --- the currents
  const jets = L.jets.map(j => ({ z: j.at * Lc, span: j.span, vx: Math.cos(j.dir * DEG) * j.speed, vz: Math.sin(j.dir * DEG) * j.speed, speed: j.speed, dir: j.dir }));
  const eddies = L.eddies.map(e => { const z = e.at * Lc; return { x: cx(z) + e.off * half(z), z, r: e.r, spin: e.spin, speed: e.speed }; });
  const wells = L.wells.map(w => { const z = w.at * Lc; return { x: cx(z) + w.off * half(z), z, r: w.r, speed: w.speed }; });
  const surge = L.surge && { from: L.surge.from * Lc, to: L.surge.to * Lc, amp: L.surge.amp, rate: TAU / L.surge.period, period: L.surge.period };
  // calm water round the start and the ring
  const calm = z => smoothstep(-4, 24, z) * (1 - smoothstep(Lc - 24, Lc - 5, z));
  const streamAt = z => L.stream * clamp(Math.pow(L.width / (2 * half(z)), 0.85), 0.6, 2.3) * calm(z);
  /** The water's own velocity at a point and a time, m/s. */
  const currentAt = (x, y, z, t, out = [0, 0, 0]) => {
    const up = y - heightAt(x, z), th = tangent(z), room = half(z) - Math.abs(x - cx(z));
    const low = smoothstep(0.4, SEA.bottomReach, up), side = smoothstep(0.5, SEA.wallReach, room);
    const shelter = lerp(SEA.bottom, 1, low) * lerp(SEA.wall, 1, side), fade = calm(z);
    let along = -streamAt(z) * shelter;
    if (surge) along += surge.amp * Math.sin(surge.rate * t) * smoothstep(surge.from - 12, surge.from + 12, z) * (1 - smoothstep(surge.to - 12, surge.to + 12, z)) * shelter;
    let vx = Math.sin(th) * along, vz = Math.cos(th) * along, vy = 0;
    const open = lerp(0.55, 1, low) * smoothstep(-6, 1, room);
    for (const j of jets) {
      const g = Math.exp(-(((z - j.z) / j.span) ** 2)) * open;
      if (g > 0.003) { vx += j.vx * g; vz += j.vz * g; }
    }
    for (const e of eddies) {
      const dx = x - e.x, dz = z - e.z, q = Math.hypot(dx, dz) / e.r;
      if (q > 0.02 && q < 3.2) {
        const sp = e.speed * q * Math.exp(0.5 * (1 - q * q)) * e.spin * lerp(0.5, 1, low) * fade / (q * e.r);
        vx += -dz * sp; vz += dx * sp;
      }
    }
    for (const w of wells) {
      const q = Math.hypot(x - w.x, z - w.z) / w.r;
      if (q < 2.6) vy += w.speed * Math.exp(-q * q) * smoothstep(0, 2.5, up) * smoothstep(0, 2.5, -y);
    }
    out[0] = vx; out[1] = vy; out[2] = vz;
    return out;
  };

  // --- kelp: stands that hold a swimmer, each a ring of fronds; and seagrass, which is only to look at
  const inKelp = z => { for (const k of L.kelp) if (z > k.from * Lc && z < k.to * Lc) return k.cover; return 0.04; };
  // a jet or an eddy scours the seabed bare: nobody is pinned in a stand by the water crossing it
  const scoured = (x, z, r) => jets.some(j => Math.abs(z - j.z) < 1.7 * j.span + r) || eddies.some(e => Math.hypot(x - e.x, z - e.z) < 1.5 * e.r + r);
  const stands = [], standHash = buckets(), kelp = [], c3 = [0, 0, 0];
  const clearOfEnds = (x, z, r) => Math.hypot(x - start.x, z - start.z) > 13 + r && Math.hypot(x - goal.x, z - goal.z) > goal.r + 5 + r;
  for (let z = 6; z < Lc - 4; z += 6) {
    const hw = half(z), cover = inKelp(z);
    for (let u = -hw + 1; u < hw - 1; u += 6) {
      if (rnd() > cover) { rnd(); rnd(); rnd(); rnd(); continue; }
      const x = cx(z) + u + (rnd() - 0.5) * 4, zz = z + (rnd() - 0.5) * 4, r = 2.6 + 2.2 * rnd(), ht = 6.5 + 4.5 * rnd();
      if (Math.abs(x - laneX(zz)) < r + 2.7 || edge(x, zz) > -1.5 || !clearOfEnds(x, zz, r) || scoured(x, zz, r)) continue;
      const floor = heightAt(x, zz), stand = { x, z: zz, r, top: Math.min(floor + ht, -2.2), floor };
      if (stand.top - floor < 3.5) continue;
      stands.push(stand);
      standHash.add(x, zz, r, stand);
    }
  }
  const frond = (x, z, height, kind) => {
    const y = heightAt(x, z);
    currentAt(x, y + Math.max(1, 0.6 * height), z, 0, c3);
    kelp.push(x, y - 0.15, z, height, rnd(), c3[0], c3[2], kind);
  };
  for (const s of stands) {
    const n = Math.round(4 + 1.5 * s.r * s.r);
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, d = Math.sqrt(rnd()) * s.r * 0.92;
      frond(s.x + Math.cos(a) * d, s.z + Math.sin(a) * d, (s.top - s.floor) * (0.72 + 0.3 * rnd()) * (1 - 0.25 * (d / s.r) ** 2), 0);
    }
  }
  await step(0.74);
  for (let z = zT0 + 14; z < zT1 - 14; z += 1.7) {
    for (let x = cx(z) - half(z) - 3; x < cx(z) + half(z) + 3; x += 1.7) {
      const px = x + (rnd() - 0.5) * 1.6, pz = z + (rnd() - 0.5) * 1.6, keep = rnd(), size = rnd();
      if (keep > smoothstep(-0.1, 0.5, N.fbm(px, pz, 13, 2)) * 0.8 || edge(px, pz) > 1 || Math.hypot(px - goal.x, pz - goal.z) < goal.r + 1) continue;
      frond(px, pz, 0.45 + 0.75 * size, 1);
    }
  }
  await step(0.82);

  // --- rock: boulders on the seabed, and stacks that stand up into the water
  const rocks = [], rockList = [], rockHash = buckets();
  const rock = (x, z, r, height) => {
    const base = heightAt(x, z) - 0.3 * r, item = { x, y: base + height / 2, z, r, half: height / 2, stack: stackOf(r, height) };
    rocks.push(x, base, z, rnd() * TAU, r, height, rnd(), 0);
    rockList.push(item);
    rockHash.add(x, z, r + 1.5, item);
  };
  const rockFits = (x, z, r) => Math.abs(x - laneX(z)) > r + 3.2 && clearOfEnds(x, z, r) && stands.every(s => Math.hypot(x - s.x, z - s.z) > s.r + r + 0.5);
  for (let i = 0, placed = 0; placed < L.pillars && i < 400; i++) {
    const z = lerp(18, Lc - 16, rnd()), x = cx(z) + (rnd() * 2 - 1) * (half(z) - 3), r = 1.9 + 1.5 * rnd(), height = 7 + 6 * rnd();
    if (half(z) < 9 || !rockFits(x, z, r)) continue;
    rock(x, z, r, Math.min(height, -1.5 - heightAt(x, z)));
    placed++;
  }
  for (let i = 0, n = Math.round(Lc * 0.5); i < n; i++) {
    const z = lerp(zT0 + 16, zT1 - 16, rnd()), side = rnd() < 0.5 ? -1 : 1, hug = rnd() < 0.6;
    const x = cx(z) + (hug ? side * (half(z) - 3 * rnd() + 2.5 * rnd()) : (rnd() * 2 - 1) * half(z)), r = 0.6 + 1.5 * rnd() * rnd();
    if (!rockFits(x, z, r) || edge(x, z) > 4) continue;
    rock(x, z, r, r * (1.1 + 0.6 * rnd()));
  }
  await step(0.9);

  // --- jellyfish, in swarms across the channel
  const jellies = [];
  for (const swarm of L.jellies) {
    const z0 = swarm.at * Lc;
    for (let i = 0; i < swarm.count; i++) {
      const z = z0 + (rnd() - 0.5) * 22, hw = half(z) - 2, x = cx(z) + (rnd() * 2 - 1) * hw;
      const floor = heightAt(x, z), water = -1.5 - floor, size = 0.42 + 0.34 * rnd();
      const y = floor + water * lerp(swarm.low, swarm.high, rnd());
      jellies.push(x, Math.max(y, floor + 1.4), z, size, 0.9 + 1.5 * rnd(), TAU / (11 + 8 * rnd()) * (rnd() < 0.5 ? -1 : 1), rnd() * TAU, rnd() * TAU);
    }
  }
  await step(0.96);

  // --- fish, in schools where the water is slack: low beside the clear lane, and in under the reef. They are
  // only to look at, and to learn from: where they hold their place, a swimmer can too
  const schools = [];
  for (let i = 0, want = Math.round(Lc / 24); schools.length < want * SCHOOL_STRIDE && i < 400; i++) {
    const z = lerp(14, Lc - 12, rnd()), low = rnd() < 0.65, side = rnd() < 0.5 ? -1 : 1, a = rnd(), b = rnd(), r = 1.2 + 1.1 * rnd(), count = Math.round(14 + 22 * rnd()), seed = rnd();
    const x = low ? laneX(z) + side * (1.5 + 2.5 * a) : cx(z) + side * (half(z) - 1.5 - 2 * a);
    const y = heightAt(x, z) + (low ? 1.0 + 0.9 * b : 1.6 + 2.2 * b);
    // room for the whole school over the seabed and under the surface, and clear of rock
    if (y > -2.5 || [[r, 0], [-r, 0], [0, r], [0, -r]].some(([dx, dz]) => heightAt(x + dx, z + dz) > y - 0.7)) continue;
    if (rockList.some(k => Math.hypot(x - k.x, z - k.z) < k.r + r + 0.5)) continue;
    currentAt(x, y, z, 0, c3);
    if (Math.hypot(c3[0], c3[2]) > SLACK * Math.max(streamAt(z), 0.3)) continue;
    schools.push(x, y, z, r, count, c3[0], c3[2], seed);
  }

  const world = {
    sea: true, level: L, seed: L.seed,
    grid: { nx, nz, xs, zs, h, normals, cell }, bounds: { halfX, zT0, zT1 },
    heightAt, currentAt, start, goal,
    channel: { cx, half, bed, tangent, laneX, edge, streamAt },
    jets, eddies, wells, surge,
    stands, standHash, kelp: new Float32Array(kelp), kelpCount: kelp.length / KELP_STRIDE,
    rocks: new Float32Array(rocks), rockCount: rocks.length / SEA_ROCK_STRIDE, rockList, rockHash,
    jellies: new Float32Array(jellies), jellyCount: jellies.length / JELLY_STRIDE,
    schools: new Float32Array(schools), schoolCount: schools.length / SCHOOL_STRIDE,
    sun: (() => { const el = 62 * DEG, az = 0.7; return [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)]; })()
  };
  await step(1);
  return world;
}

/** How much of their speed a swimmer keeps at a point: 1 in open water, down to `SEA.kelpCore` in the middle of a stand. */
export function kelpHold(world, x, y, z) {
  let keep = 1;
  for (const s of world.standHash.at(x, z)) {
    const q = Math.hypot(x - s.x, z - s.z) / s.r;
    if (q >= 1 || y > s.top) continue;
    const inside = (1 - smoothstep(0.3, 1, q)) * smoothstep(0, SEA.kelpClear, s.top - y);
    keep = Math.min(keep, lerp(1, SEA.kelpCore, inside));
  }
  return keep;
}

// ---------------------------------------------------------------------------------------------
// The swim

export function createSwim(world) {
  const st = world.start, g = world.goal;
  return {
    phase: 'ready', t: 0, left: world.level.limit,
    x: st.x, y: st.y, z: st.z, psi: st.heading, theta: 0, roll: 0, v: 0,
    spin: 0, lift: 0,                  // how fast the heading and the nose are turning
    gvx: 0, gvy: 0, gvz: 0,            // over the seabed
    cx: 0, cy: 0, cz: 0,               // the current here
    stamina: 1, winded: false, sprinting: false, stun: 0, immune: 0, hold: 1, bumped: 0, tangled: 0,
    depth: -st.y, above: st.y - world.heightAt(st.x, st.z), dGoal: Math.hypot(st.x - g.x, st.z - g.z),
    events: [], result: null,
    stats: { time: 0, distance: 0, swum: 0, sprint: 0, tangled: 0, stings: 0, bumps: 0, maxCurrent: 0, winded: 0 }
  };
}

export function dive(s) {
  if (s.phase !== 'ready') return;
  s.phase = 'swim';
  s.v = 0.6 * SWIMMER.cruise;
}

const V3 = [0, 0, 0];

/** One step of the swim. `input`: steer -1..1 (right is positive), pitch -1..1 (up is positive), sprint. */
export function stepSwim(world, s, input, dt) {
  if (s.phase !== 'swim') return;
  const L = world.level, W = SWIMMER, st = s.stats;
  s.t += dt; st.time = s.t;
  s.left = Math.max(0, L.limit - s.t);
  s.stun = Math.max(0, s.stun - dt); s.immune = Math.max(0, s.immune - dt);
  s.bumped = Math.max(0, s.bumped - dt); s.tangled = Math.max(0, s.tangled - dt);

  // --- where the swimmer points
  const steer = clamp(input.steer || 0, -1, 1), nose = clamp(input.pitch || 0, -1, 1), dazed = s.stun > 0;
  // a turn comes on over a moment and stops sooner than it starts, so a tap is a small correction and letting go holds the line
  const round = steer * W.turn * (dazed ? 0.55 : 1), easing = Math.abs(round) < Math.abs(s.spin) || round * s.spin < 0;
  s.spin += (round - s.spin) * (1 - Math.exp(-dt / (easing ? W.turnOut : W.turnIn)));
  s.psi += s.spin * dt;
  if (s.psi > Math.PI) s.psi -= TAU; else if (s.psi < -Math.PI) s.psi += TAU;
  // the nose goes to the angle asked for fast while it is far from it and slowly as it arrives
  const want = nose * W.pitchMax, most = nose ? W.pitchRate : W.levelRate;
  s.lift += (clamp((want - s.theta) * W.pitchPull, -most, most) - s.lift) * (1 - Math.exp(-dt / W.pitchIn));
  s.theta = clamp(s.theta + s.lift * dt, -W.pitchMax, W.pitchMax);
  s.roll += (s.spin / W.turn * 0.26 - s.roll) * Math.min(1, 5 * dt);

  // --- the kick
  s.sprinting = !!input.sprint && !s.winded && !dazed && s.stamina > 0;
  if (s.sprinting) {
    s.stamina -= dt / W.sprintFor; st.sprint += dt;
    if (s.stamina <= 0) { s.stamina = 0; s.winded = true; s.sprinting = false; st.winded++; s.events.push({ type: 'winded' }); }
  } else {
    s.stamina = Math.min(1, s.stamina + dt / W.recoverIn);
    if (s.winded && s.stamina >= W.winded) s.winded = false;
  }
  s.hold = kelpHold(world, s.x, s.y, s.z);
  if (s.hold < 0.8) {
    st.tangled += dt;
    if (s.tangled <= 0) s.events.push({ type: 'tangle' });
    s.tangled = 3.5;
  }
  const target = (s.sprinting ? W.sprint : W.cruise) * s.hold * (dazed ? SEA.stunSpeed : 1);
  s.v += clamp(target - s.v, -W.ease * dt, W.accel * dt);
  // kelp takes speed off at once: it is in the way, not only slow to push through
  if (s.v > target + 0.6) s.v -= (s.v - target - 0.6) * Math.min(1, 6 * dt);

  // --- the water carries the swimmer with it
  const c = world.currentAt(s.x, s.y, s.z, s.t, V3);
  s.cx = c[0]; s.cy = c[1]; s.cz = c[2];
  const strength = Math.hypot(c[0], c[1], c[2]);
  if (strength > st.maxCurrent) st.maxCurrent = strength;
  const ct = Math.cos(s.theta), dx = Math.sin(s.psi) * ct, dy = Math.sin(s.theta), dz = Math.cos(s.psi) * ct;
  let vx = s.v * dx + c[0], vy = s.v * dy + c[1], vz = s.v * dz + c[2];
  let x = s.x + vx * dt, y = s.y + vy * dt, z = s.z + vz * dt;

  // --- rock: pushed out along the way from its middle
  let bump = false;
  // (twice over: where two rocks stand into each other, the push out of one is a push into the other)
  for (let pass = 0; pass < 2; pass++) for (const r of world.rockHash.at(x, z)) {
    const q = rockReach(r, x, y, z);
    if (q >= 1 || q < 1e-6) continue;
    const my = rockMiddle(r);
    if (y < my) {
      // below its widest part it is a column: out sideways, not down into the sand
      const K = ROCK_KEEP, tall = (my - y) / (my - (r.y - r.half) + K.over), flat = Math.hypot(x - r.x, z - r.z) / (r.r * K.wide + K.off);
      const k = Math.pow(1 - Math.pow(tall, K.column), 1 / K.column) / Math.max(flat, 1e-6);
      x = r.x + (x - r.x) * k; z = r.z + (z - r.z) * k;
    } else { x = r.x + (x - r.x) / q; y = my + (y - my) / q; z = r.z + (z - r.z) / q; }
    bump = true;
  }
  // --- the seabed, the reef and the surface
  const top = -W.surface;
  const fits = (px, pz) => world.heightAt(px, pz) + W.floor <= top;
  if (!fits(x, z)) {
    bump = true;
    if (fits(x, s.z)) z = s.z; else if (fits(s.x, z)) x = s.x; else { x = s.x; z = s.z; }
  }
  const floor = world.heightAt(x, z) + W.floor;
  if (y < floor) { y = floor; if (s.theta < 0) { s.theta *= Math.max(0, 1 - 4 * dt); s.lift = Math.max(s.lift, 0); } }
  if (y > top) { y = top; if (s.theta > 0) { s.theta *= Math.max(0, 1 - 4 * dt); s.lift = Math.min(s.lift, 0); } }
  if (bump) {
    s.v *= Math.max(0, 1 - 3 * dt);
    if (s.bumped <= 0) { st.bumps++; s.events.push({ type: 'bump' }); }
    s.bumped = 1.2;
  }
  s.gvx = (x - s.x) / dt; s.gvy = (y - s.y) / dt; s.gvz = (z - s.z) / dt;
  st.distance += Math.hypot(x - s.x, y - s.y, z - s.z);
  st.swum += s.v * dt;
  s.x = x; s.y = y; s.z = z;
  s.depth = -y; s.above = y - (floor - W.floor);

  // --- jellyfish
  if (s.immune <= 0) {
    const J = world.jellies;
    for (let o = 0; o < J.length; o += JELLY_STRIDE) {
      if (Math.abs(J[o + 2] - z) > 8 || Math.abs(J[o] - x) > 8) continue;
      const p = jellyAt(J, o, s.t, V3), size = J[o + 3], flat = Math.hypot(x - p[0], z - p[2]), below = p[1] - y;
      const bell = Math.hypot(flat, below) < size + 0.5, trail = flat < 0.6 * size + 0.4 && below > 0 && below < SEA.tentacles * size + 0.4;
      if (!bell && !trail) continue;
      s.stun = SEA.stun; s.immune = SEA.immune; st.stings++;
      s.events.push({ type: 'sting' });
      break;
    }
  }

  // --- the ring, and the clock
  const g = world.goal;
  s.dGoal = Math.hypot(x - g.x, z - g.z);
  if (s.dGoal <= g.r) {
    s.phase = 'done';
    s.result = { success: true, left: s.left, score: scoreSwim(L, st, s.left) };
    s.events.push({ type: 'arrive' });
  } else if (s.left <= 0) {
    s.phase = 'done';
    s.result = { success: false, reason: 'time', distance: s.dGoal - g.r };
    s.events.push({ type: 'timeout' });
  }
}

/** Points for a swim that reached the ring with `left` seconds on the clock. */
export function scoreSwim(L, stats, left) {
  const time = Math.round(Math.max(0, left) * SEA_SCORE.perSecond), clean = stats.stings === 0 ? SEA_SCORE.clean : 0;
  return { arrive: SEA_SCORE.arrive, time, clean, total: SEA_SCORE.arrive + time + clean, stars: left >= L.star3 ? 3 : left >= L.star2 ? 2 : 1 };
}

// ---------------------------------------------------------------------------------------------
// A swimmer that knows the water: for the checks, and for looking at a level without swimming it

export function createSwimPilot(world, { sloppy = 0, seed = 1, naive = false, lazy = false } = {}) {
  return { sloppy, naive, lazy, rnd: mulberry32(seed * 7919 + 3), wander: 0, held: 0, sprint: false, p: [0, 0, 0], c: [0, 0, 0] };
}

/**
 * Low along the clear lane, where the stream is weakest; crabbing into whatever crosses it; a hard kick where
 * there is breath for it; and around the jellyfish. A `lazy` one kicks hard only where the water all but stops it; a
 * `naive` one swims up the middle at half depth and never kicks hard.
 */
export function swimPilotInput(world, s, pilot, dt) {
  const ch = world.channel, g = world.goal, W = SWIMMER;
  const ahead = pilot.naive ? 8 : 6;
  let tz = s.z + ahead, tx, ty;
  const closing = Math.hypot(g.x - s.x, g.z - s.z) < 22 || tz >= g.z;
  if (closing) { tx = g.x; tz = g.z; } else tx = pilot.naive ? ch.cx(tz) : ch.laneX(tz);
  const floor = world.heightAt(tx, tz);
  ty = pilot.naive ? floor * 0.5 : floor + 1.35;
  // pushed into a stand: up and over it
  pilot.held = s.hold < 0.9 ? pilot.held + dt : Math.max(0, pilot.held - 3 * dt);
  if (pilot.held > 0.8 && !pilot.naive) ty = s.y + 5;
  if (pilot.sloppy) {
    pilot.wander += (pilot.rnd() - 0.5) * 2.2 * dt * 8; pilot.wander *= 1 - 0.6 * dt;
    tx += clamp(pilot.wander, -1, 1) * 1.6 * pilot.sloppy; ty += 0.8 * pilot.sloppy * Math.sin(s.t * 0.9);
  }
  if (!pilot.naive) {
    // step aside from a jellyfish that floats on the way
    const J = world.jellies;
    for (let o = 0; o < J.length; o += JELLY_STRIDE) {
      if (Math.abs(J[o + 2] - s.z) > 13) continue;
      const p = jellyAt(J, o, s.t + 0.8, pilot.p), size = J[o + 3];
      const ux = tx - s.x, uz = tz - s.z, ul = Math.hypot(ux, uz) || 1, along = ((p[0] - s.x) * ux + (p[2] - s.z) * uz) / ul;
      if (along < -1 || along > 11) continue;
      const across = ((p[0] - s.x) * uz - (p[2] - s.z) * ux) / ul, reach = size + 1.5;
      if (Math.abs(across) > reach || p[1] < s.y - 1.2 || p[1] - SEA.tentacles * size - 1.2 > s.y) continue;
      const push = (reach - Math.abs(across) + 0.6) * (across >= 0 ? -1 : 1);
      tx += uz / ul * push; tz -= ux / ul * push;
    }
    // and from rock: the lane is clear of it, but a swimmer set off the lane by a cross-stream or a jellyfish is not
    for (const r of world.rockHash.at(s.x + (tx - s.x) * 0.5, s.z + (tz - s.z) * 0.5)) {
      const ux = tx - s.x, uz = tz - s.z, ul = Math.hypot(ux, uz) || 1, along = ((r.x - s.x) * ux + (r.z - s.z) * uz) / ul;
      const reach = r.r * ROCK_KEEP.wide + ROCK_KEEP.off + 0.7;
      if (along < -reach || along > 9 || s.y > r.y + r.half + ROCK_KEEP.over + 0.6) continue;
      const across = ((r.x - s.x) * uz - (r.z - s.z) * ux) / ul;
      if (Math.abs(across) > reach) continue;
      const push = (reach - Math.abs(across) + 0.3) * (across >= 0 ? -1 : 1);
      tx += uz / ul * push; tz -= ux / ul * push;
    }
  }
  // the heading that makes good the line to the target through the water as it moves
  const c = world.currentAt(s.x, s.y, s.z, s.t, pilot.c);
  const bx = tx - s.x, bz = tz - s.z, bl = Math.hypot(bx, bz) || 1, ux = bx / bl, uz = bz / bl;
  const cross = c[0] * uz - c[2] * ux, alongC = c[0] * ux + c[2] * uz, speed = Math.max(s.v, 1.2);
  const crab = pilot.naive ? 0 : Math.asin(clamp(-cross / speed, -0.85, 0.85));
  let turn = Math.atan2(ux, uz) - crab - s.psi;
  while (turn > Math.PI) turn -= TAU; while (turn < -Math.PI) turn += TAU;
  const steer = clamp(turn * 2.6, -1, 1);
  const climb = clamp(((ty - s.y) * 0.9 - c[1]) / speed, -0.6, 0.6), pitch = clamp((Math.asin(climb) - s.theta) * 3 + climb, -1, 1);
  const made = speed * Math.cos(crab) + alongC;
  if (pilot.naive) pilot.sprint = false;
  else if (pilot.sprint) pilot.sprint = !s.winded && s.stamina > 0.06 && (!pilot.lazy || made < 2.6 || Math.abs(cross) > 1.2);
  else pilot.sprint = !s.winded && (pilot.lazy ? s.stamina > 0.5 && (made < 1.5 || Math.abs(cross) > 1.7) : s.stamina > 0.75 || (s.stamina > 0.4 && (made < 1.5 || Math.abs(cross) > 1.7)));
  return { steer, pitch, sprint: pilot.sprint };
}
