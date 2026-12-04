"""Per-region day-of-year climatology of the 11 v3 features (development years, same smoothing as the fit). Derived from the frozen design; hash recorded in the log. Usage: python3 make_clim.py region_day.csv out.json"""
import sys, json, numpy as np, pandas as pd
sys.path.insert(0, __file__.rsplit('/v3/', 1)[0] + '/regions')
import analyze as A
def feats11(df):
    Xp, _ = A.features(df); hi, lo = df.tmax_f, df.tmin_f
    return np.column_stack([Xp, A.win(hi, 1, 3) / 3, A.win(hi, 4, 7) / 4, A.win(lo, 1, 3) / 3, A.win(lo, 4, 7) / 4])
if __name__ == '__main__':
    D = pd.read_csv(sys.argv[1], parse_dates=['date']); out = {}
    for k, (df, g) in A.build_regions(D).items():
        X = feats11(df); f, n = g['fleshy']; ok = (df['all'].values >= A.MIN_ALL) & np.isfinite(X).all(1)
        d = df.index[ok]; ff = f.values[ok]; nn = n.values[ok]; w = 1 / (1 / (ff + .5) + 1 / (nn - ff + .5)); doy = d.dayofyear.values; dev = np.isin(d.year.values, A.DEV)
        raw = X[ok]; rem = A.clim_remove(raw, w, doy, dev); mean = raw - rem; tab = np.full((366, 11), np.nan)
        for dd in range(1, 367):
            m = doy == dd
            if m.any(): tab[dd - 1] = mean[m][0]
        for j in range(11): s = pd.Series(tab[:, j]).interpolate(limit_direction='both'); tab[:, j] = s.values
        out[k] = np.round(tab, 5).tolist()
    json.dump(out, open(sys.argv[2], 'w'))
