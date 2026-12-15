// Don't Land Butt-First: the page around the flight, and around the swim. Menu, controls, instruments, results.

import { LEVELS, TUTORIAL, GLIDER, LIMITS, DEG, G, clamp, smoothstep, buildWorld, createFlight, launch, stepFlight } from './engine.mjs';
import { createPilot, pilotInput } from './pilot.mjs';
import { SEA_LEVELS, buildSea, createSwim, dive, stepSwim, createSwimPilot, swimPilotInput } from './sea.mjs';
import { createLesson, stepLesson } from './lesson.mjs';
import { createRecorder, record, encodeGhost, decodeGhost, ghostAt } from './ghost.mjs';
import { createRenderer } from './render.mjs';
import { createAudio } from './audio.mjs';
import { LANGUAGES, translate, pickLanguage } from './copy.mjs';
import { syncLanguageURL } from '../language-url.mjs';

const $ = id => document.getElementById(id);
const STEP = 1 / 120;
const STORE = 'qidolab-glide-v1', LOCALE = 'quidence-locale-v1', GHOSTS = 'qidolab-glide-ghost-v1';
const DRAG_FULL = 110;                       // pixels of sideways drag for full steering
// Under the sea one drag steers and changes depth together: it asks for a longer pull than the glider's and forgives a
// thumb that is not still. Steering is finer near the middle (`curve`), and a steering key comes on at `key` a second.
const SEA_DRAG = { steer: 180, depth: 150, dead: 10, curve: 1.3, key: 3.6 };
const KMH = 3.6, TOUCH_KMH = Math.round(LIMITS.touchSpeed * KMH);
const BAR_FROM = 6, BAR_TO = 31;             // m/s at the two ends of the speed bar
const query = new URLSearchParams(location.search);
const DEBUG = query.get('debug') === '1';
const ALL_OPEN = query.get('unlock') === 'all' || location.hash === '#unlock-all';   // for looking at every level; never saved
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');

const view = $('view'), hud = $('hud'), menu = $('menu'), touchBox = $('touch'), marker = $('marker');

// ---------------------------------------------------------------------------------------------
// Progress, kept on this device

const stored = key => { try { return localStorage.getItem(key); } catch { return null; } };

// The first chapter opens one level at a time; each later level names the one that opens it (`after`).
const FIRST_CHAPTER = LEVELS.filter(L => L.chapter === 1).length;

function readSave() {
  const blank = { unlocked: 1, best: {}, sound: true, lesson: false, ghost: true };
  try {
    const raw = JSON.parse(stored(STORE) || 'null');
    if (!raw || typeof raw !== 'object') return blank;
    const best = {};
    for (const L of [...LEVELS, ...SEA_LEVELS]) {
      const b = raw.best?.[L.id];
      if (b && Number.isFinite(b.score)) best[L.id] = { score: Math.round(b.score), stars: clamp(b.stars | 0, 1, 3) };
    }
    return { unlocked: clamp(raw.unlocked | 0, 1, FIRST_CHAPTER), best, sound: raw.sound !== false, lesson: raw.lesson === true, ghost: raw.ghost !== false };
  } catch { return blank; }
}
const save = readSave();
const writeSave = () => { try { localStorage.setItem(STORE, JSON.stringify(save)); } catch { /* private mode: play on without saving */ } };
const LESSON = -1;                                              // the tutorial flight: always open, before level 1
const SEA_AT = 100;                                              // the swims are courses 100, 101 and so on
const isSea = index => index >= SEA_AT;
const courseAt = index => (index === LESSON ? TUTORIAL : isSea(index) ? SEA_LEVELS[index - SEA_AT] : LEVELS[index]);
const isOpen = index => {
  if (index === LESSON || ALL_OPEN) return true;
  const L = courseAt(index);
  return L.after ? !!save.best[L.after] : isSea(index) || index < save.unlocked;
};

// The best flight on each level, to fly again as the ghost. Kept apart from the progress: it is much larger.
function readGhosts() {
  try { const raw = JSON.parse(stored(GHOSTS) || 'null'); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; }
}
const ghosts = readGhosts();
const writeGhosts = () => { try { localStorage.setItem(GHOSTS, JSON.stringify(ghosts)); } catch { /* full or private: the ghost is not kept */ } };
const novice = () => Object.keys(save.best).length === 0;      // has not landed yet

// ---------------------------------------------------------------------------------------------
// Words

// As on the rest of the site: the address, then the visitor's saved choice, then the language the page is written in.
let language = pickLanguage([query.get('lang'), stored(LOCALE), document.documentElement.lang]);
const t = (key, values) => translate(language, key, values);
const chinese = () => language.startsWith('zh');

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function stars(count) {
  const box = el('span', 'stars', '★'.repeat(count));
  if (count < 3) box.append(el('span', 'off', '★'.repeat(3 - count)));
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', `${count} / 3`);
  return box;
}

function paintSound() {
  for (const [key, on, ids] of [['sound', save.sound, ['soundButton', 'pauseSoundButton']], ['ghost', save.ghost, ['ghostButton', 'pauseGhostButton']]]) {
    const text = `${t(key)}${chinese() ? '：' : ': '}${t(on ? 'soundOn' : 'soundOff')}`;
    for (const id of ids) {
      $(id).textContent = text;
      $(id).setAttribute('aria-pressed', String(on));
    }
  }
}

function renderLevels() {
  const list = $('levelList'), names = t('levels');
  list.textContent = '';
  LEVELS.forEach((L, index) => {
    if (index === 0 || L.chapter !== LEVELS[index - 1].chapter) {
      const head = el('li', 'chapter');
      head.append(el('span', 'chapter-name', t('chapters')[L.chapter - 1]), el('span', 'chapter-about', t('chapterAbout')[L.chapter - 1]));
      list.append(head);
    }
    const open = isOpen(index);
    const facts = open
      ? [t('course', { m: L.course }), t('drop', { m: L.drop }), t('ring', { m: L.lzRadius * 2 }), t(L.wind ? 'windy' : 'calm')]
      : [L.after ? t('lockedAfter', { n: L.after }) : t('locked')];
    if (open && L.thermals) facts.splice(3, 0, t('lifts', { n: L.thermals.length }));
    if (open && L.drops) facts.splice(4, 0, t('camps', { n: L.drops.length }));
    if (open && L.route) facts.splice(4, 0, t('gates', { n: L.route.count }));
    list.append(levelCard(index, L.id, names[index], facts));
  });
  // the swims have a part of the list to themselves
  const head = el('li', 'chapter sea'), swims = t('sea.levels');
  head.append(el('span', 'chapter-name', t('sea.chapter')), el('span', 'chapter-about', t('sea.chapterAbout')));
  list.append(head);
  SEA_LEVELS.forEach((L, i) => {
    const index = SEA_AT + i;
    const facts = isOpen(index)
      ? [t('sea.course', { m: L.course }), t('sea.limit', { n: L.limit }), t('sea.stream', { v: L.stream }), t('ring', { m: L.goalRadius * 2 })]
      : [t('sea.lockedAfter', { n: SEA_LEVELS.findIndex(M => M.id === L.after) + 1 })];
    if (isOpen(index) && L.jets.length) facts.push(t('sea.jets', { n: L.jets.length }));
    if (isOpen(index) && L.jellies.length) facts.push(t('sea.jellies', { n: L.jellies.length }));
    if (isOpen(index) && L.surge) facts.push(t('sea.surge'));
    list.append(levelCard(index, i + 1, swims[i], facts, 'sea'));
  });
  paintLesson();
}

function levelCard(index, number, [name, about], facts, kind = '') {
  const open = isOpen(index), best = save.best[courseAt(index).id];
  const card = el('button', `level-card ${kind}`.trim());
  card.type = 'button';
  card.dataset.level = index;
  card.disabled = !open;
  const record = el('span', 'level-best');
  if (open && best) record.append(stars(best.stars), ' ', t('best', { score: best.score }));
  else if (open) record.textContent = t(kind === 'sea' ? 'sea.noBest' : 'noBest');
  const meta = el('span', 'level-meta');
  for (const fact of facts) meta.append(el('span', '', fact));
  card.append(el('span', 'level-number', String(number)), el('span', 'level-name', name), record, el('span', 'level-text', about), meta);
  const item = el('li');
  item.append(card);
  return item;
}

function paintLesson() {
  const badge = $('lessonBadge'), suggest = !save.lesson && novice();
  badge.hidden = !save.lesson && !suggest;
  badge.textContent = save.lesson ? `✓ ${t('lesson.done')}` : suggest ? t('lesson.first') : '';
  $('lessonButton').classList.toggle('suggest', suggest);
  $('lessonButton').classList.toggle('done', save.lesson);
}

function applyLanguage() {
  shown.clear();
  document.documentElement.lang = language;
  document.title = t('pageTitle');
  const description = document.querySelector('meta[name="description"]');
  if (description) description.content = t('description');
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = t(node.dataset.t);
  $('pauseButton').setAttribute('aria-label', t('pause'));
  $('touchLeft').setAttribute('aria-label', t('left'));
  $('touchRight').setAttribute('aria-label', t('right'));
  $('touchUp').setAttribute('aria-label', t('sea.up'));
  $('touchDown').setAttribute('aria-label', t('sea.down'));
  $('language').setAttribute('aria-label', t('language'));
  $('language').value = language;
  const home = document.querySelector('[data-home]');
  home.setAttribute('aria-label', t('home'));
  home.href = '/?lang=' + language;
  paintSound();
  renderLevels();
  syncLanguageURL(document, language);
}

