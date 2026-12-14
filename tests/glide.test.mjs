// Don't Land Butt-First (glide/): the brief it was built to, checked against the same code the browser runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { LEVELS, TUTORIAL, GLIDER, LIMITS, SCORE, THERMAL, TREE_STRIDE, ROCK_STRIDE, LOG_STRIDE, PLANT_STRIDE, PLANT_KINDS, clamp, buildWorld, createFlight, launch, stepFlight, scoreLanding, lakeDistance } from '../glide/engine.mjs';
import { createPilot, pilotInput, packLanding } from '../glide/pilot.mjs';
import { createRecorder, record, encodeGhost, decodeGhost, ghostAt } from '../glide/ghost.mjs';
import { LESSON_STEPS, APPROACH_AT, createLesson, stepLesson, approachAdvice } from '../glide/lesson.mjs';
import { COPY, LANGUAGES, translate, pickLanguage } from '../glide/copy.mjs';
import { languageCodes } from '../language-url.mjs';

const STEP = 1 / 120, DEG = Math.PI / 180;
const folder = new URL('../glide/', import.meta.url);
const html = readFileSync(new URL('index.html', folder), 'utf8');

const worlds = [];
for (const level of LEVELS) worlds.push(await buildWorld(level));
const lessonWorld = await buildWorld(TUTORIAL);

/** Level ground with no wind, and only the trees, boulders and logs it is given: the flight rules on their own. */
function field({ lz = { x: 0, y: 0, z: 400, r: 20 }, startY = 400, normal = [0, 1, 0], river = false, trees = [], rocks = [], logs = [] } = {}) {
  const data = new Float32Array(trees.length * TREE_STRIDE);
  trees.forEach((t, i) => data.set([t.x, 0, t.z, t.height ?? 70, t.trunk ?? 3, t.crown ?? 9, 0, 0, 0, 0, 1, 1], i * TREE_STRIDE));
  const rockData = new Float32Array(rocks.length * ROCK_STRIDE), logData = new Float32Array(logs.length * LOG_STRIDE);
  rocks.forEach((r, i) => rockData.set([r.x, r.y ?? 0, r.z, 0, r.r, r.height, 1, 1], i * ROCK_STRIDE));
  logs.forEach((l, i) => logData.set([l.x, l.y, l.z, l.yaw ?? 0, l.length, l.radius, 0, 1, 1, 1, 0, 0], i * LOG_STRIDE));
  return {
    rocks: rockData, rockCount: rocks.length, logs: logData, logCount: logs.length,
    rockHash: { cell: 1e6, x0: -5e5, z0: -5e5, w: 1, h: 1, start: Uint32Array.of(0, rocks.length), items: Uint32Array.from(rocks.keys()) },
    level: LEVELS[0], lz, start: { x: 0, y: startY, z: 0, heading: 0 },
    heightAt: () => 0,
    normalAt: (x, z, out = [0, 1, 0]) => { out[0] = normal[0]; out[1] = normal[1]; out[2] = normal[2]; return out; },
    riverAt: () => river,
    wind: (x, z, agl, t, out = [0, 0, 0]) => { out[0] = out[1] = out[2] = 0; return out; },
    trees: data, treeCount: trees.length,
    treeHash: { cell: 1e6, x0: -5e5, z0: -5e5, w: 1, h: 1, start: Uint32Array.of(0, trees.length), items: Uint32Array.from(trees.keys()) },
    bounds: { halfX: 1e5, zMin: -1e5, zMax: 1e5 }
  };
}

/** Flies until the flight ends or `seconds` pass. `control` is an input, or a function of the flight that returns one. */
function fly(world, control = {}, { seconds = 60, prepare } = {}) {
  const s = createFlight(world), events = [];
  launch(s);
  if (prepare) prepare(s);
  while (s.phase === 'fly' && s.t < seconds) {
    stepFlight(world, s, typeof control === 'function' ? control(s) : control, STEP);
    events.push(...s.events);
    s.events.length = 0;
  }
  return { s, events };
}

/** Puts the glider a hand's width above the grass and lets it touch down. */
function touch({ world = field(), inside = true, v = GLIDER.vBrake, vy = -2.4, bank = 0, brake = 1 } = {}) {
  const { s } = fly(world, { brake, steer: Math.sign(bank) }, {
    seconds: 5,
    prepare(f) {
      f.x = world.lz.x + (inside ? 0 : world.lz.r + 40); f.z = world.lz.z - 2; f.y = GLIDER.feet + 0.15;
      f.v = v; f.vy = vy; f.phi = bank; f.brake = brake;
    }
  });
  return s.result;
}

const firstUpset = events => events.find(e => e.type === 'upset')?.cause;

// The first chapter is the original five levels; the second, the high valley, is checked further down.
const FIRST = LEVELS.filter(L => L.chapter === 1), HIGH = LEVELS.filter(L => L.chapter === 2);
const sameChapter = i => i > 0 && LEVELS[i - 1].chapter === LEVELS[i].chapter;

test('five levels, each harder in the ways the brief lists', () => {
  assert.equal(FIRST.length, 5);
  assert.deepEqual(LEVELS.map(L => L.chapter), [1, 1, 1, 1, 1, 2, 2, 2]);
  assert.equal(LEVELS[0].course, 550);
  for (const i of [1, 2]) assert.ok(Math.abs(LEVELS[i].course - 1000) <= 100, `level ${i + 1} is about 1000 m`);
  assert.equal(LEVELS[4].course, 1900);
  for (let i = 1; i < LEVELS.length; i++) {
    if (!sameChapter(i)) continue;
    const a = LEVELS[i - 1], b = LEVELS[i];
    assert.ok(b.course > a.course, `level ${b.id} is longer`);
    assert.ok(b.drop > a.drop, `level ${b.id} starts higher`);
    assert.ok(b.lzRadius < a.lzRadius, `level ${b.id} has a smaller ring`);
    assert.ok(b.density > a.density, `level ${b.id} has denser forest`);
    assert.ok(b.star3 > a.star3 && b.star2 > a.star2);
  }
  for (const level of FIRST.slice(0, 3)) assert.equal(level.wind, null, `level ${level.id} is calm`);
  for (const level of FIRST.slice(3)) {
    assert.ok(level.wind.cross > 0 && level.wind.gust > 0, `level ${level.id} has a crosswind and gusts`);
    assert.ok(level.wind.from >= 0.4 && level.wind.from < 0.7, `level ${level.id}: the wind arrives in the later part`);
  }
  assert.ok(LEVELS[4].wind.cross > LEVELS[3].wind.cross && LEVELS[4].wind.gust > LEVELS[3].wind.gust);
});

