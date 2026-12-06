const fs=require('node:fs'),zlib=require('node:zlib'),F=require('../forecast-core.js');
const b=zlib.gunzipSync(fs.readFileSync('fractal-btc-v2.bin')), rows=F.decode(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
const {series,start,end}=JSON.parse(fs.readFileSync(process.argv[2]));
const pool=rows.filter(r=>r.t+24*F.H<=start),out={trainBefore:new Date(start).toISOString(),end:new Date(end).toISOString(),analogs:pool.length,byHours:{}};
for(const h of F.HORIZONS){
 const base=pool.reduce((n,r)=>n+(r.path[h-1]>0?1:r.path[h-1]===0?.5:0),0)/pool.length;
 let n=0, brier=0, bb=0, mae=0, bm=0, score=0, hits=0;
 for(let at=start;at+h*F.H<=end;at+=h*F.H){
  const sub={};
  for(const [tf,step] of Object.entries(F.TFS)){
   const a=series[tf],idx=Math.floor((at-a[0].t)/step);
   sub[tf]=a.slice(Math.max(0,idx-50),Math.min(a.length,idx+h+1));
  }
  const r=F.forecast(pool,sub,at,[],h,F.MODEL2),e=F.evaluate(r,sub['1h']);
  n++; brier+=e.brier;bb+=(base-(e.actual>0?1:0))**2;mae+=e.mae;bm+=e.baseline;
  if(e.status!=='보류'){score++;hits+=e.status==='적중';}
 }
 out.byHours[h]={nonoverlap:n,brier:brier/n,baselineBrier:bb/n,pathMaePercent:mae/n,flatPriceMaePercent:bm/n,calls:score,hits};
}
console.log(JSON.stringify(out,null,2));
