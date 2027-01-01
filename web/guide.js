document.querySelectorAll('.server,[data-server]').forEach(el=>el.append(Site.serverFlag));
document.querySelectorAll('.sample').forEach(sample=>{
  const button=Site.node('button');
  button.innerHTML=Site.icon('copy');
  button.setAttribute('aria-label','复制示例');
  button.title='复制示例';
  button.onclick=()=>Site.copy(sample.querySelector('code').textContent);
  sample.append(button);
});
