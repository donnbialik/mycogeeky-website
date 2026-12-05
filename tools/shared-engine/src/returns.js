/* FHX returns: is it still worth going back? For each park, what its recent visits are still turning up
   that is new to the whole search area (any species, provisional names, first ITS sequence of a taxon),
   per visit, compared with what visits to lightly visited parks in the same area turn up. Gives the
   0-100 rating bar: top = as productive as a fresh place, cooling = repeat visits keep finding what is
   already known. Built on FHX.survey (needs run.surveyAll and run.surveyRecs from survey.measure).

   Effort is chosen per run (settings.returnsEffort):
     'all'        every visit-day (one observer, one date)
     'foray'      visit-days with at least minForaySpecies species-level taxa recorded (default 5)
     'sequencing' visit-days with at least one ITS-sequenced record
   The rating is deliberately conservative about cooling: each park's rate is shrunk toward the fresh-place
   rate by `prior` visit-days' worth of evidence (default 10 for forays and sequencing visits; 0, the plain
   rate, for every visit), so a park cools only when it has enough visits of the chosen kind that keep
   coming back empty. All qualifying visits in the last returnsMaxYears
   count (returnsVisits can cap them, but a cap also caps how far a park can cool: with N visits and no
   finds the score bottoms out at 100 * prior / (N + prior)). The trend compares the find rate per visit
   with the same number of years before. The scale is a working scale, not a published one. */
