// The current (glide/sea.mjs): the swims under the sea, checked against the same code the browser runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  SEA_LEVELS, SWIMMER, SEA, SEA_SCORE, SLACK, KELP_STRIDE, SEA_ROCK_STRIDE, JELLY_STRIDE, SCHOOL_STRIDE, ROCK_KEEP, buildSea, jellyAt, kelpHold, createSwim, dive, stepSwim, scoreSwim,
  stackOf, rockMiddle, rockReach, createSwimPilot, swimPilotInput
} from '../glide/sea.mjs';
import * as GLSL from '../glide/seashaders.mjs';
import { SEA_NEAR } from '../glide/searender.mjs';
import { COPY, LANGUAGES, translate } from '../glide/copy.mjs';

const STEP = 1 / 120;
const DEG = Math.PI / 180;
const folder = new URL('../glide/', import.meta.url);
const seas = [];
for (const level of SEA_LEVELS) seas.push(await buildSea(level));

/** Still, open water over a level seabed, with only what it is given: the rules of the swim on their own. */
function pool({ depth = 20, goal = { x: 0, z: 1e5, r: 5 }, limit = 999, current = [0, 0, 0], stands = [], rocks = [], jellies = [], star2 = 20, star3 = 40 } = {}) {
  return {
    level: { limit, star2, star3 }, start: { x: 0, y: -depth / 2, z: 0, heading: 0 }, goal: { y: -depth, ...goal },
    heightAt: () => -depth,
    currentAt: (x, y, z, t, out = [0, 0, 0]) => { out[0] = current[0]; out[1] = current[1]; out[2] = current[2]; return out; },
    standHash: { at: () => stands }, rockHash: { at: () => rocks }, jellies: Float32Array.from(jellies.flat())
  };
}

/** Swims until the swim ends or `seconds` pass. `control` is an input, or a function of the swimmer that returns one. */
function swim(world, control = {}, { seconds = 60, prepare } = {}) {
  const s = createSwim(world), events = [];
  dive(s);
  if (prepare) prepare(s);
  while (s.phase === 'swim' && s.t < seconds) {
    stepSwim(world, s, typeof control === 'function' ? control(s) : control, STEP);
    events.push(...s.events);
    s.events.length = 0;
  }
  return { s, events };
}
const piloted = (world, options) => { const pilot = createSwimPilot(world, options); return swim(world, s => swimPilotInput(world, s, pilot, STEP), { seconds: 1e4 }); };
/** The water's speed along the channel at a point: positive runs with the swimmer, negative against. */
const along = (world, x, y, z, t = 0) => { const c = world.currentAt(x, y, z, t), th = world.channel.tangent(z); return c[0] * Math.sin(th) + c[2] * Math.cos(th); };
/** And across it: positive is to the swimmer's right. */
const across = (world, x, y, z, t = 0) => { const c = world.currentAt(x, y, z, t), th = world.channel.tangent(z); return c[0] * Math.cos(th) - c[2] * Math.sin(th); };
const midWater = (world, z) => world.heightAt(world.channel.cx(z), z) / 2;

test('three swims, each longer, faster and with more in the way', () => {
  assert.deepEqual(SEA_LEVELS.map(L => L.id), ['S1', 'S2', 'S3']);
  assert.deepEqual(SEA_LEVELS.map(L => L.key), ['kelp', 'cross', 'surge']);
  assert.deepEqual(SEA_LEVELS.map(L => L.after), [undefined, 'S1', 'S2'], 'the first is open, and each opens the next');
  for (let i = 1; i < SEA_LEVELS.length; i++) {
    const a = SEA_LEVELS[i - 1], b = SEA_LEVELS[i];
    assert.ok(b.course > a.course && b.stream > a.stream && b.limit > a.limit, `${b.id} is longer and faster`);
    assert.ok(b.goalRadius <= a.goalRadius && b.jets.length > a.jets.length && b.jellies.length > a.jellies.length && b.pillars > a.pillars, `${b.id} has more in the way`);
  }
  const [first, , last] = SEA_LEVELS;
  assert.equal(first.jets.length + first.eddies.length + first.jellies.length + first.wells.length, 0, 'the first swim is the stream and the kelp, nothing else');
  assert.ok(!first.surge && !SEA_LEVELS[1].surge && last.surge && last.wells.length > 0, 'the swell and the rising water come last');
  for (const L of SEA_LEVELS) {
    assert.ok(L.kelp.length >= 2 && L.narrows.length >= 1, `${L.id}: kelp and a narrows`);
    assert.ok(L.star3 > L.star2 && L.star2 > 0 && L.star3 < L.limit / 2, `${L.id}: stars for time in hand`);
    // an even pace in still water would be far inside the limit: the limit is set by the current
    assert.ok(L.course / SWIMMER.cruise < L.limit * 0.75, `${L.id}: the limit`);
  }
  assert.ok(SWIMMER.sprint > SWIMMER.cruise * 1.4 && SWIMMER.recoverIn > SWIMMER.sprintFor, 'a hard kick is much faster and costs more than it gives');
});

test('a sea is the same every time it is built', async () => {
  const again = await buildSea(SEA_LEVELS[1]), world = seas[1];
  assert.deepEqual(again.grid.h, world.grid.h);
  assert.deepEqual(again.kelp, world.kelp);
  assert.deepEqual(again.rocks, world.rocks);
  assert.deepEqual(again.jellies, world.jellies);
  assert.deepEqual(again.schools, world.schools);
  assert.deepEqual([again.goal, again.start], [world.goal, world.start]);
});

