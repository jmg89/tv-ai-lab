/* Conservative, chart-only drawing suggestions. Never edits manual drawings. */
(function(root){
'use strict';
const steps={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
function q(a,p){
  const b=a.slice().sort((x,y)=>x-y),i=(b.length-1)*p,j=Math.floor(i);
  return b[j]+(b[Math.min(j+1,b.length-1)]-b[j])*(i-j);
}
function pivots(a,key,sign,r=3){
  const out=[];
  for(let i=r;i<a.length-r;i++){
    const pool=a.slice(i-r,i+r+1).filter((_,j)=>j!==r);
    const x=a[i][key];
    if(pool.every(b=>sign*(x-b[key])>=0)&&pool.some(b=>sign*(x-b[key])>0))out.push({i,t:a[i].t,p:x});
  }
  return out;
}
function zone(points,atr,reference,side){
  const clusters=[];
  for(const p of points.slice().sort((a,b)=>a.p-b.p)){
    const last=clusters.at(-1);
    if(last&&p.p-last.mid<=atr*.8){
      last.p.push(p);last.mid=q(last.p.map(x=>x.p),.5);
    }else clusters.push({mid:p.p,p:[p]});
  }
  return clusters.filter(x=>x.p.length>=2&&side*(x.mid-reference)>.1*atr)
      .map(x=>({touches:x.p.length,lo:x.p[0].p-.22*atr,hi:x.p.at(-1).p+.22*atr,mid:x.mid,from:Math.min(...x.p.map(r=>r.t))}))
      .filter(x=>side>0?x.lo>reference:x.hi<reference)
      .sort((a,b)=>Math.abs(a.mid-reference)-Math.abs(b.mid-reference)||b.touches-a.touches)[0]||null;
}
function slope(points){
  const s=[];
  for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
    const d=points[j].i-points[i].i;
    if(d>=4)s.push((points[j].p-points[i].p)/d);
  }
  return s.length?q(s,.5):null;
}
function analyze(rows,{tf,crypto,now=Date.now()}){
  const step=steps[tf];
  if(!step)throw Error('시간봉을 선택하세요.');
  let a=(crypto?rows.filter(b=>b.t+step<=now):rows.slice(0,-1)).slice(-110);
  if(crypto) {
    let begin=0;
    for(let i=1;i<a.length;i++)if(a[i].t-a[i-1].t!==step)begin=i;
    a=a.slice(begin);
  }
  if(a.length<24||a.some(b=>![b.t,b.h,b.l,b.c].every(Number.isFinite)||b.c<=0||b.h<b.l))
    throw Error('연속으로 마감된 봉이 최소 24개 필요해요.');
  const ref=a.at(-1).c,last=a.at(-1).t;
  const atr=Math.max(q(a.slice(1).map((b,i)=>Math.max(b.h-b.l,Math.abs(b.h-a[i].c),Math.abs(b.l-a[i].c))),.5),ref*.0001);
  const low=pivots(a,'l',-1),high=pivots(a,'h',1);
  const support=zone(low,atr,ref,-1),resistance=zone(high,atr,ref,1);
  const offset=Math.max(0,a.length-60), trend=a.slice(offset);
  const centerSlope=slope(trend.map((b,i)=>({i,p:b.c})))||0;
  const dist=centerSlope*(trend.length-1), name=Math.abs(dist)<atr*.85?'횡보':dist>0?'상승':'하락';
  const residualLo=q(trend.map((x,i)=>x.l-centerSlope*i),.13);
  const residualHi=q(trend.map((x,i)=>x.h-centerSlope*i),.87);
  const mid=(residualHi+residualLo)/2;
  const line=(s,b,i,j)=>[{t:a[i].t,price:b+s*i},{t:a[j].t,price:b+s*j}];
  const channel={name,lo:line(centerSlope,residualLo-centerSlope*offset,offset,a.length-1),
    hi:line(centerSlope,residualHi-centerSlope*offset,offset,a.length-1)};
  const p=(name==='상승'?low:name==='하락'?high:[]).filter(x=>x.i>=offset).slice(-6);
  const ps=slope(p);
  const pivotLine=p.length>=2&&ps!==null&&Math.sign(ps)===Math.sign(centerSlope)&&Math.abs(ps-centerSlope)*(trend.length-1)<3*atr;
  const trendLine=pivotLine
    ? line(ps,q(p.map(x=>x.p-ps*x.i),.5),p[0].i,a.length-1)
    : line(centerSlope,mid-centerSlope*offset,offset,a.length-1);
  return {bars:a.length,first:a[0].t,last,support,resistance,trendLine,pivotLine,channel,atr};
}
root.LabAutoDraw={analyze};
if(typeof module!=='undefined')module.exports={analyze};
})(globalThis);

