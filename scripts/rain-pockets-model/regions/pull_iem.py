"""Daily weather per region from IEM's IEMRE gridded daily analysis (rain, climate normal rain, dew point, temperature), 3x3 points across each box.
The region's weather is the mean over its nine points, as in the NE Ohio regional index. Resumable.  Usage: python3 pull_iem.py OUT_DIR [region ...]"""
import json, os, sys, time, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1]; only = set(sys.argv[2:])
REG = json.load(open(HERE + '/regions.json'))['regions']
def get(u):
    err = None
    for t in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'MycoView research (mycoview.com)'}), timeout=120) as r: return json.load(r)
        except Exception as e: err = e; time.sleep(4 * (t + 1))
    raise err
os.makedirs(OUT, exist_ok=True)
for k, r in REG.items():
    if only and k not in only: continue
    a, b, c, d = r['bbox']
    for i in range(3):
        for j in range(3):
            la = a + (c - a) * (i + 0.5) / 3; lo = b + (d - b) * (j + 0.5) / 3; fn = f'{OUT}/{k}_{i}{j}.json'
            if os.path.exists(fn): continue
            rows = get(f'https://mesonet.agron.iastate.edu/iemre/multiday/2018-01-01/2026-12-03/{la:.3f}/{lo:.3f}/json')['data']
            keep = ['date', 'daily_precip_in', 'climate_daily_precip_in', 'avg_dewpoint_f', 'daily_high_f', 'daily_low_f', 'soil4t_high_f', 'soil4t_low_f']
            json.dump({'lat': la, 'lon': lo, 'rows': [{x: q.get(x) for x in keep} for q in rows]}, open(fn, 'w')); time.sleep(0.5)
    print('done', k, flush=True)
