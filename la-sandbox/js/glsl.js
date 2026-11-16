// Shared GLSL: atmosphere, fog, lighting, shadows and noise. Every material includes COMMON so the sky,
// the haze and the lighting stay consistent as the sun moves.

export const COMMON = /* glsl */`
#define PI 3.141592653589793
uniform vec3 uSunDir;      // towards the sun
uniform vec3 uLightDir;    // key light (sun by day, moon by night)
uniform vec3 uLightCol;
uniform vec3 uSkyZen;
uniform vec3 uSkyHor;
uniform vec3 uSunGlow;
uniform vec3 uSunHalo;
uniform vec3 uCityGlow;
uniform vec3 uGroundHaze;
uniform vec3 uAmbTop;
uniform vec3 uAmbBot;
uniform vec4 uFog;         // x density at sea level, y 1/scale height, z sky exponent, w unused
uniform float uNight;      // 0 = day, 1 = artificial lights fully on
uniform float uWinLit;     // share of windows that are lit
uniform float uTime;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMat;
uniform vec4 uShadowParams; // x enabled, y texel size (uv), z depth bias, w strength
uniform vec4 uZone;         // detail zone rectangle x0, z0, x1, z1 (empty when x1 < x0)

bool inZone(vec2 p, float m) { return p.x > uZone.x + m && p.x < uZone.z - m && p.y > uZone.y + m && p.y < uZone.w - m; }

float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec3 hash32(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yzz) * p3.zyx); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// Analytic sky: zenith-to-horizon gradient, a warm band towards the sun, a forward-scattering halo.
vec3 skyColor(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0);
  float t = pow(1.0 - h, uFog.z);
  vec3 c = mix(uSkyZen, uSkyHor, t);
  vec2 dh = d.xz / max(length(d.xz), 1e-4);
  vec2 sh = uSunDir.xz / max(length(uSunDir.xz), 1e-4);
  float az = dot(dh, sh) * 0.5 + 0.5;
  float low = pow(1.0 - h, 5.0);
  c += uSunGlow * (az * az * az) * low;
  float mu = max(dot(d, uSunDir), 0.0);
  c += uSunHalo * (0.2 * pow(mu, 6.0) + 0.8 * pow(mu, 48.0));
  c += uCityGlow * pow(1.0 - h, 8.0);
  if (d.y < 0.0) c = mix(c, uGroundHaze, smoothstep(0.0, -0.2, d.y));
  return c;
}

// Exponential height fog; integrates density along the view ray so high cameras see through thin air.
float fogAmount(vec3 cam, vec3 pos) {
  vec3 v = pos - cam;
  float dist = length(v);
  float k = uFog.y;
  float a = exp(-max(cam.y, 0.0) * k), b = exp(-max(pos.y, 0.0) * k);
  float dy = (max(pos.y, 0.0) - max(cam.y, 0.0)) * k;
  float avg = abs(dy) > 1e-3 ? (a - b) / dy : a;
  return 1.0 - exp(-uFog.x * avg * dist);
}
// Haze colour: the horizon in that direction, with the sunward glow toned down so dusk does not wash out.
vec3 hazeColor(vec3 v) {
  vec2 dh = v.xz / max(length(v.xz), 1e-4);
  vec2 sh = uSunDir.xz / max(length(uSunDir.xz), 1e-4);
  float az = dot(dh, sh) * 0.5 + 0.5;
  vec3 c = mix(uSkyHor, uSkyZen, 0.12) + uSunGlow * (az * az * az) * 0.38 + uCityGlow * 0.6;
  float mu = max(dot(normalize(vec3(dh.x, 0.0, dh.y)), uSunDir), 0.0);
  return c + uSunHalo * 0.07 * pow(mu, 6.0);
}
vec3 applyFog(vec3 col, vec3 pos) {
  float f = fogAmount(cameraPosition, pos);
  return mix(col, hazeColor(pos - cameraPosition), f);
}
vec3 ambientLight(vec3 n) { return mix(uAmbBot, uAmbTop, n.y * 0.5 + 0.5); }

float shadowAt(vec3 wp, float ndl) {
  if (uShadowParams.x < 0.5) return 1.0;
  vec4 sc = uShadowMat * vec4(wp, 1.0);
  vec3 p = sc.xyz / sc.w;
  vec2 e = min(p.xy, 1.0 - p.xy);
  if (e.x < 0.0 || e.y < 0.0 || p.z > 1.0 || p.z < 0.0) return 1.0;
  float bias = uShadowParams.z * (1.0 + 4.0 * (1.0 - ndl));
  float s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    float d = texture2D(uShadowMap, p.xy + vec2(float(i), float(j)) * uShadowParams.y).r;
    s += step(p.z - bias, d);
  }
  s /= 9.0;
  float edge = smoothstep(0.0, 0.06, min(e.x, e.y));
  return mix(1.0, s, uShadowParams.w * edge);
}
`;

// Fullscreen-triangle vertex shader for post passes.
export const FS_TRI_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