test('each generated canyon matches its level card', () => {
  worlds.forEach((world, i) => {
    const level = LEVELS[i], s = createFlight(world), { lz } = world;
    assert.equal(Math.round(world.derived.startH), level.drop, `level ${level.id}: launch height`);
    assert.ok(Math.abs(s.dLZ - level.course) / level.course < 0.015, `level ${level.id}: ${s.dLZ.toFixed(0)} m to the ring`);
    assert.equal(lz.r, level.lzRadius);
    assert.equal(world.hasWind, !!level.wind);
    // the pilot stands on the summit, and the ring lies on level ground far below
    assert.ok(Math.abs(world.heightAt(world.start.x, world.start.z) - (world.start.y - GLIDER.eyeStand)) < 1.5);
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      assert.ok(Math.abs(world.heightAt(lz.x + Math.cos(a) * lz.r * 0.95, lz.z + Math.sin(a) * lz.r * 0.95)) < 0.25, `level ${level.id}: level ring`);
    }
    assert.ok(Math.abs(world.heightAt(lz.x, lz.z)) < 0.05);
    assert.equal(world.riverAt(lz.x, lz.z), false, 'the ring is on dry ground');
    if (sameChapter(i)) assert.ok(world.treeCount > worlds[i - 1].treeCount, `level ${level.id} has more trees`);
    // every tree stands on the ground and none inside the ring
    for (let t = 0; t < world.treeCount; t++) {
      const o = t * TREE_STRIDE, x = world.trees[o], z = world.trees[o + 2];
      assert.ok(Math.hypot(x - lz.x, z - lz.z) > lz.r + world.trees[o + 5], `level ${level.id}: tree ${t} overhangs the ring`);
      assert.ok(Math.abs(world.trees[o + 1] - world.heightAt(x, z)) < 2.5, `level ${level.id}: tree ${t} floats`);
    }
  });
});

test('a level is the same canyon every time it is built', async () => {
  const again = await buildWorld(LEVELS[0]), first = worlds[0];
  assert.equal(again.treeCount, first.treeCount);
  const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  assert.ok(bytes(again.trees).equals(bytes(first.trees)), 'trees');
  assert.ok(bytes(again.grid.h).equals(bytes(first.grid.h)), 'terrain');
  assert.ok(bytes(again.grid.light).equals(bytes(first.grid.light)), 'baked light');
  for (const key of ['rocks', 'logs', 'plants']) assert.ok(bytes(again[key]).equals(bytes(first[key])), key);
});

test('boulders, fallen logs and undergrowth lie on the ground and keep clear of the launch, the ring and the open line', () => {
  worlds.forEach((world, i) => {
    const level = LEVELS[i], { lz, line } = world, at = `level ${level.id}`;
    assert.ok(world.rockCount > 1000 && world.plantCount > 10000 && world.logCount > 10, `${at}: ${world.rockCount} boulders, ${world.logCount} logs, ${world.plantCount} plants`);
    if (sameChapter(i)) assert.ok(world.logCount > worlds[i - 1].logCount, `${at}: more logs in a denser forest`);
    const clearOfRing = (x, z, r, what) => assert.ok(Math.hypot(x - lz.x, z - lz.z) > lz.r + 40 + r, `${at}: ${what} on the way into the ring`);
    const clearOfLaunch = (x, z, what) => assert.ok(Math.hypot(x, z) > 55, `${at}: ${what} at the launch`);
    // where the planned line runs within 28 m of the ground, nothing solid lies across it
    // the stone gates stand at the line's edges on purpose: their own check is with the gates further down
    const gate = (x, z, r) => (world.arches || []).some(a => Math.hypot(x - a.x, z - a.z) < a.half + r + 3);
    const clearOfLine = (x, z, r, what) => {
      if (z < world.derived.zH || line.y(z) - world.heightAt(line.x(z), z) >= 28 || gate(x, z, r)) return;
      assert.ok(Math.abs(x - line.x(z)) > line.half(z) + r + 4, `${at}: ${what} on the open line at z ${z.toFixed(0)}`);
    };
    for (let k = 0; k < world.rockCount; k++) {
      const o = k * ROCK_STRIDE, [x, base, z, , r, height] = world.rocks.subarray(o, o + ROCK_STRIDE), ground = world.heightAt(x, z);
      if (gate(x, z, r)) continue; // a gate tower's stones stand on one another
      assert.ok(base <= ground + 0.05 && base + height > ground + 0.1, `${at}: boulder ${k} sits on the ground`);
      clearOfRing(x, z, r, 'a boulder'); clearOfLaunch(x, z, 'a boulder'); clearOfLine(x, z, r, 'a boulder');
    }
    for (let k = 0; k < world.logCount; k++) {
      const o = k * LOG_STRIDE, [x, y, z, yaw, length, radius, pitch, kind] = world.logs.subarray(o, o + LOG_STRIDE);
      if (kind === 2) { assert.ok(gate(x, z, 0), `${at}: a stone beam away from a gate`); continue; }
      for (let u = -0.5; u <= 0.5; u += 0.125) {
        const flat = Math.cos(pitch) * length * u, px = x + Math.cos(yaw) * flat, pz = z + Math.sin(yaw) * flat, py = y + Math.sin(pitch) * length * u, ground = world.heightAt(px, pz);
        assert.ok(py - radius - ground < 0.6 && ground - (py - radius) < 1.4 * radius, `${at}: log ${k} lies on the ground`);
        assert.equal(world.riverAt(px, pz), false, `${at}: log ${k} lies in the creek`);
        clearOfRing(px, pz, radius, 'a log'); clearOfLaunch(px, pz, 'a log'); clearOfLine(px, pz, radius, 'a log');
      }
    }
    for (let k = 0; k < world.plantCount; k++) {
      const o = k * PLANT_STRIDE, x = world.plants[o], z = world.plants[o + 2];
      assert.ok(Math.hypot(x - lz.x, z - lz.z) > lz.r + 2, `${at}: a plant in the ring would hide it`);
      assert.ok(Number.isInteger(world.plants[o + 5]) && world.plants[o + 5] < PLANT_KINDS.length);
      assert.ok(Math.abs(world.plants[o + 1] - world.heightAt(x, z)) < 0.2, `${at}: plant ${k} floats`);
    }
  });
});

test('the water wanders inside its gravel channel, and a landing ends in the creek only where the water is', () => {
  worlds.forEach((world, i) => {
    const at = `level ${LEVELS[i].id}`, R = world.river, zH = world.derived.zH;
    let gravel = 0, prev = null;
    for (let z = zH + 50; z < world.level.course + 200; z += 2) {
      const cx = R.cx(z), half = R.half(z), wx = R.waterX(z), wHalf = R.waterHalf(z);
      assert.ok(wHalf >= 0.5 * half && wHalf <= 0.86 * half, `${at}: water ${wHalf.toFixed(2)} m wide in a ${half.toFixed(2)} m channel at z ${z}`);
      assert.ok(Math.abs(wx - cx) + wHalf <= 1.05 * half + 1e-3, `${at}: the water leaves its channel at z ${z}`);
      // the middle of the water is water; the gravel across the channel from it is dry ground
      assert.equal(world.riverAt(wx, z), true, `${at}: the middle of the water at z ${z}`);
      const far = wx > cx ? cx - 0.98 * half : cx + 0.98 * half;
      if (Math.abs(far - wx) > wHalf + 0.05) assert.equal(world.riverAt(far, z), false, `${at}: the gravel at z ${z}`);
      if (half - Math.abs(wx - cx) - wHalf > 1.5) gravel++;
      // it wanders, but smoothly
      if (prev !== null) assert.ok(Math.abs(wx - cx - prev) < 0.6, `${at}: the water jumps sideways at z ${z}`);
      prev = wx - cx;
      assert.ok(Math.abs(R.bend(z)) <= 1 && Math.abs(R.drift(z)) < 1.5, `${at}: the creek's bend and drift at z ${z}`);
    }
    assert.ok(gravel > 50, `${at}: a bar of gravel shows beside the water at only ${gravel} of the points`);
    // no undergrowth stands in the water, with room for the drawn edge to wander
    for (let k = 0; k < world.plantCount; k++) {
      const o = k * PLANT_STRIDE, x = world.plants[o], z = world.plants[o + 2];
      assert.ok(!(z > zH + 8 && Math.abs(x - R.waterX(z)) < R.waterHalf(z) + 1.2), `${at}: plant ${k} grows in the creek`);
    }
  });
});