let autoDrawVisible=false,autoDrawCache=null;
function updateAutoDraw(){
  const label=$('autoDrawStatus'), btn=$('autoDraw');
  btn.setAttribute('aria-pressed',String(autoDrawVisible));
  if(!autoDrawVisible){label.textContent='';return null;}
  const candles=current?.data?.[tf];
  if(!candles?.length){label.textContent='먼저 시세를 불러오거나 저장된 차트를 선택하세요.';return null;}
  const key=[current.id,tf,candles.length,candles.at(-1).t,candles.at(-1).c,Math.floor(Date.now()/60000)].join(':');
  if(autoDrawCache?.key!==key){
    try {autoDrawCache={key,value:LabAutoDraw.analyze(candles,{tf,crypto:current.market==='crypto'})};}
    catch(e){autoDrawCache={key,error:e.message};}
  }
  const r=autoDrawCache.value;
  if(!r){label.textContent=autoDrawCache.error;return null;}
  const describe=v=>v?fmt(v.lo)+'~'+fmt(v.hi)+' ('+v.touches+'회)':'반복 확인 없음';
  label.textContent=NAMES[tf]+' · 마감 봉 '+r.bars+'개 · 지지 '+describe(r.support)+' · 저항 '+describe(r.resistance)+
    ' · '+r.channel.name+' 채널 · '+(r.pivotLine?'전환점 추세선':'채널 중심선')+'. 표시된 구간은 과거 움직임에 따른 후보예요.';
  return r;
}
function paintAutoDraw(ctx){
  const r=updateAutoDraw(),p=chartProjection;if(!r||!p)return;
  ctx.save();ctx.beginPath();ctx.rect(p.left,p.top,p.right-p.left,p.bottom-p.top);ctx.clip();
  const point=a=>screenAnchor(a,p);
  const line=(l,color,dash,w)=>{const a=point(l[0]),b=point(l[1]);if(!a||!b)return;ctx.beginPath();ctx.setLineDash(dash);ctx.strokeStyle=color;ctx.lineWidth=w;ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();};
  for(const [zone,kind,c] of [[r.support,'지지','#2ed6a1'],[r.resistance,'저항','#ff748b']]){
    if(!zone)continue;
    const top=point({t:zone.from,price:zone.hi}),end=point({t:r.last,price:zone.lo});
    if(!top||!end)continue;
    ctx.globalAlpha=.2;ctx.fillStyle=c;ctx.fillRect(top.x,top.y,end.x-top.x+10,end.y-top.y);ctx.globalAlpha=1;
    const yy=Math.max(p.top+13,Math.min(p.bottom-7,top.y+12));
    if(top.y<=p.bottom&&end.y>=p.top){ctx.fillStyle=c;ctx.font='12px sans-serif';ctx.fillText(kind,Math.max(p.left+4,Math.min(p.right-32,end.x-27)),yy);}
  }
  line(r.channel.hi,'#b19bff',[5,5],1.4);line(r.channel.lo,'#b19bff',[5,5],1.4);line(r.trendLine,'#ffd07a',[],2);
  ctx.restore();
}
