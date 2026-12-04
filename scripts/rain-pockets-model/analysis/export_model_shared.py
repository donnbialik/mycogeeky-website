"""Fit the app's fruiting-outlook model on all 2018-2025 fungal forays and export it as JSON for the browser.
Inputs the app can compute: daily rain (mm) for the 36 days before the visit (lag 0 = the day before), NASA 10-40 cm soil moisture as a
percentile of that cell's normal for the month (same definition as the live tiles), dew mornings in the last 3 and 7 dawns.
Outcome: a better-than-usual foray (strictly above the collector's own 75th percentile, fit years only). Collector, season and effort are adjusted for and not exported:
the app reports weather relative to a typical day at that time of year."""
import json, glob, numpy as np, pandas as pd, warnings
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) + '/..')
from definitions import better_than_usual, eligible_collectors, dew_flag, FIT_END_YEAR
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import SplineTransformer, OneHotEncoder
from sklearn.metrics import roc_auc_score
warnings.filterwarnings('ignore')
V = pd.read_pickle('visits.pkl'); L = [f'L{k}' for k in range(36)]
V = V.dropna(subset=L + ['lis_v40']).copy()
V = V[(V.n_f >= 1) & (V.n_f >= 0.5 * V.n_all)].copy(); V = V[V.u.isin(eligible_collectors(V, 15))].copy()
V['y'] = better_than_usual(V)
V = V[V.date.dt.year <= FIT_END_YEAR].copy()      # NOTE: fitting on all of 2018-2025 means no 2025 holdout exists for this export; pass an earlier FIT_END_YEAR to hold years out
V['m'] = V.date.dt.month; V['doy'] = V.date.dt.dayofyear; V['fall'] = (V.m >= 9).astype(float); V['effort'] = np.log1p(V.n_all - V.n_f); V['year'] = V.date.dt.year
V = V[V.m.between(5, 11)].reset_index(drop=True)
# soil percentile against the cell's own monthly normal (the live tiles' definition)
LA0, LO0, ST = 25.075, -124.925, 0.03
r = np.round((V.lat.values - LA0) / ST).astype(int); c = np.round((V.lon.values - LO0) / ST).astype(int)
lev = np.array([0, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100], float)
pct = np.full(len(V), np.nan)
for m in range(5, 12):
    Z = np.load(f'clim/clim_{m:02d}.npz'); q = Z['q'].astype(float); s = (V.m == m).values
    qq = q[:, r[s], c[s]]; x = np.round(V.lis_v40.values[s] * 400)
    lo_ = qq[0] - (qq[1] - qq[0]); hi_ = qq[-1] + (qq[-1] - qq[-2]); grid = np.vstack([lo_, qq, hi_])     # 13 knots -> 0..100
    pct[s] = [np.interp(xi, g, lev) if np.all(np.isfinite(g)) and g[-1] < 255 else np.nan for xi, g in zip(x, grid.T)]
V['soilp'] = np.clip(pct, 0, 100) / 100
A = pd.DataFrame([json.loads(l) for l in open('air_daily.jsonl')]); A['d'] = pd.to_datetime(A['d']); A['dew'] = dew_flag(A.t6 - A.td6, 1.0).astype(float); A = A.set_index(['lat', 'lon', 'd'])
V['plat'] = np.select([V.lat < 41.0, V.lat < 41.5], [40.75, 41.25], 41.75); V['plon'] = np.select([V.lon < -81.85, V.lon < -81.15], [-82.2, -81.5], -80.8)
DEW = np.column_stack([A.dew.reindex(pd.MultiIndex.from_arrays([V.plat, V.plon, V.date - pd.Timedelta(days=j + 1)])).values for j in range(7)])
ok = np.isfinite(V.soilp.values) & np.isfinite(DEW).all(1); V = V[ok].reset_index(drop=True); DEW = DEW[ok]
print('forays', len(V), 'collectors', V.u.nunique(), 'good rate', round(V.y.mean(), 3))
# design: weather block first (exported), then adjusters (not exported)
KN = 5; lagb = SplineTransformer(n_knots=KN, degree=3).fit(np.arange(36)[:, None]); LB = lagb.transform(np.arange(36)[:, None])
SK = 4; soilsp = SplineTransformer(n_knots=SK, degree=2, include_bias=False).fit(np.linspace(0, 1, 50)[:, None])
fall = V[['fall']].values
CB = np.log1p(V[L].values.astype(float)) @ LB; S = soilsp.transform(V[['soilp']].values); DW = np.column_stack([DEW[:, :3].sum(1), DEW.sum(1)])
W = np.column_stack([CB, CB * fall, S, DW, DW * fall]); nW = W.shape[1]
col = OneHotEncoder(handle_unknown='ignore').fit(V[['u']]); doy = SplineTransformer(n_knots=6, degree=3).fit(V[['doy']])
ADJ = np.column_stack([col.transform(V[['u']]).toarray(), doy.transform(V[['doy']]), V[['effort']].values])
X = np.column_stack([W, ADJ]); y = V.y.values
# check: within-collector AUC of the weather part alone, leave-one-year-out (the number the app's ranking would get)
def wauc(yy, pp, gg):
    num = den = 0
    for u in np.unique(gg):
        m_ = gg == u
        if 0 < yy[m_].sum() < m_.sum(): num += roc_auc_score(yy[m_], pp[m_]) * m_.sum(); den += m_.sum()
    return num / den