test('a boulder or a log in the way ends the flight, and one that is cleared does not', () => {
  // launched with the feet 1.6 m up, the glider settles onto the grass about 6 m on
  const low = f => { f.y = GLIDER.feet + 1.6; };
  const boulder = fly(field({ rocks: [{ x: 0, z: 4.5, r: 1.5, height: 2 }] }), {}, { seconds: 5, prepare: low });
  assert.equal(boulder.s.result.reason, 'rock');
  const aside = fly(field({ rocks: [{ x: 5, z: 4.5, r: 1.5, height: 2 }] }), {}, { seconds: 5, prepare: low });
  assert.notEqual(aside.s.result.reason, 'rock');
  const pebble = fly(field({ rocks: [{ x: 0, z: 2.4, r: 0.5, height: 0.3 }] }), {}, { seconds: 5, prepare: low });
  assert.notEqual(pebble.s.result.reason, 'rock', 'a low stone passes under the feet');

  const across = { x: 0, y: 0.6, z: 4, yaw: 0, length: 20, radius: 0.6 };
  assert.equal(fly(field({ logs: [across] }), {}, { seconds: 5, prepare: low }).s.result.reason, 'log');
  assert.notEqual(fly(field({ logs: [{ ...across, x: 12 }] }), {}, { seconds: 5, prepare: low }).s.result.reason, 'log', 'past the end of the log');
  const high = fly(field({ logs: [across] }), {}, { seconds: 5, prepare: f => { f.y = GLIDER.feet + 4.5; } });
  assert.notEqual(high.s.result?.reason, 'log');
  for (const [code] of LANGUAGES) for (const reason of ['rock', 'log']) assert.ok(COPY[code].reason[reason] && COPY[code].detail[reason], `${code}: ${reason}`);
});

test('hands off, the glider keeps flying forward and sinks slowly', () => {
  const { s, events } = fly(field(), {}, { seconds: 20 });
  assert.equal(s.phase, 'fly');
  assert.equal(firstUpset(events), undefined);
  assert.ok(s.z > 250, 'forward');
  assert.ok(Math.abs(s.x) < 1e-6, 'straight');
  assert.ok(Math.abs(s.v - GLIDER.trim) < 0.3, `trim speed, got ${s.v}`);
  assert.ok(-s.vy > 1.5 && -s.vy < 2.4, `sink ${-s.vy}`);
  assert.ok(s.y < 400 - 25 && s.y > 400 - 50, 'height is lost steadily');
});

test('too fast, sinking too fast, turning too hard and too slow each end in a loss of control', () => {
  const dive = fly(field(), { pitch: -1 }, { seconds: 30 });
  assert.equal(firstUpset(dive.events), 'speed');
  const divingTurn = fly(field(), { pitch: -1, steer: 0.6 }, { seconds: 30 });
  assert.equal(firstUpset(divingTurn.events), 'sink');
  const turn = fly(field(), { steer: 1 }, { seconds: 30 });
  assert.equal(firstUpset(turn.events), 'spiral');
  const slow = fly(field(), { brake: 1, pitch: 1 }, { seconds: 30 });
  assert.equal(firstUpset(slow.events), 'stall');

  // a warning comes first, the controls go slack during the upset, and it passes
  let warned = false, warnedBefore = false;
  const flight = fly(field(), s => { if (s.upset) { if (!warnedBefore) warnedBefore = warned; return {}; } warned = warned || s.warn.bank; return { steer: 1 }; }, { seconds: 12 });
  assert.equal(warnedBefore, true, 'the bank warning shows before the spiral');
  assert.deepEqual(flight.events.filter(e => e.type === 'upset' || e.type === 'recover').map(e => e.type).slice(0, 2), ['upset', 'recover']);
  assert.equal(flight.s.stats.upsets >= 1, true);

  // a firm turn that is not held to the stop is safe
  const firm = fly(field(), { steer: 0.9 }, { seconds: 30 });
  assert.equal(firstUpset(firm.events), undefined);
});

test('the brake slows the glider to a speed and sink rate it can land with', () => {
  const { s, events } = fly(field(), { brake: 1 }, { seconds: 15 });
  assert.equal(firstUpset(events), undefined);
  assert.ok(s.v < LIMITS.touchSpeed, `speed ${s.v}`);
  assert.ok(-s.vy < LIMITS.touchSink, `sink ${-s.vy}`);
  assert.ok(s.v > GLIDER.stall, 'above the stall');
  assert.equal(s.warn.stall, false, 'holding the brake on a straight glide, the way to land, raises no stall warning');
  let warned = false, warnedBefore = false;
  fly(field(), f => { if (f.upset) { if (!warnedBefore) warnedBefore = warned; return {}; } warned = warned || f.warn.stall; return { brake: 1, pitch: 1 }; }, { seconds: 12 });
  assert.equal(warnedBefore, true, 'brake and nose up together warn before the stall');
  const clean = fly(field(), {}, { seconds: 15 }).s;
  assert.ok(clean.v > LIMITS.touchSpeed, 'without the brake the glider is too fast to land');
});

test('a landing counts only when it is slow, flat, level and inside the ring', () => {
  const good = touch();
  assert.equal(good.success, true);
  assert.equal(good.score.total, good.score.landing + good.score.height + good.score.speed + good.score.near);

  assert.equal(touch({ v: GLIDER.trim, vy: -1.9, brake: 0 }).reason, 'fast');
  assert.equal(touch({ vy: -3.9 }).reason, 'steep');
  assert.equal(touch({ vy: -7 }).reason, 'hard');
  assert.equal(touch({ inside: false }).reason, 'off');
  assert.equal(touch({ bank: 35 * DEG }).reason, 'bank');
  assert.equal(touch({ bank: 35 * DEG, inside: false }).reason, 'slope', 'a wingtip dug in during a turn is a crash');
  assert.equal(touch({ world: field({ river: true }), inside: false }).reason, 'water');
  assert.equal(touch({ world: field({ normal: [0.6, 0.8, 0] }) }).reason, 'slope');

  const fast = touch({ v: GLIDER.trim, vy: -1.9, brake: 0 });
  assert.ok(fast.speed > LIMITS.touchSpeed && fast.success === false);
  const off = touch({ inside: false });
  assert.ok(off.distance > 20);
});

