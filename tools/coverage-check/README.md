# Coverage Check (source)

The page at `public/investigate/coverage-check/index.html` is generated from this folder plus the shared engine in `tools/shared-engine/` (its `ENGINE_MODULES` and `COVERAGE_MODULES`: survey, returns, coverage). Edit the files here, then run, from the repo root:

```
node tools/coverage-check/build.cjs
node scripts/tool-seo.mjs
node tools/shared-engine/test/unit.cjs   # offline engine tests
```

- `src/check.html` and `src/check.js`: the page (where to look, the effort and lichen switches, summary, map, park list with rating bars, details, downloads)
- `build.cjs`: inlines the engine modules and `src/check.js` into the page, keeping the search tags that `scripts/tool-seo.mjs` writes. After building, run `node scripts/tool-seo.mjs`.

The map code is adapted from Spot Finder's page module. Moving it into the shared engine would change Spot Finder's built page, so it waits for a deliberate refactor.

Design and validation notes: the project doc `sampling-coverage-tool-design-2026-12-04.md`.