test('each sea is a channel between reefs, under water all the way, with a lane kept clear through it', () => {
  seas.forEach((world, n) => {
    const L = world.level, ch = world.channel, id = L.id;
    assert.ok(world.sea && world.kelpCount > 200 && world.rockCount > 20 && world.stands.length > 10, `${id}: there is a sea`);
    assert.equal(world.kelp.length, world.kelpCount * KELP_STRIDE);
    assert.equal(world.rocks.length, world.rockCount * SEA_ROCK_STRIDE);
    assert.equal(world.jellies.length, world.jellyCount * JELLY_STRIDE);
    assert.equal(world.goal.z, L.course);
    assert.equal(world.goal.r, L.goalRadius);
    assert.ok(Math.abs(world.goal.y - world.heightAt(world.goal.x, world.goal.z)) < 1e-6, `${id}: the ring lies on the seabed`);
    assert.ok(world.start.y - world.heightAt(world.start.x, world.start.z) > 2 && world.start.y < -3, `${id}: the swimmer starts in open water`);
    for (let z = 0; z <= L.course; z += 3) {
      const x = ch.laneX(z), floor = world.heightAt(x, z);
      assert.ok(floor < -8, `${id}: deep water on the lane at z ${z} (${floor.toFixed(1)})`);
      for (const side of [-1, 1]) assert.ok(world.heightAt(ch.cx(z) + side * (ch.half(z) + 16), z) > 0, `${id}: the reef stands out of the water at z ${z}`);
      for (const s of world.stands) assert.ok(Math.hypot(x - s.x, z - s.z) > s.r + 1.5, `${id}: kelp on the lane at z ${z}`);
      for (const r of world.rockList) assert.ok(Math.hypot(x - r.x, z - r.z) > r.r + 2, `${id}: rock on the lane at z ${z}`);
    }
    // the reef closes both ends
    assert.ok(world.heightAt(ch.cx(-40), -42) > 0 && world.heightAt(ch.cx(L.course + 40), L.course + 44) > 0, `${id}: closed at the ends`);
    assert.equal(world.jets.length, L.jets.length);
    assert.equal(!!world.surge, !!L.surge);
    assert.equal(n > 0, world.jellyCount > 0);
  });
});

test('fish school where the water is slack: low beside the lane or in under the reef, clear of the seabed and of rock', () => {
  for (const world of seas) {
    const id = world.level.id, S = world.schools, ch = world.channel;
    assert.equal(S.length, world.schoolCount * SCHOOL_STRIDE);
    assert.ok(world.schoolCount >= 8, `${id}: ${world.schoolCount} schools`);
    let low = 0;
    for (let o = 0; o < S.length; o += SCHOOL_STRIDE) {
      const [x, y, z, r, count, cx, cz] = S.subarray(o, o + SCHOOL_STRIDE), floor = world.heightAt(x, z), here = world.currentAt(x, y, z, 0);
      assert.ok(count >= 14 && count <= 36 && r > 1 && r < 2.5, `${id}: a school of ${count}`);
      assert.ok(z > 10 && z < world.level.course - 8, `${id}: a school on the course, at z ${z.toFixed(0)}`);
      assert.ok(y - floor >= 1 && y < -2.5, `${id}: a school at z ${z.toFixed(0)} is in the water (${(y - floor).toFixed(1)} m up, ${(-y).toFixed(1)} m down)`);
      for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) assert.ok(world.heightAt(x + dx, z + dz) < y - 0.6, `${id}: the school at z ${z.toFixed(0)} has room over the seabed`);
      for (const k of world.rockList) assert.ok(Math.hypot(x - k.x, z - k.z) > k.r + r, `${id}: the school at z ${z.toFixed(0)} is clear of rock`);
      // what the school is given to face is the water where it is, and that water is slow
      assert.ok(Math.abs(cx - here[0]) < 1e-5 && Math.abs(cz - here[2]) < 1e-5, `${id}: the school at z ${z.toFixed(0)} knows its water`);
      assert.ok(Math.hypot(here[0], here[2]) <= SLACK * Math.max(ch.streamAt(z), 0.3) + 1e-9, `${id}: slack water at the school at z ${z.toFixed(0)}`);
      if (y - floor < 2) low++;
    }
    assert.ok(low >= world.schoolCount / 2, `${id}: most schools keep low, where the stream is weakest`);
  }
});

