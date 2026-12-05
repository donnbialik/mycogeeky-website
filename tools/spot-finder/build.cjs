// Builds public/investigate/spot-finder/index.html from the modules in this folder.
//   node tools/spot-finder/build.cjs        (from the repo root), then: node scripts/tool-seo.mjs
// Tests (no network):  node tools/shared-engine/test/unit.cjs
const fs = require('fs'), path = require('path');
const r = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
// shared engine (also used by other Workbench tools) + this page's own module
const { ENGINE_DIR, ENGINE_MODULES } = require('../shared-engine/modules.cjs');
const MODULES = [...ENGINE_MODULES.map((f) => path.relative(__dirname, path.join(ENGINE_DIR, f))), 'src/finder.js'];
const engine = MODULES.map((f) => '/* ---- ' + path.basename(path.dirname(f)) + '/' + path.basename(f) + ' ---- */\n' + r(f)).join('\n');
if (/<\/script/i.test(engine)) throw Error('a module contains </script');
let html = r('src/finder.html');
const sub = (a, b) => { if (!html.includes(a)) throw Error('build: missing ' + a.slice(0, 60)); html = html.split(a).join(b); };
sub('/*__ENGINE__*/', engine);
sub('<meta charset="utf-8">', '<meta charset="utf-8">\n<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<script src="/investigate/toolbar.js" defer></script><!-- MycoView tool bar (built from src/data/tools.ts) -->');
sub('https://mycoview.com/fonts/mycoview.css', '/fonts/mycoview.css');
sub('<link rel="stylesheet" href="https://mycoview.com/investigate/shared/lab-tool.css">', '<link rel="stylesheet" href="/investigate/shared/lab-tool.css">\n<script src="/investigate/shared/lab-theme.js"></script>');
sub('href="https://mycoview.com/investigate/#workbench"', 'href="/investigate/#workbench"');
sub('href="https://mycoview.com/investigate/coverage-check/"', 'href="/investigate/coverage-check/"');
sub('<p>The original Ohio 52-site analyses are in the separate file <span class="mono">ohio_52_site_tools_v22.html</span>.</p>\n', '');
html = html.replace('<!doctype html>', '<!DOCTYPE html>\n<!-- Built from tools/spot-finder by build.cjs; edit the source there, not this file. -->');
const out = path.join(__dirname, '..', '..', 'public', 'investigate', 'spot-finder', 'index.html');
// keep the search tags that scripts/tool-seo.mjs wrote, if any
if (fs.existsSync(out)) { const old = fs.readFileSync(out, 'utf8'); const m = old.match(/<title>[^<]*<\/title>\n<!-- seo:start[\s\S]*?<!-- seo:end -->/); if (m) html = html.replace(/<title>[^<]*<\/title>/, m[0]); }
fs.writeFileSync(out, html);
console.log('wrote', path.relative(process.cwd(), out), (html.length / 1024).toFixed(0) + ' KB');
