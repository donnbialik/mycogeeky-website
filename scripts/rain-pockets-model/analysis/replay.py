"""Forecast replay: how well does the score rank days when issued L mornings ahead (L = 0,1,2,3,5,7)?
Model fit on 2018-2023 (rain lag curve + NASA soil sweet-spot spline + regional dew), tested on 2024-2025 visits.
At lead L: rain the app could not yet see (days after the issue morning) comes from the archived forecast made on that morning;
NASA soil is the value on the issue morning (persistence); dew mornings after the issue come from the forecast.
Also a 'no forecast' version (unseen rain = 0, unseen dew = typical) to show what forecasts add.  Usage: python3 replay.py good|rich [raw|rescaled]   (default raw = what the app does: forecast rain is used as issued)"""
import sys, json, numpy as np, pandas as pd, warnings
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) + '/..')
from definitions import better_than_usual, eligible_collectors, dew_flag, FIT_END_YEAR
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import SplineTransformer, OneHotEncoder
from sklearn.metrics import roc_auc_score
warnings.filterwarnings('ignore')
OUT = sys.argv[1]; RAIN = sys.argv[2] if len(sys.argv) > 2 else 'raw'; assert RAIN in ('raw', 'rescaled')
V = pd.read_pickle('visits.pkl'); L = [f'L{k}' for k in range(36)]
V = V.dropna(subset=L + ['lis_v40']).copy()
V['year'] = V.date.dt.year; V['doy'] = V.date.dt.dayofyear; V['m'] = V.date.dt.month; V['fall'] = (V.m >= 9).astype(float)
V['effort'] = np.log1p(V.n_all - V.n_f)
if OUT == 'good':
    V = V[(V.n_f >= 1) & (V.n_f >= 0.5 * V.n_all)].copy(); V = V[V.u.isin(eligible_collectors(V, 15))].copy()
    V['y'] = better_than_usual(V)
else:
    V = V[(V.n_all - V.n_f) >= 3].copy(); V['y'] = (V.n_f >= 5).astype(int)
V = V[V.year <= 2025].reset_index(drop=True)
V['plat'] = np.select([V.lat < 41.0, V.lat < 41.5], [40.75, 41.25], 41.75); V['plon'] = np.select([V.lon < -81.85, V.lon < -81.15], [-82.2, -81.5], -80.8)
# --- regional ERA5 dawn dew (truth) and archived forecasts
A = pd.DataFrame([json.loads(l) for l in open('air_daily.jsonl')]); A['d'] = pd.to_datetime(A['d']); A['dep'] = A.t6 - A.td6; A = A.set_index(['lat', 'lon', 'd'])
F = pd.read_json('fc_daily.jsonl', lines=True); F['d'] = pd.to_datetime(F['d']); F = F.set_index(['lat', 'lon', 'd'])
def at(T, col, days_back):
    idx = pd.MultiIndex.from_arrays([V.plat, V.plon, V.date - pd.Timedelta(days=int(days_back))]); return T[col].reindex(idx).values
# bias factors for forecast rain by lead (match the mean of radar rain over the same days and points), and dew thresholds by lead
truth_p = np.nanmean(V[L].values[:, 0]); fac = {}; thr = {}
era_dew_rate = dew_flag(A.dep, 1.0).mean()
for N in range(8):
    fac[N] = np.nanmean(V.L0.values) / np.nanmean(at(F, f'p{N}', 1)); dep = (F[f't6_{N}'] - F[f'td6_{N}']).dropna(); thr[N] = np.quantile(dep, era_dew_rate)   # decided with dew_flag (tolerance) below
print('rain scale by lead', {k: round(v, 2) for k, v in fac.items()}, '| dew threshold C by lead', {k: round(v, 2) for k, v in thr.items()})
# --- NASA soil at any morning: lookup into the yearly grids
import glob
Z = {int(f[-8:-4]): np.load(f) for f in glob.glob('sportlis/sportlis_neo_*.npz')}
la, lo = Z[2018]['lat'], Z[2018]['lon']; ri = np.abs(la[None, :] - V.lat.values[:, None]).argmin(1); ci = np.abs(lo[None, :] - V.lon.values[:, None]).argmin(1)
dayix = {y: {d: i for i, d in enumerate(z['days'])} for y, z in Z.items()}
def lis_at(days_back):
    out = np.full(len(V), np.nan); d = V.date - pd.Timedelta(days=int(days_back))
    for y in Z:
        m = (d.dt.year == y).values
        if not m.any(): continue
        di = d[m].dt.strftime('%Y-%m-%d').map(dayix[y]); ok = di.notna().values; idx = np.where(m)[0][ok]
        out[idx] = Z[y]['vsm10_40'][di[ok].astype(int).values, ri[idx], ci[idx]].astype(float)
    return out
# --- features
train = (V.year <= 2023).values; test = ~train
mon = V.m.values
def soil_pct(x):   # within-month percentile against the training years
    p = np.full(len(x), np.nan)
    for mm in np.unique(mon):
        ref = np.sort(V.lis_v40.values[train & (mon == mm)]); s = mon == mm; p[s] = np.searchsorted(ref, x[s]) / max(len(ref), 1)
    return np.clip(p, 0, 1)
