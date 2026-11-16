// Checks for the Los Angeles sand table that need neither a browser nor the network:
// page hygiene under the site's CSP, the module graph, the data bundle format and the solar maths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { JSDOM } from 'jsdom';
import { parseBundle, fromBase64 } from '../la-sandbox/js/data.js';
import { indexTiles, decodeSimple, decodePolys, decodeRoads, decodeDecals } from '../la-sandbox/js/packs.js';
import { GEO, lonLatToXZ, xzToLonLat } from '../la-sandbox/js/config.js';
import { sunState, sunTimes, isDST, moonState } from '../la-sandbox/js/astro.js';

const root = new URL('../la-sandbox/', import.meta.url);
const read = (p) => readFileSync(new URL(p, root));
const bundle = (p) => parseBundle(new Uint8Array(gunzipSync(read(p))));

test('page loads only local module code and no inline script, as the site CSP requires', () => {
  const html = read('index.html').toString('utf8');
  const d = new JSDOM(html).window.document;
  assert.equal(d.documentElement.lang, 'zh-Hant');
  assert.ok(d.title.trim());
  for (const s of d.querySelectorAll('script')) {
    assert.ok(s.getAttribute('src'), 'inline script would need a CSP hash');
    assert.equal(s.textContent.trim(), '');
    assert.ok(existsSync(new URL(s.getAttribute('src'), root)));
  }
  assert.doesNotMatch(html, /\son(?:click|load|error|input|change|submit)\s*=/i);
  for (const l of d.querySelectorAll('link[rel=stylesheet]')) assert.ok(existsSync(new URL(l.getAttribute('href'), root)));
  for (const id of ['scene', 'time', 'btn-play', 'btn-walk', 'card', 'drawer', 'list-landmarks', 'list-cities', 'walk-hud', 'about']) assert.ok(d.getElementById(id), id);
  // every control has an accessible name
  for (const b of d.querySelectorAll('button')) assert.ok((b.getAttribute('aria-label') || b.textContent).trim(), b.outerHTML.slice(0, 80));
});

test('every relative import in the app resolves to a file', () => {
  const dir = new URL('js/', root);
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.js')) continue;
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const [, spec] of src.matchAll(/(?:from|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) assert.ok(existsSync(new URL(spec, new URL(f, dir))), `${f} -> ${spec}`);
  }
});

test('projection constants match the data pipeline', () => {
  const py = readFileSync(new URL('../scripts/la-sandbox/geo.py', import.meta.url), 'utf8');
  const num = (name) => Number(py.match(new RegExp(`${name}\\s*,?[^=\\n]*=\\s*(-?[\\d.]+)`))[1]);
  assert.equal(num('LAT0'), GEO.LAT0);
  const pair = (a) => py.match(new RegExp(`${a}\\s*=\\s*(-?[\\d.]+),\\s*(-?[\\d.]+)`)).slice(1).map(Number);
  assert.deepEqual(pair('LAT0, LON0'), [GEO.LAT0, GEO.LON0]);
  assert.deepEqual(pair('XMIN, XMAX'), [GEO.XMIN, GEO.XMAX]);
  const [nmin, nmax] = pair('NMIN, NMAX');
  assert.deepEqual([-nmax, -nmin], [GEO.ZMIN, GEO.ZMAX]);
  assert.equal(num('TILE'), GEO.TILE);
  // round trip, and the origin sits in downtown Los Angeles
  const [x, z] = lonLatToXZ(-118.2437, 34.0522);
  assert.ok(Math.hypot(x, z) < 700);
  const [lon, lat] = xzToLonLat(x, z);
  assert.ok(Math.abs(lon + 118.2437) < 1e-9 && Math.abs(lat - 34.0522) < 1e-9);
});

test('manifest lists exactly the packs on disk and every asset fits the host limit', () => {
  const man = JSON.parse(read('data/manifest.json'));
  const onDisk = readdirSync(new URL('data/packs/', root)).map((f) => f.replace(/^p_|\.bin$/g, '')).sort();
  assert.deepEqual([...man.packs].sort(), onDisk);
  for (const f of ['terrain.bin', 'skyline.bin', 'roads_major.bin', 'world.bin', 'places.json', 'ground/L0.webp', 'ground/normal.jpg', 'ground/lights.webp', 'ground/veg.webp', 'ground/outer.webp', 'ground/outer_n.jpg']) {
    assert.ok(existsSync(new URL('data/' + f, root)), f);
  }
  for (let sx = 0; sx < 8; sx++) for (let sz = 0; sz < 5; sz++) assert.ok(existsSync(new URL(`data/ground/c_${sx}_${sz}.webp`, root)));
  const walk = (u) => readdirSync(u, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(new URL(e.name + '/', u)) : [statSync(new URL(e.name, u)).size]);
  assert.ok(Math.max(...walk(new URL('data/', root))) < 25 * 1024 * 1024, 'Cloudflare static assets are capped at 25 MiB per file');
});

