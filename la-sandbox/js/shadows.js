// One orthographic shadow map that follows the camera's focus. It is redrawn only when the light,
// the focus cell, the covered radius or the set of casters changes.
import * as THREE from '../vendor/three.module.min.js';

export class Shadows {
  constructor(renderer, env, size) {
    this.renderer = renderer; this.env = env; this.size = size;
    this.enabled = size > 0;
    if (!this.enabled) return;
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true, depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 60000);
    this.key = '';
    this.view = new THREE.Matrix4();
    this.tmp = new THREE.Vector3(); this.centre = new THREE.Vector3();
    this.bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    env.uniforms.uShadowMap.value = depth;
  }

  // focus: point the map is centred on; radius: half extent in metres; casters: scene of depth-only twins.
  update(focus, radius, casters, version) {
    const U = this.env.uniforms;
    if (!this.enabled) { U.uShadowParams.value.x = 0; return; }
    const L = this.env.lightDir;
    const lc = U.uLightCol.value;
    const strength = Math.min(1, Math.max(lc.x, lc.y, lc.z) * 3.0);
    if (L.y < 0.035 || strength < 0.03) { U.uShadowParams.value.x = 0; return; }
    // light-space basis (fixed for a given light direction) and texel snapping
    const up = Math.abs(L.y) > 0.99 ? this.tmp.set(1, 0, 0) : this.tmp.set(0, 1, 0);
    this.cam.position.copy(L).multiplyScalar(1); this.cam.up.copy(up); this.cam.lookAt(0, 0, 0);
    this.cam.updateMatrixWorld();
    this.view.copy(this.cam.matrixWorld).invert();          // rotation only
    const texel = (2 * radius) / this.size;
    const f = this.centre.copy(focus).applyMatrix4(this.view);
    f.x = Math.round(f.x / (texel * 8)) * texel * 8; f.y = Math.round(f.y / (texel * 8)) * texel * 8;
    const key = `${f.x.toFixed(1)}|${f.y.toFixed(1)}|${radius.toFixed(0)}|${L.x.toFixed(4)},${L.y.toFixed(4)},${L.z.toFixed(4)}|${version}`;
    U.uShadowParams.value.set(1, 1 / this.size, Math.max(0.2, texel * 1.3) / 50000, strength);
    if (key === this.key) return;
    this.key = key;
    f.z = 0;
    const c = f.applyMatrix4(this.cam.matrixWorld);          // back to world, on the plane through the origin
    // keep the focus height so the frustum brackets the ground under it
    c.addScaledVector(L, focus.dot(L) - c.dot(L));
    this.cam.position.copy(c).addScaledVector(L, 25000);
    this.cam.lookAt(c);
    this.cam.left = -radius; this.cam.right = radius; this.cam.top = radius; this.cam.bottom = -radius;
    this.cam.near = 1; this.cam.far = 50001;
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld();
    this.cam.matrixWorldInverse.copy(this.cam.matrixWorld).invert();
    U.uShadowMat.value.copy(this.bias).multiply(this.cam.projectionMatrix).multiply(this.cam.matrixWorldInverse);
    const r = this.renderer;
    const prevTarget = r.getRenderTarget(), prevAuto = r.autoClear;
    r.autoClear = true;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(casters, this.cam);
    r.setRenderTarget(prevTarget);
    r.autoClear = prevAuto;
  }
}