test('the stream runs against the swimmer: faster in mid-water and in the narrows, slower by the seabed and the reef, still at both ends', () => {
  seas.forEach(world => {
    const L = world.level, ch = world.channel, id = L.id;
    // somewhere the stream is on its own: no cross-current, eddy or swell near
    // (the swell is slack at the start of the swim, which is when these are read)
    const quiet = z => world.jets.every(j => Math.abs(z - j.z) > 3 * j.span) && world.eddies.every(e => Math.abs(z - e.z) > 3.4 * e.r) && z > 30 && z < L.course - 30;
    const spots = [];
    for (let z = 30; z < L.course - 30; z += 2) if (quiet(z)) spots.push(z);
    assert.ok(spots.length > 5, `${id}: some of the channel has the stream on its own`);
    for (const z of spots) {
      const x = ch.cx(z), mid = along(world, x, midWater(world, z), z), low = along(world, x, world.heightAt(x, z) + 0.5, z);
      assert.ok(mid < -0.55 * L.stream, `${id}: the stream runs against the swimmer at z ${z} (${mid.toFixed(2)})`);
      assert.ok(Math.abs(mid + ch.streamAt(z)) < 0.25 * ch.streamAt(z), `${id}: mid-water runs at the speed of the stream`);
      assert.ok(low > 0.5 * mid && low < 0, `${id}: the seabed shelters the swimmer at z ${z} (${low.toFixed(2)} against ${mid.toFixed(2)})`);
      const edge = ch.cx(z) + (ch.half(z) - 1), wall = along(world, edge, Math.min(midWater(world, z), world.heightAt(edge, z) + 3), z);
      assert.ok(Math.abs(wall) < 0.75 * Math.abs(mid), `${id}: the reef shelters the swimmer at z ${z}`);
    }
    for (const n of L.narrows) {
      const z = n.at * L.course;
      assert.ok(ch.half(z) * 2 < L.width * 0.8, `${id}: the channel narrows at ${z}`);
      assert.ok(ch.streamAt(z) > 1.3 * L.stream, `${id}: and the stream quickens there (${ch.streamAt(z).toFixed(2)})`);
    }
    for (const z of [0, L.course]) assert.ok(Math.hypot(...world.currentAt(ch.cx(z), midWater(world, z), z, 3)) < 0.15, `${id}: still water at z ${z}`);
    // mid-water in the worst of it is more than an even pace can swim against, and the seabed there is not
    const worst = Math.max(...Array.from({ length: L.course }, (_, z) => ch.streamAt(z)));
    assert.ok(worst * SEA.bottom < 0.5 * SWIMMER.cruise, `${id}: the seabed is always swimmable`);
    assert.ok(worst < SWIMMER.sprint, `${id}: a hard kick beats the stream anywhere`);
  });
  assert.ok(Math.max(...Array.from({ length: 350 }, (_, z) => seas[2].channel.streamAt(z))) > SWIMMER.cruise, 'in the last swim the narrows cannot be swum up the middle at an even pace');
});

test('a cross-current pushes sideways, an eddy turns, a well lifts or drags, and the swell comes and goes', () => {
  for (const world of [seas[1], seas[2]]) {
    for (const j of world.jets) {
      const x = world.channel.cx(j.z), c = world.currentAt(x, midWater(world, j.z), j.z, 0), beyond = j.z + 4 * j.span;
      assert.equal(Math.sign(c[0]), Math.sign(j.vx), 'the water crosses the channel the way the jet runs');
      assert.ok(Math.abs(c[0]) > 0.8 * Math.abs(j.vx) && Math.abs(c[0]) > 2, `a jet is strong where it crosses (${c[0].toFixed(2)})`);
      if (world.eddies.every(e => Math.abs(beyond - e.z) > 3.4 * e.r)) assert.ok(Math.abs(across(world, world.channel.cx(beyond), midWater(world, beyond), beyond)) < 0.1, 'and gone a little way along');
      // no kelp grows where a jet scours the seabed: nobody is pinned in a stand by it
      for (const s of world.stands) assert.ok(Math.abs(s.z - j.z) > 1.7 * j.span, 'no stand in a jet');
    }
    for (const e of world.eddies) {
      const y = world.heightAt(e.x, e.z) / 2, still = world.currentAt(e.x, y, e.z, 0, [0, 0, 0]);
      const east = world.currentAt(e.x + e.r, y, e.z, 0, [0, 0, 0]), west = world.currentAt(e.x - e.r, y, e.z, 0, [0, 0, 0]);
      // the turning water is the same on both sides and runs opposite ways: half the difference is the eddy's own speed
      const turning = (east[2] - west[2]) / 2;
      assert.equal(Math.sign(turning), Math.sign(e.spin), 'an eddy turns the way it is set');
      assert.ok(Math.abs(turning) > 0.7 * e.speed, `and at about its speed at its rim (${turning.toFixed(2)})`);
      assert.ok(Math.abs(still[0]) < 0.3, 'its middle does not cross the channel');
    }
  }
  const world = seas[2];
  for (const w of world.wells) {
    const y = world.heightAt(w.x, w.z) / 2, c = world.currentAt(w.x, y, w.z, 0);
    assert.equal(Math.sign(c[1]), Math.sign(w.speed));
    assert.ok(Math.abs(c[1]) > 0.8 * Math.abs(w.speed), `a well moves the water up or down (${c[1].toFixed(2)})`);
    assert.ok(Math.abs(world.currentAt(w.x, world.heightAt(w.x, w.z) + 0.1, w.z, 0)[1]) < 0.1 && Math.abs(world.currentAt(w.x, -0.05, w.z, 0)[1]) < 0.1, 'not through the seabed or the surface');
  }
  const S = world.surge, z = (S.from + S.to) / 2, x = world.channel.cx(z), y = midWater(world, z);
  const withIt = along(world, x, y, z, S.period / 4), against = along(world, x, y, z, 3 * S.period / 4), slack = along(world, x, y, z, 0);
  assert.ok(withIt - against > 1.6 * S.amp, `the swell runs both ways (${withIt.toFixed(2)} and ${against.toFixed(2)})`);
  assert.ok(Math.abs((withIt + against) / 2 - slack) < 0.05, 'about the stream');
  assert.ok(Math.abs(along(world, world.channel.cx(S.from - 40), midWater(world, S.from - 40), S.from - 40, S.period / 4) - along(world, world.channel.cx(S.from - 40), midWater(world, S.from - 40), S.from - 40, 3 * S.period / 4)) < 0.05, 'and only where it is set');
});

