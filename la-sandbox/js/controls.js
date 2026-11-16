// Camera control: a map-style orbit camera (pan / zoom to cursor / rotate / tilt, mouse + touch + keys)
// and a first-person walker that follows the ground.
import * as THREE from '../vendor/three.module.min.js';
import { GEO } from './config.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TMP = new THREE.Vector3();
const RAY_O = new THREE.Vector3(), RAY_D = new THREE.Vector3();

export class Controls {
  constructor(camera, dom, terrain) {
    this.camera = camera; this.dom = dom; this.terrain = terrain;
    this.mode = 'orbit';
    // orbit state: target on the ground, distance, heading (0 = looking north, clockwise), tilt (0 = straight down)
    this.target = new THREE.Vector3(0, 0, 0);
    this.dist = 90000; this.yaw = 0; this.tilt = 38 * DEG;
    this.goal = { target: this.target.clone(), dist: this.dist, yaw: this.yaw, tilt: this.tilt };
    this.fly = null;
    // first-person state
    this.fp = { x: 0, z: 0, y: 0, yaw: 0, pitch: 0, eye: 1.7, vy: 0, alt: 0, speedMode: 'walk', flying: false };
    this.keys = new Set();
    this.pointers = new Map();
    this.drag = null;
    this.joy = { x: 0, y: 0, id: -1 };
    this.look = { id: -1, x: 0, y: 0 };
    this.onChange = null;
    this.onPick = null;         // (clientX, clientY) for clicks that were not drags
    this.onExitWalk = null;
    this.onLockChange = null;
    this.blockers = [];         // footprint collision test supplied by the tile streamer
    this.surface = null;        // optional (x, z, yFrom) -> deck height for bridges
    this.enabled = true;
    this._bind();
    this.apply(0);
  }

  // ---------------------------------------------------------------- helpers
  rayFromScreen(cx, cy, o = RAY_O, d = RAY_D) {
    const r = this.dom.getBoundingClientRect();
    const nx = ((cx - r.left) / r.width) * 2 - 1, ny = -(((cy - r.top) / r.height) * 2 - 1);
    o.copy(this.camera.position);
    d.set(nx, ny, 0.5).unproject(this.camera).sub(o).normalize();
    return { o, d };
  }
  // Intersection of a screen ray with the horizontal plane through the orbit target.
  groundPoint(cx, cy, out) {
    const { o, d } = this.rayFromScreen(cx, cy);
    const y = this.target.y;
    if (d.y > -0.02) return null;
    const t = (y - o.y) / d.y;
    if (t <= 0 || t > this.dist * 8 + 2000) return null;
    return out.copy(d).multiplyScalar(t).add(o);
  }
  clampTarget(v) {
    v.x = clamp(v.x, GEO.XMIN + 500, GEO.XMAX - 500);
    v.z = clamp(v.z, GEO.ZMIN + 500, GEO.ZMAX - 500);
    return v;
  }

