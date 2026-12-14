// GLSL for the sea. As in the canyon, light is worked out in linear units and tone-mapped in each fragment
// shader. Under water the colour of a thing is what the water lets down to it, and what the water lets back.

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
  float t = uTime * 0.03;
  float a = texture(uNoise, q * 0.043 + vec2(t, 0.6 * t)).r;
  float b = texture(uNoise, q * 0.059 - vec2(0.7 * t, t) + a * 0.22).g;
  float line = pow(sat(1.0 - abs(a - b) * 6.5), 3.0);
  return line * exp(-0.035 * max(-p.y, 0.0));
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
uniform mat4 uViewProj;
out vec3 vPos;
out vec3 vNormal;
out float vShade;
void main() {
  vPos = aPos; vNormal = aNormal.xyz; vShade = aNormal.w;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

export const BED_FS = HEAD + COMMON + `
in vec3 vPos;
in vec3 vNormal;
in float vShade;
uniform vec4 uGoal;        // x, z, radius, glow
out vec4 outColor;
void main() {
  vec3 N0 = normalize(vNormal);
  vec2 at = vPos.xz, p = at;
  float dist = distance(vPos, uEye);
  // each finer sample is pushed about by the coarser one, so no patch of the texture comes round in a row
  vec4 nA = texture(uNoise, p * 0.021);
  vec4 nB = texture(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * p * 0.097 + nA.rg * 0.35);
  vec4 nC = texture(uNoise, mat2(0.6, -0.8, 0.8, 0.6) * p * 0.37 + nB.gb * 0.6);
  float slope = 1.0 - N0.y;
  float rock = smoothstep(0.09, 0.24, slope + (nB.r - 0.5) * 0.14);
  // a pattern laid on from above runs down a wall in streaks: the reef's walls take theirs from the side
  float steep = smoothstep(0.25, 0.5, slope);
  vec2 pw = vec2(at.x + at.y, vPos.y * 1.4);
  vec4 sB = mix(nB, texture(uNoise, pw * 0.097 + 0.31), steep), sC = mix(nC, texture(uNoise, pw * 0.37 + sB.gb * 0.6), steep);

  // sand: ripple marks across the stream, coarser and darker in patches, shell grit close up
  float fine = 1.0 - smoothstep(14.0, 40.0, dist);
  float wave = dot(p, vec2(0.22, 0.975)) * 10.5 + (nA.g - 0.5) * 16.0 + (nB.r - 0.5) * 7.0;
  float ripple = sin(wave) * fine;
  vec3 sand = mix(vec3(0.36, 0.32, 0.23), vec3(0.58, 0.52, 0.38), nA.r) * (0.90 + 0.10 * ripple) * (0.84 + 0.32 * nC.a);
  sand = mix(sand, vec3(0.22, 0.21, 0.18), smoothstep(0.52, 0.76, nB.b) * 0.6);
  sand = mix(sand, vec3(0.74, 0.70, 0.60), smoothstep(0.66, 0.80, nC.r) * 0.5 * fine);

  // rock: dark, with what grows on it. Pink crust, olive weed on what faces up, ochre sponge
  vec3 stone = mix(vec3(0.13, 0.12, 0.11), vec3(0.29, 0.26, 0.23), sB.r) * (0.7 + 0.6 * sC.r);
  stone = mix(stone, vec3(0.44, 0.20, 0.27), smoothstep(0.56, 0.72, sB.a) * 0.6);
  stone = mix(stone, vec3(0.17, 0.25, 0.09), smoothstep(0.48, 0.74, sB.g) * smoothstep(0.25, 0.8, N0.y) * 0.65);
  stone = mix(stone, vec3(0.58, 0.37, 0.10), smoothstep(0.80, 0.92, sC.g) * 0.55);
  vec3 albedo = mix(sand, stone, rock);
  albedo *= 1.0 - 0.3 * vShade;

  vec3 N = normalize(N0 + vec3(0.22, 0.0, 0.975) * cos(wave) * 0.16 * fine * (1.0 - rock) + vec3(sC.r - 0.5, 0.0, sC.g - 0.5) * 0.7 * rock * fine);
  vec3 day = daylight(vPos);
  float lit = max(dot(N, uSunIn), 0.0) * (1.0 - 0.7 * vShade);
  // the net of light lies on what faces up; down a wall it would only be streaks
  float net = caustics(vPos) * smoothstep(0.45, 0.85, N0.y);
  vec3 c = albedo * day * (SUNLIGHT * lit * (0.5 + 1.5 * net) + SKYLIGHT * (0.45 + 0.55 * N.y));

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
out vec3 vPos;
out vec3 vShape;
out vec3 vRound;
out float vTint;
void main() {
  float seed = fract(iA.w * 7.31);
  vec3 d = aDir;
  float tall = iB.y / max(iB.x, 0.01);
  float lump = 0.12 * sin(dot(d, vec3(3.1, 1.7 * tall, 2.3)) * 1.6 + seed * 6.283)
             + 0.07 * sin(dot(d, vec3(-1.9, 2.8 * tall, 1.1)) * 2.7 + seed * 19.0)
             + 0.04 * sin(dot(d, vec3(2.2, -2.5 * tall, 3.3)) * 4.1 + seed * 37.0)
             + 0.025 * sin(dot(d, vec3(-4.3, 3.6 * tall, -2.9)) * 6.3 + seed * 53.0);
  vec3 q = d * (1.0 + lump);
  // a stack is a column, not an egg: it keeps its girth most of the way up, narrows, and stands a little crooked
  float stack = smoothstep(1.5, 4.0, tall);
  q.xz *= mix(1.0, min(1.0 / max(length(d.xz), 0.4), 1.9), 0.8 * stack);
  float up = q.y * 0.5 + 0.5;
  float girth = mix(1.0, 0.58, smoothstep(0.15, 1.0, up) * stack) * (1.0 + 0.16 * stack * sin(up * 9.0 + seed * 30.0)) * (1.0 + 0.5 * stack * pow(1.0 - up, 3.0));
  q.xz *= girth * vec2(1.0 + 0.14 * sin(seed * 40.0), 1.0 - 0.12 * sin(seed * 23.0));
  q.xz += stack * 0.25 * vec2(sin(up * 2.2 + seed * 11.0), cos(up * 1.7 + seed * 5.0)) * up;
  float c = cos(iA.w), s = sin(iA.w);
  // its foot goes down into the sand
  vec3 local = vec3(q.x * iB.x, up * iB.y - (1.0 - up) * (1.0 - up) * (0.6 * iB.x + 0.8 * stack), q.z * iB.x);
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
  vec3 flatN = normalize(cross(dFdx(vPos), dFdy(vPos)));
  if (dot(flatN, uEye - vPos) < 0.0) flatN = -flatN;
  vec3 N = normalize(mix(flatN, normalize(vRound), 0.82));
  vec3 w = N * N; w /= w.x + w.y + w.z;
  vec4 n = w.x * texture(uNoise, vPos.zy * 0.19) + w.y * texture(uNoise, vPos.xz * 0.19) + w.z * texture(uNoise, vPos.xy * 0.19);
  vec4 g = w.x * texture(uNoise, vPos.zy * 1.1) + w.y * texture(uNoise, vPos.xz * 1.1) + w.z * texture(uNoise, vPos.xy * 1.1);
  vec3 albedo = mix(vec3(0.12, 0.11, 0.10), vec3(0.28, 0.25, 0.22), n.r) * (0.72 + 0.56 * g.a);
  albedo = mix(albedo, vec3(0.46, 0.20, 0.28), smoothstep(0.52, 0.70, n.a + 0.25 * (vTint - 0.5)) * 0.65);
  albedo = mix(albedo, vec3(0.17, 0.26, 0.09), smoothstep(0.50, 0.75, n.g) * smoothstep(0.2, 0.85, N.y) * 0.7);
  albedo = mix(albedo, vec3(0.62, 0.40, 0.10), smoothstep(0.80, 0.92, g.g) * 0.6);
  albedo *= mix(0.6, 1.0, smoothstep(0.0, 0.25, vShape.y));
  N = normalize(N + (g.rgb - 0.5) * 0.9 + (n.rgb - 0.5) * 0.5);
  vec3 c = albedo * daylight(vPos) * (SUNLIGHT * max(dot(N, uSunIn), 0.0) * (0.5 + 1.5 * caustics(vPos)) + SKYLIGHT * (0.45 + 0.55 * N.y));
  outColor = vec4(tonemap(throughWater(c, vPos)), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Kelp and seagrass: ribbons that lean with the water they stand in

export const KELP_VS = HEAD + `
layout(location=0) in vec3 aRib;       // along the frond (0 at the holdfast, 1 at the tip), side (-1, 1), which ribbon
layout(location=4) in vec4 iA;         // x, y (the seabed), z, height
layout(location=5) in vec4 iB;         // seed, the current it stands in (x, z), kind (0 kelp, 1 seagrass)
uniform mat4 uViewProj;
uniform vec3 uEye;
uniform float uTime;
uniform vec4 uSurge;       // the swell along the channel now (m/s), and where it runs (from z, to z)
out vec3 vPos;
out vec3 vUV;              // across (-1..1), metres up the frond, the frond's height
out vec3 vSeed;            // seed, kind, along (0..1)
out vec3 vFlat;            // the ribbon's own facing
void main() {
  float t = aRib.x, seed = iB.x, kind = iB.w, H = iA.w, ribbon = aRib.z;
  vec2 flow = iB.yz;
  flow.y += uSurge.x * smoothstep(uSurge.y - 12.0, uSurge.y + 12.0, iA.z) * (1.0 - smoothstep(uSurge.z - 12.0, uSurge.z + 12.0, iA.z)) * 0.7;
  float speed = length(flow);
  vec2 lee = flow / max(speed, 0.001);
  float yaw = seed * 6.283 + ribbon * mix(1.571, 1.257, kind);
  vec2 across = vec2(cos(yaw), sin(yaw));
  // seagrass: a tuft of five blades, each leaning out from the middle
  vec3 base = iA.xyz;
  vec2 out2 = vec2(0.0);
  if (kind > 0.5) { out2 = vec2(-across.y, across.x) * (0.3 + 0.3 * fract(seed * 9.1 + ribbon * 0.37)); base.xz += out2 * 0.12; }
  // the frond is an arc: the faster the water, the further over it lies
  float bend = (1.0 - exp(-speed * mix(0.5, 0.75, kind))) * 1.32 + 0.02;
  float arc = H / bend;
  float lay = arc * (1.0 - cos(bend * t)), rise = arc * sin(bend * t);
  float beat = uTime * mix(0.8, 1.7, kind) + seed * 17.0;
  vec2 sway = (across * sin(beat + t * 2.6) + vec2(-across.y, across.x) * cos(beat * 0.77 + t * 3.3)) * t * mix(0.04 * H + 0.12, 0.10, kind);
  float width = mix(0.44 * (0.75 + 0.25 * sin(3.1416 * min(t * 1.1, 1.0))), 0.028 * (1.0 - 0.8 * t), kind);
  vec3 pos = base + vec3(lee.x * lay, rise, lee.y * lay) + vec3(sway.x, 0.0, sway.y) + vec3(out2.x, 0.0, out2.y) * t * H * 0.8
           + vec3(across.x, 0.0, across.y) * aRib.y * width;
  float grow = 1.0 - smoothstep(60.0, 75.0, distance(iA.xyz, uEye));
  pos = mix(base, pos, grow);
  vPos = pos; vUV = vec3(aRib.y, t * H, H); vSeed = vec3(seed, kind, t);
  vFlat = vec3(-across.y, 0.35, across.x);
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
  float u = vUV.x, v = vUV.y, seed = vSeed.x, kind = vSeed.y, t = vSeed.z;
  vec3 albedo;
  if (kind > 0.5) {
    albedo = mix(vec3(0.05, 0.16, 0.05), vec3(0.20, 0.42, 0.12), t) * (0.8 + 0.4 * fract(seed * 5.3));
  } else {
    // a stipe up the middle, and blades off it to one side and the other, each on its float
    float stipe = 1.0 - smoothstep(0.035, 0.075, abs(u));
    float k = v / 0.62 + seed * 10.0, cellId = floor(k), f = fract(k);
    float side = mod(cellId, 2.0) < 1.0 ? 1.0 : -1.0, us = u * side;
    float taper = 1.0 - smoothstep(vUV.z - 1.2, vUV.z, v) * 0.6;
    vec2 q = vec2((us - 0.52) / (0.50 * taper), (f - 0.42 - 0.30 * us) / 0.34);
    float blade = 1.0 - smoothstep(0.86, 1.0, length(q));
    float bulb = 1.0 - smoothstep(0.75, 1.0, length(vec2((us - 0.10) / 0.09, (f - 0.20) / 0.10)));
    if (max(max(stipe, blade), bulb) < 0.5) discard;
    float vein = smoothstep(0.10, 0.0, abs(q.y)) * 0.25;
    vec3 leaf = mix(vec3(0.20, 0.19, 0.03), vec3(0.50, 0.40, 0.07), sat(0.35 + 0.5 * q.x + 0.4 * fract(cellId * 0.37 + seed)));
    albedo = mix(leaf * (1.0 - vein), vec3(0.26, 0.20, 0.05), max(stipe, bulb));
  }
  vec3 N = normalize(vFlat);
  vec3 V = normalize(uEye - vPos);
  if (dot(N, V) < 0.0) N = -N;
  // thin and wet: light comes through from behind as well as off the front
  float front = max(dot(N, uSunIn), 0.0), through = pow(max(dot(-V, uSunIn), 0.0), 3.0);
  vec3 c = albedo * daylight(vPos) * (SUNLIGHT * (0.30 + 0.5 * front + 0.9 * through) * (0.6 + 0.9 * caustics(vPos)) + SKYLIGHT * 0.7);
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
    alpha = 0.30 + 0.5 * rim + 0.3 * band;
    light = 0.55 + 0.9 * rim + 0.5 * band;
  } else {
    alpha = 0.55 * (1.0 - 0.6 * vBell.x);
    light = 0.7;
  }
  vec3 c = glow * light * (0.55 + 1.3 * daylight(vPos).g);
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
