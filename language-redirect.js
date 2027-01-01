// Older shared links used ?lang=zh-TW. Each language now has its own page, so move
// those links there before anything renders. Saved progress belongs to the site, not the page.
(function () {
  var url = new URL(window.location.href), language = url.searchParams.get('lang');
  if (['zh-CN', 'zh-TW', 'es-MX'].indexOf(language) < 0) return;
  url.searchParams.delete('lang');
  url.pathname = '/' + language + url.pathname.replace(/index\.html$/, '');
  window.location.replace(url.href);
})();
