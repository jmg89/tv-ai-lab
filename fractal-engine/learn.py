#!/usr/bin/env python3
"""BTCUSDT multi-timeframe fractal learning, no third-party dependencies."""
import argparse, csv, datetime as dt, hashlib, io, json, math, os, pathlib, statistics, urllib.error, urllib.request, zipfile
from collections import defaultdict
from bisect import bisect_right

TFS = ("1d", "1h", "15m", "5m", "1m")
BASE = "https://data.binance.vision/data/spot"
STEP = {"1d":86400, "1h":3600, "15m":900, "5m":300, "1m":60}

def download(url):
    req = urllib.request.Request(url, headers={"User-Agent":"FractalResearch/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=50) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        if e.code == 404: return None
        raise

def archive(tf, period, daily=False):
    kind = "daily" if daily else "monthly"
    name = f"BTCUSDT-{tf}-{period}.zip"
    url = f"{BASE}/{kind}/klines/BTCUSDT/{tf}/{name}"
    data = download(url)
    if data is None: return None
    checksum = download(url + ".CHECKSUM")
    if checksum:
        expected = checksum.decode().strip().split()[0]
        if hashlib.sha256(data).hexdigest().lower() != expected.lower():
            raise ValueError("SHA256 mismatch: " + name)
    return data

def rows_from_zip(blob):
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        for name in z.namelist():
            if not name.endswith(".csv"): continue
            with z.open(name) as f:
                for raw in io.TextIOWrapper(f, encoding="utf-8"):
                    r = next(csv.reader([raw]))
                    if len(r) < 6 or not r[0].isdigit(): continue
                    stamp = int(r[0])
                    if stamp > 10**14: stamp //= 1000000
                    elif stamp > 10**11: stamp //= 1000
                    yield (stamp, float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5]))

def get_history(tf, start, end, cache):
    found = {}
    cursor = dt.date(start.year, start.month, 1)
    while cursor <= end:
        period = cursor.strftime("%Y-%m")
        cache_path = cache / tf / (period + ".zip")
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        if cache_path.exists(): blob = cache_path.read_bytes()
        else:
            blob = archive(tf, period)
            if blob: cache_path.write_bytes(blob)
        if blob:
            for row in rows_from_zip(blob): found[row[0]] = row
        else:
            day = max(cursor, start)
            next_month = (cursor.replace(day=28)+dt.timedelta(days=4)).replace(day=1)
            last = min(next_month-dt.timedelta(days=1), end)
            while day <= last:
                dpath = cache / tf / (day.isoformat() + ".zip")
                if dpath.exists(): b = dpath.read_bytes()
                else:
                    b = archive(tf, day.isoformat(), daily=True)
                    if b: dpath.write_bytes(b)
                if b:
                    for row in rows_from_zip(b): found[row[0]] = row
                day += dt.timedelta(days=1)
        cursor = (cursor.replace(day=28)+dt.timedelta(days=4)).replace(day=1)
    start_s = int(dt.datetime.combine(start,dt.time(),dt.timezone.utc).timestamp())
    end_s = int(dt.datetime.combine(end+dt.timedelta(days=1),dt.time(),dt.timezone.utc).timestamp())
    result = [v for t,v in sorted(found.items()) if start_s <= t < end_s]
    if not result: raise RuntimeError(f"No candles for {tf}")
    gaps = sum((b[0]-a[0]) != STEP[tf] for a,b in zip(result,result[1:]))
    if gaps: raise RuntimeError(f"{tf}: {gaps} missing/irregular candle intervals; refusing training")
    return result

