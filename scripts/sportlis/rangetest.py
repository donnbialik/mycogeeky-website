import os, time, urllib.request
T = os.environ['EARTHDATA_TOKEN']; u = 'https://data.ghrc.earthdata.nasa.gov/ghrcw-protected/sportlis__1/sportlis_HIST_202007151200_d01.grb'
for a, b in [(0, 40), (21442688, 21442688 + 1693275)]:
    t = time.time()
    try:
        r = urllib.request.urlopen(urllib.request.Request(u, headers={'Authorization': 'Bearer ' + T, 'Range': f'bytes={a}-{b}'}), timeout=120); d = r.read()
        print('ok', r.status, len(d), d[:4], round(time.time() - t, 2), 's', r.geturl()[:60])
    except Exception as e: print('fail', repr(e)[:300], round(time.time() - t, 2), 's')