test('kelp holds a swimmer who goes through a stand, and not one who goes round or over', () => {
  for (const world of seas) {
    const tall = [];
    for (let o = 0; o < world.kelp.length; o += KELP_STRIDE) {
      const [x, y, z, height, , , , kind] = world.kelp.subarray(o, o + KELP_STRIDE);
      assert.ok(Math.abs(y + 0.15 - world.heightAt(x, z)) < 1e-4, 'a frond is rooted in the seabed');
      assert.ok(y + height < -0.5, 'and stops short of the surface');
      if (kind < 0.5) { tall.push([x, z]); assert.ok(height > 2.4); } else assert.ok(height < 1.3, 'seagrass is short: it is only to look at');
    }
    for (const [x, z] of tall) assert.ok(world.stands.some(s => Math.hypot(x - s.x, z - s.z) <= s.r), 'every kelp frond stands in a stand');
    for (const s of world.stands) {
      const mid = (s.floor + s.top) / 2;
      assert.ok(s.top - s.floor >= 3.5 && s.top <= -2.2, 'a stand is tall, and there is water over it');
      assert.ok(Math.abs(kelpHold(world, s.x, mid, s.z) - SEA.kelpCore) < 1e-6, 'the middle of a stand holds hardest');
      assert.ok(kelpHold(world, s.x, s.top + 0.01, s.z) > kelpHold(world, s.x, mid, s.z), 'it lets go at its top');
      assert.equal(kelpHold(world, s.x, -2.1, s.z), 1, 'and over the top of them all the water is free');
    }
    assert.equal(kelpHold(world, world.channel.laneX(60), world.heightAt(world.channel.laneX(60), 60) + 1.4, 60), 1, 'the lane is free');
  }
  const stand = { x: 0, z: 30, r: 4, top: -6, floor: -20 }, held = pool({ stands: [stand] });
  const part = kelpHold(held, 2.4, -12, 30);
  assert.ok(part > SEA.kelpCore && part < 1, 'towards its edge a stand holds less');
  assert.deepEqual([kelpHold(held, 4.01, -12, 30), kelpHold(held, 0, -5.9, 30)], [1, 1], 'and outside it or above it, not at all');
  const through = swim(held, {}, { seconds: 8, prepare(s) { s.y = -12; s.z = 22; } });
  const over = swim(held, {}, { seconds: 8, prepare(s) { s.y = -5; s.z = 22; } });
  assert.ok(through.events.some(e => e.type === 'tangle') && through.s.stats.tangled > 1, 'going through is felt, and counted');
  assert.ok(!over.events.some(e => e.type === 'tangle') && over.s.stats.tangled === 0);
  assert.ok(over.s.z - through.s.z > 3, `going over is faster (${over.s.z.toFixed(1)} against ${through.s.z.toFixed(1)})`);
});

test('a jellyfish stings once, numbs the swimmer, and leaves them alone for a while', () => {
  // one that hangs still, at the swimmer's depth, four metres ahead
  const jelly = [0, -10, 4, 0.6, 0, 0.3, 0, 0], world = pool({ jellies: [jelly] });
  const { s, events } = swim(world, {}, { seconds: 3 });
  assert.deepEqual(events.map(e => e.type), ['sting']);
  assert.equal(s.stats.stings, 1);
  assert.ok(s.stun > 0 && s.immune > s.stun, 'numb, and safe from another until it has worn off');
  assert.ok(s.v < SWIMMER.cruise * 0.6, `a numbed swimmer is slow (${s.v.toFixed(2)})`);
  // carried on through the same jellyfish: no second sting while the first lasts
  const longer = swim(world, s2 => ({ steer: 0, pitch: 0, sprint: true }), { seconds: SEA.stun - 0.2 });
  assert.equal(longer.s.stats.stings, 1);
  assert.ok(!longer.s.sprinting, 'no hard kick while numb');
  // the tentacles reach down, and nothing reaches up
  const under = swim(pool({ jellies: [jelly] }), {}, { seconds: 3, prepare(f) { f.y = -10 - 0.6 * SEA.tentacles + 0.2; } });
  const above = swim(pool({ jellies: [jelly] }), {}, { seconds: 3, prepare(f) { f.y = -10 + 0.6 + 0.9; } });
  const beside = swim(pool({ jellies: [jelly] }), {}, { seconds: 3, prepare(f) { f.x = 2.2; } });
  assert.deepEqual([under.s.stats.stings, above.s.stats.stings, beside.s.stats.stings], [1, 0, 0]);
  // in the real sea they drift where jellyAt says, in a ring of their own, and the sting follows them
  const sea = seas[1], at = jellyAt(sea.jellies, 0, 12), later = jellyAt(sea.jellies, 0, 40, [0, 0, 0]);
  assert.ok(Math.hypot(at[0] - later[0], at[2] - later[2]) > 0.2 && Math.hypot(at[0] - sea.jellies[0], at[2] - sea.jellies[2]) <= sea.jellies[4] + 1e-6);
  const stung = createSwim(sea);
  dive(stung);
  Object.assign(stung, { t: 12, x: at[0], y: at[1], z: at[2] - 0.3 });
  stepSwim(sea, stung, {}, STEP);
  assert.deepEqual(stung.events.map(e => e.type), ['sting']);
});

