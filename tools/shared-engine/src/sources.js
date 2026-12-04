/* FHX sources: every external data source, with endpoints, versions and paging in one place.
   All functions return provenance alongside data. Nothing here invents a value on failure. */
(function (root) {
  const FHX = (root.FHX = root.FHX || {});
  const S = (FHX.sources = {});

  S.ENDPOINTS = {
    padus: 'https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/Manager_Name_PADUS/FeatureServer/0/query',
    states: 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/0/query',
    counties: 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1/query',
    nlcd: 'https://di-nlcd.img.arcgis.com/arcgis/rest/services/USA_NLCD_Annual_LandCover/ImageServer/getSamples',
    evt: 'https://lfps.usgs.gov/arcgis/rest/services/Landfire_LF2024/LF2024_EVT_CONUS/ImageServer/getSamples',
    evh: 'https://lfps.usgs.gov/arcgis/rest/services/Landfire_LF2024/LF2024_EVH_CONUS/ImageServer/getSamples',
    inat: 'https://api.inaturalist.org/v2/observations',
    inatV1: 'https://api.inaturalist.org/v1',
    overpass: ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
  };
  S.LAYER_INFO = {
    padus: 'USGS GAP PAD-US 4.1 (Manager Name feature service), FeatClass Fee/Easement',
    nlcd: 'USGS Annual NLCD land cover, 30 m, year 2024 (mosaic sorted by Year)',
    evt: 'LANDFIRE LF2024 Existing Vegetation Type (EVT), 30 m, CONUS',
    evh: 'LANDFIRE LF2024 Existing Vegetation Height (EVH), 30 m, CONUS',
    inat: 'iNaturalist API v2 observations (public coordinates)',
    states: 'US Census TIGERweb States (current), generalized 0.002°',
    counties: 'US Census TIGERweb Counties (current), generalized 0.002°',
    osm: 'OpenStreetMap via Overpass (out geom)',
  };

  S.STATES = [['AL','Alabama'],['AK','Alaska'],['AZ','Arizona'],['AR','Arkansas'],['CA','California'],['CO','Colorado'],['CT','Connecticut'],['DE','Delaware'],['DC','District of Columbia'],['FL','Florida'],['GA','Georgia'],['HI','Hawaii'],['ID','Idaho'],['IL','Illinois'],['IN','Indiana'],['IA','Iowa'],['KS','Kansas'],['KY','Kentucky'],['LA','Louisiana'],['ME','Maine'],['MD','Maryland'],['MA','Massachusetts'],['MI','Michigan'],['MN','Minnesota'],['MS','Mississippi'],['MO','Missouri'],['MT','Montana'],['NE','Nebraska'],['NV','Nevada'],['NH','New Hampshire'],['NJ','New Jersey'],['NM','New Mexico'],['NY','New York'],['NC','North Carolina'],['ND','North Dakota'],['OH','Ohio'],['OK','Oklahoma'],['OR','Oregon'],['PA','Pennsylvania'],['RI','Rhode Island'],['SC','South Carolina'],['SD','South Dakota'],['TN','Tennessee'],['TX','Texas'],['UT','Utah'],['VT','Vermont'],['VA','Virginia'],['WA','Washington'],['WV','West Virginia'],['WI','Wisconsin'],['WY','Wyoming']];
  // LANDFIRE CONUS layers do not cover AK/HI (separate products); flagged rather than silently sampled.
  S.CONUS = (st) => !['AK', 'HI'].includes(st);

  const arcQuery = async (url, params, label, opts = {}) => FHX.fetchJSON(url, { body: new URLSearchParams(Object.assign({ f: 'json' }, params)), label, timeoutMs: 90000, signal: opts.signal });

  // ---------- State and county boundaries ----------
  S.stateBoundary = async function (st, opts = {}) {
    const key = 'boundary:state:' + st;
    const hit = await FHX.cache.get(key, FHX.TTL_DAYS.boundary);
    if (hit) return Object.assign({ fromCache: true }, hit.v);
    const d = await arcQuery(S.ENDPOINTS.states, { where: "STUSAB='" + st + "'", outFields: 'NAME,STUSAB,STATE', outSR: 4326, maxAllowableOffset: 0.002, geometryPrecision: 5, returnGeometry: true }, 'state boundary', opts);
    const f = d.features?.[0];
    if (!f?.geometry?.rings?.length) throw new FHX.FetchError('No boundary returned for ' + st, 'api');
    const v = { name: f.attributes.NAME, fips: f.attributes.STATE, shape: FHX.geo.fromEsri(f.geometry), retrieved: FHX.todayISO(), source: S.LAYER_INFO.states };
    await FHX.cache.set(key, v);
    return v;
  };
  S.counties = async function (fips, opts = {}) {
    const key = 'boundary:counties:' + fips;
    const hit = await FHX.cache.get(key, FHX.TTL_DAYS.boundary);
    if (hit) return hit.v;
    const out = []; let offset = 0;
    for (let guard = 0; guard < 20; guard++) {
      const d = await arcQuery(S.ENDPOINTS.counties, { where: "STATE='" + fips + "'", outFields: 'NAME,GEOID', outSR: 4326, maxAllowableOffset: 0.002, geometryPrecision: 5, resultOffset: offset, resultRecordCount: 200 }, 'counties', opts);
      const fs = d.features || []; out.push(...fs.map((f) => ({ name: f.attributes.NAME, geoid: f.attributes.GEOID, shape: FHX.geo.fromEsri(f.geometry) })).filter((c) => c.shape));
      offset += fs.length; if (!d.exceededTransferLimit || !fs.length) break;
    }
    await FHX.cache.set(key, out);
    return out;
  };

  // ---------- PAD-US ----------
  S.PADUS_FIELDS = 'OBJECTID,FeatClass,Category,Own_Type,Own_Name,Mang_Type,Mang_Name,Des_Tp,Unit_Nm,Loc_Nm,State_Nm,GIS_Acres,Pub_Access,GAP_Sts,Source_PAID,Date_Est,Src_Date';
  S.padus = async function (st, opts = {}) {
    const key = 'padus:' + st;
    const hit = await FHX.cache.get(key, FHX.TTL_DAYS.padus);
    if (hit) return Object.assign({ fromCache: true, cachedAt: hit.at }, hit.v);
    const features = []; let offset = 0, pages = 0;
    for (let guard = 0; guard < 400; guard++) {
      const d = await arcQuery(S.ENDPOINTS.padus, { where: "State_Nm='" + st + "' AND FeatClass IN ('Fee','Easement')", outFields: S.PADUS_FIELDS, outSR: 4326, maxAllowableOffset: 0.0001, geometryPrecision: 5, resultOffset: offset, resultRecordCount: 2000, orderByFields: 'OBJECTID' }, 'PAD-US page ' + (pages + 1), opts);
      const fs = d.features || []; pages++;
      for (const f of fs) { const shape = FHX.geo.fromEsri(f.geometry); features.push({ a: f.attributes, shape }); }
      offset += fs.length;
      opts.progress?.('PAD-US: ' + features.length + ' records (' + pages + ' pages)'); opts.tick?.(pages, pages + (d.exceededTransferLimit ? 1 : 0));
      if (!d.exceededTransferLimit || !fs.length) break;
    }
    const v = { state: st, features, pages, retrieved: FHX.todayISO(), source: S.LAYER_INFO.padus, complete: true };
    await FHX.cache.set(key, v);
    return v;
  };

  // ---------- Raster point sampling (NLCD / LANDFIRE EVT / EVH) ----------
  // One multipoint request per <= 1000 points; results are joined by locationId (exact, no nearest-point guessing).
  S.RASTERS = {
    nlcd: { url: S.ENDPOINTS.nlcd, extra: { mosaicRule: JSON.stringify({ mosaicMethod: 'esriMosaicAttribute', sortField: 'Year', sortValue: '2024', ascending: false }) } },
    evt: { url: S.ENDPOINTS.evt, extra: {} },
    evh: { url: S.ENDPOINTS.evh, extra: {} },
  };
  S.samplePoints = async function (layer, points, opts = {}) {
    const R = S.RASTERS[layer];
    const out = new Array(points.length).fill(null);
    const CHUNK = opts.chunk || 1000;
    for (let i = 0; i < points.length; i += CHUNK) {
      const chunk = points.slice(i, i + CHUNK);
      const geometry = JSON.stringify({ points: chunk.map((p) => [p.lng, p.lat]), spatialReference: { wkid: 4326 } });
      const d = await FHX.fetchJSON(R.url, { body: new URLSearchParams(Object.assign({ geometry, geometryType: 'esriGeometryMultipoint', returnFirstValueOnly: 'true', f: 'json' }, R.extra)), label: layer + ' samples', timeoutMs: 120000, signal: opts.signal, retries: opts.retries });
      if (!Array.isArray(d.samples)) throw new FHX.FetchError(layer + ': no samples array returned', 'api');
      for (const s of d.samples) {
        const id = Number(s.locationId); const v = Number(String(s.value).split(/[ ,]/)[0]);
        if (Number.isInteger(id) && id >= 0 && id < chunk.length) out[i + id] = Number.isFinite(v) ? v : null;
      }
    }
    return out; // null = no value returned for that point (treated as missing, never as a class)
  };

  // ---------- iNaturalist ----------
  S.resolveTaxon = async function (name, opts = {}) {
    const key = 'taxon:' + name;
    const hit = await FHX.cache.get(key, FHX.TTL_DAYS.taxon);
    if (hit) return hit.v;
    const d = await FHX.fetchJSON(S.ENDPOINTS.inatV1 + '/taxa?' + new URLSearchParams({ q: name, is_active: 'true', per_page: '30' }), { label: 'taxon lookup', signal: opts.signal });
    const t = (d.results || []).find((x) => x.name === name);
    if (!t) throw new FHX.FetchError('Could not resolve taxon "' + name + '"', 'api');
    const v = { id: t.id, name: t.name, rank: t.rank };
    await FHX.cache.set(key, v);
    return v;
  };
  S.INAT_FIELDS = 'id,observed_on,location,obscured,positional_accuracy,geoprivacy,taxon_geoprivacy,quality_grade,user.login,taxon.id,taxon.rank,taxon.name,ofvs.name,ofvs.value';

  /** All observations of taxon in bbox and date window, paged by id_above (no 10k offset ceiling).
      Returns { obs, total, truncated, pages }. maxObs caps work; truncation is reported, never hidden. */
  S.inatBbox = async function (bb, q, opts = {}) {
    const obs = []; let idAbove = 0, total = null, pages = 0;
    const maxObs = q.maxObs ?? 2000;
    while (true) {
      const params = { taxon_id: String(q.taxonId), swlat: bb.s.toFixed(5), swlng: bb.w.toFixed(5), nelat: bb.n.toFixed(5), nelng: bb.e.toFixed(5), d1: q.d1, d2: q.d2, per_page: '200', order_by: 'id', order: 'asc', id_above: String(idAbove), fields: S.INAT_FIELDS };
      if (q.quality) params.quality_grade = q.quality;
      const d = await FHX.fetchJSON(S.ENDPOINTS.inat + '?' + new URLSearchParams(params), { label: 'iNat bbox', signal: opts.signal });
      pages++;
      if (total === null) { total = Number(d.total_results); if (q.splitIfOver != null && total > q.splitIfOver) return { split: true, total, obs: [], pages }; }
      const rs = d.results || [];
      obs.push(...rs);
      if (!rs.length || rs.length < 200 || obs.length >= maxObs) break;
      idAbove = rs[rs.length - 1].id;
    }
    return { obs, total, truncated: Number.isFinite(total) && obs.length < total, pages };
  };

  /** A user's public observations inside a bbox (all dates), paged by id. Used to infer properties already visited.
      taxonId null = all taxa. Unknown usernames raise a clear error (iNat returns HTTP 422). */
  S.inatUserObs = async function (login, bb, taxonId, opts = {}) {
    const key = 'userobs:v1:' + login.toLowerCase() + ':' + (taxonId || 'all') + ':' + [bb.s, bb.w, bb.n, bb.e].map((x) => x.toFixed(2)).join(',');
    const hit = await FHX.cache.get(key, FHX.TTL_DAYS.userobs);
    if (hit) return Object.assign({ fromCache: true }, hit.v);
    const obs = []; let idAbove = 0, total = null, pages = 0; const maxObs = opts.maxObs ?? 30000;
    while (true) {
      const params = { user_login: login, swlat: bb.s.toFixed(4), swlng: bb.w.toFixed(4), nelat: bb.n.toFixed(4), nelng: bb.e.toFixed(4), per_page: '200', order_by: 'id', order: 'asc', id_above: String(idAbove), fields: 'id,location,observed_on,obscured,geoprivacy,taxon_geoprivacy' };
      if (taxonId) params.taxon_id = String(taxonId);
      let d;
      try { d = await FHX.fetchJSON(S.ENDPOINTS.inat + '?' + new URLSearchParams(params), { label: 'iNat user ' + login, signal: opts.signal }); }
      catch (e) { if (e.status === 422) throw new FHX.FetchError('iNaturalist does not recognise the username "' + login + '"', 'user'); throw e; }
      pages++; if (total === null) total = Number(d.total_results);
      const rs = d.results || []; obs.push(...rs);
      opts.progress?.('Your observations (' + login + '): ' + obs.length + ' of ' + total); opts.tick?.(obs.length, total);
      if (!rs.length || rs.length < 200 || obs.length >= maxObs) break;
      idAbove = rs[rs.length - 1].id;
    }
    const v = { login, obs, total, truncated: obs.length < total, pages, retrieved: new Date().toISOString() };
    await FHX.cache.set(key, v);
    return v;
  };

  /** Every observation in the state's bbox carrying a DNA Barcode ITS or Provisional Species Name field
      (two paged field queries, merged by id). Compact records: location, date, observer, labels, hasITS. */
  S.SEQ_FIELDS = ['DNA Barcode ITS', 'Provisional Species Name'];
  S.inatSequenced = async function (bb, taxonId, opts = {}) {
    const key = 'seq:v1:' + taxonId + ':' + [bb.s, bb.w, bb.n, bb.e].map((x) => x.toFixed(2)).join(',');
    const hit = await FHX.cache.get(key, FHX.TTL_DAYS.seq);
    if (hit) return Object.assign({ fromCache: true }, hit.v);
    const byId = new Map(); const totals = {};
    for (const field of S.SEQ_FIELDS) {
      let idAbove = 0, n = 0;
      while (true) {
        const params = { taxon_id: String(taxonId), swlat: bb.s.toFixed(4), swlng: bb.w.toFixed(4), nelat: bb.n.toFixed(4), nelng: bb.e.toFixed(4), per_page: '200', order_by: 'id', order: 'asc', id_above: String(idAbove), fields: 'id,location,observed_on,obscured,geoprivacy,taxon_geoprivacy,user.login,ofvs.name,ofvs.value' };
        params['field:' + field] = '';
        const d = await FHX.fetchJSON(S.ENDPOINTS.inat + '?' + new URLSearchParams(params), { label: 'iNat sequenced', signal: opts.signal });
        if (totals[field] == null) totals[field] = Number(d.total_results);
        const rs = d.results || []; n += rs.length;
        for (const o of rs) {
          if (byId.has(o.id)) continue;
          const ofvs = Array.isArray(o.ofvs) ? o.ofvs : [];
          const labels = [...new Set(ofvs.filter((f) => /^provisional species name$/i.test(String(f.name || '').trim()) && String(f.value || '').trim()).map((f) => String(f.value).trim()))];
          const its = ofvs.some((f) => /dna barcode its/i.test(String(f.name || '')) && String(f.value || '').trim().length > 50);
          byId.set(o.id, { id: o.id, location: o.location, observed_on: o.observed_on, login: o.user?.login || '', obscured: !!(o.obscured || ['obscured', 'private'].includes(o.geoprivacy) || ['obscured', 'private'].includes(o.taxon_geoprivacy)), labels, its });
        }
        opts.tick?.(byId.size, (totals[S.SEQ_FIELDS[0]] || 0) + (totals[S.SEQ_FIELDS[1]] || 0));
        if (!rs.length || rs.length < 200 || n >= 40000) break;
        idAbove = rs[rs.length - 1].id;
      }
    }
    const v = { obs: [...byId.values()], totals, retrieved: new Date().toISOString() };
    await FHX.cache.set(key, v);
    return v;
  };

  // ---------- OpenStreetMap / Overpass (optional supplement) ----------
  S.overpassTiles = function (bb, step = 1.0) {
    const tiles = [];
    const nLat = Math.max(1, Math.ceil((bb.n - bb.s) / step - 1e-9)), nLng = Math.max(1, Math.ceil((bb.e - bb.w) / step - 1e-9));
    const dLat = (bb.n - bb.s) / nLat, dLng = (bb.e - bb.w) / nLng; // equal tiles: no thin slivers
    for (let i = 0; i < nLat; i++) for (let j = 0; j < nLng; j++) tiles.push({ s: +(bb.s + i * dLat).toFixed(4), w: +(bb.w + j * dLng).toFixed(4), n: +(bb.s + (i + 1) * dLat).toFixed(4), e: +(bb.w + (j + 1) * dLng).toFixed(4) });
    return tiles;
  };
  S.overpassQuery = (t) => {
    const b = '(' + t.s + ',' + t.w + ',' + t.n + ',' + t.e + ')';
    return '[out:json][timeout:90];(wr["name"]["leisure"="nature_reserve"]' + b + ';wr["name"]["boundary"="protected_area"]' + b + ';wr["name"]["landuse"="forest"]' + b + ';wr["name"]["leisure"="park"]' + b + ';);out geom qt;';
  };
  S.overpassTile = async function (tile, opts = {}) {
    const key = 'osm:' + [tile.s, tile.w, tile.n, tile.e].join('_');
    const hit = await FHX.cache.get(key, FHX.TTL_DAYS.osm);
    if (hit) return { elements: hit.v, fromCache: true, host: 'cache' };
    const errors = [];
    for (const host of S.ENDPOINTS.overpass) {
      try {
        const d = await FHX.fetchJSON(host, { body: 'data=' + encodeURIComponent(S.overpassQuery(tile)), retries: 2, timeoutMs: 100000, label: 'Overpass tile', signal: opts.signal });
        if (!Array.isArray(d.elements)) throw new FHX.FetchError('Invalid Overpass response', 'parse');
        if (d.remark && /runtime error|timed out/i.test(d.remark)) throw new FHX.FetchError('Overpass: ' + d.remark, 'api');
        const els = d.elements.filter((e) => e.type !== 'node').map((e) => ({ type: e.type, id: e.id, tags: e.tags || {}, geometry: e.geometry, members: e.members?.map((m) => ({ type: m.type, role: m.role, geometry: m.geometry })) }));
        await FHX.cache.set(key, els);
        return { elements: els, fromCache: false, host: FHX.hostOf(host) };
      } catch (e) { if (e.kind === 'aborted') throw e; errors.push(FHX.hostOf(host) + ': ' + e.message); }
    }
    throw new FHX.FetchError(errors.join(' | '), 'network');
  };
})(typeof window !== 'undefined' ? window : globalThis);