// ---------------------------------------------------------------------------------------------
// State

const game = {
  mode: 'boot',            // boot, menu, loading, ready, fly, over, result
  paused: false,
  level: 0, world: null,
  sea: false,              // the course is a swim: `s` is the swimmer, and 'fly' is swimming
  s: null,                 // the flight
  pilot: null,             // only with ?debug=1
  assisted: false,
  acc: 0, clock: 0,
  over: null,              // the moments after touchdown or a crash
  outcome: null,
  auto: 0,                 // seconds until an automatic launch (after "fly again")
  hintUntil: 0,
  lesson: null,            // the tutorial's progress, in the tutorial flight only
  said: '',
  demo: null,              // the fly-through behind the menu
  resultAt: 0, pausedAt: 0,
  ghost: null,             // the best flight on this level, flown again
  recorder: null,          // this flight, kept in case it is the new best
  topped: new Set()        // thermals climbed to the top on this flight
};
const input = { steer: 0, pitch: 0, brake: 0, drop: false, sprint: false };
const keys = new Set(), pad = { left: false, right: false, brake: false, drop: false, up: false, down: false }, drag = { id: null, x0: 0, y0: 0, dx: 0, dy: 0 };
const ghostPose = {};
const debug = { autopilot: false, warp: 1, daring: 0 };
let touchMode = matchMedia('(pointer: coarse)').matches;
let dirty = true, last = performance.now(), hudClock = 0;

const audio = createAudio();
audio.setEnabled(save.sound);

let renderer = null;
try { renderer = createRenderer(view); } catch (error) { console.error(error); }

// ---------------------------------------------------------------------------------------------
// Drawing size: full resolution when the device keeps up, less when it does not

const fixedQuality = Number(query.get('q')) > 0 ? clamp(Number(query.get('q')), 0.25, 1) : 0;
const screen = { w: 1, h: 1 };
const pace = { quality: fixedQuality || 1, average: 16, slow: 0, fast: 0, hold: 0, skip: 30 };

function fit() {
  const w = view.clientWidth || window.innerWidth, h = view.clientHeight || window.innerHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2) * pace.quality;
  const pw = Math.max(2, Math.round(w * ratio)), ph = Math.max(2, Math.round(h * ratio));
  if (view.width !== pw || view.height !== ph) { view.width = pw; view.height = ph; }
  screen.w = w; screen.h = h;
  $('rotateHint').hidden = !(touchMode && h > w);
  document.body.classList.toggle('touching', touchMode);
  dirty = true;
}

function tune(ms) {
  if (fixedQuality) return;
  if (pace.skip > 0) { pace.skip--; pace.average = 16; pace.slow = pace.fast = 0; return; }
  pace.average += (Math.min(ms, 100) - pace.average) * 0.08;
  pace.hold = Math.max(0, pace.hold - ms);
  if (pace.average > 23) { pace.slow += ms; pace.fast = 0; } else if (pace.average < 17.6) { pace.fast += ms; pace.slow = 0; } else pace.slow = pace.fast = 0;
  if (pace.slow > 600 && pace.quality > 0.5) {
    pace.quality = Math.max(0.5, pace.quality - (pace.average > 40 ? 0.25 : 0.125)); pace.slow = 0; pace.hold = 20000; pace.skip = 4; fit();
  } else if (pace.fast > 4000 && pace.quality < 1 && pace.hold <= 0) {
    pace.quality = Math.min(1, pace.quality + 0.125); pace.fast = 0; pace.skip = 4; fit();
  }
}

// ---------------------------------------------------------------------------------------------
// Worlds are built one at a time and a few are kept

const worlds = new Map();
let building = Promise.resolve();

function worldFor(index, progress) {
  let entry = worlds.get(index);
  if (!entry) {
    const listeners = new Set();
    entry = { listeners, done: false, promise: null };
    entry.promise = building.catch(() => {}).then(() => (isSea(index) ? buildSea : buildWorld)(courseAt(index), {
      yieldToUI: true, progress: fraction => { for (const listener of listeners) listener(fraction); }
    }));
    entry.promise.then(() => { entry.done = true; listeners.clear(); }, () => worlds.delete(index));
    building = entry.promise;
    worlds.set(index, entry);
    for (const [key, other] of worlds) {
      if (worlds.size <= 3) break;
      if (key !== index && key !== game.level && other.done) worlds.delete(key);
    }
  }
  if (progress && !entry.done) entry.listeners.add(progress);
  return entry.promise;
}

function useWorld(index, world) {
  if (game.world !== world) { renderer.setWorld(world); game.world = world; }
  game.level = index;
  if (game.sea !== !!world.sea) { game.sea = !!world.sea; dress(); }
  view.classList.add('live');
  pace.skip = 30;
}

// Under the sea the same four boxes read other things, and the buttons say other words.
function dress() {
  const sea = game.sea;
  document.body.classList.toggle('sea', sea);
  const words = [
    [$('gaugeHeight').querySelector('.gauge-label'), 'hud.height', 'sea.hud.time'], [$('aglLabel'), 'hud.agl', 'sea.hud.depth'],
    [$('gaugeSpeed').querySelector('.gauge-label'), 'hud.speed', 'sea.hud.speed'], [$('sinkLabel'), 'hud.sink', 'sea.hud.current'],
    [$('gaugeDistance').querySelector('.gauge-label'), 'hud.toLZ', 'sea.hud.toRing'], [$('touchBrake').firstElementChild, 'brake', 'sea.sprint'],
    [$('againButton'), 'again', 'sea.again'], [$('restartButton'), 'restart', 'sea.restart']
  ];
  for (const [node, land, water] of words) { node.dataset.t = sea ? water : land; node.textContent = t(node.dataset.t); }
  $('uHeight').textContent = sea ? '' : 'm';
  $('uSpeed').textContent = sea ? 'm/s' : 'km/h';
  $('windUnit').textContent = sea ? 'm/s' : 'km/h';
  $('speedBar').hidden = sea;
  $('staminaBar').hidden = !sea;
  $('paceBar').hidden = !sea;
  $('mask').classList.remove('hurry');
  $('touchDepth').hidden = !sea;
  $('pauseGhostButton').hidden = sea;            // nobody swims beside the swimmer
  $('wind').classList.remove('gust');
  for (const id of ['gaugeHeight', 'gaugeSpeed', 'gaugeSink', 'gaugeDistance']) grade(id, '');
  shown.clear();
}

// ---------------------------------------------------------------------------------------------
// Screens

function show(mode) {
  game.mode = mode;
  menu.hidden = mode !== 'menu';
  $('loading').hidden = mode !== 'loading';
  $('result').hidden = mode !== 'result';
  hud.hidden = !(mode === 'ready' || mode === 'fly' || mode === 'over');
  touchBox.hidden = !(touchMode && (mode === 'ready' || mode === 'fly'));
  marker.hidden = !(mode === 'ready' || mode === 'fly');
  if (marker.hidden) $('aux').hidden = true;
  document.body.dataset.mode = mode;
  pace.skip = Math.max(pace.skip, 20);
  dirty = true;
}

function fatal(key, canReload) {
  $('fatalText').textContent = t(key);
  $('reloadButton').hidden = !canReload;
  $('fatal').hidden = false;
}

function setPrompt(main, hint = '', goal = '') {
  const prompt = $('prompt');
  prompt.hidden = !main && !hint;
  prompt.classList.toggle('low', !main);
  prompt.classList.toggle('lesson', !!game.lesson);
  $('promptMain').textContent = main || '';
  $('promptHint').textContent = hint || '';
  $('promptGoal').textContent = goal || '';
}

function setAlert(text, danger = false) {
  const alert = $('alert');
  if (alert.dataset.text === (text || '') && alert.classList.contains('danger') === danger) return;
  alert.dataset.text = text || '';
  if (text) alert.textContent = text;
  alert.classList.toggle('on', !!text);
  alert.classList.toggle('danger', danger);
}

// Points at the instruments or buttons the lesson is talking about.
let cued = [];
function cue(ids = []) {
  const next = ids.map(id => $(id)).filter(Boolean);
  for (const node of cued) if (!next.includes(node)) node.classList.remove('cue');
  for (const node of next) node.classList.add('cue');
  cued = next;
}

// The touch-screen wording of a line, where it has one.
function word(key) {
  if (touchMode) {
    const own = translate(language, key + 'Touch');
    if (typeof own === 'string' && own !== key + 'Touch') return own;
  }
  return t(key);
}

function coach(dt, used) {
  const say = stepLesson(game.lesson, game.world, game.s, used, dt, touchMode);
  const sign = [say.stage, say.key, say.good, say.advice, say.n, say.total, touchMode].join('|');
  if (sign === game.said) return;
  game.said = sign;
  const goal = t('lesson.step', { n: say.n, total: say.total });
  if (say.stage === 'practice') {
    if (say.good) setPrompt(`✓ ${t('lesson.good')}`, '', goal);
    else setPrompt(word(`lesson.${say.key}.do`), word(`lesson.${say.key}.hint`), goal);
  } else if (say.stage === 'approach') setPrompt(t('lesson.approach.do'), say.advice ? word(`lesson.approach.${say.advice}`) : '', goal);
  else setPrompt(t('lesson.flare.do'), t('lesson.flare.hint'), goal);
  cue(say.cue);
}

function releaseControls() {
  keys.clear();
  pad.left = pad.right = pad.brake = pad.up = pad.down = false;
  drag.id = null; drag.dx = drag.dy = 0;
  pad.drop = false;
  for (const id of ['touchLeft', 'touchRight', 'touchBrake', 'touchDrop', 'touchUp', 'touchDown']) $(id).classList.remove('down');
}

