"""Climatology input: NASA SPoRT-LIS volumetric soil moisture 10-40 cm, whole CONUS grid, every 2nd day at 12Z for one year.
Stored as uint8 (value * 400, so 0.0025 m3/m3 steps; 255 = missing).  Usage: python clim_extract.py YEAR OUT.npz"""
import os, sys, time, urllib.request, numpy as np, pandas as pd, eccodes
from concurrent.futures import ThreadPoolExecutor
TOKEN = os.environ['EARTHDATA_TOKEN']; YEAR = int(sys.argv[1]); OUT = sys.argv[2]
URL = 'https://data.ghrc.earthdata.nasa.gov/ghrcw-protected/sportlis__1/sportlis_HIST_{d:%Y%m%d}1200_d01.grb'
def fetch(d):
    for t in range(4):
        try:
            data = urllib.request.urlopen(urllib.request.Request(URL.format(d=d), headers={'Authorization': 'Bearer ' + TOKEN}), timeout=300).read(); break
        except Exception as e:
            if '404' in str(e): return d, None
            time.sleep(5 * (t + 1))
    else: return d, None
    off = 0
    while off + 40 <= len(data) and data[off:off + 4] == b'GRIB':
        n = int.from_bytes(data[off + 4:off + 7], 'big'); p = data[off + 8:off + 40]
        if (p[8], p[10], p[11]) == (86, 10, 40): return d, data[off:off + n]
        off += n
    return d, None
start = max(pd.Timestamp(f'{YEAR}-01-01'), pd.Timestamp('2015-04-01')); days = pd.date_range(start, f'{YEAR}-12-31', freq='2D')
out = []; kept = []; t0 = time.time()
with ThreadPoolExecutor(4) as ex:
    for n, (d, buf) in enumerate(ex.map(fetch, days)):
        if buf is None: continue
        g = eccodes.codes_new_from_message(buf); v = eccodes.codes_get_values(g); miss = eccodes.codes_get(g, 'missingValue')
        ni, nj = eccodes.codes_get(g, 'Ni'), eccodes.codes_get(g, 'Nj'); eccodes.codes_release(g)
        u = np.where((v == miss) | ~np.isfinite(v), 255, np.clip(np.round(v * 400), 0, 254)).astype(np.uint8).reshape(nj, ni)
        out.append(u); kept.append(str(d.date()))
        if n % 30 == 0: print(YEAR, n, len(days), round(time.time() - t0), 's', flush=True)
np.savez_compressed(OUT, days=np.array(kept), v=np.stack(out))
print('year', YEAR, 'days kept', len(kept), 'of', len(days))
