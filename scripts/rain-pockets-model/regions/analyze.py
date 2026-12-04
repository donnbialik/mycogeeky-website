"""Cross-region replication analysis, exactly as specified in PROTOCOL.md (committed before this was run).
Usage: python3 analyze.py REGION_DAY_CSV OBS_DIR OUT_DIR [group]   |   python3 analyze.py --selftest"""
import sys, os, json, glob, numpy as np, pandas as pd
ALPHA = 10.0; NBOOT = 1000; WIN = [(1, 1), (2, 3), (4, 7), (8, 14), (15, 30)]; DEV = list(range(2018, 2026)); MIN_ALL = 50; MIN_GROUP_ALL = 10
rng = np.random.default_rng(20261204)

def win(s, a, b, fut=False):
    sg = -1 if fut else 1
    return sum(s.shift(sg * k) for k in range(a, b + 1))

def features(df):
    r, n, dw = df.rain_in, df.norm_in, df.dew_f
    P = np.column_stack([np.log((win(r, a, b) + .1) / (win(n, a, b) + .1)) for a, b in WIN])
    Fu = np.column_stack([np.log((win(r, a, b, True) + .1) / (win(n, a, b, True) + .1)) for a, b in WIN])
    H = np.column_stack([win(dw, 1, 3) / 3, win(dw, 1, 7) / 7])
    return np.column_stack([P, H]), Fu

def center(X, w, g):
    X = np.array(X, float); out = X.copy()
    for k in np.unique(g):
        m = g == k; ww = w[m]; out[m] = X[m] - (ww[:, None] * X[m] if X.ndim > 1 else ww * X[m]).sum(0) / ww.sum()
    return out

def ridge(X, y, w, alpha=ALPHA):
    w = w / w.mean(); mu = (w[:, None] * X).sum(0) / w.sum(); sd = np.sqrt((w[:, None] * (X - mu) ** 2).sum(0) / w.sum()) + 1e-9
    Z = (X - mu) / sd; A = Z.T @ (w[:, None] * Z) + alpha * np.eye(Z.shape[1]); b = np.linalg.solve(A, Z.T @ (w * y))
    return lambda Xn: ((Xn - mu) / sd) @ b

def clim_remove(arr, w, doy, devmask, span=31):
    """Subtract a smooth day-of-year climatology (weighted mean over development years, circular moving average of `span` days) from arr (1-d or 2-d)."""
    A = np.asarray(arr, float); A2 = A[:, None] if A.ndim == 1 else A
    num = np.zeros((366, A2.shape[1])); den = np.zeros(366)
    for d in range(1, 367):
        m = devmask & (doy == d)
        if m.any(): num[d - 1] = (w[m, None] * A2[m]).sum(0); den[d - 1] = w[m].sum()
    k = np.ones(span); pad = span // 2; ext = lambda v: np.concatenate([v[-pad:], v, v[:pad]])
    sn = np.column_stack([np.convolve(ext(num[:, j]), k, 'valid') for j in range(num.shape[1])]); sd = np.convolve(ext(den), k, 'valid')
    mean = sn / np.maximum(sd[:, None], 1e-9); out = A2 - mean[np.minimum(doy, 366) - 1]
    return out[:, 0] if A.ndim == 1 else out

