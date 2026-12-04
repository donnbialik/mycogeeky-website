/* FHX core: namespace, utilities, per-host rate limiting, resilient fetch, TTL cache.
   Runs in browsers and in Node (tests). No external dependencies. */
(function (root) {
  const FHX = (root.FHX = root.FHX || {});
  FHX.VERSION = '23.0.0';

  // ---------- small utilities ----------
  FHX.esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  FHX.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  FHX.todayISO = () => {
    try { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); } catch (e) { return new Date().toISOString().slice(0, 10); }
  };
  // Deterministic PRNG (mulberry32) seeded from a string, so sampling and bootstraps are reproducible.
  FHX.seedFrom = (str) => { let h = 2166136261 >>> 0; for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  FHX.rng = (seed) => { let a = (typeof seed === 'number' ? seed : FHX.seedFrom(seed)) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  FHX.km = (a, b) => { const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lng - a.lng) * r; const k = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(k))); };
  FHX.normName = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  FHX.quantile = (arr, q) => { const a = arr.filter(Number.isFinite).sort((x, y) => x - y); if (!a.length) return null; const p = (a.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return a[lo] + (a[hi] - a[lo]) * (p - lo); };

  // ---------- errors ----------
  class FetchError extends Error {
    constructor(message, kind, status) { super(message); this.kind = kind; this.status = status ?? null; }
  }
  FHX.FetchError = FetchError;

  // ---------- per-host rate limiter ----------
  // Every request to a host passes through one queue, so concurrent modules cannot exceed the host budget.
  FHX.HOST_INTERVAL_MS = {
    'api.inaturalist.org': 1100, // iNaturalist asks for <= ~1 request/second
    'services.arcgis.com': 250,
    'lfps.usgs.gov': 400,
    'di-nlcd.img.arcgis.com': 400,
    'tigerweb.geo.census.gov': 400,
    'overpass-api.de': 1500,
    'overpass.private.coffee': 1500,
    'archive-api.open-meteo.com': 600,
    'api.open-meteo.com': 600,
    default: 500,
  };
  const gates = new Map();
  const blockedUntil = new Map();
  FHX.hostOf = (url) => { try { return new URL(url).hostname; } catch (e) { return 'default'; } };
  FHX.gate = function (host) {
    const interval = FHX.HOST_INTERVAL_MS[host] ?? FHX.HOST_INTERVAL_MS.default;
    const prev = gates.get(host) || Promise.resolve(0);
    const next = prev.then(async (lastAt) => {
      const wait = Math.max(0, (blockedUntil.get(host) || 0) - Date.now(), lastAt + interval - Date.now());
      if (wait) await FHX.sleep(wait);
      return Date.now();
    });
    gates.set(host, next.catch(() => Date.now()));
    return next;
  };
  FHX.blockHost = (host, ms) => blockedUntil.set(host, Math.max(blockedUntil.get(host) || 0, Date.now() + ms));

  // Retry-After may be seconds or an HTTP date.
  FHX.retryAfterMs = (h) => {
    if (h == null || h === '') return null;
    if (/^\d+(\.\d+)?$/.test(String(h).trim())) return Math.round(Number(h) * 1000);
    const t = Date.parse(h); return Number.isFinite(t) ? Math.max(0, t - Date.now()) : null;
  };

  // Network event log (diagnostics + provenance).
  FHX.netLog = [];
  const logNet = (e) => { FHX.netLog.push(e); if (FHX.netLog.length > 5000) FHX.netLog.shift(); if (FHX.onNet) try { FHX.onNet(e); } catch (x) {} };

  /**
   * fetchJSON(url, opts)
   * opts: method, body (string or URLSearchParams), headers, retries (default 5), timeoutMs (default 60000),
   *       fetchImpl (for tests), signal (external abort), label
   * Never converts failure into data: throws FetchError(kind: http|timeout|network|api|aborted|parse).
   */
  FHX.fetchJSON = async function (url, opts = {}) {
    const host = FHX.hostOf(url);
    const retries = opts.retries ?? 5;
    const fetchImpl = opts.fetchImpl || FHX.fetchImpl || root.fetch.bind(root);
    const sleep = opts.sleepImpl || FHX.sleep;
    let last;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (opts.signal?.aborted) throw new FetchError('Stopped by user', 'aborted');
      await FHX.gate(host);
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      opts.signal?.addEventListener?.('abort', onAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 60000);
      const t0 = Date.now();
      try {
        const body = opts.body instanceof URLSearchParams ? opts.body.toString() : opts.body;
        const res = await fetchImpl(url, {
          method: opts.method || (body ? 'POST' : 'GET'),
          headers: Object.assign(body ? { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' } : {}, { Accept: 'application/json' }, opts.headers || {}),
          body, signal: controller.signal,
        });
        if (res.status === 429) {
          const ra = FHX.retryAfterMs(res.headers?.get?.('Retry-After'));
          const delay = Math.min(180000, Math.max(ra ?? 0, 15000 * 2 ** attempt));
          FHX.blockHost(host, delay); FHX.onRateLimit?.(host, delay); // cool the whole host, not just this call
          last = new FetchError('HTTP 429 rate limited; cooled ' + Math.round(delay / 1000) + ' s', 'http', 429);
          logNet({ host, url, status: 429, attempt, ms: Date.now() - t0, label: opts.label });
          continue;
        }
        if ([500, 502, 503, 504].includes(res.status)) {
          last = new FetchError('HTTP ' + res.status, 'http', res.status);
          logNet({ host, url, status: res.status, attempt, ms: Date.now() - t0, label: opts.label });
          await sleep(Math.min(30000, 2000 * 2 ** attempt));
          continue;
        }
        if (!res.ok) {
          logNet({ host, url, status: res.status, attempt, ms: Date.now() - t0, label: opts.label });
          throw new FetchError('HTTP ' + res.status, 'http', res.status); // 4xx other than 429: do not retry
        }
        let data;
        try { data = await res.json(); } catch (e) { throw new FetchError('Invalid JSON from ' + host, 'parse'); }
        // ArcGIS returns HTTP 200 with an error object; treat server-side codes as retryable.
        if (data && data.error && typeof data.error === 'object') {
          const code = Number(data.error.code);
          const msg = 'API error ' + code + ': ' + (data.error.message || '') + (data.error.details?.length ? ' (' + data.error.details.join('; ') + ')' : '');
          logNet({ host, url, status: 'api' + code, attempt, ms: Date.now() - t0, label: opts.label });
          if (code === 429 && attempt < retries) { // ArcGIS quota: "Retry after N sec" inside a 200 response
            const m = /retry after (\d+)/i.exec(msg); const delay = Math.min(180000, (m ? Number(m[1]) + 2 : 60) * 1000);
            FHX.blockHost(host, delay); last = new FetchError(msg, 'api', 429); FHX.onRateLimit?.(host, delay); continue;
          }
          if ([500, 502, 503, 504, 498].includes(code) && attempt < retries) { last = new FetchError(msg, 'api', code); await sleep(2000 * 2 ** attempt); continue; }
          throw new FetchError(msg, 'api', code);
        }
        logNet({ host, url, status: res.status, attempt, ms: Date.now() - t0, label: opts.label });
        return data;
      } catch (e) {
        if (e instanceof FetchError && (e.kind === 'http' || e.kind === 'api' || e.kind === 'parse')) throw e;
        if (opts.signal?.aborted) throw new FetchError('Stopped by user', 'aborted');
        const kind = e?.name === 'AbortError' ? 'timeout' : 'network';
        last = new FetchError((kind === 'timeout' ? 'Timed out' : 'Network error') + ' (' + host + '): ' + (e?.message || e), kind);
        logNet({ host, url, status: kind, attempt, ms: Date.now() - t0, label: opts.label });
        await sleep(Math.min(30000, 1500 * 2 ** attempt));
      } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener?.('abort', onAbort);
      }
    }
    throw last || new FetchError('Request failed', 'network');
  };

  // ---------- TTL cache: IndexedDB in browsers, memory in Node ----------
  // Values carry their write time; reads honour a per-call TTL so stale data is never silently reused.
  FHX.cache = (function () {
    const mem = new Map();
    let dbp = null;
    const hasIDB = typeof root.indexedDB !== 'undefined';
    function db() {
      if (!hasIDB) return null;
      if (!dbp) dbp = new Promise((resolve) => {
        try {
          const req = root.indexedDB.open('fhx_v22', 1);
          req.onupgradeneeded = () => req.result.createObjectStore('kv');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      });
      return dbp;
    }
    async function get(key, ttlDays) {
      let rec = mem.get(key);
      if (!rec) {
        const d = await db();
        if (d) rec = await new Promise((res) => { try { const r = d.transaction('kv').objectStore('kv').get(key); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); } catch (e) { res(undefined); } });
        if (rec) mem.set(key, rec);
      }
      if (!rec) return undefined;
      if (ttlDays != null && Date.now() - rec.at > ttlDays * 86400000) return undefined;
      return rec;
    }
    async function set(key, value) {
      const rec = { at: Date.now(), v: value };
      mem.set(key, rec);
      const d = await db();
      if (d) await new Promise((res) => { try { const tx = d.transaction('kv', 'readwrite'); tx.objectStore('kv').put(rec, key); tx.oncomplete = res; tx.onerror = res; tx.onabort = res; } catch (e) { res(); } });
      return rec;
    }
    async function clear(prefix) {
      for (const k of [...mem.keys()]) if (!prefix || k.startsWith(prefix)) mem.delete(k);
      const d = await db();
      if (!d) return;
      await new Promise((res) => {
        try {
          const tx = d.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
          if (!prefix) st.clear(); else { const r = st.openCursor(); r.onsuccess = () => { const c = r.result; if (c) { if (String(c.key).startsWith(prefix)) c.delete(); c.continue(); } }; }
          tx.oncomplete = res; tx.onerror = res;
        } catch (e) { res(); }
      });
    }
    return { get, set, clear, backend: hasIDB ? 'IndexedDB' : 'memory' };
  })();

  FHX.TTL_DAYS = { seq: 7, userobs: 3, padus: 90, boundary: 365, raster: 365, osm: 30, inat: 14, taxon: 30 };
})(typeof window !== 'undefined' ? window : globalThis);
