"""Birders-and-botanists control group per region (the review's behaviour check), from iNaturalist API observer lists and histograms.
For each region: candidates = top 200 bird observers and top 200 plant observers (2018-2025). A candidate joins the group when their share of
fungi records in the region over 2018-2025 is under 5% and they have at least 50 records there (selection uses 2018-2025 only, never 2026).
Group = up to 150 candidates with the most records. Then daily histograms (all, fungi) for the group.  Resumable. Usage: python3 pull_observers.py OUT_DIR [region ...]
Caveat (also in the review): the group is chosen by a low fungi share over the whole period, which is a property of the same data."""
import json, os, sys, time, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = sys.argv[1]; only = set(sys.argv[2:])
REG = json.load(open(HERE + '/regions.json'))['regions']
def get(u):
    err = None
    for t in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'MycoView research (mycoview.com)'}), timeout=90) as r: return json.load(r)
        except Exception as e: err = e; time.sleep(4 * (t + 1))
    raise err
os.makedirs(OUT, exist_ok=True)
for k, r in REG.items():
    if only and k not in only: continue
    a, b, c, d = r['bbox']; fn = f'{OUT}/{k}_group.json'
    BB = f'swlat={a}&swlng={b}&nelat={c}&nelng={d}'
    if not os.path.exists(fn):
        ids = set()
        for ic in ('Aves', 'Plantae'):
            ids |= {x['user']['id'] for x in get(f'https://api.inaturalist.org/v1/observations/observers?{BB}&d1=2018-01-01&d2=2025-12-31&iconic_taxa={ic}&per_page=200')['results']}; time.sleep(1.1)
        ids = sorted(ids); tot = {}; fun = {}
        for i in range(0, len(ids), 100):
            u = ','.join(map(str, ids[i:i + 100]))
            for x in get(f'https://api.inaturalist.org/v1/observations/observers?{BB}&d1=2018-01-01&d2=2025-12-31&user_id={u}&per_page=200')['results']: tot[x['user']['id']] = x['observation_count']
            time.sleep(1.1)
            for x in get(f'https://api.inaturalist.org/v1/observations/observers?{BB}&d1=2018-01-01&d2=2025-12-31&user_id={u}&taxon_id=47170&per_page=200')['results']: fun[x['user']['id']] = x['observation_count']
            time.sleep(1.1)
        ok = [(tot[i], i) for i in ids if tot.get(i, 0) >= 50 and fun.get(i, 0) / tot[i] < 0.05]
        grp = [i for _, i in sorted(ok, reverse=True)[:150]]
        json.dump({'candidates': len(ids), 'eligible': len(ok), 'group': grp, 'group_records': sum(tot[i] for i in grp), 'group_fungi': sum(fun.get(i, 0) for i in grp)}, open(fn, 'w'))
    G = json.load(open(fn)); u = ','.join(map(str, G['group']))
    for y in range(2018, 2027):
        for s, tid in (('all', None), ('fungi', 47170)):
            f2 = f'{OUT}/{k}_{y}_grp_{s}.json'
            if os.path.exists(f2): continue
            end = f'{y}-12-31' if y < 2026 else '2026-12-03'
            day = get(f'https://api.inaturalist.org/v1/observations/histogram?{BB}&d1={y}-01-01&d2={end}&interval=day&user_id={u}' + (f'&taxon_id={tid}' if tid else ''))['results']['day']
            json.dump(day, open(f2, 'w')); time.sleep(1.1)
    print('done', k, G['candidates'], G['eligible'], len(G['group']), G['group_records'], G['group_fungi'], flush=True)
