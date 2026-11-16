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
