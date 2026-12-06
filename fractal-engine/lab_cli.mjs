// On-demand use of the same research-only engine outside the web UI.
// predict [previous-forecasts.json|-] [6|12|24]  |  review forecast.json
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import F from '../forecast-core.js';
const mode=process.argv[2], file=process.argv[3], hours=Number(process.argv[4]||6);
const api='https://data-api.binance.vision/api/v3/klines';
function bars(opt){
 const u=new URL(api);u.search=new URLSearchParams({symbol:'BTCUSDT',...opt});
 const raw=JSON.parse(execFileSync('curl',['-fsSL','--retry','2','--max-time','16',u.href],{encoding:'utf8'}));
 if(!Array.isArray(raw))throw Error('Unexpected exchange response');
 return raw.map(x=>({t:+x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[5]}));
}
if(mode==='predict'){
 if(!F.HORIZONS.includes(hours))throw Error('Use horizon 6, 12 or 24 hours.');
 const now=Date.now(),at=Math.floor(now/F.H)*F.H;
 const buf=gunzipSync(fs.readFileSync(new URL('../fractal-btc-v2.bin',import.meta.url)));
 const archive=F.decode(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength));
 const old=file&&file!=='-'?F.merge([],JSON.parse(fs.readFileSync(file,'utf-8'))):[];
 const record=old.find(r=>r.at===at&&F.hoursOf(r)===hours);
 const candles=record?null:Object.fromEntries(Object.keys(F.TFS).map(interval=>[interval,bars({interval,limit:50})]));
 if(Math.floor(Date.now()/F.H)*F.H!==at)throw Error('A new hour just closed; retry.');
 console.log(JSON.stringify(record||{...F.forecast(archive,candles,at,old,hours,F.MODEL2),createdAt:now}));
}else if(mode==='review'&&file){
 const record=JSON.parse(fs.readFileSync(file,'utf-8'));
 if(!F.merge([], [record]).length)throw Error('Invalid original forecast');
 if(record.review){console.log(JSON.stringify(record));process.exit(0);}
 if(Date.now()<record.end+6000)throw Error('Forecast horizon is not complete');
 const data=bars({interval:'1h',startTime:record.at,endTime:record.end-1,limit:F.hoursOf(record)});
 console.log(JSON.stringify({...record,review:F.evaluate(record,data)}));
}else throw Error('Usage: node fractal-engine/lab_cli.mjs predict [previous-forecasts.json|-] [6|12|24] | review forecast.json');
