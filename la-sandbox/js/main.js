// Los Angeles digital sand table — entry point.
import * as THREE from '../vendor/three.module.min.js';
import { GEO, QUALITY, pickQuality } from './config.js';
import { loadBundle, loadJSON } from './data.js';
import { Environment } from './env.js';
import { Terrain } from './terrain.js';
import { Sky } from './sky.js';
import { Water } from './water.js';
import { Post } from './post.js';
import { Controls } from './controls.js';
import { Shadows } from './shadows.js';

const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const params = new URLSearchParams(location.search);

const state = {
  qualityName: params.get('q') || pickQuality(),
  hours: 15.5,
  playing: false,
  playSpeed: 0.5,        // sim hours per second
  time: 0,
  frame: 0,
  ready: false,
};
state.quality = QUALITY[state.qualityName] || QUALITY.medium;

function fail(msg) {
  const el = $('loader-msg');
  if (el) { el.textContent = msg; el.classList.add('error'); }
  console.error(msg);
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
} catch (e) {
  fail('無法建立 WebGL 繪圖環境。請確認瀏覽器已啟用硬體加速。');
  throw e;
}
if (!renderer.capabilities.isWebGL2) fail('此裝置不支援 WebGL 2，無法顯示沙盤。');
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.autoClear = false;
renderer.setClearColor(0x000000, 1);
renderer.info.autoReset = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 1, 800000);
const camFar = camera.clone(), camNear = camera.clone();
camNear.layers.disable(1);               // layer 1 = sky, far pass only
camera.layers.enable(1); camFar.layers.enable(1);

const env = new Environment();
const terrain = new Terrain(env, state.quality);
const sky = new Sky(env);
sky.mesh.layers.set(1);
scene.add(sky.mesh);
const post = new Post(renderer, state.quality);
const controls = new Controls(camera, canvas, terrain);
const shadows = new Shadows(renderer, env, state.quality.shadow);

const app = { THREE, renderer, scene, camera, env, terrain, sky, post, controls, shadows, state, GEO };
window.__LA = app;

function resize() {
  const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, state.quality.dpr);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const bw = Math.floor(w * dpr), bh = Math.floor(h * dpr);
  post.setSize(bw, bh);
  state.viewH = bh;
}
window.addEventListener('resize', resize);
resize();

function setProgress(p, text) {
  const bar = $('loader-bar'); if (bar) bar.style.width = `${Math.round(p * 100)}%`;
  const msg = $('loader-msg'); if (msg && text) msg.textContent = text;
}

async function boot() {
  setProgress(0.05, '載入地形…');
  await terrain.load((p) => setProgress(0.05 + p * 0.45));
  scene.add(terrain.group);
  setProgress(0.55, '載入水體與城市…');
  const world = await loadBundle('world.bin');
  app.world = world;
  const water = new Water(env, terrain);
  water.addLakes(world);
  scene.add(water.group);
  app.water = water;

  const [{ initCity }, places] = await Promise.all([import('./city.js'), loadJSON('places.json')]);
  app.places = places;
  await initCity(app, (p, t) => setProgress(0.6 + p * 0.3, t));
  setProgress(0.93, '標註地標與城市…');
  const { UI } = await import('./ui.js');
  app.ui = new UI(app);

  controls.target.set(-2500, 0, 1500);
  controls.goal.target.copy(controls.target);
  controls.dist = controls.goal.dist = 86000;
  controls.tilt = controls.goal.tilt = 42 * Math.PI / 180;
  controls.apply(0);
  state.ready = true;
  setProgress(1, '完成');
  const loader = $('loader');
  if (loader) { loader.classList.add('done'); setTimeout(() => { loader.hidden = true; }, 700); }
  if (app.ui) app.ui.onReady();
}

const clock = { last: performance.now() };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - clock.last) / 1000);
  clock.last = now;
  state.time += dt;
  state.frame++;
  if (state.playing) {
    state.hours = (state.hours + dt * state.playSpeed) % 24;
    if (app.ui) app.ui.syncTime();
  }
  env.update(state.hours, state.time);
  if (!state.ready) { renderer.setRenderTarget(null); renderer.clear(); return; }

  controls.update(dt);
  if (app.city) app.city.update(dt);
  terrain.update(camera, controls.target, state.viewH);
  app.water.update(camera);

  // depth range: tight near plane when close to the ground, split into two passes to keep precision
  const cp = camera.position;
  const ground = terrain.inBounds(cp.x, cp.z) ? terrain.height(cp.x, cp.z) : 0;
  const above = Math.max(0.5, cp.y - ground);
  const near = Math.min(4000, Math.max(0.35, above * 0.22));
  const far = 900000;
  camera.near = near; camera.far = far; camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  sky.update(camera);
  if (app.city) {
    app.city.beforeRender(dt);
    const walk = controls.mode === 'walk';
    const focus = walk ? camera.position : controls.target;
    const radius = walk ? 420 : Math.min(9000, Math.max(260, controls.dist * 0.85));
    shadows.update(focus, radius, app.city.shadowScene, app.city.version);
  }

  const target = post.target();
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.info.reset();
  if (far / near > 4000) {
    const split = Math.sqrt(near * far);
    camFar.copy(camera, false); camFar.near = split * 0.92; camFar.far = far; camFar.updateProjectionMatrix();
    camFar.matrixWorld.copy(camera.matrixWorld); camFar.matrixWorldInverse.copy(camera.matrixWorldInverse);
    camFar.layers.mask = camera.layers.mask;
    renderer.render(scene, camFar);
    renderer.clearDepth();
    camNear.copy(camera, false); camNear.near = near; camNear.far = split; camNear.updateProjectionMatrix();
    camNear.matrixWorld.copy(camera.matrixWorld); camNear.matrixWorldInverse.copy(camera.matrixWorldInverse);
    camNear.layers.mask = camera.layers.mask & ~2;
    renderer.render(scene, camNear);
  } else {
    renderer.render(scene, camera);
  }
  state.calls = renderer.info.render.calls; state.tris = renderer.info.render.triangles;
  post.render(env.exposure, 0.14 + 0.2 * env.night);
  if (app.ui) app.ui.frame(dt);
}

boot().catch((e) => { fail(`載入失敗：${e.message || e}`); });
requestAnimationFrame(frame);
