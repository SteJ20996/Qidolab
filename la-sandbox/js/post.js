// HDR frame buffer -> bloom -> filmic tone map. Falls back to direct rendering when float targets are unavailable.
import * as THREE from '../vendor/three.module.min.js';
import { FS_TRI_VERT } from './glsl.js';

const PREFILTER = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb
         + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb;
  c *= 0.25;
  c = min(c, vec3(60.0));
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + 0.5, 0.0, 1.0);
  float w = max(soft * soft * 0.5, br - uThreshold) / max(br, 1e-4);
  gl_FragColor = vec4(c * max(w, 0.0), 1.0);
}`;

const DOWN = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 a = texture2D(tSrc, vUv).rgb * 4.0;
  a += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  a += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(a / 8.0, 1.0);
}`;

const UP = /* glsl */`
uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uTexel; uniform float uMix;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb
         + texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb;
  s = s * 0.125 + texture2D(tSrc, vUv).rgb * 0.5;
  gl_FragColor = vec4(texture2D(tAdd, vUv).rgb + s * uMix, 1.0);
}`;

const FINAL = /* glsl */`
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform float uExposure; uniform float uBloom; uniform float uVignette;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * uBloom;
  c *= uExposure;
  vec2 q = vUv - 0.5;
  c *= 1.0 - uVignette * dot(q, q);
  c = aces(c * 0.82);
  c = pow(c, vec3(1.0 / 2.2));
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;   // dither away banding in smooth skies
  gl_FragColor = vec4(c, 1.0);
}`;

export class Post {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.quality = quality;
    const gl = renderer.getContext();
    this.hdr = !!(renderer.capabilities.isWebGL2 && (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')));
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(geo, null);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: FS_TRI_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.mPre = mk(PREFILTER, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.0 } });
    this.mDown = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mUp = mk(UP, { tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 1 } });
    this.mFinal = mk(FINAL, { tScene: { value: null }, tBloom: { value: null }, uExposure: { value: 1 }, uBloom: { value: 0.35 }, uVignette: { value: 0.28 } });
    this.levels = 5;
    this.down = []; this.up = [];
    this.main = null;
    this.w = 0; this.h = 0;
  }

  setSize(w, h) {
    if (!this.hdr || (w === this.w && h === this.h)) return;
    this.w = w; this.h = h;
    this.dispose();
    const type = THREE.HalfFloatType;
    this.main = new THREE.WebGLRenderTarget(w, h, { type, format: THREE.RGBAFormat, samples: this.quality.msaa, depthBuffer: true, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    let bw = Math.max(2, w >> 1), bh = Math.max(2, h >> 1);
    for (let i = 0; i < this.levels; i++) {
      const opt = { type, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
      this.down.push(new THREE.WebGLRenderTarget(bw, bh, opt));
      this.up.push(new THREE.WebGLRenderTarget(bw, bh, opt));
      bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1);
    }
  }

  dispose() {
    if (this.main) this.main.dispose();
    for (const t of this.down) t.dispose();
    for (const t of this.up) t.dispose();
    this.down = []; this.up = []; this.main = null;
  }

  // Target the scene should be drawn into (null = straight to the canvas).
  target() { return this.hdr ? this.main : null; }

  _pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }

  render(exposure, bloomStrength) {
    if (!this.hdr) return;
    const r = this.renderer;
    const prevAuto = r.autoClear;
    r.autoClear = true;
    const src = this.main.texture;
    if (this.quality.bloom && bloomStrength > 0) {
      this.mPre.uniforms.tSrc.value = src;
      this.mPre.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
      this._pass(this.mPre, this.down[0]);
      for (let i = 1; i < this.levels; i++) {
        const s = this.down[i - 1];
        this.mDown.uniforms.tSrc.value = s.texture;
        this.mDown.uniforms.uTexel.value.set(1 / s.width, 1 / s.height);
        this._pass(this.mDown, this.down[i]);
      }
      let cur = this.down[this.levels - 1];
      for (let i = this.levels - 2; i >= 0; i--) {
        this.mUp.uniforms.tSrc.value = cur.texture;
        this.mUp.uniforms.tAdd.value = this.down[i].texture;
        this.mUp.uniforms.uTexel.value.set(1 / cur.width, 1 / cur.height);
        this._pass(this.mUp, this.up[i]);
        cur = this.up[i];
      }
      this.mFinal.uniforms.tBloom.value = cur.texture;
      this.mFinal.uniforms.uBloom.value = bloomStrength;
    } else {
      this.mFinal.uniforms.tBloom.value = null;
      this.mFinal.uniforms.uBloom.value = 0;
    }
    this.mFinal.uniforms.tScene.value = src;
    this.mFinal.uniforms.uExposure.value = exposure;
    this._pass(this.mFinal, null);
    r.autoClear = prevAuto;
  }
}
