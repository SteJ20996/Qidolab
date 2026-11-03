import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {createProgressSync} from '../progress-sync.mjs';
import {createApp as createV2} from '../2/app.mjs';
import {createApp as createExperiments} from '../playtest/app.mjs';
import {createApp as createNext} from '../next/app.mjs';
import {translate} from '../2/copy.mjs';

const page = (file, url) => new JSDOM(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), {url});
// Another tab's save goes straight to storage. jsdom does not deliver storage events to
// the window that wrote, so this is a stale tab that has not heard about the save.
function otherTab(w, key, change) {
  const data = JSON.parse(w.localStorage.getItem(key) || '{}');
  change(data);
  w.localStorage.setItem(key, JSON.stringify(data));
}
const announce = (w, key) => w.dispatchEvent(new w.StorageEvent('storage', {key}));
const stored = (w, key) => JSON.parse(w.localStorage.getItem(key));

test('merging keeps rounds another tab saved and never clears completion flags', () => {
  const values = new Map(), storage = () => ({getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v)});
  // Like the real restorers, load() validates and puts fields in its own order.
  const load = data => ({rounds: [0, 1, 2].map(i => ({done: data?.rounds?.[i]?.done === true, moves: Array.isArray(data?.rounds?.[i]?.moves) ? data.rounds[i].moves : []}))});
  const sync = createProgressSync(storage, 'k', load, ['done']), mine = load({});
  sync.remember(mine, mine);
  values.set('k', JSON.stringify({rounds: [{moves: [9], done: true}, {}, {}]}));
  mine.rounds[2].moves.push(1);
  sync.write(mine);
  assert.deepEqual(stored({localStorage: storage()}, 'k').rounds, [{done: true, moves: [9]}, {done: false, moves: []}, {done: false, moves: [1]}]);

  // This tab's own save, reordered by load(), is not mistaken for another tab's change.
  mine.rounds[1] = {moves: [4], done: false};
  sync.write(mine);
  const held = mine.rounds[1];
  sync.write(mine);
  assert.equal(mine.rounds[1], held);

  // A stale tab rewrites round 2 without its flag, and both tabs changed round 1.
  mine.rounds[2].done = true; sync.write(mine);
  mine.rounds[1].moves = [4, 5];
  values.set('k', JSON.stringify({rounds: [{done: true, moves: [9]}, {done: true, moves: [7]}, {done: false, moves: []}]}));
  assert.deepEqual([...sync.merge(mine)].sort(), ['rounds/1', 'rounds/2']);
  assert.deepEqual(mine.rounds[1], {moves: [4, 5], done: true}, 'this tab keeps its moves and gains the flag');
  assert.deepEqual(mine.rounds[2], {done: true, moves: []}, 'the stored round is adopted without losing the flag');
});

test('/2/: a stale tab keeps a Make 24 round another tab solved', () => {
  const dom = page('2/index.html', 'https://qidolab.test/2/#24/1'), w = dom.window, key = 'qidolab-v2-progress-v1';
  const app = createV2(dom.window.document);
  otherTab(w, key, data => { data.twentyfour[0].solved = true; });
  dom.window.document.querySelector('#game-code').click();
  assert.equal(stored(w, key).twentyfour[0].solved, true);
  app.destroy(); w.close();
});

test('/2/: another tab\'s save shows up without reloading', () => {
  const dom = page('2/index.html', 'https://qidolab.test/2/#24/1'), w = dom.window, d = w.document, key = 'qidolab-v2-progress-v1';
  const app = createV2(d);
  assert.equal(d.querySelector('#progress').textContent, translate('progress', 'en', {n: 0}));
  otherTab(w, key, data => { data.twentyfour[0].solved = true; data.twentyfour[3].solved = true; });
  announce(w, key);
  assert.equal(d.querySelector('#progress').textContent, translate('progress', 'en', {n: 2}));
  app.destroy(); w.close();
});

test('/2/experiments/: a stale tab keeps a Patch round another tab solved', () => {
  const dom = page('2/experiments/index.html', 'https://qidolab.test/2/experiments/#borrow/1'), w = dom.window, key = 'qidolab-two-experiments-v1';
  const app = createExperiments(w.document);
  otherTab(w, key, data => { data.patch ??= []; data.patch[0] = {...data.patch[0], solved: true}; });
  w.document.querySelector('[data-action=borrow]').click();
  assert.equal(stored(w, key).patch[0].solved, true);
  assert.equal(stored(w, key).borrow[0].moves.length, 1, 'this tab\'s own move is saved too');
  otherTab(w, key, data => { data.patch[1] = {...data.patch[1], solved: true}; });
  announce(w, key);
  assert.equal(app.getState().progress.patch[1].solved, true);
  app.destroy(); w.close();
});

test('/next/: a stale tab keeps a Two-Way Tally round another tab solved', () => {
  const dom = page('next/index.html', 'https://qidolab.test/next/#echo/1'), w = dom.window, key = 'qidolab-four-new-v1';
  const app = createNext(w.document);
  otherTab(w, key, data => { data.tally ??= []; data.tally[0] = {...data.tally[0], solved: true}; });
  w.document.querySelector('[data-side="0"]').click();
  assert.equal(stored(w, key).tally[0].solved, true);
  otherTab(w, key, data => { data.both[2] = {...data.both[2], solved: true}; });
  announce(w, key);
  assert.equal(app.getState().progress.both[2].solved, true);
  app.destroy(); w.close();
});

test('a walkthrough dismissed in another tab stays dismissed', () => {
  const dom = page('next/index.html', 'https://qidolab.test/next/#echo/1'), w = dom.window, key = 'qidolab-how-to-v1';
  const app = createNext(w.document);
  otherTab(w, key, data => { data.tally = true; });
  w.document.querySelector('[data-tour="close"]').click();
  assert.equal(stored(w, key).tally, true);
  assert.equal(stored(w, key).echo, true);
  app.destroy(); w.close();
});
