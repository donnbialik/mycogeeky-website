"""Pull SPoRT-LIS soil layers for a lat/lon box, one morning (12Z) file per day, using HTTP range requests for just the needed GRIB messages.
Usage: python extract.py YEAR OUT.npz   (needs EARTHDATA_TOKEN). Box and season set below."""
import os, sys, struct, time, urllib.request, numpy as np, eccodes, pandas as pd
from concurrent.futures import ThreadPoolExecutor
TOKEN = os.environ['EARTHDATA_TOKEN']; YEAR = int(sys.argv[1]); OUT = sys.argv[2]
URL = 'https://data.ghrc.earthdata.nasa.gov/ghrcw-protected/sportlis__1/sportlis_HIST_{d:%Y%m%d}1200_d01.grb'
# (parameter code, top, bottom) -> output name
WANT = {(86, 0, 10): 'vsm0_10', (86, 10, 40): 'vsm10_40', (86, 40, 100): 'vsm40_100',
        (207, 0, 10): 'rsm0_10', (207, 10, 40): 'rsm10_40', (207, 40, 100): 'rsm40_100', (85, 0, 10): 'tsoil0_10'}
LAT0, LAT1, LON0, LON1 = 40.40, 42.10, -82.60, -80.30
def rng(url, a, b):
    for t in range(5):
        try:
            r = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + TOKEN, 'Range': f'bytes={a}-{b}'})
            return urllib.request.urlopen(r, timeout=120).read()
        except Exception as e:
            if '404' in str(e): return None
            time.sleep(4 * (t + 1))
    return None
def fetch(d):
    """Download the whole morning file (one fast request), keep only the wanted messages."""
    url = URL.format(d=d)
    for t in range(4):
        try:
            r = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + TOKEN})
            data = urllib.request.urlopen(r, timeout=300).read(); break
        except Exception as e:
            if '404' in str(e): return d, None
            time.sleep(5 * (t + 1))
    else: return d, None
    out = {}; off = 0
    while off + 40 <= len(data) and data[off:off + 4] == b'GRIB':
        n = int.from_bytes(data[off + 4:off + 7], 'big'); p = data[off + 8:off + 40]
        name = WANT.get((p[8], p[10], p[11]))
        if name: out[name] = data[off:off + n]
        off += n
    return d, (out if len(out) == len(WANT) else None)
days = pd.date_range(f'{YEAR}-04-01', f'{YEAR}-11-30')
G = {}; res = {}; t0 = time.time()
with ThreadPoolExecutor(4) as ex:
    for n, (d, raw) in enumerate(ex.map(fetch, days)):
        if raw is None: res[d] = None; continue
        vals = {}
        for name, buf in raw.items():
            gid = eccodes.codes_new_from_message(buf)
            if 'idx' not in G:
                lat = eccodes.codes_get_array(gid, 'latitudes'); lon = eccodes.codes_get_array(gid, 'longitudes'); lon = np.where(lon > 180, lon - 360, lon)
                ni, nj = eccodes.codes_get(gid, 'Ni'), eccodes.codes_get(gid, 'Nj'); LA = lat.reshape(nj, ni)[:, 0]; LO = lon.reshape(nj, ni)[0]
                G['r'] = np.where((LA >= LAT0) & (LA <= LAT1))[0]; G['c'] = np.where((LO >= LON0) & (LO <= LON1))[0]; G['ni'] = ni; G['nj'] = nj
                G['lat'] = LA[G['r']]; G['lon'] = LO[G['c']]; G['idx'] = 1
            v = eccodes.codes_get_values(gid).reshape(G['nj'], G['ni'])[np.ix_(G['r'], G['c'])]
            miss = eccodes.codes_get(gid, 'missingValue'); v = np.where(v == miss, np.nan, v); eccodes.codes_release(gid)
            vals[name] = v.astype(np.float32)
        res[d] = vals
        if n % 30 == 0: print(YEAR, n, len(days), round(time.time() - t0), 's', flush=True)
okd = [d for d in days if res.get(d)]
np.savez_compressed(OUT, days=np.array([str(d.date()) for d in okd]), lat=G['lat'], lon=G['lon'],
                    **{name: np.stack([res[d][name] for d in okd]).astype(np.float16) for name in WANT.values()})
print('year', YEAR, 'days ok', len(okd), 'of', len(days), 'box', len(G['lat']), 'x', len(G['lon']))
