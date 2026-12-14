// Build-time checks for facts and budgets. Run after prerender:
// `node scripts/check.ts`. Fails the build on any problem.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { moveStates, offerStates } from '../src/content/states.ts';
import { routes } from '../src/routes.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const problems: string[] = [];

// 1. The states the site describes match the schema's CHECK constraints.
const migrations = readdirSync(join(root, '..', 'db', 'migrations'))
  .filter((f) => f.endsWith('.sql')).sort()
  .map((f) => readFileSync(join(root, '..', 'db', 'migrations', f), 'utf8')).join('\n');
function schemaStates(table: string): string[] {
  const body = migrations.match(new RegExp(`CREATE TABLE ${table} \\(([\\s\\S]*?)\\n\\);`))?.[1] ?? '';
  const check = body.match(/\bstate text[^,]*?CHECK \(\s*state IN \(([^)]*)\)/)?.[1] ?? '';
  return [...check.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
}
for (const [table, site] of [['offer', offerStates], ['booking_move', moveStates]] as const) {
  const db = schemaStates(table);
  const ours = Object.keys(site).sort();
  if (!db.length) problems.push(`states: couldn't read ${table}.state from db/migrations`);
  else if (db.join() !== ours.join()) problems.push(`states: ${table} is [${db}] in the schema but [${ours}] on the site`);
}

// 2. JavaScript budgets (gzip, everything a page loads before anyone
//    touches it). The home page carries the theatre calendar: 60 KB.
//    Pages built around a working example (workspace, teams, pilot,
//    security, field notes, contact) get 40 KB. Text pages get 20 KB.
type Chunk = { file: string; name?: string; imports?: string[] };
const manifest = JSON.parse(readFileSync(join(dist, '.vite', 'manifest.json'), 'utf8')) as Record<string, Chunk>;
// The module each page loads (see src/pages.jsx).
const pageModule: Record<string, string> = {
  home: 'home', product: 'product', teams: 'team', security: 'security', pilot: 'pilot',
  notes: 'notes', note: 'notes', contact: 'contact', privacy: 'legal', terms: 'legal', 'not-found': 'missing',
};
const textPages = new Set(['privacy', 'terms', 'not-found']);
// Vite names a chunk by its source when it is only loaded on demand, and
// by its name when another page also imports it.
const keyFor = (name: string) =>
  [`src/app/${name}.jsx`, ...Object.keys(manifest).filter((k) => manifest[k].name === name)].find((k) => manifest[k]);
function files(key: string | undefined, seen = new Set<string>()): Set<string> {
  const chunk = key ? manifest[key] : undefined;
  if (!chunk || seen.has(chunk.file)) return seen;
  seen.add(chunk.file);
  for (const dep of chunk.imports ?? []) files(dep, seen);
  return seen;
}
const gz = (file: string) => gzipSync(readFileSync(join(dist, file))).length;
const budgets: string[] = [];
for (const route of routes) {
  const html = readFileSync(join(dist, route.file), 'utf8');
  const script = html.match(/<script type="module"[^>]*src="\/([^"]+)"/)?.[1];
  const entry = Object.keys(manifest).find((k) => manifest[k].file === script);
  const loaded = new Set([...files(entry), ...files(keyFor(pageModule[route.page]))]);
  const total = [...loaded].reduce((sum, f) => sum + gz(f), 0);
  const budget = route.page === 'home' ? 60_000 : textPages.has(route.page) ? 20_000 : 40_000;
  budgets.push(`${route.path} ${(total / 1000).toFixed(1)} KB`);
  if (!entry || loaded.size < 2) problems.push(`budget: couldn't find ${route.path}'s code in the Vite manifest`);
  if (total > budget) problems.push(`budget: ${route.path} loads ${(total / 1000).toFixed(1)} KB of JS (budget ${budget / 1000} KB)`);
  // 3. The headline is in the HTML and doesn't wait for JavaScript.
  const h1 = html.match(/<h1[^>]*>/)?.[0];
  if (!h1) problems.push(`html: ${route.path} has no prerendered <h1>`);
  else if (h1.includes('data-reveal')) problems.push(`html: ${route.path} hides its <h1> until JavaScript runs`);
  // 4. Copy rules.
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, ' ');
  if (/\bpreview\b/i.test(text)) problems.push(`copy: ${route.path} says "preview"`);
}
const home = readFileSync(join(dist, 'index.html'), 'utf8');
if (!/cataract/i.test(home)) problems.push('copy: the home page never says "cataract"');
for (const f of ['fonts/inter.woff2', 'fonts/newsreader.woff2', 'handbook.html', 'og.jpg']) {
  try { statSync(join(dist, f)); } catch { problems.push(`files: dist/${f} is missing`); }
}

if (problems.length) {
  console.error(`check: ${problems.length} problem(s)\n  ` + problems.join('\n  '));
  process.exit(1);
}
console.log('check: states match the schema; budgets, headlines and copy pass\n  JS (gzip): ' + budgets.join(' · '));
if (!process.env.VITE_FORM_ENDPOINT && !process.env.VITE_CONTACT_EMAIL) {
  console.warn('check: warning: neither VITE_FORM_ENDPOINT nor VITE_CONTACT_EMAIL is set, so the contact form has nowhere to send requests');
}
