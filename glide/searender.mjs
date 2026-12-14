// The picture of the sea: seabed and reef, rock, kelp and seagrass, jellyfish, the specks that drift with the
// current, and the light over the ring. It draws into the canyon renderer's context and shares its helpers.

import { KELP_STRIDE, SEA_ROCK_STRIDE, JELLY_STRIDE } from './sea.mjs';
import { TAU, clamp, smoothstep, mulberry32 } from './engine.mjs';
import * as GLSL from './seashaders.mjs';

export const SEA_NEAR = 0.12, SEA_FAR = 420;
const REACH = 78;                 // nothing further off than this shows through the water
const SPECKS = 420, BOX = 16, BOX_Y = 7;

/** A ball of 320 faces, for the rocks: points on the unit sphere. */
function ballVertices() {
  const t = (1 + Math.sqrt(5)) / 2, unit = v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
  const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(f => f.map(i => V[i]));
  const mid = (a, b) => unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  for (let pass = 0; pass < 2; pass++) {
    faces = faces.flatMap(([a, b, c]) => { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]; });
  }
  return new Float32Array(faces.flat(2));
}

/** Ribbons to be bent into fronds: along (0..1), side (-1, 1), which ribbon. */
function ribbonVertices(count, segments) {
  const v = [];
  for (let r = 0; r < count; r++) {
    for (let s = 0; s < segments; s++) {
      const a = s / segments, b = (s + 1) / segments;
      v.push(a, -1, r, a, 1, r, b, 1, r, a, -1, r, b, 1, r, b, -1, r);
    }
  }
  return new Float32Array(v);
}

/** A bell and the tentacles under it: angle, along, part (0 bell, 1 tentacle), side. */
function jellyVertices() {
  const v = [], ROUND = 18, RINGS = 9, TENTACLES = 9, JOINTS = 6;
  for (let i = 0; i < ROUND; i++) {
    for (let j = 0; j < RINGS; j++) {
      const a0 = i / ROUND * TAU, a1 = (i + 1) / ROUND * TAU, s0 = j / RINGS, s1 = (j + 1) / RINGS;
      v.push(a0, s0, 0, 0, a1, s0, 0, 0, a1, s1, 0, 0, a0, s0, 0, 0, a1, s1, 0, 0, a0, s1, 0, 0);
    }
  }
  for (let i = 0; i < TENTACLES; i++) {
    const a = (i + 0.5) / TENTACLES * TAU;
    for (let j = 0; j < JOINTS; j++) {
      const s0 = j / JOINTS, s1 = (j + 1) / JOINTS;
      v.push(a, s0, 1, -1, a, s0, 1, 1, a, s1, 1, 1, a, s0, 1, -1, a, s1, 1, 1, a, s1, 1, -1);
    }
  }
  return new Float32Array(v);
}

/** Instances in order of their z, so that a stretch of the channel is one run in the buffer. */
function alongChannel(data, stride, keep = () => true) {
  const order = [];
  for (let i = 0; i < data.length / stride; i++) if (keep(i * stride)) order.push(i);
  order.sort((a, b) => data[a * stride + 2] - data[b * stride + 2]);
  const out = new Float32Array(order.length * stride), z = new Float32Array(order.length);
  order.forEach((i, n) => { out.set(data.subarray(i * stride, (i + 1) * stride), n * stride); z[n] = data[i * stride + 2]; });
  return { data: out, z, count: order.length };
}

/** The first of a sorted list that is not below `value`. */
function firstAtLeast(list, value) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] < value) lo = mid + 1; else hi = mid; }
  return lo;
}

