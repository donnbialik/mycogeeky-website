"""Identify the soil layers in one SPoRT-LIS file: parameter code and value ranges over NE Ohio."""
import sys, eccodes, numpy as np
f = open(sys.argv[1], 'rb'); i = 0; lat = lon = None
while True:
    gid = eccodes.codes_grib_new_from_file(f)
    if gid is None: break
    i += 1
    if lat is None:
        lat = eccodes.codes_get_array(gid, 'latitudes'); lon = eccodes.codes_get_array(gid, 'longitudes'); lon = np.where(lon > 180, lon - 360, lon)
        box = (lat > 40.6) & (lat < 41.9) & (lon > -82.4) & (lon < -80.6)
        print('grid', eccodes.codes_get(gid, 'gridType'), 'first', lat[0], lon[0], 'last', lat[-1], lon[-1], 'box cells', box.sum())
    v = eccodes.codes_get_values(gid); miss = eccodes.codes_get(gid, 'missingValue'); w = v[box]; w = w[w != miss]
    g = lambda k: eccodes.codes_get(gid, k) if eccodes.codes_is_defined(gid, k) else ''
    print(i, 'param', g('indicatorOfParameter'), 'table', g('table2Version'), g('indicatorOfTypeOfLevel'), g('topLevel'), g('bottomLevel'), g('stepType'),
          'NE-Ohio min/median/max', np.round([w.min(), np.median(w), w.max()], 4) if len(w) else 'none', sep=' ')
    eccodes.codes_release(gid)