def prep_region(df, f, n, group_mode=False, center_ym=True, extra=None):
    """df: one region, daily index. f, n: numerator / denominator count Series. Returns dict of aligned arrays for eligible rows (past+future features finite)."""
    Xp, Xf = features(df); minn = MIN_GROUP_ALL if group_mode else MIN_ALL
    ok = (df['all'].values >= MIN_ALL) & (n.values >= minn) & np.isfinite(Xp).all(1) & np.isfinite(Xf).all(1)
    if extra is not None: ok &= np.isfinite(extra).all(1)
    d = df.index[ok]; f_ = f.values[ok]; n_ = n.values[ok]
    y = np.log((f_ + .5) / (n_ - f_ + .5)); w = 1 / (1 / (f_ + .5) + 1 / (n_ - f_ + .5))
    ym = (d.year * 100 + d.month).values; dow = d.dayofweek.values; doy = d.dayofyear.values; dev = np.isin(d.year.values, DEV)
    cx = lambda M_: (center(clim_remove(M_, w, doy, dev), w, ym) if center_ym else clim_remove(M_, w, doy, dev))
    y = clim_remove(y, w, doy, dev); y = center(y, w, ym) if center_ym else y; y = center(y, w, dow)
    return dict(date=d, year=d.year.values, ym=ym, week=(d.isocalendar().year.to_numpy(dtype=int) * 100 + d.isocalendar().week.to_numpy(dtype=int)), y=y, w=w, f=f_, n=n_,
                Xp=cx(Xp[ok]), Xf=cx(Xf[ok]), Xe=(cx(extra[ok]) if extra is not None else None), doy=doy)

def wr_stats(w, x, y):  return np.array([w.sum(), (w * x).sum(), (w * y).sum(), (w * x * x).sum(), (w * y * y).sum(), (w * x * y).sum()])
def r_from(S):
    S = np.atleast_2d(S); sw = S[:, 0]; mx = S[:, 1] / sw; my = S[:, 2] / sw
    return (S[:, 5] / sw - mx * my) / np.sqrt((S[:, 3] / sw - mx ** 2) * (S[:, 4] / sw - my ** 2) + 1e-18)

def quintiles(pred, ym):
    q = np.full(len(pred), -1)
    for k in np.unique(ym):
        m = np.where(ym == k)[0]
        if len(m) < 10: continue
        rk = pred[m].argsort().argsort(); q[m] = (5 * rk) // len(m)
    return q

def evaluate(R, pred, extra_sse=None, seed_boot=True):
    """pred aligned with R (held-out rows). Returns r, CI, odds ratio top vs bottom fifth, CI, per-year r."""
    w, y, wk = R['w'], R['y'], R['week']; uw, wi = np.unique(wk, return_inverse=True); nW = len(uw)
    q = quintiles(pred, R['ym']); st = np.zeros((nW, 6)); orst = np.zeros((nW, 4))
    for i in range(nW):
        m = wi == i; st[i] = wr_stats(w[m], pred[m], y[m]); t = m & (q == 4); b = m & (q == 0)
        orst[i] = [R['f'][t].sum(), (R['n'] - R['f'])[t].sum(), R['f'][b].sum(), (R['n'] - R['f'])[b].sum()]
    cnt = rng.multinomial(nW, np.ones(nW) / nW, size=NBOOT)
    rb = r_from(cnt @ st); r = float(r_from(st.sum(0))[0]); S = orst.sum(0); orv = (S[0] / S[1]) / (S[2] / S[3]) if min(S) > 0 else np.nan
    ob = cnt @ orst; orb = (ob[:, 0] / ob[:, 1]) / (ob[:, 2] / ob[:, 3])
    yr = {int(a): float(r_from(wr_stats(w[R['year'] == a], pred[R['year'] == a], y[R['year'] == a]))[0]) for a in np.unique(R['year']) if (R['year'] == a).sum() > 30}
    out = dict(r=r, r_lo=float(np.percentile(rb, 2.5)), r_hi=float(np.percentile(rb, 97.5)), OR=float(orv), OR_lo=float(np.nanpercentile(orb, 2.5)), OR_hi=float(np.nanpercentile(orb, 97.5)),
               years_pos=int(sum(v > 0 for v in yr.values())), years=len(yr), n=int(len(w)))
    return out, (wi, cnt)

def loyo(R, use_future_only=False, both=False, shuffle=False):
    X = R['Xf'] if use_future_only else (np.column_stack([R['Xp'], R['Xf']]) if both else R['Xp'])
    if shuffle:
        X = X.copy()
        for k in np.unique(R['ym']):
            m = np.where(R['ym'] == k)[0]; X[m] = X[rng.permutation(m)]
    pred = np.full(len(R['y']), np.nan)
    for yr in DEV:
        te = R['year'] == yr; tr = np.isin(R['year'], DEV) & ~te
        if te.sum() < 30 or tr.sum() < 300: continue
        pred[te] = ridge(X[tr], R['y'][tr], R['w'][tr])(X[te])
    return pred

