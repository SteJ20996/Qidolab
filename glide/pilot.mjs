// An autopilot that flies with the same three controls as a player.
// The checks use it to prove every level can be landed; the menu uses it for the fly-through.
import { GLIDER, G, TREE_STRIDE, clamp, lerp, mulberry32, treeRadius } from './engine.mjs';

const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// Final approach: ride a slope between the clean glide and the fully braked one, then hold the brake in.
const FLARE_HEIGHT = 2.2;
// How far a braked descent carries from this height and speed: a long float while slowing, then about 3.3 to 1.
export const brakedReach = (height, v) => Math.max(0, v - GLIDER.vBrake) * 5.5 + Math.max(0, height - 0.4) * 3.35;

/**
 * `daring` (0..1) passes the gate trees closer.
 * `sloppy` (0..1) adds a human-like reaction delay, wandering hands and mistimed flares.
 */
export function createPilot(world, { sloppy = 0, daring = 0, seed = 1 } = {}) {
  const T = world.trees, line = world.line;
  const gates = world.gates.map(i => { const o = i * TREE_STRIDE, z = T[o + 2]; return { o, z, side: T[o] > line.x(z) ? 1 : -1, push: 0 }; });
  // The line to fly: the open line, bent around each gate tree to leave it the room asked for.
  const path = z => {
    let x = line.x(z);
    for (const g of gates) {
      if (!g.push) continue;
      const q = (z - g.z) / (30 + 3 * Math.abs(g.push));
      if (q > -3 && q < 3) x += g.push * Math.exp(-q * q);
    }
    return x;
  };
  return {
    path, gates, room: lerp(8.5, 2.3, daring), aim: 0, braking: false, committed: false, flare: false,
    sloppy, rnd: mulberry32(seed), queue: [], wander: 0, wanderTo: 0, wanderAt: 0, flareAt: FLARE_HEIGHT
  };
}

// Size up the gate trees ahead at the height they will be passed.
function planGates(world, s, pilot, dt) {
  const T = world.trees, line = world.line;
  for (const g of pilot.gates) {
    const ahead = g.z - s.z;
    if (ahead < -8 || ahead > 170) continue;
    const rel = s.y - 0.5 + line.y(g.z) - line.y(s.z) - T[g.o + 1];
    let radius = 0;
    for (let k = -2; k <= 2; k++) radius = Math.max(radius, treeRadius(T, g.o, Math.max(0, rel + k * 1.5)));
    const limit = line.half(g.z) - 6;
    const want = clamp(T[g.o] - g.side * (radius + GLIDER.body + pilot.room) - line.x(g.z), -limit, limit);
    g.push = g.push ? g.push + (want - g.push) * Math.min(1, dt * 2) : want;
  }
}

export function pilotInput(world, s, pilot, dt = 1 / 120) {
  const lz = world.lz, path = pilot.path, feet = s.agl, height = s.y - GLIDER.feet - lz.y;
  const final = s.dLZ < 240 && s.z > lz.z - 300;

  // Where to point: along the open line, leaning into its bends, crabbing into the wind.
  planGates(world, s, pilot, dt);
  let steer = 0;
  if (s.z < lz.z + 3) {
    const z = s.z, zc = z + 0.35 * s.v;
    const slope = (path(z + 5) - path(z - 5)) / 10, curve = (path(zc + 10) - 2 * path(zc) + path(zc - 10)) / 100;
    const track = Math.atan(slope) + Math.atan((path(z) - s.x) / 18);
    const lead = Math.atan(s.v * s.v * curve / Math.pow(1 + slope * slope, 1.5) / G);
    const cross = s.wx * Math.cos(track) - s.wz * Math.sin(track);
    const error = wrap(track - Math.asin(clamp(cross / s.v, -0.5, 0.5)) - s.psi);
    const bank = lead + Math.atan(clamp(error * 1.6, -0.7, 0.7) * s.v / G);
    steer = clamp(bank / (0.72 * GLIDER.bankMax), -0.97, 0.97);
  }

  // Height: stay inside the band of air the forest leaves open. On final, glide clean until a braked
  // descent would just reach the ring, then hold the brake and trim it to land in the middle.
  let brake = 0, reach = 0;
  if (!final) {
    const above = s.y - world.line.y(s.z);
    if (pilot.braking) { if (above < 2.5) pilot.braking = false; }
    else if (above > 6) pilot.braking = true;
    brake = pilot.braking ? 1 : 0;
  } else {
    const togo = s.dLZ * (s.z > lz.z ? -1 : 1) + pilot.aim;
    reach = brakedReach(height, s.v);
    if (!pilot.committed) { pilot.braking = false; if (reach >= togo) pilot.committed = true; }
    if (pilot.committed) brake = clamp(1 + (reach - togo) / 10, 0.55, 1);
  }
  if (!pilot.flare && feet <= pilot.flareAt && s.t > 3) pilot.flare = true;
  if (pilot.flare) brake = 1;
  // Let go for a moment when a gust or a turn brings the stall close.
  else if (s.v < GLIDER.stall * Math.sqrt(s.load) * 1.07) brake = 0;

  if (pilot.sloppy > 0) {
    // Hands that wander and react late.
    if (s.t >= pilot.wanderAt) {
      pilot.wanderTo = (pilot.rnd() - 0.5) * 0.5 * pilot.sloppy;
      pilot.wanderAt = s.t + 0.4 + pilot.rnd() * 0.9;
      pilot.flareAt = FLARE_HEIGHT + (pilot.rnd() - 0.5) * 1.6 * pilot.sloppy;
    }
    pilot.wander += (pilot.wanderTo - pilot.wander) * Math.min(1, dt * 3);
    pilot.queue.push({ t: s.t, steer: clamp(steer + pilot.wander, -1, 1), brake });
    const delay = 0.22 * pilot.sloppy;
    while (pilot.queue.length > 1 && pilot.queue[1].t <= s.t - delay) pilot.queue.shift();
    steer = pilot.queue[0].steer; brake = pilot.queue[0].brake;
  }
  return { steer, pitch: 0, brake, reach };
}
