/* Rain Pockets · experimental mushroom outlook (model v3, frozen 2026-12-04; spec and tests: scripts/rain-pockets-model/v3/PREREG.md).
 * For the area (one of 17 tested regions) a spot is in: Below usual / Usual / Above usual, from the weather of the past ~30 days against the usual for the date.
 * It predicts the fleshy-mushroom share of iNaturalist records for the whole area, not mushrooms at a spot, and is being tested in 2027. */
(() => {
'use strict';
const RP = window.RP = window.RP || {};
let DATA = null; const wx = new Map();
const ymd = d => d.toISOString().slice(0, 10), addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const todayLocal = () => ymd(new Date(Date.now() - new Date().getTimezoneOffset() * 6e4));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJ(url, tries = 3) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return await r.json(); if (r.status === 404 || r.status === 400) break; } catch (e) {} await sleep(1200 * (i + 1)); } throw new Error('not reachable'); }
async function load() { if (!DATA) DATA = await getJ('outlook-v3.json'); return DATA; }
function regionFor(lat, lon) { // spots only get an outlook inside a tested region
  let best = null;
  for (const [k, r] of Object.entries(DATA.regions)) { const [s, w, n, e] = r.bbox; if (lat >= s && lat <= n && lon >= w && lon <= e) { const a = (n - s) * (e - w); if (!best || a < best.a) best = { k, a }; } }
  return best && best.k;
}
// the region's weather = mean of a 3x3 grid of IEM daily-analysis points across its box, as in the fit
async function regionWeather(k, day) {
  const key = k + day, hit = wx.get(key); if (hit) return hit; const [s, w, n, e] = DATA.regions[k].bbox, from = addDays(day, -40), to = addDays(day, -1), jobs = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) jobs.push([s + (n - s) * (i + .5) / 3, w + (e - w) * (j + .5) / 3]);
  const p = (async () => { const res = []; for (let q = 0; q < jobs.length; q += 3) res.push(...await Promise.all(jobs.slice(q, q + 3).map(([la, lo]) =>
    getJ(`https://mesonet.agron.iastate.edu/iemre/multiday/${from}/${to}/${la.toFixed(3)}/${lo.toFixed(3)}/json`).then(x => x.data || []))));
    return res; })();
  wx.set(key, p); p.catch(() => wx.delete(key)); return p;
}
const F = { p: 'daily_precip_in', n: 'climate_daily_precip_in', dew: 'avg_dewpoint_f', hi: 'daily_high_f', lo: 'daily_low_f' };
function meanSeries(grids, day) { // date -> field -> mean over points (null if any point lacks it)
  const out = {}; for (let k = 1; k <= 40; k++) { const d = addDays(day, -k); out[d] = {}; for (const [f, name] of Object.entries(F)) {
    const v = grids.map(g => { const r = g.find(x => x.date === d); return r ? r[name] : null; }); out[d][f] = v.some(x => x == null || Number.isNaN(x)) ? null : v.reduce((a, b) => a + b, 0) / v.length; } }
  return out;
}
const sumWin = (S, day, f, a, b) => { let t = 0; for (let k = a; k <= b; k++) { const v = S[addDays(day, -k)] && S[addDays(day, -k)][f]; if (v == null) return null; t += v; } return t; };
function features(S, day) { // the 11 features of the fit, in order
  const x = []; for (const [a, b] of [[1, 1], [2, 3], [4, 7], [8, 14], [15, 30]]) { const r = sumWin(S, day, 'p', a, b), n = sumWin(S, day, 'n', a, b); x.push(r == null || n == null ? null : Math.log((r + .1) / (n + .1))); }
  const m = (f, a, b) => { const t = sumWin(S, day, f, a, b); return t == null ? null : t / (b - a + 1); };
  x.push(m('dew', 1, 3), m('dew', 1, 7), m('hi', 1, 3), m('hi', 4, 7), m('lo', 1, 3), m('lo', 4, 7)); return x;
}
const doy = day => { const d = new Date(day + 'T12:00:00Z'); return Math.min(366, Math.round((d - Date.UTC(d.getUTCFullYear(), 0, 0, 12)) / 864e5)); };
// -> { state:'outside' } | { state:'unavailable' } | { state:'ok', label:'below'|'usual'|'above', region, name, index }
async function forSpot(sp, day) {
  await load(); day = day || todayLocal(); const k = regionFor(sp.lat, sp.lon); if (!k) return { state: 'outside' };
  const ck = 'rp.olk3.' + k + '.' + day; try { const c = JSON.parse(localStorage.getItem(ck)); if (c && c.state === 'ok' && Date.now() - c.t < 6 * 36e5) return c.r; } catch (e) {}
  const R = DATA.regions[k]; let grids; try { grids = await regionWeather(k, day); } catch (e) { return { state: 'unavailable', region: k, name: R.name }; }
  const x = features(meanSeries(grids, day), day); if (x.some(v => v == null)) return { state: 'unavailable', region: k, name: R.name };
  const c = R.clim[doy(day) - 1], idx = x.reduce((a, v, i) => a + ((v - c[i] - DATA.mu[i]) / DATA.sd[i]) * DATA.coef[i], 0);
  const r = { state: 'ok', label: idx < R.thr[0] ? 'below' : idx >= R.thr[1] ? 'above' : 'usual', region: k, name: R.name, index: idx };
  try { localStorage.setItem(ck, JSON.stringify({ state: 'ok', t: Date.now(), r })); } catch (e) {} return r;
}
RP.outlook3 = { forSpot, regionFor: async (lat, lon) => { await load(); return regionFor(lat, lon); }, _features: features, _meanSeries: meanSeries };
})();
