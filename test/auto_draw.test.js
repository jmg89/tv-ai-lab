const {test}=require('node:test'), A=require('node:assert/strict'),{analyze}=require('../auto-draw.js');
const H=3600000;
const bars=Array.from({length:90},(_,i)=>{const x=100+i*.35+Math.sin(i*.62)*1.5;return {t:i*H,o:x-.2,c:x,h:x+.8,l:x-.8};});
test('up channel and trend use ordered coordinates, ignore unfinished bars and never mutate data',()=>{
 const xs=bars.concat({t:90*H,o:300,c:300,h:500,l:20}),before=JSON.stringify(xs);
 const r=analyze(xs,{tf:'1h',crypto:true,now:90*H+200});
 A.equal(r.bars,90); A.equal(r.channel.name,'상승'); A.equal(r.last,89*H); A.equal(JSON.stringify(xs),before);
 for(const k of ['lo','hi'])A.ok(r.channel[k][1].price>r.channel[k][0].price);
 A.ok(r.channel.hi[1].price>r.channel.lo[1].price);
});
test('horizontal repetition locates both zones',()=>{
 const xs=bars.map((x,i)=>({...x,c:100+Math.sin(i*Math.PI/6)*5,h:101+Math.sin(i*Math.PI/6)*5,l:99+Math.sin(i*Math.PI/6)*5}));
 const r=analyze(xs,{tf:'1h',crypto:true,now:90*H});
 A.ok(r.support.touches>=2&&r.resistance.touches>=2);
 A.ok(r.support.hi<xs.at(-1).c&&r.resistance.lo>xs.at(-1).c);
});
test('gap with insufficient recent bars triggers abstention',()=>{
 A.throws(()=>analyze(bars.filter((_,i)=>i!==80),{tf:'1h',crypto:true,now:90*H}),/24개/);
});
