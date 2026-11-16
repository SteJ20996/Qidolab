// Streaming city: decides which 2 km tiles need which layers, builds them inside a per-frame time budget
// and drops them again when the camera leaves. Tall buildings and freeways are global and always present.
import * as THREE from '../vendor/three.module.min.js';
import { GEO } from './config.js';
import { loadBundle, loadJSON, loadPixels } from './data.js';
import { PackStore, indexTiles, tileOrigin, decodeSimple, decodePolys, decodeRoads, decodeDecals, decodeTrees } from './packs.js';
import { HouseLayer } from './houses.js';
import { BlockLayer } from './blocks.js';
import { RoadLayer } from './roads.js';
import { Props } from './props.js';
import { DetailZones } from './detail.js';

const HALF = GEO.TILE / 2, DIAG = HALF * Math.SQRT2;
const MID = (c) => (c >= 3 && c <= 5) || c === 7 || c >= 10;
const MINOR = (c) => c === 6;
const MAJOR = () => true;

// Shared attributes must leave the geometry before dispose(), otherwise three frees their GPU buffers too.
function disposeGeo(geo, shared) {
  if (!geo) return;
  if (shared) { for (const k of shared) geo.deleteAttribute(k); geo.setIndex(null); }
  geo.dispose();
}

export class City {
  constructor(app, manifest) {
    this.app = app;
    const { env, scene, terrain } = app;
    this.terrain = terrain;
    this.q = app.state.quality;
    this.store = new PackStore(new Set(manifest.packs));
    this.houses = new HouseLayer(env);
    this.blocks = new BlockLayer(env);
    this.skyBlocks = BlockLayer.always(env);
    this.roads = new RoadLayer(env);
    this.group = new THREE.Group(); this.group.name = 'city';
    scene.add(this.group);
    this.shadowScene = new THREE.Scene();
    this.tiles = new Map();
    this.extras = [];              // optional layer plug-ins (props, traffic)
    this.global = { sky: [], roads: [] };
    this.xmin = GEO.XMIN; this.zmin = GEO.ZMIN;
    this.frame = 0;
    this.buildCount = 0;
    this.version = 0;              // bumps whenever shadow casters change
    this.zones = null;             // detail zones (lidar-rebuilt blocks)
    this.applyQuality();
  }

  // Decoded buildings of a tile, without the ones a detail zone has rebuilt.
  simpleOf(t) {
    if (t.dec.simple) return t.dec.simple;
    let d = decodeSimple(t.rec);
    const zn = this.zones && this.zones.touches(t.ox, t.oz, GEO.TILE);
    if (d && zn) {
      const keep = [];
      for (let i = 0; i < d.n; i++) if (!this.zones.houseAt(t.ox + d.x[i], t.oz + d.z[i], 1.5)) keep.push(i);
      if (keep.length < d.n) {
        const out = { n: keep.length };
        for (const k of ['x', 'z', 'hw', 'hl', 'ang', 'h', 'cls', 'roof']) { out[k] = new d[k].constructor(keep.length); keep.forEach((src, j) => { out[k][j] = d[k][src]; }); }
        d = out;
      }
    }
    return (t.dec.simple = d);
  }
  polysOf(t) {
    if (t.dec.polys) return t.dec.polys;
    const d = decodePolys(t.rec);
    const zn = this.zones && this.zones.touches(t.ox, t.oz, GEO.TILE);
    if (d && zn) {
      const skip = new Uint8Array(d.n);
      let any = false;
      for (let b = 0; b < d.n; b++) {
        const r0 = d.ringStart[b], s = d.vertStart[r0], e = d.vertStart[r0 + 1];
        let cx = 0, cz = 0;
        for (let i = s; i < e; i++) { cx += d.verts[2 * i]; cz += d.verts[2 * i + 1]; }
        if (this.zones.houseAt(t.cx + cx / (e - s), t.cz + cz / (e - s), 1.5)) { skip[b] = 1; any = true; }
      }
      // every part of a building goes with its first part
      for (let b = 1; b < d.n; b++) if (d.group[b] && skip[b - 1]) skip[b] = 1;
      if (any) d.skip = skip;
    }
    return (t.dec.polys = d);
  }

  // Throw away everything built on the ground of this rectangle; it is rebuilt against the current terrain.
  invalidate(x0, z0, x1, z1) {
    for (const t of this.tiles.values()) {
      if (t.ox > x1 + 60 || t.ox + GEO.TILE < x0 - 60 || t.oz > z1 + 60 || t.oz + GEO.TILE < z0 - 60) continue;
      for (const k of Object.keys(this.ranges)) this._drop(t, k);
      for (const ex of this.extras) if (t.L[ex.name]) { ex.drop(t, t.L[ex.name]); t.L[ex.name] = null; }
      t.dec = {};
      t.y = this.terrain.height(t.cx, t.cz);
    }
    this.version++;
  }

