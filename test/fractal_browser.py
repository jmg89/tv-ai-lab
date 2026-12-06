from playwright.sync_api import sync_playwright
import json, re, os, mimetypes
from pathlib import Path
from urllib.parse import urlparse,parse_qs
H=3600000
start=1796558400000
assert start%H==0
future=[96,95,94,94,93,92]+[92]*18
units={'15m':H//4,'1h':H,'4h':4*H,'1d':24*H}
def bars(step,n=50):
 at=(start//step)*step
 return [[at-(n-i-1)*step,str(98+(i%7)/6),'102','95',str(100+(i%5)/6),'10',at] for i in range(n)]
def norm(v):
 return [dict(zip('tohlcv',map(float,x[:6]))) for x in v]
chart={'id':'test-chart','sym':'BTCUSDT','exchange':'binance','market':'crypto','stamp':start,'data':{k:norm(bars(s)) for k,s in units.items()}}
remote={'records':[chart],'conversations':[],'messages':[]}
seen=[]
def route(r):
 u=r.request.url
 if '/sync' in u:
  a=r.request.post_data_json
  if a['action']=='save_record':
   seen.append(a['record'])
   remote['records']=[a['record']]
  r.fulfill(json=remote)
 elif 'klines' in u:
  if 'startTime' in u:
   r.fulfill(json=[[start+i*H,str(p),'102','90',str(p),'10',start+(i+1)*H-1] for i,p in enumerate(future[:int(parse_qs(urlparse(u).query)['limit'][0])])])
  else:
   tf=re.search(r'interval=([^&]+)',u)[1]
   r.fulfill(json=bars(units[tf]))
 elif 'lab.test' in u:
  f=Path(__file__).resolve().parents[1]/(urlparse(u).path.removeprefix('/') or 'index.html')
  if f.exists(): r.fulfill(status=200,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream',body=f.read_bytes())
  else:r.fulfill(status=404)
 else:r.abort()

def login(page):
 page.locator('#loginPassword').fill('mock-password')
 page.locator('#loginButton').click()
 page.locator('#loginGate').wait_for(state='hidden')
 page.wait_for_function("document.getElementById('records').textContent.includes('BTCUSDT')")
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox'])
 cx=b.new_context(viewport={'width':1280,'height':900},service_workers='block')
 cx.add_init_script(f'window._labTime={start+120000}; Date.now=()=>window._labTime;')
 cx.route('**/*',route)
 pg=cx.new_page();errors=[]
 pg.on('pageerror',lambda x:errors.append(str(x)))
 pg.goto(os.getenv('LAB_URL','http://lab.test'))
 login(pg)
 pg.locator('#autoDraw').click()
 pg.wait_for_function("document.getElementById('autoDrawStatus').textContent.includes('채널')")
 pg.locator('#autoDraw').click()
 assert not pg.locator('#autoDrawStatus').text_content()
 assert not seen,'automatic drawing altered the stored chart'
 pg.locator('#frGo').click()
 pg.locator('#frForecastPlot svg').wait_for()
 pg.wait_for_function("document.getElementById('frSync').textContent.includes('백업 확인')")
 assert len(seen)==1 and seen[0]['id']=='test-chart'
 first=seen[0]['fractalJournal'][0]
 assert sorted(x['hours'] for x in seen[0]['fractalJournal'])==[6,12,24]
 pg.locator('#frPeriods button[data-hours="24"]').click()
 assert '24시간' in pg.locator('#frForecastTitle').text_content()
 for button in pg.locator('#frPeriods button').all():
  numbers=[int(x) for x in re.findall(r'(\d+)%',button.text_content())];assert len(numbers)==2 and sum(numbers)==100
 assert len(first['paths'])==6 and first['at']==start
 pg.locator('#frGo').click()
 assert len(seen)==1
 pg.evaluate(f'window._labTime={start+6*H+120000}')
 pg.locator('#frTabReview').click()
 pg.wait_for_function("document.getElementById('frMetrics').textContent.includes('경로 평균 오차')")
 pg.wait_for_function("document.getElementById('frReviewStatus').textContent.includes('1건')")
 pg.wait_for_function("document.getElementById('frSync').textContent.includes('백업 확인')")
 pg.wait_for_timeout(650)
 assert seen[-1]['fractalJournal'][0]['review']['candles'][-1]['c']==92
 assert seen[-1]['fractalJournal'][0]['paths']==first['paths']
 pg.evaluate(f'window._labTime={start+24*H+120000}')
 pg.locator('#frRefresh').click()
 pg.wait_for_function("document.getElementById('frReviewStatus').textContent.includes('2건 비교 완료')")
 pg.wait_for_timeout(700)
 assert sorted(len(x['review']['candles']) for x in seen[-1]['fractalJournal'])==[6,12,24]
 pg.reload();login(pg)
 pg.locator('#frTabReview').click()
 pg.wait_for_function("document.getElementById('frMetrics').textContent.includes('경로 평균 오차')")
 assert pg.locator('#frReviewPlot svg').is_visible()
 pg.set_viewport_size({'width':390,'height':844})
 assert pg.evaluate('document.documentElement.scrollWidth')<=390
 assert pg.locator('#frTabPredict').is_visible()
 assert pg.locator('#frTabReview').is_visible()
 assert not errors,errors
 cx2=b.new_context(viewport={'width':390,'height':844},service_workers='block')
 cx2.route('**/*',route);p2=cx2.new_page()
 p2.goto(os.getenv('LAB_URL','http://lab.test'))
 login(p2);p2.locator('#frTabReview').click()
 p2.wait_for_function("document.getElementById('frMetrics').textContent.includes('경로 평균 오차')")
 print('desktop/mobile, untouched forecast after review, mock sync new device, reload and exact review: passed')