  // ---------------------------------------------------------------- events
  _bind() {
    const el = this.dom;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointermove', (e) => this._move(e));
    window.addEventListener('pointerup', (e) => this._up(e));
    window.addEventListener('pointercancel', (e) => this._up(e));
    el.addEventListener('wheel', (e) => this._wheel(e), { passive: false });
    window.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range') return;
      this.keys.add(e.code);
      if (this.mode === 'walk') {
        if (e.code === 'Escape') { if (this.onExitWalk) this.onExitWalk(); }
        if (e.code === 'KeyF') this.setFlying(!this.fp.flying);
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === el;
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    // some embeds refuse pointer lock; drag-to-look keeps working and clicks pick directly
    document.addEventListener('pointerlockerror', () => { this.lockFailed = true; });
    document.addEventListener('mousemove', (e) => {
      if (this.mode === 'walk' && this.locked) this._lookBy(e.movementX, e.movementY, 0.0022);
    });
  }

  requestLock() {
    if (!this.dom.requestPointerLock) { this.lockFailed = true; return; }
    try { const p = this.dom.requestPointerLock(); if (p && p.catch) p.catch(() => { this.lockFailed = true; }); } catch (e) { this.lockFailed = true; }
  }
  releaseLock() { if (document.pointerLockElement === this.dom && document.exitPointerLock) document.exitPointerLock(); }

  _lookBy(dx, dy, k) {
    this.fp.yaw += dx * k;
    this.fp.pitch = clamp(this.fp.pitch - dy * k, -85 * DEG, 85 * DEG);
  }

  _down(e) {
    if (!this.enabled) return;
    this.fly = null;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), type: e.pointerType });
    if (this.mode === 'walk') {
      if (e.pointerType === 'mouse') { if (!this.locked) { this.look.id = e.pointerId; this.look.x = e.clientX; this.look.y = e.clientY; } }
      else {
        const r = this.dom.getBoundingClientRect();
        if (e.clientX - r.left < r.width * 0.45 && this.joy.id < 0) { this.joy.id = e.pointerId; this.joy.ox = e.clientX; this.joy.oy = e.clientY; this.joy.x = 0; this.joy.y = 0; if (this.onJoy) this.onJoy(this.joy, true); }
        else if (this.look.id < 0) { this.look.id = e.pointerId; this.look.x = e.clientX; this.look.y = e.clientY; }
      }
      return;
    }
    try { this.dom.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    if (this.pointers.size === 1) {
      const rotate = e.button === 2 || e.button === 1 || e.ctrlKey || e.shiftKey || e.metaKey;
      const g = new THREE.Vector3();
      this.drag = { kind: rotate ? 'rotate' : 'pan', grab: rotate ? null : this.groundPoint(e.clientX, e.clientY, g), moved: 0 };
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.drag = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), a0: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, mode: null, moved: 99, dist0: this.goal.dist };
    }
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (this.mode === 'walk') {
      if (e.pointerId === this.joy.id) {
        const R = 56;
        let jx = (e.clientX - this.joy.ox) / R, jy = (e.clientY - this.joy.oy) / R;
        const m = Math.hypot(jx, jy); if (m > 1) { jx /= m; jy /= m; }
        this.joy.x = jx; this.joy.y = jy;
        if (this.onJoy) this.onJoy(this.joy, true);
      } else if (e.pointerId === this.look.id) {
        this._lookBy(dx, dy, p.type === 'mouse' ? 0.004 : 0.0052);
      }
      return;
    }
    const d = this.drag;
    if (!d) return;
    d.moved += Math.abs(dx) + Math.abs(dy);
    if (d.kind === 'rotate') {
      this.goal.yaw -= dx * 0.28 * DEG;
      this.goal.tilt = clamp(this.goal.tilt - dy * 0.22 * DEG, 0, 86 * DEG);
      this.yaw = this.goal.yaw; this.tilt = this.goal.tilt;
    } else if (d.kind === 'pan') {
      const cur = this.groundPoint(e.clientX, e.clientY, TMP);
      if (d.grab && cur) {
        this.goal.target.x += d.grab.x - cur.x; this.goal.target.z += d.grab.z - cur.z;
      } else {
        // looking at the horizon: fall back to a screen-space pan
        const k = this.dist / this.dom.clientHeight * 1.1;
        const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
        this.goal.target.x += (-dx * c + dy * s) * k; this.goal.target.z += (-dx * s - dy * c) * k;
      }
      this.clampTarget(this.goal.target);
      this.target.x = this.goal.target.x; this.target.z = this.goal.target.z;
      this.apply(0);
    } else if (d.kind === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      if (!d.mode) {
        const sep = Math.abs(dist - d.d0), rot = Math.abs(ang - d.a0), lift = Math.abs(cy - d.cy), side = Math.abs(cx - d.cx);
        if (lift > 14 && sep < 16 && rot < 0.09 && side < lift * 0.6) d.mode = 'tilt';
        else if (sep > 12 || rot > 0.07 || side > 14 || lift > 30) d.mode = 'zoom';
      }
      if (d.mode === 'tilt') {
        this.goal.tilt = clamp(this.goal.tilt - (cy - d.cy) * 0.3 * DEG, 0, 86 * DEG);
      } else if (d.mode === 'zoom') {
        const before = this.groundPoint(cx, cy, new THREE.Vector3());
        const f = d.d0 / Math.max(dist, 1);
        this.goal.dist = clamp(this.goal.dist * f, 60, 320000);
        let da = ang - d.a0; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        this.goal.yaw -= da;
        this.dist = this.goal.dist; this.yaw = this.goal.yaw;
        this.apply(0);
        const prev = this.groundPoint(d.cx, d.cy, TMP);
        if (before && prev) { this.goal.target.x += before.x - prev.x; this.goal.target.z += before.z - prev.z; }
        this.clampTarget(this.goal.target);
        this.target.x = this.goal.target.x; this.target.z = this.goal.target.z;
      }
      d.d0 = dist; d.a0 = ang; d.cx = cx; d.cy = cy;
    }
  }

  _up(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    if (this.mode === 'walk') {
      if (e.pointerId === this.joy.id) { this.joy.id = -1; this.joy.x = 0; this.joy.y = 0; if (this.onJoy) this.onJoy(this.joy, false); }
      if (e.pointerId === this.look.id) this.look.id = -1;
      const still = Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 6 && performance.now() - p.t < 400;
      if (still && this.onPick && !this.locked) this.onPick(e.clientX, e.clientY);
      else if (still && this.onPick && this.locked) this.onPick(null, null);
      return;
    }
    const d = this.drag;
    if (d && d.kind !== 'pinch' && d.moved < 6 && performance.now() - p.t < 500 && this.onPick) this.onPick(e.clientX, e.clientY);
    if (this.pointers.size === 0) this.drag = null;
    else if (this.pointers.size === 1) {
      const [q] = [...this.pointers.values()];
      this.drag = { kind: 'pan', grab: this.groundPoint(q.x, q.y, new THREE.Vector3()), moved: 99 };
    }
  }

  _wheel(e) {
    if (!this.enabled) return;
    e.preventDefault();
    if (this.mode === 'walk') {
      if (this.fp.flying) this.fp.alt = clamp(this.fp.alt * Math.exp(e.deltaY * 0.001), 2, 4000);
      return;
    }
    this.fly = null;
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
    const f = Math.exp(clamp(e.deltaY * unit, -240, 240) * 0.0016);
    const pc = this.groundPoint(e.clientX, e.clientY, new THREE.Vector3());
    const nd = clamp(this.goal.dist * f, 60, 320000);
    const k = nd / this.goal.dist;
    if (pc) { this.goal.target.x = pc.x + (this.goal.target.x - pc.x) * k; this.goal.target.z = pc.z + (this.goal.target.z - pc.z) * k; this.clampTarget(this.goal.target); }
    this.goal.dist = nd;
  }

  // ---------------------------------------------------------------- orbit API
  zoomBy(f) { this.fly = null; this.goal.dist = clamp(this.goal.dist * f, 60, 320000); }
  rotateBy(deg) { this.fly = null; this.goal.yaw += deg * DEG; }
  tiltBy(deg) { this.fly = null; this.goal.tilt = clamp(this.goal.tilt + deg * DEG, 0, 86 * DEG); }
  resetNorth() { this.fly = null; this.goal.yaw = Math.round(this.goal.yaw / (2 * Math.PI)) * 2 * Math.PI; }

  flyTo({ x, z, dist, yaw, tilt, duration = 2.2 }) {
    const from = { x: this.target.x, z: this.target.z, dist: this.dist, yaw: this.yaw, tilt: this.tilt };
    const to = { x: clamp(x, GEO.XMIN + 500, GEO.XMAX - 500), z: clamp(z, GEO.ZMIN + 500, GEO.ZMAX - 500), dist: dist ?? this.dist, yaw: yaw ?? this.yaw, tilt: tilt ?? this.tilt };
    let dy = (to.yaw - from.yaw) % (2 * Math.PI); if (dy > Math.PI) dy -= 2 * Math.PI; if (dy < -Math.PI) dy += 2 * Math.PI;
    to.yaw = from.yaw + dy;
    const travel = Math.hypot(to.x - from.x, to.z - from.z);
    const peak = Math.max(from.dist, to.dist, travel * 0.75);
    this.fly = { from, to, t: 0, duration: Math.max(0.01, duration), bump: Math.log(peak / Math.max(from.dist, to.dist)) };
  }

  // ---------------------------------------------------------------- first person
  enterWalk(x, z, yawDeg) {
    this.mode = 'walk';
    this.fly = null;
    const fp = this.fp;
    fp.x = clamp(x, GEO.XMIN + 300, GEO.XMAX - 300); fp.z = clamp(z, GEO.ZMIN + 300, GEO.ZMAX - 300);
    fp.yaw = (yawDeg ?? this.yaw / DEG) * DEG; fp.pitch = 0; fp.flying = false; fp.alt = 30;
    fp.y = this.terrain.height(fp.x, fp.z) + fp.eye;
    this.camera.fov = 68; this.camera.updateProjectionMatrix();
    this.pointers.clear(); this.drag = null;
    this.apply(0);
  }
  exitWalk() {
    const fp = this.fp;
    this.mode = 'orbit';
    this.releaseLock();
    this.camera.fov = 40; this.camera.updateProjectionMatrix();
    this.target.set(fp.x, this.terrain.height(fp.x, fp.z), fp.z);
    this.yaw = fp.yaw; this.tilt = 62 * DEG; this.dist = 900;
    this.goal = { target: this.target.clone(), dist: this.dist, yaw: this.yaw, tilt: this.tilt };
    this.pointers.clear(); this.drag = null; this.joy.id = -1; this.look.id = -1;
    this.apply(0);
  }
  setSpeedMode(m) { this.fp.speedMode = m; }
  setFlying(on) {
    const fp = this.fp;
    fp.flying = on;
    if (on) fp.alt = Math.max(fp.alt, 25);
    if (this.onFlyChange) this.onFlyChange(on);
  }

  _walk(dt) {
    const fp = this.fp, K = this.keys;
    let f = 0, s = 0;
    if (K.has('KeyW') || K.has('ArrowUp')) f += 1;
    if (K.has('KeyS') || K.has('ArrowDown')) f -= 1;
    if (K.has('KeyD')) s += 1;
    if (K.has('KeyA')) s -= 1;
    if (K.has('ArrowLeft')) fp.yaw -= 1.6 * dt;
    if (K.has('ArrowRight')) fp.yaw += 1.6 * dt;
    f += -this.joy.y; s += this.joy.x;
    const m = Math.hypot(f, s); if (m > 1) { f /= m; s /= m; }
    const base = { walk: 1.6, run: 6.5, drive: 22, fly: 90 }[fp.speedMode] || 1.6;
    let speed = base * ((K.has('ShiftLeft') || K.has('ShiftRight')) ? 3 : 1);
    if (fp.flying) speed = Math.max(speed, 12) * (1 + fp.alt / 60);
    const sy = Math.sin(fp.yaw), cy = Math.cos(fp.yaw);
    // heading 0 = north (-z)
    let dx = (sy * f + cy * s) * speed * dt, dz = (-cy * f + sy * s) * speed * dt;
    if (dx || dz) {
      let nx = fp.x + dx, nz = fp.z + dz;
      if (!fp.flying && this.blocked) {
        // slide along walls: try the full step, then each axis on its own
        if (this.blocked(nx, nz)) {
          if (!this.blocked(nx, fp.z)) nz = fp.z;
          else if (!this.blocked(fp.x, nz)) nx = fp.x;
          else { nx = fp.x; nz = fp.z; }
        }
      }
      fp.x = clamp(nx, GEO.XMIN + 300, GEO.XMAX - 300); fp.z = clamp(nz, GEO.ZMIN + 300, GEO.ZMAX - 300);
    }
    let ground = this.terrain.height(fp.x, fp.z);
    if (this.surface) ground = this.surface(fp.x, fp.z, fp.y - fp.eye + 1.2, ground);
    if (fp.flying) {
      if (K.has('Space')) fp.alt = Math.min(4000, fp.alt + Math.max(6, fp.alt) * dt);
      if (K.has('KeyC') || K.has('ControlLeft')) fp.alt = Math.max(2, fp.alt - Math.max(6, fp.alt) * dt);
      const want = ground + fp.alt;
      fp.y += (want - fp.y) * Math.min(1, dt * 5);
    } else {
      const want = ground + fp.eye;
      fp.y += (want - fp.y) * Math.min(1, dt * 12);
    }
  }

  // ---------------------------------------------------------------- per-frame
  update(dt) {
    if (this.mode === 'walk') { this._walk(dt); this.apply(dt); return; }
    const K = this.keys, g = this.goal;
    if (this.fly) {
      const fl = this.fly;
      fl.t = Math.min(1, fl.t + dt / fl.duration);
      const e = fl.t < 0.5 ? 4 * fl.t ** 3 : 1 - ((-2 * fl.t + 2) ** 3) / 2;
      this.target.x = g.target.x = fl.from.x + (fl.to.x - fl.from.x) * e;
      this.target.z = g.target.z = fl.from.z + (fl.to.z - fl.from.z) * e;
      this.dist = g.dist = Math.exp(Math.log(fl.from.dist) + (Math.log(fl.to.dist) - Math.log(fl.from.dist)) * e + fl.bump * Math.sin(Math.PI * e));
      this.yaw = g.yaw = fl.from.yaw + (fl.to.yaw - fl.from.yaw) * e;
      this.tilt = g.tilt = fl.from.tilt + (fl.to.tilt - fl.from.tilt) * e;
      if (fl.t >= 1) this.fly = null;
    } else {
      // keyboard
      const pan = this.dist * 0.9 * dt;
      let f = 0, s = 0;
      if (K.has('KeyW') || K.has('ArrowUp')) f += 1;
      if (K.has('KeyS') || K.has('ArrowDown')) f -= 1;
      if (K.has('KeyD') || K.has('ArrowRight')) s += 1;
      if (K.has('KeyA') || K.has('ArrowLeft')) s -= 1;
      if (f || s) {
        const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
        g.target.x += (sy * f + cy * s) * pan; g.target.z += (-cy * f + sy * s) * pan;
        this.clampTarget(g.target);
      }
      if (K.has('KeyQ')) g.yaw -= 60 * DEG * dt;
      if (K.has('KeyE')) g.yaw += 60 * DEG * dt;
      if (K.has('KeyR')) g.tilt = clamp(g.tilt + 40 * DEG * dt, 0, 86 * DEG);
      if (K.has('KeyF')) g.tilt = clamp(g.tilt - 40 * DEG * dt, 0, 86 * DEG);
      if (K.has('Equal') || K.has('NumpadAdd')) g.dist = clamp(g.dist * Math.exp(-1.4 * dt), 60, 320000);
      if (K.has('Minus') || K.has('NumpadSubtract')) g.dist = clamp(g.dist * Math.exp(1.4 * dt), 60, 320000);
      const a = 1 - Math.exp(-dt * 11);
      this.target.x += (g.target.x - this.target.x) * a; this.target.z += (g.target.z - this.target.z) * a;
      this.dist = Math.exp(Math.log(this.dist) + (Math.log(g.dist) - Math.log(this.dist)) * a);
      this.yaw += (g.yaw - this.yaw) * a; this.tilt += (g.tilt - this.tilt) * a;
    }
    this.apply(dt);
  }

  apply(dt) {
    const cam = this.camera;
    if (this.mode === 'walk') {
      const fp = this.fp;
      cam.position.set(fp.x, fp.y, fp.z);
      cam.rotation.set(fp.pitch, -fp.yaw, 0, 'YXZ');
      cam.updateMatrixWorld();
      return;
    }
    const h = this.terrain.ready ? this.terrain.height(this.target.x, this.target.z) : 0;
    this.target.y += (h - this.target.y) * (dt > 0 ? Math.min(1, dt * 6) : 1);
    const st = Math.sin(this.tilt), ct = Math.cos(this.tilt);
    cam.position.set(
      this.target.x - Math.sin(this.yaw) * st * this.dist,
      this.target.y + ct * this.dist,
      this.target.z + Math.cos(this.yaw) * st * this.dist,
    );
    let pitch = -(Math.PI / 2 - this.tilt);
    // keep the camera above the ground it flies over
    if (this.terrain.ready && this.terrain.inBounds(cam.position.x, cam.position.z)) {
      const floor = this.terrain.height(cam.position.x, cam.position.z) + Math.max(3, this.dist * 0.02);
      if (cam.position.y < floor) {
        cam.position.y = floor;
        const dxz = Math.hypot(cam.position.x - this.target.x, cam.position.z - this.target.z);
        pitch = -Math.atan2(cam.position.y - this.target.y, Math.max(dxz, 0.01));
      }
    }
    cam.rotation.set(pitch, -this.yaw, 0, 'YXZ');
    cam.updateMatrixWorld();
  }

  // Compass heading of the view in degrees (0 = north).
  heading() { const y = this.mode === 'walk' ? this.fp.yaw : this.yaw; return ((y / DEG) % 360 + 360) % 360; }
}
