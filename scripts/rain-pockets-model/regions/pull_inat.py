"""Daily iNaturalist counts per region, from the observations/histogram endpoint (small responses; no bulk download).
Series per region and day: all records, fungi, and four fungal orders (fleshy: Agaricales + Boletales; woody: Polyporales + Hymenochaetales).
Resumable: each (region, year, series) is saved as one JSON in OUT and skipped when present.  Usage: python3 pull_inat.py OUT_DIR [region ...]
Be polite to the API: one request every ~1.1 s, with a User-Agent. Counts are by observed date, all quality grades."""
import json, os, sys, time, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1]; only = set(sys.argv[2:])
REG = json.load(open(HERE + '/regions.json'))['regions']
SERIES = {'all': None, 'fungi': 47170, 'agaricales': 47167, 'boletales': 48427, 'polyporales': 47380, 'hymenochaetales': 57519}
YEARS = range(2018, 2027)
def get(u):
    err = None
    for t in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'MycoView research (mycoview.com)'}), timeout=60) as r: return json.load(r)
        except Exception as e: err = e; time.sleep(4 * (t + 1))
    raise err
os.makedirs(OUT, exist_ok=True); n = 0
for k, r in REG.items():
    if only and k not in only: continue
    a, b, c, d = r['bbox']
    for y in YEARS:
        for s, tid in SERIES.items():
            fn = f'{OUT}/{k}_{y}_{s}.json'
            if os.path.exists(fn): continue
            end = f'{y}-12-31' if y < 2026 else '2026-12-03'
            u = f'https://api.inaturalist.org/v1/observations/histogram?swlat={a}&swlng={b}&nelat={c}&nelng={d}&d1={y}-01-01&d2={end}&interval=day' + (f'&taxon_id={tid}' if tid else '')
            day = get(u)['results']['day']; json.dump(day, open(fn, 'w')); n += 1; time.sleep(1.1)
    print('done', k, flush=True)
print('requests', n)
