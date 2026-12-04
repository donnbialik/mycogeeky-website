"""Rain Pockets v3 daily logger. Writes one line per region to log/predictions.jsonl BEFORE the day's outcomes exist, chained by hash.
Lead 0 only (weather observed through the day before). Leads 1-3 (forecast weather) are NOT built yet.
Usage: python3 predict_v3.py [YYYY-MM-DD]   (default: today, UTC date)"""
import sys, os, json, hashlib, time, datetime as dt, urllib.request, numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from make_clim import feats11
MODEL = json.load(open(HERE + '/results/v3-model.json')); CLIM = json.load(open(HERE + '/results/v3-clim.json'))
REG = json.load(open(HERE + '/../regions/regions.json'))['regions']
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
def get(u):
    err = None
    for t in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'MycoView research (mycoview.com)'}), timeout=120) as r: return json.load(r)
        except Exception as e: err = e; time.sleep(4 * (t + 1))
    raise err
def region_frame(r, day):
    a, b, c, d = r['bbox']; start = day - dt.timedelta(days=40); end = day - dt.timedelta(days=1); frames = []
    for i in range(3):
        for j in range(3):
            la = a + (c - a) * (i + .5) / 3; lo = b + (d - b) * (j + .5) / 3
            rows = get(f'https://mesonet.agron.iastate.edu/iemre/multiday/{start}/{end}/{la:.3f}/{lo:.3f}/json')['data']
            frames.append(pd.DataFrame(rows).set_index('date')[['daily_precip_in', 'climate_daily_precip_in', 'avg_dewpoint_f', 'daily_high_f', 'daily_low_f']].astype(float)); time.sleep(.4)
    m = sum(frames) / len(frames); m.index = pd.to_datetime(m.index); m = m.reindex(pd.date_range(start, day)); m.columns = ['rain_in', 'norm_in', 'dew_f', 'tmax_f', 'tmin_f']
    return m
def main(day):
    out = []; mh, ch = sha(HERE + '/results/v3-model.json'), sha(HERE + '/results/v3-clim.json'); b = np.array(MODEL['coef']); mu = np.array(MODEL['mu']); sd = np.array(MODEL['sd'])
    assert len(b) == 11, 'model must use 11 features'
    for k, r in REG.items():
        if k not in MODEL['tercile_thresholds']: continue
        df = region_frame(r, day); x = feats11(df)[-1]; ok = bool(np.isfinite(x).all())
        rec = dict(date=str(day), region=k, lead=0, model_sha256=mh, clim_sha256=ch, logged_utc=dt.datetime.utcnow().isoformat() + 'Z', inputs_complete=ok)
        if ok:
            z = x - np.array(CLIM[k])[min(day.timetuple().tm_yday, 366) - 1]; idx = float(((z - mu) / sd) @ b); lo, hi = MODEL['tercile_thresholds'][k]
            rec.update(index=round(idx, 4), label='Below usual' if idx < lo else ('Above usual' if idx >= hi else 'Usual'), features=[round(float(v), 4) for v in x])
        out.append(rec)
    os.makedirs(HERE + '/log', exist_ok=True); p = HERE + '/log/predictions.jsonl'; prev = ''
    if os.path.exists(p):
        L = open(p).read().strip().split('\n'); prev = hashlib.sha256(L[-1].encode()).hexdigest() if L and L[0] else ''
        if any(json.loads(l)['date'] == str(day) for l in L if l): sys.exit(f'{day} already logged')
    with open(p, 'a') as f:
        for rec in out: rec['prev_line_sha256'] = prev; line = json.dumps(rec, sort_keys=True); f.write(line + '\n'); prev = hashlib.sha256(line.encode()).hexdigest()
    return out
if __name__ == '__main__':
    day = dt.date.fromisoformat(sys.argv[1]) if len(sys.argv) > 1 else dt.datetime.utcnow().date()
    for r in main(day): print(r['region'], r.get('label'), r.get('index'))
