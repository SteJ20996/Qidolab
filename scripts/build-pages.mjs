// Writes the pages search engines read without running any script:
//  - each collection page in Simplified Chinese, Traditional Chinese and Spanish, and
//  - a guide for each of the eighteen puzzles in all four languages.
// The English collection pages are the sources. Edit those, the copy modules or
// scripts/guides/, then run `npm run build`. Never edit the generated folders by hand.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {pages, languageCodes, localizedPath, localizeLinks, syncMetadata, SITE} from '../language-url.mjs';
import {visibleActivities} from '../catalog.mjs';
import {esc, alternates} from './build-metadata.mjs';
import * as en from './guides/en.mjs';
import * as zhCN from './guides/zh-CN.mjs';
import * as zhTW from './guides/zh-TW.mjs';
import * as esMX from './guides/es-MX.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const guides = {en, 'zh-CN': zhCN, 'zh-TW': zhTW, 'es-MX': esMX};
const languageNames = {en: 'English', 'zh-CN': '简体中文', 'zh-TW': '繁體中文', 'es-MX': 'Español'};
const translated = languageCodes.filter(language => language !== 'en');
export const fileFor = (route, language) => localizedPath(route, language).slice(1) + 'index.html';
export const generatedFiles = [
  ...translated.flatMap(language => Object.keys(pages).map(route => fileFor(route, language))),
  ...languageCodes.flatMap(language => visibleActivities.map(id => fileFor('/' + id + '/', language)))
];

// Copy that is only ever shown before the scripts start, or without them.
const waiting = {
  'Loading your puzzle… If this message remains, reload the page.': ['正在载入谜题……如果一直停在这里，请重新加载页面。', '正在載入謎題……如果一直停在這裡，請重新整理頁面。', 'Cargando el acertijo… Si este mensaje no desaparece, recarga la página.'],
  'Loading your puzzle… If this message stays, reload the page.': ['正在载入谜题……如果一直停在这里，请重新加载页面。', '正在載入謎題……如果一直停在這裡，請重新整理頁面。', 'Cargando el acertijo… Si este mensaje no desaparece, recarga la página.'],
  'Enable JavaScript to load the puzzles and choose a language.': ['请启用 JavaScript 来载入谜题和选择语言。', '請啟用 JavaScript 來載入謎題和選擇語言。', 'Activa JavaScript para cargar los acertijos y elegir un idioma.'],
  'Enable JavaScript to try these games.': ['请启用 JavaScript 来玩这些游戏。', '請啟用 JavaScript 來玩這些遊戲。', 'Activa JavaScript para probar estos juegos.'],
  'Enable JavaScript to play these puzzles.': ['请启用 JavaScript 来玩这些谜题。', '請啟用 JavaScript 來玩這些謎題。', 'Activa JavaScript para jugar estos acertijos.']
};