function startDemo() {
  if (!game.world) return;
  if (game.sea) {
    const s = createSwim(game.world);
    dive(s);
    game.demo = { s, pilot: createSwimPilot(game.world, { lazy: true }), acc: 0, rest: 0 };
  } else {
    const s = createFlight(game.world);
    launch(s);
    game.demo = { s, pilot: createPilot(game.world, { daring: 0.35 }), acc: 0, rest: 0 };
  }
  view.classList.add('live');
}

function toMenu() {
  startToken++;
  setPaused(false);
  game.s = null; game.over = null; game.pilot = null; game.lesson = null;
  cue([]);
  releaseControls();
  renderLevels();
  show('menu');
  startDemo();
}

let startToken = 0;
const painted = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

async function startLevel(index, auto = false) {
  if (!renderer || !isOpen(index)) return;
  const token = ++startToken;
  setPaused(false);
  game.demo = null;
  if (!worlds.get(index)?.done) {
    $('loadingText').dataset.t = isSea(index) ? 'sea.loading' : 'loading';
    $('loadingText').textContent = t($('loadingText').dataset.t);
    $('progressBar').style.width = '0%';
    show('loading');
    await painted();
  }
  let world;
  try {
    world = await worldFor(index, fraction => { if (token === startToken) $('progressBar').style.width = `${Math.round(fraction * 100)}%`; });
  } catch (error) {
    console.error(error);
    if (token === startToken) toMenu();
    return;
  }
  if (token !== startToken) return;
  useWorld(index, world);
  beginFlight(auto);
}

function beginFlight(auto) {
  if (game.sea) { beginSwim(auto); return; }
  game.s = createFlight(game.world);
  game.acc = 0; game.over = null; game.outcome = null;
  game.assisted = debug.autopilot;
  game.pilot = debug.autopilot ? createPilot(game.world, { daring: debug.daring }) : null;
  game.auto = auto ? 0.7 : 0;
  game.lesson = game.level === LESSON ? createLesson() : null;
  game.said = '';
  game.recorder = game.level === LESSON ? null : createRecorder();
  game.ghost = game.level === LESSON ? null : decodeGhost(ghosts[courseAt(game.level).id]);
  game.topped = new Set();
  cue([]);
  input.steer = input.pitch = input.brake = 0;
  drag.id = null; drag.dx = 0;
  $('popups').textContent = '';
  $('flash').classList.remove('on');
  setAlert('');
  show('ready');
  if (auto) setPrompt('');
  else if (game.lesson) setPrompt(t(touchMode ? 'launchTouch' : 'launch'), t('lesson.ready'), '');
  else setPrompt(t(touchMode ? 'launchTouch' : 'launch'), keyHint(), intro() || (novice() ? t('goal') : ''));
  $('touchDrop').hidden = !game.s.cargo;
  paintHud(true);
  document.activeElement?.blur?.();
  last = performance.now();
}

function beginSwim(auto) {
  const L = courseAt(game.level);
  game.s = createSwim(game.world);
  game.acc = 0; game.over = null; game.outcome = null;
  game.assisted = debug.autopilot;
  game.pilot = debug.autopilot ? createSwimPilot(game.world) : null;
  game.auto = auto ? 0.7 : 0;
  game.lesson = null; game.recorder = null; game.ghost = null;
  game.course0 = Math.max(1, game.s.dGoal - game.world.goal.r);
  game.gasp = false;
  game.said = '';
  cue([]);
  input.steer = input.pitch = input.brake = 0; input.sprint = false;
  drag.id = null; drag.dx = drag.dy = 0;
  $('popups').textContent = '';
  $('flash').classList.remove('on');
  setAlert('');
  show('ready');
  if (auto) setPrompt('');
  else setPrompt(t(touchMode ? 'sea.diveTouch' : 'sea.dive'), t(touchMode ? 'sea.hintTouch' : 'sea.hintKeys'), save.best[L.id] ? '' : t('sea.intro.' + L.key));
  $('touchDrop').hidden = true;
  paintHud(true);
  document.activeElement?.blur?.();
  last = performance.now();
}

// The keys for this level, with the drop key where there is a pack to drop.
function keyHint() {
  const base = t(touchMode ? 'hintTouch' : 'hintKeys');
  return game.s?.cargo && !touchMode ? `${base}　${t('dropKeys')}` : base;
}
// What is new on this level, said before the first launch and until it has been landed.
function intro() {
  const L = courseAt(game.level);
  return L.chapter === 2 && !save.best[L.id] ? t('intro.' + L.key) : '';
}

function takeOff() {
  if (game.mode !== 'ready' || game.paused) return;
  if (game.sea) {
    const L = courseAt(game.level), fresh = !save.best[L.id];
    dive(game.s);
    game.auto = 0;
    show('fly');
    game.hintUntil = fresh ? 10 : 0;
    setPrompt('', fresh ? t('sea.intro.' + L.key) : '');
    return;
  }
  launch(game.s);
  game.auto = 0;
  show('fly');
  if (game.lesson) { game.hintUntil = 0; coach(0, input); return; }
  const about = intro();
  game.hintUntil = about ? 9 : novice() ? 6 : 0;
  setPrompt('', about || (novice() ? keyHint() : ''));
}

function restart() {
  if (!game.world || !['ready', 'fly', 'over', 'result'].includes(game.mode)) return;
  setPaused(false);
  beginFlight(true);
}

function setPaused(on) {
  if (on === game.paused) return;
  if (on && game.mode !== 'ready' && game.mode !== 'fly') return;
  game.paused = on;
  $('pause').hidden = !on;
  audio.hold(on || document.hidden);
  if (on) {
    releaseControls();
    game.pausedAt = performance.now();
    $('resumeButton').focus({ preventScroll: true });
    dirty = true;
  } else {
    document.activeElement?.blur?.();
    last = performance.now();
  }
}

// ---------------------------------------------------------------------------------------------
// Flying

function readControls(dt) {
  const left = keys.has('ArrowLeft') || keys.has('KeyA') || pad.left, right = keys.has('ArrowRight') || keys.has('KeyD') || pad.right;
  let target = (right ? 1 : 0) - (left ? 1 : 0);
  const pull = (d, full) => Math.sign(d) * clamp((Math.abs(d) - SEA_DRAG.dead) / (full - SEA_DRAG.dead), 0, 1);
  if (drag.id !== null) target = clamp(target + (game.sea ? Math.sign(drag.dx) * Math.pow(Math.abs(pull(drag.dx, SEA_DRAG.steer)), SEA_DRAG.curve) : drag.dx / DRAG_FULL), -1, 1);
  // (the swimmer has its own way of coming into a turn and out of one, so under the sea a key let go is let go at once)
  const rate = drag.id !== null ? 9 : Math.abs(target) < Math.abs(input.steer) ? (game.sea ? 12 : 7) : game.sea ? SEA_DRAG.key : 4.5;
  input.steer += clamp(target - input.steer, -rate * dt, rate * dt);
  if (game.sea) {
    // under the sea ↑ is up and ↓ is down, and the brake key is a burst of speed
    let rise = (keys.has('ArrowUp') || keys.has('KeyW') || pad.up ? 1 : 0) - (keys.has('ArrowDown') || keys.has('KeyS') || pad.down ? 1 : 0);
    if (drag.id !== null) rise = clamp(rise - pull(drag.dy, SEA_DRAG.depth), -1, 1);
    input.pitch = rise;
    input.sprint = keys.has('Space') || pad.brake;
    return;
  }
  input.pitch = (keys.has('ArrowDown') || keys.has('KeyS') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('KeyW') ? 1 : 0);
  input.brake = keys.has('Space') || pad.brake ? 1 : 0;
  input.drop = keys.has('Enter') || keys.has('KeyF') || pad.drop;
}

function popup(event) {
  const node = el('div', `popup ${event.side > 0 ? 'right' : 'left'}`);
  node.append(el('b', '', `+${event.points}`), el('span', '', event.combo > 1 ? `${t('near')} ×${event.combo}` : t('near')));
  node.addEventListener('animationend', () => node.remove());
  setTimeout(() => node.remove(), 2000);
  $('popups').append(node);
}

// A word in the middle of the view: thermals, the pack, the gates.
function notice(big, small, kind = '') {
  const node = el('div', `popup mid ${kind}`);
  node.append(el('b', '', big), el('span', '', small));
  node.addEventListener('animationend', () => node.remove());
  setTimeout(() => node.remove(), 2000);
  $('popups').append(node);
}

function onSeaEvent(event) {
  if (event.type === 'sting') {
    notice('!', t('sea.pop.sting'), 'sting');
    audio.sting();
    game.gasp = true;
    const flash = $('flash');
    flash.classList.remove('gold');
    flash.classList.add('on', 'sting');
    setTimeout(() => flash.classList.remove('on'), 160);
    setTimeout(() => flash.classList.remove('sting'), 1400);
  } else if (event.type === 'tangle') notice('≋', t('sea.pop.kelp'), 'miss');
  else if (event.type === 'winded') notice('…', t('sea.pop.winded'), 'miss');
  else if (event.type === 'bump') audio.thump(0.2);
  else if (event.type === 'arrive') {
    audio.chime('good');
    // into the light of the ring
    const flash = $('flash');
    flash.classList.remove('sting');
    flash.classList.add('on', 'gold');
    setTimeout(() => flash.classList.remove('on'), 220);
    setTimeout(() => flash.classList.remove('gold'), 1600);
  } else if (event.type === 'timeout') audio.chime('miss');
}