  applyQuality() {
    const q = this.q;
    this.houses.setRange(q.house);
    this.blocks.setRange(q.block);
    this.ranges = { houses: q.house, blocks: q.block, roadsMid: q.roadMid, roadsMinor: q.roadMinor };
  }

  async loadGlobal(progress) {
    progress(0.1, '載入天際線與高速公路…');
    const [sky, major] = await Promise.all([loadBundle('skyline.bin'), loadBundle('roads_major.bin')]);
    const terrain = this.terrain;
    // global layers are merged into 16 km blocks: few draw calls, still frustum-culled
    const BLOCK = 8;
    const groupBy = (tiles, decode) => {
      const m = new Map();
      for (const rec of tiles.values()) {
        const k = Math.floor(rec.tx / BLOCK) + ',' + Math.floor(rec.tz / BLOCK);
        const [ox, oz] = tileOrigin(rec.tx, rec.tz);
        if (!m.has(k)) m.set(k, { bx: Math.floor(rec.tx / BLOCK), bz: Math.floor(rec.tz / BLOCK), sets: [] });
        m.get(k).sets.push({ data: decode(rec), ox: ox + HALF, oz: oz + HALF, tx: rec.tx, tz: rec.tz });
      }
      return [...m.values()];
    };
    const centre = (g) => [GEO.XMIN + (g.bx + 0.5) * BLOCK * GEO.TILE, GEO.ZMIN + (g.bz + 0.5) * BLOCK * GEO.TILE];
    this.skyData = [];
    for (const g of groupBy(indexTiles(sky), decodePolys)) {
      const [cx, cz] = centre(g);
      const built = this.skyBlocks.build(g.sets, cx, cz, terrain);
      if (!built) continue;
      this.group.add(built.walls, built.roofs);
      this.shadowScene.add(built.shadowWalls, built.shadowRoofs);
      for (const st of g.sets) this.skyData.push(st);
    }
    progress(0.6, '鋪設高速公路…');
    this.majorData = [];
    for (const g of groupBy(indexTiles(major), decodeRoads)) {
      const [cx, cz] = centre(g);
      const built = this.roads.build(g.sets, cx, cz, terrain, MAJOR, 1e9);
      if (!built) continue;
      this.group.add(built.mesh);
      for (const st of g.sets) this.majorData.push(st);
    }
    progress(1, '');
  }

  tileState(tx, tz) {
    const key = tx + ',' + tz;
    let t = this.tiles.get(key);
    if (!t) {
      const [ox, oz] = tileOrigin(tx, tz);
      t = { key, tx, tz, ox, oz, cx: ox + HALF, cz: oz + HALF, rec: null, empty: false, L: {}, dec: {}, dist: 0, y: this.terrain.height(ox + HALF, oz + HALF) };
      this.tiles.set(key, t);
    }
    return t;
  }

  // ---------------------------------------------------------------- layer builders
  _build(t, layer) {
    const terrain = this.terrain, rec = t.rec;
    if (layer === 'houses') {
      const d = this.simpleOf(t);
      const b = this.houses.build(d, t.ox, t.oz, terrain);
      if (b) { this.group.add(b.mesh); this.shadowScene.add(b.shadow); this.version++; }
      return b || true;
    }
    if (layer === 'blocks') {
      const d = this.polysOf(t);
      const b = this.blocks.build([{ data: d, ox: t.cx, oz: t.cz }], t.cx, t.cz, terrain);
      if (b) { this.group.add(b.walls, b.roofs); this.shadowScene.add(b.shadowWalls, b.shadowRoofs); this.version++; }
      return b || true;
    }
    if (layer === 'roadsMid' || layer === 'roadsMinor') {
      const d = t.dec.roads || (t.dec.roads = decodeRoads(rec));
      const b = this.roads.build([{ data: d, ox: t.cx, oz: t.cz }], t.cx, t.cz, terrain, layer === 'roadsMid' ? MID : MINOR, this.ranges[layer]);
      if (b) this.group.add(b.mesh);
      return b || true;
    }
    return true;
  }

  _drop(t, layer) {
    const b = t.L[layer];
    if (!b) return;
    if (b !== true) {
      if (layer === 'houses') { this.group.remove(b.mesh); this.shadowScene.remove(b.shadow); disposeGeo(b.geo, ['position', 'normal', 'aW']); this.version++; }
      else if (layer === 'blocks') {
        this.group.remove(b.walls, b.roofs); this.shadowScene.remove(b.shadowWalls, b.shadowRoofs);
        disposeGeo(b.wallGeo, ['position']); disposeGeo(b.roofGeo); this.version++;
      } else if (b.mesh) { this.group.remove(b.mesh); disposeGeo(b.geo); }
    }
    t.L[layer] = null;
  }

