"""Export a compact search index from public-market 2018–2025 training archives."""
import argparse, gzip, struct, json
from pathlib import Path
import numpy as np
H=60
FRAMES=[('15m',15),('1h',60),('4h',240),('1d',1440)]

def window(t,c,step,a,n):
    j=np.searchsorted(t,a,side='right')
    s=slice(j-n,j)
    if j<n or t[j-1] != a-a%step or not np.all(np.diff(t[s])==step) or not np.isfinite(c[s]).all(): return None
    return np.log(c[s])
def encode(series,a,hours=6):
    feats=[]
    for name,step in FRAMES:
        t,c=series[name]
        v=window(t,c,step,a,12)
        if v is None:return None
        v-=v[0]
        scale=np.sqrt(np.mean(v*v))
        feats.extend(np.clip(np.floor((v[1:]/scale if scale>1e-12 else v[1:])*24+.5),-127,127).astype('int8'))
    t,c=series['1h']
    hh=window(t,c,60,a,25)
    if hh is None:return None
    vol=max(4.,np.sqrt(np.mean(np.diff(hh)**2))*10000)
    pos=np.searchsorted(t,a)
    p=c[pos:pos+hours+1]
    if len(p)!=hours+1 or not np.isfinite(p).all() or t[pos+hours]!=a+60*hours:return None
    path=np.clip(np.floor(np.log(p[1:]/p[0])*1000000/vol+.5),-32767,32767).astype('<i2')
    return bytes(np.asarray(feats,'int8')), path.tobytes(), vol
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--hours',type=int,choices=(6,24),default=6)
    parser.add_argument('output')
    parser.add_argument('archives',nargs='+')
    q=parser.parse_args()
    blobs=[]; stats=[]
    for f in q.archives:
        with np.load(f,allow_pickle=False) as z:
            series={k:(z[k+'_close_minute'],z[k+'_ohlcv'][:,3]) for k,_ in FRAMES}
            t1=z['1h_close_minute'][z['1h_in_period']]
            a,zend=t1[0]-60,t1[-1]
            begin=len(blobs)
            for d in range(a,zend,1440):
                # Rotate UTC hour to capture different intraday sessions.
                at=d+((d//1440)*7%24)*60
                if at<=a or at+60*q.hours>zend: continue
                item=encode(series,at,q.hours)
                if item is None:continue
                features,path,vol=item
                blobs.append(struct.pack('<IH',at,min(65535,round(vol*10)))+features+path)
            stats.append([int(a),int(zend),len(blobs)-begin])
    with Path(q.output).open('wb') as f:
        f.write(gzip.compress(struct.pack('<4sI',b'FLB2' if q.hours==24 else b'FLB1',len(blobs))+b''.join(blobs),mtime=0))
    print(json.dumps(stats),len(blobs),Path(q.output).stat().st_size)
if __name__=='__main__':main()
