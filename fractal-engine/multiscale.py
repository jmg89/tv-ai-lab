#!/usr/bin/env python3
"""BTCUSDT spot; strictly time-ordered multiscale analogue study.

Run from this directory or repository root:
    python fractal-engine/multiscale.py --start 2025-10-01 --end 2026-12-05
Uses 15m Binance public archives via learn.py; all other bars are aggregated.
No trading or live forecast is produced by this experiment.
"""
import argparse
from bisect import bisect_right
import datetime as dt
import heapq
import json
import math
from pathlib import Path
from statistics import median

from learn import get_history

UTC = dt.timezone.utc
STEP = 900
SCALES = (900, 3600, 14400, 86400)
SHAPE_BARS = 12
HORIZON = 6
STRIDE = HORIZON * 3600
N = 30
METHODS = ("historical_rate", "single_1h", "multiscale", "multiscale_plus_similarity")


def ts(date):
    return int(dt.datetime.combine(date, dt.time(), UTC).timestamp())


def quarter(t):
    d = dt.datetime.fromtimestamp(t, UTC)
    return f"{d.year}-Q{1+(d.month-1)//3}"


def complete_rows(rows, start, end):
    expected = range(ts(start), ts(end + dt.timedelta(days=1)), STEP)
    if len(rows) != len(expected) or any(r[0] != t for r, t in zip(rows, expected)):
        raise ValueError("Source does not cover every requested 15-minute candle; select a verified closed end date.")
    if any(not math.isfinite(r[4]) or r[4] <= 0 for r in rows):
        raise ValueError("Invalid close in source.")


