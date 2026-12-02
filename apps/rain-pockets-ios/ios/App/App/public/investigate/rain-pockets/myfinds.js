/* Rain Pockets · your own iNaturalist fungi records.
 * Connect once (username, checked against iNaturalist), then the app downloads your fungi records once and keeps them in this
 * browser / on this phone, so every spot page, the My spots board and the suggested spots work instantly without a lookup per spot.
 * Later visits fetch only records added since. Records with obscured coordinates are skipped (their public location is
 * deliberately blurred, so they can't be placed at a spot). Suggestions never include places named like a house, home or yard.
 * Nothing is sent anywhere except the iNaturalist requests themselves. */
(() => {
'use strict';
const RP = window.RP = window.RP || {};
const API = 'https://api.inaturalist.org', FUNGI = 47170, KEY = 'rain.myFinds', HIDE = 'rain.mineHidden';
const MAXREC = 20000, FULL_REFRESH_DAYS = 7;
const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } } };
let DB = ls.get(KEY, null), loading = null;
const listeners = new Set();
const emit = () => listeners.forEach(f => { try { f(state()); } catch (e) {} });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJ(u) {
  for (let i = 0; i < 4; i++) {
    try { const r = await fetch(u); if (r.ok) return await r.json(); if (r.status === 429) { await sleep(3000 * (i + 1)); continue; } if (r.status >= 400 && r.status < 500) throw new Error('http ' + r.status); } catch (e) { if (i === 3) throw e; }
    await sleep(800 * (i + 1));
  }
  throw new Error('unreachable');
}
function state() {
  if (!DB) return { connected: false };
  return { connected: true, login: DB.login, name: DB.name, icon: DB.icon, total: DB.total, have: DB.recs ? DB.recs.length : 0, obscured: DB.obscured || 0, fetched: DB.fetched, loading: loading ? loading.progress : null };
}
// look the username up; resolves to {login, name, icon, count} or null
async function lookup(q) {
  q = String(q || '').trim().replace(/^@/, ''); if (!q) return null;
  const d = await getJ(`${API}/v1/users/autocomplete?q=${encodeURIComponent(q)}&per_page=10`);
  const u = (d.results || []).find(x => x.login.toLowerCase() === q.toLowerCase());
  return u ? { login: u.login, name: u.name || '', icon: u.icon_url || '', count: u.observations_count || 0 } : null;
}
async function connect(q) {
  const u = await lookup(q); if (!u) return null;
  if (!DB || DB.login !== u.login) DB = { login: u.login, name: u.name, icon: u.icon, recs: [], total: null, obscured: 0, fetched: 0, maxId: 0 };
  else Object.assign(DB, { name: u.name, icon: u.icon });
  ls.set(KEY, DB); emit(); load(); return u;
}
function disconnect() { DB = null; try { localStorage.removeItem(KEY); } catch (e) {} emit(); }
const FIELDS = 'id,observed_on,location,place_guess,obscured,taxon.name';
// rec = [id, 'YYYY-MM-DD', lat, lon, taxon name, place]
function pack(o, skip) {
  if (!o.observed_on || !o.location) return null;
  if (o.obscured) { skip.n++; return null; }
  const [la, lo] = o.location.split(',').map(Number); if (!isFinite(la) || !isFinite(lo)) return null;
  return [o.id, o.observed_on, +la.toFixed(5), +lo.toFixed(5), o.taxon ? o.taxon.name : '', (o.place_guess || '').slice(0, 80)];
}
// full download (newest first, up to MAXREC), or only records newer than the last one we have
function load(force) {
  if (!DB) return Promise.resolve(null);
  if (loading) return loading.p;
  const fresh = DB.fetched && (Date.now() - DB.fetched) < FULL_REFRESH_DAYS * 864e5 && DB.recs && DB.recs.length;
  const prog = { done: 0, total: DB.total || null };
  const p = (async () => {
    const skip = { n: 0 };
    try {
      if (fresh && !force) {                    // incremental: anything added since
        let above = DB.maxId || 0, add = [];
        for (let page = 0; page < 20; page++) {
          const d = await getJ(`${API}/v2/observations?user_login=${encodeURIComponent(DB.login)}&taxon_id=${FUNGI}&per_page=200&order_by=id&order=asc&id_above=${above}&fields=${FIELDS}`);
          const res = d.results || []; res.forEach(o => { const r = pack(o, skip); if (r) add.push(r); above = Math.max(above, o.id); });
          if (res.length < 200) break; await sleep(1000);
        }
        if (add.length) { const ids = new Set(DB.recs.map(r => r[0])); DB.recs = add.filter(r => !ids.has(r[0])).concat(DB.recs); }
        DB.maxId = above; DB.obscured = (DB.obscured || 0) + skip.n; DB.checked = Date.now();
      } else {                                  // full: newest first
        let below = null, all = [], total = null;
        while (all.length < MAXREC) {
          const d = await getJ(`${API}/v2/observations?user_login=${encodeURIComponent(DB.login)}&taxon_id=${FUNGI}&per_page=200&order_by=id&order=desc${below ? '&id_below=' + below : ''}&fields=${FIELDS}`);
          if (total == null) { total = d.total_results || 0; prog.total = total; }
          const res = d.results || []; if (!res.length) break;
          res.forEach(o => { const r = pack(o, skip); if (r) all.push(r); }); below = res[res.length - 1].id;
          prog.done += res.length; emit();
          if (res.length < 200) break; await sleep(1000);       // iNaturalist asks for about one request a second
        }
        Object.assign(DB, { recs: all, total, obscured: skip.n, fetched: Date.now(), checked: Date.now(), maxId: all.reduce((m, r) => Math.max(m, r[0]), 0) });
      }
      if (!ls.set(KEY, DB)) { DB.recs = DB.recs.slice(0, 8000); ls.set(KEY, DB); }   // storage full: keep the newest
      return state();
    } finally { loading = null; emit(); }
  })();
  loading = { p, progress: prog }; emit(); return p;
}
// refresh quietly if it has been a while (at most every 6 hours)
function refreshIfStale() { if (DB && !loading && (!DB.checked || Date.now() - DB.checked > 6 * 36e5)) load().catch(() => {}); }
const toRad = x => x * Math.PI / 180;
const km = (a, b, c, d) => { const dl = toRad(c - a), dn = toRad(d - b); const h = Math.sin(dl / 2) ** 2 + Math.cos(toRad(a)) * Math.cos(toRad(c)) * Math.sin(dn / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
// your records within r km of a point, grouped by day, newest first: [{date, obs:[{id, taxon:{name}}]}]
function near(lat, lon, r) {
  if (!DB || !DB.recs) return [];
  const dLa = r / 111, dLo = r / (111 * Math.cos(toRad(lat))), by = new Map();
  for (const x of DB.recs) {
    if (Math.abs(x[2] - lat) > dLa || Math.abs(x[3] - lon) > dLo || km(lat, lon, x[2], x[3]) > r) continue;
    const a = by.get(x[1]) || []; a.push({ id: x[0], taxon: { name: x[4] } }); by.set(x[1], a);
  }
  return [...by.entries()].sort((a, b) => b[0] < a[0] ? -1 : 1).map(([date, obs]) => ({ date, obs }));
}
// places you collect most that aren't saved yet: ~1 km cells, by number of days with fungi
const HOMEISH = /\b(my )?(house|home|yard|backyard|front yard|residence|my place|driveway)\b/i;
function suggestions(spots, n = 5) {
  if (!DB || !DB.recs || !DB.recs.length) return [];
  const hidden = new Set(ls.get(HIDE, [])), cells = new Map();
  for (const x of DB.recs) {
    const k = Math.round(x[2] / 0.01) + '_' + Math.round(x[3] / 0.013);
    let c = cells.get(k); if (!c) { c = { key: k, days: new Set(), lat: 0, lon: 0, n: 0, places: new Map(), last: '' }; cells.set(k, c); }
    c.days.add(x[1]); c.lat += x[2]; c.lon += x[3]; c.n++; if (x[1] > c.last) c.last = x[1];
    const pl = (x[5] || '').split(',')[0].trim(); if (pl) c.places.set(pl, (c.places.get(pl) || 0) + 1);
  }
  const out = [];
  for (const c of cells.values()) {
    if (c.days.size < 5 || hidden.has(c.key)) continue;
    const lat = c.lat / c.n, lon = c.lon / c.n;
    const names = [...c.places.entries()].sort((a, b) => b[1] - a[1]);
    if (names.some(([p]) => HOMEISH.test(p))) continue;                         // never suggest a home
    if (spots.some(s => km(s.lat, s.lon, lat, lon) < 1.5)) continue;           // already saved nearby
    out.push({ key: c.key, lat: +lat.toFixed(5), lon: +lon.toFixed(5), days: c.days.size, last: c.last, name: names.length ? names[0][0].slice(0, 60) : 'Collecting area', alts: names.slice(0, 5).map(([p, k]) => ({ name: p.slice(0, 60), n: k })) });
  }
  // one suggestion per place: merge areas within 2 km of a stronger one, and skip names you've already saved nearby
  const norm = t => t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\b(reservation|park|metro|metropark|preserve|nature|area|trail|the|of)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const pick = [];
  for (const c of out.sort((a, b) => b.days - a.days)) {
    if (pick.some(p => km(p.lat, p.lon, c.lat, c.lon) < 2 || (norm(p.name) === norm(c.name) && km(p.lat, p.lon, c.lat, c.lon) < 6))) continue;
    const nn = norm(c.name);
    if (nn && spots.some(s => km(s.lat, s.lon, c.lat, c.lon) < 5 && (norm(s.name).includes(nn) || nn.includes(norm(s.name))))) continue;
    pick.push(c); if (pick.length >= n) break;
  }
  return pick;
}
function hide(key) { const h = ls.get(HIDE, []); if (!h.includes(key)) h.push(key); ls.set(HIDE, h); emit(); }
RP.mine = { state, lookup, connect, disconnect, load, refreshIfStale, near, suggestions, hide, on: f => { listeners.add(f); return () => listeners.delete(f); } };
})();