test('trees: a hit ends the flight, a close pass scores, and closer scores more', () => {
  const trunk = fly(field({ startY: 40, trees: [{ x: 0, z: 150 }] }));
  assert.deepEqual([trunk.s.result.success, trunk.s.result.reason, trunk.s.result.part], [false, 'tree', 'trunk']);
  const crown = fly(field({ startY: 75, trees: [{ x: 0, z: 150 }] }));
  assert.deepEqual([crown.s.result.reason, crown.s.result.part], ['tree', 'crown']);

  const pass = x => fly(field({ startY: 40, trees: [{ x, z: 150 }] }), {}, { seconds: 14 });
  const near = e => e.filter(v => v.type === 'near');
  const close = pass(5), wide = pass(8.5), clear = pass(13);
  assert.equal(near(close.events).length, 1);
  assert.equal(near(wide.events).length, 1);
  assert.equal(near(clear.events).length, 0, 'beyond six metres nothing is scored');
  assert.ok(near(close.events)[0].clear < near(wide.events)[0].clear);
  assert.ok(near(close.events)[0].points > near(wide.events)[0].points + 100, 'the riskier pass is worth far more');
  assert.equal(near(close.events)[0].side, 1);
  assert.equal(near(pass(-5).events)[0].side, -1);
  assert.equal(close.s.stats.near, 1);
  assert.equal(close.s.stats.nearPoints, near(close.events)[0].points);
  assert.ok(Math.abs(close.s.stats.bestNear - near(close.events)[0].clear) < 1e-9);

  // passes in quick succession build a streak
  const pair = fly(field({ startY: 40, trees: [{ x: 6.5, z: 150 }, { x: -6.5, z: 172 }] }), {}, { seconds: 16 });
  const [one, two] = near(pair.events);
  assert.deepEqual([one.combo, two.combo], [1, 2]);
  assert.ok(two.points > one.points);
});

test('a landing is scored on height in hand, speed control and near misses', () => {
  const level = LEVELS[0];
  const base = scoreLanding(level, { gateHeight: SCORE.heightFloor, nearPoints: 0 }, { speed: LIMITS.touchSpeed, sink: LIMITS.touchSink });
  assert.deepEqual(base, { landing: 500, height: 0, speed: 0, near: 0, drop: 0, route: 0, total: 500, stars: 1 });
  const high = scoreLanding(level, { gateHeight: SCORE.heightFloor + 40, nearPoints: 0 }, { speed: LIMITS.touchSpeed, sink: LIMITS.touchSink });
  assert.equal(high.height, 40 * SCORE.heightPerMetre);
  assert.equal(scoreLanding(level, { gateHeight: 900, nearPoints: 0 }, { speed: LIMITS.touchSpeed, sink: LIMITS.touchSink }).height, SCORE.heightMax);
  const soft = scoreLanding(level, { gateHeight: SCORE.heightFloor, nearPoints: 0 }, { speed: 7.5, sink: 0.4 });
  assert.equal(soft.speed, SCORE.speedMax + SCORE.softMax);
  const slower = scoreLanding(level, { gateHeight: SCORE.heightFloor, nearPoints: 0 }, { speed: 9, sink: 2 });
  assert.ok(slower.speed > 0 && slower.speed < soft.speed);
  const daring = scoreLanding(level, { gateHeight: SCORE.heightFloor, nearPoints: 420 }, { speed: LIMITS.touchSpeed, sink: LIMITS.touchSink });
  assert.equal(daring.near, 420);
  assert.equal(daring.total, base.total + 420);
  assert.equal(scoreLanding(level, { gateHeight: SCORE.heightFloor, nearPoints: level.star2 - 500 }, { speed: LIMITS.touchSpeed, sink: LIMITS.touchSink }).stars, 2);
  assert.equal(scoreLanding(level, { gateHeight: SCORE.heightFloor, nearPoints: level.star3 - 500 }, { speed: LIMITS.touchSpeed, sink: LIMITS.touchSink }).stars, 3);
});

test('every level can be landed with nothing but steering and the brake', () => {
  const totals = [];
  worlds.forEach((world, i) => {
    const pilot = createPilot(world);
    const { s } = fly(world, f => { const input = pilotInput(world, f, pilot, STEP); assert.equal(input.pitch, 0); return input; }, { seconds: 400 });
    const r = s.result;
    assert.ok(r && r.success, `level ${i + 1}: ${r ? r.reason : 'still flying'}`);
    assert.ok(r.distance <= world.lz.r && r.speed <= LIMITS.touchSpeed && r.sink <= LIMITS.touchSink);
    assert.equal(s.stats.upsets, 0);
    // in the high valley the circles in the thermals add to the distance flown
    if (LEVELS[i].thermals) assert.ok(s.stats.distance > LEVELS[i].course && s.stats.thermals >= LEVELS[i].thermals.length, `level ${i + 1}: flew ${s.stats.distance.toFixed(0)} m`);
    else assert.ok(Math.abs(s.stats.distance - LEVELS[i].course) / LEVELS[i].course < 0.2, `level ${i + 1}: flew ${s.stats.distance.toFixed(0)} m`);
    totals.push(r.score.total);
  });
  // flying closer to the gate trees pays
  const world = worlds[2], pilot = createPilot(world, { daring: 0.5 });
  const { s } = fly(world, f => pilotInput(world, f, pilot, STEP), { seconds: 400 });
  assert.ok(s.result.success, s.result.reason);
  assert.ok(s.stats.near > 0 && s.result.score.near === s.stats.nearPoints);
  assert.ok(s.result.score.total > totals[2]);
});

test('flying on with no hands ends against the canyon, and the reason is named', () => {
  for (const world of [worlds[2], worlds[4]]) {
    const { s } = fly(world, {}, { seconds: 400 });
    assert.equal(s.result.success, false);
    assert.ok(['tree', 'slope', 'rock', 'log', 'off', 'hard', 'water'].includes(s.result.reason), s.result.reason);
    for (const [code] of LANGUAGES) assert.equal(typeof COPY[code].reason[s.result.away ? 'away' : s.result.reason], 'string');
  }
});

test('levels four and five add a crosswind with gusts in the later part only', () => {
  const sample = (world, zFraction, agl, t) => { const z = world.level.course * zFraction; return world.wind(world.river.cx(z), z, agl, t); };
  const strength = w => Math.hypot(w[0], w[1]) + w[2];
  for (const world of worlds.filter(w => !w.level.wind)) for (const f of [0.1, 0.5, 0.9]) assert.equal(strength(sample(world, f, 60, 12)), 0);
  for (const world of worlds.filter(w => w.level.wind)) {
    const spec = world.level.wind;
    assert.equal(strength(sample(world, 0.15, 60, 12)), 0, 'calm at the start');
    let least = Infinity, most = 0, gusts = 0;
    for (let t = 0; t < 120; t += 0.5) {
      const [wx, wz, gust] = sample(world, 0.85, 60, t), speed = Math.hypot(wx, wz);
      assert.equal(Math.sign(wx), spec.side, 'it pushes one way');
      least = Math.min(least, speed); most = Math.max(most, speed);
      if (gust > 0.5) gusts++;
    }
    assert.ok(least > spec.cross * 0.6, 'a steady crosswind');
    assert.ok(most > spec.cross + spec.gust * 0.8, 'with gusts on top');
    assert.ok(gusts > 5 && gusts < 200, 'gusts come and go');
    const high = sample(world, 0.85, 60, 30), low = sample(world, 0.85, 1, 30);
    assert.ok(Math.hypot(low[0], low[1]) < 0.45 * Math.hypot(high[0], high[1]), 'lighter near the ground');
  }
  // the crosswind really carries the glider sideways
  const world = worlds[4], side = world.level.wind.side;
  const s = createFlight(world);
  launch(s);
  s.z = world.level.course * 0.8; s.x = world.river.cx(s.z); s.y = world.heightAt(s.x, s.z) + 150; s.v = GLIDER.trim;
  const x0 = s.x, heading = s.psi;
  for (let i = 0; i < 120 * 4 && s.phase === 'fly'; i++) stepFlight(world, s, {}, STEP);
  assert.equal(s.psi, heading);
  assert.ok((s.x - x0) * side > 4, `drifted ${(s.x - x0).toFixed(1)} m`);
});

