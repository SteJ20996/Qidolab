// GLSL for the canyon. Light is computed in linear units and tone-mapped in each fragment shader,
// so the scene needs no off-screen buffers.

const HEAD = `#version 300 es
precision highp float;
`;

const COMMON = `
uniform vec3 uEye;
uniform vec3 uSun;        // towards the sun
uniform vec3 uSunColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uAmbient;    // light from the whole sky
uniform vec4 uFog;        // haze density, haze falloff per metre of height, haze base height, clear-air density
uniform float uExposure;

float sat(float x) { return clamp(x, 0.0, 1.0); }

vec3 skyGradient(vec3 d) {
  float t = pow(1.0 - max(d.y, 0.0), 3.4);
  vec3 c = mix(uZenith, uHorizon, t);
  float s = max(dot(d, uSun), 0.0);
  return c + uSunColor * (0.03 * pow(s, 5.0) + 0.10 * pow(s, 40.0));
}

// Colour after the air between the eye and p: c * k + add.
void airTerms(vec3 p, out float k, out vec3 add) {
  vec3 v = p - uEye;
  float dist = length(v);
  vec3 d = v / max(dist, 0.001);
  float mid = 0.5 * (p.y + uEye.y) - uFog.z;
  float haze = 1.0 - exp(-dist * uFog.x * exp(-max(mid, 0.0) * uFog.y));
  float air = 1.0 - exp(-dist * uFog.w);
  float s = max(dot(d, uSun), 0.0);
  vec3 hazeColor = uHorizon + uSunColor * 0.09 * pow(s, 6.0);
  vec3 airColor = mix(uZenith, uHorizon, 0.6);
  k = (1.0 - air) * (1.0 - haze);
  add = airColor * air * (1.0 - haze) + hazeColor * haze;
}

vec3 tonemap(vec3 c) {
  c *= uExposure;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;

// ---------------------------------------------------------------------------------------------
// Terrain

export const TERRAIN_VS = HEAD + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aNormal;
layout(location=2) in vec4 aLight;     // sun, sky, forest, meadow
layout(location=3) in vec4 aRiver;     // distance from the water's centre line along x, the water's half-width, the line's drift (dx/dz), bend
layout(location=4) in vec2 aBed;       // distance from the channel's centre line along x, the channel's half-width
uniform mat4 uViewProj;
out vec3 vPos;
out vec3 vNormal;
out vec4 vLight;
out vec4 vRiver;
out vec2 vBed;
void main() {
  vPos = aPos; vNormal = aNormal.xyz; vLight = aLight; vRiver = aRiver; vBed = aBed;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

export const TERRAIN_FS = HEAD + COMMON + `
in vec3 vPos;
in vec3 vNormal;
in vec4 vLight;
in vec4 vRiver;
in vec2 vBed;
uniform sampler2D uNoise;       // tiling: broad noise, second noise, ridges, grain
uniform sampler2D uLightmap;    // tree shadow, shade under the crowns
uniform vec4 uLightmapRect;     // x0, z0, 1 / width, 1 / depth
uniform vec4 uLZ;               // x, z, radius, glow
uniform vec4 uShadow;           // glider shadow: x, z, heading, softness
uniform float uShadowStrength;
uniform float uTime;
uniform vec2 uLines;            // snow line, tree line
uniform float uUnder;           // how far the undergrowth is drawn
out vec4 outColor;

uniform vec4 uBiome;            // high valley (0 or 1), snow band, snow wobble, -
uniform vec4 uLake;             // x, z, half-widths along x and z (0: no lake)
uniform vec4 uLakeB;            // shore wobble phases, -, -
uniform vec4 uCamp;             // drop zone x, z, radius (0: none), -

// Ground and creek colours, linear: the canyon in early summer (_A), and the high valley (_B) with yellow-green
// turf full of flowers, wide pale gravel and milky turquoise meltwater.
const vec3 GRASS_DARK_A = vec3(0.055, 0.095, 0.028), GRASS_LIGHT_A = vec3(0.125, 0.150, 0.050), GRASS_DRY_A = vec3(0.18, 0.16, 0.08);
const vec3 GRASS_DARK_B = vec3(0.080, 0.135, 0.036), GRASS_LIGHT_B = vec3(0.215, 0.235, 0.075), GRASS_DRY_B = vec3(0.27, 0.24, 0.11);
const vec3 WET_MEADOW_A = vec3(0.030, 0.070, 0.024), MOWN_A = vec3(0.11, 0.15, 0.045);
const vec3 WET_MEADOW_B = vec3(0.055, 0.115, 0.035), MOWN_B = vec3(0.13, 0.18, 0.05);
const vec3 FLOWER_A_A = vec3(0.72, 0.70, 0.60), FLOWER_B_A = vec3(0.62, 0.44, 0.04), FLOWER_C_A = vec3(0.20, 0.15, 0.50);   // yarrow, buttercup, lupine
const vec3 FLOWER_A_B = vec3(0.78, 0.58, 0.03), FLOWER_B_B = vec3(0.80, 0.78, 0.70), FLOWER_C_B = vec3(0.55, 0.16, 0.32);   // arnica, edelweiss, alpine pinks
const vec3 DRY_A_A = vec3(0.17, 0.135, 0.09), DRY_B_A = vec3(0.28, 0.25, 0.2);
const vec3 DRY_A_B = vec3(0.20, 0.17, 0.12), DRY_B_B = vec3(0.33, 0.31, 0.26);
const vec3 SAND_A = vec3(0.21, 0.19, 0.15), STONE_A_A = vec3(0.22, 0.22, 0.21), STONE_B_A = vec3(0.40, 0.37, 0.32), STONE_C_A = vec3(0.55, 0.53, 0.50);
const vec3 SAND_B = vec3(0.34, 0.33, 0.30), STONE_A_B = vec3(0.32, 0.32, 0.32), STONE_B_B = vec3(0.48, 0.46, 0.43), STONE_C_B = vec3(0.62, 0.61, 0.58);
const vec3 STONE_MEAN_A = vec3(0.30, 0.28, 0.25), CUT_EARTH_A = vec3(0.15, 0.10, 0.065), WET_TINT_A = vec3(0.52, 0.52, 0.5);
const vec3 STONE_MEAN_B = vec3(0.40, 0.39, 0.37), CUT_EARTH_B = vec3(0.20, 0.15, 0.10), WET_TINT_B = vec3(0.6, 0.62, 0.62);
// per metre: red goes first, so the shallows show the bed and the pools turn green; glacial flour turns the meltwater turquoise
const vec3 WATER_ABSORB_A = vec3(1.1, 0.5, 0.85), WATER_SCATTER_A = vec3(0.025, 0.06, 0.04);
const vec3 WATER_ABSORB_B = vec3(2.6, 0.9, 0.75), WATER_SCATTER_B = vec3(0.05, 0.30, 0.31);
const vec3 BANK_REFL_A = vec3(0.10, 0.14, 0.07), BANK_REFL_B = vec3(0.12, 0.16, 0.09);   // what low reflections show: the far bank
#define HIGH uBiome.x
#define GRASS_DARK mix(GRASS_DARK_A, GRASS_DARK_B, HIGH)
#define GRASS_LIGHT mix(GRASS_LIGHT_A, GRASS_LIGHT_B, HIGH)
#define GRASS_DRY mix(GRASS_DRY_A, GRASS_DRY_B, HIGH)
#define WET_MEADOW mix(WET_MEADOW_A, WET_MEADOW_B, HIGH)
#define MOWN mix(MOWN_A, MOWN_B, HIGH)
#define FLOWER_A mix(FLOWER_A_A, FLOWER_A_B, HIGH)
#define FLOWER_B mix(FLOWER_B_A, FLOWER_B_B, HIGH)
#define FLOWER_C mix(FLOWER_C_A, FLOWER_C_B, HIGH)
#define FLOWER_DENSITY mix(0.22, 0.45, HIGH)
#define DRY_A mix(DRY_A_A, DRY_A_B, HIGH)
#define DRY_B mix(DRY_B_A, DRY_B_B, HIGH)
#define SAND mix(SAND_A, SAND_B, HIGH)
#define STONE_A mix(STONE_A_A, STONE_A_B, HIGH)
#define STONE_B mix(STONE_B_A, STONE_B_B, HIGH)
#define STONE_C mix(STONE_C_A, STONE_C_B, HIGH)
#define STONE_MEAN mix(STONE_MEAN_A, STONE_MEAN_B, HIGH)
#define CUT_EARTH mix(CUT_EARTH_A, CUT_EARTH_B, HIGH)
#define WET_TINT mix(WET_TINT_A, WET_TINT_B, HIGH)
#define WATER_ABSORB mix(WATER_ABSORB_A, WATER_ABSORB_B, HIGH)
#define WATER_SCATTER mix(WATER_SCATTER_A, WATER_SCATTER_B, HIGH)
#define BANK_REFL mix(BANK_REFL_A, BANK_REFL_B, HIGH)
#define WATER_DEPTH mix(1.05, 0.7, HIGH)
#define BAR_WIDTH mix(1.3, 2.8, HIGH)

