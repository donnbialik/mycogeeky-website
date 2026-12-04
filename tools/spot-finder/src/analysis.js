/* FHX analysis: habitat features from raster samples, in-boundary documentation effort,
   eligibility with reason codes, habitat-composition similarity (with bootstrap intervals),
   and Pareto ranking. Every derived number keeps its sample size so uncertainty can be shown. */
(function (root) {
  const FHX = (root.FHX = root.FHX || {});
  const X = (FHX.analysis = {});
  const G = FHX.geo;

  // ---------------- habitat ----------------
  X.NLCD = { 11: 'Open water', 12: 'Ice/snow', 21: 'Developed, open', 22: 'Developed, low', 23: 'Developed, medium', 24: 'Developed, high', 31: 'Barren', 41: 'Deciduous forest', 42: 'Evergreen forest', 43: 'Mixed forest', 52: 'Shrub/scrub', 71: 'Grassland', 81: 'Pasture/hay', 82: 'Cultivated crops', 90: 'Woody wetland', 95: 'Emergent wetland' };
  X.FOREST_CODES = [41, 42, 43, 90];
  X.sampleTarget = (areaKm2, density = 1) => Math.max(30, Math.min(150, Math.round(6 * Math.sqrt(areaKm2 * 100) * density)));
  X.NOTABLE = [['hemlock', /hemlock/i], ['bog/fen/peatland', /\bbog|\bfen\b|peatland|acid peat|muskeg/i], ['swamp/floodplain', /swamp|floodplain|bottomland|riparian/i], ['ravine/cove', /ravine|cove|gorge/i], ['oak', /\boak\b/i], ['beech-maple / northern hardwood', /beech|sugar maple|northern hardwood/i], ['pine', /\bpine\b/i], ['spruce/fir', /spruce|\bfir\b/i], ['plantation/exotic', /plantation|exotic|introduced/i]];

  const share = (n, d) => (d ? n / d : null);
  // Agresti–Coull-style adjusted SE: never reports zero uncertainty when every sample agrees.
  const se = (p, n) => { if (!n || p == null) return null; const q = (p * n + 2) / (n + 4); return Math.sqrt((q * (1 - q)) / (n + 4)); };

  /** Summarize habitat from aligned samples: pts[i] with nlcd[i], evt[i], evh[i] (null = missing). */
  X.habitatFeatures = function (prop, pts, vals, stateShape, opts = {}) {
    const forestCodes = new Set(opts.includeEmergent ? [...X.FOREST_CODES, 95] : X.FOREST_CODES);
    const n = pts.length;
    const inState = stateShape ? pts.filter((p) => G.contains(stateShape, p.lng, p.lat)).length : n;
    const nl = vals.nlcd.filter((v) => v != null && v > 0 && v < 250);
    const nlCounts = {}; for (const v of nl) nlCounts[v] = (nlCounts[v] || 0) + 1;
    const forestN = nl.filter((v) => forestCodes.has(v)).length;
    const forestShare = share(forestN, nl.length);
    const areaHa = prop.areaKm2 * 100;
    const lut = FHX.EVT_LUT || {};
    const evtRows = vals.evt.map((v) => (v != null && lut[v] ? { code: v, name: lut[v][0], lf: lut[v][1], phys: lut[v][2], grp: lut[v][3] } : null));
    const evtValid = evtRows.filter(Boolean);
    const natural = evtValid.filter((r) => ['Tree', 'Shrub', 'Herb', 'Sparse'].includes(r.lf));
    const tally = (rows, key) => { const t = {}; for (const r of rows) t[r[key]] = (t[r[key]] || 0) + 1; return t; };
    const groups = tally(natural, 'grp'), names = tally(natural, 'name'), phys = tally(evtValid, 'phys');
    const trees = evtValid.filter((r) => r.lf === 'Tree');
    const conifer = trees.filter((r) => r.phys === 'Conifer').length, mixed = trees.filter((r) => r.phys === 'Conifer-Hardwood').length;
    const heights = vals.evh.map((v) => (v != null && v >= 101 && v <= 199 ? v - 100 : null));
    const treeH = heights.filter((h) => h != null);
    const mineN = evtValid.filter((r) => /Quarries-Strip Mines/i.test(r.name)).length;
    const notable = X.NOTABLE.map(([label, re]) => { const k = natural.filter((r) => re.test(r.name)).length; return k ? { label, share: k / natural.length, n: k } : null; }).filter(Boolean);
    const top = (t, total, k = 4) => Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, k).map(([name, c]) => ({ name, share: c / total }));
    return {
      n, inStateShare: share(inState, n),
      nlcdN: nl.length, nlcdCounts: nlCounts, forestShare, forestShareSE: se(forestShare, nl.length),
      forestHa: forestShare != null ? forestShare * areaHa : null, forestHaSE: forestShare != null ? se(forestShare, nl.length) * areaHa : null,
      woodyWetShare: share(nlCounts[90] || 0, nl.length), emergentWetShare: share(nlCounts[95] || 0, nl.length),
      developedShare: share((nlCounts[21] || 0) + (nlCounts[22] || 0) + (nlCounts[23] || 0) + (nlCounts[24] || 0), nl.length),
      agShare: share((nlCounts[81] || 0) + (nlCounts[82] || 0), nl.length), waterShare: share(nlCounts[11] || 0, nl.length),
      evtN: evtValid.length, naturalN: natural.length, evtGroups: groups, topGroups: top(groups, natural.length), topCommunities: top(names, natural.length, 5), physShares: top(phys, evtValid.length, 6),
      dominantGroup: top(groups, natural.length, 1)[0]?.name || null,
      coniferShareOfTrees: share(conifer, trees.length), mixedShareOfTrees: share(mixed, trees.length), treeN: trees.length,
      evhTreeN: treeH.length, medianTreeHeightM: FHX.quantile(treeH, 0.5), tallShare20m: share(treeH.filter((h) => h >= 20).length, treeH.length),
      mineQuarryShare: share(mineN, evtValid.length), notable, naturalLabels: natural.map((r) => r.grp), naturalNames: natural.map((r) => r.name),
    };
  };

  // ---------------- documentation effort inside the boundary ----------------
  X.PROVISIONAL_FIELD = /^provisional species name$/i;
  X.ITS_FIELD = /dna barcode its/i;
  const parseLoc = (s) => { if (!s) return null; const [a, b] = String(s).split(',').map(Number); return Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lng: b } : null; };
  const normLabel = (v) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();

  X.rarefy = function (counts, m) { // exact individual-based rarefaction (Hurlbert)
    const N = counts.reduce((a, b) => a + b, 0); if (m > N || m < 0) return null;
    let rich = 0; for (const c of counts) { if (N - c < m) { rich += 1; continue; } let missed = 1; for (let j = 0; j < m; j++) missed *= (N - c - j) / (N - j); rich += 1 - missed; } return rich;
  };

  X.effortMetrics = function (prop, pull, opts = {}) {
    const maxAcc = opts.maxAccuracyM ?? 500;
    const res = { bboxObs: pull.obs.length, bboxTotal: pull.total, truncated: !!pull.truncated, obscuredInBbox: 0, lowAccuracyExcluded: 0, accuracyUnknown: 0, n: 0 };
    const users = new Map(), days = new Set(), sp = new Map(), labels = new Map(), labelers = new Set(), itsUsers = new Set();
    let provObs = 0, itsObs = 0, first = null, last = null;
    for (const o of pull.obs) {
      const loc = parseLoc(o.location);
      const obscured = o.obscured === true || o.geoprivacy === 'obscured' || o.geoprivacy === 'private' || o.taxon_geoprivacy === 'obscured' || o.taxon_geoprivacy === 'private';
      if (obscured) { res.obscuredInBbox++; continue; } // public point is randomized: cannot be assigned to a property
      if (!loc || !G.partsContains(prop.parts, loc.lng, loc.lat)) continue;
      const acc = o.positional_accuracy;
      if (acc == null) res.accuracyUnknown++;
      else if (acc > maxAcc) { res.lowAccuracyExcluded++; continue; }
      res.n++;
      const login = o.user?.login || '(unknown)';
      users.set(login, (users.get(login) || 0) + 1);
      if (o.observed_on) { days.add(login + '|' + o.observed_on); if (!first || o.observed_on < first) first = o.observed_on; if (!last || o.observed_on > last) last = o.observed_on; }
      if (o.taxon?.rank === 'species') sp.set(o.taxon.id, (sp.get(o.taxon.id) || 0) + 1);
      const ofvs = Array.isArray(o.ofvs) ? o.ofvs : [];
      const prov = ofvs.filter((f) => X.PROVISIONAL_FIELD.test(String(f.name || '').trim()) && String(f.value || '').trim());
      if (prov.length) { provObs++; labelers.add(login); for (const f of prov) { const k = normLabel(f.value); if (!labels.has(k)) labels.set(k, { label: String(f.value).trim(), users: new Set(), obs: 0 }); const L = labels.get(k); L.users.add(login); L.obs++; } }
      if (ofvs.some((f) => X.ITS_FIELD.test(String(f.name || '')) && String(f.value || '').trim().length > 50)) { itsObs++; itsUsers.add(login); }
    }
    const topUser = [...users.entries()].sort((a, b) => b[1] - a[1])[0];
    const counts = [...sp.values()];
    const rareN = opts.rarefyN ?? 50;
    Object.assign(res, {
      observers: users.size, observerDays: days.size, speciesTaxa: sp.size, speciesObs: counts.reduce((a, b) => a + b, 0),
      rarefied: counts.reduce((a, b) => a + b, 0) >= rareN ? X.rarefy(counts, rareN) : null, rarefyN: rareN,
      provisionalObs: provObs, provisionalLabels: labels.size, provisionalLabelers: labelers.size,
      provisionalLabelsMultiObserver: [...labels.values()].filter((L) => L.users.size >= 2).length,
      provisionalList: [...labels.values()].map((L) => ({ label: L.label, obs: L.obs, users: L.users.size })).sort((a, b) => b.obs - a.obs),
      itsObs, itsObservers: itsUsers.size, sequencedShare: res.n ? itsObs / res.n : null,
      topObserver: topUser ? topUser[0] : null, topObserverShare: topUser && res.n ? topUser[1] / res.n : null,
      firstDate: first, lastDate: last,
    });
    return res;
  };

  // ---------------- eligibility ----------------
  X.REASONS = {
    GENERIC_NAME: 'Unnamed or generic PAD-US unit',
    EASEMENT: 'Conservation/agricultural easement (private land) — excluded by setting',
    ACCESS_CLOSED: 'PAD-US public access = Closed — excluded by setting',
    SMALL_AREA: 'Below minimum property area',
    OUTSIDE_FOCUS: 'Outside your focus area (counties or distance limit)',
    LAND_USE_NAME: 'Name indicates a non-natural land use (golf course, cemetery, ski area, airport, landfill, raceway) — excluded by setting',
    KNOWN_SITE: 'Contains a known/reference study site',
    USER_VISITED: 'You have already visited it (your iNaturalist observations, a coordinate you entered, or your tag)',
    USER_DISMISSED: 'Dismissed by you',
    ADJOINS_KNOWN: 'Adjoins or lies within a known/visited property (within the adjacency distance)',
    PRIOR_SUGGESTION: 'Contains a prior tool suggestion (optional exclusion)',
    HABITAT_PENDING: 'Habitat not yet measured',
    HABITAT_FAILED: 'Habitat measurement failed (unknown, not zero)',
    NO_LANDFIRE: 'LANDFIRE CONUS layers do not cover this state',
    OUT_OF_STATE: 'Less than half of the property lies inside the selected state',
    LOW_FOREST: 'Forest + woody wetland below minimum hectares',
    EFFORT_PENDING: 'iNaturalist effort not yet measured',
    EFFORT_FAILED: 'iNaturalist query failed (unknown, not zero)',
    WELL_SEQUENCED: 'Already well sequenced (ITS or provisional records at or above your limit) — a proven spot, not a candidate',
    SIMILARITY_UNKNOWN: 'Eligible, but vegetation-community data unavailable (LANDFIRE) or too few samples — similarity unknown, not ranked',
    LOW_SIMILARITY: 'Eligible, but below the minimum similarity to every reference habitat',
    ELIGIBLE: 'Eligible and ranked',
  };
  X.status = function (p, s, flags) {
    if (!X.inFocus(p, s)) return 'OUTSIDE_FOCUS'; // first, so every other count describes the search area
    if (A_generic(p)) return 'GENERIC_NAME';
    if (!s.includeEasements && p.dominantFeatClass === 'Easement') return 'EASEMENT';
    if (s.excludeClosed && p.dominantAccess === 'XA') return 'ACCESS_CLOSED';
    if (p.areaKm2 * 100 < s.minAreaHa) return 'SMALL_AREA';
    if (s.excludeLandUseNames !== false && X.LAND_USE_RE.test(p.name)) return 'LAND_USE_NAME';
    if (flags.dismissed.has(p.id)) return 'USER_DISMISSED';
    if (flags.known.has(p.id)) return 'KNOWN_SITE';
    if (flags.visited.has(p.id)) return 'USER_VISITED';
    if (s.adjoinKm > 0 && flags.adjoin?.has(p.id)) return 'ADJOINS_KNOWN';
    if (s.maxProvisionalLabels > 0 && p.seq && p.seq.records >= s.maxProvisionalLabels) return 'WELL_SEQUENCED';
    if (s.excludePrior && flags.prior.has(p.id)) return 'PRIOR_SUGGESTION';
    if (!p.habitat) return p.habitatError ? 'HABITAT_FAILED' : (s.conus === false ? 'NO_LANDFIRE' : 'HABITAT_PENDING');
    if (p.habitat.inStateShare != null && p.habitat.inStateShare < 0.5) return 'OUT_OF_STATE';
    if (!(p.habitat.forestHa >= s.minForestHa)) return 'LOW_FOREST';
    if (!p.effort) return p.effortError ? 'EFFORT_FAILED' : 'EFFORT_PENDING';
    if (s.maxProvisionalLabels > 0 && p.effort.provisionalLabels >= s.maxProvisionalLabels) return 'WELL_SEQUENCED';
    return 'ELIGIBLE';
  };
  const A_generic = (p) => p.source === 'PAD-US' && FHX.atlas.isGenericName(p.name);
  X.LAND_USE_RE = /\b(golf|country club|cemetery|memorial gardens|ski (area|resort)|airport|airfield|landfill|speedway|raceway|motocross)\b/i;
  X.inFocus = function (p, s) {
    const bare = (c) => FHX.normName(String(c || '').replace(/\b(county|parish|borough|census area|city and borough|municipality)\b/gi, ''));
    const counties = String(s.focusCounties || '').split(/[,;]+/).map(bare).filter(Boolean);
    if (counties.length && !(p.county && counties.includes(bare(p.county)))) return false;
    if (s.focusPoint && s.focusKm > 0) { const [la, ln] = String(s.focusPoint).split(/[,\s]+/).map(Number); if (Number.isFinite(la) && Number.isFinite(ln) && FHX.km({ lat: la, lng: ln }, p.rep) > s.focusKm) return false; }
    return true;
  };
  X.PRE_HABITAT = new Set(['OUTSIDE_FOCUS', 'LAND_USE_NAME', 'GENERIC_NAME', 'EASEMENT', 'ACCESS_CLOSED', 'SMALL_AREA', 'USER_DISMISSED', 'KNOWN_SITE', 'USER_VISITED', 'ADJOINS_KNOWN', 'WELL_SEQUENCED', 'PRIOR_SUGGESTION']);

  // ---------------- similarity ----------------
  X.composition = (labels) => { const t = {}; for (const l of labels) t[l] = (t[l] || 0) + 1; const n = labels.length; for (const k in t) t[k] /= n; return t; };
  X.brayCurtisSim = (a, b) => { let d = 0; const keys = new Set([...Object.keys(a), ...Object.keys(b)]); for (const k of keys) d += Math.abs((a[k] || 0) - (b[k] || 0)); return 1 - d / 2; };
  X.labelsFor = (p, level) => (level === 'group' ? p.habitat?.naturalLabels : p.habitat?.naturalNames) || [];
  X.similarity = function (p, refs, B = 100, level = 'community') {
    const labels = X.labelsFor(p, level);
    if (labels.length < 15 || !refs.length) return null;
    const comp = X.composition(labels);
    let best = null;
    for (const r of refs) { if (r.id === p.id) continue; const s = X.brayCurtisSim(comp, r.comp); if (!best || s > best.sim) best = { sim: s, ref: r }; }
    if (!best) return null;
    const rand = FHX.rng('boot|' + p.id), boots = [];
    for (let b = 0; b < B; b++) {
      const res = []; for (let i = 0; i < labels.length; i++) res.push(labels[Math.floor(rand() * labels.length)]);
      const c = X.composition(res); let m = -1; for (const r of refs) if (r.id !== p.id) m = Math.max(m, X.brayCurtisSim(c, r.comp)); boots.push(m);
    }
    const shared = Object.keys(comp).filter((k) => best.ref.comp[k]).map((k) => ({ group: k, here: comp[k], ref: best.ref.comp[k], overlap: Math.min(comp[k], best.ref.comp[k]) })).sort((a, b) => b.overlap - a.overlap).slice(0, 3);
    return { sim: best.sim, lo: FHX.quantile(boots, 0.05), hi: FHX.quantile(boots, 0.95), refId: best.ref.id, refName: best.ref.name, shared, n: labels.length };
  };

  // ---------------- ranking ----------------
  // Effort objective is binned in half-octaves of (1 + observer-days/100 forest ha), so trivial
  // differences between near-zero values (0 vs 0.3) cannot dominate habitat evidence.
  X.effortBin = (d) => Math.floor(Math.log2(1 + d) * 2) / 2;
  X.effortDensity = (p, metric) => {
    if (!(p.effort && p.habitat?.forestHa > 0)) return null;
    const v = (metric || X.effortMetric) === 'sequenced' ? Math.max(p.effort.itsObs, p.effort.provisionalObs) : p.effort.observerDays;
    return v / (p.habitat.forestHa / 100);
  };
  X.effortMetric = 'observerDays';
  /** Non-dominated sorting. objectives: [{get(p), dir:+1 maximize | -1 minimize}] */
  X.paretoRanks = function (items, objectives) {
    const vals = items.map((p) => objectives.map((o) => o.dir * o.get(p)));
    const dominates = (a, b) => { let strict = false; for (let k = 0; k < a.length; k++) { if (a[k] < b[k]) return false; if (a[k] > b[k]) strict = true; } return strict; };
    const rank = new Array(items.length).fill(0); let remaining = items.map((_, i) => i), r = 1;
    while (remaining.length) {
      const front = remaining.filter((i) => !remaining.some((j) => j !== i && dominates(vals[j], vals[i])));
      for (const i of front) rank[i] = r; remaining = remaining.filter((i) => !front.includes(i)); r++;
    }
    return rank;
  };
  /** Effort percentile among peers sharing the dominant EVT group (>= 5 peers) else all eligible. */
  X.peerPercentiles = function (items) {
    const byGroup = new Map();
    for (const p of items) { const g = p.habitat?.dominantGroup || '—'; if (!byGroup.has(g)) byGroup.set(g, []); byGroup.get(g).push(p); }
    const all = items.map(X.effortDensity).filter(Number.isFinite);
    for (const p of items) {
      const d = X.effortDensity(p); if (!Number.isFinite(d)) { p.peer = null; continue; }
      let peers = byGroup.get(p.habitat?.dominantGroup || '—').map(X.effortDensity).filter(Number.isFinite), basis = 'same dominant vegetation group';
      if (peers.length < 5) { peers = all; basis = 'all eligible properties'; }
      p.peer = { pct: peers.filter((v) => v < d).length / peers.length + 0.5 * peers.filter((v) => v === d).length / peers.length, n: peers.length, basis, median: FHX.quantile(peers, 0.5) };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
