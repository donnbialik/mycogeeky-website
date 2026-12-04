"""Packages the frozen v3 model + region boxes + feature climatology for the app: public/investigate/rain-pockets/outlook-v3.json. Usage: python3 build_app_data.py"""
import json, hashlib, os
H = os.path.dirname(os.path.abspath(__file__)); M = json.load(open(H + '/results/v3-model.json')); C = json.load(open(H + '/results/v3-clim.json')); R = json.load(open(H + '/../regions/regions.json'))['regions']
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
NAMES = {'ne_ohio': 'northeast Ohio', 'pnw_puget_willamette': 'Puget Sound and Willamette Valley', 'norcal_bay': 'San Francisco Bay area', 'socal': 'Southern California', 'co_front_range': 'Colorado Front Range',
         'upper_midwest_mn_wi': 'Minnesota and Wisconsin', 'lower_michigan': 'Lower Michigan', 'new_england': 'New England', 'ny_hudson_ct': 'Hudson Valley and Connecticut', 'mid_atlantic': 'Mid-Atlantic',
         's_appalachians': 'southern Appalachians', 'nc_piedmont': 'North Carolina Piedmont', 'n_florida': 'northern Florida', 'tx_hill_country': 'Texas Hill Country', 'gulf_la_ms': 'Louisiana and Mississippi Gulf', 'il_in': 'Illinois and Indiana', 'ozarks_mo': 'Missouri Ozarks'}
out = dict(version='v3-operational', model_sha256=sha(H + '/results/v3-model.json'), clim_sha256=sha(H + '/results/v3-clim.json'), mu=M['mu'], sd=M['sd'], coef=M['coef'], regions={})
for k, thr in M['tercile_thresholds'].items():
    out['regions'][k] = dict(name=NAMES[k], bbox=R[k]['bbox'], thr=thr, clim=[[round(v, 3) for v in row] for row in C[k]])
dst = H + '/../../../public/investigate/rain-pockets/outlook-v3.json'; json.dump(out, open(dst, 'w'), separators=(',', ':')); print(os.path.getsize(dst), 'bytes', len(out['regions']), 'regions')
