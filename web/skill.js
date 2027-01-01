(() => {
  const {$,request,node,badge,icon,copy,loginThen,notify,installCommand}=Site;
  const id=new URLSearchParams(location.search).get('public_id');
  const key='?public_id='+encodeURIComponent(id);
  const skillId=/^uuid-(\d+)$/.exec(id)?.[1];
  let currentVersion, rows=[], chosen=false, reading=0, ratingRequest=0;
  function bytes(n){
    if(n<1024)return n+' B';
    if(n<1048576)return (n/1024).toFixed(1)+' KiB';
    return (n/1048576).toFixed(1)+' MiB';
  }
  function score(item){
    $('rating').textContent=item.rating_count?Number(item.rating_avg).toFixed(1)+' 分 · '+item.rating_count+' 人评分':'暂无评分';
  }
  async function read(file,button){
    const seq=++reading;
    $('files').querySelector('[aria-current]')?.removeAttribute('aria-current');
    button.setAttribute('aria-current','true');
    $('path').textContent=file.path;
    $('size').textContent=bytes(file.size_bytes);
    const source=$('source');
    source.scrollTop=source.scrollLeft=0;
    source.textContent='正在读取…';
    if(file.size_bytes>1048576){
      source.textContent='文件超过 1 MiB，请下载 ZIP 后查看。';return;
    }
    try{
      const data=await request('file'+key+'&path='+encodeURIComponent(file.path));
      if(seq!==reading)return;
      source.textContent=data.version===currentVersion ? data.content||'（空文件）' : '技能版本已更新，请刷新页面。';
    }catch(e){if(seq===reading)source.textContent=e.message;}
  }
  function selectCurrent(){
    const index=rows.findIndex(v=>v.version===currentVersion);
    if(!chosen && index>=0){
      $('versions').selectedIndex=index;
      $('versions').options[index].textContent+=' · 当前版';
    }
  }
  async function showFiles(){
    try{
      const {version,files}=await request('files'+key);
      currentVersion=version;
      selectCurrent();
      $('file-info').textContent='v'+version+' · '+files.length+' 个文件';
      if(!files.length)return;
      $('explorer').hidden=false;
      const first=files.findIndex(f=>f.path==='SKILL.md');
      if(first>0)files.unshift(files.splice(first,1)[0]);
      const buttons=files.map(file=>{
        const b=node('button');
        b.innerHTML=icon('file');
        b.append(node('span','',file.path));
        b.onclick=()=>read(file,b);
        return b;
      });
      const empty=node('p','hint','没有匹配的文件');
      empty.hidden=true;
      $('files').append(...buttons,empty);
      $('filter').oninput=()=>{
        const q=$('filter').value.toLowerCase().trim();
        buttons.forEach((b,i)=>b.hidden=!files[i].path.toLowerCase().includes(q));
        empty.hidden=buttons.some(b=>!b.hidden);
      };
      buttons[0].click();
    }catch(e){$('file-info').textContent=e.message;}
  }
  async function download(version){
    $('download').disabled=true;
    try{
      const res=await request('Download_file?id='+encodeURIComponent(version.id),{auth:true,raw:true});
      const a=node('a');
      a.href=URL.createObjectURL(await res.blob());
      a.download=version.file_name;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      notify('已请求保存 ZIP 文件。');
    }catch(e){notify(e.message);}
    finally{$('download').disabled=false;}
  }
  async function showVersions(){
    try{
      rows=(await request('find_versions'+key)).versions;
      if(!rows.length){$('version-note').textContent='暂无可下载版本';return;}
      rows.forEach(v=>{
        const opt=node('option','','v'+v.version+' · '+bytes(v.size_bytes)+' · '+v.created_at.slice(0,10));
        opt.value=v.id;
        $('versions').append(opt);
      });
      selectCurrent();
      $('versions').onchange=()=>chosen=true;
      $('version-note').hidden=true;
      $('version-form').hidden=false;
      $('download').onclick=()=>{
        const version=rows[$('versions').selectedIndex];
        loginThen(()=>download(version),'登录后继续下载 v'+version.version+'。');
      };
    }catch(e){$('version-note').textContent=e.message;}
  }
  async function myRating(){
    const seq=++ratingRequest;
    const token=Members.getToken();
    $('rate').value='';
    $('rate-note').textContent='下载后可评分，范围为 0 到 9.9 分。';
    if(!token || !skillId)return;
    try{
      const data=await request('my_rate_list',{auth:true});
      if(seq!==ratingRequest || token!==Members.getToken())return;
      const mine=data.items.find(r=>r.public_id===id);
      if(mine){
        $('rate').value=mine.my_rate;
        $('rate-note').textContent='已评 '+Number(mine.my_rate).toFixed(1)+' 分，可重新提交。';
      }
    }catch(e){if(seq===ratingRequest)$('rate-note').textContent=e.message;}
  }
  async function submitRating(value){
    const seq=++ratingRequest;
    $('rate-submit').disabled=true;
    try{
      const updated=await request('Rating?skill_id='+skillId+'&rate='+encodeURIComponent(value),{method:'POST',auth:true});
      if(seq!==ratingRequest)return;
      score(updated);
      $('rate').value=value;
      $('rate-note').textContent='已评 '+Number(value).toFixed(1)+' 分，可重新提交。';
    }catch(e){if(seq===ratingRequest)$('rate-note').textContent=e.message;}
    finally{$('rate-submit').disabled=false;}
  }
  async function load(){
    if(!id){$('status').textContent='缺少技能编号，请从技能市场进入。';return;}
    try{
      const data=await request('detail'+key);
      document.title=data.display_name+' · 07 秋刀鱼';
      $('identity').prepend(badge(data.slug));
      $('name').textContent=data.display_name;
      $('slug').textContent=data.slug;
      $('slug').hidden=data.slug===data.display_name;
      $('owner').textContent=data.owner_name||'未知发布者';
      $('downloads').textContent=data.download_count+' 次下载';
      $('summary').textContent=data.summary||'暂无手写摘要，可以直接查看 SKILL.md。';
      score(data);
      $('target').onchange=()=>$('command').textContent=installCommand(data.slug,$('target').value);
      $('target').onchange();
      $('copy').onclick=()=>copy($('command').textContent);
      $('status').hidden=true;
      $('detail').hidden=false;
      $('rating-card').hidden=!skillId;
      $('rate').oninput=()=>ratingRequest++;
      $('rate-form').onsubmit=e=>{
        e.preventDefault();
        const value=$('rate').value;
        loginThen(()=>submitRating(value),'登录后继续提交评分。');
      };
      document.addEventListener('session-change',myRating);
      myRating();
      showFiles();
      showVersions();
      if(location.hash==='#rating-card')$('rating-card').scrollIntoView();
    }catch(e){$('status').textContent=e.message;}
  }
  load();
})();