/** A student who reads each prompt for `react` seconds and then does what it says; on the approach it steers at the ring and brakes when told. */
function student(world, { touch = false, react = 1, passive = false } = {}) {
  const s = createFlight(world), lesson = createLesson(), input = { steer: 0, pitch: 0, brake: 0 }, said = [];
  launch(s);
  let last = '', since = 0;
  const toRing = () => { const e = Math.atan2(world.lz.x - s.x, world.lz.z - s.z) - s.psi; return Math.atan2(Math.sin(e), Math.cos(e)); };
  while (s.phase === 'fly' && s.t < 200) {
    stepFlight(world, s, input, STEP);
    const say = stepLesson(lesson, world, s, input, STEP, touch);
    const tag = `${say.stage} ${say.key} ${say.good ? 'good' : say.advice ?? ''}`;
    if (tag !== last) { last = tag; since = 0; said.push({ t: s.t, dLZ: s.dLZ, agl: s.agl, ...say }); }
    since += STEP;
    Object.assign(input, { steer: clamp(toRing() * 0.8, -0.8, 0.8), pitch: 0, brake: 0 });
    if (say.stage === 'practice') {
      if (passive || say.good || since < react) continue;
      if (say.key === 'left') input.steer = -1;
      else if (say.key === 'right') input.steer = 1;
      else if (say.key === 'dive') input.pitch = -1;
      else if (say.key === 'climb') input.pitch = 1;
      else if (say.key === 'brake') input.brake = 1;
    } else if (say.stage === 'approach') input.brake = say.advice === 'brakeNow' ? 1 : 0;
    else { input.brake = 1; input.steer = 0; }
  }
  return { s, lesson, said };
}

test('the flight lesson is a calm, open valley with a big ring, off to the side of the levels', () => {
  const world = lessonWorld, { lz } = world;
  assert.ok(!LEVELS.includes(TUTORIAL), 'the lesson is not one of the five levels and unlocks nothing');
  assert.equal(Math.round(world.derived.startH), TUTORIAL.drop);
  assert.ok(Math.abs(createFlight(world).dLZ - TUTORIAL.course) / TUTORIAL.course < 0.015);
  assert.equal(world.hasWind, false);
  assert.ok(lz.r > LEVELS[0].lzRadius, 'a bigger ring than level 1');
  assert.ok(world.treeCount < worlds[0].treeCount, 'fewer trees than level 1');
  assert.equal(world.gates.length, 0, 'no gate trees to thread');
  // nothing tall in the middle of the valley: a student who wanders off the line still finds open air
  for (let t = 0; t < world.treeCount; t++) {
    const o = t * TREE_STRIDE, x = world.trees[o], z = world.trees[o + 2];
    if (z < world.derived.zH || z > lz.z) continue;
    assert.ok(Math.abs(x - world.river.cx(z)) > 60, `tree ${t} stands ${Math.abs(x - world.river.cx(z)).toFixed(0)} m from the middle`);
  }
  const s = createFlight(world), pilot = createPilot(world);
  launch(s);
  while (s.phase === 'fly' && s.t < 200) stepFlight(world, s, pilotInput(world, s, pilot, STEP), STEP);
  assert.equal(s.phase, 'landed', `the autopilot: ${s.result?.reason}`);
});

test('the lesson moves on as the student does each thing, on a keyboard and on a touch screen', () => {
  const order = touch => LESSON_STEPS.filter(step => !(touch && step.keys)).map(step => step.key);
  for (const touch of [false, true]) {
    const { s, lesson, said } = student(lessonWorld, { touch }), at = touch ? 'touch' : 'keys';
    assert.equal(s.phase, 'landed', `${at}: ${s.result.reason} ${s.result.distance?.toFixed(1)} m out`);
    assert.ok(s.result.distance < lessonWorld.lz.r * 0.5, `${at}: landed ${s.result.distance.toFixed(1)} m from the middle`);
    assert.deepEqual([...lesson.done], order(touch), `${at}: every step, in order`);
    assert.ok(!touch || !lesson.done.has('dive'), 'no nose control is asked of a touch screen');
    const asked = said.filter(x => x.stage === 'practice' && !x.good).map(x => x.key);
    assert.deepEqual([...new Set(asked)], order(touch));
    const total = order(touch).length + 2;
    assert.ok(said.every(x => x.total === total), `${at}: ${total} steps in all`);
    for (let i = 1; i < said.length; i++) assert.ok(said[i].n >= said[i - 1].n, `${at}: the step count never goes back`);
    for (let i = 1; i < said.length; i++) {
      if (said[i - 1].good) assert.notEqual(said[i].key, said[i - 1].key, `${at}: after "well done" the next thing to do, not the same again`);
    }
    assert.ok(said.every(x => Array.isArray(x.cue)), `${at}: every line says what to point at, even if nothing`);
    // the practice is over well before the ring, then the approach and the call to hold the brake
    const approach = said.find(x => x.stage === 'approach'), brake = said.find(x => x.advice === 'brakeNow'), flare = said.find(x => x.stage === 'flare');
    assert.ok(approach && approach.dLZ > APPROACH_AT, `${at}: the approach starts ${approach?.dLZ.toFixed(0)} m out`);
    assert.ok(brake && brake.dLZ < 160 && brake.dLZ > 60, `${at}: brake called ${brake?.dLZ.toFixed(0)} m out`);
    assert.ok(flare && flare.t > brake.t, `${at}: the last call comes near the ground`);
    assert.ok(said.filter(x => x.good).every(x => LESSON_STEPS.find(step => step.key === x.key && !step.read)), 'only things done are praised');
    assert.equal(s.stats.upsets, 0, `${at}: no loss of control on the way`);
  }
});

test('a student who does nothing is moved on to the approach before the ring, and a slow reader still finishes', () => {
  const passive = student(lessonWorld, { passive: true });
  assert.equal(passive.s.phase, 'landed', passive.s.result.reason);
  const approach = passive.said.find(x => x.stage === 'approach');
  assert.ok(approach.dLZ <= APPROACH_AT + lessonWorld.lz.r + 1 && approach.dLZ > APPROACH_AT, `practice gave way ${approach.dLZ.toFixed(0)} m out`);
  assert.equal(passive.lesson.done.size, 0);
  const slow = student(lessonWorld, { react: 3 });
  assert.equal(slow.s.phase, 'landed', slow.s.result.reason);
  assert.ok(slow.lesson.done.size >= 6, `a slow reader did ${[...slow.lesson.done]}`);
});