LB = SplineTransformer(n_knots=5, degree=3).fit(np.arange(36)[:, None]).transform(np.arange(36)[:, None])
SP = SplineTransformer(n_knots=4, degree=2, include_bias=False).fit(np.linspace(0, 1, 50)[:, None])
col = OneHotEncoder(handle_unknown='ignore').fit(V[['u']]); doy = SplineTransformer(n_knots=6, degree=3).fit(V[['doy']])
fall = V[['fall']].values
B0 = np.column_stack([col.transform(V[['u']]).toarray(), doy.transform(V[['doy']]), V[['effort']].values])
def design(rain_mm, soil, dew3, dew7):
    CB = np.log1p(rain_mm) @ LB; s = SP.transform(soil[:, None]); dw = np.column_stack([dew3, dew7])
    return np.column_stack([B0, CB, CB * fall, s, s * fall, dw, dw * fall])
dep_true = np.column_stack([at(A, 'dep', j + 1) for j in range(7)])        # dawns D-1 .. D-7
dew_true = dew_flag(dep_true, 1.0).astype(float)
X0 = design(V[L].values.astype(float), soil_pct(V.lis_v40.values), dew_true[:, :3].sum(1), dew_true.sum(1))
ok = np.isfinite(X0).all(1)
y = V.y.values; U = V.u.values
m_full = LogisticRegression(C=0.5, max_iter=5000).fit(X0[train & ok], y[train & ok])
m_seas = LogisticRegression(C=0.5, max_iter=5000).fit(B0[train & ok], y[train & ok])
def wauc(yy, pp, gg):
    num = den = 0
    for u in np.unique(gg):
        mm = gg == u
        if 0 < yy[mm].sum() < mm.sum(): num += roc_auc_score(yy[mm], pp[mm]) * mm.sum(); den += mm.sum()
    return num / den
def lead_features(Ld, use_fc=True):
    rain = V[L].values.astype(float).copy()
    for k in range(Ld):                                                     # file D-k ~ calendar day D-k-1, forecast N = L-k-1 days ahead
        N = Ld - k - 1; fc = at(F, f'p{N}', k + 1) * (fac[N] if RAIN == 'rescaled' else 1.0) if use_fc else np.zeros(len(V))
        rain[:, k] = fc
    soil = soil_pct(lis_at(Ld))        # persistence: NASA has no soil forecast, so soil is held at the issue-morning value for all days (the app does the same)
    dew = dew_true.copy()
    for j in range(7):                                                      # dawn D-1-j is after the issue morning D-L when j < L-1
        if j < Ld - 1:
            N = Ld - 1 - j
            dew[:, j] = dew_flag(at(F, f't6_{N}', j + 1) - at(F, f'td6_{N}', j + 1), thr[N]).astype(float) if use_fc else era_dew_rate
    return design(rain, soil, dew[:, :3].sum(1), dew.sum(1))
te = test & ok
wk = V.date.dt.to_period('W').astype(str).values[te]; uw = np.unique(wk); ix = {w: np.where(wk == w)[0] for w in uw}
rng = np.random.default_rng(3); bs = [np.concatenate([ix[w] for w in rng.choice(uw, len(uw))]) for _ in range(150)]
yt, ut = y[te], U[te]; ps = m_seas.predict_proba(B0[te])[:, 1]
rows = []
for Ld in [0, 1, 2, 3, 5, 7]:
    for use_fc in ([True, False] if Ld > 0 else [True]):
        X = lead_features(Ld, use_fc); good = np.isfinite(X[te]).all(1)
        # rows with a missing input are dropped, never filled with zeros or a median
        p = np.full(len(good), np.nan); p[good] = m_full.predict_proba(X[te][good])[:, 1]
        bsg = [b[good[b]] for b in bs]
        d = [wauc(yt[b], p[b], ut[b]) - wauc(yt[b], ps[b], ut[b]) for b in bsg]
        q = np.full(len(good), -1); q[good] = pd.qcut(p[good] - ps[good], 5, labels=False, duplicates='drop')
        rows.append((Ld, 'forecast' if use_fc else 'no forecast', round(good.mean(), 3), wauc(yt[good], p[good], ut[good]), np.mean(d), np.percentile(d, 2.5), np.percentile(d, 97.5),
                     yt[q == 0].mean(), yt[q == q.max()].mean()))
R = pd.DataFrame(rows, columns=['lead_days', 'unseen_days', 'feat_ok', 'AUC_within', 'gain_vs_season', 'lo', 'hi', 'rate_worst_fifth', 'rate_best_fifth'])
print(f'outcome {OUT} | train 2018-2023 visits {int((train & ok).sum())} | test 2024-2025 visits {int(te.sum())} | positives {yt.mean():.1%} | season-only AUC_within {wauc(yt, ps, ut):.4f}')
print(R.round(4).to_string(index=False)); R.to_csv(f'replay_{OUT}_{RAIN}.csv', index=False)
