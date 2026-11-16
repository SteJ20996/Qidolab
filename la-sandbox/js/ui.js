// Interface: time dock, tools, lists, info card, map labels, picking and the first-person HUD.
import * as THREE from '../vendor/three.module.min.js';
import { GEO, xzToLonLat } from './config.js';
import { sunState, sunTimes, formatClock } from './astro.js';
import { skySwatch } from './env.js';
import { Borders, Gazetteer } from './overlays.js';
import { pickBuilding, insideBuilding, streetNear } from './pick.js';

const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180;
const fmt = new Intl.NumberFormat('zh-Hant');

export const CATS = {
  tower: ['摩天大樓', '#8fd0ff'], culture: ['文化藝術', '#f2a84a'], film: ['影視娛樂', '#ff8fa3'], sports: ['體育場館', '#9be28a'],
  historic: ['歷史地標', '#e8c98a'], transport: ['交通建設', '#c9b6ff'], campus: ['學府', '#7fe0d0'], coast: ['海岸', '#62c6cb'],
  nature: ['自然', '#8fd48a'], park: ['主題樂園', '#ffb86b'], peak: ['山岳', '#e6e0d2'], detail: ['精細建模', '#ffd9a0'],
};
const CLS_ZH = ['建築', '獨棟住宅', '集合住宅', '商業建築', '辦公大樓', '工業／倉儲', '公共／教育／醫療', '宗教建築', '旅館', '停車場', '體育／表演場館', '附屬建物', '交通場站'];

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

class Labels {
  constructor(root) { this.root = root; this.items = []; this.vp = new THREE.Matrix4(); this.v = new THREE.Vector4(); this.frame = 0; }
  add(item) {
    item.shown = false; item.w = 0; item.h = 0;
    item.el.style.display = 'none';
    this.root.appendChild(item.el);
    this.items.push(item);
    return item;
  }
  update(camera, w, h, test) {
    this.frame++;
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const cp = camera.position, cand = [];
    for (const it of this.items) {
      let ok = test(it, cp);
      if (ok) {
        const v = this.v.set(it.x, it.y, it.z, 1).applyMatrix4(this.vp);
        if (v.w <= 0.1) ok = false;
        else {
          it.sx = (v.x / v.w * 0.5 + 0.5) * w; it.sy = (-v.y / v.w * 0.5 + 0.5) * h; it.depth = v.w;
          if (it.sx < -80 || it.sx > w + 80 || it.sy < -20 || it.sy > h + 60) ok = false;
        }
      }
      if (ok) cand.push(it);
      else if (it.shown) { it.shown = false; it.el.style.display = 'none'; }
    }
    cand.sort((a, b) => (a.rank - b.rank) || (a.depth - b.depth));
    const placed = [];
    for (const it of cand) {
      if (!it.w) { it.el.style.display = ''; it.w = it.el.offsetWidth || 60; it.h = it.el.offsetHeight || 16; if (!it.shown) it.el.style.display = 'none'; }
      const x0 = it.sx - it.w / 2 - 4, x1 = it.sx + it.w / 2 + 4, y1 = it.anchor === 'bottom' ? it.sy : it.sy + it.h / 2 + 2, y0 = y1 - it.h - 4;
      let hit = false;
      if (!it.force) for (const p of placed) { if (x0 < p[2] && x1 > p[0] && y0 < p[3] && y1 > p[1]) { hit = true; break; } }
      if (hit || placed.length > 90) { if (it.shown) { it.shown = false; it.el.style.display = 'none'; } continue; }
      placed.push([x0, y0, x1, y1]);
      if (!it.shown) { it.shown = true; it.el.style.display = ''; }
      it.el.style.transform = `translate(${(it.sx - it.w / 2).toFixed(1)}px, ${(y1 - it.h).toFixed(1)}px)`;
    }
  }
}