test('base64 bundle transport decodes to the same bytes', () => {
  const raw = read('data/world.bin');
  const text = Buffer.from(raw.toString('base64').replace(/(.{76})/g, '$1\n') + '\n', 'ascii');
  const back = fromBase64(new Uint8Array(text));
  assert.equal(back.length, raw.length);
  assert.ok(Buffer.from(back).equals(raw));
  for (const n of [0, 1, 2, 3, 4, 5]) {
    const b = Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + 11) & 255));
    assert.ok(Buffer.from(fromBase64(new Uint8Array(Buffer.from(b.toString('base64'), 'ascii')))).equals(b), String(n));
  }
});

test('terrain bundle: 40 sections tile the region and indices stay in range', () => {
  const { meta, arrays } = bundle('data/terrain.bin');
  assert.equal(meta.sections.length, 40);
  assert.deepEqual([meta.inner.xmin, meta.inner.xmax, meta.inner.zmin, meta.inner.zmax], [GEO.XMIN, GEO.XMAX, GEO.ZMIN, GEO.ZMAX]);
  let area = 0;
  for (const s of meta.sections) {
    const v = arrays[s.k + 'v'], i = arrays[s.k + 'i'];
    assert.equal(v.length % 3, 0); assert.equal(i.length % 3, 0);
    let max = 0; for (const k of i) if (k > max) max = k;
    assert.ok(max < v.length / 3);
    area += s.w * s.d;
  }
  assert.equal(area, (GEO.XMAX - GEO.XMIN) * (GEO.ZMAX - GEO.ZMIN));
  // Mount San Antonio is the highest point of the model, a little over 3,000 m
  const top = Math.max(...meta.sections.map((s) => s.ymax));
  assert.ok(top > 3000 && top < 3100, String(top));
});

