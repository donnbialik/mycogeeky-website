/* Fungal Spot Finder UI: one search row, one button, proven spots, a map and recommendation cards.
   All analysis lives in the engine modules (pipeline/analysis/atlas/sources); this file only orchestrates and renders. */
(function (root) {
  const FHX = root.FHX, P = FHX.pipeline, X = FHX.analysis, A = FHX.atlas, S = FHX.sources;
  const $ = (id) => document.getElementById(id), esc = FHX.esc;
  const fmt = (x, d = 0) => (x == null || !Number.isFinite(Number(x)) ? '—' : Number(x).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }));
  const pct = (x) => (x == null ? '—' : Math.round(100 * x) + '%');
  const KEY = 'fhx_v22_user', N_REFS = 10;
  let run = null, controller = null, lastLogins = '';
  const user = (() => { let u = {}; try { u = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) {} u.tags = u.tags || {}; u.refPicks = u.refPicks || {}; u.settings = u.settings || {}; return u; })();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(user)); } catch (e) {} };

  // ---------- settings ----------
  function settings() {
    const v = (id) => $(id).value, n = (id) => Number($(id).value), c = (id) => $(id).checked;
    return {
      state: v('state'), myLogins: v('login').trim(), d1: v('d1'), d2: v('d2'), minForestHa: n('minForest'), minSimilarity: n('minSim'), myMinDays: n('myMinDays'), myMinObs: n('myMinObs'),
      maxProvisionalLabels: n('maxSeq'), effortMetric: v('effortMetric'), shortlistSize: n('nRec'), includeEasements: c('ease'), excludeClosed: c('closed'), excludeLandUseNames: c('landUse'),
      where: v('where'), radiusKm: n('radius'), counties: v('counties'),
    };
  }
  const FORM = ['login', 'state', 'where', 'radius', 'counties', 'd1', 'd2', 'minForest', 'minSim', 'myMinDays', 'myMinObs', 'maxSeq', 'effortMetric', 'nRec', 'ease', 'closed', 'landUse', 'coords'];
  function restoreForm() {
    const s = user.settings;
    for (const id of FORM) if (s[id] != null && $(id)) { if ($(id).type === 'checkbox') $(id).checked = !!s[id]; else $(id).value = s[id]; }
    if (!s.login && s.myLogins) $('login').value = s.myLogins; // carried over from the V22 dashboard
  }
  function storeForm() { for (const id of FORM) user.settings[id] = $(id).type === 'checkbox' ? $(id).checked : $(id).value; save(); }
  function parseCoords(text) { return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l, i) => { const [c, name] = l.split(';'); const [a, b] = c.split(/[,\s]+/).map(Number); return Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lng: b, name: (name || '').trim() || 'Place ' + (i + 1) } : null; }).filter(Boolean); }

  // ---------- progress and time estimate ----------
  const STAGES = { atlas: 'Mapping parks and preserves', mine: 'Reading your observations', seq: 'Finding sequenced observations', habitat: 'Reading forest types', effort: 'Checking how much each place has been sampled' };
  const ORDER = ['atlas', 'mine', 'seq', 'habitat', 'effort'];
  // Seconds per unit (page, observation or property); refined from this browser's own past runs.
  const RATE_KEY = 'mv.spotFinder.rates';
  const DEFAULT_RATE = { atlas: 2.5, mine: 0.0065, seq: 0.016, habitat: 0.35, effort: 4 };
  let rates = Object.assign({}, DEFAULT_RATE); try { Object.assign(rates, JSON.parse(localStorage.getItem(RATE_KEY) || '{}')); } catch (e) {}
  const T = { stage: null, start: 0, done: 0, total: 0, runStart: 0, guess: {} };
  function endStage() {
    if (!T.stage || T.done < 3) return;
    const per = (Date.now() - T.start) / 1000 / T.done;
    if (per > rates[T.stage] * 0.15) { rates[T.stage] = 0.6 * rates[T.stage] + 0.4 * per; try { localStorage.setItem(RATE_KEY, JSON.stringify(rates)); } catch (e) {} } // ignore cache-fast stages
  }
  function progress(stage, d, t) {
    if (stage !== T.stage) { endStage(); T.stage = stage; T.start = Date.now(); T.done = 0; T.total = 0; }
    if (t) { T.done = d; T.total = t; }
    if (stage === 'habitat' && t) T.guess.effort = Math.max(5, Math.round(t * 0.45));
    const el = (Date.now() - T.start) / 1000;
    const rate = T.done >= 2 && el > 4 ? el / T.done : rates[stage];
    let left = T.total ? Math.max(0, T.total - T.done) * rate : (T.guess[stage] || 0) * rates[stage];
    for (const k of ORDER.slice(ORDER.indexOf(stage) + 1)) left += (T.guess[k] || 0) * rates[k];
    const doneShare = (Date.now() - T.runStart) / 1000;
    const frac = Math.min(0.98, doneShare / (doneShare + left + 1));
    $('bar').style.width = Math.round(frac * 100) + '%';
    $('stageText').textContent = STAGES[stage] + (t ? (stage === 'seq' ? ' (' + fmt(d) + ' found)' : ' (' + fmt(d) + ' of ' + fmt(t) + ')') : '') + '…';
    $('eta').textContent = left < 45 ? 'less than a minute left' : 'about ' + Math.round(left / 60) + ' min left';
  }
  function guessWork(s) { // rough sizes before the real counts are known
    const near = s.where === 'near', state = s.where === 'state';
    T.guess = { atlas: 6, mine: P.loginsOf({ myLogins: s.myLogins }).length ? 3000 : 0, seq: 9000, habitat: state ? 800 : near ? 300 : 80, effort: state ? 580 : near ? 130 : 30 };
  }
  setInterval(() => { if (T.stage && $('status').style.display === 'flex') progress(T.stage, T.done, T.total); }, 5000);
  const cb = (signal) => ({ signal, stage: (k) => progress(k, 0, 0), tick: (k, d, t) => progress(k, d, t), progress: () => {} });
  function busy(on) { $('go').disabled = on; $('status').style.display = on ? 'flex' : 'none'; if (on) { T.runStart = Date.now(); T.stage = null; } else { endStage(); T.stage = null; $('bar').style.width = '0'; } }
  function warn(msg) { const w = $('warn'); w.style.display = msg ? 'block' : 'none'; w.innerHTML = msg || ''; }
  function src(id, ok, text) { const c = $('src-' + id); if (!c) return; c.classList.toggle('live', ok === true); c.classList.toggle('fail', ok === false); c.querySelector('.st').textContent = text; }

  // ---------- the one button ----------
  async function findSpots() {
    storeForm(); warn('');
    const s = settings();
    if (s.where === 'near' && !s.myLogins) { warn('Enter your iNaturalist username to search near your observations, or choose “Whole state”.'); return; }
    controller = new AbortController(); guessWork(s); busy(true);
    const signal = controller.signal;
    try {
      const landfireCheck = S.samplePoints('evt', [{ lng: -82.5, lat: 40.2 }], { retries: 1 }).then(() => true, () => false);
      const fresh = !run || run.settings.state !== s.state;
      if (fresh) {
        run = P.newRun(Object.assign(P.defaultSettings(), engineSettings(s)));
        await P.buildAtlas(run, Object.assign(cb(signal), { user: userInputs(s) }));
      } else {
        Object.assign(run.settings, engineSettings(s));
        if (s.myLogins !== lastLogins) await P.loadMyVisits(run, cb(signal));
      }
      lastLogins = s.myLogins;
      setFocus(s);
      pickRefs(); P.applyUserMatches(run, userInputs(s)); P.computeHabitat(run); P.rank(run);
      run.landfireDown = !(await landfireCheck); src('landfire', !run.landfireDown, run.landfireDown ? 'not responding' : 'live');
      if (run.landfireDown) warn('The LANDFIRE vegetation service is not responding right now, so forest types can’t be compared. Places are still checked for forest cover and sampling, but similarity shows as unknown. Try again later.');
      await P.measureHabitat(run, cb(signal));
      P.rank(run);
      await P.measureEffort(run, cb(signal));
      P.rank(run); render(); src('padus', true, 'live'); src('inat', true, 'live');
    } catch (e) {
      if (/PAD-US|services\.arcgis/.test(e.message)) src('padus', false, 'error'); if (/inaturalist/i.test(e.message)) src('inat', false, 'error');
      if (e.kind === 'aborted') warn('Stopped. Everything finished so far is saved; press Find spots to continue.');
      else if (e.kind === 'user') warn(esc(e.message));
      else warn('Something went wrong: ' + esc(e.message) + '. Nothing unverified was shown; press Find spots to retry (finished work is kept).');
      console.error(e); if (run?.props?.length) { try { P.rank(run); render(); } catch (x) {} }
    } finally { busy(false); }
  }
  function engineSettings(s) { return { state: s.state, myLogins: s.myLogins, d1: s.d1, d2: s.d2, minForestHa: s.minForestHa, minSimilarity: s.minSimilarity, myMinDays: s.myMinDays, myMinObs: s.myMinObs, maxProvisionalLabels: s.maxProvisionalLabels, effortMetric: s.effortMetric, shortlistSize: s.shortlistSize, includeEasements: s.includeEasements, excludeClosed: s.excludeClosed, excludeLandUseNames: s.excludeLandUseNames, excludePrior: false, rankMode: 'perReference', conus: S.CONUS(s.state) }; }
  function userInputs(s) { const preset = FHX.PRESETS?.[s.state]; return { knownPoints: preset?.knownSites || [], priorPoints: [], visitedPoints: parseCoords($('coords').value), tags: user.tags, referenceIds: [...(run?.referenceIds || [])] }; }
  function setFocus(s) {
    const st = run.settings; st.focusPoint = ''; st.focusKm = 0; st.focusCounties = ''; run.areaLabel = 'in ' + run.boundary.name;
    if (s.where === 'near') {
      const c = P.myCentre(run);
      if (c) { st.focusPoint = c.lat.toFixed(4) + ',' + c.lng.toFixed(4); st.focusKm = s.radiusKm; run.areaLabel = 'within ' + s.radiusKm + ' km of your observations'; run.centre = c; }
      else { run.areaLabel = 'in ' + run.boundary.name + ' (no observations found for that username here, so the whole state was searched)'; }
    } else if (s.where === 'counties') { st.focusCounties = s.counties; run.areaLabel = 'in ' + (s.counties || 'the chosen counties'); }
  }
  function pickRefs() {
    const st = run.settings.state, all = P.provenSpots(run); run.proven = all;
    const picks = user.refPicks[st] || (user.refPicks[st] = { on: [], off: [] });
    const on = new Set(picks.on), off = new Set(picks.off);
    const auto = all.filter((p) => !off.has(p.id)).slice(0, N_REFS).map((p) => p.id);
    run.referenceIds = new Set([...auto, ...[...on].filter((id) => run.props.some((p) => p.id === id))]);
    save();
  }

  // ---------- rendering ----------
  const PLAIN = { OUTSIDE_FOCUS: 'outside your search area', SMALL_AREA: 'smaller than 40 ha', GENERIC_NAME: 'unnamed or generic parcels', EASEMENT: 'private easements', LAND_USE_NAME: 'golf courses, cemeteries, airports', ACCESS_CLOSED: 'listed as closed', USER_DISMISSED: 'you marked “not interested”', KNOWN_SITE: 'well-known study sites', USER_VISITED: 'you have already been there', ADJOINS_KNOWN: 'next to a place you have been', WELL_SEQUENCED: 'already well sequenced', LOW_FOREST: 'not enough forest', OUT_OF_STATE: 'mostly outside the state', LOW_SIMILARITY: 'forest unlike your proven spots', SIMILARITY_UNKNOWN: 'forest type unknown', HABITAT_FAILED: 'forest data failed to load', HABITAT_PENDING: 'not yet checked', EFFORT_FAILED: 'iNaturalist check failed', EFFORT_PENDING: 'not yet checked', NO_LANDFIRE: 'no vegetation data for this state', PRIOR_SUGGESTION: 'previously suggested', ELIGIBLE: 'eligible' };
  function render() { renderSummary(); renderProven(); renderRecs(); renderSaved(); }
  function renderSummary() {
    const c = {}; for (const p of run.props) c[p.status] = (c[p.status] || 0) + 1;
    const inArea = run.props.length - (c.OUTSIDE_FOCUS || 0) - (c.SMALL_AREA || 0) - (c.GENERIC_NAME || 0) - (c.EASEMENT || 0) - (c.LAND_USE_NAME || 0);
    const been = (c.USER_VISITED || 0) + (c.ADJOINS_KNOWN || 0) + (c.KNOWN_SITE || 0);
    const mv = run.myVisits;
    const tile = (v, l, h, list) => (list && v ? '<button type="button" class="tile tbtn" data-list="' + list + '" aria-expanded="false"' : '<div class="tile"') + (h ? ' data-help="' + esc(h) + '"' : '') + '><div class="v">' + fmt(v) + '</div><div class="l">' + l + (list && v ? ' <span class="more">show list</span>' : '') + '</div>' + (list && v ? '</button>' : '</div>');
    $('summary').style.display = 'grid';
    $('summary').innerHTML = tile(inArea, 'parks and preserves checked ' + esc(run.areaLabel)) + tile(been, 'you have visited, or well-known sites', 'From your iNaturalist observations, places you tagged, and (in Ohio) a list of well-studied sites. Places right next to them are included. Click for the list.', 'been') + tile(c.WELL_SEQUENCED || 0, 'already well sequenced', 'Places with 10 or more ITS-barcoded or provisionally named observations. They are proven spots, not new ground. Click for the list.', 'seq') + tile(run.shortlist.length, 'recommended', 'Click to jump to the list.', 'recs');
    $('summary').querySelectorAll('[data-list]').forEach((btn) => (btn.onclick = () => {
      const which = btn.dataset.list, el = $('whyOut');
      if (which === 'recs') { $('recSec')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      const wasOpen = btn.getAttribute('aria-expanded') === 'true';
      $('summary').querySelectorAll('[data-list]').forEach((b2) => b2.setAttribute('aria-expanded', 'false'));
      if (wasOpen) { el.innerHTML = ''; return; }
      btn.setAttribute('aria-expanded', 'true'); el.innerHTML = placeList(which);
    }));
    $('summaryNote').innerHTML = '<button class="linkbtn" id="whyBtn" type="button">Why were others left out?</button>' +
      (mv?.errors?.length ? ' <span style="color:var(--bad)">' + mv.errors.map(esc).join('; ') + ' — check the username.</span>' : mv?.summary?.length ? ' · Your observations: ' + mv.summary.map((x) => fmt(x.fetched) + ' Fungi records by <span class="mono">' + esc(x.login) + '</span>' + (x.obscured ? ' (' + fmt(x.obscured) + ' obscured, can’t be placed)' : '')).join('; ') : '');
    $('whyBtn').onclick = () => {
      const el = $('whyOut'); const listOpen = $('summary').querySelector('[data-list][aria-expanded="true"]'); $('summary').querySelectorAll('[data-list]').forEach((b2) => b2.setAttribute('aria-expanded', 'false'));
      if (el.innerHTML && !listOpen) { el.innerHTML = ''; return; }
      const rows = Object.entries(c).filter(([k]) => k !== 'ELIGIBLE').sort((a, b) => b[1] - a[1]);
      el.innerHTML = '<table style="margin-top:12px;max-width:620px"><tbody>' + rows.map(([k, n]) => '<tr><td>' + esc(PLAIN[k] || k) + '</td><td class="n">' + fmt(n) + '</td></tr>').join('') + '<tr><td>eligible and compared</td><td class="n">' + fmt(c.ELIGIBLE || 0) + '</td></tr><tr><td><b>All mapped places in ' + esc(run.boundary.name) + '</b></td><td class="n"><b>' + fmt(run.props.length) + '</b></td></tr></tbody></table><p class="dim">Every property and its reason is in Download → Every property with reasons.</p>';
    };
  }
  const iNatBox = (p, field) => 'https://www.inaturalist.org/observations?' + esc(new URLSearchParams(Object.assign({ taxon_id: '47170', swlat: p.bbox.s.toFixed(4), swlng: p.bbox.w.toFixed(4), nelat: p.bbox.n.toFixed(4), nelng: p.bbox.e.toFixed(4) }, field ? { ['field:' + field]: '' } : {})).toString());
  // the lists behind the "visited" and "well sequenced" tiles
  function placeList(which) {
    const WHY = { USER_VISITED: 'you have been there', ADJOINS_KNOWN: 'next to a place you have been, or a well-known site', KNOWN_SITE: 'well-known study site' };
    const ps = run.props.filter((p) => (which === 'seq' ? p.status === 'WELL_SEQUENCED' : WHY[p.status]));
    const rec = (p) => p.seq?.records || 0;
    ps.sort((a, b) => rec(b) - rec(a) || (b.effort?.observerDays || 0) - (a.effort?.observerDays || 0) || a.name.localeCompare(b.name));
    const head = which === 'seq'
      ? '<p class="dim" style="margin:12px 0 6px">Places with 10 or more ITS-barcoded or provisionally named fungi on iNaturalist. These count as well sequenced, so they are not recommended as new ground. Highest first.</p>'
      : '<p class="dim" style="margin:12px 0 6px">Places left out because you have been there (from your iNaturalist observations or your tags), they sit next to such a place, or they are well-known study sites.</p>';
    const row = (p) => {
      const q = p.seq || {}, e = p.effort || {};
      const seqTxt = q.records ? fmt(q.records) + ' sequenced (' + fmt(q.its || 0) + ' ITS, ' + fmt(q.labels || 0) + ' provisional names)' + (q.sequencers ? ' · ' + q.sequencers + ' ' + (q.sequencers === 1 ? 'person' : 'people') + ', ' + q.days + ' days' : '') : (e.provisionalLabels ? fmt(e.provisionalLabels) + ' provisional names' : 'no sequenced records counted');
      return '<tr><td><b>' + esc(p.name) + '</b><div class="dim" style="font-size:12px">' + esc(p.county || '') + (which === 'been' ? ' · ' + esc(WHY[p.status]) : '') + '</div></td>' +
        '<td style="font-size:12.5px">' + seqTxt + (e.observerDays != null ? '<div class="dim">' + (e.truncated ? '≥' : '') + fmt(e.observerDays) + ' visit-days of fungal records</div>' : '') + (which === 'been' && run.myVisits?.byProp.get(p.id) ? '<div class="dim">You: ' + fmt(run.myVisits.byProp.get(p.id).obs) + ' observations on ' + fmt(run.myVisits.byProp.get(p.id).days) + ' days</div>' : '') + '</td>' +
        '<td style="font-size:12.5px;white-space:nowrap">' + (p.bbox ? '<a href="' + iNatBox(p) + '" target="_blank" rel="noopener">fungi</a> · <a href="' + iNatBox(p, 'DNA Barcode ITS') + '" target="_blank" rel="noopener">ITS</a> · <a href="' + iNatBox(p, 'Provisional Species Name') + '" target="_blank" rel="noopener">provisional</a> · ' : '') +
        '<button class="linkbtn" type="button" data-boundary="' + esc(p.id) + '">boundary</button></td></tr>';
    };
    return head + (ps.length ? '<table class="plist" style="max-width:900px"><thead><tr><th>Place</th><th>Sequencing and sampling</th><th>See</th></tr></thead><tbody>' + ps.map(row).join('') + '</tbody></table>' : '<p class="dim">None.</p>');
  }
  function renderProven() {
    const all = run.proven || [], on = run.referenceIds;
    $('provenSec').style.display = 'block';
    if (!all.length) { $('provenNote').textContent = 'No place in this state has enough sequenced observations yet (10+ ITS or provisional records on 2+ days). Recommendations fall back to forest size versus sampling.'; $('proven').innerHTML = ''; return; }
    $('provenNote').innerHTML = 'The places in ' + esc(run.boundary.name) + ' with the most ITS-barcoded or provisionally named fungi. The dark ones are used as habitat references; click to switch any on or off. They partly reflect where people chose to sequence, so switch off any you don’t consider good habitat.';
    const shown = run.showAllProven ? all : all.filter((p) => on.has(p.id));
    $('proven').innerHTML = shown.map((p) => '<button type="button" class="preset' + (on.has(p.id) ? ' active' : '') + '" aria-pressed="' + on.has(p.id) + '" data-ref="' + esc(p.id) + '" data-help="' + esc(fmt(p.seq.records) + ' sequenced records (' + fmt(p.seq.its) + ' with ITS), ' + p.seq.labels + ' provisional names, from ' + p.seq.sequencers + ' observer(s) on ' + p.seq.days + ' days. Click to ' + (on.has(p.id) ? 'stop using it' : 'use it') + ' as a reference.') + '">' + esc(p.name) + ' <span class="pc">' + fmt(p.seq.records) + '</span></button>').join('') + '<button class="linkbtn" id="provenMore" type="button" style="align-self:center;margin-left:6px">' + (run.showAllProven ? 'Show only the ones in use' : 'Choose different proven spots (' + all.length + ' available)') + '</button>';
    $('provenMore').onclick = () => { run.showAllProven = !run.showAllProven; renderProven(); };
    $('proven').querySelectorAll('[data-ref]').forEach((btn) => (btn.onclick = () => {
      const picks = user.refPicks[run.settings.state]; const id = btn.dataset.ref; const turnOn = !run.referenceIds.has(id);
      picks.on = picks.on.filter((x) => x !== id); picks.off = picks.off.filter((x) => x !== id);
      if (turnOn) picks.on.push(id); else picks.off.push(id);
      save(); pickRefs(); P.applyUserMatches(run, userInputs(settings())); P.rank(run); render();
      if ([...run.referenceIds].some((id2) => !run.props.find((p) => p.id === id2)?.habitat)) warn('Press Find spots to measure the forest at the newly ticked spot.');
    }));
  }
  function simWords(sim) { return sim >= 0.75 ? 'Very similar forest to' : sim >= 0.6 ? 'Similar forest to' : 'Partly similar forest to'; }
  const MGR = (p) => A.AGENCY[p.manager] || p.manager || 'Manager unknown';
  const ACCESS_WORDS = { OA: 'open access', RA: 'restricted access', XA: 'listed as closed', UK: 'access unknown' };
  function reason(p) {
    const parts = [];
    if (p.similarity) parts.push(simWords(p.similarity.sim) + ' ' + esc(p.similarity.refName) + ' (' + pct(p.similarity.sim) + ' match)');
    parts.push(fmt(p.habitat.forestHa) + ' ha of forest');
    const e = p.effort; parts.push((e.truncated ? '≥' : '') + fmt(e.observerDays) + ' visit-day' + (e.observerDays === 1 ? '' : 's') + ' of fungal records, ' + (p.seq?.records ? fmt(p.seq.records) + ' sequenced' : 'none sequenced'));
    parts.push(esc(MGR(p)) + ', ' + (ACCESS_WORDS[p.dominantAccess] || 'access unknown'));
    return parts.join(' · ');
  }
  function flags(p) {
    const f = [], e = p.effort, h = p.habitat, mv = run.myVisits?.byProp.get(p.id);
    if (p.manager === 'PVT' || p.managerType === 'PVT') f.push('private land: ask permission');
    if (mv) f.push('you’ve observed here on ' + mv.days + ' day' + (mv.days > 1 ? 's' : '') + ' (last ' + mv.last + ')');
    if (e?.truncated) f.push('very busy area: record counts are minimums');
    if (e && e.obscuredInBbox > Math.max(5, e.n)) f.push(e.obscuredInBbox + ' obscured records nearby may hide extra sampling');
    if (h?.mineQuarryShare > 0.02) f.push('partly mapped as quarry or strip mine');
    if (h?.layerErrors && !run.landfireDown) f.push('forest type unavailable this run');
    return f;
  }
  const links = (p) => { const L = P.loginsOf(run.settings); const bb = p.bbox; const q = (o) => esc(new URLSearchParams(o).toString());
    return '<a target="_blank" rel="noopener" href="https://www.google.com/maps/@' + p.rep.lat.toFixed(5) + ',' + p.rep.lng.toFixed(5) + ',14z/data=!3m1!1e3">Satellite</a> · <a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=' + p.rep.lat.toFixed(5) + ',' + p.rep.lng.toFixed(5) + '">Directions</a> · <a target="_blank" rel="noopener" href="https://www.inaturalist.org/observations?' + q({ taxon_id: '47170', swlat: bb.s.toFixed(4), swlng: bb.w.toFixed(4), nelat: bb.n.toFixed(4), nelng: bb.e.toFixed(4) }) + '">Fungi on iNaturalist</a>' + (L.length && run.myVisits?.byProp.get(p.id) ? ' · <a target="_blank" rel="noopener" href="https://www.inaturalist.org/observations?' + q({ user_id: L.join(','), swlat: bb.s.toFixed(4), swlng: bb.w.toFixed(4), nelat: bb.n.toFixed(4), nelng: bb.e.toFixed(4) }) + '">Your observations</a>' : ''); };
  function details(p) {
    const h = p.habitat, e = p.effort, s = p.similarity;
    return '<div class="facts">' +
      '<div><b>Forest inside the boundary</b>' + fmt(h.forestHa) + ' ± ' + fmt(h.forestHaSE) + ' ha (' + pct(h.forestShare) + ' of ' + fmt(p.areaKm2 * 100) + ' ha)<br>' + h.topCommunities.slice(0, 3).map((c) => esc(c.name) + ' ' + pct(c.share)).join('<br>') + '<br><span class="dim">' + [h.coniferShareOfTrees != null ? 'Conifers ' + pct(h.coniferShareOfTrees) + ' of trees' : '', h.medianTreeHeightM != null ? 'median canopy ' + fmt(h.medianTreeHeightM) + ' m' : '', 'wetland ' + pct((h.woodyWetShare || 0) + (h.emergentWetShare || 0)), h.n + ' sample points'].filter(Boolean).join(' · ') + '</span></div>' +
      (s ? '<div><b>Match to ' + esc(s.refName) + '</b>' + pct(s.sim) + ' (90% interval ' + pct(s.lo) + '–' + pct(s.hi) + ')<br>' + s.shared.map((x) => esc(x.group) + ': ' + pct(x.here) + ' here, ' + pct(x.ref) + ' there').join('<br>') + '</div>' : '') +
      '<div><b>Sampling so far</b>' + (e.truncated ? '≥' : '') + fmt(e.n) + ' fungal records by ' + fmt(e.observers) + ' observers on ' + fmt(e.observerDays) + ' visit-days<br>' + fmt(e.speciesTaxa) + ' species identified · ' + fmt(p.seq?.records || 0) + ' sequenced · ' + fmt(p.seq?.labels || 0) + ' provisional names<br><span class="dim">' + fmt(X.effortDensity(p, 'observerDays'), 1) + ' visit-days per 100 ha of forest' + (e.obscuredInBbox ? ' · ' + e.obscuredInBbox + ' obscured nearby' : '') + '</span></div>' +
      '<div><b>Ownership and access</b>' + esc(MGR(p)) + (p.owner && p.owner !== p.manager && !/^UNK/.test(p.owner) ? ' (owner ' + esc(A.AGENCY[p.owner] || p.owner) + ')' : '') + '<br>' + esc(A.ACCESS[p.dominantAccess] || p.dominantAccess) + '<br><span class="dim">Stated access only. Check the managing agency’s rules before collecting.</span></div>' +
      '</div><p style="margin:10px 0 0;font-size:13px">' + links(p) + '</p><p class="dim" style="margin:6px 0 0;font-size:12.5px">' + cp(p.rep.lat.toFixed(5) + ', ' + p.rep.lng.toFixed(5)) + (p.objectIds.length ? ' · PAD-US ' + cp(p.objectIds.slice(0, 3).join(' ')) : '') + '</p>';
  }
  const cp = (text) => '<span class="cp"><span class="mono">' + esc(text) + '</span><button class="copy" type="button" data-copy="' + esc(text) + '" aria-label="Copy">copy</button></span>';
  function card(p, i) {
    const t = user.tags[p.id]?.status, f = flags(p);
    return '<article class="rec' + (t === 'saved' ? ' saved' : '') + '" id="card-' + esc(p.id) + '"><div class="hd"><h3>' + (i + 1) + '. ' + esc(p.name) + '</h3><span class="co">' + esc(p.county || '') + '</span></div><p class="why">' + reason(p) + '</p>' + (f.length ? '<div>' + f.map((x) => '<span class="tag t-warn">' + esc(x) + '</span>').join('') + '</div>' : '') +
      '<div class="acts"><button class="ghost" type="button" data-boundary="' + esc(p.id) + '">Boundary</button><button class="ghost" type="button" data-tag="saved" data-id="' + esc(p.id) + '">' + (t === 'saved' ? 'Saved ✓' : 'Save') + '</button><button class="ghost" type="button" data-tag="visited" data-id="' + esc(p.id) + '">Been there</button><button class="ghost" type="button" data-tag="dismissed" data-id="' + esc(p.id) + '">Not interested</button></div>' +
      '<details><summary>Why this place?</summary>' + details(p) + '</details></article>';
  }
  function renderRecs() {
    const L = run.shortlist || [];
    $('recSec').style.display = 'block';
    $('recTitle').textContent = 'Recommended undersampled places (' + L.length + ')';
    $('recSec').querySelector('h2 .stepn').textContent = '3';
    $('cards').innerHTML = L.length ? L.map(card).join('') : '<p class="dim">No place passed every check. Try a wider area, or in Adjust, lower the forest minimum or how closely the forest must match.</p>';
    renderMap(L);
  }
  function setTag(id, status) {
    const cur = user.tags[id]?.status;
    if (cur === status) delete user.tags[id]; else user.tags[id] = { status, at: FHX.todayISO(), name: run.props.find((p) => p.id === id)?.name };
    save(); P.applyUserMatches(run, userInputs(settings())); P.rank(run); render();
  }
  function renderSaved() {
    const groups = [['saved', 'Saved'], ['visited', 'Been there'], ['dismissed', 'Not interested']];
    const html = groups.map(([k, label]) => { const ids = Object.entries(user.tags).filter(([, t]) => t.status === k); if (!ids.length) return ''; return '<p style="margin:8px 0 4px"><b>' + label + '</b></p>' + ids.map(([id, t]) => { const p = run?.props.find((q) => q.id === id); return '<div style="margin:3px 0">' + esc(t.name || id) + (p ? ' · <button class="linkbtn" type="button" data-boundary="' + esc(id) + '">boundary</button>' : '') + ' · <button class="linkbtn" type="button" data-untag="' + esc(id) + '">undo</button></div>'; }).join(''); }).join('');
    $('savedBody').innerHTML = html || 'Saved, visited and hidden places appear here.';
  }

  // ---------- maps (OpenStreetMap tiles, no libraries) ----------
  const MX = (lng, z) => ((lng + 180) / 360) * 256 * 2 ** z, MY = (lat, z) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 256 * 2 ** z; };
  function frame(b, W, H, maxZ = 16) { let z = maxZ; while (z > 4 && ((MX(b.e, z) - MX(b.w, z)) * 1.15 > W || (MY(b.s, z) - MY(b.n, z)) * 1.15 > H)) z--; const ox = (MX(b.w, z) + MX(b.e, z)) / 2 - W / 2, oy = (MY(b.n, z) + MY(b.s, z)) / 2 - H / 2; return { z, ox, oy, x: (lng) => MX(lng, z) - ox, y: (lat) => MY(lat, z) - oy }; }
  function tiles(f, W, H, kind) { const out = []; for (let tx = Math.floor(f.ox / 256); tx <= Math.floor((f.ox + W) / 256); tx++) for (let ty = Math.floor(f.oy / 256); ty <= Math.floor((f.oy + H) / 256); ty++) out.push('<image href="' + 'https://server.arcgisonline.com/ArcGIS/rest/services/' + (kind === 'sat' ? 'World_Imagery' : 'World_Topo_Map') + '/MapServer/tile/' + f.z + '/' + ty + '/' + tx + '" x="' + (tx * 256 - f.ox).toFixed(0) + '" y="' + (ty * 256 - f.oy).toFixed(0) + '" width="256" height="256"/>'); return out.join(''); }
  let mapView = null; // { key, z, ox, oy }: kept across re-renders of the same result so Save etc. don't reset the zoom
  function renderMap(L) {
    if (!L.length) { $('map').innerHTML = ''; return; }
    const refs = run.props.filter((p) => run.referenceIds.has(p.id) && L.some((q) => q.similarity?.refId === p.id));
    const pts = [...L, ...refs].map((p) => p.rep);
    const b = pts.reduce((a, q) => ({ s: Math.min(a.s, q.lat), n: Math.max(a.n, q.lat), w: Math.min(a.w, q.lng), e: Math.max(a.e, q.lng) }), { s: 90, n: -90, w: 180, e: -180 });
    const W = Math.min(1160, $('map').clientWidth || 1100), H = 460, f0 = frame({ s: b.s - 0.05, n: b.n + 0.05, w: b.w - 0.07, e: b.e + 0.07 }, W, H, 13);
    const key = [...L, ...refs].map((p) => p.id).sort().join('|') + '@' + W;
    const zMin = Math.max(4, f0.z - 1), zMax = Math.min(16, f0.z + 5);
    const f = mapView?.key === key ? { z: mapView.z, ox: mapView.ox, oy: mapView.oy } : { z: f0.z, ox: f0.ox, oy: f0.oy };
    f.x = (lng) => MX(lng, f.z) - f.ox; f.y = (lat) => MY(lat, f.z) - f.oy;
    const clampView = () => { // keep the view centre within the results' box plus half its size again
      const ph = (b.e - b.w) * 0.5 + 0.3, pv = (b.n - b.s) * 0.5 + 0.2;
      const cx = Math.max(MX(b.w - ph, f.z), Math.min(MX(b.e + ph, f.z), f.ox + W / 2)), cy = Math.max(MY(b.n + pv, f.z), Math.min(MY(b.s - pv, f.z), f.oy + H / 2));
      f.ox = cx - W / 2; f.oy = cy - H / 2; mapView = { key, z: f.z, ox: f.ox, oy: f.oy };
    };
    clampView();
    const sq = (x, y, s2 = 7) => '<rect x="' + (x - s2).toFixed(1) + '" y="' + (y - s2).toFixed(1) + '" width="' + 2 * s2 + '" height="' + 2 * s2 + '" fill="#E0A32E" stroke="#111418" stroke-width="1.5"/>';
    const circ = (x, y, fill, label) => '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="11" fill="' + fill + '" stroke="#fff" stroke-width="2"/>' + (label != null ? '<text x="' + x.toFixed(1) + '" y="' + (y + 4).toFixed(1) + '" font-size="11" font-weight="600" text-anchor="middle" fill="#fff" style="pointer-events:none">' + label + '</text>' : '');
    const saved = (p) => user.tags[p.id]?.status === 'saved';
    // tiles with a one-tile margin so a drag in progress doesn't show blank edges
    const tilesM = () => { const out = [], n = 2 ** f.z, src = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/';
      for (let tx = Math.floor(f.ox / 256) - 1; tx <= Math.floor((f.ox + W) / 256) + 1; tx++) for (let ty = Math.max(0, Math.floor(f.oy / 256) - 1); ty <= Math.min(n - 1, Math.floor((f.oy + H) / 256) + 1); ty++)
        out.push('<image href="' + src + f.z + '/' + ty + '/' + (((tx % n) + n) % n) + '" x="' + (tx * 256 - f.ox).toFixed(0) + '" y="' + (ty * 256 - f.oy).toFixed(0) + '" width="256" height="256"/>');
      return out.join(''); };
    const layerHTML = () => tilesM() +
      refs.map((r) => '<g style="cursor:pointer" data-pin="' + esc(r.id) + '" data-kind="proven">' + sq(f.x(r.rep.lng), f.y(r.rep.lat)) + '<title>Proven spot: ' + esc(r.name) + '</title></g>').join('') +
      L.map((p, i) => [p, i]).reverse().map(([p, i]) => '<g style="cursor:pointer" data-pin="' + esc(p.id) + '" data-kind="rec" data-n="' + (i + 1) + '">' + circ(f.x(p.rep.lng), f.y(p.rep.lat), saved(p) ? '#1E6B3A' : '#111418', i + 1) + '<title>' + (i + 1) + '. ' + esc(p.name) + '</title></g>').join('');
    $('map').innerHTML = '<div class="map" style="position:relative"><svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="display:block;cursor:grab;touch-action:none;user-select:none"><g id="mapLayer">' + layerHTML() + '</g></svg>' +
      '<div class="maplegend" aria-label="Map key"><div><svg width="22" height="22" aria-hidden="true">' + circ(11, 11, '#111418', '') + '</svg>Recommended place (number matches the list)</div>' +
      (L.some(saved) ? '<div><svg width="22" height="22" aria-hidden="true">' + circ(11, 11, '#1E6B3A', '') + '</svg>Recommended, saved by you</div>' : '') +
      (refs.length ? '<div><svg width="22" height="22" aria-hidden="true">' + sq(11, 11, 6) + '</svg>Proven spot they resemble</div>' : '') + '<div class="dim">Click any marker for details · drag to move</div></div>' +
      '<div class="mapctl"><button type="button" data-zoom="1" aria-label="Zoom in" title="Zoom in">+</button><button type="button" data-zoom="-1" aria-label="Zoom out" title="Zoom out">−</button><button type="button" data-zoom="0" aria-label="Reset view" title="Reset view">⟲</button></div>' +
      '<div class="maphint" hidden>Hold Ctrl (⌘ on a Mac) and scroll to zoom</div>' +
      '<div class="mappop" id="mapPop" hidden></div></div><p class="dim" style="margin:6px 0 0;font-size:12.5px">Basemap © Esri, HERE, Garmin, USGS, NGA, EPA, USDA, NPS.</p>';
    const pop = $('mapPop'), wrap = $('map').querySelector('.map');
    const all = [...L.map((p, i) => ({ p, kind: 'rec', n: i + 1 })), ...refs.map((p) => ({ p, kind: 'proven' }))];
    const place = (p) => {
      const box = wrap.getBoundingClientRect(), k = box.width / W, x = f.x(p.rep.lng) * k, y = f.y(p.rep.lat) * k;
      const pw = Math.min(340, box.width - 16); pop.style.width = pw + 'px';
      pop.style.left = Math.max(8, Math.min(box.width - pw - 8, x - pw / 2)) + 'px';
      const ph = pop.offsetHeight; pop.style.top = Math.max(8, y - ph - 16 > 8 ? y - ph - 16 : Math.min(box.height - ph - 8, y + 18)) + 'px';
    };
    const open1 = (m) => {
      pop.innerHTML = m.kind === 'rec' ? recPop(m.p, m.n, L) : provenPop(m.p, L); pop.hidden = false; place(m.p);
      pop.querySelector('[data-close]').onclick = () => (pop.hidden = true);
      pop.querySelector('[data-jump]')?.addEventListener('click', () => { pop.hidden = true; const c = $('card-' + m.p.id); if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.querySelector('details')?.setAttribute('open', ''); } });
      pop.querySelector('[data-refpick]')?.addEventListener('click', () => { pop.hidden = true; $('proven').querySelector('[data-ref="' + CSS.escape(m.p.id) + '"]')?.click(); });
    };
    const svg = wrap.querySelector('svg'), layer = $('mapLayer'), ctl = wrap.querySelector('.mapctl'), hint = wrap.querySelector('.maphint');
    let moved = false;
    svg.addEventListener('click', (e) => {
      const g = e.target.closest('[data-pin]'); if (!g || moved) return;
      e.stopPropagation();
      const hit = all.find((m) => m.p.id === g.dataset.pin && m.kind === g.dataset.kind); if (!hit) return;
      // markers drawn within ~2 marker widths of the one clicked: let the person pick
      const near = all.filter((m) => Math.hypot(f.x(m.p.rep.lng) - f.x(hit.p.rep.lng), f.y(m.p.rep.lat) - f.y(hit.p.rep.lat)) < 20);
      if (near.length < 2) { open1(hit); return; }
      pop.innerHTML = '<div class="hd"><b>' + near.length + ' places here</b><button class="linkbtn" type="button" data-close aria-label="Close">✕</button></div>' + near.map((m, j) => '<div style="margin:4px 0"><button class="linkbtn" type="button" data-pick="' + j + '">' + (m.kind === 'rec' ? m.n + '. ' : 'Proven spot: ') + esc(m.p.name) + '</button></div>').join('');
      pop.hidden = false; place(hit.p);
      pop.querySelector('[data-close]').onclick = () => (pop.hidden = true);
      pop.querySelectorAll('[data-pick]').forEach((btn) => (btn.onclick = (ev) => { ev.stopPropagation(); open1(near[Number(btn.dataset.pick)]); }));
    });
    const redraw = () => { layer.removeAttribute('transform'); layer.innerHTML = layerHTML(); };
    const svgPt = (e) => { const r = svg.getBoundingClientRect(), k = W / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, k]; };
    const zoomAt = (dz, px = W / 2, py = H / 2) => {
      const nz = dz === 0 ? f0.z : Math.max(zMin, Math.min(zMax, f.z + dz)); pop.hidden = true;
      if (dz === 0) { f.z = f0.z; f.ox = f0.ox; f.oy = f0.oy; } else { if (nz === f.z) return; const s2 = 2 ** (nz - f.z); f.ox = (f.ox + px) * s2 - px; f.oy = (f.oy + py) * s2 - py; f.z = nz; }
      clampView(); redraw();
      ctl.querySelector('[data-zoom="1"]').disabled = f.z >= zMax; ctl.querySelector('[data-zoom="-1"]').disabled = f.z <= zMin;
    };
    ctl.querySelectorAll('[data-zoom]').forEach((btn) => (btn.onclick = (e) => { e.stopPropagation(); zoomAt(Number(btn.dataset.zoom)); }));
    ctl.querySelector('[data-zoom="1"]').disabled = f.z >= zMax; ctl.querySelector('[data-zoom="-1"]').disabled = f.z <= zMin;
    svg.addEventListener('dblclick', (e) => { if (e.target.closest('[data-pin]')) return; e.preventDefault(); const [px, py] = svgPt(e); zoomAt(e.shiftKey ? -1 : 1, px, py); });
    let lastWheel = 0, hintT = 0;
    svg.addEventListener('wheel', (e) => {
      if (!(e.ctrlKey || e.metaKey)) { hint.hidden = false; clearTimeout(hintT); hintT = setTimeout(() => (hint.hidden = true), 1400); return; } // plain scrolling still scrolls the page
      e.preventDefault(); const now = Date.now(); if (now - lastWheel < 220 || Math.abs(e.deltaY) < 2) return; lastWheel = now;
      const [px, py] = svgPt(e); zoomAt(e.deltaY < 0 ? 1 : -1, px, py);
    }, { passive: false });
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; const [x0, y0, k] = svgPt(e); let dx = 0, dy = 0; moved = false;
      const mv = (ev) => { const [x, y] = svgPt(ev); dx = x - x0; dy = y - y0; if (!moved && Math.hypot(dx, dy) > 4 * k) { moved = true; pop.hidden = true; svg.style.cursor = 'grabbing'; } if (moved) layer.setAttribute('transform', 'translate(' + dx.toFixed(1) + ' ' + dy.toFixed(1) + ')'); };
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); svg.style.cursor = 'grab';
        if (moved) { f.ox -= dx; f.oy -= dy; clampView(); redraw(); setTimeout(() => (moved = false), 0); } };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
    if (!window.__sfPopClose) { window.__sfPopClose = true; // one page-wide listener: a click anywhere else, or Esc, closes the panel
      document.addEventListener('click', (e) => { const pp = $('mapPop'); if (pp && !pp.hidden && !e.target.closest?.('#mapPop') && !e.target.closest?.('[data-pin]')) pp.hidden = true; });
      document.addEventListener('keydown', (e) => { const pp = $('mapPop'); if (e.key === 'Escape' && pp) pp.hidden = true; });
    }
  }
  function recPop(p, n, L) {
    const e = p.effort, s = p.similarity;
    return '<div class="hd"><b>' + n + '. ' + esc(p.name) + '</b><button class="linkbtn" type="button" data-close aria-label="Close">✕</button></div>' +
      '<div class="dim">' + esc(p.county || '') + ' · ' + esc(MGR(p)) + ', ' + esc(ACCESS_WORDS[p.dominantAccess] || 'access unknown') + '</div>' +
      '<table><tbody>' +
      (s ? '<tr><td>Forest match</td><td class="n">' + pct(s.sim) + ' to ' + esc(s.refName) + '</td></tr>' : '') +
      '<tr><td>Forest</td><td class="n">' + fmt(p.habitat.forestHa) + ' ha of ' + fmt(p.areaKm2 * 100) + '</td></tr>' +
      '<tr><td>Main forest type</td><td class="n">' + esc(p.habitat.topCommunities[0]?.name || '—') + '</td></tr>' +
      '<tr><td>Visit-days on record</td><td class="n">' + (e.truncated ? '≥' : '') + fmt(e.observerDays) + ' (' + fmt(e.observers) + ' observers)</td></tr>' +
      '<tr><td>Sequenced records</td><td class="n">' + fmt(p.seq?.records || 0) + '</td></tr></tbody></table>' +
      '<div class="acts"><button class="ghost sm" type="button" data-boundary="' + esc(p.id) + '">Boundary</button><button class="ghost sm" type="button" data-tag="saved" data-id="' + esc(p.id) + '">' + (user.tags[p.id]?.status === 'saved' ? 'Saved ✓' : 'Save') + '</button><button class="ghost sm" type="button" data-jump>Full details</button></div>';
  }
  function provenPop(p, L) {
    const q = p.seq || {}, like = L.filter((x) => x.similarity?.refId === p.id), bb = p.bbox;
    const url = (field) => 'https://www.inaturalist.org/observations?' + esc(new URLSearchParams({ taxon_id: '47170', swlat: bb.s.toFixed(4), swlng: bb.w.toFixed(4), nelat: bb.n.toFixed(4), nelng: bb.e.toFixed(4), ['field:' + field]: '' }).toString());
    return '<div class="hd"><b>Proven spot: ' + esc(p.name) + '</b><button class="linkbtn" type="button" data-close aria-label="Close">✕</button></div>' +
      '<div class="dim">' + esc(p.county || '') + ' · ' + esc(MGR(p)) + '</div>' +
      '<table><tbody><tr><td>Sequenced records</td><td class="n">' + fmt(q.records) + '</td></tr><tr><td>With an ITS sequence</td><td class="n">' + fmt(q.its) + '</td></tr><tr><td>Provisional names</td><td class="n">' + fmt(q.labels) + '</td></tr><tr><td>Sequenced by</td><td class="n">' + fmt(q.sequencers) + ' people, ' + fmt(q.days) + ' days</td></tr>' +
      (p.habitat ? '<tr><td>Main forest type</td><td class="n">' + esc(p.habitat.topCommunities[0]?.name || '—') + '</td></tr>' : '') + '</tbody></table>' +
      '<div style="margin:6px 0">' + (like.length ? 'Recommended places that resemble it: ' + like.map((x) => '<b>' + (L.indexOf(x) + 1) + '</b>').join(', ') : 'No recommendation resembles it most closely.') + '</div>' +
      '<div class="dim" style="font-size:12px;margin-bottom:6px">See on iNaturalist: <a href="' + url('DNA Barcode ITS') + '" target="_blank" rel="noopener">ITS-barcoded</a> · <a href="' + url('Provisional Species Name') + '" target="_blank" rel="noopener">provisional names</a></div>' +
      '<div class="acts"><button class="ghost sm" type="button" data-boundary="' + esc(p.id) + '">Boundary</button><button class="ghost sm" type="button" data-refpick>Stop using as a reference</button></div>';
  }
  function showBoundary(p) {
    document.getElementById('viewer')?.remove();
    const W = Math.min(960, innerWidth - 60), H = Math.min(600, innerHeight - 170), f = frame(p.bbox, W, H, 17);
    const path = p.parts.flatMap((q) => q.rings).map((r) => 'M' + r.map(([lng, lat]) => f.x(lng).toFixed(1) + ',' + f.y(lat).toFixed(1)).join('L') + 'Z').join('');
    const draw = (k) => '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" style="display:block">' + tiles(f, W, H, k) + '<path d="' + path + '" fill="rgba(255,214,0,.18)" stroke="#ffd400" stroke-width="3" fill-rule="evenodd"/><path d="' + path + '" fill="none" stroke="#1d1d1d" stroke-width="1"/></svg>';
    const div = document.createElement('div'); div.id = 'viewer'; div.style.cssText = 'position:fixed;inset:0;background:rgba(20,30,24,.55);z-index:50;display:flex;align-items:center;justify-content:center';
    div.innerHTML = '<div style="background:var(--bg);color:var(--ink);border-radius:8px;padding:14px 16px;border:1px solid var(--line)"><div class="hbtns" style="justify-content:space-between;margin-bottom:8px"><div><b>' + esc(p.name) + '</b> <span class="dim">' + esc(p.county || '') + ' · ' + fmt(p.areaKm2 * 100) + ' ha · ' + esc(MGR(p)) + ' · ' + esc(ACCESS_WORDS[p.dominantAccess] || '') + '</span></div><div class="hbtns"><button class="ghost sm" type="button" data-k="map">Map</button><button class="ghost sm" type="button" data-k="sat">Satellite</button><button class="ghost sm" type="button" data-k="x">Close</button></div></div><div id="viewerMap">' + draw('sat') + '</div><p class="dim" style="margin:6px 0 0;font-size:12.5px">Yellow line: the mapped boundary. ' + links(p) + ' · Imagery and basemap © Esri and contributors.</p></div>';
    document.body.appendChild(div);
    const close = () => { div.remove(); removeEventListener('keydown', key); }, key = (e) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', key);
    div.onclick = (e) => { if (e.target === div || e.target.dataset.k === 'x') close(); else if (e.target.dataset.k) $('viewerMap').innerHTML = draw(e.target.dataset.k); };
  }

  // ---------- downloads ----------
  const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const COLS = [['rank', (_p, i) => (i == null ? '' : i + 1)], ['name', (p) => p.name], ['county', (p) => p.county], ['status', (p) => PLAIN[p.status] || p.status], ['status_code', (p) => p.status], ['why', (p) => (p.habitat && p.effort ? reason(p).replace(/<[^>]+>/g, '') : '')], ['latitude', (p) => p.rep.lat.toFixed(5)], ['longitude', (p) => p.rep.lng.toFixed(5)], ['area_ha', (p) => (p.areaKm2 * 100).toFixed(0)], ['forest_ha', (p) => p.habitat?.forestHa?.toFixed(0)], ['forest_ha_se', (p) => p.habitat?.forestHaSE?.toFixed(0)], ['top_forest_types', (p) => p.habitat?.topCommunities.map((c) => c.name + ' ' + Math.round(100 * c.share) + '%').join(' | ')], ['most_similar_proven_spot', (p) => p.similarity?.refName], ['match', (p) => p.similarity?.sim?.toFixed(2)], ['match_p05', (p) => p.similarity?.lo?.toFixed(2)], ['match_p95', (p) => p.similarity?.hi?.toFixed(2)], ['fungal_records', (p) => p.effort?.n], ['observers', (p) => p.effort?.observers], ['visit_days', (p) => p.effort?.observerDays], ['visit_days_per_100_forest_ha', (p) => X.effortDensity(p, 'observerDays')?.toFixed(2)], ['species_identified', (p) => p.effort?.speciesTaxa], ['sequenced_records', (p) => p.seq?.records], ['its_records', (p) => p.seq?.its], ['provisional_names', (p) => p.seq?.labels], ['sequencers', (p) => p.seq?.sequencers], ['your_visit_days', (p) => run.myVisits?.byProp.get(p.id)?.days], ['your_observations', (p) => run.myVisits?.byProp.get(p.id)?.obs], ['manager', (p) => MGR(p)], ['owner', (p) => p.owner], ['stated_access', (p) => A.ACCESS[p.dominantAccess] || p.dominantAccess], ['records_capped', (p) => (p.effort?.truncated ? 'yes' : '')], ['obscured_nearby', (p) => p.effort?.obscuredInBbox], ['your_tag', (p) => user.tags[p.id]?.status || ''], ['padus_objectids', (p) => p.objectIds.join(' ')], ['property_id', (p) => p.id]];
  const toCsv = (rows, ranked) => [COLS.map((c) => c[0]).join(','), ...rows.map((p, i) => COLS.map((c) => csvCell(c[1](p, ranked ? i : null))).join(','))].join('\r\n');
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  const needRun = () => { if (!run) { warn('Press Find spots first.'); return false; } return true; };

  // ---------- wiring ----------
  FHX.onRateLimit = (_host, ms) => { $('stageText').textContent = 'A data service asked us to slow down — waiting ' + Math.round(ms / 1000) + ' seconds, then continuing automatically…'; };
  function init() {
    $('state').innerHTML = S.STATES.filter(([c]) => S.CONUS(c)).map(([c, n]) => '<option value="' + c + '"' + (c === 'OH' ? ' selected' : '') + '>' + n + '</option>').join('');
    const d = P.defaultSettings(); $('d1').value = d.d1; $('d2').value = d.d2;
    restoreForm();
    const syncWhere = () => { $('radius').style.display = $('where').value === 'near' ? '' : 'none'; $('counties').style.display = $('where').value === 'counties' ? '' : 'none'; };
    $('where').onchange = syncWhere; syncWhere();
    $('go').onclick = findSpots; $('stop').onclick = () => controller?.abort();
    // night mode, shared with the rest of MycoView (mv.labTheme)
    const r = document.documentElement, themeLabel = () => { $('themeBtn').textContent = r.dataset.theme === 'dark' ? 'Day mode' : 'Night mode'; };
    themeLabel(); $('themeBtn').onclick = () => { r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('mv.labTheme', r.dataset.theme === 'dark' ? 'night' : 'day'); } catch (e) {} themeLabel(); if (run) renderRecs(); };
    // hover / tap help
    let helpOn = true; try { helpOn = localStorage.getItem('mv.hoverHelp') !== 'off'; } catch (e) {}
    const tip = document.createElement('div'); tip.className = 'help'; tip.style.display = 'none'; document.body.appendChild(tip);
    const showTip = (el) => { if (!helpOn) return; tip.textContent = el.dataset.help; tip.style.display = 'block'; const b = el.getBoundingClientRect(); const left = Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, b.left)); tip.style.left = left + scrollX + 'px'; tip.style.top = b.bottom + scrollY + 6 + 'px'; };
    document.addEventListener('mouseover', (e) => { const el = e.target.closest?.('[data-help]'); if (el) showTip(el); else tip.style.display = 'none'; });
    document.addEventListener('focusin', (e) => { const el = e.target.closest?.('[data-help]'); if (el) showTip(el); });
    document.addEventListener('scroll', () => (tip.style.display = 'none'), { passive: true });
    const helpLabel = () => { $('helpToggle').textContent = 'Hover help: ' + (helpOn ? 'on' : 'off'); $('helpToggle').setAttribute('aria-pressed', String(helpOn)); };
    helpLabel(); $('helpToggle').onclick = () => { helpOn = !helpOn; try { localStorage.setItem('mv.hoverHelp', helpOn ? 'on' : 'off'); } catch (e) {} tip.style.display = 'none'; helpLabel(); };
    // quick live check of each data source for the status chips
    S.stateBoundary('OH').then(() => FHX.fetchJSON(S.ENDPOINTS.padus, { body: new URLSearchParams({ where: '1=0', returnCountOnly: 'true', f: 'json' }), retries: 1 })).then(() => src('padus', true, 'live'), () => src('padus', false, 'not responding'));
    S.samplePoints('evt', [{ lng: -82.5, lat: 40.2 }], { retries: 1 }).then(() => src('landfire', true, 'live'), () => src('landfire', false, 'not responding'));
    S.resolveTaxon('Fungi').then(() => src('inat', true, 'live'), () => src('inat', false, 'not responding'));
    $('login').addEventListener('keydown', (e) => { if (e.key === 'Enter') findSpots(); });
    $('apply').onclick = () => { if (!run) { findSpots(); return; } storeForm(); Object.assign(run.settings, engineSettings(settings())); setFocus(settings()); P.applyUserMatches(run, userInputs(settings())); P.computeHabitat(run); P.rank(run); render(); warn('Changes applied. Press Find spots if you widened the search area (new places need checking).'); };
    document.addEventListener('click', (e) => {
      const t = e.target; if (!t?.dataset) return;
      if (t.dataset.boundary && run) { const p = run.props.find((q) => q.id === t.dataset.boundary); if (p) showBoundary(p); }
      if (t.dataset.tag && run) setTag(t.dataset.id, t.dataset.tag);
      if (t.dataset.copy) { navigator.clipboard?.writeText(t.dataset.copy).then(() => { t.textContent = 'copied'; setTimeout(() => (t.textContent = 'copy'), 1200); }); }
      if (t.dataset.untag) { delete user.tags[t.dataset.untag]; save(); if (run) { P.applyUserMatches(run, userInputs(settings())); P.rank(run); render(); } else renderSavedNoRun(); }
    });
    $('dlRec').onclick = () => needRun() && download('fungal_spots_' + run.settings.state + '_' + FHX.todayISO() + '.csv', toCsv(run.shortlist, true), 'text/csv;charset=utf-8');
    $('dlAll').onclick = () => needRun() && download('fungal_all_places_' + run.settings.state + '_' + FHX.todayISO() + '.csv', toCsv(run.props, false), 'text/csv;charset=utf-8');
    $('dlRun').onclick = () => needRun() && download('fungal_run_details_' + FHX.todayISO() + '.json', JSON.stringify(Object.assign(P.manifest(run), { provenSpots: (run.proven || []).map((p) => ({ name: p.name, sequenced: p.seq.records, usedAsReference: run.referenceIds.has(p.id) })), sequencedObservations: run.seqSummary, area: run.areaLabel }), null, 2), 'application/json');
    $('dlProj').onclick = () => download('my_fungal_places_' + FHX.todayISO() + '.json', JSON.stringify({ format: 'fhx-project', version: 2, saved: new Date().toISOString(), user }, null, 2), 'application/json');
    $('ulProj').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const j = JSON.parse(await f.text()); if (j.format !== 'fhx-project') throw Error('not a places file'); Object.assign(user, j.user); save(); restoreForm(); if (run) { P.applyUserMatches(run, userInputs(settings())); P.rank(run); render(); } warn('Loaded ' + Object.keys(user.tags).length + ' places.'); } catch (err) { warn('Could not load that file: ' + esc(err.message)); } e.target.value = ''; };
    $('clearCache').onclick = async () => { await FHX.cache.clear(); run = null; warn('Downloaded data cleared (your places are kept). The next search downloads everything again.'); };
    renderSavedNoRun();
  }
  function renderSavedNoRun() { const n = Object.keys(user.tags).length; $('savedBody').textContent = n ? n + ' places tagged. Run a search to see them here.' : 'Saved, visited and hidden places appear here.'; }
  FHX.finder = { get run() { return run; }, findSpots, render: () => run && render() };
  document.addEventListener('DOMContentLoaded', init);
})(window);
