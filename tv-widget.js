/* Official TradingView embed; only a public symbol/interval is sent to its iframe. */
(function(root){
'use strict';
const intervals={'1m':'1','5m':'5','15m':'15','1h':'60','4h':'240','1d':'D','1w':'W'};
function selection(raw,exchange) {
  if(!['binance','binance-futures'].includes(exchange))throw Error('트뷰 자동 저장은 바이낸스 현물·USDT 무기한 선물만 지원해요.');
  const input=String(raw).trim().toUpperCase();
  if(input.includes(':')&&!input.startsWith('BINANCE:'))throw Error('트뷰와 저장 거래소가 다릅니다. BINANCE 종목을 선택해 주세요.');
  let sym=input.replace(/^BINANCE:/,'');
  if(sym.endsWith('.P')){
    if(exchange!=='binance-futures')throw Error('무기한 선물(.P)을 보려면 먼저 선물 시장을 선택하세요.');
    sym=sym.slice(0,-2);
  }
  if(!/^[A-Z0-9]{3,25}$/.test(sym))throw Error('종목 코드를 확인해 주세요. 예: BTCUSDT');
  return {exchange,sym,tradingViewSymbol:'BINANCE:'+sym+(exchange==='binance-futures'?'.P':'')};
}
function urls(item,tf) {
  if(!/^BINANCE:[A-Z0-9]{3,25}(\.P)?$/.test(item.tradingViewSymbol))throw Error('올바르지 않은 트레이딩뷰 종목입니다.');
  const symbol=item.tradingViewSymbol, interval=intervals[tf]||'60';
  const config={symbol,interval,timezone:'Asia/Seoul',theme:'dark',style:'1',allow_symbol_change:false,hide_side_toolbar:true,hide_top_toolbar:false,autosize:true};
  const embed=new URL('https://www.tradingview-widget.com/embed-widget/advanced-chart/');
  embed.searchParams.set('locale','kr');embed.searchParams.set('symbol',symbol);
  embed.hash=encodeURIComponent(JSON.stringify(config));
  const full=new URL('https://www.tradingview.com/chart/');
  full.searchParams.set('symbol',symbol);full.searchParams.set('interval',interval);
  return {embed:embed.href,full:full.href};
}
const api={selection,urls};root.LabTV=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);

let livePreviewToken=0;
function closeTVPreview() {
  livePreviewToken++;
  $('liveTVFrame').replaceChildren();
  $('liveTVPane').hidden=true;
}
function showTVPreview(item){
  const pane=$('liveTVPane'), frame=document.createElement('iframe'), urls=LabTV.urls(item,tf);
  frame.title=item.tradingViewSymbol+' · TradingView';
  frame.referrerPolicy='no-referrer';
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups');
  frame.src=urls.embed;
  $('liveTVFrame').replaceChildren(frame);
  $('liveTVTitle').textContent=item.tradingViewSymbol+' · TradingView';
  $('liveTVOpen').href=urls.full;
  $('liveTVSaveStatus').textContent='같은 종목의 거래소 캔들을 저장하는 중…';
  pane.hidden=false;
  pane.scrollIntoView({block:'nearest'});
}
async function openLiveAndSave(){
  if($('fetch').disabled)return;
  if($('market').value!=='crypto') {closeTVPreview();return fetchAll();}
  let item;
  try{item=LabTV.selection($('symbol').value,$('exchange').value);}
  catch(e){say(e.message);return;}
  const ticket=++livePreviewToken;
  showTVPreview(item);
  const saved=await fetchAll(item);
  if(ticket!==livePreviewToken)return;
  const n=saved?.count;
  $('liveTVSaveStatus').textContent=!n?'거래소 캔들을 저장하지 못했어요. 트뷰 표시와 캔들 저장은 별개예요.':
    '거래소 캔들 '+n+'/7 시간봉 · '+(saved.cloud?'서버 저장 완료. 다른 기기에서 열 수 있어요.':'이 기기에만 저장됐어요. 서버 저장은 확인되지 않았어요.');
}