export function createSeaRenderer(gl, { program, buffer, noiseTex, screenVAO }) {
  let prog = null, shared = null, lv = null;

  // programs and meshes are made the first time the sea is entered: the canyon does not wait for them
  function prepare() {
    if (prog) return;
    prog = {
      bed: program(gl, GLSL.BED_VS, GLSL.BED_FS, ['uNoise']),
      water: program(gl, GLSL.WATER_VS, GLSL.WATER_FS, ['uNoise']),
      rock: program(gl, GLSL.ROCK_VS, GLSL.ROCK_FS, ['uNoise']),
      kelp: program(gl, GLSL.KELP_VS, GLSL.KELP_FS, ['uNoise']),
      jelly: program(gl, GLSL.JELLY_VS, GLSL.JELLY_FS, ['uNoise']),
      drift: program(gl, GLSL.DRIFT_VS, GLSL.DRIFT_FS),
      beacon: program(gl, GLSL.BEACON_VS, GLSL.BEACON_FS, ['uNoise'])
    };
    const mesh = (data, size) => ({ buffer: buffer(gl, gl.ARRAY_BUFFER, data), size, count: data.length / size });
    shared = {
      ball: mesh(ballVertices(), 3), kelp: mesh(ribbonVertices(2, 12), 3), grass: mesh(ribbonVertices(5, 4), 3),
      jelly: mesh(jellyVertices(), 4),
      streak: mesh(new Float32Array([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1]), 2),
      column: mesh(new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]), 2)
    };
    shared.columnVAO = gl.createVertexArray();
    gl.bindVertexArray(shared.columnVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, shared.column.buffer);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** A mesh drawn many times over: its instances are two vec4 each, at attributes 4 and 5. */
  function instancedLayer(mesh, data, usage = gl.STATIC_DRAW) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, mesh.size, gl.FLOAT, false, 0, 0);
    const instances = buffer(gl, gl.ARRAY_BUFFER, data, usage);
    for (const a of [4, 5]) { gl.enableVertexAttribArray(a); gl.vertexAttribDivisor(a, 1); gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 32, (a - 4) * 16); }
    return { vao, instances, mesh };
  }
  /** Draws the instances from `first` on. */
  function drawRun(layer, first, count) {
    if (count <= 0) return;
    gl.bindVertexArray(layer.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.instances);
    for (const a of [4, 5]) gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 32, first * 32 + (a - 4) * 16);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, layer.mesh.count, count);
  }

  function dispose() {
    if (!lv) return;
    gl.deleteVertexArray(lv.bed.vao);
    for (const b of lv.bed.buffers) gl.deleteBuffer(b);
    for (const layer of lv.layers) { gl.deleteVertexArray(layer.vao); gl.deleteBuffer(layer.instances); }
    lv = null;
  }

  function setWorld(world) {
    prepare();
    dispose();
    const { nx, nz, xs, zs, h, normals, cell } = world.grid, n = nx * nz;

    // --- the seabed: position, and the normal with the shade of the kelp over it
    const pos = new Float32Array(n * 3), nrm = new Int8Array(normals);
    for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) { pos[k * 3] = xs[i]; pos[k * 3 + 1] = h[k]; pos[k * 3 + 2] = zs[j]; }
    for (const s of world.stands) {
      const reach = s.r + 1.6;
      const i0 = Math.max(0, Math.floor((s.x - reach - xs[0]) / cell)), i1 = Math.min(nx - 1, Math.ceil((s.x + reach - xs[0]) / cell));
      const j0 = Math.max(0, Math.floor((s.z - reach - zs[0]) / cell)), j1 = Math.min(nz - 1, Math.ceil((s.z + reach - zs[0]) / cell));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const shade = Math.round(127 * (1 - smoothstep(0.45 * s.r, reach, Math.hypot(xs[i] - s.x, zs[j] - s.z)))), o = (j * nx + i) * 4 + 3;
          if (shade > nrm[o]) nrm[o] = shade;
        }
      }
    }
    const index = new Uint32Array((nx - 1) * (nz - 1) * 6);
    for (let j = 0, o = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, e = c + 1;
        if (Math.abs(h[b] - h[c]) <= Math.abs(h[a] - h[e])) { index[o++] = a; index[o++] = b; index[o++] = c; index[o++] = b; index[o++] = e; index[o++] = c; }
        else { index[o++] = a; index[o++] = b; index[o++] = e; index[o++] = a; index[o++] = e; index[o++] = c; }
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffers = [buffer(gl, gl.ARRAY_BUFFER, pos)];
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    buffers.push(buffer(gl, gl.ARRAY_BUFFER, nrm));
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, true, 0, 0);
    buffers.push(buffer(gl, gl.ELEMENT_ARRAY_BUFFER, index));

    // --- what stands on it, in order along the channel
    const fronds = alongChannel(world.kelp, KELP_STRIDE, o => world.kelp[o + 7] < 0.5);
    const blades = alongChannel(world.kelp, KELP_STRIDE, o => world.kelp[o + 7] >= 0.5);
    const rocks = alongChannel(world.rocks, SEA_ROCK_STRIDE);
    const layer = (mesh, set, usage) => Object.assign(instancedLayer(mesh, set.data, usage), { z: set.z, count: set.count });
    const kelp = layer(shared.kelp, fronds), grass = layer(shared.grass, blades), rock = layer(shared.ball, rocks);
    const jellyData = new Float32Array(world.jellies);
    const jelly = Object.assign(instancedLayer(shared.jelly, jellyData, gl.DYNAMIC_DRAW), { count: world.jellyCount, data: jellyData, order: new Float32Array(world.jellyCount) });
    const speckData = new Float32Array(SPECKS * 8);
    const specks = Object.assign(instancedLayer(shared.streak, speckData, gl.DYNAMIC_DRAW), { data: speckData, fresh: true });
    gl.bindVertexArray(null);

    // the sun as it stands once the surface has bent it, and two directions square to it
    const s = world.sun, k = 1 / 1.33, sx = s[0] * k, sz = s[2] * k, sy = Math.sqrt(1 - sx * sx - sz * sz);
    const ax = [sy, -sx, 0], al = Math.hypot(ax[0], ax[1]);
    const X = [ax[0] / al, ax[1] / al, 0], Z = [sy * X[2] - sz * X[1], sz * X[0] - sx * X[2], sx * X[1] - sy * X[0]];
    lv = {
      world, bed: { vao, buffers, rowIndices: (nx - 1) * 6, rows: nz - 1, z0: zs[0], cell },
      kelp, grass, rock, jelly, specks, layers: [kelp, grass, rock, jelly, specks],
      sun: [sx, sy, sz], shaftX: X, shaftZ: Z, rnd: mulberry32(world.seed + 5), last: null
    };
  }

  const C = [0, 0, 0];
  /** The specks go where the water goes. Those left behind come in again on the far side. */
  function drift(view, eye) {
    const { world, specks, rnd } = lv, P = specks.data, t = view.seaTime || 0;
    const dt = lv.last === null ? 0 : clamp(view.time - lv.last, 0, 0.1);
    lv.last = view.time;
    for (let i = 0, o = 0; i < SPECKS; i++, o += 8) {
      if (specks.fresh) {
        P[o] = eye[0] + (rnd() * 2 - 1) * BOX; P[o + 1] = eye[1] + (rnd() * 2 - 1) * BOX_Y; P[o + 2] = eye[2] + (rnd() * 2 - 1) * BOX;
        P[o + 3] = 0.011 + 0.03 * rnd() * rnd();
      }
      let x = P[o], y = P[o + 1], z = P[o + 2];
      world.currentAt(x, y, z, t, C);
      // each has a slow way of its own, so still water is not dead water
      const own = i * 2.399 + view.time * 0.3;
      const vx = C[0] + 0.05 * Math.sin(own), vy = C[1] + 0.03 * Math.sin(own * 1.3 + 1), vz = C[2] + 0.05 * Math.cos(own * 0.8);
      x += vx * dt; y += vy * dt; z += vz * dt;
      let again = false;
      if (Math.abs(x - eye[0]) > BOX) { x = eye[0] + ((((x - eye[0] + BOX) % (2 * BOX)) + 2 * BOX) % (2 * BOX)) - BOX; again = true; }
      if (Math.abs(z - eye[2]) > BOX) { z = eye[2] + ((((z - eye[2] + BOX) % (2 * BOX)) + 2 * BOX) % (2 * BOX)) - BOX; again = true; }
      if (Math.abs(y - eye[1]) > BOX_Y) { y = eye[1] + ((((y - eye[1] + BOX_Y) % (2 * BOX_Y)) + 2 * BOX_Y) % (2 * BOX_Y)) - BOX_Y; again = true; }
      if (again && !specks.fresh) y = eye[1] + (rnd() * 2 - 1) * BOX_Y;
      P[o] = x; P[o + 1] = y; P[o + 2] = z;
      P[o + 4] = vx; P[o + 5] = vy; P[o + 6] = vz;
      P[o + 7] = y > -0.25 || y < world.heightAt(x, z) + 0.12 ? 0 : 0.35 + 0.65 * ((i * 0.618) % 1);
    }
    specks.fresh = false;
    gl.bindBuffer(gl.ARRAY_BUFFER, specks.instances);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, P);
  }

  /**
   * view: as for the canyon, with `seaTime` (the time of the swim, which the jellyfish and the swell go by).
   * camera: { viewProj, eye, R, U, F, fx, fy, W, H }
   */
  function render(view, camera) {
    if (!lv) return;
    const { world, bed } = lv, { eye, W, H } = camera, t = view.seaTime || 0;
    const common = pr => {
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u('uViewProj'), false, camera.viewProj);
      gl.uniform3fv(pr.u('uEye'), eye);
      gl.uniform3fv(pr.u('uSunIn'), lv.sun);
      gl.uniform3fv(pr.u('uShaftX'), lv.shaftX);
      gl.uniform3fv(pr.u('uShaftZ'), lv.shaftZ);
      gl.uniform1f(pr.u('uTime'), view.time);
      gl.uniform1f(pr.u('uExposure'), 1.0);
    };
    const run = layer => { const first = firstAtLeast(layer.z, eye[2] - REACH); return [first, firstAtLeast(layer.z, eye[2] + REACH) - first]; };

    gl.viewport(0, 0, W, H);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    const pulse = 0.5 + 0.5 * Math.sin(view.time * 2.4), g = world.goal;

    // --- the seabed, as far along the channel as the water lets through
    let pr = prog.bed;
    common(pr);
    gl.uniform4f(pr.u('uGoal'), g.x, g.z, g.r, pulse);
    const j0 = clamp(Math.floor((eye[2] - REACH - bed.z0) / bed.cell), 0, bed.rows), j1 = clamp(Math.ceil((eye[2] + REACH - bed.z0) / bed.cell), 0, bed.rows);
    gl.bindVertexArray(bed.vao);
    if (j1 > j0) gl.drawElements(gl.TRIANGLES, (j1 - j0) * bed.rowIndices, gl.UNSIGNED_INT, j0 * bed.rowIndices * 4);

    pr = prog.rock;
    common(pr);
    drawRun(lv.rock, ...run(lv.rock));

    pr = prog.kelp;
    common(pr);
    const S = world.surge;
    gl.uniform4f(pr.u('uSurge'), S ? S.amp * Math.sin(S.rate * t) : 0, S ? S.from : 0, S ? S.to : 0, 0);
    drawRun(lv.kelp, ...run(lv.kelp));
    drawRun(lv.grass, ...run(lv.grass));

    // --- the water behind everything, and the surface overhead
    pr = prog.water;
    common(pr);
    gl.uniform3f(pr.u('uCamR'), camera.R[0] / camera.fx, camera.R[1] / camera.fx, camera.R[2] / camera.fx);
    gl.uniform3f(pr.u('uCamU'), camera.U[0] / camera.fy, camera.U[1] / camera.fy, camera.U[2] / camera.fy);
    gl.uniform3fv(pr.u('uCamF'), camera.F);
    gl.bindVertexArray(screenVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // --- what light adds: the column over the ring, the jellyfish, the specks
    gl.enable(gl.BLEND); gl.depthMask(false);
    gl.blendFunc(gl.ONE, gl.ONE);
    pr = prog.beacon;
    common(pr);
    gl.uniform4f(pr.u('uAt'), g.x, g.y, g.z, g.r);
    gl.uniform1f(pr.u('uGlow'), pulse);
    gl.bindVertexArray(shared.columnVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    if (lv.jelly.count) {
      // furthest first, so that a near bell is seen over a far one
      const J = lv.jelly, src = world.jellies, n = J.count, order = Array.from({ length: n }, (_, i) => i);
      for (let i = 0; i < n; i++) J.order[i] = (src[i * JELLY_STRIDE] - eye[0]) ** 2 + (src[i * JELLY_STRIDE + 2] - eye[2]) ** 2;
      order.sort((a, b) => J.order[b] - J.order[a]);
      let shown = 0;
      for (const i of order) {
        if (J.order[i] > REACH * REACH) continue;
        J.data.set(src.subarray(i * JELLY_STRIDE, (i + 1) * JELLY_STRIDE), shown * 8);
        shown++;
      }
      if (shown) {
        gl.bindBuffer(gl.ARRAY_BUFFER, J.instances);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, J.data, 0, shown * 8);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        pr = prog.jelly;
        common(pr);
        gl.uniform1f(pr.u('uSeaTime'), t);
        drawRun(J, 0, shown);
      }
    }

    drift(view, eye);
    gl.blendFunc(gl.ONE, gl.ONE);
    pr = prog.drift;
    common(pr);
    gl.uniform2f(pr.u('uViewport'), W, H);
    gl.uniform1f(pr.u('uPixels'), camera.fy * H / 2);
    drawRun(lv.specks, 0, SPECKS);

    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  return { setWorld, render, dispose };
}