test('on the approach the lesson says which way to turn, when it is too low and when to start braking', () => {
  const world = lessonWorld, { lz } = world;
  const at = ({ back, side = 0, height, heading = 0, v = GLIDER.trim }) => {
    const s = createFlight(world);
    s.phase = 'fly'; s.v = v; s.x = lz.x + side; s.z = lz.z - back; s.y = lz.y + GLIDER.feet + height; s.psi = heading;
    s.dLZ = Math.hypot(s.x - lz.x, s.z - lz.z);
    return s;
  };
  const fresh = () => createLesson();
  assert.equal(approachAdvice(world, at({ back: 250, side: 150, height: 40 }), fresh()), 'aimLeft', 'the ring off to the left');
  assert.equal(approachAdvice(world, at({ back: 250, side: -150, height: 40 }), fresh()), 'aimRight', 'the ring off to the right');
  assert.equal(approachAdvice(world, at({ back: 250, height: 20 }), fresh()), 'low', 'not enough height to glide there');
  assert.equal(approachAdvice(world, at({ back: 250, height: 45 }), fresh()), 'onTrack');
  const lesson = fresh();
  assert.equal(approachAdvice(world, at({ back: 70, height: 20 }), lesson), 'brakeNow', 'a braked descent from here just reaches the ring');
  assert.equal(approachAdvice(world, at({ back: 70, height: 12 }), lesson), 'brakeNow', 'once called, the brake stays on');
});

test('the words are complete in the four site languages', () => {
  assert.deepEqual(LANGUAGES.map(([code]) => code).sort(), [...languageCodes].sort());
  const slots = text => (text.match(/\{\w+\}/g) || []).sort().join();
  const walk = (reference, other, path, code) => {
    if (typeof reference === 'string') {
      assert.equal(typeof other, 'string', `${code}: ${path}`);
      assert.ok(other.trim().length > 0, `${code}: ${path} is empty`);
      assert.equal(slots(other), slots(reference), `${code}: ${path} placeholders`);
    } else {
      assert.deepEqual(Object.keys(other).sort(), Object.keys(reference).sort(), `${code}: ${path}`);
      for (const key of Object.keys(reference)) walk(reference[key], other[key], `${path}.${key}`, code);
    }
  };
  for (const [code] of LANGUAGES) {
    walk(COPY['zh-TW'], COPY[code], code, code);
    assert.equal(COPY[code].levels.length, LEVELS.length);
    for (const reason of ['tree', 'slope', 'rock', 'log', 'hard', 'fast', 'steep', 'off', 'away', 'bank', 'water']) assert.ok(COPY[code].reason[reason], `${code}: ${reason}`);
    for (const cause of ['stall', 'spiral', 'speed', 'sink']) assert.ok(COPY[code].upset[cause] && COPY[code].cause[cause] && COPY[code].warn[cause === 'spiral' ? 'bank' : cause]);
    assert.match(COPY[code].goal, /40/, 'the landing limit is stated');
    for (const step of LESSON_STEPS) assert.ok(COPY[code].lesson[step.key]?.do && COPY[code].lesson[step.key]?.hint, `${code}: lesson ${step.key}`);
    for (const advice of ['aimLeft', 'aimRight', 'onTrack', 'low', 'brakeNow']) assert.ok(COPY[code].lesson.approach[advice], `${code}: approach ${advice}`);
    assert.match(COPY[code].lesson.brake.hint, /40/, 'the brake step names the landing limit');
  }
  const zh = COPY['zh-TW'];
  assert.equal(zh.title, '別讓屁股先著地');
  assert.deepEqual([zh.reason.tree, zh.reason.fast, zh.reason.steep, zh.reason.off, zh.reason.slope, zh.reason.hard], ['撞上紅杉', '速度過快', '角度太陡', '偏離落點', '撞上山坡', '重著陸']);
  assert.deepEqual([zh.resume, zh.restart, zh.toMenu, zh.again], ['繼續', '重飛', '回選單', '再飛一次']);
  assert.equal(Math.round(LIMITS.touchSpeed * 3.6), 40, 'the limit the words promise is the limit the game applies');

  assert.equal(translate('zh-TW', 'level', { n: 3 }), '第 3 關');
  assert.equal(translate('en', 'hud.speed'), COPY.en.hud.speed);
  assert.equal(translate('en', 'no.such.key'), 'no.such.key');
  assert.equal(pickLanguage(['zh-HK']), 'zh-TW');
  assert.equal(pickLanguage(['zh-Hans-CN']), 'zh-CN');
  assert.equal(pickLanguage(['es-ES']), 'es-MX');
  assert.equal(pickLanguage(['fr', 'en-GB']), 'en');
  assert.equal(pickLanguage([null, '', 'zh-TW']), 'zh-TW');
  assert.equal(pickLanguage([]), 'en');
});

