// Builds www/ for the iPhone app from the live site files, so the app and mycoview.com stay one codebase.
// Mirrors the site's paths (the page uses absolute /fonts/ and /investigate/ URLs) and swaps CDN Leaflet for a bundled copy.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '..');
const site = join(app, '..', '..', 'public');
const www = join(app, 'www');

rmSync(www, { recursive: true, force: true });
const copy = (from, to) => { mkdirSync(dirname(join(www, to)), { recursive: true }); cpSync(join(site, from), join(www, to), { recursive: true }); };

for (const f of ['spots.js', 'soil.js', 'outlook3.js', 'outlook-v3.json', 'myfinds.js']) copy(`investigate/rain-pockets/${f}`, `investigate/rain-pockets/${f}`);
for (const f of ['lab-tool.css', 'lab-theme.js', 'help.js']) copy(`investigate/shared/${f}`, `investigate/shared/${f}`);
copy('favicon.svg', 'favicon.svg');
mkdirSync(join(www, 'fonts'), { recursive: true });
for (const f of readdirSync(join(site, 'fonts'))) if (f === 'mycoview.css' || f.endsWith('.woff2')) copy(`fonts/${f}`, `fonts/${f}`);
cpSync(join(app, 'node_modules', 'leaflet', 'dist'), join(www, 'vendor', 'leaflet'), { recursive: true });
cpSync(join(app, 'app-src'), join(www, 'app'), { recursive: true });

let html = readFileSync(join(site, 'investigate/rain-pockets/index.html'), 'utf8');
const swap = (re, to, what) => { if (!re.test(html)) throw new Error('build-www: could not find ' + what + ' in index.html'); html = html.replace(re, to); };
swap(/<script src="\/investigate\/toolbar\.js"[^>]*><\/script>(<!--[^>]*-->)?/, '', 'site toolbar script');
swap(/https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/leaflet\/1\.9\.4\/leaflet\.min\.css/, '/vendor/leaflet/leaflet.css', 'Leaflet CSS');
swap(/https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/leaflet\/1\.9\.4\/leaflet\.min\.js/, '/vendor/leaflet/leaflet.js', 'Leaflet JS');
swap(/<meta charset="utf-8">/, '<meta charset="utf-8">\n<script src="/app/app.js"></script>\n<link rel="stylesheet" href="/app/app.css">', 'charset meta');
writeFileSync(join(www, 'investigate/rain-pockets/index.html'), html);

writeFileSync(join(www, 'index.html'), `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><style>html{background:#0b1220}</style>
<script>location.replace('/investigate/rain-pockets/index.html' + location.search + location.hash);</script></head><body></body></html>\n`);
console.log('www built from', site);