function onEvent(event) {
  const s = game.s;
  if (game.sea) { onSeaEvent(event); return; }
  if (event.type === 'lift') notice('↑', t('pop.lift'), 'lift');
  else if (event.type === 'top') { game.topped.add(event.index); notice('✓', t('pop.top'), 'lift'); }
  else if (event.type === 'drop') $('touchDrop').hidden = !s.cargo;
  else if (event.type === 'pack') {
    if (event.points > 0) { notice(`+${event.points}`, t('pop.pack')); audio.chime('good'); }
    else { notice('0', t(event.wet ? 'pop.packWet' : 'pop.packMiss', { d: Math.round(event.distance) }), 'miss'); audio.chime('miss'); }
  } else if (event.type === 'arch') {
    if (event.through) { notice(`+${event.points}`, t('pop.arch', { n: event.index + 1, of: event.of })); audio.chime('good'); }
    else { notice(String(event.points).replace('-', '−'), t('pop.archMiss'), 'miss'); audio.chime('miss'); }
  } else if (event.type === 'near') {
    popup(event);
    audio.whoosh(event.side, 1 - event.clear / LIMITS.nearRange);
  } else if (event.type === 'land') {
    audio.touchdown(clamp(s.result.sink / LIMITS.touchSink, 0, 1));
  } else if (event.type === 'crash') {
    const r = s.result;
    if (r.away) return;
    if (['tree', 'slope', 'hard', 'rock', 'log'].includes(r.reason)) {
      audio.crash(r.reason === 'tree' ? 'tree' : 'ground');
      const flash = $('flash');
      flash.classList.add('on');
      setTimeout(() => flash.classList.remove('on'), 140);
    } else audio.touchdown(1);
  }
}

function stepSwimming(dt) {
  const s = game.s, world = game.world, whole = Math.ceil(s.left);
  readControls(dt);
  game.acc += dt * debug.warp;
  while (game.acc >= STEP && s.phase === 'swim') {
    stepSwim(world, s, game.pilot ? swimPilotInput(world, s, game.pilot, STEP) : input, STEP);
    game.acc -= STEP;
  }
  for (const event of s.events) onSeaEvent(event);
  s.events.length = 0;
  // the last ten seconds are counted aloud
  const now = Math.ceil(s.left);
  if (s.phase === 'swim' && now < whole && now <= 10 && now > 0) audio.tick(now <= 3);
  if (game.hintUntil && s.t > game.hintUntil) { game.hintUntil = 0; setPrompt(''); }
  if (s.phase !== 'swim') endSwim();
}

function endSwim() {
  const s = game.s, r = s.result, L = courseAt(game.level);
  game.over = {
    t: 0, shown: false, delay: r.success ? 1.7 : 1.5, kind: 'sea', x: s.x, y: s.y, z: s.z, yaw: s.psi, pitch: s.theta, roll: s.roll,
    vx: s.gvx, vy: s.gvy, vz: s.gvz, look: r.success ? 0.16 : -0.1, time: s.t
  };
  game.acc = 0;
  game.outcome = { best: false, opened: [] };
  if (r.success && !game.assisted) {
    const before = save.best[L.id], wasOpen = SEA_LEVELS.map((_, i) => isOpen(SEA_AT + i));
    if (!before || r.score.total > before.score) {
      save.best[L.id] = { score: r.score.total, stars: r.score.stars };
      game.outcome.best = !!before;
    }
    game.outcome.opened = SEA_LEVELS.map((_, i) => i).filter(i => !wasOpen[i] && isOpen(SEA_AT + i)).map(i => ({ n: i + 1, sea: true }));
    writeSave();
  }
  setAlert('');
  setPrompt('');
  paintHud(true);
  show('over');
}

function stepGame(dt) {
  if (game.sea) { stepSwimming(dt); return; }
  const s = game.s, world = game.world, before = s.t;
  readControls(dt);
  game.acc += dt * debug.warp;
  let used = input;
  while (game.acc >= STEP && s.phase === 'fly') {
    used = game.pilot ? pilotInput(world, s, game.pilot, STEP) : input;
    if (game.recorder) record(game.recorder, s);
    stepFlight(world, s, used, STEP);
    game.acc -= STEP;
  }
  for (const event of s.events) onEvent(event);
  s.events.length = 0;
  if (game.lesson && s.phase === 'fly') coach(s.t - before, used);
  if (game.hintUntil && s.t > game.hintUntil) { game.hintUntil = 0; setPrompt(''); }
  if (s.phase !== 'fly') endFlight();
}

function endFlight() {
  const s = game.s, r = s.result, L = courseAt(game.level);
  const side = Math.abs(s.phi) > 0.03 ? Math.sign(s.phi) : 1, gain = rollGain();
  const o = {
    t: 0, shown: false, delay: r.success ? 1.8 : 1.4,
    x: s.x, y: s.y, z: s.z, yaw: s.psi, pitch: -5 * DEG + 0.6 * s.gamma, roll: gain * s.phi, frameRoll: (1 - gain) * s.phi,
    vx: s.gvx, vy: s.vy, vz: s.gvz, kind: 'land', drag: 3, eye: GLIDER.eyeStand, tilt: 0, look: -3 * DEG, frameTilt: 0, rest: s.y
  };
  if (r.success) o.kind = 'land';
  else if (r.away) o.kind = 'away';
  else if (r.reason === 'tree') { o.kind = 'tree'; o.rest = s.y - 0.8; o.tilt = side * 22 * DEG; o.look = -12 * DEG; o.frameTilt = o.frameRoll; }
  else if (r.reason === 'slope' || r.reason === 'hard') { o.vx = o.vz = 0; o.drag = 9; o.eye = 0.6; o.tilt = side * 26 * DEG; o.look = -14 * DEG; o.frameTilt = o.frameRoll; }
  else { o.drag = 3.5; o.eye = r.reason === 'water' ? 0.7 : 0.95; o.tilt = r.reason === 'bank' ? side * 14 * DEG : 0; o.look = -8 * DEG; }   // sat down
  game.over = o;
  game.acc = 0;
  game.outcome = { best: false, opened: [] };
  if (r.success && !game.assisted && game.lesson) {
    save.lesson = true;
    writeSave();
  } else if (r.success && !game.assisted) {
    const before = save.best[L.id], wasOpen = LEVELS.map((_, i) => isOpen(i));
    if (!before || r.score.total > before.score) {
      save.best[L.id] = { score: r.score.total, stars: r.score.stars };
      game.outcome.best = !!before;
      // the ghost is the best flight, or the first one landed
      if (game.recorder) { ghosts[L.id] = encodeGhost(game.recorder); writeGhosts(); }
    }
    if (L.chapter === 1 && game.level + 1 < FIRST_CHAPTER && save.unlocked < game.level + 2) save.unlocked = game.level + 2;
    // every level this landing opens: the next one, and the first of a new chapter
    game.outcome.opened = LEVELS.filter((M, i) => !wasOpen[i] && isOpen(i)).map(M => ({ n: M.id, chapter: M.chapter !== LEVELS[LEVELS.indexOf(M) - 1]?.chapter }));
    writeSave();
  }
  cue([]);
  setAlert('');
  setPrompt('');
  paintHud(true);
  show('over');
}

function stepOver(dt) {
  const o = game.over;
  if (!o) return;
  o.t += dt;
  const ease = rate => 1 - Math.exp(-rate * dt);
  if (o.kind === 'sea') {
    // the kick stops, and the swimmer glides to rest within a couple of metres
    const slow = Math.exp(-2.2 * dt);
    o.vx *= slow; o.vy *= slow; o.vz *= slow;
    o.x += o.vx * dt; o.z += o.vz * dt;
    o.y = clamp(o.y + o.vy * dt, game.world.heightAt(o.x, o.z) + 0.55, -0.6);
    o.pitch += (o.look - o.pitch) * ease(1.5);
    o.roll += (0 - o.roll) * ease(3);
  } else if (o.kind === 'away') {
    if (o.t < o.delay) { o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; }
  } else if (o.kind === 'tree') {
    o.y += (o.rest - o.y) * ease(3);
    o.roll += (o.tilt - o.roll) * ease(4);
    o.pitch += (o.look - o.pitch) * ease(4);
  } else {
    const slide = Math.exp(-o.drag * o.t);
    o.x += o.vx * slide * dt; o.z += o.vz * slide * dt;
    o.y += (game.world.heightAt(o.x, o.z) + o.eye - o.y) * ease(o.kind === 'land' ? 2.2 : 6);
    o.roll += (o.tilt - o.roll) * ease(5);
    o.pitch += (o.look - o.pitch) * ease(3);
    o.frameRoll += (o.frameTilt - o.frameRoll) * ease(5);
  }
  if (!o.shown && o.t >= o.delay) { o.shown = true; showResult(); }
}

function stepDemo(dt) {
  const d = game.demo;
  if (!d) return;
  if (game.sea) {
    if (d.s.phase === 'swim') {
      d.acc += dt;
      while (d.acc >= STEP && d.s.phase === 'swim') {
        stepSwim(game.world, d.s, swimPilotInput(game.world, d.s, d.pilot, STEP), STEP);
        d.acc -= STEP;
      }
      d.s.events.length = 0;
    } else {
      d.rest += dt;
      if (d.rest > 1.5) view.classList.remove('live');
      if (d.rest > 2.25) startDemo();
    }
    return;
  }
  if (d.s.phase === 'fly') {
    d.acc += dt;
    while (d.acc >= STEP && d.s.phase === 'fly') {
      stepFlight(game.world, d.s, pilotInput(game.world, d.s, d.pilot, STEP), STEP);
      d.acc -= STEP;
    }
    d.s.events.length = 0;
  } else {
    d.rest += dt;
    if (d.rest > 3) view.classList.remove('live');
    if (d.rest > 3.75) startDemo();
  }
}

