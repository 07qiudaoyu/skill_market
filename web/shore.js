// 以低分辨率绘制海面和灯塔，随窗口重新排布两岸，给搜索留出中央区域。
(() => {
  const canvas = document.getElementById('shore');
  const c = canvas.getContext('2d');
  function paint() {
    const h = 148;
    const w = Math.round(h * canvas.clientWidth / canvas.clientHeight);
    if (!w) return;
    canvas.width = w;
    canvas.height = h;
    let seed = 107;
    const rnd = limit => (seed = seed * 16807 % 2147483647) % limit;
    function box(x,y,a,b,color) {
      c.fillStyle = color;
      c.fillRect(Math.round(x),Math.round(y),Math.ceil(a),Math.ceil(b));
    }
    function gradient(y, height, stops) {
      const g = c.createLinearGradient(0,y,0,y+height);
      stops.forEach(([at,color]) => g.addColorStop(at,color));
      box(0,y,w,height,g);
    }
    function light(x,y,r,color) {
      const g = c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,color); g.addColorStop(1,'transparent');
      box(x-r,y-r,2*r,2*r,g);
    }
    const sea = 114;
    gradient(0,sea,[[0,'#141930'],[.33,'#282c54'],[.68,'#625586'],[.87,'#bf737f'],[1,'#ffa475']]);
    for (let i=0;i<w*.41;i++) {
      const x=rnd(w), y=2+rnd(82);
      box(x,y,1,1,['#f9ddd2','#9686b8','#53618b'][rnd(3)]);
      if (i%21===0) {
        box(x-1,y,3,1,'#d6b4c2');
        box(x,y-1,1,3,'#fff0c0');
      }
    }
    const small = w<315;
    const sx = Math.round(w*(small ? .19 : .123)), sy=small?103:94, radius=small?10:15;
    light(sx,sy,58,'#ff8a5099');
    for(let i=-radius;i<=radius;i++){
      const dx=Math.round(Math.sqrt(radius*radius-i*i));
      box(sx-dx,sy+i,dx*2+1,1,i<2?'#ffe2a0':i<8?'#ffb56f':'#f38b66');
    }
    for(let i=0;i<65;i++){
      const x=rnd(w), y=50+rnd(58);
      if (x>w*.24 && x<w*.76) continue;
      const color=y<85?'#9d80aa72':'#f6a18085';
      box(x,y,rnd(26)+3,1,color);
      if(i%3===1) box(x+5,y-1,8,1,color);
    }
    const ridge=(i,k)=>Math.sin(i*.17+k)*1.6+Math.cos(i*.047+k)*3.6+Math.cos(i*.35-k)*.7;
    for(let x=0;x<w;x++) {
      const y=107+ridge(x,0)+Math.sin(x*.025)*4;
      box(x,y,1,sea-y,'#86547c');
      const z=110+ridge(x,12)+Math.sin(x*.1)*1.4;
      box(x,z,1,sea-z,'#544671');
    }
    gradient(sea,h-sea,[[0,'#cc7c83'],[.14,'#795688'],[.44,'#454574'],[1,'#1d2945']]);
    for(let i=0;i<w*1.15;i++) {
      const x=rnd(w), y=rnd(h-sea), d=Math.abs(x-sx);
      box(x,sea+y,1+rnd(6),1,d<6+y*.5?(y<12?'#ffc275':'#dc8a74'):['#352f5b77','#fd979144','#8d7db033'][rnd(3)]);
    }
    const ink='#10182c', shade='#232541';
    function pine(x,y,size,color){
      box(x,y-size,1,size,color);
      for(let n=1;n<size-2;n++) {
        const d = Math.floor(n*.22*(1+(n%4)*.13));
        box(x-d,y-size+n,1+2*d,1,color);
      }
    }
    // 两岸的剪影
    for(const dir of [-1,1]){
      const width=Math.min(w*(small ? .22 : .29),132);
      for(let i=0;i<width;i++){
        const x = dir===1?i:w-i-1;
        const y = 84+i/width*46+ridge(i,dir*52);
        if(y<118) box(x,y,1,118-y,shade);
        if(i%3===0 && y<111) pine(x,y+1,5+rnd(15),shade);
      }
    }
    const towerX=Math.round(w*(small ? .85 : .887)), towerY=small?121:108;
    light(towerX,towerY-(small?20:28),25,'#ffb96842');
    for(let i=0;i<63;i++) {
      c.globalAlpha=(1-i/63)*.26;
      box(towerX-i-3,towerY-(small?20:29)-i*.09,1,2+i*.2,'#ffdf98');
    }
    c.globalAlpha=1;
    c.save(); c.translate(towerX,towerY);
    if(small)c.scale(.7,.7);
    box(-5,-25,11,27,ink); box(-4,-24,9,24,'#ac6461');
    box(-3,-24,5,24,'#ffe0ad'); box(-3,-18,8,5,'#dc604b');
    box(-3,-18,5,5,'#ff885c'); box(-1,-22,2,3,ink);
    box(-1,-10,2,3,ink); box(-1,-4,3,5,ink);
    box(-6,-32,13,3,ink); box(-4,-34,9,2,ink); box(-2,-35,5,1,ink); box(0,-39,1,5,ink);
    box(-4,-29,9,5,ink); box(-3,-29,7,4,'#ffe588'); box(-2,-28,4,3,'#fff7c9');
    box(-6,-25,13,2,ink);box(9,-6,10,8,'#955657');box(10,-4,2,2,'#ffc074');
    box(6,-8,15,2,ink);box(8,-10,11,2,ink);box(11,-12,6,2,ink);
    c.restore();
    for(let i=0;i<w*.23;i++) {
      const x=w-i-1, y=Math.round(towerY-1+Math.max(0,(i-w*.12)*.52)+ridge(i,0)*.45);
      if(y<126) box(x,y,1,126-y,ink);
      if(i<w*.068 && i%4===1) pine(x,y+1,9+rnd(16),ink);
    }
    for(let i=0;i<w;i++) {
      const d=Math.min(i,w-i);
      const y=108+d*Math.max(.29,46/(w*.27))+ridge(i,3);
      if(d<w*.27 && y<h)box(i,y,1,h-y,ink);
      if(i%5===0 && d<Math.min(w*.076,45))pine(i,y+1,8+rnd(36),ink);
    }
    // 远处的海鸥与帆船
    for (const [x,y] of [[sx+10,65],[sx+20,61],[sx+28,70]]) {
      box(x-2,y,2,1,ink);box(x,y+1,1,1,ink);box(x+1,y,2,1,ink);
    }
    if(!small) {
      const x = sx+38;
      box(x,124,15,1,ink);box(x+2,125,11,2,ink);box(x+6,112,1,12,ink);
      for(let i=0;i<10;i++)box(x+5-i*.45,113+i,1+i*.45,1,'#ffce99');
      box(x+3,128,9,1,'#232541');
    }
    const mask=c.createLinearGradient(0,0,w,0);
    for(const [at,a] of [[0,0],[.13,0],[.32,.56],[.5,.7],[.68,.56],[.87,0],[1,0]]) mask.addColorStop(at,'rgba(14,19,42,'+a+')');
    box(0,0,w,h,mask);
  }
  new ResizeObserver(paint).observe(canvas);
})();