def subset(R, m): return {k: (v[m] if isinstance(v, (np.ndarray, pd.Index)) else v) for k, v in R.items()}

def region_results(R):
    dev = np.isin(R['year'], DEV); Rd = subset(R, dev)
    if len(Rd['y']) < 500: return None
    p = loyo(Rd); okp = np.isfinite(p); Rk = subset(Rd, okp); res, (wi, cnt) = evaluate(Rk, p[okp])
    pf = loyo(Rd, use_future_only=True); pb = loyo(Rd, both=True); k2 = np.isfinite(pf) & np.isfinite(pb); Rb = subset(Rd, k2)
    w, y = Rb['w'], Rb['y']; sse_f = w * (y - pf[k2]) ** 2; sse_b = w * (y - pb[k2]) ** 2; sst = w * y ** 2
    uw, wj = np.unique(Rb['week'], return_inverse=True); A = np.zeros((len(uw), 3))
    for i in range(len(uw)): m = wj == i; A[i] = [sse_f[m].sum(), sse_b[m].sum(), sst[m].sum()]
    c2 = rng.multinomial(len(uw), np.ones(len(uw)) / len(uw), size=NBOOT) @ A; S = A.sum(0)
    d = (S[0] - S[1]) / S[2]; db = (c2[:, 0] - c2[:, 1]) / c2[:, 2]
    res.update(past_over_future=float(d), pof_lo=float(np.percentile(db, 2.5)), pof_hi=float(np.percentile(db, 97.5)))
    sh = [evaluate(Rk, loyo(Rd, shuffle=True)[okp])[0]['r'] for _ in range(5)]; res['shuffle_r_mean'] = float(np.mean(sh)); res['shuffle_r_max_abs'] = float(np.max(np.abs(sh)))
    res['replicates'] = bool(res['r_lo'] > 0 and res['years_pos'] >= 6); return res

def build_regions(D, obs_dir=None):
    out = {}
    for k, df in D.groupby('region'):
        df = df.set_index('date').sort_index(); df = df.reindex(pd.date_range(df.index.min(), df.index.max(), freq='D'))
        for c in ['all', 'fungi', 'agaricales', 'boletales', 'polyporales', 'hymenochaetales']: df[c] = df[c].fillna(0)
        g = {'all': (df['fungi'], df['all']), 'fleshy': (df.agaricales + df.boletales, df['all']), 'woody': (df.polyporales + df.hymenochaetales, df['all'])}   # (numerator, denominator)
        if obs_dir and os.path.exists(f'{obs_dir}/{k}_group.json'):
            s = {}
            for t in ('all', 'fungi'):
                d = {}
                for fn in glob.glob(f'{obs_dir}/{k}_*_grp_{t}.json'): d.update(json.load(open(fn)))
                s[t] = pd.Series(d, dtype=float); s[t].index = pd.to_datetime(s[t].index); s[t] = s[t].reindex(df.index).fillna(0)
            g['group'] = (s['fungi'], s['all'], json.load(open(f'{obs_dir}/{k}_group.json')))
        out[k] = (df, g)
    return out

def pooled(Rs, key):
    """leave-one-region-out and 2026 scoring with one pooled model; Rs: {region: R}"""
    res = {}
    def stack(names, mask_fn):
        parts = [mask_fn(Rs[n]) for n in names]; X = np.vstack([p['Xp'] for p in parts]); y = np.concatenate([p['y'] for p in parts])
        w = np.concatenate([p['w'] / p['w'].sum() for p in parts]); return X, y, w
    dev = lambda R: subset(R, np.isin(R['year'], DEV)); y26 = lambda R: subset(R, R['year'] == 2026)
    for name, R in Rs.items():
        others = [n for n in Rs if n != name]; X, y, w = stack(others, dev); model = ridge(X, y, w)
        Rd = dev(R)
        if len(Rd['y']) < 500: continue
        res[name] = {'loro': evaluate(Rd, model(Rd['Xp']))[0]}
    X, y, w = stack(list(Rs), dev); model = ridge(X, y, w)
    for name, R in Rs.items():
        R6 = y26(R)
        if len(R6['y']) > 60: res.setdefault(name, {})['y2026_pooled'] = evaluate(R6, model(R6['Xp']))[0]
        Rd = dev(R)
        if len(Rd['y']) >= 500 and len(R6['y']) > 60:
            local = ridge(Rd['Xp'], Rd['y'], Rd['w']); res[name]['y2026_local'] = evaluate(R6, local(R6['Xp']))[0]
    return res