// ---------------------------------------------------------------------------------------------
// The view

const rollGain = () => (calmMotion.matches ? 0.2 : 0.45);

function eyeOf(s, ahead) {
  const turn = G * Math.tan(s.phi) / Math.max(s.v, 7);
  return {
    x: s.x + s.gvx * ahead, y: s.y + s.vy * ahead, z: s.z + s.gvz * ahead, yaw: s.psi + turn * ahead,
    pitch: -5 * DEG + 0.6 * s.gamma, roll: rollGain() * s.phi
  };
}

// The swimmer's eye: where they point, rocking a little with each kick.
function seaEye(s, ahead, swimming) {
  const cam = { x: s.x + s.gvx * ahead, y: s.y + s.gvy * ahead, z: s.z + s.gvz * ahead, yaw: s.psi, pitch: s.theta, roll: -0.5 * s.roll, seaTime: s.t + ahead };
  if (swimming && !calmMotion.matches) {
    const beat = game.clock * (s.sprinting ? 7.4 : 4.1), reach = s.sprinting ? 1.6 : 1;
    cam.roll += 0.016 * reach * Math.sin(beat);
    cam.yaw += 0.010 * reach * Math.sin(beat);
    cam.pitch += 0.006 * reach * Math.sin(2 * beat);
    if (s.stun > 0) { cam.roll += 0.05 * Math.sin(game.clock * 31) * Math.min(1, s.stun); cam.pitch += 0.03 * Math.sin(game.clock * 27) * Math.min(1, s.stun); }
  }
  return cam;
}

const seaFx = { rush: 0, last: 0 };

function drawSea() {
  const aspect = view.width / view.height;
  let cam, swimmer = null;
  if (game.mode === 'menu') {
    const d = game.demo;
    if (!d) return;
    cam = seaEye(d.s, d.s.phase === 'swim' ? d.acc : 0, d.s.phase === 'swim');
    if (d.s.phase === 'swim') swimmer = d.s;
  } else if (game.over) {
    const o = game.over;
    cam = { x: o.x, y: o.y, z: o.z, yaw: o.yaw, pitch: o.pitch, roll: -0.5 * o.roll, seaTime: o.time + o.t };
    cam.arrived = !!game.s?.result?.success;
  } else if (game.s) {
    cam = seaEye(game.s, game.mode === 'fly' ? Math.min(game.acc, STEP) : 0, game.mode === 'fly');
    if (game.mode === 'fly') swimmer = game.s;
  } else return;
  // a hard kick opens the view out a little, and lets it close again
  const dt = clamp(game.clock - seaFx.last, 0, 0.1), hard = swimmer?.sprinting && !calmMotion.matches ? 1 : 0;
  seaFx.last = game.clock;
  seaFx.rush += (hard - seaFx.rush) * (1 - Math.exp(-(hard ? 5 : 2.5) * dt));
  cam.fov = 2 * Math.atan(Math.tan((33 + 3.2 * seaFx.rush) * DEG) * Math.pow(Math.max(1, 1.3 / aspect), 0.75));
  cam.time = game.clock;
  cam.swimming = !!swimmer; cam.sprint = !!swimmer?.sprinting;
  cam.gasp = game.gasp && game.mode === 'fly';
  game.gasp = false;
  renderer.render(cam);
}

function draw() {
  if (!game.world) return;
  if (game.sea) { drawSea(); return; }
  const aspect = view.width / view.height, time = game.clock;
  const fov = 2 * Math.atan(Math.tan(25 * DEG) * Math.pow(Math.max(1, 1.3 / aspect), 0.75));
  const barY = -0.7 * Math.tan(fov / 2 - 4.5 * DEG);
  const stretch = 1 + 1.2 * clamp((1.3 - aspect) / 0.84, 0, 1);       // on a tall screen the wing overhead would fill the top of the view
  let cam;
  if (game.mode === 'menu') {
    const d = game.demo;
    if (!d) return;
    cam = eyeOf(d.s, d.s.phase === 'fly' ? d.acc : 0);
    cam.frame = null;
  } else if (game.over) {
    const o = game.over;
    cam = { x: o.x, y: o.y, z: o.z, yaw: o.yaw, pitch: o.pitch, roll: o.roll, frame: { x: 0, y: barY, z: 0.7, roll: o.frameRoll, stretch } };
  } else if (game.s) {
    const s = game.s;
    cam = eyeOf(s, game.mode === 'fly' ? Math.min(game.acc, STEP) : 0);
    if (!calmMotion.matches && game.mode === 'fly') {
      const shake = (s.upset ? 1 : 0) + 0.35 * s.gust;
      cam.pitch += 0.005 * shake * Math.sin(time * 47);
      cam.roll += 0.008 * shake * Math.sin(time * 39 + 1);
    }
    cam.frame = { x: -0.05 * input.steer, y: barY + 0.03 * s.brake, z: 0.7 + 0.08 * s.brake - 0.05 * Math.max(0, -s.pitch), roll: (1 - rollGain()) * s.phi, stretch };
  } else return;
  const flight = game.mode === 'menu' ? game.demo?.s : game.s;
  cam.packs = flight?.packs;
  cam.ghost = null;
  if (game.ghost && save.ghost && game.s && (game.mode === 'fly' || game.mode === 'over')) {
    const g = ghostAt(game.ghost, game.s.t + (game.over ? game.over.t : Math.min(game.acc, STEP)), ghostPose);
    if (!g.done) cam.ghost = g;
  }
  cam.fov = fov; cam.time = time; cam.detail = pace.quality;
  cam.glow = game.mode === 'result' && game.s?.result?.success ? 1 : 0.5 + 0.5 * Math.sin(time * 2.4);
  renderer.render(cam);
}

// ---------------------------------------------------------------------------------------------
// Instruments

const shown = new Map();
function write(id, text) {
  if (shown.get(id) === text) return;
  shown.set(id, text);
  $(id).textContent = text;
}
function grade(id, level) {
  const key = 'class:' + id;
  if (shown.get(key) === level) return;
  shown.set(key, level);
  const node = $(id);
  node.classList.toggle('warn', level === 'warn');
  node.classList.toggle('danger', level === 'danger');
  node.classList.toggle('good', level === 'good');
}
const minus = text => text.replace('-', '−');

