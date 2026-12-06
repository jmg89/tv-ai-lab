/* Replay a calendar year with only earlier analogs. Reads a public-candle fixture from argv. */
'use strict';
const fs=require('node:fs'),zlib=require('node:zlib'),F=require('../forecast-core.js');
const raw=zlib.gunzipSync(fs.readFileSync('fractal-btc-v1.bin'));
const corpus=F.decode(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));
const {series,start,end}=JSON.parse(fs.readFileSync(process.argv[2]));
const test=corpus.filter(r=>r.t+6*F.H<=start);
const ref=test.filter(r=>r.path.at(-1)>0).length/test.length;
const T=F.H;
let n=0, skips=0, brier=0, baseBrier=0, mae=0, baseMae=0, calls=0,hits=0,flat=0,neutral=0;
for(let at=start;at+6*T<=end;at+=6*T){
  const sub={};
  for(const [tf,step] of Object.entries(F.TFS)){
    const c=series[tf],lo=c[0].t,n=Math.floor((at-lo)/step),
      from=Math.max(0,n-50),to=Math.min(c.length,n+10);
    sub[tf]=c.slice(from,to);
  }
  let e,r;
  try{r=F.forecast(test,sub,at,[]);e=F.evaluate(r,sub['1h']);}
  catch(e){skips++;continue;}
  n++; brier+=e.brier;mae+=e.mae;baseMae+=e.baseline;baseBrier+=(ref-(e.actual>0?1:0))**2;
  if(e.status!=='보류'){calls++;hits+=e.status==='적중';}
  if(e.direction==='flat') flat++;
  if(r.direction==='neutral')neutral++;
}
const out={trainUntil:new Date(start).toISOString(),end:new Date(end).toISOString(),trainCount:test.length,nonOverlapping:n,skips,upRateBaseline:ref,brier:brier/n,baseBrier:baseBrier/n,pathMaePercent:mae/n,flatPriceMaePercent:baseMae/n,calls,hits,flat,neutral};
console.log(JSON.stringify(out,null,2));
