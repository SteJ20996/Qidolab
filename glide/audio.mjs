// The sound of the canyon, made with Web Audio: wind over the wing, the creek, a tree going past,
// the ground. Under the sea the same noise is the water going by, closed in and low. No voices and no music.
// Nothing plays until the first tap or key press.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function noise(ctx, seconds, colour) {
  const length = Math.floor(ctx.sampleRate * seconds), buffer = ctx.createBuffer(1, length, ctx.sampleRate), d = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (colour === 'pink') {
      b0 = 0.99886 * b0 + white * 0.0555179; b1 = 0.99332 * b1 + white * 0.0750759; b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856; b4 = 0.55 * b4 + white * 0.5329522; b5 = -0.7616 * b5 - white * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    } else if (colour === 'brown') {
      last = (last + 0.02 * white) / 1.02;
      d[i] = last * 3.5;
    } else d[i] = white;
  }
  // close the loop without a click
  const fade = Math.min(2048, length >> 2);
  for (let i = 0; i < fade; i++) { const k = i / fade; d[length - fade + i] = d[length - fade + i] * (1 - k) + d[i] * k; }
  return buffer;
}

export function createAudio() {
  let ctx = null, master = null, enabled = true, held = false, n = null, clock = 0, beepIn = 0, strokeIn = 0, bubbleIn = 0;

  function build() {
    const pink = noise(ctx, 5, 'pink'), white = noise(ctx, 3, 'white'), brown = noise(ctx, 6, 'brown');
    const loop = buffer => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.start(); return s; };
    const gain = (value = 0) => { const g = ctx.createGain(); g.gain.value = value; return g; };
    const filter = (type, frequency, q = 0.7) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = frequency; f.Q.value = q; return f; };
    const out = ctx.createDynamicsCompressor();
    out.threshold.value = -14; out.ratio.value = 5; out.attack.value = 0.01; out.release.value = 0.25;
    master = gain(enabled ? 0.9 : 0);
    out.connect(master); master.connect(ctx.destination);
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : gain(1);
    pan.connect(out);

    // the body of the wind: a low roar that opens up with speed
    const bodyFilter = filter('lowpass', 300, 0.4), body = gain();
    loop(pink).connect(bodyFilter); bodyFilter.connect(body); body.connect(out);
    // the rush past the ears
    const rushFilter = filter('bandpass', 900, 0.7), rush = gain();
    loop(white).connect(rushFilter); rushFilter.connect(rush); rush.connect(pan);
    // cloth flutter when the wing is slow, braked or out of control
    const flutterFilter = filter('bandpass', 210, 1.6), flutter = gain(), beat = gain(0);
    const lfo = ctx.createOscillator(), lfoDepth = gain(0.5);
    lfo.type = 'sawtooth'; lfo.frequency.value = 9; lfo.start();
    lfo.connect(lfoDepth); lfoDepth.connect(beat.gain);
    beat.gain.value = 0.5;
    loop(pink).connect(flutterFilter); flutterFilter.connect(beat); beat.connect(flutter); flutter.connect(out);
    // the creek
    const creekLow = filter('lowpass', 520, 0.3), creekHigh = filter('highpass', 1700, 0.5), creek = gain(), creekHiss = gain(0.16);
    loop(brown).connect(creekLow); creekLow.connect(creek);
    loop(white).connect(creekHigh); creekHigh.connect(creekHiss); creekHiss.connect(creek);
    creek.connect(out);
    n = { out, pan, body, bodyFilter, rush, rushFilter, flutter, lfo, creek, white, pink };
  }

  /** Call from a tap, click or key press. Safe to call again. */
  function unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) {
      try { ctx = new AC(); build(); } catch { ctx = null; return; }
    }
    if (ctx.state === 'suspended' && !held) ctx.resume().catch(() => {});
  }

  const to = (param, value, time = 0.12) => param.setTargetAtTime(value, ctx.currentTime, time);

  // A short sine note, with a soft attack so it does not click.
  function tone(frequency, seconds, level, at = 0, type = 'sine') {
    if (!ctx || !n) return;
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = frequency;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g); g.connect(n.out);
    o.start(t); o.stop(t + seconds + 0.03);
  }

  /** state: { speed, bank, brake, gust, upset, creek (0..1), flying, climb (m/s, only where there is rising air) } */
  function update(state, dt) {
    if (!ctx || !n) return;
    clock += dt;
    if (state.sea) { underwater(state, dt); return; }
    const v = state.speed, breeze = 0.55 + 0.45 * Math.sin(clock * 0.37) * Math.sin(clock * 0.23 + 1.3);
    const fast = clamp((v - 4) / 26, 0, 1), gust = state.gust || 0;
    to(n.body.gain, (state.flying ? 0.07 + 0.62 * Math.pow(fast, 1.25) : 0.05 + 0.05 * breeze) * (1 + 0.55 * gust));
    to(n.bodyFilter.frequency, 240 + 1500 * fast + 260 * gust);
    to(n.rush.gain, state.flying ? 0.015 + 0.34 * Math.pow(clamp((v - 8) / 20, 0, 1), 1.4) : 0.012 * breeze);
    to(n.rushFilter.frequency, 650 + 62 * v);
    if (n.pan.pan) to(n.pan.pan, clamp(state.bank * 0.45, -0.5, 0.5), 0.2);
    const slow = state.flying ? clamp((10 - v) / 3, 0, 1) : 0;
    to(n.flutter.gain, state.upset ? 0.6 : 0.1 * state.brake + 0.3 * slow, 0.08);
    to(n.lfo.frequency, state.upset ? 13 : 7 + 0.25 * v, 0.2);
    to(n.creek.gain, 0.5 * (state.creek || 0), 0.4);
    // the vario: beeps while climbing, quicker and higher the stronger the lift
    const climb = state.flying ? state.climb || 0 : 0;
    beepIn -= dt;
    if (climb > 0.3 && beepIn <= 0) {
      tone(560 + 150 * Math.min(climb, 5), 0.075, 0.16);
      beepIn = clamp(0.62 - 0.1 * climb, 0.16, 0.6);
    } else if (climb <= 0.3) beepIn = Math.min(beepIn, 0.05);
  }

  /**
   * Under the sea. state: { sea: true, swimming, speed (through the water, m/s), flow (the current, m/s),
   * sprint, held (0..1: how much the kelp has hold of the swimmer) }
   */
  function underwater(state, dt) {
    const swell = 0.6 + 0.4 * Math.sin(clock * 0.31) * Math.sin(clock * 0.19 + 0.7);
    const past = clamp((state.speed + 0.6 * state.flow) / 6, 0, 1);
    // everything is low and close: the water going by, and the weight of it all round
    to(n.body.gain, 0.16 + 0.10 * swell + 0.30 * past);
    to(n.bodyFilter.frequency, 150 + 260 * past);
    to(n.rush.gain, state.swimming ? 0.02 + 0.10 * past + (state.sprint ? 0.05 : 0) : 0.012);
    to(n.rushFilter.frequency, 300 + 240 * past);
    if (n.pan.pan) to(n.pan.pan, 0, 0.2);
    to(n.flutter.gain, 0.16 * (state.held || 0), 0.1);
    to(n.lfo.frequency, 5, 0.2);
    to(n.creek.gain, 0, 0.3);
    if (!state.swimming) return;
    // each kick, and the air let go on a hard one
    strokeIn -= dt;
    if (strokeIn <= 0) {
      strokeIn = state.sprint ? 0.42 : 0.78;
      burst(n.pink, 'lowpass', state.sprint ? 620 : 460, 140, 0.34, state.sprint ? 0.30 : 0.17, 0.25 * Math.sin(clock * 4));
    }
    bubbleIn -= dt;
    if (bubbleIn <= 0) {
      bubbleIn = state.sprint ? 0.16 + 0.2 * Math.random() : 1.4 + 2.2 * Math.random();
      bubble(state.sprint ? 0.07 : 0.04);
    }
  }

  // One bubble: a short note that climbs as it goes.
  function bubble(level) {
    if (!ctx || !n) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), from = 380 + 520 * Math.random();
    o.type = 'sine';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(from * 1.9, t + 0.07);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    o.connect(g); g.connect(n.out);
    o.start(t); o.stop(t + 0.1);
  }

  /** A jellyfish: a sharp crackle and a low jolt. */
  function sting() {
    if (!ctx || !n) return;
    burst(n.white, 'highpass', 3200, 1400, 0.22, 0.4);
    tone(96, 0.3, 0.3, 0, 'sawtooth');
    for (let i = 0; i < 5; i++) setTimeout(() => bubble(0.09), 40 + i * 45);
  }

  /** The last seconds of the swim, one tick each. */
  function tick(last) { tone(last ? 990 : 740, 0.06, 0.14); }

  /** 'good': two rising notes; 'miss': a low buzz. */
  function chime(kind) {
    if (kind === 'good') { tone(880, 0.16, 0.22); tone(1320, 0.28, 0.2, 0.09); }
    else tone(150, 0.28, 0.2, 0, 'triangle');
  }

  function burst(buffer, type, from, toHz, seconds, level, pan = 0, q = 0.9) {
    if (!ctx || !n) return;
    const t = ctx.currentTime, source = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    source.buffer = buffer;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(toHz, 20), t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + Math.min(0.06, seconds * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    source.connect(f); f.connect(g);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(n.out); } else g.connect(n.out);
    source.start(t, Math.random() * 1.5); source.stop(t + seconds + 0.05);
  }

  /** A tree going past on one side; `closeness` runs from 0 to 1. */
  function whoosh(side, closeness) {
    burst(n?.white, 'bandpass', 1500, 320, 0.42 + 0.2 * closeness, 0.22 + 0.5 * closeness, clamp(side * 0.8, -1, 1), 1.1);
  }

  function thump(strength) {
    if (!ctx || !n) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.22);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(clamp(0.35 + 0.6 * strength, 0, 1), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g); g.connect(n.out);
    o.start(t); o.stop(t + 0.45);
  }

  /** Feet on the grass: a thump and a slide. */
  function touchdown(strength) {
    thump(0.25 + 0.5 * strength);
    burst(n?.pink, 'lowpass', 1800, 500, 0.7, 0.3 + 0.3 * strength);
  }

  /** `kind`: 'tree' adds breaking branches; anything else is ground or rock. */
  function crash(kind) {
    thump(1);
    burst(n?.pink, 'lowpass', 2600, 300, 0.9, 0.8);
    if (kind === 'tree' && ctx) {
      for (let i = 0; i < 5; i++) setTimeout(() => burst(n?.white, 'highpass', 1800 + Math.random() * 1500, 900, 0.07, 0.35, Math.random() - 0.5), 30 + i * 55 + Math.random() * 40);
    }
  }

  function setEnabled(on) {
    enabled = on;
    if (ctx && master) to(master.gain, on ? 0.9 : 0, 0.05);
  }

  /** Stops the sound while the game is paused or the page is hidden. */
  function hold(on) {
    held = on;
    if (!ctx) return;
    if (on) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
  }

  return { unlock, update, whoosh, touchdown, crash, chime, sting, tick, thump, setEnabled, hold, get started() { return !!ctx; }, get state() { return ctx ? ctx.state : 'none'; } };
}