test('the page has the controls the brief asks for and loads nothing from elsewhere', () => {
  const d = new JSDOM(html).window.document;
  // like the rest of the site, the page is written in English and a first visit starts there
  assert.equal(d.documentElement.lang, 'en');
  assert.equal(d.title, COPY.en.pageTitle);
  assert.equal(d.querySelector('meta[name="description"]').content, COPY.en.description);
  assert.equal(d.querySelector('[data-privacy-link]').getAttribute('href'), '/privacy/?lang=en');
  const app = readFileSync(new URL('app.mjs', folder), 'utf8');
  assert.match(app, /pickLanguage\(\[query\.get\('lang'\), stored\(LOCALE\), document\.documentElement\.lang\]\)/);
  assert.doesNotMatch(app, /navigator\.languages?\b/, 'the browser language does not override the site rule');
  for (const el of d.querySelectorAll('[data-t]')) {
    const key = el.getAttribute('data-t');
    assert.equal(el.textContent, translate('en', key), key);
    for (const [code] of LANGUAGES) assert.equal(typeof translate(code, key), 'string', `${code}: ${key}`);
  }
  for (const id of ['view', 'hud', 'vHeight', 'vAgl', 'vSpeed', 'vSink', 'vDistance', 'marker', 'wind', 'popups', 'pauseButton',
    'touchLeft', 'touchRight', 'touchBrake', 'touchDrop', 'levelList', 'lessonButton', 'lessonBadge', 'language', 'soundButton', 'ghostButton', 'pauseGhostButton', 'tasks', 'aux',
    'resumeButton', 'restartButton', 'pauseMenuButton', 'againButton', 'nextButton', 'resultMenuButton', 'resultTitle', 'resultDetail', 'resultStats']) {
    assert.ok(d.getElementById(id), `#${id}`);
  }
  assert.ok(d.querySelector('[data-privacy-link]'));
  for (const script of d.querySelectorAll('script')) {
    assert.equal(script.type, 'module');
    assert.equal(script.textContent.trim(), '', 'no inline script');
  }
  for (const el of d.querySelectorAll('*')) for (const { name } of el.attributes) assert.ok(!name.startsWith('on'), `inline handler ${name}`);
  for (const el of d.querySelectorAll('[src], link[href]')) assert.doesNotMatch(el.getAttribute('src') || el.getAttribute('href'), /^(?:[a-z]+:)?\/\//i);
  assert.equal(d.querySelectorAll('audio, video, iframe, img[src^="http"]').length, 0);
  const files = readdirSync(folder);
  assert.deepEqual(files.sort(), ['app.mjs', 'audio.mjs', 'copy.mjs', 'engine.mjs', 'ghost.mjs', 'icon.svg', 'index.html', 'lesson.mjs', 'pilot.mjs', 'render.mjs', 'sea.mjs', 'searender.mjs', 'seashaders.mjs', 'shaders.mjs', 'style.css']);
  for (const file of files) {
    const text = readFileSync(new URL(file, folder), 'utf8');
    assert.doesNotMatch(text, /speechSynthesis|SpeechSynthesisUtterance|new Audio\(|\.(?:mp3|ogg|wav|m4a)\b/, `${file}: no voice and no recordings`);
    assert.doesNotMatch(text.replace(/http:\/\/www\.w3\.org\/\S+/g, ''), /https?:\/\//, `${file}: nothing from another origin`);
    if (file !== 'app.mjs') assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/, `${file}: sends nothing`);
  }
  assert.doesNotMatch(readFileSync(new URL('app.mjs', folder), 'utf8'), /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
});

test('no sound is made before the first tap or key press', async () => {
  let made = 0, resumed = 0;
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ connect() {}, start() {}, stop() {}, gain: param(), frequency: param(), Q: param(), pan: param(), threshold: param(), ratio: param(), attack: param(), release: param() });
  class FakeContext {
    constructor() { made++; this.state = 'suspended'; this.sampleRate = 8000; this.currentTime = 0; this.destination = node(); }
    createBuffer(channels, length) { const data = new Float32Array(length); return { getChannelData: () => data }; }
    createBufferSource() { return node(); }
    createGain() { return node(); }
    createBiquadFilter() { return node(); }
    createDynamicsCompressor() { return node(); }
    createStereoPanner() { return node(); }
    createOscillator() { return node(); }
    resume() { resumed++; this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
  }
  globalThis.window = { AudioContext: FakeContext };
  try {
    const { createAudio } = await import('../glide/audio.mjs');
    const audio = createAudio(), state = { speed: 14, bank: 0.2, brake: 0, gust: 0, upset: false, creek: 0.3, flying: true };
    audio.update(state, 0.016); audio.whoosh(1, 0.5); audio.touchdown(0.5); audio.crash('slope'); audio.setEnabled(true); audio.hold(false);
    assert.equal(made, 0);
    assert.equal(audio.started, false);
    audio.unlock();
    assert.deepEqual([made, resumed, audio.started, audio.state], [1, 1, true, 'running']);
    audio.unlock();
    assert.equal(made, 1, 'one context, however many taps');
    audio.update(state, 0.016); audio.whoosh(-1, 0.9); audio.touchdown(1);
    audio.hold(true);
    assert.equal(audio.state, 'suspended', 'silent while paused');
    audio.unlock();
    assert.equal(audio.state, 'suspended', 'a key press in the pause menu does not restart the sound');
    audio.hold(false);
    assert.equal(audio.state, 'running');
  } finally {
    delete globalThis.window;
  }
});

// ---------------------------------------------------------------------------------------------
// Chapter two, the high valley: thermals, a supply drop, stone gates, a tarn past the ring, and the ghost.

const highWorlds = worlds.filter(w => w.level.chapter === 2);

test('the high valley opens from the first chapter, one level after another', () => {
  assert.equal(HIGH.length, 3);
  assert.deepEqual(HIGH.map(L => L.after), [3, 6, 7]);
  for (const L of HIGH) {
    assert.equal(L.biome, 'alpine');
    assert.ok(L.thermals.length >= 2 && L.lake, `level ${L.id}: thermals and a tarn`);
    assert.equal(L.gates, 0, `level ${L.id}: no gate trees; the rising air is the task`);
  }
  assert.ok(!HIGH[0].drops && !HIGH[0].route, 'the first level is thermals only');
  assert.equal(HIGH[1].drops.length, 1);
  assert.ok(HIGH[2].route.count === 6 && HIGH[2].wind, 'the last adds the gates and a crosswind');
  for (const [code] of LANGUAGES) {
    assert.equal(COPY[code].levels.length, LEVELS.length, code);
    assert.equal(COPY[code].chapters.length, 2, code);
    for (const L of HIGH) assert.equal(typeof translate(code, 'intro.' + L.key), 'string', `${code}: intro.${L.key}`);
  }
});

test('a thermal lifts in its core, sinks round its edge, stops at its top, and the forest keeps out of it', () => {
  for (const world of highWorlds) {
    const at = `level ${world.level.id}`;
    for (const th of world.thermals) {
      const mid = (th.base + th.top) / 2 - 10;
      assert.ok(world.liftAt(th.x, mid, th.z, 10) > THERMAL.strength * 0.8, `${at}: strong in the core`);
      assert.ok(world.liftAt(th.x + th.r * 0.5, mid, th.z, 10) > 2, `${at}: still rising halfway out`);
      assert.ok(world.liftAt(th.x + th.r * 1.2, mid, th.z, 10) < 0, `${at}: sinking just outside`);
      assert.equal(world.liftAt(th.x + th.r * 2, mid, th.z, 10), 0, `${at}: still air further out`);
      assert.equal(world.liftAt(th.x, th.top + 8, th.z, 10), 0, `${at}: nothing above the top`);
      for (let t = 0; t < world.treeCount; t++) {
        const o = t * TREE_STRIDE;
        assert.ok(Math.hypot(world.trees[o] - th.x, world.trees[o + 2] - th.z) > 0.9 * th.r, `${at}: tree ${t} stands in a thermal`);
      }
    }
  }
});

test('in the high valley a straight glide comes down short: the ring is reached only by climbing', () => {
  for (const world of highWorlds) {
    const pilot = createPilot(world);
    pilot.thermals.length = 0;                  // follows the line, never circles
    const { s } = fly(world, f => pilotInput(world, f, pilot, STEP), { seconds: 400 });
    assert.equal(s.result.success, false, `level ${world.level.id} was landed without climbing`);
    assert.ok(Math.hypot(s.x - world.lz.x, s.z - world.lz.z) > 250, `level ${world.level.id}: came down ${Math.round(s.result.distance)} m from the ring`);
  }
});

test('the autopilot climbs in every thermal, drops the pack on the camp, flies every gate and lands', () => {
  for (const world of highWorlds) {
    const L = world.level, pilot = createPilot(world), at = `level ${L.id}`;
    const { s, events } = fly(world, f => pilotInput(world, f, pilot, STEP), { seconds: 500 });
    assert.ok(s.result.success, `${at}: ${s.result.reason}`);
    assert.equal(s.stats.upsets, 0, `${at}: no upsets while circling`);
    assert.ok(s.stats.climbed > 50, `${at}: climbed ${s.stats.climbed.toFixed(0)} m`);
    assert.equal(new Set(events.filter(e => e.type === 'lift').map(e => e.index)).size, L.thermals.length, `${at}: used every thermal`);
    if (L.drops) {
      assert.equal(s.cargo, 0);
      assert.ok(s.result.score.drop >= 300 && s.result.score.drop === s.stats.dropPoints, `${at}: drop scored ${s.result.score.drop}`);
    }
    if (L.route) {
      assert.equal(s.stats.arches, L.route.count, `${at}: flew ${s.stats.arches} gates`);
      assert.equal(s.result.score.route, L.route.count * SCORE.gate);
    }
    // the stars are earned beyond what the autopilot does
    assert.equal(s.result.score.stars, 1, `${at}: ${s.result.score.total} is one star`);
    assert.ok(L.star2 > s.result.score.total && L.star3 > L.star2);
  }
});

test('a supply pack falls where its fall predicts, and scores on how close it lands', () => {
  const world = highWorlds[1], camp = world.camps[0];
  // let go from about 40 m up, some way short of the camp, flying straight at it
  let predicted = null;
  const { events } = fly(world, f => ({ steer: 0, brake: 0, pitch: 0, drop: f.t > 0.5 && f.t < 0.6 }), {
    seconds: 12,
    prepare(f) {
      f.x = camp.x; f.z = camp.z - 60; f.y = camp.y + 40; f.psi = 0; f.v = 14; f.vy = -1.5; f.gvx = 0; f.gvz = 14;
    }
  });
  const pack = events.find(e => e.type === 'pack'), drop = events.find(e => e.type === 'drop');
  assert.ok(drop && pack, 'dropped and landed');
  assert.equal(events.filter(e => e.type === 'drop').length, 1, 'one pack, once');
  const expect = pack.distance <= SCORE.dropReach ? Math.round((SCORE.dropMin + (SCORE.dropMax - SCORE.dropMin) * (1 - pack.distance / SCORE.dropReach)) / 10) * 10 : 0;
  assert.equal(pack.points, expect);
  // the prediction the autopilot aims with agrees with the flight
  const s = createFlight(world);
  launch(s);
  Object.assign(s, { x: camp.x, z: camp.z - 60, y: camp.y + 40, psi: 0, v: 14, vy: -1.5, gvx: 0, gvz: 14 });
  predicted = packLanding(world, s);
  assert.ok(predicted.z > s.z + 20 && predicted.z < s.z + 80, `a pack carries forward: ${Math.round(predicted.z - s.z)} m`);
  // into the tarn: wet, and nothing
  const lake = world.lake, wet = fly(world, f => ({ steer: 0, brake: 0, pitch: 0, drop: f.t > 0.2 && f.t < 0.3 }), {
    seconds: 8, prepare(f) { f.x = lake.x + 0.4 * lake.rx; f.z = lake.z - 20; f.y = lake.level + 30; f.psi = 0; f.v = 14; f.vy = 0; f.gvx = 0; f.gvz = 14; }
  }).events.find(e => e.type === 'pack');
  assert.ok(wet && wet.wet && wet.points === 0, 'a pack in the water scores nothing');
});

test('a stone gate counts when flown between its towers and under its beam, and costs points when passed by', () => {
  const world = highWorlds[2], a = world.arches[0], fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
  const pass = side => fly(world, { steer: 0, brake: 0, pitch: 0 }, {
    seconds: 4,
    prepare(f) {
      f.x = a.x - fx * 25 + fz * side; f.z = a.z - fz * 25 - fx * side; f.y = (a.bottom + a.top) / 2 + 1; f.psi = a.yaw; f.v = 14; f.vy = 0;
    }
  }).events.find(e => e.type === 'arch');
  const through = pass(0), beside = pass(a.half + 15);
  assert.ok(through && through.through && through.points === SCORE.gate, 'through the middle');
  assert.ok(beside && !beside.through && beside.points === SCORE.gateMissed, 'beside it');
  assert.ok(a.top - a.bottom > 12 && a.half >= 6.5, 'room to fly it');
  // each tower is a column of stones from the ground up to the beam, and the beam spans both
  for (const g of world.arches) {
    const near = [];
    for (let k = 0; k < world.rockCount; k++) {
      const o = k * ROCK_STRIDE, [x, base, z, , r, height] = world.rocks.subarray(o, o + ROCK_STRIDE);
      if (Math.hypot(x - g.x, z - g.z) < g.half + r + 3) near.push({ side: Math.sign((x - g.x) * Math.cos(g.yaw) - (z - g.z) * Math.sin(g.yaw)), base, top: base + height, ground: world.heightAt(x, z) });
    }
    for (const side of [-1, 1]) {
      const column = near.filter(n => n.side === side).sort((p, q) => p.base - q.base);
      assert.ok(column.length >= 2, `gate ${g.index}: a tower on each side`);
      assert.ok(column[0].base <= column[0].ground + 0.05, `gate ${g.index}: the tower stands on the ground`);
      column.slice(1).forEach((n, k) => assert.ok(n.base <= column[k].top + 0.05, `gate ${g.index}: a stone floats in the tower`));
      assert.ok(column.at(-1).top >= g.top, `gate ${g.index}: the tower reaches the beam`);
    }
  }
  // missed gates take points off the route, never off the landing
  const score = scoreLanding(world.level, { gateHeight: 0, nearPoints: 0, routePoints: -300, dropPoints: 0 }, { speed: LIMITS.touchSpeed, sink: LIMITS.touchSink });
  assert.equal(score.route, 0);
  assert.equal(score.total, SCORE.landing);
});

test('past each ring in the high valley lies a tarn, and coming down in it ends the flight', () => {
  for (const world of highWorlds) {
    const { lz, lake } = world, at = `level ${world.level.id}`;
    assert.ok(lakeDistance(lake, lz.x, lz.z) > 20 + lz.r, `${at}: the ring is clear of the water`);
    assert.ok(lake.z > lz.z, `${at}: the tarn is beyond the ring`);
    assert.ok(world.lakeAt(lake.x + 0.4 * lake.rx, lake.z) && !world.lakeAt(lz.x, lz.z));
    assert.ok(Math.abs(world.heightAt(lake.x + 0.4 * lake.rx, lake.z) - lake.level) < 0.05, `${at}: still water is level`);
  }
  const world = highWorlds[0], lake = world.lake, x = lake.x + 0.4 * lake.rx;
  assert.equal(world.riverAt(x, lake.z), false);
  const { s } = fly(world, { brake: 1, steer: 0, pitch: 0 }, {
    seconds: 5, prepare(f) { f.x = x; f.z = lake.z; f.y = lake.level + GLIDER.feet + 0.15; f.v = GLIDER.vBrake; f.vy = -1; f.brake = 1; f.psi = 0; }
  });
  assert.equal(s.result.reason, 'lake');
  for (const [code] of LANGUAGES) assert.equal(typeof COPY[code].reason.lake, 'string');
});

test('the ghost keeps a flight small and flies it again where it went', () => {
  const world = worlds[1], pilot = createPilot(world), rec = createRecorder(), truth = [];
  const { s } = fly(world, f => { record(rec, f); if (Math.round(f.t * 120) % 37 === 0) truth.push({ t: f.t, x: f.x, y: f.y, z: f.z }); return pilotInput(world, f, pilot, STEP); }, { seconds: 400 });
  assert.ok(s.result.success);
  const text = encodeGhost(rec), ghost = decodeGhost(text);
  assert.ok(text.length < 16 * s.t * 8, `${text.length} characters for ${s.t.toFixed(0)} s`);
  assert.equal(ghost.samples.length, rec.samples.length);
  for (const p of truth) {
    const g = ghostAt(ghost, p.t);
    assert.ok(Math.hypot(g.x - p.x, g.y - p.y, g.z - p.z) < 0.3, `at ${p.t.toFixed(1)} s the ghost is off by ${Math.hypot(g.x - p.x, g.y - p.y, g.z - p.z).toFixed(2)} m`);
  }
  assert.equal(ghostAt(ghost, 1e6).done, true);
  for (const junk of [null, '', 'x', '9:8:1,2,3,4,5,6', '1:8:1,2,3', '1:8:zz,!,3,4,5,6']) assert.equal(decodeGhost(junk), null, String(junk));
});
