# Spot Finder (source)

The page at `public/investigate/spot-finder/index.html` is generated from this folder. Edit the files here, then run, from the repo root:

```
node tools/spot-finder/build.cjs
node scripts/tool-seo.mjs
node tools/spot-finder/test/unit.cjs     # offline tests
```

- `src/core.js`: shared per-host rate limiter (iNaturalist about 1 request a second), resilient fetch, IndexedDB cache with expiry
- `src/geo.js`: polygon geometry (point in polygon, area, systematic sampling)
- `src/sources.js`: PAD-US 4.1, TIGERweb, NLCD and LANDFIRE point sampling, iNaturalist queries
- `src/atlas.js`: properties from PAD-US parcels, county assignment, visited/known matching
- `src/analysis.js`: habitat features, in-boundary sampling effort, status reasons, similarity, Pareto ranking
- `src/pipeline.js`: the stages (atlas, your observations, sequenced observations, habitat, effort, ranking)
- `src/finder.js` and `src/finder.html`: the page
- `data/evt_lookup.js`: LANDFIRE LF2024 EVT class names; `data/presets_oh.js`: the Ohio known-site list

Background and validation: the project notes `fungal-hotspot-explorer-v22-release-2026-12-01.md` and `ohio-fungal-explorer-v21-assessment-2026-12-01.md`.
