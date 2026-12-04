/* FHX atlas: build named properties from PAD-US parcels (+ optional OSM), assign counties,
   and match known/visited/dismissed exclusions by geometry rather than by name or point radius. */
(function (root) {
  const FHX = (root.FHX = root.FHX || {});
  const A = (FHX.atlas = {});
  const G = FHX.geo;

  // PAD-US manager/owner name codes (subset; raw code always shown alongside).
  A.AGENCY = { NPS: 'National Park Service', USFS: 'US Forest Service', FWS: 'US Fish & Wildlife Service', BLM: 'Bureau of Land Management', USACE: 'US Army Corps of Engineers', DOD: 'Dept. of Defense', NRCS: 'NRCS', OTHF: 'Other federal', SDNR: 'State natural resources dept.', SFW: 'State fish & wildlife', SPR: 'State parks & recreation', SDOL: 'State dept. of land', SLB: 'State land board', OTHS: 'Other state', CITY: 'City / municipal', CNTY: 'County', REG: 'Regional agency', SDC: 'State dept. of conservation', NGO: 'Non-governmental org.', PVT: 'Private', UNK: 'Unknown', TRIB: 'Tribal', JNT: 'Joint', UNKL: 'Unknown local', RWD: 'Regional water district', SPEC: 'Special district', DIST: 'Special district' };
  A.ACCESS = { OA: 'Open access (PAD-US)', RA: 'Restricted access (PAD-US)', XA: 'Closed (PAD-US)', UK: 'Unknown (PAD-US)' };

  const GENERIC = /^(unknown|unnamed|vacant|no name|n\/a|open space|park|parcel|lot|tract)\b|\b(doa easement|vacant municipal)\b|^(farm and ranch lands protection program|wetlands reserve program|agricultural conservation easement program|conservation reserve)/i;
  const GENERIC_EXACT = /^(land|lands|property|properties|open space|green ?space|park|parks|parcel|lot|tract|unknown|easement|conservation easement|preserve|nature preserve|wildlife area|natural area|common|commons|reserve|forest|woods|unnamed park)$/i;
  A.isGenericName = (name) => !name || String(name).trim().length < 3 || GENERIC.test(String(name).trim()) || GENERIC_EXACT.test(String(name).trim());

  // Name tokens for matching named sites to properties (designation words removed).
  const STOP = new Set('state park parks metro metroparks metropark metropolitan reservation reserve preserve nature natural area areas forest wildlife the county national recreation recreational of and conservation district management refuge gardens garden arboretum site sites unit land lands memorial'.split(' '));
  A.nameTokens = (s) => FHX.normName(s).split(' ').filter((t) => t.length >= 3 && !STOP.has(t));
  // Tokens equal, or one edit apart for long tokens (catches "Batelle"/"Battelle").
  const lev1 = (a, b) => { if (a === b) return true; if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, ed = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++ed > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return ed + (a.length - i) + (b.length - j) <= 1; };
  const overlap = (A1, B1) => { let k = 0; for (const t of A1) if ([...B1].some((u) => lev1(t, u))) k++; return k; };
  /** Name similarity: share of the shorter token set covered by the other (0..1). */
  A.nameScore = (a, b) => { const A1 = new Set(A.nameTokens(a)), B1 = new Set(A.nameTokens(b)); if (!A1.size || !B1.size) return 0; return overlap(A1, B1) / Math.min(A1.size, B1.size); };
  /** Jaccard similarity of name tokens (used to prefer the most specific match among ties). */
  A.nameJaccard = (a, b) => { const A1 = new Set(A.nameTokens(a)), B1 = new Set(A.nameTokens(b)); const k = overlap(A1, B1); return k / (A1.size + B1.size - k || 1); };

  const hash = (s) => FHX.seedFrom(s).toString(36);

  /** Group PAD-US features into properties: same normalized unit name + manager, and spatially
      connected (part bboxes within linkKm). Same-name units in different places stay separate. */
  A.fromPadus = function (features, st, linkKm = 1.5) {
    const groups = new Map();
    for (const f of features) {
      if (!f.shape) continue;
      const a = f.a, name = (a.Unit_Nm || '').trim();
      const key = FHX.normName(name) + '|' + (a.Mang_Name || '');
      if (!groups.has(key)) groups.set(key, []);
      f.shape._bb = f.shape._bb || G.bbox(f.shape);
      groups.get(key).push(f);
    }
    const props = [];
    for (const fs of groups.values()) {
      // union-find on expanded bbox proximity
      const parent = fs.map((_, i) => i);
      const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      const pad = (bb) => { const dy = linkKm / 110.574, dx = linkKm / (111.32 * Math.cos((((bb.s + bb.n) / 2) * Math.PI) / 180)); return { s: bb.s - dy, n: bb.n + dy, w: bb.w - dx, e: bb.e + dx }; };
      const padded = fs.map((f) => pad(f.shape._bb));
      for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) if (G.bboxIntersects(padded[i], fs[j].shape._bb)) parent[find(i)] = find(j);
      const clusters = new Map();
      fs.forEach((f, i) => { const r = find(i); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r).push(f); });
      for (const members of clusters.values()) props.push(A.makePadusProperty(members, st));
    }
    return props;
  };

  A.makePadusProperty = function (members, st) {
    const a0 = members.slice().sort((x, y) => (y.a.GIS_Acres || 0) - (x.a.GIS_Acres || 0))[0].a;
    const parts = members.map((m) => m.shape);
    const bb = G.partsBbox(parts);
    const largest = parts.slice().sort((p, q) => G.areaKm2(q) - G.areaKm2(p))[0];
    const rep = G.interiorPoint(largest);
    const access = {}, featClass = {}, gap = {}, des = new Set();
    for (const m of members) {
      const ac = m.a.GIS_Acres || 0;
      access[m.a.Pub_Access || 'UK'] = (access[m.a.Pub_Access || 'UK'] || 0) + ac;
      featClass[m.a.FeatClass] = (featClass[m.a.FeatClass] || 0) + ac;
      gap[m.a.GAP_Sts || '?'] = (gap[m.a.GAP_Sts || '?'] || 0) + ac;
      if (m.a.Des_Tp) des.add(m.a.Des_Tp);
    }
    const dominant = (o) => Object.entries(o).sort((x, y) => y[1] - x[1])[0]?.[0];
    const name = (a0.Unit_Nm || '').trim();
    const id = 'P-' + st + '-' + hash(FHX.normName(name) + '|' + (a0.Mang_Name || '') + '|' + rep.lat.toFixed(2) + ',' + rep.lng.toFixed(2));
    return {
      id, name, source: 'PAD-US', state: st,
      manager: a0.Mang_Name || '', managerType: a0.Mang_Type || '', owner: a0.Own_Name || '', ownerType: a0.Own_Type || '',
      designations: [...des], featClass, dominantFeatClass: dominant(featClass), access, dominantAccess: dominant(access), gap, dominantGap: dominant(gap),
      padusAcres: members.reduce((s, m) => s + (m.a.GIS_Acres || 0), 0),
      objectIds: members.map((m) => m.a.OBJECTID), sourcePaids: [...new Set(members.map((m) => m.a.Source_PAID).filter(Boolean))],
      parts, bbox: bb, areaKm2: G.partsArea(parts), rep, nParts: parts.length, aliases: [], osmIds: [], county: null,
    };
  };

  A.assignCounties = function (props, counties) {
    for (const p of props) {
      const c = counties.find((c) => G.contains(c.shape, p.rep.lng, p.rep.lat));
      p.county = c ? c.name : null;
    }
  };

  // Spatial bucket index for fast candidate lookup.
  A.index = function (props, cellDeg = 0.25) {
    const cells = new Map();
    const k = (i, j) => i + ':' + j;
    for (const p of props) {
      const b = p.bbox;
      for (let i = Math.floor(b.s / cellDeg); i <= Math.floor(b.n / cellDeg); i++) for (let j = Math.floor(b.w / cellDeg); j <= Math.floor(b.e / cellDeg); j++) { const key = k(i, j); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(p); }
    }
    return {
      near(lng, lat, radiusKm = 0) {
        const dr = radiusKm / 110 + 1e-9, out = new Set();
        for (let i = Math.floor((lat - dr) / cellDeg); i <= Math.floor((lat + dr) / cellDeg); i++) for (let j = Math.floor((lng - dr * 1.4) / cellDeg); j <= Math.floor((lng + dr * 1.4) / cellDeg); j++) for (const p of cells.get(k(i, j)) || []) out.add(p);
        return [...out];
      },
    };
  };

  /** Match points (known sites, visited coordinates) to properties.
      Returns [{point, property|null, distanceKm, how}] — inside polygon, or nearest boundary within toleranceKm. */
  A.matchPoints = function (points, props, idx, toleranceKm) {
    idx = idx || A.index(props);
    return points.map((pt) => {
      const cands = idx.near(pt.lng, pt.lat, toleranceKm);
      const inside = cands.filter((p) => G.partsContains(p.parts, pt.lng, pt.lat));
      if (inside.length) { inside.sort((a, b) => a.areaKm2 - b.areaKm2); return { point: pt, property: inside[0], all: inside, distanceKm: 0, how: 'inside' }; }
      let best = null, bd = Infinity;
      for (const p of cands) { const d = G.partsDistanceKm(p.parts, pt.lng, pt.lat); if (d < bd) { bd = d; best = p; } }
      return bd <= toleranceKm ? { point: pt, property: best, all: [best], distanceKm: bd, how: 'nearest' } : { point: pt, property: null, all: [], distanceKm: Number.isFinite(bd) ? bd : null, how: 'unmatched' };
    });
  };

  /** Match NAMED sites (e.g. the 52 Ohio anchors): properties within nameRadiusKm whose name matches
      (score >= minScore) are all linked; if none match by name, fall back to the point match and flag it. */
  A.matchNamedPoints = function (points, props, idx, opts = {}) {
    idx = idx || A.index(props);
    const R = opts.nameRadiusKm ?? 3, minScore = opts.minScore ?? 0.75;
    return points.map((pt) => {
      const cands = idx.near(pt.lng, pt.lat, R).map((p) => ({ p, score: A.nameScore(pt.name, p.name), jac: A.nameJaccard(pt.name, p.name), d: G.partsDistanceKm(p.parts, pt.lng, pt.lat) })).filter((c) => c.d <= R && c.score >= minScore);
      if (cands.length) {
        cands.sort((a, b) => b.score - a.score || b.jac - a.jac || b.p.areaKm2 - a.p.areaKm2 || a.d - b.d);
        return { point: pt, property: cands[0].p, all: cands.map((c) => c.p), distanceKm: cands[0].d, how: 'name', score: cands[0].score };
      }
      // Wider search for an unambiguous name (anchor coordinates can be off by several km).
      const far = idx.near(pt.lng, pt.lat, opts.farRadiusKm ?? 15).map((p) => ({ p, score: A.nameScore(pt.name, p.name), jac: A.nameJaccard(pt.name, p.name), d: G.partsDistanceKm(p.parts, pt.lng, pt.lat) })).filter((c) => c.d <= (opts.farRadiusKm ?? 15) && c.score >= 1 && c.jac >= 0.5);
      if (far.length) { far.sort((a, b) => b.jac - a.jac || a.d - b.d); return { point: pt, property: far[0].p, all: far.map((c) => c.p), distanceKm: far[0].d, how: 'name (coordinates ' + far[0].d.toFixed(1) + ' km off)', score: far[0].score }; }
      const m = A.matchPoints([pt], props, idx, opts.toleranceKm ?? 1.5)[0];
      return Object.assign(m, { how: m.property ? 'point-only (no name match)' : 'unmatched' });
    });
  };

  /** Properties whose boundary lies within km of any property in `ids` (vertex-sampled distance). */
  A.adjoining = function (props, ids, km) {
    const base = props.filter((p) => ids.has(p.id)); const out = new Set();
    if (!base.length || !(km >= 0)) return out;
    const pad = (b) => { const dy = km / 110.574, dx = km / (111.32 * Math.cos((((b.s + b.n) / 2) * Math.PI) / 180)); return { s: b.s - dy, n: b.n + dy, w: b.w - dx, e: b.e + dx }; };
    const padded = base.map((b) => ({ b, bb: pad(b.bbox) }));
    for (const p of props) {
      if (ids.has(p.id)) continue;
      const near = padded.filter((x) => G.bboxIntersects(x.bb, p.bbox)); if (!near.length) continue;
      const verts = p.parts.flatMap((q) => q.rings.flat()); const step = Math.max(1, Math.floor(verts.length / 150));
      let hit = false;
      for (let i = 0; i < verts.length && !hit; i += step) for (const x of near) { if (G.partsDistanceKm(x.b.parts, verts[i][0], verts[i][1]) <= km) { hit = true; p.adjoins = x.b.name; break; } }
      if (!hit) { const r = p.rep; for (const x of near) if (G.partsContains(x.b.parts, r.lng, r.lat)) { hit = true; p.adjoins = x.b.name; break; } }
      if (hit) out.add(p.id);
    }
    return out;
  };

  /** Count each user's observations and distinct visit days inside each property.
      Obscured records (public point randomized) cannot be placed and are counted separately. */
  A.userVisits = function (pulls, props, idx) {
    idx = idx || A.index(props);
    const byProp = new Map(); const summary = [];
    for (const pull of pulls) {
      let placed = 0, obscured = 0, outside = 0;
      for (const o of pull.obs) {
        if (o.obscured || o.geoprivacy === 'obscured' || o.geoprivacy === 'private' || o.taxon_geoprivacy === 'obscured' || o.taxon_geoprivacy === 'private') { obscured++; continue; }
        const [lat, lng] = String(o.location || '').split(',').map(Number); if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        const hits = idx.near(lng, lat, 0).filter((p) => G.partsContains(p.parts, lng, lat));
        if (!hits.length) { outside++; continue; }
        placed++;
        for (const p of hits) {
          if (!byProp.has(p.id)) byProp.set(p.id, { obs: 0, days: new Set(), users: new Set(), last: null });
          const v = byProp.get(p.id); v.obs++; v.users.add(pull.login); if (o.observed_on) { v.days.add(pull.login + '|' + o.observed_on); if (!v.last || o.observed_on > v.last) v.last = o.observed_on; }
        }
      }
      summary.push({ login: pull.login, total: pull.total, fetched: pull.obs.length, truncated: pull.truncated, placed, obscured, outside, fromCache: !!pull.fromCache });
    }
    const out = new Map(); for (const [id, v] of byProp) out.set(id, { obs: v.obs, days: v.days.size, users: [...v.users], last: v.last });
    return { byProp: out, summary };
  };

  /** Sequenced observations (ITS or provisional) per property. */
  A.sequencedByProperty = function (seq, props, idx) {
    idx = idx || A.index(props); const m = new Map(); let obscured = 0, placed = 0;
    for (const o of seq.obs) {
      if (o.obscured) { obscured++; continue; }
      const [lat, lng] = String(o.location || '').split(',').map(Number); if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const hits = idx.near(lng, lat, 0).filter((p) => G.partsContains(p.parts, lng, lat)); if (hits.length) placed++;
      for (const p of hits) {
        if (!m.has(p.id)) m.set(p.id, { records: 0, its: 0, labels: new Set(), users: new Set(), days: new Set() });
        const v = m.get(p.id); v.records++; if (o.its) v.its++; for (const l of o.labels) v.labels.add(l.toLowerCase().replace(/\s+/g, ' ')); v.users.add(o.login); if (o.observed_on) v.days.add(o.login + '|' + o.observed_on);
      }
    }
    for (const p of props) { const v = m.get(p.id); p.seq = v ? { records: v.records, its: v.its, labels: v.labels.size, sequencers: v.users.size, days: v.days.size, perDay: v.records / Math.max(1, v.days.size) } : { records: 0, its: 0, labels: 0, sequencers: 0, days: 0, perDay: 0 }; }
    return { obscured, placed, total: seq.obs.length };
  };

  /** Merge OSM elements: an OSM area mostly (>= overlapThreshold of its sample points) inside an existing
      property becomes an alias of it; otherwise it becomes an OSM-only property (access unknown). */
  A.mergeOsm = function (props, elements, st, opts = {}) {
    const idx = A.index(props);
    const report = { elements: elements.length, aliased: 0, added: 0, skippedNoArea: 0, skippedSmall: 0, geometryIssues: 0, duplicates: 0 };
    const added = [], seen = new Set();
    for (const el of elements) {
      const oid = el.type + '/' + el.id; if (seen.has(oid)) { report.duplicates++; continue; } seen.add(oid);
      const name = el.tags?.name; if (!name) continue;
      const { shape, issues } = G.fromOverpass(el);
      if (issues.length) report.geometryIssues++;
      if (!shape) { report.skippedNoArea++; continue; }
      const area = G.areaKm2(shape);
      if (area * 100 < (opts.minHa ?? 0)) { report.skippedSmall++; continue; }
      const pts = G.systematicSample(shape, 25, oid);
      const hits = new Map();
      for (const q of pts) for (const p of idx.near(q.lng, q.lat, 0)) if (G.partsContains(p.parts, q.lng, q.lat)) hits.set(p, (hits.get(p) || 0) + 1);
      const best = [...hits.entries()].sort((a, b) => b[1] - a[1])[0];
      if (best && pts.length && best[1] / pts.length >= (opts.overlapThreshold ?? 0.5)) {
        best[0].aliases.push(name); best[0].osmIds.push(oid); report.aliased++; continue;
      }
      shape._bb = G.bbox(shape);
      const rep = G.interiorPoint(shape);
      added.push({
        id: 'O-' + st + '-' + el.type[0] + el.id, name, source: 'OSM', state: st, manager: el.tags.operator || '', managerType: '', owner: el.tags.owner || '', ownerType: '',
        designations: [el.tags.leisure || el.tags.boundary || el.tags.landuse].filter(Boolean), featClass: {}, dominantFeatClass: 'OSM', access: {}, dominantAccess: el.tags.access ? 'OSM:' + el.tags.access : 'UK', gap: {}, dominantGap: '?',
        padusAcres: null, objectIds: [], sourcePaids: [], parts: [shape], bbox: shape._bb, areaKm2: area, rep, nParts: 1, aliases: [], osmIds: [oid], county: null, geometryIssues: issues,
      });
      report.added++;
    }
    return { props: props.concat(added), report };
  };
})(typeof window !== 'undefined' ? window : globalThis);