def selftest():
    n = 365 * 9; idx = pd.date_range('2018-01-01', periods=n); rs = np.random.default_rng(1); rows = []
    for reg, eff in (('plant', 0.5), ('null', 0.0)):
        rain = rs.gamma(0.4, 0.25, n) * (rs.random(n) < .4); norm = np.full(n, .12); dew = 50 + 15 * np.sin(np.arange(n) / 58) + rs.normal(0, 3, n)
        D = pd.DataFrame({'rain_in': rain, 'norm_in': norm, 'dew_f': dew}, index=idx); X, _ = features(D); z = np.nan_to_num((X[:, 1] - np.nanmean(X[:, 1])) / np.nanstd(X[:, 1]))
        nall = rs.integers(300, 900, n); p = 1 / (1 + np.exp(-(-2.3 + .6 * np.sin(np.arange(n) / 58) + eff * z * .5))); fun = rs.binomial(nall, p)
        D['all'] = nall; D['fungi'] = fun; D['agaricales'] = fun // 2; D['boletales'] = 0; D['polyporales'] = fun // 4; D['hymenochaetales'] = 0; D['region'] = reg; rows.append(D.reset_index().rename(columns={'index': 'date'}))
    regs = build_regions(pd.concat(rows)); out = {k: region_results(prep_region(df, *g['all'])) for k, (df, g) in regs.items()}
    for k, v in out.items(): print(k, {a: round(b, 3) if isinstance(b, float) else b for a, b in v.items()})
    assert out['plant']['r'] > 0.15 and out['plant']['replicates'], 'planted effect not recovered'
    assert not out['null']['replicates'] and abs(out['null']['r']) < 0.1, 'null region should not replicate'
    assert abs(out['plant']['shuffle_r_mean']) < 0.08, 'shuffle control should be near zero'; print('selftest passed')

def main(csv, obs, outdir, only=None):
    os.makedirs(outdir, exist_ok=True); D = pd.read_csv(csv, parse_dates=['date']); regs = build_regions(D, obs); table = {}; Rall = {}
    for k, (df, g) in regs.items():
        if only == 'group':       # observer-group variant only (run separately because the observer pull finishes later)
            table[k] = {}
        else:
            R = prep_region(df, *g['all']); Rall[k] = R; table[k] = {'all': region_results(R)}
            for v in ('fleshy', 'woody'): table[k][v] = region_results(prep_region(df, *g[v]))
        if 'group' in g and g['group'][2]['group_fungi'] >= 2000: table[k]['group'] = region_results(prep_region(df, g['group'][0], g['group'][1], True)); table[k]['group_meta'] = {x: g['group'][2][x] for x in ('candidates', 'eligible', 'group_records', 'group_fungi')}
        elif 'group' in g: table[k]['group_meta'] = {x: g['group'][2][x] for x in ('candidates', 'eligible', 'group_records', 'group_fungi')}; table[k]['group'] = None
        print('done', k, flush=True)
    if only != 'group': table['_pooled'] = pooled(Rall, 'all')
    fn = f'{outdir}/results_group.json' if only == 'group' else f'{outdir}/results.json'; json.dump(table, open(fn, 'w'), indent=1, default=float); print('wrote', fn)

if __name__ == '__main__':
    selftest() if sys.argv[1] == '--selftest' else main(*sys.argv[1:4], only=(sys.argv[4] if len(sys.argv) > 4 else None))
