// GLSL for the sea. As in the canyon, light is worked out in linear units and tone-mapped in each fragment
// shader. Under water the colour of a thing is what the water lets down to it, and what the water lets back.

import { ROCK_KEEP } from './sea.mjs';

const f = n => n.toFixed(3);
const HEAD = `#version 300 es
precision highp float;
`;

const COMMON = `
uniform vec3 uEye;
uniform vec3 uSunIn;       // towards the sun as seen from under the water
uniform vec3 uShaftX;      // two directions square to it, to count the light shafts round it
uniform vec3 uShaftZ;
uniform float uTime;
uniform float uExposure;
uniform sampler2D uNoise;

const vec3 KD = vec3(0.095, 0.040, 0.046);        // what a metre of depth takes from the daylight: red first
const vec3 BEAM = vec3(0.120, 0.050, 0.044);      // what a metre of water takes from a view
const vec3 SUNLIGHT = vec3(3.2, 3.0, 2.7);
const vec3 SKYLIGHT = vec3(0.50, 0.95, 1.00);
const vec3 WATER = vec3(0.020, 0.170, 0.250);     // the water's own colour, lit from above

float sat(float x) { return clamp(x, 0.0, 1.0); }

// Shafts of light standing in the water, counted round the direction of the sun.
float shafts(vec3 d) {
  float along = dot(d, uSunIn);
  vec3 side = d - uSunIn * along;
  float off = length(side);
  float a = atan(dot(side, uShaftX), dot(side, uShaftZ)) * 0.15915;
  float n = texture(uNoise, vec2(a * 3.0, uTime * 0.011 + off * 0.12)).r;
  float m = texture(uNoise, vec2(a * 7.0 + 0.3, uTime * 0.017 - off * 0.2)).g;
  return smoothstep(0.50, 0.74, 0.62 * n + 0.38 * m) * pow(sat(along), 2.2) * smoothstep(0.02, 0.5, off);
}

// The colour of open water in a direction: brighter towards the surface, darker into the deep.
vec3 waterColor(vec3 d) {
  float depth = max(-uEye.y - 14.0 * d.y, 0.0);
  vec3 c = WATER * exp(-KD * depth) * 1.7;
  return c * (1.0 + 0.85 * shafts(d));
}

// The daylight left at a point under the water.
vec3 daylight(vec3 p) { return exp(-KD * max(-p.y, 0.0)); }

// The net of bright lines the waves throw on whatever lies below, sliding down the sunbeams.
float caustics(vec3 p) {
  vec2 q = p.xz - uSunIn.xz / uSunIn.y * p.y;
  float t = uTime * 0.045;
  // where two fields of noise are level with each other there is a line; two such sets of lines cross into a net
  float a = texture(uNoise, q * 0.17 + vec2(t, 0.6 * t)).r;
  float b = texture(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * q * 0.23 - vec2(0.7 * t, t) + a * 0.12).g;
  float c = texture(uNoise, mat2(0.6, -0.8, 0.8, 0.6) * q * 0.11 + vec2(-0.4 * t, 0.5 * t) + b * 0.10).a;
  float l1 = sat(1.0 - abs(a - b) * 11.0), l2 = sat(1.0 - abs(b - c) * 9.0);
  float net = l1 * l1 * l1 + 0.7 * l2 * l2 * l2 + 1.5 * l1 * l2;
  return net * exp(-0.035 * max(-p.y, 0.0));
}

// Reef rock and what grows on it. n: broad noise, g: fine noise, up: how far the face looks up, lean: this rock's own leaning.
vec3 reefRock(vec4 n, vec4 g, float up, float lean) {
  vec3 c = mix(vec3(0.10, 0.10, 0.095), vec3(0.31, 0.28, 0.24), n.r) * (0.70 + 0.60 * g.r);
  // pink crust in patches, olive turf on what faces up, a sponge here and there
  c = mix(c, vec3(0.42, 0.22, 0.28), smoothstep(0.56, 0.70, n.a + 0.30 * (g.a - 0.5) + 0.2 * (lean - 0.5)) * 0.5);
  c = mix(c, vec3(0.15, 0.20, 0.09), smoothstep(0.46, 0.72, n.g + 0.2 * (g.g - 0.5)) * smoothstep(0.1, 0.8, up) * 0.6);
  c = mix(c, vec3(0.50, 0.34, 0.12), smoothstep(0.80, 0.86, g.g + 0.3 * (n.b - 0.5)) * 0.5);
  return c;
}

// A colour after the water between it and the eye.
vec3 throughWater(vec3 c, vec3 p) {
  vec3 v = p - uEye;
  float dist = length(v);
  vec3 T = exp(-BEAM * dist);
  return c * T + waterColor(v / max(dist, 0.001)) * (1.0 - T);
}

vec3 tonemap(vec3 c) {
  c *= uExposure;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;

// ---------------------------------------------------------------------------------------------
// The seabed and the reef

export const BED_VS = HEAD + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aNormal;    // the normal, and how much kelp stands over this point
layout(location=2) in vec4 aFlow;      // the water just over this point (x, z, as a quarter of its m/s), and how close rock stands by it
uniform mat4 uViewProj;
out vec3 vPos;
out vec3 vNormal;
out float vShade;
out vec3 vFlow;
void main() {
  vPos = aPos; vNormal = aNormal.xyz; vShade = aNormal.w; vFlow = vec3(aFlow.xy * 4.0, aFlow.z);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

export const BED_FS = HEAD + COMMON + `
in vec3 vPos;
in vec3 vNormal;
in float vShade;
in vec3 vFlow;
uniform vec4 uGoal;        // x, z, radius, glow
out vec4 outColor;
void main() {
  vec3 N0 = normalize(vNormal);
  vec2 at = vPos.xz, p = at;
  float dist = distance(vPos, uEye);
  float near = 1.0 - smoothstep(4.0, 15.0, dist), fine = 1.0 - smoothstep(14.0, 40.0, dist);
  float spread = length(fwidth(vPos));
  // each finer sample is nudged by the coarser one and laid at its own angle, so no patch of the texture comes round in a row
  vec4 nA = texture(uNoise, p * 0.021);
  vec4 nB = texture(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * p * 0.097 + nA.rg * 0.14);
  vec4 nC = texture(uNoise, mat2(0.6, -0.8, 0.8, 0.6) * p * 0.37 + nB.gb * 0.18);
  vec4 nD = texture(uNoise, mat2(0.71, 0.70, -0.70, 0.71) * p * 1.9 + nC.rg * 0.15);
  float slope = 1.0 - N0.y;
  float rock = smoothstep(0.09, 0.24, slope + (nB.r - 0.5) * 0.14);
  // a pattern laid on from above runs down a wall in streaks: the reef's walls take theirs from the side
  float steep = smoothstep(0.25, 0.5, slope);
  vec2 pw = vec2(at.x + at.y, vPos.y * 1.4);
  vec4 sB = mix(nB, texture(uNoise, pw * 0.097 + 0.31), steep);
  vec4 sC = mix(nC, texture(uNoise, mat2(0.8, -0.6, 0.6, 0.8) * pw * 0.37 + sB.gb * 0.12), steep);
  vec4 sD = mix(nD, texture(uNoise, mat2(0.6, 0.8, -0.8, 0.6) * pw * 1.9 + sC.rg * 0.15), steep);

  // sand: ripple marks across the stream, coarser and darker in patches; close to, its grain and the shell in it
  float wave = dot(p, vec2(0.22, 0.975)) * 10.5 + (nA.g - 0.5) * 16.0 + (nB.r - 0.5) * 7.0;
  float crest = 0.5 + 0.5 * sin(wave);
  vec3 sand = mix(vec3(0.34, 0.30, 0.22), vec3(0.60, 0.54, 0.40), nA.r) * (0.84 + 0.30 * nC.a);
  sand *= 1.0 - 0.22 * fine * (1.0 - crest * crest);
  sand = mix(sand, vec3(0.21, 0.20, 0.17), smoothstep(0.52, 0.76, nB.b) * 0.55);
  sand *= 1.0 + 0.55 * (nD.a - 0.5) * near;
  float bit = smoothstep(0.74, 0.90, nD.r + 0.5 * (nC.r - 0.5)) * near;
  sand = mix(sand, mix(vec3(0.26, 0.24, 0.20), vec3(0.80, 0.76, 0.66), smoothstep(0.35, 0.60, nD.g)), bit * 0.45);

  // where the water runs hard over the seabed it carries sand along in streamers. They are drawn twice over,
  // half a turn apart, each fading out before it is set back, so that the drift never winds the pattern up
  float run = length(vFlow.xy), drive = smoothstep(0.55, 1.7, run) * (1.0 - rock) * fine;
  vec2 fd = vFlow.xy / max(run, 0.01);
  vec2 lie = vec2(dot(p, vec2(-fd.y, fd.x)) * 0.40 + (nB.r - 0.5) * 0.9, dot(p, fd) * 0.10);
  float turn = fract(uTime * 0.16), carry = run * 0.60;
  float w1 = texture(uNoise, lie - vec2(0.0, turn * carry)).b;
  float w2 = texture(uNoise, lie + 0.37 - vec2(0.0, fract(turn + 0.5) * carry)).b;
  float streamer = smoothstep(0.52, 0.90, mix(w1, w2, abs(1.0 - 2.0 * turn))) * smoothstep(0.35, 0.60, nC.a) * drive;
  sand = mix(sand, vec3(0.76, 0.72, 0.60), streamer * 0.7);

  // the reef is rock in beds: each its own tone, a lit lip along its top and a dark seam under the next
  float beds = vPos.y * 0.62 + (nA.g - 0.5) * 1.6 + (sB.r - 0.5) * 0.5;
  float layer = fract(beds), tone = fract(sin(floor(beds) * 12.9898) * 43758.5453);
  float seam = smoothstep(0.16, 0.0, layer) * steep * smoothstep(0.30, 0.62, sB.b), lip = smoothstep(0.70, 0.96, layer) * steep;
  vec3 stone = reefRock(sB, sC, N0.y, tone) * (1.0 + 0.40 * (tone - 0.5) * steep) * (1.0 - 0.4 * seam);
  stone *= 1.0 + 0.55 * (sD.a - 0.5) * near;
  vec3 albedo = mix(sand, stone, rock);
  albedo *= (1.0 - 0.3 * vShade) * (1.0 - 0.35 * vFlow.z);

  // within arm's reach, the pits and grit of the reef and the grains of the sand: a swimmer held against a wall
  // sees stone. Only what is that near pays for it, and it names its own level of the texture, as it must in a branch
  vec3 grit = vec3(0.0);
  if (dist < 3.0) {
    float close = 1.0 - smoothstep(0.8, 3.0, dist), level = log2(max(spread * 0.7 * 7.3 * 256.0, 1.0));
    vec4 sE = mix(textureLod(uNoise, mat2(0.6, -0.8, 0.8, 0.6) * p * 7.3 + nD.rg * 0.2, level),
                  textureLod(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * pw * 7.3 + sD.rg * 0.2, level), steep);
    float pit = smoothstep(0.40, 0.26, sE.b) * rock;
    albedo *= (1.0 + mix(0.35, 0.65, rock) * (sE.r - 0.5) * close) * (1.0 - 0.4 * pit * close);
    grit = (sE.rgb - 0.5) * mix(0.25, 0.6, rock) * close;
  }

  vec3 N = normalize(N0 + vec3(0.22, 0.0, 0.975) * cos(wave) * 0.30 * fine * (1.0 - rock)
                        + vec3(sC.r - 0.5, 0.0, sC.g - 0.5) * 0.9 * rock * fine
                        + (sD.rgb - 0.5) * 0.5 * near * rock + grit
                        + vec3(0.0, lip * 0.7 - seam * 0.4, 0.0));
  vec3 day = daylight(vPos);
  float lit = max(dot(N, uSunIn), 0.0) * (1.0 - 0.7 * vShade) * (1.0 - 0.6 * vFlow.z);
  // the net of light lies on what faces up; down a wall it would only be streaks
  float net = caustics(vPos) * smoothstep(0.45, 0.85, N0.y);
  float hollow = mix(1.0, 0.55 + 0.9 * sC.r, rock) * (1.0 - 0.4 * vFlow.z);      // pits in the reef, and the foot of a rock, hold less light
  vec3 c = albedo * day * (SUNLIGHT * lit * (0.42 + 1.25 * net) + SKYLIGHT * max(0.40 + 0.60 * N.y, 0.1) * hollow);

  // the ring to reach, painted in light on the seabed
  float dg = distance(at, uGoal.xy);
  float ring = smoothstep(0.5, 0.18, abs(dg - uGoal.z)) + 0.6 * smoothstep(0.3, 0.1, abs(dg - 0.45 * uGoal.z));
  float pool = (1.0 - smoothstep(0.0, uGoal.z, dg)) * 0.22;
  c += vec3(2.6, 1.9, 0.55) * (ring * (0.55 + 0.45 * uGoal.w) + pool);

  outColor = vec4(tonemap(throughWater(c, vPos)), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Open water and the surface from below

export const WATER_VS = HEAD + `
layout(location=0) in vec2 aPos;
out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 1.0, 1.0); }
`;

export const WATER_FS = HEAD + COMMON + `
in vec2 vNdc;
uniform vec3 uCamR;
uniform vec3 uCamU;
uniform vec3 uCamF;
out vec4 outColor;
void main() {
  vec3 d = normalize(uCamF + uCamR * vNdc.x + uCamU * vNdc.y);
  vec3 c = waterColor(d);
  if (d.y > 0.015) {
    // the underside of the waves: a bright window straight up, a mirror of the deep everywhere else
    float t = -uEye.y / d.y;
    vec2 ps = uEye.xz + d.xz * t;
    vec2 w1 = texture(uNoise, ps * 0.031 + vec2(uTime * 0.021, uTime * 0.013)).rg - 0.5;
    vec2 w2 = texture(uNoise, ps * 0.093 - vec2(uTime * 0.034, uTime * 0.027)).ga - 0.5;
    vec2 tilt = w1 * 0.55 + w2 * 0.28;
    float up = d.y + dot(tilt, vec2(0.6, 0.5));
    float window = smoothstep(0.56, 0.80, up);
    vec3 sky = vec3(0.46, 0.80, 0.92) * (0.80 + 0.9 * (w1.x + w2.y));
    vec3 toSun = normalize(d + vec3(tilt.x, 0.0, tilt.y) * 0.6);
    sky += SUNLIGHT * 0.7 * pow(max(dot(toSun, uSunIn), 0.0), 48.0);
    vec3 mirror = WATER * (0.9 + 1.6 * (w1.y + w2.x + 0.3));
    vec3 surface = mix(mirror, sky, window);
    vec3 T = exp(-BEAM * t * 0.55);
    c = surface * T + c * (1.0 - T);
  }
  outColor = vec4(tonemap(c), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Rock on the seabed

export const ROCK_VS = HEAD + `
layout(location=0) in vec3 aDir;       // a point on the unit sphere
layout(location=4) in vec4 iA;         // x, base y, z, yaw
layout(location=5) in vec4 iB;         // radius, height, tint, -
uniform mat4 uViewProj;
uniform sampler2D uNoise;
out vec3 vPos;
out vec3 vShape;
out vec3 vRound;
out float vTint;
void main() {
  float seed = fract(iA.w * 7.31);
  vec3 d = aDir;
  float tall = iB.y / max(iB.x, 0.01), stack = smoothstep(1.5, 4.0, tall);
  float lump = 0.12 * sin(dot(d, vec3(3.1, 1.7 * tall, 2.3)) * 1.6 + seed * 6.283)
             + 0.07 * sin(dot(d, vec3(-1.9, 2.8 * tall, 1.1)) * 2.7 + seed * 19.0)
             + 0.04 * sin(dot(d, vec3(2.2, -2.5 * tall, 3.3)) * 4.1 + seed * 37.0)
             + 0.025 * sin(dot(d, vec3(-4.3, 3.6 * tall, -2.9)) * 6.3 + seed * 53.0);
  // the rock's own grain, read from the noise round it and up it: buttresses down its sides and beds across
  // them, and nothing at its two ends, where such a map pinches
  float waist = length(d.xz), round = atan(d.z, d.x) * 0.15915, high = d.y * 0.5 + 0.5;
  vec4 n1 = textureLod(uNoise, vec2(round * 2.0 + seed, high * (0.10 + 0.05 * tall) + seed * 3.7), 1.5);
  vec4 n2 = textureLod(uNoise, vec2(round * 3.0 + seed * 2.3, high * (0.30 + 0.16 * tall) + seed * 1.9), 1.5);
  float crag = ((n1.b - 0.45) * 0.30 + (n2.r - 0.5) * 0.18) * waist * mix(1.0, 0.6 + 0.4 * smoothstep(0.0, 0.35, high), stack);
  float bed = fract(high * (1.2 + 1.5 * tall) + seed * 7.0 + (n1.r - 0.5) * 1.2);
  float ledge = (smoothstep(0.30, 0.42, bed) - smoothstep(0.88, 1.0, bed) - 0.5) * (0.05 + 0.07 * stack) * waist;
  vec3 q = d * (1.0 + lump);
  // a stack is a column, not an egg: it keeps its girth most of the way up, narrows, and stands a little crooked
  q.xz *= mix(1.0, min(1.0 / max(waist, 0.4), 1.9), 0.8 * stack) * (1.0 + crag + ledge);
  float up = q.y * 0.5 + 0.5;
  float girth = mix(1.0 - 0.06 * stack, 0.58, smoothstep(0.15, 1.0, up) * stack) * (1.0 + 0.10 * stack * sin(up * 9.0 + seed * 30.0)) * (1.0 + 0.12 * stack * pow(1.0 - up, 3.0));
  q.xz *= girth * vec2(1.0 + 0.09 * sin(seed * 40.0), 1.0 - 0.08 * sin(seed * 23.0));
  q.xz += stack * 0.18 * vec2(sin(up * 2.2 + seed * 11.0), cos(up * 1.7 + seed * 5.0)) * up;
  // none of it stands outside the shape a swimmer is kept out of (rockReach in the engine), less a skin for the eye:
  // a dome above its widest part, a column below
  float mid = 0.5 - ${f(ROCK_KEEP.middle)} * stack;
  vec3 from = vec3(q.x * iB.x, (up - mid) * iB.y, q.z * iB.x);
  bool low = from.y < 0.0;
  vec2 e = vec2(length(from.xz) / (iB.x * ${f(ROCK_KEEP.wide)} + ${f(ROCK_KEEP.off - ROCK_KEEP.skin)}),
                abs(from.y) / ((low ? mid : 1.0 - mid) * iB.y + ${f(ROCK_KEEP.over - ROCK_KEEP.skin)}));
  float power = low ? ${f(ROCK_KEEP.column)} : 2.0 + ${f(ROCK_KEEP.dome)} * stack;
  from /= max(pow(pow(e.x, power) + pow(e.y, power), 1.0 / power), 1.0);
  up = from.y / iB.y + mid;
  float c = cos(iA.w), s = sin(iA.w);
  // its foot goes down into the sand
  vec3 local = vec3(from.x, up * iB.y - (1.0 - up) * (1.0 - up) * (0.6 * iB.x + 0.8 * stack), from.z);
  vec3 pos = iA.xyz + vec3(local.x * c - local.z * s, local.y, local.x * s + local.z * c);
  vec3 nl = normalize(vec3(d.x / iB.x, d.y / (0.5 * iB.y) * (1.0 - 0.7 * stack), d.z / iB.x));
  vRound = vec3(nl.x * c - nl.z * s, nl.y, nl.x * s + nl.z * c);
  vPos = pos; vShape = vec3(q.x, up, q.z); vTint = iB.z;
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const ROCK_FS = HEAD + COMMON + `
in vec3 vPos;
in vec3 vShape;
in vec3 vRound;
in float vTint;
out vec4 outColor;
void main() {
  // the faces as they were cut, eased towards the round of the whole rock
  vec3 flatN = normalize(cross(dFdx(vPos), dFdy(vPos)));
  if (dot(flatN, uEye - vPos) < 0.0) flatN = -flatN;
  float spread = length(fwidth(vPos));
  vec3 N = normalize(mix(flatN, normalize(vRound), 0.4));
  vec3 w = N * N; w /= w.x + w.y + w.z;
  vec4 n = w.x * texture(uNoise, vPos.zy * 0.19) + w.y * texture(uNoise, vPos.xz * 0.19) + w.z * texture(uNoise, vPos.xy * 0.19);
  vec4 g = w.x * texture(uNoise, vPos.zy * 0.83) + w.y * texture(uNoise, vPos.xz * 0.83) + w.z * texture(uNoise, vPos.xy * 0.83);
  // within arm's reach the rock shows its pits and grit, so that a swimmer pressed against it sees stone and not a smear
  // Only rock that near pays for it, and in a branch each sample names its own level of the texture
  float dist = distance(vPos, uEye), worn = 1.0;
  vec3 grit = vec3(0.0);
  if (dist < 9.0) {
    float near = 1.0 - smoothstep(2.5, 9.0, dist), level = log2(max(spread * 0.7 * 2.9 * 256.0, 1.0));
    vec4 f = w.x * textureLod(uNoise, vPos.zy * 2.9, level) + w.y * textureLod(uNoise, vPos.xz * 2.9, level) + w.z * textureLod(uNoise, vPos.xy * 2.9, level);
    worn = (1.0 + 0.7 * (f.a - 0.5) * near) * (1.0 - 0.45 * smoothstep(0.42, 0.28, f.b) * near);
    grit = (f.rgb - 0.5) * 0.6 * near;
    if (dist < 2.4) {
      float close = 1.0 - smoothstep(0.7, 2.4, dist), finer = level + 1.74;
      vec4 k = w.x * textureLod(uNoise, vPos.zy * 9.7, finer) + w.y * textureLod(uNoise, vPos.xz * 9.7, finer) + w.z * textureLod(uNoise, vPos.xy * 9.7, finer);
      worn *= 1.0 + 0.6 * (k.r - 0.5) * close;
      grit += (k.rgb - 0.5) * 0.5 * close;
    }
  }
  vec3 albedo = reefRock(n, g, N.y, vTint) * mix(0.55, 1.0, smoothstep(0.0, 0.3, vShape.y)) * worn;
  N = normalize(N + (g.rgb - 0.5) * 0.8 + (n.rgb - 0.5) * 0.4 + grit);
  float net = caustics(vPos) * smoothstep(0.2, 0.7, N.y);
  vec3 c = albedo * daylight(vPos) * (SUNLIGHT * max(dot(N, uSunIn), 0.0) * (0.42 + 1.25 * net) + SKYLIGHT * max(0.40 + 0.60 * N.y, 0.1) * (0.55 + 0.9 * g.r));
  outColor = vec4(tonemap(throughWater(c, vPos)), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Kelp: a stipe that leans with the water it stands in, and the blades that trail from it

export const KELP_VS = HEAD + `
layout(location=0) in vec4 aF;         // where on the stipe (0 at the holdfast, 1 at the tip), along the blade (0..1), side, part (0 the stipe, n the nth blade)
layout(location=4) in vec4 iA;         // x, y (the seabed), z, height
layout(location=5) in vec4 iB;         // seed, the current it stands in (x, z), -
uniform mat4 uViewProj;
uniform vec3 uEye;
uniform float uTime;
uniform vec4 uSurge;       // the swell along the channel now (m/s), and where it runs (from z, to z)
out vec3 vPos;
out vec3 vUV;              // across (-1..1), along the blade, part
out vec3 vSeed;            // how far up the frond, this blade's own number (0..1), -
out vec3 vFlat;
void main() {
  float at = aF.x, u = aF.y, side = aF.z, part = aF.w, seed = iB.x, H = iA.w;
  vec2 flow = iB.yz;
  flow.y += uSurge.x * smoothstep(uSurge.y - 12.0, uSurge.y + 12.0, iA.z) * (1.0 - smoothstep(uSurge.z - 12.0, uSurge.z + 12.0, iA.z)) * 0.7;
  float speed = length(flow);
  vec2 lee = speed > 0.001 ? flow / speed : vec2(0.0, -1.0);
  float yaw = seed * 6.283;
  vec2 across = vec2(cos(yaw), sin(yaw));
  // the stipe is an arc: the faster the water, the further over it lies
  float bend = (1.0 - exp(-speed * 0.5)) * 1.32 + 0.02, arc = H / bend, beat = uTime * 0.8 + seed * 17.0;
  vec2 sway = (across * sin(beat + at * 2.6) + vec2(-across.y, across.x) * cos(beat * 0.77 + at * 3.3)) * at * (0.04 * H + 0.12);
  float lay = arc * (1.0 - cos(bend * at));
  vec3 root = iA.xyz + vec3(lee.x * lay + sway.x, arc * sin(bend * at), lee.y * lay + sway.y);
  vec3 pos, facing;
  if (part < 0.5) {
    vec3 along = vec3(lee.x * sin(bend * at), cos(bend * at), lee.y * sin(bend * at));
    vec3 toEye = normalize(uEye - root);
    pos = root + normalize(cross(along, toEye)) * side * (0.024 - 0.010 * at);
    facing = toEye;
  } else {
    float n = part - 1.0, pick = fract(sin(n * 91.7 + seed * 311.0) * 43758.5), lean = 1.0 - exp(-speed * 1.3);
    float round = yaw + n * 2.39996;
    vec3 outward = vec3(cos(round), 0.0, sin(round));
    // in still water a blade floats up and out on its bladder; in a current it trails down the stream
    vec3 dir = normalize(mix(outward * 0.85 + vec3(0.0, 0.55, 0.0), vec3(lee.x, 0.10, lee.y) + outward * 0.25, lean));
    float len = (0.55 + 0.45 * pick) * (0.72 + 0.065 * H) * (1.0 - 0.45 * smoothstep(0.75, 1.0, at));
    vec3 level = normalize(cross(dir, vec3(0.0, 1.0, 0.0)));
    float twist = (pick - 0.5) * 2.4 + u * 0.8;
    vec3 wide = level * cos(twist) + cross(dir, level) * sin(twist);
    vec3 face = cross(dir, wide);
    float flutter = beat * (1.6 + 2.5 * lean) + n * 1.7;
    vec3 wave = face * sin(flutter - u * 5.0) * (0.10 - 0.05 * lean) * u * len - vec3(0.0, 0.22 * (1.0 - lean) * u * u * len, 0.0);
    // lance-shaped: soon at its full width, then a long taper
    pos = root + dir * (u * len) + wave + wide * side * sin(3.1416 * pow(u, 0.6)) * len * 0.13;
    facing = face + wide * side * 0.35;
    vSeed = vec3(at, pick, 0.0);
  }
  if (part < 0.5) vSeed = vec3(at, 0.5, 0.0);
  float grow = 1.0 - smoothstep(60.0, 75.0, distance(iA.xyz, uEye));
  pos = mix(iA.xyz, pos, grow);
  vPos = pos; vUV = vec3(clamp(side, -1.0, 1.0), u, part); vFlat = facing;
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const KELP_FS = HEAD + COMMON + `
in vec3 vPos;
in vec3 vUV;
in vec3 vSeed;
in vec3 vFlat;
out vec4 outColor;
void main() {
  float u = vUV.y, up = vSeed.x, pick = vSeed.y;
  vec3 albedo;
  if (vUV.z < 0.5) albedo = vec3(0.20, 0.14, 0.05);
  else {
    // olive-brown where it leaves the stipe, gold towards its tip; crinkled along its length; and the bladder it hangs from
    albedo = mix(vec3(0.15, 0.12, 0.03), vec3(0.44, 0.32, 0.06), sat(0.12 + 0.6 * u + 0.5 * (pick - 0.5) + 0.25 * up));
    float crinkle = texture(uNoise, vec2(vUV.x * 0.11 + pick * 7.0, u * 0.045 + pick * 3.0)).r;
    albedo *= 0.72 + 0.56 * crinkle;
    albedo = mix(albedo, vec3(0.26, 0.19, 0.06), smoothstep(0.10, 0.04, u));
  }
  vec3 N = normalize(vFlat), V = normalize(uEye - vPos);
  if (dot(N, V) < 0.0) N = -N;
  // thin and wet: the sun comes through a blade from behind, warmer than it comes off the front
  float front = max(dot(N, uSunIn), 0.0), back = max(dot(-N, uSunIn), 0.0), through = pow(max(dot(-V, uSunIn), 0.0), 3.0);
  vec2 q = vPos.xz - uSunIn.xz / uSunIn.y * vPos.y;
  float dapple = 0.7 + 0.8 * smoothstep(0.42, 0.68, texture(uNoise, q * 0.19 + vec2(uTime * 0.045, uTime * 0.027)).r);
  // down in the stand less of the day gets in
  float canopy = mix(0.45, 1.0, up);
  vec3 sun = SUNLIGHT * dapple * ((0.10 + 0.50 * front) + (0.30 * back + 0.5 * through) * vec3(1.25, 1.0, 0.5));
  vec3 c = albedo * daylight(vPos) * canopy * (sun + SKYLIGHT * 0.62);
  outColor = vec4(tonemap(throughWater(c, vPos)), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Seagrass: tufts of narrow blades

export const GRASS_VS = HEAD + `
layout(location=0) in vec3 aRib;       // along the blade (0 at the root, 1 at the tip), side (-1, 1), which blade of the tuft
layout(location=4) in vec4 iA;         // x, y (the seabed), z, height
layout(location=5) in vec4 iB;         // seed, the current it stands in (x, z), -
uniform mat4 uViewProj;
uniform vec3 uEye;
uniform float uTime;
uniform vec4 uSurge;
out vec3 vPos;
out vec2 vSeed;            // seed, along
out vec3 vFlat;
void main() {
  float t = aRib.x, seed = iB.x, H = iA.w, blade = aRib.z;
  vec2 flow = iB.yz;
  flow.y += uSurge.x * smoothstep(uSurge.y - 12.0, uSurge.y + 12.0, iA.z) * (1.0 - smoothstep(uSurge.z - 12.0, uSurge.z + 12.0, iA.z)) * 0.7;
  float speed = length(flow);
  vec2 lee = flow / max(speed, 0.001);
  float yaw = seed * 6.283 + blade * 1.257;
  vec2 across = vec2(cos(yaw), sin(yaw));
  // five blades, each leaning out from the middle of the tuft
  vec2 out2 = vec2(-across.y, across.x) * (0.3 + 0.3 * fract(seed * 9.1 + blade * 0.37));
  vec3 base = iA.xyz + vec3(out2.x, 0.0, out2.y) * 0.12;
  float bend = (1.0 - exp(-speed * 0.75)) * 1.32 + 0.02, arc = H / bend;
  float lay = arc * (1.0 - cos(bend * t)), rise = arc * sin(bend * t);
  float beat = uTime * 1.7 + seed * 17.0;
  vec2 sway = (across * sin(beat + t * 2.6) + vec2(-across.y, across.x) * cos(beat * 0.77 + t * 3.3)) * t * 0.10;
  vec3 pos = base + vec3(lee.x * lay, rise, lee.y * lay) + vec3(sway.x, 0.0, sway.y) + vec3(out2.x, 0.0, out2.y) * t * H * 0.8
           + vec3(across.x, 0.0, across.y) * aRib.y * 0.028 * (1.0 - 0.8 * t);
  float grow = 1.0 - smoothstep(60.0, 75.0, distance(iA.xyz, uEye));
  pos = mix(base, pos, grow);
  vPos = pos; vSeed = vec2(seed, t);
  vFlat = vec3(-across.y, 0.35, across.x);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const GRASS_FS = HEAD + COMMON + `
in vec3 vPos;
in vec2 vSeed;
in vec3 vFlat;
out vec4 outColor;
void main() {
  vec3 albedo = mix(vec3(0.05, 0.16, 0.05), vec3(0.20, 0.42, 0.12), vSeed.y) * (0.8 + 0.4 * fract(vSeed.x * 5.3));
  vec3 N = normalize(vFlat), V = normalize(uEye - vPos);
  if (dot(N, V) < 0.0) N = -N;
  float front = max(dot(N, uSunIn), 0.0), through = pow(max(dot(-V, uSunIn), 0.0), 3.0);
  vec3 c = albedo * daylight(vPos) * (SUNLIGHT * (0.30 + 0.5 * front + 0.9 * through) + SKYLIGHT * 0.7);
  outColor = vec4(tonemap(throughWater(c, vPos)), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Fish: small and silver, in schools where the water is slack

export const FISH_VS = HEAD + `
layout(location=0) in vec4 aB;         // along the body (nose 0.5, tail -0.5), up, out to the side, how much of the tail's beat it takes
layout(location=4) in vec4 iA;         // the middle of its school, the fish's length
layout(location=5) in vec4 iB;         // its own number (0..1), the school's radius, the current there (x, z)
uniform mat4 uViewProj;
uniform vec3 uEye;
uniform float uTime;
uniform vec4 uSurge;       // the swell along the channel now (m/s), and where it runs (from z, to z)
out vec3 vPos;
out vec2 vBody;            // up the body (-1 belly, 1 back), fright
void main() {
  float id = iB.x, R = iB.y, size = iA.w, ph = id * 91.0;
  vec2 flow = iB.zw;
  flow.y += uSurge.x * smoothstep(uSurge.y - 12.0, uSurge.y + 12.0, iA.z) * (1.0 - smoothstep(uSurge.z - 12.0, uSurge.z + 12.0, iA.z)) * 0.5;
  float speed = length(flow), still = 1.0 - smoothstep(0.06, 0.22, speed);
  // each has its own place in the school. In a current they hold it, nose to the stream; in slack water the school turns about its middle
  float a = id * 43.98 + still * uTime * 0.28;
  float out2 = 0.62 * R * sqrt(fract(id * 13.71));
  vec3 home = iA.xyz + vec3(cos(a) * out2, (fract(id * 29.31) - 0.5) * 0.5 * min(R, 1.6), sin(a) * out2);
  // nose to the stream, give or take: the school swings a little from side to side, and no two fish agree exactly
  float off = 0.6 * sin(uTime * 0.23 + R * 40.0) + (fract(id * 7.13) - 0.5) * 0.7;
  vec3 upstream = speed > 0.001 ? vec3(-flow.x, 0.0, -flow.y) / speed : vec3(0.0, 0.0, 1.0);
  upstream = vec3(upstream.x * cos(off) - upstream.z * sin(off), 0.0, upstream.x * sin(off) + upstream.z * cos(off));
  vec3 head = normalize(mix(upstream, vec3(-sin(a), 0.0, cos(a)), still) + vec3(0.0, 0.0, 0.0001));
  vec3 side = vec3(head.z, 0.0, -head.x);
  home += head * sin(uTime * 0.7 + ph) * 0.22 + side * sin(uTime * 0.93 + ph * 1.7) * 0.14 + vec3(0.0, sin(uTime * 0.55 + ph * 2.3) * 0.07, 0.0);
  // a swimmer coming: away from them, and back when they have gone by
  vec3 away = home - uEye;
  float fright = 1.0 - smoothstep(0.9, 2.8, length(away));
  away = normalize(vec3(away.x, max(away.y * 0.4, -0.05), away.z) + vec3(0.0, 0.0, 0.0001));
  home += away * fright * 1.7;
  head = normalize(mix(head, away, fright * 0.7));
  side = normalize(vec3(head.z, 0.0, -head.x) + vec3(0.0001, 0.0, 0.0));
  float beat = uTime * (7.0 + 9.0 * fright + 3.0 * speed) + ph;
  float wag = sin(beat - aB.x * 4.0) * aB.w * (0.05 + 0.05 * fright);
  vec3 pos = home + (head * aB.x + cross(head, side) * aB.y + side * (aB.z + wag)) * size;
  vPos = pos; vBody = vec2(aB.y * 8.0, fright);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const FISH_FS = HEAD + COMMON + `
in vec3 vPos;
in vec2 vBody;
out vec4 outColor;
void main() {
  vec3 N = normalize(cross(dFdx(vPos), dFdy(vPos))), V = normalize(uEye - vPos);
  if (dot(N, V) < 0.0) N = -N;
  // dark along the back, silver down the flank, pale under the belly: and the flank flashes as the fish turns
  float back = smoothstep(-0.1, 0.8, vBody.x);
  vec3 albedo = mix(vec3(0.40, 0.48, 0.50), vec3(0.05, 0.09, 0.12), back);
  float flash = pow(max(dot(reflect(-V, N), uSunIn), 0.0), 9.0) * (1.0 - back);
  vec3 c = daylight(vPos) * (albedo * (SUNLIGHT * (0.15 + 0.7 * max(dot(N, uSunIn), 0.0)) + SKYLIGHT * 0.6) + SUNLIGHT * flash * 0.7);
  outColor = vec4(tonemap(throughWater(c, vPos)), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Jellyfish

export const JELLY_VS = HEAD + `
layout(location=0) in vec4 aJ;         // angle round the bell, along (bell: top to rim; tentacle: root to tip), part (0 bell, 1 tentacle), side
layout(location=4) in vec4 iA;         // the middle of its drift, bell radius
layout(location=5) in vec4 iB;         // drift radius, rate, two phases
uniform mat4 uViewProj;
uniform float uSeaTime;
out vec3 vPos;
out vec3 vBell;            // along, part, pulse
out vec3 vNormal;
void main() {
  float a = iB.x, w = iB.y, tt = uSeaTime;
  vec3 mid = iA.xyz + vec3(a * sin(w * tt + iB.z), 0.45 * a * sin(0.7 * w * tt + iB.w), a * cos(w * tt + iB.z));
  float size = iA.w, pulse = sin(tt * 2.3 + iB.z * 3.0);
  float ang = aJ.x, s = aJ.y;
  vec3 pos, n;
  if (aJ.z < 0.5) {
    float R = size * (1.0 + 0.10 * pulse), Hh = size * 0.78 * (1.0 - 0.13 * pulse);
    float lat = s * 1.72;
    float r = R * sin(min(lat, 1.5708)) * (1.0 - 0.22 * smoothstep(1.5708, 1.72, lat)) * (1.0 + 0.05 * s * sin(ang * 8.0));
    float y = Hh * cos(min(lat, 1.5708)) - size * 0.16 * smoothstep(1.5708, 1.72, lat);
    pos = mid + vec3(r * cos(ang), y, r * sin(ang));
    n = normalize(vec3(cos(ang) * sin(lat), cos(lat) + 0.15, sin(ang) * sin(lat)));
  } else {
    float len = size * 3.0, root = 0.62 * size;
    vec3 hang = vec3(root * cos(ang), -0.05 * size - s * len, root * sin(ang));
    hang.xz += vec2(sin(tt * 1.4 + ang * 3.0 + s * 4.5), cos(tt * 1.1 + ang * 5.0 + s * 3.7)) * 0.20 * size * s;
    hang.xz *= 1.0 - 0.25 * s * (0.5 + 0.5 * pulse);
    pos = mid + hang + vec3(-sin(ang), 0.0, cos(ang)) * aJ.w * 0.045 * size * (1.2 - s);
    n = vec3(cos(ang), 0.0, sin(ang));
  }
  vPos = pos; vBell = vec3(s, aJ.z, pulse); vNormal = n;
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const JELLY_FS = HEAD + COMMON + `
in vec3 vPos;
in vec3 vBell;
in vec3 vNormal;
out vec4 outColor;
void main() {
  vec3 V = normalize(uEye - vPos), N = normalize(vNormal);
  float facing = abs(dot(N, V));
  float rim = pow(1.0 - facing, 1.6);
  vec3 glow = mix(vec3(1.0, 0.30, 0.34), vec3(1.0, 0.62, 0.50), rim);
  float alpha, light;
  if (vBell.y < 0.5) {
    float band = smoothstep(0.80, 0.95, vBell.x);                      // the rim of the bell is thicker
    alpha = 0.40 + 0.5 * rim + 0.3 * band;
    light = 0.65 + 0.9 * rim + 0.5 * band;
  } else {
    alpha = 0.55 * (1.0 - 0.6 * vBell.x);
    light = 0.7;
  }
  vec3 c = glow * light * (0.75 + 1.4 * daylight(vPos).g);
  vec3 v = vPos - uEye;
  float dist = length(v);
  vec3 T = exp(-BEAM * dist);
  outColor = vec4(tonemap(c * T + waterColor(v / max(dist, 0.001)) * (1.0 - T)), sat(alpha) * (0.25 + 0.75 * T.g));
}
`;

// ---------------------------------------------------------------------------------------------
// What drifts in the water: specks that show where it is going, drawn out along their own path

export const DRIFT_VS = HEAD + `
layout(location=0) in vec2 aC;         // along the streak (0 tail, 1 head), side (-1, 1)
layout(location=4) in vec4 iP;         // position, size
layout(location=5) in vec4 iV;         // velocity over the seabed, brightness
uniform mat4 uViewProj;
uniform vec3 uEye;
uniform vec2 uViewport;
uniform float uPixels;
out vec3 vC;           // pixels along the streak from its tail, pixels to the side, the streak's length
out float vGlow;
out float vRadius;
void main() {
  vec3 head = iP.xyz, tail = iP.xyz - iV.xyz * 0.22;
  vec4 ch = uViewProj * vec4(head, 1.0), ct = uViewProj * vec4(tail, 1.0);
  vC = vec3(0.0); vGlow = 0.0; vRadius = 1.0;
  if (ch.w < 0.15 || ct.w < 0.15) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 sh = ch.xy / ch.w * 0.5 * uViewport, st = ct.xy / ct.w * 0.5 * uViewport;
  vec2 along = sh - st;
  float len = length(along);
  vec2 dir = len > 0.01 ? along / len : vec2(1.0, 0.0);
  float radius = clamp(uPixels * iP.w / ch.w, 1.2, 5.0);
  vec2 at = mix(st, sh, aC.x) + dir * (aC.x * 2.0 - 1.0) * radius + vec2(-dir.y, dir.x) * aC.y * radius;
  vC = vec3(aC.x * (len + 2.0 * radius) - radius, aC.y * radius, len); vRadius = radius;
  float dist = distance(head, uEye);
  // a long streak is no brighter than a speck: its light is spread along it; one right at the mask fades out
  vGlow = iV.w * (1.0 - smoothstep(14.0, 24.0, dist)) * smoothstep(0.5, 2.2, dist) * clamp(2.0 * radius / (len + 2.0 * radius), 0.3, 1.0);
  gl_Position = vec4(at / (0.5 * uViewport), ch.z / ch.w, 1.0);
}
`;

export const DRIFT_FS = HEAD + `
in vec3 vC;
in float vGlow;
in float vRadius;
out vec4 outColor;
void main() {
  // a soft grain with round ends: the distance to the streak's own line, not to the edges of its quad
  float d = length(vec2(vC.x - clamp(vC.x, 0.0, vC.z), vC.y)) / vRadius;
  float soft = 1.0 - smoothstep(0.0, 1.0, d);
  outColor = vec4(vec3(0.62, 0.95, 0.85) * soft * soft * vGlow * 1.5, 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// The swimmer's own breath, going up past the mask

export const BUBBLE_VS = HEAD + `
layout(location=0) in vec2 aC;         // a corner of the square the bubble is drawn in
layout(location=4) in vec4 iP;         // position, radius
layout(location=5) in vec4 iL;         // how bright, -, -, -
uniform mat4 uViewProj;
uniform vec2 uViewport;
uniform float uPixels;
out vec2 vC;
out float vGlow;
void main() {
  vec4 c = uViewProj * vec4(iP.xyz, 1.0);
  vC = aC; vGlow = iL.x;
  if (c.w < 0.13 || iL.x <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float radius = clamp(uPixels * iP.w / c.w, 1.5, 44.0);
  gl_Position = vec4(c.xy / c.w + aC * radius / (0.5 * uViewport), c.z / c.w, 1.0);
}
`;

export const BUBBLE_FS = HEAD + `
in vec2 vC;
in float vGlow;
out vec4 outColor;
void main() {
  float d = length(vC);
  // a bubble is mostly its rim, with the sky caught in the top of it
  float rim = smoothstep(1.0, 0.86, d) * smoothstep(0.50, 0.92, d);
  float sky = smoothstep(0.42, 0.0, length(vC - vec2(-0.26, 0.44)));
  outColor = vec4(vec3(0.70, 0.95, 1.0) * (rim * 0.5 + sky * 0.8 + smoothstep(1.0, 0.9, d) * 0.08) * vGlow, 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// The light that stands over the ring

export const BEACON_VS = HEAD + `
layout(location=0) in vec2 aC;         // across (-1..1), up (0..1)
uniform mat4 uViewProj;
uniform vec3 uEye;
uniform vec4 uAt;          // the ring: x, y, z, radius
out vec2 vC;
out float vFar;
void main() {
  vec3 to = uAt.xyz - uEye;
  vec3 right = normalize(vec3(to.z, 0.0, -to.x));
  float tall = -uAt.y - 0.3;
  vec3 pos = uAt.xyz + right * aC.x * uAt.w * 0.62 + vec3(0.0, aC.y * tall, 0.0);
  vC = aC; vFar = length(to.xz);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const BEACON_FS = HEAD + `
in vec2 vC;
in float vFar;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uGlow;
out vec4 outColor;
void main() {
  float across = 1.0 - vC.x * vC.x;
  // threads of light standing in the column, and sparks going up it
  float thread = texture(uNoise, vec2(vC.x * 0.42 + 0.5, vC.y * 0.05 - uTime * 0.004)).r;
  float slow = texture(uNoise, vec2(vC.x * 0.11 + 0.2, vC.y * 0.22 - uTime * 0.02)).g;
  vec2 cell = vec2(vC.x * 9.0, vC.y * 26.0 - uTime * 0.9), id = floor(cell);
  float pick = fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5);
  float spark = step(0.86, pick) * smoothstep(0.36, 0.0, length(fract(cell) - 0.5 - 0.25 * vec2(sin(pick * 40.0), cos(pick * 57.0))));
  float light = across * across * (0.25 + 1.1 * smoothstep(0.35, 0.75, thread) * (0.5 + slow) + 0.5 * slow) * smoothstep(1.0, 0.6, vC.y) * smoothstep(0.0, 0.04, vC.y)
              + across * spark * 1.6 * smoothstep(1.0, 0.5, vC.y);
  // seen a long way off as a glow in the murk, and no more than a glow close to
  float reach = exp(-vFar * 0.018) * smoothstep(2.0, 9.0, vFar);
  outColor = vec4(vec3(1.0, 0.74, 0.22) * light * reach * (0.55 + 0.25 * uGlow), 1.0);
}
`;
