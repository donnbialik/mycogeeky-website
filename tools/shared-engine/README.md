# Shared engine for the Workbench field tools

Browser modules used by Spot Finder and the planned sampling-coverage tool. They run in the page with no server and no libraries; each tool's `build.cjs` inlines them, in the order given in `modules.cjs`, ahead of its own page module. Everything hangs off one global, `FHX`.

- `src/core.js`: per-host rate limiter (iNaturalist about 1 request a second), resilient fetch with retry and quota handling (PAD-US returns 429 inside a 200), IndexedDB cache with expiry
- `src/geo.js`: polygon geometry (point in polygon, area, systematic sampling, Esri conversion)
- `src/sources.js`: PAD-US 4.1, TIGERweb state and county boundaries, NLCD and LANDFIRE point sampling, iNaturalist queries (bbox quadtree, a user's observations, taxon lookup)
- `src/atlas.js`: named properties from PAD-US parcels, county assignment, matching points and names to properties, a user's visits, sequenced records per property
- `src/analysis.js`: habitat features, in-boundary sampling effort, rarefaction, status reasons, similarity, Pareto ranking
- `src/pipeline.js`: the stages (atlas, your observations, sequenced observations, habitat, effort, ranking)
- `src/coverage.js` (Coverage Check only; listed as `COVERAGE_MODULES` in `modules.cjs`, so Spot Finder's page is unchanged): sample-completeness estimators for incidence data with visit-days as samples. Sample coverage of the reference, rarefied and extrapolated samples (Chao et al. 2014, Ecological Monographs 84:45-67, Appendix C, eqs C.7, C.9, C.10; Chao & Jost 2012 give only the abundance versions), rarefied and extrapolated richness (Colwell et al. 2012), Chao2 with its s.e. and log-normal interval (Chao 1987), visit-days needed to reach a target coverage, and the bootstrap of Chao et al. 2014 Appendix G. Each follows the matching function in iNEXT 3.0.2 (Hsieh, Ma & Chao 2016); departures are noted in the file.
- `src/survey.js` (Coverage Check only, also in `COVERAGE_MODULES`): one region-wide iNaturalist download (quadtree over the parks' bounding boxes, every leaf paged in full so no park is capped, optional project filter, cached per leaf); records assigned to parks with Spot Finder's in-boundary, obscured and accuracy rules; per park a visit-day table (one observer, one date) giving the incidence data for `coverage.js`, for all records and for ITS-sequenced ones; spread (share of a ~500 m grid with a record within 250 m); fruiting months from the state's monthly record counts and each park's visits in them; and the sequencing priority list against statewide ITS counts per species. `measure(run)` runs it all after the atlas.
- `data/evt_lookup.js`: LANDFIRE LF2024 EVT class names; `data/presets_oh.js`: the Ohio known-site list

Tests (offline): `node tools/shared-engine/test/unit.cjs`. The coverage tests check hand-worked examples, brute-force rarefaction, and the outputs printed in iNEXT's vignette for its ant and ciliate data (`test/fixtures/inext-incidence.json`). Set `FHX_DISK_CACHE=path` to keep fetched data between runs when testing against live sources.

When changing anything here, rebuild every tool that uses it and check that the pages still work.
