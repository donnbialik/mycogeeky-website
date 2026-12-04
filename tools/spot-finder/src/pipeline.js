/* FHX pipeline: atlas -> habitat -> effort -> rank. Each stage is resumable (results are cached
   per property), reports exact denominators, and records provenance for export. */
(function (root) {
  const FHX = (root.FHX = root.FHX || {});
  const P = (FHX.pipeline = {});
  const G = FHX.geo, S = FHX.sources, A = FHX.atlas, X = FHX.analysis;

  P.defaultSettings = function () {
    const y = Number(FHX.todayISO().slice(0, 4));
    return {
      state: 'OH', taxonName: 'Agaricomycetes', d1: y - 5 + '-01-01', d2: FHX.todayISO(), quality: 'research,needs_id',
      minAreaHa: 40, minForestHa: 40, includeEasements: false, excludeClosed: false, excludeLandUseNames: true, includeEmergent: false,
      excludePrior: false, myLogins: '', myScope: 'fungi', myMinDays: 2, myMinObs: 20, focusCounties: '', focusPoint: '', focusKm: 0, effortMetric: 'observerDays', maxProvisionalLabels: 10, rankMode: 'perReference', adjoinKm: 0.3, simLevel: 'community', visitedToleranceKm: 0.5, knownToleranceKm: 1.5, sampleDensity: 1, maxObsPerProperty: 2000,
      maxAccuracyM: 500, rarefyN: 50, useOsm: false, minSimilarity: 0.5, shortlistSize: 40,
    };
  };

  P.newRun = (settings) => ({ settings: Object.assign(P.defaultSettings(), settings || {}), props: [], log: [], coverage: {}, started: new Date().toISOString(), boundary: null, taxon: null, matches: {} });
  const log = (run, msg) => { run.log.push({ t: new Date().toISOString(), msg }); };
  P.geomSig = (p) => FHX.seedFrom((p.objectIds.slice().sort((a, b) => a - b).join(',') || p.osmIds.join(',')) + '|' + p.areaKm2.toFixed(4)).toString(36);

  // ---------- Stage 1: property atlas ----------
  P.buildAtlas = async function (run, cb = {}) {
    const s = run.settings, st = s.state;
    s.conus = S.CONUS(st);
    cb.progress?.('Loading state boundary…');
    run.boundary = await S.stateBoundary(st, { signal: cb.signal });
    let counties = [];
    try { counties = await S.counties(run.boundary.fips, { signal: cb.signal }); } catch (e) { log(run, 'County boundaries unavailable: ' + e.message); }
    cb.progress?.('Downloading PAD-US protected-area polygons for ' + run.boundary.name + '…'); cb.stage?.('atlas');
    const pad = await S.padus(st, { signal: cb.signal, progress: cb.progress, tick: (d, t) => cb.tick?.('atlas', d, t) });
    run.coverage.padus = { records: pad.features.length, pages: pad.pages, retrieved: pad.retrieved, fromCache: !!pad.fromCache, complete: pad.complete };
    let props = A.fromPadus(pad.features, st);
    log(run, 'PAD-US: ' + pad.features.length + ' Fee/Easement records grouped into ' + props.length + ' properties.');
    if (s.useOsm) {
      const tiles = S.overpassTiles(G.bbox(run.boundary.shape), 1.0);
      const elements = []; const cov = { tiles: tiles.length, ok: 0, cached: 0, failed: [] };
      for (let i = 0; i < tiles.length; i++) {
        cb.progress?.('OpenStreetMap tile ' + (i + 1) + '/' + tiles.length + ' (' + cov.failed.length + ' failed)…');
        try { const r = await S.overpassTile(tiles[i], { signal: cb.signal }); elements.push(...r.elements); cov.ok++; if (r.fromCache) cov.cached++; }
        catch (e) { if (e.kind === 'aborted') throw e; cov.failed.push({ tile: tiles[i], error: e.message }); }
      }
      const merged = A.mergeOsm(props, elements, st, { minHa: s.minAreaHa });
      props = merged.props; cov.merge = merged.report; run.coverage.osm = cov;
      log(run, 'OSM: ' + cov.ok + '/' + cov.tiles + ' tiles; ' + merged.report.aliased + ' aliased to PAD-US, ' + merged.report.added + ' added.' + (cov.failed.length ? ' PARTIAL: ' + cov.failed.length + ' tiles failed.' : ''));
      for (const p of props) if (p.source === 'OSM') { const t = cov.failed.find((f) => G.bboxIntersects(f.tile, p.bbox)); if (t) p.coverageNote = 'Adjacent OSM tile failed'; }
    }
    if (counties.length) A.assignCounties(props, counties);
    run.props = props;
    run.idIndex = A.index(props);
    await P.loadMyVisits(run, cb);
    await P.loadSequenced(run, cb);
    P.applyUserMatches(run, cb.user || {});
    return run;
  };

  /** Your iNaturalist usernames -> properties you have already visited (no manual coordinate entry). */
  /** A property counts as visited after enough separate days OR one substantial foray. */
  P.isVisited = (v, s) => v.days >= (s.myMinDays || 1) || (s.myMinObs > 0 && v.obs >= s.myMinObs);
  P.loginsOf = (s) => String(s.myLogins || '').split(/[,;\s]+/).map((x) => x.trim().replace(/^@/, '')).filter(Boolean);
  P.loadMyVisits = async function (run, cb = {}) {
    const s = run.settings, logins = P.loginsOf(s);
    run.myVisits = null; run.myPulls = []; if (!logins.length) return;
    cb.stage?.('mine');
    const taxonId = s.myScope === 'all' ? null : (await S.resolveTaxon('Fungi', { signal: cb.signal })).id;
    const bb = G.bbox(run.boundary.shape), pulls = [], errors = [];
    for (const login of logins) {
      try { pulls.push(await S.inatUserObs(login, bb, taxonId, { signal: cb.signal, progress: cb.progress, tick: (d, t) => cb.tick?.('mine', d, t) })); }
      catch (e) { if (e.kind === 'aborted') throw e; errors.push(login + ': ' + e.message); }
    }
    run.myPulls = pulls;
    run.myVisits = Object.assign(A.userVisits(pulls, run.props, run.idIndex), { errors, scope: taxonId ? 'Fungi' : 'all taxa', logins });
    log(run, 'Your observations: ' + run.myVisits.summary.map((x) => x.login + ' ' + x.fetched + '/' + x.total + ' (' + x.placed + ' inside properties, ' + x.obscured + ' obscured)').join('; ') + (errors.length ? ' Errors: ' + errors.join('; ') : ''));
  };

  /** Statewide sequenced observations -> p.seq on every property, and the automatic "proven spots". */
  P.loadSequenced = async function (run, cb = {}) {
    cb.stage?.('seq');
    const fungi = await S.resolveTaxon('Fungi', { signal: cb.signal });
    const seq = await S.inatSequenced(G.bbox(run.boundary.shape), fungi.id, { signal: cb.signal, tick: (d, t) => cb.tick?.('seq', d, t) });
    run.seqSummary = Object.assign(A.sequencedByProperty(seq, run.props, run.idIndex), { totals: seq.totals, retrieved: seq.retrieved, fromCache: !!seq.fromCache });
    log(run, 'Sequenced observations: ' + run.seqSummary.total + ' (' + run.seqSummary.placed + ' inside properties, ' + run.seqSummary.obscured + ' obscured).');
  };
  /** Proven spots: real properties with substantial sequencing (>= minRecords ITS/provisional records on >= 2 days),
      ranked by sequenced records. Reflects where people chose to sequence, not only where fungi are. */
  P.provenSpots = function (run, opts = {}) {
    const s = run.settings, minRec = opts.minRecords ?? 10;
    return run.props.filter((p) => p.seq && p.seq.records >= minRec && p.seq.days >= 2 && p.areaKm2 * 100 >= s.minAreaHa && !FHX.atlas.isGenericName(p.name) && p.dominantFeatClass !== 'Easement')
      .sort((a, b) => b.seq.records - a.seq.records);
  };
  /** Centre of the user's own observations (median), for the default "near my observations" search. */
  P.myCentre = function (run) {
    const pts = []; for (const pull of run.myPulls || []) for (const o of pull.obs) { const [a, b] = String(o.location || '').split(',').map(Number); if (Number.isFinite(a) && Number.isFinite(b) && !o.obscured) pts.push([a, b]); }
    if (pts.length < 5) return null;
    return { lat: FHX.quantile(pts.map((x) => x[0]), 0.5), lng: FHX.quantile(pts.map((x) => x[1]), 0.5), n: pts.length };
  };

  /** Resolve known sites, visited coordinates, prior suggestions and tags to property IDs. */
  P.applyUserMatches = function (run, user) {
    const s = run.settings, idx = run.idIndex || (run.idIndex = A.index(run.props));
    const known = A.matchNamedPoints(user.knownPoints || [], run.props, idx, { toleranceKm: s.knownToleranceKm });
    run.anchorOffsets = known.filter((m) => /km off/.test(m.how)).map((m) => ({ site: m.point.name, km: m.distanceKm, property: m.property.name }));
    const visited = A.matchPoints(user.visitedPoints || [], run.props, idx, s.visitedToleranceKm);
    const prior = A.matchPoints(user.priorPoints || [], run.props, idx, 0.3);
    const tagged = (st) => new Set(Object.entries(user.tags || {}).filter(([, t]) => t.status === st).map(([id]) => id));
    run.flags = {
      known: new Set(known.flatMap((m) => m.all.map((p) => p.id)).concat([...tagged('known')])),
      visited: new Set(visited.flatMap((m) => m.all.map((p) => p.id)).concat([...tagged('visited')], [...tagged('surveyed')], [...(run.myVisits?.byProp || new Map())].filter(([, v]) => P.isVisited(v, s)).map(([id]) => id))),
      dismissed: tagged('dismissed'),
      prior: new Set(prior.flatMap((m) => m.all.map((p) => p.id))),
    };
    for (const id of tagged('include')) run.flags.visited.delete(id); // your override always wins
    run.flags.adjoin = A.adjoining(run.props, new Set([...run.flags.known, ...run.flags.visited]), s.adjoinKm);
    for (const id of tagged('include')) run.flags.adjoin.delete(id);
    run.matches = { known, visited, prior };
    run.referenceIds = new Set(user.referenceIds || []);
  };

  // ---------- Stage 2: habitat ----------
  P.needsHabitat = (run, p) => run.referenceIds.has(p.id) || !X.PRE_HABITAT.has(X.status(p, run.settings, run.flags));
  P.measureHabitat = async function (run, cb = {}) {
    const s = run.settings;
    if (!s.conus) { log(run, 'Habitat skipped: LANDFIRE CONUS layers do not cover ' + s.state + '.'); return; }
    const todo = run.props.filter((p) => P.needsHabitat(run, p) && (!p.habitatRaw || p.habitatRaw.layerErrors)); cb.stage?.('habitat');
    let done = 0, failed = 0, fromCache = 0, partial = 0; const layerDown = { nlcd: 0, evt: 0, evh: 0 }; // circuit breaker
    const batch = []; let batchPts = 0;
    const flush = async () => {
      if (!batch.length) return;
      const pts = batch.flatMap((b) => b.pts);
      // NLCD is required; LANDFIRE layers degrade gracefully (similarity/height become unknown and are retried next run).
      const settled = await Promise.allSettled(['nlcd', 'evt', 'evh'].map((layer) => (layerDown[layer] >= 2 && layer !== 'nlcd' ? Promise.reject(new FHX.FetchError('skipped for this run after repeated failures', 'skipped')) : S.samplePoints(layer, pts, { signal: cb.signal, retries: layerDown[layer] ? 1 : 5 }))));
      ['evt', 'evh'].forEach((l, i) => { if (settled[i + 1].status === 'rejected') layerDown[l]++; else layerDown[l] = 0; });
      if (settled.some((r) => r.status === 'rejected' && r.reason?.kind === 'aborted')) throw new FHX.FetchError('Stopped by user', 'aborted');
      if (settled[0].status === 'rejected') { for (const b of batch) { b.p.habitatError = 'NLCD land cover: ' + settled[0].reason.message; failed++; } }
      else {
        const layerErr = {}; ['nlcd', 'evt', 'evh'].forEach((l, i) => { if (settled[i].status === 'rejected') layerErr[l] = settled[i].reason.message; });
        const arr = settled.map((r) => (r.status === 'fulfilled' ? r.value : new Array(pts.length).fill(null)));
        let k = 0;
        for (const b of batch) {
          const m = b.pts.length;
          b.p.habitatRaw = { pts: b.pts, vals: { nlcd: arr[0].slice(k, k + m), evt: arr[1].slice(k, k + m), evh: arr[2].slice(k, k + m) }, layerErrors: Object.keys(layerErr).length ? layerErr : null };
          k += m; b.p.habitatError = null;
          if (!b.p.habitatRaw.layerErrors) await FHX.cache.set(b.key, b.p.habitatRaw); else partial++;
          done++;
        }
      }
      batch.length = 0; batchPts = 0;
      cb.tick?.('habitat', done + fromCache + failed, todo.length);
      cb.progress?.('Habitat measured: ' + (done + fromCache) + '/' + todo.length + ' properties (' + fromCache + ' cached, ' + failed + ' failed' + (partial ? ', ' + partial + ' without LANDFIRE — will retry' : '') + ')');
    };
    for (const p of todo) {
      if (cb.signal?.aborted) throw new FHX.FetchError('Stopped by user', 'aborted');
      const n = X.sampleTarget(p.areaKm2, s.sampleDensity);
      const key = 'hab:v1:' + p.id + ':' + P.geomSig(p) + ':' + n;
      const hit = await FHX.cache.get(key, FHX.TTL_DAYS.raster);
      if (hit) { p.habitatRaw = hit.v; fromCache++; continue; }
      const pts = G.systematicSample(p.parts, n, p.id);
      if (!pts.length) { p.habitatError = 'No sample points fell inside the geometry'; failed++; continue; }
      batch.push({ p, pts, key }); batchPts += pts.length;
      if (batchPts >= 900) await flush();
    }
    await flush();
    P.computeHabitat(run);
    log(run, 'Habitat: ' + (done + fromCache) + ' measured (' + fromCache + ' from cache), ' + failed + ' failed, ' + partial + ' missing LANDFIRE layers.');
    run.coverage.habitat = { measured: done + fromCache, cached: fromCache, failed, partialNoLandfire: partial };
  };
  P.computeHabitat = function (run) {
    for (const p of run.props) if (p.habitatRaw) { p.habitat = X.habitatFeatures(p, p.habitatRaw.pts, p.habitatRaw.vals, run.boundary?.shape, { includeEmergent: run.settings.includeEmergent }); p.habitat.layerErrors = p.habitatRaw.layerErrors || null; }
  };

  // ---------- Stage 3: iNaturalist effort ----------
  /** Query boxes: one bbox, or per-cluster boxes for scattered multipart properties (fewer irrelevant records). */
  P.queryBoxes = function (p) {
    const bbArea = (b) => Math.max(1e-9, (b.n - b.s) * (b.e - b.w));
    if (p.parts.length < 2) return [p.bbox];
    const boxes = p.parts.map((q) => Object.assign({}, q._bb || G.bbox(q)));
    let merged = true;
    while (merged && boxes.length > 1) {
      merged = false;
      outer: for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j], u = { s: Math.min(a.s, b.s), w: Math.min(a.w, b.w), n: Math.max(a.n, b.n), e: Math.max(a.e, b.e) };
        if (G.bboxIntersects(a, b) || bbArea(u) <= 1.6 * (bbArea(a) + bbArea(b))) { boxes[i] = u; boxes.splice(j, 1); merged = true; break outer; }
      }
    }
    return boxes.length <= 12 ? boxes : [p.bbox];
  };
  P.needsEffort = (run, p) => (run.settings.effortForReferences && run.referenceIds.has(p.id)) || ['EFFORT_PENDING', 'EFFORT_FAILED'].includes(X.status(p, run.settings, run.flags)) || (X.status(p, run.settings, run.flags) === 'ELIGIBLE' && !p.effort);
  P.measureEffort = async function (run, cb = {}) {
    const s = run.settings;
    run.taxon = await S.resolveTaxon(s.taxonName, { signal: cb.signal });
    const todo = run.props.filter((p) => P.needsEffort(run, p) && p.habitat); cb.stage?.('effort');
    let done = 0, failed = 0, cached = 0;
    for (const p of todo) {
      if (cb.signal?.aborted) throw new FHX.FetchError('Stopped by user', 'aborted');
      const key = ['inat:v2', p.id, P.geomSig(p), run.taxon.id, s.d1, s.d2, s.quality, s.maxObsPerProperty].join(':');
      let pull;
      const hit = await FHX.cache.get(key, FHX.TTL_DAYS.inat);
      if (hit) { pull = hit.v; cached++; }
      else {
        try {
          const boxes = P.queryBoxes(p), seen = new Set(), obs = []; let truncated = false, total = 0, pages = 0, nBoxes = 0;
          const partBoxes = p.parts.map((q) => q._bb || G.bbox(q));
          // Quadtree: a box with more records than the cap is split into quadrants that touch the property.
          const fetchBox = async (bb, depth) => {
            const r = await S.inatBbox(bb, { taxonId: run.taxon.id, d1: s.d1, d2: s.d2, quality: s.quality, maxObs: s.maxObsPerProperty, splitIfOver: depth < 4 ? s.maxObsPerProperty : null }, { signal: cb.signal });
            pages += r.pages;
            if (r.split) {
              const mLat = (bb.s + bb.n) / 2, mLng = (bb.w + bb.e) / 2;
              for (const q of [{ s: bb.s, w: bb.w, n: mLat, e: mLng }, { s: bb.s, w: mLng, n: mLat, e: bb.e }, { s: mLat, w: bb.w, n: bb.n, e: mLng }, { s: mLat, w: mLng, n: bb.n, e: bb.e }])
                if (partBoxes.some((pb) => G.bboxIntersects(pb, q))) await fetchBox(q, depth + 1);
              return;
            }
            nBoxes++; total += r.total || 0; truncated = truncated || r.truncated;
            for (const o of r.obs) if (!seen.has(o.id)) { seen.add(o.id); obs.push(o); }
          };
          for (const bb of boxes) await fetchBox(bb, 0);
          const boxesUsed = nBoxes;
          pull = { obs, total, truncated, pages, boxes: boxesUsed, retrieved: new Date().toISOString() };
          await FHX.cache.set(key, pull);
        } catch (e) { if (e.kind === 'aborted') throw e; p.effortError = e.message; p.effort = null; failed++; cb.progress?.('iNaturalist: ' + (done + cached) + '/' + todo.length + ' (' + failed + ' failed)'); continue; }
      }
      p.effort = X.effortMetrics(p, pull, { maxAccuracyM: s.maxAccuracyM, rarefyN: s.rarefyN });
      p.effort.retrieved = pull.retrieved; p.effort.queryBoxes = pull.boxes; p.effortError = null;
      if (!hit) done++; // cached results are counted separately
      cb.tick?.('effort', done + cached + failed, todo.length);
      cb.progress?.('iNaturalist effort: ' + (done + cached) + '/' + todo.length + ' properties (' + cached + ' cached, ' + failed + ' failed)');
    }
    log(run, 'Effort: ' + done + ' measured (' + cached + ' cached), ' + failed + ' failed; taxon ' + run.taxon.name + ' #' + run.taxon.id + '.');
  };

  // ---------- Stage 4: status, similarity, ranking ----------
  P.rank = function (run) {
    const s = run.settings;
    for (const p of run.props) p.status = X.status(p, s, run.flags);
    const lvl = s.simLevel || 'community';
    const refs = run.props.filter((p) => run.referenceIds.has(p.id) && X.labelsFor(p, lvl).length >= 15).map((p) => ({ id: p.id, name: p.name, comp: X.composition(X.labelsFor(p, lvl)) }));
    run.refsUsed = refs.map((r) => r.id);
    const eligible = run.props.filter((p) => p.status === 'ELIGIBLE');
    for (const p of run.props) p.similarity = p.habitat ? X.similarity(p, refs, 100, lvl) : null;
    X.peerPercentiles(eligible);
    const useSim = refs.length > 0;
    if (useSim) for (const p of eligible) { if (!p.similarity) p.status = 'SIMILARITY_UNKNOWN'; else if (p.similarity.sim < s.minSimilarity) p.status = 'LOW_SIMILARITY'; }
    const pool = eligible.filter((p) => p.status === 'ELIGIBLE' && Number.isFinite(X.effortDensity(p)));
    X.effortMetric = s.effortMetric || 'observerDays';
    const effortLabel = X.effortMetric === 'sequenced' ? 'sequenced records (ITS or provisional) per 100 forest ha' : 'observer-days per 100 forest ha';
    const objectives = [useSim ? { get: (p) => p.similarity.sim, dir: 1, label: 'habitat similarity' } : { get: (p) => p.habitat.forestHa, dir: 1, label: 'forest hectares' }, { get: (p) => X.effortBin(X.effortDensity(p)), dir: -1, label: effortLabel + ' (half-octave bins)' }];
    // Per-reference mode: each reference habitat gets its own Pareto ranking among the properties for which
    // it is the nearest reference, so one widespread forest type cannot crowd out bogs, oak openings, etc.
    const perRef = useSim && s.rankMode === 'perReference';
    const pools = new Map();
    for (const p of pool) { const k = perRef ? p.similarity.refId : 'all'; if (!pools.has(k)) pools.set(k, []); pools.get(k).push(p); }
    for (const p of run.props) p.pareto = null;
    const tieSort = (a, b) => a.pareto - b.pareto || (useSim ? b.similarity.sim - a.similarity.sim : b.habitat.forestHa - a.habitat.forestHa) || X.effortDensity(a) - X.effortDensity(b);
    const queues = [];
    for (const items of pools.values()) {
      const ranks = X.paretoRanks(items, objectives); items.forEach((p, i) => (p.pareto = ranks[i]));
      // Within a tier, prefer the balanced compromise: distance to the ideal point (best axis-1 value in the
      // pool, zero effort), both axes rescaled to 0..1 within the pool. Avoids always leading with the most
      // similar but heavily documented property.
      const a1 = items.map((p) => objectives[0].get(p)), a2 = items.map((p) => objectives[1].get(p));
      const lo1 = Math.min(...a1), hi1 = Math.max(...a1), hi2 = Math.max(...a2, 1e-9);
      items.forEach((p, i) => { const n1 = hi1 > lo1 ? (a1[i] - lo1) / (hi1 - lo1) : 1; p.compromise = Math.hypot(1 - n1, a2[i] / hi2); });
      queues.push(items.slice().sort((a, b) => a.pareto - b.pareto || a.compromise - b.compromise || tieSort(a, b)));
    }
    let shortlist = [];
    if (queues.length === 1) shortlist = queues[0].slice(0, s.shortlistSize);
    else { // round-robin across reference habitats, best first within each
      queues.sort((a, b) => a[0].compromise - b[0].compromise);
      for (let i = 0; shortlist.length < s.shortlistSize && queues.some((q) => q.length > i); i++) for (const q of queues) if (q[i] && shortlist.length < s.shortlistSize) shortlist.push(q[i]);
    }
    run.shortlist = shortlist;
    run.rankBasis = { refsSelectedUnusable: run.referenceIds.size - refs.length, useSim, perReference: perRef, pools: [...pools.entries()].map(([k, v]) => ({ ref: refs.find((r) => r.id === k)?.name || 'all', n: v.length })), effortMetric: X.effortMetric, objectives: objectives.map((o) => o.label), poolSize: pool.length, eligible: eligible.length, unranked: eligible.length - pool.length, refs: refs.length, minSimilarity: useSim ? s.minSimilarity : null };
    run.funnel = P.funnel(run);
    return run;
  };
  P.funnel = function (run) {
    const c = {}; for (const p of run.props) c[p.status] = (c[p.status] || 0) + 1;
    return Object.keys(X.REASONS).filter((k) => c[k]).map((k) => ({ code: k, reason: X.REASONS[k], n: c[k] }));
  };

  // ---------- provenance ----------
  P.manifest = function (run) {
    return {
      tool: 'Fungal Hotspot Explorer', version: FHX.VERSION, generated: new Date().toISOString(), state: run.settings.state, settings: run.settings,
      taxon: run.taxon, sources: S.LAYER_INFO, evtLookup: FHX.EVT_SOURCE, coverage: run.coverage, rankBasis: run.rankBasis, references: (run.refsUsed || []).map((id) => run.props.find((p) => p.id === id)?.name),
      funnel: run.funnel, log: run.log,
      caveats: ['PAD-US Pub_Access describes stated public access, not permission to collect specimens.', 'Habitat values are estimates from systematic point samples of 30 m rasters; shares carry sampling error (SE reported).', 'iNaturalist counts use public coordinates; obscured records are excluded from in-boundary counts and reported separately.', 'Similarity is compositional (Bray–Curtis on LANDFIRE EVT groups) and is not a calibrated predictor of fungal diversity.'],
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
