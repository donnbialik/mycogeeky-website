// Loads the browser modules into Node's global scope (same files that are inlined into the HTML).
// Set FHX_DISK_CACHE=path to persist the cache between test runs (Node only).
const fs = require('fs'), path = require('path'), vm = require('vm');
const files = ['data/evt_lookup.js', 'data/presets_oh.js', 'src/core.js', 'src/geo.js', 'src/sources.js', 'src/atlas.js', 'src/analysis.js', 'src/pipeline.js'];
for (const f of files) vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), { filename: f });
const FHX = globalThis.FHX;
const disk = process.env.FHX_DISK_CACHE;
if (disk) {
  const mem = new Map(fs.existsSync(disk) ? Object.entries(JSON.parse(fs.readFileSync(disk, 'utf8'))) : []);
  let dirty = 0;
  const save = () => { fs.writeFileSync(disk, JSON.stringify(Object.fromEntries(mem))); dirty = 0; };
  FHX.cache = {
    backend: 'disk', async get(k, ttl) { const r = mem.get(k); if (!r) return undefined; if (ttl != null && Date.now() - r.at > ttl * 86400000) return undefined; return r; },
    async set(k, v) { const r = { at: Date.now(), v }; mem.set(k, r); if (++dirty > 25) save(); return r; },
    async clear() { mem.clear(); save(); }, flush: save,
  };
  process.on('exit', () => { if (dirty) save(); });
}
module.exports = FHX;