export class UI {
  constructor(app) {
    this.app = app;
    const { controls, env, state } = app;
    this.places = app.places;
    this.gaz = new Gazetteer(this.places);
    this.labels = new Labels($('labels'));
    this.borders = new Borders(this.places, app.terrain);
    app.scene.add(this.borders.group);
    this.show = { landmarks: true, cities: true, borders: true, nature: true };
    this.selected = null;
    this.placing = false;
    this.cat = null;
    this.statusT = 0;
    this.reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (this.touch) document.body.classList.add('touch');
    this._buildLabels();
    this._buildLists();
    this._bindTime();
    this._bindTools();
    this._bindDrawer();
    this._bindCard();
    this._bindWalk();
    this._about();
    controls.onPick = (x, y) => this.pick(x, y);
    controls.onExitWalk = () => this.exitWalk();
    controls.onLockChange = (locked) => { $('walk-help').textContent = locked ? 'W A S D 移動 · 滑鼠環顧 · Shift 加速 · F 飛行 · Esc 釋放滑鼠' : (this.touch ? '' : '點一下畫面鎖定滑鼠環顧，或直接拖曳 · W A S D 移動 · Esc 離開'); };
    controls.onJoy = (j, on) => { const k = $('joy-knob'); k.style.transform = `translate(${(j.x * 34).toFixed(1)}px, ${(j.y * 34).toFixed(1)}px)`; void on; };
    controls.onFlyChange = (on) => $('btn-fly').setAttribute('aria-pressed', String(on));
    controls.blocked = (x, z) => insideBuilding(app.city, app.terrain, x, z);
    const cv = $('scene');
    cv.addEventListener('pointerdown', () => { cv.classList.add('dragging'); if (controls.mode === 'walk' && !this.touch && !controls.locked) { /* lock on click-release, see pick() */ } });
    window.addEventListener('pointerup', () => cv.classList.remove('dragging'));
    window.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.code === 'Space' && controls.mode !== 'walk') { e.preventDefault(); this.togglePlay(); }
      if (e.code === 'KeyN' && controls.mode !== 'walk') controls.resetNorth();
      if (e.code === 'Escape') { if (this.placing) this.setPlacing(false); else if (!$('card').hidden && controls.mode !== 'walk') this.closeCard(); }
    });
    this.syncTime(true);
    void env; void state;
  }

  onReady() { this.syncTime(true); }

  // ------------------------------------------------------------------ labels
  _buildLabels() {
    const P = this.places, T = this.app.terrain;
    for (const lm of P.landmarks) {
      const b = el('button', 'lbl lm'); b.type = 'button';
      const pin = el('span', 'pin', lm.zh); b.appendChild(pin);
      b.style.setProperty('--c', (CATS[lm.cat] || CATS.culture)[1]);
      b.addEventListener('click', (e) => { e.stopPropagation(); this.openLandmark(lm, true); });
      lm.label = this.labels.add({ el: b, x: lm.x, y: (lm.y || 0) + (lm.lift || 45), z: lm.z, kind: 'lm', rank: lm.pri, anchor: 'bottom', ref: lm });
    }
    for (const c of P.cities) {
      const b = el('button', 'lbl city' + ((c.pop || 0) > 150000 ? ' big' : '')); b.type = 'button';
      b.textContent = c.zh || c.n;
      if (c.zh) b.appendChild(el('small', null, c.n));
      b.addEventListener('click', (e) => { e.stopPropagation(); this.openCity(c, false); });
      const tier = (c.pop || 0) > 150000 ? 1 : (c.pop || 0) > 60000 ? 2 : 3;
      c.label = this.labels.add({ el: b, x: c.x, y: T.height(c.x, c.z) + 30, z: c.z, kind: 'city', tier, rank: 1.5 + tier, ref: c });
    }
    for (const h of P.hoods) this.labels.add({ el: el('div', 'lbl hood', h.zh), x: h.x, y: T.height(h.x, h.z) + 25, z: h.z, kind: 'hood', rank: 5.5 });
    for (const p of P.peaks) this.labels.add({ el: el('div', 'lbl peak', `▲ ${p.zh} ${fmt.format(Math.round(p.ele))} m`), x: p.x, y: T.height(p.x, p.z) + 40, z: p.z, kind: 'peak', rank: 6 - Math.min(1, (p.ele || 0) / 3200) });
    for (const b of P.beaches) this.labels.add({ el: el('div', 'lbl beach', b.zh), x: b.x, y: 12, z: b.z, kind: 'beach', rank: 7 });
  }

  _labelTest(it, cp) {
    const c = this.app.controls, S = this.show;
    const walk = c.mode === 'walk';
    const d = Math.hypot(it.x - cp.x, it.y - cp.y, it.z - cp.z);
    const view = walk ? 0 : c.dist;
    if (it.kind === 'lm') {
      if (!S.landmarks) return false;
      if (it.ref === this.selected) return true;
      if (this.cat && it.ref.cat !== this.cat) return false;
      if (walk) return d < (it.ref.pri === 1 ? 26000 : 7000) && d > 60;
      return d < (it.ref.pri === 1 ? 150000 : it.ref.pri === 2 ? 52000 : 20000);
    }
    if (walk) return it.kind === 'peak' && S.nature && d < 45000;
    if (it.kind === 'city') return S.cities && view > 5200 && d < (it.tier === 1 ? 400000 : it.tier === 2 ? 110000 : 52000);
    if (it.kind === 'hood') return S.cities && view > 2500 && d < 34000;
    if (it.kind === 'peak') return S.nature && d < 90000;
    if (it.kind === 'beach') return S.nature && d < 30000;
    return false;
  }

  // ------------------------------------------------------------------ lists
  _buildLists() {
    const P = this.places;
    const chips = $('cat-chips');
    const mkChip = (key, text) => {
      const b = el('button', null, text); b.type = 'button'; b.setAttribute('aria-pressed', String(key === this.cat));
      b.addEventListener('click', () => { this.cat = key; for (const c of chips.children) c.setAttribute('aria-pressed', String(c === b)); this._renderLandmarks(); });
      chips.appendChild(b);
    };
    mkChip(null, '全部');
    const used = new Set(P.landmarks.map((l) => l.cat));
    for (const k of Object.keys(CATS)) if (used.has(k)) mkChip(k, CATS[k][0]);
    $('search-landmarks').addEventListener('input', () => this._renderLandmarks());
    $('search-cities').addEventListener('input', () => this._renderCities());
    $('cities-hint').textContent = `模型範圍內共 ${P.cities.length} 個城市與聚落，依人口排序。`;
    this._renderLandmarks(); this._renderCities();
  }
  _renderLandmarks() {
    const q = $('search-landmarks').value.trim().toLowerCase(), ul = $('list-landmarks');
    ul.textContent = '';
    const list = this.places.landmarks.filter((l) => (!this.cat || l.cat === this.cat) && (!q || l.zh.toLowerCase().includes(q) || l.en.toLowerCase().includes(q)))
      .sort((a, b) => a.pri - b.pri);
    for (const lm of list) {
      const li = el('li'), b = el('button'); b.type = 'button';
      const dot = el('span', 'dot'); dot.style.setProperty('--c', (CATS[lm.cat] || CATS.culture)[1]);
      b.append(dot, el('span', 'zh', lm.zh), el('span', 'en', lm.en));
      b.addEventListener('click', () => { this.openLandmark(lm, true); if (window.innerWidth < 760) this.toggleDrawer(false); });
      li.appendChild(b); ul.appendChild(li);
    }
    if (!list.length) ul.appendChild(el('li', 'hint', '沒有符合的地標。'));
  }
  _renderCities() {
    const q = $('search-cities').value.trim().toLowerCase(), ul = $('list-cities');
    ul.textContent = '';
    const list = this.places.cities.filter((c) => !q || (c.zh || '').includes(q) || c.n.toLowerCase().includes(q));
    for (const c of list) {
      const li = el('li'), b = el('button'); b.type = 'button';
      const dot = el('span', 'dot'); dot.style.setProperty('--c', 'var(--water)');
      b.append(dot, el('span', 'zh', c.zh || c.n), el('span', 'en', c.zh ? c.n : ''), el('span', 'meta', c.pop ? fmt.format(c.pop) : ''));
      b.addEventListener('click', () => { this.openCity(c, true); if (window.innerWidth < 760) this.toggleDrawer(false); });
      li.appendChild(b); ul.appendChild(li);
    }
    if (!list.length) ul.appendChild(el('li', 'hint', '沒有符合的城市。'));
  }

  // ------------------------------------------------------------------ time
  _bindTime() {
    const st = this.app.state, slider = $('time');
    slider.addEventListener('input', () => { st.hours = Number(slider.value) % 24; this.syncTime(); });
    $('btn-play').addEventListener('click', () => this.togglePlay());
    const di = $('date-input');
    const setDate = (d) => {
      this.app.env.setDate(d);
      di.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      this.syncTime(true);
    };
    setDate(this.app.env.date);
    di.addEventListener('change', () => { const [y, m, d] = di.value.split('-').map(Number); if (y && m && d) setDate(new Date(y, m - 1, d)); });
    for (const b of document.querySelectorAll('[data-season]')) {
      b.addEventListener('click', () => { const [m, d] = b.dataset.season.split('-').map(Number); setDate(new Date(this.app.env.date.getFullYear(), m - 1, d)); });
    }
  }
  togglePlay(force) {
    const st = this.app.state;
    st.playing = force != null ? force : !st.playing;
    $('btn-play').setAttribute('aria-pressed', String(st.playing));
    $('btn-play').setAttribute('aria-label', st.playing ? '暫停時間' : '播放時間流逝');
    $('play-icon').setAttribute('d', st.playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5l11 7-11 7z');
  }
  syncTime(full) {
    const { state, env } = this.app, h = state.hours;
    const slider = $('time');
    if (document.activeElement !== slider || state.playing) slider.value = String(h);
    $('time-out').textContent = formatClock(h);
    const s = sunState(env.date, h), am = h < 12.5;
    let ph;
    if (s.elev < -12) ph = (h < 5 || h >= 23) ? '深夜' : '夜晚';
    else if (s.elev < -6) ph = am ? '破曉' : '薄暮';
    else if (s.elev < -0.8) ph = am ? '黎明' : '藍調時刻';
    else if (s.elev < 6) ph = am ? '日出' : '日落';
    else if (s.elev < 12) ph = am ? '清晨' : '黃金時刻';
    else ph = h < 11 ? '上午' : h < 13.5 ? '正午' : '午後';
    $('time-phase').textContent = ph;
    this.sunNow = s;
    if (full) {
      const t = sunTimes(env.date);
      $('sun-rise').textContent = `日出 ${t.sunrise != null ? formatClock(t.sunrise) : '--:--'}`;
      $('sun-set').textContent = `日落 ${t.sunset != null ? formatClock(t.sunset) : '--:--'}`;
      if (t.sunrise != null) { $('tick-rise').style.left = `${(t.sunrise / 24) * 100}%`; $('tick-set').style.left = `${(t.sunset / 24) * 100}%`; }
      // the track is the day's own sky, sampled every half hour
      const stops = [];
      for (let i = 0; i <= 48; i++) stops.push(`${skySwatch(env.date, i / 2)} ${(i / 48 * 100).toFixed(1)}%`);
      $('time-track').style.background = `linear-gradient(90deg, ${stops.join(',')})`;
    }
  }

  // ------------------------------------------------------------------ tools
  _bindTools() {
    const c = this.app.controls;
    $('btn-zoom-in').addEventListener('click', () => c.zoomBy(0.6));
    $('btn-zoom-out').addEventListener('click', () => c.zoomBy(1 / 0.6));
    $('btn-rot-l').addEventListener('click', () => c.rotateBy(-30));
    $('btn-rot-r').addEventListener('click', () => c.rotateBy(30));
    $('btn-compass').addEventListener('click', () => c.resetNorth());
    $('btn-tilt').addEventListener('click', () => { c.fly = null; c.goal.tilt = c.goal.tilt > 30 * DEG ? 0 : 62 * DEG; });
    $('btn-home').addEventListener('click', () => this.flyTo({ x: -2500, z: 1500, dist: 86000, yaw: 0, tilt: 42 * DEG }));
    $('btn-walk').addEventListener('click', () => { if (this.app.controls.mode === 'walk') this.exitWalk(); else this.setPlacing(!this.placing); });
  }
  flyTo(o) { this.app.controls.flyTo({ ...o, duration: this.reduced ? 0.01 : (o.duration || 2.4) }); }

  // ------------------------------------------------------------------ drawer
  toggleDrawer(open) {
    const d = $('drawer');
    const on = open != null ? open : d.hidden;
    d.hidden = !on;
    $('btn-menu').setAttribute('aria-expanded', String(on));
  }
  _bindDrawer() {
    $('btn-menu').addEventListener('click', () => this.toggleDrawer());
    const tabs = ['landmarks', 'cities', 'layers'];
    for (const t of tabs) $('tab-' + t).addEventListener('click', () => { for (const k of tabs) { $('tab-' + k).setAttribute('aria-selected', String(k === t)); $('panel-' + k).hidden = k !== t; } });
    const bind = (id, fn) => $(id).addEventListener('change', (e) => fn(e.target.checked));
    bind('lyr-landmarks', (v) => { this.show.landmarks = v; });
    bind('lyr-cities', (v) => { this.show.cities = v; });
    bind('lyr-borders', (v) => { this.show.borders = v; });
    bind('lyr-nature', (v) => { this.show.nature = v; });
    bind('lyr-traffic', (v) => { this.app.city.roads.uniforms.uTraffic.value = v ? this.trafficLevel() : 0; this.trafficOn = v; });
    bind('lyr-shadows', (v) => { this.app.shadows.enabled = v && this.app.state.quality.shadow > 0; });
    bind('lyr-clouds', (v) => { this.app.sky.uniforms.uClouds.value = v ? 0.6 : 0; });
    this.trafficOn = true;
    $('lyr-haze').addEventListener('input', (e) => { this.app.env.haze = Number(e.target.value); });
    for (const b of document.querySelectorAll('#quality-seg button')) {
      b.setAttribute('aria-pressed', String(b.dataset.q === this.app.state.qualityName));
      b.addEventListener('click', () => { const u = new URL(location.href); u.searchParams.set('q', b.dataset.q); location.href = u.href; });
    }
  }
  trafficLevel() {
    const h = this.app.state.hours;
    const bump = (c, w) => Math.exp(-((h - c) ** 2) / (2 * w * w));
    return Math.min(1, 0.12 + 0.75 * bump(8, 1.6) + 0.85 * bump(17.5, 2.0) + 0.45 * bump(12.5, 2.5));
  }

  // ------------------------------------------------------------------ card
  _bindCard() {
    $('card-close').addEventListener('click', () => this.closeCard());
    $('card-fly').addEventListener('click', () => { if (this.cardFly) this.cardFly(); });
    $('card-walk').addEventListener('click', () => { if (this.cardWalk) this.cardWalk(); });
  }
  _card({ cat, title, en, facts, desc, fly, walk }) {
    $('card-cat').textContent = cat || '';
    $('card-title').textContent = title;
    $('card-en').textContent = en || ''; $('card-en').hidden = !en;
    const dl = $('card-facts'); dl.textContent = '';
    for (const [k, v] of facts || []) { dl.append(el('dt', null, k), el('dd', null, v)); }
    $('card-desc').textContent = desc || ''; $('card-desc').hidden = !desc;
    this.cardFly = fly; this.cardWalk = walk;
    $('card-fly').hidden = !fly; $('card-walk').hidden = !walk;
    $('card').hidden = false;
    $('card').scrollTop = 0;
  }
  closeCard() {
    $('card').hidden = true;
    const zones = this.app.city && this.app.city.zones;
    if (zones && zones.selected) zones.select(null);
    if (this.selected && this.selected.label) { this.selected.label.el.classList.remove('sel'); this.selected.label.force = false; }
    this.selected = null;
    this.borders.select(null);
  }
  openLandmark(lm, fly) {
    if (this.selected && this.selected.label) { this.selected.label.el.classList.remove('sel'); this.selected.label.force = false; }
    this.borders.select(null);
    this.selected = lm;
    lm.label.el.classList.add('sel'); lm.label.force = true;
    const view = lm.view || [1500, 62, 0];
    const go = () => this.flyTo({ x: lm.x, z: lm.z, dist: view[0], tilt: view[1] * DEG, yaw: view[2] * DEG });
    const place = this.gaz.describe(lm.x, lm.z);
    const facts = lm.facts.slice();
    if (place) facts.push(['所在', place]);
    this._card({
      cat: (CATS[lm.cat] || ['地標'])[0], title: lm.zh, en: lm.en, facts, desc: lm.desc, fly: go,
      walk: () => this.walkNear(lm.x, lm.z),
    });
    if (fly && this.app.controls.mode !== 'walk') go();
  }
  openCity(c, fly) {
    if (this.selected && this.selected.label) { this.selected.label.el.classList.remove('sel'); this.selected.label.force = false; }
    this.selected = null;
    this.borders.select(c);
    const span = Math.sqrt(Math.max(1, c.area)) * 1000;
    const go = () => this.flyTo({ x: c.x, z: c.z, dist: Math.min(90000, Math.max(6000, span * 2.6)), tilt: 35 * DEG, yaw: 0 });
    const facts = [];
    if (c.pop) facts.push(['人口', `約 ${fmt.format(c.pop)} 人`]);
    if (c.area) facts.push(['面積', `${fmt.format(c.area)} 平方公里`]);
    if (c.pop && c.area) facts.push(['密度', `每平方公里約 ${fmt.format(Math.round(c.pop / c.area))} 人`]);
    this._card({
      cat: c.n === 'Los Angeles' ? '核心城市' : '城市', title: c.zh || c.n, en: c.zh ? c.n : '', facts,
      desc: c.n === 'Los Angeles'
        ? '洛杉磯市本身只是大都會的一部分：它的邊界蜿蜒伸展，把聖費爾南多谷與港口連成一體，同時包圍著比佛利山、聖塔莫尼卡等數十個獨立城市。橘色邊線就是它的市界。'
        : '橘色邊線標示這座城市的行政界。洛杉磯郡由 88 個各自設有市政府的城市組成，邊界常常只隔一條街。',
      fly: go, walk: () => this.walkNear(c.x, c.z),
    });
    if (fly && this.app.controls.mode !== 'walk') go();
  }
  // A house of a detail zone: everything on the card was measured from the lidar point cloud.
  openDetailHouse(h) {
    this.closeCard();
    this.app.city.zones.select(h);
    const [x, z] = h.c;
    const place = this.gaz.describe(x, z);
    const n = h.floors.length, hill = n > 1 && h.g[1] - h.g[0] > 1.6;
    const facts = [
      ['樓層', hill ? `坡地 ${n} 層（上坡側 ${n - 1} 層）` : `${Math.max(n, h.st)} 層`],
      ['屋脊', h.g[1] - h.g[0] > 0.8 ? `高出地面 ${(h.y1 - h.g[1]).toFixed(1)}（上坡側）至 ${(h.y1 - h.g[0]).toFixed(1)} 公尺（下坡側）` : `高出地面 ${(h.y1 - (h.g[0] + h.g[1]) / 2).toFixed(1)} 公尺`],
      ['屋頂', `${h.planes} 個屋面${h.pitch ? `，斜度約 ${h.pitch.toFixed(0)}°（${Math.round(Math.tan(h.pitch * DEG) * 12)}:12）` : ''}`],
      ['屋頂輪廓', `${fmt.format(Math.round(h.area))} 平方公尺`],
      ['地面標高', `${h.g[0].toFixed(1)}–${h.g[1].toFixed(1)} 公尺（${fmt.format(Math.round(h.g[0] * 3.28084))}–${fmt.format(Math.round(h.g[1] * 3.28084))} 呎）`],
      ['光達點數', `屋頂 ${fmt.format(h.pts)} 點`],
    ];
    if (place) facts.push(['所在', place]);
    const [lon, lat] = xzToLonLat(x, z);
    facts.push(['座標', `${lat.toFixed(5)}°N ${Math.abs(lon).toFixed(5)}°W`]);
    this._card({
      cat: '精細建模', title: h.a ? h.a.replace(/ Drive$/, ' Dr').replace(/ Court$/, ' Ct').replace(/ Lane$/, ' Ln') : '未編址建築', en: h.a || '', facts,
      desc: `屋頂形狀、屋脊高與周圍地面由 2016 年 USGS 光達點雲量測重建，屋頂與牆面色調取自航照。${h.hint ? '車庫與大門依車道鋪面與步道的位置推定' : '車庫與大門依街道方向推定'}，窗戶依樓層高度配置；這些從空中無法判讀，並非實際立面。`,
      fly: () => this.flyTo({ x, z, dist: Math.max(90, h.r * 5.5), tilt: 62 * DEG }),
      // start on the side where the ground meets the upper floor (the driveway of a hillside house), facing the house
      walk: () => {
        const { terrain, city } = this.app;
        let best = null;
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, qx = x + Math.sin(a) * (h.r + 7), qz = z - Math.cos(a) * (h.r + 7);
          if (insideBuilding(city, terrain, qx, qz, 1.5)) continue;
          const d = Math.abs(terrain.height(qx, qz) - h.floors[0]);
          if (!best || d < best.d) best = { d, qx, qz };
        }
        if (best) this.walkNear(best.qx, best.qz, Math.atan2(x - best.qx, -(z - best.qz)) / DEG, 0); else this.walkNear(x, z);
      },
    });
  }
  openBuilding(b) {
    if (b.kind === 'detail') { this.openDetailHouse(b.house); return; }
    this.closeCard();
    const place = this.gaz.describe(b.x, b.z);
    const facts = [['類型', CLS_ZH[b.cls] || '建築'], ['高度', `約 ${b.height.toFixed(b.height < 20 ? 1 : 0)} 公尺`], ['樓層', `估計 ${Math.max(1, Math.round(b.height / 3.4))} 層`], ['佔地', `約 ${fmt.format(Math.round(b.area))} 平方公尺`]];
    if (place) facts.push(['所在', place]);
    const [lon, lat] = xzToLonLat(b.x, b.z);
    facts.push(['座標', `${lat.toFixed(5)}°N ${Math.abs(lon).toFixed(5)}°W`]);
    this._card({
      cat: '建築', title: b.name || '未命名建築', en: '', facts,
      desc: b.kind === 'house' ? '這類小型建築在模型中以量測的方位、長寬與高度簡化成方盒與屋頂，外觀細節為程序生成。' : '輪廓與高度取自開放地圖資料；立面窗格、顏色與屋頂設備為依建築用途程序生成，並非實際外觀。',
      fly: () => this.flyTo({ x: b.x, z: b.z, dist: Math.max(260, b.height * 5), tilt: 60 * DEG }),
      walk: () => this.walkNear(b.x, b.z),
    });
  }

  // ------------------------------------------------------------------ picking
  pick(cx, cy) {
    const { controls, terrain, city, camera } = this.app;
    if (controls.mode === 'walk' && !this.touch) {
      if (controls.locked) {
        // mouse is captured: pick whatever sits under the reticle
        const r = $('scene').getBoundingClientRect();
        cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      } else if (!controls.lockFailed) { controls.requestLock(); return; }
    }
    if (cx == null) return;
    const { o, d } = controls.rayFromScreen(cx, cy, new THREE.Vector3(), new THREE.Vector3());
    const tGround = terrain.raycast(o, d);
    if (this.placing) {
      if (tGround < 0) { this.toast('請點選陸地上的位置。'); return; }
      const p = d.clone().multiplyScalar(tGround).add(o);
      if (!terrain.inBounds(p.x, p.z) || terrain.rawHeight(p.x, p.z) < 0) { this.toast('請點選模型範圍內的陸地。'); return; }
      this.setPlacing(false);
      this.walkNear(p.x, p.z, controls.yaw / DEG, 0);
      return;
    }
    const hit = pickBuilding(city, terrain, o, d, tGround > 0 ? tGround : 60000);
    // a landmark wins if the click lands near its anchor
    let best = null, bd = 1e9;
    const p = new THREE.Vector3();
    const limit = hit ? hit.t : (tGround > 0 ? tGround : 1e9);
    for (const lm of this.places.landmarks) {
      p.set(lm.x, (lm.y || 0) + 15, lm.z).sub(o);
      const t = p.dot(d);
      if (t < 0 || t > limit + 400) continue;
      const off = Math.sqrt(Math.max(0, p.lengthSq() - t * t));
      const tol = Math.max(55, t * 0.018);
      if (off < tol && off < bd) { bd = off; best = lm; }
    }
    if (best && (!hit || !hit.name)) { this.openLandmark(best, false); return; }
    if (hit) { this.openBuilding(hit); return; }
    if (!$('card').hidden && controls.mode !== 'walk') this.closeCard();
    void camera;
  }

  // ------------------------------------------------------------------ first person
  setPlacing(on) {
    this.placing = on;
    $('scene').classList.toggle('placing', on);
    $('btn-walk').classList.toggle('on', on);
    if (on) this.toast('點選地面，選擇第一人稱漫遊的起點。', 6000); else this.hideToast();
  }
  // Start walking beside (x, z): step outward until the spot is not inside a building.
  walkNear(x, z, yawDeg, radius = 70) {
    const { terrain, city, controls } = this.app;
    let px = x, pz = z, yaw = yawDeg;
    if (radius > 0 || insideBuilding(city, terrain, x, z)) {
      let found = false;
      for (let r = Math.max(radius, 12); r < 420 && !found; r += 24) {
        for (let k = 0; k < 12 && !found; k++) {
          const a = (k / 12) * Math.PI * 2 + 2.6;       // start from the south-west, the usual sunny side
          const qx = x + Math.sin(a) * r, qz = z - Math.cos(a) * r;
          if (terrain.inBounds(qx, qz) && terrain.rawHeight(qx, qz) >= 0 && !insideBuilding(city, terrain, qx, qz, 1.5)) { px = qx; pz = qz; found = true; }
        }
      }
      if (yaw == null || found) yaw = Math.atan2(x - px, -(z - pz)) / DEG;
    }
    controls.enterWalk(px, pz, yaw || 0);
    document.body.classList.add('walking');
    $('walk-hud').hidden = false;
    $('btn-walk').setAttribute('aria-pressed', 'true');
    this.toggleDrawer(false);
    for (const b of document.querySelectorAll('#speed-seg button')) b.setAttribute('aria-pressed', String(b.dataset.speed === 'walk'));
    controls.setSpeedMode('walk');
    $('btn-fly').setAttribute('aria-pressed', 'false');
    $('walk-help').textContent = this.touch ? '' : '點一下畫面鎖定滑鼠環顧，或直接拖曳 · W A S D 移動 · Shift 加速 · F 飛行 · Esc 離開';
    this.toast(this.touch ? '左下搖桿移動，右側拖曳環顧。' : '已進入第一人稱。點一下畫面即可用滑鼠環顧。', 4200);
  }
  exitWalk() {
    const c = this.app.controls;
    if (c.mode !== 'walk') return;
    if (c.locked) { c.releaseLock(); return; }
    c.exitWalk();
    document.body.classList.remove('walking');
    $('walk-hud').hidden = true;
    $('btn-walk').setAttribute('aria-pressed', 'false');
  }
  _bindWalk() {
    const c = this.app.controls;
    for (const b of document.querySelectorAll('#speed-seg button')) {
      b.addEventListener('click', () => { c.setSpeedMode(b.dataset.speed); for (const o of document.querySelectorAll('#speed-seg button')) o.setAttribute('aria-pressed', String(o === b)); });
    }
    $('btn-fly').addEventListener('click', () => c.setFlying(!c.fp.flying));
    $('btn-exit-walk').addEventListener('click', () => { c.releaseLock(); c.locked = false; this.exitWalk(); });
  }

  // ------------------------------------------------------------------ misc
  toast(msg, ms = 3200) {
    const t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { t.hidden = true; }, ms);
  }
  hideToast() { clearTimeout(this._toastT); $('toast').hidden = true; }

  _about() {
    const m = this.app.manifest || {};
    $('about-body').innerHTML = `
      <p>這座沙盤把公開的地圖資料轉成可即時瀏覽的 3D 模型，範圍約 128 × 92 公里，涵蓋洛杉磯盆地、聖費爾南多谷、聖蓋博谷與橙縣北部。</p>
      <h3>資料來源</h3>
      <ul>
        <li><strong>建築、道路、水體、行政區：</strong>Overture Maps Foundation 2026-10-21 版（內含 OpenStreetMap 貢獻者資料，ODbL／CDLA 授權）。約 350 萬棟建築、5.5 萬公里道路。</li>
        <li><strong>地形：</strong>Mapzen／AWS Terrain Tiles，美國境內源自 USGS 3DEP 高程。</li>
        <li><strong>地表影像：</strong>USGS The National Map（NAIP 航照，公有領域），每像素約 16 公尺。</li>
        <li><strong>精細街區（Pointer Drive，郵遞地址 Walnut）：</strong>USGS 3DEP 光達點雲（2016 年洛杉磯郡航測，每平方公尺約 6 點）、3DEP 1 公尺高程、NAIP 航照（原生解析度 0.6 公尺），皆為公有領域；屋頂輪廓與門牌來自 OpenStreetMap／Overture。</li>
        <li><strong>3D 引擎：</strong>three.js（MIT）、earcut（ISC）。</li>
      </ul>
      <h3>哪些是量測、哪些是推估</h3>
      <ul>
        <li>建築的位置、輪廓與高度來自資料；約 4% 沒有高度紀錄，依用途與面積估算。</li>
        <li>面積小於 600 平方公尺的建築簡化為有方位的方盒加屋頂；立面窗戶、顏色、屋頂設備全部是依用途程序生成，不代表真實外觀。</li>
        <li>精細街區例外：屋頂形狀、屋脊與屋簷高、地形、每棵樹的位置與高度都是光達量測，屋頂面再依「同一斜度、與屋身平行」做規則化；牆面色調取自航照斜視時露出的立面。門、窗、車庫門從空中看不到，是依車道鋪面與街道方向推定，不是真實立面。光達拍攝於 2016 年，之後的增改建不會反映。</li>
        <li>夜間燈光由路網與建築量體推算，不是衛星夜照；車流、路燈位置、行道樹為模擬。</li>
        <li>橋面高度由圖資的層級標記解算，立體交流道的實際高程可能有數公尺誤差。</li>
        <li>太陽位置依 NOAA 公式計算（誤差遠小於 1°）；月亮位置為近似值，忽略軌道傾角。</li>
        <li>地標說明為人工整理的摘要，數字請以官方資料為準。</li>
      </ul>
      <h3>操作</h3>
      <ul>
        <li>拖曳平移；滾輪或雙指縮放；右鍵／Shift 拖曳或雙指旋轉；雙指上下拖曳改變傾角。</li>
        <li>鍵盤：方向鍵或 W A S D 平移、Q E 旋轉、R F 傾角、+ − 縮放、空白鍵播放時間、N 轉回正北。</li>
        <li>第一人稱：按右側人形按鈕後點選地面；W A S D 移動、Shift 加速、F 切換飛行、Esc 離開。</li>
      </ul>
      <p class="hint">資料版本 ${m.generated || ''}。</p>`;
    $('btn-about').addEventListener('click', () => { const d = $('about'); if (d.showModal) d.showModal(); else d.setAttribute('open', ''); });
  }

  frame(dt) {
    const { controls, camera, state, city, terrain } = this.app;
    const cv = $('scene'), w = cv.clientWidth, h = cv.clientHeight;
    this.borders.setSize(w, h);
    this.borders.update(controls.mode === 'walk' ? 0 : controls.dist, this.show.borders, this.app.env.night);
    this.labels.update(camera, w, h, (it, cp) => this._labelTest(it, cp));
    $('compass-needle').style.transform = `rotate(${(-controls.heading()).toFixed(1)}deg)`;
    this.statusT -= dt;
    if (this.statusT <= 0) {
      this.statusT = 0.35;
      if (this.trafficOn) city.roads.uniforms.uTraffic.value = this.trafficLevel();
      const walk = controls.mode === 'walk';
      const fx = walk ? controls.fp.x : controls.target.x, fz = walk ? controls.fp.z : controls.target.z;
      const [lon, lat] = xzToLonLat(fx, fz);
      const place = this.gaz.describe(fx, fz);
      $('coords').textContent = `${lat.toFixed(3)}°N ${Math.abs(lon).toFixed(3)}°W`;
      $('place-name').textContent = place || (terrain.rawHeight(fx, fz) < 0 ? '太平洋' : '洛杉磯地區');
      const s = this.sunNow;
      const pend = (city.pending || 0) + city.store.loading;
      const alt = Math.round(camera.position.y);
      $('status').textContent = `視點高度 ${fmt.format(alt)} m · 太陽 ${s ? s.elev.toFixed(0) : '–'}° / 方位 ${s ? s.az.toFixed(0) : '–'}°${pend ? ` · 載入街區 ${pend}` : ''}`;
      if (walk) {
        $('walk-place').textContent = place || '洛杉磯地區';
        const st = streetNear(city, fx, fz);
        $('walk-street').textContent = `${st ? st + ' · ' : ''}朝${['北', '東北', '東', '東南', '南', '西南', '西', '西北'][Math.round(controls.heading() / 45) % 8]} · 海拔 ${Math.round(terrain.height(fx, fz))} m`;
      }
    }
    void state; void GEO;
  }
}