test('detail zone: the lidar patch sits on the base terrain and every rebuilt house is well formed', () => {
  const index = JSON.parse(read('data/detail/index.json'));
  assert.equal(index.zones.length, 1);
  const z = index.zones[0];
  const [x0, z0, x1, z1] = z.rect;
  assert.ok(x0 > GEO.XMIN && x1 < GEO.XMAX && z0 > GEO.ZMIN && z1 < GEO.ZMAX);
  assert.ok(z.zh && z.desc && z.facts.length >= 3, 'the zone is listed with the landmarks');
  assert.ok(existsSync(new URL('data/' + z.bundle.replace(/\.bin$/, '.webp'), root)));
  const { meta, arrays } = bundle('data/' + z.bundle);
  assert.deepEqual(meta.origin, [x0, z0]);
  assert.deepEqual(meta.size, [x1 - x0, z1 - z0]);
  // the loader borrows the imagery of the terrain section under the patch, so the patch must lie inside one section
  const terr = bundle('data/terrain.bin');
  const secs = terr.meta.sections.filter((s) => x0 >= s.x0 && x1 <= s.x0 + s.w && z0 >= s.z0 && z1 <= s.z0 + s.d);
  assert.equal(secs.length, 1);
  const sec = secs[0], sv = terr.arrays[sec.k + 'v'], si = terr.arrays[sec.k + 'i'];
  const baseHeight = (x, zz) => {
    for (let t = 0; t < si.length; t += 3) {
      const a = si[t] * 3, b = si[t + 1] * 3, c = si[t + 2] * 3;
      const ax = sec.x0 + sv[a] * sec.unit, az = sec.z0 + sv[a + 1] * sec.unit, bx = sec.x0 + sv[b] * sec.unit, bz = sec.z0 + sv[b + 1] * sec.unit, cx = sec.x0 + sv[c] * sec.unit, cz = sec.z0 + sv[c + 1] * sec.unit;
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(den) < 1e-6) continue;
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (zz - cz)) / den, l2 = ((cz - az) * (x - cx) + (ax - cx) * (zz - cz)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      return (l1 * sv[a + 2] + l2 * sv[b + 2] + l3 * sv[c + 2]) * terr.meta.hq - terr.meta.hoff;
    }
    return NaN;
  };
  const tv = arrays.tv, ti = arrays.ti, T = meta.terrain;
  assert.equal(tv.length % 3, 0); assert.equal(ti.length % 3, 0);
  let tmax = 0; for (const k of ti) if (k > tmax) tmax = k;
  assert.ok(tmax < tv.length / 3);
  let rim = 0, worst = 0;
  for (let i = 0; i < tv.length; i += 3) {
    assert.ok(tv[i] < T.nx && tv[i + 1] < T.nz);
    if (tv[i] !== 0 && tv[i] !== T.nx - 1 && tv[i + 1] !== 0 && tv[i + 1] !== T.nz - 1) continue;
    const d = Math.abs(T.hmin + tv[i + 2] * T.hq - baseHeight(x0 + tv[i], z0 + tv[i + 1]));
    rim++; if (d > worst) worst = d;
  }
  assert.ok(rim > 40 && worst < 0.1, `rim vertices ${rim}, worst step ${worst.toFixed(3)} m`);
  // house mesh
  const n = arrays.hp.length / 3;
  assert.equal(arrays.hn.length, n * 4); assert.equal(arrays.hu.length, n * 2); assert.equal(arrays.hc.length, n * 4); assert.equal(arrays.hd.length, n * 4);
  let imax = 0; for (const k of arrays.hi) if (k > imax) imax = k;
  assert.ok(imax < n);
  const mats = new Set(Object.values(meta.mesh.mats)), per = new Uint32Array(meta.houses.length);
  for (let i = 0; i < n; i++) {
    assert.ok(mats.has(arrays.hn[4 * i + 3]));
    const h = arrays.hd[4 * i + 2] + 256 * arrays.hd[4 * i + 3];
    assert.ok(h < meta.houses.length);
    per[h]++;
  }
  assert.ok(per.every((c) => c > 20), 'every house has geometry');
  assert.equal(meta.houses.length, z.houses);
  for (const h of meta.houses) {
    assert.ok(h.ring.length >= 6 && h.ring.length % 2 === 0);
    assert.ok(h.ridge > 2.5 && h.ridge < 14 && h.y1 > h.g[1] && h.g[1] >= h.g[0], h.a);
    for (let k = 1; k < h.floors.length; k++) assert.ok(h.floors[k] < h.floors[k - 1]);
    // houses keep off the rim, where the patch ground is blended into the coarser base terrain
    for (let i = 0; i < h.ring.length; i += 2) assert.ok(h.ring[i] > x0 + 46 && h.ring[i] < x1 - 46 && h.ring[i + 1] > z0 + 46 && h.ring[i + 1] < z1 - 46, h.a);
  }
  // 2403 Pointer Drive as the point cloud shows it: a 6:12 hip roof with its ridge 9 m over the pad, on a lot that
  // falls more than 2.5 m, hence one storey at the driveway and two at the garden
  const me = meta.houses.find((h) => h.a === '2403 Pointer Drive');
  assert.ok(me);
  assert.ok(Math.abs(me.pitch - 26.57) < 1 && Math.abs(me.ridge - 9.0) < 0.4, `${me.pitch} ${me.ridge}`);
  assert.equal(me.floors.length, 2);
  assert.ok(me.g[1] - me.g[0] > 2.5 && Math.abs(me.floors[0] - me.g[1]) < 0.6);
  assert.ok(me.gar >= 1 && me.win >= 10 && me.pts > 1000);
  const [ax, az] = lonLatToXZ(-117.856704, 33.979483);          // its address point in the Overture addresses theme
  assert.ok(Math.hypot(ax - me.c[0], az - me.c[1]) < 12);
  assert.equal(arrays.tr.length, meta.trees.n * 6);
});

test('a city pack decodes into plausible buildings, roads and ground features', () => {
  const [x, z] = lonLatToXZ(-118.2544, 34.0511);      // U.S. Bank Tower
  const tx = Math.floor((x - GEO.XMIN) / GEO.TILE), tz = Math.floor((z - GEO.ZMIN) / GEO.TILE);
  const pack = bundle(`data/packs/p_${Math.floor(tx / GEO.PACK)}_${Math.floor(tz / GEO.PACK)}.bin`);
  const tiles = indexTiles(pack);
  const rec = tiles.get(tx + ',' + tz);
  assert.ok(rec, 'downtown tile present');
  const s = decodeSimple(rec), p = decodePolys(rec), r = decodeRoads(rec), d = decodeDecals(rec);
  assert.ok(s.n > 20 && p.n > 200 && r.n > 100);
  for (let i = 0; i < s.n; i++) {
    assert.ok(s.x[i] >= 0 && s.x[i] < GEO.TILE && s.z[i] >= 0 && s.z[i] < GEO.TILE);
    assert.ok(s.h[i] > 1 && s.h[i] < 40 && s.hw[i] > 0 && s.hl[i] >= s.hw[i] - 0.26);
  }
  assert.equal(p.vertStart[p.vertStart.length - 1], p.verts.length / 2);
  for (let b = 0; b < p.n; b++) assert.ok(p.h[b] > 0 && p.h[b] < 30.1, 'taller buildings live in the skyline bundle');
  assert.ok(r.names.some((n) => /Street|Avenue|Boulevard/.test(n)));
  assert.equal(r.start[r.n], r.pts.length / 2);
  if (d) assert.equal(d.start[d.n], d.pts.length / 2);
});