def features(rows, horizon):
    # Pivot at i-2 is confirmed only after i closes. Never use future candles.
    samples=[]
    last_hi=last_lo=None
    hi,lo,close=[r[2] for r in rows],[r[3] for r in rows],[r[4] for r in rows]
    for i in range(12,len(rows)-horizon):
        p=i-2
        if hi[p]>max(hi[p-2:p]) and hi[p]>=max(hi[p+1:p+3]): last_hi=hi[p]
        if lo[p]<min(lo[p-2:p]) and lo[p]<=min(lo[p+1:p+3]): last_lo=lo[p]
        if last_hi is None or last_lo is None: continue
        # Direction of confirmed structure and 5-bar momentum.
        structure = "above" if close[i]>last_hi else "below" if close[i]<last_lo else "inside"
        momentum = "up" if close[i]>close[i-5] else "down"
        volatility = (max(hi[i-9:i+1])-min(lo[i-9:i+1]))/close[i]
        vol_bin = "high" if volatility>=0.025 else "low"
        key = "|".join((structure,momentum,vol_bin))
        ret = close[i+horizon]/close[i]-1
        samples.append((i,key,ret))
    return samples

def evaluate(rows, horizon, min_count=30):
    samples=features(rows,horizon)
    if len(samples)<100: return {"status":"insufficient","samples":len(samples)}
    # Chronological split. Exclude horizon bars before split to avoid overlapping targets.
    split=int(len(rows)*0.8)
    train=[(k,r) for i,k,r in samples if i+horizon<split]
    test=[(k,r) for i,k,r in samples if i>=split]
    groups=defaultdict(list)
    for k,r in train: groups[k].append(r)
    base=[r for _,r in train]
    if not base or not test: return {"status":"insufficient","samples":len(samples)}
    def pred(k):
        vals=groups.get(k,[])
        return vals if len(vals)>=min_count else base
    def p_up(vals): return sum(v>0 for v in vals)/len(vals)
    brier=sum((p_up(pred(k))-(1 if r>0 else 0))**2 for k,r in test)/len(test)
    baseline=p_up(base)
    base_brier=sum((baseline-(1 if r>0 else 0))**2 for _,r in test)/len(test)
    patterns={}
    for k,vals in groups.items():
        if len(vals)<min_count: continue
        vals.sort()
        patterns[k]={"n":len(vals),"p_up":round(p_up(vals),4),"median_return":round(statistics.median(vals),6),"p10_return":round(vals[int(.1*(len(vals)-1))],6),"p90_return":round(vals[int(.9*(len(vals)-1))],6)}
    return {"status":"evaluated","train_samples":len(train),"test_samples":len(test),"horizon_bars":horizon,"brier":round(brier,6),"baseline_brier":round(base_brier,6),"beats_baseline":brier<base_brier,"patterns":patterns}

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--start",default="2026-01-01")
    ap.add_argument("--end",default=(dt.datetime.now(dt.timezone.utc).date()-dt.timedelta(days=1)).isoformat())
    ap.add_argument("--cache",default="fractal-engine/cache")
    ap.add_argument("--output",default="fractal-engine/results/latest.json")
    args=ap.parse_args()
    start,end=dt.date.fromisoformat(args.start),dt.date.fromisoformat(args.end)
    if end>=dt.datetime.now(dt.timezone.utc).date(): raise ValueError("Use fully closed UTC days only")
    report={"source":"Binance BTCUSDT spot official OHLCV archives","period_utc":[str(start),str(end)],"generated_utc":dt.datetime.now(dt.timezone.utc).isoformat(),"timeframes":{},"note":"Statistical historical research, not a guaranteed prediction"}
    for tf in TFS:
        print("Processing",tf,flush=True)
        rows=get_history(tf,start,end,pathlib.Path(args.cache))
        report["timeframes"][tf]={"candles":len(rows),"first_utc":dt.datetime.fromtimestamp(rows[0][0],dt.timezone.utc).isoformat(),"last_utc":dt.datetime.fromtimestamp(rows[-1][0],dt.timezone.utc).isoformat(),"horizon_10":evaluate(rows,10)}
    path=pathlib.Path(args.output);path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    print("Completed",path)

if __name__=="__main__":main()