res = []
for yr in sorted(V.year.unique()):
    t = (V.year == yr).values; mdl = LogisticRegression(C=0.5, max_iter=6000).fit(X[~t], y[~t])
    res.append((yr, wauc(y[t], W[t] @ mdl.coef_[0][:nW], V.u.values[t])))
print('leave-one-year-out, weather score alone, within-collector AUC:', [(a, round(b, 3)) for a, b in res], 'mean', round(np.mean([b for _, b in res]), 3))
mdl = LogisticRegression(C=0.5, max_iter=6000).fit(X, y); b = mdl.coef_[0][:nW]
w = W @ b
# centre by month, and the month's typical good-day rate, so the app can say 'chance of a better-than-usual day'
cen = {int(m): float(w[(V.m == m).values].mean()) for m in range(5, 12)}; base = {int(m): float(y[(V.m == m).values].mean()) for m in range(5, 12)}
rel = w - V.m.map(cen).values
cuts = {s: [float(x) for x in np.percentile(rel[(V.fall == (s == 'fall')).values], [20, 40, 60, 80])] for s in ('summer', 'fall')}
# how much better is each fifth, in plain rates (all forays, in-sample)
for s in ('summer', 'fall'):
    mm = (V.fall == (s == 'fall')).values; q = np.digitize(rel[mm], cuts[s]); print(s, 'better-than-usual rate by weather fifth:', [round(y[mm][q == i].mean(), 3) for i in range(5)])
out = {'version': 1, 'trained': '2018-2025 NE Ohio fungal forays (iNaturalist power collectors)', 'n_forays': int(len(V)), 'outcome': 'better-than-usual foray',
       'lag': {'knots': lagb.bsplines_[0].t.tolist(), 'degree': 3, 'n': 36, 'basis': LB.round(6).tolist()},
       'soil': {'knots': soilsp.bsplines_[0].t.tolist(), 'degree': 2, 'drop_first': True},
       'coef': {'rain': b[0:LB.shape[1]].tolist(), 'rain_fall': b[LB.shape[1]:2 * LB.shape[1]].tolist(),
                'soil': b[2 * LB.shape[1]:2 * LB.shape[1] + S.shape[1]].tolist(), 'soil_fall': [0.0] * S.shape[1],
                'dew3': float(b[-4]), 'dew7': float(b[-3]), 'dew3_fall': float(b[-2]), 'dew7_fall': float(b[-1])},
       'centre': cen, 'base_rate': base, 'cuts': cuts, 'dew_thr_c': json.load(open('dew_thr.json')), 'fall_from_month': 9,
       'loyo_within_auc': round(float(np.mean([b_ for _, b_ in res])), 3)}
# soil spline: export a dense lookup instead of knots (simpler and exact in the browser)
g = np.linspace(0, 1, 101); Sg = soilsp.transform(g[:, None])
out['soil_lut'] = {'summer': (Sg @ np.array(out['coef']['soil'])).round(5).tolist(), 'fall': (Sg @ (np.array(out['coef']['soil']) + np.array(out['coef']['soil_fall']))).round(5).tolist()}
out['rain_w'] = {'summer': (LB @ np.array(out['coef']['rain'])).round(6).tolist(), 'fall': (LB @ (np.array(out['coef']['rain']) + np.array(out['coef']['rain_fall']))).round(6).tolist()}
for k in ('lag', 'soil'): out.pop(k)
json.dump(out, open('outlook_model_shared.json', 'w'), indent=0, allow_nan=False)
print('rain weight per log-mm by lag (summer):', np.round(out['rain_w']['summer'][::3], 3)); print('(fall):', np.round(out['rain_w']['fall'][::3], 3))
print('soil effect (summer) at 5/25/50/75/90/99 pct:', [round(out['soil_lut']['summer'][i] - out['soil_lut']['summer'][50], 2) for i in (5, 25, 50, 75, 90, 99)])
print('dew', {k: round(v, 3) for k, v in out['coef'].items() if k.startswith('dew')}, '| cuts', {k: [round(x, 2) for x in v] for k, v in cuts.items()})

# parity sample for the browser implementation
import random; random.seed(1); idx = random.sample(range(len(V)), 6); P = []
for i in idx:
    D = V.date.iloc[i]; hist = [{'date': str((D - pd.Timedelta(days=k + 1)).date()), 'p': float(V[f'L{k}'].iloc[i]) / 25.4} for k in range(36)][::-1]
    dep = {str((D - pd.Timedelta(days=j + 1)).date()): (0.0 if DEW[i, j] else 5.0) for j in range(7)}
    sp = int(round(V.soilp.iloc[i] * 100)); Sg1 = soilsp.transform([[sp / 100]])
    lp = (CB[i] @ b[0:LB.shape[1]]) + fall[i, 0] * (CB[i] @ b[LB.shape[1]:2 * LB.shape[1]]) + (Sg1 @ b[2 * LB.shape[1]:2 * LB.shape[1] + S.shape[1]])[0] + DW[i] @ (b[-4:-2] + fall[i, 0] * b[-2:])
    P.append({'t0': str(D.date()), 'hist': hist, 'dep': dep, 'soil': sp, 'rel_py': float(lp - cen[int(V.m.iloc[i])])})
json.dump(P, open('parity_shared.json', 'w'))
