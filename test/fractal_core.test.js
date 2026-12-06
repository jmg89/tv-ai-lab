const {test}=require('node:test'), A=require('node:assert/strict'),fs=require('node:fs'),z=require('node:zlib'),F=require('../forecast-core.js');
const {H,P}=F;
function bars(start,limit,step,price=100){return Array.from({length:limit},(_,i)=>({t:start+i*step,o:price,h:price+1,l:price-1,c:price,v:500}));}
test('binary signed path uses little endian; archive is chronologically ordered',()=>{
 const b=z.gunzipSync(fs.readFileSync('fractal-btc-v1.bin')),rows=F.decode(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
 A.equal(rows[0].features.length,44);
 A.deepEqual(rows[0].path,[-.25,-1.05,-.05,.13,-1.04,-1.02]);
 A.ok(rows.length>2700);
 A.ok(rows.every((r,i)=>r.t<F.END&&(!i||r.t>rows[i-1].t)));
 A.ok(rows.every(r=>r.path.every(x=>Math.abs(x)<180)));
});
test('latest incomplete candle and future prices never enter inputs',()=>{
 const at=Date.UTC(2026,11,6,12), ds=Object.fromEntries(Object.entries(F.TFS).map(([k,v])=>[k,bars(at-at%v-v*27,30,v)]));
 for(const v of Object.values(ds))v.at(-1).c=100000;
 A.equal(F.features(ds,at).reference,100);
 ds['1h'].splice(25,1);
 A.throws(()=>F.features(ds,at),/빈 구간/);
});
test('exact horizon review, no completed status when missing, and immutable predicted values',()=>{
 const at=Date.UTC(2026,0,1), r={id:F.MODEL+':'+at,model:F.MODEL,at,end:at+6*H,reference:100,share:.65,
 direction:'long',paths:Array.from({length:6},(_,i)=>({t:at+(i+1)*H,mid:101,low:99,high:102})),features:Array(44).fill(0)};
 const s=JSON.stringify(r), b=bars(at,7,H,98);b[6].c=999;
 const v=F.evaluate(r,b);
 A.equal(v.status,'실패');A.equal(v.candles.length,6);A.equal(v.mae,3);A.equal(v.baseline,2.0000000000000018);A.equal(JSON.stringify(r),s);
 A.throws(()=>F.evaluate(r,b.slice(0,5)),/확보되지/);
 A.equal(F.merge([r],[{...r,review:v}]).length,1);
 A.equal(F.merge([{...r,review:v}],[r])[0].review.mae,3);
});
test('feedback is restricted to closed nonoverlapping observations with similar shapes',()=>{
 const at=Date.UTC(2026,0,10),vol=10,features=Array(44).fill(0), base=Array.from({length:40},(_,i)=>({t:at-(40-i)*24*H,vol,features,path:Array(6).fill(1)}));
 const all=Array.from({length:13},(_,i)=>({at:at-(12-i)*6*H,model:F.MODEL,vol,features,reference:100,review:{candles:bars(at,6,H,101)}}));
 A.equal(F.match(base,{vol,features,reference:100},at,all.slice(0,8)).adapted,0);
 A.equal(F.match(base,{vol,features,reference:100},at,all).adapted,4);
 A.equal(F.match(base,{vol,features,reference:100},at,all).fitted,12);
});
test('v2 provides independent 6h, 12h, and 24h records and reviews, keeps v1 intact',()=>{
 const b=z.gunzipSync(fs.readFileSync('fractal-btc-v2.bin')), list=F.decode(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));
 const at=Date.UTC(2026,11,6,12), ds=Object.fromEntries(Object.entries(F.TFS).map(([k,v])=>[k,bars(at-at%v-v*27,30,v)]));
 const original=F.forecast(list,ds,at,[]);
 const all=F.HORIZONS.map(h=>F.forecast(list,ds,at,[],h,F.MODEL2));
 A.equal(F.merge(all,[original]).length,4);
 const actual=bars(at,26,H,102);
 for(const [i,r] of all.entries()){
  const h=F.HORIZONS[i];
  A.equal(r.path,undefined);
  A.equal(r.paths.length,h);A.equal(r.end,at+h*H);A.ok(r.share>=0&&r.share<=1);
  A.equal(F.evaluate(r,actual).candles.length,h);
  A.throws(()=>F.evaluate(r,actual.slice(0,h-1)),/확보되지/);
 }
 const signed=Array.from({length:40},(_,i)=>({t:at-(75-i)*H,vol:10,features:Array(44).fill(0),path:Array.from({length:24},(_,j)=>j<6?1:-1)}));
 const f={vol:10,features:Array(44).fill(0),reference:100};
 A.equal(F.match(signed,f,at,[],6).share,1);
 A.equal(F.match(signed,f,at,[],24).share,0);
});
