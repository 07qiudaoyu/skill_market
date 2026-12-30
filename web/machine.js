const SkillArcade = (() => {
'use strict';
const $ = selector => document.querySelector('.machine ' + selector);
const colors = ['#ff8c58','#8ee5ca','#ffda61','#c2a5ff','#99caff','#ffafc8','#afe380','#ffb773'];
let items = [], current = 0, onlineMode = false, loaded = false, timer;
const sprites=[
['    ######       ','   #oooooo##   ##','  #wwwoooooo###o#',' #w##wwoooooooo# ','#ww##wwwooooooo# ','#wwwwwwwwwww###o#',' ##wwwwwww##   ##','   ###oo##       ','     ###         '],
['     #####   ','    #ooooo#  ','   #ooooooo# ','  ##wwwwwww##',' #wo#w###w#ow#','#wwo#wwwww#oww#','####ooooooo####','   ##ooooo##','  #ww#####ww#','  ###     ###'],
['   ########  ','  #oooooooo# ',' #oo######oo#','#oo#wwwwww#oo#','#oo#w#ww#w#oo#','#oo#wwwwww#oo#',' #oo######oo#','  #oooooooo#','   ##oooo##','     ####'],
['  #       #  ',' #o#######o# ','#ooooooooooo#','#owwwwwwwwwo#','#ow##www##wo#','#owwwwwwwwwo#',' #www###www#','  #########']]
function sprite(context, index, x, y, size) {
  const palette = {'#':'#1c1831', w:'#fff6d3', o:colors[index % colors.length]};
  sprites[index % sprites.length].forEach((row, r) => {
    [...row].forEach((pixel, col) => {
      if (pixel === ' ') return;
      context.fillStyle = palette[pixel];
      context.fillRect(x + col * size, y + r * size, size, size);
    });
  });
}

const canvas = $('#world');
const ctx = canvas.getContext('2d');
const picture = $('.picture');
const standby = $('.standby');
let powered;
const sky = ctx.createLinearGradient(0, 0, 0, 105);
['#211946','#573486','#bc5484','#ff825e','#ffc568'].forEach((v,i) => sky.addColorStop(i/4,v));
let aspect = 1;
function rect(x,y,w,h,color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.floor(x),Math.floor(y),w,h);
}
// 用同一块小画布模拟蓝屏的雪花、回扫和偶发的水平干扰。
const noise = ctx.createImageData(canvas.width, canvas.height);
function drawStatic(t) {
  for (let i = 0; i < noise.data.length; i += 4) {
    const light = Math.random() > .5 ? 255 : 0;
    noise.data[i] = noise.data[i+1] = noise.data[i+2] = light;
    noise.data[i+3] = Math.random() * 20;
  }
  ctx.putImageData(noise, 0, 0);
  const band = Math.floor(t * 17) % 155 - 20;
  rect(0, band, 320, 10, '#a3ddff09');
  rect(0, band + 10, 320, 1, '#a3ddff17');
  for (let i = 0; i < 38; i++) {
    const x = Math.random() * 320;
    rect(x, Math.random()*132, 1 + Math.floor(Math.random()*9), 1, '#b9efff22');
  }
}
function draw(t) {
  if (!standby.hidden) return drawStatic(t);
  rect(0,0,320,132,sky);
  for (let i=0; i<64; i++) {
    const x = (i*139)%320, y = (i*47)%69;
    rect(x,y,1,1,'#ffeece');
    if (i%9===0 && Math.sin(t+i)>0) {
      rect(x-1,y,3,1,'white');
      rect(x,y-1,1,3,'white');
    }
  }
  // Keep the sun and sprites proportional on narrow screens.
  ctx.save();
  ctx.translate(0,70);
  ctx.scale(1,aspect);
  for (let y=-35; y<35; y++) {
    const w = Math.floor(Math.sqrt(1225-y*y));
    if (y>8 && y%5===0) continue;
    rect(246-w,y,2*w,1,y>10?'#ffb056':'#ffe48a');
  }
  ctx.restore();
  for (let i=0; i<15; i++) {
    const x = (i*73-t*2+3600)%360-30, y = 30+i*17%57;
    rect(x,y,22,1,'#ffab85');
    rect(x+7,y-2,9,2,'#ffab85');
  }
  // Two ridgelines and shimmering water.
  for (let x=0; x<320; x+=2) {
    const y = Math.round(84+10*Math.sin(x*.043)+4*Math.sin(x*.1)+2*Math.cos(x*.41));
    rect(x,y,2,110-y,'#58326a');
    const b = Math.floor(102-22*Math.max(0,Math.cos((x-150)*.04))+Math.sin(x*4)*2);
    rect(x,b,2,112-b,'#291f50');
  }
  rect(0,102,320,30,'#392760');
  for (let i=0; i<164; i++) {
    const y = i*13%30, x = (i*79+Math.sin(t+i)*4)%320;
    rect(x,102+y,2+i%12,1,Math.abs(x-240)<37-y*.6?'#ff9568':i%2?'#88508e':'#624381');
  }
  for (let j=0; j<6; j++) rect(280+j*7,60+Math.sin(t*3+j)*5,3,3,'#fff3be');
  ctx.save();
  ctx.translate(0,Math.floor(60+Math.sin(t*2)*4));
  ctx.scale(1,aspect);
  sprite(ctx,current,213,-18,4);
  ctx.restore();
}
let last = 0, frameId;
function frame(ms) {
  if (ms-last > (standby.hidden ? 70 : 110)) {
    draw(ms/1000);
    last = ms;
  }
  frameId = requestAnimationFrame(frame);
}
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let visible = true;
function animate() {
  cancelAnimationFrame(frameId);
  if (visible && !motion.matches) frameId = requestAnimationFrame(frame);
  else draw(0);
}
new ResizeObserver(() => {
  aspect = Math.min(1, canvas.clientWidth*132/(canvas.clientHeight*320));
  draw(0);
}).observe(canvas);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  animate();
}).observe(canvas);
motion.addEventListener('change', animate);

