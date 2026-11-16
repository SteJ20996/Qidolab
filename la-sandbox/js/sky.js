// Sky dome drawn as a fullscreen triangle: gradient atmosphere, sun disk, moon with true phase, stars, thin cirrus.
import * as THREE from '../vendor/three.module.min.js';
import { COMMON } from './glsl.js';

const VERT = /* glsl */`
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
varying vec3 vDir;
void main() {
  vec4 v = uProjInv * vec4(position.xy, 1.0, 1.0);
  vDir = mat3(uCamWorld) * (v.xyz / v.w);
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

const FRAG = /* glsl */`
${COMMON}
uniform vec3 uSunDisk;
uniform vec3 uMoonDir;
uniform float uStars;
uniform mat3 uStarRot;
uniform float uClouds;
varying vec3 vDir;

vec3 starField(vec3 d) {
  vec3 p = d * 170.0;
  vec3 ip = floor(p), fp = fract(p) - 0.5;
  float r = hash12(ip.xy + ip.z * 37.13);
  if (r < 0.985) return vec3(0.0);
  vec3 o = (hash32(ip.xz + ip.y * 11.7) - 0.5) * 0.6;
  float dd = length(fp - o);
  float mag = pow((r - 0.985) / 0.015, 3.0);
  float tw = 0.82 + 0.18 * sin(uTime * (2.0 + r * 5.0) + r * 311.0);
  vec3 tint = mix(vec3(1.0, 0.86, 0.72), vec3(0.74, 0.84, 1.0), hash12(ip.yz + 3.1));
  return tint * smoothstep(0.16, 0.0, dd) * (0.05 + 1.5 * mag) * tw;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d);
  float above = smoothstep(-0.012, 0.004, d.y);

  // stars, dimmed towards the hazy horizon
  if (uStars > 0.001 && d.y > 0.0) {
    c += starField(uStarRot * d) * uStars * smoothstep(0.02, 0.35, d.y) * 0.5;
  }

  // moon: a lit sphere, so the phase follows the real sun-moon geometry
  float mr = 0.0155;
  float mm = dot(d, uMoonDir);
  if (mm > cos(mr * 1.6) && uMoonDir.y > -0.05) {
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
    vec3 up = cross(uMoonDir, right);
    vec2 q = vec2(dot(d, right), dot(d, up)) / sin(mr);
    float r2 = dot(q, q);
    if (r2 < 1.0) {
      float z = sqrt(1.0 - r2);
      vec3 nw = right * q.x + up * q.y - uMoonDir * z;
      float lit = smoothstep(-0.05, 0.25, dot(nw, uSunDir));
      float maria = 0.72 + 0.28 * fbm(q * 3.1 + 7.0);
      vec3 mc = vec3(0.92, 0.90, 0.84) * maria * (lit * 1.25 + 0.012);
      float dayFade = 1.0 - 0.75 * smoothstep(-6.0, 6.0, degrees(asin(clamp(uSunDir.y, -1.0, 1.0))));
      c = mix(c, c * 0.4 + mc * dayFade, smoothstep(1.0, 0.92, r2) * above);
    }
  }

  // thin high cloud, lit from the sun side
  if (uClouds > 0.001 && d.y > 0.01) {
    vec2 uv = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.004, uTime * 0.0015);
    float den = smoothstep(0.52, 0.86, fbm(uv) * 0.75 + 0.25 * fbm(uv * 3.7 + 5.0));
    den *= smoothstep(0.02, 0.22, d.y) * uClouds;
    float mu = max(dot(d, uSunDir), 0.0);
    vec3 cc = uSkyHor * 0.75 + uSkyZen * 0.35 + uSunHalo * (0.10 + 0.5 * pow(mu, 4.0)) + uLightCol * 0.06;
    c = mix(c, cc, den * 0.55);
  }

  // sun
  float mu = dot(d, uSunDir);
  float disk = smoothstep(cos(0.0118), cos(0.0092), mu);
  c += uSunDisk * disk * above;

  gl_FragColor = vec4(c, 1.0);
}
`;

export class Sky {
  constructor(env) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.uniforms = {
      ...env.uniforms,
      uProjInv: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      uClouds: { value: 0.6 },
    };
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, depthTest: false, depthWrite: false });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.name = 'sky';
  }
  update(camera) {
    this.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
    this.uniforms.uCamWorld.value.copy(camera.matrixWorld);
  }
}
