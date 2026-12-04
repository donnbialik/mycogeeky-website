import json, urllib.request, time
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) + '/..')
from definitions import better_than_usual, eligible_collectors, dew_flag, FIT_END_YEAR
BB = "swlat=40.55&swlng=-82.45&nelat=41.95&nelng=-80.50"   # NE Ohio: Lorain/Medina/Stark east to PA line, Lake Erie to Stark
def get(u):
    with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent':'MycoView research (mycoview.com)'}), timeout=60) as r: return json.load(r)
out = []
for page in range(1, 4):
    d = get(f"https://api.inaturalist.org/v1/observations/observers?{BB}&taxon_id=47170&d1=2018-01-01&d2={FIT_END_YEAR}-12-31&per_page=200&page={page}")
    out += d['results']; time.sleep(1.1)
    if len(d['results']) < 200: break
print('fungi observers in region:', d['total_results'])
pc = [r for r in out if r['observation_count'] >= 100]
print('with >=100 fungi records:', len(pc), '| their fungi records:', sum(r['observation_count'] for r in pc))
tot = get(f"https://api.inaturalist.org/v1/observations?{BB}&taxon_id=47170&d1=2018-01-01&d2={FIT_END_YEAR}-12-31&per_page=0")['total_results']; print('all fungi records in region:', tot)
# how much all-taxa data would each have (to recover blank visits)?
for r in pc:
    u = r['user']['login']; time.sleep(1.1)
    n_all = get(f"https://api.inaturalist.org/v1/observations?{BB}&user_login={u}&d1=2018-01-01&d2={FIT_END_YEAR}-12-31&per_page=0")['total_results']
    r['all_count'] = n_all
json.dump(pc, open('power.json','w'))
for r in sorted(pc, key=lambda r: -r['observation_count']): print(f"{r['user']['login']:28s} fungi {r['observation_count']:6d}  species {r['species_count']:4d}  all-taxa {r['all_count']:7d}  fungi share {r['observation_count']/max(1,r['all_count']):.2f}")