vec3 bump(vec3 N, vec3 p, float h, float strength) {
  vec3 dpdx = dFdx(p), dpdy = dFdy(p);
  float dhdx = dFdx(h), dhdy = dFdy(h);
  vec3 r1 = cross(dpdy, N), r2 = cross(N, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2) * strength;
  // the steepest dents are eased off: a pixel-wide one would otherwise flip from lit to black
  float area = max(abs(det), 1e-12);
  grad /= 1.0 + 0.6 * length(grad) / area;
  return normalize(area * N - grad);
}

vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}

// Scree: angular stones packed edge to edge. How far into its stone a point lies (0 on a joint) and that stone's own tone.
vec2 cobble(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0, tone = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)), h = hash22(i + g), r = g + 0.15 + 0.7 * h - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; tone = h.x; } else if (d < d2) d2 = d;
    }
  }
  return vec2(sqrt(d2) - sqrt(d1), tone);
}

// River stones: rounded, of mixed size, lying in sand rather than packed. x: how high the stone under p
// stands (0 on the sand, 1 at its crown), y: its tone.
vec2 pebbles(vec2 p, float fill) {
  vec2 i = floor(p), f = fract(p);
  vec2 best = vec2(0.0, 0.5);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)), h = hash22(i + g);
      vec2 r = g + h - f;
      float a = h.x * 6.283, c = cos(a), s = sin(a);
      r = vec2(c * r.x + s * r.y, -s * r.x + c * r.y);
      r.x *= 1.0 + 0.7 * h.y;
      float rad = 0.34 + 0.3 * fract(h.x * 7.13 + h.y * 3.71);
      float dome = sqrt(max(0.0, 1.0 - dot(r, r) / (rad * rad))) * step(fract(h.y * 13.7 + h.x * 5.3), fill);
      if (dome > best.x) best = vec2(dome, fract(h.x * 31.7 + h.y * 17.3));
    }
  }
  return best;
}

vec3 stoneTone(float t) {
  vec3 c = mix(STONE_A, STONE_B, smoothstep(0.1, 0.9, t));
  return mix(c, STONE_C, step(0.87, t));
}

// The noise's first channel, eased between texels: plain bilinear filtering bends at every texel edge, and
// up close the water's slopes would step there, drawing the texel grid as lines of glare.
float waveTex(vec2 uv, vec2 gx, vec2 gy) {
  vec2 x = uv * 256.0 + 0.5, i = floor(x), f = fract(x);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return textureGrad(uNoise, (i + f - 0.5) / 256.0, gx, gy).r;
}
// Its slope, per unit of uv.
vec2 waveGrad(vec2 uv) {
  vec2 gx = dFdx(uv), gy = dFdy(uv);
  float e = 1.0 / 256.0, c = waveTex(uv, gx, gy);
  return vec2(waveTex(uv + vec2(e, 0.0), gx, gy) - c, waveTex(uv + vec2(0.0, e), gx, gy) - c) / e;
}

// The pattern is turned away from the canyon's axis: seen end-on along its own grid, noise lines up in stripes.
const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);

// Noise laid on a cliff from the side: once for faces that look along x, once for those that look along z.
vec4 cliff(vec3 q, vec2 scale, vec2 shift, vec2 share, float soften) {
  return share.x * texture(uNoise, TURN * (q.zy * scale) + shift, soften) + share.y * texture(uNoise, TURN * (q.xy * scale) + shift, soften);
}

