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

// 2. JavaScript budgets (gzip, everything a page loads): content pages
//    20 KB, the home page 60 KB. Content pages hydrate their own text;
//    getting under 15 KB means shipping them as static HTML with islands.
type Chunk = { file: string; imports?: string[]; dynamicImports?: string[] };
const manifest = JSON.parse(readFileSync(join(dist, '.vite', 'manifest.json'), 'utf8')) as Record<string, Chunk>;
const pageModule: Record<string, string> = {
  home: 'src/pages/Home.tsx', product: 'src/pages/Product.tsx', security: 'src/pages/Security.tsx',
  pilot: 'src/pages/Pilot.tsx', notes: 'src/pages/Notes.tsx', note: 'src/pages/Notes.tsx',
  contact: 'src/pages/Contact.tsx', privacy: 'src/pages/Legal.tsx', terms: 'src/pages/Legal.tsx',
  'not-found': 'src/pages/NotFound.tsx',
};
function files(key: string, seen = new Set<string>()): Set<string> {
  const chunk = manifest[key];
  if (!chunk || seen.has(chunk.file)) return seen;
  seen.add(chunk.file);
  for (const dep of chunk.imports ?? []) files(dep, seen);
  return seen;
}
const gz = (file: string) => gzipSync(readFileSync(join(dist, file))).length;
const budgets: string[] = [];
for (const route of routes) {
  const html = readFileSync(join(dist, route.file), 'utf8');
  const entry = Object.keys(manifest).find((k) => k === route.file);
  const loaded = new Set([...files(entry ?? ''), ...files(pageModule[route.page])]);
  const total = [...loaded].reduce((sum, f) => sum + gz(f), 0);
  const budget = route.page === 'home' ? 60_000 : 20_000;
  budgets.push(`${route.path} ${(total / 1000).toFixed(1)} KB`);
  if (!loaded.size) problems.push(`budget: couldn't find ${route.path} in the Vite manifest`);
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
for (const f of ['fonts/inter.woff2', 'fonts/intel-one-mono.woff2', 'handbook.html', 'og.jpg']) {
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
