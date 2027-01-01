(() => {
  const {$,icon,request,copy,loginThen,notify,node,badge}=Site;
  const query=$('query'), mode=$('mode'), results=$('results'), publish=$('publish');
  const initial=new URLSearchParams(location.search);
  const perPage=9;
  let currentPage=1, sort='newest', active=null, serial=0, uploading=false;
  function configureMode(){
    const ai=mode.value==='ai';
    $('mode-label').textContent=ai?'AI 搜索':'关键词';
    $('mode-icon').innerHTML=icon(ai?'ai':'search');
    query.placeholder=ai?(matchMedia('(max-width:365px)').matches?'描述你的任务':'你想让 Agent 帮你做什么？'):'搜索名称或简介';
    const samples=ai?['提取 PDF 表格','整理 Git 提交记录','检查 Python 代码']:['PDF','Git','Python'];
    const intro=node('span','', '试试');
    $('examples').replaceChildren(intro);
    samples.forEach(text=>{
      const b=node('button','',text);
      b.onclick=()=>{ query.value=text; query.focus(); };
      $('examples').append(b);
    });
  }
  function card(item){
    const el=node('article','card');
    const link=node('a','card-link');
    link.href='skill.html?public_id='+encodeURIComponent(item.public_id);
    link.setAttribute('aria-label','查看 '+item.display_name);
    const head=node('div','card-head'), labels=node('div','labels');
    labels.append(node('h3','',item.display_name));
    if(item.slug!==item.display_name) labels.append(node('code','slug',item.slug));
    head.append(badge(item.slug),labels);
    const arrow=node('span','card-arrow');
    arrow.innerHTML=icon('external');
    head.append(arrow);
    link.append(head,node('p','description',item.summary||'暂无手写摘要，点开查看技能文件。'));
    if(item.reason) {
      const reason=node('p','reason');
      reason.innerHTML=icon('ai');
      reason.append(item.reason);
      link.append(reason);
    }
    const bottom=node('div','card-foot');
    if(item.download_count!=null) {
      const stats=node('span','stats');
      stats.innerHTML=icon('download');
      stats.append(Number(item.download_count).toLocaleString('zh-CN'));
      stats.title='下载量';
      const score=node('span','stats');
      score.innerHTML=icon('star');
      score.append(Number(item.rating_avg)>0?Number(item.rating_avg).toFixed(1):'暂无评分');
      bottom.append(stats,score);
    } else bottom.append(node('span','stats','AI 推荐'));
    const install=node('button','copy-install');
    install.innerHTML=icon('copy')+'复制安装命令';
    install.onclick=()=>copy(Site.installCommand(item.slug));
    bottom.append(install); el.append(link,bottom);
    return el;
  }
  function message(title,info,action,callback) {
    const el=node('div','empty');
    el.append(node('h3','',title), node('p','',info));
    if(action){
      const btn=node('button','line-btn',action);
      btn.onclick=callback;el.append(btn);
    }
    results.replaceChildren(el);
  }
  function setLocation(term,page){
    const url=new URL(location.href);
    url.search='';url.hash='';
    if(term) url.searchParams.set('q',term);
    if(page>1) url.searchParams.set('page',page);
    if(sort!=='newest') url.searchParams.set('sort',sort);
    history.replaceState(null,'',url);
  }
  async function search({term='',ai=false,page=1,scroll=false}={}){
    const id=++serial;
    active={term,ai,page};
    currentPage=page;
    // AI 查询消耗月度配额，不把问题写入 URL 或在刷新时重新提交。
    if(!ai) setLocation(term,page);
    else history.replaceState(null,'',location.pathname);
    $('list-title').textContent=ai?'AI 推荐':term?'搜索结果':'探索技能';
    $('sorts').hidden=ai;
    $('reset').hidden=!term;
    $('pagination').hidden=true;
    $('results-note').hidden=true;
    $('submit').disabled=ai;
    document.querySelectorAll('[data-sort]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.sort===sort)));
    results.replaceChildren(node('p','loading',ai?'正在为你挑选技能…':'正在加载技能…'));
    if(scroll) $('skills').scrollIntoView({block:'start'});
    try {
      const data=ai ? await request('recommend',{
        auth:true,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:term})
      }) : await request('search?'+new URLSearchParams({q:term,sort,page,size:perPage}));
      if(id!==serial) return;
      const items=data.items||[];
      const note=$('results-note');
      note.hidden=!term;
      note.textContent=ai?'「'+term+'」'+(data.usage?' · 本月还可搜索 '+data.usage.remaining+' 次':''):'「'+term+'」· '+data.total+' 个结果';
      if(!items.length && page>1)return search({term,page:1});
      if(items.length) {
        const grid=node('div','grid');
        grid.append(...items.map(card));
        results.replaceChildren(grid);
      } else if(term) {
        message('没有匹配的技能','换个说法，或试试更短的关键词。','浏览全部技能',reset);
      } else {
        message('还没有已发布的技能','有好用的技能？提交后即可进入审核队列。','发布技能',openPublish);
      }
      const pages=Math.ceil((data.total||0)/perPage);
      $('pagination').hidden=ai||pages<=1;
      $('prev').disabled=page<=1;
      $('next').disabled=page>=pages;
      $('page-index').textContent=page+' / '+pages;
    } catch(e) {
      if(id!==serial) return;
      const problem=e instanceof TypeError?'连接失败，请检查网络或后端服务。':e.message;
      message(ai?'AI 搜索暂不可用':'技能加载失败',problem,ai?'改用关键词搜索':'重新加载',()=>{
        if(ai) mode.value='keyword';
        configureMode();search({term,page});
      });
    } finally {
      if(id===serial) $('submit').disabled=false;
    }
  }
  function reset(){query.value='';sort='newest';search();}
  mode.onchange=()=>{configureMode();query.focus();};
  $('search-form').onsubmit=e=>{
    e.preventDefault();
    const term=query.value.trim();
    if(!term){reset();query.focus();return;}
    const ai=mode.value==='ai';
    const run=()=>search({term,ai,scroll:matchMedia('(max-width:680px)').matches});
    if(ai) loginThen(run,'登录后继续 AI 搜索，刚才的问题会保留。',()=>{
      mode.value='keyword';
      configureMode();
      query.focus();
      query.select();
    });
    else run();
  };
  query.addEventListener('search',()=>{if(!query.value) reset();});
  $('sorts').onclick=e=>{
    const button=e.target.closest('button');
    if(button){sort=button.dataset.sort;search({term:active.term});}
  };
  $('prev').onclick=()=>search({term:active.term,page:currentPage-1,scroll:true});
  $('next').onclick=()=>search({term:active.term,page:currentPage+1,scroll:true});
  $('reset').onclick=reset;
  document.addEventListener('session-change',()=>{if(active?.ai)reset();});

  const form=$('publish-form'), file=$('zip'), url=$('github');
  function setSource(source){
    file.disabled=source!=='zip';url.disabled=!file.disabled;
    file.required=!file.disabled;url.required=!url.disabled;
    $('github-panel').hidden=url.disabled;$('zip-panel').hidden=file.disabled;
    document.querySelectorAll('[data-source]').forEach(b=>b.setAttribute('aria-pressed',String(source===b.dataset.source)));
    $('publish-note').textContent='';
    $('send').textContent='提交审核';
  }
  function openPublish(){
    loginThen(()=>publish.showModal(),'登录后可上传 ZIP 或导入 GitHub 技能。');
  }
  $('open-publish').onclick=e=>{e.preventDefault();openPublish();};
  document.querySelectorAll('[data-source]').forEach(b=>b.onclick=()=>{if(!uploading)setSource(b.dataset.source);});
  file.onchange=()=>{$('file-label').textContent=file.files[0]?.name||'选择 ZIP 文件或拖到这里';};
  publish.querySelector('[data-close]').onclick=()=>publish.close();
  publish.onclose=()=>{if(location.hash==='#publish')history.replaceState(null,'',location.pathname+location.search);};
  form.onsubmit=async e=>{
    e.preventDefault();
    if(uploading) return;
    const local=!file.disabled;
    const note=$('publish-note');
    const address=url.value.trim();
    if(!local && !/^https?:\/\/github\.com\/[\w.-]+\/[\w.-]+(?:\/tree\/[^\s?#]+)?\/?(?:[?#].*)?$/i.test(address)){
      note.textContent='请粘贴 GitHub 仓库或包含 SKILL.md 的 tree 目录链接。';return;
    }
    if(local && file.files[0]?.size>50*1024*1024){note.textContent='ZIP 不能超过 50 MiB。';return;}
    $('send').disabled=uploading=true;
    $('send').textContent=local?'上传中…':'正在从 GitHub 导入…';note.textContent='';
    try{
      await request(local?'upload_zip':'GitHub_post?url1='+encodeURIComponent(address),{
        method:'POST',auth:true,body:local?new FormData(form):undefined
      });
      form.reset();file.onchange();publish.close();notify('已提交审核，通过后即可公开浏览。');
    }catch(error){
      note.textContent=error instanceof TypeError?'提交失败，请检查网络后重试。':error.message;
      if(!Members.current()){publish.close();openPublish();}
    }finally{
      $('send').disabled=uploading=false;$('send').textContent='提交审核';
    }
  };
  const hash=location.hash;
  query.value=initial.get('q')||'';
  if(query.value) mode.value='keyword';
  configureMode();
  if(['rating','downloads'].includes(initial.get('sort')))sort=initial.get('sort');
  search({term:query.value,page:Math.max(1,parseInt(initial.get('page'),10)||1),scroll:hash==='#skills'});
  if(hash==='#format-note') location.replace('guide.html#format');
  if(['#publish','#upload'].includes(hash))openPublish();
  if(hash==='#ai-pick')query.focus();
})();
