// The tutorial flight: a short list of things to try, each one finished by doing it, then a coached
// approach and landing. No DOM here: the page puts the words on screen, and the Node checks fly a
// student through the same steps.
import { GLIDER, LIMITS, DEG, TAU } from './engine.mjs';
import { brakedReach } from './pilot.mjs';

const KMH = 3.6;
const ASK = 0.5;            // seconds an instruction is shown before doing it counts
const GOOD = 1.1;           // seconds the "well done" stays up
export const APPROACH_AT = 300;   // metres from the ring's edge where practice gives way to the approach
export const PRACTICE_FLOOR = 20; // ... or metres above the ground, whichever comes first
export const FLARE_AGL = 9;       // metres above the ground where the final call to hold the brake comes

/**
 * Practice steps in order. `keys` steps need the nose controls, which touch screens do not have.
 * `read` steps ask for nothing and move on after that many seconds.
 * `cue` names the instruments and buttons the page should point at.
 */
export const LESSON_STEPS = [
  { key: 'left', cue: ['touchLeft'], done: s => s.phi < -14 * DEG },
  { key: 'right', cue: ['touchRight'], done: s => s.phi > 14 * DEG },
  { key: 'dive', keys: true, cue: ['gaugeSpeed'], done: s => s.v * KMH >= 62 },
  { key: 'climb', keys: true, cue: ['gaugeSpeed'], done: s => s.v * KMH <= 45 },
  { key: 'brake', cue: ['gaugeSpeed', 'touchBrake'], done: s => s.v <= LIMITS.touchSpeed - 0.6, hold: 0.3 },
  { key: 'release', cue: ['gaugeSpeed'], done: (s, input) => !(input.brake > 0), hold: 0.6 },
  // Things to look at while the glider carries on: they move on by themselves.
  { key: 'gauges', read: 5, cue: ['gaugeHeight', 'gaugeSpeed', 'gaugeSink', 'gaugeDistance'] },
  { key: 'marker', read: 4.5, cue: ['marker'] },
  { key: 'near', read: 5 }
];

export const lessonSteps = touch => LESSON_STEPS.filter(step => !(touch && step.keys));

export function createLesson() {
  return { done: new Set(), stage: 'practice', current: null, good: null, clock: 0, held: 0, advice: null, adviceClock: 0, committed: false };
}

const wrap = a => (a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a);

/**
 * Where the approach stands: off line, too low to reach the ring gliding clean, time to brake, or fine.
 * Braking early is the one habit the levels need: from the moment a braked descent would just reach the
 * ring, hold the brake and keep holding it.
 */
export function approachAdvice(world, s, lesson) {
  const lz = world.lz, height = s.y - GLIDER.feet - lz.y;
  const error = wrap(Math.atan2(lz.x - s.x, lz.z - s.z) - s.psi);
  const wide = lesson.advice === 'aimLeft' || lesson.advice === 'aimRight' ? 14 * DEG : 24 * DEG;
  if (s.dLZ > lz.r && Math.abs(error) > wide) return error > 0 ? 'aimRight' : 'aimLeft';
  const togo = s.dLZ;
  if (lesson.committed || brakedReach(height, s.v) >= togo) { lesson.committed = true; return 'brakeNow'; }
  if (height * 7 < togo + (lesson.advice === 'low' ? 15 : 0)) return 'low';
  return 'onTrack';
}

/**
 * Moves the lesson on after a physics step. Returns what to show:
 * { stage, key, good, advice, n, total, cue }. `touch` may change mid-flight; the steps follow it.
 */
export function stepLesson(lesson, world, s, input, dt, touch = false) {
  const steps = lessonSteps(touch), total = steps.length + 2;
  lesson.clock += dt;
  if (lesson.stage === 'practice') {
    if (s.dLZ < APPROACH_AT + world.lz.r || (s.t > 4 && s.agl < PRACTICE_FLOOR) || steps.every(step => lesson.done.has(step.key))) {
      if (!lesson.good || lesson.clock >= GOOD || s.dLZ < APPROACH_AT) { lesson.stage = 'approach'; lesson.good = null; lesson.clock = 0; }
    } else if (lesson.good) {
      if (lesson.clock >= GOOD) { lesson.good = null; lesson.clock = 0; lesson.held = 0; }
    } else {
      const step = steps.find(item => !lesson.done.has(item.key));
      if (lesson.current !== step.key) { lesson.current = step.key; lesson.clock = 0; lesson.held = 0; }
      const done = step.read ? lesson.clock >= step.read : lesson.clock >= ASK && step.done(s, input);
      lesson.held = done ? lesson.held + dt : 0;
      if (done && lesson.held >= (step.read ? 0 : step.hold ?? 0.15)) { lesson.done.add(step.key); lesson.good = step.read ? null : step.key; lesson.clock = 0; }
    }
  }
  if (lesson.stage === 'approach' && s.agl < FLARE_AGL && s.t > 4) { lesson.stage = 'flare'; lesson.clock = 0; }

  if (lesson.stage === 'practice') {
    // the step just done while it is praised, otherwise the next one to do; the last one stays up for the
    // moment before the approach takes over
    const key = lesson.good || steps.find(item => !lesson.done.has(item.key))?.key || lesson.current;
    const step = steps.find(item => item.key === key) || LESSON_STEPS.find(item => item.key === key);
    const n = Math.min(steps.findIndex(item => item.key === key) + 1 || lesson.done.size, steps.length);
    return { stage: 'practice', key, good: !!lesson.good, advice: null, n, total, cue: lesson.good ? [] : step.cue ?? [] };
  }
  if (lesson.stage === 'approach') {
    lesson.adviceClock += dt;
    const next = approachAdvice(world, s, lesson);
    // Let a piece of advice stand for a moment before the next one replaces it, unless it is the call to brake.
    if (next !== lesson.advice && (lesson.advice === null || lesson.adviceClock > 1 || next === 'brakeNow')) { lesson.advice = next; lesson.adviceClock = 0; }
    const cue = lesson.advice === 'brakeNow' ? ['touchBrake', 'gaugeSpeed'] : lesson.advice === 'aimLeft' ? ['touchLeft'] : lesson.advice === 'aimRight' ? ['touchRight'] : ['gaugeDistance'];
    return { stage: 'approach', key: 'approach', good: false, advice: lesson.advice, n: total - 1, total, cue };
  }
  return { stage: 'flare', key: 'flare', good: false, advice: null, n: total, total, cue: ['touchBrake'] };
}