(function (root) {
  const FHX = (root.FHX = root.FHX || {});
  const R = (FHX.returns = {});
  const V = FHX.survey;

  R.DEFAULTS = { returnsEffort: 'foray', minForaySpecies: 5, returnsVisits: null, returnsMaxYears: 3, lightMaxPriorDays: 20, minBaselineEffort: 20, returnsPrior: 10, returnsWeightSeq: 0.5 };
  const opt = (s, k) => (s && s[k] != null ? s[k] : R.DEFAULTS[k]);
  const byDateId = (a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : a.id - b.id);
  const minusYears = (iso, y) => String(Number(iso.slice(0, 4)) - y) + iso.slice(4);

  /** First record of each taxon unit in the whole downloaded area, and first ITS-sequenced record of each.
      Records without a date are skipped; ties on a date go to the lower record id. */
  R.firsts = function (recs, opts = {}) {
    const any = new Map(), its = new Map();
    for (const r of recs.filter((x) => x.d && (opts.lichens !== false || !x.lich)).sort(byDateId)) {
      const k = V.taxonKey(r); if (!k) continue;
      if (!any.has(k)) any.set(k, { id: r.id, d: r.d });
      if (r.its && !its.has(k)) its.set(k, { id: r.id, d: r.d });
    }
    return { any, its, from: recs.reduce((m, r) => (r.d && (!m || r.d < m) ? r.d : m), null) };
  };

  /** One park's visit-days, newest first, each with what it added to the area. */
  R.visits = function (recs, firsts, opts = {}) {
    const m = new Map();
    for (const r of recs) {
      if (!r.d || (opts.lichens === false && r.lich)) continue;
      const vk = r.u + '|' + r.d; if (!m.has(vk)) m.set(vk, { date: r.d, login: r.u, taxa: new Set(), its: 0, newArea: 0, newProv: 0, newSeq: 0 });
      const v = m.get(vk), k = V.taxonKey(r); if (r.its) v.its++;
      if (!k) continue;
      v.taxa.add(k);
      if (firsts.any.get(k)?.id === r.id) { v.newArea++; if (k.startsWith('prov:')) v.newProv++; }
      if (r.its && firsts.its.get(k)?.id === r.id) v.newSeq++;
    }
    return [...m.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.login.localeCompare(b.login)));
  };
  R.qualifies = (v, mode, minSpecies = R.DEFAULTS.minForaySpecies) => (mode === 'sequencing' ? v.its > 0 : mode === 'foray' ? v.taxa.size >= minSpecies : true);

  /** Recent returns for one park: qualifying visit-days within `returnsMaxYears` of asOf (the latest
      `returnsVisits` of them if set), and those in the same number of years before (previous), for the trend. */
  R.parkReturns = function (recs, firsts, s = {}, asOf = FHX.todayISO()) {
    const mode = opt(s, 'returnsEffort'), n = opt(s, 'returnsVisits'), cutoff = minusYears(asOf, opt(s, 'returnsMaxYears'));
    const vs = R.visits(recs, firsts, { lichens: s.includeLichens !== false }), q = vs.filter((v) => R.qualifies(v, mode, opt(s, 'minForaySpecies')));
    const start = q.findIndex((v) => v.date <= asOf), from = start < 0 ? q.length : start; let end = from;
    while (end < q.length && (n == null || end - from < n) && q[end].date >= cutoff) end++;
    const prevCut = minusYears(cutoff, opt(s, 'returnsMaxYears'));
    const recent = q.slice(from, end), before = q.filter((v) => v.date < cutoff && v.date >= prevCut);
    const sum = (list) => ({ effort: list.length, newArea: list.reduce((a, v) => a + v.newArea, 0), newProv: list.reduce((a, v) => a + v.newProv, 0), newSeq: list.reduce((a, v) => a + v.newSeq, 0), from: list.length ? list[list.length - 1].date : null, to: list.length ? list[0].date : null });
    const now = sum(recent), was = sum(before);
    const rate = (x, k) => (x.effort ? x[k] / x.effort : null);
    // trend: only when both periods have >= 5 qualifying visits; 'falling' = per-visit finds under half of before
    const trendOf = (k) => { const a = rate(now, k), b = rate(was, k); if (now.effort < 5 || was.effort < 5 || b == null) return null; return { now: a, was: b, ratio: b > 0 ? a / b : null, direction: b > 0 && a < 0.5 * b ? 'falling' : a > 2 * b && a - b >= 0.2 ? 'rising' : 'steady' }; };
    return Object.assign(now, { mode, previous: was, trend: { general: trendOf('newArea'), seq: trendOf('newSeq') }, priorDays: vs.filter((v) => v.date < cutoff).length, allDays: vs.length, cutoff, asOf });
  };

  /** Fresh-place rates: pooled over parks with fewer than lightMaxPriorDays visit-days (any kind) before the
      window. Falls back to all parks pooled, and says so, if the light parks have too little effort. */
  R.baseline = function (rets, s = {}) {
    const pool = (list) => { const e = list.reduce((a, r) => a + r.effort, 0); return { effort: e, parks: list.filter((r) => r.effort).length, general: e ? list.reduce((a, r) => a + r.newArea, 0) / e : null, seq: e ? list.reduce((a, r) => a + r.newSeq, 0) / e : null }; };
    const light = pool(rets.filter((r) => r.priorDays < opt(s, 'lightMaxPriorDays')));
    if (light.effort >= opt(s, 'minBaselineEffort')) return Object.assign(light, { basis: 'lightly visited parks' });
    const all = pool(rets); return Object.assign(all, { basis: all.effort ? 'all parks (too few visits to lightly visited parks)' : 'none' });
  };

  /** The rating bar for one park: 0-100 and a label. Each part = 100 x min(1, shrunk rate / fresh-place rate),
      shrunk rate = (finds + prior x fresh rate) / (visits + prior). Overall = weighted mean of the general
      and sequencing parts (returnsWeightSeq); a part whose fresh-place rate is 0 or unknown is left out.
      The prior ("presumed hot until shown otherwise") applies to forays and sequencing visits. Every visit is
      scored on the plain rate (prior 0): in the 11-county backtest the shrinkage made that mode useless
      (parks with a few casual, empty visits sat near the top: rank correlation with later finds 0.02 over
      154 parks); scored on the plain rate the bar reaches 0.17 (the uncapped plain rate itself, 0.24). With prior 0 and no visits there is no rating. */
  R.priorFor = (ret, s = {}) => (s && s.returnsPrior != null ? s.returnsPrior : ret.mode === 'all' ? 0 : R.DEFAULTS.returnsPrior);
  R.score = function (ret, base, s = {}) {
    const k = R.priorFor(ret, s), w = opt(s, 'returnsWeightSeq');
    const part = (finds, b) => (b > 0 && ret.effort + k > 0 ? 100 * Math.min(1, (finds + k * b) / (ret.effort + k) / b) : null);
    const general = part(ret.newArea, base.general), seq = part(ret.newSeq, base.seq);
    const parts = [[general, 1 - w], [seq, w]].filter(([v, wt]) => v != null && wt > 0);
    const score = parts.length ? parts.reduce((a, [v, wt]) => a + v * wt, 0) / parts.reduce((a, [, wt]) => a + wt, 0) : null;
    return { score, general, seq, label: !ret.effort && !k ? 'no visits' : R.label(score), fewVisits: ret.effort < 5, prior: k };
  };
  R.label = (x) => (x == null ? 'no baseline' : x >= 80 ? 'still hot' : x >= 50 ? 'warm' : x >= 25 ? 'cooling' : 'cold');

  /** Run after survey.measure: sets p.returns = { ...parkReturns, rating } on each park and run.returnsInfo. */
  R.measure = function (run, asOf) {
    const s = run.settings; asOf = asOf || s.d2 || FHX.todayISO();
    const firsts = R.firsts(run.surveyAll || [], { lichens: s.includeLichens !== false });
    const parks = run.surveyParks || [], rets = parks.map((p) => R.parkReturns(run.surveyRecs.get(p.id).recs, firsts, s, asOf));
    const base = R.baseline(rets, s);
    parks.forEach((p, i) => { p.returns = Object.assign(rets[i], { rating: R.score(rets[i], base, s) }); });
    run.returnsInfo = { baseline: base, mode: opt(s, 'returnsEffort'), asOf, cutoff: rets[0]?.cutoff ?? minusYears(asOf, opt(s, 'returnsMaxYears')), historyFrom: firsts.from, areaTaxa: firsts.any.size, areaSequencedTaxa: firsts.its.size,
      historyShort: !firsts.from || firsts.from > minusYears(asOf, opt(s, 'returnsMaxYears') + 5) };
    return run.returnsInfo;
  };
})(typeof window !== 'undefined' ? window : globalThis);
