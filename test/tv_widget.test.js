const {test}=require('node:test'), assert=require('node:assert/strict'),tv=require('../tv-widget.js');
test('spot and perpetual refer to the same market as the fetched Binance pair',()=>{
 const spot=tv.selection('BINANCE:BTCUSDT','binance');
 const perp=tv.selection('BINANCE:BTCUSDT.P','binance-futures');
 assert.deepEqual(spot,{exchange:'binance',sym:'BTCUSDT',tradingViewSymbol:'BINANCE:BTCUSDT'});
 assert.deepEqual(perp,{exchange:'binance-futures',sym:'BTCUSDT',tradingViewSymbol:'BINANCE:BTCUSDT.P'});
 assert.throws(()=>tv.selection('COINBASE:BTCUSD','binance'),/다릅니다/);
 assert.throws(()=>tv.selection('BTCUSDT.P','binance'),/선물/);
 assert.throws(()=>tv.selection('BTCUSDT#"><script>','binance'),/종목/);
});
test('fixed public iframe URL only receives public chart settings',()=>{
 let {embed,full}=tv.urls(tv.selection('ETHUSDT','binance'),'4h');
 const u=new URL(embed), data=JSON.parse(decodeURIComponent(u.hash.slice(1)));
 assert.equal(u.origin,'https://www.tradingview-widget.com');
 assert.equal(u.pathname,'/embed-widget/advanced-chart/');
 assert.equal(u.searchParams.get('symbol'),'BINANCE:ETHUSDT');
 assert.equal(data.interval,'240');assert.equal(data.allow_symbol_change,false);
 assert.equal(new URL(full).searchParams.get('symbol'),data.symbol);
});
