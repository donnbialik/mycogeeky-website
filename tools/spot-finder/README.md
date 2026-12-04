# Spot Finder (source)

The page at `public/investigate/spot-finder/index.html` is generated from this folder plus the shared engine in `tools/shared-engine/`. Edit the files there, then run, from the repo root:

```
node tools/spot-finder/build.cjs
node scripts/tool-seo.mjs
node tools/shared-engine/test/unit.cjs   # offline engine tests
```

This folder holds only the page itself:

- `src/finder.js` and `src/finder.html`: the Spot Finder page (form, proven spots, recommendations, map, downloads)
- `build.cjs`: inlines the shared engine modules (listed in `tools/shared-engine/modules.cjs`) and `src/finder.js` into the page

Data access, caching, places and sampling math live in `tools/shared-engine/` (see its README). A change there affects every tool built from it, so rebuild and test each one.

Background and validation: the project notes `fungal-hotspot-explorer-v22-release-2026-12-01.md` and `ohio-fungal-explorer-v21-assessment-2026-12-01.md`.
