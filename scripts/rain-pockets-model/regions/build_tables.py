"""Merge the iNaturalist daily counts and IEM daily weather into one tidy table, region_day.csv, and print data-quality checks.
No model is fitted here. Usage: python3 build_tables.py INAT_DIR IEM_DIR OUT_CSV"""
import json, os, sys, glob, numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); INAT, IEM, OUT = sys.argv[1:4]
REG = json.load(open(HERE + '/regions.json'))['regions']
SERIES = ['all', 'fungi', 'agaricales', 'boletales', 'polyporales', 'hymenochaetales']
frames = []
for k in REG:
    cols = {}
    for s in SERIES:
        d = {}
        for fn in glob.glob(f'{INAT}/{k}_*_{s}.json'): d.update(json.load(open(fn)))
        cols[s] = pd.Series(d, dtype=float)
    C = pd.DataFrame(cols); C.index = pd.to_datetime(C.index)
    if C.empty: continue
    idx = pd.date_range(C.index.min().replace(month=1, day=1), min(C.index.max(), pd.Timestamp('2026-12-03')), freq='D')
    C = C.reindex(idx).fillna(0)                      # the histogram omits days with no records: those are true zeros
    W = []
    for fn in sorted(glob.glob(f'{IEM}/{k}_*.json')):
        j = json.load(open(fn)); w = pd.DataFrame(j['rows']); w['date'] = pd.to_datetime(w['date']); W.append(w.set_index('date').apply(pd.to_numeric, errors='coerce'))
    if not W: continue
    Wm = pd.concat(W).groupby(level=0).mean(numeric_only=True); Wm['n_points'] = len(W)
    T = C.join(Wm, how='left'); T.index.name = 'date'; T.insert(0, 'region', k); frames.append(T.reset_index())
D = pd.concat(frames); D = D.rename(columns={'daily_precip_in': 'rain_in', 'climate_daily_precip_in': 'norm_in', 'avg_dewpoint_f': 'dew_f', 'daily_high_f': 'tmax_f', 'daily_low_f': 'tmin_f'})
D.to_csv(OUT, index=False)
print('rows', len(D), 'regions', D.region.nunique(), '| dates', D.date.min().date(), D.date.max().date())
D['month'] = D.date.dt.month; D['year'] = D.date.dt.year
g = D.groupby('region')
Q = pd.DataFrame({'days': g.size(), 'all_records': g['all'].sum(), 'fungi_records': g.fungi.sum(), 'zero_fungi_days_%': g.apply(lambda x: 100 * (x.fungi == 0).mean()),
                  'rain_missing_%': g.apply(lambda x: 100 * x.rain_in.isna().mean()), 'dew_missing_%': g.apply(lambda x: 100 * x.dew_f.isna().mean()),
                  'wx_points': g.n_points.max()}).round(1)
print(Q.to_string())
print('\nDays with fungi records >= 20 (usable for a share), by region:'); print(g.apply(lambda x: int((x.fungi >= 20).sum())).to_string())
print('\nFungi share of all records by month (mean of daily, days with >=50 records):')
S = D[D['all'] >= 50].assign(share=lambda x: x.fungi / x['all']).pivot_table(index='region', columns='month', values='share', aggfunc='mean').round(3); print(S.to_string())
print('\n2026 coverage (last date with records):', D[D['all'] > 0].groupby('region').date.max().min().date())