test('rock, reef, seabed and surface stop a swimmer without ending the swim', () => {
  const rock = { x: 0, y: -10, z: 12, r: 2, half: 5 }, world = pool({ rocks: [rock] });
  const { s, events } = swim(world, {}, { seconds: 8 });
  assert.equal(s.phase, 'swim');
  assert.ok(events.some(e => e.type === 'bump') && s.stats.bumps >= 1);
  assert.ok(rockReach(rock, s.x, s.y, s.z) >= 1 - 1e-6, 'never inside the rock');
  assert.ok(s.z < rock.z, 'head on, it is not passed');
  // steered for a place beside it, and then on up the channel
  const beside = rock.x + rock.r * ROCK_KEEP.wide + ROCK_KEEP.off + 1.5;
  const round = swim(world, f => ({ steer: Math.max(-1, Math.min(1, 3 * ((f.z < rock.z ? Math.atan2(beside - f.x, Math.max(rock.z - f.z, 4)) : 0) - f.psi))) }), { seconds: 10 });
  assert.ok(round.s.z > rock.z + rock.r + 2 && round.s.stats.bumps === 0, `steered round, it is (${round.s.z.toFixed(1)})`);

  const open = pool();
  const up = swim(open, { pitch: 1 }, { seconds: 30 }), down = swim(open, { pitch: -1 }, { seconds: 30 });
  assert.ok(Math.abs(up.s.y + SWIMMER.surface) < 1e-6 && up.s.depth > 0, 'the surface is the top of the swim');
  assert.ok(Math.abs(down.s.y - (-20 + SWIMMER.floor)) < 1e-6 && Math.abs(down.s.above - SWIMMER.floor) < 1e-6, 'and the seabed the bottom');
  assert.equal(up.s.phase, 'swim');
  assert.equal(down.s.phase, 'swim');

  // into the reef of a real sea, at right angles to the channel: stopped where the water runs out
  const sea = seas[0], side = swim(sea, f => ({ steer: f.psi < Math.PI / 2 - 0.05 ? 1 : 0 }), { seconds: 40, prepare(f) { f.z = 60; f.x = sea.channel.cx(60); f.y = -4; } });
  assert.equal(side.s.phase, 'swim');
  assert.ok(sea.heightAt(side.s.x, side.s.z) + SWIMMER.floor <= -SWIMMER.surface + 1e-6 && side.s.stats.bumps > 0, 'the reef is a wall');
  assert.ok(side.s.x - sea.channel.cx(side.s.z) > sea.channel.half(side.s.z) - 6, 'reached at the edge of the channel');
});

