"""Visits = one collector, one day, one ~2 km site. Fungi counts per visit; blank visits come from days a collector logged other taxa."""
import json, numpy as np, pandas as pd, os
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) + '/..')
from definitions import better_than_usual, eligible_collectors, dew_flag, FIT_END_YEAR
R0, C0 = 1300, 4745
rows = []
import glob
for fn in ['all_obs.jsonl']+sorted(glob.glob('all_obs_[abcde].jsonl')):
  with open(fn) as f:
    for line in f:
        o = json.loads(line)
        if not o['d'] or not o['loc']: continue
        la, lo = map(float, o['loc'].split(',')); rows.append((o['u'], o['d'][:10], la, lo, o['ic'] == 'Fungi', o['tn']))
df = pd.DataFrame(rows, columns=['u', 'date', 'lat', 'lon', 'fungi', 'tn'])
df['site'] = (df.lat / 0.02).round().astype(int).astype(str) + '_' + (df.lon / 0.02).round().astype(int).astype(str)
g = df.groupby(['u', 'date', 'site'])
V = g.agg(lat=('lat', 'median'), lon=('lon', 'median'), n_all=('fungi', 'size'), n_f=('fungi', 'sum')).reset_index()
V['sp_f'] = g.apply(lambda x: x.loc[x.fungi, 'tn'].nunique(), include_groups=False).values
V['date'] = pd.to_datetime(V['date']); V = V[V.date.dt.month.between(5, 11)]
# collectors need >= 20 visits IN THE FIT YEARS (<= FIT_END_YEAR) to be part of the model; later years never decide who is eligible
V = V[V.u.isin(eligible_collectors(V, 20))].copy()
V['ri'] = ((54.995 - V.lat) / 0.01).round().astype(int) - R0; V['cj'] = ((V.lon + 129.995) / 0.01).round().astype(int) - C0
V = V[(V.ri >= 1) & (V.ri < 151) & (V.cj >= 1) & (V.cj < 216)]
# rain history at the visit cell (3x3 mean), lags 0..35; file for date D = 24 h ending ~8 am on D
lag = np.full((len(V), 36), np.nan, np.float32); cache = {}
def day(d):
    if d not in cache:
        p = f'mrms/{d:%Y%m%d}.npy'; cache[d] = np.load(p).astype(np.float32) if os.path.exists(p) else None
    return cache[d]
for n, (d, ri, cj) in enumerate(zip(V.date, V.ri, V.cj)):
    for k in range(36):
        a = day(d - pd.Timedelta(days=k))
        if a is not None: lag[n, k] = np.nanmean(a[ri - 1:ri + 2, cj - 1:cj + 2])
for k in range(36): V[f'L{k}'] = lag[:, k]
# regional soil (ERA5-Land via Open-Meteo archive) and IEM 4-in soil temperature, as of the day before
s = json.load(open('soil.json'))['daily']; S = pd.DataFrame(s); S['time'] = pd.to_datetime(S['time']); S = S.set_index('time')
wx = pd.DataFrame(json.load(open('/home/claude/cvnp/wx.json'))); wx['date'] = pd.to_datetime(wx['date']); wx = wx.set_index('date')
prev = V.date - pd.Timedelta(days=1)
V['sm07'] = S['soil_moisture_0_to_7cm_mean'].reindex(prev).values; V['sm728'] = S['soil_moisture_7_to_28cm_mean'].reindex(prev).values
V['soil4'] = ((wx['soil4t_high_f'] + wx['soil4t_low_f']) / 2).reindex(prev).values
V.to_pickle('visits.pkl')
print('visits', len(V), '| collectors', V.u.nunique(), '| with zero fungi', int((V.n_f == 0).sum()), '| rain history complete', int(np.isfinite(lag).all(1).sum()))
