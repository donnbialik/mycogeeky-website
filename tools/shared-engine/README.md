# Shared engine for the Workbench field tools

Browser modules used by Spot Finder and the planned sampling-coverage tool. They run in the page with no server and no libraries; each tool's `build.cjs` inlines them, in the order given in `modules.cjs`, ahead of its own page module. Everything hangs off one global, `FHX`.

- `src/core.js`: per-host rate limiter (iNaturalist about 1 request a second), resilient fetch with retry and quota handling (PAD-US returns 429 inside a 200), IndexedDB cache with expiry
- `src/geo.js`: polygon geometry (point in polygon, area, systematic sampling, Esri conversion)
- `src/sources.js`: PAD-US 4.1, TIGERweb state and county boundaries, NLCD and LANDFIRE point sampling, iNaturalist queries (bbox quadtree, a user's observations, taxon lookup)
- `src/atlas.js`: named properties from PAD-US parcels, county assignment, matching points and names to properties, a user's visits, sequenced records per property
- `src/analysis.js`: habitat features, in-boundary sampling effort, rarefaction, status reasons, similarity, Pareto ranking
- `src/pipeline.js`: the stages (atlas, your observations, sequenced observations, habitat, effort, ranking)
- `data/evt_lookup.js`: LANDFIRE LF2024 EVT class names; `data/presets_oh.js`: the Ohio known-site list

Tests (offline): `node tools/shared-engine/test/unit.cjs`. Set `FHX_DISK_CACHE=path` to keep fetched data between runs when testing against live sources.

When changing anything here, rebuild every tool that uses it and check that the pages still work.
