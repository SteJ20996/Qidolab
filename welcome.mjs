import {registerTranslations,locales,translateDOM} from './i18n.mjs';
import {pages} from './language-url.mjs';

const metadata={
  // One source for the title and description shown in tabs, search results and previews.
  title:locales.map(language=>'Qidolab · '+pages['/'][language][0]),
  collectionName:['十八般脑洞','Think Again!','Dale una vuelta','十八般腦洞'],
  moreName:['数字不打烊','Just One More','¡Una más!','數字不打烊'],
  description:locales.map(language=>pages['/'][language][1])
};
registerTranslations(Object.fromEntries(Object.entries(metadata).map(([name,values])=>['welcome.'+name,Object.fromEntries(locales.map((language,index)=>[language,values[index]]))])));

const captions={
  water:['水壶没刻度？我来试试。','No markings? Let’s try it.','¿Sin marcas? Vamos a intentarlo.','水壺沒刻度？我來試試。'],
  coins:['两次机会，我想把它拿下。','Two chances. Let’s find it.','Dos oportunidades. Vamos a encontrarla.','兩次機會，我想把這關拿下。'],
  success:['拿下这一局','You got this one','¡Este reto ya quedó!','這關過了！']
};
for(const [name,values] of Object.entries(captions)){
  const key='welcome.'+name;
  registerTranslations({[key]:Object.fromEntries(locales.map((language,index)=>[language,(name==='success'?'':'<span></span>')+values[index]]))});
  const element=name==='success'?document.querySelector('#success .eyebrow'):document.querySelector('#activity-'+name+' .intro .eyebrow');
  if(element){
    if(name==='success')element.dataset.i18n=key;
    else element.dataset.i18nHtml=key;
  }
}
translateDOM();
