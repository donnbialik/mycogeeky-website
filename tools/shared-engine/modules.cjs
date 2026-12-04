// The shared engine: data access, caching, places and sampling math used by the
// Workbench field tools (Spot Finder, and the planned sampling-coverage tool).
// Each tool's build.cjs inlines these files, in this order, before its own page module.
const path = require('path');
module.exports = {
  ENGINE_DIR: __dirname,
  ENGINE_MODULES: ['data/evt_lookup.js', 'data/presets_oh.js', 'src/core.js', 'src/geo.js', 'src/sources.js', 'src/atlas.js', 'src/analysis.js', 'src/pipeline.js'],
};
