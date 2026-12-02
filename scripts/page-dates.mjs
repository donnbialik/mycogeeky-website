// Page dates for structured data: when each public page was first published and last changed,
// taken from git history. Writes src/data/pageDates.json, which Base.astro reads.
// Run after editing a page (needs full history; in a shallow clone run `git fetch --unshallow` first):
//   node scripts/page-dates.mjs          write the file
//   node scripts/page-dates.mjs --check  fail if the file is out of date
//
// A page's "published" date is the first commit of its page file. Its "modified" date is the latest
// commit to the page file or to any src/data file it imports (where most guide text lives).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { globSync } from 'node:fs';

const OUT = 'src/data/pageDates.json';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

if (git('rev-parse', '--is-shallow-repository') === 'true') {
  console.error('Shallow clone: run `git fetch --unshallow` first so dates are accurate.');
  process.exit(process.argv.includes('--check') ? 0 : 1);
}

const day = (iso) => iso.slice(0, 10);
function firstCommit(file) { const out = git('log', '--follow', '--format=%cI', '--', file).split('\n').filter(Boolean); return out.at(-1); }
function lastCommit(files) { return git('log', '-1', '--format=%cI', '--', ...files); }

function dataImports(file) {
  const src = readFileSync(file, 'utf8');
  const found = [];
  for (const m of src.matchAll(/from\s+['"]([^'"]*\/data\/[^'"]+)['"]/g)) {
    const base = new URL(m[1], `file://${process.cwd()}/${file}`).pathname.slice(process.cwd().length + 1);
    for (const ext of ['', '.ts', '.js', '.json']) if (existsSync(base + ext) && !(base + ext).endsWith('pageDates.json')) { found.push(base + ext); break; }
  }
  return found;
}

// URL path for a page file under src/pages (index.astro -> folder path).
function urlFor(file) {
  let p = file.replace(/^src\/pages/, '').replace(/\.astro$/, '').replace(/\/index$/, '');
  return (p || '') + '/';
}

const dates = {};
const pages = globSync('src/pages/**/*.astro').filter((f) => !f.startsWith('src/pages/admin/') && !f.startsWith('src/pages/explorer/') && !f.endsWith('404.astro'));
for (const file of pages) {
  const sources = [file, ...dataImports(file)];
  if (file.includes('[slug]')) {
    // Discipline pages: one URL per discipline, all from the same template and data file.
    const { disciplines } = await import(`${process.cwd()}/src/data/disciplines.ts`).catch(() => ({ disciplines: null }));
    const slugs = disciplines ? disciplines.map((d) => d.slug) : [...readFileSync('src/data/disciplines.ts', 'utf8').matchAll(/slug:'([^']+)'/g)].map((m) => m[1]);
    for (const slug of slugs) dates[`/investigate/disciplines/${slug}/`] = { published: day(firstCommit(file)), modified: day(lastCommit(sources)) };
    continue;
  }
  const first = firstCommit(file);
  if (!first) continue;
  dates[urlFor(file)] = { published: day(first), modified: day(lastCommit(sources)) };
}
for (const file of globSync('public/investigate/*/index.html')) {
  const first = firstCommit(file);
  if (first) dates[`/${file.replace(/^public\//, '').replace(/index\.html$/, '')}`] = { published: day(first), modified: day(lastCommit([file])) };
}

const sorted = Object.fromEntries(Object.entries(dates).sort(([a], [b]) => a.localeCompare(b)));
const text = JSON.stringify(sorted, null, 2) + '\n';
if (process.argv.includes('--check')) {
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  if (current !== text) { console.error(`${OUT} is out of date: run node scripts/page-dates.mjs`); process.exit(1); }
} else {
  writeFileSync(OUT, text);
  console.log(`wrote ${Object.keys(sorted).length} page dates to ${OUT}`);
}
