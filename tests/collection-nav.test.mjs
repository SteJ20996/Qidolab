import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {initCollectionNav, collectionCopy} from '../collection-nav.mjs';

for (const [path, current] of [['index.html', 'original'], ['2/index.html', 'more'], ['2/experiments/index.html', 'more'], ['next/index.html', 'more'], ['classics/index.html', 'classics']]) {
  test(`${path}: collection links work before scripts and retain icons in every language`, async () => {
    const docUrl = 'https://qidolab.test/' + path.replace(/(^|\/)index\.html$/, '$1');
    const dom = new JSDOM(readFileSync(new URL('../' + path, import.meta.url), 'utf8'), {url: docUrl});
    const doc = dom.window.document;
    const nav = doc.querySelector('.collection-switch');
    assert.equal(nav.querySelectorAll('a').length, 3);
    assert.equal(nav.querySelectorAll('[aria-current]').length, 1);
    assert.equal(nav.querySelector('[aria-current]').dataset.collection, current);
    assert.equal(nav.querySelector('[data-collection=original]').href, 'https://qidolab.test/');
    assert.equal(nav.querySelector('[data-collection=more]').href, 'https://qidolab.test/2/');
    assert.equal(nav.querySelector('[data-collection=classics]').href, 'https://qidolab.test/classics/');
    assert.ok(doc.querySelector('header').compareDocumentPosition(nav) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    for (const link of nav.querySelectorAll('a')) assert.ok(link.textContent.trim());
    const artwork = [...nav.querySelectorAll('svg')];
    const dispose = initCollectionNav(doc);
    for (const [i, lang] of ['en', 'zh-CN', 'zh-TW', 'es-MX'].entries()) {
      doc.documentElement.lang = lang;
      await Promise.resolve();
      assert.equal(nav.getAttribute('aria-label'), collectionCopy.label[i]);
      for (const el of nav.querySelectorAll('[data-collection-text]')) {
        assert.equal(el.textContent, collectionCopy[el.dataset.collectionText][i]);
      }
      assert.deepEqual([...nav.querySelectorAll('svg')], artwork);
      assert.equal(nav.querySelector('[aria-current] .collection-state').textContent, '✓');
      for (const link of nav.querySelectorAll('a:not([aria-current])')) assert.equal(link.querySelector('.collection-state').textContent, '↗');
    }
    dispose(); dom.window.close();
  });
}

// Every collection opens with the same brand line, name, tagline and lead.
const heroCopy = {'2/index.html': '../2/copy.mjs', '2/experiments/index.html': '../playtest/copy.mjs', 'next/index.html': '../next/copy.mjs'};
const sharedStyles = new Set();
for (const path of ['index.html', '2/index.html', '2/experiments/index.html', 'next/index.html', 'classics/index.html']) {
  test(`${path}: collection introduction uses the shared hero structure`, async () => {
    const dom = new JSDOM(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
    const doc = dom.window.document;
    const hero = doc.querySelector('.collection-hero');
    assert.equal(doc.querySelectorAll('.collection-hero').length, 1);
    assert.equal(doc.querySelector('main').firstElementChild, hero);
    assert.deepEqual([...hero.children].map(el => el.className.split(' ')[0]), ['hero-eyebrow', 'hero-title', 'hero-subtitle', 'hero-lead']);
    assert.equal(hero.querySelector('.hero-eyebrow').textContent, 'QIDOLAB ✳');
    for (const el of hero.children) assert.doesNotMatch(el.textContent, /^\s*$|[㐀-鿿]/, 'English copy before JavaScript');
    sharedStyles.add(doc.querySelector('link[href*="collection.css"]').getAttribute('href').split('?')[1]);
    assert.equal(sharedStyles.size, 1, 'pages load the same shared stylesheet version');
    if (heroCopy[path]) {
      const {COPY} = await import(heroCopy[path]);
      for (const el of hero.querySelectorAll('[data-text]')) {
        assert.equal(COPY[el.dataset.text]?.length, 4, el.dataset.text);
        assert.ok(COPY[el.dataset.text].every(text => text.trim()), el.dataset.text);
        assert.equal(el.textContent, COPY[el.dataset.text][0]);
      }
    }
    dom.window.close();
  });
}