def closed_series(rows, period):
    chunks = {}
    for row in rows:
        bucket = row[0] // period * period
        if bucket not in chunks:
            chunks[bucket] = [0, None]
        chunks[bucket][0] += 1
        chunks[bucket][1] = row[4]
    pairs = [(t+period, math.log(v[1])) for t, v in sorted(chunks.items()) if v[0] == period//STEP]
    return tuple(zip(*pairs))


def shape(closes):
    # Demean the start and remove amplitude, not direction. Time is rescaled
    # to 12 bars at every scale; no assertion of exact self-similarity.
    base = closes[0]
    dif = [x-base for x in closes]
    scale = math.sqrt(sum(x*x for x in dif)/len(dif))
    return tuple(x/scale for x in dif) if scale else tuple(0.0 for _ in dif)


def dist(a, b):
    return sum((x-y)**2 for x, y in zip(a, b))/len(a)


def features(series, t):
    shapes = []
    for times, values in series:
        i = bisect_right(times, t)
        if i < SHAPE_BARS:
            return None
        shapes.append(shape(values[i-SHAPE_BARS:i]))
    # Across scales compare like-for-like, instead of assuming the lower
    # timeframe merely duplicates the higher timeframe.
    distances = tuple(dist(shapes[i],shapes[i+1]) for i in range(len(shapes)-1))
    return tuple(shapes), distances


def samples(rows, start):
    series = [closed_series(rows, p) for p in SCALES]
    hourly = dict(zip(*series[1]))
    start_t = max(ts(start), min(hourly))
    stop = max(hourly)-STRIDE
    out = {}
    for t in range(((start_t+STRIDE-1)//STRIDE)*STRIDE, stop+1, STRIDE):
        feat = features(series,t)
        if feat is None:
            continue
        y = tuple(hourly[t+h*3600]-hourly[t] for h in range(1,HORIZON+1))
        out.setdefault(quarter(t),[]).append((t, feat, y))
    return out


def predictions(feat, train, base_up):
    s, v = feat
    stats = []
    for _, (ref, rv), y in train:
        ds = tuple(dist(a,b) for a,b in zip(s,ref))
        m = sum(ds)/len(ds)
        stats.append((ds[1], m, m + 0.25*dist(v,rv), y))
    ans = [(base_up,[0.0]*HORIZON)]
    for k in range(3):
        nn = heapq.nsmallest(N,stats,key=lambda x:x[k])
        ys = [x[-1] for x in nn]
        # Beta(1,1) smoothing to avoid certainty on small neighbour sets.
        prob = (1+sum(y[-1]>0 for y in ys))/(2+len(ys))
        path = [median(y[h] for y in ys) for h in range(HORIZON)]
        ans.append((prob,path))
    return ans


def similarity_diagnostic(test):
    # Descriptive placebo only. Shift lower-scale windows by 7, 14 and 21
    # days within the held-out block (with the same 6h anchor slot).
    lookup = {x[0]: x[1][0] for x in test}
    result = {}
    labels = ("15m_vs_1h", "1h_vs_4h", "4h_vs_1d")
    for k, name in enumerate(labels):
        real, placebo = [], []
        for t,a in lookup.items():
            for days in (-21,-14,-7,7,14,21):
                b = lookup.get(t+86400*days)
                if b is not None:
                    real.append(dist(a[k],a[k+1]))
                    placebo.append(dist(b[k],a[k+1]))
        if real:
            result[name] = {"aligned_mse":round(sum(real)/len(real),5),
                            "time_shifted_mse":round(sum(placebo)/len(placebo),5),
                            "comparisons":len(real)}
    return result


def evaluate(groups):
    reports = []
    seen = []
    for name, block in groups.items():
        y0 = int(name[:4])
        q0 = int(name[-1])
        split = ts(dt.date(y0, (q0-1)*3+1, 1))
        # The train labels must end strictly before the start of this test quarter.
        train = [x for x in seen if x[0]+STRIDE < split]
        # Do not let the test-quarter labels extend into the next quarter either.
        test = [x for x in block if quarter(x[0]+STRIDE)==name]
        if len(train) >= 100 and test:
            base_up = (1+sum(x[2][-1]>0 for x in train))/(2+len(train))
            b = [0.0]*len(METHODS)
            path_err = [0.0]*len(METHODS)
            for t, feat, y in test:
                for k,(p,path) in enumerate(predictions(feat,train,base_up)):
                    b[k] += (p-(y[-1]>0))**2
                    path_err[k] += sum(abs(a-c) for a,c in zip(path,y))/HORIZON
            reports.append({
                "quarter":name, "train_n":len(train), "test_n":len(test),
                "similarity":similarity_diagnostic(test),
                "first_test_utc":dt.datetime.fromtimestamp(test[0][0],UTC).isoformat(),
                "last_test_utc":dt.datetime.fromtimestamp(test[-1][0],UTC).isoformat(),
                "metrics":{m:{"brier_6h":round(b[k]/len(test),7),
                              "path_mae_bps":round(10000*path_err[k]/len(test),3)}
                           for k,m in enumerate(METHODS)}})
        seen += block
    return reports


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--start",default="2025-10-01")
    p.add_argument("--end",default=(dt.datetime.now(UTC).date()-dt.timedelta(days=1)).isoformat())
    p.add_argument("--cache",type=Path,default=Path("fractal-engine/cache"))
    p.add_argument("--output",type=Path,default=Path("fractal-engine/results/multiscale.json"))
    args = p.parse_args()
    start,end=map(dt.date.fromisoformat,(args.start,args.end))
    if start>end or end>=dt.datetime.now(UTC).date():
        p.error("Select a valid period ending on a closed UTC day.")
    warmup=start-dt.timedelta(days=SHAPE_BARS+2)
    rows=get_history("15m",warmup,end,args.cache)
    complete_rows(rows,warmup,end)
    groups=samples(rows,start)
    reports=evaluate(groups)
    if not reports:
        raise ValueError("No eligible test quarter; provide at least one earlier training quarter.")
    result={"symbol":"BTCUSDT spot","source":"Binance 15m OHLCV archives",
            "period_utc":[str(start),str(end)],"warmup_start_utc":str(warmup),
            "generated_utc":dt.datetime.now(UTC).isoformat(),
            "config":{"shape_bars":SHAPE_BARS,"scales":["15m","1h","4h","1d"],"forecast_hours":HORIZON,"anchors_every_hours":HORIZON,"neighbours":N,
                      "distance":"mean squared difference of normalized log-close shapes; added similarity weight 0.25"},
            "test_quarters":reports,
            "limitations":["Exploratory settings, not tuned using test data; a new future holdout is needed after any tuning.",
                           "Close-only scaled paths; no full order execution, fees, spread, or slippage modeled.",
                           "Metrics measure predictions, not trade profitability; prototype has no live forecast or market orders."]}
    blob=json.dumps(result,indent=2)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(blob+"\n",encoding="utf-8")
    print(blob)


if __name__=="__main__":
    main()