const clockFace = seconds => { const whole = Math.max(0, Math.ceil(seconds)); return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`; };

function paintSeaHud() {
  const s = game.s, swimming = s.phase === 'swim';
  // headway: how fast the ring is coming closer along the swimmer's own heading, whatever the water is doing
  const sin = Math.sin(s.psi), cos = Math.cos(s.psi), headway = s.gvx * sin + s.gvz * cos;
  const strength = Math.hypot(s.cx, s.cz);
  write('vHeight', clockFace(s.left));
  write('vAgl', s.depth.toFixed(1));
  write('vSpeed', minus((Math.abs(headway) < 0.05 ? 0 : headway).toFixed(1)));
  write('sinkLabel', t('sea.hud.current'));
  write('vSink', strength.toFixed(1));
  write('vDistance', String(Math.max(0, Math.round(s.dGoal - game.world.goal.r))));
  const bar = $('staminaBar'), level = s.winded ? 'winded' : s.stamina < 0.35 ? 'low' : '';
  $('staminaFill').style.transform = `scaleX(${s.stamina.toFixed(3)})`;
  if (shown.get('stamina') !== level) { shown.set('stamina', level); bar.classList.toggle('low', level === 'low'); bar.classList.toggle('winded', level === 'winded'); }
  // under the distance, the way made good against the clock: the bar ahead of the tick is a swim that is in time
  const made = clamp(1 - (s.dGoal - game.world.goal.r) / game.course0, 0, 1), used = clamp(s.t / game.world.level.limit, 0, 1);
  const pace = !swimming || made >= used ? '' : made >= used - 0.07 ? 'behind' : 'late';
  $('paceFill').style.transform = `scaleX(${made.toFixed(3)})`;
  $('paceTick').style.left = `${(used * 100).toFixed(1)}%`;
  if (shown.get('pace') !== pace) { shown.set('pace', pace); $('paceBar').classList.toggle('behind', pace === 'behind'); $('paceBar').classList.toggle('late', pace === 'late'); }
  const hurry = swimming && s.left <= 10;
  if (shown.get('hurry') !== hurry) { shown.set('hurry', hurry); $('mask').classList.toggle('hurry', hurry); }

  grade('gaugeHeight', !swimming ? '' : s.left <= 10 ? 'danger' : s.left <= 30 ? 'warn' : '');
  grade('gaugeSpeed', !swimming ? '' : headway < -0.05 ? 'danger' : headway < 0.6 ? 'warn' : '');
  grade('gaugeSink', !swimming ? '' : strength > 2.6 ? 'danger' : strength > 1.7 ? 'warn' : '');
  grade('gaugeDistance', s.result?.success ? 'good' : '');

  let text = '', danger = false;
  if (swimming) {
    if (s.stun > 0) { text = t('sea.warn.stung'); danger = true; }
    else if (s.hold < 0.8) text = t('sea.warn.kelp');
    else if (s.winded) text = t('sea.warn.winded');
    else if (headway < -0.15 && s.t > 3) text = t('sea.warn.pushed');
    else if (s.left <= 15) { text = t('sea.warn.time'); danger = s.left <= 5; }
  }
  setAlert(text, danger);

  // which way the water is carrying the swimmer, as they face it: an arrow pointing down is water coming head on
  const wind = $('wind'), flowing = swimming && strength > 0.25;
  if (wind.hidden === flowing) wind.hidden = !flowing;
  if (flowing) {
    const across = s.cx * cos - s.cz * sin, along = s.cx * sin + s.cz * cos;
    $('windArrow').style.transform = `rotate(${Math.round(Math.atan2(across, along) / DEG)}deg)`;
    write('windLabel', t('sea.hud.current'));
    write('vWind', strength.toFixed(1));
  }
  const tasks = $('tasks');
  if (!tasks.hidden) tasks.hidden = true;
}

function paintHud(force) {
  const s = game.s, world = game.world;
  if (!s || !world) return;
  if (!force && hudClock < 1 / 12) return;
  hudClock = 0;
  if (game.sea) { paintSeaHud(); return; }
  const lz = world.lz, sink = -s.vy, agl = Math.max(0, s.agl);
  const landing = s.dLZ < lz.r + 80 && s.agl < 20, inside = s.dLZ <= lz.r;
  write('vHeight', minus(String(Math.round(s.y - GLIDER.feet - lz.y))));
  write('vAgl', agl < 10 ? agl.toFixed(1) : String(Math.round(agl)));
  write('vSpeed', String(Math.round(s.v * KMH)));
  // where there is rising air the sink gauge is a vario: it reads the climb, in green
  const climbing = !!world.thermals?.length && s.vy > 0.05 && s.phase === 'fly';
  write('sinkLabel', t(climbing ? 'hud.climb' : 'hud.sink'));
  write('vSink', climbing ? `+${s.vy.toFixed(1)}` : minus((Math.abs(sink) < 0.05 ? 0 : sink).toFixed(1)));
  write('vDistance', String(Math.round(s.dLZ)));
  $('speedTick').style.left = `${(clamp((s.v - BAR_FROM) / (BAR_TO - BAR_FROM), 0, 1) * 100).toFixed(1)}%`;

  const flying = s.phase === 'fly';
  grade('gaugeHeight', flying && s.agl < 7 && !landing ? 'warn' : '');
  grade('gaugeSpeed', !flying ? '' : s.v > LIMITS.speedMax || s.upset?.cause === 'stall' || s.upset?.cause === 'speed' ? 'danger'
    : s.warn.stall || s.warn.speed || (landing && s.v > LIMITS.touchSpeed) ? 'warn' : landing ? 'good' : '');
  grade('gaugeSink', !flying ? '' : sink > LIMITS.sinkMax || (landing && sink > LIMITS.hard) ? 'danger'
    : s.warn.sink || (landing && sink > LIMITS.touchSink) ? 'warn' : landing || climbing ? 'good' : '');
  paintTasks(s, world);
  grade('gaugeDistance', flying && inside ? 'good' : '');

  let text = '', danger = false;
  if (flying) {
    if (s.upset) { text = t('upset.' + s.upset.cause); danger = true; }
    else if (s.warn.stall) text = t('warn.stall');
    else if (s.warn.bank) text = t('warn.bank');
    else if (s.warn.speed) text = t('warn.speed');
    else if (s.warn.sink) text = t('warn.sink');
  }
  setAlert(text, danger);

  const wind = $('wind'), strength = Math.hypot(s.wx, s.wz);
  const blowing = world.hasWind && flying && strength > 0.4;
  if (wind.hidden === blowing) wind.hidden = !blowing;
  if (blowing) {
    const sin = Math.sin(s.psi), cos = Math.cos(s.psi);
    const across = s.wx * cos - s.wz * sin, along = s.wx * sin + s.wz * cos;
    $('windArrow').style.transform = `rotate(${Math.round(Math.atan2(across, along) / DEG)}deg)`;
    const gusting = s.gust > 0.35;
    wind.classList.toggle('gust', gusting);
    write('windLabel', t(gusting ? 'hud.gust' : 'hud.wind'));
    write('vWind', String(Math.round(strength * KMH)));
  }
}

// The pack still on board and the gates flown so far.
function paintTasks(s, world) {
  const cargo = (world.camps || []).length > 0, gates = (world.arches || []).length;
  const box = $('tasks'), any = cargo || gates > 0;
  if (box.hidden === any) box.hidden = !any;
  if (!any) return;
  const cargoNode = $('taskCargo'), gatesNode = $('taskGates');
  cargoNode.hidden = !cargo; gatesNode.hidden = !gates;
  if (cargo) {
    const left = s.cargo, landed = s.stats.packs.length;
    write('taskCargo', left ? `${t('hud.cargo')} ×${left}` : landed ? `${t('hud.cargo')} ✓ ${s.stats.dropPoints}` : `${t('hud.cargo')} …`);
    cargoNode.classList.toggle('cargo', left > 0);
    cargoNode.classList.toggle('done', !left && s.stats.dropPoints > 0);
  }
  if (gates) {
    write('taskGates', `${t('hud.gates')} ${s.stats.arches}/${gates}`);
    gatesNode.classList.toggle('done', s.stats.arches === gates);
  }
}

// What the second marker points at: a thermal still worth climbing, the camp while the pack is on board, or the next gate.
function auxTarget(s, world) {
  if (s.dLZ < 260) return null;
  const camp = (world.camps || [])[0];
  if (camp && s.cargo > 0 && camp.z - s.z < 650 && camp.z - s.z > -60) return { kind: 'camp', x: camp.x, y: camp.y + 1, z: camp.z, label: t('hud.camp') };
  let best = null;
  (world.thermals || []).forEach((th, k) => {
    const ahead = th.z - s.z, d = Math.hypot(th.x - s.x, th.z - s.z);
    if (game.topped.has(k) || s.thermal === k || ahead < -th.r || ahead > 650 || s.y > th.top - 14) return;
    if (!best || d < best.d) best = { kind: 'lift', x: th.x, y: Math.min(s.y, th.top - 10), z: th.z, label: t('hud.lift'), d };
  });
  if (best) return best;
  const A = world.arches;
  if (A && s.nextArch < A.length) { const a = A[s.nextArch]; if (a.z - s.z < 420) return { kind: 'gate', x: a.x, y: (a.bottom + a.top) / 2, z: a.z, label: t('hud.gate') }; }
  return null;
}

// Points at the gold ring (or another target): over it when it is in view, at the edge of the screen when it is not.
function placeMarker() {
  if (game.sea) {
    const s = game.s, g = game.world.goal, d = Math.max(0, s.dGoal - g.r);
    pin(marker, 'markerText', g.x, g.y + 2.2, g.z, `${Math.round(d)} m`, 0.2 + 0.8 * smoothstep(8, 26, d));
    if (!$('aux').hidden) $('aux').hidden = true;
    return;
  }
  const s = game.s, lz = game.world.lz;
  pin(marker, 'markerText', lz.x, lz.y + 1.5, lz.z, `${Math.round(s.dLZ)} m`, 0.25 + 0.75 * smoothstep(70, 130, s.dLZ));
  const aux = $('aux'), target = auxTarget(s, game.world);
  if (aux.hidden === !!target) aux.hidden = !target;
  if (!target) return;
  for (const kind of ['lift', 'camp', 'gate']) aux.classList.toggle(kind, target.kind === kind);
  pin(aux, 'auxText', target.x, target.y, target.z, `${target.label} ${Math.round(Math.hypot(target.x - s.x, target.z - s.z))} m`, 1);
}

function pin(node, textId, tx, ty, tz, text, opacity) {
  const w = screen.w, h = screen.h;
  const p = renderer.project(tx, ty, tz);
  const limitX = 1 - 2 * 38 / w, top = 1 - 2 * (w < 720 && h > 480 ? 156 : 104) / h, bottom = -1 + 2 * 60 / h;
  let x = p.x, y = p.y, edge = false, turn = 0;
  if (!p.front) {
    edge = true;
    x = (p.x >= 0 ? 1 : -1) * limitX; y = (top + bottom) / 2;
    turn = p.x >= 0 ? 90 : -90;
  } else if (Math.abs(x) > limitX || y > top || y < bottom) {
    edge = true;
    const cy = (top + bottom) / 2, dy = y - cy, half = (top - bottom) / 2;
    const scale = 1 / Math.max(Math.abs(x) / limitX, Math.abs(dy) / half, 1e-6);
    turn = Math.atan2(x * w, dy * h) / DEG;
    x *= scale; y = cy + dy * scale;
  }
  node.classList.toggle('edge', edge);
  const px = (x * 0.5 + 0.5) * w;
  node.style.transform = `translate(${px.toFixed(1)}px, ${((0.5 - y * 0.5) * h).toFixed(1)}px)`;
  // keep the label on screen near the sides: its width guessed from its characters, so nothing is measured
  let half = 7;
  for (const c of text) half += c.charCodeAt(0) > 0x2e80 ? 6.6 : 3.9;
  node.style.setProperty('--nudge', `${clamp(px, half + 6, w - half - 6) - px}px`);
  if (edge) node.style.setProperty('--turn', `${turn.toFixed(0)}deg`);
  node.style.opacity = edge ? '1' : opacity.toFixed(2);
  write(textId, text);
}

// ---------------------------------------------------------------------------------------------
// Results

function failureDetail(s) {
  const r = s.result, lz = game.world.lz;
  const over = (value, limit) => Math.max(Math.ceil(value * 10 - 1e-6) / 10, limit + 0.1).toFixed(1);
  const within = (value, limit) => Math.min(Math.round(value * 10) / 10, limit).toFixed(1);
  let text;
  switch (r.away ? 'away' : r.reason) {
    case 'tree': text = t(r.part === 'trunk' ? 'detail.trunk' : 'detail.crown'); break;
    case 'slope': text = t('detail.slope'); break;
    case 'rock': text = t('detail.rock'); break;
    case 'log': text = t('detail.log'); break;
    case 'hard': text = t('detail.hard', { sink: over(r.sink, LIMITS.hard), max: LIMITS.hard }); break;
    case 'fast': text = t('detail.fast', { v: Math.max(Math.ceil(r.speed * KMH - 1e-6), TOUCH_KMH + 1), max: TOUCH_KMH }); break;
    case 'steep': {
      const maxAngle = Math.round(LIMITS.touchAngle / DEG), angle = r.angle / DEG;
      text = t('detail.steep', {
        sink: r.sink > LIMITS.touchSink ? over(r.sink, LIMITS.touchSink) : within(r.sink, LIMITS.touchSink),
        angle: r.angle > LIMITS.touchAngle ? Math.max(Math.ceil(angle - 1e-6), maxAngle + 1) : Math.min(Math.round(angle), maxAngle),
        maxSink: LIMITS.touchSink, maxAngle
      });
      break;
    }
    case 'off': text = t('detail.off', { d: Math.max(Math.ceil(r.distance - 1e-6), lz.r + 1), r: lz.r }); break;
    case 'away': text = t('detail.away', { d: Math.round(r.distance) }); break;
    case 'bank': text = t('detail.bank', { bank: Math.round(r.bank / DEG) }); break;
    case 'water': text = t('detail.water'); break;
    case 'lake': text = t('detail.lake'); break;
    default: text = '';
  }
  const upset = r.upset || s.upset?.cause;
  if (upset) text += (chinese() ? '' : ' ') + t('detail.upset', { cause: t('cause.' + upset) });
  return text;
}

function showSeaResult() {
  const s = game.s, r = s.result, st = s.stats, n = game.level - SEA_AT;
  const panel = $('result').querySelector('.panel');
  panel.classList.toggle('landed', r.success);
  panel.classList.toggle('failed', !r.success);
  $('resultKicker').textContent = [t('sea.level', { n: n + 1 }), t('sea.levels')[n][0], r.success ? null : t('sea.failed')].filter(Boolean).join(' · ');
  $('resultTitle').textContent = r.success ? t('sea.arrived') : t('sea.reason.' + r.reason);
  $('resultDetail').textContent = r.success ? '' : t('sea.detail.' + r.reason, { d: Math.max(1, Math.ceil(r.distance)) });
  $('resultDetail').hidden = r.success;

  const starBox = $('resultStars'), scoreBox = $('resultScore'), note = $('resultNote'), notes = [];
  starBox.hidden = scoreBox.hidden = !r.success;
  starBox.textContent = ''; scoreBox.textContent = '';
  if (r.success) {
    starBox.append(stars(r.score.stars));
    for (const key of ['arrive', 'time', 'clean']) scoreBox.append(el('dt', '', t('sea.score.' + key)), el('dd', '', String(r.score[key])));
    scoreBox.append(el('dt', 'total', t('sea.score.total')), el('dd', 'total', String(r.score.total)));
    if (game.outcome?.best) notes.push(t('newBest'));
    for (const { n: opened } of game.outcome?.opened || []) notes.push(t('sea.unlocked', { n: opened }));
  }
  note.hidden = !notes.length;
  note.textContent = notes.join(' · ');

  const one = value => (Math.round(value * 10) / 10).toFixed(1);
  const rows = [
    ['time', t('seconds', { n: Math.round(st.time) })],
    ['left', t('seconds', { n: Math.floor(s.left) })],
    ['distance', t('metres', { n: Math.round(game.world.start.z + Math.hypot(game.world.goal.x - game.world.start.x, game.world.goal.z - game.world.start.z) - s.dGoal) })],
    ['swum', t('metres', { n: Math.round(st.swum) })],
    ['sprint', t('seconds', { n: Math.round(st.sprint) })],
    ['tangled', t('seconds', { n: Math.round(st.tangled) })],
    ['stings', t('times', { n: st.stings })],
    ['bumps', t('times', { n: st.bumps })],
    ['maxCurrent', t('mps', { n: one(st.maxCurrent) })]
  ];
  const statBox = $('resultStats');
  statBox.textContent = '';
  for (const [key, value] of rows) {
    const row = el('div');
    row.append(el('dt', '', t('sea.stats.' + key)), el('dd', '', value));
    statBox.append(row);
  }

  const again = $('againButton'), next = $('nextButton');
  const canAdvance = r.success && n + 1 < SEA_LEVELS.length && isOpen(game.level + 1);
  next.dataset.t = 'sea.next';
  next.textContent = t(next.dataset.t);
  next.hidden = !canAdvance;
  next.classList.toggle('primary', canAdvance);
  again.classList.toggle('primary', !canAdvance);
  show('result');
  game.resultAt = performance.now();
  (canAdvance ? next : again).focus({ preventScroll: true });
}

function showResult() {
  if (game.sea) { showSeaResult(); return; }
  const s = game.s, r = s.result, lesson = game.level === LESSON, L = courseAt(game.level), st = s.stats;
  const name = lesson ? t('lesson.name') : t('levels')[game.level][0];
  const panel = $('result').querySelector('.panel');
  panel.classList.toggle('landed', r.success);
  panel.classList.toggle('failed', !r.success);
  $('resultKicker').textContent = [lesson ? null : t('level', { n: L.id }), name, r.success ? null : t('failed')].filter(Boolean).join(' · ');
  $('resultTitle').textContent = r.success ? t(lesson ? 'lesson.landed' : 'landed') : t('reason.' + (r.away ? 'away' : r.reason));
  $('resultDetail').textContent = r.success ? '' : failureDetail(s);
  $('resultDetail').hidden = r.success;

  const starBox = $('resultStars'), scoreBox = $('resultScore'), note = $('resultNote');
  starBox.hidden = scoreBox.hidden = !r.success || lesson;
  starBox.textContent = ''; scoreBox.textContent = '';
  const notes = [];
  if (r.success && lesson) notes.push(t('lesson.note'));
  else if (r.success) {
    starBox.append(stars(r.score.stars));
    const keys = ['landing', 'height', 'speed', 'near'];
    if (game.world.camps?.length) keys.push('drop');
    if (game.world.arches?.length) keys.push('route');
    for (const key of keys) scoreBox.append(el('dt', '', t('score.' + key)), el('dd', '', String(r.score[key])));
    scoreBox.append(el('dt', 'total', t('score.total')), el('dd', 'total', String(r.score.total)));
    if (game.outcome?.best) notes.push(t('newBest'));
    for (const { n, chapter } of game.outcome?.opened || []) notes.push(t(chapter ? 'unlockedChapter' : 'unlocked', { n }));
  }
  note.hidden = !notes.length;
  note.textContent = notes.join(' · ');

  const one = value => (Math.round(value * 10) / 10).toFixed(1);
  const rows = [
    ['time', t('seconds', { n: Math.round(st.time) })],
    ['distance', t('metres', { n: Math.round(st.distance) })],
    ['maxSpeed', t('kmh', { n: Math.round(st.maxSpeed * KMH) })],
    ['minAgl', Number.isFinite(st.minAgl) ? t('metres', { n: one(Math.max(0, st.minAgl)) }) : t('none')],
    ['near', t('times', { n: st.near })],
    ['bestNear', Number.isFinite(st.bestNear) ? t('metres', { n: one(Math.max(0, st.bestNear)) }) : t('none')],
    ['upsets', t('times', { n: st.upsets })]
  ];
  const world = game.world;
  if (world.thermals?.length) rows.push(['thermals', t('times', { n: st.thermals })], ['climbed', t('metres', { n: Math.round(st.climbed) })]);
  if (world.camps?.length) rows.push(['packs', st.packs.length ? t('metres', { n: one(st.packs[0].distance) }) : t('none')]);
  if (world.arches?.length) rows.push(['arches', `${st.arches} / ${world.arches.length}`]);
  if (r.speed !== undefined) {
    rows.push(['touchSpeed', t('kmh', { n: Math.round(r.speed * KMH) })], ['touchSink', t('mps', { n: one(r.sink) })], ['offset', t('metres', { n: Math.round(r.distance) })]);
  }
  const statBox = $('resultStats');
  statBox.textContent = '';
  for (const [key, value] of rows) {
    const row = el('div');
    row.append(el('dt', '', t('stats.' + key)), el('dd', '', value));
    statBox.append(row);
  }

  const again = $('againButton'), next = $('nextButton');
  const canAdvance = r.success && (lesson || (game.level + 1 < LEVELS.length && isOpen(game.level + 1)));
  next.dataset.t = lesson ? 'lesson.next' : 'next';
  next.textContent = t(next.dataset.t);
  next.hidden = !canAdvance;
  next.classList.toggle('primary', canAdvance);
  again.classList.toggle('primary', !canAdvance);
  show('result');
  game.resultAt = performance.now();
  (canAdvance ? next : again).focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------------------------
// Sound follows the flight

function sound(dt) {
  const world = game.world;
  if (!world || !audio.started) return;
  const flying = game.mode === 'fly', s = game.mode === 'menu' ? game.demo?.s : game.s;
  if (!s) return;
  if (game.sea) {
    audio.update({ sea: true, swimming: flying && s.phase === 'swim', speed: flying ? s.v : 0, flow: Math.hypot(s.cx, s.cz), sprint: flying && s.sprinting, held: flying ? clamp((1 - s.hold) * 1.6, 0, 1) : 0 }, dt);
    return;
  }
  const eye = game.over || s, zH = world.derived.zH + 20;
  const rz = Math.max(eye.z, zH), cx = world.river.cx(rz);
  const reach = Math.hypot(eye.x - cx, eye.z - rz, Math.max(0, eye.y - world.heightAt(cx, rz)));
  audio.update({
    speed: flying ? s.v : 0, bank: flying ? s.phi : 0, brake: flying ? s.brake : 0, gust: flying ? s.gust : 0,
    upset: flying && !!s.upset, creek: (1 - smoothstep(12, 150, reach)) * (game.mode === 'menu' ? 0.5 : 1), flying,
    climb: flying && world.thermals?.length ? s.vy : 0
  }, dt);
}

// ---------------------------------------------------------------------------------------------
// The loop

function frame(now) {
  requestAnimationFrame(frame);
  const ms = now - last, dt = Math.min(Math.max(ms, 0) / 1000, 0.1);
  last = now;
  if (!renderer || renderer.lost || !game.world || game.mode === 'loading' || game.mode === 'boot') return;
  if (game.paused) {
    if (dirty) { dirty = false; draw(); }
    return;
  }
  tune(ms);
  game.clock += dt;
  hudClock += dt;
  if (game.mode === 'menu') stepDemo(dt);
  else if (game.mode === 'ready') { if (game.auto > 0 && (game.auto -= dt) <= 0) takeOff(); }
  else if (game.mode === 'fly') stepGame(dt);
  else stepOver(dt);
  draw();
  dirty = false;
  if (game.mode === 'fly' || game.mode === 'ready') { paintHud(false); placeMarker(); }
  sound(dt);
}

// ---------------------------------------------------------------------------------------------
// Controls

const GAME_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space']);
const inPanel = () => game.paused || game.mode === 'result';

// Space and Enter in a panel: acted on here so that a brake key still held from the flight cannot press a button.
function pressPanel(event, panelId, fallbackId, since) {
  if (event.code !== 'Space' && event.code !== 'Enter') return false;
  event.preventDefault();
  if (!event.repeat && performance.now() - since > 350) {
    const active = document.activeElement;
    (active && active.tagName === 'BUTTON' && $(panelId).contains(active) ? active : $(fallbackId)).click();
  }
  return true;
}

window.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const code = event.code, mode = game.mode;
  if (mode === 'menu' || mode === 'loading' || mode === 'boot') return;
  if (game.paused) {
    if (pressPanel(event, 'pause', 'resumeButton', game.pausedAt)) return;
    if (!event.repeat && (code === 'KeyP' || code === 'Escape')) { event.preventDefault(); setPaused(false); }
    return;
  }
  if (mode === 'result') {
    if (pressPanel(event, 'result', 'againButton', game.resultAt)) return;
    if (!event.repeat && code === 'KeyR') restart();
    else if (!event.repeat && code === 'Escape') toMenu();
    return;
  }
  if (GAME_KEYS.has(code)) { event.preventDefault(); keys.add(code); }
  if ((code === 'Enter' || code === 'KeyF') && mode === 'fly') { event.preventDefault(); keys.add(code); }
  if (event.repeat) return;
  if (code === 'KeyP' || code === 'Escape') { event.preventDefault(); setPaused(true); }
  else if (code === 'KeyR') restart();
  else if (mode === 'ready' && (code === 'Space' || code === 'Enter')) { event.preventDefault(); takeOff(); }
});

window.addEventListener('keyup', event => {
  keys.delete(event.code);
  if ((event.code === 'Space' || event.code === 'Enter') && (inPanel() || ['ready', 'fly', 'over'].includes(game.mode))) event.preventDefault();
});

window.addEventListener('blur', () => {
  keys.clear();
  if (game.mode === 'fly') setPaused(true);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (game.mode === 'fly') setPaused(true);
    audio.hold(true);
  } else {
    audio.hold(game.paused);
    last = performance.now();
  }
});

function noteTouch(event) {
  if (event.pointerType !== 'touch' || touchMode) return;
  touchMode = true;
  touchBox.hidden = !(game.mode === 'ready' || game.mode === 'fly');
  fit();
}

view.addEventListener('pointerdown', event => {
  noteTouch(event);
  if (game.paused || (game.mode !== 'ready' && game.mode !== 'fly')) return;
  event.preventDefault();
  if (game.mode === 'ready') takeOff();
  if (drag.id === null) {
    drag.id = event.pointerId; drag.x0 = event.clientX; drag.y0 = event.clientY; drag.dx = drag.dy = 0;
    try { view.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
  }
});
view.addEventListener('pointermove', event => { if (event.pointerId === drag.id) { drag.dx = event.clientX - drag.x0; drag.dy = event.clientY - drag.y0; } });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  view.addEventListener(type, event => { if (event.pointerId === drag.id) { drag.id = null; drag.dx = drag.dy = 0; } });
}
view.addEventListener('contextmenu', event => event.preventDefault());

function holdButton(id, key) {
  const button = $(id);
  const set = on => { pad[key] = on; button.classList.toggle('down', on); };
  button.addEventListener('pointerdown', event => {
    event.preventDefault();
    noteTouch(event);
    try { button.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
    if (game.paused) return;
    set(true);
    if (game.mode === 'ready') takeOff();
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, () => set(false));
  button.addEventListener('contextmenu', event => event.preventDefault());
}
holdButton('touchLeft', 'left');
holdButton('touchRight', 'right');
holdButton('touchBrake', 'brake');
holdButton('touchDrop', 'drop');
holdButton('touchUp', 'up');
holdButton('touchDown', 'down');

// Sound may only start from a tap, a click or a key.
for (const type of ['pointerup', 'touchend', 'click', 'keydown']) {
  window.addEventListener(type, () => { if (save.sound) audio.unlock(); }, { capture: true, passive: true });
}

function toggleGhost() {
  save.ghost = !save.ghost;
  writeSave();
  paintSound();
}

function toggleSound() {
  save.sound = !save.sound;
  writeSave();
  audio.setEnabled(save.sound);
  if (save.sound) audio.unlock();
  paintSound();
}

$('levelList').addEventListener('click', event => {
  const card = event.target.closest('button[data-level]');
  if (card && !card.disabled) startLevel(Number(card.dataset.level));
});
$('soundButton').addEventListener('click', toggleSound);
$('pauseSoundButton').addEventListener('click', toggleSound);
$('ghostButton').addEventListener('click', toggleGhost);
$('pauseGhostButton').addEventListener('click', toggleGhost);
$('pauseButton').addEventListener('click', () => { setPaused(true); });
$('resumeButton').addEventListener('click', () => setPaused(false));
$('restartButton').addEventListener('click', restart);
$('pauseMenuButton').addEventListener('click', toMenu);
$('againButton').addEventListener('click', restart);
$('nextButton').addEventListener('click', () => startLevel(game.level === LESSON ? 0 : game.level + 1));     // the swims follow on in the same way
$('lessonButton').addEventListener('click', () => startLevel(LESSON));
$('resultMenuButton').addEventListener('click', toMenu);
$('reloadButton').addEventListener('click', () => location.reload());
$('language').addEventListener('change', event => {
  language = pickLanguage([event.target.value]);
  applyLanguage();
});
window.addEventListener('resize', fit);
view.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  setPaused(false);
  audio.hold(true);
  fatal('lost', true);
});

// ---------------------------------------------------------------------------------------------
// Start

for (const [code, label] of LANGUAGES) {
  const option = el('option', '', label);
  option.value = code;
  $('language').append(option);
}
{
  const at = value => `${(clamp((value - BAR_FROM) / (BAR_TO - BAR_FROM), 0, 1) * 100).toFixed(1)}%`;
  const slow = at(GLIDER.stall * LIMITS.stallWarn), land = at(LIMITS.touchSpeed), quick = at(LIMITS.speedWarn), most = at(LIMITS.speedMax);
  $('speedTick').parentElement.style.background = `linear-gradient(90deg, var(--danger) 0 ${slow}, var(--good) ${slow} ${land}, rgba(245, 240, 230, 0.4) ${land} ${quick}, var(--gold) ${quick} ${most}, var(--danger) ${most})`;
}
applyLanguage();
fit();

if (DEBUG) {
  window.__glide = {
    game, save, ghosts, debug, pace, input, audio, renderer,
    start: startLevel, launch: takeOff, restart, menu: toMenu, pause: setPaused, LESSON, SEA_AT,
    autopilot(on = true) {
      debug.autopilot = on;
      if (game.s && game.world) {
        game.pilot = !on ? null : game.sea ? createSwimPilot(game.world) : createPilot(game.world, { daring: debug.daring });
        if (on) game.assisted = true;
      }
    }
  };
}

if (!renderer) {
  fatal('noWebGL', false);
} else {
  show('menu');
  requestAnimationFrame(frame);
  const first = Math.min(save.unlocked, LEVELS.length) - 1;
  worldFor(first).then(world => {
    if (!save.lesson) worldFor(LESSON).catch(() => {});      // ready for whoever starts with the lesson
    if (game.world || game.mode !== 'menu') return;
    useWorld(first, world);
    startDemo();
  }, error => console.error(error));
}
