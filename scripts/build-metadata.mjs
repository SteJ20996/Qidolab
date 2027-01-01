// Keeps titles, descriptions and addresses of the five English source pages in step
// with language-url.mjs, and lists every public address in the sitemap.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {pages, languageCodes, localizedPath, SITE} from '../language-url.mjs';
import {visibleActivities} from '../catalog.mjs';

export const esc = value => String(value).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
export const guideRoutes = visibleActivities.map(id => '/' + id + '/');
export const publicRoutes = [...Object.keys(pages), ...guideRoutes];
export const alternates = route => [...languageCodes, 'x-default'].map(language =>
  `<link rel="alternate" hreflang="${language}" href="${SITE}${localizedPath(route, language === 'x-default' ? 'en' : language)}">`).join('');

// Small replacements leave the hand-written markup of each page untouched.
export function withMetadata(html, route, language = 'en') {
  const [name, description] = pages[route][language], title = 'Qidolab · ' + name, address = SITE + localizedPath(route, language);
  const set = (source, pattern, value) => source.replace(pattern, (match, before, after) => before + esc(value) + after);
  html = set(html, /(<title\b[^>]*>)[^<]*(<\/title>)/, title);
  html = set(html, /(<meta name="description"[^>]*? content=")[^"]*(")/, description);
  html = set(html, /(<link rel="canonical" href=")[^"]*(")/, address);
  html = set(html, /(<meta property="og:title"[^>]*? content=")[^"]*(")/, title);
  html = set(html, /(<meta property="og:description"[^>]*? content=")[^"]*(")/, description);
  html = set(html, /(<meta property="og:url"[^>]*? content=")[^"]*(")/, address);
  return html.replace(/(?:<link rel="alternate" hreflang="[^"]*" href="[^"]*">\s*?)+/, alternates(route));
}
export const sitemap = () => '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  publicRoutes.flatMap(route => languageCodes.map(language => `  <url><loc>${SITE}${localizedPath(route, language)}</loc></url>`)).join('\n') + '\n</urlset>\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const route of Object.keys(pages)) {
    const file = new URL('..' + route + 'index.html', import.meta.url);
    fs.writeFileSync(file, withMetadata(fs.readFileSync(file, 'utf8'), route));
  }
  fs.writeFileSync(new URL('../sitemap.xml', import.meta.url), sitemap());
}
