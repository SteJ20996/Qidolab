import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {createApp as createNext} from '../next/app.mjs';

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
