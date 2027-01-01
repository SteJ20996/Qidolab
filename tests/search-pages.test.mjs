// What a search engine receives: the published HTML, before any script runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';
import {buildPages, generatedFiles} from '../scripts/build-pages.mjs';
import {publicRoutes, guideRoutes, sitemap, withMetadata} from '../scripts/build-metadata.mjs';
import {languageCodes, localizedPath, requestedLanguage, splitPath, pages, SITE} from '../language-url.mjs';
import {visibleActivities} from '../catalog.mjs';

const root = new URL('../', import.meta.url), read = file => fs.readFileSync(new URL(file, root), 'utf8');
const addresses = publicRoutes.flatMap(route => languageCodes.map(language => ({route, language, path: localizedPath(route, language)})));
const documentFor = path => new JSDOM(read(path.slice(1) + 'index.html'), {url: SITE + path}).window.document;

test('published pages and sitemap match their sources; run npm run build after an edit', async () => {
  const files = await buildPages();
  assert.deepEqual([...files.keys()].sort(), [...generatedFiles].sort());
  for (const [file, content] of files) assert.ok(read(file) === content, file + ' is out of date');
  for (const route of Object.keys(pages)) assert.ok(read(route.slice(1) + 'index.html') === withMetadata(read(route.slice(1) + 'index.html'), route), route);
  assert.equal(read('sitemap.xml'), sitemap());
});

test('each puzzle and language has its own address, title, description and canonical', () => {
  const titles = new Set(), descriptions = new Set();
  assert.equal(addresses.length, 23 * 4);
  for (const {route, language, path} of addresses) {
    const doc = documentFor(path), description = doc.querySelector('meta[name=description]').content;
    assert.equal(doc.documentElement.lang, language, path);
    assert.ok(!titles.has(doc.title), 'repeated title ' + doc.title); titles.add(doc.title);
    assert.ok(!descriptions.has(description), 'repeated description ' + path); descriptions.add(description);
    assert.equal(doc.querySelectorAll('link[rel=canonical]').length, 1);
    assert.equal(doc.querySelector('link[rel=canonical]').href, SITE + path);
    assert.equal(doc.querySelector('meta[name=robots][content*=noindex]'), null);
    assert.deepEqual([...doc.querySelectorAll('link[hreflang]')].map(link => [link.hreflang, link.href]), [...languageCodes.map(code => [code, SITE + localizedPath(route, code)]), ['x-default', SITE + route]], path);
    if (language === 'en') continue;
    // Chinese pages contain no leftover English sentence; the Spanish page no leftover copy of one.
    const english = new Set([...documentFor(route).querySelectorAll('main p,main li,main button,main h1,main h2')].map(el => el.textContent.trim()).filter(text => text.split(' ').length > 3));
    for (const el of doc.querySelectorAll('main p,main li,main button,main h1,main h2')) if (!el.closest('.sources')) assert.ok(!english.has(el.textContent.trim()), path + ': ' + el.textContent.trim());
  }
  assert.deepEqual([...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]), addresses.map(({path}) => SITE + path));
});

test('every guide can be read and followed without JavaScript, and links only to real pages', () => {
  for (const {route, language, path} of addresses) {
    const doc = documentFor(path);
    for (const element of doc.querySelectorAll('a[href],link[href],script[src],img[src]')) {
      const address = new URL(element.src || element.href);
      if (address.origin !== SITE || element.rel === 'canonical' || element.rel === 'alternate') continue;
      const file = address.pathname.slice(1) + (address.pathname.endsWith('/') ? 'index.html' : '');
      assert.ok(fs.existsSync(new URL(file, root)), `${path} links to ${address.pathname}`);
    }
    if (!guideRoutes.includes(route)) continue;
    const id = route.slice(1, -1);
    assert.equal(doc.querySelectorAll('script').length, 0);
    assert.equal(doc.querySelectorAll('h1').length, 1);
    assert.equal(doc.querySelector('.play-button').getAttribute('href'), localizedPath('/', language) + '#' + id);
    assert.ok(doc.querySelector('details.solution ol').children.length > 0);
    assert.equal(doc.querySelectorAll('.more a').length, visibleActivities.length - 1);
    for (const link of doc.querySelectorAll('.more a')) assert.equal(splitPath(link.pathname).language, language);
  }
  for (const language of languageCodes) {
    const links = [...documentFor(localizedPath('/', language)).querySelectorAll('.puzzle-guides a')];
    assert.deepEqual(links.map(link => link.pathname), visibleActivities.map(id => localizedPath('/' + id + '/', language)));
  }
});

test('older ?lang= links move to the language page and keep the puzzle and other parameters', () => {
  const source = read('language-redirect.js');
  const visit = address => {
    let target = null;
    vm.runInNewContext(source, {URL, window: {location: {href: address, replace: next => {target = next;}}}});
    return target;
  };
  assert.equal(visit(SITE + '/?lang=zh-TW#bridge'), SITE + '/zh-TW/#bridge');
  assert.equal(visit(SITE + '/2/?lang=es-MX&from=ad#code/3'), SITE + '/es-MX/2/?from=ad#code/3');
  assert.equal(visit(SITE + '/classics/index.html?lang=zh-CN'), SITE + '/zh-CN/classics/');
  for (const address of ['/', '/?lang=en', '/?lang=fr', '/#bridge']) assert.equal(visit(SITE + address), null, address);
  for (const route of Object.keys(pages)) {
    assert.ok(read(route.slice(1) + 'index.html').indexOf('/language-redirect.js') < read(route.slice(1) + 'index.html').indexOf('<link'), route);
    assert.ok(!read('zh-TW' + route + 'index.html').includes('language-redirect.js'), 'no redirect loop');
  }
  assert.equal(requestedLanguage(SITE + '/zh-TW/2/'), 'zh-TW');
  assert.equal(requestedLanguage(SITE + '/zh-TW/?lang=en'), 'en');
  assert.equal(requestedLanguage(SITE + '/2/'), null);
});
