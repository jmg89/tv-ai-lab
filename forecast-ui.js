/* The local journal is independent of the eight chart snapshots.
 * Best-effort recent backup rides on an existing BTC chart, never a new chart slot. */
'use strict';
let journalEntries=[],journalSelected=null,knownArchive=null,frBusy=false,frReviewBusy=false,frReady=null,frRemoteTimer=0,frChosen=6;
const frNames={long:'롱 우세',short:'숏 우세',neutral:'방향 보류',flat:'횡보'};
const frText=(id,s)=>$(id).textContent=s;
const frDate=t=>new Date(t).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const frPc=x=>(x>=0?'+':'')+(x*100).toFixed(2)+'%';
const frFresh=t=>Math.floor(Date.now()/LabFractal.H)*LabFractal.H===t;
const frSupported=()=> $('market').value==='crypto'&&$('exchange').value==='binance'&&$('symbol').value.trim().toUpperCase()==='BTCUSDT';
async function frLoadArchive(){
  if(!knownArchive)knownArchive=(async()=>{
    const response=await fetch('./fractal-btc-v2.bin');
    if(!response.ok)throw Error('과거 패턴 파일을 불러오지 못했습니다 (HTTP '+response.status+').');
    if(typeof DecompressionStream!=='function')throw Error('이 브라우저는 패턴 압축 형식을 지원하지 않습니다. 브라우저를 업데이트해 주세요.');
    return LabFractal.decode(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  })().catch(e=>{knownArchive=null;throw e;});
  return knownArchive;
}
async function frRead(){journalEntries=LabFractal.merge(await all('forecast'),journalEntries);return journalEntries;}
async function frAccept(records){
  const old=new Map(journalEntries.map(r=>[r.id,r]));
  journalEntries=LabFractal.merge(journalEntries,records);
  for(const r of journalEntries)if(old.get(r.id)!==r)await localPut('forecast',r);
}
async function frIngest(charts){
  await frRead();
  await frAccept((charts||[]).flatMap(c=>Array.isArray(c.fractalJournal)?c.fractalJournal:[]));
  frRender();
}
function frPublishSoon(){
  clearTimeout(frRemoteTimer);
  frRemoteTimer=setTimeout(frReplicate,450);
}
async function frReplicate(){
  if(!syncPassword||!journalEntries.length)return;
  if(syncBusy){frPublishSoon();return;}
  syncBusy=true;
  try{
    const remote=await syncRequest({action:'pull'});
    const charts=remote.records||[];
    await frIngest(charts);
    const chart=charts.find(c=>c.sym==='BTCUSDT'&&c.market==='crypto'&&c.exchange==='binance');
    if(!chart){frText('frSync','이 기기에 저장됨 · BTCUSDT 저장 차트가 없어서 서버 백업은 하지 못했어요.');return;}
    const subset=journalEntries.slice(0,48);
    const present=new Map((chart.fractalJournal||[]).map(x=>[x.id,x]));
    if(!subset.every(x=>present.has(x.id)&&(!x.review||present.get(x.id).review))){
      await syncRequest({action:'save_record',record:{...chart,fractalJournal:subset}});
      const confirmed=await syncRequest({action:'pull'});
      const check=(confirmed.records||[]).find(x=>x.id===chart.id);
      const checkMap=new Map((check?.fractalJournal||[]).map(x=>[x.id,x]));
      if(!subset.every(x=>checkMap.has(x.id)&&(!x.review||checkMap.get(x.id).review)))throw Error('서버에서 복기 자료가 확인되지 않았습니다.');
      await localPut('records',check);
      if(current?.id===chart.id)current.fractalJournal=check.fractalJournal;
    }
    frText('frSync','이 기기에 저장됨 · 최근 복기 기록 서버 백업 확인');
  }catch(e){frText('frSync','이 기기에 저장됨 · 서버 백업은 확인되지 않았어요.');}
  finally{syncBusy=false;}
}
async function frForecast(){
  await frReady;
  if(frBusy)return null;
  const btn=$('frGo');
  if(!frSupported()){frText('frStatus','프랙탈 예측은 BTCUSDT 바이낸스 현물만 지원해요. 다른 종목은 아래 차트에서 계속 볼 수 있어요.');return null;}
  frBusy=true;btn.disabled=true;frText('frStatus','최신 마감 봉과 닮은 과거 구간을 찾는 중…');
  try{
    const at=Math.floor(Date.now()/LabFractal.H)*LabFractal.H;
    await frRead();
    const missing=LabFractal.HORIZONS.filter(h=>!journalEntries.some(x=>x.at===at&&LabFractal.hoursOf(x)===h));
    if(missing.length){
      const tfs=Object.keys(LabFractal.TFS);
      const vals=await Promise.all([frLoadArchive(),...tfs.map(t=>binance('BTCUSDT',t,50,'binance'))]);
      if(!frFresh(at))throw Error('새 1시간봉이 마감됐어요. 다시 눌러 최신 봉으로 계산해 주세요.');
      const series=Object.fromEntries(tfs.map((t,i)=>[t,vals[i+1]]));
      const rows=missing.map(h=>({...LabFractal.forecast(vals[0],series,at,journalEntries,h,LabFractal.MODEL2),createdAt:Date.now()}));
      await frAccept(rows);
    }
    frText('frStatus','최초 결과를 이 기기에 저장했어요. 같은 시각의 예측은 덮어쓰지 않아요.');
    frShow('forecast');frRender();frPublishSoon();
    return journalEntries.find(x=>x.at===at&&LabFractal.hoursOf(x)===frChosen);
  }catch(e){frText('frStatus','예측하지 못했어요: '+e.message);return null;}
  finally{frBusy=false;btn.disabled=false;}
}
async function frUpdateReviews() {
  await frReady;
  if(frReviewBusy)return false;
  await frRead();
  const todo=journalEntries.filter(r=>!r.review&&r.end+6000<=Date.now()).slice(0,5);
  if(!todo.length){frText('frReviewStatus','아직 새로 비교할 마감 기록이 없어요.');return true;}
  frReviewBusy=true;$('frRefresh').disabled=true;frText('frReviewStatus','기록의 종료 시각에 맞춰 실제 마감 봉을 확인하는 중…');
  try{
    let done=0,errors=[];
    for(const r of todo){
      try{
        const u=new URL('https://data-api.binance.vision/api/v3/klines');
        u.search=new URLSearchParams({symbol:'BTCUSDT',interval:'1h',startTime:r.at,endTime:r.end-1,limit:LabFractal.hoursOf(r)});
        const rsp=await fetch(u,{cache:'no-store'});
        if(!rsp.ok)throw Error('시세 HTTP '+rsp.status);
        const b=normBin(await rsp.json());
        const updated={...r,review:LabFractal.evaluate(r,b)};
        await frAccept([updated]);done++;
      }catch(e){errors.push(e.message);}
    }
    frRender();if(done)frPublishSoon();
    frText('frReviewStatus',(done?done+'건 비교 완료. ':'')+(errors.length?errors.length+'건은 아직 비교하지 못했어요. '+errors[0]:''));
    return !errors.length;
  }finally{frReviewBusy=false;$('frRefresh').disabled=false;}
}
function frShow(panel){
  const rev=panel==='review';
  $('frPredictPane').hidden=rev;$('frReviewPane').hidden=!rev;
  $('frTabPredict').setAttribute('aria-pressed',String(!rev));$('frTabReview').setAttribute('aria-pressed',String(rev));
  if(rev){frRender();void frUpdateReviews();}
}
function frChart(container,r,result){
  container.replaceChildren();
  const ns='http://www.w3.org/2000/svg', W=660,HH=225, count=LabFractal.hoursOf(r), step=572/Math.max(13,r.history.length+count-1), x=i=>14+i*step;
  const hist=r.history.slice(-8), avg=[r.reference,...r.paths.map(p=>p.mid)], lo=[r.reference,...r.paths.map(p=>p.low)],hi=[r.reference,...r.paths.map(p=>p.high)];
  const all=[...hist,...(result?.candles||[])];
  const min=Math.min(...all.map(b=>b.l),...lo),max=Math.max(...all.map(b=>b.h),...hi);
  const y=v=>165-(v-min)/(max-min||1)*145;
  const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 '+W+' '+HH);svg.setAttribute('role','img');svg.setAttribute('aria-label',result?'예측선과 실제 시간봉 캔들 비교':'시간봉 캔들과 향후 '+count+'시간 예상 경로');
  const item=(tag,attrs,text)=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(text)n.textContent=text;svg.append(n);};
  const checkpoint=hist.length-1;
  const linePoints=a=>a.map((v,i)=>x(checkpoint+i)+','+y(v)).join(' ');
  item('rect',{x:0,y:0,width:W,height:HH,rx:12,fill:'#081321'});
  for(let i=0;i<4;i++){
    const price=min+(max-min)*i/3, py=y(price);
    item('line',{x1:8,x2:600,y1:py,y2:py,stroke:'#223852'});
    item('text',{x:608,y:py+4,fill:'#a6b8d1','font-size':12},fmt(price));
  }
  item('polygon',{points:linePoints(hi)+' '+lo.map((v,i)=>x(checkpoint+i)+','+y(v)).reverse().join(' '),fill:'#6db5ff','fill-opacity':'.17'});
  item('line',{x1:x(checkpoint),x2:x(checkpoint),y1:13,y2:177,stroke:'#647e9e','stroke-dasharray':'3 4'});
  const candles=(bars,start)=>bars.forEach((b,i)=>{
    const px=x(start+i),color=b.c>=b.o?'#2ed6a1':'#ff748b';
    item('line',{x1:px,x2:px,y1:y(b.h),y2:y(b.l),stroke:color,'stroke-width':2});
    item('rect',{x:px-Math.min(5,step*.3),y:Math.min(y(b.c),y(b.o)),width:Math.min(10,step*.6),height:Math.max(2,Math.abs(y(b.c)-y(b.o))),fill:color});
  });
  candles(hist,0);if(result)candles(result.candles,checkpoint+1);
  item('polyline',{points:linePoints(avg),fill:'none',stroke:'#8ec6ff','stroke-width':3,'stroke-dasharray':'7 5'});
  item('text',{x:14,y:200,fill:'#a6b8d1','font-size':14},'실제 · 1시간봉');
  item('text',{x:x(checkpoint)+8,y:200,fill:'#a6b8d1','font-size':14},'기준 시각');
  item('text',{x:x(checkpoint+count)-44,y:200,fill:'#8ec6ff','font-size':14},'+'+count+'시간');
  container.append(svg);
}
function frRender(){
  const latest=journalEntries[0],group=latest?journalEntries.filter(x=>x.at===latest.at):[];
  const byHour=h=>group.find(x=>LabFractal.hoursOf(x)===h&&x.model===LabFractal.MODEL2)||group.find(x=>LabFractal.hoursOf(x)===h);
  const choices=$('frPeriods');
  choices.querySelectorAll('button').forEach(b=>{
    const h=Number(b.dataset.hours), v=byHour(h);
    b.setAttribute('aria-pressed',String(h===frChosen));
    const pct=v?Math.round(v.share*100):null;
    b.querySelector('.longProb').textContent=pct===null?'롱 –':'롱 '+pct+'%';
    b.querySelector('.shortProb').textContent=pct===null?'숏 –':'숏 '+(100-pct)+'%';
    if(latest&&!v)b.setAttribute('aria-label',h+'시간 전망 아직 없음');else b.removeAttribute('aria-label');
  });
  const r=byHour(frChosen);
  $('frForecastGraph').hidden=!r;
  if(r){
    frText('frForecastTitle',frChosen+'시간 · '+frNames[r.direction]);
    frText('frForecastNote',frDate(r.at)+' 기준 → '+frDate(r.end)+' 마감 · 예상 중앙값 '+frPc(r.paths.at(-1).mid/r.reference-1)+(frFresh(r.at)?'':' · 지난 예측'));
    frText('frAdapt',r.adapted?r.adapted+'건의 새 복기 사례를 이번 예측에 참고했어요.':'이번 예측에는 2018~2025년 사례를 사용했어요.');
    frChart($('frForecastPlot'),r);
  }
  const sel=$('frJournal');const shown=journalEntries.slice(0,150); const prev=journalSelected||sel.value;
  sel.replaceChildren();
  for(const x of shown){
    const o=document.createElement('option');o.value=x.id;o.textContent=frDate(x.at)+' · '+LabFractal.hoursOf(x)+'시간 · '+frNames[x.direction]+' · '+(x.review?.status||(Date.now()>=x.end?'비교 대기':'진행 중'));
    sel.append(o);
  }
  sel.hidden=!shown.length;
  if(shown.some(x=>x.id===prev))sel.value=prev;
  const view=shown.find(x=>x.id===sel.value)||shown[0];
  $('frReviewGraph').hidden=!view;
  if(view){
    const a=view.review;
    frText('frReviewTitle',a?LabFractal.hoursOf(view)+'시간 · '+a.status+' · 실제 '+frPc(a.actual):'아직 비교 전 · '+frDate(view.end)+' 마감');
    frText('frMetrics',a?'경로 평균 오차 '+a.mae.toFixed(2)+'%p · 가격 유지 기준 '+a.baseline.toFixed(2)+'%p · 유사 사례 범위 '+a.inBand+'/'+LabFractal.hoursOf(view)+' 봉':'');
    frText('frFeedback',a?a.clues.join(' ')+' 차트에서 확인된 차이이며 시장 원인을 단정하지 않아요.':'예상 경로는 최초 값 그대로 보관돼요.');
    frChart($('frReviewPlot'),view,a);
  }
  // Non-overlapping reviews only. Do not make multiple forecasts of the same move inflate the tally.
  const reviewSeq=[];
  for(const x of journalEntries.filter(x=>x.review&&LabFractal.hoursOf(x)===(view?LabFractal.hoursOf(view):frChosen)).sort((a,b)=>a.at-b.at))if(!reviewSeq.length||x.at>=reviewSeq.at(-1).end)reviewSeq.push(x);
  const scored=reviewSeq.filter(x=>x.review.status!=='보류'),hits=scored.filter(x=>x.review.status==='적중').length;
  frText('frSummary',!shown.length?'예측을 저장하면 여기에 나타나요.':(view?LabFractal.hoursOf(view):frChosen)+'시간 · 겹치지 않는 복기 '+reviewSeq.length+'건 · '+(scored.length?'방향 '+hits+'/'+scored.length+' 적중':'아직 방향을 채점할 기록 없음')+' · '+(reviewSeq.length<12?'복기 학습 대기 '+reviewSeq.length+'/12':'조건이 비슷한 새 복기는 다음 예측에 최대 4건 반영'));
}
function frInit(){
  frReady=(async()=>{await frRead();frRender();})();
  $('frPeriods').querySelectorAll('button').forEach(b=>b.onclick=()=>{frChosen=Number(b.dataset.hours);frRender();});
  $('frGo').onclick=frForecast;$('frRefresh').onclick=()=>frUpdateReviews();$('frJournal').onchange=e=>{journalSelected=e.target.value;frRender();};
  $('frTabPredict').onclick=()=>frShow('forecast');$('frTabReview').onclick=()=>frShow('review');
}