  // ---------------------------------------------------------------- per-frame
  update(dt) {
    this.frame++;
    const cam = this.app.camera.position;
    const R = this.ranges;
    const layers = Object.keys(R);
    let maxR = 0;
    for (const k of layers) maxR = Math.max(maxR, R[k]);
    for (const ex of this.extras) maxR = Math.max(maxR, ex.range || 0);
    const reach = maxR + DIAG;
    const tx0 = Math.max(0, Math.floor((cam.x - reach - GEO.XMIN) / GEO.TILE)), tx1 = Math.min(GEO.NTX - 1, Math.floor((cam.x + reach - GEO.XMIN) / GEO.TILE));
    const tz0 = Math.max(0, Math.floor((cam.z - reach - GEO.ZMIN) / GEO.TILE)), tz1 = Math.min(GEO.NTZ - 1, Math.floor((cam.z + reach - GEO.ZMIN) / GEO.TILE));
    const tasks = [];
    for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) {
      const [ox, oz] = tileOrigin(tx, tz);
      const dx = cam.x - (ox + HALF), dz = cam.z - (oz + HALF);
      const flat = Math.hypot(dx, dz);
      if (flat - DIAG > maxR) continue;
      const t = this.tileState(tx, tz);
      const dy = cam.y - t.y;
      // distance to the nearest point of the tile footprint, at ground level
      const near = Math.max(0, flat - DIAG);
      t.dist = Math.hypot(near, dy);
      t.seen = this.frame;
      if (t.empty) continue;
      for (const k of layers) if (!t.L[k] && t.dist < R[k]) tasks.push([t.dist + (k === 'houses' ? 300 : 0), t, k, null]);
      for (const ex of this.extras) if (!t.L[ex.name] && t.dist < ex.range && ex.ready(t)) tasks.push([t.dist + 600, t, ex.name, ex]);
    }
    tasks.sort((a, b) => a[0] - b[0]);
    const t0 = performance.now();
    let built = 0;
    for (const [, t, k, ex] of tasks) {
      if (!t.rec) {
        const rec = this.store.tile(t.tx, t.tz);
        if (rec === undefined) { t.empty = true; continue; }
        if (rec === null) continue;               // pack still downloading
        t.rec = rec;
      }
      t.L[k] = ex ? (ex.build(t) || true) : this._build(t, k);
      built++; this.buildCount++;
      if (performance.now() - t0 > this.q.buildMs) break;
    }
    this.pending = tasks.length - built;
    // unload with hysteresis
    if (this.frame % 20 === 0) {
      for (const t of this.tiles.values()) {
        const cx = cam.x - t.cx, cz = cam.z - t.cz;
        const d = Math.hypot(Math.max(0, Math.hypot(cx, cz) - DIAG), cam.y - t.y);
        let any = false;
        for (const k of layers) { if (t.L[k]) { if (d > R[k] * 1.25 + 300) this._drop(t, k); else any = true; } }
        for (const ex of this.extras) { if (t.L[ex.name]) { if (d > ex.range * 1.3 + 200) { ex.drop(t, t.L[ex.name]); t.L[ex.name] = null; } else any = true; } }
        if (!any && d > maxR * 1.4 + 1000) { t.dec = {}; this.tiles.delete(t.key); }
      }
    }
    for (const ex of this.extras) if (ex.update) ex.update(dt);
    if (this.zones) this.zones.update();
    if (this.lm3d) this.lm3d.update(this.app.state.time);
  }

  beforeRender() {}

  stats() {
    let h = 0, b = 0, r = 0;
    for (const t of this.tiles.values()) { if (t.L.houses) h++; if (t.L.blocks) b++; if (t.L.roadsMinor) r++; }
    return { tiles: this.tiles.size, houses: h, blocks: b, roads: r, pending: this.pending, packs: this.store.packs.size, loading: this.store.loading };
  }
}

export async function initCity(app, progress) {
  const manifest = await loadJSON('manifest.json');
  app.manifest = manifest;
  const city = new City(app, manifest);
  await city.loadGlobal(progress);
  const props = new Props(app, city);
  city.props = props;
  city.extras = props.layers;
  loadPixels('ground/veg.webp').then((v) => { props.veg = v; }).catch(() => { props.veg = { w: 1, h: 1, data: new Uint8Array([70]) }; });
  const { Landmarks3D } = await import('./landmarks3d.js');
  const lm3d = new Landmarks3D(app);
  lm3d.build(app.world, city);
  app.scene.add(lm3d.group);
  city.shadowScene.add(lm3d.shadowGroup);
  city.lm3d = lm3d;
  city.zones = await new DetailZones(app, city).init();
  // each zone is listed with the landmarks so it can be found and flown to
  for (const z of city.zones.zones) {
    const e = z.entry;
    if (e.zh && app.places) app.places.landmarks.push({ id: 'detail-' + e.name, zh: e.zh, en: e.en || e.title, cat: 'detail', x: e.centre[0], z: e.centre[1], y: e.centre[2] || 0, pri: 2, facts: e.facts || [], desc: e.desc || '', lift: 34, view: e.view || [340, 56, 35] });
  }
  app.city = city;
  void decodeDecals; void decodeTrees;
}
