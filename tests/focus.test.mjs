import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {keepFocus} from '../focus-keeper.mjs';
import {createApp as createNext} from '../next/app.mjs';

const tick = () => new Promise(resolve => setTimeout(resolve));
function board(markup) {
  const dom = new JSDOM(`<main>${markup}</main>`), d = dom.window.document;
  return {d, dispose: keepFocus(d), close: () => dom.window.close()};
}

test('focus returns to a re-rendered control, or moves on when it is used up', async () => {
  const {d, dispose, close} = board('<div id="pool"></div><button id="after">after</button>');
  const pool = d.querySelector('#pool'), draw = disabled => { pool.innerHTML = [1, 2, 3].map(n => `<button data-card="${n}" ${disabled.includes(n) ? 'disabled' : ''}>${n}</button>`).join(''); };
  draw([]);
  d.querySelector('[data-card="2"]').focus();
  draw([]); await tick();
  assert.equal(d.activeElement.dataset.card, '2', 'same control after a re-render');
  draw([2]); await tick();
  assert.equal(d.activeElement.dataset.card, '3', 'used up: the next control in Tab order');
  d.querySelector('[data-card="3"]').disabled = true; await tick();
  assert.equal(d.activeElement.id, 'after', 'disabled in place: the next control in Tab order');
  dispose(); close();
});

test('controls without an id or data attributes fall back to their position, not a lookalike', async () => {
  const {d, dispose, close} = board('<p><button>elsewhere</button></p><div id="row"><button>one</button><button>two</button></div>');
  const row = d.querySelector('#row');
  row.lastElementChild.focus();
  row.innerHTML = '<button>one</button><button>two</button>'; await tick();
  assert.equal(d.activeElement.textContent, 'two');
  dispose(); close();
});

test('focus is left alone after a pointer press or a deliberate blur', async () => {
  const {d, dispose, close} = board('<button data-x="1">1</button><button data-x="2">2</button>');
  const first = () => d.querySelector('[data-x="1"]');
  first().focus(); first().blur();
  d.body.append(d.createElement('span')); await tick();
  assert.equal(d.activeElement, d.body, 'a working control that lost focus on purpose');
  d.dispatchEvent(new d.defaultView.Event('pointerdown', {bubbles: true}));
  first().focus(); first().remove(); await tick();
  assert.equal(d.activeElement, d.body, 'no hidden focus for mouse or touch users');
  d.dispatchEvent(new d.defaultView.KeyboardEvent('keydown', {key: 'Tab', bubbles: true}));
  const last = d.querySelector('[data-x="2"]');
  last.focus(); last.disabled = true; await tick();
  // Browsers differ on whether a disabled control keeps focus; either way it does not jump.
  assert.ok([d.body, last].includes(d.activeElement), 'nothing usable is left to move to');
  dispose(); close();
});

test('Mixed Signals: Backspace in an empty cell clears and focuses the previous cell', () => {
  const dom = new JSDOM(readFileSync(new URL('../next/index.html', import.meta.url), 'utf8'), {url: 'https://qidolab.test/next/#mixed/1'});
  const w = dom.window, d = w.document, app = createNext(d);
  const type = (i, value) => { const el = d.querySelector(`#code-${i}`); el.value = value; el.dispatchEvent(new w.Event('input', {bubbles: true})); };
  type(0, '1'); type(1, '2');
  for (const [from, to] of [[2, 1], [1, 0]]) {
    d.querySelector(`#code-${from}`).focus();
    d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Backspace', bubbles: true, cancelable: true}));
    assert.equal(d.activeElement.id, `code-${to}`);
    assert.equal(d.activeElement.value, '');
  }
  assert.equal(app.getState().progress.mixed[0].draft.trim(), '');
  app.destroy(); w.close();
});
