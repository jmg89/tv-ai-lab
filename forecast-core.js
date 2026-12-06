/* BTCUSDT Binance spot; experimental analog search, not a trading signal. */
(function (root) {
'use strict';
const H=3600000, P=H/4, END=Date.UTC(2026,0,1), TFS={'15m':P,'1h':H,'4h':4*H,'1d':24*H};
const MODEL='btc-analog-v1', MODEL2='btc-analog-v2', HORIZONS=[6,12,24], COUNT=36, EPS=.001;
const hoursOf=r=>r.hours??6;
const key=(at,hours,model=MODEL2)=>model+':'+at+(model===MODEL2?':'+hours:'');
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const median=a=>quantile(a,.5);
function quantile(a,q){const s=a.slice().sort((x,y)=>x-y), v=(s.length-1)*q, i=Math.floor(v);return s[i]+(s[Math.min(i+1,s.length-1)]-s[i])*(v-i);}
function decode(buf){
  const d=new DataView(buf), rows=[];
  if(d.byteLength<8||![0x464c4231,0x464c4232].includes(d.getUint32(0,false)))throw Error('프랙탈 자료 형식이 올바르지 않습니다.');
  const total=d.getUint32(4,true), hours=d.getUint32(0,false)===0x464c4232?24:6, stride=50+2*hours;
  if(total<100||d.byteLength!==8+stride*total)throw Error('프랙탈 자료가 손상됐습니다.');
  for(let i=0,at=8;i<total;i++,at+=stride){
    const t=d.getUint32(at,true)*60000,vol=d.getUint16(at+4,true)/10;
    rows.push({t,vol,features:Array.from({length:44},(_,j)=>d.getInt8(at+6+j)),path:Array.from({length:hours},(_,j)=>d.getInt16(at+50+j*2,true)/100)});
  }
  return rows;
}
function closes(bars,step,at,n){
  const boundary=Math.floor(at/step)*step;
  if(!Array.isArray(bars))throw Error('필요한 시간봉을 불러오지 못했습니다.');
  const seq=bars.filter(b=>b.t+step<=boundary).slice(-n);
  if(seq.length!==n||seq.some((b,i)=>b.t!==boundary-(n-i)*step||!(b.c>0)||!Number.isFinite(b.c)))
    throw Error('마감 봉의 빈 구간이 있어 계산하지 않았습니다.');
  return seq;
}
function features(series,at) {
  const v=[];
  for(const [tf,step] of Object.entries(TFS)){
    const a=closes(series[tf],step,at,12).map(x=>Math.log(x.c));
    const r=a.map(x=>x-a[0]), scale=Math.sqrt(mean(r.map(x=>x*x)));
    v.push(...r.slice(1).map(x=>Math.max(-127,Math.min(127,Math.floor((scale>1e-12?x/scale:x)*24+.5)))));
  }
  const hour=closes(series['1h'],H,at,25), x=hour.map(b=>Math.log(b.c)), vol=Math.max(4,Math.sqrt(mean(x.slice(1).map((p,i)=>(p-x[i])**2)))*10000);
  return {features:v,vol,reference:hour[24].c,history:hour.slice(-8)};
}
function distance(a,b){
  let sum=0;
  for(let j=0;j<44;j++)sum+=(a.features[j]-b.features[j])**2;
  return sum/(44*24**2)+.12*Math.log(a.vol/b.vol)**2;
}
function match(rows, f, at, reviews=[],hours=6){
  if(!HORIZONS.includes(hours))throw Error('지원하지 않는 전망 시간입니다.');
  const eligible=rows.filter(r=>r.path.length>=hours&&r.t+hours*H<=at);
  if(eligible.length<COUNT)throw Error('비교할 과거 사례가 부족합니다.');
  const best=eligible.map(r=>({r,d:distance(f,r)})).sort((x,y)=>x.d-y.d||x.r.t-y.r.t).slice(0,COUNT);
  const recent=[];
  for(const r of reviews.filter(r=>[MODEL,MODEL2].includes(r.model)&&hoursOf(r)===hours&&r.at+hours*H<=at&&r.review&&r.review.candles?.length===hours).sort((x,y)=>x.at-y.at)){
    if(recent.length&&r.at<recent.at(-1).t+hours*H) continue;
    const path=r.review.candles.map(b=>Math.log(b.c/r.reference)*10000/r.vol);
    if(path.every(Number.isFinite))recent.push({t:r.at,vol:r.vol,features:r.features,path});
  }
  const extra=recent.length>=12?recent.map(r=>({r,d:distance(f,r)})).filter(v=>v.d<=best.at(-1).d).sort((x,y)=>x.d-y.d).slice(0,4):[];
  const selected=best.slice(0,COUNT-extra.length).concat(extra);
  const longs=selected.reduce((n,x)=>n+(x.r.path[hours-1]>0?1:x.r.path[hours-1]===0?.5:0),0);
  const share=longs/selected.length;
  const paths=Array.from({length:hours},(_,i)=>{
    const a=selected.map(x=>x.r.path[i]);
    return {t:at+(i+1)*H,low:f.reference*Math.exp(quantile(a,.2)*f.vol/10000),
      mid:f.reference*Math.exp(median(a)*f.vol/10000),high:f.reference*Math.exp(quantile(a,.8)*f.vol/10000)};
  });
  const change=paths.at(-1).mid/f.reference-1;
  const direction=share>=.6&&change>=EPS?'long':share<=.4&&change<=-EPS?'short':'neutral';
  return {direction,share,paths,neighbors:best.slice(0,4).map(x=>x.r.t),fitted:recent.length,adapted:extra.length,historyCount:eligible.length};
}
function forecast(rows,series,at,stash,hours=6,model=MODEL){
  const f=features(series,at);
  return {id:key(at,hours,model),model,symbol:'BTCUSDT',market:'binance-spot',at,end:at+hours*H,hours,
    ...f,...match(rows,f,at,stash,hours)};
}
function evaluate(r, bars) {
  const hours=hoursOf(r);
  if(!HORIZONS.includes(hours)||r.paths?.length!==hours)throw Error('저장된 전망 기간이 올바르지 않습니다.');
  const expected=Array.from({length:hours},(_,i)=>r.at+i*H);
  const by=new Map(bars.map(b=>[b.t,b]));
  const candles=expected.map(t=>by.get(t));
  if(candles.some(b=>!b||![b.o,b.h,b.l,b.c].every(p=>Number.isFinite(p)&&p>0)||b.h<Math.max(b.o,b.c)||b.l>Math.min(b.o,b.c)))
    throw Error('해당 '+hours+'시간의 마감 캔들이 모두 확보되지 않았습니다.');
  const errors=candles.map((x,i)=>(x.c-r.paths[i].mid)/r.reference*100);
  const actual=(candles[hours-1].c/r.reference-1), neutral=Math.abs(actual)<EPS;
  const direction=neutral?'flat':actual>0?'long':'short';
  const status=neutral||r.direction==='neutral'?'보류':r.direction===direction?'적중':'실패';
  const inBand=candles.reduce((n,b,i)=>n+(b.c>=r.paths[i].low&&b.c<=r.paths[i].high?1:0),0);
  const maxIndex=errors.reduce((k,x,i)=>Math.abs(x)>Math.abs(errors[k])?i:k,0);
  const mae=mean(errors.map(Math.abs));
  const baseline=mean(candles.map(b=>Math.abs(b.c/r.reference-1)*100));
  const outside=candles[hours-1].c>r.paths[hours-1].high?'위':candles[hours-1].c<r.paths[hours-1].low?'아래':null;
  const clues=[];
  if(status==='실패')clues.push('최종 방향이 유사 사례의 다수 방향과 반대로 움직였어요.');
  clues.push('기준 시각 '+(maxIndex+1)+'시간 뒤 오차가 가장 컸어요. 실제 종가가 예상선보다 '+Math.abs(errors[maxIndex]).toFixed(2)+'%p '+(errors[maxIndex]>=0?'높았어요.':'낮았어요.'));
  if(outside)clues.push('마지막 종가는 유사 사례 범위 '+outside+'로 벗어났어요.');
  if(mae>baseline)clues.push('이번에는 가격이 그대로라고 보는 기준선이 예상 경로보다 가까웠어요.');
  return {candles,errors,actual,direction,status,inBand,maxIndex,mae,baseline,clues,
    brier:(r.share-(actual>0?1:0))**2, checkedAt:Date.now()};
}
function merge(a,b){
  const map=new Map();
  for(const r of [...a,...b]){
    if(!r||![MODEL,MODEL2].includes(r.model)||!HORIZONS.includes(hoursOf(r))||(r.model===MODEL&&hoursOf(r)!==6)||r.id!==key(r.at,hoursOf(r),r.model)||!Array.isArray(r.features)||r.features.length!==44||!Array.isArray(r.paths)||r.paths.length!==hoursOf(r)||r.end!==r.at+hoursOf(r)*H)continue;
    const old=map.get(r.id);
    if(!old||(!old.review&&r.review))map.set(r.id,r);
  }
  return [...map.values()].sort((x,y)=>y.at-x.at||hoursOf(x)-hoursOf(y)||x.model.localeCompare(y.model));
}
const api={H,P,END,MODEL,MODEL2,HORIZONS,hoursOf,key,TFS,decode,features,distance,match,forecast,evaluate,merge};
root.LabFractal=api;
if(typeof module!=='undefined')module.exports=api;
})(globalThis);
