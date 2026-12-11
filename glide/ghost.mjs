// The ghost: a flight kept as a few samples a second, written down small enough to keep on the device,
// and flown again beside the player. No DOM here, so the checks can run it.

import { clamp } from './engine.mjs';

export const GHOST = { rate: 8, version: 1, maxSeconds: 900 };
// what each sample holds, and the step each is rounded to
const FIELDS = [['x', 0.05], ['y', 0.05], ['z', 0.05], ['psi', 0.005], ['phi', 0.005], ['gamma', 0.005]];

export function createRecorder() {
  return { samples: [], next: 0 };
}

/** Keeps the flight's pose each 1/rate of a second of flying time. */
export function record(rec, s) {
  if (s.t + 1e-9 < rec.next || rec.samples.length >= GHOST.rate * GHOST.maxSeconds) return;
  rec.samples.push(FIELDS.map(([key]) => s[key]));
  rec.next = rec.samples.length / GHOST.rate;
}

/** A recording as one short string: each value rounded to its step, then written as the change since the last sample. */
export function encodeGhost(rec) {
  const last = FIELDS.map(() => 0), parts = [];
  for (const sample of rec.samples) {
    sample.forEach((value, i) => {
      const q = Math.round(value / FIELDS[i][1]);
      parts.push((q - last[i]).toString(36));
      last[i] = q;
    });
  }
  return `${GHOST.version}:${GHOST.rate}:${parts.join(',')}`;
}

/** Back into samples; null for anything that is not a recording this version wrote. */
export function decodeGhost(text) {
  if (typeof text !== 'string') return null;
  const [version, rate, body] = text.split(':');
  if (Number(version) !== GHOST.version || !body || Number(rate) !== GHOST.rate) return null;
  const values = body.split(','), n = FIELDS.length;
  if (values.length % n) return null;
  const last = FIELDS.map(() => 0), samples = [];
  for (let k = 0; k < values.length; k += n) {
    const sample = {};
    for (let i = 0; i < n; i++) {
      const step = parseInt(values[k + i], 36);
      if (!Number.isFinite(step)) return null;
      last[i] += step;
      sample[FIELDS[i][0]] = last[i] * FIELDS[i][1];
    }
    samples.push(sample);
  }
  return samples.length ? { rate: GHOST.rate, samples, duration: (samples.length - 1) / GHOST.rate } : null;
}

const turn = (a, b, f) => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * f;
};

/** Where the ghost is `t` seconds into its flight: eased between samples, held at the end. */
export function ghostAt(ghost, t, out = {}) {
  const S = ghost.samples, at = clamp(t * ghost.rate, 0, S.length - 1), i = Math.min(Math.floor(at), S.length - 2), f = S.length > 1 ? at - Math.max(i, 0) : 0;
  const a = S[Math.max(i, 0)], b = S[Math.min(Math.max(i, 0) + 1, S.length - 1)];
  out.x = a.x + (b.x - a.x) * f; out.y = a.y + (b.y - a.y) * f; out.z = a.z + (b.z - a.z) * f;
  out.psi = turn(a.psi, b.psi, f); out.phi = a.phi + (b.phi - a.phi) * f; out.gamma = a.gamma + (b.gamma - a.gamma) * f;
  out.done = t >= ghost.duration;
  return out;
}
