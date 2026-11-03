import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

// The classics app runs once on import, so this file drives a single page.
const dom = new JSDOM(readFileSync(new URL('../classics/index.html', import.meta.url), 'utf8'), {url: 'https://qidolab.test/classics/?lang=en#hanoi'});
const w = dom.window, d = w.document;
for (const key of ['document', 'location', 'localStorage', 'history', 'MutationObserver']) globalThis[key] = w[key];
globalThis.addEventListener = w.addEventListener.bind(w);
await import('../focus-keeper.mjs');
await import('../classics/app.mjs');
const tick = () => new Promise(resolve => setTimeout(resolve));
const list = key => JSON.parse(w.localStorage.getItem(key));
d.querySelector('[data-action=skip]').click();

test('keyboard focus stays on the classic control that was just used', async () => {
  const press = async selector => { const el = d.querySelector(selector); el.focus(); el.click(); await tick(); };
  await press('[data-action=peg][data-value="0"]');
  assert.equal(d.activeElement.dataset.action, 'peg');
  assert.equal(d.activeElement.dataset.value, '0');
  assert.equal(d.activeElement.getAttribute('aria-pressed'), 'true');
  await press('[data-action=peg][data-value="2"]');
  assert.equal(d.activeElement.dataset.value, '2', 'the move keeps focus on the destination peg');
  await press('[data-action=hint]');
  assert.equal(d.activeElement.dataset.action, 'hint');
});

test('a stale tab keeps puzzles another tab completed, and shows new ones live', async () => {
  w.localStorage.setItem('qidolab-classics-completed', '["queens"]');
  d.querySelector('[data-game=fox]').click();
  for (const den of [4, 3, 2, 4, 3, 2]) d.querySelector(`[data-action=fox-pick][data-value="${den}"]`).click();
  d.querySelector('[data-action=fox-check]').click();
  assert.deepEqual(list('qidolab-classics-completed'), ['fox', 'queens']);
  w.localStorage.setItem('qidolab-classics-completed', '["fox","river","queens"]');
  w.dispatchEvent(new w.StorageEvent('storage', {key: 'qidolab-classics-completed'}));
  assert.equal(d.querySelector('[data-game=river] .completed').textContent, '✓');
  // Dismissed walkthroughs merge the same way: hanoi from this tab, queens from the other.
  w.localStorage.setItem('qidolab-classics-guides', '["queens"]');
  d.querySelector('[data-game=river]').click();
  d.querySelector('[data-action=skip]').click();
  assert.deepEqual(list('qidolab-classics-guides'), ['river', 'hanoi', 'queens']);
});
