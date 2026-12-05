// Builds public/investigate/coverage-check/index.html from the modules in this folder.
//   node tools/coverage-check/build.cjs        (from the repo root)
// Tests (no network):  node tools/shared-engine/test/unit.cjs
const fs = require('fs'), path = require('path');
const r = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
// shared engine + the Coverage Check modules (survey, returns, coverage) + this page's own module
const { ENGINE_DIR, ENGINE_MODULES, COVERAGE_MODULES } = require('../shared-engine/modules.cjs');
const MODULES = [...[...ENGINE_MODULES, ...COVERAGE_MODULES].map((f) => path.relative(__dirname, path.join(ENGINE_DIR, f))), 'src/check.js'];
const engine = MODULES.map((f) => '/* ---- ' + path.basename(path.dirname(f)) + '/' + path.basename(f) + ' ---- */\n' + r(f)).join('\n');
if (/<\/script/i.test(engine)) throw Error('a module contains </script');
let html = r('src/check.html');
const sub = (a, b) => { if (!html.includes(a)) throw Error('build: missing ' + a.slice(0, 60)); html = html.split(a).join(b); };
sub('/*__ENGINE__*/', engine);
sub('<meta charset="utf-8">', '<meta charset="utf-8">\n<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n<script src="/investigate/toolbar.js" defer></script><!-- MycoView tool bar (built from src/data/tools.ts) -->');
sub('https://mycoview.com/fonts/mycoview.css', '/fonts/mycoview.css');
sub('<link rel="stylesheet" href="https://mycoview.com/investigate/shared/lab-tool.css">', '<link rel="stylesheet" href="/investigate/shared/lab-tool.css">\n<script src="/investigate/shared/lab-theme.js"></script>');
sub('href="https://mycoview.com/investigate/#workbench"', 'href="/investigate/#workbench"');
sub('href="https://mycoview.com/investigate/spot-finder/"', 'href="/investigate/spot-finder/"');
// keep the search tags that scripts/tool-seo.mjs wrote, if any
const outPath = path.join(__dirname, '..', '..', 'public', 'investigate', 'coverage-check', 'index.html');
if (fs.existsSync(outPath)) { const old = fs.readFileSync(outPath, 'utf8'); const m = old.match(/<title>[^<]*<\/title>\n<!-- seo:start[\s\S]*?<!-- seo:end -->/); if (m) html = html.replace(/<title>[^<]*<\/title>/, m[0]); }
html = html.replace('<!doctype html>', '<!DOCTYPE html>\n<!-- Built from tools/coverage-check by build.cjs; edit the source there, not this file. -->');
const out = path.join(__dirname, '..', '..', 'public', 'investigate', 'coverage-check', 'index.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log('wrote', path.relative(process.cwd(), out), (html.length / 1024).toFixed(0) + ' KB');