test('a rock is kept out of as it is drawn: a boulder as an egg, a stack as a column with a dome on it', () => {
  const K = ROCK_KEEP, depth = 20;
  assert.equal(stackOf(1, 1.4), 0);
  assert.equal(stackOf(2, 10), 1);
  // a boulder: an egg above its middle, and as wide as that all the way down
  const boulder = { x: 3, y: -19, z: 8, r: 1, half: 0.7, stack: 0 }, wide = boulder.r * K.wide + K.off;
  assert.equal(rockMiddle(boulder), boulder.y);
  assert.ok(Math.abs(rockReach(boulder, boulder.x + wide, boulder.y, boulder.z) - 1) < 1e-9 && Math.abs(rockReach(boulder, boulder.x, boulder.y + boulder.half + K.over, boulder.z) - 1) < 1e-9);
  assert.ok(Math.abs(rockReach(boulder, boulder.x + 0.6 * wide, boulder.y + 0.8 * (boulder.half + K.over), boulder.z - 0) - 1) < 1e-9, 'an egg above');
  assert.ok(rockReach(boulder, boulder.x, boulder.y - 0.4, boulder.z + 0.98 * wide) < 1 && rockReach(boulder, boulder.x, boulder.y - 0.4, boulder.z + 1.01 * wide) > 1, 'a column below');

  // a stack stands on the seabed as wide as it is anywhere: a swimmer along the bottom is stopped short of the rock that is drawn there
  const r = 2.5, height = 10, stack = { x: 0, y: -depth - 0.3 * r + height / 2, z: 14, r, half: height / 2, stack: stackOf(r, height) };
  const middle = rockMiddle(stack), reach = r * K.wide + K.off;
  assert.ok(middle < stack.y && middle > stack.y - stack.half, 'widest low down');
  const world = pool({ depth, rocks: [stack] });
  const low = swim(world, {}, { seconds: 12, prepare(f) { f.y = -depth + SWIMMER.floor; f.theta = 0; } });
  assert.ok(low.s.stats.bumps >= 1 && low.s.z < stack.z);
  assert.ok(rockReach(stack, low.s.x, low.s.y, low.s.z) >= 1 - 1e-6 && Math.abs(low.s.y - (-depth + SWIMMER.floor)) < 1e-6, 'pushed out sideways, not down into the sand');
  assert.ok(Math.hypot(low.s.x - stack.x, low.s.z - stack.z) > reach - 0.01, `held off its foot (${Math.hypot(low.s.x - stack.x, low.s.z - stack.z).toFixed(2)} m from its middle)`);
  // over the top of it there is water, and the dome is squarer than an egg's
  assert.ok(rockReach(stack, stack.x, stack.y + stack.half + K.over + 0.01, stack.z) > 1);
  const up = 0.7 * (stack.y + stack.half + K.over - middle), egg = Math.sqrt(1 - 0.49) * reach;
  assert.ok(rockReach(stack, stack.x + egg + 0.05, middle + up, stack.z) < 1, 'squarer than an egg');
  for (let i = 0; i < 400; i++) {
    const a = i * 2.399963, x = stack.x + Math.cos(a) * (reach + 2) * (i / 400), z = stack.z + Math.sin(a) * (reach + 2) * (i / 400), y = stack.y + stack.half * (2 * ((i * 0.618034) % 1) - 1) * 1.3;
    const q = rockReach(stack, x, y, z);
    if (q >= 1 || q < 1e-6) continue;
    const out = rockReach(stack, stack.x + (x - stack.x) / q, middle + (y - middle) / q, stack.z + (z - stack.z) / q);
    assert.ok(Math.abs(out - 1) < 1e-9, 'pushed out from its middle, a point lands on the shape');
  }

  // what is drawn is kept inside that shape by a skin, and the skin is more than the eye needs: the corner of the
  // nearest thing the picture can show, at the widest view a swim uses
  assert.ok(K.skin > 0 && K.skin < K.off && K.skin < K.over);
  const half = (33 + 3.2) * Math.PI / 180, aspect = 21 / 9;
  assert.ok(SEA_NEAR * Math.hypot(1, Math.tan(half), Math.tan(half) * aspect) < K.skin, 'the eye does not come through the rock');
  assert.ok(GLSL.ROCK_VS.includes(K.wide.toFixed(3)) && GLSL.ROCK_VS.includes((K.off - K.skin).toFixed(3)) && GLSL.ROCK_VS.includes((K.over - K.skin).toFixed(3)), 'the picture is given the same shape');

  // in the real seas every rock knows how much of a column it is, and the picture is told the same measures
  for (const sea of seas) {
    assert.ok(sea.rockList.some(k => k.stack > 0.5), `${sea.level.id}: there are stacks`);
    sea.rockList.forEach((k, i) => {
      const o = i * SEA_ROCK_STRIDE;
      assert.ok(Math.abs(stackOf(sea.rocks[o + 4], sea.rocks[o + 5]) - k.stack) < 1e-5 && Math.abs(sea.rocks[o + 1] + sea.rocks[o + 5] / 2 - k.y) < 1e-4, `${sea.level.id}: rock ${i}`);
    });
  }
});

test('a hard kick is faster, runs out, and comes back', () => {
  const world = pool();
  const even = swim(world, {}, { seconds: 6 });
  assert.ok(Math.abs(even.s.v - SWIMMER.cruise) < 0.02 && even.s.stamina === 1, 'an even pace costs nothing');
  const short = swim(world, { sprint: true }, { seconds: 4 });
  assert.ok(Math.abs(short.s.v - SWIMMER.sprint) < 0.05 && short.s.sprinting && short.s.stamina < 0.5 && !short.s.winded);
  const spent = swim(world, { sprint: true }, { seconds: SWIMMER.sprintFor + 2.5 });
  assert.deepEqual(spent.events.map(e => e.type), ['winded']);
  assert.ok(spent.s.winded && !spent.s.sprinting && spent.s.v < SWIMMER.cruise + 0.05, 'out of breath, the kick is gone though the key is held');
  assert.equal(spent.s.stats.winded, 1);
  assert.ok(Math.abs(spent.s.stats.sprint - SWIMMER.sprintFor) < 0.05);
  // let go until there is breath again
  const rested = swim(world, f => ({ sprint: f.t < SWIMMER.sprintFor + 0.1 || f.t > SWIMMER.sprintFor + SWIMMER.recoverIn * SWIMMER.winded + 1 }), { seconds: SWIMMER.sprintFor + SWIMMER.recoverIn * SWIMMER.winded + 2.5 });
  assert.ok(rested.s.sprinting && !rested.s.winded, 'and back once it has been rested');
  // steering, and the limits on looking up and down
  const turned = swim(world, { steer: 1 }, { seconds: 1 }), nose = swim(world, { pitch: 1 }, { seconds: 3 });
  assert.ok(turned.s.psi > 0.7 * SWIMMER.turn && turned.s.psi < SWIMMER.turn && turned.s.x > 0, 'right is right');
  assert.ok(Math.abs(turned.s.spin - SWIMMER.turn) < 0.01, 'and held, the turn is as fast as the rules say');
  assert.ok(Math.abs(nose.s.theta - SWIMMER.pitchMax) < 1e-4 && nose.s.y > -10, 'up is up');

  // the controls are blunt on purpose: a tap is a small correction, a turn stops when the key is let go, and the nose
  // eases into its angle without going past it
  const tap = swim(world, f => ({ steer: f.t < 0.15 ? 1 : 0 }), { seconds: 1.5 });
  assert.ok(tap.s.psi > 0.03 && tap.s.psi < 0.75 * SWIMMER.turn * 0.15, `a tap turns less than a turn that snapped on would (${(tap.s.psi / DEG).toFixed(1)}°)`);
  const held = swim(world, f => ({ steer: f.t < 1 ? 1 : 0 }), { seconds: 1 }), after = swim(world, f => ({ steer: f.t < 1 ? 1 : 0 }), { seconds: 2.5 });
  assert.ok(after.s.psi - held.s.psi < SWIMMER.turn * 1.2 * SWIMMER.turnOut && Math.abs(after.s.spin) < 1e-4, 'let go, the heading holds');
  assert.ok(SWIMMER.turnOut < SWIMMER.turnIn, 'a turn stops sooner than it starts');
  const back = swim(world, f => ({ steer: f.t < 1 ? 1 : -1 }), { seconds: 1.3 });
  assert.ok(back.s.spin < 0, 'and the other key turns it back at once');
  let most = 0, fastest = 0, early = 0;
  const nod = createSwim(world); dive(nod);
  for (let i = 0; i < 120 * 4; i++) {
    stepSwim(world, nod, { pitch: i < 240 ? 1 : 0 }, STEP);
    most = Math.max(most, nod.theta); fastest = Math.max(fastest, Math.abs(nod.lift));
    if (i === 11) early = nod.theta;
  }
  assert.ok(most <= SWIMMER.pitchMax + 1e-9 && fastest <= SWIMMER.pitchRate + 1e-9, 'the nose does not pass the angle asked for, nor turn faster than it may');
  assert.ok(early < 0.5 * SWIMMER.pitchRate * 0.1, 'it starts gently');
  assert.ok(Math.abs(nod.theta) < 0.02 && nod.theta >= -1e-9, 'and comes level again, from above, when the key is let go');
  assert.ok(1 - 4 * SWIMMER.pitchIn * SWIMMER.pitchPull >= 0, 'the lag and the pull are matched so that it cannot overshoot');
});

