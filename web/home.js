const Site = (() => {
  const $ = id => document.getElementById(id);
  const paths = {
    terminal:'M4 6l6 6-6 6M12 18h8',
    arrow:'M4 12h16m-6-6 6 6-6 6',
    external:'M5 19 19 5M7 5h12v12',
    copy:'M9 9h11v12H9zM5 15H3V3h11v2',
    chevron:'m6 9 6 6 6-6',
    upload:'M12 16V3M6 9l6-6 6 6M4 15v5h16v-5',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    star:'m12 3 2.9 5.8 6.5.9-4.7 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5-4.7-4.6 6.5-.9Z',
    search:'M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
    ai:'M11 4c1 6 2 7 8 8-6 1-7 2-8 8-1-6-2-7-8-8 6-1 7-2 8-8ZM19 2v5m-2.5-2.5h5',
    file:'M6 3h8l5 5v13H6V3Zm8 0v6h5M9 13h7m-7 4h4',
    folder:'M3 6h7l2 2h9v12H3ZM3 11h18',
    code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
    tools:'M3 5h18v14H3ZM3 10h18M9 19v-9',
    layers:'m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5',
    grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z'
  };
  const icon = name => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
  const page = document.body.dataset.page;
  $('site-head').innerHTML = `<div class="wrap bar">
    <a class="brand" href="index.html"><img src="assets/fish.svg" width="43" height="23" alt="">07 秋刀鱼</a>
    <nav><a href="index.html#skills" ${page==='market'?'aria-current="page"':''}>技能市场</a>
    <a href="guide.html" ${page==='guide'?'aria-current="page"':''}>接入指南</a></nav>
    <div class="account"><a class="upload-link" href="index.html#publish" id="open-publish">${icon('upload')}发布技能</a>
    <button id="login">登录</button>
    <details id="profile" hidden><summary>我的 ${icon('chevron')}</summary><div class="pop">
    <a href="my.html">我的空间</a><a href="review.html" id="review">审核台</a>
    <button id="logout">退出登录</button></div></details></div></div>`;
  $('site-foot').innerHTML = `<div class="wrap bar"><span>© 07 秋刀鱼</span><a href="guide.html">接入指南</a>
    <a href="daily.html">技术随笔</a><button aria-controls="community" aria-haspopup="dialog">QQ 频道</button></div>`;
  document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
  const toast = document.createElement('div');
  toast.className='notice';
  toast.role='status';
  toast.hidden=true;
  document.body.append(toast);
  let timer;
  function notify(text){
    toast.textContent=text;
    toast.hidden=false;
    clearTimeout(timer);
    timer=setTimeout(()=>toast.hidden=true,3000);
  }
  function session(user) {
    $('login').hidden=!!user;
    $('profile').hidden=!user;
    $('profile').open=false;
    $('review').hidden=!user?.admin;
    document.dispatchEvent(new CustomEvent('session-change',{detail:user}));
  }
  function loginThen(fn,tip,onKeyword) {
    if(Members.current()) fn();
    else Members.open('login',fn,tip,onKeyword);
  }
  $('login').onclick=()=>Members.open('login');
  $('logout').onclick=()=>{Members.clearSession();session(null);};
  document.addEventListener('click',e=>{if(!$('profile').contains(e.target)) $('profile').open=false;});
  document.addEventListener('keydown',e=>{if(e.key==='Escape') $('profile').open=false;});
  Members.init(session);
  async function request(path, {auth=false,raw=false,...opts}={}) {
    const headers=new Headers(opts.headers);
    const token=auth?Members.getToken():null;
    if(auth) {
      if(!Members.current()) throw new Error('请先登录');
      headers.set('Authorization','Bearer '+token);
    }
    const res=await fetch('/api/v1/skills/'+path,{...opts,headers});
    if(raw && res.ok) return res;
    const data=await res.json().catch(()=>null);
    if(!res.ok || !data) {
      if(auth && res.status===401 && token===Members.getToken()){
        Members.clearSession();
        session(null);
      }
      const detail=data?.detail;
      throw new Error(typeof detail==='string'?detail:'请求失败，请稍后再试（'+res.status+'）');
    }
    return data;
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); notify('已复制到剪贴板'); }
    catch {
      const input=document.createElement('textarea');
      input.value=text;input.style.position='fixed';input.style.top='0';
      document.body.append(input);input.select();
      const ok=document.execCommand('copy');
      input.remove();
      if(ok) notify('已复制到剪贴板');else prompt('请手动复制',text);
    }
  }
  function node(tag,cls,text) {
    const el=document.createElement(tag);
    if(cls) el.className=cls;
    if(text!=null) el.textContent=text;
    return el;
  }
  function badge(slug){
    let hash=0;
    for(const ch of slug) hash=(hash*31+ch.charCodeAt(0))>>>0;
    const variant=hash%6;
    const el=node('span','badge tone'+variant);
    el.innerHTML=icon(['file','terminal','layers','tools','code','grid'][variant]);
    return el;
  }
  const serverFlag=location.protocol.startsWith('http')?' --server '+location.origin:'';
  function installCommand(slug,target=''){
    const option=(target?' --target '+target:'')+serverFlag;
    return 'skillctl skill install'+(slug.startsWith('-')?option+' -- '+slug:' '+slug+option);
  }
  return {$,icon,request,copy,loginThen,notify,node,badge,installCommand,serverFlag};
})();
