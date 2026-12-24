/* Cross-document navigation for the cell biology static site.
   Only local, known sibling pages and safe fragments may be used as returns. */
(() => {
  'use strict';
  const pages = new Set(['index.html','exam.html','review-guide.html']);
  const page = location.pathname.endsWith('/') ? 'index.html' : location.pathname.split('/').pop();
  const defaults = {'index.html':'#/','exam.html':'#focus','review-guide.html':''};
  const KEY='cellbio-nav-last-v1', REV='20261224-3';
  function safe(raw) {
    if(typeof raw!=='string'||raw.length>800||/[\x00-\x20\\]/.test(raw))return null;
    const m=raw.match(/^(index\.html|exam\.html|review-guide\.html)(#[^#]*)?$/);
    if(!m)return null;
    const f=m[1], h=m[2]||defaults[f];
    if(f==='index.html' && !/^#\/(?:[a-z0-9-]+(?:\/[^?#]*)?)?$/i.test(h))return null;
    if(f==='exam.html' && !/^#(?:focus(?:-\d+)?|papers(?:-20\d{2})?|paper-20\d{2}-\d+-\d+|2026|y26-[a-z0-9-]+)$/i.test(h))return null;
    return f+h;
  }
  function name(ref){
    const [f,h='']=ref.split('#');
    if(f==='exam.html')return h==='focus'||h.startsWith('focus-')?'重点问答':h==='2026'||h.startsWith('y26-')?'2026 真题':'历年真题';
    if(f==='review-guide.html')return '考点与机制专题';
    if(h.startsWith('/gloss'))return '名词解释';
    if(h.startsWith('/quiz'))return '题库';
    if(h.startsWith('/drill'))return '名词默写';
    if(h.startsWith('/ppt'))return '课件库';
    if(h==='/'||!h)return '首页';
    return '复习站';
  }
  function backRef(){
    const ref=safe(new URLSearchParams(location.search).get('return'));
    return ref && ref.split('#')[0]!==page?ref:null;
  }
  function trail(){
    try{
      const raw=new URLSearchParams(location.search).get('trail');
      if(!raw||raw.length>3600)return [];
      const a=JSON.parse(raw);
      return Array.isArray(a)?a.slice(0,4).map(safe).filter(Boolean):[];
    }catch(e){return []}
  }
  function backUrl(){
    const ref=backRef();
    if(!ref)return null;
    const url=new URL(ref,location.href), rest=trail();
    url.searchParams.set('navrev',REV);
    while(rest.length&&rest[0].split('#')[0]===ref.split('#')[0])rest.shift();
    if(rest.length){url.searchParams.set('return',rest[0]);if(rest.length>1)url.searchParams.set('trail',JSON.stringify(rest.slice(1)));}
    return url.href;
  }
  // A PPT opened directly from a sibling page has not added intermediate
  // history entries; native Back restores the exact live document if possible.
  function canNativeBack(){
    const ref=backRef();
    if(!ref||!document.referrer||history.length<2)return false;
    try{const actual=new URL(document.referrer), expected=new URL(ref,location.href);
      return actual.origin===expected.origin&&actual.pathname===expected.pathname;}catch(e){return false}
  }
  function sourceFor(element){
    if(page==='exam.html'){
      const card=element?.closest('.card[id]');
      if(card)return safe(page+'#'+card.id)||page+'#focus';
    }
    if(page==='review-guide.html'){
      const near=element?.closest('section.level3[id],#practice');
      if(near)return safe(page+'#'+encodeURIComponent(near.id))||page;
    }
    let hash=location.hash||defaults[page]||'';
    if(page==='index.html'){
      if(hash.startsWith('#/search'))hash='#/search';
      if(hash.startsWith('#/gloss'))hash='#/gloss'; // use the normal saved reading position
    }
    return safe(page+hash)||safe(page+defaults[page]);
  }
  function to(ref,from){
    const t=safe(ref),f=safe(from);
    if(!t)return null;
    const url=new URL(t,location.href);
    url.searchParams.set('navrev',REV);
    if(f&&f.split('#')[0]!==t.split('#')[0]){
      url.searchParams.set('return',f);
      const previous=[backRef(),...trail()].filter(Boolean).slice(0,4);
      if(previous.length)url.searchParams.set('trail',JSON.stringify(previous));
    }
    return url.href;
  }
  function remember(ref,title){
    const clean=safe(ref);
    if(!clean||clean==='index.html#/')return;
    try{localStorage.setItem(KEY,JSON.stringify({ref:clean,title:String(title||name(clean)).slice(0,120),ts:Date.now()}));}catch(e){}
  }
  function last(){
    try{const x=JSON.parse(localStorage.getItem(KEY)||'null'),ref=safe(x?.ref);if(!ref||ref==='index.html#/'||!Number.isFinite(x.ts))return null;return{ref,title:String(x.title||name(ref)).slice(0,120),ts:x.ts};}catch(e){return null}
  }
  function syncBack(){
    let ref=backRef();
    if(page==='index.html'&&(!location.hash||location.hash==='#/')){
      // Going home ends a contextual reading excursion.
      if(ref){try{const u=new URL(location.href);u.searchParams.delete('return');u.searchParams.delete('trail');history.replaceState(history.state,'',u.href);}catch(e){}}
      ref=null;
    }
    for(const a of document.querySelectorAll('[data-cb-back]')){
      const fallback='index.html#/';
      if(a.hasAttribute('data-context-only')&&!ref){a.hidden=true;continue;}
      a.hidden=false;a.href=ref?(backUrl()||ref):(to(fallback,null)||fallback);
      a.textContent='← 返回'+name(ref||fallback);
      a.title='返回'+name(ref||fallback);
    }
  }
  // For links on the same document, keep native fragment navigation. Across
  // documents, preserve the exact source tab/card in a local return parameter.
  document.addEventListener('click',e=>{
    if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    const a=e.target.closest?.('a[href]');
    if(!a||a.hasAttribute('data-cb-back')||a.hasAttribute('download')||(a.target&&a.target!=='_self'))return;
    const raw=a.getAttribute('href'), dst=safe(raw);
    if(!dst)return;
    const file=dst.split('#')[0];
    if(!pages.has(file))return;
    e.preventDefault();
    if(file===page){const h=dst.slice(file.length);if(h&&location.hash!==h)location.hash=h;return;}
    const url=to(dst,sourceFor(a));if(url)location.assign(url);
  });
  if(page!=='index.html'){
    try{const t=JSON.parse(localStorage.getItem('cb-site-v1')||'{}').prefs?.theme;if(['paper','day','night'].includes(t))document.documentElement.dataset.theme=t;}catch(e){}
  }
  window.CBNav={safe,backRef,backUrl,canNativeBack,sourceFor,to,remember,last,syncBack,name};
  document.addEventListener('DOMContentLoaded',syncBack);
  window.addEventListener('pageshow',syncBack);
})();
