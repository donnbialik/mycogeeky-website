"""Rain Pockets v3: fit once, per v3/PREREG.md (operational form, Amendment 1). Run: python3 fit_v3.py <region_day.csv> <outdir>"""
import sys, json, hashlib, numpy as np, pandas as pd
sys.path.insert(0, __file__.rsplit('/v3/', 1)[0] + '/regions')
import analyze as A
from analyze import win, ridge, evaluate, subset, prep_region, build_regions, DEV, loyo

def tempfeat(df):
    hi, lo = df.tmax_f, df.tmin_f
    return np.column_stack([win(hi, 1, 3) / 3, win(hi, 4, 7) / 4, win(lo, 1, 3) / 3, win(lo, 4, 7) / 4])

def fit_params(X, y, w, alpha=A.ALPHA):
    w = w / w.mean(); mu = (w[:, None] * X).sum(0) / w.sum(); sd = np.sqrt((w[:, None] * (X - mu) ** 2).sum(0) / w.sum()) + 1e-9
    Z = (X - mu) / sd; b = np.linalg.solve(Z.T @ (w[:, None] * Z) + alpha * np.eye(Z.shape[1]), Z.T @ (w * y)); return mu, sd, b

def main(csv, outdir):
    D = pd.read_csv(csv, parse_dates=['date']); regs = build_regions(D); Rs = {}
    for k, (df, g) in regs.items():
        R = prep_region(df, *g['fleshy'], center_ym=False, extra=tempfeat(df))
        R['X11'] = np.column_stack([R['Xp'], R['Xe']]); R['X7'] = R['Xp']; Rs[k] = R
    names = list(Rs); dev = lambda R: subset(R, np.isin(R['year'], DEV)); out = {'regions': {}}
    def stack(ns, key):
        parts = [dev(Rs[n]) for n in ns]
        return (np.vstack([p[key] for p in parts]), np.concatenate([p['y'] for p in parts]), np.concatenate([p['w'] / p['w'].sum() for p in parts]))
    for k in names:
        Rd = dev(Rs[k])
        if len(Rd['y']) < 500: out['regions'][k] = {'skipped': 'too few days'}; continue
        o = [n for n in names if n != k]; res = {}
        for key in ('X11', 'X7'):
            X, y, w = stack(o, key); mu, sd, b = fit_params(X, y, w); pred = ((Rd[key] - mu) / sd) @ b
            res['loro_' + key], _ = evaluate(Rd, pred)
        Rl = dict(Rd); Rl['Xp'] = Rd['X11']; pl = loyo(Rl); ok = np.isfinite(pl); res['loyo_X11'], _ = evaluate(subset(Rl, ok), pl[ok])
        out['regions'][k] = res; print(k, {a: round(res[a]['r'], 3) for a in ('loro_X11', 'loro_X7')}, 'loyo', round(res['loyo_X11']['r'], 3), res['loyo_X11']['years_pos'], '/', res['loyo_X11']['years'], flush=True)
    rg = {k: v for k, v in out['regions'].items() if 'skipped' not in v}
    g1 = sum(v['loro_X11']['r_lo'] > 0 for v in rg.values()); g2 = sum(v['loyo_X11']['years_pos'] >= 6 for v in rg.values())
    worse = sum(v['loro_X11']['r'] < v['loro_X7']['r'] for v in rg.values())
    out['gate'] = dict(n_regions=len(rg), loro_ci_above_0=g1, loro_pass=g1 >= 12, loyo_6of8=g2, loyo_pass=g2 >= 12, temp_worse_regions=worse, temp_pass=worse <= 4)
    out['gate']['passed'] = bool(out['gate']['loro_pass'] and out['gate']['loyo_pass'] and out['gate']['temp_pass'])
    key = 'X11' if out['gate']['temp_pass'] else 'X7'; out['features_used'] = key
    X, y, w = stack(names, key); mu, sd, b = fit_params(X, y, w)
    model = lambda M: ((M - mu) / sd) @ b
    thr = {}; 
    for k in names:
        Rd = dev(Rs[k]); 
        if len(Rd['y']) >= 500: thr[k] = [float(np.quantile(model(Rd[key]), q)) for q in (1 / 3, 2 / 3)]
    out['y2026'] = {}
    for k in names:
        R6 = subset(Rs[k], Rs[k]['year'] == 2026)
        if len(R6['y']) > 60: out['y2026'][k] = evaluate(R6, model(R6[key]))[0]
    pooled_rows = {'r': None}
    out['y2026_regions_r_ci_above_0'] = int(sum(v['r_lo'] > 0 for v in out['y2026'].values())); out['y2026_n'] = len(out['y2026'])
    spec = dict(version='v3-operational', alpha=A.ALPHA, features=['rain_1', 'rain_2_3', 'rain_4_7', 'rain_8_14', 'rain_15_30', 'dew_3', 'dew_7'] + (['hi_1_3', 'hi_4_7', 'lo_1_3', 'lo_4_7'] if key == 'X11' else []),
                mu=mu.tolist(), sd=sd.tolist(), coef=b.tolist(), tercile_thresholds=thr, dev_years=DEV, target='fleshy (agaricales+boletales) share, climatology and day-of-week removed')
    import os; os.makedirs(outdir, exist_ok=True); json.dump(out, open(f'{outdir}/v3_results.json', 'w'), indent=1)
    sp = json.dumps(spec, indent=1, sort_keys=True); open(f'{outdir}/v3-model.json', 'w').write(sp); print('gate', out['gate']); print('2026 regions r>0 CI', out['y2026_regions_r_ci_above_0'], '/', out['y2026_n'])
    print('model sha256', hashlib.sha256(sp.encode()).hexdigest()); print(dict(zip(spec['features'], np.round(b, 3))))
main(sys.argv[1], sys.argv[2])
