"""EXPLORATORY follow-up, not in PROTOCOL.md (added after seeing the main results; labelled as such in the write-up).
Question: is the rain/humidity signal just temperature? Compares held-out R^2 of (temperature + dew) with (temperature + dew + the five rain windows),
per region, same targets, splits and centring as analyze.py.  Usage: python3 explore_temp.py REGION_DAY_CSV OUT_JSON"""
import sys, json, numpy as np, pandas as pd
import analyze as A
csv, out = sys.argv[1:3]; D = pd.read_csv(csv, parse_dates=['date']); regs = A.build_regions(D); res = {}
def heldout_pred(R, X):
    pred = np.full(len(R['y']), np.nan)
    for yr in A.DEV:
        te = R['year'] == yr; tr = np.isin(R['year'], A.DEV) & ~te
        if te.sum() < 30 or tr.sum() < 300: continue
        pred[te] = A.ridge(X[tr], R['y'][tr], R['w'][tr])(X[te])
    return pred
for k, (df, g) in regs.items():
    R = A.prep_region(df, *g['all']); dev = np.isin(R['year'], A.DEV); Rd = A.subset(R, dev)
    d = pd.DatetimeIndex(R['date']); doy = d.dayofyear.values; devm = np.isin(R['year'], A.DEV)
    T = np.column_stack([A.win(df.tmax_f, 1, 3) / 3, A.win(df.tmax_f, 4, 7) / 4, A.win(df.tmin_f, 1, 3) / 3, A.win(df.tmin_f, 4, 7) / 4]); T = pd.DataFrame(T, index=df.index).loc[d].values
    T = A.center(A.clim_remove(T, R['w'], doy, devm), R['w'], R['ym'])
    rain, dew = R['Xp'][:, :5], R['Xp'][:, 5:7]
    sets = {'temp': T, 'temp+dew': np.column_stack([T, dew]), 'temp+dew+rain': np.column_stack([T, dew, rain]), 'rain': rain}
    P = {n: heldout_pred(R, X)[dev] for n, X in sets.items()}; ok = np.all([np.isfinite(p) for p in P.values()], axis=0)
    w, y, wk = Rd['w'][ok], Rd['y'][ok], Rd['week'][ok]; sst = (w * y ** 2)
    uw, wi = np.unique(wk, return_inverse=True); S = {n: w * (y - P[n][ok]) ** 2 for n in P}
    M = np.zeros((len(uw), 4))
    for i in range(len(uw)): m = wi == i; M[i] = [S['temp+dew'][m].sum(), S['temp+dew+rain'][m].sum(), sst[m].sum(), S['temp'][m].sum()]
    tot = M.sum(0); b = A.rng.multinomial(len(uw), np.ones(len(uw)) / len(uw), size=1000) @ M; dd = (tot[0] - tot[1]) / tot[2]; db = (b[:, 0] - b[:, 1]) / b[:, 2]
    rr = {n: float(A.r_from(A.wr_stats(w, P[n][ok], y))[0]) for n in P}
    res[k] = dict(r_temp=rr['temp'], r_temp_dew=rr['temp+dew'], r_all=rr['temp+dew+rain'], r_rain_only=rr['rain'], R2_temp_dew=float(1 - tot[0] / tot[2]), R2_all=float(1 - tot[1] / tot[2]),
                  rain_adds=float(dd), lo=float(np.percentile(db, 2.5)), hi=float(np.percentile(db, 97.5)))
    print(k, {a: round(b_, 3) for a, b_ in res[k].items()}, flush=True)
json.dump(res, open(out, 'w'), indent=1)