test('skyline bundle holds the named towers near their surveyed heights', () => {
  const sky = bundle('data/skyline.bin');
  const names = new Map();
  for (const rec of indexTiles(sky).values()) {
    const p = decodePolys(rec);
    for (const [i, nm] of p.names) {
      let h = 0, e = i; do { h = Math.max(h, p.h[e]); e++; } while (e < p.n && p.group[e]);
      names.set(nm, Math.max(names.get(nm) || 0, h));
    }
  }
  // the mapped parts stop at the roof deck; the sail and spire up to 335 m are modelled in landmarks3d.js
  assert.ok(names.get('Wilshire Grand Building') > 240 && names.get('Wilshire Grand Building') < 336);
  assert.ok(Math.abs(names.get('U.S. Bank Tower') - 310) < 3);
  assert.ok(names.get('Los Angeles City Hall') > 120, 'the tower comes from building parts, not the 20 m podium outline');
});

test('landmarks and cities are complete, unique and inside the model', () => {
  const places = JSON.parse(read('data/places.json'));
  assert.ok(places.landmarks.length >= 80);
  const ids = new Set();
  for (const l of places.landmarks) {
    assert.ok(!ids.has(l.id), l.id); ids.add(l.id);
    assert.ok(l.zh && l.en && l.desc && l.cat && l.facts.length, l.id);
    assert.ok(l.x > GEO.XMIN && l.x < GEO.XMAX && l.z > GEO.ZMIN && l.z < GEO.ZMAX, l.id);
    for (const f of l.facts) assert.equal(f.length, 2);
  }
  for (const id of ['hollywood-sign', 'griffith-observatory', 'santa-monica-pier', 'lax', 'disneyland', 'rose-bowl', 'queen-mary']) assert.ok(ids.has(id), id);
  const la = places.cities.find((c) => c.n === 'Los Angeles');
  assert.equal(la.zh, '洛杉磯');
  assert.ok(la.pop > 3.5e6 && la.rings.length > 1);
  for (const n of ['Long Beach', 'Pasadena', 'Santa Monica', 'Beverly Hills', 'Burbank', 'Glendale', 'Anaheim', 'Torrance', 'Inglewood']) {
    const c = places.cities.find((q) => q.n === n);
    assert.ok(c && c.zh && c.rings.length, n);
  }
});

test('sun: noon altitude, day length and daylight saving follow Los Angeles through the year', () => {
  const june = new Date(2026, 5, 21), dec = new Date(2026, 11, 21), nov = new Date(2026, 10, 16);
  assert.ok(isDST(june) && !isDST(dec) && !isDST(nov));
  assert.ok(!isDST(new Date(2026, 2, 7)) && isDST(new Date(2026, 2, 8)) && isDST(new Date(2026, 9, 31)) && !isDST(new Date(2026, 10, 1)));
  const tj = sunTimes(june), td = sunTimes(dec), tn = sunTimes(nov);
  // culmination: 90 - latitude +/- obliquity
  assert.ok(Math.abs(sunState(june, tj.noon).elev - (90 - 34.05 + 23.44)) < 0.3);
  assert.ok(Math.abs(sunState(dec, td.noon).elev - (90 - 34.05 - 23.44)) < 0.3);
  assert.ok(Math.abs(sunState(june, tj.noon).az - 180) < 1.5);
  // published times: 21 Jun 05:42 / 20:08 PDT, 21 Dec 06:55 / 16:48 PST, 16 Nov 06:26 / 16:49 PST
  const near = (h, hh, mm) => Math.abs(h - (hh + mm / 60)) < 4 / 60;
  assert.ok(near(tj.sunrise, 5, 42) && near(tj.sunset, 20, 8), `${tj.sunrise} ${tj.sunset}`);
  assert.ok(near(td.sunrise, 6, 55) && near(td.sunset, 16, 48), `${td.sunrise} ${td.sunset}`);
  assert.ok(near(tn.sunrise, 6, 26) && near(tn.sunset, 16, 49), `${tn.sunrise} ${tn.sunset}`);
  // the sun rises in the east, sets in the west, and is below the horizon at midnight
  assert.ok(sunState(nov, 7).dir[0] > 0.5 && sunState(nov, 16).dir[0] < -0.5 && sunState(nov, 0).elev < -40);
  const m = moonState(nov, 22, sunState(nov, 22));
  assert.ok(m.illum >= 0 && m.illum <= 1 && Math.abs(Math.hypot(...m.dir) - 1) < 1e-6);
});