const keys = Array.from(document.querySelectorAll('.machine .keys button'));
const toggle = document.getElementById('filters-toggle');
const filterBox = document.getElementById('rack-filters');
function filters(open) {
  toggle.setAttribute('aria-expanded', String(open));
  filterBox.hidden = !open;
}
toggle.onclick = () => filters(filterBox.hidden);
// Read the six command sets from the full guide so both views stay in sync.
const systems = Array.from(document.querySelectorAll('#cli-drawer .cli-os .cli-code'), pre => {
  const os = pre.closest('details').querySelector('summary').textContent.split('（')[0];
  const cpu = pre.previousElementSibling.textContent.split('（')[0];
  return { os, cpu, command:pre.textContent.trim() };
});
const slot = $('.slot');
const setup = $('.setup');
const platform = navigator.platform || '';
let systemIndex = Math.max(0, systems.findIndex(({os}) =>
  os === (/^Win/.test(platform) ? 'Windows' : /^Linux/.test(platform) ? 'Linux' : 'macOS')));
function renderSetup(i) {
  systemIndex = i;
  const system = systems[i];
  $('.systems').querySelectorAll('button').forEach((button, n) =>
    button.setAttribute('aria-pressed', String(n === i)));
  $('.setup-code').textContent = system.command;
  $('.setup-code').scrollTop = 0;
  $('.setup-tip').textContent = system.os === 'Windows'
    ? '确认架构后，在 PowerShell 中运行。配置 PATH 见完整指南。'
    : '确认芯片型号后，在终端运行。安装到系统目录需要管理员权限。';
  $('.cmd code').textContent = system.os + ' · ' + system.cpu;
  $('#copy').textContent = '复制安装命令';
  keys.forEach(b => b.disabled = false);
  $('#copy').disabled = false;
}
systems.forEach(({os,cpu}, i) => {
  const button = document.createElement('button');
  button.textContent = os + ' · ' + cpu;
  button.onclick = () => renderSetup(i);
  $('.systems').append(button);
});
function setSetup(on) {
  setup.hidden = !on;
  $('.skill-view').hidden = on || !powered;
  $('.bar').hidden = on;
  if (powered) slot.setAttribute('aria-expanded', String(on));
  else slot.removeAttribute('aria-expanded');
  $('.slot span').textContent = on ? '返回技能卡带' : '安装 CLI 工具';
  $('.slot small').textContent = on ? 'BACK' : 'START';
  $('.slot b').textContent = on ? '↩' : '>_';
  $('.keys small').textContent = on ? '切换系统' : '切换技能';
  keys[0].setAttribute('aria-label', on ? '上一个安装版本' : '上一个技能');
  keys[1].setAttribute('aria-label', on ? '下一个安装版本' : '下一个技能');
  if (on) renderSetup(systemIndex);
  else select(current);
}
slot.onclick = () => {
  if (!powered) return; // 游客使用页面现有的 CLI 指南抽屉
  setSetup(setup.hidden);
  if ($('.screen').getBoundingClientRect().top < 0) {
    $('.bezel').scrollIntoView({block:'start'});
  }
};
function select(i) {
  current = i;
  const skill = items[i];
  const name = skill ? skill.display_name : loaded ? '没有匹配的卡带' : '读取卡带…';
  $('h1').textContent = name;
  $('h1').title = name;
  $('h1').classList.toggle('long-name', name.length > 6);
  $('.slug').textContent = skill?.slug || '';
  $('.screen p').textContent = skill ? skill.summary : loaded ? '换个关键词，或清除筛选条件。' : '';
  $('.counter').textContent = skill ? String(i+1).padStart(2,'0') + ' / ' +
    String(items.length).padStart(2,'0') : '';
  $('.counter').dataset.category = skill?.category_name || '';
  const link = $('.screen-detail');
  link.hidden = !skill || !onlineMode;
  if (skill) link.href = 'skill.html?public_id=' + encodeURIComponent(skill.public_id);
  const valid = skill && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(skill.slug || '');
  $('.cmd code').textContent = valid ? 'skillctl skill install ' + skill.slug : '暂无安装命令';
  $('#copy').disabled = !valid;
  keys[2].disabled = powered && !valid;
  keys[0].disabled = keys[1].disabled = powered && items.length < 2;
  $('#copy').textContent = '复制命令';
  document.querySelectorAll('.insert-cart').forEach((button, index) => {
    const active = powered && index === i;
    button.setAttribute('aria-pressed', String(active));
    button.closest('article').classList.toggle('selected', active);
  });
  if (!setup.hidden) renderSetup(systemIndex);
  draw(0);
}
function load(list, online, requireLogin) {
  const id = items[current]?.public_id;
  items = list;
  loaded = true;
  onlineMode = online;
  $('.station').textContent = online ? 'SKILL MARKET' : '示例数据';
  document.querySelectorAll('.insert-cart').forEach((button, i) => {
    button.style.backgroundColor = colors[i % colors.length];
    sprite(button.querySelector('canvas').getContext('2d'), i, 2, 3, 1);
    const insert = () => {
      const index = items.findIndex(item => item.public_id === list[i].public_id);
      if (index < 0) return;
      if (!setup.hidden) setSetup(false);
      select(index);
      if ($('.screen').getBoundingClientRect().top < 0) {
        $('.screen').scrollIntoView({block:'center'});
      }
    };
    button.onclick = () => powered ? insert() : requireLogin('登录后即可载入卡带。', insert);
  });
  select(Math.max(0, list.findIndex(item => item.public_id === id)));
}
async function copy() {
  if (!powered) return $('.start-game').click();
  const code = setup.hidden ? $('.cmd code') : $('.setup-code');
  try {
    await navigator.clipboard.writeText(code.textContent);
    $('#copy').textContent = '已复制 ✓';
  } catch {
    const r = document.createRange();
    r.selectNodeContents(code);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    $('#copy').textContent = '请手动复制';
  }
  clearTimeout(timer);
  timer = setTimeout(() => $('#copy').textContent = setup.hidden ? '复制命令' : '复制安装命令', 2000);
}
$('#copy').onclick = keys[2].onclick = copy;
function shift(delta) {
  if (!powered) return $('.start-game').click();
  if (!setup.hidden) renderSetup((systemIndex + delta + systems.length) % systems.length);
  else if (items.length) select((current + delta + items.length) % items.length);
}
keys[0].onclick = () => shift(-1);
keys[1].onclick = () => shift(1);
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.isComposing || e.metaKey || e.altKey || e.ctrlKey ||
      e.target.closest('input,textarea,select,[contenteditable],[role="tablist"]') ||
      document.querySelector('dialog[open],.modal:not([hidden]),.side-drawer:not([hidden]),.why-panel:not([hidden])') ||
      $('.screen').getBoundingClientRect().bottom < 0) return;
  if (e.key === 'Escape' && !setup.hidden) {
    setSetup(false);
    slot.focus({preventScroll:true});
    return;
  }
  const b = keys[['arrowleft','arrowright','a'].indexOf(e.key.toLowerCase())];
  if (!b || b.disabled) return;
  e.preventDefault();
  b.click();
  b.classList.add('pressed');
  setTimeout(() => b.classList.remove('pressed'), 140);
});

