import numpy as np, pandas as pd, warnings, sys
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) + '/..')
from definitions import better_than_usual, eligible_collectors, dew_flag, FIT_END_YEAR
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import SplineTransformer, OneHotEncoder
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score, log_loss
warnings.filterwarnings('ignore')
V = pd.read_pickle('visits.pkl'); L = [f'L{k}' for k in range(36)]
V = V.dropna(subset=L + ['sm07', 'sm728', 'soil4']).copy()
V['year'] = V.date.dt.year; V['doy'] = V.date.dt.dayofyear; V['fall'] = (V.date.dt.month >= 9).astype(float)
V['effort'] = np.log1p(V.n_all - V.n_f)
OUT = sys.argv[1] if len(sys.argv) > 1 else 'rich'
if OUT == 'good':   # fungal forays only (most of the visit's records are fungi); good = strictly above the collector's own 75th percentile of fungi finds (fit years only)
    V = V[(V.n_f >= 1) & (V.n_f >= 0.5 * V.n_all)].copy(); V = V[V.u.isin(eligible_collectors(V, 15))].copy()
    V['y'] = better_than_usual(V)
else:   # general naturalist outings: at least 3 non-fungal records, so 'effort' can't give the answer away (a visit with no other records must hold fungi)
    V = V[(V.n_all - V.n_f) >= 3].copy()
    V['y'] = (V.n_f >= 5).astype(int) if OUT == 'rich' else (V.n_f >= 1).astype(int)
V = V.reset_index(drop=True)
mm = V[L].values.astype(float); X = np.log1p(mm)                            # log rain, mm, lag 0..35
LB = SplineTransformer(n_knots=5, degree=3).fit(np.arange(36)[:, None]).transform(np.arange(36)[:, None])  # lag basis 36 x 7
CB = X @ LB                                                                  # cross-basis
inch = mm / 25.4
def window(r):
    prime = np.where(V.fall.values == 1, inch[:, 6:35].sum(1), inch[:, 6:20].sum(1)); recent = inch[:, 0:6].sum(1)
    s = np.where((prime >= 0.5) & (recent >= 0.25), 2, np.where(prime >= 0.5, 1, 0)); return np.eye(3)[s]
def design(kind, fit=None):
    parts = [fit['col'].transform(V[['u']]).toarray(), fit['doy'].transform(V[['doy']]), V[['effort']].values]
    if kind == 'M1': parts.append(np.log1p(mm[:, 0:7].sum(1))[:, None])
    if kind == 'M2': parts.append(window(None))
    if kind == 'M3':
        sm = V[['sm07', 'sm728']].values; t = V[['soil4']].values
        parts += [CB, CB * V[['fall']].values, (sm - sm.mean(0)) / sm.std(0), (t - 60) / 10, ((t - 60) / 10) ** 2]
    return np.column_stack(parts)
fit = {'col': OneHotEncoder(handle_unknown='ignore').fit(V[['u']]), 'doy': SplineTransformer(n_knots=6, degree=3).fit(V[['doy']])}
D = {k: design(k, fit) for k in ['M0', 'M1', 'M2', 'M3']}
def lift(y, p, top=0.2):
    o = np.argsort(-p); n = int(len(p) * top); return y[o[:n]].mean() / y.mean()
def wauc(y, p, g):   # timing skill: AUC within each collector, weighted by their test visits (collector identity can't help here)
    num = den = 0
    for u in np.unique(g):
        m = g == u
        if 0 < y[m].sum() < m.sum(): num += roc_auc_score(y[m], p[m]) * m.sum(); den += m.sum()
    return num / den if den else np.nan
def evaluate(train, test, label):
    y = V.y.values; res = {}
    for k, M in D.items():
        m = LogisticRegression(C=1.0, max_iter=3000).fit(M[train], y[train]); p = m.predict_proba(M[test])[:, 1]
        res[k] = (roc_auc_score(y[test], p), wauc(y[test], p, V.u.values[test]), log_loss(y[test], p), lift(y[test], p))
    G = np.column_stack([V[['doy', 'effort', 'sm07', 'sm728', 'soil4', 'fall']].values, X, fit['col'].transform(V[['u']]).toarray()])
    g = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, max_leaf_nodes=15, l2_regularization=1.0).fit(G[train], y[train]); p = g.predict_proba(G[test])[:, 1]
    res['M4'] = (roc_auc_score(y[test], p), wauc(y[test], p, V.u.values[test]), log_loss(y[test], p), lift(y[test], p))
    t = pd.DataFrame(res, index=['AUC', 'AUC_within', 'logloss', 'lift@20%']).T.round(3); print(f'\n{label}  (test visits {test.sum()}, positives {V.y.values[test].mean():.1%})'); print(t.to_string()); return t
print(f'outcome: {OUT} | visits {len(V)} | collectors {V.u.nunique()} | years', sorted(V.year.unique()))
yrs = sorted(V.year.unique())
tests = [('holdout 2025-2026', V.year.isin([2025, 2026]).values)] if V.year.max() >= 2025 else []
tests += [(f'leave-out {y}', (V.year == y).values) for y in yrs if (V.year == y).sum() > 500]
allres = []
for lab, te in tests:
    if V.y.values[te].sum() < 30 or V.y.values[~te].sum() < 100: continue
    if V.y.values[te].sum() == te.sum(): continue
    allres.append(evaluate(~te, te, lab))
if allres:
    print('\nMean over tests:'); print(pd.concat(allres).groupby(level=0).mean().round(3).to_string())
# lag curve from M3 on all data (what rain k days back does to the odds of a fungi-rich visit), with week-block bootstrap
y = V.y.values; M = D['M3']; nC = fit['col'].transform(V[['u']]).shape[1] + fit['doy'].transform(V[['doy']]).shape[1] + 1
def curve(idx):
    b = LogisticRegression(C=1.0, max_iter=3000).fit(M[idx], y[idx]).coef_[0]; nb = LB.shape[1]
    return LB @ b[nC:nC + nb], LB @ (b[nC:nC + nb] + b[nC + nb:nC + 2 * nb])
s_all, f_all = curve(np.arange(len(V)))
wk = V.date.dt.to_period('W').astype(str).values; uw = np.unique(wk); ix = {w: np.where(wk == w)[0] for w in uw}; rng = np.random.default_rng(1)
B = [curve(np.concatenate([ix[w] for w in rng.choice(uw, len(uw))])) for _ in range(int(sys.argv[2]) if len(sys.argv) > 2 else 30)]
sb = np.array([b[0] for b in B]); fb = np.array([b[1] for b in B])
out = pd.DataFrame({'summer': s_all, 's_lo': np.percentile(sb, 2.5, 0), 's_hi': np.percentile(sb, 97.5, 0), 'fall': f_all, 'f_lo': np.percentile(fb, 2.5, 0), 'f_hi': np.percentile(fb, 97.5, 0)}).round(3)
out.index.name = 'lag_days'; out.to_csv(f'lagcurve_{OUT}.csv'); print('\nLag curve (log-odds per log-unit rain on that day; lag 0 = night before):'); print(out.iloc[::3].to_string())
