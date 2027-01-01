export const languageCodes=['en','zh-CN','zh-TW','es-MX'];
export const SITE='https://qidolab.com';
const pages={
 '/': {en:['Think Again! 18 Brain Games and Logic Puzzles','Play 18 free brain games and logic puzzles in your browser: water jugs, the bridge crossing, balance coins and more. No timer, and hints when you want them.'],'zh-CN':['十八般脑洞 · 18 个逻辑谜题与益智小游戏','免费在线玩 18 个逻辑谜题和益智小游戏：倒水问题、过桥问题、称硬币、一笔画等。不计时，卡住了可以看提示。'],'zh-TW':['十八般腦洞 · 18 個邏輯謎題與益智小遊戲','免費線上玩 18 個邏輯謎題和益智小遊戲：倒水問題、過橋問題、秤硬幣、一筆畫等。不計時，卡住了可以看提示。'],'es-MX':['Dale una vuelta · 18 acertijos y juegos de lógica','Juega gratis en línea 18 acertijos y juegos de lógica: jarras de agua, el cruce del puente, monedas en la balanza y más. Sin reloj y con pistas cuando quieras.']},
 '/2/':{en:['Just One More · Make 24 and Codebreaker','Combine numbers to make 24 or find a secret code, with fresh rounds and optional hints.'],'zh-CN':['数字不打烊 · 24点与密码','组合数字得到24，或推理秘密密码。提供新题和可选提示。'],'zh-TW':['數字不打烊 · 24點與密碼','組合數字得到24，或推理秘密密碼。提供新題和可選提示。'],'es-MX':['¡Una más! · Forma 24 y descifra el código','Combina números para formar 24 o descubre un código secreto, con nuevas rondas y pistas opcionales.']},
 '/2/experiments/':{en:['Just One More · Repair and Borrow','Repair one operation or borrow and return a number. Explore two step-by-step puzzle games.'],'zh-CN':['数字不打烊 · 修复与借还','修复一步运算，或借用再归还一个数。逐步探索两种谜题。'],'zh-TW':['數字不打烊 · 修復與借還','修復一步運算，或借用再歸還一個數。逐步探索兩種謎題。'],'es-MX':['¡Una más! · Repara y devuelve','Repara una operación o toma prestado y devuelve un número. Explora dos juegos paso a paso.']},
 '/next/':{en:['Just One More · Four More Games','Explore echo steps, mixed clues, two-way tally and both-ways puzzles with guided introductions.'],'zh-CN':['数字不打烊 · 四种新玩法','探索回声、混合线索、双向计数与双向运算谜题，附分步玩法介绍。'],'zh-TW':['數字不打烊 · 四種新玩法','探索回聲、混合線索、雙向計數與雙向運算謎題，附逐步玩法介紹。'],'es-MX':['¡Una más! · Cuatro juegos más','Explora pasos con eco, pistas mezcladas, conteos y operaciones en ambas direcciones con guías paso a paso.']},
 '/classics/':{en:['Old Tricks, New Moves · Four Classic Puzzles','Play four classic puzzle ideas with original interactive explanations: fox search, river crossing, disk towers and queens.'],'zh-CN':['经典换个玩 · 四种经典谜题','探索狐狸搜查、过河、搬盘塔与皇后排布四种经典机制，附原创互动教学。'],'zh-TW':['經典換個玩 · 四種經典謎題','探索狐狸搜查、過河、搬盤塔與皇后排布四種經典機制，附原創互動教學。'],'es-MX':['Clásicos con giro · Cuatro acertijos','Juega cuatro ideas clásicas con guías interactivas originales: el zorro, el río, las torres y las reinas.']}
};
export const privacyLabels={en:'Privacy and local progress','zh-CN':'隐私与本地进度','zh-TW':'隱私與本機進度','es-MX':'Privacidad y progreso local'};

// Every language has its own static page, so its HTML already carries the right copy
// and canonical before any script runs: English at /2/, Traditional Chinese at /zh-TW/2/.
export function splitPath(pathname){
 const [,first,rest='']=/^\/([^/]*)(.*)$/.exec(pathname)??[],language=first!=='en'&&languageCodes.includes(first)?first:'en';
 return {language,route:(language==='en'?pathname:rest||'/').replace(/index\.html$/,'')};
}
export const localizedPath=(route,language)=>(language==='en'?'':'/'+language)+route;
// The language an address asks for: an older ?lang= link first, then its language folder.
export function requestedLanguage(href){
 const url=new URL(href),query=url.searchParams.get('lang');if(languageCodes.includes(query))return query;
 const {language}=splitPath(url.pathname);return language==='en'?null:language;
}
// Links between collections and puzzle guides stay in the reader's language.
export function localizeLinks(doc,language){
 for(const link of doc.querySelectorAll('a[href]')){
  if(/^(#|mailto:)/.test(link.getAttribute('href')))continue;
  const url=new URL(link.href),{route}=splitPath(url.pathname);if(url.origin!==new URL(doc.baseURI).origin||!pages[route]&&link.dataset.guideLink===undefined)continue;
  const path=localizedPath(route,language);if(url.pathname!==path)link.href=path+url.search+url.hash;
 }
 for(const link of doc.querySelectorAll('[data-privacy-link]')){link.textContent=privacyLabels[language];link.href='/privacy/?lang='+language;}
}
// A page opened at its own address already holds these values, so a crawler never sees
// them change. They only move when a player picks another language in place.
export function syncMetadata(doc,route,language){
 const copy=pages[route]?.[language];if(!copy)return;
 doc.title='Qidolab · '+copy[0];
 const address=SITE+localizedPath(route,language),set=(selector,attribute,value)=>doc.querySelector(selector)?.setAttribute(attribute,value);
 set('meta[name="description"]','content',copy[1]);set('link[rel="canonical"]','href',address);
 set('meta[property="og:url"]','content',address);set('meta[property="og:title"]','content',doc.title);set('meta[property="og:description"]','content',copy[1]);
}
export function syncLanguageURL(doc,language){
 const win=doc.defaultView;if(!win?.location||!languageCodes.includes(language))return;
 // A language opened directly by URL must also carry into the next collection.
 try{if(win.localStorage.getItem('quidence-locale-v1')!==language)win.localStorage.setItem('quidence-locale-v1',language);}catch{}
 const url=new URL(win.location.href),{route}=splitPath(url.pathname);
 // Pages without language folders, such as /playtest/, keep the ?lang= form.
 if(pages[route]){url.searchParams.delete('lang');url.pathname=localizedPath(route,language);}else url.searchParams.set('lang',language);
 if(url.href!==win.location.href)win.history.replaceState(win.history.state,'',url);
 syncMetadata(doc,route,language);localizeLinks(doc,language);
}
export {pages};