void main() {
  vec3 N0 = normalize(vNormal);
  vec3 toEye = uEye - vPos;
  float dist = length(toEye);
  vec3 V = toEye / dist;
  vec2 p = vPos.xz;

  // Metres of ground under one pixel, along the longer side. Detail finer than that would only shimmer,
  // on a far slope or on a wall seen edge-on, so each scale of detail fades out by this measure.
  float footprint = max(length(dFdx(vPos)), length(dFdy(vPos)));
  float fineFade = 1.0 - smoothstep(0.05, 0.4, footprint), midFade = 1.0 - smoothstep(0.4, 1.8, footprint);
  float broadFade = 1.0 - smoothstep(2.0, 8.0, footprint);

  // Level ground is textured from above and cliffs from the side, so nothing is smeared down a wall.
  vec3 face = N0 * N0;
  face *= face;
  face /= face.x + face.y + face.z;
  vec2 top = TURN * p;
  vec4 nMacro = texture(uNoise, top / 437.0);
  vec2 warp = nMacro.rg * 0.07;
  // On a wall the middle scale is drawn out sideways, into ledges and joints. It is read one step softer than
  // the screen could show: it shapes the relief, and relief a pixel wide only glitters.
  vec4 nMid = face.y * texture(uNoise, top / 53.0 + warp, 1.0) + cliff(vPos, vec2(1.0 / 96.0, 1.0 / 36.0), warp, face.xz, 1.0);
  nMid = mix(vec4(0.5), nMid, broadFade);
  vec4 nFine = face.y * texture(uNoise, top / 6.7) + cliff(vPos, vec2(1.0 / 6.7), vec2(0.0), face.xz, 0.0);
  float slope = 1.0 - N0.y;
  float forest = vLight.b, meadow = vLight.a;
  float level = 1.0 - smoothstep(0.05, 0.16, slope);
  // gravel and the growth along the water climb the channel's banks; only the water itself needs level ground
  float banks = 1.0 - smoothstep(0.3, 0.5, slope);

  // --- the creek's own frame: metres across and along the current. The water wanders inside a wider
  // channel of gravel, so bars show first on one side, then the other.
  float drift = vRiver.z, bend = vRiver.w, halfW = vRiver.y, halfC = vBed.y;
  float stretch = inversesqrt(1.0 + drift * drift);
  float across = vRiver.x * stretch, acrossC = vBed.x * stretch;
  vec2 down = vec2(drift, 1.0) * stretch, side = vec2(down.y, -down.x);
  // Patterns on the water are laid out from the channel's centre line and along z, never by turning the world's
  // coordinates: the turn changes along the creek, and times a coordinate of hundreds of metres it would smear them.
  vec2 fp = vec2(acrossC, p.y);
  float sideOf = clamp(acrossC / max(0.5 * halfC, 0.5), -1.0, 1.0);
  float inner = sat(bend * sideOf), outer = sat(-bend * sideOf);                     // inside and outside of a bend, easing through the middle
  float shore = abs(across) - halfW + (nMid.r - 0.5) * 0.9 + (nFine.g - 0.5) * 0.25;   // metres beyond the water line
  float beyond = abs(acrossC) - halfC + (nMid.g - 0.5) * 2.0;                          // metres beyond the channel
  bool creek = halfW > 0.01 && beyond < 16.0;

  // --- what the ground is made of
  // the bank where the landing meadow was levelled is turf, not scree
  float dl = distance(p, uLZ.xy), bank = 1.0 - smoothstep(uLZ.z + 16.0, uLZ.z + 26.0, dl);
  float rock = smoothstep(0.15, 0.33, slope + (nMid.r - 0.5) * 0.14) * (1.0 - bank);
  float near = 1.0 - smoothstep(500.0, 1500.0, dist);
  vec3 granite = mix(vec3(0.165, 0.17, 0.18), vec3(0.28, 0.255, 0.215), smoothstep(0.25, 0.75, nMacro.g));
  granite *= 0.7 + 0.6 * nMid.g;
  // whole faces stained rust-brown where iron has weathered out
  granite = mix(granite, vec3(0.27, 0.19, 0.12), smoothstep(0.55, 0.8, nMacro.b) * 0.4);
  // water stains run straight down the steep faces; joints and grain break up the slabs
  float steep = smoothstep(0.26, 0.6, slope);
  float streak = cliff(vPos, vec2(1.0 / 17.0, 1.0 / 260.0), vec2(0.0), face.xz / max(face.x + face.z, 0.001), 0.0).r;
  granite = mix(granite, vec3(0.105, 0.098, 0.095), smoothstep(0.5, 0.74, streak) * steep * 0.72 * near);
  granite = mix(granite, vec3(0.52, 0.49, 0.44), smoothstep(0.62, 0.84, 1.0 - streak) * steep * 0.35 * near);
  float crack = smoothstep(0.80, 0.98, nMid.b) * midFade;
  granite *= (1.0 - 0.55 * crack) * (0.82 + 0.36 * mix(0.5, nFine.a, fineFade));
  // scrub holding on wherever the wall eases into a ledge
  float scrub = smoothstep(0.4, 0.55, N0.y) * (1.0 - smoothstep(0.8, 0.9, N0.y)) * smoothstep(0.5, 0.68, nMid.g * 0.5 + nMacro.r * 0.5);
  granite = mix(granite, vec3(0.045, 0.065, 0.03) * (0.7 + 0.6 * nMid.r), scrub * 0.85);
  granite = mix(granite, granite * vec3(0.78, 0.80, 0.84), HIGH);

  vec3 talus = vec3(0.26, 0.25, 0.235) * (0.45 + 1.0 * nFine.b) * (0.75 + 0.5 * nMid.g);
  // close up, scree breaks into separate stones
  float stoneFade = 1.0 - smoothstep(0.03, 0.12, footprint);
  vec2 stone = vec2(1.0, 0.5);
  if (stoneFade > 0.0) stone = cobble(TURN * p / 0.85);
  float joint = mix(1.0, smoothstep(0.02, 0.14, stone.x), stoneFade);
  talus *= mix(1.0, (0.7 + 0.6 * stone.y) * (0.45 + 0.55 * joint), stoneFade);

  vec3 duff = mix(vec3(0.10, 0.06, 0.036), vec3(0.17, 0.105, 0.06), nFine.r);
  duff = mix(duff, vec3(0.045, 0.085, 0.028), smoothstep(0.5, 0.7, nMid.r) * 0.75);

  // Meadow grass: three scales of patchiness, kept gentle so the field reads as grass and not camouflage.
  // Worked out only where there is meadow to show it.
  float sward = max(meadow, bank);
  vec3 grass = GRASS_DARK;
  if (sward > 0.0) {
    float gN = nMid.g * 0.42 + nMacro.r * 0.33 + texture(uNoise, top / 16.0 + 0.21).r * 0.25;
    grass = mix(GRASS_DARK, GRASS_LIGHT, smoothstep(mix(0.2, 0.28, HIGH), mix(0.85, 0.72, HIGH), gN));
    grass = mix(grass, GRASS_DRY, smoothstep(0.5, 0.8, nMacro.g * 0.55 + nMid.b * 0.45) * 0.22);
    // the blades, combed one way by the wind: fine streaks rather than mottling
    float comb = texture(uNoise, vec2(top.x / 0.7, top.y / 3.4) + 0.13).a;
    grass *= (0.86 + 0.28 * nFine.g) * mix(1.0, 0.8 + 0.4 * comb, 0.25 + 0.75 * fineFade);
    float bladeFade = 1.0 - smoothstep(0.008, 0.03, footprint);
    if (bladeFade > 0.0) grass *= mix(1.0, 0.72 + 0.56 * texture(uNoise, vec2(top.x / 0.08, top.y / 0.45) + 0.7).a, bladeFade);
    // wildflowers, in patches, close enough to make out
    float flowerNear = 1.0 - smoothstep(0.02, 0.08, footprint);
    if (flowerNear > 0.0) {
      vec2 fc = top / 0.42, fi = floor(fc), fh = hash22(fi + 17.0);
      float flowerPatch = smoothstep(0.42, 0.68, texture(uNoise, top / 37.0 + 0.61).b);
      vec3 bloom = fh.y < 0.5 ? FLOWER_A : (fh.y < 0.8 ? FLOWER_B : FLOWER_C);
      float petal = smoothstep(0.2, 0.11, length(fract(fc) - 0.2 - 0.6 * hash22(fi + 3.0))) * step(fh.x, FLOWER_DENSITY * flowerPatch);
      grass = mix(grass, bloom * (0.85 + 0.3 * fh.x), petal * flowerNear);
    }
  }

  vec3 dry = mix(DRY_A, DRY_B, smoothstep(0.35, 0.7, nMid.r));
  dry = mix(dry, DRY_A * vec3(0.5, 0.75, 0.45), smoothstep(0.52, 0.68, nMid.g) * 0.8);
  vec3 soil = mix(dry, duff, smoothstep(0.04, 0.38, forest));
  soil = mix(soil, grass, sward);
  // ranker, greener growth along the water
  float riparian = creek ? smoothstep(mix(7.0, 5.0, HIGH), 0.5, shore) * banks * (0.75 + 0.5 * nFine.r) : 0.0;
  soil = mix(soil, WET_MEADOW * (0.75 + 0.5 * nFine.b), sat(riparian) * 0.85);
  // needles, twigs and bare patches at arm's length
  float microFade = 1.0 - smoothstep(0.015, 0.09, footprint);
  if (microFade > 0.0) soil *= mix(1.0, 0.74 + 0.52 * texture(uNoise, top / 1.37 + 0.31).a, microFade);
  // past the bracken and shrubs that are drawn, the forest floor keeps their colour in paint
  float brush = smoothstep(0.7 * uUnder, uUnder, dist) * smoothstep(0.1, 0.45, forest) * smoothstep(0.38, 0.62, nMid.r * 0.7 + nMacro.g * 0.3);
  soil = mix(soil, vec3(0.05, 0.075, 0.026), brush * 0.7);

  vec3 albedo = mix(soil, talus, smoothstep(0.09, 0.2, slope) * (1.0 - 0.6 * meadow) * (1.0 - bank));
  albedo = mix(albedo, granite, rock);

  // Far slopes are forested in paint; the real trees stand closer in.
  float canopy = smoothstep(0.36, 0.52, nMacro.r * 0.55 + nMid.g * 0.45) * (1.0 - smoothstep(0.16, 0.42, slope));
  canopy *= smoothstep(650.0, 1300.0, dist) * (1.0 - smoothstep(uLines.y - 220.0, uLines.y + 120.0, vPos.y + (nMacro.r - 0.5) * 260.0));
  albedo = mix(albedo, vec3(0.022, 0.042, 0.022) * (0.6 + 0.8 * nMid.r), canopy * 0.94);
  float snowAt = vPos.y + (nMacro.g - 0.5) * uBiome.z;
  float snow = smoothstep(uLines.x, uLines.x + uBiome.y, snowAt) * (1.0 - smoothstep(0.38, 0.66, slope + (nMid.r - 0.5) * 0.2));
  // old snow lingers in the gullies, where the water stains run, and on the ledges between them
  snow = max(snow, HIGH * smoothstep(uLines.x + 15.0, uLines.x + 15.0 + uBiome.y, snowAt + (nMid.g - 0.5) * 40.0)
    * max(smoothstep(0.42, 0.22, streak) * steep, smoothstep(0.62, 0.8, nMid.b) * (1.0 - steep)) * (1.0 - smoothstep(0.62, 0.78, slope)));
  albedo = mix(albedo, vec3(0.80, 0.84, 0.90), snow);

  // --- the creek: its surface first, since the bed is seen through it
  vec3 Nw = vec3(0.0, 1.0, 0.0);
  float water = 0.0, depth = 0.0, riffle = 0.0, rel = 0.0, wet = 0.0, barRelief = 0.0;
  if (creek) {
    water = smoothstep(0.08 + footprint, -0.08 - footprint, shore) * level;
    // riffles every few channel widths, pools between them
    riffle = smoothstep(0.56, 0.74, textureLod(uNoise, vec2(fp.y / (14.0 * halfW + 60.0), 0.37), 1.0).r + 0.08 * (nFine.r - 0.5));
    rel = sat(-shore / max(halfW, 1.0));
    depth = WATER_DEPTH * (1.0 - (1.0 - rel) * (1.0 - rel)) * (1.0 - 0.6 * riffle) * (1.0 + 0.5 * outer);
    if (water > 0.0) {
      float flow = mix(0.45, 1.2, riffle), t = uTime;
      vec2 g = waveGrad(vec2(fp.x / 7.0, (fp.y - t * flow) / 21.0)) * vec2(1.0 / 7.0, 1.0 / 21.0) * 0.06;            // lazy swells drawn out along the current
      g += waveGrad(vec2(fp.x / 1.6 + 0.37, (fp.y - t * flow * 1.3) / 1.2)) * vec2(1.0 / 1.6, 1.0 / 1.2) * mix(0.006, 0.03, riffle);   // chop
      if (riffle > 0.0) g += waveGrad(vec2(fp.x / 1.7 + 0.71, fp.y / 0.9 + 0.05 * t)) * vec2(1.0 / 1.7, 1.0 / 0.9) * 0.008 * riffle;   // standing waves across a riffle
      g *= 1.0 - 0.75 * smoothstep(0.1, 1.0, footprint);
      g /= 1.0 + 2.5 * length(g);
      vec2 gw = g.x * side + g.y * down;
      Nw = normalize(vec3(-gw.x, 1.0, -gw.y));
    }
    wet = smoothstep(0.8, -0.1, shore) * banks;
    // gravel along the water: a narrow strip in one place, a wide bar in the next and on the inside of a bend,
    // grass down to the water elsewhere; bare earth where the current cuts the outside of a bend
    // how wide the bar is changes slowly down the creek; its outline wanders the same way in every direction.
    // A lookup along one line is read at a fixed level: left to the filtering, the level would jump between
    // pixels and the bar's edge would come out as a saw.
    float along = textureLod(uNoise, vec2(fp.y / 70.0, 0.63), 3.0).g;
    float spill = BAR_WIDTH * (0.2 + 2.0 * smoothstep(0.35, 0.65, along)) * (1.0 + 1.6 * inner) * (1.0 - 0.85 * outer);
    spill = min(spill, 9.0) + (nMid.b - 0.5) * 1.6 + (nFine.r - 0.5) * 0.5;
    float onBar = max(smoothstep(spill + 0.35, spill - 0.35, shore) * banks, water);
    float cut = smoothstep(spill + 1.4, spill + 0.2, shore) * (1.0 - onBar) * outer * banks;
    vec2 q = p + Nw.xz * depth * 0.5 * water;               // the bed is seen through the ripples
    float bigFade = (1.0 - smoothstep(0.035, 0.1, footprint)) * step(0.001, onBar), smallFade = 1.0 - smoothstep(0.014, 0.04, footprint);
    vec3 far = mix(SAND, STONE_MEAN, 0.65) * (0.82 + 0.36 * nFine.b);
    vec3 bar = far;
    if (bigFade > 0.0) {   // stones are worked out only where there is gravel close enough to show them
      vec2 big = pebbles(TURN * q / 0.4, 0.78);
      vec3 sand = SAND * (0.85 + 0.3 * nFine.r);
      vec3 near2 = sand;
      if (smallFade > 0.0) {
        vec2 small = pebbles(TURN * q / 0.14 + 7.3, 0.85);
        near2 = mix(sand, stoneTone(small.y) * (0.6 + 0.4 * small.x), smoothstep(0.0, 0.3, small.x) * smallFade);
        barRelief = small.x * 0.3 * smallFade;
      } else near2 = mix(sand, STONE_MEAN, 0.45 * (1.0 - smallFade));
      near2 = mix(near2, stoneTone(big.y) * (0.55 + 0.45 * big.x), smoothstep(0.0, 0.2, big.x));
      barRelief = max(barRelief, big.x) * bigFade;
      bar = mix(far, near2, bigFade);
    }
    albedo = mix(albedo, CUT_EARTH * (0.7 + 0.6 * nFine.r), cut * 0.9);
    albedo = mix(albedo, bar, onBar);
    albedo = mix(albedo, albedo * WET_TINT, wet);
    barRelief *= onBar;
  }

  // --- the tarn past the ring: still water inside the same outline the flight uses, a beach of pale gravel
  float tarn = 0.0;
  if (uLake.z > 0.0) {
    vec2 ld = (p - uLake.xy) / uLake.zw;
    float la = atan(ld.y, ld.x);
    float edge = (length(ld) - 1.0 - 0.08 * sin(3.0 * la + uLakeB.x) - 0.05 * sin(5.0 * la + uLakeB.y)) * min(uLake.z, uLake.w);
    edge += (nMid.r - 0.5) * 1.2 + (nFine.g - 0.5) * 0.3;
    if (edge < 7.0) {
      float beach = smoothstep(4.5 + 2.5 * nMid.b, 1.0, edge), damp = smoothstep(1.4, -0.1, edge);
      albedo = mix(albedo, mix(SAND, STONE_MEAN, 0.55) * (0.8 + 0.4 * nFine.b), beach * 0.85);
      albedo = mix(albedo, albedo * WET_TINT, damp);
      wet = max(wet, damp);
      float lw = smoothstep(0.08 + footprint, -0.08 - footprint, edge);
      if (lw > water) {
        water = lw; tarn = 1.0; riffle = 0.0; fp = TURN * p;
        rel = sat(-edge / 22.0);
        depth = 0.3 + 4.5 * rel;
        // only a breath of wind on it: long low swells and a fine cat's-paw
        vec2 g = waveGrad(p / 6.0 + vec2(0.0, uTime * 0.05)) * (0.03 / 6.0) + waveGrad(TURN * p / 1.4 + vec2(uTime * 0.11, 0.3)) * (0.012 / 1.4);
        g *= 1.0 - 0.75 * smoothstep(0.1, 1.0, footprint);
        Nw = normalize(vec3(-g.x, 1.0, -g.y));
      }
    }
  }

  // --- landing zone: mown grass and a painted ring
  float inside = smoothstep(uLZ.z + 0.5, uLZ.z - 1.5, dl);
  albedo = mix(albedo, MOWN * (0.8 + 0.4 * nFine.g), inside * 0.8);

  // --- light
  // Relief finer than a pixel is already faded out; cracks are cut into the rock.
  float relief = nMid.r * 0.6 * midFade * mix(0.5, 1.8, rock) - 0.3 * crack * rock + (nFine.b * mix(0.1, 0.24, rock) + nFine.r * 0.1) * fineFade;
  relief += 0.12 * sqrt(clamp(stone.x * 4.0, 0.0, 1.0)) * stoneFade * smoothstep(0.09, 0.2, slope) * (1.0 - rock) * (1.0 - bank);
  relief += 0.07 * barRelief;
  vec3 N = bump(N0, vPos, relief, mix(0.9, 1.4, rock) * (1.0 - snow * 0.7));
  vec2 luv = (p - uLightmapRect.xy) * uLightmapRect.zw;
  vec2 lm = vec2(1.0);
  if (luv.x > 0.0 && luv.x < 1.0 && luv.y > 0.0 && luv.y < 1.0) lm = texture(uLightmap, luv).rg;
  float treeSun = smoothstep(0.28, 0.72, lm.r + (nFine.g - 0.5) * 0.7 * (1.0 - abs(lm.r * 2.0 - 1.0)));

  // the glider's own shadow
  vec2 qs = p - uShadow.xy;
  float cs = cos(uShadow.z), sn = sin(uShadow.z);
  vec2 l = vec2(qs.x * cs - qs.y * sn, qs.x * sn + qs.y * cs);
  float ax = abs(l.x);
  float sd = max(max(l.y - (1.5 - 0.62 * ax), (-1.05 + 0.1 * ax) - l.y), ax - 4.3);
  float own = smoothstep(uShadow.w, -uShadow.w, sd) * uShadowStrength;

  float sunVis = vLight.r * treeSun * (1.0 - own);
  float ndl = max(dot(N, uSun), 0.0);
  vec3 direct = uSunColor * ndl * sunVis;
  vec3 ambient = uAmbient * (0.55 + 0.45 * N.y) * (0.22 + 0.78 * vLight.g) * (0.5 + 0.5 * lm.g) * (1.0 - 0.35 * own);
  vec3 bounce = uSunColor * vec3(0.060, 0.052, 0.042) * (1.3 - N.y) * (0.4 + 0.6 * vLight.g);
  vec3 c = albedo * (direct + ambient + bounce);
  // wet stones just above the waterline catch the sun
  c += uSunColor * pow(max(dot(reflect(-uSun, N), V), 0.0), 40.0) * 0.18 * wet * (1.0 - water) * sunVis;

  // --- water
  if (water > 0.0) {
    float cosV = max(dot(Nw, V), 0.04);
    float path = depth * (1.0 + 1.0 / cosV);                           // down to the bed and back up
    vec3 T = exp(-WATER_ABSORB * path);
    float caustic = smoothstep(0.72, 0.95, texture(uNoise, vec2(fp.x / 1.3, (fp.y - uTime * 0.5) / 1.5) + Nw.xz * 0.3).b) * (1.0 - smoothstep(0.15, 0.8, depth)) * fineFade;
    vec3 under = c * (1.0 + 0.7 * caustic * sunVis) * T + WATER_SCATTER * (uSunColor * 0.3 * sunVis + uAmbient * 0.8) * (1.0 - T);
    vec3 R = reflect(-V, Nw);
    // low reflections show the banks, trees and walls rather than the sky
    float open = smoothstep(0.05, 0.42, R.y + (nMid.g - 0.5) * 0.1) * (0.35 + 0.65 * vLight.g);
    vec3 bankC = mix(BANK_REFL, vec3(0.15, 0.15, 0.145), tarn * 0.7) * (uAmbient * 0.9 + uSunColor * 0.12);
    vec3 refl = mix(bankC, skyGradient(R), open);
    refl = mix(refl, bankC, (1.0 - smoothstep(0.0, 0.35, rel)) * 0.45);
    float fres = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
    vec3 wc = mix(under, refl, fres);
    // white water: streaks drawn out by the current in the riffles, a seam along the shore
    float fn = texture(uNoise, vec2(fp.x / 2.4 + 0.2, (fp.y - uTime * 1.6) / 6.5)).g * 0.6 + texture(uNoise, vec2(fp.x / 0.9, (fp.y - uTime * 2.1) / 2.6) + 0.5).r * 0.4;
    float foam = smoothstep(0.6, 0.8, fn + 0.1 * (1.0 - rel)) * riffle * 0.75 * (1.0 - 0.5 * smoothstep(0.05, 0.4, footprint));
    foam += smoothstep(0.2, 0.0, rel) * smoothstep(0.56, 0.7, fn) * 0.3 * riffle;
    wc = mix(wc, vec3(0.82, 0.86, 0.86) * (uSunColor * 0.3 * sunVis + uAmbient * 0.7), sat(foam));
    wc += uSunColor * pow(max(dot(reflect(-uSun, Nw), V), 0.0), 300.0) * sunVis * 2.5 * (1.0 - sat(foam));
    c = mix(c, wc, water);
  }

  // --- the ring
  float w = 0.5 + dist * 0.0055;
  float ring = smoothstep(w, w * 0.4, abs(dl - (uLZ.z - w)));
  float mark = max(smoothstep(w * 0.7, w * 0.25, abs(dl - uLZ.z * 0.5)) * 0.75, smoothstep(1.3 + w, 0.8 + w * 0.5, dl));
  float gold = max(ring, mark * inside);
  vec3 paint = vec3(1.0, 0.70, 0.085);
  c = mix(c, paint * (direct * 0.28 + ambient * 0.55 + 0.34 + 0.16 * uLZ.w), gold);

  // --- the camp's drop zone: a dashed white circle, a red inner ring and a red cross laid out in the grass
  if (uCamp.z > 0.0) {
    vec2 qc = p - uCamp.xy;
    float dc = length(qc), wc = 0.35 + dist * 0.004;
    float dash = step(0.45, fract(atan(qc.y, qc.x) * 24.0 / 6.2832));
    float white = smoothstep(wc, wc * 0.4, abs(dc - uCamp.z)) * dash;
    float red = smoothstep(wc, wc * 0.4, abs(dc - uCamp.z * 0.45));
    red = max(red, smoothstep(wc, wc * 0.4, min(abs(qc.x), abs(qc.y))) * step(dc, uCamp.z * 0.3));
    vec3 lightC = direct * 0.3 + ambient * 0.6 + 0.3;
    c = mix(c, vec3(0.85, 0.85, 0.82) * lightC, white);
    c = mix(c, vec3(0.75, 0.07, 0.04) * lightC, red);
  }

  float k; vec3 add;
  airTerms(vPos, k, add);
  outColor = vec4(tonemap(c * k + add), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Sky

export const SKY_VS = HEAD + `
layout(location=0) in vec2 aPos;
out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 1.0, 1.0); }
`;

export const SKY_FS = HEAD + COMMON + `
in vec2 vNdc;
uniform vec3 uCamR;
uniform vec3 uCamU;
uniform vec3 uCamF;
uniform sampler2D uNoise;
uniform float uTime;
out vec4 outColor;
void main() {
  vec3 d = normalize(uCamF + vNdc.x * uCamR + vNdc.y * uCamU);
  vec3 c = skyGradient(d);
  float s = dot(d, uSun);
  c += uSunColor * 5.0 * smoothstep(0.99988, 0.99996, s);
  // fair-weather cloud, thin and high
  vec2 cuv = d.xz / (max(d.y, 0.0) + 0.16);
  float n = texture(uNoise, cuv * 0.085 + uTime * vec2(0.0005, 0.00017)).r * 0.6 + texture(uNoise, cuv * 0.27 + vec2(0.37, 0.11)).g * 0.4;
  float cover = smoothstep(0.53, 0.72, n) * smoothstep(0.015, 0.14, d.y);
  vec3 cloud = mix(uHorizon * 1.05, vec3(0.93) + uSunColor * 0.06, smoothstep(0.55, 0.85, n));
  c = mix(c, cloud, cover * 0.78);
  if (d.y < 0.0) c = mix(c, uHorizon, sat(-d.y * 6.0));
  outColor = vec4(tonemap(c), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Trees: a real trunk and a crown made of foliage clumps that turn to face the eye.

const TREE_INSTANCE = `
layout(location=4) in vec4 iA;         // x, y, z, yaw
layout(location=5) in vec4 iB;         // height, crown radius, tint, sun on the crown
layout(location=6) in vec4 iC;         // crown base (fraction of height), sun at the foot, type, trunk radius
`;

export const TRUNK_VS = HEAD + COMMON + TREE_INSTANCE + `
layout(location=0) in vec2 aRing;      // angle, fraction of height
uniform mat4 uViewProj;
out vec3 vNormal;
out vec4 vBark;                        // around, up, fraction of height, type
out vec4 vShade;                       // sun, ambient, tint, -
out vec4 vAir;
void main() {
  float t = aRing.y, H = iB.x, a = aRing.x + iA.w;
  float r = iC.w * (1.0 - 0.72 * t) * (1.0 + 0.4 * exp(-t / 0.035)) * (1.0 - smoothstep(0.84, 1.0, t));
  vec3 radial = vec3(cos(a), 0.0, sin(a));
  vec3 pos = iA.xyz + radial * r + vec3(0.0, t * H, 0.0);
  vNormal = normalize(radial + vec3(0.0, 0.5 * exp(-t / 0.035), 0.0));
  vBark = vec4(aRing.x * iC.w, t * H, t, iC.z);
  float up = smoothstep(0.03, max(iC.x, 0.08), t);
  vShade = vec4(mix(iC.y * 0.8, iB.w, up), mix(0.42 + 0.3 * iC.y, 0.75, up), iB.z, 0.0);
  float k; vec3 add;
  airTerms(pos, k, add);
  vAir = vec4(add, k);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const TRUNK_FS = HEAD + COMMON + `
in vec3 vNormal;
in vec4 vBark;
in vec4 vShade;
in vec4 vAir;
uniform sampler2D uNoise;
out vec4 outColor;
void main() {
  vec3 N = normalize(vNormal);
  float fibre = texture(uNoise, vec2(vBark.x * 0.42, vBark.y * 0.021)).r;
  float furrow = texture(uNoise, vec2(vBark.x * 1.45, vBark.y * 0.075)).b;
  float grain = texture(uNoise, vec2(vBark.x * 3.1, vBark.y * 0.9)).a;
  float giant = step(vBark.w, 0.5);
  vec3 base = mix(vec3(0.085, 0.068, 0.055), vec3(0.185, 0.078, 0.040), giant);
  vec3 ridge = mix(vec3(0.165, 0.145, 0.125), vec3(0.315, 0.155, 0.082), giant);
  vec3 albedo = mix(base, ridge, smoothstep(0.42, 0.7, fibre));
  albedo *= (1.0 - 0.62 * smoothstep(0.72, 0.95, furrow)) * (0.82 + 0.36 * grain) * (0.86 + 0.28 * vShade.z);
  // moss and soot low on the trunk
  albedo = mix(albedo, albedo * vec3(0.5, 0.52, 0.42), (1.0 - smoothstep(0.0, 0.07, vBark.z)) * 0.6);
  if (abs(vShade.w) > 0.5 && vBark.w > 1.5) {
    // a granite lintel (a log of kind 2; standing trunks carry their type here instead): grey stone, no bark
    // the same speckle as the boulders, the same in every direction, so it reads as stone and not as wood grain
    vec4 n = texture(uNoise, vBark.xy * 0.21 + 0.4), g = texture(uNoise, vBark.xy * 1.3 + 0.7);
    albedo = mix(vec3(0.15, 0.15, 0.155), vec3(0.25, 0.23, 0.2), smoothstep(0.3, 0.7, n.r)) * (0.72 + 0.56 * g.a);
    albedo = mix(albedo, vec3(0.075, 0.08, 0.07), smoothstep(0.6, 0.8, n.g) * 0.6);
    fibre = 0.5; furrow = 0.5;   // and no bark furrows in its faces
  } else if (vShade.w > 0.5) {
    // the broken end of a fallen log: growth rings in pale heartwood, darkened by weather
    float ring = smoothstep(0.35, 0.65, fract(vBark.x * 2.2 + 0.6 * fibre));
    albedo = mix(vec3(0.20, 0.12, 0.07), vec3(0.30, 0.19, 0.11), ring) * (0.75 + 0.5 * grain);
    albedo = mix(albedo, base, smoothstep(0.82, 1.0, vBark.z));
  } else if (vShade.w < -0.5) {
    // a log on the ground: moss along its top, grey weathering where the bark has gone
    albedo = mix(albedo, vec3(0.16, 0.15, 0.13) * (0.8 + 0.4 * grain), smoothstep(0.55, 0.8, fibre * 0.6 + vShade.z * 0.6) * 0.7);
    albedo = mix(albedo, vec3(0.07, 0.10, 0.03) * (0.7 + 0.6 * grain), smoothstep(0.45, 0.9, N.y + 0.3 * (furrow - 0.5)) * 0.55);
  }
  N = normalize(N + vec3(fibre - 0.5, 0.0, furrow - 0.5) * 0.5);
  float ndl = max(dot(N, uSun), 0.0);
  vec3 c = albedo * (uSunColor * ndl * vShade.x + uAmbient * vShade.y * (0.55 + 0.45 * N.y + 0.25));
  outColor = vec4(tonemap(c * vAir.a + vAir.rgb), 1.0);
}
`;

export const CROWN_VS = HEAD + COMMON + TREE_INSTANCE + `
layout(location=0) in vec3 aOffset;    // across (crown radii), along the crown 0..1, across
layout(location=1) in vec2 aCorner;
layout(location=2) in vec4 aSprite;    // half-size (crown radii), aspect, atlas cell, random
uniform mat4 uViewProj;
out vec2 vUV;
out vec2 vLocal;
out vec4 vLit;                         // sun along the sprite's right, up and towards the eye; crown shading
out vec4 vShade;                       // ambient, sun, -, -
out vec3 vAlbedo;
out vec4 vAir;
void main() {
  float cy = cos(iA.w), sy = sin(iA.w);
  vec2 off = vec2(aOffset.x * cy - aOffset.z * sy, aOffset.x * sy + aOffset.z * cy);
  float H = iB.x, rC = iB.y, cb = iC.x;
  vec3 centre = iA.xyz + vec3(off.x * rC, (cb + aOffset.y * (1.0 - cb)) * H, off.y * rC);
  vec3 toEye = uEye - centre;
  float dist = length(toEye);
  toEye /= dist;
  vec3 right = normalize(vec3(-toEye.z, 0.0, toEye.x) + vec3(1e-5, 0.0, 0.0));
  vec3 up = cross(right, toEye);
  float halfSize = aSprite.x * rC;
  vec3 pos = centre + right * (aCorner.x * halfSize) + up * (aCorner.y * halfSize * aSprite.y);
  gl_Position = uViewProj * vec4(pos, 1.0);

  float cell = aSprite.z, flip = aSprite.w > 0.5 ? 1.0 : -1.0;
  vLocal = vec2(aCorner.x * flip, -aCorner.y);
  vUV = vec2(mod(cell, 2.0), floor(cell / 2.0)) * 0.5 + (vLocal * 0.5 + 0.5) * 0.5;

  vec3 crownN = normalize(vec3(off.x, 0.35 + 0.9 * (aOffset.y - 0.45), off.y));
  float wrap = sat((dot(crownN, uSun) + 0.4) / 1.4);
  float rho = length(aOffset.xz);
  float ao = (0.42 + 0.58 * smoothstep(0.0, 0.55, rho)) * (0.55 + 0.45 * aOffset.y);
  vLit = vec4(dot(uSun, right), dot(uSun, up), dot(uSun, toEye), wrap);
  vShade = vec4(ao, mix(iC.y * 0.85, iB.w, smoothstep(0.0, 0.45, aOffset.y)), 0.0, 0.0);
  vec3 green = iC.z < 0.5 ? vec3(0.048, 0.088, 0.032) : iC.z < 1.5 ? vec3(0.034, 0.070, 0.034) : vec3(0.055, 0.100, 0.036);
  vAlbedo = green * (0.8 + 0.45 * iB.z) * (0.88 + 0.24 * aSprite.w);
  float k; vec3 add;
  airTerms(centre, k, add);
  vAir = vec4(add, k);
}
`;

export const CROWN_FS = HEAD + COMMON + `
in vec2 vUV;
in vec2 vLocal;
in vec4 vLit;
in vec4 vShade;
in vec3 vAlbedo;
in vec4 vAir;
uniform sampler2D uFoliage;            // albedo variation, light from above, depth; premultiplied
uniform float uCoverage;
out vec4 outColor;
void main() {
  vec4 t = texture(uFoliage, vUV);
  if (t.a < 0.32) discard;
  vec3 d = t.rgb / t.a;
  vec3 n = normalize(vec3(vLocal.x * 0.85, 0.25 - vLocal.y * 0.85, 0.7));
  float nl = n.x * vLit.x + n.y * vLit.y + n.z * vLit.z;
  float diffuse = mix(vLit.w, sat(nl * 0.6 + 0.4), 0.5) * (0.45 + 1.0 * d.g) * (0.55 + 0.45 * d.b);
  float through = pow(sat(-vLit.z), 2.0) * (1.0 - 0.7 * d.b) * 0.55;
  vec3 albedo = vAlbedo * (0.5 + 0.8 * d.r);
  vec3 c = albedo * (uSunColor * diffuse * vShade.y + uAmbient * vShade.x * (0.3 + 0.7 * d.b) * (0.7 + 0.5 * d.g));
  c += albedo * uSunColor * vec3(1.15, 1.25, 0.45) * through * vShade.y;
  float a = uCoverage > 0.5 ? sat((t.a - 0.32) / max(fwidth(t.a), 0.03) + 0.5) : 1.0;
  outColor = vec4(tonemap(c * vAir.a + vAir.rgb), a);
}
`;

// ---------------------------------------------------------------------------------------------
// Ground cover: granite boulders, fallen logs and the undergrowth. Each is drawn out to uReach and
// shrinks away over the last part of that distance.

export const ROCK_VS = HEAD + COMMON + `
layout(location=0) in vec3 aDir;       // a point on the unit sphere
layout(location=4) in vec4 iA;         // x, base y, z, yaw
layout(location=5) in vec4 iB;         // radius, height above the base, sun, sky
uniform mat4 uViewProj;
uniform float uReach;
out vec3 vPos;
out vec3 vShape;                       // the lump before scaling: y runs from the buried underside to the top
out vec2 vLight;
out vec4 vAir;
void main() {
  float seed = fract(iA.w * 7.31);
  vec3 d = aDir;
  float lump = 0.11 * sin(dot(d, vec3(3.1, 1.7, 2.3)) * 1.6 + seed * 6.283)
             + 0.07 * sin(dot(d, vec3(-1.9, 2.8, 1.1)) * 2.7 + seed * 19.0)
             + 0.04 * sin(dot(d, vec3(2.2, -2.5, 3.3)) * 4.1 + seed * 37.0);
  vec3 q = d * (1.0 + lump);
  q.y = q.y > 0.0 ? q.y : q.y * 0.45;
  q.xz *= vec2(1.0 + 0.14 * sin(seed * 40.0), 1.0 - 0.12 * sin(seed * 23.0));
  float grow = 1.0 - smoothstep(0.8 * uReach, uReach, distance(iA.xz, uEye.xz));
  float c = cos(iA.w), s = sin(iA.w);
  vec3 local = vec3(q.x * iB.x, q.y * iB.y, q.z * iB.x) * grow;
  vec3 pos = iA.xyz + vec3(local.x * c - local.z * s, local.y, local.x * s + local.z * c);
  vPos = pos; vShape = q; vLight = iB.zw;
  float k; vec3 add;
  airTerms(pos, k, add);
  vAir = vec4(add, k);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const ROCK_FS = HEAD + COMMON + `
in vec3 vPos;
in vec3 vShape;
in vec2 vLight;
in vec4 vAir;
uniform sampler2D uNoise;
out vec4 outColor;
void main() {
  // flat faces: split granite rather than river-rounded stone
  vec3 N = normalize(cross(dFdx(vPos), dFdy(vPos)));
  if (dot(N, uEye - vPos) < 0.0) N = -N;
  vec3 w = N * N; w /= w.x + w.y + w.z;
  vec4 n = w.x * texture(uNoise, vPos.zy * 0.21) + w.y * texture(uNoise, vPos.xz * 0.21) + w.z * texture(uNoise, vPos.xy * 0.21);
  vec4 g = w.x * texture(uNoise, vPos.zy * 1.3) + w.y * texture(uNoise, vPos.xz * 1.3) + w.z * texture(uNoise, vPos.xy * 1.3);
  vec3 albedo = mix(vec3(0.15, 0.15, 0.155), vec3(0.25, 0.23, 0.2), smoothstep(0.3, 0.7, n.r));
  albedo *= 0.72 + 0.56 * g.a;
  albedo = mix(albedo, vec3(0.075, 0.08, 0.07), smoothstep(0.6, 0.8, n.g) * 0.6);                                   // black lichen
  albedo = mix(albedo, vec3(0.20, 0.23, 0.09), smoothstep(0.5, 0.75, n.b) * smoothstep(0.35, 0.9, N.y) * 0.45);      // moss on top
  float foot = smoothstep(-0.25, 0.4, vShape.y);
  albedo *= mix(0.55, 1.0, foot);
  float ndl = max(dot(N, uSun), 0.0);
  vec3 c = albedo * (uSunColor * ndl * vLight.x
         + uAmbient * (0.55 + 0.45 * N.y) * (0.3 + 0.7 * vLight.y) * (0.45 + 0.55 * foot)
         + uSunColor * vec3(0.05, 0.045, 0.035) * (1.25 - N.y) * (0.4 + 0.6 * vLight.y));
  outColor = vec4(tonemap(c * vAir.a + vAir.rgb), 1.0);
}
`;

// Fallen logs share the trunk's fragment shader.
export const LOG_VS = HEAD + COMMON + `
layout(location=0) in vec4 aRing;      // angle, along the log (-1..1), share of the radius, cut end (1) or bark (0)
layout(location=4) in vec4 iA;         // x, y, z (middle of the axis), yaw
layout(location=5) in vec4 iB;         // length, radius, pitch, kind (0 sequoia, 1 pine)
layout(location=6) in vec4 iC;         // sun, sky, tint, -
uniform mat4 uViewProj;
uniform float uReach;
out vec3 vNormal;
out vec4 vBark;
out vec4 vShade;
out vec4 vAir;
void main() {
  float cy = cos(iA.w), sy = sin(iA.w), cp = cos(iB.z), sp = sin(iB.z);
  vec3 along = vec3(cy * cp, sp, sy * cp), across = vec3(-sy, 0.0, cy), up = cross(along, across);
  if (up.y < 0.0) up = -up;
  float a = aRing.x, t = aRing.y;
  float grow = 1.0 - smoothstep(0.8 * uReach, uReach, distance(iA.xz, uEye.xz));
  // a pine narrows towards its top; a sequoia hardly at all. Neither is quite round.
  float kind = min(iB.w, 1.0), stone = step(1.5, iB.w);
  float rad = iB.y * grow * mix(1.0, 0.72 - 0.08 * t, kind) * (1.0 + 0.07 * sin(a * 3.0 + iA.w * 5.0)) * (1.0 + 0.1 * (1.0 - kind) * smoothstep(0.7, 1.0, -t));
  // a stone lintel is squared off
  rad *= mix(1.0, pow(pow(abs(cos(a)), 4.0) + pow(abs(sin(a)), 4.0), -0.25), stone);
  vec3 radial = across * cos(a) + up * sin(a);
  vec3 pos = iA.xyz + along * (t * iB.x * 0.5 * grow) + radial * rad * aRing.z;
  vNormal = aRing.w > 0.5 ? along * sign(t) : radial;
  vBark = vec4(aRing.w > 0.5 ? aRing.z * iB.y : a * iB.y, t * iB.x * 0.5, aRing.w > 0.5 ? aRing.z : 1.0, iB.w);
  float under = 0.5 - 0.5 * sin(a);
  vShade = vec4(iC.x * (1.0 - 0.8 * under * under), (0.45 + 0.4 * iC.y) * (1.0 - 0.55 * under), iC.z, aRing.w > 0.5 ? 1.0 : -1.0);
  float k; vec3 add;
  airTerms(pos, k, add);
  vAir = vec4(add, k);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const PLANT_VS = HEAD + COMMON + `
layout(location=0) in vec4 aCard;      // card 0..5, across (-1..1), up (0..1), -
layout(location=4) in vec4 iA;         // x, y, z, seed
layout(location=5) in vec4 iB;         // size, kind (fern, shrub, grass, flowers), sun, sky
uniform mat4 uViewProj;
uniform float uReach;
uniform float uTime;
out vec2 vUV;
out vec3 vTone;                        // sun, sky, height up the plant
out vec4 vAir;
void main() {
  float kind = iB.y, size = iB.x, card = aCard.x, u = aCard.y, v = aCard.z, seed = iA.w;
  float grow = 1.0 - smoothstep(0.7 * uReach, uReach, distance(iA.xyz, uEye));
  float a = card * 1.0472 + seed * 6.283;
  vec3 outward = vec3(cos(a), 0.0, sin(a)), across = vec3(-sin(a), 0.0, cos(a)), up = vec3(0.0, 1.0, 0.0);
  vec3 p;
  if (kind < 0.5) {
    // bracken: six fronds arching out of the crown
    float tilt = 0.9 + 0.3 * fract(seed * 13.7 + card * 0.37), len = size * (0.8 + 0.4 * fract(seed * 7.1 + card * 0.61));
    p = (outward * sin(tilt) + up * cos(tilt)) * v * len + across * u * len * 0.34 - up * v * v * len * 0.3;
  } else {
    // three upright cards through the middle, three leaning out around them
    float lean = card < 2.5 ? 0.0 : 0.55, h = size * (kind < 1.5 ? 1.05 : 1.35);
    p = across * u * size * (card < 2.5 ? 1.0 : 0.75) + (outward * sin(lean) + up * cos(lean)) * v * h * (card < 2.5 ? 1.0 : 0.85) + outward * size * 0.3 * step(2.5, card);
  }
  p.xz += vec2(0.8, 0.6) * v * v * size * 0.07 * sin(uTime * 1.7 + seed * 40.0 + iA.x * 0.13);
  vec3 pos = iA.xyz + p * grow;
  vUV = vec2(mod(kind, 2.0), floor(kind / 2.0)) * 0.5 + vec2(u * 0.5 + 0.5, 1.0 - v) * 0.5;
  vTone = vec3(iB.z, iB.w, v);
  float k; vec3 add;
  airTerms(pos, k, add);
  vAir = vec4(add, k);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const PLANT_FS = HEAD + COMMON + `
in vec2 vUV;
in vec3 vTone;
in vec4 vAir;
uniform sampler2D uPlants;             // colour, premultiplied
uniform float uCoverage;
out vec4 outColor;
void main() {
  vec4 t = texture(uPlants, vUV);
  // Thin leaves thin out further in each smaller mip; their coverage is raised to match, so a plant keeps its body far off.
  vec2 du = dFdx(vUV * 512.0), dv = dFdy(vUV * 512.0);
  float lod = max(0.0, 0.5 * log2(max(dot(du, du), dot(dv, dv))));
  vec3 albedo = pow(t.rgb / max(t.a, 0.004), vec3(2.2));
  t.a = min(1.0, t.a * (1.0 + 0.28 * lod));
  if (t.a < 0.35) discard;
  float up = vTone.z;
  vec3 c = albedo * (uSunColor * vTone.x * (0.32 + 0.4 * up) + uAmbient * (0.3 + 0.7 * vTone.y) * (0.45 + 0.55 * up));
  float a = uCoverage > 0.5 ? sat((t.a - 0.35) / max(fwidth(t.a), 0.03) + 0.5) : 1.0;
  outColor = vec4(tonemap(c * vAir.a + vAir.rgb), a);
}
`;

// ---------------------------------------------------------------------------------------------
// The glider around the pilot: control bar, gloves, and the nose of the wing overhead.

export const FRAME_VS = HEAD + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aMat;       // material, u, v
uniform vec4 uProj;                    // x scale, y scale, depth a, depth b
uniform vec4 uPose;                    // shift x, y, z; roll
uniform float uStretch;                // 1, or more on a tall screen to lift the wing out of the view
out vec3 vNormal;
out vec3 vView;
out vec3 vMat;
void main() {
  float c = cos(uPose.w), s = sin(uPose.w);
  vec3 p = vec3(aPos.x, aPos.y * uStretch, aPos.z) + uPose.xyz;
  p = vec3(p.x * c + p.y * s, -p.x * s + p.y * c, p.z);
  vNormal = vec3(aNormal.x * c + aNormal.y * s, -aNormal.x * s + aNormal.y * c, aNormal.z);
  vView = p; vMat = aMat;
  gl_Position = vec4(p.x * uProj.x, p.y * uProj.y, p.z * uProj.z + uProj.w, p.z);
}
`;

export const FRAME_FS = HEAD + `
in vec3 vNormal;
in vec3 vView;
in vec3 vMat;
uniform vec3 uSunView;                 // sun direction in the eye's frame
uniform vec3 uSunColor;
uniform vec3 uAmbient;
uniform float uExposure;
uniform float uShade;                  // 0 in tree or cliff shadow, 1 in the sun
out vec4 outColor;
void main() {
  vec3 N = normalize(vNormal), V = normalize(-vView);
  if (dot(N, V) < 0.0) N = -N;
  float m = vMat.x;
  vec3 albedo; float gloss = 0.0;
  if (m < 0.5) { albedo = vec3(0.30, 0.31, 0.33); gloss = 0.9; }                       // alloy tube
  else if (m < 1.5) { albedo = vec3(0.022, 0.022, 0.026); gloss = 0.15; }              // grip and glove
  else if (m < 2.5) {                                                                  // sail, seen from below
    float panel = step(0.72, vMat.y), rib = 1.0 - 0.25 * smoothstep(0.035, 0.0, abs(fract(vMat.y * 7.0) - 0.5) - 0.44);
    albedo = mix(vec3(0.62, 0.61, 0.57), vec3(0.62, 0.15, 0.045), panel) * rib;
    albedo = mix(albedo, vec3(0.05, 0.05, 0.06), step(vMat.z, 0.045));
  } else if (m < 3.5) { albedo = vec3(0.028, 0.040, 0.062); }                           // sleeve
  else { albedo = vec3(0.30, 0.31, 0.33); gloss = 0.5; }                               // wire
  float ndl = max(dot(N, uSunView), 0.0);
  vec3 c = albedo * (uSunColor * ndl * uShade + uAmbient * (0.75 + 0.25 * N.y));
  if (m > 1.5 && m < 2.5) c = albedo * (uSunColor * (0.16 + 0.22 * uShade) + uAmbient * 0.5);    // light through the cloth
  vec3 Hh = normalize(uSunView + V);
  c += uSunColor * gloss * 0.35 * pow(max(dot(N, Hh), 0.0), 48.0) * uShade;
  c *= uExposure;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  outColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Rising air made visible: birds circling in each thermal, and seed fluff and insects carried up in it.

export const BIRD_VS = HEAD + COMMON + `
layout(location=0) in vec3 aWing;      // across the span (-1..1), along the body, share of the way out to the tip
layout(location=4) in vec4 iA;         // the thermal's middle x, its foot y, z; radius of the circle
layout(location=5) in vec4 iB;         // phase, direction of the turn, height above the foot, span
uniform mat4 uViewProj;
uniform float uTime;
out vec4 vAir;
out float vSun;
void main() {
  float dir = iB.y, a = iB.x + dir * uTime * 10.5 / iA.w;
  vec3 centre = vec3(iA.x + cos(a) * iA.w, iA.y + iB.z + 2.5 * sin(uTime * 0.23 + iB.x * 3.0), iA.z + sin(a) * iA.w);
  vec3 fwd = normalize(vec3(-sin(a), 0.0, cos(a)) * dir);
  vec3 inward = normalize(vec3(iA.x - centre.x, 0.0, iA.z - centre.z));
  vec3 up = normalize(vec3(0.0, 1.0, 0.0) + inward * 0.45);
  vec3 right = normalize(cross(up, fwd));
  // soaring birds hardly flap: now and then a few beats
  float beat = smoothstep(0.8, 0.95, sin(uTime * 0.5 + iB.x * 7.0)) * sin(uTime * 13.0 + iB.x * 5.0);
  float dist = distance(centre, uEye), span = iB.w * max(1.0, dist / 260.0);
  float lift = aWing.z * (0.1 + 0.45 * beat);
  vec3 pos = centre + (right * aWing.x + fwd * aWing.y + up * lift) * 0.5 * span;
  vSun = max(dot(up, uSun), 0.0);
  float k; vec3 add;
  airTerms(pos, k, add);
  vAir = vec4(add, k);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const BIRD_FS = HEAD + COMMON + `
in vec4 vAir;
in float vSun;
out vec4 outColor;
void main() {
  vec3 c = vec3(0.035, 0.03, 0.028) * (uAmbient + uSunColor * 0.25 * vSun);
  outColor = vec4(tonemap(c * vAir.a + vAir.rgb), 1.0);
}
`;

export const MOTE_VS = HEAD + COMMON + `
uniform mat4 uViewProj;
uniform vec4 uThermal;                 // x, foot y, z, radius
uniform float uTop;
uniform float uTime;
uniform float uPixels;                 // pixels across one radian of view, about
out float vAlpha;
out vec4 vAir;
float hash(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  float id = float(gl_VertexID);
  float h1 = hash(id * 1.37 + 0.1), h2 = hash(id * 2.71 + 3.3), h3 = hash(id * 0.91 + 7.7), h4 = hash(id * 5.13 + 1.9);
  float span = max(uTop - uThermal.y, 10.0);
  float rise = fract(h3 + uTime * (1.6 + 1.6 * h4) / span);
  float r = uThermal.w * 0.75 * sqrt(h1), a = h2 * 6.2832 + uTime * (0.05 + 0.08 * h4);
  vec3 pos = vec3(uThermal.x + cos(a) * r, uThermal.y + 4.0 + rise * span, uThermal.z + sin(a) * r);
  float d = distance(pos, uEye);
  gl_PointSize = clamp(uPixels * 0.5 / d, 1.5, 6.0);
  vAlpha = sin(rise * 3.1416) * smoothstep(3.0, 12.0, d) * (1.0 - smoothstep(500.0, 950.0, d)) * (0.45 + 0.55 * h4);
  float k; vec3 add;
  airTerms(pos, k, add);
  vAir = vec4(add, k);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const MOTE_FS = HEAD + COMMON + `
in float vAlpha;
in vec4 vAir;
out vec4 outColor;
void main() {
  float m = smoothstep(0.5, 0.15, length(gl_PointCoord - 0.5));
  vec3 c = uSunColor * 0.5 + uAmbient * 0.6;
  outColor = vec4(tonemap(c) * vAir.a * m * vAlpha * 0.8, 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// The camp (tents and a flag) and the supply packs: plain painted shapes.

export const PROP_VS = HEAD + COMMON + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aColor;     // albedo; how far the cloth swings (0 fixed, 1 at a flag's free edge)
layout(location=4) in vec4 iA;         // x, y, z, heading
layout(location=5) in vec4 iB;         // tint (multiplies the albedo), tumble
uniform mat4 uViewProj;
uniform float uTime;
out vec3 vNormal;
out vec3 vAlbedo;
out vec4 vAir;
void main() {
  vec3 q = aPos, n = aNormal;
  q.x += aColor.w * 0.22 * sin(uTime * 6.0 - aPos.z * 2.6);
  // a falling pack tumbles end over end
  float ct = cos(iB.w), st = sin(iB.w);
  q = vec3(q.x, q.y * ct - q.z * st, q.y * st + q.z * ct);
  n = vec3(n.x, n.y * ct - n.z * st, n.y * st + n.z * ct);
  float c = cos(iA.w), s = sin(iA.w);
  vec3 pos = iA.xyz + vec3(q.x * c + q.z * s, q.y, -q.x * s + q.z * c);
  vNormal = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
  vAlbedo = aColor.rgb * iB.rgb;
  float k; vec3 add;
  airTerms(pos, k, add);
  vAir = vec4(add, k);
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const PROP_FS = HEAD + COMMON + `
in vec3 vNormal;
in vec3 vAlbedo;
in vec4 vAir;
out vec4 outColor;
void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 c = vAlbedo * (uSunColor * max(dot(N, uSun), 0.0) + uAmbient * (0.6 + 0.4 * N.y) + uSunColor * 0.06);
  outColor = vec4(tonemap(c * vAir.a + vAir.rgb), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// The ghost: the best flight so far, flown again as a pale glass glider with its pilot.

export const GHOST_VS = HEAD + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aMat;
uniform mat4 uViewProj;
uniform vec3 uAt;                      // the ghost pilot's eye
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uFwd;
uniform vec3 uShift;                   // the control bar from the eye, in the glider's own frame
out vec3 vNormal;
out vec3 vPos;
out float vMat;
void main() {
  vec3 l = aPos + uShift;
  vPos = uAt + uRight * l.x + uUp * l.y + uFwd * l.z;
  vNormal = uRight * aNormal.x + uUp * aNormal.y + uFwd * aNormal.z;
  vMat = aMat.x;
  gl_Position = uViewProj * vec4(vPos, 1.0);
}
`;

export const GHOST_FS = HEAD + COMMON + `
in vec3 vNormal;
in vec3 vPos;
in float vMat;
uniform float uFade;
out vec4 outColor;
void main() {
  vec3 N = normalize(vNormal), V = normalize(uEye - vPos);
  float rim = 1.0 - abs(dot(N, V));
  float sail = step(1.5, vMat) * step(vMat, 2.5);
  vec3 c = vec3(0.62, 0.86, 1.0) * (uAmbient * 1.4 + uSunColor * 0.3);
  float k; vec3 add;
  airTerms(vPos, k, add);
  float a = (mix(0.7, 0.5, sail) + 0.3 * rim * rim) * uFade * mix(0.4, 1.0, k);
  outColor = vec4(tonemap(c * k + add), a);
}
`;

// A soft light around the ghost, so it can be picked out whichever way its wing is turned.
export const GLOW_VS = HEAD + COMMON + `
uniform mat4 uViewProj;
uniform vec3 uAt;
uniform float uPixels;
uniform float uFade;
out float vAlpha;
void main() {
  float d = distance(uAt, uEye), k; vec3 add;
  airTerms(uAt, k, add);
  gl_PointSize = clamp(uPixels * 7.0 / d, 10.0, 150.0);
  vAlpha = uFade * k;
  gl_Position = uViewProj * vec4(uAt, 1.0);
}
`;

export const GLOW_FS = HEAD + COMMON + `
in float vAlpha;
out vec4 outColor;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float m = exp(-dot(q, q) * 22.0) - exp(-5.5);
  outColor = vec4(vec3(0.42, 0.6, 0.75) * max(m, 0.0) * vAlpha * 0.6, 1.0);
}
`;