// The home page registers its copy from many modules, so start it once in a virtual
// page and take the opening state of its live labels from there.
const liveText = ['#status', '#hint-next', '#step-count', '#lights-hint', '#coins-count', '#coins-left', '#coins-right', '#coins-hint', '#number-status', '#number-hint', '#number-count', '.bridge-title', '.bridge-description', '.bridge-language', '.bridge-action-label'];
async function startHome(source) {
  const {window} = new JSDOM(source, {url: SITE + '/', pretendToBeVisual: true});
  for (const key of ['window', 'document', 'localStorage', 'location', 'Event', 'CustomEvent', 'MutationObserver', 'HTMLElement']) globalThis[key] = window[key];
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  window.matchMedia = () => ({matches: false, addEventListener() {}, removeEventListener() {}});
  for (const script of window.document.querySelectorAll('script[type="module"][src]')) {
    if (script.getAttribute('src') === 'orbit-layout.mjs') continue; // needs real geometry
    await import(new URL('../' + script.getAttribute('src').split('?')[0], import.meta.url));
  }
  return window;
}
function absoluteAddresses(doc, route) {
  const absolute = address => {const url = new URL(address, SITE + route); return url.pathname + url.search + url.hash;};
  for (const element of doc.querySelectorAll('[src],[href]')) for (const name of ['src', 'href']) {
    const value = element.getAttribute(name);
    if (value && !/^(#|\/|[a-z]+:)/i.test(value)) element.setAttribute(name, absolute(value));
  }
  const map = doc.querySelector('script[type="importmap"]');
  if (map) map.textContent = JSON.stringify({imports: Object.fromEntries(Object.entries(JSON.parse(map.textContent).imports).map(pair => pair.map(absolute)))});
}
async function languagePages(files) {
  const sources = Object.fromEntries(Object.keys(pages).map(route => [route, fs.readFileSync(path.join(root, route, 'index.html'), 'utf8')]));
  const live = await startHome(sources['/']);
  const {setLocale, translateDOM} = await import('../i18n.mjs');
  const {initCollectionNav} = await import('../collection-nav.mjs');
  const {translate} = await import('../2/copy.mjs');
  const {t: experiments} = await import('../playtest/copy.mjs');
  const {t: next} = await import('../next/copy.mjs');
  const {COPY: classics} = await import('../classics/copy.mjs');
  const copy = {'/2/': translate, '/2/experiments/': experiments, '/next/': next, '/classics/': (key, language) => classics[language][key]};
  for (const language of translated) {
    await setLocale(language);
    await new Promise(resolve => setTimeout(resolve)); // footer labels follow the lang attribute
    for (const [route, source] of Object.entries(sources)) {
      const {window} = new JSDOM(source, {url: SITE + route}), doc = window.document, t = key => {
        const value = copy[route](key, language); if (!value) throw Error(`Missing ${language} copy for ${key} on ${route}`); return value;
      };
      doc.querySelector('script[src="/language-redirect.js"]').remove();
      absoluteAddresses(doc, route);
      if (route === '/') {
        translateDOM(doc);
        for (const selector of liveText) doc.querySelector(selector).textContent = live.document.querySelector(selector).textContent;
        for (const id of ['jug0', 'jug1']) doc.getElementById(id).setAttribute('aria-label', live.document.getElementById(id).getAttribute('aria-label'));
        doc.getElementById('brand-bridge').lang = live.document.getElementById('brand-bridge').lang;
      } else {
        for (const element of doc.querySelectorAll('[data-text],[data-copy]')) element.textContent = t(element.dataset.text ?? element.dataset.copy);
        for (const element of doc.querySelectorAll('.game-tabs,.game-switch')) element.setAttribute('aria-label', t('games'));
        doc.getElementById('modes')?.setAttribute('aria-label', t('mode'));
        doc.querySelector('#rounds[aria-label]')?.setAttribute('aria-label', translate('rounds', language));
        for (const element of doc.querySelectorAll('[role="status"],noscript p,noscript')) {
          const row = waiting[element.textContent.trim()]; if (row && !element.children.length) element.textContent = row[translated.indexOf(language)];
        }
      }
      doc.documentElement.lang = language;
      initCollectionNav(doc)();
      doc.querySelector('[data-contact-label]').textContent = live.document.querySelector('[data-contact-label]').textContent;
      localizeLinks(doc, language);
      syncMetadata(doc, route, language);
      for (const option of doc.querySelectorAll('#language option,#language-select option')) option.toggleAttribute('selected', option.value === language);
      const note = `<!-- Generated by scripts/build-pages.mjs from ${route.slice(1)}index.html. Edit that page, then run npm run build. -->`;
      files.set(fileFor(route, language), '<!doctype html>\n' + note + '\n' + doc.documentElement.outerHTML.trim() + '\n');
      window.close();
    }
  }
  live.close();
}

export function guidePage(id, language) {
  const {LABELS: label, GUIDES} = guides[language], guide = GUIDES[id], route = '/' + id + '/';
  const title = guide.title + ' · Qidolab', address = SITE + localizedPath(route, language), home = localizedPath('/', language);
  // Keep sums such as "1 − 4 + 1" on one line; a long equation may still break before "=".
  const text = value => esc(value).replace(/ ([+−×]) /g, '\u00a0$1\u00a0').replace(/ = /g, ' =\u00a0');
  const paragraphs = list => list.map(item => `<p>${text(item)}</p>`).join('\n');
  const items = list => list.map(item => `<li>${text(item)}</li>`).join('\n');
  const number = visibleActivities.indexOf(id) + 1;
  return `<!doctype html>
<!-- Generated by scripts/build-pages.mjs from scripts/guides/${language}.mjs. Edit that file, then run npm run build. -->
<html lang="${language}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(guide.description)}"><meta name="theme-color" content="#fffdf3">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml"><link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32.png"><link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png">
<link rel="canonical" href="${address}">${alternates(route)}
<meta property="og:type" content="article"><meta property="og:site_name" content="Qidolab"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(guide.description)}"><meta property="og:url" content="${address}">
<link rel="stylesheet" href="/guide.css?v=1"></head>
<body>
<header class="topbar"><a class="wordmark" href="${home}" aria-label="Qidolab"><img src="/assets/qidolab-lockup.svg" width="185" height="67" alt="Qidolab"></a>
<nav class="languages" aria-label="${esc(label.languages)}">${languageCodes.map(code => `<a href="${localizedPath(route, code)}" hreflang="${code}" lang="${code}"${code === language ? ' aria-current="page"' : ''}>${languageNames[code]}</a>`).join('')}</nav></header>
<nav class="breadcrumb" aria-label="${esc(label.breadcrumb)}"><ol><li><a href="${home}">${esc(label.home)}</a></li><li aria-current="page">${esc(label.names[id])}</li></ol></nav>
<main>
<header class="guide-head"><p class="eyebrow">${String(number).padStart(2, '0')} / ${visibleActivities.length}</p><h1>${text(guide.name)}</h1></header>
<section aria-labelledby="puzzle"><h2 id="puzzle">${esc(label.puzzle)}</h2>
${paragraphs(guide.puzzle)}
<p class="play"><a class="play-button" href="${home}#${id}">${esc(label.play)} <span aria-hidden="true">→</span></a><span>${esc(label.playNote)}</span></p></section>
<section aria-labelledby="rules"><h2 id="rules">${esc(label.rules)}</h2><ul>
${items(guide.rules)}
</ul></section>
<section aria-labelledby="hints"><h2 id="hints">${esc(label.hints)}</h2>
${guide.hints.map((hint, index) => `<details><summary>${esc(label.hint.replace('{n}', index + 1))}</summary><p>${text(hint)}</p></details>`).join('\n')}</section>
<section aria-labelledby="solution"><h2 id="solution">${esc(label.solution)}</h2>
<details class="solution"><summary>${esc(label.reveal)}</summary><ol>
${items(guide.solution)}
</ol><h3>${esc(label.why)}</h3>
${paragraphs(guide.why)}</details></section>
<nav class="more" aria-labelledby="more"><h2 id="more">${esc(label.more)}</h2><ul>
${visibleActivities.filter(other => other !== id).map(other => `<li><a href="${localizedPath('/' + other + '/', language)}">${esc(label.names[other])}</a></li>`).join('\n')}
</ul></nav>
</main>
<footer><p>${esc(label.contact)} <a href="mailto:hello@quidence.com">hello@quidence.com</a></p><a data-privacy-link href="/privacy/?lang=${language}">${esc(label.privacy)}</a></footer>
</body></html>
`;
}

export async function buildPages() {
  const files = new Map();
  await languagePages(files);
  const {GUIDE_NAMES} = await import('../guide-links.mjs'), {locales} = await import('../i18n.mjs'), {privacyLabels} = await import('../language-url.mjs');
  for (const language of languageCodes) {
    guides[language].LABELS.names = Object.fromEntries(visibleActivities.map(id => [id, GUIDE_NAMES[id][locales.indexOf(language)]]));
    guides[language].LABELS.privacy = privacyLabels[language];
    for (const id of visibleActivities) files.set(fileFor('/' + id + '/', language), guidePage(id, language));
  }
  return files;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = await buildPages();
  for (const [file, content] of files) {
    fs.mkdirSync(path.join(root, path.dirname(file)), {recursive: true});
    fs.writeFileSync(path.join(root, file), content);
  }
  console.log(files.size + ' pages written');
  process.exit(0); // the virtual home page keeps timers running
}