test('the water carries the swimmer: against it they lose ground, across it they are set down the channel', () => {
  const head = swim(pool({ current: [0, 0, -1.5] }), {}, { seconds: 10 });
  assert.ok(Math.abs(head.s.gvz - (SWIMMER.cruise - 1.5)) < 0.02, `headway is the swimmer's speed less the water's (${head.s.gvz.toFixed(2)})`);
  assert.ok(Math.abs(head.s.stats.swum - head.s.stats.distance - 15) < 0.6, 'the water takes its share of what is swum');
  const strong = swim(pool({ current: [0, 0, -3] }), {}, { seconds: 10 });
  assert.ok(strong.s.z < 0, 'more water than an even pace can swim against carries them back');
  assert.ok(swim(pool({ current: [0, 0, -3] }), { sprint: true }, { seconds: 5 }).s.z > 0, 'and a hard kick makes ground against it');
  const across = swim(pool({ current: [2, 0, 0] }), {}, { seconds: 10 });
  assert.ok(Math.abs(across.s.x - 20) < 0.3 && across.s.z > 20, 'a cross-current sets the swimmer sideways');
  assert.ok(Math.abs(across.s.stats.maxCurrent - 2) < 1e-6);
  const lifted = swim(pool({ current: [0, 0.8, 0] }), {}, { seconds: 5 });
  assert.ok(lifted.s.y > -10 + 3.5, 'rising water lifts them');
  // nobody swimming: carried wherever it goes
  const idle = createSwim(pool({ current: [0, 0, -1] }));
  stepSwim(pool(), idle, {}, 1);
  assert.equal(idle.t, 0, 'nothing happens before the dive');
});

test('the swim ends in the ring or when the time runs out, and is scored on the time left', () => {
  const near = pool({ goal: { x: 0, z: 40, r: 6 }, limit: 60, star2: 20, star3: 40 });
  const { s, events } = swim(near, {});
  assert.equal(s.phase, 'done');
  assert.equal(events.at(-1).type, 'arrive');
  assert.ok(s.result.success && Math.abs(s.dGoal - 6) < 0.05, 'the swim ends at the edge of the ring');
  assert.ok(Math.abs(s.result.left - (60 - s.t)) < 1e-9 && s.t > 12 && s.t < 16);
  const score = s.result.score;
  assert.deepEqual(score, scoreSwim(near.level, s.stats, s.result.left));
  assert.equal(score.total, score.arrive + score.time + score.clean);
  assert.deepEqual([score.arrive, score.clean, score.time], [SEA_SCORE.arrive, SEA_SCORE.clean, Math.round(s.result.left * SEA_SCORE.perSecond)]);
  assert.equal(score.stars, 3);
  // the ring counts at any depth
  assert.ok(swim(near, {}, { prepare(f) { f.y = -1; } }).s.result.success && swim(near, {}, { prepare(f) { f.y = -19.4; } }).s.result.success);
  // stars for the time in hand, and the bonus only for a swim without a sting
  const L = { limit: 100, star2: 20, star3: 40 };
  assert.deepEqual([45, 40, 39.9, 20, 19.9, 0].map(left => scoreSwim(L, { stings: 0 }, left).stars), [3, 3, 2, 2, 1, 1]);
  assert.equal(scoreSwim(L, { stings: 1 }, 30).clean, 0);
  assert.ok(scoreSwim(L, { stings: 0 }, 30).total > scoreSwim(L, { stings: 0 }, 29).total, 'every second in hand is worth points');

  const far = pool({ goal: { x: 0, z: 200, r: 6 }, limit: 20 }), late = swim(far, {});
  assert.equal(late.s.phase, 'done');
  assert.equal(late.events.at(-1).type, 'timeout');
  assert.ok(Math.abs(late.s.t - 20) < 2 * STEP && late.s.left === 0);
  assert.deepEqual([late.s.result.success, late.s.result.reason], [false, 'time']);
  assert.ok(Math.abs(late.s.result.distance - (late.s.dGoal - 6)) < 1e-9 && late.s.result.distance > 100, 'and says how far there was still to go');
  const before = late.s.z;
  stepSwim(far, late.s, {}, STEP);
  assert.equal(late.s.z, before, 'nothing moves after the swim is over');
});