// 灯先响应，画面在熄屏的瞬间切换。连续登录/退出时取消上一次切换。
function setPower(on) {
  if (powered === on) return;
  const transition = powered !== undefined && !motion.matches && visible && picture.animate;
  powered = on;
  picture.getAnimations?.().forEach(animation => animation.cancel());
  picture.closest('.machine').classList.toggle('powered', on);
  $('#power-status').textContent = on ? '已启动' : '待机';
  slot.toggleAttribute('data-open-cli', !on);
  slot.setAttribute('aria-controls', on ? 'cli-setup' : 'cli-drawer');
  if (on) slot.removeAttribute('aria-haspopup');
  else slot.setAttribute('aria-haspopup', 'dialog');
  clearTimeout(timer);

  function switchPicture() {
    picture.inert = false;
    picture.classList.toggle('live', on);
    standby.hidden = on;
    $('.cmd').hidden = !on;
    $('.standby-info').hidden = on;
    setSetup(false);
  }
  if (!transition) {
    switchPicture();
    return;
  }

  picture.inert = true;
  const line = {transform:'scale(1, .009)', filter:'brightness(0) invert(1)', opacity:1};
  const dot = {...line, transform:'scale(.015, .009)', opacity:0};
  const normal = {transform:'none', filter:'none', opacity:1};
  const exit = on
    ? [normal, {transform:'translateX(-1%)', filter:'brightness(1.5)'}, {opacity:.55}, normal, {opacity:0}]
    : [normal, {...line, offset:.55}, dot];
  const enter = on
    ? [dot, {...line, offset:.32}, {transform:'scale(1, .04)', filter:'brightness(4)', offset:.46},
       {transform:'scale(1, 1.03)', filter:'brightness(1.45)', offset:.8}, normal]
    : [{opacity:0}, normal];
  const fade = picture.animate(exit, {duration:on ? 220 : 460, easing:'ease-in', fill:'forwards'});
  fade.onfinish = () => {
    fade.cancel();
    if (powered !== on) return;
    switchPicture();
    if (!motion.matches) picture.animate(enter, {duration:on ? 950 : 260, easing:'ease-out'});
  };
}
return { load, filters, setPower };
})();