test('every ring can be reached with time in hand; not up the middle at an even pace, and not by drifting', () => {
  seas.forEach(world => {
    const L = world.level, id = L.id;
    const good = piloted(world).s;
    assert.ok(good.result.success, `${id}: reached`);
    assert.equal(good.result.score.stars, 3, `${id}: three stars are there to be had (${good.result.left.toFixed(1)} s in hand)`);
    assert.ok(good.result.left < L.limit * 0.5, `${id}: the limit is not slack`);
    assert.deepEqual([good.stats.stings, good.stats.tangled], [0, 0], `${id}: round the jellyfish and clear of the kelp`);
    assert.ok(good.stats.sprint > 10 && good.stats.sprint < 0.5 * good.stats.time, `${id}: on breath that comes back`);

    // one who kicks hard only when all but stopped still gets there, with less in hand
    const lazy = piloted(world, { lazy: true }).s;
    assert.ok(lazy.result.success && lazy.result.left < good.result.left - 8 && lazy.result.score.stars === 2, `${id}: an easier swim takes two stars (${lazy.result.left.toFixed(1)} s)`);
    // and one who wanders about the line still does
    for (const seed of [2, 5]) assert.ok(piloted(world, { sloppy: 1, seed }).s.result.success, `${id}: a loose swim still arrives (seed ${seed})`);

    const naive = piloted(world, { naive: true }).s;
    assert.deepEqual([naive.result.success, naive.result.reason], [false, 'time'], `${id}: up the middle at an even pace runs out of time`);
    const idle = swim(world, {}, { seconds: 1e4 }).s;
    assert.equal(idle.result.success, false);
    assert.ok(idle.result.distance > 30, `${id}: hands off, the ring is not reached`);
  });
});

test('the sea has its words in the four languages, and its controls on the page', () => {
  for (const [code] of LANGUAGES) {
    const words = COPY[code].sea;
    assert.equal(words.levels.length, SEA_LEVELS.length, `${code}: a name for every swim`);
    for (const L of SEA_LEVELS) assert.ok(words.intro[L.key], `${code}: what is new in ${L.id}`);
    for (const key of ['time', 'depth', 'speed', 'current', 'toRing']) assert.ok(words.hud[key], `${code}: hud ${key}`);
    for (const key of ['arrive', 'time', 'clean', 'total']) assert.ok(words.score[key], `${code}: score ${key}`);
    for (const key of ['time', 'left', 'distance', 'swum', 'sprint', 'tangled', 'stings', 'bumps', 'maxCurrent']) assert.ok(words.stats[key], `${code}: stat ${key}`);
    assert.ok(words.reason.time && words.detail.time.includes('{d}'));
    assert.match(COPY[code].description, new RegExp(code.startsWith('zh') ? '海流' : code === 'en' ? 'under the sea' : 'bajo el mar'), `${code}: the page says there is a sea`);
  }
  assert.deepEqual(COPY['zh-TW'].sea.levels.map(([name]) => name), ['海藻林', '橫流水道', '湧浪峽口']);
  assert.equal(translate('zh-TW', 'sea.limit', { n: 150 }), '時限 150 秒');

  const d = new JSDOM(readFileSync(new URL('index.html', folder), 'utf8')).window.document;
  for (const id of ['mask', 'staminaBar', 'staminaFill', 'speedBar', 'uHeight', 'uSpeed', 'windUnit', 'aglLabel', 'loadingText', 'touchDepth', 'touchUp', 'touchDown']) assert.ok(d.getElementById(id), `#${id}`);
  assert.ok(d.getElementById('staminaBar').hidden && d.getElementById('touchDepth').hidden, 'the sea controls wait for the sea');
  const app = readFileSync(new URL('app.mjs', folder), 'utf8'), render = readFileSync(new URL('render.mjs', folder), 'utf8');
  assert.match(app, /from '\.\/sea\.mjs'/);
  assert.match(render, /from '\.\/searender\.mjs'/);
  // every word the page asks for under the sea is there to be said
  for (const [, key] of app.matchAll(/\bt\('(sea\.[\w.]+)'/g)) {
    if (key.endsWith('.')) continue;
    assert.equal(typeof translate('en', key) === 'string' || Array.isArray(translate('en', key)), true, key);
    assert.notEqual(translate('en', key), key, key);
  }
  for (const [name, source] of Object.entries(GLSL)) {
    assert.match(source, /^#version 300 es\n/, name);
    if (name.endsWith('_FS')) assert.match(source, /out vec4 outColor;/, name);
  }
});
